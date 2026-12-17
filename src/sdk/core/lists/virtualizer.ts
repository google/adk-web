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

import type { CssDeclarations } from '../kernel/attrs.ts';
import { isRTL } from '../kernel/env.ts';
import type { RovingMoveContext } from '../focus/rovingFocus.ts';

/** One cell to render: its index and key, where its row starts along the scroller (px, page coordinates), and its lane. */
export interface VirtualItem {
  index: number;
  key: string;
  /** Start along the scroll axis, in the scroller's own coordinates: place the cell here. */
  start: number;
  /** The row's size along the scroll axis. */
  size: number;
  /** The column (lane) for a grid; 0 in a plain list. */
  lane: number;
}

export type VirtualAlign = 'auto' | 'start' | 'center' | 'end';

/** When work runs: a frame for size reads. Tests pass a manual one. */
export interface VirtualScheduler {
  frame(callback: () => void): number;
  cancel(handle: number): void;
}

export interface VirtualizerOptions {
  /** How many cells. Read on every update, so a list that loads more can grow. */
  count: () => number;
  /** A cell's size before it is measured, px. */
  estimate: (index: number) => number;
  /** A stable key per cell, so a measured size follows its cell across sort and filter. Defaults to the index. */
  key?: (index: number) => string;
  /** Rows rendered past each edge. Defaults to 4. */
  overscan?: number;
  horizontal?: boolean;
  /** Cells per row: a grid of equal columns. Defaults to 1. */
  lanes?: () => number;
  /** Px between rows. Defaults to 0. */
  gap?: number;
  /** Px in the scroller before the first row (a sticky header). Read live. */
  scrollMargin?: () => number;
  /** Cells rendered wherever the scroller is, so focus never drops to the page. */
  keep?: () => readonly number[];
  /**
   * Keeps the cell that holds DOM focus rendered when it scrolls out of the window, measured or not: the focused
   * element's nearest `[data-index]` inside the scroller (spread `rowAttrs`). Defaults to true.
   */
  keepFocused?: boolean;
  /** Runs once per `count` when the window comes within `endThreshold` rows of the end. */
  onEnd?: () => void;
  endThreshold?: number;
  /**
   * The largest element size the scroller's spacer may take, px. Past it the virtualizer scales scroll positions,
   * so a million rows stay inside the browser's limit (about 33.5 million px in Chromium and WebKit, 17.9 million in
   * Firefox). Defaults to 8,000,000.
   */
  maxSize?: number;
  /** The viewport size before `bind` measures it (the first render, a server render). */
  initialViewport?: number;
  /**
   * What scrolls. `element` (default): the element passed to `bind`. `window`: the page scrolls, and the element
   * passed to `bind` is the list itself, wherever it sits in the page; its distance from the page top is read live,
   * and the viewport is the window. Vertical lists and left-to-right horizontal ones.
   */
  scrollTarget?: 'element' | 'window';
  scheduler?: VirtualScheduler;
}

export interface Virtualizer {
  /** Connects the scroller: reads its scroll position and size. Returns the cleanup. */
  bind(scroller: HTMLElement): () => void;
  /** Watches a rendered cell's size. Put `data-index` on it (rowAttrs does) so a reused element follows its index. */
  measure(el: HTMLElement, index: number): () => void;
  /** Records a size directly (a cell measured another way). */
  resize(index: number, size: number): void;
  /** The cells to render. Same array until something changes, so it works as a store snapshot. */
  items(): readonly VirtualItem[];
  /** The spacer's size along the axis, px: the total, capped at `maxSize`. */
  size(): number;
  /** The unscaled total, px. */
  totalSize(): number;
  /** Logical px per physical px: 1 below `maxSize`. */
  scale(): number;
  scrollToIndex(index: number, init?: { align?: VirtualAlign; behavior?: ScrollBehavior }): void;
  /** The index of the cell at a logical offset. */
  indexAt(offset: number): number;
  /**
   * Lays every row out again and notifies: call it after `estimate`, `gap` or `horizontal` changed. A new key order
   * (a sort or filter that keeps the count) is found by itself from the rendered window's keys.
   */
  refresh(): void;
  subscribe(listener: () => void): () => void;
  /**
   * Checks the rendered window's keys against `key` after the data changed, and lays out again and notifies only when
   * they moved (a sort or filter that kept the count). Cheap: call it after every data change (the hook does).
   */
  sync(): void;
  /** `aria-setsize`, `aria-posinset` and `data-index` for a cell. */
  rowAttrs(index: number): Record<string, string>;
  /** The cell's position: absolutely placed along the axis (inline start in a horizontal list, RTL included). */
  itemStyle(item: VirtualItem): CssDeclarations;
  /** The spacer's style: its size along the axis. */
  spacerStyle(): CssDeclarations;
  destroy(): void;
}

const browserScheduler: VirtualScheduler = {
  frame: (callback) =>
    typeof requestAnimationFrame === 'function' ? requestAnimationFrame(callback) : (setTimeout(callback, 16) as unknown as number),
  cancel: (handle) => (typeof cancelAnimationFrame === 'function' ? cancelAnimationFrame(handle) : clearTimeout(handle)),
};

/** The default cap on the spacer size (px), under every browser's maximum element size. */
export const VIRTUAL_MAX_SIZE = 8_000_000;

/**
 * Renders a long list or grid by rendering only the cells in view. Sizes are estimated, then measured with a
 * ResizeObserver whose readings land in the next animation frame (no ResizeObserver loop error in WebKit). A size
 * change above the viewport moves the scroll position with it; a horizontal list reads RTL's negative
 * `scrollLeft`; past `maxSize` scroll positions scale, so a million rows fit the browser's element size limit.
 * Keyboard focus on unrendered cells comes from `createRovingFocus` `order` + `reveal` (`scrollToIndex`).
 */
export function createVirtualizer(options: VirtualizerOptions): Virtualizer {
  const scheduler = options.scheduler ?? browserScheduler;
  // Read when used, so a hook that passes fresh options (a getter object) changes them without a remount.
  const overscanOf = () => options.overscan ?? 4;
  const gapOf = () => options.gap ?? 0;
  const maxSizeOf = () => options.maxSize ?? VIRTUAL_MAX_SIZE;
  const horizontal = () => !!options.horizontal;
  const onWindow = () => options.scrollTarget === 'window';
  const keyOf = (index: number) => options.key?.(index) ?? String(index);
  const lanes = () => Math.max(1, Math.floor(options.lanes?.() ?? 1));
  const margin = () => options.scrollMargin?.() ?? 0;

  const sizes = new Map<string, number>();
  const listeners = new Set<() => void>();
  let scroller: HTMLElement | null = null;
  let physical = 0;
  let viewport = options.initialViewport ?? 0;
  let starts = new Float64Array(1);
  let rowCount = 0;
  let laneCount = 1;
  let dirtyFrom = 0;
  let snapshot: VirtualItem[] = [];
  let stale = true;
  let endedAt = -1;
  let ours: number | null = null;
  let observer: ResizeObserver | null = null;
  const watched = new Map<Element, number>();
  const pendingReads = new Set<HTMLElement>();
  let frame: number | null = null;
  let destroyed = false;

  /** The index of the cell that holds DOM focus, measured or not: its nearest `[data-index]` inside the scroller, or -1. */
  function focusedIndex(): number {
    const active = scroller?.ownerDocument.activeElement;
    if (!scroller || !active || active === scroller || !scroller.contains(active)) return -1;
    const row = active.closest('[data-index]');
    if (row && scroller.contains(row)) {
      const index = Number(row.getAttribute('data-index'));
      if (Number.isInteger(index)) return index;
    }
    for (const [el, index] of watched) {
      if (el === active || el.contains(active)) return index;
    }
    return -1;
  }

  const cellSize = (index: number) => (sizes.size ? (sizes.get(keyOf(index)) ?? options.estimate(index)) : options.estimate(index));
  function rowSize(row: number): number {
    if (laneCount === 1) return cellSize(row);
    const first = row * laneCount;
    const last = Math.min(options.count(), first + laneCount);
    let size = 0;
    for (let i = first; i < last; i++) size = Math.max(size, cellSize(i));
    return size;
  }

  /** Rebuilds row starts from the first stale row. O(rows) once; a resize below rebuilds only from there. */
  function layout() {
    const count = options.count();
    const nextLanes = lanes();
    const nextRows = Math.ceil(count / nextLanes);
    if (nextLanes !== laneCount || nextRows !== rowCount) {
      if (nextLanes !== laneCount) dirtyFrom = 0;
      else dirtyFrom = Math.min(dirtyFrom, rowCount);
      laneCount = nextLanes;
      if (starts.length < nextRows + 1) {
        const grown = new Float64Array(Math.max(nextRows + 1, starts.length * 2));
        grown.set(starts.subarray(0, Math.min(starts.length, rowCount + 1)));
        starts = grown;
      }
      rowCount = nextRows;
    }
    if (dirtyFrom > rowCount) return;
    const gap = gapOf();
    let at = dirtyFrom === 0 ? 0 : (starts[dirtyFrom] ?? 0);
    for (let row = dirtyFrom; row < rowCount; row++) {
      starts[row] = at;
      at += rowSize(row) + (row < rowCount - 1 ? gap : 0);
    }
    starts[rowCount] = at;
    dirtyFrom = rowCount + 1;
  }

  const total = () => {
    layout();
    return starts[rowCount] ?? 0;
  };
  const physicalSize = () => Math.min(total(), maxSizeOf());
  /** Logical px per physical px. */
  function scale(): number {
    const all = total();
    const maxSize = maxSizeOf();
    if (all <= maxSize) return 1;
    const room = Math.max(1, maxSize - viewport);
    return Math.max(1, (all - viewport) / room);
  }
  const logicalOffset = () => Math.max(0, physical * scale() - margin());

  function rowAt(offset: number): number {
    layout();
    let low = 0;
    let high = rowCount - 1;
    while (low < high) {
      const middle = (low + high) >> 1;
      if ((starts[middle + 1] ?? 0) <= offset) low = middle + 1;
      else high = middle;
    }
    return Math.max(0, low);
  }

  /**
   * Whether the keys at the indexes rendered last time changed (a sort or a filter that kept the count): row starts
   * are cached per index, so they are laid out again. Checks the rendered window only, so it costs nothing to scroll.
   */
  function keysMoved(count: number): boolean {
    if (!options.key) return false;
    for (const item of snapshot) {
      if (item.index < count && keyOf(item.index) !== item.key) return true;
    }
    return false;
  }

  function build(): VirtualItem[] {
    const count = options.count();
    if (keysMoved(count)) dirtyFrom = 0;
    layout();
    if (!count) return [];
    const overscan = overscanOf();
    const from = logicalOffset();
    const to = from + viewport;
    const first = Math.max(0, rowAt(from) - overscan);
    const last = Math.min(rowCount - 1, rowAt(Math.max(from, to - 0.5)) + overscan);
    const rows = new Set<number>();
    for (let row = first; row <= last; row++) rows.add(row);
    for (const index of options.keep?.() ?? []) if (index >= 0 && index < count) rows.add(Math.floor(index / laneCount));
    const focused = options.keepFocused === false ? -1 : focusedIndex();
    if (focused >= 0 && focused < count) rows.add(Math.floor(focused / laneCount));
    const shift = physical - physical * scale() + margin();
    const endThreshold = options.endThreshold ?? 10;
    const items: VirtualItem[] = [];
    for (const row of [...rows].sort((a, b) => a - b)) {
      const start = (starts[row] ?? 0) + shift;
      const size = rowSize(row);
      for (let lane = 0; lane < laneCount; lane++) {
        const index = row * laneCount + lane;
        if (index >= count) break;
        items.push({ index, key: keyOf(index), start, size, lane });
      }
    }
    if (options.onEnd && last >= rowCount - 1 - endThreshold && endedAt !== count) {
      endedAt = count;
      queueMicrotask(() => {
        if (!destroyed) options.onEnd?.();
      });
    }
    return items;
  }

  function notify() {
    stale = true;
    for (const listener of [...listeners]) listener();
  }

  const isRtlHorizontal = () => horizontal() && !!scroller && !onWindow() && isRTL(scroller);
  const viewOf = (el: HTMLElement) => el.ownerDocument.defaultView;
  /** Window scrolling: where the list starts in the page, along the axis (read live, so content above may change). */
  function pageOffset(el: HTMLElement): number {
    const view = viewOf(el);
    const rect = el.getBoundingClientRect();
    return horizontal() ? rect.left + (view?.scrollX ?? 0) : rect.top + (view?.scrollY ?? 0);
  }
  function readScroll(el: HTMLElement) {
    if (onWindow()) {
      const view = viewOf(el);
      const page = horizontal() ? (view?.scrollX ?? 0) : (view?.scrollY ?? 0);
      return Math.max(0, page - pageOffset(el));
    }
    if (!horizontal()) return el.scrollTop;
    return isRtlHorizontal() ? Math.abs(el.scrollLeft) : el.scrollLeft;
  }
  function writeScroll(el: HTMLElement, value: number, behavior?: ScrollBehavior) {
    const next = Math.max(0, value);
    ours = next;
    if (onWindow()) {
      const view = viewOf(el);
      const target = pageOffset(el) + next;
      const prop = horizontal() ? 'left' : 'top';
      view?.scrollTo?.({ [prop]: target, behavior: behavior === 'smooth' ? 'smooth' : 'auto' });
      physical = next;
      return;
    }
    const signed = horizontal() && isRtlHorizontal() ? -next : next;
    const prop = horizontal() ? 'left' : 'top';
    if (behavior === 'smooth' && typeof el.scrollTo === 'function') el.scrollTo({ [prop]: signed, behavior });
    else if (horizontal()) el.scrollLeft = signed;
    else el.scrollTop = signed;
    physical = next;
  }

  function record(index: number, size: number) {
    if (index < 0 || index >= options.count() || !(size >= 0)) return;
    const key = keyOf(index);
    const before = cellSize(index);
    if (sizes.get(key) === size) return;
    layout();
    const row = Math.floor(index / laneCount);
    const rowBefore = rowSize(row);
    sizes.set(key, size);
    const delta = rowSize(row) - rowBefore;
    dirtyFrom = Math.min(dirtyFrom, row);
    // A row that grew or shrank wholly above the viewport would push what the reader sees: move the scroll with it.
    const rowEnd = (starts[row] ?? 0) + rowBefore;
    if (delta !== 0 && scroller && rowEnd <= logicalOffset() && before !== size) {
      writeScroll(scroller, physical + delta / scale());
    }
    notify();
  }

  function readSizes() {
    frame = null;
    if (destroyed) return;
    for (const el of pendingReads) {
      if (!el.isConnected) continue;
      const index = Number(el.getAttribute('data-index') ?? watched.get(el) ?? -1);
      const rect = el.getBoundingClientRect();
      // A row with no box at all (inside a `display: none` panel, or never laid out) keeps its estimate: recording 0
      // would pull every row after it up and move the window. It reports again once it is shown.
      if (rect.width === 0 && rect.height === 0 && typeof el.getClientRects === 'function' && el.getClientRects().length === 0) continue;
      record(index, horizontal() ? rect.width : rect.height);
    }
    pendingReads.clear();
  }

  function scheduleRead(el: HTMLElement) {
    pendingReads.add(el);
    if (frame === null) frame = scheduler.frame(readSizes);
  }

  const virtualizer: Virtualizer = {
    bind(el) {
      scroller = el;
      const view = el.ownerDocument.defaultView;
      const windowed = onWindow();
      const readViewport = () => {
        const next = windowed ? (horizontal() ? (view?.innerWidth ?? 0) : (view?.innerHeight ?? 0)) : horizontal() ? el.clientWidth : el.clientHeight;
        if (next !== viewport) {
          viewport = next;
          notify();
        }
      };
      physical = readScroll(el);
      readViewport();
      const onScroll = () => {
        const next = readScroll(el);
        if (ours !== null && Math.abs(next - ours) < 1) ours = null;
        if (next === physical) return;
        physical = next;
        notify();
      };
      const source: EventTarget | null = windowed ? view : el;
      source?.addEventListener('scroll', onScroll, { passive: true });
      const onResize = () => readViewport();
      if (windowed) view?.addEventListener('resize', onResize);
      const sizeObserver = !windowed && view?.ResizeObserver ? new view.ResizeObserver(() => scheduler.frame(readViewport)) : null;
      sizeObserver?.observe(el);
      notify();
      return () => {
        source?.removeEventListener('scroll', onScroll);
        if (windowed) view?.removeEventListener('resize', onResize);
        sizeObserver?.disconnect();
        if (scroller === el) scroller = null;
      };
    },
    measure(el, index) {
      watched.set(el, index);
      const view = el.ownerDocument.defaultView;
      if (!observer && view?.ResizeObserver) {
        // The callback only queues: sizes are read and written in the next frame, outside the observer's delivery.
        observer = new view.ResizeObserver((entries) => {
          for (const entry of entries) scheduleRead(entry.target as HTMLElement);
        });
      }
      observer?.observe(el);
      scheduleRead(el);
      return () => {
        watched.delete(el);
        pendingReads.delete(el);
        observer?.unobserve(el);
      };
    },
    resize: record,
    items() {
      if (stale) {
        snapshot = build();
        stale = false;
      }
      return snapshot;
    },
    size: physicalSize,
    totalSize: total,
    scale,
    scrollToIndex(index, init = {}) {
      const count = options.count();
      if (!count) return;
      const clamped = Math.min(count - 1, Math.max(0, index));
      layout();
      const row = Math.floor(clamped / laneCount);
      const start = starts[row] ?? 0;
      const size = rowSize(row);
      const view = logicalOffset();
      const align = init.align ?? 'auto';
      let target: number;
      if (align === 'start') target = start;
      else if (align === 'end') target = start + size - viewport;
      else if (align === 'center') target = start + size / 2 - viewport / 2;
      else if (start < view) target = start;
      else if (start + size > view + viewport) target = start + size - viewport;
      else return;
      const physicalTarget = (Math.max(0, target) + margin()) / scale();
      if (scroller) writeScroll(scroller, Math.min(physicalTarget, Math.max(0, physicalSize() - viewport + margin())), init.behavior);
      else physical = physicalTarget;
      notify();
    },
    indexAt(offset) {
      return Math.min(options.count() - 1, rowAt(offset) * laneCount);
    },
    refresh() {
      dirtyFrom = 0;
      notify();
    },
    sync() {
      if (!keysMoved(options.count())) return;
      dirtyFrom = 0;
      notify();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    rowAttrs(index) {
      return { 'aria-setsize': String(options.count()), 'aria-posinset': String(index + 1), 'data-index': String(index) };
    },
    itemStyle(item) {
      const lanePct = 100 / laneCount;
      if (horizontal()) {
        return {
          position: 'absolute',
          top: laneCount > 1 ? `${item.lane * lanePct}%` : 0,
          'inset-inline-start': `${item.start}px`,
          height: laneCount > 1 ? `${lanePct}%` : '100%',
        };
      }
      return {
        position: 'absolute',
        top: `${item.start}px`,
        'inset-inline-start': laneCount > 1 ? `${item.lane * lanePct}%` : 0,
        width: laneCount > 1 ? `${lanePct}%` : '100%',
      };
    },
    spacerStyle() {
      const px = `${physicalSize() + margin()}px`;
      return horizontal() ? { position: 'relative', width: px, height: '100%' } : { position: 'relative', height: px, width: '100%' };
    },
    destroy() {
      destroyed = true;
      if (frame !== null) scheduler.cancel(frame);
      frame = null;
      observer?.disconnect();
      observer = null;
      watched.clear();
      pendingReads.clear();
      listeners.clear();
      scroller = null;
    },
  };
  return virtualizer;
}

/**
 * Arrow keys for a virtual grid of `lanes` columns, as a `createRovingFocus` `move`: Up and Down move a row, Left and
 * Right a cell (swapped in RTL), Home and End the row's ends, Ctrl+Home and Ctrl+End the first and last cells,
 * PageUp and PageDown `rowsPerPage` rows. Works over unrendered keys, since roving walks its full `order`.
 */
export function virtualGridMove(init: { lanes: () => number; rowsPerPage?: () => number }) {
  return (event: KeyboardEvent, context: RovingMoveContext<unknown>): string | undefined => {
    const keys = context.items.map((item) => item.key);
    const index = keys.indexOf(context.from.key);
    if (index === -1) return undefined;
    const lanes = Math.max(1, init.lanes());
    const page = (init.rowsPerPage?.() ?? 10) * lanes;
    const rowStart = index - (index % lanes);
    const forward = context.rtl ? 'ArrowLeft' : 'ArrowRight';
    const backward = context.rtl ? 'ArrowRight' : 'ArrowLeft';
    let next: number;
    if (event.key === 'ArrowDown') next = index + lanes;
    else if (event.key === 'ArrowUp') next = index - lanes;
    else if (event.key === forward) next = index + 1;
    else if (event.key === backward) next = index - 1;
    else if (event.key === 'Home') next = event.ctrlKey || event.metaKey ? 0 : rowStart;
    else if (event.key === 'End') next = event.ctrlKey || event.metaKey ? keys.length - 1 : Math.min(keys.length - 1, rowStart + lanes - 1);
    else if (event.key === 'PageDown') next = Math.min(keys.length - 1, index + page);
    else if (event.key === 'PageUp') next = Math.max(0, index - page);
    else return undefined;
    if (next < 0 || next >= keys.length) return undefined;
    return keys[next];
  };
}
