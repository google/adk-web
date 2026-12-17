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
 * A connected group never leaves a hole (a global pattern: the cards stay connected with
 * no separate card hanging, and the last chart always fills the blank).
 *
 * Every row of the group spans the whole width, so its outline is one rectangle:
 * - With a tail (the chart or table card that closes a Key metrics cluster), the cards keep equal columns and the tail
 *   takes the empty slots of the last row: four cards on three columns read 3, then 1 and the tail across 2; five read 3,
 *   then 2 and the tail across 1. When the cards fill their rows, the tail takes a row of its own, full width.
 * - The tail moves with the cards (the same treatment as the
 *   Monitoring page). At any place it keeps that width,
 *   and the rows take the pieces in order while they fit, as Monitoring's board does: a row the tail does not fit in
 *   closes with its cards widening to fill it, and the last row's cards make up the slots it left (four cards with the
 *   tail third read 2, then the tail across 2 and 1, then 1).
 * - With no tail, the rows split the cards as evenly as they can, fuller rows first, and the cards of a shorter row widen
 *   to share it: five on three columns read 3 + 2 (each of the two half the row), seven read 3 + 2 + 2, four read 2 + 2.
 *
 * The grid lays out on equal tracks (the least count every row's cells divide: 6 for rows of 3 and 2, 12 for 4 and 3),
 * and each piece spans its share. Only the rectangle's four corners take the card corner; every other corner is small.
 *
 * The geometry (`groupFillOf`, `groupFillCorners`, `groupFillRowOf`) is the SDK's (`src/sdk/core/groups/groupFill.ts`),
 * re-exported here; the classes below are the kit's.
 *
 * The superseded geometry (a short last row's step as a fifth outer corner, a tail always under the grid) stays in
 * `statusGroup.ts` for the groups that keep it until their owners move to this one: the stat tile groups (`tileGroup.ts`)
 * and connected columns (`ConnectedColumns.tsx`), which the UI SDK merge rewrites.
 */
import { groupFillCorners, groupFillOf, groupFillRowOf, type GroupFill } from '../../../sdk/core/groups/groupFill.ts';
import { ACC_GROUP_GAP, type GroupCorner } from './statusGroup.ts';

// The geometry lives in the SDK (`src/sdk/core/groups/groupFill.ts`); this owner keeps the class names. Rule files and
// hosts name these exports here, so they stay.
export { groupFillCorners, groupFillOf, groupFillRowOf };
export type { GroupFill } from '../../../sdk/core/groups/groupFill.ts';

// ── The Key metrics grid's classes ───────────────────────────────────────────────────────────────────────────────────
// Three widths: from 900px (`ACC_STATUS_WIDE`) the section's columns (3 on Manager pages, 4 elsewhere); under it two;
// under sm one. Every class is spelled out whole: build-time Tailwind emits only the names it reads.

const TRACKS: Readonly<Record<number, string>> = { 1: 'grid-cols-1', 2: 'grid-cols-2', 3: 'grid-cols-3', 4: 'grid-cols-4', 6: 'grid-cols-6', 12: 'grid-cols-12' };
const WIDE_TRACKS: Readonly<Record<number, string>> = {
  1: 'min-[900px]:grid-cols-1',
  2: 'min-[900px]:grid-cols-2',
  3: 'min-[900px]:grid-cols-3',
  4: 'min-[900px]:grid-cols-4',
  6: 'min-[900px]:grid-cols-6',
  12: 'min-[900px]:grid-cols-12',
};
// A tail of three slots on twelve tracks spans 9 (four columns, a row before it widened to thirds).
const SPAN: Readonly<Record<number, string>> = {
  1: 'col-span-1',
  2: 'col-span-2',
  3: 'col-span-3',
  4: 'col-span-4',
  6: 'col-span-6',
  9: 'col-span-9',
  12: 'col-span-12',
};
const WIDE_SPAN: Readonly<Record<number, string>> = {
  1: 'min-[900px]:col-span-1',
  2: 'min-[900px]:col-span-2',
  3: 'min-[900px]:col-span-3',
  4: 'min-[900px]:col-span-4',
  6: 'min-[900px]:col-span-6',
  9: 'min-[900px]:col-span-9',
  12: 'min-[900px]:col-span-12',
};
const PHONE_GRID = 'max-sm:grid-cols-1';
const PHONE_SPAN = 'max-sm:col-span-1';

const CORNER: Readonly<Record<GroupCorner, readonly [inner: string, outer: string]>> = {
  ss: ['rounded-ss-small', 'rounded-ss-card'],
  se: ['rounded-se-small', 'rounded-se-card'],
  es: ['rounded-es-small', 'rounded-es-card'],
  ee: ['rounded-ee-small', 'rounded-ee-card'],
};
const WIDE_CORNER: Readonly<Record<GroupCorner, readonly [inner: string, outer: string]>> = {
  ss: ['min-[900px]:rounded-ss-small', 'min-[900px]:rounded-ss-card'],
  se: ['min-[900px]:rounded-se-small', 'min-[900px]:rounded-se-card'],
  es: ['min-[900px]:rounded-es-small', 'min-[900px]:rounded-es-card'],
  ee: ['min-[900px]:rounded-ee-small', 'min-[900px]:rounded-ee-card'],
};
const PHONE_CORNER: Readonly<Record<GroupCorner, readonly [inner: string, outer: string]>> = {
  ss: ['max-sm:rounded-ss-small', 'max-sm:rounded-ss-card'],
  se: ['max-sm:rounded-se-small', 'max-sm:rounded-se-card'],
  es: ['max-sm:rounded-es-small', 'max-sm:rounded-es-card'],
  ee: ['max-sm:rounded-ee-small', 'max-sm:rounded-ee-card'],
};
const CORNERS: readonly GroupCorner[] = ['ss', 'se', 'es', 'ee'];

const pick = (map: Readonly<Record<number, string>>, value: number) => map[value] ?? map[1];

/** The narrow layout's columns: two, or one for a lone card. */
const NARROW_COLUMNS = 2;

/** The Key metrics grid at its three widths, as the classes its grid, cells and tail take. */
export interface StatusFill {
  /** The grid's classes (`ul`): its tracks per width and the group's 4px seams. */
  grid: string;
  /** The span classes of the cell at `index` (its `li`). */
  cellSpan: (index: number) => string;
  /** The corner classes of the cell at `index` (they override the card's `rounded-card`). */
  cellCorners: (index: number) => string;
  /** The tail's span classes (its `li`), or '' with no tail. */
  tailSpan: string;
  /** The tail's corner classes, or '' with no tail. */
  tailCorners: string;
  /** The row the cell at `index` sits in from 900px (a foot line is kept per row). */
  rowOf: (index: number) => number;
  /** The fill from 900px. */
  wide: GroupFill;
}

/**
 * The fill of a Key metrics grid of `count` cards at one measured column cap (`1..4`, from the grid's own width so each
 * card keeps at least 200px): exact tracks, spans and logical corners with no viewport breakpoints.
 * `below`: true when a full-width ghost card row sits directly under the grid in inline edit mode so the last row's
 * bottom corners connect to it cleanly.
 */
export function statusFillAt(count: number, columns: number, tail = false, tailAt = count, below = false): StatusFill {
  // Clamp to 1..4 so fill.tracks always maps to a spelled-out static class in TRACKS.
  const capped = Number.isFinite(columns) ? Math.min(4, Math.max(1, Math.floor(columns))) : 1;
  const fill = groupFillOf(count, capped, tail, tailAt);
  const corners = groupFillCorners(fill, false, below);
  const pieceOf = (index: number) => (tail && index >= fill.tailAt ? index + 1 : index);
  const cornersOf = (piece: number) => CORNERS.map((k) => CORNER[k][corners[piece]?.[k] ? 1 : 0]).join(' ');
  return {
    grid: ['grid', ACC_GROUP_GAP, pick(TRACKS, fill.tracks)].join(' '),
    cellSpan: (index) => pick(SPAN, fill.spans[index] ?? 1),
    cellCorners: (index) => cornersOf(pieceOf(index)),
    tailSpan: tail ? pick(SPAN, fill.tail) : '',
    tailCorners: tail ? cornersOf(fill.tailAt) : '',
    rowOf: (index) => groupFillRowOf(fill, pieceOf(index)),
    wide: fill,
  };
}

/**
 * The fill of a Key metrics grid of `count` cards: with `tail`, the card that closes the cluster takes
 * the last row's empty slots, or a row of its own; moved to sit after `tailAt` cards, it keeps that width there. Narrow
 * and phone layouts follow the same rule on two and one columns.
 */
export function statusFillOf(count: number, maxColumns: 3 | 4 = 4, tail = false, tailAt = count, below = false): StatusFill {
  const wide = groupFillOf(count, maxColumns, tail, tailAt);
  const narrow = groupFillOf(count, Math.min(NARROW_COLUMNS, maxColumns), tail, tailAt);
  const phone = groupFillOf(count, 1, tail, tailAt);
  const wideCorners = groupFillCorners(wide, false, below);
  const narrowCorners = groupFillCorners(narrow, false, below);
  const phoneCorners = groupFillCorners(phone, false, below);
  // A cell's place among the pieces: the cells after the tail sit one further on.
  const pieceOf = (index: number) => (tail && index >= wide.tailAt ? index + 1 : index);
  const spanOf = (span: (fill: GroupFill) => number) =>
    [pick(SPAN, span(narrow)), span(wide) !== span(narrow) && pick(WIDE_SPAN, span(wide)), PHONE_SPAN].filter(Boolean).join(' ');
  const cornersOf = (piece: number) =>
    CORNERS.flatMap((k) => {
      const base = !!narrowCorners[piece]?.[k];
      const atWide = !!wideCorners[piece]?.[k];
      const atPhone = !!phoneCorners[piece]?.[k];
      const out = [CORNER[k][base ? 1 : 0]];
      if (atWide !== base) out.push(WIDE_CORNER[k][atWide ? 1 : 0]);
      if (atPhone !== base) out.push(PHONE_CORNER[k][atPhone ? 1 : 0]);
      return out;
    }).join(' ');
  return {
    grid: ['grid', ACC_GROUP_GAP, pick(TRACKS, narrow.tracks), wide.tracks !== narrow.tracks && pick(WIDE_TRACKS, wide.tracks), PHONE_GRID]
      .filter(Boolean)
      .join(' '),
    cellSpan: (index) => spanOf((fill) => fill.spans[index] ?? 1),
    cellCorners: (index) => cornersOf(pieceOf(index)),
    tailSpan: tail ? spanOf((fill) => fill.tail) : '',
    tailCorners: tail ? cornersOf(wide.tailAt) : '',
    rowOf: (index) => groupFillRowOf(wide, pieceOf(index)),
    wide,
  };
}
