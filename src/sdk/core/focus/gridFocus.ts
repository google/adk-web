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

import { createDetails, type ChangeDetails } from '../kernel/change.ts';
import { canFocus, focusElement, tabbables } from '../kernel/dom.ts';
import { isRTL } from '../kernel/env.ts';
import { isComposing } from '../kernel/events.ts';
import { reducedMotionOf, type Feedback } from '../kernel/feedback.ts';
import type { Store } from '../kernel/store.ts';
import { lostReason } from './focusRecovery.ts';

/** A cell by its row and column, counted from 0. */
export interface GridCell {
  row: number;
  col: number;
}

/** Why the active cell moved: a key, a press on a cell, a call from code, or focus kept after the focused cell left. */
export type GridFocusReason = 'list-navigation' | 'item-press' | 'imperative' | 'recovery';

/** What `keydown` reports. `cell` equals `from` when a key met the grid's edge (the key is still handled). */
export interface GridMove {
  cell: GridCell;
  from: GridCell | null;
  reason: GridFocusReason;
  shift: boolean;
}

/** What `onMove` receives besides the cell. `cancel()` refuses the move: no state write, no focus. */
export interface GridMoveDetails extends ChangeDetails<GridFocusReason> {
  from: GridCell | null;
  shift: boolean;
}

/** How Left and Right behave at a row's ends: stop (`none`, the APG default) or go on in reading order (`flow`). */
export type GridWrap = 'none' | 'flow';

export interface GridFocusOptions<S extends object> {
  /** The state key that holds the active `GridCell`. Start it at `null`. */
  key: keyof S & string;
  /** How many rows, header rows included when they hold cells. */
  rows: () => number;
  cols: () => number;
  /** Rows Page Up and Page Down move, usually how many show. Defaults to 10. */
  pageSize?: () => number;
  /** Whether a cell exists, for a ragged last row. Cells that don't exist never take focus. Defaults to every cell. */
  exists?: (cell: GridCell) => boolean;
  /** Whether a cell can't be activated. */
  disabled?: (cell: GridCell) => boolean;
  /** Whether the arrows and the first tab stop skip disabled cells. Defaults to true. */
  skipDisabled?: () => boolean;
  /** Left and Right at a row's end: `none` (default) or `flow` into the next row, like a wrapped list of squares. */
  wrap?: () => GridWrap;
  /** Home and End without Control: the row's ends (`row`, default) or the grid's first and last cells (`grid`). */
  homeEnd?: () => 'row' | 'grid';
  /** Shows a cell that may not be rendered (`virtualizer.scrollToIndex(cell.row)`) before focus moves to it. */
  reveal?: (cell: GridCell) => void;
  /** Scrolls a rendered cell into view at the nearest edge, smoothly unless motion is reduced. Defaults to true. */
  scroll?: boolean;
  /** Reduced motion for `scroll`; defaults to the media query. */
  feedback?: Feedback;
  /** Keys the grid leaves alone, so a page shortcut runs (`(event) => event.key === 'PageDown' && event.shiftKey`). */
  skipKey?: (event: KeyboardEvent) => boolean;
  /** Whether the app controls the active cell; the grid then reports moves and focuses, and never writes the key. */
  controlled?: () => boolean;
  /** Hears every move before it lands; `details.cancel()` refuses it. Shift is reported for range selection. */
  onMove?: (cell: GridCell, details: GridMoveDetails) => void;
}

export interface GridFocus<S extends object> {
  /** The active cell, which has the tab stop. */
  active(): GridCell | null;
  /** `0` for the active cell (before the grid is entered, the first cell that can take focus), else `-1`. Pure. */
  tabIndex(state: S, cell: GridCell): 0 | -1;
  /** Whether a cell is the active one, to keep it marked while focus is elsewhere. Pure. */
  isActive(state: S, cell: GridCell): boolean;
  /** Joins a rendered cell. Pass a getter when the cell can move without binding again (a keyed row). Returns the cleanup. */
  bind(el: HTMLElement, cell: GridCell | (() => GridCell)): () => void;
  /** Where a bound element sits now. */
  placeOf(el: Element): GridCell | undefined;
  /** The element bound at a cell; the newest join wins. */
  elementAt(cell: GridCell): HTMLElement | undefined;
  /** Makes a cell active and focuses it, through `reveal` first. Returns false for a cell that can't take focus or a canceled move. */
  focus(cell: GridCell, details?: { reason?: GridFocusReason; event?: Event; shift?: boolean }): boolean;
  /** Handles a key pressed in the grid. Returns the move, or undefined for a key that isn't the grid's. */
  keydown(event: KeyboardEvent, el?: HTMLElement): GridMove | undefined;
  /** A press on a cell (pointer or touch): makes it active, with Shift reported. */
  pointerdown(event: PointerEvent | MouseEvent, cell: GridCell): boolean;
  /** Puts the active cell back in bounds after rows or columns shrink. Runs by itself when the focused cell leaves. */
  check(): void;
}

/** Keys for cells and the test a memoized cell runs, so a move re-renders only the cell it leaves and the one it lands on. */
export const byCell = {
  key: (cell: GridCell): string => `${cell.row}:${cell.col}`,
  parse(key: string): GridCell | null {
    const match = /^(\d+):(\d+)$/.exec(key);
    return match ? { row: Number(match[1]), col: Number(match[2]) } : null;
  },
  same: (a: GridCell | null | undefined, b: GridCell | null | undefined): boolean =>
    !!a && !!b && a.row === b.row && a.col === b.col,
  /** Whether a move from `previous` to `next` changes how `cell` renders. Entering or leaving the grid (null) changes every cell's tab stop. */
  affects(previous: GridCell | null | undefined, next: GridCell | null | undefined, cell: GridCell): boolean {
    if (!previous || !next) return true;
    return byCell.same(previous, cell) || byCell.same(next, cell);
  },
};

/** The cell of an index in a flat list wrapped into `cols` columns. */
export const cellOfIndex = (index: number, cols: number): GridCell => ({ row: Math.floor(index / cols), col: index % cols });
/** The index of a cell in a flat list wrapped into `cols` columns. */
export const indexOfCell = (cell: GridCell, cols: number): number => cell.row * cols + cell.col;

/** Rows, columns and existence for a flat list of `count` items wrapped into `cols` columns (a map of squares). */
export function flatGrid(count: () => number, cols: () => number): Pick<GridFocusOptions<object>, 'rows' | 'cols' | 'exists'> {
  const width = () => Math.max(1, cols());
  return {
    rows: () => Math.ceil(count() / width()),
    cols: width,
    exists: (cell) => indexOfCell(cell, width()) < count(),
  };
}

/** ACC's fleet map keys: Left and Right go on across rows, Home and End reach the first and last square. */
export const ACC_FLEET_MAP_GRID: Pick<GridFocusOptions<object>, 'wrap' | 'homeEnd'> = {
  wrap: () => 'flow',
  homeEnd: () => 'grid',
};

/** How long a move to an unrendered cell waits for its bind before recovery may run again. */
const PENDING_MS = 1000;

const OWN_KEY_ROLES = new Set(['textbox', 'searchbox', 'combobox', 'slider', 'spinbutton', 'listbox', 'menu', 'menubar', 'grid', 'tree', 'treegrid', 'radiogroup', 'tablist', 'scrollbar']);
const PLAIN_INPUTS = new Set(['button', 'submit', 'reset', 'checkbox', 'radio', 'image', 'file', 'color']);

/** Whether a control inside a cell uses arrows and Home and End itself (a field, a slider, a nested composite). */
function ownsKeys(target: Element, cell: Element): boolean {
  for (let node: Element | null = target; node && node !== cell; node = node.parentElement) {
    if (node.hasAttribute('data-sdk-own-keys')) return true;
    if (node instanceof HTMLTextAreaElement || node instanceof HTMLSelectElement) return true;
    if (node instanceof HTMLInputElement && !PLAIN_INPUTS.has(node.type)) return true;
    if ((node as HTMLElement).isContentEditable || node.getAttribute('contenteditable') === 'true') return true;
    if (OWN_KEY_ROLES.has(node.getAttribute('role') ?? '')) return true;
  }
  return false;
}

/**
 * Gives a grid one tab stop and moves it by row and column, as the APG grid pattern asks: arrows a cell (Left and
 * Right swap in right-to-left text), Home and End the row's ends, Control with them the grid's first and last cells,
 * Page Up and Page Down a page of rows. It works by index, so a virtual grid moves to rows that aren't rendered:
 * `reveal` brings them in and focus lands when the cell binds, unless the person moved focus first. Keys from a field
 * or a nested composite inside a cell stay with it; Escape there returns to the cell and F2 on a cell enters it. When
 * the focused cell leaves (a deleted row), focus goes to the cell now at its place, else the nearest one.
 */
export function createGridFocus<S extends object>(
  context: { store: Store<S>; onDestroy(cleanup: () => void): void },
  options: GridFocusOptions<S>,
): GridFocus<S> {
  const { store } = context;
  const stateKey = options.key;
  const cells = new Map<HTMLElement, () => GridCell>();
  const timers = new Set<ReturnType<typeof setTimeout>>();
  let pending: { cell: GridCell; from: Element | null } | null = null;
  let firstCache: { state: S; rows: number; cols: number; cell: GridCell | null } | undefined;
  let destroyed = false;

  const activeOf = (state: S) => (state[stateKey] as GridCell | null | undefined) ?? null;
  const rows = () => Math.max(0, options.rows());
  const cols = () => Math.max(0, options.cols());
  const inBounds = (cell: GridCell) => cell.row >= 0 && cell.col >= 0 && cell.row < rows() && cell.col < cols();
  const exists = (cell: GridCell) => inBounds(cell) && (options.exists?.(cell) ?? true);
  const skipDisabled = () => options.skipDisabled?.() ?? true;
  const navigable = (cell: GridCell) => exists(cell) && !(skipDisabled() && (options.disabled?.(cell) ?? false));

  function first(): GridCell | null {
    for (let row = 0; row < rows(); row++) for (let col = 0; col < cols(); col++) if (navigable({ row, col })) return { row, col };
    return null;
  }
  function last(): GridCell | null {
    for (let row = rows() - 1; row >= 0; row--) for (let col = cols() - 1; col >= 0; col--) if (navigable({ row, col })) return { row, col };
    return null;
  }
  function firstFor(state: S): GridCell | null {
    const r = rows();
    const c = cols();
    if (firstCache && firstCache.state === state && firstCache.rows === r && firstCache.cols === c) return firstCache.cell;
    const cell = first();
    firstCache = { state, rows: r, cols: c, cell };
    return cell;
  }

  /** The first navigable cell past `cell` going by `dr`, `dc`, or null at the edge. */
  function step(cell: GridCell, dr: number, dc: number): GridCell | null {
    for (let next = { row: cell.row + dr, col: cell.col + dc }; inBounds(next); next = { row: next.row + dr, col: next.col + dc }) {
      if (navigable(next)) return next;
    }
    return null;
  }
  function flow(cell: GridCell, delta: 1 | -1): GridCell | null {
    const width = cols();
    for (let index = indexOfCell(cell, width) + delta; index >= 0 && index < rows() * width; index += delta) {
      const next = cellOfIndex(index, width);
      if (navigable(next)) return next;
    }
    return null;
  }
  function rowEnd(row: number, end: 'start' | 'end'): GridCell | null {
    return end === 'start' ? step({ row, col: -1 }, 0, 1) : step({ row, col: cols() }, 0, -1);
  }
  function page(cell: GridCell, delta: 1 | -1): GridCell | null {
    const size = Math.max(1, options.pageSize?.() ?? 10);
    const target = Math.min(rows() - 1, Math.max(0, cell.row + delta * size));
    if (target === cell.row) return null;
    // At the target row or beyond it, else back toward where the press started.
    for (let row = target; row >= 0 && row < rows(); row += delta) if (navigable({ row, col: cell.col })) return { row, col: cell.col };
    for (let row = target - delta; row !== cell.row; row -= delta) if (navigable({ row, col: cell.col })) return { row, col: cell.col };
    return null;
  }

  function placeOf(el: Element): GridCell | undefined {
    const read = cells.get(el as HTMLElement);
    return read ? read() : undefined;
  }
  function elementAt(cell: GridCell): HTMLElement | undefined {
    let found: HTMLElement | undefined;
    for (const [el, read] of cells) if (byCell.same(read(), cell)) found = el;
    return found;
  }
  function cellElementOf(node: Element | null): HTMLElement | undefined {
    for (let el = node; el; el = el.parentElement) if (cells.has(el as HTMLElement)) return el as HTMLElement;
    return undefined;
  }

  function show(el: HTMLElement) {
    if (options.scroll === false || typeof el.scrollIntoView !== 'function') return;
    el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: reducedMotionOf(options.feedback) ? 'auto' : 'smooth' });
  }

  function focusCell(cell: GridCell) {
    const el = elementAt(cell);
    const doc = el?.ownerDocument ?? (typeof document === 'undefined' ? null : document);
    if (el?.isConnected) {
      pending = null;
      if (doc?.activeElement !== el) {
        focusElement(el);
        show(el);
      }
      return;
    }
    pending = { cell, from: doc?.activeElement ?? null };
    expirePending();
  }

  function setActive(cell: GridCell | null) {
    if (options.controlled?.()) return;
    if (!byCell.same(activeOf(store.get()), cell)) store.set({ [stateKey]: cell ? { row: cell.row, col: cell.col } : null } as unknown as Partial<S>);
  }

  function focus(cell: GridCell, details: { reason?: GridFocusReason; event?: Event; shift?: boolean } = {}): boolean {
    if (destroyed || !navigable(cell)) return false;
    const from = activeOf(store.get());
    if (!byCell.same(from, cell)) {
      const moved = Object.assign(createDetails<GridFocusReason>({ reason: details.reason ?? 'imperative', event: details.event }), {
        from,
        shift: !!details.shift,
      });
      options.onMove?.({ row: cell.row, col: cell.col }, moved);
      if (moved.canceled) return false;
      setActive(cell);
    }
    options.reveal?.(cell);
    focusCell(cell);
    return true;
  }

  /** The nearest cell that can take focus to `cell`: itself, its row outward, then rows outward. */
  function nearest(cell: GridCell): GridCell | null {
    const r = rows();
    const c = cols();
    if (!r || !c) return null;
    const row = Math.min(Math.max(cell.row, 0), r - 1);
    const col = Math.min(Math.max(cell.col, 0), c - 1);
    for (let distance = 0; distance < r; distance++) {
      for (const candidateRow of distance ? [row + distance, row - distance] : [row]) {
        if (candidateRow < 0 || candidateRow >= r) continue;
        for (let offset = 0; offset < c; offset++) {
          for (const candidateCol of offset ? [col + offset, col - offset] : [col]) {
            const candidate = { row: candidateRow, col: candidateCol };
            if (candidateCol >= 0 && candidateCol < c && navigable(candidate)) return candidate;
          }
        }
      }
    }
    return null;
  }

  function check() {
    if (destroyed) return;
    firstCache = undefined;
    const current = activeOf(store.get());
    // Focus inside the grid wins over the stored index: a row added or removed above the focused one moved its
    // place, and the cell that holds focus knows where it sits now.
    const doc = typeof document === 'undefined' ? null : document;
    const holder = doc ? cellElementOf(doc.activeElement) : undefined;
    const place = holder ? placeOf(holder) : undefined;
    if (place && navigable(place) && !byCell.same(current, place)) {
      options.onMove?.(place, Object.assign(createDetails<GridFocusReason>({ reason: 'recovery' }), { from: current, shift: false }));
      setActive(place);
      return;
    }
    if (current && !navigable(current)) setActive(nearest(current));
  }

  /** Drops a pending move whose cell never bound (out of range, a virtualizer that refused), so recovery works again. */
  function expirePending() {
    const mine = pending;
    if (!mine) return;
    const timer = setTimeout(() => {
      timers.delete(timer);
      if (pending === mine && !elementAt(mine.cell)?.isConnected) pending = null;
    }, PENDING_MS);
    timers.add(timer);
  }

  context.onDestroy(() => {
    destroyed = true;
    pending = null;
    for (const timer of timers) clearTimeout(timer);
    timers.clear();
    cells.clear();
  });

  const grid: GridFocus<S> = {
    active: () => activeOf(store.get()),
    tabIndex(state, cell) {
      return byCell.same(activeOf(state) ?? firstFor(state), cell) ? 0 : -1;
    },
    isActive: (state, cell) => byCell.same(activeOf(state), cell),
    bind(el, cell) {
      const read = typeof cell === 'function' ? cell : () => cell;
      cells.delete(el);
      cells.set(el, read);
      // The place this cell last had while focused: a keyed getter reads -1 once its row left the data.
      let known = read();
      const onFocusIn = (event: FocusEvent) => {
        // Focus on the cell, or on a control inside it (a click on a row's button), moves the stop here.
        if (event.target !== el && cellElementOf(event.target as Element | null) !== el) return;
        const place = read();
        known = place;
        if (navigable(place)) setActive(place);
      };
      el.addEventListener('focusin', onFocusIn);
      const place = read();
      if (pending && byCell.same(pending.cell, place)) {
        queueMicrotask(() => {
          if (!pending || !byCell.same(pending.cell, read()) || destroyed) return;
          const doc = el.ownerDocument;
          const active = doc.activeElement;
          // Focus lands only if the person left it where the key press left it.
          const untouched = active === pending.from || active === null || active === doc.body || (active !== null && lostReason(active) !== null);
          pending = untouched ? pending : null;
          if (untouched) focusCell(place);
        });
      }
      return () => {
        el.removeEventListener('focusin', onFocusIn);
        const doc = el.ownerDocument;
        const hadFocus = el.contains(doc.activeElement);
        const now = read();
        const was = now.row >= 0 && now.col >= 0 ? now : known;
        if (cells.get(el) === read) cells.delete(el);
        if (!hadFocus || destroyed) return;
        const timer = setTimeout(() => {
          timers.delete(timer);
          // A move to an unrendered cell is still on its way: its bind focuses it.
          if (destroyed || pending) return;
          const active = doc.activeElement;
          if (active && active !== doc.body && active.isConnected && lostReason(active) === null) return;
          // The cell now at the lost cell's place (the next row slid up), else the nearest one.
          const target = nearest(was);
          if (!target) return;
          const from = activeOf(store.get());
          if (!byCell.same(from, target)) {
            options.onMove?.(target, Object.assign(createDetails<GridFocusReason>({ reason: 'recovery' }), { from, shift: false }));
            setActive(target);
          }
          const next = elementAt(target);
          if (next && canFocus(next)) focusElement(next);
        });
        timers.add(timer);
      };
    },
    placeOf,
    elementAt,
    focus,
    keydown(event, el) {
      if (destroyed || event.defaultPrevented || event.altKey || isComposing(event)) return undefined;
      if (options.skipKey?.(event)) return undefined;
      const target = (el ?? (event.target as Element | null)) ?? null;
      const cellEl = cellElementOf(target);
      const inside = !!cellEl && !!target && target !== cellEl;
      if (inside && cellEl && target) {
        if (event.key === 'Escape' && !target.closest('[data-sdk-own-escape]')) {
          event.preventDefault();
          focusElement(cellEl);
          return undefined;
        }
        if (ownsKeys(target, cellEl)) return undefined;
      }
      if (event.key === 'F2' && cellEl && !inside) {
        const control = tabbables(cellEl).find((node) => node !== cellEl) ?? [...cellEl.querySelectorAll<HTMLElement>('[tabindex]')].find((node) => canFocus(node));
        if (control) {
          event.preventDefault();
          focusElement(control);
        }
        return undefined;
      }
      const from = (cellEl ? placeOf(cellEl) : undefined) ?? activeOf(store.get()) ?? firstFor(store.get());
      if (!from) return undefined;
      const ctrl = event.ctrlKey || event.metaKey;
      const rtl = isRTL(target ?? cellEl);
      const gridEnds = ctrl || options.homeEnd?.() === 'grid';
      let to: GridCell | null | undefined;
      switch (event.key) {
        case 'ArrowUp':
        case 'ArrowDown':
          if (ctrl) return undefined;
          to = step(from, event.key === 'ArrowDown' ? 1 : -1, 0);
          break;
        case 'ArrowLeft':
        case 'ArrowRight': {
          if (ctrl) return undefined;
          const delta = (event.key === 'ArrowRight') !== rtl ? 1 : -1;
          to = options.wrap?.() === 'flow' ? flow(from, delta) : step(from, 0, delta);
          break;
        }
        case 'Home':
          to = gridEnds ? first() : rowEnd(from.row, 'start');
          break;
        case 'End':
          to = gridEnds ? last() : rowEnd(from.row, 'end');
          break;
        case 'PageUp':
        case 'PageDown':
          // Ctrl or Cmd with Page Up or Down switches browser tabs (review wave2-xfamily XG-16).
          if (ctrl) return undefined;
          to = page(from, event.key === 'PageDown' ? 1 : -1);
          break;
        default:
          return undefined;
      }
      event.preventDefault();
      const cell = to ?? from;
      const shift = event.shiftKey;
      if (byCell.same(cell, from)) {
        if (cellEl && cellEl.ownerDocument.activeElement !== cellEl && !inside) focusCell(cell);
        return { cell, from, reason: 'list-navigation', shift };
      }
      if (!focus(cell, { reason: 'list-navigation', event, shift })) return undefined;
      return { cell, from, reason: 'list-navigation', shift };
    },
    pointerdown(event, cell) {
      // A secondary or middle button, or a press the app prevented, leaves the active cell alone (review XF-10).
      if (event.defaultPrevented || event.button !== 0) return false;
      return focus(cell, { reason: 'item-press', event, shift: event.shiftKey });
    },
    check,
  };
  return grid;
}
