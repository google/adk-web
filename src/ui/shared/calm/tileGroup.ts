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
 * A row of stat tiles as one connected group, like the key metrics cards on the home page. The tiles sit 4px apart (`ACC_GROUP_GAP`) with the card corner on the group's outline and UI kit
 * small where two tiles meet (`accGroupCornerClass`). Each tile keeps its own frame and anatomy:
 * only the gap and the corners are the group's. No reorder: the tiles are a fixed summary, not a list the person picks.
 *
 * The columns come from the group's own width, so the nav panel open or closed counts: every tile on one row while each
 * keeps `ACC_TILE_MIN_WIDTH`, else the count that leaves the fewest empty slots in the last row (five tiles read 3 + 2,
 * never 4 + 1).
 *
 * A page that draws stat tiles uses the SDK pattern, which renders the group and its tiles from this kit's classes:
 * `TileGroup` and `TileGroupTile` (`src/sdk/patterns/tile-group/`, docs `src/sdk/docs/patterns-tile-group.md`). This
 * module stays as the adapter for hosts that lay their own tiles out (Eval run results, a run's figures with a band
 * joined under them, an extension panel's scorecards); its exports do not change.
 */
import { useLayoutEffect, useRef, type CSSProperties, type RefObject } from 'react';
import { tileColumnsOf as coreTileColumnsOf, tilesFitting as coreTilesFitting } from '../../../sdk/core/groups/tileGrid.ts';
import { useTileGroup as useSdkTileGroup } from '../../../sdk/react/useTileGroup.ts';
import type { GroupCorners } from '../../../sdk/core/groups/groupCorners.ts';
import { ACC_GROUP_CORNERS, ACC_GROUP_GAP, ACC_GROUP_GAP_PX, groupCornerClass, type GroupCorner } from './statusGroup.ts';

/** The narrowest a tile gets before the row breaks (the 200px the tiles' auto-fill grid kept). */
export const ACC_TILE_MIN_WIDTH = 200;

/** The tiles' grid: one connected group. Its track count comes from `useAccTileGroup` (`style`). */
export const ACC_TILE_GROUP = `grid ${ACC_GROUP_GAP}`;

/**
 * The columns for `count` tiles when `fit` fit across: all of them on one row when they fit; else, from the widest down
 * to half of it (never under two), the count that leaves the fewest empty slots in the last row, a tie taking more
 * columns (fewer rows). The math is the SDK's (`src/sdk/core/groups/tileGrid.ts`).
 */
export const tileColumnsOf = (count: number, fit: number): number => coreTileColumnsOf(count, fit);

/** How many tiles of at least `minWidth` fit across `width`, with the group's seams between them. */
export const tilesFitting = (width: number, minWidth = ACC_TILE_MIN_WIDTH): number => coreTilesFitting(width, minWidth, ACC_GROUP_GAP_PX);

export interface TileGroup {
  columns: number;
  /** The grid's tracks: one equal column per tile on a row (with `fill`, the tracks `groupFillOf` lays the rows on). */
  style: CSSProperties;
  /** The corner classes of the tile at `index`, by its place in the group (they override the tile's `rounded-card`). */
  cornersOf: (index: number) => string;
  /** How many tracks the tile at `index` spans: 1, or its share of a row with `fill`. */
  spanOf: (index: number) => number;
}

/** Static corner classes (build-time Tailwind needs whole names): the card corner on the outline, UI kit small inside. */
const FILL_CORNER: Record<GroupCorner, { outer: string; inner: string }> = {
  ss: { outer: 'rounded-ss-card', inner: 'rounded-ss-small' },
  se: { outer: 'rounded-se-card', inner: 'rounded-se-small' },
  es: { outer: 'rounded-es-card', inner: 'rounded-es-small' },
  ee: { outer: 'rounded-ee-card', inner: 'rounded-ee-small' },
};

/** The corner classes of a filled group's member: the card corner where it is on the outline. */
export const fillCornerClass = (corners: GroupCorners): string =>
  ACC_GROUP_CORNERS.map((k) => (corners[k] ? FILL_CORNER[k].outer : FILL_CORNER[k].inner)).join(' ');

/**
 * The group's columns from its width, kept current by a ResizeObserver; every tile on one row until it is measured.
 * Returns the ref for the grid element (`ACC_TILE_GROUP`), whose width sets the columns, and the group's layout. The
 * measuring, the columns and the fill are the SDK's `useTileGroup`; this owner keeps the corner classes.
 * `fill` (`groupFill.ts`; a gallery of object cards): no row leaves a hole. The rows
 * split the tiles as evenly as they can on at most the columns that fit, and a shorter row's tiles widen to share it,
 * so the outline is one rectangle and only its four corners take the card corner. The SDK hook owns it (its `fill`
 * option); this adapter forwards it. A page that draws stat tiles or object cards uses the `TileGroup` pattern, `fill`.
 */
export function useTileGroup<T extends HTMLElement>(
  count: number,
  minWidth = ACC_TILE_MIN_WIDTH,
  options: { fill?: boolean; below?: boolean } = {},
): [RefObject<T | null>, TileGroup] {
  const { fill = false, below = false } = options;
  const ref = useRef<T>(null);
  const group = useSdkTileGroup({ count, minWidth, gap: ACC_GROUP_GAP_PX, fill, below });
  const { observe, columns, style, corners, spanOf } = group;
  useLayoutEffect(() => observe(ref.current), [observe]);
  return [
    ref,
    {
      columns,
      style,
      // The columns follow the group's width at every size, so no phone corners (`phone: false`).
      cornersOf: fill ? (index) => fillCornerClass(corners(index)) : (index) => groupCornerClass(index, count, { columns, phone: false }),
      spanOf,
    },
  ];
}
