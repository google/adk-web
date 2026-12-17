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

// Group fill in the SDK core: no row with an empty slot, at any count, on any column count,
// with or without a tail at any place; four outer corners; the fill word a contract reads back. The kit's
// `ui/shared/calm/groupFill.ts` re-exports this geometry (the metric-grid pattern's test checks the names are these).
import { describe, expect, it } from 'vitest';
import { groupFillCorners, groupFillIsFull, groupFillOf, groupFillRowOf, groupFillWord, parseGroupFill } from '../groupFill.ts';

const outer = (fill: ReturnType<typeof groupFillOf>) =>
  groupFillCorners(fill).reduce((n, c) => n + Number(c.ss) + Number(c.se) + Number(c.es) + Number(c.ee), 0);

describe('groupFillOf (core)', () => {
  it('fills every row, with four outer corners, for 1 to 16 pieces on 1 to 4 columns and a tail at every place', () => {
    for (let count = 1; count <= 16; count++)
      for (let columns = 1; columns <= 4; columns++) {
        const plain = groupFillOf(count, columns);
        expect(groupFillIsFull(plain), `${count}/${columns}`).toBe(true);
        expect(outer(plain), `${count}/${columns}`).toBe(4);
        for (let at = 0; at <= count; at++) {
          const fill = groupFillOf(count, columns, true, at);
          expect(groupFillIsFull(fill), `${count}/${columns} tail ${at}`).toBe(true);
          expect(fill.tailAt).toBe(at);
          expect(fill.spans).toHaveLength(count);
          expect(outer(fill), `${count}/${columns} tail ${at}`).toBe(4);
        }
      }
  });

  it('reads design’s examples: the tail across the last row’s slots, or its own row; a short row widens', () => {
    expect(groupFillOf(4, 3, true).rows).toEqual([[1, 1, 1], [1, 2]]);
    expect(groupFillOf(5, 3, true).rows).toEqual([[1, 1, 1], [1, 1, 1]]);
    expect(groupFillOf(3, 3, true).rows).toEqual([[1, 1, 1], [3]]);
    expect(groupFillOf(4, 3, true, 2).rows).toEqual([[3, 3], [4, 2], [6]]);
    expect(groupFillOf(5, 3).rows).toEqual([[2, 2, 2], [3, 3]]);
    expect(groupFillOf(4, 3).rows).toEqual([[1, 1], [1, 1]]);
  });

  it('finds a piece’s row', () => {
    const fill = groupFillOf(4, 3, true, 0);
    expect([0, 1, 2, 3, 4].map((i) => groupFillRowOf(fill, i))).toEqual([0, 0, 1, 1, 1]);
  });

  it('writes a fill as a word and reads it back; a row with a hole is not full', () => {
    const fill = groupFillOf(5, 3);
    expect(groupFillWord(fill)).toBe('6:2,2,2|3,3');
    expect(parseGroupFill(groupFillWord(fill))).toEqual({ tracks: 6, rows: fill.rows });
    expect(groupFillIsFull({ tracks: 3, rows: [[1, 1, 1], [1]] })).toBe(false);
    expect(parseGroupFill('nonsense')).toBeNull();
  });
});
