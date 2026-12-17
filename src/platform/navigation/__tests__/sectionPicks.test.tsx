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

// Tests for All-agents Pick pages (`AccAgentPickPage`, `accAgentPickFacts`, and `AccSectionPicks`:
// DeploymentsPick, TracesPick, MonitoringPick, PlaygroundPick, InspectorPick) over HubClient.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { ROUTES } from '../../../routes.ts';
import { HttpHubClient, HubError, clearAgentsListCache, type AgentRow, type HubClient, type HubInfo, type HubSession, type MetricsDoc, type TraceListDoc, type TraceSeriesDoc } from '../../../hub/index.ts';
import { createFakeHubClient } from '../../../hub/testing/createFakeHubClient.ts';
import { agentGroupsOf, groupRowsByAgent } from '../../fleet/allAgentsModel.ts';
import { resetAccModeForTests } from '../../shared/mode.ts';
import { AgentPickPage, PickRowErrorContent, type PickColumn, type PickRowError } from '../../../features/navigation/AgentPickPage.tsx';
import {
  DeploymentsPick,
  InspectorPick,
  MonitoringPick,
  PlaygroundPick,
  TracesPick,
} from '../../../features/navigation/SectionPicks.tsx';
import {
  DEPLOY_PICK_RANK,
  activeRevisionOf,
  deploymentsPickOf,
  inspectorPickOf,
  monitoringAnomalyOf,
  monitoringAttentionOf,
  monitoringPickOf,
  monitoringSpendOf,
  playgroundPickOf,
  traceReadErrorOf,
  tracesPickOf,
  type PickAgent,
} from '../../../features/navigation/agentPickFacts.ts';
import { ACC_PICK_AGENTS, ACC_SCALE_DETAIL_SPEND, ADK_HOME_LOADING, ADK_NAV_DEPLOYMENTS, ADK_NAV_TRACES } from '../../../copy.ts';

import { PlatformQueryProvider } from '../../query/index.ts';

let testHubClient: HubClient | undefined;
const Where: React.FC = () => {
  const loc = useLocation();
  return <output data-testid="where">{`${loc.pathname}${loc.search}`}</output>;
};

const renderWithHub = (node: React.ReactNode, client?: HubClient, entry = '/deployments') => {
  if (client) testHubClient = client;
  return render(
    <ThemeProvider>
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[entry]}>
          {node}
          <Where />
        </MemoryRouter>
      </PlatformQueryProvider>
    </ThemeProvider>,
  );
};

const session: HubSession = {
  schema: 'hub-session/v1',
  host: 'local',
  signed_in: true,
  credential_source: 'adc_user',
  email: 'dev@example.com',
  catalog_projects: ['proj-1'],
  capabilities: { cloud_writes: true },
  notes: [],
};

const row = (agent: string, over: Partial<AgentRow> = {}): AgentRow => ({
  agent,
  target: 'cloud_run',
  env: 'prod',
  where: 'proj-1 / us-central1',
  state: 'serving',
  state_kind: 'serving',
  you_can: ['view'],
  stage: 'Prod',
  ...over,
});

const groupFor = (rows: AgentRow[]): PickAgent[] => agentGroupsOf(groupRowsByAgent(rows));

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  resetAccModeForTests();
});

afterEach(() => {
  vi.useRealTimers();
  cleanup();
  clearAgentsListCache();
  testHubClient = undefined;
  vi.restoreAllMocks();
});

describe('accAgentPickFacts pure selectors', () => {
  it('computes DeploymentsPick state, normalized env order, active revision, and last deploy timestamp', () => {
    const [alpha, beta, gamma] = groupFor([
      row('alpha', { env: 'prd', state: 'serving' }),
      row('alpha', { env: 'dev', state: 'failed', state_kind: 'failed' }),
      row('beta', { env: 'stg', state: 'updating', state_kind: 'updating' }),
      row('gamma', { target: 'local', env: undefined, state: 'linked', state_kind: 'local', stage: 'Build' }),
    ]);

    const aFact = deploymentsPickOf(alpha, [], {
      schema: 'revisions/v1',
      agent: 'alpha',
      env: 'prd',
      traffic: [],
      revisions: [{ id: 'alpha-rev-009', created: '2026-11-10T10:00:00Z', state: 'serving' }],
    });
    expect(aFact.state).toBe('failed');
    expect(DEPLOY_PICK_RANK[aFact.state]).toBeGreaterThan(DEPLOY_PICK_RANK.updating);
    // Serving environments only: the failed one shows through Status.
    expect(aFact.envs).toEqual(['prod']);
    expect(aFact.lastDeployAt).toBe(Date.parse('2026-11-10T10:00:00Z'));
    expect(activeRevisionOf({ schema: 'revisions/v1', agent: 'alpha', env: 'prd', current: 'alpha-rev-010', traffic: [], revisions: [] })).toBe('alpha-rev-010');

    expect(deploymentsPickOf(beta).state).toBe('updating');
    expect(deploymentsPickOf(gamma).state).toBe('none');
    expect(deploymentsPickOf(gamma).envs).toEqual([]);
  });

  it('computes TracesPick counts, failure %, p95 duration, and newest trace', () => {
    const doc: TraceListDoc = {
      schema: 'trace-list/v1',
      agent: 'alpha',
      source: 'cloud_trace',
      content_captured: true,
      bigquery_provisioned: false,
      traces: [
        { id: 't1', start: '2026-11-11T10:00:00Z', duration_ms: 120, status: 'ok', source: 'deployed' },
        { id: 't2', start: '2026-11-11T11:00:00Z', duration_ms: 900, status: 'error', source: 'deployed' },
        { id: 't3', start: '2026-11-11T12:00:00Z', duration_ms: 450, status: 'error', source: 'deployed' },
        { id: 't4', start: '2026-11-11T10:30:00Z', duration_ms: 300, status: 'error', source: 'deployed' },
      ],
    };
    const fact = tracesPickOf(doc)!;
    expect(fact.runs).toBe(4);
    expect(fact.failed).toBe(3);
    expect(fact.failureRate).toBe(0.75);
    expect(fact.p95Ms).toBe(900);
    expect(fact.lastRunAt).toBe(Date.parse('2026-11-11T12:00:00Z'));

    const empty = tracesPickOf({ ...doc, traces: [] })!;
    expect(empty).toEqual({ runs: 0, failed: 0, failureRate: null, p95Ms: null });
  });

  it('computes MonitoringPick series, spend, anomalies, and attention rank', () => {
    const series: TraceSeriesDoc = {
      schema: 'trace-series/v1',
      agent: 'alpha',
      env: 'prod',
      source: 'cloud_trace',
      since: '2026-11-10T00:00:00Z',
      until: '2026-11-11T00:00:00Z',
      bucket_seconds: 3600,
      tokens: true,
      complete: true,
      buckets: [
        { start: '2026-11-10T00:00:00Z', turns: 100, errors: 8, p50_ms: 120, p95_ms: 420, input_tokens: 1000, output_tokens: 500 },
      ],
    };
    const fact = monitoringPickOf(series)!;
    expect(fact.requests).toBe(100);
    expect(fact.errorRate).toBe(0.08);
    expect(fact.p95).toBe(420);

    // BigQuery trace-series lacks p95_ms: Cloud Monitoring fills p95 while keeping trace-series turns and error rate.
    const bqSeries: TraceSeriesDoc = {
      ...series,
      source: 'bigquery',
      buckets: [{ start: '2026-11-10T00:00:00Z', turns: 80, errors: 2, p50_ms: null, p95_ms: null, input_tokens: 900, output_tokens: 300 }],
    };
    const cmMetrics = {
      start: '2026-11-10T00:00:00Z',
      end: '2026-11-11T00:00:00Z',
      bucketSeconds: 900,
      summaries: [
        { id: 'requests', label: 'Requests', value: 250, unit: 'requests' },
        { id: 'errors', label: 'Server errors', value: 6, unit: 'requests', rate: 0.024, previousRate: 0.008 },
        { id: 'latency', label: 'p95 latency', value: 1240, unit: 'ms' },
      ],
      charts: [],
    };
    expect(monitoringPickOf(bqSeries, cmMetrics)).toEqual({
      requests: 80,
      errorRate: 0.025,
      usualErrorRate: 0.008,
      p95: 1240,
    });

    // Zero trace-series turns on an HTTP/RPC deployment falls back to Cloud Monitoring and surfaces usualErrorRate spikes.
    const zeroSeries: TraceSeriesDoc = { ...series, buckets: [] };
    const fallbackFact = monitoringPickOf(zeroSeries, cmMetrics)!;
    expect(fallbackFact).toEqual({
      requests: 250,
      errorRate: 0.024,
      usualErrorRate: 0.008,
      p95: 1240,
    });
    expect(monitoringAnomalyOf({ errorRate: fallbackFact.errorRate, usualErrorRate: fallbackFact.usualErrorRate })).toBe('errors');

    expect(monitoringAnomalyOf({ errorRate: 0.08, spend: 120, spendCap: 100 })).toBe('both');
    expect(monitoringAnomalyOf({ errorRate: 0.06 })).toBe('errors');
    expect(monitoringAnomalyOf({ rowAttentionReason: 'Error rate 7% is over alert' })).toBe('attention');
    expect(monitoringAnomalyOf({ isFailing: true })).toBe('attention');
    expect(monitoringAnomalyOf({ errorRate: 0.005 })).toBeUndefined();

    expect(monitoringAttentionOf('errors', 0.08)).toBeGreaterThan(monitoringAttentionOf('attention', 0.01)!);
    expect(monitoringAttentionOf('attention', 0.01)).toBeGreaterThan(monitoringAttentionOf(undefined, 0.02)!);

    const [agent] = groupFor([row('alpha')]);
    const metricsDoc: MetricsDoc = {
      schema: 'metrics/v1',
      window: '7d',
      metrics: [{ id: 'spend', label: 'Spend', unit: 'usd', aggregate: 'sum', total: 42.5, sources: [{ extension: 'billing', label: 'Billing', fleet: null, total: 42.5 }] }],
      rows: [{ agent: 'alpha', env: null, extension: 'billing', fleet: null, values: { spend: 42.5 } }],
      notes: [],
    };
    expect(monitoringSpendOf(agent, metricsDoc, '7d')).toEqual({ text: '$42.50', value: 42.5 });

    // Large values and compact unit strings keep their true dollar magnitude instead of reading "$12.4K" as 12.4.
    const bigMetricsDoc: MetricsDoc = {
      schema: 'metrics/v1',
      window: '7d',
      metrics: [{ id: 'spend', label: 'Spend', unit: 'usd', aggregate: 'sum', total: 12_400, sources: [{ extension: 'billing', label: 'Billing', fleet: null, total: 12_400 }] }],
      rows: [{ agent: 'alpha', env: null, extension: 'billing', fleet: null, values: { spend: 12_400 } }],
      notes: [],
    };
    expect(monitoringSpendOf(agent, bigMetricsDoc, '7d')).toEqual({ text: '$12,400', value: 12_400 });

    const [compactSpendAgent] = groupFor([row('beta', { details: [{ label: ACC_SCALE_DETAIL_SPEND, value: '$12.4K' }] })]);
    expect(monitoringSpendOf(compactSpendAgent, null, '7d')).toEqual({ text: '$12.4K', value: 12_400 });
  });

  it('computes PlaygroundPick deduplicated asks and InspectorPick graph counts', () => {
    const lists = playgroundPickOf({
      alpha: [
        { id: '12345678-a', app: 'alpha', title: 'Where is my refund?', updated: '1m', lastUpdateTime: 300 },
        { id: '12345678-b', app: 'alpha', title: 'where is my refund', updated: '2m', lastUpdateTime: 200 },
        { id: '12345678-c', app: 'alpha', title: 'Check invoice status', updated: '3m', lastUpdateTime: 100 },
        { id: '12345678-d', app: 'alpha', title: 'Empty session', updated: '4m', lastUpdateTime: 50 },
        { id: 'pending-id-9', app: 'alpha', title: 'pending-', updated: '5m', lastUpdateTime: 40 },
      ],
    });
    expect(lists.get('alpha')).toEqual({
      conversations: 5,
      asks: ['Where is my refund?', 'Check invoice status'],
      pending: true,
      lastAt: 300_000,
    });

    const [agent] = groupFor([row('alpha', { framework: 'ADK' })]);
    const info = inspectorPickOf(agent, {
      name: 'alpha',
      root_agent: {
        name: 'alpha',
        model: 'gemini-2.5-flash',
        tools: [{ name: 't1' }, { name: 'transfer_to_agent' }],
        sub_agents: [{ name: 'sub1', tools: [{ name: 't2' }] }],
      },
    });
    expect(info).toEqual({ runtime: 'Cloud Run', model: 'gemini-2.5-flash', tools: 2, subAgents: 1 });
  });
});

describe('AccAgentPickPage interactions', () => {
  it('supports header search, column sort toggles, keyboard Enter/Space row opening, and empty/error states', () => {
    const agents = groupFor([
      row('billing_assistant', { details: [{ label: 'Team', value: 'Payments' }] }),
      row('support_agent', { details: [{ label: 'Team', value: 'Care' }] }),
      row('docs_qa_bot', { details: [{ label: 'Team', value: 'Docs' }] }),
    ]);
    const counts: Record<string, number | undefined> = { billing_assistant: 2, support_agent: 9, docs_qa_bot: undefined };
    const cols: PickColumn[] = [
      { key: 'count', label: 'Count', numeric: true, descendingFirst: true, value: (a) => counts[a.agent], cell: (a) => counts[a.agent] ?? '–' },
    ];

    renderWithHub(
      <AgentPickPage
        id="test-pick"
        route={ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS}
        title={ADK_NAV_DEPLOYMENTS}
        agents={agents}
        columns={cols}
        initialSort={{ key: 'count', descending: true }}
      />,
    );

    const names = () => [...document.querySelectorAll('#test-pick-table tbody tr [data-agent-name]')].map((n) => n.textContent);
    expect(names()).toEqual(['support_agent', 'billing_assistant', 'docs_qa_bot']);
    expect(document.querySelector('#test-pick-table th[data-col="count"]')?.getAttribute('aria-sort')).toBe('descending');

    fireEvent.click(document.getElementById('test-pick-table-sort-agent')!);
    expect(names()).toEqual(['billing_assistant', 'docs_qa_bot', 'support_agent']);

    const search = document.getElementById('test-pick-search') as HTMLInputElement;
    fireEvent.change(search, { target: { value: 'docs' } });
    expect(names()).toEqual(['docs_qa_bot']);
    fireEvent.change(search, { target: { value: 'missing-xyz' } });
    expect(names()).toEqual([]);
    expect(within(document.getElementById('test-pick-card')!).getByText('No agents match')).toBeTruthy();

    fireEvent.change(search, { target: { value: '' } });
    const firstRow = document.querySelector<HTMLElement>('#test-pick-table tbody tr')!;
    fireEvent.keyDown(firstRow, { key: 'Enter' });
    expect(screen.getByTestId('where').textContent).toContain(`/agents/billing_assistant${ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS}`);
  });

  it('renders CLI-first AdkEmptyState and AdkErrorState with retry', () => {
    const onRetry = vi.fn();
    const view = renderWithHub(
      <AgentPickPage
        id="err-pick"
        route={ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS}
        title={ADK_NAV_DEPLOYMENTS}
        agents={[]}
        error={new Error('hub unreachable')}
        onRetry={onRetry}
        columns={[]}
        initialSort={{ key: 'agent', descending: false }}
      />,
    );
    expect(document.getElementById('err-pick-error')?.textContent).toContain('hub unreachable');
    fireEvent.click(document.getElementById('err-pick-error-retry')!);
    expect(onRetry).toHaveBeenCalled();

    view.unmount();
    renderWithHub(
      <AgentPickPage
        id="empty-pick"
        route={ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS}
        title={ADK_NAV_DEPLOYMENTS}
        agents={[]}
        columns={[]}
        initialSort={{ key: 'agent', descending: false }}
      />,
    );
    expect(document.getElementById('empty-pick-empty-command')?.textContent).toContain('agents-cli');
  });

  it('shows loading and never the empty state while AgentPickPage is loading', () => {
    renderWithHub(
      <AgentPickPage
        id="loading-pick"
        route={ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS}
        title={ADK_NAV_DEPLOYMENTS}
        agents={[]}
        loading
        columns={[]}
        initialSort={{ key: 'agent', descending: false }}
      />,
    );
    expect(document.querySelector('[data-async-surface="loading-pick"][data-async-state="loading"]')).toBeTruthy();
    expect(document.getElementById('loading-pick-loading')).toBeTruthy();
    expect(document.getElementById('loading-pick-empty')).toBeNull();
    expect(document.querySelector('[data-acc-empty]')).toBeNull();
  });
});

describe('All five Section Picks wired to HubClient', () => {
  it('DeploymentsPick renders 4 columns recent-first and opens failing agents cleanly', async () => {
    const listRevisions = vi.fn();
    const listLogs = vi.fn();
    const client = createFakeHubClient({
      transport: 'http',
      getSession: async () => session,
      listAgents: async () => ({
        schema: 'agents-list/v1',
        rows: [
          row('alpha', { env: 'prod', state: 'serving' }),
          row('beta', { env: 'dev', state: 'failed', state_kind: 'failed', attention: true }),
          row('local_only', { target: 'local', env: undefined, state: 'linked', state_kind: 'local', stage: 'Build' }),
        ],
      }),
      listRevisions,
      listLogs,
    });

    renderWithHub(<DeploymentsPick />, client);
    await waitFor(() => expect(document.getElementById('adk-deployments-pick-table')).toBeTruthy());
    const headers = [...document.querySelectorAll('#adk-deployments-pick-table thead th')].map((h) => h.getAttribute('data-col'));
    expect(headers).toEqual(['agent', 'status', 'envs', 'lastDeploy']);
    const order = [...document.querySelectorAll('#adk-deployments-pick-table tbody tr')].map((r) => r.getAttribute('data-agent'));
    expect(order).toEqual(['alpha', 'beta', 'local_only']);
    expect(document.querySelector('#adk-deployments-pick-table-row-beta [data-col="status"]')!.textContent).toContain('Failed');
    expect(document.querySelector('#adk-deployments-pick-table-row-local_only [data-col="envs"]')!.textContent).toBe('–');
    expect(listRevisions).not.toHaveBeenCalled();
    expect(listLogs).not.toHaveBeenCalled();
  });

  it('TracesPick renders 4 columns [Agent, Failed, Traces, Last activity] recent-first with disabled unavailable rows last', async () => {
    const client = createFakeHubClient({
      transport: 'http',
      getSession: async () => session,
      listAgents: async () => ({
        schema: 'agents-list/v1',
        rows: [
          row('healthy_bot', { env: 'prod' }),
          row('flaky_bot', { env: 'prod' }),
          { agent: 'harbor_eval', target: 'harbor', kind: 'agent', where: 'gs://evals', state: 'Eval results only', state_kind: 'not-deployed', you_can: ['view'], stage: 'Build', extension: 'harbor' },
        ],
      }),
      listTraces: async (agent) => ({
        schema: 'trace-list/v1',
        agent,
        source: 'cloud_trace',
        content_captured: true,
        bigquery_provisioned: false,
        traces:
          agent === 'flaky_bot'
            ? [
                { id: 't1', start: '2026-11-11T10:00:00Z', duration_ms: 800, status: 'error', source: 'deployed' },
                { id: 't2', start: '2026-11-11T09:00:00Z', duration_ms: 200, status: 'ok', source: 'deployed' },
              ]
            : [{ id: 't3', start: '2026-11-11T08:00:00Z', duration_ms: 150, status: 'ok', source: 'deployed' }],
      }),
    });

    renderWithHub(<TracesPick />, client);
    await waitFor(() => expect(document.querySelector('#adk-traces-pick-table-row-flaky_bot [data-col="failure"]')!.textContent).toBe('50%'));
    const headers = [...document.querySelectorAll('#adk-traces-pick-table thead th')].map((h) => h.getAttribute('data-col'));
    expect(headers).toEqual(['agent', 'failure', 'runs', 'last']);
    const order = [...document.querySelectorAll('#adk-traces-pick-table tbody tr')].map((r) => r.getAttribute('data-agent'));
    expect(order).toEqual(['flaky_bot', 'healthy_bot', 'harbor_eval']);
    expect(document.querySelector('#adk-traces-pick-table-row-harbor_eval')?.getAttribute('aria-disabled')).toBe('true');
    expect(document.querySelector('#adk-traces-pick-table-row-harbor_eval [data-col="runs"]')!.textContent).toBe('–');
  });

  it('MonitoringPick renders 4 columns [Agent, Error rate, p95 latency, Requests] and pins per view without N+1 spend reads', async () => {
    const client = createFakeHubClient({
      transport: 'http',
      getSession: async () => session,
      listAgents: async () => ({
        schema: 'agents-list/v1',
        rows: [row('ok_agent', { env: 'prod' }), row('alert_agent', { env: 'prod', attention: 'Error rate 8% is over alert' })],
      }),
      getTraceSeries: async (agent) => ({
        schema: 'trace-series/v1',
        agent,
        env: 'prod',
        source: 'cloud_trace',
        since: '',
        until: '',
        bucket_seconds: 3600,
        tokens: true,
        complete: true,
        buckets: [
          {
            // Inside the 7-day window Home reads (`kpiWindows`), which the Monitoring pick now shares.
            start: new Date(Date.now() - 86_400_000).toISOString(),
            turns: 100,
            errors: agent === 'alert_agent' ? 8 : 1,
            p50_ms: 100,
            p95_ms: 350,
            input_tokens: 100,
            output_tokens: 50,
          },
        ],
      }),
    });

    renderWithHub(<MonitoringPick />, client);
    await waitFor(() => expect(document.querySelector('#adk-monitoring-pick-table-row-alert_agent [data-col="errorRate"]')!.textContent).toBe('8.0%'));
    const headers = [...document.querySelectorAll('#adk-monitoring-pick-table thead th')].map((h) => h.getAttribute('data-col'));
    expect(headers).toEqual(['agent', 'errorRate', 'p95', 'requests']);
    expect(document.querySelector('#adk-monitoring-pick-table-row-ok_agent [data-col="p95"]')!.textContent).toBe('350 ms');
    fireEvent.click(document.querySelector('[data-row-pin="ok_agent"]')!);
    const afterPin = [...document.querySelectorAll('#adk-monitoring-pick-table tbody tr')].map((r) => r.getAttribute('data-agent'));
    expect(afterPin).toEqual(['ok_agent', 'alert_agent']);
  });

  it('PlaygroundPick renders 3 columns [Agent, Runtime, Last activity] with zero N+1 listSessions fetches and disabled view-only rows', async () => {
    const listSessions = vi.fn();
    const client = createFakeHubClient({
      transport: 'http',
      getSession: async () => session,
      listAgents: async () => ({
        schema: 'agents-list/v1',
        rows: [
          row('local_agent', { target: 'local', env: undefined, state: 'linked', state_kind: 'local', stage: 'Build' }),
          row('cloud_agent', { target: 'cloud_run', env: 'prod', state: 'serving', you_can: ['view'] }),
        ],
      }),
      listSessions,
    });

    renderWithHub(<PlaygroundPick />, client);
    await waitFor(() => expect(document.querySelector('#adk-playground-pick-table')).toBeTruthy());
    const headers = [...document.querySelectorAll('#adk-playground-pick-table thead th')].map((h) => h.getAttribute('data-col'));
    expect(headers).toEqual(['agent', 'runtime', 'last']);
    expect(document.querySelector('#adk-playground-pick-table-row-cloud_agent')?.getAttribute('aria-disabled')).toBe('true');
    expect(listSessions).not.toHaveBeenCalled();
  });

  it('InspectorPick renders 4 columns [Agent, Model, Tools, Sub-agents] and disables non-local agents', async () => {
    const appInfoCalls: string[] = [];
    const info: HubInfo = {
      schema: 'hub-info/v1',
      api_version: 'v1',
      contract_version: '1.0',
      min_contract_version: '1.0',
      cli: { cli_version: '2.0.0', extensions: [] },
      runtimes: [
        { agent: 'live_local', reachable: true, routes: ['GET /apps/{app_name}/app-info'], harness: false, debug_trace: false },
        { agent: 'asleep_agent', reachable: false, routes: [], harness: false, debug_trace: false },
      ],
    };
    const client = createFakeHubClient({
      transport: 'http',
      getSession: async () => session,
      getInfo: async () => info,
      listAgents: async () => ({
        schema: 'agents-list/v1',
        rows: [
          row('live_local', { target: 'local', env: undefined, state: 'linked', state_kind: 'local', stage: 'Build', framework: 'ADK' }),
          row('asleep_agent', { target: 'cloud_run', env: 'prod', state: 'serving' }),
        ],
      }),
      listApps: async () => ['live_local'],
      getAppInfo: async (_target, app) => {
        appInfoCalls.push(app);
        return {
          name: app,
          rootAgentName: app,
          agents: {
            [app]: {
              name: app,
              tools: [{ functionDeclarations: [{ name: 'search_kb' }, { name: 'lookup_user' }] }],
              sub_agents: ['helper'],
            },
            helper: { name: 'helper', tools: [] },
          },
        };
      },
    });

    renderWithHub(<InspectorPick />, client);
    await waitFor(() => expect(document.querySelector('#adk-inspector-pick-table-row-live_local [data-col="tools"]')!.textContent).toBe('2'));
    const headers = [...document.querySelectorAll('#adk-inspector-pick-table thead th')].map((h) => h.getAttribute('data-col'));
    expect(headers).toEqual(['agent', 'model', 'tools', 'subAgents']);
    expect(appInfoCalls).toEqual(['live_local']);
    expect(document.querySelector('#adk-inspector-pick-table-row-live_local [data-col="subAgents"]')!.textContent).toBe('1');
    expect(document.querySelector('#adk-inspector-pick-table-row-asleep_agent')?.getAttribute('aria-disabled')).toBe('true');
    expect(document.querySelector('#adk-inspector-pick-table-row-asleep_agent [data-col="tools"]')!.textContent).toBe('–');
  });

  it('InspectorPick reads each same-name repo from its own runtime and never starts the other', async () => {
    const targets: unknown[] = [];
    const info: HubInfo = {
      schema: 'hub-info/v1',
      api_version: 'v1',
      contract_version: '1.0',
      min_contract_version: '1.0',
      cli: { cli_version: '2.0.0', extensions: [] },
      runtimes: [
        { agent: 'bot', repo: '/code/main', reachable: false, routes: [], harness: false, debug_trace: false },
        { agent: 'bot', repo: '/code/wt', reachable: true, routes: ['GET /apps/{app_name}/app-info'], harness: false, debug_trace: false },
      ],
    };
    const local = (repo: string) => row('bot', { target: 'local', env: undefined, state: 'linked', state_kind: 'local', stage: 'Build', framework: 'ADK', repo, where: repo });
    const client = createFakeHubClient({
      transport: 'http',
      getSession: async () => session,
      getInfo: async () => info,
      listAgents: async () => ({ schema: 'agents-list/v1', rows: [local('/code/main'), local('/code/wt')] }),
      listApps: async () => ['bot'],
      getAppInfo: async (target, app) => {
        targets.push(target);
        return { name: app, rootAgentName: app, agents: { [app]: { name: app, tools: [{ functionDeclarations: [{ name: 't' }] }] } } };
      },
    });
    renderWithHub(<InspectorPick />, client);
    await waitFor(() => expect(targets).toHaveLength(1));
    expect(targets).toEqual([{ agent: 'bot', repo: '/code/wt' }]);
  });

  it('InspectorPick shows a pending placeholder, not a dash, while the info read is out', async () => {
    const client = createFakeHubClient({
      transport: 'http',
      getSession: async () => session,
      getInfo: () => new Promise(() => {}),
      listAgents: async () => ({
        schema: 'agents-list/v1',
        rows: [row('live_local', { target: 'local', env: undefined, state: 'linked', state_kind: 'local', stage: 'Build', framework: 'ADK' })],
      }),
      listApps: async () => ['live_local'],
    });
    renderWithHub(<InspectorPick />, client);
    await waitFor(() => expect(document.querySelector('#adk-inspector-pick-table-row-live_local')).not.toBeNull());
    const tools = document.querySelector('#adk-inspector-pick-table-row-live_local [data-col="tools"]')!;
    expect(tools.querySelector('[data-pick-pending]')).not.toBeNull();
    expect(tools.textContent).toBe('');
  });

  it('guards one fact, one owner: a facet option counts exactly the rows whose cell shows it, and unavailable rows carry no facts ([one fact one owner])', async () => {
    const client = createFakeHubClient({
      transport: 'http',
      getSession: async () => session,
      listAgents: async () => ({
        schema: 'agents-list/v1',
        rows: [
          row('alpha', { env: 'prod', state: 'serving' }),
          // Serving in dev, failed in staging: its cell reads Failed, so it counts under Failed alone.
          row('canary', { env: 'dev', state: 'serving' }),
          row('canary', { env: 'staging', state: 'failed', state_kind: 'failed', attention: true }),
          row('local_only', { target: 'local', env: undefined, state: 'linked', state_kind: 'local', stage: 'Build' }),
          // An extension-only agent the page marks unavailable: no facts, no card, no option.
          { agent: 'ext_bot', target: 'substrate', env: 'prod', where: 'substrate', state: 'serving', state_kind: 'serving', you_can: ['view'], stage: 'Prod', extension: 'substrate', fleet: 'f1' },
        ],
      }),
    });
    const shown = () =>
      [...document.querySelectorAll('#adk-deployments-pick-table tbody tr')].map((tr) => ({
        agent: tr.getAttribute('data-agent'),
        status: tr.querySelector('[data-col="status"]')?.textContent?.trim(),
        envs: tr.querySelector('[data-col="envs"]')?.textContent?.trim(),
      }));
    renderWithHub(<DeploymentsPick />, client);
    await waitFor(() => expect(document.querySelector('#adk-deployments-pick-table-row-canary [data-col="status"]')?.textContent).toContain('Failed'));
    const all = shown();
    expect(all.find((r) => r.agent === 'ext_bot')).toMatchObject({ status: '–', envs: '–' });
    // canary's failed staging shows through Status only; Environments lists serving ones.
    expect(all.find((r) => r.agent === 'canary')?.envs).toBe('Development');
    // Active deployments = alpha and canary (each has a serving deployment); ext_bot counts nowhere.
    expect(document.querySelector('#adk-deployments-pick-kpis-active [data-acc-status-figure]')?.textContent).toContain('2');
    expect(document.querySelector('#adk-deployments-pick-kpis-failed [data-acc-status-figure]')?.textContent).toContain('1');
    expect(document.querySelector('#adk-deployments-pick-kpis-none [data-acc-status-figure]')?.textContent).toContain('1');
    cleanup();
    // Each Status option lands on exactly the rows whose cell reads its word (the old multi-valued facet put canary under Live too).
    for (const [param, word] of [
      ['live', 'Live'],
      ['failed', 'Failed'],
      ['none', 'Not deployed'],
    ] as const) {
      renderWithHub(<DeploymentsPick />, client, `/deployments?status=${param}`);
      await waitFor(() => expect(document.getElementById('adk-deployments-pick-table')).toBeTruthy());
      await waitFor(() => expect(shown().every((r) => r.agent === 'ext_bot' || r.status === word)).toBe(true));
      expect(shown().filter((r) => r.agent !== 'ext_bot').map((r) => r.agent).sort()).toEqual(
        all.filter((r) => r.status === word).map((r) => r.agent).sort(),
      );
      cleanup();
    }
  });

  it('renders strip-only Key metrics (no Edit button, no footers), then the table under its header a section below, on module Pick pages ([module pages], [table treatment])', async () => {
    const client = createFakeHubClient({
      transport: 'http',
      getSession: async () => session,
      listAgents: async () => ({
        schema: 'agents-list/v1',
        rows: [
          row('alpha', { env: 'prod', state: 'serving' }),
          row('beta', { env: 'dev', state: 'failed', state_kind: 'failed', attention: true }),
          row('local_only', { target: 'local', env: undefined, state: 'linked', state_kind: 'local', stage: 'Build' }),
        ],
      }),
    });

    renderWithHub(<DeploymentsPick />, client);
    await waitFor(() => expect(document.getElementById('adk-deployments-pick-kpis')).toBeTruthy());
    const modulePage = document.querySelector('[data-module-page="adk-deployments-pick"]');
    // The table has its own header ("Agents", its total, search), so Key metrics and it are two sections, 40px apart.
    expect(modulePage?.className).toContain('gap-10');
    // A list of agents takes Builder Home's words for the same set.
    expect(document.getElementById('adk-deployments-pick-agents-title')?.textContent).toBe(ACC_PICK_AGENTS);
    // Pick Key metrics never render an Edit button or card footers, Active deployments included.
    expect(document.getElementById('adk-deployments-pick-kpis-edit')).toBeNull();
    expect(document.querySelector('#adk-deployments-pick-kpis [data-acc-status-footer]')).toBeNull();
    // Active: 1 across 1 env (beta's only deployment failed), Failed deploys: 1, Not deployed: 1.
    expect(document.getElementById('adk-deployments-pick-kpis-active')?.textContent).toContain('1');
    expect(document.getElementById('adk-deployments-pick-kpis-active')?.textContent).toContain('in 1 env');
    expect(document.getElementById('adk-deployments-pick-kpis-failed')?.textContent).toContain('1');
    expect(document.getElementById('adk-deployments-pick-kpis-none')?.textContent).toContain('1');
  });

  it('MonitoringPick reads hub fleet-metrics per-agent Cloud Monitoring requests & header-matched p95 and excludes unlisted shadow services', async () => {
    const cmReq = { kind: 'measured' as const, source: 'cloud_monitoring', label: 'Requests · Cloud Monitoring' };
    const ctTurns = { kind: 'measured' as const, source: 'cloud_trace', label: 'Turns · Cloud Trace' };
    const unmeasuredTurns = { kind: 'unmeasured' as const, source: 'cloud_trace', label: 'Turns · Cloud Trace' };
    const traceReads: string[] = [];
    const agentMetricsReads: string[] = [];
    const client = createFakeHubClient({
      transport: 'http',
      getSession: async () => session,
      listAgents: async () => ({
        schema: 'agents-list/v1',
        rows: [
          row('pirate-r7b-86cf', { env: 'dev', state: 'serving' }),
          row('acc-design-agent', { env: 'dev', target: 'agent_runtime', state: 'serving' }),
          row('icon-motion-agent', { env: 'dev', target: 'agent_runtime', state: 'serving' }),
          row('github', { env: 'dev', state: 'serving' }),
          row('demo-adk-workflow', { env: 'dev', state: 'serving' }),
          row('idle-local', { target: 'local', env: undefined, state: 'linked', state_kind: 'local', stage: 'Build' }),
          row('shadow-svc-1', { env: 'dev', state: 'unlisted', state_kind: 'unlisted' }),
          row('shadow-svc-2', { env: 'dev', state: 'unlisted', state_kind: 'unlisted' }),
        ],
      }),
      getFleetMetrics: async () => ({
        schema: 'fleet-metrics/v1',
        range: '7d',
        start: '2026-11-20T00:00:00Z',
        end: '2026-11-27T00:00:00Z',
        display_latency_id: 'latency_p95',
        metrics: [
          { id: 'active_deployments', label: 'Active deployments', unit: 'agents', kind: 'stock', value: 5, basis: { kind: 'measured', source: 'catalog' }, coverage: { measured: 6, in_scope: 6 } },
          { id: 'requests', label: 'Requests', unit: 'count', kind: 'count', value: 225, basis: cmReq, coverage: { measured: 5, in_scope: 5 } },
          { id: 'error_rate', label: 'Error rate', unit: 'ratio', kind: 'ratio', value: 0, basis: cmReq, coverage: { measured: 5, in_scope: 5 } },
          { id: 'latency_p95', label: 'Request p95 latency', unit: 'ms', kind: 'percentile', value: 14841.9, basis: cmReq, coverage: { measured: 5, in_scope: 5 } },
          { id: 'turn_latency_p95', label: 'p95 latency', unit: 'ms', kind: 'percentile', value: 208000, basis: ctTurns, coverage: { measured: 2, in_scope: 5 } },
        ],
        agents: [
          {
            agent: 'pirate-r7b-86cf',
            env: 'dev',
            target: 'cloud_run',
            display_latency_id: 'latency_p95',
            values: {
              requests: { value: 14, basis: cmReq },
              error_rate: { value: 0, basis: cmReq },
              latency_p95: { value: 7016.3, basis: cmReq },
              turn_latency_p95: { value: null, basis: unmeasuredTurns },
            },
          },
          {
            agent: 'acc-design-agent',
            env: 'dev',
            target: 'agent_runtime',
            display_latency_id: 'turn_latency_p95',
            values: {
              requests: { value: 24, basis: cmReq },
              error_rate: { value: 0, basis: cmReq },
              latency_p95: { value: 211600, basis: cmReq },
              turn_latency_p95: { value: 211600, basis: ctTurns },
            },
          },
          {
            agent: 'icon-motion-agent',
            env: 'dev',
            target: 'agent_runtime',
            display_latency_id: 'latency_p95',
            values: {
              requests: { value: 14, basis: cmReq },
              error_rate: { value: 0, basis: cmReq },
              latency_p95: { value: 54067.2, basis: cmReq },
              turn_latency_p95: { value: null, basis: unmeasuredTurns },
            },
          },
          {
            agent: 'github',
            env: 'dev',
            target: 'cloud_run',
            display_latency_id: 'latency_p95',
            values: {
              requests: { value: 62, basis: cmReq },
              error_rate: { value: 0, basis: cmReq },
              latency_p95: { value: 1200, basis: cmReq },
              turn_latency_p95: { value: null, basis: unmeasuredTurns },
            },
          },
          {
            agent: 'demo-adk-workflow',
            env: 'dev',
            target: 'cloud_run',
            display_latency_id: 'turn_latency_p95',
            values: {
              requests: { value: 0, basis: cmReq },
              error_rate: { value: null, basis: cmReq },
              latency_p95: { value: null, basis: cmReq },
              turn_latency_p95: { value: null, basis: unmeasuredTurns },
            },
          },
        ],
        notes: [],
      }),
      getTraceSeries: async (agent) => {
        traceReads.push(agent);
        return { schema: 'trace-series/v1', agent, env: 'dev', source: 'bigquery', since: '', until: '', bucket_seconds: 86400, tokens: true, complete: true, buckets: [] };
      },
      getAgentMetrics: async (agent) => {
        agentMetricsReads.push(agent);
        return { schema: 'deployment-metrics/v1', agent, range: '1d', start: '', end: '', bucket_seconds: 900, summaries: [], charts: [] };
      },
    });

    renderWithHub(<MonitoringPick />, client);
    await waitFor(() =>
      expect(document.querySelector('#adk-monitoring-pick-table-row-pirate-r7b-86cf [data-col="p95"]')?.textContent).toBe('7.0 s'),
    );

    // Only listed agents appear (6, not 8 with unlisted shadow services).
    const renderedAgents = [...document.querySelectorAll('#adk-monitoring-pick-table tbody tr')].map((r) => r.getAttribute('data-agent'));
    expect(renderedAgents).toHaveLength(6);
    expect(renderedAgents).not.toContain('shadow-svc-1');
    expect(renderedAgents).not.toContain('shadow-svc-2');

    // Header cards agree with Home: Requests 225, Request p95 latency 14.8 s, and Agents monitored reads coverage (5 of 5 active deployments, including 0-request demo-adk-workflow).
    expect(document.querySelector('#adk-monitoring-pick-kpis-requests [data-acc-status-figure]')?.textContent).toBe('225');
    expect(document.querySelector('#adk-monitoring-pick-kpis-errors [data-acc-status-figure]')?.textContent).toBe('0%');
    expect(document.querySelector('#adk-monitoring-pick-kpis-latency')?.textContent).toContain('Request p95 latency');
    expect(document.querySelector('#adk-monitoring-pick-kpis-latency [data-acc-status-figure]')?.textContent).toBe('14.8 s');
    expect(document.querySelector('#adk-monitoring-pick-kpis-agents [data-acc-status-figure]')?.textContent).toBe('5');
    expect(document.querySelector('#adk-monitoring-pick-kpis-agents')?.textContent).toContain('of 5 agents');

    // Table rows read Cloud Monitoring requests & matching p95 from hub readings, never BigQuery turns or empty dashes.
    expect(document.querySelector('#adk-monitoring-pick-table-row-pirate-r7b-86cf [data-col="requests"]')?.textContent).toBe('14');
    expect(document.querySelector('#adk-monitoring-pick-table-row-acc-design-agent [data-col="p95"]')?.textContent).toBe('211.6 s');
    expect(document.querySelector('#adk-monitoring-pick-table-row-icon-motion-agent [data-col="p95"]')?.textContent).toBe('54.1 s');
    expect(document.querySelector('#adk-monitoring-pick-table-row-github [data-col="requests"]')?.textContent).toBe('62');
    expect(document.querySelector('#adk-monitoring-pick-table-row-github [data-col="p95"]')?.textContent).toBe('1.2 s');
    expect(traceReads).toEqual([]);
    expect(agentMetricsReads).toEqual([]);
  });

  it('TracesPick excludes unlisted shadow services and counts only listed agents', async () => {
    const listedTraceCalls: string[] = [];
    const client = createFakeHubClient({
      transport: 'http',
      getSession: async () => session,
      listAgents: async () => ({
        schema: 'agents-list/v1',
        rows: [
          row('pirate-r9', { env: 'dev', state: 'serving' }),
          row('guide-e2e', { env: 'dev', state: 'serving' }),
          row('shadow-unlisted-1', { env: 'dev', state: 'unlisted', state_kind: 'unlisted' }),
          row('shadow-unlisted-2', { env: 'dev', state: 'unlisted', state_kind: 'unlisted' }),
        ],
      }),
      listTraces: async (agent) => {
        listedTraceCalls.push(agent);
        if (agent === 'guide-e2e') {
          return {
            schema: 'trace-list/v1',
            agent,
            env: 'dev',
            source: 'cloud_trace',
            content_captured: false,
            bigquery_provisioned: false,
            traces: [],
            notes: ['guide-e2e catalog entry is missing.'],
          };
        }
        return {
          schema: 'trace-list/v1',
          agent,
          env: 'dev',
          source: 'bigquery',
          content_captured: true,
          bigquery_provisioned: true,
          traces: [
            { id: 't1', start: '2026-11-28T04:00:00Z', duration_ms: 4200, status: 'ok', source: 'deployed' },
          ],
        };
      },
    });

    renderWithHub(<TracesPick />, client);
    await waitFor(() =>
      expect(document.querySelector('#adk-traces-pick-table-row-pirate-r9 [data-col="runs"]')?.textContent).toBe('1'),
    );
    const renderedAgents = [...document.querySelectorAll('#adk-traces-pick-table tbody tr')].map((r) => r.getAttribute('data-agent'));
    expect(renderedAgents.sort()).toEqual(['guide-e2e', 'pirate-r9']);
    expect(listedTraceCalls.sort()).toEqual(['guide-e2e', 'pirate-r9']);
    expect(document.querySelector('#adk-traces-pick-kpis-agents [data-acc-status-figure]')?.textContent).toBe('1');
    expect(document.querySelector('#adk-traces-pick-kpis-agents')?.textContent).toContain('of 2 agents');
  });

  it('TracesPick does not auto-retry 429 rate_limited responses and enables Retry once retry_after_ms elapses', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let attempts = 0;
    const client = createFakeHubClient({
      transport: 'http',
      getSession: async () => session,
      listAgents: async () => ({
        schema: 'agents-list/v1',
        rows: [row('rate-bot', { env: 'dev', state: 'serving' })],
      }),
      listTraces: async (agent) => {
        attempts += 1;
        if (attempts === 1) {
          throw new HubError('Cloud Trace read quota is used up.', 429, 'rate_limited', { retry_after_ms: 5_000 });
        }
        return {
          schema: 'trace-list/v1',
          agent,
          env: 'dev',
          source: 'cloud_trace',
          content_captured: false,
          bigquery_provisioned: false,
          traces: [
            { id: 't1', start: '2026-11-28T04:00:00Z', duration_ms: 1200, status: 'ok', source: 'deployed' },
            { id: 't2', start: '2026-11-28T03:00:00Z', duration_ms: 1500, status: 'ok', source: 'deployed' },
          ],
        };
      },
    });

    renderWithHub(<TracesPick />, client, ROUTES.DEV_TOOLS_ADK_TRACES);
    await waitFor(() =>
      expect(document.querySelector('#adk-traces-pick-table-row-rate-bot')?.getAttribute('data-row-error')).toBe('true'),
    );
    expect(attempts).toBe(1);
    const retryBtn = document.getElementById('adk-traces-pick-table-row-rate-bot-retry') as HTMLButtonElement;
    expect(retryBtn.disabled).toBe(true);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000);
    });
    expect(retryBtn.disabled).toBe(false);
    expect(attempts).toBe(1);
    fireEvent.click(retryBtn);
    await waitFor(() =>
      expect(document.querySelector('#adk-traces-pick-table-row-rate-bot [data-col="runs"]')?.textContent).toBe('2'),
    );
    expect(attempts).toBe(2);
  });

  it('TracesPick settles 429 errors without auto-retrying and clears aria-busy', async () => {
    let attempts = 0;
    const client = createFakeHubClient({
      transport: 'http',
      getSession: async () => session,
      listAgents: async () => ({
        schema: 'agents-list/v1',
        rows: [row('always-429', { env: 'dev', state: 'serving' })],
      }),
      listTraces: async () => {
        attempts += 1;
        throw new HubError('Cloud Trace read quota is used up.', 429, 'rate_limited', { retry_after_ms: 5000 });
      },
    });

    renderWithHub(<TracesPick />, client, ROUTES.DEV_TOOLS_ADK_TRACES);
    await waitFor(() =>
      expect(document.querySelector('#adk-traces-pick-table-row-always-429')?.getAttribute('data-row-error')).toBe('true'),
    );
    expect(document.querySelector('#adk-traces-pick-table-row-always-429')?.getAttribute('aria-busy')).toBeNull();
    expect(attempts).toBe(1);
  });

  it('TracesPick marks queued rows with aria-busy and loading skeletons and prioritizes visible rows', async () => {
    const requested: Array<{ agent: string; priority?: boolean }> = [];
    const resolvers = new Map<string, (doc: TraceListDoc) => void>();
    const client = createFakeHubClient({
      transport: 'http',
      getSession: async () => session,
      listAgents: async () => ({
        schema: 'agents-list/v1',
        rows: [
          row('alpha', { env: 'dev', state: 'serving' }),
          row('beta', { env: 'dev', state: 'serving' }),
        ],
      }),
      listTraces: (agent, query) => {
        requested.push({ agent, priority: query?.priority });
        return new Promise<TraceListDoc>((resolve) => {
          resolvers.set(agent, resolve);
        });
      },
    });

    renderWithHub(<TracesPick />, client);

    await waitFor(() => {
      const alphaRow = document.querySelector('#adk-traces-pick-table-row-alpha');
      expect(alphaRow?.getAttribute('aria-busy')).toBe('true');
      expect(alphaRow?.getAttribute('data-row-pending')).toBe('true');
      expect(alphaRow?.querySelector('[data-pick-pending]')).not.toBeNull();
      expect(alphaRow?.querySelector('[data-pick-pending][role="status"]')).toBeNull();
    });
    // One mounted status region for the table while rows load, never one per row.
    const rowStatus = document.getElementById('adk-traces-pick-rows-loading')!;
    expect(rowStatus).not.toBeNull();
    expect(rowStatus.getAttribute('role')).toBe('status');
    expect(rowStatus.getAttribute('aria-label')).toBeNull();
    expect(rowStatus.textContent).toBe(ADK_HOME_LOADING);
    expect(screen.getAllByRole('status').filter((el) => el.textContent === ADK_HOME_LOADING)).toHaveLength(1);
    expect(requested.every((r) => r.priority === true)).toBe(true);

    resolvers.get('alpha')!({
      schema: 'trace-list/v1',
      agent: 'alpha',
      env: 'dev',
      source: 'cloud_trace',
      content_captured: false,
      bigquery_provisioned: false,
      traces: [{ id: 't1', start: '2026-11-28T04:00:00Z', duration_ms: 800, status: 'ok', source: 'deployed' }],
    });
    await waitFor(() => {
      const alphaRow = document.querySelector('#adk-traces-pick-table-row-alpha');
      expect(alphaRow?.getAttribute('aria-busy')).toBeNull();
      expect(alphaRow?.getAttribute('data-row-pending')).toBeNull();
      expect(alphaRow?.querySelector('[data-col="runs"]')?.textContent).toBe('1');
    });
    // beta is still queued and keeps its per-row loading skeleton under the one table status.
    const betaRow = document.querySelector('#adk-traces-pick-table-row-beta');
    expect(betaRow?.getAttribute('aria-busy')).toBe('true');
    expect(betaRow?.querySelector('[data-pick-pending]')).not.toBeNull();
    expect(betaRow?.querySelector('[data-pick-pending][role="status"]')).toBeNull();
    expect(rowStatus.textContent).toBe(ADK_HOME_LOADING);
    expect(screen.getAllByRole('status').filter((el) => el.textContent === ADK_HOME_LOADING)).toHaveLength(1);

    // Once all rows settle, the status region stays mounted with empty text.
    resolvers.get('beta')!({
      schema: 'trace-list/v1',
      agent: 'beta',
      env: 'dev',
      source: 'cloud_trace',
      content_captured: false,
      bigquery_provisioned: false,
      traces: [],
    });
    await waitFor(() => {
      expect(document.getElementById('adk-traces-pick-rows-loading')?.textContent).toBe('');
    });
  });

  it('TracesPick bounds per-agent listTraces fan-out to 3 in flight through HttpHubClient.traceListGate', async () => {
    let active = 0;
    let peak = 0;
    const pending: Array<{ agent: string; resolve: () => void }> = [];
    const agents = Array.from({ length: 8 }, (_, i) => `agent-${i}`);
    const jsonResp = (body: unknown) =>
      new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });

    const fetchImpl = vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/session')) return Promise.resolve(jsonResp(session));
      if (url.includes('/agents?')) {
        return Promise.resolve(
          jsonResp({
            schema: 'agents-list/v1',
            rows: agents.map((a) => row(a, { env: 'dev', state: 'serving' })),
          }),
        );
      }
      if (url.endsWith('/agents')) {
        return Promise.resolve(
          jsonResp({
            schema: 'agents-list/v1',
            rows: agents.map((a) => row(a, { env: 'dev', state: 'serving' })),
          }),
        );
      }
      const match = url.match(/\/agents\/([^/]+)\/traces/);
      if (match) {
        const agent = decodeURIComponent(match[1]!);
        active += 1;
        peak = Math.max(peak, active);
        return new Promise<Response>((resolve) => {
          pending.push({
            agent,
            resolve: () => {
              active -= 1;
              resolve(
                jsonResp({
                  schema: 'trace-list/v1',
                  agent,
                  env: 'dev',
                  source: 'cloud_trace',
                  content_captured: false,
                  bigquery_provisioned: false,
                  traces: [],
                }),
              );
            },
          });
        });
      }
      return Promise.resolve(jsonResp({}));
    });

    const client = new HttpHubClient('/api/v1', fetchImpl as unknown as typeof fetch);
    renderWithHub(<TracesPick />, client, ROUTES.DEV_TOOLS_ADK_TRACES);
    await waitFor(() => expect(pending.length).toBe(3));
    expect(peak).toBe(3);

    while (pending.length > 0) {
      const next = pending.shift()!;
      await act(async () => {
        next.resolve();
        await new Promise((r) => setTimeout(r, 0));
      });
    }

    await waitFor(() => {
      expect(document.getElementById('adk-traces-pick-rows-loading')?.textContent).toBe('');
    });
    expect(peak).toBe(3);
  });

  it('TracesPick shows countdown and disabled Retry on 429, immediate Retry on other errors, accessible error details, and polite settled announcement', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const attempts = new Map<string, number>();
    let allowQuotaAgent = false;
    const client = createFakeHubClient({
      transport: 'http',
      getSession: async () => session,
      listAgents: async () => ({
        schema: 'agents-list/v1',
        rows: [
          row('pirate', { env: 'dev', state: 'serving' }),
          row('github', { env: 'dev', state: 'serving' }),
          row('broken-bot', { env: 'dev', state: 'serving' }),
        ],
      }),
      listTraces: async (agent) => {
        attempts.set(agent, (attempts.get(agent) ?? 0) + 1);
        if (agent === 'pirate') {
          return {
            schema: 'trace-list/v1',
            agent,
            env: 'dev',
            source: 'cloud_trace',
            content_captured: false,
            bigquery_provisioned: false,
            traces: [{ id: 't1', start: '2026-11-28T04:00:00Z', duration_ms: 800, status: 'ok', source: 'deployed' }],
          };
        }
        if (agent === 'github' && !allowQuotaAgent) {
          throw new HubError('Cloud Trace quota exceeded; try again shortly.', 429, 'rate_limited', {
            retry_after_ms: 15_000,
          });
        }
        if (agent === 'github' && allowQuotaAgent) {
          return {
            schema: 'trace-list/v1',
            agent,
            env: 'dev',
            source: 'cloud_trace',
            content_captured: false,
            bigquery_provisioned: false,
            traces: [
              { id: 'g1', start: '2026-11-28T05:00:00Z', duration_ms: 500, status: 'ok', source: 'deployed' },
              { id: 'g2', start: '2026-11-28T04:30:00Z', duration_ms: 600, status: 'error', source: 'deployed' },
            ],
          };
        }
        throw new HubError('Backend unavailable', 400, 'bad_param');
      },
    });

    renderWithHub(<TracesPick />, client, ROUTES.DEV_TOOLS_ADK_TRACES);

    await waitFor(() => {
      const githubRow = document.querySelector('#adk-traces-pick-table-row-github');
      const brokenRow = document.querySelector('#adk-traces-pick-table-row-broken-bot');
      expect(githubRow?.getAttribute('data-row-error')).toBe('true');
      expect(brokenRow?.getAttribute('data-row-error')).toBe('true');
    });

    // Zero automatic retries on 429.
    expect(attempts.get('github')).toBe(1);

    const githubRow = document.querySelector('#adk-traces-pick-table-row-github')!;
    expect(githubRow.getAttribute('aria-busy')).toBeNull();
    expect(githubRow.querySelector('[data-pick-pending]')).toBeNull();
    expect(githubRow.textContent).toContain('Rate limited, retry in 15s');

    // Error detail is wired via aria-describedby and keyboard-focusable trigger.
    const githubDetailId = githubRow.getAttribute('aria-describedby')!;
    expect(githubDetailId).toBe('adk-traces-pick-table-row-github-error-detail');
    expect(document.getElementById(githubDetailId)?.textContent).toBe('Cloud Trace quota exceeded; try again shortly.');
    const focusableTrigger = githubRow.querySelector('[data-pick-row-error] [tabindex="0"]');
    expect(focusableTrigger).not.toBeNull();
    expect(focusableTrigger?.getAttribute('aria-describedby')).toContain(githubDetailId);

    // 429 Retry button stays disabled while retry_after_ms counts down; non-429 Retry is enabled immediately.
    const githubRetryBtn = document.getElementById('adk-traces-pick-table-row-github-retry') as HTMLButtonElement;
    const brokenRetryBtn = document.getElementById('adk-traces-pick-table-row-broken-bot-retry') as HTMLButtonElement;
    expect(githubRetryBtn.disabled).toBe(true);
    expect(brokenRetryBtn.disabled).toBe(false);

    const brokenRow = document.querySelector('#adk-traces-pick-table-row-broken-bot')!;
    expect(brokenRow.getAttribute('aria-busy')).toBeNull();
    expect(brokenRow.querySelector('[data-pick-pending]')).toBeNull();
    expect(brokenRow.textContent).toContain('Could not read traces');

    // One polite live region announces settled failures.
    const errorStatus = document.getElementById('adk-traces-pick-rows-error')!;
    expect(errorStatus.getAttribute('role')).toBe('status');
    expect(errorStatus.getAttribute('aria-live')).toBe('polite');
    expect(errorStatus.textContent).toBe('Could not read 2 agents.');

    // Totals say how many attempted agents could not be read.
    const agentsCard = document.querySelector('#adk-traces-pick-kpis-agents')!;
    expect(agentsCard.querySelector('[data-acc-status-figure]')?.textContent).toBe('1');
    expect(agentsCard.textContent).toContain('of 3 agents, 2 could not be read');

    // Countdown ticks down each second and keeps Retry disabled until 15s elapse.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000);
    });
    expect(githubRow.textContent).toContain('Rate limited, retry in 14s');
    expect(githubRetryBtn.disabled).toBe(true);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(14_000);
    });
    expect(githubRetryBtn.disabled).toBe(false);
    expect(githubRow.textContent).toContain('Rate limited');
    expect(githubRow.textContent).not.toContain('retry in');

    // Clicking Retry on github retries only github, does not navigate away, and updates the row, totals, and announcement.
    allowQuotaAgent = true;
    fireEvent.click(githubRetryBtn);

    expect(screen.getByTestId('where').textContent).toBe(ROUTES.DEV_TOOLS_ADK_TRACES);
    await waitFor(() => {
      expect(document.querySelector('#adk-traces-pick-table-row-github [data-col="runs"]')?.textContent).toBe('2');
    });
    expect(document.querySelector('#adk-traces-pick-table-row-github')?.getAttribute('data-row-error')).toBeNull();
    expect(agentsCard.querySelector('[data-acc-status-figure]')?.textContent).toBe('2');
    expect(agentsCard.textContent).toContain('of 3 agents, 1 could not be read');
    expect(errorStatus.textContent).toBe('Could not read 1 agent.');
  });

  it('AgentPickPage still renders rowError and Retry when only the Agent column is shown', () => {
    const onRetry = vi.fn();
    renderWithHub(
      <AgentPickPage
        id="single-col-pick"
        title={ADK_NAV_TRACES}
        agents={groupFor([row('solo', { env: 'dev', state: 'serving' })])}
        columns={[]}
        rowError={() => ({
          label: 'Could not read traces',
          detail: 'Backend unavailable',
          tone: 'error',
          retryText: 'Retry',
          retryLabel: 'Retry reading traces for solo',
          onRetry,
        })}
      />,
    );
    const soloRow = document.querySelector('#single-col-pick-table-row-solo')!;
    expect(soloRow.getAttribute('data-row-error')).toBe('true');
    expect(soloRow.textContent).toContain('solo');
    expect(soloRow.textContent).toContain('Could not read traces');
    const retryBtn = document.getElementById('single-col-pick-table-row-solo-retry') as HTMLButtonElement;
    expect(retryBtn).not.toBeNull();
    fireEvent.click(retryBtn);
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('traceReadErrorOf normalizes 429 retry_after_ms and generic failures', () => {
    expect(traceReadErrorOf(null)).toBeNull();
    expect(
      traceReadErrorOf(new HubError('Too many trace reads at once.', 429, 'rate_limited', { retry_after_ms: 5000 })),
    ).toEqual({
      rateLimited: true,
      retryAfterMs: 5000,
      message: 'Too many trace reads at once.',
    });
    expect(traceReadErrorOf(new HubError('Rate limited.', 429, 'rate_limited'))).toEqual({
      rateLimited: true,
      message: 'Rate limited.',
    });
    expect(traceReadErrorOf(new Error('Network down'))).toEqual({
      rateLimited: false,
      message: 'Network down',
    });
  });

  it('PickRowErrorContent enables Retry even if retryAtMs already elapsed before the effect runs', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000);
    const baseErr: PickRowError = {
      label: 'Rate limited',
      detail: 'Cloud Trace quota exceeded.',
      tone: 'warning',
      retryText: 'Retry',
      retryLabel: 'Retry reading traces',
      onRetry: vi.fn(),
    };
    const { rerender } = render(
      <ThemeProvider>
        <PickRowErrorContent id="pick-err-elapsed" err={{ ...baseErr, retryAtMs: 1_500 }} />
      </ThemeProvider>,
    );
    const btn = document.getElementById('pick-err-elapsed-retry') as HTMLButtonElement;
    expect(btn.disabled).toBe(true);

    // Advance clock past a new retryAtMs before its effect runs while `now` state is still 1000.
    vi.setSystemTime(1_600);
    rerender(
      <ThemeProvider>
        <PickRowErrorContent id="pick-err-elapsed" err={{ ...baseErr, retryAtMs: 1_550 }} />
      </ThemeProvider>,
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(btn.disabled).toBe(false);
  });

  it('PickRowErrorContent reschedules when setTimeout wakes slightly before retryAtMs', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000);
    const nowSpy = vi.spyOn(Date, 'now');
    const baseErr: PickRowError = {
      label: 'Rate limited',
      detail: 'Cloud Trace quota exceeded.',
      tone: 'warning',
      retryText: 'Retry',
      retryLabel: 'Retry reading traces',
      onRetry: vi.fn(),
    };
    render(
      <ThemeProvider>
        <PickRowErrorContent id="pick-err-early" err={{ ...baseErr, retryAtMs: 1_080 }} />
      </ThemeProvider>,
    );
    const btn = document.getElementById('pick-err-early-retry') as HTMLButtonElement;
    expect(btn.disabled).toBe(true);

    // Simulate an early timer wakeup 2ms before retryAtMs.
    nowSpy.mockReturnValueOnce(1_078);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(80);
    });
    expect(btn.disabled).toBe(true);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2);
    });
    expect(btn.disabled).toBe(false);
  });
});
