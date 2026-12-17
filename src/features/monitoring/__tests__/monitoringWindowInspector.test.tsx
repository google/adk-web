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

// Monitoring's chart brush window inspector: pure window/figure/error/trace helpers
// plus UI integration over `AdkMonitoringView`, `AdkMetricChart`, `MonitoringWindowInspector`, and `AccWorkbench`,
// backed by `HubClient.listLogs` and `HubClient.listTraces`.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import type { AgentRow, HubClient, HubSession, TraceListDoc, TraceSeriesDoc } from '../../../hub/index.ts';
import { createFakeHubClient } from '../../../hub/testing/createFakeHubClient.ts';
import { PlatformQueryProvider } from '../../../platform/query/index.ts';
import { metricsResponseToDoc } from '../../../platform/shared/__tests__/operateFixture.tsx';
import type { LogEntry, MetricChart, MetricsResponse } from '../../../platform/core/adkTypes.ts';
import { ROUTES } from '../../../routes.ts';
import { MonitoringView } from '../MonitoringView.tsx';
import { slowestTracesOf, topErrorsOf, turnWindowFiguresOf, windowFiguresOf, type WindowTraceRow } from '../monitoringInspector.ts';
import { chartWindowOf, selectionIndices, selectionOf, windowLogsLinkOf, windowTracesLinkOf } from '../monitoringWindow.ts';
import {
  ACC_MON_SLOWEST_EMPTY,
  ACC_MON_SLOWEST_FAILED,
  ACC_MON_SLOWEST_TRACES,
  ACC_MON_TOP_ERRORS,
  ACC_MON_TOP_ERRORS_EMPTY,
  ACC_MON_TOP_ERRORS_FAILED,
  ACC_MON_VIEW_LOGS,
  ACC_MON_VIEW_TRACES,
  ACC_WORKBENCH_CLOSE,
  ADK_MONITORING_UNMEASURED_TITLE,
} from '../../../copy.ts';

const T0 = Date.parse('2026-11-11T10:00:00.000Z');
const MIN = 60_000;
const STEP = 15 * MIN;
const atMin = (m: number) => new Date(T0 + m * MIN).toISOString();
const isoBucket = (i: number) => new Date(T0 + i * STEP).toISOString();

const BUCKET_CHART: MetricChart = {
  id: 'requests',
  title: 'Requests',
  unit: 'requests',
  kind: 'bars',
  series: [{ name: '2xx', color: 'success', points: Array.from({ length: 4 }, (_, i) => ({ time: isoBucket(i), value: 10 })) }],
};

describe('monitoringWindow', () => {
  it('picks buckets between press and drag either way and resolves their indices', () => {
    expect(selectionOf(BUCKET_CHART, 1, 1)).toEqual({ from: isoBucket(1), to: isoBucket(1) });
    expect(selectionOf(BUCKET_CHART, 3, 1)).toEqual({ from: isoBucket(1), to: isoBucket(3) });
    expect(selectionIndices(BUCKET_CHART, selectionOf(BUCKET_CHART, 3, 1))).toEqual([1, 3]);
    expect(selectionOf(BUCKET_CHART, -2, 9)).toEqual({ from: isoBucket(0), to: isoBucket(3) });
    expect(selectionIndices(BUCKET_CHART, { from: '2020-01-01T00:00:00.000Z', to: isoBucket(2) })).toBeNull();
    expect(selectionIndices(BUCKET_CHART, null)).toBeNull();
  });

  it('computes the window from one bucket before the first point to the last point', () => {
    expect(chartWindowOf(BUCKET_CHART, { from: isoBucket(1), to: isoBucket(1) })).toEqual({ from: T0, to: T0 + STEP });
    expect(chartWindowOf(BUCKET_CHART, { from: isoBucket(1), to: isoBucket(3) })).toEqual({ from: T0, to: T0 + 3 * STEP });
    expect(chartWindowOf(BUCKET_CHART, { from: isoBucket(2), to: isoBucket(2) }, 60)).toEqual({
      from: T0 + 2 * STEP - 60_000,
      to: T0 + 2 * STEP,
    });
    expect(chartWindowOf(BUCKET_CHART, { from: isoBucket(1), to: isoBucket(1) }, 900, 'start')).toEqual({
      from: T0 + STEP,
      to: T0 + 2 * STEP,
    });
    expect(chartWindowOf(BUCKET_CHART, { from: isoBucket(1), to: isoBucket(3) }, 900, 'start')).toEqual({
      from: T0 + STEP,
      to: T0 + 4 * STEP,
    });
  });

  it('computes turnWindowFiguresOf across start-anchored trace buckets and handles zero-turn ranges', () => {
    const doc: TraceSeriesDoc = {
      schema: 'trace-series/v1',
      agent: 'billing_assistant',
      env: 'run',
      source: 'cloud_trace',
      since: isoBucket(0),
      until: isoBucket(4),
      bucket_seconds: 300,
      tokens: true,
      complete: true,
      buckets: [
        { start: isoBucket(0), turns: 2, errors: 0, p50_ms: 100, p95_ms: 250, input_tokens: 100, output_tokens: 50 },
        { start: isoBucket(1), turns: 4, errors: 1, p50_ms: 150, p95_ms: 480, input_tokens: 200, output_tokens: 80 },
        { start: isoBucket(2), turns: 6, errors: 2, p50_ms: 200, p95_ms: 620, input_tokens: 300, output_tokens: 90 },
        { start: isoBucket(3), turns: 0, errors: 0, p50_ms: null, p95_ms: null, input_tokens: 0, output_tokens: 0 },
      ],
      notes: [],
    };
    expect(turnWindowFiguresOf(doc, { from: isoBucket(1), to: isoBucket(2) })).toEqual({
      turns: 10,
      turnErrors: 3,
      errorRate: 0.3,
      p95Ms: 620,
    });
    expect(turnWindowFiguresOf(doc, { from: isoBucket(3), to: isoBucket(3) })).toEqual({
      turns: 0,
      turnErrors: 0,
      errorRate: null,
      p95Ms: null,
    });
  });

  it('builds deep links for Deployment Logs and Traces', () => {
    const w = { from: 1000.4, to: 2000 };
    expect(windowLogsLinkOf('billing_assistant', 'billing_assistant-prod', w)).toEqual({
      app: 'billing_assistant',
      deployment: 'billing_assistant-prod',
      view: 'logs',
      from: '1000',
      to: '2000',
    });
    expect(windowLogsLinkOf('billing_assistant', 'billing_assistant-prod', w, 'Quota exceeded')).toEqual({
      app: 'billing_assistant',
      deployment: 'billing_assistant-prod',
      view: 'logs',
      trace: 'Quota exceeded',
      from: '1000',
      to: '2000',
    });
    expect(windowTracesLinkOf('billing_assistant', w)).toEqual({
      app: 'billing_assistant',
      from: '1000',
      to: '2000',
    });
  });
});

const pts = (values: number[]) => values.map((value, i) => ({ time: atMin(i * 5), value }));

const METRICS_PURE: MetricsResponse = {
  start: atMin(-5),
  end: atMin(15),
  bucketSeconds: 300,
  summaries: [],
  charts: [
    {
      id: 'requests',
      title: 'Requests',
      unit: 'requests',
      kind: 'bars',
      series: [
        { name: '2xx', color: 'success', points: pts([90, 80, 70, 60]) },
        { name: '4xx', color: 'warning', points: pts([5, 5, 5, 5]) },
        { name: '5xx', color: 'error', points: pts([5, 15, 25, 35]) },
      ],
    },
    {
      id: 'latency',
      title: 'Request latency',
      unit: 'ms',
      kind: 'lines',
      series: [
        { name: 'p50', color: 'primary', points: pts([1000, 1000, 1000, 1000]) },
        { name: 'p95', color: 'primary', points: pts([2000, 4000, 3000, 9000]) },
      ],
    },
  ],
};

const entry = (id: string, minute: number, severity: string, message: string): LogEntry => ({
  id,
  timestamp: atMin(minute),
  severity,
  message,
});

describe('monitoringInspector', () => {
  it('sums selected buckets and takes median p95', () => {
    const f = windowFiguresOf(METRICS_PURE, { from: atMin(5), to: atMin(15) });
    expect(f.requests).toBe(300);
    expect(f.serverErrors).toBe(75);
    expect(f.errorRate).toBeCloseTo(0.25);
    expect(f.p95Ms).toBe(4000);

    expect(windowFiguresOf(METRICS_PURE, { from: atMin(5), to: atMin(0) }).requests).toBe(200);
    expect(windowFiguresOf(METRICS_PURE, { from: atMin(30), to: atMin(40) })).toEqual({
      requests: 0,
      serverErrors: 0,
      errorRate: null,
      p95Ms: null,
    });
  });

  it('groups ERROR+ log entries inside the window, sorted by count then newest, top 5', () => {
    const W = { from: T0, to: T0 + 15 * MIN };
    const entries = [
      entry('1', 1, 'ERROR', 'Tool lookup_invoice failed: timeout'),
      entry('2', 3, 'ERROR', 'Tool lookup_invoice failed: timeout'),
      entry('3', 4, 'CRITICAL', 'Quota exceeded\nat model call'),
      entry('4', 6, 'ERROR', 'Quota exceeded'),
      entry('5', 7, 'ERROR', 'Tool lookup_invoice failed: timeout'),
      entry('6', 8, 'WARNING', 'Slow response'),
      entry('7', 9, 'ERROR', 'Bad gateway'),
      entry('8', 20, 'ERROR', 'Outside the window'),
      entry('9', -1, 'ERROR', 'Before the window'),
    ];
    const groups = topErrorsOf(entries, W);
    expect(groups.map((g) => [g.message, g.count])).toEqual([
      ['Tool lookup_invoice failed: timeout', 3],
      ['Quota exceeded', 2],
      ['Bad gateway', 1],
    ]);
    expect(groups[0].lastAt).toBe(T0 + 7 * MIN);

    const many = Array.from({ length: 8 }, (_, i) => entry(String(i), i, 'ERROR', `Error ${i}`));
    expect(topErrorsOf(many, W)).toHaveLength(5);
  });

  it('returns slowest traces inside the window, top 5, from decoded HubClient trace-list/v1 rows', () => {
    const doc: TraceListDoc = {
      schema: 'trace-list/v1',
      agent: 'billing_assistant',
      source: 'cloud_trace',
      content_captured: true,
      bigquery_provisioned: false,
      traces: [
        { id: 'a', start: atMin(1), duration_ms: 1000, status: 'ok', source: 'deployed', title: 'Ask a' },
        { id: 'b', start: atMin(2), duration_ms: 9000, status: 'error', source: 'deployed', title: 'Ask b' },
        { id: 'c', start: atMin(3), duration_ms: 4000, status: 'ok', source: 'deployed', title: 'Ask c' },
        { id: 'd', start: atMin(4), duration_ms: 2000, status: 'ok', source: 'deployed', title: 'Ask d' },
        { id: 'e', start: atMin(5), duration_ms: 3000, status: 'ok', source: 'deployed', title: 'Ask e' },
        { id: 'f', start: atMin(6), duration_ms: 8000, status: 'ok', source: 'deployed', title: 'Ask f' },
        { id: 'late', start: atMin(30), duration_ms: 99_000, status: 'ok', source: 'deployed', title: 'Late' },
        { id: 'early', start: atMin(-2), duration_ms: 99_000, status: 'ok', source: 'deployed', title: 'Early' },
      ],
    };
    const slowest: WindowTraceRow[] = slowestTracesOf(doc.traces, { from: T0, to: T0 + 15 * MIN });
    expect(slowest.map((r) => r.id)).toEqual(['b', 'f', 'c', 'e', 'd']);
    expect(slowest[0].status).toBe('error');
  });
});

const Where: React.FC = () => {
  const location = useLocation();
  return <output data-testid="where">{location.pathname + location.search}</output>;
};

const byId = (id: string) => document.getElementById(id);
const waitForId = (id: string) =>
  waitFor(() => {
    const el = byId(id);
    if (!el) throw new Error(`waiting for #${id}`);
    return el;
  });

const WIDTH = 800;
const AXIS = 44;
const INSPECTOR = 'adk-monitoring-inspector';

const session = {
  schema: 'hub-session/v1',
  host: 'local',
  signed_in: true,
  credential_source: 'adc_user',
  email: 'me@example.com',
  catalog_projects: ['p'],
  capabilities: { cloud_writes: true },
} as unknown as HubSession;

const DEPLOYED_ROW: AgentRow = {
  agent: 'billing_assistant',
  env: 'prod',
  target: 'cloud_run',
  where: 'p / us-central1',
  state: 'serving',
  you_can: ['view'],
  stage: 'Prod',
};

const BUCKET_TIMES = [0, 1, 2, 3].map((i) => isoBucket(i));

const VIEW_METRICS: MetricsResponse = {
  start: new Date(T0 - STEP).toISOString(),
  end: BUCKET_TIMES[3],
  bucketSeconds: 900,
  summaries: [
    { id: 'requests', label: 'Requests', value: 400, unit: 'requests' },
    { id: 'errors', label: 'Server errors', value: 20, unit: 'requests', rate: 0.05, previousRate: 0.04 },
    { id: 'latency', label: 'p95 latency', value: 3000, unit: 'ms' },
  ],
  charts: [
    {
      id: 'requests',
      title: 'Requests',
      unit: 'requests',
      kind: 'bars',
      series: [
        { name: '2xx', color: 'success', points: BUCKET_TIMES.map((time) => ({ time, value: 90 })) },
        { name: '4xx', color: 'warning', points: BUCKET_TIMES.map((time) => ({ time, value: 5 })) },
        { name: '5xx', color: 'error', points: BUCKET_TIMES.map((time) => ({ time, value: 5 })) },
      ],
    },
    {
      id: 'latency',
      title: 'Request latency',
      unit: 'ms',
      kind: 'lines',
      series: [
        { name: 'p50', color: 'primary', points: BUCKET_TIMES.map((time) => ({ time, value: 1200 })) },
        { name: 'p95', color: 'primary', points: BUCKET_TIMES.map((time) => ({ time, value: 3000 })) },
      ],
    },
    {
      id: 'cpu',
      title: 'CPU utilization',
      unit: 'ratio',
      kind: 'lines',
      series: [{ name: 'cpu', color: 'primary', points: BUCKET_TIMES.map((time) => ({ time, value: 0.35 })) }],
    },
  ],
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

describe('Monitoring brush window inspector UI', () => {
  let listLogsMock: ReturnType<typeof vi.fn>;
  let listTracesMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(WIDTH);
    const first = Date.parse(BUCKET_TIMES[0]);
    const iso = (offsetSec: number) => new Date(first + offsetSec * 1000).toISOString();

    listLogsMock = vi.fn(async () => ({
      schema: 'deployments-logs/v1' as const,
      entries: [
        { id: '1', timestamp: iso(-60), severity: 'ERROR', message: 'Tool lookup_invoice failed: timeout' },
        { id: '2', timestamp: iso(-120), severity: 'ERROR', message: 'Quota exceeded' },
        { id: '3', timestamp: iso(-180), severity: 'ERROR', message: 'Tool lookup_invoice failed: timeout' },
        { id: '4', timestamp: iso(-240), severity: 'WARNING', message: 'Slow response' },
        { id: '5', timestamp: iso(600), severity: 'ERROR', message: 'After the window' },
      ],
      filter: '',
      consoleUrl: '',
    }));

    listTracesMock = vi.fn(async () => ({
      schema: 'trace-list/v1' as const,
      agent: 'billing_assistant',
      source: 'cloud_trace' as const,
      content_captured: true,
      bigquery_provisioned: false,
      traces: [
        { id: 'inv-quick', start: iso(-400), duration_ms: 2000, status: 'ok', title: 'Quick question' },
        { id: 'inv-slow', start: iso(-300), duration_ms: 10_000, status: 'error', title: 'Check invoice INV-2042' },
        { id: 'inv-later', start: iso(900), duration_ms: 90_000, status: 'ok', title: 'Outside' },
      ],
    }));
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  const makeClient = (metricsOverride?: MetricsResponse) =>
    createFakeHubClient({
      getSession: async () => session,
      listAgents: async () => ({ schema: 'agents-list/v1', rows: [DEPLOYED_ROW], notes: [] }),
      listLogs: listLogsMock as HubClient['listLogs'],
      listTraces: listTracesMock as HubClient['listTraces'],
      getAgentMetrics: async (agent, opts) =>
        metricsResponseToDoc(
          structuredClone(metricsOverride ?? VIEW_METRICS),
          agent,
          (opts?.range ?? '1d') as '1d',
        ),
    });

  const plotOf = (chart: string) => byId(`adk-monitoring-chart-${chart}`)!.querySelector<HTMLElement>('canvas')!.parentElement!;
  const clickFirstBucket = (chart: string) => {
    const plot = plotOf(chart);
    fireEvent.pointerDown(plot, { clientX: AXIS + 2, clientY: 50, pointerId: 1 });
    fireEvent.pointerUp(plot, { clientX: AXIS + 2, clientY: 50, pointerId: 1 });
  };

  it('opens the AccWorkbench inspector on Requests click with figures, top errors from listLogs, and slowest traces from listTraces', async () => {
    renderMonitoring(`/agents/billing_assistant${ROUTES.DEV_TOOLS_ADK_MONITORING}`, makeClient());
    await waitForId('adk-monitoring-chart-requests');
    expect(byId(INSPECTOR)).toBeNull();

    clickFirstBucket('requests');
    const panel = await waitForId(INSPECTOR);
    expect(panel.textContent).toMatch(/\S+ – \S+/);
    expect(byId('adk-monitoring-window-requests')!.textContent).toBe('100');
    expect(byId('adk-monitoring-window-errors')!.textContent).toBe('5% (5)');
    expect(byId('adk-monitoring-window-p95')!.textContent).toBe('3 s');
    expect(panel.textContent).toContain(ACC_MON_TOP_ERRORS);
    expect(panel.textContent).toContain(ACC_MON_SLOWEST_TRACES);

    // Selection wash draws on Requests, Error rate, and Latency.
    expect(byId('adk-monitoring-chart-requests')!.querySelector('[data-window-selection]')).toBeTruthy();
    expect(byId('adk-monitoring-chart-error-rate')!.querySelector('[data-window-selection]')).toBeTruthy();
    expect(byId('adk-monitoring-chart-latency')!.querySelector('[data-window-selection]')).toBeTruthy();

    // Queries HubClient.listLogs with severity: 'ERROR' and HubClient.listTraces with window bounds.
    expect(listLogsMock).toHaveBeenCalledWith(
      'billing_assistant',
      expect.objectContaining({ env: 'prod', severity: 'ERROR', since: expect.any(String), until: expect.any(String) }),
    );
    expect(listTracesMock).toHaveBeenCalledWith(
      'billing_assistant',
      expect.objectContaining({ env: 'prod', since: expect.any(String), until: expect.any(String) }),
      expect.any(AbortSignal),
    );

    const firstError = await waitForId('adk-monitoring-window-error-0');
    expect(firstError.textContent).toContain('Tool lookup_invoice failed: timeout');
    expect(firstError.textContent).toContain('2 entries');
    expect(byId('adk-monitoring-window-error-1')!.textContent).toContain('Quota exceeded');
    expect(byId('adk-monitoring-window-error-2')).toBeNull();

    const slowest = await waitForId('adk-monitoring-window-trace-0');
    expect(slowest.textContent).toContain('Check invoice INV-2042');
    expect(byId('adk-monitoring-window-trace-1')!.textContent).toContain('Quick question');
    expect(byId('adk-monitoring-window-trace-2')).toBeNull();

    // Clicking an error navigates to Deployment Logs filtered to the error and window.
    fireEvent.click(firstError);
    expect(screen.getByTestId('where').textContent).toMatch(
      /\/agents\/billing_assistant\/deployments\?deployment=billing_assistant-prod&view=logs&trace=Tool\+lookup_invoice\+failed%3A\+timeout&from=\d+&to=\d+$/,
    );
  });

  it('opens a trace row on Traces when clicked', async () => {
    renderMonitoring(`/agents/billing_assistant${ROUTES.DEV_TOOLS_ADK_MONITORING}`, makeClient());
    await waitForId('adk-monitoring-chart-requests');
    clickFirstBucket('requests');
    const slowest = await waitForId('adk-monitoring-window-trace-0');
    fireEvent.click(slowest);
    expect(screen.getByTestId('where').textContent).toMatch(
      /\/agents\/billing_assistant\/traces\?trace=inv-slow&env=prod$/,
    );
  });

  it('opens the inspector from Error rate click and Latency drag, supports close + Escape, and links to Logs and Traces', async () => {
    renderMonitoring(`/agents/billing_assistant${ROUTES.DEV_TOOLS_ADK_MONITORING}`, makeClient());
    await waitForId('adk-monitoring-chart-error-rate');

    // Error rate is pickable.
    clickFirstBucket('error-rate');
    await waitForId(INSPECTOR);
    fireEvent.click(screen.getByRole('button', { name: ACC_WORKBENCH_CLOSE }));
    await waitFor(() => expect(byId(INSPECTOR)).toBeNull());

    // Latency drag waits for release, then opens.
    const latencyPlot = plotOf('latency');
    const drag = () => {
      fireEvent.pointerDown(latencyPlot, { clientX: AXIS + 2, clientY: 50, pointerId: 1 });
      fireEvent.pointerMove(latencyPlot, { clientX: AXIS + 220, clientY: 50, pointerId: 1 });
      expect(byId(INSPECTOR)).toBeNull();
      fireEvent.pointerUp(latencyPlot, { clientX: AXIS + 220, clientY: 50, pointerId: 1 });
    };
    drag();
    await waitForId(INSPECTOR);

    // Escape closes it.
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => expect(byId(INSPECTOR)).toBeNull());

    // Each list ends with the entry row that opens all of it for the window: Deployment Logs, Traces.
    drag();
    await waitForId(INSPECTOR);
    fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${ACC_MON_VIEW_LOGS}\\.`) }));
    const logsWhere = screen.getByTestId('where').textContent!;
    expect(logsWhere).toMatch(
      /\/agents\/billing_assistant\/deployments\?deployment=billing_assistant-prod&view=logs&from=\d+&to=\d+$/,
    );
    const q = new URLSearchParams(logsWhere.split('?')[1]);
    expect(Number(q.get('to'))).toBeGreaterThan(Number(q.get('from')));

    fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${ACC_MON_VIEW_TRACES}\\.`) }));
    expect(screen.getByTestId('where').textContent).toMatch(
      /\/agents\/billing_assistant\/traces\?from=\d+&to=\d+$/,
    );
  });

  it('ignores clicks on non-pickable charts like CPU utilization and preserves unmeasured telemetry state', async () => {
    renderMonitoring(`/agents/billing_assistant${ROUTES.DEV_TOOLS_ADK_MONITORING}`, makeClient());
    await waitForId('adk-monitoring-chart-cpu');
    clickFirstBucket('cpu');
    expect(byId(INSPECTOR)).toBeNull();

    cleanup();
    renderMonitoring(
      `/agents/billing_assistant${ROUTES.DEV_TOOLS_ADK_MONITORING}`,
      makeClient({ start: '', end: '', bucketSeconds: 900, summaries: [], charts: [] }),
    );
    await waitFor(() => expect(byId('adk-monitoring-unmeasured')).toBeTruthy());
    expect(byId('adk-monitoring-unmeasured')!.textContent).toContain(ADK_MONITORING_UNMEASURED_TITLE);
    expect(byId(INSPECTOR)).toBeNull();
  });

  it('shows empty and error messages inside the inspector when logs or traces fail or are empty', async () => {
    listLogsMock.mockResolvedValueOnce({ schema: 'deployments-logs/v1', entries: [], filter: '', consoleUrl: '' });
    listTracesMock.mockResolvedValueOnce({
      schema: 'trace-list/v1',
      agent: 'billing_assistant',
      source: 'cloud_trace',
      content_captured: true,
      bigquery_provisioned: false,
      traces: [],
    });
    renderMonitoring(`/agents/billing_assistant${ROUTES.DEV_TOOLS_ADK_MONITORING}`, makeClient());
    await waitForId('adk-monitoring-chart-requests');
    clickFirstBucket('requests');
    await waitFor(() => expect(byId('adk-monitoring-window-top-errors-empty')!.textContent).toBe(ACC_MON_TOP_ERRORS_EMPTY));
    await waitFor(() => expect(byId('adk-monitoring-window-slowest-empty')!.textContent).toBe(ACC_MON_SLOWEST_EMPTY));

    cleanup();
    listLogsMock.mockRejectedValueOnce(new Error('logs down'));
    listTracesMock.mockRejectedValueOnce(new Error('traces down'));
    renderMonitoring(`/agents/billing_assistant${ROUTES.DEV_TOOLS_ADK_MONITORING}`, makeClient());
    await waitForId('adk-monitoring-chart-requests');
    clickFirstBucket('requests');
    await waitFor(() => expect(byId('adk-monitoring-window-top-errors-empty')!.textContent).toBe(ACC_MON_TOP_ERRORS_FAILED));
    await waitFor(() => expect(byId('adk-monitoring-window-slowest-empty')!.textContent).toBe(ACC_MON_SLOWEST_FAILED));
  });

  it('makes each chart plot one focusable image that skims by keyboard and hides the canvas from assistive tech', async () => {
    renderMonitoring(`/agents/billing_assistant${ROUTES.DEV_TOOLS_ADK_MONITORING}`, makeClient());
    const card = await waitForId('adk-monitoring-chart-latency');
    const plot = plotOf('latency');
    const slot = () => card.querySelector('[aria-live]')!.textContent ?? '';
    expect(plot.getAttribute('role')).toBe('img');
    expect(plot.getAttribute('aria-label')).toContain('Request latency');
    expect(plot.getAttribute('tabindex')).toBe('0');
    expect(plot.querySelector('canvas')!.getAttribute('aria-hidden')).toBe('true');
    expect(plot.querySelector('canvas')!.getAttribute('role')).toBeNull();

    const rest = slot();
    const spy = vi.spyOn(plot, 'matches').mockImplementation((sel) => sel === ':focus-visible');
    fireEvent.focus(plot);
    const last = slot();
    expect(last).toContain('p50');
    expect(last).not.toBe(rest);
    fireEvent.keyDown(plot, { key: 'ArrowLeft' });
    const before = slot();
    expect(before).toContain('p50');
    expect(before).not.toBe(last);
    fireEvent.keyDown(plot, { key: 'End' });
    expect(slot()).toBe(last);
    fireEvent.keyDown(plot, { key: 'Home' });
    expect(slot()).not.toBe(last);
    fireEvent.keyDown(plot, { key: 'Escape' });
    expect(slot()).toBe(rest);
    fireEvent.keyDown(plot, { key: 'ArrowRight' });
    expect(slot()).toBe(last);
    fireEvent.blur(plot);
    expect(slot()).toBe(rest);
    spy.mockRestore();
  });

  it('leaves a chart with no data out of the tab order', async () => {
    const emptyCharts: MetricsResponse = {
      ...structuredClone(VIEW_METRICS),
      charts: VIEW_METRICS.charts.map((c) => ({ ...c, series: c.series.map((s) => ({ ...s, points: s.points.map((p) => ({ ...p, value: 0 })) })) })),
    };
    renderMonitoring(`/agents/billing_assistant${ROUTES.DEV_TOOLS_ADK_MONITORING}`, makeClient(emptyCharts));
    await waitForId('adk-monitoring-chart-latency');
    expect(plotOf('latency').getAttribute('tabindex')).toBeNull();
  });

  it('opens the window inspector from Agent-tab turn charts and queries logs/traces for that start-anchored window', async () => {
    const start0 = BUCKET_TIMES[0];
    const start1 = BUCKET_TIMES[1];
    const turnDoc: TraceSeriesDoc = {
      schema: 'trace-series/v1',
      agent: 'billing_assistant',
      env: 'run',
      source: 'cloud_trace',
      since: start0,
      until: BUCKET_TIMES[2],
      bucket_seconds: 300,
      tokens: true,
      complete: true,
      buckets: [
        { start: start0, turns: 5, errors: 1, p50_ms: 400, p95_ms: 1400, input_tokens: 500, output_tokens: 150 },
        { start: start1, turns: 3, errors: 0, p50_ms: 300, p95_ms: 900, input_tokens: 300, output_tokens: 100 },
        { start: BUCKET_TIMES[2], turns: 2, errors: 0, p50_ms: 250, p95_ms: 800, input_tokens: 200, output_tokens: 80 },
      ],
      notes: [],
    };
    const agentClient = createFakeHubClient({
      getSession: async () => session,
      listAgents: async () => ({ schema: 'agents-list/v1', rows: [DEPLOYED_ROW], notes: [] }),
      listLogs: listLogsMock as HubClient['listLogs'],
      listTraces: listTracesMock as HubClient['listTraces'],
      getTraceSeries: async () => turnDoc,
      getAgentMetrics: async (agent, opts) =>
        metricsResponseToDoc(
          { start: VIEW_METRICS.start, end: VIEW_METRICS.end, bucketSeconds: 300, summaries: [], charts: [] },
          agent,
          (opts?.range ?? '1d') as '1d',
        ),
    });

    renderMonitoring(`/agents/billing_assistant${ROUTES.DEV_TOOLS_ADK_MONITORING}`, agentClient);
    const turnsCard = await waitForId('adk-monitoring-turns-chart-turns');
    const plot = turnsCard.querySelector<HTMLElement>('canvas')!.parentElement!;
    fireEvent.pointerDown(plot, { clientX: AXIS + 2, clientY: 50, pointerId: 1 });
    fireEvent.pointerUp(plot, { clientX: AXIS + 2, clientY: 50, pointerId: 1 });

    await waitForId(INSPECTOR);
    expect(byId('adk-monitoring-window-turns')!.textContent).toBe('5');
    expect(byId('adk-monitoring-window-turn-errors')!.textContent).toBe('20% (1)');
    expect(byId('adk-monitoring-window-turn-p95')!.textContent).toBe('1.4 s');
    await waitFor(() => expect(listLogsMock).toHaveBeenCalled());
    await waitFor(() => expect(listTracesMock).toHaveBeenCalled());
  });
});
