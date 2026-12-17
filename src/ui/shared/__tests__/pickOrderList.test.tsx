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

// The pick-and-order list (the Columns dialog's list,
// consistent with the manager's onboarding): a list view with hairlines only between rows, the grip and then the check at each row's end; a
// drag on the row or the arrow keys on its grip set the order.
import React, { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { DIVIDER_BELOW } from '../../foundation/Divider.tsx';
import { ACC_GRID_ROW, ACC_HOVER_LAYER } from '../hoverInk.ts';
import { PickOrderList, type PickOrderItem } from '../../../platform/shared/PickOrderList.tsx';
import { ACC_AGENTS_COLS_DIALOG_LIST, ACC_STATUS_MOVE_HINT, ACC_STATUS_MOVE_TIP } from '../../../copy.ts';

const ITEMS: PickOrderItem[] = [
  { key: 'a', label: 'Alpha', meta: '10' },
  { key: 'b', label: 'Beta' },
  { key: 'c', label: 'Gamma' },
  { key: 'd', label: 'Delta' },
];

/** A host that keeps the order and the picks, as the edit dialog does. */
const Host: React.FC<{ onReorder: (keys: string[], moved: string) => void }> = ({ onReorder }) => {
  const [order, setOrder] = useState(ITEMS.map((i) => i.key));
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set(['a', 'b']));
  return (
    <PickOrderList
      id="p"
      label={ACC_AGENTS_COLS_DIALOG_LIST}
      items={order.map((k) => ITEMS.find((i) => i.key === k)!)}
      picked={picked}
      onToggle={(k, on) =>
        setPicked((prev) => {
          const next = new Set(prev);
          if (on) next.add(k);
          else next.delete(k);
          return next;
        })
      }
      onReorder={(keys, moved) => {
        onReorder(keys, moved);
        setOrder(keys);
      }}
    />
  );
};

const draw = (onReorder: (keys: string[], moved: string) => void = () => {}) =>
  render(
    <ThemeProvider>
      <Host onReorder={onReorder} />
    </ThemeProvider>,
  );

const order = () => [...document.querySelectorAll('[data-pick-option]')].map((li) => li.getAttribute('data-pick-option'));
const option = (k: string) => document.querySelector<HTMLElement>(`[data-pick-option="${k}"]`)!;
const row = (k: string) => document.querySelector<HTMLElement>(`[data-pick-row="${k}"]`)!;
const nameOf = (k: string) => row(k).querySelector<HTMLElement>('[data-pick-label]')!;
const grip = (k: string) => document.getElementById(`p-move-${k}`)!;
const box = (k: string) => document.getElementById(`p-${k}`) as HTMLInputElement;
const live = () => document.querySelector('[data-pick-live]')!.textContent;
const lifted = () => document.querySelector('[data-pick-lifted]');

// Rows 48px tall, 4px apart, the list at the window's origin.
const STEP = 52;
const indexOf = (el: Element) => [...(el.parentElement?.children ?? [])].indexOf(el);
const optionOf = (el: Element) => el.closest('[data-pick-option]');
const offsets = {
  offsetTop: (el: HTMLElement) => (el.matches('[data-pick-option]') ? indexOf(el) * STEP : 0),
  offsetHeight: (el: HTMLElement) => (el.matches('[data-pick-option]') ? 48 : 0),
};
const saved = Object.fromEntries(Object.keys(offsets).map((k) => [k, Object.getOwnPropertyDescriptor(HTMLElement.prototype, k)]));
const pointer = { pointerId: 1, pointerType: 'mouse', button: 0 };
const flushFrames = () => act(() => new Promise<void>((r) => requestAnimationFrame(() => r())));
const midOf = (i: number) => i * STEP + 24;

beforeEach(() => {
  for (const [k, get] of Object.entries(offsets))
    Object.defineProperty(HTMLElement.prototype, k, {
      configurable: true,
      get() {
        return get(this as HTMLElement);
      },
    });
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const li = optionOf(this);
    const top = li ? indexOf(li) * STEP : 0;
    const height = li ? 48 : 0;
    return { x: 0, y: top, left: 0, top, width: li ? 372 : 0, height, right: li ? 372 : 0, bottom: top + height, toJSON: () => ({}) } as DOMRect;
  });
});
afterEach(() => {
  for (const [k, d] of Object.entries(saved)) if (d) Object.defineProperty(HTMLElement.prototype, k, d);
  vi.restoreAllMocks();
  document.documentElement.classList.remove('cursor-grabbing');
});

/** Presses row `k`'s name and drags it to the middle of slot `to`. */
const dragName = async (k: string, from: number, to: number) => {
  fireEvent.pointerDown(nameOf(k), { ...pointer, clientX: 100, clientY: midOf(from) });
  fireEvent.pointerMove(document.body, { ...pointer, clientX: 100, clientY: midOf(from) + 3 });
  expect(lifted()).toBeNull();
  fireEvent.pointerMove(document.body, { ...pointer, clientX: 100, clientY: midOf(to) });
  await flushFrames();
};

describe('AccPickOrderList', () => {
  it('draws each option as a list row: its name, then the grip, then the check at the end, hairlines only between rows', () => {
    draw();
    expect(order()).toEqual(['a', 'b', 'c', 'd']);
    for (const li of document.querySelectorAll('[data-pick-option]')) {
      const controls = [...li.querySelectorAll('button, input')];
      expect(controls.map((c) => c.tagName)).toEqual(['BUTTON', 'INPUT']);
      expect(li.querySelector('label')!.compareDocumentPosition(controls[0]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
    // The figure sits after the name, inside the label, so the check reads both.
    expect(screen.getByRole('checkbox', { name: /Alpha\s*10/ })).toBe(box('a'));
    expect(box('a').checked).toBe(true);
    expect(box('c').checked).toBe(false);
    // Checked names rest in full ink, the others muted.
    expect(nameOf('a').className).toContain('text-ui-on-surface');
    expect(nameOf('a').className).not.toContain('text-ui-on-surface-variant');
    expect(nameOf('c').className).toContain('text-ui-on-surface-variant');
    // A list, not cards: no row draws a surface or an edge; the divider owner draws a line under every row but the last.
    for (const k of ['a', 'b', 'c', 'd']) expect(row(k).className).not.toMatch(/(?:^|\s)(?:bg-ui-surface|ring-|rounded-card)/);
    for (const k of ['a', 'b', 'c']) expect(option(k).className).toContain(DIVIDER_BELOW);
    expect(option('d').className).not.toContain('acc-line-below');
    // A row acts: the state layer on hover and press, hiding the two hairlines it touches.
    expect(row('a').className).toContain(ACC_HOVER_LAYER);
    expect(row('a').className).toContain(ACC_GRID_ROW);
    // The UI kit one-line list item (48px read too cramped, 64px too loose): 56px, the name in Body L, a figure in Body M muted on the name's baseline.
    expect(row('a').className).toContain('min-h-14');
    expect(nameOf('a').closest('label')!.className).toMatch(/(?:^|\s)body-large(?:\s|$)/);
    expect(nameOf('a').closest('label')!.className).toContain('items-baseline');
    const figure = row('a').querySelector('[data-pick-meta]')!;
    expect(figure.textContent).toBe('10');
    expect(figure.className).toMatch(/(?:^|\s)body-medium(?:\s|$)/);
    expect(figure.className).toContain('text-ui-on-surface-variant');
    // The grip: the icon system's six dots, named for its row, its hint naming both ways to move.
    expect(grip('a')).toHaveAccessibleName('Move Alpha');
    expect(grip('a')).toHaveAccessibleDescription(ACC_STATUS_MOVE_HINT);
    expect(grip('a').textContent).toBe('drag_indicator');
  });

  it('names the grip in the kit tooltip on hover and on keyboard focus, as every grip does (`[icon tooltip]`)', () => {
    draw();
    expect(screen.queryByRole('tooltip')).toBeNull();
    fireEvent.mouseEnter(grip('a'));
    expect(screen.getByRole('tooltip')).toHaveTextContent(ACC_STATUS_MOVE_TIP);
    // The tip says the gesture; the name stays the row's, and the hint stays in the description beside the tip.
    expect(grip('a')).toHaveAccessibleName('Move Alpha');
    expect(grip('a').getAttribute('aria-describedby')).toContain(screen.getByRole('tooltip').id);
    fireEvent.mouseLeave(grip('a'));
    expect(screen.queryByRole('tooltip')).toBeNull();
    fireEvent.keyDown(window, { key: 'Tab' });
    act(() => grip('b').focus());
    expect(screen.getByRole('tooltip')).toHaveTextContent(ACC_STATUS_MOVE_TIP);
    act(() => grip('b').blur());
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('moves a row with the arrow keys, Home and End, keeping focus on its grip and naming the new place', () => {
    const onReorder = vi.fn();
    draw(onReorder);
    act(() => grip('a').focus());
    fireEvent.keyDown(grip('a'), { key: 'ArrowDown' });
    expect(onReorder).toHaveBeenLastCalledWith(['b', 'a', 'c', 'd'], 'a');
    expect(order()).toEqual(['b', 'a', 'c', 'd']);
    expect(document.activeElement).toBe(grip('a'));
    expect(live()).toBe('Alpha moved to 2 of 4');
    fireEvent.keyDown(grip('a'), { key: 'End' });
    expect(order()).toEqual(['b', 'c', 'd', 'a']);
    fireEvent.keyDown(grip('a'), { key: 'Home' });
    expect(order()).toEqual(['a', 'b', 'c', 'd']);
    expect(document.activeElement).toBe(grip('a'));
    onReorder.mockClear();
    fireEvent.keyDown(grip('a'), { key: 'ArrowUp' });
    fireEvent.keyDown(grip('d'), { key: 'ArrowDown' });
    expect(onReorder).not.toHaveBeenCalled();
  });

  it('drags a row by its name past 6px: a lifted copy follows, the slot opens, the drop commits, the click after it toggles nothing', async () => {
    const onReorder = vi.fn();
    draw(onReorder);
    await dragName('a', 0, 2);
    expect(lifted()).toBeTruthy();
    expect(document.documentElement.classList.contains('cursor-grabbing')).toBe(true);
    expect(order()).toEqual(['b', 'c', 'a', 'd']);
    // The held row keeps its slot, drawn by the copy; no row lights under the pointer while one is held.
    expect(row('a').className).toContain('opacity-0');
    expect(row('b').className).not.toContain(ACC_GRID_ROW);
    expect(row('b').className).not.toContain('hover:bg-ui-state-hover');
    // The line follows the order: under every row but the new last.
    expect(option('d').className).not.toContain('acc-line-below');
    expect(option('a').className).toContain(DIVIDER_BELOW);
    expect(onReorder).not.toHaveBeenCalled();
    fireEvent.pointerUp(document.body, { ...pointer, clientX: 100, clientY: midOf(2) });
    expect(onReorder).toHaveBeenCalledWith(['b', 'c', 'a', 'd'], 'a');
    expect(lifted()).toBeNull();
    expect(live()).toBe('Alpha moved to 3 of 4');
    expect(row('b').className).toContain(ACC_GRID_ROW);
    fireEvent.click(nameOf('a'));
    expect(box('a').checked).toBe(true);
  });

  it('puts a held row back on Escape and keeps the key from the dialog around it', async () => {
    const onReorder = vi.fn();
    const outer = vi.fn();
    document.addEventListener('keydown', outer);
    draw(onReorder);
    await dragName('b', 1, 3);
    expect(order()).toEqual(['a', 'c', 'd', 'b']);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(order()).toEqual(['a', 'b', 'c', 'd']);
    expect(lifted()).toBeNull();
    expect(outer).not.toHaveBeenCalled();
    fireEvent.pointerUp(document.body, { ...pointer, clientX: 100, clientY: midOf(3) });
    expect(onReorder).not.toHaveBeenCalled();
    document.removeEventListener('keydown', outer);
  });

  it('starts a touch drag from the grip only, so a swipe on a row scrolls', async () => {
    draw();
    // A real finger's first touch is primary (the SDK refuses a second finger).
    const touch = { ...pointer, pointerType: 'touch', isPrimary: true };
    fireEvent.pointerDown(nameOf('a'), { ...touch, clientX: 100, clientY: midOf(0) });
    fireEvent.pointerMove(document.body, { ...touch, clientX: 100, clientY: midOf(2) });
    expect(lifted()).toBeNull();
    fireEvent.pointerUp(document.body, { ...touch, clientX: 100, clientY: midOf(2) });
    fireEvent.pointerDown(grip('a'), { ...touch, clientX: 340, clientY: midOf(0) });
    fireEvent.pointerMove(document.body, { ...touch, clientX: 340, clientY: midOf(2) });
    expect(lifted()).toBeTruthy();
    fireEvent.pointerUp(document.body, { ...touch, clientX: 340, clientY: midOf(2) });
    expect(lifted()).toBeNull();
    // The release swallows the click it sends until the task ends, as a browser's would.
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

  it('toggles from the name or the check, never from the grip', () => {
    draw();
    fireEvent.click(nameOf('c'));
    expect(box('c').checked).toBe(true);
    fireEvent.click(box('c'));
    expect(box('c').checked).toBe(false);
    fireEvent.click(grip('c'));
    expect(box('c').checked).toBe(false);
  });
});

// The owner's own contracts for two optional props: `locked`, a row that cannot be picked up
// but moves aside for the others (Builder's Agents on the band's ground, in place of a row fixed at the
// list's end), and `removeIcon`, the glyph of a row's Remove.
const LockedHost: React.FC<{ onReorder: (keys: string[], moved: string) => void; onRemove?: (k: string) => void }> = ({ onReorder, onRemove }) => {
  const [order, setOrder] = useState(['a', 'b', 'c', 'd']);
  const items: PickOrderItem[] = [
    { key: 'a', label: 'Alpha', removeLabel: 'Delete Alpha', removeIcon: 'delete' },
    { key: 'b', label: 'Beta', removeLabel: 'Remove Beta' },
    { key: 'c', label: 'Gamma' },
    { key: 'd', label: 'Delta' },
  ];
  return (
    <PickOrderList
      id="p"
      label={ACC_AGENTS_COLS_DIALOG_LIST}
      items={order.map((k) => items.find((i) => i.key === k)!)}
      picked={new Set(['a', 'c'])}
      onToggle={() => {}}
      onRemove={onRemove}
      locked={['c']}
      onReorder={(keys, moved) => {
        onReorder(keys, moved);
        setOrder(keys);
      }}
    />
  );
};
const drawLocked = (onReorder: (keys: string[], moved: string) => void = () => {}, onRemove?: (k: string) => void) =>
  render(
    <ThemeProvider>
      <LockedHost onReorder={onReorder} onRemove={onRemove} />
    </ThemeProvider>,
  );

describe('AccPickOrderList locked and removeIcon', () => {
  it('draws a locked row in the list’s order with its check and no grip slot', () => {
    drawLocked();
    expect(order()).toEqual(['a', 'b', 'c', 'd']);
    expect(row('c').hasAttribute('data-pick-locked')).toBe(true);
    expect(row('c').querySelector('[data-pick-grip-slot], [data-pick-grip]')).toBeNull();
    expect(document.getElementById('p-move-c')).toBeNull();
    expect(box('c').checked).toBe(true);
    expect(row('d').querySelector('[data-pick-grip]')).toBeTruthy();
    // Hairlines between rows only: the locked row in the middle has one under it, the last row none.
    const hairline = DIVIDER_BELOW.split(' ')[0]!;
    expect(option('c').className).toContain(hairline);
    expect(option('d').className).not.toContain(hairline);
  });

  it('moves a row past the locked one by keys in both directions; the locked row moves aside', () => {
    const onReorder = vi.fn();
    drawLocked(onReorder);
    act(() => grip('b').focus());
    fireEvent.keyDown(grip('b'), { key: 'ArrowDown' });
    expect(onReorder).toHaveBeenLastCalledWith(['a', 'c', 'b', 'd'], 'b');
    expect(order()).toEqual(['a', 'c', 'b', 'd']);
    fireEvent.keyDown(grip('b'), { key: 'ArrowUp' });
    expect(order()).toEqual(['a', 'b', 'c', 'd']);
    act(() => grip('d').focus());
    fireEvent.keyDown(grip('d'), { key: 'Home' });
    expect(onReorder).toHaveBeenLastCalledWith(['d', 'a', 'b', 'c'], 'd');
  });

  it('never lifts the locked row: a drag on it moves nothing', async () => {
    const onReorder = vi.fn();
    drawLocked(onReorder);
    fireEvent.pointerDown(nameOf('c'), { ...pointer, clientX: 100, clientY: midOf(2) });
    fireEvent.pointerMove(document.body, { ...pointer, clientX: 100, clientY: midOf(2) + 3 });
    fireEvent.pointerMove(document.body, { ...pointer, clientX: 100, clientY: midOf(0) });
    await flushFrames();
    expect(lifted()).toBeNull();
    fireEvent.pointerUp(document.body, { ...pointer, clientX: 100, clientY: midOf(0) });
    await flushFrames();
    expect(onReorder).not.toHaveBeenCalled();
    expect(order()).toEqual(['a', 'b', 'c', 'd']);
  });

  it('drops a dragged row past the locked one', async () => {
    const onReorder = vi.fn();
    drawLocked(onReorder);
    await dragName('a', 0, 3);
    fireEvent.pointerUp(document.body, { ...pointer, clientX: 100, clientY: midOf(3) });
    await flushFrames();
    expect(order().at(-1)).toBe('a');
    expect(onReorder.mock.calls.at(-1)?.[0]).toEqual(['b', 'c', 'd', 'a']);
  });

  it('draws a row’s Remove with its own glyph, `close` by default, named by its label', () => {
    const onRemove = vi.fn();
    drawLocked(() => {}, onRemove);
    const del = screen.getByRole('button', { name: 'Delete Alpha' });
    expect(del.textContent).toBe('delete');
    expect(screen.getByRole('button', { name: 'Remove Beta' }).textContent).toBe('close');
    expect(row('c').querySelector('[data-pick-remove]')).toBeNull();
    fireEvent.click(del);
    expect(onRemove).toHaveBeenCalledWith('a');
  });

  it('draws an optional row Edit action before Remove and calls onEdit without toggling the check', () => {
    const onEdit = vi.fn();
    const onToggle = vi.fn();
    render(
      <ThemeProvider>
        <PickOrderList
          id="pe"
          label={ACC_AGENTS_COLS_DIALOG_LIST}
          items={[
            { key: 'a', label: 'Alpha', editLabel: 'Configure Alpha', removeLabel: 'Remove Alpha' },
            { key: 'b', label: 'Beta' },
          ]}
          picked={new Set(['a'])}
          onToggle={onToggle}
          onReorder={() => {}}
          onEdit={onEdit}
          onRemove={() => {}}
        />
      </ThemeProvider>,
    );
    const edit = screen.getByRole('button', { name: 'Configure Alpha' });
    expect(edit.textContent).toBe('edit');
    expect(row('b').querySelector('[data-pick-edit]')).toBeNull();
    fireEvent.click(edit);
    expect(onEdit).toHaveBeenCalledWith('a');
    expect(onToggle).not.toHaveBeenCalled();
  });
});
