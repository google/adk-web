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

import { useLayoutEffect, useState, useSyncExternalStore, type CSSProperties, type RefCallback } from 'react';
import { createStore } from '../core/kernel/store.ts';
import { TILE_MIN_WIDTH, createTileGrid, tileColumnsAt, tileGridTemplate, tilesFitting, type TileGrid } from '../core/groups/tileGrid.ts';
import { GROUP_GAP_PX, groupOuterCorners, type GroupCorners, type GroupLayout } from '../core/groups/groupCorners.ts';
import { groupFillCorners, groupFillOf, type GroupFill } from '../core/groups/groupFill.ts';
import { styleObject } from './reactProps.ts';
import { useDestroyOnUnmount } from './useDestroyOnUnmount.ts';

export interface UseTileGroupOptions {
  /** The tiles in the group. */
  count: number;
  /** The narrowest a tile gets, in px. Default 200 (`TILE_MIN_WIDTH`; see `TILE_MIN_PRESETS`). */
  minWidth?: number;
  /** The seam between tiles, in px. Default 4. */
  gap?: number;
  /** A width the host already knows (controlled): the hook stops measuring. */
  width?: number;
  /** Hears the columns when a resize changes them. */
  onColumnsChange?: (columns: number) => void;
  /**
   * No row with an empty slot (`groupFillOf`; a gallery of object cards): the rows split
   * the tiles as evenly as they can on at most the columns that fit, and a shorter row's tiles widen to share it, so
   * the outline is one rectangle and only its four corners take the card corner. Each tile spans `spanOf(index)` tracks.
   */
  fill?: boolean;
  /** With `fill`, a full-width card joins 4px under the last row, so bottom corners stay small. */
  below?: boolean;
}

export interface UseTileGroupResult {
  /** A stable callback ref for the grid element (destructure it: `const { attach } = useTileGroup(...)`, then `ref={attach}`): measures it now and on every resize. */
  attach: RefCallback<HTMLElement>;
  /** Measures an element you hold in your own ref (call it in a layout effect). Returns the cleanup. */
  observe(el: Element | null | undefined): () => void;
  columns: number;
  /** The width the columns come from: the measured width, the controlled one, or 0 before the first measure. */
  width: number;
  /** The grid's tracks: one equal column per tile on a row. */
  style: CSSProperties;
  /** The corners of the tile at `index` (true: the card corner), by its place in the group. */
  corners(index: number): GroupCorners;
  /** The layout for a class renderer: `{ columns, phone: false }`. With `fill`, use `corners(index)` instead. */
  layout: GroupLayout;
  /** How many tracks the tile at `index` spans: 1, or its share of a row with `fill`. */
  spanOf(index: number): number;
  /** With `fill`, the rows the tiles take; else null. */
  fill: GroupFill | null;
  grid: TileGrid<TileState>;
}

type TileState = { width: number };

function createKit(initial: UseTileGroupOptions) {
  let options = initial;
  const store = createStore<TileState>({ width: 0 });
  const destroyers: (() => void)[] = [];
  const grid = createTileGrid<TileState, 'width'>(
    { store, onDestroy: (cleanup) => destroyers.push(cleanup) },
    {
      key: 'width',
      count: () => options.count,
      minWidth: () => options.minWidth ?? TILE_MIN_WIDTH,
      gap: () => options.gap ?? GROUP_GAP_PX,
      width: () => options.width,
      onColumnsChange: (columns) => options.onColumnsChange?.(columns),
    },
  );
  let release: (() => void) | null = null;
  const attach: RefCallback<HTMLElement> = (el) => {
    release?.();
    release = el ? grid.observe(el) : null;
  };
  return {
    store,
    grid,
    attach,
    setOptions(next: UseTileGroupOptions) {
      options = next;
    },
    destroy() {
      release?.();
      release = null;
      destroyers.splice(0).forEach((cleanup) => cleanup());
    },
  };
}

/**
 * A connected tile group whose columns follow its own width: every tile on one row while each
 * keeps `minWidth`, else the count that leaves the fewest empty slots in the last row. Every tile on one row until it
 * is measured. Class names stay with the caller: map `corners(i)` (or `layout`) to the kit's corner classes.
 */
export function useTileGroup(options: UseTileGroupOptions): UseTileGroupResult {
  const [kit] = useState(() => createKit(options));
  useLayoutEffect(() => {
    kit.setOptions(options);
  });
  const width = useSyncExternalStore(kit.store.subscribe, () => kit.store.get().width, () => kit.store.get().width);
  useDestroyOnUnmount(kit.destroy);
  // Columns come from this render's options, so a controlled width or a new count shows in the same render.
  const used = options.width !== undefined && Number.isFinite(options.width) ? Math.max(0, options.width) : width;
  const columns = tileColumnsAt(options.count, used, options.minWidth ?? TILE_MIN_WIDTH, options.gap ?? GROUP_GAP_PX);
  const count = options.count;
  if (options.fill) {
    // At most the tiles that fit across the width; every tile on one row until it is measured.
    const fit = used > 0 ? tilesFitting(used, options.minWidth ?? TILE_MIN_WIDTH, options.gap ?? GROUP_GAP_PX) : count;
    const fill = groupFillOf(count, Math.max(1, Math.min(count, fit)));
    const corners = groupFillCorners(fill, false, options.below);
    const firstRow = fill.rows[0]?.length ?? 1;
    return {
      attach: kit.attach,
      observe: kit.grid.observe,
      columns: firstRow,
      width: used,
      style: styleObject(tileGridTemplate(fill.tracks)),
      corners: (index) => corners[index] ?? { ss: false, se: false, es: false, ee: false },
      layout: { columns: firstRow, phone: false },
      spanOf: (index) => fill.spans[index] ?? 1,
      fill,
      grid: kit.grid,
    };
  }
  return {
    attach: kit.attach,
    observe: kit.grid.observe,
    columns,
    width: used,
    style: styleObject(tileGridTemplate(columns)),
    corners: (index) => groupOuterCorners(index, count, columns),
    layout: { columns, phone: false },
    spanOf: () => 1,
    fill: null,
    grid: kit.grid,
  };
}
