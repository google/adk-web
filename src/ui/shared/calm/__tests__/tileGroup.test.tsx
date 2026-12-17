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

// A row of stat tiles as one connected group (like the Key metrics
// cards on the home page): 4px seams, the card corner on the group's outline,
// UI kit small inside, and the columns from the group's own width, every tile on one row while each keeps 200px,
// else the fewest empty slots in the last row. Owner: `accTileGroup.ts`.
import React from 'react';
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ACC_GROUP_GAP, ACC_GROUP_GAP_PX, groupCornerClass } from '../statusGroup.ts';
import { ACC_TILE_GROUP, ACC_TILE_MIN_WIDTH, tileColumnsOf, tilesFitting, useTileGroup } from '../tileGroup.ts';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const Tiles: React.FC<{ count: number }> = ({ count }) => {
  const [groupRef, group] = useTileGroup<HTMLDivElement>(count);
  return (
    <div ref={groupRef} id="tiles" className={ACC_TILE_GROUP} style={group.style}>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} data-tile={i} className={group.cornersOf(i)} />
      ))}
    </div>
  );
};

const tile = (i: number) => document.querySelector<HTMLElement>(`[data-tile="${i}"]`)!;
const corners = (i: number) => tile(i).className.split(' ').sort().join(' ');

describe('stat tiles as one connected group (`[joined tiles]`)', () => {
  it('takes the Key metrics seam: 4px from the group owner', () => {
    expect(ACC_TILE_GROUP).toBe(`grid ${ACC_GROUP_GAP}`);
    expect(ACC_GROUP_GAP_PX).toBe(4);
    expect(ACC_TILE_MIN_WIDTH).toBe(200);
  });

  it('keeps every tile on one row while each keeps its 200px', () => {
    expect(tilesFitting(1152)).toBe(5);
    expect(tilesFitting(5 * 200 + 4 * 4)).toBe(5);
    expect(tilesFitting(5 * 200 + 4 * 4 - 1)).toBe(4);
    expect(tilesFitting(342)).toBe(1);
    expect(tilesFitting(0)).toBe(1);
  });

  it('never leaves a tile alone on the last row when another count fills it better', () => {
    expect(tileColumnsOf(5, 9)).toBe(5);
    expect(tileColumnsOf(5, 5)).toBe(5);
    expect(tileColumnsOf(5, 4)).toBe(3);
    expect(tileColumnsOf(5, 3)).toBe(3);
    expect(tileColumnsOf(5, 2)).toBe(2);
    expect(tileColumnsOf(5, 1)).toBe(1);
    expect(tileColumnsOf(6, 5)).toBe(3);
    expect(tileColumnsOf(7, 6)).toBe(4);
    expect(tileColumnsOf(4, 3)).toBe(2);
  });

  it('draws one row with corners by place until the group is measured', () => {
    render(<Tiles count={5} />);
    expect(document.getElementById('tiles')!.style.gridTemplateColumns).toBe('repeat(5, minmax(0, 1fr))');
    expect(corners(0)).toBe('rounded-ee-small rounded-es-card rounded-se-small rounded-ss-card');
    for (const i of [1, 2, 3]) expect(corners(i)).toBe('rounded-ee-small rounded-es-small rounded-se-small rounded-ss-small');
    expect(corners(4)).toBe('rounded-ee-card rounded-es-small rounded-se-card rounded-ss-small');
  });

  it('reads 3 + 2 when four fit, with the short row’s step as a second outer corner', () => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(992);
    render(<Tiles count={5} />);
    expect(document.getElementById('tiles')!.style.gridTemplateColumns).toBe('repeat(3, minmax(0, 1fr))');
    for (let i = 0; i < 5; i++) expect(tile(i).className).toBe(groupCornerClass(i, 5, { columns: 3, phone: false }));
    expect(corners(2)).toBe('rounded-ee-card rounded-es-small rounded-se-card rounded-ss-small');
    expect(corners(4)).toBe('rounded-ee-card rounded-es-small rounded-se-small rounded-ss-small');
  });

  it('stacks one column on a phone, the ends rounded', () => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(342);
    render(<Tiles count={5} />);
    expect(document.getElementById('tiles')!.style.gridTemplateColumns).toBe('repeat(1, minmax(0, 1fr))');
    expect(corners(0)).toBe('rounded-ee-small rounded-es-small rounded-se-card rounded-ss-card');
    expect(corners(4)).toBe('rounded-ee-card rounded-es-card rounded-se-small rounded-ss-small');
  });
});

/** A gallery of object cards that fills its rows (`groupFill.ts`). */
const FilledTiles: React.FC<{ count: number; minWidth: number }> = ({ count, minWidth }) => {
  const [groupRef, group] = useTileGroup<HTMLDivElement>(count, minWidth, { fill: true });
  return (
    <div ref={groupRef} id="tiles" className={ACC_TILE_GROUP} style={group.style}>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} data-tile={i} data-span={group.spanOf(i)} className={group.cornersOf(i)} />
      ))}
    </div>
  );
};

describe('a filled tile group (`fill`, `[group fill]`)', () => {
  it('lets the last of seven cards on two columns span its row: one rectangle, four outer corners', () => {
    // The Data sources page's column: 1152px, cards of at least 440px, so two across.
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1152);
    render(<FilledTiles count={7} minWidth={440} />);
    expect(document.getElementById('tiles')!.style.gridTemplateColumns).toBe('repeat(2, minmax(0, 1fr))');
    expect([...document.querySelectorAll('[data-tile]')].map((t) => t.getAttribute('data-span'))).toEqual(['1', '1', '1', '1', '1', '1', '2']);
    expect(corners(0)).toBe('rounded-ee-small rounded-es-small rounded-se-small rounded-ss-card');
    expect(corners(1)).toBe('rounded-ee-small rounded-es-small rounded-se-card rounded-ss-small');
    expect(corners(5)).toBe('rounded-ee-small rounded-es-small rounded-se-small rounded-ss-small');
    expect(corners(6)).toBe('rounded-ee-card rounded-es-card rounded-se-small rounded-ss-small');
  });

  it('shares a shorter row evenly: five on three columns read 3 + 2 on six tracks', () => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1152);
    render(<FilledTiles count={5} minWidth={360} />);
    expect(document.getElementById('tiles')!.style.gridTemplateColumns).toBe('repeat(6, minmax(0, 1fr))');
    expect([...document.querySelectorAll('[data-tile]')].map((t) => t.getAttribute('data-span'))).toEqual(['2', '2', '2', '3', '3']);
    expect(corners(4)).toBe('rounded-ee-card rounded-es-small rounded-se-small rounded-ss-small');
  });
});
