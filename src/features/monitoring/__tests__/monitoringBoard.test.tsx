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

// Every Monitoring card is one connected group. Rows fill
// in order (a row the next card does not fit in widens its cards), so only the group's four outer corners take the card
// corner, and every card, a full-width chart included, has a grip that moves it.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';
import { MonitoringView } from '../MonitoringView.tsx';
import { BOARD_NARROW, BOARD_WIDE, boardCornerClasses, boardOuterCorners, boardRowsOf, type BoardWidth } from '../MonitoringBoard.tsx';
import { renderAt, resetBackend, stubBackend } from '../../fleet/__tests__/fleetFixture.tsx';
import { withHubOverrides, type TraceSeriesDoc } from '../../../hub/index.ts';

const byId = (id: string) => document.getElementById(id);

describe('Monitoring board rows and corners', () => {
  const page: BoardWidth[] = ['full', 'half', 'half', 'half', 'half', 'third', 'third', 'third', 'third', 'third', 'third', 'full', 'half', 'half'];

  it('fills rows in order: a full-width chart alone, charts in pairs, tiles in threes from lg and pairs under it', () => {
    expect(boardRowsOf(page, BOARD_WIDE)).toEqual([[0], [1, 2], [3, 4], [5, 6, 7], [8, 9, 10], [11], [12, 13]]);
    expect(boardRowsOf(page, BOARD_NARROW)).toEqual([[0], [1], [2], [3], [4], [5, 6], [7, 8], [9, 10], [11], [12], [13]]);
  });

  it('closes a row the next card does not fit in, so a moved full-width chart opens a row of its own', () => {
    // Turns dropped between the tiles: the tile before it fills its row alone, the next ones pair with the chart after.
    expect(boardRowsOf(['third', 'full', 'third', 'half'], BOARD_WIDE)).toEqual([[0], [1], [2, 3]]);
    expect(boardRowsOf(['third', 'third', 'half', 'half'], BOARD_WIDE)).toEqual([[0, 1], [2, 3]]);
  });

  it('rounds only the rectangle’s four corners', () => {
    const corners = boardOuterCorners(boardRowsOf(page, BOARD_WIDE), page.length);
    expect(corners[0]).toEqual({ ss: true, se: true, es: false, ee: false });
    expect(corners[12]).toEqual({ ss: false, se: false, es: true, ee: false });
    expect(corners[13]).toEqual({ ss: false, se: false, es: false, ee: true });
    const outer = corners.flatMap((c) => Object.values(c)).filter(Boolean);
    expect(outer).toHaveLength(4);
    // One card alone: the card corner all round.
    expect(boardOuterCorners([[0]], 1)[0]).toEqual({ ss: true, se: true, es: true, ee: true });
  });

  it('writes the narrow corners plain and the wide ones under lg only where they differ', () => {
    const [first, second] = boardCornerClasses(['half', 'half']);
    // Under lg each chart is its own row; from lg they share one.
    expect(first.split(' ')).toEqual(['rounded-ss-card', 'rounded-se-card', 'lg:rounded-se-small', 'rounded-es-small', 'lg:rounded-es-card', 'rounded-ee-small']);
    expect(second.split(' ')).toEqual(['rounded-ss-small', 'rounded-se-small', 'lg:rounded-se-card', 'rounded-es-card', 'lg:rounded-es-small', 'rounded-ee-card']);
  });
});

describe('Monitoring board on the page', () => {
  beforeEach(() => {
    window.localStorage.clear();
    stubBackend();
  });
  afterEach(() => {
    cleanup();
    resetBackend();
  });

  it('moves cards independently on Agent and Runtime boards and keeps each order', async () => {
    const client = withHubOverrides(stubBackend(), {
      getTraceSeries: async (agent) =>
        ({
          schema: 'trace-series/v1',
          agent,
          env: 'run',
          source: 'cloud_trace',
          since: '2026-11-03T00:00:00Z',
          until: '2026-11-03T03:00:00Z',
          bucket_seconds: 3600,
          tokens: true,
          complete: true,
          buckets: [
            { start: '2026-11-03T00:00:00Z', turns: 4, errors: 1, p50_ms: 800, p95_ms: 2400, input_tokens: 1200, output_tokens: 300 },
            { start: '2026-11-03T01:00:00Z', turns: 6, errors: 0, p50_ms: 700, p95_ms: 1900, input_tokens: 1800, output_tokens: 420 },
          ],
          notes: [],
        }) satisfies TraceSeriesDoc,
    });
    renderAt('/agents/inventory_agent/monitoring', <MonitoringView />, client);
    await waitFor(() => expect(byId('adk-monitoring-turns-chart-turns')).toBeTruthy());
    const agentBoard = byId('adk-monitoring-board')!;
    const orderOf = (b: HTMLElement) => [...b.querySelectorAll(':scope > [data-acc-col]')].map((el) => el.getAttribute('data-acc-col'));
    const beforeAgent = orderOf(agentBoard);
    expect(beforeAgent.indexOf('turns:turns')).toBe(0);
    fireEvent.keyDown(agentBoard.querySelector('[data-acc-col="turns:turns"] [data-acc-col-grip]')!, { key: 'ArrowDown' });
    await waitFor(() => expect(orderOf(agentBoard).indexOf('turns:turns')).toBe(1));
    expect(JSON.parse(window.localStorage.getItem('acc.columns.monitoring-board-agent') ?? '[]')).toEqual(orderOf(agentBoard));

    fireEvent.click(byId('adk-monitoring-layers-tab-runtime')!);
    await waitFor(() => expect(byId('adk-monitoring-chart-requests')).toBeTruthy());
    const runtimeBoard = byId('adk-monitoring-board')!;
    const beforeRuntime = orderOf(runtimeBoard);
    expect(beforeRuntime.indexOf('metric:requests')).toBe(0);
    expect(runtimeBoard.querySelector('[data-acc-col="metric:requests"] > [data-board-width]')!.getAttribute('data-board-width')).toBe('full');
    fireEvent.keyDown(runtimeBoard.querySelector('[data-acc-col="metric:requests"] [data-acc-col-grip]')!, { key: 'ArrowDown' });
    await waitFor(() => expect(orderOf(runtimeBoard).indexOf('metric:requests')).toBe(1));
    expect(JSON.parse(window.localStorage.getItem('acc.columns.monitoring-board-runtime') ?? '[]')).toEqual(orderOf(runtimeBoard));
  });
});
