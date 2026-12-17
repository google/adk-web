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

// Column math: tiles that fit across with 4px seams, the fewest-empty-slots column rule
// (five read 3 + 2, never 4 + 1), the Key metrics balance, the split layout and the grid template.
import { describe, expect, it } from 'vitest';
import { createStore } from '../../kernel/store.ts';
import {
  TILE_MIN_PRESETS,
  TILE_MIN_WIDTH,
  createTileGrid,
  emptySlots,
  splitLayout,
  statusColumnsOf,
  tileColumnsAt,
  tileColumnsOf,
  tileGridTemplate,
  tilesFitting,
} from '../tileGrid.ts';
import { groupOuterCorners } from '../groupCorners.ts';

describe('tilesFitting', () => {
  it('A2.07: keeps every tile on one row while each keeps 200px, with 4px seams between them', () => {
    expect(TILE_MIN_WIDTH).toBe(200);
    expect(tilesFitting(1152)).toBe(5);
    expect(tilesFitting(5 * 200 + 4 * 4)).toBe(5);
    expect(tilesFitting(5 * 200 + 4 * 4 - 1)).toBe(4);
    expect(tilesFitting(342)).toBe(1);
  });

  it('carries ACC’s per-host tile minimums as presets', () => {
    expect(TILE_MIN_PRESETS).toEqual({ page: 200, runFigures: 132, runFiguresCompact: 96, panel: 280, scorecard: 220 });
    expect(tilesFitting(600, TILE_MIN_PRESETS.panel)).toBe(2);
    expect(tilesFitting(400, TILE_MIN_PRESETS.runFiguresCompact)).toBe(4);
  });

  it('takes another seam width, and fits one tile for a zero, negative or non-finite width', () => {
    expect(tilesFitting(1000, 200, 0)).toBe(5);
    expect(tilesFitting(1000, 200, 16)).toBe(4);
    for (const width of [0, -50, Number.NaN, Number.POSITIVE_INFINITY]) expect(tilesFitting(width)).toBe(1);
  });
});

describe('tileColumnsOf', () => {
  it('A2.07: the fewest empty slots in the last row, a tie taking more columns', () => {
    expect(tileColumnsOf(5, 9)).toBe(5);
    expect(tileColumnsOf(5, 5)).toBe(5);
    expect(tileColumnsOf(5, 4)).toBe(3);
    expect(tileColumnsOf(5, 3)).toBe(3);
    expect(tileColumnsOf(5, 2)).toBe(2);
    expect(tileColumnsOf(5, 1)).toBe(1);
    expect(tileColumnsOf(6, 5)).toBe(3);
    expect(tileColumnsOf(7, 6)).toBe(4);
    expect(tileColumnsOf(4, 3)).toBe(2);
    expect(tileColumnsOf(8, 6)).toBe(4);
  });

  it('never leaves one tile alone on the last row when another count from fit down to half of it fills better', () => {
    for (let count = 3; count <= 20; count++)
      for (let fit = 3; fit < count; fit++) {
        const columns = tileColumnsOf(count, fit);
        const floor = Math.max(2, Math.ceil(fit / 2));
        for (let other = floor; other <= fit; other++) expect(emptySlots(count, columns)).toBeLessThanOrEqual(emptySlots(count, other));
      }
  });

  it('reads every tile on one row until measured (`tileColumnsAt` with width 0)', () => {
    expect(tileColumnsAt(5, 0)).toBe(5);
    expect(tileColumnsAt(5, 992)).toBe(3);
    expect(tileColumnsAt(5, 342)).toBe(1);
    expect(tileColumnsAt(5, Number.NaN)).toBe(5);
  });

  it('counts empty slots', () => {
    expect(emptySlots(5, 3)).toBe(1);
    expect(emptySlots(5, 4)).toBe(3);
    expect(emptySlots(6, 3)).toBe(0);
  });
});

describe('statusColumnsOf and splitLayout', () => {
  it('A2.06: up to four on one row, then 3 or 4 by the fewest empty slots, a tie taking 4; Manager caps at 3', () => {
    expect([1, 2, 3, 4].map((n) => statusColumnsOf(n))).toEqual([1, 2, 3, 4]);
    expect(statusColumnsOf(5)).toBe(3);
    expect(statusColumnsOf(6)).toBe(3);
    expect(statusColumnsOf(7)).toBe(4);
    expect(statusColumnsOf(8)).toBe(4);
    expect(statusColumnsOf(9)).toBe(3);
    expect(statusColumnsOf(12)).toBe(4);
    expect(statusColumnsOf(8, 3)).toBe(3);
    expect(statusColumnsOf(2, 3)).toBe(2);
  });

  it('A2.06: two across under the breakpoint, the full columns from it, one layout when they agree', () => {
    expect(splitLayout(statusColumnsOf(8), 2, 'min-[900px]')).toEqual({ columns: 2, at: { variant: 'min-[900px]', columns: 4 } });
    expect(splitLayout(statusColumnsOf(2), 2, 'min-[900px]')).toEqual({ columns: 2 });
    expect(splitLayout(1, 2, 'min-[900px]')).toEqual({ columns: 1 });
  });

  it('writes one equal track per column', () => {
    expect(tileGridTemplate(3)).toEqual({ 'grid-template-columns': 'repeat(3, minmax(0, 1fr))' });
    expect(tileGridTemplate(0)).toEqual({ 'grid-template-columns': 'repeat(1, minmax(0, 1fr))' });
  });
});

describe('createTileGrid (no DOM)', () => {
  it('follows a recorded width, a controlled width wins, and the corners follow the columns', () => {
    const store = createStore<{ width: number }>({ width: 0 });
    let controlled: number | undefined;
    const heard: number[] = [];
    const grid = createTileGrid({ store }, { key: 'width', count: () => 5, width: () => controlled, onColumnsChange: (c) => heard.push(c) });
    expect(grid.columns()).toBe(5);
    grid.setWidth(992);
    expect(grid.columns()).toBe(3);
    expect(heard).toEqual([3]);
    grid.setWidth(990);
    expect(heard).toEqual([3]);
    expect(grid.corners(4)).toEqual(groupOuterCorners(4, 5, 3));
    expect(grid.layout()).toEqual({ columns: 3, phone: false });
    controlled = 342;
    expect(grid.columns()).toBe(1);
    expect(grid.width()).toBe(342);
    expect(grid.observe(null)()).toBeUndefined();
  });
});
