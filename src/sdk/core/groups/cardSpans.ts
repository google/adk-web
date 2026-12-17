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
 * Flexible 12-track card span geometry and static Tailwind classes for connected card grids.
 *
 * Every desktop row runs on 12 equal tracks (`quarter` 3, `third` 4, `half` 6, `two-thirds` 8, `three-quarters` 9,
 * `full` 12), collapsing to 6 tracks (2 columns of 3) at `sm:` and 1 column under `sm:`. All Tailwind utility names
 * are spelled out statically so build-time CSS scanning always emits them.
 */
import type { GroupCorner, GroupCorners } from './groupCorners.ts';
import { groupFillOf } from './groupFill.ts';

export type CardSpanWidth = 'quarter' | 'third' | 'half' | 'two-thirds' | 'three-quarters' | 'full';

export interface CardSpanSpec {
  readonly colSpan: number;
  readonly rowSpan?: 1 | 2;
}

export const SPAN_BY_WIDTH: Readonly<Record<CardSpanWidth, number>> = {
  quarter: 3,
  third: 4,
  half: 6,
  'two-thirds': 8,
  'three-quarters': 9,
  full: 12,
};

export const ALL_CARD_SPAN_STEPS = [3, 4, 6, 8, 9, 12] as const;

/** Fine-grained 12-track steps used when dragging card resize edges so siblings adjust fluidly. */
export const RESIZE_SPAN_STEPS = [3, 4, 5, 6, 7, 8, 9, 12] as const;

const WIDTH_STEPS: readonly (readonly [span: number, width: CardSpanWidth])[] = [
  [3, 'quarter'],
  [4, 'third'],
  [6, 'half'],
  [8, 'two-thirds'],
  [9, 'three-quarters'],
  [12, 'full'],
];

/** Maps any column span to the nearest valid `CardSpanWidth` (`3 | 4 | 6 | 8 | 9 | 12`). */
export function widthOfSpan(colSpan: number): CardSpanWidth {
  if (!Number.isFinite(colSpan)) return 'quarter';
  let best = WIDTH_STEPS[0];
  let bestDist = Math.abs(colSpan - best[0]);
  for (let i = 1; i < WIDTH_STEPS.length; i++) {
    const step = WIDTH_STEPS[i];
    const dist = Math.abs(colSpan - step[0]);
    if (dist < bestDist) {
      best = step;
      bestDist = dist;
    }
  }
  return best[1];
}

/** Default 12-track span for an unresized card in a 3- or 4-column grid. */
export function defaultSpanForColumns(maxColumns: 3 | 4): number {
  return maxColumns === 4 ? 3 : 4;
}

/**
 * 12-track spans matching `groupFillOf(count, maxColumns, hasTail, tailAt)` so inline card editing and the first
 * resize step start from each card's exact rendered width (e.g. 3 cards on 4 columns -> `[4, 4, 4]`, 5 cards on 4
 * columns -> `[4, 4, 4, 6, 6]`, 4 cards + tail on 3 columns -> `[4, 4, 4, 4, 8]`).
 */
export function baseSpansFromFill(count: number, maxColumns: 3 | 4, hasTail = false, tailAt = count): number[] {
  const fill = groupFillOf(count, maxColumns, hasTail, tailAt);
  if (fill.rows.length === 0) return [];
  const scale = fill.tracks > 0 ? 12 / fill.tracks : 1;
  return fill.rows.flat().map((span) => Math.max(1, Math.min(12, Math.round(span * scale))));
}

const clampTracks = (tracks: number): number => (Number.isFinite(tracks) ? Math.max(1, Math.floor(tracks)) : 12);
const clampSpan = (span: number, cap: number): number => (Number.isFinite(span) ? Math.max(1, Math.min(cap, Math.floor(span))) : 1);

/**
 * Packs item indices left-to-right onto rows of `tracks` (default 12), opening a new row whenever `used + span > tracks`.
 */
export function packSpanRows(spans: readonly number[], tracks = 12): number[][] {
  if (spans.length === 0) return [];
  const cap = clampTracks(tracks);
  const rows: number[][] = [];
  let used = cap;
  for (let i = 0; i < spans.length; i++) {
    const span = clampSpan(spans[i], cap);
    if (used + span > cap) {
      rows.push([]);
      used = 0;
    }
    rows[rows.length - 1].push(i);
    used += span;
  }
  return rows;
}

/**
 * Packs `rawSpans` left-to-right onto rows of `tracks` (default 12) and expands any under-filled row so every row
 * always spans 100% of `tracks` (`sum === tracks`, zero trailing blanks or orphans).
 *
 * When `pinned` indices are provided (e.g. a card the person explicitly resized), unpinned siblings on the same row
 * absorb the deficit first so the pinned card holds its exact width while siblings grow to fill the row.
 */
export function fillSpanRows(
  rawSpans: readonly number[],
  tracks = 12,
  pinned?: ReadonlySet<number>,
): { rows: number[][]; spans: number[] } {
  if (rawSpans.length === 0) return { rows: [], spans: [] };
  const cap = clampTracks(tracks);
  const rows = packSpanRows(rawSpans, cap);
  const filled = rawSpans.map((s) => clampSpan(s, cap));

  for (const row of rows) {
    const used = row.reduce((sum, idx) => sum + filled[idx], 0);
    const deficit = cap - used;
    if (deficit <= 0) continue;

    const unpinned = pinned && pinned.size > 0 ? row.filter((idx) => !pinned.has(idx)) : [];
    const targets = unpinned.length > 0 ? unpinned : row;
    const totalWeight = targets.reduce((sum, idx) => sum + filled[idx], 0) || targets.length;

    const baseAdds = targets.map((idx) => {
      const exact = (deficit * filled[idx]) / totalWeight;
      const floor = Math.floor(exact);
      return { idx, floor, rem: exact - floor };
    });
    let assigned = 0;
    for (const item of baseAdds) {
      filled[item.idx] += item.floor;
      assigned += item.floor;
    }
    const leftover = deficit - assigned;
    if (leftover > 0) {
      const ranked = [...baseAdds].sort((a, b) => b.rem - a.rem || a.idx - b.idx);
      for (let k = 0; k < leftover; k++) {
        filled[ranked[k % ranked.length].idx] += 1;
      }
    }
  }

  return { rows, spans: filled };
}

/**
 * Dynamically adjusts a row's card spans when card `resizedIndex` is dragged to `targetSpan`, keeping every row 100%
 * full width (`sum === tracks`):
 * - Growing within the row's slack shrinks the right neighbor first (then other siblings) down to `minSpan`.
 * - Growing past the row's slack sets the resized card to `targetSpan` and rebalances the wrapped rows to `tracks`.
 * - Shrinking gives freed tracks to the adjacent sibling (or pulls the next row's leading card up when alone at full width).
 */
export function adjustRowSpansOnResize(
  rawSpans: readonly number[],
  resizedIndex: number,
  targetSpan: number,
  minSpan = 3,
  tracks = 12,
): number[] {
  if (resizedIndex < 0 || resizedIndex >= rawSpans.length) return [...rawSpans];
  const cap = clampTracks(tracks);
  const floor = Math.max(1, Math.min(cap, Math.floor(minSpan)));
  const target = Math.max(floor, Math.min(cap, Math.round(targetSpan)));

  const { rows, spans: filled } = fillSpanRows(rawSpans, cap);
  const current = filled[resizedIndex];
  const delta = target - current;
  if (delta === 0) return rawSpans.map((s) => clampSpan(s, cap));

  const rowIdx = rows.findIndex((r) => r.includes(resizedIndex));
  if (rowIdx < 0) return rawSpans.map((s) => clampSpan(s, cap));
  const row = rows[rowIdx];
  const pos = row.indexOf(resizedIndex);
  // Keep preferred spans of cards on OTHER rows untouched so wrapped rows never inflate permanently to 12.
  const next = rawSpans.map((s) => clampSpan(s, cap));

  if (delta > 0) {
    // Prefer shrinking the adjacent right neighbor first (closest to the dragged edge), then remaining row siblings.
    const siblings = [...row.slice(pos + 1), ...row.slice(0, pos).reverse()];
    const slack = siblings.reduce((sum, idx) => sum + Math.max(0, filled[idx] - floor), 0);
    if (delta <= slack) {
      for (const idx of row) next[idx] = filled[idx];
      let need = delta;
      for (const sib of siblings) {
        if (need <= 0) break;
        const give = Math.min(need, Math.max(0, next[sib] - floor));
        next[sib] -= give;
        need -= give;
      }
      next[resizedIndex] = target;
      return next;
    }
    // Exceeds row slack: set resized card to `target` and let `fillSpanRows` dynamically rebalance rows at render time.
    next[resizedIndex] = target;
    return next;
  }

  // Shrinking: hand freed tracks to the adjacent sibling on the same row.
  const freed = -delta;
  if (row.length > 1) {
    for (const idx of row) next[idx] = filled[idx];
    const neighbor = pos < row.length - 1 ? row[pos + 1] : row[pos - 1];
    next[resizedIndex] = target;
    next[neighbor] += freed;
    return next;
  }

  // Alone on a full-width row: set resized card to `target` so the next row's leading card can flow back up beside it.
  next[resizedIndex] = target;
  return next;
}

/**
 * Each piece's outer corners from packed rows on `tracks` columns: every exposed convex corner on the outline takes the
 * card corner, and every corner touching a neighbor in the same or adjacent row takes small. Full rectangles have four
 * outer corners; a short row step exposes its convex outer corner cleanly. `below`: true when a full-width ghost card
 * row sits directly under the grid so the last row's bottom corners meet it.
 */
export function spanOuterCorners(rows: readonly (readonly number[])[], spans: readonly number[], tracks = 12, below = false): GroupCorners[] {
  const cap = clampTracks(tracks);
  const out: GroupCorners[] = Array.from({ length: spans.length }, () => ({ ss: false, se: false, es: false, ee: false }));
  const rowEnds = rows.map((row) => row.reduce((sum, idx) => sum + clampSpan(spans[idx], cap), 0));
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r];
    let cursor = 0;
    for (let j = 0; j < row.length; j++) {
      const idx = row[j];
      const span = clampSpan(spans[idx], cap);
      const start = cursor;
      const end = cursor + span;
      cursor = end;
      const hasLeft = j > 0;
      const hasRight = j < row.length - 1;
      const hasAboveStart = r > 0 && start < rowEnds[r - 1];
      const hasAboveEnd = r > 0 && end <= rowEnds[r - 1];
      const hasBelowStart = (r < rows.length - 1 && start < rowEnds[r + 1]) || (below && r === rows.length - 1);
      const hasBelowEnd = (r < rows.length - 1 && end <= rowEnds[r + 1]) || (below && r === rows.length - 1);
      out[idx] = {
        ss: !hasLeft && !hasAboveStart,
        se: !hasRight && !hasAboveEnd,
        es: !hasLeft && !hasBelowStart,
        ee: !hasRight && !hasBelowEnd,
      };
    }
  }
  return out;
}

const CORNERS: readonly GroupCorner[] = ['ss', 'se', 'es', 'ee'];

// Spelled out whole: build-time Tailwind emits only class names present verbatim in source.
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

/** Narrow (6-track / 2-column) span corresponding to a 12-track desktop span: quarter/third halve the row, wider spans fill it. */
const narrowSpanOf = (colSpan: number): number => (clampSpan(colSpan, 12) <= 4 ? 3 : 6);

/**
 * Connected corner classes for each card across wide (12-track, `min-[900px]:`), narrow (6-track / 2-col, base), and
 * phone (1-col, `max-sm:`) layouts. `below`: true when a full-width ghost row sits directly below the grid.
 */
export function spanCornerClasses(spans: readonly number[], below = false): string[] {
  if (spans.length === 0) return [];
  const narrowFilled = fillSpanRows(spans.map(narrowSpanOf), 6);
  const phoneSpans = spans.map(() => 1);
  const wideCorners = spanOuterCorners(packSpanRows(spans, 12), spans, 12, below);
  const narrowCorners = spanOuterCorners(narrowFilled.rows, narrowFilled.spans, 6, below);
  const phoneCorners = spanOuterCorners(packSpanRows(phoneSpans, 1), phoneSpans, 1, below);
  return spans.map((_, i) =>
    CORNERS.flatMap((k) => {
      const base = !!narrowCorners[i]?.[k];
      const atWide = !!wideCorners[i]?.[k];
      const atPhone = !!phoneCorners[i]?.[k];
      const out = [CORNER[k][base ? 1 : 0]];
      if (atWide !== base) out.push(WIDE_CORNER[k][atWide ? 1 : 0]);
      if (atPhone !== base) out.push(PHONE_CORNER[k][atPhone ? 1 : 0]);
      return out;
    }).join(' '),
  );
}

/** 12-track responsive grid root with 4px connected-group seams. */
export const SPAN_GRID_CLASS = 'grid grid-cols-1 sm:grid-cols-6 min-[900px]:grid-cols-12 gap-[4px]';

const COL_SPAN_CLASS: Readonly<Record<number, string>> = {
  1: 'col-span-1 sm:col-span-3 min-[900px]:col-span-1',
  2: 'col-span-1 sm:col-span-3 min-[900px]:col-span-2',
  3: 'col-span-1 sm:col-span-3 min-[900px]:col-span-3',
  4: 'col-span-1 sm:col-span-3 min-[900px]:col-span-4',
  5: 'col-span-1 sm:col-span-6 min-[900px]:col-span-5',
  6: 'col-span-1 sm:col-span-6 min-[900px]:col-span-6',
  7: 'col-span-1 sm:col-span-6 min-[900px]:col-span-7',
  8: 'col-span-1 sm:col-span-6 min-[900px]:col-span-8',
  9: 'col-span-1 sm:col-span-6 min-[900px]:col-span-9',
  10: 'col-span-1 sm:col-span-6 min-[900px]:col-span-10',
  11: 'col-span-1 sm:col-span-6 min-[900px]:col-span-11',
  12: 'col-span-1 sm:col-span-6 min-[900px]:col-span-12',
};

const ROW_SPAN_TWO_CLASS = 'min-[900px]:row-span-2 min-h-[280px]';

/** Static responsive Tailwind span classes for a card spanning `colSpan` tracks and optional `rowSpan` (1 or 2). */
export function cardSpanClass(colSpan: number, rowSpan?: 1 | 2): string {
  const clamped = Number.isFinite(colSpan) ? Math.max(1, Math.min(12, Math.round(colSpan))) : 3;
  const base = COL_SPAN_CLASS[clamped] ?? COL_SPAN_CLASS[3];
  return rowSpan === 2 ? `${base} ${ROW_SPAN_TWO_CLASS}` : base;
}

/**
 * Tail ghost card span on 12 tracks: fills the blank at the end of the last row when at least 3 tracks remain,
 * else takes one default column on the next row.
 */
export function ghostCardSpan(lastRowUsed: number, maxColumns: 3 | 4): number {
  if (!Number.isFinite(lastRowUsed)) return defaultSpanForColumns(maxColumns);
  const used = Math.max(0, Math.min(12, Math.floor(lastRowUsed)));
  const rem = 12 - used;
  return rem >= 3 ? rem : defaultSpanForColumns(maxColumns);
}
