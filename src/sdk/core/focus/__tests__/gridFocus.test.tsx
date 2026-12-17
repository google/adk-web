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

// createGridFocus against plain DOM (dom project).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createStore } from '../../kernel/store.ts';
import {
  ACC_FLEET_MAP_GRID,
  byCell,
  cellOfIndex,
  createGridFocus,
  flatGrid,
  indexOfCell,
  type GridCell,
  type GridFocusOptions,
  type GridMoveDetails,
} from '../gridFocus.ts';

type State = { active: GridCell | null };

const task = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
const settle = async () => {
  await Promise.resolve();
  await task();
  await task();
};

/** A grid of `rows` x `cols` cells; `render` limits which rows are in the page (a virtual grid). */
function setup(
  rows: number,
  cols: number,
  options: Partial<GridFocusOptions<State>> = {},
  render: (row: number) => boolean = () => true,
) {
  let rowCount = rows;
  document.body.innerHTML = `<div role="grid" id="grid"></div><button id="outside">outside</button>`;
  const store = createStore<State>({ active: null });
  const destroyers: (() => void)[] = [];
  const grid = createGridFocus<State>(
    { store, onDestroy: (cleanup) => destroyers.push(cleanup) },
    { key: 'active', rows: () => rowCount, cols: () => cols, ...options },
  );
  const root = document.getElementById('grid') as HTMLElement;
  const unbind = new Map<string, () => void>();
  const renderRow = (row: number) => {
    const line = document.createElement('div');
    line.setAttribute('role', 'row');
    line.dataset.row = String(row);
    for (let col = 0; col < cols; col++) {
      const cell = document.createElement('div');
      cell.setAttribute('role', 'gridcell');
      cell.dataset.cell = `${row}:${col}`;
      cell.tabIndex = -1;
      cell.textContent = `${row}:${col}`;
      line.append(cell);
    }
    const before = [...root.children].find((node) => Number((node as HTMLElement).dataset.row) > row);
    root.insertBefore(line, before ?? null);
    for (let col = 0; col < cols; col++) {
      const el = line.children[col] as HTMLElement;
      unbind.set(`${row}:${col}`, grid.bind(el, { row, col }));
    }
  };
  for (let row = 0; row < rows; row++) if (render(row)) renderRow(row);
  const cell = (row: number, col: number) => document.querySelector<HTMLElement>(`[data-cell="${row}:${col}"]`) as HTMLElement;
  const press = (key: string, init: KeyboardEventInit = {}) => {
    const target = document.activeElement as HTMLElement;
    const event = new KeyboardEvent('keydown', { key, cancelable: true, bubbles: true, ...init });
    return { move: grid.keydown(event, target), event };
  };
  const removeLastRows = (count: number) => {
    for (let i = 0; i < count; i++) {
      rowCount -= 1;
      // Rows re-render from data: every row's cells now show the row below; the last row leaves.
    }
  };
  const dropRow = (row: number) => {
    // The data loses `row`: the rows after it render one place up and the last row element leaves the page.
    const line = root.querySelector<HTMLElement>(`[data-row="${row}"]`);
    for (let col = 0; col < cols; col++) unbind.get(`${row}:${col}`)?.();
    line?.remove();
    for (let r = row + 1; r < rowCount; r++) {
      const moved = root.querySelector<HTMLElement>(`[data-row="${r}"]`);
      if (!moved) continue;
      moved.dataset.row = String(r - 1);
      for (let col = 0; col < cols; col++) {
        const el = moved.children[col] as HTMLElement;
        unbind.get(`${r}:${col}`)?.();
        el.dataset.cell = `${r - 1}:${col}`;
        unbind.set(`${r - 1}:${col}`, grid.bind(el, { row: r - 1, col }));
      }
    }
    rowCount -= 1;
  };
  const tabStops = () => [...root.querySelectorAll<HTMLElement>('[role="gridcell"]')].filter((el) => {
    const place = byCell.parse(el.dataset.cell ?? '');
    return place ? grid.tabIndex(store.get(), place) === 0 : false;
  });
  return { store, grid, root, cell, press, renderRow, dropRow, removeLastRows, tabStops, unbind, destroy: () => destroyers.splice(0).forEach((c) => c()) };
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

describe('createGridFocus', () => {
  it('gives the grid exactly one tab stop before it is entered, on the first cell that can take focus', () => {
    const { tabStops, cell } = setup(3, 3, { disabled: (c) => c.row === 0 && c.col < 2 });
    expect(tabStops()).toEqual([cell(0, 2)]);
  });

  it('moves a cell with the arrows and stops at the edges, still handling the key', () => {
    const { cell, press, store } = setup(3, 3);
    cell(0, 0).focus();
    expect(press('ArrowRight').move).toEqual({ cell: { row: 0, col: 1 }, from: { row: 0, col: 0 }, reason: 'list-navigation', shift: false });
    expect(document.activeElement).toBe(cell(0, 1));
    press('ArrowDown');
    expect(document.activeElement).toBe(cell(1, 1));
    expect(store.get().active).toEqual({ row: 1, col: 1 });
    press('ArrowUp');
    const edge = press('ArrowUp');
    expect(edge.move?.cell).toEqual({ row: 0, col: 1 });
    expect(edge.event.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(cell(0, 1));
  });

  it('swaps Left and Right in right-to-left text', () => {
    const { cell, press, root } = setup(2, 3);
    root.setAttribute('dir', 'rtl');
    cell(0, 1).focus();
    press('ArrowRight');
    expect(document.activeElement).toBe(cell(0, 0));
    press('ArrowLeft');
    press('ArrowLeft');
    expect(document.activeElement).toBe(cell(0, 2));
  });

  it("goes to the row's ends with Home and End, and the grid's first and last cells with Control or Meta", () => {
    const { cell, press } = setup(3, 4);
    cell(1, 1).focus();
    press('End');
    expect(document.activeElement).toBe(cell(1, 3));
    press('Home');
    expect(document.activeElement).toBe(cell(1, 0));
    press('End', { ctrlKey: true });
    expect(document.activeElement).toBe(cell(2, 3));
    press('Home', { metaKey: true });
    expect(document.activeElement).toBe(cell(0, 0));
  });

  it('lands Control+Home on the first enabled cell even when column 0 is disabled', () => {
    const { cell, press } = setup(3, 3, { disabled: (c) => c.col === 0 });
    cell(2, 2).focus();
    press('Home', { ctrlKey: true });
    expect(document.activeElement).toBe(cell(0, 1));
  });

  it('moves a page of rows with Page Up and Page Down, clamped, past disabled cells in the column', () => {
    const { cell, press } = setup(12, 2, { pageSize: () => 5, disabled: (c) => c.row === 5 && c.col === 0 });
    cell(0, 0).focus();
    press('PageDown');
    expect(document.activeElement).toBe(cell(6, 0));
    press('PageDown');
    expect(document.activeElement).toBe(cell(11, 0));
    press('PageUp');
    expect(document.activeElement).toBe(cell(6, 0));
  });

  it('skips disabled cells by default, lets them take focus with skipDisabled false, and never focuses a cell that does not exist', () => {
    const skipping = setup(1, 4, { disabled: (c) => c.col === 1 });
    skipping.cell(0, 0).focus();
    skipping.press('ArrowRight');
    expect(document.activeElement).toBe(skipping.cell(0, 2));

    const taking = setup(1, 4, { disabled: (c) => c.col === 1, skipDisabled: () => false, exists: (c) => c.col !== 2 });
    taking.cell(0, 0).focus();
    taking.press('ArrowRight');
    expect(document.activeElement).toBe(taking.cell(0, 1));
    taking.press('ArrowRight');
    expect(document.activeElement).toBe(taking.cell(0, 3));
  });

  it('flows Left and Right across rows and sends Home and End to the first and last square with the ACC fleet map preset', () => {
    // 7 squares in 3 columns: the last row holds one square.
    const { cell, press } = setup(3, 3, { ...flatGrid(() => 7, () => 3), ...ACC_FLEET_MAP_GRID });
    cell(0, 2).focus();
    press('ArrowRight');
    expect(document.activeElement).toBe(cell(1, 0));
    press('ArrowLeft');
    expect(document.activeElement).toBe(cell(0, 2));
    press('ArrowDown');
    expect(document.activeElement).toBe(cell(1, 2));
    press('ArrowDown');
    expect(document.activeElement).toBe(cell(1, 2));
    press('End');
    expect(document.activeElement).toBe(cell(2, 0));
    press('Home');
    expect(document.activeElement).toBe(cell(0, 0));
  });

  it('ignores keys during IME composition, keys already handled, Alt chords, and keys skipKey gives to a page shortcut', () => {
    const { cell, press, grid } = setup(2, 2, { skipKey: (event) => event.key === 'PageDown' && event.shiftKey });
    cell(0, 0).focus();
    expect(press('ArrowRight', { isComposing: true }).move).toBeUndefined();
    expect(press('ArrowRight', { keyCode: 229 } as KeyboardEventInit).move).toBeUndefined();
    expect(press('ArrowRight', { altKey: true }).move).toBeUndefined();
    const shortcut = press('PageDown', { shiftKey: true });
    expect(shortcut.move).toBeUndefined();
    expect(shortcut.event.defaultPrevented).toBe(false);
    const handled = new KeyboardEvent('keydown', { key: 'ArrowRight', cancelable: true });
    handled.preventDefault();
    expect(grid.keydown(handled, cell(0, 0))).toBeUndefined();
    expect(document.activeElement).toBe(cell(0, 0));
  });

  it('reports each move with from, reason, Shift and source, and refuses one onMove cancels', () => {
    const seen: [GridCell, GridMoveDetails][] = [];
    const { cell, press, store } = setup(2, 3, {
      onMove: (c, details) => {
        seen.push([c, details]);
        if (c.col === 2) details.cancel();
      },
    });
    cell(0, 0).focus();
    press('ArrowRight', { shiftKey: true });
    const [moved, details] = seen[0] ?? [];
    expect(moved).toEqual({ row: 0, col: 1 });
    expect(details).toMatchObject({ from: { row: 0, col: 0 }, reason: 'list-navigation', shift: true, source: 'keyboard' });
    expect(press('ArrowRight').move).toBeUndefined();
    expect(document.activeElement).toBe(cell(0, 1));
    expect(store.get().active).toEqual({ row: 0, col: 1 });
  });

  it('never writes the active cell when controlled, and focuses what the app passes back', () => {
    const { cell, press, store, grid } = setup(2, 2, { controlled: () => true });
    cell(0, 0).focus();
    press('ArrowDown');
    expect(document.activeElement).toBe(cell(1, 0));
    expect(store.get().active).toBeNull();
    store.set({ active: { row: 1, col: 1 } });
    expect(grid.isActive(store.get(), { row: 1, col: 1 })).toBe(true);
  });

  it('makes a pressed cell active with Shift reported, for pointer and touch', () => {
    const seen: GridMoveDetails[] = [];
    const { grid, cell } = setup(2, 2, { onMove: (_c, details) => seen.push(details) });
    const touch = new MouseEvent('pointerdown', { shiftKey: true });
    Object.defineProperty(touch, 'pointerType', { value: 'touch' });
    expect(grid.pointerdown(touch, { row: 1, col: 1 })).toBe(true);
    expect(document.activeElement).toBe(cell(1, 1));
    expect(seen[0]).toMatchObject({ reason: 'item-press', shift: true, source: 'touch' });
    expect(grid.pointerdown(new MouseEvent('pointerdown'), { row: 9, col: 9 })).toBe(false);
  });

  it('reveals an unrendered row and focuses its cell once it binds (a virtual grid)', async () => {
    const reveal = vi.fn();
    const { cell, press, renderRow } = setup(10, 2, { reveal, pageSize: () => 3 }, (row) => row < 3);
    cell(2, 0).focus();
    press('ArrowDown');
    expect(reveal).toHaveBeenCalledWith({ row: 3, col: 0 });
    expect(document.activeElement).toBe(cell(2, 0));
    renderRow(3);
    await settle();
    expect(document.activeElement).toBe(cell(3, 0));
  });

  it('stops waiting for an unrendered cell when the person moves focus first', async () => {
    const { cell, press, renderRow } = setup(10, 2, { reveal: () => undefined }, (row) => row < 3);
    cell(2, 0).focus();
    press('PageDown');
    (document.getElementById('outside') as HTMLElement).focus();
    renderRow(9);
    await settle();
    expect(document.getElementById('outside')).toBe(document.activeElement);
  });

  it('keeps arrow keys working when cells bind after the grid was made (an async list inside a wrapper)', async () => {
    const { cell, press, renderRow } = setup(3, 2, {}, () => false);
    renderRow(0);
    renderRow(1);
    await settle();
    cell(0, 0).focus();
    press('ArrowDown');
    expect(document.activeElement).toBe(cell(1, 0));
  });

  it('finds a moved cell at the row and column it renders with now, through a getter', () => {
    const { grid, root } = setup(2, 2);
    const el = document.createElement('div');
    el.tabIndex = -1;
    root.append(el);
    let place: GridCell = { row: 0, col: 0 };
    grid.bind(el, () => place);
    expect(grid.elementAt({ row: 0, col: 0 })).toBe(el);
    place = { row: 1, col: 1 };
    expect(grid.placeOf(el)).toEqual({ row: 1, col: 1 });
    expect(grid.elementAt({ row: 1, col: 1 })).toBe(el);
    grid.focus({ row: 1, col: 1 });
    expect(document.activeElement).toBe(el);
  });

  it('moves focus to the cell now at the deleted row place, else the row above, when the focused row leaves', async () => {
    const { cell, dropRow, store } = setup(3, 2);
    cell(1, 1).focus();
    dropRow(1);
    await settle();
    expect(document.activeElement).toBe(cell(1, 1));
    expect(store.get().active).toEqual({ row: 1, col: 1 });
    dropRow(1);
    await settle();
    expect(document.activeElement).toBe(cell(0, 1));
  });

  it('leaves keys to a field inside a cell, returns to the cell on Escape and enters it with F2', () => {
    const { cell, press, grid } = setup(1, 3);
    cell(0, 1).innerHTML = '<input id="field" /><button id="action">Act</button>';
    cell(0, 1).focus();
    press('F2');
    expect(document.activeElement?.id).toBe('field');
    expect(press('ArrowRight').move).toBeUndefined();
    press('Escape');
    expect(document.activeElement).toBe(cell(0, 1));
    (document.getElementById('action') as HTMLElement).focus();
    expect(press('ArrowRight').move?.cell).toEqual({ row: 0, col: 2 });
    expect(grid.active()).toEqual({ row: 0, col: 2 });
  });

  it('scrolls a rendered cell into view smoothly, or at once when motion is reduced', () => {
    let reduced = false;
    const { cell, press } = setup(1, 3, { feedback: { reducedMotion: () => reduced } });
    const scroll = vi.fn();
    cell(0, 1).scrollIntoView = scroll;
    cell(0, 2).scrollIntoView = scroll;
    cell(0, 0).focus();
    press('ArrowRight');
    expect(scroll).toHaveBeenLastCalledWith(expect.objectContaining({ block: 'nearest', behavior: 'smooth' }));
    reduced = true;
    press('ArrowRight');
    expect(scroll).toHaveBeenLastCalledWith(expect.objectContaining({ behavior: 'auto' }));
  });

  it('puts the active cell back in bounds after the grid shrinks', () => {
    const { grid, store, removeLastRows } = setup(4, 2);
    grid.focus({ row: 3, col: 1 });
    removeLastRows(2);
    grid.check();
    expect(store.get().active).toEqual({ row: 1, col: 1 });
  });

  it('leaves no timer or listener after destroy', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { cell, dropRow, destroy, store, unbind } = setup(3, 2);
    cell(1, 0).focus();
    const before = vi.getTimerCount();
    dropRow(1);
    expect(vi.getTimerCount()).toBe(before + 1);
    destroy();
    expect(vi.getTimerCount()).toBe(before);
    unbind.get('0:0')?.();
    store.set({ active: null });
    cell(0, 0).focus();
    expect(store.get().active).toBeNull();
  });
});

describe('byCell and flat grids', () => {
  it('keys, parses and compares cells, and says which cells a move re-renders', () => {
    expect(byCell.key({ row: 2, col: 3 })).toBe('2:3');
    expect(byCell.parse('2:3')).toEqual({ row: 2, col: 3 });
    expect(byCell.parse('x')).toBeNull();
    const a = { row: 0, col: 0 };
    const b = { row: 0, col: 1 };
    expect(byCell.affects(a, b, a)).toBe(true);
    expect(byCell.affects(a, b, b)).toBe(true);
    expect(byCell.affects(a, b, { row: 5, col: 5 })).toBe(false);
    expect(byCell.affects(null, b, { row: 5, col: 5 })).toBe(true);
  });

  it('maps a flat index to a cell and back', () => {
    expect(cellOfIndex(7, 3)).toEqual({ row: 2, col: 1 });
    expect(indexOfCell({ row: 2, col: 1 }, 3)).toBe(7);
    const flat = flatGrid(() => 7, () => 3);
    expect(flat.rows()).toBe(3);
    expect(flat.exists?.({ row: 2, col: 1 })).toBe(false);
  });
});
