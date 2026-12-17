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

/**
 * Column math for connected groups: how many tiles fit across a width with
 * the group's 4px seams, which column count leaves the fewest empty slots in the last row (five tiles read 3 + 2,
 * never 4 + 1), and the Key metrics rule. `createTileGrid` keeps a group's measured width in a store and answers its
 * columns, so a hook or a primitive can follow the group's own width (the nav panel open or closed counts).
 */
import { css, type CssDeclarations } from '../kernel/attrs.ts';
import type { Store } from '../kernel/store.ts';
import { GROUP_GAP_PX, groupOuterCorners, type GroupCorners, type GroupLayout } from './groupCorners.ts';

/** The narrowest a tile gets before the row breaks, in px (the page default). */
export const TILE_MIN_WIDTH = 200;

/**
 * ACC's tile minimums by host, in px: Eval run results and the page default (`page`), a run's figures on the page
 * (`runFigures`) and in the compact canvas (`runFiguresCompact`), an extension panel's tiles (`panel`) and its
 * scorecard (`scorecard`).
 */
export const TILE_MIN_PRESETS = {
  page: 200,
  runFigures: 132,
  runFiguresCompact: 96,
  panel: 280,
  scorecard: 220,
} as const;

const whole = (value: number, fallback = 1): number => (Number.isFinite(value) ? Math.max(1, Math.floor(value)) : fallback);

/** The empty slots `count` members leave in the last row on `columns` columns. */
export function emptySlots(count: number, columns: number): number {
  const n = whole(count);
  const cols = whole(columns);
  return Math.ceil(n / cols) * cols - n;
}

/**
 * The columns for `count` tiles when `fit` fit across: all of them on one row when they fit; else, from the widest
 * down to half of it (never under two), the count that leaves the fewest empty slots in the last row, a tie taking
 * more columns (fewer rows).
 */
export function tileColumnsOf(count: number, fit: number): number {
  const n = whole(count);
  const max = Math.max(1, Math.min(whole(fit, n), n));
  if (max === n || max <= 2) return max;
  let best = max;
  for (let columns = max - 1; columns >= Math.max(2, Math.ceil(max / 2)); columns--) if (emptySlots(n, columns) < emptySlots(n, best)) best = columns;
  return best;
}

/**
 * How many tiles of at least `minWidth` fit across `width`, with a `gap` seam between them (the group's 4px by
 * default). Always at least one; a width that is not a finite positive number fits one.
 */
export function tilesFitting(width: number, minWidth = TILE_MIN_WIDTH, gap = GROUP_GAP_PX): number {
  if (!Number.isFinite(width) || width <= 0) return 1;
  const tile = Math.max(1, Number.isFinite(minWidth) ? minWidth : TILE_MIN_WIDTH) + Math.max(0, gap);
  return Math.max(1, Math.floor((width + Math.max(0, gap)) / tile));
}

/**
 * The columns of a width-driven tile group: every tile on one row while the width is unknown (0), else
 * `tileColumnsOf(count, tilesFitting(width, minWidth, gap))`.
 */
export function tileColumnsAt(count: number, width: number, minWidth = TILE_MIN_WIDTH, gap = GROUP_GAP_PX): number {
  return tileColumnsOf(count, Number.isFinite(width) && width > 0 ? tilesFitting(width, minWidth, gap) : count);
}

/**
 * The Key metrics grid's columns at full width: up to four cards on one row; more take 3 or 4
 * by the fewest empty slots in the last row, a tie taking 4. With `maxColumns` 3 (Manager) never more than three.
 */
export function statusColumnsOf(count: number, maxColumns: 3 | 4 = 4): number {
  const n = whole(count);
  if (maxColumns === 3) return Math.min(n, 3);
  if (n <= 4) return n;
  return emptySlots(n, 3) < emptySlots(n, 4) ? 3 : 4;
}

/**
 * A layout that takes `wide` columns from a breakpoint (`variant`) and at most `narrowMax` under it, or one layout
 * when the two agree. The Key metrics take two across under 900px: `splitLayout(statusColumnsOf(n), 2, wide)`.
 */
export function splitLayout(wide: number, narrowMax: number, variant: string): GroupLayout {
  const columns = whole(wide);
  const narrow = Math.min(columns, whole(narrowMax));
  return narrow === columns ? { columns } : { columns: narrow, at: { variant, columns } };
}

/** The grid's tracks: one equal column per tile on a row, as CSS declarations (React gets a style object). */
export const tileGridTemplate = (columns: number): CssDeclarations =>
  css({ 'grid-template-columns': `repeat(${whole(columns)}, minmax(0, 1fr))` });

/** What a tile grid writes into its store: the group's measured width (0 until measured). */
export type TileGridState = Record<string, unknown>;

export interface TileGridOptions<K extends string> {
  /** The state key the grid writes its measured width to. */
  key: K;
  /** The tiles in the group. */
  count: () => number;
  /** The narrowest a tile gets. Default `TILE_MIN_WIDTH` (200). */
  minWidth?: () => number;
  /** The seam between tiles. Default `GROUP_GAP_PX` (4). */
  gap?: () => number;
  /** A width the host already knows (controlled): the grid stops measuring and uses it. */
  width?: () => number | undefined;
  /** Hears the columns when a new width changes them. */
  onColumnsChange?: (columns: number) => void;
}

/** A width-driven connected tile group. */
export interface TileGrid<S> {
  /** The columns for a state: every tile on one row until a width is known. */
  columns(state?: S): number;
  /** The width in use: the controlled width, else the measured one (0 until measured). */
  width(state?: S): number;
  /** The corners of the tile at `index` (no phone stack: the columns follow the group's width at every size). */
  corners(index: number, state?: S): GroupCorners;
  /** The layout the corners use: `{ columns, phone: false }`. */
  layout(state?: S): GroupLayout;
  /** Measures `el` now and on every resize (ResizeObserver where it exists). Returns the cleanup. */
  observe(el: Element | null | undefined): () => void;
  /** Records a width, as a measurement would (for a host with its own observer). */
  setWidth(width: number): void;
}

/** Creates a tile grid over a store key that holds the group's measured width. */
export function createTileGrid<S extends TileGridState, K extends string & keyof S>(
  context: { store: Store<S>; onDestroy?: (cleanup: () => void) => void },
  options: TileGridOptions<K>,
): TileGrid<S> {
  const { store } = context;
  const measured = (state: S = store.get()): number => {
    const value = state[options.key];
    return typeof value === 'number' && Number.isFinite(value) ? value : 0;
  };
  const widthOf = (state?: S): number => {
    const controlled = options.width?.();
    return controlled !== undefined && Number.isFinite(controlled) ? Math.max(0, controlled) : measured(state);
  };
  const columns = (state?: S): number => {
    return tileColumnsAt(options.count(), widthOf(state), options.minWidth?.() ?? TILE_MIN_WIDTH, options.gap?.() ?? GROUP_GAP_PX);
  };
  const setWidth = (width: number) => {
    const before = columns();
    store.set({ [options.key]: Number.isFinite(width) ? Math.max(0, width) : 0 } as Partial<S>);
    const after = columns();
    if (after !== before) options.onColumnsChange?.(after);
  };
  const cleanups = new Set<() => void>();
  const observe = (el: Element | null | undefined): (() => void) => {
    if (!el) return () => {};
    const measure = () => {
      if (options.width?.() !== undefined) return;
      setWidth(el.clientWidth);
    };
    measure();
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
    observer?.observe(el);
    const cleanup = () => {
      observer?.disconnect();
      cleanups.delete(cleanup);
    };
    cleanups.add(cleanup);
    return cleanup;
  };
  context.onDestroy?.(() => [...cleanups].forEach((cleanup) => cleanup()));
  return {
    columns,
    width: widthOf,
    corners: (index, state) => groupOuterCorners(index, options.count(), columns(state)),
    layout: (state) => ({ columns: columns(state), phone: false }),
    observe,
    setWidth,
  };
}
