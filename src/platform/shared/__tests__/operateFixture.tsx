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

// A HubClient test double for the Ship and Operate pages' tests: every agent's
// deployments list carries its own family (matchesApp) and the rest of the
// project (other agents' families, not matched), and every read is recorded so
// a test can prove a page only queried its own agent.
import React from 'react';
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import type { AgentRow, DeploymentMetricsDoc, HubClient } from '../../../hub/index.ts';
import { createFakeHubClient } from '../../../hub/testing/index.ts';
import { PlatformQueryProvider } from '../../query/index.ts';
import type { Deployment, MetricsRange, MetricsResponse } from '../../core/adkTypes.ts';

export function metricsResponseToDoc(
  res: MetricsResponse,
  agent = 'agent',
  range: DeploymentMetricsDoc['range'] = '1d',
): DeploymentMetricsDoc {
  return {
    schema: 'deployment-metrics/v1',
    agent,
    range,
    start: res.start,
    end: res.end,
    bucket_seconds: res.bucketSeconds,
    ...(res.consoleUrl ? { console_url: res.consoleUrl } : {}),
    summaries: res.summaries.map((s) => ({
      id: s.id,
      label: s.label,
      unit: s.unit,
      value: s.value ?? null,
      ...(s.detail !== undefined ? { detail: s.detail } : {}),
      ...(s.rate !== undefined ? { rate: s.rate } : {}),
      ...(s.previousRate !== undefined ? { previous_rate: s.previousRate } : {}),
    })),
    charts: res.charts.map((c) => ({
      id: c.id,
      title: c.title,
      unit: c.unit,
      kind: c.kind,
      ...(c.error !== undefined ? { error: c.error } : {}),
      series: c.series.map((ser) => ({
        name: ser.name,
        color: ser.color,
        points: ser.points.map((p) => ({ time: p.time, value: p.value ?? null })),
      })),
    })),
  };
}

export const AGENTS = ['billing_assistant', 'gear_advisor', 'docs_qa_bot'];

const deployment = (app: string, suffix: string, target: Deployment['target'], state: Deployment['state'], matchesApp: boolean): Deployment => ({
  id: `${app}-${suffix}`,
  target,
  region: 'us-central1',
  project: 'p',
  resourceName: `projects/p/locations/us-central1/${target === 'agent_runtime' ? 'reasoningEngines' : 'services'}/${app}-${suffix}`,
  displayName: `${app}_${suffix}`,
  state,
  labels: {},
  matchesApp,
});

const family = (app: string, mine: boolean): Deployment[] => [
  deployment(app, 'run', 'cloud_run', 'ready', mine),
  deployment(app, 'engine', 'agent_runtime', 'ready', mine),
  deployment(app, 'canary', 'agent_runtime', 'updating', mine),
];

/** One agent's list: its family first, then everything else in the project. */
export const deploymentsFor = (app: string) => [...family(app, true), ...AGENTS.filter((a) => a !== app).flatMap((a) => family(a, false))];

export interface OperateCall {
  kind: 'sessions' | 'logs' | 'metrics';
  agent: string;
  deploymentId: string;
  env?: string;
  range?: MetricsRange;
  /** The hub's window (`ReadQuery` since and until), as the page's time range asked for it. */
  since?: string;
  until?: string;
}

export const operateCalls: OperateCall[] = [];

function buildAgentRows(): AgentRow[] {
  const local: AgentRow[] = ['billing_assistant', 'gear_advisor'].map((agent) => ({
    agent,
    target: 'local',
    state: 'ready',
    state_kind: 'local',
    where: 'local',
    you_can: ['build', 'eval', 'deploy'],
    stage: 'Build',
  }));
  const deployed: AgentRow[] = AGENTS.flatMap((agent) =>
    family(agent, true).map(
      (d) =>
        ({
          agent,
          env: d.id.slice(`${agent}-`.length),
          target: d.target,
          state: d.state,
          state_kind: d.state === 'failed' ? 'failed' : d.state === 'updating' ? 'updating' : 'serving',
          where: 'p / us-central1',
          you_can: ['view', 'chat'],
          stage: 'Prod',
          id: d.id,
          project: d.project,
          region: d.region,
          resource: d.resourceName,
          display_name: d.displayName,
        }) as unknown as AgentRow,
    ),
  );
  return [...local, ...deployed];
}

let currentOperateClient: HubClient | null = null;

export const getOperateHubClient = (): HubClient => (currentOperateClient ??= createFakeHubClient());

export const withOperateClient = (client: HubClient | null): void => {
  currentOperateClient = client;
};

export function stubOperateBackend(options?: {
  useDefaultMetrics?: boolean;
  getAgentMetrics?: HubClient['getAgentMetrics'];
}): HubClient {
  operateCalls.length = 0;
  const rows = buildAgentRows();
  const client = createFakeHubClient({
    listAgents: async () => ({ schema: 'agents-list/v1', rows, notes: [] }),
    listTraces: async (agent, opts) => {
      const deploymentId = `${agent}-${opts?.env ?? 'engine'}`;
      operateCalls.push({ kind: 'sessions', agent, deploymentId, env: opts?.env, since: opts?.since, until: opts?.until });
      return {
        schema: 'trace-list/v1',
        agent,
        source: 'cloud_trace',
        content_captured: true,
        bigquery_provisioned: true,
        traces: [
          // The hub's real fields (trace-list/v1): one entry per trace, no user.
          { id: `${deploymentId}-t1`, session_id: `${deploymentId}-s1`, start: new Date().toISOString(), status: 'ok', source: 'deployed', steps: 4, duration_ms: 1200, title: 'Show my charges' },
          { id: `${deploymentId}-t2`, session_id: `${deploymentId}-s2`, start: new Date().toISOString(), status: 'ok', source: 'deployed', steps: 2, duration_ms: 800, title: 'Refund for someone else' },
        ],
      };
    },
    listLogs: async (agent, opts) => {
      const deploymentId = `${agent}-${opts?.env ?? 'run'}`;
      operateCalls.push({ kind: 'logs', agent, deploymentId, env: opts?.env, since: opts?.since, until: opts?.until });
      return {
        schema: 'deployments-logs/v1',
        agent,
        consoleUrl: 'https://console.cloud.google.com/logs',
        entries: [
          {
            id: `${deploymentId}-l1`,
            timestamp: new Date().toISOString(),
            severity: 'INFO',
            log: 'stdout',
            message: `log of ${deploymentId}`,
          },
        ],
      };
    },
    ...(options?.useDefaultMetrics
      ? {}
      : {
          getAgentMetrics:
            options?.getAgentMetrics ??
            (async (agent, opts) => {
              const deploymentId = `${agent}-${opts?.env ?? 'run'}`;
              const range = (opts?.range ?? '1d') as MetricsRange;
              operateCalls.push({ kind: 'metrics', agent, deploymentId, env: opts?.env, range });
              return {
                schema: 'deployment-metrics/v1',
                agent,
                range,
                start: '2026-11-01T00:00:00Z',
                end: '2026-11-02T00:00:00Z',
                bucket_seconds: 900,
                summaries: [{ id: 'requests', label: 'Requests', value: 10, unit: 'requests' }],
                charts: [],
              };
            }),
        }),
  });
  currentOperateClient = client;
  return client;
}

export function resetOperateBackend() {
  operateCalls.length = 0;
  currentOperateClient = null;
}

export const renderOperate = (path: string, ui: React.ReactNode, client?: HubClient) =>
  render(
    <ThemeProvider>
      <PlatformQueryProvider
        client={client ?? currentOperateClient ?? undefined}
        queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter>
      </PlatformQueryProvider>
    </ThemeProvider>,
  );
