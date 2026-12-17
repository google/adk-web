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

// The tile-group pattern (dom project): its treatment contract, the corners by position at every width, columns from
// the group's own width, no grip, a lone tile, the busy placeholder, and the gallery demo.
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GROUP_CORNERS, groupShape } from '../../../core/groups/groupCorners.ts';
import { checkTreatment } from '../../../testing/treatment.ts';
import { demo } from '../../../gallery/demos/tileGroup.demo.tsx';
import { SDK_DEMO_TILE_GROUP_LABEL, SDK_DEMO_TILE_GROUP_MORE, SDK_DEMO_TILE_GROUP_TILES, SDK_DEMO_TILE_GROUP_TITLE } from '../../../../copy/sdkTiles.ts';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import { TileGroup, TileGroupTile } from '../TileGroup.tsx';
import { tileGroupTreatment } from '../treatment.ts';
import { groupCornerIssues } from '../groupCornerAudit.ts';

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

const Tiles: React.FC<{ count: number }> = ({ count }) => (
  <TileGroup id="summary" label={SDK_DEMO_TILE_GROUP_LABEL}>
    {Array.from({ length: count }, (_, i) => (
      <TileGroupTile key={i} id={`tile-${i}`} title={`Tile ${i}`}>
        <span>{i}</span>
      </TileGroupTile>
    ))}
  </TileGroup>
);

const root = () => screen.getByRole('group', { name: SDK_DEMO_TILE_GROUP_LABEL });
const tiles = () => [...root().querySelectorAll<HTMLElement>('[data-sdk-part="tile-group-tile"]')];

/** Every tile's corner word must be the group's shape, and its classes must say the same corner per position. */
function expectOutline(count: number) {
  const columns = Number(root().getAttribute('data-sdk-columns'));
  const shape = groupShape({ count, columns });
  tiles().forEach((tile, i) => {
    const want = GROUP_CORNERS.map((k) => (shape.cells[i][k] ? 'o' : 'i')).join('');
    expect(tile.getAttribute('data-sdk-corners'), `tile ${i}`).toBe(want);
    GROUP_CORNERS.forEach((k) => {
      expect(tile.classList.contains(`rounded-${k}-${shape.cells[i][k] ? 'card' : 'small'}`), `tile ${i} ${k}`).toBe(true);
    });
  });
  return { columns, outer: shape.outer };
}

describe('tile-group', () => {
  it('meets its treatment contract (class and attribute facts; CSS facts run in the gallery)', () => {
    width = 1100;
    render(<Tiles count={6} />);
    const report = checkTreatment(document.body, tileGroupTreatment);
    expect(report.failures.map((f) => `${f.id}: ${f.message}`)).toEqual([]);
    expect(report.results.filter((r) => r.status === 'pass').length).toBeGreaterThanOrEqual(6);
  });

  it('puts the card corner on the outline and small on seams, checked corner by corner (XG-12)', () => {
    width = 1100;
    render(<Tiles count={6} />);
    const tiles = [...document.querySelectorAll<HTMLElement>('[data-sdk-part="tile-group-tile"]')];
    expect(groupCornerIssues(tiles)).toEqual([]);
    // A drift checkTreatment passes: the card corner on all twelve corners. The audit fails it.
    for (const tile of tiles) tile.className = tile.className.replace(/rounded-(ss|se|es|ee)-small/g, 'rounded-$1-card');
    expect(groupCornerIssues(tiles).length).toBeGreaterThan(0);
  });

  it('takes its columns from its own width and rounds only the outline, a short row stepping a fifth corner', async () => {
    width = 1300;
    render(<Tiles count={5} />);
    expect(expectOutline(5)).toEqual({ columns: 5, outer: 4 });
    await resize(900); // four fit: 3 + 2 leaves one empty slot, 4 + 1 leaves three
    expect(expectOutline(5)).toEqual({ columns: 3, outer: 5 });
    await resize(420); // two fit
    expect(expectOutline(5).columns).toBe(2);
    await resize(150);
    expect(expectOutline(5)).toEqual({ columns: 1, outer: 4 });
  });

  it('balances six tiles 3 + 3 where five would fit', async () => {
    width = 1100;
    render(<Tiles count={6} />);
    expect(expectOutline(6)).toEqual({ columns: 3, outer: 4 });
  });

  it('has no grip, no reorder and no escape hatch for its gap or corners', () => {
    width = 1100;
    render(<Tiles count={4} />);
    expect(root().querySelector('[data-sdk-part$="-grip"], [aria-roledescription]')).toBeNull();
    expect(root().querySelectorAll('button')).toHaveLength(0);
    // The only gap the group knows is the seam, and its tiles keep the card frame's corner under their position.
    expect(root().className).not.toMatch(/\bgap-(?!\[4px\])/);
    for (const tile of tiles()) expect(tile.className).toMatch(/\brounded-card\b/);
  });

  it('frames a lone tile with the card corner all round, and a busy group as a status', () => {
    width = 600;
    render(
      <TileGroup label={SDK_DEMO_TILE_GROUP_TITLE} busy>
        <TileGroupTile skeleton>
          <span>…</span>
        </TileGroupTile>
      </TileGroup>,
    );
    const status = screen.getByRole('status', { name: SDK_DEMO_TILE_GROUP_TITLE });
    expect(status).toHaveAttribute('aria-busy', 'true');
    expect(status.querySelector('[data-sdk-part="tile-group-tile"]')).toHaveAttribute('data-sdk-corners', 'oooo');
    expect(status.querySelector('[data-sdk-part="tile-group-title"]')).toBeNull();
  });

  it('names each tile with its title in the card anatomy', () => {
    width = 1100;
    render(<Tiles count={2} />);
    expect(screen.getByRole('heading', { name: 'Tile 1' }).closest('[data-sdk-part="tile-group-tile"]')).toHaveAttribute('id', 'tile-1');
  });

  it('keeps bottom corners small when fill is paired with below, and applies compact p-3 padding', () => {
    width = 1100;
    const [first, second] = SDK_DEMO_TILE_GROUP_TILES;
    render(
      <TileGroup id="summary-compact" label={SDK_DEMO_TILE_GROUP_LABEL} fill below compact>
        <TileGroupTile key={first.id} id="tile-a" title={first.title}>
          <span>{first.figure}</span>
        </TileGroupTile>
        <TileGroupTile key={second.id} id="tile-b" title={second.title}>
          <span>{second.figure}</span>
        </TileGroupTile>
      </TileGroup>,
    );
    const tileA = document.getElementById('tile-a')!;
    const tileB = document.getElementById('tile-b')!;
    expect(tileA.className).toContain('p-3');
    expect(tileA.getAttribute('data-sdk-corners')).toBe('oiii');
    expect(tileB.getAttribute('data-sdk-corners')).toBe('ioii');
  });

  it('renders its gallery demo as a pattern that meets the contract', () => {
    width = 992;
    render(<demo.Component />);
    expect(demo.kind).toBe('pattern');
    const report = checkTreatment(document.body, tileGroupTreatment);
    expect(report.failures).toEqual([]);
  });

  it('wires HoverCard provenance on both title and hero figure while keeping figure triggers read-only', () => {
    width = 1100;
    const onSort = vi.fn();
    const [first] = SDK_DEMO_TILE_GROUP_TILES;
    render(
      <ThemeProvider>
        <TileGroup label={SDK_DEMO_TILE_GROUP_LABEL}>
          <TileGroupTile
            id="tile-hover"
            title={first.title}
            figure={first.figure}
            figureProps={{ 'data-acc-summary-figure': '' }}
            onTitleClick={onSort}
            titleCurrent
            hover={{
              subtitle: first.detail,
              bullets: [SDK_DEMO_TILE_GROUP_TITLE],
              actions: [{ label: SDK_DEMO_TILE_GROUP_MORE, onPress: onSort }],
            }}
          />
        </TileGroup>
      </ThemeProvider>,
    );
    const tile = document.getElementById('tile-hover')!;
    const titleBtn = tile.querySelector('h3 button') as HTMLButtonElement;
    const figureBtn = tile.querySelector('[data-acc-summary-figure]') as HTMLButtonElement;
    expect(titleBtn.getAttribute('aria-current')).toBe('true');

    fireEvent.click(titleBtn);
    fireEvent.click(figureBtn);
    expect(onSort).toHaveBeenCalledTimes(1);

    fireEvent.pointerEnter(figureBtn);
    expect(document.body.textContent).toContain(SDK_DEMO_TILE_GROUP_TITLE);
  });
});
