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

// Monitoring in ux-v2: one 12px gap for the
// column and paired charts that share a height, the hovered dot's halo on the card, the
// standing error-rate strip with Mark done (shared with Home's Needs attention), the All agents table at scale, and
// sample agents that never crash the page.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { ACC_MONITORING_OPEN_LOGS, ADK_MONITORING_UNMEASURED_TITLE, ADK_PAGE_LOADING } from '../../../copy.ts';
import { withHubOverrides, type AgentRow, type HubClient, type HubSession, type TraceSeriesDoc } from '../../../hub/index.ts';
import { createFakeHubClient } from '../../../hub/testing/createFakeHubClient.ts';
import { createFakeFleetHubClient } from '../../../hub/testing/createFakeHubClient.ts';
import { PlatformQueryProvider } from '../../../platform/query/index.ts';
import { getMetrics } from '../../../platform/core/hubMappers.ts';
import type { MetricsResponse } from '../../../platform/core/adkTypes.ts';
import { metricsResponseToDoc } from '../../../platform/shared/__tests__/operateFixture.tsx';
import { resetAccModeForTests, setAccMode } from '../../../platform/shared/mode.ts';
import { setSessionReadOnly } from '../../../platform/shared/readOnlyStore.ts';
import { resetAccSpotPending } from '../../../ui/shared/Spot.tsx';
import { resetAttentionDone } from '../../../platform/fleet/attentionDone.ts';
import { MonitoringView } from '../MonitoringView.tsx';
import { MetricChartCard, formatMetricTick } from '../MetricChartCard.tsx';
import { PICK_PAGE_SIZE } from '../../navigation/AgentPickPage.tsx';
import { agentGroupsOf, groupRowsByAgent } from '../../../platform/fleet/allAgentsModel.ts';
import { vizTicks } from '../../../ui/shared/dataviz/viz.ts';
import { errorItemId, latencyItemId, medianOf, monitoringRequired } from '../../../platform/fleet/monitoringRequired.ts';
import { renderAt, resetBackend, stubBackend } from '../../fleet/__tests__/fleetFixture.tsx';
import { ACC_GROUP_GAP } from '../../../ui/shared/calm/statusGroup.ts';
// A spot's words are never drawn: they are its description while the fill shows.
const spotDesc = (el: Element) => (el.getAttribute('aria-describedby') ?? '').split(' ').map((id) => document.getElementById(id)?.textContent ?? '').join(' ');

const byId = (id: string) => document.getElementById(id);
const NOW = Date.UTC(2026, 10, 8, 12);

/** The element's gap utilities: exactly `gap-3`, and no other `gap-`, `gap-x-` or `gap-y-` class. */
const expectOneGap = (el: Element | null | undefined) => {
  expect(el).toBeTruthy();
  const classes = el!.className.split(/\s+/);
  expect(classes).toContain('gap-3');
  expect(classes.filter((c) => /^gap-/.test(c) && c !== 'gap-3')).toEqual([]);
};

const Where: React.FC = () => {
  const location = useLocation();
  return <output data-testid="where">{location.pathname + location.search}</output>;
};

function renderMonitoring(path: string, client: HubClient) {
  return render(
    <ThemeProvider>
      <PlatformQueryProvider client={client} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[path]}>
          <MonitoringView />
          <Where />
        </MemoryRouter>
      </PlatformQueryProvider>
    </ThemeProvider>,
  );
}

const session = { schema: 'hub-session/v1', host: 'local', signed_in: true, credential_source: 'adc_user', email: 'me@example.com', catalog_projects: ['p'], capabilities: { cloud_writes: true } } as unknown as HubSession;

describe('Monitoring layout (A19, A20)', () => {
  beforeEach(() => stubBackend());
  afterEach(() => {
    cleanup();
    resetBackend();
    resetAttentionDone();
    vi.unstubAllGlobals();
  });

  it('promotes KPIs into TileGroup above connected SubTab boards where cards reorder and stretch', async () => {
    renderAt('/agents/inventory_agent/monitoring', <MonitoringView />);
    await waitFor(() => expect(byId('adk-monitoring-summary-requests')).toBeTruthy());
    await waitFor(() => expect(byId('adk-monitoring-chart-error-rate')).toBeTruthy());
    // Summary KPIs live in a calm TileGroup strip above the charts.
    const kpis = byId('adk-monitoring-kpis')!;
    expect(kpis.getAttribute('data-sdk-pattern')).toBe('tile-group');
    expect(byId('adk-monitoring-summary-requests')!.closest('[data-sdk-pattern="tile-group"]')).toBe(kpis);
    // Charts live in a connected 4px grid board where every chart card reorders and stretches.
    const chart = byId('adk-monitoring-chart-error-rate')!;
    const board = chart.closest('[data-acc-columns]')!;
    expectOneGap(board.closest('section'));
    expect(board.className.split(/\s+/)).toContain(ACC_GROUP_GAP);
    expect(byId('adk-monitoring-chart-requests')!.closest('[data-acc-columns]')).toBe(board);
    const slots = [...board.querySelectorAll(':scope > [data-acc-col]')];
    expect(slots.length).toBe(3);
    expect(slots.filter((el) => !el.querySelector('[data-acc-col-grip]')).map((el) => el.getAttribute('data-acc-col'))).toEqual([]);
    expect(chart.className).toMatch(/\brounded-(?:ss|se|es|ee)-small\b/);
    // The cards of a row share its height: the card fills its stretched item.
    expect(chart.className).toMatch(/\bflex-1\b/);
  });

  it('auto-selects Runtime tab for ?spot=monitoring:error-rate when both layers exist, and sizes resource cards 3-up vs 2-up', async () => {
    const times = ['2026-04-06T00:00:00Z', '2026-04-06T01:00:00Z'];
    const metricsWithResources = (includeInstances: boolean): MetricsResponse => ({
      start: '2026-04-05T23:00:00Z',
      end: '2026-04-06T01:00:00Z',
      bucketSeconds: 3600,
      summaries: [
        { id: 'requests', label: 'Requests', value: 10, unit: 'requests' },
        { id: 'errors', label: 'Server errors', value: 0, unit: 'errors' },
        { id: 'latency', label: 'p95 latency', value: 240, unit: 'ms' },
      ],
      charts: [
        {
          id: 'requests',
          title: 'Requests',
          unit: 'requests',
          kind: 'bars',
          series: [{ name: '2xx', color: 'success', points: [4, 6].map((value, i) => ({ time: times[i], value })) }],
        },
        {
          id: 'error-rate',
          title: 'Error rate',
          unit: 'ratio',
          kind: 'lines',
          series: [{ name: '5xx', color: 'error', points: [0, 0].map((value, i) => ({ time: times[i], value })) }],
        },
        {
          id: 'latency',
          title: 'Request latency',
          unit: 'ms',
          kind: 'lines',
          series: [{ name: 'p95', color: 'primary', points: [200, 240].map((value, i) => ({ time: times[i], value })) }],
        },
        {
          id: 'cpu',
          title: 'CPU',
          unit: '%',
          kind: 'lines',
          series: [{ name: 'cpu', color: 'primary', points: [10, 12].map((value, i) => ({ time: times[i], value })) }],
        },
        {
          id: 'memory',
          title: 'Memory',
          unit: '%',
          kind: 'lines',
          series: [{ name: 'memory', color: 'primary', points: [22, 24].map((value, i) => ({ time: times[i], value })) }],
        },
        ...(includeInstances
          ? [
              {
                id: 'instances',
                title: 'Instances',
                unit: 'instances',
                kind: 'lines' as const,
                series: [{ name: 'active', color: 'primary' as const, points: [1, 1].map((value, i) => ({ time: times[i], value })) }],
              },
            ]
          : []),
      ],
    });
    const dualClient = withHubOverrides(stubBackend(), {
      getTraceSeries: async (agent) =>
        ({
          schema: 'trace-series/v1',
          agent,
          env: 'run',
          source: 'cloud_trace',
          since: '2026-04-06T00:00:00Z',
          until: '2026-04-06T02:00:00Z',
          bucket_seconds: 3600,
          tokens: true,
          complete: true,
          buckets: [
            { start: '2026-04-06T00:00:00Z', turns: 4, errors: 0, p50_ms: 120, p95_ms: 240, input_tokens: 800, output_tokens: 200 },
            { start: '2026-04-06T01:00:00Z', turns: 6, errors: 1, p50_ms: 150, p95_ms: 310, input_tokens: 1200, output_tokens: 300 },
          ],
          notes: [],
        }) satisfies TraceSeriesDoc,
      getAgentMetrics: async (app, opts) => metricsResponseToDoc(metricsWithResources(true), app, opts?.range ?? '1d'),
    });
    renderMonitoring('/agents/inventory_agent/monitoring?spot=monitoring:error-rate', dualClient);
    await waitFor(() => expect(byId('adk-monitoring-layers-tab-agent')).toBeTruthy());
    await waitFor(() => expect(byId('adk-monitoring-chart-error-rate')).toBeTruthy());
    expect(byId('adk-monitoring-layers-tab-runtime')!.getAttribute('aria-selected')).toBe('true');
    // With CPU, Memory, and Instances all present, resource cards sit 3-up.
    expect(byId('adk-monitoring-chart-cpu')!.closest('[data-board-width]')!.getAttribute('data-board-width')).toBe('third');
    expect(byId('adk-monitoring-chart-memory')!.closest('[data-board-width]')!.getAttribute('data-board-width')).toBe('third');
    expect(byId('adk-monitoring-chart-instances')!.closest('[data-board-width]')!.getAttribute('data-board-width')).toBe('third');
    // Switching to the Agent tab shows trace charts.
    fireEvent.click(byId('adk-monitoring-layers-tab-agent')!);
    await waitFor(() => expect(byId('adk-monitoring-turns-chart-turns')).toBeTruthy());

    cleanup();
    const noInstancesClient = withHubOverrides(stubBackend(), {
      getAgentMetrics: async (app, opts) => metricsResponseToDoc(metricsWithResources(false), app, opts?.range ?? '1d'),
    });
    renderMonitoring('/agents/inventory_agent/monitoring', noInstancesClient);
    await waitFor(() => expect(byId('adk-monitoring-chart-cpu')).toBeTruthy());
    // Without Instances, CPU and Memory sit 2-up.
    expect(byId('adk-monitoring-chart-cpu')!.closest('[data-board-width]')!.getAttribute('data-board-width')).toBe('half');
    expect(byId('adk-monitoring-chart-memory')!.closest('[data-board-width]')!.getAttribute('data-board-width')).toBe('half');
  });

  it('names one owner for the gap, never the old 20px column, and knocks the hovered dot out to the card', () => {
    const src = readFileSync(join(__dirname, '..', 'MonitoringView.tsx'), 'utf8');
    expect(src).not.toMatch(/\bgap-5\b/);
    expect((src.match(/, MONITORING_GAP\)/g) ?? []).length).toBeGreaterThanOrEqual(1);
    const chart = readFileSync(join(__dirname, '..', 'MetricChartCard.tsx'), 'utf8');
    const canvas = readFileSync(join(__dirname, '..', 'live', 'chartCanvas.ts'), 'utf8');
    expect(chart).toContain('ctx.strokeStyle = resolvedInks.surface');
    expect(canvas).toContain('surface: ACC_CARD_FILL');
    expect(chart).not.toContain('surface-dim');
  });
});

describe('Monitoring spots (`[spot in highlight]`) and required actions (A21)', () => {
  beforeEach(() => {
    resetAccSpotPending();
    stubBackend();
  });
  afterEach(() => {
    cleanup();
    resetAccSpotPending();
    resetBackend();
    resetAttentionDone();
  });

  it('shows no fill at rest and highlights error-rate, the fill alone and its words as the description, when ?spot=monitoring:error-rate lands', async () => {
    renderAt('/agents/inventory_agent/monitoring', <MonitoringView />);
    await waitFor(() => expect(byId('adk-monitoring-chart-error-rate')).toBeTruthy());
    expect(document.querySelector('[data-acc-spot-landed]')).toBeNull();

    cleanup();
    resetAccSpotPending();
    renderAt('/agents/inventory_agent/monitoring?spot=monitoring:error-rate', <MonitoringView />);
    await waitFor(() => expect(document.querySelector('[data-acc-spot="monitoring:error-rate"][data-acc-spot-landed]')).toBeTruthy());
    const landed = document.querySelector('[data-acc-spot="monitoring:error-rate"]')!;
    expect(spotDesc(landed)).toMatch(/Error rate/i);
    expect(document.querySelector('[data-acc-spot-callout]')).toBeNull();
  });

  it('lands on the latency chart when ?spot=monitoring:latency arrives', async () => {
    stubBackend(undefined, {
      getAgentMetrics: async (agent, opts) => ({
        schema: 'deployment-metrics/v1',
        agent,
        range: (opts?.range ?? '1d') as '1d',
        start: '2026-11-08T10:00:00Z',
        end: '2026-11-08T12:00:00Z',
        bucket_seconds: 900,
        summaries: [{ id: 'latency', label: 'p95 latency', value: 3000, unit: 'ms' }],
        charts: [
          {
            id: 'latency',
            title: 'Latency',
            unit: 'ms',
            kind: 'lines',
            series: [{ name: 'p95', color: 'primary', points: [{ time: new Date(NOW).toISOString(), value: 3000 }] }],
          },
        ],
      }),
    });
    renderAt('/agents/inventory_agent/monitoring?spot=monitoring:latency', <MonitoringView />);
    await waitFor(() => expect(document.querySelector('[data-acc-spot="monitoring:latency"][data-acc-spot-landed]')).toBeTruthy());
    expect(spotDesc(document.querySelector('[data-acc-spot="monitoring:latency"]')!)).toMatch(/Slow turns: p95/i);
  });

  it('builds the items from the charts, keyed as Home keys them', () => {
    expect(monitoringRequired('a', {})).toEqual([]);
    expect(monitoringRequired('a', { errorNow: 0.08, alert: 0.05 }).map((i) => i.id)).toEqual([errorItemId('a')]);
    expect(errorItemId('a')).toBe('a:error-alert');
    expect(monitoringRequired('a', { p95Now: 5000, p95Typical: 2000 }).map((i) => i.id)).toEqual([latencyItemId('a')]);
    expect(monitoringRequired('a', { p95Now: 3000, p95Typical: 2000 })).toEqual([]);
    expect(medianOf([3, null, 1, 2])).toBe(2);
  });
});

describe('Monitoring, All agents (A30)', () => {
  afterEach(() => {
    cleanup();
    resetAccModeForTests();
  });

  it('lists every listed sample agent at scale, 50 at a time, reading hub fleet-metrics without per-agent getTraceSeries fan-out, and row click opens ?app=', async () => {
    const client = createFakeFleetHubClient({ scenario: 'growing', now: NOW, overrides: { transport: 'http', getSession: async () => session } });
    const traceReads: string[] = [];
    const baseTrace = client.getTraceSeries.bind(client);
    client.getTraceSeries = (agent, query, signal) => {
      traceReads.push(agent);
      return baseTrace(agent, query, signal);
    };
    let fleetMetricReads = 0;
    const baseFleet = client.getFleetMetrics.bind(client);
    client.getFleetMetrics = (query, signal) => {
      fleetMetricReads += 1;
      return baseFleet(query, signal);
    };
    const listedTotal = agentGroupsOf(groupRowsByAgent((await client.listAgents()).rows)).filter((a) => a.status !== 'unlisted').length;
    expect(listedTotal).toBeGreaterThan(PICK_PAGE_SIZE);
    renderMonitoring('/monitoring', client);
    await waitFor(() => expect(byId('adk-monitoring-pick-table')).toBeTruthy());
    const rows = () => [...document.querySelectorAll<HTMLElement>('#adk-monitoring-pick-table tbody tr')];
    expect(rows()).toHaveLength(PICK_PAGE_SIZE);
    // A table card holds the table alone: no count line above it.
    expect(byId('adk-monitoring-pick-count')).toBeNull();
    await waitFor(() => expect(fleetMetricReads).toBeGreaterThan(0));
    // A figure lands in a healthy row (Serving and Local only are both Healthy now).
    await waitFor(() => {
      const cells = [...document.querySelectorAll('#adk-monitoring-pick-table tr[data-status="healthy"] [data-col="requests"]')];
      return expect(cells.some((cell) => !cell.querySelector('[data-pick-pending]') && cell.textContent !== '')).toBe(true);
    });
    expect(traceReads).toEqual([]);
    fireEvent.click(byId('adk-monitoring-pick-more')!);
    await waitFor(() => expect(rows()).toHaveLength(Math.min(listedTotal, 2 * PICK_PAGE_SIZE)));
    const first = rows()[0]!;
    const firstAgent = first.dataset.agent!;
    fireEvent.click(first);
    expect(screen.getByTestId('where').textContent).toContain(
      `/agents/${encodeURIComponent(firstAgent)}/monitoring`,
    );
  });

  it('reads series only for rows the hub can trace, never an extension row or a task run', async () => {
    const r = (agent: string, over: Partial<AgentRow> = {}): AgentRow => ({ agent, env: 'dev', target: 'cloud_run', where: 'w', state: 'serving', state_kind: 'serving', you_can: [], stage: 'Prod', ...over });
    const sub = (agent: string) => r(agent, { target: 'substrate', extension: 'substrate', kind: 'actor', state: 'asleep', state_kind: 'inactive' });
    const reads: string[] = [];
    const client = createFakeHubClient({
      transport: 'http',
      getSession: async () => session,
      listAgents: async () => ({ schema: 'agents-list/v1', rows: [r('core-a'), sub('ivy'), sub('task-d9736ec5'), r('core-b', { target: 'agent_runtime' })] }),
      getTraceSeries: async (agent: string) => {
        reads.push(agent);
        return { schema: 'trace-series/v1', agent, env: 'dev', buckets: [] } as never;
      },
    });
    renderMonitoring('/monitoring', client);
    await waitFor(() => expect(document.querySelectorAll('#adk-monitoring-pick-table tbody tr')).toHaveLength(4));
    await waitFor(() => expect(reads).toHaveLength(2));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(reads.sort()).toEqual(['core-a', 'core-b']);
  });

  it('shows the get-started state with the deploy command in Builder, and renders cleanly with no write actions in Manager read-only mode', async () => {
    renderMonitoring('/monitoring', createFakeHubClient({ transport: 'http', listAgents: async () => ({ schema: 'agents-list/v1', rows: [], notes: [] }), getSession: async () => session }));
    await waitFor(() => expect(byId('adk-monitoring-pick-empty')).toBeTruthy());
    expect(byId('adk-monitoring-pick-empty-command')!.textContent).toContain('agents-cli deploy');

    cleanup();
    setAccMode('manager');
    setSessionReadOnly(true);
    renderMonitoring('/monitoring', createFakeHubClient({ transport: 'http', listAgents: async () => ({ schema: 'agents-list/v1', rows: [], notes: [] }), getSession: async () => session }));
    await waitFor(() => expect(byId('adk-monitoring-pick-empty')).toBeTruthy());
    expect(byId('adk-monitoring-pick-empty-command')).toBeNull();
    expect(document.body.textContent).not.toContain('agents-cli deploy');

    cleanup();
    const deployedRows: AgentRow[] = [
      { agent: 'billing', env: 'prod', target: 'cloud_run', where: 'p / us-central1', state: 'serving', state_kind: 'serving', you_can: ['view'], stage: 'Prod' },
    ];
    renderMonitoring(
      '/monitoring',
      createFakeHubClient({ transport: 'http', listAgents: async () => ({ schema: 'agents-list/v1', rows: deployedRows, notes: [] }), getSession: async () => session }),
    );
    await waitFor(() => expect(byId('adk-monitoring-pick-table')).toBeTruthy());
    expect(document.querySelector('[data-adk-get-started]')).toBeNull();
    expect(document.body.textContent).not.toContain('agents-cli deploy');
    const row = document.querySelector<HTMLElement>('#adk-monitoring-pick-table tbody tr')!;
    fireEvent.click(row);
    expect(screen.getByTestId('where').textContent).toContain('/agents/billing/monitoring');
  });

  for (const scenario of ['growing', 'global'] as const)
    it(`opens a sample agent's Monitoring at ${scenario} without a crash`, async () => {
      const client = createFakeFleetHubClient({ scenario, now: NOW, overrides: { getSession: async () => session } });
      const agent = client.fleet.agents.find((a) => a.envs.some((e) => e.state === 'serving'))!;
      renderMonitoring(`/agents/${agent.name}/monitoring`, client);
      // Its rows and series come from the scenario client; anything that needs a runtime is `sample_agent`, never a crash.
      await waitFor(() =>
        expect(
          byId('adk-monitoring-summary-requests') ??
            byId('adk-monitoring-turns-chart-turns') ??
            byId('adk-monitoring-unmeasured') ??
            byId('adk-monitoring-no-deployments'),
        ).toBeTruthy(),
      );
      // The turn read settles: its cards on the board, or its empty state.
      await waitFor(() =>
        expect(
          document.querySelector(
            '[data-acc-col^="turns:"], #adk-monitoring-turns-empty, #adk-monitoring-turns-not-deployed, #adk-monitoring-turns-not-read, #adk-monitoring-no-deployments',
          ),
        ).toBeTruthy(),
      );
      expect(document.querySelector('[role="alert"]')).toBeNull();
      expect(byId('adk-monitoring-all-table')).toBeNull();
    });

  it('maps HTTP deployment-metrics/v1 onto AdkMonitoringView scorecards, charts, console link, and extension isolation', async () => {
    const getAgentMetrics = vi.fn(async (agent: string) => ({
      schema: 'deployment-metrics/v1' as const,
      agent,
      env: 'prod',
      range: '1d' as const,
      start: '2026-11-16T12:00:00Z',
      end: '2026-11-17T12:00:00Z',
      bucket_seconds: 900,
      console_url: 'https://console.cloud.google.com/run/detail/us-central1/billing/metrics?project=p',
      summaries: [
        { id: 'requests', label: 'Requests', value: 1450, unit: 'requests' },
        { id: 'errors', label: 'Server errors', value: 87, unit: 'requests', rate: 0.06, previous_rate: 0.01, detail: '6.0% of requests, last 24 hours' },
        { id: 'latency', label: 'p95 latency', value: 1820, unit: 'ms', detail: 'median of buckets, last 24 hours' },
      ],
      charts: [
        {
          id: 'requests',
          title: 'Requests',
          unit: 'requests',
          kind: 'bars' as const,
          series: [
            { name: '2xx', color: 'success', points: [{ time: '2026-11-17T12:00:00Z', value: 1363 }] },
            { name: '4xx', color: 'warning', points: [{ time: '2026-11-17T12:00:00Z', value: 0 }] },
            { name: '5xx', color: 'error', points: [{ time: '2026-11-17T12:00:00Z', value: 87 }] },
          ],
        },
        {
          id: 'cpu',
          title: 'CPU',
          unit: '%',
          kind: 'lines' as const,
          series: [{ name: 'Used', color: 'primary', points: [{ time: '2026-11-17T12:00:00Z', value: null }] }],
          error: 'cpu series unavailable',
        },
      ],
    }));

    const client = createFakeHubClient({
      transport: 'http',
      getSession: async () => session,
      listAgents: async () => ({
        schema: 'agents-list/v1',
        rows: [
          { agent: 'billing', env: 'prod', target: 'cloud_run', where: 'p / us-central1', state: 'serving', state_kind: 'serving', you_can: ['view'], stage: 'Prod' },
          { agent: 'elia', env: 'dev', target: 'substrate', extension: 'substrate', fleet: 'p/z/c/n', where: 'p / z', state: 'serving', state_kind: 'serving', you_can: ['view'], stage: 'Dev' },
        ],
      }),
      getAgentMetrics,
    });

    const widthSpy = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(640);
    try {
      renderMonitoring('/agents/billing/monitoring', client);
      await waitFor(() => expect(byId('adk-monitoring-summary-requests')?.textContent).toContain('1,450'));
      expect(byId('adk-monitoring-summary-requests')?.className).not.toContain('min-h-[180px]');
      expect(byId('adk-monitoring-summary-errors')?.textContent).toContain('87');
      expect(byId('adk-monitoring-chart-requests')).toBeTruthy();
      expect(byId('adk-monitoring-chart-cpu')?.textContent).toContain('cpu series unavailable');
      expect(byId('adk-monitoring-console')).toBeTruthy();
    } finally {
      widthSpy.mockRestore();
    }

    const mapped = await getMetrics(client, 'billing', 'billing-prod', '1d');
    expect(mapped.consoleUrl).toBe('https://console.cloud.google.com/run/detail/us-central1/billing/metrics?project=p');
    expect(mapped.summaries.find((s) => s.id === 'errors')?.previousRate).toBe(0.01);
    expect(mapped.charts.find((c) => c.id === 'cpu')?.error).toBe('cpu series unavailable');

    // Extension rows pass target and fleet so route 9b isolates without calling core catalog.
    await getMetrics(client, 'elia', 'elia-dev', '7d');
    expect(getAgentMetrics).toHaveBeenCalledWith('elia', { env: 'dev', target: 'substrate', fleet: 'p/z/c/n', range: '7d' });
  });
});

describe('Monitoring on turns alone (the hub serves no production metrics)', () => {
  beforeEach(() => resetAccSpotPending());
  afterEach(() => {
    cleanup();
    resetAccSpotPending();
  });

  it('lets the turn charts carry the page: no empty state under them, the error-rate spot on Errors with the hub’s reason', async () => {
    // The fleet's clock is the page's (no pinned `now`): Monitoring reads the day back from the real now.
    const client = withHubOverrides(
      createFakeFleetHubClient({ scenario: 'small', overrides: { getSession: async () => session } }),
      {
        getAgentMetrics: async (agent) => ({
          schema: 'deployment-metrics/v1',
          agent,
          range: '1d',
          start: new Date(Date.now() - 86_400_000).toISOString(),
          end: new Date().toISOString(),
          bucket_seconds: 900,
          summaries: [],
          charts: [],
        }),
      },
    );
    const flagged = (await client.listAgents()).rows.find((r) => r.agent === 'order_workflow' && r.attention)?.attention;
    const reason = typeof flagged === 'string' ? flagged : '';
    expect(reason).toMatch(/^Error rate [\d.]+% is over the 5% alert$/);
    renderMonitoring('/agents/order_workflow/monitoring?spot=monitoring:error-rate', client);
    await waitFor(() => expect(byId('adk-monitoring-turns-chart-errors')).toBeTruthy());
    const landed = await waitFor(() => {
      const el = document.querySelector<HTMLElement>('[data-acc-spot="monitoring:error-rate"][data-acc-spot-landed]');
      expect(el).toBeTruthy();
      return el!;
    });
    expect(landed.querySelector('#adk-monitoring-turns-chart-errors')).toBeTruthy();
    expect(spotDesc(landed)).toContain(reason);
    // The Errors takeaway states the same day's share the reason does.
    const share = reason.match(/[\d.]+%/)![0];
    expect(byId('adk-monitoring-turns-chart-errors')!.textContent).toContain(share);
    expect(byId('adk-monitoring-unmeasured')).toBeNull();
  });

  it('shows loading and never shows the unmeasured empty state while metrics or turn series are pending', async () => {
    const deployedRows: AgentRow[] = [
      { agent: 'billing', env: 'prod', target: 'cloud_run', where: 'p / us-central1', state: 'serving', state_kind: 'serving', you_can: ['view'], stage: 'Prod' },
    ];
    const metricsPendingClient = createFakeHubClient({
      transport: 'http',
      getSession: async () => session,
      listAgents: async () => ({ schema: 'agents-list/v1', rows: deployedRows, notes: [] }),
      getAgentMetrics: () => new Promise(() => {}),
      getTraceSeries: () => new Promise(() => {}),
    });
    renderMonitoring('/agents/billing/monitoring', metricsPendingClient);
    await waitFor(() =>
      expect(document.querySelector('[data-async-surface="adk-monitoring"][data-async-state="loading"]')).toBeTruthy(),
    );
    expect(screen.getAllByRole('status', { name: ADK_PAGE_LOADING }).length).toBeGreaterThan(0);
    expect(byId('adk-monitoring-unmeasured')).toBeNull();
    expect(screen.queryByText(ADK_MONITORING_UNMEASURED_TITLE)).toBeNull();

    cleanup();
    const turnsPendingClient = createFakeHubClient({
      transport: 'http',
      getSession: async () => session,
      listAgents: async () => ({ schema: 'agents-list/v1', rows: deployedRows, notes: [] }),
      getAgentMetrics: async () => ({
        schema: 'deployment-metrics/v1',
        agent: 'billing',
        range: '1d',
        start: new Date(Date.now() - 86_400_000).toISOString(),
        end: new Date().toISOString(),
        bucket_seconds: 900,
        summaries: [],
        charts: [],
      }),
      getTraceSeries: () => new Promise(() => {}),
    });
    renderMonitoring('/agents/billing/monitoring', turnsPendingClient);
    await waitFor(() =>
      expect(document.querySelector('[data-async-surface="adk-monitoring"][data-async-state="loading"]')).toBeTruthy(),
    );
    expect(byId('adk-monitoring-unmeasured')).toBeNull();
    expect(screen.queryByText(ADK_MONITORING_UNMEASURED_TITLE)).toBeNull();
  });

  it('does not overlay "No data in this range" on a 0% Error rate line chart and keeps USD y-axis ticks distinct', () => {
    const ticks = vizTicks(0.02);
    expect(ticks.map((v) => formatMetricTick(v, 'usd', 0.02, ticks))).toEqual(['$0', '$0.005', '$0.01', '$0.015', '$0.02']);
    const ticksSmall = vizTicks(0.01);
    expect(ticksSmall.map((v) => formatMetricTick(v, 'usd', 0.01, ticksSmall))).toEqual(['$0', '$0.0025', '$0.005', '$0.0075', '$0.01']);

    // Measure plot width in jsdom (`useVizWidth` reads `clientWidth`) so the `width > 0` overlay & labels branch renders.
    const origClientWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 400 });
    try {
      render(
        <ThemeProvider>
          <MetricChartCard
            id="test-err-zero"
            range="1d"
            takeaway="Peak 0% at 10:52 PM"
            chart={{
              id: 'error-rate',
              title: 'Error rate',
              unit: 'ratio',
              kind: 'lines',
              series: [
                {
                  name: 'Error rate',
                  color: 'error',
                  points: [
                    { time: '2026-11-27T21:00:00Z', value: undefined },
                    { time: '2026-11-27T22:00:00Z', value: 0 },
                  ],
                },
              ],
            }}
          />
        </ThemeProvider>,
      );
      expect(screen.queryByText('No data in this range')).toBeNull();
      expect(screen.getAllByText('0%').length).toBeGreaterThan(0);
    } finally {
      if (origClientWidth) Object.defineProperty(HTMLElement.prototype, 'clientWidth', origClientWidth);
      else delete (HTMLElement.prototype as { clientWidth?: number }).clientWidth;
    }
  });

  it('forwards AbortSignal on agent /metrics reads and aborts in-flight requests on unmount', async () => {
    const deployedRows: AgentRow[] = [
      { agent: 'billing', env: 'dev', target: 'cloud_run', where: 'p / us-central1', state: 'serving', state_kind: 'serving', you_can: ['view'], stage: 'Dev' },
      { agent: 'other-agent', env: 'dev', target: 'cloud_run', where: 'p / us-central1', state: 'serving', state_kind: 'serving', you_can: ['view'], stage: 'Dev' },
    ];
    const signals: (AbortSignal | undefined)[] = [];
    const calledAgents: string[] = [];
    const client = createFakeHubClient({
      transport: 'http',
      getSession: async () => session,
      listAgents: async () => ({ schema: 'agents-list/v1', rows: deployedRows, notes: [] }),
      getAgentMetrics: (agent, _q, signal) => {
        calledAgents.push(agent);
        signals.push(signal);
        return new Promise(() => {});
      },
      getTraceSeries: () => new Promise(() => {}),
    });
    const view = renderMonitoring('/agents/billing/monitoring', client);
    await waitFor(() => expect(calledAgents).toEqual(['billing']));
    expect(signals[0]).toBeInstanceOf(AbortSignal);
    expect(signals[0]?.aborted).toBe(false);
    view.unmount();
    expect(signals[0]?.aborted).toBe(true);
  });

  it('draws the Alert threshold line and over-alert takeaway from open cloud-monitoring.alert signals in fixture and HTTP modes, and omits it when no signal exists', async () => {
    // Fixture mode: inventory_agent emits an open cloud-monitoring.alert signal with evidence.threshold 0.05.
    renderMonitoring('/agents/inventory_agent/monitoring', createFakeHubClient());
    await waitFor(() => expect(byId('adk-monitoring-chart-error-rate')).toBeTruthy());
    await waitFor(() => expect(byId('adk-monitoring-chart-error-rate')?.textContent).toMatch(/Over the 5% alert since/));

    // Fixture mode: docs_qa_bot stays under its 5% alert policy threshold.
    cleanup();
    renderMonitoring('/agents/docs_qa_bot/monitoring', createFakeHubClient());
    await waitFor(() => expect(byId('adk-monitoring-chart-error-rate')?.textContent).toMatch(/Under the 5% alert; peak/));

    // HTTP mode with an open cloud-monitoring.alert error-rate signal shows the threshold line and over-alert takeaway.
    cleanup();
    const deployedRows: AgentRow[] = [
      { agent: 'billing', env: 'prod', target: 'cloud_run', where: 'p / us-central1', state: 'serving', state_kind: 'serving', you_can: ['view'], stage: 'Prod' },
    ];
    const httpMetrics = {
      schema: 'deployment-metrics/v1' as const,
      agent: 'billing',
      env: 'prod',
      range: '1d' as const,
      start: '2026-11-01T10:00:00Z',
      end: '2026-11-01T10:45:00Z',
      bucket_seconds: 900,
      summaries: [
        { id: 'requests', label: 'Requests', value: 200, unit: 'requests' },
        { id: 'errors', label: 'Server errors', value: 30, unit: 'requests', rate: 0.15, previous_rate: 0.01 },
        { id: 'latency', label: 'p95 latency', value: 1200, unit: 'ms' },
      ],
      charts: [
        {
          id: 'requests',
          title: 'Requests',
          unit: 'requests',
          kind: 'bars' as const,
          series: [
            { name: '2xx', color: 'success', points: [{ time: '2026-11-01T10:00:00Z', value: 98 }, { time: '2026-11-01T10:15:00Z', value: 72 }] },
            { name: '4xx', color: 'warning', points: [{ time: '2026-11-01T10:00:00Z', value: 0 }, { time: '2026-11-01T10:15:00Z', value: 0 }] },
            { name: '5xx', color: 'error', points: [{ time: '2026-11-01T10:00:00Z', value: 2 }, { time: '2026-11-01T10:15:00Z', value: 28 }] },
          ],
        },
      ],
    };
    const httpWithAlert = createFakeHubClient({
      transport: 'http',
      getSession: async () => session,
      listAgents: async () => ({ schema: 'agents-list/v1', rows: deployedRows, notes: [] }),
      getAgentMetrics: async () => httpMetrics,
      listSignals: async () => ({
        schema: 'signals/v1',
        signals: [
          {
            id: 'cm-alert:billing:prod:error-rate',
            agent: 'billing',
            env: 'prod',
            category: 'reliability',
            kind: 'cloud-monitoring.alert',
            severity: 'high',
            title: 'Error rate 15.0% exceeds 5% alert',
            reason: '5xx responses elevated',
            evidence: { metric: 'error_rate', value: 0.15, threshold: 0.05 },
            links: { fix_route: '/agents/billing/monitoring' },
            source: 'cloud_monitoring',
            first_seen: '2026-11-01T10:15:00Z',
            last_seen: '2026-11-01T10:45:00Z',
            state: 'open',
            admitted_to_attention: true,
          },
        ],
        sources: [{ source: 'cloud_monitoring', category: 'reliability', status: 'ready', count: 1 }],
        notes: [],
      }),
    });
    renderMonitoring('/agents/billing/monitoring', httpWithAlert);
    await waitFor(() => expect(byId('adk-monitoring-chart-error-rate')?.textContent).toMatch(/Over the 5% alert since/));

    // HTTP mode without an open alert signal draws no alert line ("Peak ...").
    cleanup();
    const httpWithoutAlert = createFakeHubClient({
      transport: 'http',
      getSession: async () => session,
      listAgents: async () => ({ schema: 'agents-list/v1', rows: deployedRows, notes: [] }),
      getAgentMetrics: async () => httpMetrics,
      listSignals: async () => ({ schema: 'signals/v1', signals: [], sources: [], notes: [] }),
    });
    renderMonitoring('/agents/billing/monitoring', httpWithoutAlert);
    await waitFor(() => expect(byId('adk-monitoring-chart-error-rate')?.textContent).toMatch(/Peak 28% at/));
    expect(byId('adk-monitoring-chart-error-rate')?.textContent).not.toMatch(/Over the .* alert/);
  });

  it('passes isFixtureTransport(hub) so an HTTP client renders no sample harness token-economics summaries', async () => {
    const deployedRows: AgentRow[] = [
      { agent: 'pr_reviewer', target: 'cloud_run', where: 'p/us-central1', state: 'serving', state_kind: 'serving', stage: 'Prod', env: 'prod', you_can: ['view'] },
    ];
    const httpMetrics = {
      schema: 'deployment-metrics/v1' as const,
      agent: 'pr_reviewer',
      env: 'prod',
      range: '1d' as const,
      start: '2026-11-01T10:00:00Z',
      end: '2026-11-01T11:00:00Z',
      bucket_seconds: 900,
      summaries: [{ id: 'requests', label: 'Requests', value: 120, unit: 'requests' }],
      charts: [
        {
          id: 'requests',
          title: 'Requests',
          unit: 'requests',
          kind: 'bars' as const,
          series: [{ name: '2xx', color: 'success', points: [{ time: '2026-11-01T10:00:00Z', value: 120 }] }],
        },
      ],
    };
    const httpClient = createFakeHubClient({
      transport: 'http',
      getSession: async () => session,
      listAgents: async () => ({ schema: 'agents-list/v1', rows: deployedRows, notes: [] }),
      getAgentMetrics: async () => httpMetrics,
      listSignals: async () => ({ schema: 'signals/v1', signals: [], sources: [], notes: [] }),
    });
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <ThemeProvider>
        <PlatformQueryProvider client={httpClient} queryClient={queryClient}>
          <MemoryRouter initialEntries={['/agents/pr_reviewer/monitoring']}>
            <MonitoringView />
          </MemoryRouter>
        </PlatformQueryProvider>
      </ThemeProvider>,
    );
    await waitFor(() => expect(byId('adk-monitoring-summary-requests')).toBeTruthy());
    expect(byId('adk-monitoring-summary-cache-hit')).toBeNull();
    expect(byId('adk-monitoring-summary-compaction-saved')).toBeNull();
    expect(byId('adk-monitoring-summary-budget-cap')).toBeNull();
  });

  it('shows Open logs in the header when deployed and links to Deployments Logs, omitting it when local-only', async () => {
    const deployedRows: AgentRow[] = [
      { agent: 'billing', target: 'cloud_run', where: 'p/us-central1', state: 'serving', state_kind: 'serving', stage: 'Prod', env: 'prod', you_can: ['view'] },
      { agent: 'billing', target: 'cloud_run', where: 'p/us-central1', state: 'serving', state_kind: 'serving', stage: 'Dev', env: 'dev', you_can: ['view'] },
    ];
    const deployedClient = createFakeHubClient({
      transport: 'http',
      getSession: async () => session,
      listAgents: async () => ({ schema: 'agents-list/v1', rows: deployedRows, notes: [] }),
      listSignals: async () => ({ schema: 'signals/v1', signals: [], sources: [], notes: [] }),
    });
    renderMonitoring('/agents/billing/monitoring?deployment=billing-dev', deployedClient);
    const openLogs = await waitFor(() => {
      const btn = byId('adk-monitoring-open-logs');
      expect(btn).toBeTruthy();
      return btn!;
    });
    expect(openLogs.textContent).toContain(ACC_MONITORING_OPEN_LOGS);
    fireEvent.click(openLogs);
    expect(screen.getByTestId('where').textContent).toBe('/agents/billing/deployments?view=logs&deployment=billing-dev');

    // Local-only agent with no cloud deployment omits the Open logs button.
    cleanup();
    const localOnlyRows: AgentRow[] = [
      { agent: 'local_only', target: 'local', where: '/code/local_only', state: 'linked', state_kind: 'local', stage: 'Build', you_can: ['build'] },
    ];
    const localOnlyClient = createFakeHubClient({
      transport: 'http',
      getSession: async () => session,
      listAgents: async () => ({ schema: 'agents-list/v1', rows: localOnlyRows, notes: [] }),
      listSignals: async () => ({ schema: 'signals/v1', signals: [], sources: [], notes: [] }),
    });
    renderMonitoring('/agents/local_only/monitoring', localOnlyClient);
    await waitFor(() => expect(document.querySelector('h1')).toBeTruthy());
    await waitFor(() => expect(byId('adk-monitoring-open-logs')).toBeNull());
  });
});
