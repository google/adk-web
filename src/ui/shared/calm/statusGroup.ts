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
 * Key metrics as one connected group: the color does not change, and while a card is dragged all its rounded corners
 * are the same. The cells of one Key metrics grid sit `ACC_GROUP_GAP_PX` (4px, UI kit spacing xs)
 * apart, where separate cards take the card gap (`ACC_CARD_GAP`, 16px). Every corner on the group's outline takes the card
 * corner (`rounded-card`, the gear's Card corner slider); every other corner takes UI kit small (`rounded-small`, 8px),
 * so the set reads as one shape cut into cells. The cells keep the in-page card's colors (`ACC_CARD_SURFACE`): only the
 * shape is the group's.
 *
 * A corner is outer when the cell has no neighbour on either of the corner's two sides: no cell above (or below) it in
 * its column and no cell before (or after) it in its row. So in a grid with a short last row (5 cells on 3 columns, 3 on
 * 2) the step the short row leaves is a second outer corner: the cell over the empty slot rounds its bottom end corner,
 * the short row's last cell rounds its own, and the two corners that meet at the step's inside stay small. Every convex
 * corner of the group is the card corner, every other corner is small.
 *
 * Corners are written as logical longhands (`rounded-ss-*`, `rounded-se-*`, `rounded-es-*`, `rounded-ee-*`), so a
 * right-to-left page mirrors them with the grid; a breakpoint that changes the columns gets its own prefixed classes,
 * all present from the first render, so a resize never waits on the runtime Tailwind. The group never clips
 * (`overflow: hidden`): focus rings, the reorder ghost and tooltips pass its edges.
 *
 * While a card is held in a drag every cell, and the ghost, shows the card corner on all four corners
 * (`AccStatusGrid`): a cell with no corners passed is the card corner all round.
 */

import {
  GROUP_CORNERS,
  GROUP_GAP_PX,
  groupCornerPlan,
  groupLeadOuterCorners,
  groupLeadStackOuterCorners,
  groupOuterCorners,
  groupTailOuterCorners,
  type GroupCorner,
  type GroupCorners,
  type GroupLayout,
} from '../../../sdk/core/groups/groupCorners.ts';
import { splitLayout, statusColumnsOf } from '../../../sdk/core/groups/tileGrid.ts';

// The corner and column math lives in the SDK (`src/sdk/core/groups/`); this owner keeps the class names.
export { groupLeadOuterCorners, groupLeadStackOuterCorners, groupOuterCorners, groupTailOuterCorners, statusColumnsOf };
export type { GroupCorner, GroupLayout };

/** The card corner: every in-page card, and the outer corners of a connected group. */
export const ACC_GROUP_OUTER = 'rounded-card';
/** The inner corners of a connected group's cells: UI kit small, 8px. */
export const ACC_GROUP_INNER = 'rounded-small';
/** The gap between the cells of a connected group, in px (UI kit spacing xs). */
export const ACC_GROUP_GAP_PX = GROUP_GAP_PX;
/** The gap between a group's cells: 4px, where separate cards take `ACC_CARD_GAP` (16px). */
export const ACC_GROUP_GAP = 'gap-[4px]';

/** A cell's four corners, start-start (top start), start-end (top end), end-start (bottom start), end-end (bottom end). */
export const ACC_GROUP_CORNERS: readonly GroupCorner[] = GROUP_CORNERS;

/** Static corner utility maps so build-time Tailwind emits every corner and breakpoint class. */
const BASE_CORNER_CLASSES: Record<GroupCorner, { outer: string; inner: string }> = {
  ss: { outer: 'rounded-ss-card', inner: 'rounded-ss-small' },
  se: { outer: 'rounded-se-card', inner: 'rounded-se-small' },
  es: { outer: 'rounded-es-card', inner: 'rounded-es-small' },
  ee: { outer: 'rounded-ee-card', inner: 'rounded-ee-small' },
};

const VARIANT_CORNER_CLASSES: Record<string, Record<GroupCorner, { outer: string; inner: string }>> = {
  'max-sm': {
    ss: { outer: 'max-sm:rounded-ss-card', inner: 'max-sm:rounded-ss-small' },
    se: { outer: 'max-sm:rounded-se-card', inner: 'max-sm:rounded-se-small' },
    es: { outer: 'max-sm:rounded-es-card', inner: 'max-sm:rounded-es-small' },
    ee: { outer: 'max-sm:rounded-ee-card', inner: 'max-sm:rounded-ee-small' },
  },
  sm: {
    ss: { outer: 'sm:rounded-ss-card', inner: 'sm:rounded-ss-small' },
    se: { outer: 'sm:rounded-se-card', inner: 'sm:rounded-se-small' },
    es: { outer: 'sm:rounded-es-card', inner: 'sm:rounded-es-small' },
    ee: { outer: 'sm:rounded-ee-card', inner: 'sm:rounded-ee-small' },
  },
  md: {
    ss: { outer: 'md:rounded-ss-card', inner: 'md:rounded-ss-small' },
    se: { outer: 'md:rounded-se-card', inner: 'md:rounded-se-small' },
    es: { outer: 'md:rounded-es-card', inner: 'md:rounded-es-small' },
    ee: { outer: 'md:rounded-ee-card', inner: 'md:rounded-ee-small' },
  },
  lg: {
    ss: { outer: 'lg:rounded-ss-card', inner: 'lg:rounded-ss-small' },
    se: { outer: 'lg:rounded-se-card', inner: 'lg:rounded-se-small' },
    es: { outer: 'lg:rounded-es-card', inner: 'lg:rounded-es-small' },
    ee: { outer: 'lg:rounded-ee-card', inner: 'lg:rounded-ee-small' },
  },
  'min-[900px]': {
    ss: { outer: 'min-[900px]:rounded-ss-card', inner: 'min-[900px]:rounded-ss-small' },
    se: { outer: 'min-[900px]:rounded-se-card', inner: 'min-[900px]:rounded-se-small' },
    es: { outer: 'min-[900px]:rounded-es-card', inner: 'min-[900px]:rounded-es-small' },
    ee: { outer: 'min-[900px]:rounded-ee-card', inner: 'min-[900px]:rounded-ee-small' },
  },
};

const variantCornerClass = (variant: string, corner: GroupCorner, outer: boolean): string => {
  const mapped = VARIANT_CORNER_CLASSES[variant]?.[corner];
  if (mapped) return outer ? mapped.outer : mapped.inner;
  const base = outer ? BASE_CORNER_CLASSES[corner].outer : BASE_CORNER_CLASSES[corner].inner;
  return `${variant}:${base}`;
};

/**
 * Writes one piece's corner plan (`groupCornerPlan`: the base columns, the breakpoint's, the phone stack) as classes:
 * per corner the card corner or the small one, then each variant where the corner differs.
 */
const formatGroupCorners = (layout: GroupLayout, cornersAt: (columns: number) => GroupCorners): string =>
  groupCornerPlan(layout, cornersAt)
    .flatMap(({ corner, outer, variants }) => [
      outer ? BASE_CORNER_CLASSES[corner].outer : BASE_CORNER_CLASSES[corner].inner,
      ...variants.map((v) => variantCornerClass(v.variant, corner, v.outer)),
    ])
    .join(' ');

/**
 * The corner classes of the cell at `index` of `count`: per corner the card corner or the small one, for the base
 * columns and again under the breakpoint's variant where a corner differs there.
 */
export const groupCornerClass = (index: number, count: number, layout: GroupLayout, below = false, above = false): string =>
  formatGroupCorners(layout, (columns) => groupOuterCorners(index, count, columns, below, above));

/**
 * The corner classes of the full-width section card connected under a grid of `count` cells.
 */
export const groupTailCornerClass = (count: number, layout: GroupLayout): string =>
  formatGroupCorners(layout, (columns) => groupTailOuterCorners(count, columns));

/** The corner classes of the full-width lead card connected over a grid of `count` cells. */
export const groupLeadCornerClass = (count: number, layout: GroupLayout): string =>
  formatGroupCorners(layout, (columns) => groupLeadOuterCorners(count, columns));

/** The corner classes of the lead at `index` of `leads` stacked over a grid of `count` cells. */
export const groupLeadStackCornerClass = (index: number, leads: number, count: number, layout: GroupLayout): string =>
  formatGroupCorners(layout, (columns) => groupLeadStackOuterCorners(index, leads, count, columns));

/** The window width from which the Key metrics grid takes its full columns (two across under it). */
export const ACC_STATUS_WIDE = 'min-[900px]';

/** The group's columns: two (or fewer) under 900px, `accStatusColumnsOf` from it. */
export const statusGroupLayoutOf = (count: number, maxColumns: 3 | 4 = 4): GroupLayout =>
  splitLayout(statusColumnsOf(count, maxColumns), 2, ACC_STATUS_WIDE);

/**
 * The Key metrics grid for each column count before the fill (`statusGridOf` in StatusCard reads it; the SDK
 * `metric-grid` pattern lays out from `statusFillOf`, `groupFill.ts`): one card takes the row, two halve it, three thirds and four quarters from
 * a 900px window (`ACC_STATUS_WIDE`; two across under it, one on a phone), 4px apart (`ACC_GROUP_GAP`).
 * Spelled out whole: build-time Tailwind emits only class names it reads.
 */
export const STATUS_GRID_BY_COLUMNS: Readonly<Record<number, string>> = {
  1: `grid grid-cols-1 ${ACC_GROUP_GAP}`,
  2: `grid grid-cols-2 max-sm:grid-cols-1 ${ACC_GROUP_GAP}`,
  3: `grid grid-cols-2 max-sm:grid-cols-1 ${ACC_GROUP_GAP} min-[900px]:grid-cols-3`,
  4: `grid grid-cols-2 max-sm:grid-cols-1 ${ACC_GROUP_GAP} min-[900px]:grid-cols-4`,
};

/** The grid classes for `count` Key metrics cards (the count picks the columns, so no row is left nearly empty). */
export const statusGridClassOf = (count: number, maxColumns: 3 | 4 = 4): string =>
  STATUS_GRID_BY_COLUMNS[statusColumnsOf(count, maxColumns)];

/** Grid classes keeping 2 columns on narrow viewports (<640px) instead of collapsing to full-width cards. */
export const compactStatusGridClassOf = (count: number, maxColumns: 3 | 4 = 4): string =>
  STATUS_GRID_BY_COLUMNS[statusColumnsOf(count, maxColumns)].replace(' max-sm:grid-cols-1', '');

/** Group corner layout matching `compactStatusGridClassOf` (no single-column phone collapse). */
export const compactStatusGroupLayoutOf = (count: number, maxColumns: 3 | 4 = 4): GroupLayout => ({
  ...statusGroupLayoutOf(count, maxColumns),
  phone: false,
});

/** The corner classes of a full-width section card connected under `count` Key metrics cards. */
export const statusTailCornersOf = (count: number, maxColumns: 3 | 4 = 4): string =>
  groupTailCornerClass(count, statusGroupLayoutOf(count, maxColumns));

/**
 * The corner morph a reordering host turns on (`morph`): a corner that changes eases over 150ms on the standard curve,
 * none under reduced motion.
 */
export const ACC_STATUS_MORPH = 'transition-[border-radius] duration-short3 ease-standard motion-reduce:transition-none';
