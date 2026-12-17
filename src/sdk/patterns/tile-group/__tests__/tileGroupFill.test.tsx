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

// The tile-group pattern owns `fill` (galleries of object cards): no row keeps an
// empty slot at any width, a shorter row's tiles widen to share it, and only the rectangle's four corners take the card
// corner. Without `fill` the group keeps its columns. The kit hook `useTileGroup(count, min, { fill: true })` forwards to
// the same SDK hook (its guard: `ui/shared/calm/__tests__/tileGroup.test.tsx`).
import React from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { groupFillCorners, groupFillIsFull, groupFillOf, parseGroupFill } from '../../../core/groups/groupFill.ts';
import { checkTreatment } from '../../../testing/treatment.ts';
import { TileGroup, TileGroupTile } from '../TileGroup.tsx';
import { tileGroupTreatment } from '../treatment.ts';

type Observed = { callback: ResizeObserverCallback; disconnected: boolean };
let observers: Observed[] = [];
const original = globalThis.ResizeObserver;
let width = 0;

beforeEach(() => {
  observers = [];
  width = 0;
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => width);
  globalThis.ResizeObserver = class {
    entry: Observed;
    constructor(callback: ResizeObserverCallback) {
      this.entry = { callback, disconnected: false };
      observers.push(this.entry);
    }
    observe() {}
    unobserve() {}
    disconnect() {
      this.entry.disconnected = true;
    }
  } as unknown as typeof ResizeObserver;
});
afterEach(() => {
  cleanup();
  globalThis.ResizeObserver = original;
  vi.restoreAllMocks();
});

const resize = (next: number) =>
  act(() => {
    width = next;
    for (const o of observers) if (!o.disconnected) o.callback([], o as unknown as ResizeObserver);
  });

const LABEL = 'Data sources';
const Gallery: React.FC<{ count: number; fill?: boolean }> = ({ count, fill }) => (
  <TileGroup label={LABEL} fill={fill}>
    {Array.from({ length: count }, (_, i) => (
      <TileGroupTile key={i} id={`tile-${i}`} title={`Source ${i}`} />
    ))}
  </TileGroup>
);
const root = () => screen.getByRole('group', { name: LABEL });
const tiles = () => [...root().querySelectorAll<HTMLElement>('[data-sdk-part="tile-group-tile"]')];

describe('tile-group fill (`[group fill]`, A5)', () => {
  it('fills every row at every width: five tiles read 3 + 2 with the two widened, never 4 + 1 or a hole', async () => {
    render(<Gallery count={5} fill />);
    // 820px fits four 200px tiles: the fill lays five on at most four columns as 3 + 2.
    await resize(820);
    const fill = parseGroupFill(root().getAttribute('data-sdk-fill')!)!;
    expect(fill.rows).toEqual(groupFillOf(5, 4).rows);
    expect(groupFillIsFull(fill)).toBe(true);
    expect(root().style.gridTemplateColumns).toBe(`repeat(${fill.tracks}, minmax(0, 1fr))`);
    const spans = tiles().map((tile) => tile.style.gridColumn);
    expect(spans).toEqual(groupFillOf(5, 4).spans.map((span) => (span > 1 ? `span ${span} / span ${span}` : '')));
    const words = tiles().map((tile) => tile.getAttribute('data-sdk-corners'));
    expect(words).toEqual(groupFillCorners(groupFillOf(5, 4)).map((c) => ['ss', 'se', 'es', 'ee'].map((k) => (c[k as 'ss'] ? 'o' : 'i')).join('')));
    expect(words.join('').split('').filter((c) => c === 'o')).toHaveLength(4);
    expect(checkTreatment(document.body, tileGroupTreatment).failures.map((f) => f.id)).toEqual([]);
  });

  it('keeps the columns without fill: a stat tile summary is not a gallery', async () => {
    render(<Gallery count={5} />);
    await resize(820);
    expect(root().hasAttribute('data-sdk-fill')).toBe(false);
    expect(tiles().every((tile) => tile.style.gridColumn === '')).toBe(true);
  });
});
