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
 * A connected group never leaves a row with an empty slot (on
 * the Manager's Cost & usage: "avoid orphans in any of the rows so they have a very dynamic responsive design"). The
 * pure geometry: which rows the pieces take, how many equal tracks each spans, and which corners sit on the outline.
 *
 * Every row spans the whole width, so the group's outline is one rectangle:
 * - With a tail (the chart or table card that closes a Key metrics cluster), the cards keep equal columns and the tail
 *   takes the empty slots of the last row: four cards on three columns read 3, then 1 and the tail across 2; five read 3,
 *   then 2 and the tail across 1. When the cards fill their rows, the tail takes a row of its own, full width.
 * - The tail moves with the cards: at any place it keeps that width, and the rows take the pieces in
 *   order while they fit. A row the tail does not fit in closes with its cards widening to fill it, and the last row's
 *   cards make up the slots it left (four cards with the tail third read 2, then the tail across 2 and 1, then 1).
 * - With no tail, the rows split the cards as evenly as they can, fuller rows first, and the cards of a shorter row widen
 *   to share it: five on three columns read 3 + 2 (each of the two half the row), seven read 3 + 2 + 2, four read 2 + 2.
 *
 * The grid lays out on equal tracks (the least count every row's cells divide: 6 for rows of 3 and 2, 12 for 4 and 3),
 * and each piece spans its share. Only the rectangle's four corners take the card corner; every other corner is small.
 * Class names stay in the kit (`src/ui/shared/calm/groupFill.ts`, `statusFillOf`).
 */
import type { GroupCorner } from './groupCorners.ts';

export type GroupFillCorners = Record<GroupCorner, boolean>;

/** One group laid out at one width. */
export interface GroupFill {
  /** The equal tracks the grid lays out on. */
  tracks: number;
  /** The rows, first to last: each piece's span in tracks, in order (the cells, with the tail at `tailAt`). */
  rows: number[][];
  /** Each cell's span, in order. */
  spans: number[];
  /** The tail's span, or 0 with no tail. */
  tail: number;
  /** The tail's place among the pieces (the cells before it), or -1 with no tail. */
  tailAt: number;
}

const whole = (value: number, min: number): number => (Number.isFinite(value) ? Math.max(min, Math.floor(value)) : min);
const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
const sum = (row: readonly number[]) => row.reduce((a, b) => a + b, 0);

/**
 * The fill of `count` cells on at most `maxColumns` columns, with or without a `tail` card that closes the group, the
 * tail after `tailAt` cells (default: last). Every row's spans sum to `tracks`.
 */
export function groupFillOf(count: number, maxColumns: number, tail = false, tailAt = count): GroupFill {
  const n = whole(count, 0);
  const max = whole(maxColumns, 1);
  if (tail) {
    const columns = Math.max(1, Math.min(n, max));
    const short = n % columns;
    // The tail's width wherever it goes: the slots it takes when last.
    const tailSpan = short ? columns - short : columns;
    const at = Math.min(whole(tailAt, 0), n);
    // The rows take the pieces in order while they fit. Only the tail can close a row early (a card fits any row with a
    // slot left); that row's cards, and the cards of the last row, which make up the slots it left, widen to fill theirs.
    const rows: number[][] = [];
    let used = columns;
    for (let i = 0; i <= n; i++) {
      const width = i === at ? tailSpan : 1;
      if (used + width > columns) {
        rows.push([]);
        used = 0;
      }
      rows[rows.length - 1].push(width);
      used += width;
    }
    // Tracks every row divides: the columns, and the count of each widened row's cards.
    const tracks = rows.reduce((t, row) => (sum(row) < columns ? (t / gcd(t, row.length)) * row.length : t), columns);
    const spanned = rows.map((row) => (sum(row) < columns ? row.map(() => tracks / row.length) : row.map((w) => (w * tracks) / columns)));
    const pieces = spanned.flat();
    return { tracks, rows: spanned, spans: pieces.filter((_, i) => i !== at), tail: pieces[at], tailAt: at };
  }
  if (n === 0) return { tracks: 1, rows: [], spans: [], tail: 0, tailAt: -1 };
  const rowCount = Math.ceil(n / max);
  const base = Math.floor(n / rowCount);
  // The first `fuller` rows hold one cell more than the rest.
  const fuller = n % rowCount;
  const tracks = fuller ? base * (base + 1) : base;
  const rows = Array.from({ length: rowCount }, (_, r) => {
    const cells = r < fuller ? base + 1 : base;
    return Array.from({ length: cells }, () => tracks / cells);
  });
  return { tracks, rows, spans: rows.flat(), tail: 0, tailAt: -1 };
}

/**
 * Each piece's corners, in order (the cells, with the tail at `fill.tailAt`): on a filled group only the rectangle's four
 * corners are on the outline. `above`: a full-width lead card sits over the first row, so its top corners meet it.
 * `below`: a full-width tail card (such as `TrajectoryKpis`' run band) sits under the last row, so its bottom corners meet it.
 */
export function groupFillCorners(fill: GroupFill, above = false, below = false): GroupFillCorners[] {
  const last = fill.rows.length - 1;
  return fill.rows.flatMap((row, r) =>
    row.map((_, j) => ({
      ss: !above && r === 0 && j === 0,
      se: !above && r === 0 && j === row.length - 1,
      es: !below && r === last && j === 0,
      ee: !below && r === last && j === row.length - 1,
    })),
  );
}

/** The row the piece at `index` sits in (the cells, with the tail at `fill.tailAt`). */
export function groupFillRowOf(fill: GroupFill, index: number): number {
  let seen = 0;
  for (let r = 0; r < fill.rows.length; r++) {
    seen += fill.rows[r].length;
    if (index < seen) return r;
  }
  return Math.max(0, fill.rows.length - 1);
}

/** Whether every row of a fill spans its tracks: the "no row with an empty slot" fact a contract or a census reads. */
export function groupFillIsFull(fill: Pick<GroupFill, 'tracks' | 'rows'>): boolean {
  return fill.rows.every((row) => sum(row) === fill.tracks);
}

/**
 * A fill as one word, for a root's data attribute: the tracks, then each row's spans (`6:2,2,2|3,3`). `parseGroupFill`
 * reads it back, so a contract in a real browser checks the rows the pattern drew.
 */
export const groupFillWord = (fill: Pick<GroupFill, 'tracks' | 'rows'>): string => `${fill.tracks}:${fill.rows.map((row) => row.join(',')).join('|')}`;

/** Reads a `groupFillWord` back, or null for a word it can't read. */
export function parseGroupFill(word: string): Pick<GroupFill, 'tracks' | 'rows'> | null {
  const match = /^(\d+):(.*)$/.exec(word.trim());
  if (!match) return null;
  const tracks = Number(match[1]);
  const rows = match[2] === '' ? [] : match[2].split('|').map((row) => row.split(',').map(Number));
  if (!tracks || rows.some((row) => row.some((span) => !Number.isInteger(span) || span < 1))) return null;
  return { tracks, rows };
}
