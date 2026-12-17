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

// One Key metrics grid: the SDK `metric-grid` pattern lays its cards out from the kit's one fill owner (`statusFillOf`,
// `ui/shared/calm/groupFill.ts`), for every count, column cap and tail place, so the pattern and the kit
// never keep two copies of the layout. (Before the fill, both read `STATUS_GRID_BY_COLUMNS`; `StatusCards`, which keeps
// that table, has no product host.)
import { describe, expect, it } from 'vitest';
import { metricGridFillAt, metricGridFillOf, METRIC_GRID_ITEM } from '../../../../sdk/patterns/index.ts';
import { statusFillAt, statusFillOf } from '../../../../ui/shared/calm/groupFill.ts';
import { ACC_STATUS_LI } from '../StatusCard.tsx';

describe('metric-grid and the kit share one grid', () => {
  it('draws the same grid, span and corner classes for 1 to 12 cards, 3 or 4 columns, with or without a tail at any place', () => {
    expect(METRIC_GRID_ITEM).toBe(ACC_STATUS_LI);
    for (const max of [3, 4] as const) {
      for (let count = 1; count <= 12; count++) {
        for (const tail of [false, true]) {
          for (let at = 0; at <= (tail ? count : 0); at++) {
            const ours = metricGridFillOf(count, max, tail, at);
            const kit = statusFillOf(count, max, tail, at);
            const label = `${count}/${max}${tail ? ` tail ${at}` : ''}`;
            expect(ours.grid, label).toBe(kit.grid);
            expect(ours.tailSpan, label).toBe(kit.tailSpan);
            expect(ours.tailCorners, label).toBe(kit.tailCorners);
            for (let i = 0; i < count; i++) {
              expect(ours.cellSpan(i), label).toBe(kit.cellSpan(i));
              expect(ours.cellCorners(i), label).toBe(kit.cellCorners(i));
            }
          }
        }
      }
    }
    expect(metricGridFillAt(5, 5).grid).toBe(statusFillAt(5, 4).grid);
  });
});

// The status card's doc comments name the card corner by its token value, never a stale px (it read 12px after
// the token moved to 24px). Any "`rounded-card`, <n>px" in StatusCard.tsx must say ACC_CARD_CORNER_PX.
describe('StatusCard names the card corner by its token', () => {
  it('never documents rounded-card with a px other than ACC_CARD_CORNER_PX', async () => {
    const { readFileSync } = await import('node:fs');
    const { ACC_CARD_CORNER_PX } = await import('../../../../ui/shared/cardCorner.ts');
    const source = readFileSync(new URL('../StatusCard.tsx', import.meta.url), 'utf8');
    const named = [...source.matchAll(/`rounded-card`,\s*(\d+)px/g)].map((m) => Number(m[1]));
    expect(named.length).toBeGreaterThan(0);
    for (const px of named) expect(px).toBe(ACC_CARD_CORNER_PX);
  });
});
