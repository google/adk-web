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

// The Homes' Key metrics the person can reorder (the handle replaces
// Change on hover). A grip on each card's corner: a press and 6px of travel lift the card and a ghost follows the pointer; the
// arrow keys move it one place with focus kept on the grip; a polite live region says where it landed.
import React, { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import { GripIcon, StatusGrid, gridMoveFrames, moveId, nearestSlot } from '../../../../platform/shared/calm/StatusGrid.tsx';
import { hasMaterialSymbol } from '../../../../styles/materialSymbolsSubset.ts';
import type { Status } from '../../../../platform/shared/calm/StatusCard.tsx';
import { statusFillOf } from '../groupFill.ts';
import { resetHoverQuietForTests } from '../../../tooltip/hoverQuiet.ts';
import { resetAccHoverForTests } from '../hover.ts';

// The original test/setup.ts resets the page's one hover slot and the scroll quiet after every test; ours does it here.
beforeEach(() => {
  resetHoverQuietForTests();
  resetAccHoverForTests();
});

const STATUSES: Status[] = [
  { id: 'k-tokens', title: 'Tokens this month', value: '13.4B', details: [{ label: 'Nov', value: '13.4B' }] },
  { id: 'k-spend', title: 'Spend this month', value: '$2.86k', details: [{ label: 'Nov', value: '$2.86k' }] },
  { id: 'k-active', title: 'Active deployments', value: '4', detail: 'of 4 cloud agents' },
];

/** A host that keeps the order, as the Homes' store does. */
const Host: React.FC<{ onReorder: (ids: string[]) => void }> = ({ onReorder }) => {
  const [order, setOrder] = useState(STATUSES.map((s) => s.id));
  return (
    <StatusGrid
      statuses={order.map((id) => STATUSES.find((s) => s.id === id)!)}
      onReorder={(ids) => {
        onReorder(ids);
        setOrder(ids);
      }}
    />
  );
};

// The grip's tooltip reads the theme, as in the app.
const draw = (onReorder: (ids: string[]) => void) =>
  render(
    <ThemeProvider>
      <Host onReorder={onReorder} />
    </ThemeProvider>,
  );

const order = () => [...document.querySelectorAll('[data-acc-status-item]')].map((li) => li.getAttribute('data-acc-status-item'));
const grip = (id: string) => document.getElementById(`${id}-move`)!;
const live = () => document.querySelector('[data-acc-status-live]')!.textContent;

// Three cards in one row, 300px wide and 12px apart; the grid at the window's origin.
const SLOT = 312;
const indexOf = (el: Element) => [...(el.parentElement?.children ?? [])].indexOf(el);
const offsets = {
  offsetLeft: (el: HTMLElement) => (el.matches('[data-acc-status-item]') ? indexOf(el) * SLOT : 0),
  offsetTop: () => 0,
  offsetWidth: (el: HTMLElement) => (el.matches('[data-acc-status-item]') ? 300 : 0),
  offsetHeight: (el: HTMLElement) => (el.matches('[data-acc-status-item]') ? 180 : 0),
};
const saved = Object.fromEntries(Object.keys(offsets).map((k) => [k, Object.getOwnPropertyDescriptor(HTMLElement.prototype, k)]));
const pointer = { pointerId: 1, pointerType: 'mouse', button: 0 };
const flushFrames = () => act(() => new Promise<void>((r) => requestAnimationFrame(() => r())));

beforeEach(() => {
  for (const [k, get] of Object.entries(offsets))
    Object.defineProperty(HTMLElement.prototype, k, {
      configurable: true,
      get() {
        return get(this as HTMLElement);
      },
    });
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const li = this.closest('[data-acc-status-item]');
    const x = li && this === li ? indexOf(li) * SLOT : 0;
    return { x, y: 0, left: x, top: 0, width: li ? 300 : 0, height: li ? 180 : 0, right: x + (li ? 300 : 0), bottom: li ? 180 : 0, toJSON: () => ({}) } as DOMRect;
  });
  Object.assign(Element.prototype, { setPointerCapture: vi.fn(), releasePointerCapture: vi.fn(), hasPointerCapture: vi.fn(() => true) });
});
afterEach(() => {
  for (const [k, d] of Object.entries(saved)) if (d) Object.defineProperty(HTMLElement.prototype, k, d);
  vi.restoreAllMocks();
  document.documentElement.classList.remove('cursor-grabbing');
});

describe('AccStatusGrid', () => {
  it('draws one card per status in order, each with a grip that takes the change’s corner on hover and focus', () => {
    draw(() => {});
    expect(order()).toEqual(['k-tokens', 'k-spend', 'k-active']);
    const g = grip('k-tokens');
    expect(g.tagName).toBe('BUTTON');
    expect(g).toHaveAccessibleName('Move Tokens this month');
    // The hint names both ways to move it.
    expect(g).toHaveAccessibleDescription('Drag, or press the arrow keys, to change the order.');
    // Transparent at rest; the pointer on the card or keyboard focus in it shows it.
    const handle = g.closest('[data-acc-status-handle]')!;
    for (const c of ['opacity-0', 'group-hover/acc-kpi:opacity-100', 'group-has-[:focus-visible]/acc-kpi:opacity-100']) expect(handle.className).toContain(c);
    // The grip is the icon system's six dots (`drag_indicator`), never a drawing.
    expect(g.querySelector('[data-acc-grip-glyph]')!.textContent).toBe('drag_indicator');
    expect(g.querySelector('svg')).toBeNull();
  });

  it('moves a card one place with the arrow keys, to the ends with Home and End, keeping focus on its grip', () => {
    const onReorder = vi.fn();
    draw(onReorder);
    act(() => grip('k-tokens').focus());
    fireEvent.keyDown(grip('k-tokens'), { key: 'ArrowRight' });
    expect(onReorder).toHaveBeenLastCalledWith(['k-spend', 'k-tokens', 'k-active']);
    expect(order()).toEqual(['k-spend', 'k-tokens', 'k-active']);
    expect(document.activeElement).toBe(grip('k-tokens'));
    expect(live()).toBe('Tokens this month moved to 2 of 3');
    fireEvent.keyDown(grip('k-tokens'), { key: 'End' });
    expect(order()).toEqual(['k-spend', 'k-active', 'k-tokens']);
    expect(document.activeElement).toBe(grip('k-tokens'));
    fireEvent.keyDown(grip('k-tokens'), { key: 'Home' });
    expect(order()).toEqual(['k-tokens', 'k-spend', 'k-active']);
    expect(live()).toBe('Tokens this month moved to 1 of 3');
    // Past either end nothing moves.
    onReorder.mockClear();
    fireEvent.keyDown(grip('k-tokens'), { key: 'ArrowLeft' });
    fireEvent.keyDown(grip('k-active'), { key: 'ArrowDown' });
    expect(onReorder).not.toHaveBeenCalled();
  });

  it('drags a card past 6px of travel: a ghost follows the pointer, the card holds its place at 40%, the drop commits', async () => {
    const onReorder = vi.fn();
    draw(onReorder);
    const g = grip('k-tokens');
    fireEvent.pointerDown(g, { ...pointer, clientX: 280, clientY: 20 });
    fireEvent.pointerMove(g, { ...pointer, clientX: 283, clientY: 21 });
    // Under the slop nothing lifts.
    expect(document.querySelector('[data-acc-status-ghost]')).toBeNull();
    fireEvent.pointerMove(g, { ...pointer, clientX: 300, clientY: 20 });
    const ghost = document.querySelector<HTMLElement>('[data-acc-status-ghost]')!;
    expect(ghost).toBeTruthy();
    expect(ghost.parentElement).toBe(document.body);
    // The ghost is the card on a float, out of the page's flow and the tab order.
    expect(ghost.className).toContain('!fixed');
    expect(ghost.querySelector('[aria-hidden="true"]')).toBeTruthy();
    expect(ghost.querySelector('button')).toBeNull();
    const source = document.querySelector('[data-acc-status-item="k-tokens"]')!;
    expect(source.getAttribute('data-acc-drag-source')).toBe('true');
    expect(source.className).toContain('opacity-0');
    expect(document.documentElement.classList.contains('cursor-grabbing')).toBe(true);
    // Over the last slot, the card takes it while the pointer is held.
    fireEvent.pointerMove(g, { ...pointer, clientX: 2 * SLOT + 150, clientY: 90 });
    await flushFrames();
    expect(order()).toEqual(['k-spend', 'k-active', 'k-tokens']);
    expect(onReorder).not.toHaveBeenCalled();
    fireEvent.pointerUp(g, { ...pointer, clientX: 2 * SLOT + 150, clientY: 90 });
    expect(onReorder).toHaveBeenCalledWith(['k-spend', 'k-active', 'k-tokens']);
    expect(live()).toBe('Tokens this month moved to 3 of 3');
    // With no animation to run, the ghost lands at once and the cursor comes back.
    await flushFrames();
    expect(document.querySelector('[data-acc-status-ghost]')).toBeNull();
    expect(document.documentElement.classList.contains('cursor-grabbing')).toBe(false);
    expect(document.querySelector('[data-acc-drag-source]')).toBeNull();
  });

  it('hears a drag on the window, so a card dragged later in the order still drops (`[key metrics]`)', async () => {
    // In a browser React moves the dragged card's own `li` when it goes later in the order, which drops the grip's
    // pointer capture: the moves and the release then land on whatever is under the pointer, not on the grip.
    const onReorder = vi.fn();
    draw(onReorder);
    fireEvent.pointerDown(grip('k-tokens'), { ...pointer, clientX: 280, clientY: 20 });
    fireEvent.pointerMove(document.body, { ...pointer, clientX: 300, clientY: 20 });
    fireEvent.pointerMove(document.body, { ...pointer, clientX: 2 * SLOT + 150, clientY: 90 });
    await flushFrames();
    expect(order()).toEqual(['k-spend', 'k-active', 'k-tokens']);
    fireEvent.pointerUp(document.body, { ...pointer, clientX: 2 * SLOT + 150, clientY: 90 });
    expect(onReorder).toHaveBeenCalledWith(['k-spend', 'k-active', 'k-tokens']);
    await flushFrames();
    expect(document.querySelector('[data-acc-status-ghost]')).toBeNull();
    // Once dropped, the window's moves move nothing.
    fireEvent.pointerMove(document.body, { ...pointer, clientX: 100, clientY: 90 });
    await flushFrames();
    expect(order()).toEqual(['k-spend', 'k-active', 'k-tokens']);
    expect(onReorder).toHaveBeenCalledTimes(1);
  });

  // Once a drag starts, all the rounded corners are the same: at rest each cell has its position's corners; from the frame the slop is passed to the release, every cell
  // and the ghost are the card corner all round; the drop gives each cell its new position's corners.
  it('holds every cell at the card corner while a card is dragged, and gives back each position’s corners on the drop', async () => {
    draw(() => {});
    const grid = () => document.querySelector<HTMLElement>('[data-acc-status-grid]')!;
    const classes = (el: Element) => el.className.split(/\s+/);
    const perCorner = (el: Element) => classes(el).filter((c) => /^(min-\[900px\]:|max-sm:)?rounded-(ss|se|es|ee)-/.test(c));
    const cellOf = (id: string) => document.getElementById(id)!;
    const atRest = (ids: string[]) => ids.forEach((id, i) => expect(perCorner(cellOf(id)), id).toEqual(statusFillOf(ids.length).cellCorners(i).split(' ')));
    const allRound = () => {
      expect(grid().getAttribute('data-acc-held')).toBe('true');
      for (const id of order()) {
        expect(perCorner(cellOf(id!)), id!).toEqual([]);
        expect(classes(cellOf(id!))).toContain('rounded-card');
      }
      const ghostCell = document.querySelector('[data-acc-status-ghost]')!.firstElementChild!;
      expect(perCorner(ghostCell)).toEqual([]);
      expect(classes(ghostCell)).toContain('rounded-card');
    };
    atRest(['k-tokens', 'k-spend', 'k-active']);
    const g = grip('k-tokens');
    fireEvent.pointerDown(g, { ...pointer, clientX: 280, clientY: 20 });
    fireEvent.pointerMove(g, { ...pointer, clientX: 283, clientY: 21 });
    // Under the slop nothing is held.
    expect(grid().hasAttribute('data-acc-held')).toBe(false);
    atRest(['k-tokens', 'k-spend', 'k-active']);
    fireEvent.pointerMove(g, { ...pointer, clientX: 300, clientY: 20 });
    allRound();
    // Over the last slot, held: the order changes and the corners stay the card corner.
    fireEvent.pointerMove(g, { ...pointer, clientX: 2 * SLOT + 150, clientY: 90 });
    await flushFrames();
    expect(order()).toEqual(['k-spend', 'k-active', 'k-tokens']);
    allRound();
    fireEvent.pointerUp(g, { ...pointer, clientX: 2 * SLOT + 150, clientY: 90 });
    expect(grid().hasAttribute('data-acc-held')).toBe(false);
    atRest(['k-spend', 'k-active', 'k-tokens']);
    await flushFrames();
    atRest(['k-spend', 'k-active', 'k-tokens']);
    // Escape re-forms the group in the order the drag began with.
    fireEvent.pointerDown(grip('k-active'), { ...pointer, clientX: SLOT + 280, clientY: 20 });
    fireEvent.pointerMove(grip('k-active'), { ...pointer, clientX: 100, clientY: 90 });
    await flushFrames();
    allRound();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(grid().hasAttribute('data-acc-held')).toBe(false);
    await flushFrames();
    expect(order()).toEqual(['k-spend', 'k-active', 'k-tokens']);
    atRest(['k-spend', 'k-active', 'k-tokens']);
    // A keyboard move is no hold: the corners follow the new order at once (their transition eases them).
    act(() => grip('k-spend').focus());
    fireEvent.keyDown(grip('k-spend'), { key: 'End' });
    expect(grid().hasAttribute('data-acc-held')).toBe(false);
    atRest(['k-active', 'k-tokens', 'k-spend']);
  });

  it('puts every card back on Escape mid-drag, and a press with no travel or a touch moves nothing', async () => {
    const onReorder = vi.fn();
    draw(onReorder);
    const g = grip('k-spend');
    fireEvent.pointerDown(g, { ...pointer, clientX: SLOT + 280, clientY: 20 });
    fireEvent.pointerMove(g, { ...pointer, clientX: 100, clientY: 90 });
    await flushFrames();
    expect(order()).toEqual(['k-spend', 'k-tokens', 'k-active']);
    fireEvent.keyDown(window, { key: 'Escape' });
    await flushFrames();
    expect(order()).toEqual(['k-tokens', 'k-spend', 'k-active']);
    expect(document.querySelector('[data-acc-status-ghost]')).toBeNull();
    // A press and release under the slop.
    fireEvent.pointerDown(g, { ...pointer, clientX: SLOT + 280, clientY: 20 });
    fireEvent.pointerMove(g, { ...pointer, clientX: SLOT + 282, clientY: 22 });
    fireEvent.pointerUp(g, { ...pointer, clientX: SLOT + 282, clientY: 22 });
    // Touch has no drag: the grip shows only on hover and focus.
    fireEvent.pointerDown(g, { ...pointer, pointerType: 'touch', clientX: SLOT + 280, clientY: 20 });
    fireEvent.pointerMove(g, { ...pointer, pointerType: 'touch', clientX: 100, clientY: 90 });
    expect(document.querySelector('[data-acc-status-ghost]')).toBeNull();
    expect(onReorder).not.toHaveBeenCalled();
  });

  it('keeps the grip tooltip ready on pointer hover without a card hover surface (`[kpi skim]`)', () => {
    draw(() => {});
    const card = document.getElementById('k-tokens')!;
    fireEvent.pointerEnter(card, { pointerType: 'mouse' });
    expect(document.querySelector('[data-acc-status-hovercard]')).toBeNull();
    const g = grip('k-tokens');
    fireEvent.mouseEnter(g);
    expect(screen.getByRole('tooltip').textContent).toBe('Drag to reorder');
  });
});

// The drag and drop icon is part of the UI kit icon system, its visual weight balanced with other icons.
describe('the grip glyph', () => {
  it('is `drag_indicator` through the icon system, on the size ramp, never a hand-drawn svg', () => {
    const { container, rerender } = render(<GripIcon />);
    const glyph = container.querySelector<HTMLElement>('[data-acc-grip-glyph]')!;
    expect(glyph.textContent).toBe('drag_indicator');
    expect(glyph.style.fontSize).toBe('20px');
    expect(container.querySelector('svg')).toBeNull();
    // The Material Symbols Rounded subset must carry `drag_indicator`, or it draws as a word.
    expect(hasMaterialSymbol('drag_indicator')).toBe(true);
    rerender(<GripIcon size={18} />);
    expect(container.querySelector<HTMLElement>('[data-acc-grip-glyph]')!.style.fontSize).toBe('18px');
  });
});

describe('the grid’s helpers', () => {
  it('moves an id to a place, clamped to the list', () => {
    expect(moveId(['a', 'b', 'c'], 'a', 2)).toEqual(['b', 'c', 'a']);
    expect(moveId(['a', 'b', 'c'], 'c', 0)).toEqual(['c', 'a', 'b']);
    expect(moveId(['a', 'b', 'c'], 'b', 9)).toEqual(['a', 'c', 'b']);
    expect(moveId(['a', 'b', 'c'], 'b', -3)).toEqual(['b', 'a', 'c']);
  });

  it('finds the slot nearest a point', () => {
    const slots = [0, 1, 2, 3].map((i) => ({ cx: (i % 2) * 300 + 150, cy: Math.floor(i / 2) * 200 + 90 }));
    expect(nearestSlot(slots, 10, 10)).toBe(0);
    expect(nearestSlot(slots, 440, 60)).toBe(1);
    expect(nearestSlot(slots, 120, 300)).toBe(2);
    expect(nearestSlot(slots, 600, 400)).toBe(3);
  });

  it('glides a card from its offset to its slot on the spring, ending at rest', () => {
    const frames = gridMoveFrames(-312, 0);
    expect(frames[0]).toEqual({ offset: 0, transform: 'translate(-312px, 0px)' });
    expect(frames.at(-1)).toEqual({ offset: 1, transform: 'none' });
    // One way only: it never passes the slot.
    const xs = frames.map((f) => (f.transform === 'none' ? 0 : Number(/translate\((-?[\d.]+)px/.exec(String(f.transform))![1])));
    for (let i = 1; i < xs.length; i++) expect(xs[i]).toBeGreaterThanOrEqual(xs[i - 1]);
  });
});
