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

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  ALL_CARD_SPAN_STEPS,
  RESIZE_SPAN_STEPS,
  SPAN_BY_WIDTH,
  SPAN_GRID_CLASS,
  adjustRowSpansOnResize,
  baseSpansFromFill,
  cardSpanClass,
  defaultSpanForColumns,
  fillSpanRows,
  ghostCardSpan,
  packSpanRows,
  spanCornerClasses,
  spanOuterCorners,
  widthOfSpan,
  type CardSpanWidth,
} from '../cardSpans.ts';
import {
  BOARD_ITEM,
  BOARD_NARROW,
  BOARD_SLOT,
  BOARD_WIDE,
  boardRowsOf,
  type BoardWidth,
} from '../../../patterns/connected-cards/board.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CARD_SPANS_SOURCE = fs.readFileSync(path.join(__dirname, '../cardSpans.ts'), 'utf8');

describe('cardSpans constants and widthOfSpan', () => {
  it('defines the 6 12-track span steps and default spans for 3- and 4-column grids', () => {
    expect(ALL_CARD_SPAN_STEPS).toEqual([3, 4, 6, 8, 9, 12]);
    expect(SPAN_BY_WIDTH).toEqual({
      quarter: 3,
      third: 4,
      half: 6,
      'two-thirds': 8,
      'three-quarters': 9,
      full: 12,
    });
    expect(defaultSpanForColumns(4)).toBe(3);
    expect(defaultSpanForColumns(3)).toBe(4);
  });

  it('maps exact and intermediate column spans to the nearest valid CardSpanWidth', () => {
    const exact: ReadonlyArray<readonly [number, CardSpanWidth]> = [
      [3, 'quarter'],
      [4, 'third'],
      [6, 'half'],
      [8, 'two-thirds'],
      [9, 'three-quarters'],
      [12, 'full'],
    ];
    for (const [span, width] of exact) {
      expect(widthOfSpan(span)).toBe(width);
      expect(SPAN_BY_WIDTH[widthOfSpan(span)]).toBe(span);
    }
    expect(widthOfSpan(1)).toBe('quarter');
    expect(widthOfSpan(2)).toBe('quarter');
    expect(widthOfSpan(5)).toBe('third');
    expect(widthOfSpan(7)).toBe('half');
    expect(widthOfSpan(10)).toBe('three-quarters');
    expect(widthOfSpan(11)).toBe('full');
    expect(widthOfSpan(16)).toBe('full');
    expect(widthOfSpan(0)).toBe('quarter');
    expect(widthOfSpan(-4)).toBe('quarter');
    expect(widthOfSpan(Number.NaN)).toBe('quarter');
    expect(widthOfSpan(Number.POSITIVE_INFINITY)).toBe('quarter');
  });
});

describe('packSpanRows', () => {
  it('packs indices left-to-right onto rows of 12 tracks by default', () => {
    expect(packSpanRows([])).toEqual([]);
    expect(packSpanRows([3, 3, 3, 3])).toEqual([[0, 1, 2, 3]]);
    expect(packSpanRows([4, 4, 4, 4, 8])).toEqual([[0, 1, 2], [3, 4]]);
    expect(packSpanRows([6, 6, 4, 4, 4])).toEqual([[0, 1], [2, 3, 4]]);
    expect(packSpanRows([8, 6, 4])).toEqual([[0], [1, 2]]);
    expect(packSpanRows([12, 3, 9])).toEqual([[0], [1, 2]]);
    expect(packSpanRows([6, 12, 3, 3, 6])).toEqual([[0], [1], [2, 3, 4]]);
  });

  it('supports custom track counts and clamps oversized or invalid spans safely', () => {
    expect(packSpanRows([3, 3, 6], 6)).toEqual([[0, 1], [2]]);
    expect(packSpanRows([1, 1, 1], 1)).toEqual([[0], [1], [2]]);
    expect(packSpanRows([20, 4], 12)).toEqual([[0], [1]]);
    expect(packSpanRows([0, -2, Number.NaN], 12)).toEqual([[0, 1, 2]]);
  });
});

describe('spanOuterCorners and spanCornerClasses', () => {
  it('computes exact outer corners for single cards, full rectangles, and stepped rows', () => {
    expect(spanOuterCorners([[0]], [12], 12)).toEqual([{ ss: true, se: true, es: true, ee: true }]);

    // 4 quarter cards on one full row: only the 4 outer corners are true.
    expect(spanOuterCorners(packSpanRows([3, 3, 3, 3], 12), [3, 3, 3, 3], 12)).toEqual([
      { ss: true, se: false, es: true, ee: false },
      { ss: false, se: false, es: false, ee: false },
      { ss: false, se: false, es: false, ee: false },
      { ss: false, se: true, es: false, ee: true },
    ]);

    // 4 cards + tail across 2 rows of 12: rectangle with 4 outer corners.
    const rect = spanOuterCorners(packSpanRows([4, 4, 4, 4, 8], 12), [4, 4, 4, 4, 8], 12);
    expect(rect).toEqual([
      { ss: true, se: false, es: false, ee: false },
      { ss: false, se: false, es: false, ee: false },
      { ss: false, se: true, es: false, ee: false },
      { ss: false, se: false, es: true, ee: false },
      { ss: false, se: false, es: false, ee: true },
    ]);

    // 4 cards filling row 0 + a 3-track ghost card on row 1: card 3 exposes its bottom-end step corner.
    const stepped = spanOuterCorners(packSpanRows([3, 3, 3, 3, 3], 12), [3, 3, 3, 3, 3], 12);
    expect(stepped[3]).toEqual({ ss: false, se: true, es: false, ee: true });
    expect(stepped[4]).toEqual({ ss: false, se: false, es: true, ee: true });

    // Short row above wider row: bottom row exposes its top-end corner where row 0 stops short.
    const inverted = spanOuterCorners(packSpanRows([8, 12], 12), [8, 12], 12);
    expect(inverted[0]).toEqual({ ss: true, se: true, es: false, ee: false });
    expect(inverted[1]).toEqual({ ss: false, se: true, es: true, ee: true });
  });

  it('produces responsive corner classes across narrow (base), wide (min-[900px]), and phone (max-sm)', () => {
    expect(spanCornerClasses([])).toEqual([]);
    expect(spanCornerClasses([12])).toEqual(['rounded-ss-card rounded-se-card rounded-es-card rounded-ee-card']);

    // 4 quarter cards: 1x4 at wide, 2x2 at narrow, 4x1 at phone.
    const four = spanCornerClasses([3, 3, 3, 3]);
    expect(four).toHaveLength(4);
    expect(four[0].split(' ')).toEqual([
      'rounded-ss-card',
      'rounded-se-small',
      'max-sm:rounded-se-card',
      'rounded-es-small',
      'min-[900px]:rounded-es-card',
      'rounded-ee-small',
    ]);
    expect(four[1].split(' ')).toEqual([
      'rounded-ss-small',
      'rounded-se-card',
      'min-[900px]:rounded-se-small',
      'max-sm:rounded-se-small',
      'rounded-es-small',
      'rounded-ee-small',
    ]);
    expect(four[2].split(' ')).toEqual([
      'rounded-ss-small',
      'rounded-se-small',
      'rounded-es-card',
      'min-[900px]:rounded-es-small',
      'max-sm:rounded-es-small',
      'rounded-ee-small',
    ]);
    expect(four[3].split(' ')).toEqual([
      'rounded-ss-small',
      'rounded-se-small',
      'min-[900px]:rounded-se-card',
      'rounded-es-small',
      'max-sm:rounded-es-card',
      'rounded-ee-card',
    ]);
  });

  it('uses only static Tailwind class names spelled out verbatim in cardSpans.ts', () => {
    const samples: number[][] = [
      [12],
      [3, 3, 3, 3],
      [4, 4, 4, 4, 8],
      [6, 3, 3, 9, 3],
      [8, 4, 6, 6],
      [3, 3, 3, 3, 3],
      [3, 4, 5],
    ];
    const emitted = new Set<string>();
    for (const c of SPAN_GRID_CLASS.split(/\s+/)) emitted.add(c);
    for (let s = 1; s <= 12; s++) {
      for (const c of cardSpanClass(s, 1).split(/\s+/)) emitted.add(c);
      for (const c of cardSpanClass(s, 2).split(/\s+/)) emitted.add(c);
    }
    for (const sample of samples) {
      for (const cls of spanCornerClasses(sample)) {
        for (const c of cls.split(/\s+/)) emitted.add(c);
      }
    }
    for (const token of emitted) {
      if (!token) continue;
      expect(CARD_SPANS_SOURCE, `static class ${token}`).toContain(token);
    }
  });
});

describe('cardSpanClass and SPAN_GRID_CLASS', () => {
  it('matches the 12-track responsive grid and static per-card span classes', () => {
    expect(SPAN_GRID_CLASS).toBe('grid grid-cols-1 sm:grid-cols-6 min-[900px]:grid-cols-12 gap-[4px]');
    expect(cardSpanClass(3)).toBe('col-span-1 sm:col-span-3 min-[900px]:col-span-3');
    expect(cardSpanClass(4)).toBe('col-span-1 sm:col-span-3 min-[900px]:col-span-4');
    expect(cardSpanClass(6)).toBe('col-span-1 sm:col-span-6 min-[900px]:col-span-6');
    expect(cardSpanClass(8)).toBe('col-span-1 sm:col-span-6 min-[900px]:col-span-8');
    expect(cardSpanClass(9)).toBe('col-span-1 sm:col-span-6 min-[900px]:col-span-9');
    expect(cardSpanClass(12)).toBe('col-span-1 sm:col-span-6 min-[900px]:col-span-12');
    expect(cardSpanClass(6, 1)).toBe('col-span-1 sm:col-span-6 min-[900px]:col-span-6');
    expect(cardSpanClass(6, 2)).toBe('col-span-1 sm:col-span-6 min-[900px]:col-span-6 min-[900px]:row-span-2 min-h-[280px]');
    expect(cardSpanClass(99)).toBe('col-span-1 sm:col-span-6 min-[900px]:col-span-12');
    expect(cardSpanClass(Number.NaN)).toBe('col-span-1 sm:col-span-3 min-[900px]:col-span-3');
  });
});

describe('ghostCardSpan', () => {
  it('fills remaining blank tracks when >= 3 remain on the last row', () => {
    expect(ghostCardSpan(0, 4)).toBe(12);
    expect(ghostCardSpan(3, 4)).toBe(9);
    expect(ghostCardSpan(4, 3)).toBe(8);
    expect(ghostCardSpan(6, 4)).toBe(6);
    expect(ghostCardSpan(7, 4)).toBe(5);
    expect(ghostCardSpan(8, 3)).toBe(4);
    expect(ghostCardSpan(9, 4)).toBe(3);
  });

  it('starts cleanly on the next row with the default column span when fewer than 3 tracks remain', () => {
    expect(ghostCardSpan(10, 4)).toBe(3);
    expect(ghostCardSpan(10, 3)).toBe(4);
    expect(ghostCardSpan(11, 4)).toBe(3);
    expect(ghostCardSpan(11, 3)).toBe(4);
    expect(ghostCardSpan(12, 4)).toBe(3);
    expect(ghostCardSpan(12, 3)).toBe(4);
    expect(ghostCardSpan(Number.NaN, 4)).toBe(3);
    expect(ghostCardSpan(Number.NaN, 3)).toBe(4);
  });
});

describe('board.ts 12-track widths', () => {
  it('packs all 6 widths accurately on 12 wide tracks and 2 narrow tracks', () => {
    expect(BOARD_WIDE).toEqual({
      tracks: 12,
      span: { quarter: 3, third: 4, half: 6, 'two-thirds': 8, 'three-quarters': 9, full: 12 },
    });
    expect(BOARD_NARROW).toEqual({
      tracks: 2,
      span: { quarter: 1, third: 1, half: 2, 'two-thirds': 2, 'three-quarters': 2, full: 2 },
    });
    const mixed: BoardWidth[] = ['quarter', 'quarter', 'quarter', 'quarter', 'two-thirds', 'third', 'three-quarters', 'quarter', 'half', 'half', 'full'];
    expect(boardRowsOf(mixed, BOARD_WIDE)).toEqual([[0, 1, 2, 3], [4, 5], [6, 7], [8, 9], [10]]);
    expect(boardRowsOf(mixed, BOARD_NARROW)).toEqual([[0, 1], [2, 3], [4], [5], [6], [7], [8], [9], [10]]);
    expect(BOARD_ITEM).toContain('lg:data-[board-width=quarter]:basis-[calc(25%-3.1px)]');
    expect(BOARD_ITEM).toContain('lg:data-[board-width=two-thirds]:basis-[calc(66.667%-1.5px)]');
    expect(BOARD_ITEM).toContain('lg:data-[board-width=three-quarters]:basis-[calc(75%-1.1px)]');
    expect(BOARD_SLOT).toContain('lg:has-[>[data-board-width=quarter]]:basis-[calc(25%-3.1px)]');
    expect(BOARD_SLOT).toContain('lg:has-[>[data-board-width=two-thirds]]:basis-[calc(66.667%-1.5px)]');
    expect(BOARD_SLOT).toContain('lg:has-[>[data-board-width=three-quarters]]:basis-[calc(75%-1.1px)]');
  });
});

describe('fillSpanRows and adjustRowSpansOnResize (full-width row auto-balancing)', () => {
  it('guarantees every row sums to 12 tracks with zero trailing blanks', () => {
    const cases: number[][] = [
      [3],
      [3, 3],
      [3, 3, 3],
      [3, 3, 3, 3],
      [6, 3],
      [4, 6],
      [8, 6, 4],
      [6, 3, 3, 3],
      [9, 4, 4, 4],
      [3, 3, 3, 3, 3],
    ];
    for (const raw of cases) {
      const { rows, spans } = fillSpanRows(raw, 12);
      expect(rows.length).toBeGreaterThan(0);
      for (const row of rows) {
        const rowSum = row.reduce((acc, idx) => acc + spans[idx]!, 0);
        expect(rowSum, `raw=${JSON.stringify(raw)} row=${JSON.stringify(row)}`).toBe(12);
      }
    }
    // Pinned card keeps its exact span while unpinned sibling absorbs the remainder.
    const pinned = fillSpanRows([6, 3], 12, new Set([0]));
    expect(pinned.spans).toEqual([6, 6]);
    expect(RESIZE_SPAN_STEPS).toEqual([3, 4, 5, 6, 7, 8, 9, 12]);
  });

  it('adjusts row siblings in lockstep when growing or shrinking a card without inflating other rows', () => {
    // 2 cards [6, 6]: growing card 0 to 8 shrinks card 1 to 4 on the same row.
    expect(adjustRowSpansOnResize([6, 6], 0, 8)).toEqual([8, 4]);
    // 2 cards [8, 4]: shrinking card 0 to 5 expands card 1 to 7 on the same row.
    expect(adjustRowSpansOnResize([8, 4], 0, 5)).toEqual([5, 7]);
    // 3 cards [4, 4, 4]: growing card 0 to 6 shrinks siblings to [6, 3, 3].
    expect(adjustRowSpansOnResize([4, 4, 4], 0, 6)).toEqual([6, 3, 3]);
    // 4 cards [3, 3, 3, 3]: growing card 0 to 6 keeps cards 1..3 preferred at 3 so row 0=[6,3,3] and row 1 fills cleanly!
    const wrapped = adjustRowSpansOnResize([3, 3, 3, 3], 0, 6);
    expect(wrapped).toEqual([6, 3, 3, 3]);
    expect(fillSpanRows(wrapped, 12, new Set([0])).spans).toEqual([6, 3, 3, 12]);
    // Growing card 0 further to 7 keeps cards 2 & 3 side-by-side on row 1 (never 12|12)!
    const grown7 = adjustRowSpansOnResize(wrapped, 0, 7);
    expect(grown7).toEqual([7, 3, 3, 3]);
    expect(fillSpanRows(grown7, 12, new Set([0])).spans).toEqual([7, 5, 6, 6]);
    // Shrinking a lone full-width card [12, 3, 3] to 6 lets card 1 flow back up beside it.
    const shrunk = adjustRowSpansOnResize([12, 3, 3], 0, 6);
    expect(shrunk).toEqual([6, 3, 3]);
    expect(fillSpanRows(shrunk, 12, new Set([0])).spans).toEqual([6, 3, 3]);
  });

  it('derives 12-track spans from groupFillOf and supports connected bottom corners for a ghost row below', () => {
    expect(baseSpansFromFill(0, 4)).toEqual([]);
    expect(baseSpansFromFill(1, 4)).toEqual([12]);
    expect(baseSpansFromFill(2, 4)).toEqual([6, 6]);
    expect(baseSpansFromFill(3, 4)).toEqual([4, 4, 4]);
    expect(baseSpansFromFill(4, 4)).toEqual([3, 3, 3, 3]);
    expect(baseSpansFromFill(5, 4)).toEqual([4, 4, 4, 6, 6]);
    expect(baseSpansFromFill(4, 3, true, 4)).toEqual([4, 4, 4, 4, 8]);

    // With `below = true`, the last row's bottom outer corners become small seams meeting the full-width ghost row.
    const belowCorners = spanOuterCorners(packSpanRows([4, 4, 4], 12), [4, 4, 4], 12, true);
    expect(belowCorners).toEqual([
      { ss: true, se: false, es: false, ee: false },
      { ss: false, se: false, es: false, ee: false },
      { ss: false, se: true, es: false, ee: false },
    ]);
    const classes = spanCornerClasses([4, 4, 4], true);
    expect(classes[0]).toContain('rounded-es-small');
    expect(classes[2]).toContain('rounded-ee-small');
  });
});
