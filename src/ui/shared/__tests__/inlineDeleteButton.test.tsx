// Copyright 2026 Google LLC
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//     https://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

// The inline delete confirmation: idle it is one icon action; a press arms
// it (the trash names "Cancel delete", Confirm then Back out open after it, the live region asks); Confirm runs the
// delete; Back out, a second press on the trash, Escape, a press outside and focus leaving disarm; no timer does.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import {
  ACC_INLINE_DELETE_BACK_OUT,
  ACC_INLINE_DELETE_CANCEL,
  ACC_SECTION_DELETE_LAST_TOOLTIP,
  accInlineDeleteConfirmLabel,
  accInlineDeleteLabel,
  accInlineDeletePrompt,
} from '../../../copy.ts';
import { SDK_ANNOUNCER_ATTR } from '../../../sdk/core/kernel/announce.ts';
import { ACC_ACTION_GLYPH } from '../HeaderIconButton.tsx';
import { INLINE_DELETE_DRAWER_WIDTH, INLINE_DELETE_SHELL_MS, InlineDeleteButton, InlineDeleteGlyph } from '../InlineDeleteButton.tsx';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const SUBJECT = 'Cost & usage';
const NAME = accInlineDeleteLabel(SUBJECT);
const CONFIRM = accInlineDeleteConfirmLabel(SUBJECT);

const draw = (props: Partial<React.ComponentProps<typeof InlineDeleteButton>> = {}) => {
  const onConfirm = vi.fn();
  const onArmedChange = vi.fn();
  const view = render(
    <div>
      <button type="button" id="before">
        before
      </button>
      <InlineDeleteButton id="del" subject={SUBJECT} onConfirm={onConfirm} onArmedChange={onArmedChange} {...props} />
      <button type="button" id="after">
        after
      </button>
    </div>,
  );
  const root = () => document.querySelector<HTMLElement>('[data-inline-delete]')!;
  const trigger = () => document.getElementById('del') as HTMLButtonElement;
  const confirm = () => document.getElementById('del-confirm') as HTMLButtonElement;
  const backOut = () => document.getElementById('del-back-out') as HTMLButtonElement;
  const drawer = () => document.getElementById('del-drawer')!;
  const armed = () => root().hasAttribute('data-armed');
  return { view, onConfirm, onArmedChange, root, trigger, confirm, backOut, drawer, armed };
};

describe('InlineDeleteButton', () => {
  it('rests as one icon action named by what it deletes, its drawer closed and out of reach', () => {
    const ui = draw();
    expect(screen.getByRole('button', { name: NAME })).toBe(ui.trigger());
    expect(ui.trigger().getAttribute('aria-expanded')).toBe('false');
    expect(ui.trigger().getAttribute('aria-controls')).toBe('del-drawer');
    expect(ui.trigger().querySelector('[data-inline-delete-glyph] [data-inline-delete-lid]')).toBeTruthy();
    expect(ui.drawer().hasAttribute('inert')).toBe(true);
    expect(ui.drawer().getAttribute('aria-hidden')).toBe('true');
    expect(ui.drawer().style.width).toBe('0px');
    // At rest the run holds the trash alone: Confirm and Back out are not drawn.
    expect(ui.confirm()).toBeNull();
    expect(ui.backOut()).toBeNull();
    fireEvent.mouseEnter(ui.trigger());
    expect(screen.getByRole('tooltip')).toHaveTextContent(NAME);
  });

  it('arms on a press: "Cancel delete", Confirm then Back out after the trash, the run told, the live region asks', async () => {
    const ui = draw();
    fireEvent.click(ui.trigger());
    expect(ui.armed()).toBe(true);
    expect(ui.onArmedChange).toHaveBeenLastCalledWith(true);
    expect(ui.trigger().getAttribute('aria-label')).toBe(ACC_INLINE_DELETE_CANCEL);
    expect(ui.trigger().getAttribute('aria-expanded')).toBe('true');
    expect(ui.trigger().className).toContain('!text-ui-error');
    expect(ui.drawer().hasAttribute('inert')).toBe(false);
    expect(ui.drawer().style.width).toBe(`${INLINE_DELETE_DRAWER_WIDTH}px`);
    // In DOM order after the trash: Confirm, then Back out; both reachable by Tab.
    expect(ui.trigger().compareDocumentPosition(ui.confirm()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(ui.confirm().compareDocumentPosition(ui.backOut()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(ui.confirm().getAttribute('aria-label')).toBe(CONFIRM);
    expect(ui.backOut().getAttribute('aria-label')).toBe(ACC_INLINE_DELETE_BACK_OUT);
    expect(ui.confirm().tabIndex).toBe(0);
    expect(ui.backOut().tabIndex).toBe(0);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10));
    });
    const said = [...document.querySelectorAll(`[${SDK_ANNOUNCER_ATTR}]`)].map((r) => r.textContent).join('|');
    expect(said).toContain(accInlineDeletePrompt(SUBJECT));
    expect(ui.onConfirm).not.toHaveBeenCalled();
  });

  it('never deletes from the trash: a second press on it backs out', () => {
    const ui = draw();
    fireEvent.click(ui.trigger());
    fireEvent.click(ui.trigger());
    expect(ui.armed()).toBe(false);
    expect(ui.trigger().getAttribute('aria-label')).toBe(NAME);
    expect(ui.onArmedChange).toHaveBeenLastCalledWith(false);
    expect(ui.onConfirm).not.toHaveBeenCalled();
  });

  it('draws Confirm and Back out only while armed, and until the drawer has closed', () => {
    vi.useFakeTimers();
    const ui = draw();
    fireEvent.click(ui.trigger());
    expect(ui.confirm()).toBeTruthy();
    fireEvent.click(ui.trigger());
    // Closing: still drawn, out of the tab order and inert, until the drawer's 160ms close has run.
    expect(ui.confirm()).toBeTruthy();
    expect(ui.confirm().tabIndex).toBe(-1);
    expect(ui.drawer().hasAttribute('inert')).toBe(true);
    act(() => vi.advanceTimersByTime(INLINE_DELETE_SHELL_MS));
    expect(ui.confirm()).toBeNull();
    expect(ui.backOut()).toBeNull();
  });

  it('runs the delete on Confirm', () => {
    const ui = draw();
    fireEvent.click(ui.trigger());
    fireEvent.click(ui.confirm());
    expect(ui.onConfirm).toHaveBeenCalledTimes(1);
  });

  it('backs out on Back out, with focus back on the trash', async () => {
    const ui = draw();
    fireEvent.click(ui.trigger());
    act(() => ui.backOut().focus());
    fireEvent.click(ui.backOut());
    expect(ui.armed()).toBe(false);
    await act(async () => {
      await new Promise((r) => requestAnimationFrame(() => r(null)));
    });
    expect(document.activeElement).toBe(ui.trigger());
    expect(ui.onConfirm).not.toHaveBeenCalled();
  });

  it('backs out on Escape inside, without letting it reach a dialog around it, and on Escape elsewhere', async () => {
    const ui = draw();
    const outer = vi.fn();
    document.addEventListener('keydown', outer);
    fireEvent.click(ui.trigger());
    // The control owns Escape while armed, so neither a tooltip nor a dialog around it takes the first one.
    expect(ui.root().hasAttribute('data-sdk-own-escape')).toBe(true);
    act(() => ui.confirm().focus());
    fireEvent.keyDown(ui.confirm(), { key: 'Escape' });
    expect(ui.armed()).toBe(false);
    expect(outer).not.toHaveBeenCalled();
    await act(async () => {
      await new Promise((r) => requestAnimationFrame(() => r(null)));
    });
    expect(document.activeElement).toBe(ui.trigger());
    document.removeEventListener('keydown', outer);
    // Focus outside the control (a browser that does not focus a pressed button): the window's Escape disarms.
    act(() => ui.trigger().blur());
    fireEvent.click(ui.trigger());
    expect(ui.armed()).toBe(true);
    expect(document.activeElement).toBe(document.body);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(ui.armed()).toBe(false);
  });

  it('backs out on a press outside, not on a press inside', () => {
    const ui = draw();
    fireEvent.click(ui.trigger());
    fireEvent.pointerDown(ui.confirm());
    expect(ui.armed()).toBe(true);
    fireEvent.pointerUp(ui.confirm());
    fireEvent.pointerDown(document.getElementById('after')!);
    expect(ui.armed()).toBe(false);
  });

  it('backs out when focus leaves it, not when focus moves inside it', () => {
    const ui = draw();
    act(() => ui.trigger().focus());
    fireEvent.click(ui.trigger());
    act(() => ui.confirm().focus());
    expect(ui.armed()).toBe(true);
    act(() => ui.backOut().focus());
    expect(ui.armed()).toBe(true);
    act(() => document.getElementById('after')!.focus());
    expect(ui.armed()).toBe(false);
  });

  it('stays armed until the person acts: no timer disarms it', () => {
    vi.useFakeTimers();
    const ui = draw();
    fireEvent.click(ui.trigger());
    act(() => vi.advanceTimersByTime(60_000));
    expect(ui.armed()).toBe(true);
  });

  it('cannot arm while it has a reason not to delete: aria-disabled, the reason as its tooltip', () => {
    const ui = draw({ disabledReason: ACC_SECTION_DELETE_LAST_TOOLTIP });
    expect(ui.trigger().getAttribute('aria-disabled')).toBe('true');
    expect(ui.trigger().hasAttribute('aria-expanded')).toBe(false);
    fireEvent.mouseEnter(ui.trigger());
    expect(screen.getByRole('tooltip')).toHaveTextContent(ACC_SECTION_DELETE_LAST_TOOLTIP);
    fireEvent.click(ui.trigger());
    expect(ui.armed()).toBe(false);
    expect(ui.onArmedChange).not.toHaveBeenCalled();
    expect(ui.onConfirm).not.toHaveBeenCalled();
  });

  it('takes a host’s idle name when it holds one', () => {
    draw({ label: 'Delete Agents section' });
    expect(screen.getByRole('button', { name: 'Delete Agents section' })).toBeTruthy();
  });

  it('tells its host it disarmed when it unmounts armed (code review L2)', () => {
    const ui = draw();
    fireEvent.click(ui.trigger());
    expect(ui.onArmedChange).toHaveBeenLastCalledWith(true);
    ui.view.unmount();
    expect(ui.onArmedChange).toHaveBeenLastCalledWith(false);
  });

  it('says nothing on unmount when it was not armed', () => {
    const ui = draw();
    ui.view.unmount();
    expect(ui.onArmedChange).not.toHaveBeenCalled();
  });

  it('disarms when a reason not to delete appears while armed, telling the host, focus back on the trash (code review L3)', () => {
    const onConfirm = vi.fn();
    const onArmedChange = vi.fn();
    const at = (reason?: string) => (
      <InlineDeleteButton id="del" subject={SUBJECT} onConfirm={onConfirm} onArmedChange={onArmedChange} disabledReason={reason} />
    );
    const view = render(at());
    const trigger = () => document.getElementById('del') as HTMLButtonElement;
    fireEvent.click(trigger());
    const confirm = document.getElementById('del-confirm') as HTMLButtonElement;
    act(() => confirm.focus());
    view.rerender(at(ACC_SECTION_DELETE_LAST_TOOLTIP));
    expect(document.querySelector('[data-inline-delete]')!.hasAttribute('data-armed')).toBe(false);
    expect(onArmedChange).toHaveBeenLastCalledWith(false);
    expect(trigger().getAttribute('aria-disabled')).toBe('true');
    expect(document.getElementById('del-drawer')!.hasAttribute('inert')).toBe(true);
    expect(document.activeElement).toBe(trigger());
    // When the reason goes again it stays disarmed: a person arms it anew.
    view.rerender(at());
    expect(document.querySelector('[data-inline-delete]')!.hasAttribute('data-armed')).toBe(false);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('washes Back out in the error container role on hover, no arbitrary colour (code review L4)', () => {
    const ui = draw();
    fireEvent.click(ui.trigger());
    expect(ui.backOut().className).toContain('hover:bg-ui-error-container');
    expect(ui.backOut().className).not.toMatch(/color-mix|bg-\[/);
  });
});

// The trash glyph balances its visual weight against the other icons without reading weak, while keeping the same
// size as other icons. The glyph is drawn at the run's optical size in its owner; measured on the page there.
describe('InlineDeleteGlyph', () => {
  it('draws at the action glyph size, its stroke and ink box inside the limits of rule 2, its ribs lighter than its outline', () => {
    render(<InlineDeleteGlyph />);
    const svg = document.querySelector<SVGSVGElement>('[data-inline-delete-glyph]')!;
    expect(svg.getAttribute('width')).toBe(String(ACC_ACTION_GLYPH));
    expect(svg.getAttribute('viewBox')).toBe('0 0 20 20');
    // Never as light as 1.1px (too weak), never heavier than the run's boldest font glyph.
    const stroke = Number(svg.getAttribute('stroke-width'));
    expect(stroke).toBeGreaterThanOrEqual(1.25);
    expect(stroke).toBeLessThanOrEqual(1.4);
    const ribs = Number(svg.querySelector('[data-inline-delete-ribs]')!.getAttribute('stroke-width'));
    expect(ribs).toBeLessThan(stroke);
    expect(ribs).toBeGreaterThanOrEqual(1);
    // The ink box on the 20px grid: every path's x and y range plus the stroke. Its height stays within 1px of the
    // font's `edit` (12.13px measured) and under 13.5px; its width stays under 11px (14 x 16.5px read as too big).
    const ys: number[] = [];
    const xs: number[] = [];
    for (const path of svg.querySelectorAll('path')) {
      const d = path.getAttribute('d')!;
      let y = 0;
      for (const [, cmd, args] of d.matchAll(/([MmHhVvLlAa])([^MmHhVvLlAa]*)/g)) {
        const n = (args.match(/-?\d*\.?\d+/g) ?? []).map(Number);
        if (cmd === 'M' || cmd === 'L') y = n[1];
        else if (cmd === 'm' || cmd === 'l') y += n[1];
        else if (cmd === 'V') y = n[0];
        else if (cmd === 'v') y += n[0];
        else if (cmd === 'a') y += n[6];
        else if (cmd === 'A') y = n[6];
        ys.push(y);
        if (cmd === 'M' || cmd === 'L') xs.push(n[0]);
        else if (cmd === 'H') xs.push(n[0]);
        else if (cmd === 'A') xs.push(n[5]);
      }
    }
    const height = Math.max(...ys) - Math.min(...ys) + stroke;
    const width = Math.max(...xs) - Math.min(...xs) + stroke;
    expect(Math.abs(height - 12.13)).toBeLessThanOrEqual(1);
    expect(height).toBeLessThanOrEqual(13.5);
    expect(height).toBeGreaterThanOrEqual(12.5);
    expect(width).toBeLessThanOrEqual(11);
    expect(width).toBeGreaterThanOrEqual(10);
  });
});
