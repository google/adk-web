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

import React from 'react';
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import type { KpiCard } from '../../run/traceRunModel.ts';
import { TrajectoryKpis } from '../TrajectoryKpis.tsx';

const FIVE_KPIS: KpiCard[] = [
  { id: 'steps', label: 'Steps', figure: '2', support: '1 turn' },
  { id: 'tokens', label: 'Tokens', figure: '2.9k', support: '50% cached' },
  { id: 'cost', label: 'Cost', figure: '$0.0021' },
  { id: 'errors', label: 'Errors', figure: '0' },
  { id: 'peak', label: 'Peak context', figure: '2.6k' },
];

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('TrajectoryKpis (`[group fill]`, D-154)', () => {
  it('fills 5 tiles as 3 + 2 across the full width with no empty slot when narrower than 5 * 132px', () => {
    // 662px (Eval case at 960px with 240px nav): 4 tiles of 132px fit, so 5 tiles lay out as 3 + 2 on 6 tracks.
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(662);
    render(
      <ThemeProvider>
        <TrajectoryKpis id="kpis" kpis={FIVE_KPIS} band={(corners) => <div id="band" className={corners} />} />
      </ThemeProvider>,
    );
    const group = document.getElementById('kpis')!;
    expect(group.style.gridTemplateColumns).toBe('repeat(6, minmax(0, 1fr))');
    const tiles = [...group.children] as HTMLElement[];
    expect(tiles.map((t) => t.style.gridColumn)).toEqual([
      'span 2 / span 2',
      'span 2 / span 2',
      'span 2 / span 2',
      'span 3 / span 3',
      'span 3 / span 3',
    ]);
    // Top row rounds top outer corners; every bottom corner meets the full-width band with small radius.
    expect(tiles[0].className).toContain('rounded-ss-card');
    expect(tiles[2].className).toContain('rounded-se-card');
    expect(tiles[2].className).toContain('rounded-ee-small');
    expect(tiles[3].className).toContain('rounded-es-small');
    expect(tiles[4].className).toContain('rounded-ee-small');
    const band = document.getElementById('band')!;
    expect(band.className).toContain('rounded-ss-small');
    expect(band.className).toContain('rounded-se-small');
    expect(band.className).toContain('rounded-es-card');
    expect(band.className).toContain('rounded-ee-card');
  });

  it('rounds bottom outer corners on the 3 + 2 last row when no band sits below', () => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(662);
    render(
      <ThemeProvider>
        <TrajectoryKpis id="kpis" kpis={FIVE_KPIS} />
      </ThemeProvider>,
    );
    const tiles = [...document.getElementById('kpis')!.children] as HTMLElement[];
    expect(tiles[3].className).toContain('rounded-es-card');
    expect(tiles[4].className).toContain('rounded-ee-card');
    expect(tiles[2].className).toContain('rounded-ee-small');
  });

  it('keeps all 5 tiles on one row when the container fits them (>= 676px)', () => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(800);
    render(
      <ThemeProvider>
        <TrajectoryKpis id="kpis" kpis={FIVE_KPIS} />
      </ThemeProvider>,
    );
    const group = document.getElementById('kpis')!;
    expect(group.style.gridTemplateColumns).toBe('repeat(5, minmax(0, 1fr))');
    const tiles = [...group.children] as HTMLElement[];
    expect(tiles.every((t) => t.style.gridColumn === '')).toBe(true);
  });
});
