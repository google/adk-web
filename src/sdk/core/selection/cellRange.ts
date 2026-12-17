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

import { sdkCellRangeSelected } from '../../../copy/sdkSelection.ts';
import { createGridFocus, type GridCell, type GridFocus, type GridFocusReason } from '../focus/gridFocus.ts';
import { announce } from '../kernel/announce.ts';
import type { Attrs } from '../kernel/attrs.ts';
import { createChange, type ChangeInit } from '../kernel/change.ts';
import { isTypingTarget } from '../kernel/dom.ts';
import { isRTL } from '../kernel/env.ts';
import { isComposing } from '../kernel/events.ts';
import { cueOf, reducedMotionOf, type Feedback, type GesturePhase } from '../kernel/feedback.ts';
import { sourceOf, type InputSource } from '../kernel/inputSource.ts';
import { messagesOf } from '../kernel/messages.ts';
import { createStore, type Store } from '../kernel/store.ts';
import { cellsToText, textToCells } from './clipboard.ts';
import { followPointer, SELECTION_LONG_PRESS_MS, type AutoScrollSetting, type Follow } from './lasso.ts';

// One cell type for the SDK: the grid focus behavior's.
export type { GridCell };

/** A range from the cell it started at (`anchor`) to the cell it reaches (`end`). */
export interface CellRange {
  anchor: GridCell;
  end: GridCell;
}

/** A range's rows and columns, from 0, inclusive. */
export interface CellBounds {
  top: number;
  left: number;
  bottom: number;
  right: number;
}

export type CellRangeReason = 'list-navigation' | 'item-press' | 'drag' | 'select-all' | 'escape-key' | 'imperative';

export type CellRangeInit = ChangeInit<CellRangeReason>;

/**
 * The grid focus a range works beside: who keeps the active cell. `createGridFocus` fits it; without one,
 * createCellRange makes its own `createGridFocus` (in the `active` state key when given), so there is one owner of
 * the active cell either way.
 */
export interface CellRangeGrid {
  active(): GridCell | null;
  focus(cell: GridCell, init?: ChangeInit): void;
  /** Moves the active cell for a key it owns; truthy when it did. */
  keydown(event: KeyboardEvent): unknown;
  /** Joins a rendered cell, when the grid needs elements. */
  bind?(el: HTMLElement, cell: GridCell): () => void;
}

export interface CellRangeMessages {
  /** Said after the range changed from the keys. */
  selected: (size: { rows: number; cols: number }) => string;
  [name: string]: (...args: never[]) => string;
}

export interface CellRangeOptions<S extends object> {
  /** The state key that holds the `CellRange`, or null while only the active cell is selected. */
  key: keyof S & string;
  /** The state key for the active cell (`GridCell | null`) when no `grid` is passed. Without it the cell lives inside. */
  active?: keyof S & string;
  /**
   * The grid's focus behavior. Without it, createCellRange runs a `createGridFocus` of its own: arrows, Home, End,
   * Ctrl+Home, Ctrl+End, Page Up and Page Down, F2 into a cell and Escape back, and focus kept on an unrendered cell.
   */
  grid?: CellRangeGrid;
  rows: () => number;
  cols: () => number;
  /** How many rows Page Up and Page Down move (built-in focus only). Defaults to 10. */
  pageRows?: () => number;
  /** Shows a cell the range or focus reaches that may not be rendered. */
  reveal?: (cell: GridCell) => void;
  /** Asks for a range and returns whether it went through. Defaults to the kernel's change on the context. */
  set?: (range: CellRange | null, init: CellRangeInit) => boolean;
  /** Refuses every range change while true (a read-only moment); focus still moves. */
  disabled?: () => boolean;
  /** Touch: hold this long (ms) on a cell to paint a range. Defaults to 300 (`SELECTION_LONG_PRESS_MS`); `false` leaves touch to scrolling. */
  longPress?: number | false;
  /** Scroll near the scroller's edges while painting. Defaults to ACC's 48px edge, 16px step. */
  autoScroll?: AutoScrollSetting;
  scroller?: () => HTMLElement | null;
  feedback?: Feedback;
  /** Reads the range's size out after a key changed it. Defaults to true. */
  announce?: boolean;
  messages?: Partial<CellRangeMessages>;
}

export interface CellRangeContext<S extends object> {
  store: Store<S>;
  onDestroy(cleanup: () => void): void;
  options?(): unknown;
  isControlled?(key: keyof S & string): boolean;
}

export interface CellRangeSelection<S extends object> {
  /** The active cell: the grid's, else the built-in one. */
  active(): GridCell | null;
  /** The selected rows and columns: the range, else the active cell alone, else null. Pure. */
  bounds(state: S): CellBounds | null;
  contains(state: S, cell: GridCell): boolean;
  /** `aria-selected`, `data-selected`, `data-active` and `data-range-edge` (`"top left"`) for a cell. Pure. */
  cellAttrs(state: S, cell: GridCell): Attrs;
  /** `0` for the active cell (or the first before one is set), `-1` for the rest. Built-in focus. Pure. */
  tabIndex(state: S, cell: GridCell): 0 | -1;
  /** Selects a range (clamped to the grid), or null for the active cell alone. */
  select(range: CellRange | null, init?: CellRangeInit): boolean;
  selectAll(init?: CellRangeInit): boolean;
  selectRows(from: number, to?: number, init?: CellRangeInit): boolean;
  selectColumns(from: number, to?: number, init?: CellRangeInit): boolean;
  clear(init?: CellRangeInit): boolean;
  /** Joins a rendered cell, for focus and hit tests. Return its cleanup from the cell's `bind`. */
  bind(el: HTMLElement, cell: GridCell): () => void;
  /** Handles a key on a cell; returns whether it did anything. */
  keydown(event: KeyboardEvent): boolean;
  /** A press on a cell: makes it active and paints a range while dragging; Shift stretches; touch paints after a hold. */
  pointerdown(event: PointerEvent, cell: GridCell): boolean;
  /** A press on the range's handle: drags the range's end from its anchor. For touch, after a long press made the range. */
  handlePointerdown(event: PointerEvent): boolean;
  /** The cell that carries the handle: the range's bottom end corner, or null. Pure. */
  handleCell(state: S): GridCell | null;
  /** Whether a paint is in progress. */
  painting(): boolean;
  /** The range's text, tab-separated. */
  text(state: S, read: (cell: GridCell) => string): string;
  /**
   * Where pasted text goes: values from the range's top-left corner, clipped to the grid. A clipboard that divides
   * the range evenly is tiled across it, as spreadsheets do.
   */
  paste(state: S, text: string): { cell: GridCell; value: string }[];
}

/** The rows and columns of a range. */
export const boundsOf = ({ anchor, end }: CellRange): CellBounds => ({
  top: Math.min(anchor.row, end.row),
  left: Math.min(anchor.col, end.col),
  bottom: Math.max(anchor.row, end.row),
  right: Math.max(anchor.col, end.col),
});

/** The announcement for a range: "1 cell selected", or "2 rows by 3 columns selected". Copy: `src/copy/sdkSelection.ts`. */
export function cellRangeMessage(bounds: CellBounds, messages?: Partial<CellRangeMessages>): string {
  const words = messagesOf<CellRangeMessages>({ selected: sdkCellRangeSelected }, messages);
  return words.selected({ rows: bounds.bottom - bounds.top + 1, cols: bounds.right - bounds.left + 1 });
}

/** A cell's name in `byCellRange`: `"row:col"`. */
export const cellName = (cell: GridCell): string => `${cell.row}:${cell.col}`;

const sameCell = (a: GridCell | null | undefined, b: GridCell | null | undefined) => !!a && !!b && a.row === b.row && a.col === b.col;
const sameRange = (a: CellRange | null, b: CellRange | null) =>
  a === b || (!!a && !!b && sameCell(a.anchor, b.anchor) && sameCell(a.end, b.end));

function clip(bounds: CellBounds, window?: CellBounds): CellBounds | null {
  if (!window) return bounds;
  const out = {
    top: Math.max(bounds.top, window.top),
    left: Math.max(bounds.left, window.left),
    bottom: Math.min(bounds.bottom, window.bottom),
    right: Math.min(bounds.right, window.right),
  };
  return out.top > out.bottom || out.left > out.right ? null : out;
}

/** Calls `fn` for each cell of `a` that is not in `b`, skipping `b`'s columns on the rows they share. */
function eachOutside(a: CellBounds, b: CellBounds | null, fn: (name: string) => void) {
  for (let row = a.top; row <= a.bottom; row++) {
    const shared = !!b && row >= b.top && row <= b.bottom;
    for (let col = a.left; col <= a.right; col++) {
      if (shared && b && col >= b.left && col <= b.right) {
        col = b.right;
        continue;
      }
      fn(`${row}:${col}`);
    }
  }
}

function lineOf(bounds: CellBounds, side: 'top' | 'bottom' | 'left' | 'right', fn: (name: string) => void, window?: CellBounds) {
  const area = clip(bounds, window);
  if (!area) return;
  if (side === 'top' || side === 'bottom') {
    const row = bounds[side];
    if (row < area.top || row > area.bottom) return;
    for (let col = area.left; col <= area.right; col++) fn(`${row}:${col}`);
  } else {
    const col = bounds[side];
    if (col < area.left || col > area.right) return;
    for (let row = area.top; row <= area.bottom; row++) fn(`${row}:${col}`);
  }
}

/**
 * Which cells a range change reaches, so a grid re-renders only those (memoized cells, `live` writes): cells that
 * joined or left the range, and the cells on any side that moved (their edge marks change). `window` clips the walk
 * to the rendered rows, so Select all over 100,000 rows touches only the cells on screen.
 */
export const byCellRange = {
  /** The names a cell answers to. */
  values: (cell: GridCell): string[] => [cellName(cell)],
  moved(previous: CellRange | null | undefined, next: CellRange | null | undefined, notify: (name: string) => void, window?: CellBounds): void {
    const before = previous ? boundsOf(previous) : null;
    const after = next ? boundsOf(next) : null;
    const seen = new Set<string>();
    const once = (name: string) => {
      if (seen.has(name)) return;
      seen.add(name);
      notify(name);
    };
    const clippedBefore = before && clip(before, window);
    const clippedAfter = after && clip(after, window);
    if (clippedBefore) eachOutside(clippedBefore, after, once);
    if (clippedAfter) eachOutside(clippedAfter, before, once);
    if (before && after) {
      for (const side of ['top', 'bottom', 'left', 'right'] as const) {
        if (before[side] === after[side]) continue;
        lineOf(before, side, once, window);
        lineOf(after, side, once, window);
      }
    }
  },
  /** The names `moved` reaches, as a set. */
  changed(previous: CellRange | null | undefined, next: CellRange | null | undefined, window?: CellBounds): Set<string> {
    const out = new Set<string>();
    byCellRange.moved(previous, next, (name) => out.add(name), window);
    return out;
  },
};

// Guarded so the module runs where there is no DOM (a server render, the node test project).
const isElement = (target: EventTarget | null): target is Element => typeof Element !== 'undefined' && target instanceof Element;

/**
 * A rectangle of cells, as a spreadsheet selects: Shift with the arrows grows it from the active cell (Ctrl or
 * Command to the grid's edge), a drag paints it, Shift with a click stretches it, Shift+Space takes whole rows,
 * Ctrl+Space whole columns, Ctrl+A every cell, Escape goes back to the active cell. Works by index, so a range
 * reaches rows that aren't rendered; reads and writes ranges as tab-separated text. Touch paints after a long press
 * and drags the range's handle to extend it.
 */
export function createCellRange<S extends object>(context: CellRangeContext<S>, options: CellRangeOptions<S>): CellRangeSelection<S> {
  const { store } = context;
  const change = createChange<unknown, S>({ store, options: () => context.options?.() ?? {}, isControlled: context.isControlled });
  const cells = new Map<string, HTMLElement>();
  const places = new WeakMap<Element, GridCell>();
  let follow: Follow | null = null;
  let destroyed = false;

  const rangeOf = (state: S) => (state[options.key] as CellRange | null | undefined) ?? null;
  const current = () => rangeOf(store.get());
  // Without a grid, one `createGridFocus` keeps the active cell: in the caller's `active` key, else in its own store.
  type Own = { active: GridCell | null };
  const ownStore = options.grid || options.active ? null : createStore<Own>({ active: null });
  const builtIn: GridFocus<object> | null = options.grid
    ? null
    : (createGridFocus<object>(
        ownStore ? ({ store: ownStore, onDestroy: context.onDestroy } as never) : { store, onDestroy: context.onDestroy },
        {
          key: (ownStore ? 'active' : options.active) as never,
          rows: options.rows,
          cols: options.cols,
          pageSize: () => options.pageRows?.() ?? 10,
          reveal: options.reveal,
        },
      ) as GridFocus<object>);
  const builtInState = (state: S): object => (ownStore ? ownStore.get() : state);
  const activeOf = (state: S): GridCell | null => {
    if (options.grid) return options.grid.active();
    if (options.active) return (state[options.active] as GridCell | null | undefined) ?? null;
    return builtIn?.active() ?? null;
  };
  const last = () => ({ row: Math.max(0, options.rows() - 1), col: Math.max(0, options.cols() - 1) });
  const clamp = (cell: GridCell): GridCell => ({
    row: Math.max(0, Math.min(last().row, cell.row)),
    col: Math.max(0, Math.min(last().col, cell.col)),
  });
  const write = (range: CellRange | null, init: CellRangeInit) =>
    options.set ? options.set(range, init) : change(options.key, range as S[keyof S & string], init);

  context.onDestroy(() => {
    destroyed = true;
    follow?.stop();
    follow = null;
  });

  function focusCell(cell: GridCell, init: ChangeInit) {
    const target = clamp(cell);
    if (options.grid) options.grid.focus(target, init);
    else builtIn?.focus(target, { reason: init.reason as GridFocusReason, event: init.event });
  }

  const cue = (phase: GesturePhase, source: InputSource) => cueOf(options.feedback, { phase, target: 'range', source });
  const say = (range: CellRange | null) => {
    if (options.announce === false) return;
    const bounds = range ? boundsOf(range) : null;
    if (bounds) announce(cellRangeMessage(bounds, options.messages));
  };

  /** Finds the joined cell under a point: the top-most bound element there, else by box. */
  function cellAt(doc: Document, x: number, y: number): GridCell | undefined {
    if (typeof doc.elementsFromPoint === 'function') {
      for (const node of doc.elementsFromPoint(x, y)) {
        let el: Element | null = node;
        while (el && !places.has(el)) el = el.parentElement;
        if (el) return places.get(el);
      }
    }
    for (const el of cells.values()) {
      const r = el.getBoundingClientRect();
      if (x >= r.left && x < r.right && y >= r.top && y < r.bottom) return places.get(el);
    }
    return undefined;
  }

  /** Paints from `anchor` to the cell under the pointer while it moves. */
  function paint(event: PointerEvent, el: HTMLElement, anchor: GridCell, init: { longPress?: number; immediate: boolean }) {
    const doc = el.ownerDocument;
    const source = sourceOf(event);
    const before = current();
    let lit = false;
    let lastEnd: GridCell | null = null;
    const to = (x: number, y: number) => {
      const hit = cellAt(doc, x, y);
      if (!hit || sameCell(hit, lastEnd)) return;
      lastEnd = hit;
      // Back on the pressed cell: the active cell alone, unless a long press already made it a one-cell range.
      const next = sameCell(hit, anchor) && !init.immediate && !init.longPress ? null : { anchor, end: hit };
      if (!api.select(next, { reason: 'drag', event, source })) return;
      if (next && !lit) {
        lit = true;
        cue('trigger', source);
      } else if (next) cue('nudge', source);
      if (next) options.reveal?.(next.end);
    };
    follow = followPointer(el, event, {
      threshold: init.longPress ? 10 : 0,
      longPress: init.longPress,
      scroller: () => options.scroller?.() ?? null,
      autoScroll: options.autoScroll,
      reducedMotion: () => reducedMotionOf(options.feedback),
      onStart: () => {
        if (init.longPress) {
          // The hold ran out: the pressed cell is the range's start.
          lit = true;
          lastEnd = anchor;
          cue('trigger', source);
          api.select({ anchor, end: anchor }, { reason: 'drag', event, source });
        }
      },
      onMove: to,
      onScroll: to,
      onEnd: (_end, canceled) => {
        follow = null;
        if (canceled) {
          // Escape or a lost pointer: the range goes back to what it was before the press.
          api.select(init.immediate ? before : null, { reason: 'drag', event, source });
          if (lit) cue('cancel', source);
          return;
        }
        if (lit && current()) cue('rest', source);
      },
    });
  }

  const api: CellRangeSelection<S> = {
    active: () => activeOf(store.get()),
    bounds(state) {
      const range = rangeOf(state);
      if (range) return boundsOf(range);
      const active = activeOf(state);
      return active ? { top: active.row, left: active.col, bottom: active.row, right: active.col } : null;
    },
    contains(state, cell) {
      const b = api.bounds(state);
      return !!b && cell.row >= b.top && cell.row <= b.bottom && cell.col >= b.left && cell.col <= b.right;
    },
    cellAttrs(state, cell) {
      const range = rangeOf(state);
      const active = sameCell(activeOf(state), cell) ? '' : undefined;
      if (!range || !api.contains(state, cell)) return { 'aria-selected': 'false', 'data-active': active };
      const { top, left, bottom, right } = boundsOf(range);
      const edges = [cell.row === top && 'top', cell.col === right && 'right', cell.row === bottom && 'bottom', cell.col === left && 'left'].filter(Boolean);
      return {
        'aria-selected': 'true',
        'data-selected': '',
        'data-active': active,
        'data-range-edge': edges.length ? edges.join(' ') : undefined,
      };
    },
    tabIndex(state, cell) {
      if (builtIn) return builtIn.tabIndex(builtInState(state), cell);
      const active = activeOf(state) ?? { row: 0, col: 0 };
      return sameCell(active, cell) ? 0 : -1;
    },
    select(range, init = { reason: 'imperative' }) {
      if (options.disabled?.()) return false;
      const next = range && { anchor: clamp(range.anchor), end: clamp(range.end) };
      if (sameRange(current(), next)) return false;
      return write(next, init);
    },
    selectAll: (init) => api.select({ anchor: { row: 0, col: 0 }, end: last() }, init ?? { reason: 'select-all' }),
    selectRows: (from, to = from, init) => api.select({ anchor: { row: from, col: 0 }, end: { row: to, col: last().col } }, init),
    selectColumns: (from, to = from, init) => api.select({ anchor: { row: 0, col: from }, end: { row: last().row, col: to } }, init),
    clear: (init) => api.select(null, init),
    bind(el, cell) {
      const name = cellName(cell);
      cells.set(name, el);
      places.set(el, cell);
      const leave = options.grid ? options.grid.bind?.(el, cell) : builtIn?.bind(el, cell);
      return () => {
        if (cells.get(name) === el) cells.delete(name);
        places.delete(el);
        leave?.();
      };
    },
    keydown(event) {
      if (event.defaultPrevented || event.altKey || isComposing(event)) return false;
      // Keys typed into an editor inside a cell belong to the editor.
      if (isTypingTarget(event.target) && !places.has(event.target as Element)) return false;
      const active = api.active() ?? { row: 0, col: 0 };
      const range = current();
      const mod = event.ctrlKey || event.metaKey;
      const done = (next: CellRange | null, reason: CellRangeReason = 'list-navigation') => {
        event.preventDefault();
        if (api.select(next, { reason, event })) say(next);
        return true;
      };
      if (mod && !event.shiftKey && event.key.toLowerCase() === 'a') return done({ anchor: { row: 0, col: 0 }, end: last() }, 'select-all');
      if (event.key === ' ' && event.shiftKey && !mod) {
        const { top, bottom } = range ? boundsOf(range) : { top: active.row, bottom: active.row };
        return done({ anchor: { row: top, col: 0 }, end: { row: bottom, col: last().col } });
      }
      if (event.key === ' ' && mod && !event.shiftKey) {
        const { left, right } = range ? boundsOf(range) : { left: active.col, right: active.col };
        return done({ anchor: { row: 0, col: left }, end: { row: last().row, col: right } });
      }
      if (event.key === 'Escape' && range) return done(null, 'escape-key');
      if (event.shiftKey) {
        const rtl = isElement(event.target) && isRTL(event.target);
        const end = range?.end ?? active;
        const edge = last();
        const far = (step: number, limit: number) => (mod ? limit : step);
        let to: GridCell | undefined;
        if (event.key === 'ArrowUp') to = { row: far(end.row - 1, 0), col: end.col };
        else if (event.key === 'ArrowDown') to = { row: far(end.row + 1, edge.row), col: end.col };
        else if (event.key === 'ArrowLeft') to = { row: end.row, col: rtl ? far(end.col + 1, edge.col) : far(end.col - 1, 0) };
        else if (event.key === 'ArrowRight') to = { row: end.row, col: rtl ? far(end.col - 1, 0) : far(end.col + 1, edge.col) };
        else if (event.key === 'Home') to = mod ? { row: 0, col: 0 } : { row: end.row, col: 0 };
        else if (event.key === 'End') to = mod ? edge : { row: end.row, col: edge.col };
        if (to) {
          const next = { anchor: range?.anchor ?? active, end: clamp(to) };
          options.reveal?.(next.end);
          return done(sameCell(next.anchor, next.end) ? null : next);
        }
      }
      const moved = options.grid ? !!options.grid.keydown(event) : !!builtIn?.keydown(event);
      if (!moved) return false;
      api.select(null, { reason: 'list-navigation', event });
      return true;
    },
    pointerdown(event, cell) {
      if (destroyed || event.button !== 0 || follow?.active()) return false;
      const active = api.active();
      if (event.shiftKey && active) {
        event.preventDefault();
        api.select({ anchor: current()?.anchor ?? active, end: cell }, { reason: 'item-press', event });
        return true;
      }
      focusCell(cell, { reason: 'item-press', event });
      api.select(null, { reason: 'item-press', event });
      const el = cells.get(cellName(cell));
      if (!el) return true;
      const touch = event.pointerType === 'touch';
      if (touch && options.longPress === false) return true;
      paint(event, el, cell, { longPress: touch ? ((options.longPress as number | undefined) ?? SELECTION_LONG_PRESS_MS) : undefined, immediate: false });
      return true;
    },
    handlePointerdown(event) {
      if (destroyed || event.button !== 0 || follow?.active()) return false;
      const range = current();
      const anchor = range?.anchor ?? api.active();
      const corner = api.handleCell(store.get());
      const el = corner ? cells.get(cellName(corner)) : undefined;
      if (!anchor || !el) return false;
      event.preventDefault();
      event.stopPropagation();
      paint(event, el, anchor, { immediate: true });
      return true;
    },
    handleCell(state) {
      const b = api.bounds(state);
      return b ? { row: b.bottom, col: b.right } : null;
    },
    painting: () => !!follow?.active(),
    text(state, read) {
      const b = api.bounds(state);
      if (!b) return '';
      const rows: string[][] = [];
      for (let row = b.top; row <= b.bottom; row++) {
        const line: string[] = [];
        for (let col = b.left; col <= b.right; col++) line.push(read({ row, col }));
        rows.push(line);
      }
      return cellsToText(rows);
    },
    paste(state, text) {
      const b = api.bounds(state);
      if (!b) return [];
      const values = textToCells(text);
      const height = values.length;
      const width = Math.max(...values.map((row) => row.length));
      const spanRows = b.bottom - b.top + 1;
      const spanCols = b.right - b.left + 1;
      const tile = spanRows % height === 0 && spanCols % width === 0 && (spanRows > height || spanCols > width);
      const rows = tile ? spanRows : height;
      const cols = tile ? spanCols : width;
      const out: { cell: GridCell; value: string }[] = [];
      const edge = last();
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const cell = { row: b.top + r, col: b.left + c };
          if (cell.row > edge.row || cell.col > edge.col) continue;
          const value = values[r % height]?.[c % width];
          if (value !== undefined) out.push({ cell, value });
        }
      }
      return out;
    },
  };
  return api;
}
