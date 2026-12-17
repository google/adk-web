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

// Pure cell and geometry helpers (unit project, node): clipboard text, byCellRange, cellRangeMessage, lasso geometry,
// and createCellRange's keyboard logic, which needs no DOM.
import { describe, expect, it, vi } from 'vitest';
import { createStore } from '../../kernel/store.ts';
import { boundsOf, byCellRange, cellRangeMessage, createCellRange, type CellRange, type GridCell } from '../cellRange.ts';
import { cellsToText, textToCells } from '../clipboard.ts';
import { autoScrollStep, polygonTouchesRect, rectsTouch, SELECTION_AUTO_SCROLL, SELECTION_DRAG_SLOP } from '../lasso.ts';

describe('cellsToText and textToCells', () => {
  it('writes tabs between cells and newlines between rows', () => {
    expect(cellsToText([['a', 'b'], ['c', 'd']])).toBe('a\tb\nc\td');
  });

  it('cell-range copy round-trips values that contain tabs and newlines (quoted)', () => {
    const rows = [
      ['plain', 'tab\there', 'line\nbreak'],
      ['say "hi"', 'crlf\r\nend', ''],
      ['"quoted"', ' padded ', 'emoji 🙂'],
    ];
    const text = cellsToText(rows);
    expect(text).toContain('"tab\there"');
    expect(text).toContain('"say ""hi"""');
    expect(textToCells(text)).toEqual(rows);
  });

  it('reads LF, CRLF and CR line ends and drops the trailing line end a copied range carries', () => {
    expect(textToCells('a\tb\r\nc\td\r\n')).toEqual([
      ['a', 'b'],
      ['c', 'd'],
    ]);
    expect(textToCells('a\rb\n')).toEqual([['a'], ['b']]);
    expect(textToCells('x\n\n')).toEqual([['x'], ['']]);
  });

  it('keeps a quote in the middle of an unquoted cell, and reads empty text as one empty cell', () => {
    expect(textToCells('5" screen\tok')).toEqual([['5" screen', 'ok']]);
    expect(textToCells('')).toEqual([['']]);
    expect(textToCells('\t')).toEqual([['', '']]);
  });
});

describe('byCellRange', () => {
  const range = (top: number, left: number, bottom: number, right: number): CellRange => ({
    anchor: { row: top, col: left },
    end: { row: bottom, col: right },
  });

  it('names cells row:col', () => {
    expect(byCellRange.values({ row: 2, col: 3 })).toEqual(['2:3']);
  });

  it('notifies only cells entering or leaving the range, plus the sides that moved', () => {
    // 0:0..1:1 grows to 0:0..1:2: column 2 joins, and column 1 loses its right edge.
    const changed = byCellRange.changed(range(0, 0, 1, 1), range(0, 0, 1, 2));
    expect([...changed].sort()).toEqual(['0:1', '0:2', '1:1', '1:2']);
    expect(changed.has('0:0')).toBe(false);
  });

  it('reaches every cell of a range that appears or goes, and nothing for the same range', () => {
    expect([...byCellRange.changed(null, range(0, 0, 1, 1))].sort()).toEqual(['0:0', '0:1', '1:0', '1:1']);
    expect([...byCellRange.changed(range(0, 0, 1, 1), null)].sort()).toEqual(['0:0', '0:1', '1:0', '1:1']);
    expect(byCellRange.changed(range(0, 0, 1, 1), range(1, 1, 0, 0)).size).toBe(0);
  });

  it('clips the walk to the rendered window, so select-all over 100,000 rows touches only cells on screen', () => {
    const notify = vi.fn();
    byCellRange.moved(null, range(0, 0, 99_999, 4), notify, { top: 500, left: 0, bottom: 519, right: 4 });
    expect(notify).toHaveBeenCalledTimes(20 * 5);
  });

  it('notifies each cell once', () => {
    const seen: string[] = [];
    byCellRange.moved(range(1, 1, 3, 3), range(0, 0, 4, 4), (name) => seen.push(name));
    expect(new Set(seen).size).toBe(seen.length);
  });
});

describe('cellRangeMessage', () => {
  it('says one cell, then rows by columns, from the copy file', () => {
    expect(cellRangeMessage({ top: 2, left: 2, bottom: 2, right: 2 })).toBe('1 cell selected');
    expect(cellRangeMessage({ top: 0, left: 0, bottom: 0, right: 2 })).toBe('1 row by 3 columns selected');
    expect(cellRangeMessage({ top: 0, left: 0, bottom: 1_499, right: 0 })).toBe('1,500 rows by 1 column selected');
  });

  it('takes a messages override', () => {
    expect(cellRangeMessage({ top: 0, left: 0, bottom: 1, right: 1 }, { selected: ({ rows, cols }) => `${rows}x${cols}` })).toBe('2x2');
  });

  it('boundsOf orders the corners', () => {
    expect(boundsOf({ anchor: { row: 3, col: 1 }, end: { row: 0, col: 4 } })).toEqual({ top: 0, left: 1, bottom: 3, right: 4 });
  });
});

describe('lasso geometry', () => {
  it('boxes touch only when they overlap', () => {
    expect(rectsTouch({ left: 0, top: 0, right: 10, bottom: 10 }, { left: 5, top: 5, right: 20, bottom: 20 })).toBe(true);
    expect(rectsTouch({ left: 0, top: 0, right: 10, bottom: 10 }, { left: 10, top: 0, right: 20, bottom: 10 })).toBe(false);
  });

  it('a rotated item is hit by its real outline, not its bounding box', () => {
    // A diamond centred at (50, 50): its bounding box covers (20, 20), its shape doesn't.
    const diamond = [
      { x: 50, y: 20 },
      { x: 80, y: 50 },
      { x: 50, y: 80 },
      { x: 20, y: 50 },
    ];
    expect(polygonTouchesRect(diamond, { left: 18, top: 18, right: 28, bottom: 28 })).toBe(false);
    expect(polygonTouchesRect(diamond, { left: 45, top: 10, right: 55, bottom: 25 })).toBe(true); // a vertex inside
    expect(polygonTouchesRect(diamond, { left: 40, top: 40, right: 60, bottom: 60 })).toBe(true); // box inside the shape
    expect(polygonTouchesRect(diamond, { left: 60, top: 0, right: 64, bottom: 100 })).toBe(true); // edges cross
  });

  it('auto-scroll ramps linearly with ACC numbers (48px edge, 16px step), and crawls steadily under reduced motion', () => {
    expect(SELECTION_AUTO_SCROLL).toEqual({ edge: 48, step: 16 });
    expect(SELECTION_DRAG_SLOP).toBe(6);
    expect(autoScrollStep(0, 48, 16)).toBe(16);
    expect(autoScrollStep(24, 48, 16)).toBe(8);
    expect(autoScrollStep(48, 48, 16)).toBe(0);
    expect(autoScrollStep(0, 48, 16, true)).toBe(8);
    expect(autoScrollStep(40, 48, 16, true)).toBe(8);
  });
});

describe('createCellRange keys (no DOM)', () => {
  type State = { range: CellRange | null; active: GridCell | null };
  const keyEvent = (key: string, init: Partial<KeyboardEvent> = {}) => {
    let prevented = false;
    return {
      key,
      target: null,
      ctrlKey: false,
      metaKey: false,
      altKey: false,
      shiftKey: false,
      isComposing: false,
      keyCode: 0,
      get defaultPrevented() {
        return prevented;
      },
      preventDefault() {
        prevented = true;
      },
      ...init,
    } as unknown as KeyboardEvent;
  };
  const setup = () => {
    const store = createStore<State>({ range: null, active: { row: 1, col: 1 } });
    const range = createCellRange<State>({ store, onDestroy: () => {} }, { key: 'range', active: 'active', rows: () => 5, cols: () => 4, announce: false });
    return { store, range };
  };

  it('Shift+arrows grow the range from the active cell; Ctrl+Shift goes to the edge; the active cell stays', () => {
    const { store, range } = setup();
    range.keydown(keyEvent('ArrowRight', { shiftKey: true }));
    range.keydown(keyEvent('ArrowDown', { shiftKey: true }));
    expect(store.get().range).toEqual({ anchor: { row: 1, col: 1 }, end: { row: 2, col: 2 } });
    range.keydown(keyEvent('ArrowDown', { shiftKey: true, ctrlKey: true }));
    expect(store.get().range?.end).toEqual({ row: 4, col: 2 });
    expect(store.get().active).toEqual({ row: 1, col: 1 });
  });

  it('Shift+Space takes rows, Ctrl+Space columns, Ctrl+A every cell, Escape back to the active cell', () => {
    const { store, range } = setup();
    range.keydown(keyEvent(' ', { shiftKey: true }));
    expect(range.bounds(store.get())).toEqual({ top: 1, left: 0, bottom: 1, right: 3 });
    range.keydown(keyEvent(' ', { ctrlKey: true }));
    expect(range.bounds(store.get())).toEqual({ top: 0, left: 0, bottom: 4, right: 3 });
    range.clear();
    range.keydown(keyEvent('a', { metaKey: true }));
    expect(range.bounds(store.get())).toEqual({ top: 0, left: 0, bottom: 4, right: 3 });
    range.keydown(keyEvent('Escape'));
    expect(store.get().range).toBeNull();
  });

  it('plain arrows move the active cell and drop the range; Page keys and Ctrl+Home/End jump', () => {
    const { store, range } = setup();
    range.select({ anchor: { row: 0, col: 0 }, end: { row: 1, col: 1 } });
    range.keydown(keyEvent('ArrowRight'));
    expect(store.get().active).toEqual({ row: 1, col: 2 });
    expect(store.get().range).toBeNull();
    range.keydown(keyEvent('PageDown'));
    expect(store.get().active).toEqual({ row: 4, col: 2 });
    range.keydown(keyEvent('Home', { ctrlKey: true }));
    expect(store.get().active).toEqual({ row: 0, col: 0 });
    range.keydown(keyEvent('End', { metaKey: true }));
    expect(store.get().active).toEqual({ row: 4, col: 3 });
  });

  it('clamps ranges to the grid and ignores keys while an IME composes', () => {
    const { store, range } = setup();
    range.select({ anchor: { row: -3, col: 0 }, end: { row: 99, col: 99 } });
    expect(store.get().range).toEqual({ anchor: { row: 0, col: 0 }, end: { row: 4, col: 3 } });
    expect(range.keydown(keyEvent('ArrowRight', { isComposing: true }))).toBe(false);
  });

  it('text reads the range cell by cell; paste tiles a clipboard that divides the range', () => {
    const { store, range } = setup();
    range.select({ anchor: { row: 0, col: 0 }, end: { row: 1, col: 1 } });
    expect(range.text(store.get(), ({ row, col }) => `${row}${col}`)).toBe('00\t01\n10\t11');
    range.select({ anchor: { row: 0, col: 0 }, end: { row: 1, col: 3 } });
    expect(range.paste(store.get(), 'x\ty').map((p) => `${p.cell.row}:${p.cell.col}=${p.value}`)).toEqual([
      '0:0=x',
      '0:1=y',
      '0:2=x',
      '0:3=y',
      '1:0=x',
      '1:1=y',
      '1:2=x',
      '1:3=y',
    ]);
    range.clear();
    // From the active cell, a clipboard bigger than the grid is clipped at its edge.
    expect(range.paste(store.get(), 'a\tb\tc\td').map((p) => p.cell.col)).toEqual([1, 2, 3]);
  });

  it('disabled refuses range changes while focus still moves', () => {
    const store = createStore<State>({ range: null, active: { row: 0, col: 0 } });
    const range = createCellRange<State>({ store, onDestroy: () => {} }, { key: 'range', active: 'active', rows: () => 3, cols: () => 3, disabled: () => true, announce: false });
    range.keydown(keyEvent('ArrowRight', { shiftKey: true }));
    expect(store.get().range).toBeNull();
    range.keydown(keyEvent('ArrowRight'));
    expect(store.get().active).toEqual({ row: 0, col: 1 });
  });
});
