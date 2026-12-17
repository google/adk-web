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

// The agents table's Latency (p95): both deployed and local-only agents'
// turn p95 come from the surface's one hub fleet read (`fleet-metrics/v1`), in Builder and Manager alike, never
// per-row trace-series reads; and the existing dash stays for an agent with no turn timing.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { AgentRow, FleetMetricsDoc, HubClient, MetricBasis } from '../../../../hub/index.ts';
import { createFakeHubClient } from '../../../../hub/testing/createFakeHubClient.ts';
import { createFakeFleetHubClient } from '../../../../hub/testing/createFakeHubClient.ts';
import { PlatformQueryProvider } from '../../../../platform/query/index.ts';
import { groupRowsByAgent } from '../../../../platform/fleet/allAgentsModel.ts';
import { NO_METRIC_COLUMNS } from '../../../../platform/metrics/agentMetricColumns.ts';
import { FleetMetricsScopeProvider } from '../../../../platform/metrics/readout/index.ts';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import { ADK_DATA_UNMEASURED } from '../../../../copy.ts';
import { AllAgentsTable } from '../AllAgentsTable.tsx';
import { allAgentsColumnsStorageKey, clearAllAgentsColumnsFallback } from '../allAgentsColumnsStore.ts';

vi.mock('../../../../platform/core/state.ts', async (orig) => ({
  ...(await orig<typeof import('../../../../platform/core/state.ts')>()),
  useCloudStatus: () => ({ data: undefined }),
}));

const TRACE: MetricBasis = { kind: 'measured', source: 'cloud_trace', label: 'Turns · Cloud Trace' };
const LOCAL_TRACE: MetricBasis = { kind: 'measured', source: 'local', label: 'Turns · Local sessions' };
const MONITORING: MetricBasis = { kind: 'measured', source: 'cloud_monitoring', label: 'Requests · Cloud Monitoring' };

const row = (agent: string, over: Partial<AgentRow> = {}): AgentRow => ({
  agent,
  target: 'cloud_run',
  env: 'prod',
  where: 'acme / us-central1',
  state: 'serving',
  you_can: ['view'],
  stage: 'Prod',
  ...over,
});

const ROWS: AgentRow[] = [
  row('alpha'),
  // BigQuery trace source: turns counted, never timed.
  row('beta'),
  row('gamma', { target: 'local', env: undefined, where: '~/code/gamma', state: 'linked', stage: 'Build' }),
];

const FLEET: FleetMetricsDoc = {
  schema: 'fleet-metrics/v1',
  range: '7d',
  start: '2026-11-16T12:00:00Z',
  end: '2026-11-23T12:00:00Z',
  metrics: [
    { id: 'latency_p95', label: 'Request p95 latency', unit: 'ms', kind: 'percentile', value: 300, basis: MONITORING, coverage: { measured: 2, in_scope: 2 } },
    { id: 'turn_latency_p95', label: 'p95 latency', unit: 'ms', kind: 'percentile', value: 1200, basis: TRACE, coverage: { measured: 1, in_scope: 2 } },
  ],
  agents: [
    {
      agent: 'alpha',
      env: 'prod',
      values: {
        latency_p95: { value: 300, previous_value: 280, basis: MONITORING },
        turn_latency_p95: { value: 1200, previous_value: 1000, basis: TRACE, series: [{ start: '2026-11-22T12:00:00Z', value: 1100 }, { start: '2026-11-23T12:00:00Z', value: 1300 }] },
      },
    },
    {
      agent: 'beta',
      env: 'prod',
      values: {
        latency_p95: { value: 250, previous_value: null, basis: MONITORING },
        turn_latency_p95: { value: null, previous_value: null, basis: { ...TRACE, kind: 'unmeasured' } },
      },
    },
    {
      agent: 'gamma',
      env: 'local',
      target: 'local',
      values: {
        turn_latency_p95: {
          value: 800,
          previous_value: null,
          basis: LOCAL_TRACE,
          series: [{ start: '2026-11-23T12:00:00Z', value: 800 }],
        },
      },
    },
  ],
  notes: [],
};

function hubWith(): HubClient & { traceReads: string[]; fleetQueries: unknown[] } {
  const traceReads: string[] = [];
  const fleetQueries: unknown[] = [];
  const hub = createFakeHubClient({
    getFleetMetrics: async (query) => {
      fleetQueries.push(query);
      return FLEET;
    },
    getTraceSeries: async (agent, query) => {
      traceReads.push(`${agent}/${query?.env}`);
      throw new Error('agents table must not call getTraceSeries');
    },
  });
  return Object.assign(hub, { traceReads, fleetQueries });
}

/** The cell's visible figure (its screen-reader trend sentence aside). */
const latencyOf = (agent: string) =>
  document.querySelector(`tbody tr[data-agent="${agent}"] [data-col="latency"] [data-metric="latency"]`)?.firstElementChild?.textContent?.trim() ??
  document.querySelector(`tbody tr[data-agent="${agent}"] [data-col="latency"]`)?.textContent?.trim();

function renderTable(id: string, variant: 'builder' | 'manager', hub: HubClient, rows: readonly AgentRow[] = ROWS) {
  render(
    <PlatformQueryProvider client={hub}>
      <ThemeProvider>
        <MemoryRouter initialEntries={['/home']}>
          <AllAgentsTable id={id} variant={variant} byAgent={groupRowsByAgent(rows)} metricColumns={NO_METRIC_COLUMNS} onOpen={vi.fn()} />
        </MemoryRouter>
      </ThemeProvider>
    </PlatformQueryProvider>,
  );
}

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  clearAllAgentsColumnsFallback();
});

describe('agents table Latency (p95)', () => {
  it('shows both deployed and local-only turn p95 from the one hub fleet read, with zero trace-series calls, and a dash without turn timing', async () => {
    const hub = hubWith();
    renderTable('acc-home-all', 'builder', hub);

    await waitFor(() => expect(latencyOf('alpha')).toBe('1.2 s'));
    await waitFor(() => expect(latencyOf('gamma')).toBe('800 ms'));
    // Request p95 (300 ms) never stands in: latency is turn latency.
    expect(latencyOf('beta')).toBe(ADK_DATA_UNMEASURED);
    // One fleet read covers both deployed and local-only agents; zero trace-series reads.
    expect(hub.fleetQueries).toHaveLength(1);
    expect(hub.traceReads).toEqual([]);
  });

  it('fills the column in Manager too, from the Manager scope’s read', async () => {
    window.localStorage.setItem(allAgentsColumnsStorageKey('acc-fleet-all'), JSON.stringify(['status', 'latency']));
    const hub = hubWith();
    const scope = { range: '7d' as const, agent: ['alpha', 'beta'] };
    render(
      <PlatformQueryProvider client={hub}>
        <ThemeProvider>
          <MemoryRouter initialEntries={['/fleet']}>
            <FleetMetricsScopeProvider query={scope}>
              <AllAgentsTable id="acc-fleet-all" variant="manager" byAgent={groupRowsByAgent(ROWS.slice(0, 2))} metricColumns={NO_METRIC_COLUMNS} onOpen={vi.fn()} />
            </FleetMetricsScopeProvider>
          </MemoryRouter>
        </ThemeProvider>
      </PlatformQueryProvider>,
    );

    await waitFor(() => expect(latencyOf('alpha')).toBe('1.2 s'));
    expect(hub.fleetQueries).toEqual([scope]);
    expect(hub.traceReads).toEqual([]);
  });

  it('fills the sample fleet’s deployed rows that time turns (the scenario behind Phil’s screenshot)', async () => {
    const client = createFakeFleetHubClient({ scenario: 'enterprise' });
    const rows = (await client.listAgents()).rows;
    renderTable('acc-home-all', 'builder', client, rows);

    const serving = (a: (typeof client.fleet.agents)[number]) => a.envs.some((e) => e.state === 'serving' || e.state === 'updating');
    const timed = new Set(client.fleet.agents.filter((a) => a.telemetry === 'cloud_trace' && a.p95Ms > 0 && serving(a)).map((a) => a.name));
    await waitFor(() => {
      const drawn = [...document.querySelectorAll('tbody tr[data-agent]')].map((r) => r.getAttribute('data-agent')!);
      const deployedTimed = drawn.filter((a) => timed.has(a));
      expect(deployedTimed.length).toBeGreaterThan(0);
      for (const agent of deployedTimed) expect(latencyOf(agent)).not.toBe(ADK_DATA_UNMEASURED);
    });
  });

  it('displays Cloud Monitoring request p95 when the hub selects latency_p95 for an agent without turn timing', async () => {
    const cmBasis = { kind: 'measured' as const, source: 'cloud_monitoring', label: 'Requests · Cloud Monitoring' };
    const hub = createFakeHubClient({
      getFleetMetrics: async () => ({
        ...FLEET,
        agents: [
          {
            agent: 'beta',
            env: 'dev',
            target: 'cloud_run',
            display_latency_id: 'latency_p95',
            values: {
              latency_p95: { value: 7016.3, previous_value: null, basis: cmBasis },
              turn_latency_p95: { value: null, previous_value: null, basis: { kind: 'unmeasured', source: 'cloud_trace' } },
            },
          },
        ],
      }),
    });
    renderTable('acc-home-all', 'builder', hub, ROWS.slice(0, 2));

    await waitFor(() => expect(latencyOf('beta')).toBe('7.0 s'));
  });

  it('shows per-agent Spend from fleet-metrics for both local and deployed agents instead of a dash', async () => {
    const spendBasis = { kind: 'estimated' as const, source: 'cloudbilling_catalog', label: 'Estimated · list price' };
    const localSpendBasis = { kind: 'estimated' as const, source: 'local', label: 'Estimated · list price' };
    const hub = createFakeHubClient({
      getFleetMetrics: async () => ({
        ...FLEET,
        metrics: [
          ...FLEET.metrics,
          { id: 'spend', label: 'Estimated spend', unit: 'usd', kind: 'flow', value: 0.0602, basis: spendBasis, coverage: { measured: 2, in_scope: 2 } },
        ],
        agents: [
          {
            agent: 'alpha',
            env: 'dev',
            target: 'cloud_run',
            values: { spend: { value: 0.015, previous_value: null, basis: spendBasis } },
          },
          {
            agent: 'beta',
            env: 'dev',
            target: 'cloud_run',
            values: { spend: { value: 1.0, previous_value: 0.5, basis: spendBasis } },
          },
          {
            agent: 'gamma',
            env: 'local',
            target: 'local',
            values: { spend: { value: 0.043, previous_value: null, basis: localSpendBasis } },
          },
        ],
      }),
    });
    renderTable('acc-home-all', 'builder', hub, ROWS);

    const spendOf = (agent: string) => {
      const cells = document.querySelectorAll(`tbody tr[data-agent="${agent}"] td`);
      // Builder default columns: Agent, Stage, Status, Runtime, Latency (p95), Spend
      return (cells[5]?.textContent ?? '').trim();
    };
    await waitFor(() => expect(spendOf('alpha')).toBe('$0.015'));
    await waitFor(() => expect(spendOf('beta')).toContain('$1.00'));
    await waitFor(() => expect(spendOf('gamma')).toBe('$0.043'));

    // A 7-day hub spend reading names "Last 7 days" / "last 7 days" in its hover card and trend, never "This month".
    const betaSpendCell = document.querySelector('tbody tr[data-agent="beta"] [data-metric="cost"]')!;
    expect(betaSpendCell.textContent).toContain('100.0% last 7 days');
    expect(betaSpendCell.textContent).not.toContain('this month');
    const betaTrigger = document.querySelector<HTMLElement>('[data-fleet-hover="cost-beta"]')!;
    expect(betaTrigger).toBeTruthy();
    fireEvent.pointerEnter(betaTrigger);
    await waitFor(() => {
      const card = document.querySelector('[data-fleet-hovercard="cost-beta"]');
      expect(card).toBeTruthy();
      expect(card!.textContent).toContain('Last 7 days');
      expect(card!.textContent).not.toContain('This month');
    });

    // Latency header aligns with card wording ("p95 latency") and keeps it visible (no sr-only suffix).
    const latencyTh = [...document.querySelectorAll('thead th')].find((th) => (th.textContent ?? '').includes('p95 latency'))!;
    expect(latencyTh.textContent).toContain('p95 latency');
    expect(latencyTh.querySelector('.sr-only')).toBeNull();
  });
});
