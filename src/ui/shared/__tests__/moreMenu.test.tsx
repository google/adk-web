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

// The overflow menu's owner (`AccMoreMenu`): every row carries its menu role, since `MenuItem` draws a plain button; a
// pick-one row (`radio`) shows the UI kit check on the checked choice while the menu still opens on its first row;
// a pick hands the click to the host and focus back to More.
import React from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MotionGlobalConfig } from 'framer-motion';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { TOOLTIP_MORE, TOOLTIP_MORE_OPTIONS, accViewTabMore } from '../../../copy.ts';
import { ACC_INLINE_ACTION } from '../HeaderIconButton.tsx';
import { MoreMenu, type MoreMenuItem } from '../MoreMenu.tsx';

const byItem = (id: string) => document.querySelector<HTMLElement>(`[data-acc-menu-item="${id}"]`)!;
const draw = (items: MoreMenuItem[]) =>
  render(
    <ThemeProvider>
      <MoreMenu idPrefix="t" label={TOOLTIP_MORE_OPTIONS} items={items} />
    </ThemeProvider>,
  );
const open = async () => {
  act(() => {
    fireEvent.click(document.getElementById('t-more')!, { detail: 1 });
  });
  await waitFor(() => expect(document.getElementById('t-more-menu')).not.toBeNull());
};

beforeAll(() => {
  MotionGlobalConfig.skipAnimations = true;
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('AccMoreMenu', () => {
  it('gives every row its menu role and the checked choice the UI kit check', async () => {
    draw([
      { id: 'a', label: 'Act', icon: 'check', onSelect: () => {} },
      { type: 'divider', id: 'd' },
      { type: 'radio', id: 'yes', label: 'Yes', checked: true, onSelect: () => {} },
      { type: 'radio', id: 'no', label: 'No', checked: false, onSelect: () => {} },
      { type: 'toggle', id: 'tg', label: 'Toggle', checked: false, onCheckedChange: () => {} },
    ]);
    expect(document.getElementById('t-more')).toHaveAccessibleName(TOOLTIP_MORE_OPTIONS);
    await open();
    expect(['a', 'yes', 'no', 'tg'].map((id) => byItem(id).getAttribute('role'))).toEqual(['menuitem', 'menuitemradio', 'menuitemradio', 'menuitemcheckbox']);
    expect(byItem('yes')).toHaveAttribute('aria-checked', 'true');
    expect(byItem('yes').textContent).toBe('Yescheck');
    expect(byItem('no')).toHaveAttribute('aria-checked', 'false');
    expect(byItem('no').textContent).toBe('No');
    expect(byItem('yes')).not.toHaveAttribute('data-selected');
    await waitFor(() => expect(document.activeElement).toBe(byItem('a')));
  });

  it('hands a pick its click, so a host tells the keyboard (detail 0) from a pointer, then closes back onto More', async () => {
    const act1 = vi.fn();
    const pick = vi.fn();
    draw([
      { id: 'a', label: 'Act', onSelect: (e) => act1(e.detail) },
      { type: 'radio', id: 'yes', label: 'Yes', checked: false, onSelect: (e) => pick(e.detail) },
    ]);
    await open();
    act(() => {
      fireEvent.click(byItem('yes'), { detail: 1 });
    });
    expect(pick).toHaveBeenCalledWith(1);
    await waitFor(() => expect(document.getElementById('t-more-menu')).toBeNull());
    expect(document.activeElement?.id).toBe('t-more');
    await open();
    act(() => {
      fireEvent.click(byItem('a'), { detail: 0 });
    });
    expect(act1).toHaveBeenCalledWith(0);
  });

  it('draws a toggle as one button (no nested switch), flips on click, stays open, and every row is one tab stop', async () => {
    const flip = vi.fn();
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    draw([
      { type: 'toggle', id: 'a', label: 'A', checked: true, onCheckedChange: flip },
      { type: 'toggle', id: 'b', label: 'B', checked: false, onCheckedChange: () => {} },
      { type: 'toggle', id: 'c', label: 'C', checked: false, onCheckedChange: () => {} },
    ]);
    await open();
    expect(byItem('a').querySelector('button, [role="switch"]')).toBeNull();
    expect(byItem('a')).toHaveAttribute('aria-checked', 'true');
    // The arrow keys walk the menu's buttons (jsdom has no layout to run that walk), so every row must be exactly one: no second stop inside it.
    expect(document.getElementById('t-more-menu')!.querySelectorAll('button')).toHaveLength(3);
    fireEvent.click(byItem('a'));
    expect(flip).toHaveBeenCalledWith(false);
    expect(byItem('a')).toBeTruthy();
    expect(err.mock.calls.flat().join(' ')).not.toMatch(/descendant of <button>|cannot be a descendant/);
    err.mockRestore();
  });
});

describe('a choice submenu and the inline look (a view tab’s menu, Phil 2026-12-05)', () => {
  it('draws a submenu with a value as the Theme row: the pick muted before the chevron, the choices checked by pick', async () => {
    const picked: string[] = [];
    draw([
      { id: 'edit', label: 'Edit', icon: 'edit', onSelect: () => {} },
      {
        type: 'submenu',
        id: 'environment',
        label: 'Environment',
        icon: 'layers',
        value: 'All',
        items: [
          { type: 'radio', id: 'environment-all', label: 'All environments', checked: true, onSelect: () => picked.push('all') },
          { type: 'radio', id: 'environment-prod', label: 'Production', checked: false, onSelect: () => picked.push('prod') },
        ],
      },
    ]);
    await open();
    const row = document.getElementById('environment')!;
    expect(row.getAttribute('role')).toBe('menuitem');
    expect(row.getAttribute('aria-haspopup')).toBe('menu');
    expect(row.textContent).toContain('All');
    act(() => {
      fireEvent.click(row);
    });
    // The choices are the Theme row's own (`GearChoice`, code review L5): the radio is the row the Settings menu draws.
    const choice = (id: string) => document.getElementById(id)!;
    await waitFor(() => expect(choice('environment-prod')).toBeTruthy());
    expect(choice('environment-all')).toHaveAttribute('aria-checked', 'true');
    expect(choice('environment-prod').getAttribute('role')).toBe('menuitemradio');
    expect(choice('environment-prod').closest('[data-acc-menu-item]')).toBe(byItem('environment-prod'));
    act(() => {
      fireEvent.click(choice('environment-prod'));
    });
    expect(picked).toEqual(['prod']);
    await waitFor(() => expect(document.getElementById('t-more-menu')).toBeNull());
  });

  it('hands a choice the press itself, and a disabled choice takes no pick (the row is the choice, with no box around it)', async () => {
    const picked: number[] = [];
    draw([
      {
        type: 'submenu',
        id: 'environment',
        label: 'Environment',
        value: 'All',
        items: [
          { type: 'radio', id: 'environment-all', label: 'All environments', checked: true, onSelect: (e) => picked.push(e.detail) },
          { type: 'radio', id: 'environment-prod', label: 'Production', checked: false, disabled: true, onSelect: () => picked.push(-1) },
        ],
      },
    ]);
    await open();
    act(() => {
      fireEvent.click(document.getElementById('environment')!);
    });
    await waitFor(() => expect(document.getElementById('environment-prod')).toBeTruthy());
    const prod = document.getElementById('environment-prod')!;
    // The hook sits on the row itself: no wrapper box.
    expect(prod).toBe(byItem('environment-prod'));
    expect(prod).toHaveAttribute('aria-disabled', 'true');
    act(() => {
      fireEvent.click(prod, { detail: 1 });
    });
    expect(picked).toEqual([]);
    expect(document.getElementById('t-more-menu')).not.toBeNull();
    act(() => {
      fireEvent.click(document.getElementById('environment-all')!, { detail: 1 });
    });
    expect(picked).toEqual([1]);
  });

  it('draws the inline trigger through the icon button owner: no circle, muted at rest, a 36px reach', async () => {
    render(
      <ThemeProvider>
        <MoreMenu idPrefix="t" label={accViewTabMore('Ops')} look="inline" align="start" items={[{ id: 'a', label: 'Act', onSelect: () => {} }]} />
      </ThemeProvider>,
    );
    const trigger = document.getElementById('t-more')!;
    expect(trigger).toHaveAccessibleName(accViewTabMore('Ops'));
    const cls = trigger.className.split(/\s+/);
    // `HeaderIconButton look="inline"` (code review M2): its class, its touch reach, no state layer or fill.
    expect(cls).toEqual(expect.arrayContaining(ACC_INLINE_ACTION.split(' ')));
    expect(cls).toEqual(expect.arrayContaining(['w-5', 'h-9', 'text-ui-on-surface-variant', 'hover:text-ui-on-surface', 'aria-expanded:text-ui-on-surface', 'after:w-9', 'acc-touch-coarse']));
    expect(cls.some((c) => /(^|:)bg-/.test(c) || c === 'ui-state-layer')).toBe(false);
    fireEvent.mouseEnter(trigger);
    expect(await screen.findByRole('tooltip')).toHaveTextContent(TOOLTIP_MORE);
    await open();
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
  });

  it('opens under the anchor it is given, its start on the anchor’s start, not under its own trigger (code review L10)', async () => {
    const anchor = document.createElement('div');
    document.body.append(anchor);
    const rect = (left: number, top: number, width: number, height: number) =>
      ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) }) as DOMRect;
    vi.spyOn(anchor, 'getBoundingClientRect').mockReturnValue(rect(300, 100, 120, 40));
    render(
      <ThemeProvider>
        <MoreMenu idPrefix="t" label={accViewTabMore('Ops')} look="inline" align="start" anchor={() => anchor} items={[{ id: 'a', label: 'Act', onSelect: () => {} }]} />
      </ThemeProvider>,
    );
    vi.spyOn(document.getElementById('t-more')!, 'getBoundingClientRect').mockReturnValue(rect(20, 600, 20, 36));
    await open();
    const placed = () => {
      let el: HTMLElement | null = document.getElementById('t-more-menu');
      while (el && !el.style.top) el = el.parentElement;
      return el;
    };
    await waitFor(() => expect(placed()).not.toBeNull());
    // Under the anchor (its bottom, 140, plus the menu's 6px gap), on its start edge (300): not near the trigger (20, 600).
    expect(parseFloat(placed()!.style.top)).toBe(146);
    expect(parseFloat(placed()!.style.left)).toBe(300);
    anchor.remove();
  });
});
