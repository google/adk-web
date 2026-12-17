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
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { QueryClient } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import { UiStateProvider } from '../../../../contexts/UiStateContext.tsx';
import { clearAgentsListCache, type AgentRow, type EvalRunSummaryDoc, type FleetMetricsDoc, type ListAgentsOptions, type TraceSeriesDoc } from '../../../../hub/index.ts';
import { createFakeHubClient } from '../../../../hub/testing/index.ts';
import { FleetMetricsScopeProvider } from '../../../../platform/metrics/readout/index.ts';
import { groupRowsByAgent } from '../../../../platform/fleet/allAgentsModel.ts';
import { AllAgentsTable } from '../AllAgentsTable.tsx';

import { PlatformQueryProvider, type HubClient } from '../../../../platform/query/index.ts';

let testHubClient: HubClient | undefined;
const LOCAL_ROW: AgentRow = {
  agent: 'pirate-r2',
  target: 'local',
  where: '/tmp/pirate-r2',
  repo: '/tmp/pirate-r2',
  state: 'not deployed',
  you_can: ['build', 'eval', 'deploy'],
  stage: 'Build',
};

const DEPLOYED_ROW: AgentRow = {
  agent: 'billing-bot',
  env: 'prod',
  target: 'cloud_run',
  where: 'acme-prod / us-central1',
  state: 'serving',
  you_can: ['view', 'chat'],
  stage: 'Prod',
};

const PASSING_SUMMARY = {
  schema: 'eval-runs-summary/v1',
  agents: [
    {
      schema: 'eval-runs-list/v1',
      agent: 'pirate-r2',
      runs: [
        {
          run_id: 'run-1',
          state: 'COMPLETED',
          engine: 'agents-cli',
          created_at: '2026-11-27T03:00:00Z',
          finished_at: '2026-11-27T03:01:00Z',
          dataset: { id: 'bench', name: 'bench' },
          counts: { total: 4, passed: 4, failed: 0, errored: 0, infra_excluded: 0 },
          metrics: [{ name: 'accuracy', producer: 'EVALUATOR_MODEL', direction: 'higher', threshold: 0.8, mean: 1.0, pass_rate: 1.0 }],
        },
      ],
      notes: [],
    },
  ],
  errors: [],
} as unknown as EvalRunSummaryDoc;

const LOCAL_SERIES: TraceSeriesDoc = {
  schema: 'trace-series/v1',
  agent: 'pirate-r2',
  env: 'local',
  source: 'local',
  since: '2026-11-13T00:00:00Z',
  until: '2026-11-27T00:00:00Z',
  bucket_seconds: 86400,
  tokens: true,
  complete: true,
  buckets: [
    {
      start: new Date(Date.now() - 3_600_000).toISOString(),
      turns: 20,
      errors: 0,
      p50_ms: 15000,
      p95_ms: 43369,
      input_tokens: 1000,
      output_tokens: 500,
      latency_histogram: { bounds_ms: [10000, 40960, 57926], counts: [0, 18, 2, 0] },
    },
  ],
};

afterEach(() => {
  cleanup();
  testHubClient = undefined;
  clearAgentsListCache();
});

describe('separate lifecycle query & single-read mixed-fleet latency', () => {
  it('shows a neutral pending stage while ?lifecycle=1 is in flight (never flashing Ship) and reads mixed-fleet local latency from /fleet/metrics without getTraceSeries', async () => {
    let resolveLifecycle: (() => void) | null = null;
    const lifecycleGate = new Promise<void>((r) => {
      resolveLifecycle = r;
    });
    const listAgents = vi.fn(async (options?: ListAgentsOptions) => {
      if (options?.lifecycle) {
        await lifecycleGate;
        return {
          schema: 'agents-list/v1' as const,
          rows: [
            {
              ...LOCAL_ROW,
              lifecycle: {
                stage: 'Evaluate' as const,
                gates: [{ stage: 'Build' as const, passed: true }, { stage: 'Evaluate' as const, passed: true }],
                blockers: [],
                next_action: { label: 'Deploy', route: 'deployments' },
                loop: { closes: { done: false }, lap: 0 },
              },
            },
          ],
          notes: [],
        };
      }
      return { schema: 'agents-list/v1' as const, rows: [LOCAL_ROW], notes: [] };
    });
    const mixedFleetDoc: FleetMetricsDoc = {
      schema: 'fleet-metrics/v1',
      range: '7d',
      start: '2026-11-20T00:00:00Z',
      end: '2026-11-27T00:00:00Z',
      metrics: [
        {
          id: 'turn_latency_p95',
          label: 'p95 latency',
          unit: 'ms',
          kind: 'percentile',
          value: 1200,
          basis: { kind: 'measured', source: 'cloud_trace', label: 'Turns · Cloud Trace' },
          coverage: { measured: 1, in_scope: 1 },
        },
      ],
      agents: [
        {
          agent: 'billing-bot',
          env: 'prod',
          target: 'cloud_run',
          values: {
            turn_latency_p95: {
              value: 1200,
              basis: { kind: 'measured', source: 'cloud_trace', label: 'Turns · Cloud Trace' },
            },
          },
        },
        {
          agent: 'pirate-r2',
          env: 'local',
          target: 'local',
          values: {
            turn_latency_p95: {
              value: 43369,
              basis: { kind: 'measured', source: 'local', label: 'Turns · Local sessions' },
            },
          },
        },
      ],
      notes: [],
    };
    const getFleetMetrics = vi.fn(async () => mixedFleetDoc);
    const getTraceSeries = vi.fn(async () => LOCAL_SERIES);
    const summarizeEvalRuns = vi.fn(async () => PASSING_SUMMARY);

    const hub = createFakeHubClient({
      transport: 'http',
      listAgents,
      getFleetMetrics,
      getTraceSeries,
      summarizeEvalRuns,
    });
    testHubClient = hub;

    const byAgent = groupRowsByAgent([DEPLOYED_ROW, LOCAL_ROW]);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <ThemeProvider>
        <PlatformQueryProvider client={testHubClient} queryClient={qc}>
          <UiStateProvider>
            <MemoryRouter initialEntries={['/']}>
              <FleetMetricsScopeProvider query={{ range: '7d' }}>
                <AllAgentsTable id="acc-test-stage-lat" byAgent={byAgent} onOpen={() => {}} />
              </FleetMetricsScopeProvider>
            </MemoryRouter>
          </UiStateProvider>
        </PlatformQueryProvider>
      </ThemeProvider>,
    );

    // 1. In a mixed fleet, both deployed and local latency come from one /fleet/metrics read (zero getTraceSeries calls).
    await waitFor(() => expect(screen.getByText('43.4 s')).toBeInTheDocument());
    expect(screen.getByText('1.2 s')).toBeInTheDocument();
    expect(getFleetMetrics).toHaveBeenCalled();
    expect(getTraceSeries).not.toHaveBeenCalled();

    // 2. Even though passing evals arrived (which fallback would guess as "Ship"), the Stage cell stays neutral pending
    //    while ?lifecycle=1 is in flight.
    await waitFor(() => expect(summarizeEvalRuns).toHaveBeenCalled());
    expect(document.querySelector('[data-lifecycle-mini="pending"]')).toBeTruthy();
    expect(screen.queryByText('Ship')).toBeNull();

    // 3. When ?lifecycle=1 resolves, pirate-r2's Stage cell switches straight to Evaluate.
    resolveLifecycle!();
    await waitFor(() => {
      const stages = [...document.querySelectorAll('[data-lifecycle-mini-stage]')].map((el) => el.textContent?.trim());
      expect(stages).toContain('Evaluate');
    });
    expect(screen.queryByText('Ship')).toBeNull();
  });

  it('reuses /fleet/metrics local turn_latency_p95 in a local-only workspace without duplicate getTraceSeries reads', async () => {
    const localFleetDoc: FleetMetricsDoc = {
      schema: 'fleet-metrics/v1',
      range: '7d',
      start: '2026-11-20T00:00:00Z',
      end: '2026-11-27T00:00:00Z',
      metrics: [
        {
          id: 'turn_latency_p95',
          label: 'p95 latency',
          unit: 'ms',
          kind: 'percentile',
          value: 54108.6,
          basis: { kind: 'measured', source: 'local', label: 'Turns · Local sessions' },
          coverage: { measured: 1, in_scope: 1 },
        },
      ],
      agents: [
        {
          agent: 'pirate-r2',
          env: 'local',
          target: 'local',
          values: {
            turn_latency_p95: {
              value: 54108.6,
              basis: { kind: 'measured', source: 'local', label: 'Turns · Local sessions' },
            },
          },
        },
      ],
      notes: [],
    };
    const getFleetMetrics = vi.fn(async () => localFleetDoc);
    const getTraceSeries = vi.fn(async () => LOCAL_SERIES);
    const hub = createFakeHubClient({
      transport: 'http',
      listAgents: async () => ({ schema: 'agents-list/v1', rows: [LOCAL_ROW], notes: [] }),
      getFleetMetrics,
      getTraceSeries,
      summarizeEvalRuns: async () => PASSING_SUMMARY,
    });
    testHubClient = hub;

    const byAgent = groupRowsByAgent([LOCAL_ROW]);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <ThemeProvider>
        <PlatformQueryProvider client={testHubClient} queryClient={qc}>
          <UiStateProvider>
            <MemoryRouter initialEntries={['/']}>
              <FleetMetricsScopeProvider query={{ range: '7d' }}>
                <AllAgentsTable id="acc-test-local-reuse" byAgent={byAgent} onOpen={() => {}} />
              </FleetMetricsScopeProvider>
            </MemoryRouter>
          </UiStateProvider>
        </PlatformQueryProvider>
      </ThemeProvider>,
    );

    await waitFor(() => expect(screen.getByText('54.1 s')).toBeInTheDocument());
    expect(getFleetMetrics).toHaveBeenCalled();
    expect(getTraceSeries).not.toHaveBeenCalled();
  });

  it('does not retry a failing ?lifecycle=1 fetch in an endless loop', async () => {
    let lifecycleCalls = 0;
    const listAgents = vi.fn(async (options?: ListAgentsOptions) => {
      if (options?.lifecycle) {
        lifecycleCalls += 1;
        throw new Error('lifecycle temporarily unavailable');
      }
      return { schema: 'agents-list/v1' as const, rows: [LOCAL_ROW], notes: [] };
    });
    const hub = createFakeHubClient({
      transport: 'http',
      listAgents,
      getFleetMetrics: async () => ({
        schema: 'fleet-metrics/v1',
        range: '7d',
        start: '2026-11-20T00:00:00Z',
        end: '2026-11-27T00:00:00Z',
        metrics: [],
        agents: [],
        notes: [],
      }),
      getTraceSeries: async () => LOCAL_SERIES,
      summarizeEvalRuns: async () => PASSING_SUMMARY,
    });
    testHubClient = hub;

    // Seed the main list so main.dataUpdatedAt > 0 before lifecycle fails.
    const { readAgentsList } = await import('../../../../hub/index.ts');
    await readAgentsList(hub);

    const byAgent = groupRowsByAgent([LOCAL_ROW]);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <ThemeProvider>
        <PlatformQueryProvider client={testHubClient} queryClient={qc}>
          <UiStateProvider>
            <MemoryRouter initialEntries={['/']}>
              <FleetMetricsScopeProvider query={{ range: '7d' }}>
                <AllAgentsTable id="acc-test-lc-fail" byAgent={byAgent} onOpen={() => {}} />
              </FleetMetricsScopeProvider>
            </MemoryRouter>
          </UiStateProvider>
        </PlatformQueryProvider>
      </ThemeProvider>,
    );

    await waitFor(() => expect(lifecycleCalls).toBe(1));
    // Wait several ticks to confirm no re-invalidation loop occurs after the failed fetch.
    await new Promise((r) => setTimeout(r, 150));
    expect(lifecycleCalls).toBe(1);
  });

  it('does not loop when ?lifecycle=1 succeeds once, then fails after a main agents list refresh', async () => {
    let lifecycleCalls = 0;
    const listAgents = vi.fn(async (options?: ListAgentsOptions) => {
      if (options?.lifecycle) {
        lifecycleCalls += 1;
        if (lifecycleCalls === 1) {
          return {
            schema: 'agents-list/v1' as const,
            rows: [
              {
                ...LOCAL_ROW,
                lifecycle: {
                  stage: 'Evaluate' as const,
                  gates: [],
                  blockers: [],
                  next_action: { label: 'Deploy the agent', route: 'deployments' },
                  loop: { closes: { done: false }, lap: 0 },
                },
              },
            ],
            notes: [],
          };
        }
        throw new Error('lifecycle failed after refresh');
      }
      return { schema: 'agents-list/v1' as const, rows: [LOCAL_ROW], notes: [] };
    });
    const hub = createFakeHubClient({
      transport: 'http',
      listAgents,
      getFleetMetrics: async () => ({
        schema: 'fleet-metrics/v1',
        range: '7d',
        start: '2026-11-20T00:00:00Z',
        end: '2026-11-27T00:00:00Z',
        metrics: [],
        agents: [],
        notes: [],
      }),
      getTraceSeries: async () => LOCAL_SERIES,
      summarizeEvalRuns: async () => PASSING_SUMMARY,
    });
    testHubClient = hub;

    const { agentsListQuery } = await import('../../../../hub/index.ts');
    const byAgent = groupRowsByAgent([LOCAL_ROW]);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    // Seed main list query on the provider's query client so initial lifecycle succeeds cleanly.
    await qc.fetchQuery({ ...agentsListQuery(hub), staleTime: 0 });

    render(
      <ThemeProvider>
        <PlatformQueryProvider client={testHubClient} queryClient={qc}>
          <UiStateProvider>
            <MemoryRouter initialEntries={['/']}>
              <FleetMetricsScopeProvider query={{ range: '7d' }}>
                <AllAgentsTable id="acc-test-lc-succ-fail" byAgent={byAgent} onOpen={() => {}} />
              </FleetMetricsScopeProvider>
            </MemoryRouter>
          </UiStateProvider>
        </PlatformQueryProvider>
      </ThemeProvider>,
    );

    // 1. First ?lifecycle=1 succeeds (dataUpdatedAt > 0, renders Evaluate).
    await waitFor(() => expect(lifecycleCalls).toBe(1));
    await waitFor(() => expect(screen.getByText('Evaluate')).toBeInTheDocument());

    // 2. Refresh main agents list (advancing main.dataUpdatedAt > lifecycle.dataUpdatedAt).
    await new Promise((r) => setTimeout(r, 20));
    await qc.fetchQuery({ ...agentsListQuery(hub), staleTime: 0 });

    // 3. Exactly ONE lifecycle refetch fires and fails; no further retries happen.
    await waitFor(() => expect(lifecycleCalls).toBe(2));
    await new Promise((r) => setTimeout(r, 150));
    expect(lifecycleCalls).toBe(2);
  });
});
