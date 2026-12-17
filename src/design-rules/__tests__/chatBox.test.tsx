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

// Guards the chat box (shared/accComposer.ts, ../AGENTS.md "Chat threads", "Elevation: one ladder"): the Playground's
// composer is the design layer's (:3080) two-row PromptInput (`[composer from design layer]`), a level 2 float
// (the raised edge and the UI kit elevation 1 halo, `shadow-ui-1`, not the legacy two-layer drop shadow). It
// replaced the compact 52px single-row composer (user call 2026-10-30) on 2026-11-15.
import React from 'react';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { PromptInput } from '../../ui/prompt/PromptInput.tsx';
import { ACC_COMPOSER } from '../../ui/shared/composer.ts';
import { ACC_ELEVATION, ACC_RAISED_EDGE } from '../../ui/shared/elevation.ts';
import { SRC, REPO } from '../../../test/sourceIndex.ts';

afterEach(cleanup);

const ROOT = SRC;

/** Every page that renders a chat box, and its chrome. */
const CHAT_BOX_SOURCES: [string, 'ACC_COMPOSER'][] = [['features/playground/PlaygroundComposer.tsx', 'ACC_COMPOSER']];

function pill(ui: React.ReactElement): HTMLElement {
  const { container } = render(<MemoryRouter>{ui}</MemoryRouter>);
  const el = container.querySelector<HTMLElement>('[data-composer-pill]');
  if (!el) throw new Error('no composer pill rendered');
  return el;
}

describe('chat box', () => {
  it.each([
    ['the Playground box', ACC_COMPOSER],
    ['a bare box', {}],
  ])('with submitDisabled, %s keeps the draft: Send stays focusable but aria-disabled, and click or Enter sends nothing', (_name, props) => {
    const onSubmit = vi.fn();
    const el = pill(<PromptInput {...props} value="hello" submitDisabled="Wait" onSubmit={onSubmit} />);
    const send = el.querySelector<HTMLButtonElement>('button[aria-label="Send prompt"]')!;
    expect(send.disabled).toBe(false);
    expect(send.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(send);
    const field = el.querySelector('textarea')!;
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(onSubmit).not.toHaveBeenCalled();
    expect(field.value).toBe('hello');
  });

  it('with submitDisabled, Enter doesn’t stop a running turn', () => {
    const onCancel = vi.fn();
    const el = pill(<PromptInput {...ACC_COMPOSER} value="" loading submitDisabled="Wait" onCancel={onCancel} onSubmit={() => {}} />);
    fireEvent.keyDown(el.querySelector('textarea')!, { key: 'Enter' });
    expect(onCancel).not.toHaveBeenCalled();
  });

  it('pins the chrome', () => {
    expect(ACC_COMPOSER).toEqual({
      appearance: 'on-surface',
      elevation: 'none',
      fieldInset: 'card',
      // No expand button: overflowing text scrolls in place (user call 2026-10-13, from the CUJ prototype).
      hideExpandButton: true,
      // Level 2 (Oct 15): the raised edge every level above the page shares, plus the halo. `acc-composer`
      // (index.css, `[composer type]`): UI kit Body L for the typed text and the placeholder.
      className: `acc-composer !rounded-extra-large ${ACC_RAISED_EDGE}`,
    });
  });

  it('is the two-row composer: 118px at rest, the text 24px in on the "+" glyph’s edge, 42px controls, Send in accent', () => {
    const el = pill(<PromptInput {...ACC_COMPOSER} addMenu={{ content: () => null }} onSubmit={() => {}} />);
    expect(el.className.split(/\s+/)).toContain('min-h-[118px]');
    const field = el.querySelector('textarea')?.closest('.pb-\\[61px\\]') as HTMLElement;
    expect(field.className).toContain('px-6');
    expect(field.className).not.toContain('px-4');
    for (const label of ['Add', 'Use microphone', 'Send prompt']) {
      const button = el.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
      // The size comes from the composer control's owner (`ComposerIconButton`), not a `!w-`/`!h-` override.
      const classes = button?.className.split(/\s+/) ?? [];
      expect(classes, label).toEqual(expect.arrayContaining(['w-[42px]', 'h-[42px]']));
      expect(classes.filter((c) => /^!?[wh]-\[\d+px\]$/.test(c) && !/^[wh]-\[42px\]$/.test(c)), label).toEqual([]);
    }
    // Send rests in accent and enabled, as on the design layer; an empty send does nothing (`handleSend`).
    expect(el.querySelector<HTMLButtonElement>('button[aria-label="Send prompt"]')?.disabled).toBe(false);
  });

  it('puts a host’s control before the mic', () => {
    const el = pill(<PromptInput {...ACC_COMPOSER} trailingAccessory={<button type="button" data-host-control="" />} onSubmit={() => {}} />);
    const buttons = [...el.querySelectorAll('button')];
    const host = buttons.findIndex((b) => b.hasAttribute('data-host-control'));
    expect(host).toBeGreaterThanOrEqual(0);
    expect(host).toBeLessThan(buttons.findIndex((b) => b.getAttribute('aria-label') === 'Use microphone'));
  });

  it('floats at elevation 1 with no drop shadow and no border (its edge is the raised edge layer)', () => {
    const el = pill(<PromptInput {...ACC_COMPOSER} onSubmit={() => {}} />);
    const classes = el.className.split(/\s+/);
    expect(classes).toEqual(expect.arrayContaining([ACC_ELEVATION.float, 'bg-ui-surface-bright', '!rounded-extra-large']));
    expect(classes.filter((c) => /^(border|shadow-)/.test(c) && c !== ACC_ELEVATION.float)).toEqual([]);
    expect(el.style.boxShadow).toBe('');
  });

  it('still tells the legacy standard shadow apart (self-check)', () => {
    const el = pill(<PromptInput appearance="on-surface" onSubmit={() => {}} />);
    expect(el.className).not.toContain(ACC_ELEVATION.float);
    expect(el.style.boxShadow).toContain('var(--sys-color-elevation-1)');
  });

  it('is the chrome of every chat box, with nothing overriding it', () => {
    const offenders: string[] = [];
    for (const [file, chrome] of CHAT_BOX_SOURCES) {
      const src = fs.readFileSync(path.join(ROOT, file), 'utf8');
      const tags = [...src.matchAll(/<PromptInput\b[\s\S]*?\n\s*\/>/g)].map((m) => m[0]);
      if (tags.length === 0) offenders.push(`${file}: no PromptInput`);
      for (const tag of tags) {
        if (!tag.includes(`{...${chrome}}`)) offenders.push(`${file}: missing {...${chrome}}`);
        const own = tag.match(/^\s*(variant|compact|appearance|elevation|fieldInset|className)=/m);
        if (own) offenders.push(`${file}: sets ${own[1]} itself`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('types the text and the placeholder in the UI kit Body L, the prompt input\u2019s field type, the placeholder muted (Nov 6)', () => {
    // `[composer type]` on the design layer, adopted here with the composer (`[composer from design layer]`):
    // App builder's composer and the UI kit prompt input type Body L, 17/24 w400 wdth 92. It replaces Body M (Oct 30).
    const css = fs.readFileSync(path.join(REPO, 'index.css'), 'utf8');
    const at = css.indexOf('.acc-composer textarea,');
    const rule = css.slice(at, css.indexOf('}', at));
    expect(rule).toContain('.acc-composer textarea::placeholder');
    for (const decl of ['font-size: var(--Font-size-Body-L, 17px)', 'line-height: var(--Line-height-Body-L, 24px)', 'font-weight: 400', "'wdth' 92, 'wght' 400"]) {
      expect(rule).toContain(decl);
    }
    // Never Input M (20/24 w375) or Body M (15/20) on the composer.
    for (const decl of ['font-size: 20px', 'font-weight: 375', "'ROND' 20", 'Font-size-Body-M']) expect(rule).not.toContain(decl);
    const ph = css.slice(css.lastIndexOf('.acc-composer textarea::placeholder {'));
    expect(ph.slice(0, ph.indexOf('}'))).toContain('color: var(--sys-color-on-surface-variant)');
  });
});
