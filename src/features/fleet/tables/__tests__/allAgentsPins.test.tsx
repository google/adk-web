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

// Per-view pins (`accViewPins.ts`), recency ordering (`recentAt`), status tooltip fix hints, and `initialSortKey="spend"` in AllAgentsTable.
import React, { useMemo } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { AgentRow } from '../../../../hub/types.ts';
import { ACC_SCALE_DETAIL_SPEND } from '../../../../copy.ts';
import { resetViewPinsForTests } from '../../../../platform/navigation/viewPins.ts';
import { AllAgentsTable } from '../AllAgentsTable.tsx';
import { groupRowsByAgent } from '../../../../platform/fleet/allAgentsModel.ts';

// The table reads the signed-in email from the cloud status query; these suites render it without a QueryClient.
vi.mock('../../../../platform/core/state.ts', async (orig) => ({ ...(await orig<typeof import('../../../../platform/core/state.ts')>()), useCloudStatus: () => ({ data: undefined }) }));

const row = (agent: string, extra: Record<string, unknown> = {}): AgentRow =>
  ({
    agent,
    target: 'cloud_run',
    env: 'prod',
    where: 'acme / us-central1',
    state: 'deployed',
    state_kind: 'serving',
    you_can: ['view'],
    stage: 'Prod',
    ...extra,
  }) as AgentRow;

const Host: React.FC<{ id?: string; rows: AgentRow[]; variant?: 'builder' | 'manager'; initialSortKey?: 'spend' | null }> = ({
  id = 'acc-pins-test',
  rows,
  variant,
  initialSortKey,
}) => {
  const byAgent = useMemo(() => groupRowsByAgent(rows), [rows]);
  return <AllAgentsTable id={id} variant={variant} byAgent={byAgent} initialSortKey={initialSortKey} onOpen={vi.fn()} />;
};

const order = (tableId = 'acc-pins-test-table') =>
  [...document.querySelectorAll(`#${tableId} tbody tr`)].map((tr) => tr.getAttribute('data-agent'));

describe('AllAgentsTable pins, recency sorting, and initialSortKey', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    resetViewPinsForTests();
  });
  afterEach(() => {
    cleanup();
    window.localStorage.clear();
    window.sessionStorage.clear();
    resetViewPinsForTests();
  });

  it('orders by recentAt descending when unpinned and keeps pinned rows at the top per view', () => {
    const rows = [
      row('alpha', { updated_at: '2026-11-01T00:00:00Z' }),
      row('beta', { updated_at: '2026-11-10T00:00:00Z' }),
      row('gamma', { deployed_at: '2026-11-05T00:00:00Z' }),
    ];
    render(
      <MemoryRouter>
        <Host rows={rows} />
      </MemoryRouter>,
    );

    // Recent-first order: beta (Nov 10) -> gamma (Nov 5) -> alpha (Nov 1).
    expect(order()).toEqual(['beta', 'gamma', 'alpha']);

    // Pin alpha -> moves to top without navigating.
    fireEvent.click(document.querySelector('[data-row-pin="alpha"]')!);
    expect(order()).toEqual(['alpha', 'beta', 'gamma']);
    expect(screen.getByRole('button', { name: 'Unpin alpha' })).toHaveAttribute('aria-pressed', 'true');

    // Pin gamma -> newest pin goes first among pinned.
    fireEvent.click(document.querySelector('[data-row-pin="gamma"]')!);
    expect(order()).toEqual(['gamma', 'alpha', 'beta']);

    // Unpin gamma -> returns to recency position.
    fireEvent.click(document.querySelector('[data-row-pin="gamma"]')!);
    expect(order()).toEqual(['alpha', 'beta', 'gamma']);
  });

  it('respects initialSortKey="spend" descending when set', () => {
    const rows = [
      row('low', { details: [{ label: ACC_SCALE_DETAIL_SPEND, value: '$50' }], updated_at: '2026-11-10T00:00:00Z' }),
      row('high', { details: [{ label: ACC_SCALE_DETAIL_SPEND, value: '$1,500' }], updated_at: '2026-11-01T00:00:00Z' }),
      row('mid', { details: [{ label: ACC_SCALE_DETAIL_SPEND, value: '$250' }], updated_at: '2026-11-05T00:00:00Z' }),
    ];
    render(
      <MemoryRouter>
        <Host id="acc-fleet-spend" variant="builder" rows={rows} initialSortKey="spend" />
      </MemoryRouter>,
    );
    expect(order('acc-fleet-spend-table')).toEqual(['high', 'mid', 'low']);
  });

  it('keeps unlisted agents last under recency, pins and a column sort', () => {
    const unlisted = (agent: string, at: string) =>
      row(agent, { state: 'unlisted', state_kind: 'unlisted', env: undefined, updated_at: at, you_can: ['view'], stage: 'Dev' });
    const rows = [
      unlisted('stray-new', '2026-11-30T00:00:00Z'),
      row('alpha', { updated_at: '2026-11-01T00:00:00Z', details: [{ label: ACC_SCALE_DETAIL_SPEND, value: '$5' }] }),
      unlisted('stray-old', '2026-10-01T00:00:00Z'),
      row('beta', { updated_at: '2026-11-10T00:00:00Z', details: [{ label: ACC_SCALE_DETAIL_SPEND, value: '$900' }] }),
    ];
    const { rerender } = render(
      <MemoryRouter>
        <Host rows={rows} />
      </MemoryRouter>,
    );
    expect(order()).toEqual(['beta', 'alpha', 'stray-new', 'stray-old']);

    fireEvent.click(document.querySelector('[data-row-pin="stray-old"]')!);
    expect(order()).toEqual(['beta', 'alpha', 'stray-old', 'stray-new']);

    rerender(
      <MemoryRouter>
        <Host id="acc-pins-spend" rows={rows} initialSortKey="spend" />
      </MemoryRouter>,
    );
    expect(order('acc-pins-spend-table').slice(0, 2)).toEqual(['beta', 'alpha']);
  });
});
