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
 * The board form of `connected-cards`, on agent Monitoring: all the cards are connected and can be dragged to
 * reorder, including the full-width chart. Every card of one subject on a page is one
 * list, each with a width: a full-width card takes its row, a half card half a row, a third card a third (half under
 * `lg`, where every half card takes its row). The cards fill rows in their order, and a row the next card does not fit
 * in closes with its cards widening to fill it: the outline stays one rectangle, so only its four
 * corners take the card corner and every other corner is UI kit small.
 *
 * The browser lays out the rows (a wrapping flex row, each card's basis its width, `grow`), so a held card's place
 * reflows the same way while it moves; the corners read the same rows from the order (`boardRowsOf`).
 */
import type { GroupCorner } from '../../../ui/shared/calm/statusGroup.ts';

/** A card's width on the board: 12-track fractions from `lg` (`quarter`, `third`, `half`, `two-thirds`, `three-quarters`, `full`). */
export type BoardWidth = 'quarter' | 'third' | 'half' | 'two-thirds' | 'three-quarters' | 'full';

export interface BoardTracks {
  tracks: number;
  span: Readonly<Record<BoardWidth, number>>;
}
/** From `lg`: twelve tracks, supporting quarters, thirds, halves, two-thirds, three-quarters and full rows. */
export const BOARD_WIDE: BoardTracks = {
  tracks: 12,
  span: { quarter: 3, third: 4, half: 6, 'two-thirds': 8, 'three-quarters': 9, full: 12 },
};
/** Under `lg`: two tracks, every half-or-wider card its own row and two quarter/third cards to a row. */
export const BOARD_NARROW: BoardTracks = {
  tracks: 2,
  span: { quarter: 1, third: 1, half: 2, 'two-thirds': 2, 'three-quarters': 2, full: 2 },
};

/** The rows the cards make in order, each row the cards' indices: a row takes cards while their widths fit its tracks. */
export function boardRowsOf(widths: readonly BoardWidth[], at: BoardTracks = BOARD_WIDE): number[][] {
  const rows: number[][] = [];
  let used = at.tracks;
  widths.forEach((w, i) => {
    const span = Math.min(at.span[w], at.tracks);
    if (used + span > at.tracks) {
      rows.push([]);
      used = 0;
    }
    rows[rows.length - 1].push(i);
    used += span;
  });
  return rows;
}

/** Each card's corners on the group's outline: the rows fill the width, so only the rectangle's four corners. */
export function boardOuterCorners(rows: readonly (readonly number[])[], count: number, below = false): Record<GroupCorner, boolean>[] {
  const out = Array.from({ length: count }, () => ({ ss: false, se: false, es: false, ee: false }));
  rows.forEach((row, r) => {
    const first = out[row[0]];
    const last = out[row[row.length - 1]];
    if (r === 0) {
      first.ss = true;
      last.se = true;
    }
    if (!below && r === rows.length - 1) {
      first.es = true;
      last.ee = true;
    }
  });
  return out;
}

const CORNERS: readonly GroupCorner[] = ['ss', 'se', 'es', 'ee'];
// Every class spelled out whole: build-time Tailwind emits only the names it reads.
const CORNER: Readonly<Record<GroupCorner, readonly [inner: string, outer: string]>> = {
  ss: ['rounded-ss-small', 'rounded-ss-card'],
  se: ['rounded-se-small', 'rounded-se-card'],
  es: ['rounded-es-small', 'rounded-es-card'],
  ee: ['rounded-ee-small', 'rounded-ee-card'],
};
const LG_CORNER: Readonly<Record<GroupCorner, readonly [inner: string, outer: string]>> = {
  ss: ['lg:rounded-ss-small', 'lg:rounded-ss-card'],
  se: ['lg:rounded-se-small', 'lg:rounded-se-card'],
  es: ['lg:rounded-es-small', 'lg:rounded-es-card'],
  ee: ['lg:rounded-ee-small', 'lg:rounded-ee-card'],
};
const cornerClassOf = (narrow: Record<GroupCorner, boolean>, wide: Record<GroupCorner, boolean>) =>
  CORNERS.flatMap((k) => [CORNER[k][narrow[k] ? 1 : 0], ...(wide[k] === narrow[k] ? [] : [LG_CORNER[k][wide[k] ? 1 : 0]])]).join(' ');

/** Each card's corner classes, in order: the card corner on the outline under `lg` and from it, UI kit small elsewhere. */
export function boardCornerClasses(widths: readonly BoardWidth[], below = false): string[] {
  const wide = boardOuterCorners(boardRowsOf(widths, BOARD_WIDE), widths.length, below);
  const narrow = boardOuterCorners(boardRowsOf(widths, BOARD_NARROW), widths.length, below);
  return widths.map((_, i) => cornerClassOf(narrow[i], wide[i]));
}

/**
 * A board card's slot in the wrapping row, by its own `data-board-width`: its basis is its width, and `grow` widens the
 * cards of a row the next card did not fit in until they fill it. Each basis leaves a hair under the seams, so rounding
 * never pushes the last card of a full row onto the next.
 */
export const BOARD_ITEM = [
  'grow',
  'data-[board-width=full]:basis-full',
  'data-[board-width=three-quarters]:basis-full',
  'data-[board-width=two-thirds]:basis-full',
  'data-[board-width=half]:basis-full',
  'data-[board-width=third]:basis-[calc(50%-2.1px)]',
  'data-[board-width=quarter]:basis-[calc(50%-2.1px)]',
  'lg:data-[board-width=three-quarters]:basis-[calc(75%-1.1px)]',
  'lg:data-[board-width=two-thirds]:basis-[calc(66.667%-1.5px)]',
  'lg:data-[board-width=half]:basis-[calc(50%-2.1px)]',
  'lg:data-[board-width=third]:basis-[calc(33.333%-2.8px)]',
  'lg:data-[board-width=quarter]:basis-[calc(25%-3.1px)]',
].join(' ');

/**
 * The same slot for a placeholder board drawn by hand (a loading skeleton), by its child's `data-board-width`, so the
 * placeholder takes the board's shape.
 */
export const BOARD_SLOT = [
  'grow',
  'has-[>[data-board-width=full]]:basis-full',
  'has-[>[data-board-width=three-quarters]]:basis-full',
  'has-[>[data-board-width=two-thirds]]:basis-full',
  'has-[>[data-board-width=half]]:basis-full',
  'has-[>[data-board-width=third]]:basis-[calc(50%-2.1px)]',
  'has-[>[data-board-width=quarter]]:basis-[calc(50%-2.1px)]',
  'lg:has-[>[data-board-width=three-quarters]]:basis-[calc(75%-1.1px)]',
  'lg:has-[>[data-board-width=two-thirds]]:basis-[calc(66.667%-1.5px)]',
  'lg:has-[>[data-board-width=half]]:basis-[calc(50%-2.1px)]',
  'lg:has-[>[data-board-width=third]]:basis-[calc(33.333%-2.8px)]',
  'lg:has-[>[data-board-width=quarter]]:basis-[calc(25%-3.1px)]',
].join(' ');

/** The board's root: the group's grid as a wrapping row (`cn` joins, it doesn't merge, so `!flex` wins over `grid`). */
export const BOARD_ROOT = '!flex flex-wrap';
