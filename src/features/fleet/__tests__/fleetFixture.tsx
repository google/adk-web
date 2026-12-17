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

// A shared backend stub for the fleet pages' tests: three local agents on adk
// web, each agent's deployments on its deployments list, each one's metrics,
// and a connected Cloud project. `family` gives every agent the same four
// deployments (for the planner's mechanics); `story` gives each the lifecycle
// the cloud mock seeds (adk-backend/mock-cloud/stories.mjs).
import React from 'react';
import { render } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import type { AgentRow, HubClient } from '../../../hub/index.ts';
import { createFakeHubClient } from '../../../hub/testing/index.ts';
import { PlatformQueryProvider } from '../../../platform/query/index.ts';
import { metricsResponseToDoc } from '../../../platform/shared/__tests__/operateFixture.tsx';
import type { Deployment, MetricsRange, MetricsResponse } from '../../../platform/core/adkTypes.ts';
import type { FleetMetrics } from '../../../platform/fleet/fleetModel.ts';

export const LOCAL_APPS = ['billing_assistant', 'gear_advisor', 'support_agent'];

export const deployment = (id: string, name: string, target: Deployment['target'], state: Deployment['state'], matchesApp = true): Deployment => ({
  id,
  target,
  region: 'us-central1',
  project: 'p',
  resourceName: target === 'agent_runtime' ? `projects/p/locations/us-central1/reasoningEngines/${id}` : name,
  displayName: target === 'agent_runtime' ? name : null,
  state,
  labels: {},
  matchesApp,
});

/** An agent's family: its Cloud Run service, Agent Runtime engine, a rolling canary and a failed eval service. */
export const family = (app: string): Deployment[] => {
  const dashed = app.replace(/_/g, '-');
  return [
    deployment(`${app}-run`, dashed, 'cloud_run', 'ready'),
    deployment(`${app}-engine`, app, 'agent_runtime', 'ready'),
    deployment(`${app}-canary`, `${app}_canary`, 'agent_runtime', 'updating'),
    deployment(`${app}-eval`, `${dashed}-eval`, 'cloud_run', 'failed'),
  ];
};

const HOUR = 3_600_000;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
const dated = (d: Deployment, createdAgo: number, updatedAgo: number): Deployment => ({ ...d, createTime: ago(createdAgo), updateTime: ago(updatedAgo) });

/** Each agent's deployments as the cloud mock's stories seed them. */
export const story = (app: string): Deployment[] =>
  ({
    billing_assistant: [
      dated(deployment('billing_assistant-engine', 'billing_assistant', 'agent_runtime', 'ready'), 61 * 24 * HOUR, 53 * HOUR),
      dated(deployment('billing_assistant-run', 'billing-assistant', 'cloud_run', 'ready'), 21 * 24 * HOUR, 26 * HOUR),
      dated(deployment('billing_assistant-canary', 'billing_assistant_canary', 'agent_runtime', 'updating'), HOUR / 2, HOUR / 20),
    ],
    support_agent: [
      dated(deployment('support_agent-engine', 'support_agent', 'agent_runtime', 'ready'), 48 * 24 * HOUR, 51 * HOUR),
      { ...dated(deployment('support_agent-run', 'support-agent', 'cloud_run', 'failed'), 4 * HOUR, 4 * HOUR), lastDeployStatus: 'failed' as const },
    ],
    gear_advisor: [],
    docs_qa_bot: [dated(deployment('docs_qa_bot-engine', 'docs_qa_bot', 'agent_runtime', 'ready'), 45 * 24 * HOUR, 4 * 24 * HOUR)],
    inventory_agent: [dated(deployment('inventory_agent-engine', 'inventory_agent', 'agent_runtime', 'ready'), 90 * 24 * HOUR, 20 * 24 * HOUR)],
  })[app] ?? [];

/**
 * A metrics response shaped like the cloud mock's: 96 buckets of 15 minutes,
 * `requests` spread evenly, `errorRate` of them server errors, the last
 * `firing` buckets over 20% errors (an alert), and the summaries Monitoring shows.
 */
export function metricsResponse({ requests, errorRate, previousRate, p95Ms, firing = 0, buckets = 96, tokensPerRequest = 3_100, usdPerMTokens = 0.6 }: { requests: number; errorRate: number; previousRate: number; p95Ms: number; firing?: number; buckets?: number; tokensPerRequest?: number; usdPerMTokens?: number }): MetricsResponse {
  const end = Math.floor(Date.now() / 900_000) * 900_000;
  const per = Math.round(requests / buckets);
  const errors = Math.round(requests * errorRate);
  const hot = Math.min(errors, Math.round(per * 0.25) * firing);
  const cold = buckets - firing;
  const points = (value: (i: number) => number) => Array.from({ length: buckets }, (_, i) => ({ time: new Date(end - (buckets - 1 - i) * 900_000).toISOString(), value: value(i) }));
  const server = (i: number) => (i >= cold ? Math.round(hot / Math.max(1, firing)) : i < errors - hot ? 1 : 0);
  const totalTokens = Math.round(requests * tokensPerRequest);
  const totalSpend = Math.round((totalTokens / 1_000_000) * usdPerMTokens * 100) / 100;
  return {
    start: new Date(end - buckets * 900_000).toISOString(),
    end: new Date(end).toISOString(),
    bucketSeconds: 900,
    summaries: [
      { id: 'requests', label: 'Requests', value: requests, unit: 'requests' },
      { id: 'errors', label: 'Server errors', value: errors, unit: 'requests', rate: errors / requests, previousRate, detail: `${((errors / requests) * 100).toFixed(1)}% of requests, last 24 hours` },
      { id: 'latency', label: 'p95 latency', value: p95Ms, unit: 'ms', detail: 'median of buckets, last 24 hours' },
      { id: 'tokens', label: 'Tokens', value: totalTokens, unit: 'count', detail: `${tokensPerRequest.toLocaleString('en-US')} per request · sample data` },
      { id: 'spend', label: 'Estimated spend', value: totalSpend, unit: 'usd', detail: `$${usdPerMTokens.toFixed(2)}/1M tokens · sample data` },
    ],
    charts: [
      {
        id: 'requests',
        title: 'Requests',
        unit: 'requests',
        kind: 'bars',
        series: [
          { name: '2xx', color: 'success', points: points((i) => per - server(i)) },
          { name: '4xx', color: 'warning', points: points(() => 0) },
          { name: '5xx', color: 'error', points: points(server) },
        ],
      },
      {
        id: 'token-volume',
        title: 'Token volume',
        unit: 'count',
        kind: 'bars',
        series: [
          { name: 'Prompt', color: 'primary', points: points(() => Math.round(per * tokensPerRequest * 0.72)) },
          { name: 'Output', color: 'tertiary', points: points(() => Math.round(per * tokensPerRequest * 0.28)) },
        ],
      },
    ],
  };
}

/** Each agent's production metrics, the numbers its story plays (inventory_agent's alert has fired for 4 hours). */
const STORY_NUMBERS: Record<string, Parameters<typeof metricsResponse>[0]> = {
  billing_assistant: { requests: 1480, errorRate: 0.012, previousRate: 0.008, p95Ms: 3000 },
  support_agent: { requests: 1180, errorRate: 0.009, previousRate: 0.013, p95Ms: 3700 },
  docs_qa_bot: { requests: 10_460, errorRate: 0.004, previousRate: 0.005, p95Ms: 2100 },
  inventory_agent: { requests: 9600, errorRate: 0.062, previousRate: 0.031, p95Ms: 4700, firing: 16 },
};

/** The metrics behind each agent's production numbers, on the deployment Monitoring opens (`deploymentId`). */
export const fleetMetrics = (deploymentId: (app: string) => string = (app) => (app === 'billing_assistant' ? `${app}-run` : `${app}-engine`)): Record<string, FleetMetrics> =>
  Object.fromEntries(
    Object.entries(STORY_NUMBERS).map(([app, n]) => [app, { deploymentId: deploymentId(app), day: metricsResponse(n), week: metricsResponse({ ...n, requests: n.requests * 7 }) }]),
  );

export interface FleetMetricCall {
  app: string;
  deploymentId: string;
  range: MetricsRange;
}

export const fleetMetricCalls: FleetMetricCall[] = [];

const ALL_FLEET_APPS = [...LOCAL_APPS, 'docs_qa_bot', 'inventory_agent'];

let currentFleetClient: HubClient | null = null;

export const getFleetHubClient = (): HubClient => (currentFleetClient ??= createFakeHubClient());

/** Installs a fake HubClient; `deployments(app)` decides each agent's list (default: its family). Metrics follow `fleetMetrics`. */
export function stubBackend(
  deployments: (app: string) => Deployment[] = family,
  options?: { getAgentMetrics?: HubClient['getAgentMetrics'] },
): HubClient {
  fleetMetricCalls.length = 0;
  const metrics = fleetMetrics();
  const rows: AgentRow[] = [
    ...LOCAL_APPS.map(
      (agent): AgentRow => ({
        agent,
        target: 'local',
        state: 'ready',
        where: 'local',
        you_can: ['build', 'eval', 'deploy'],
        stage: 'Build',
      }),
    ),
    ...ALL_FLEET_APPS.flatMap((agent) =>
      deployments(agent).map(
        (d) =>
          ({
            agent,
            env: d.id.startsWith(`${agent}-`) ? d.id.slice(`${agent}-`.length) : d.id,
            target: d.target,
            state: d.state,
            where: `${d.project} / ${d.region}`,
            you_can: ['view', 'chat'],
            stage: 'Prod',
            id: d.id,
            project: d.project,
            region: d.region,
            resource: d.resourceName,
            display_name: d.displayName,
            ...(d.createTime ? { create_time: d.createTime } : {}),
            ...(d.updateTime ? { update_time: d.updateTime } : {}),
            ...(d.lastDeployStatus ? { last_deploy_status: d.lastDeployStatus } : {}),
          }) as unknown as AgentRow,
      ),
    ),
  ];
  const client = createFakeHubClient({
    listAgents: async () => ({ schema: 'agents-list/v1', rows, notes: [] }),
    getAgentMetrics:
      options?.getAgentMetrics ??
      (async (app, opts) => {
        const range = (opts?.range ?? '1d') as MetricsRange;
        const deploymentId = `${app}-${opts?.env ?? 'run'}`;
        fleetMetricCalls.push({ app, deploymentId, range });
        const fm = metrics[app];
        const res = fm
          ? (range === '7d' ? fm.week : fm.day)!
          : metricsResponse({ requests: 480, errorRate: 0.008, previousRate: 0.01, p95Ms: 2200 });
        return metricsResponseToDoc(res, app, range);
      }),
  });
  currentFleetClient = client;
  return client;
}

export function resetBackend() {
  fleetMetricCalls.length = 0;
  currentFleetClient = null;
}

/** The current URL's query, rendered so a test can read what a control wrote. */
const Search: React.FC = () => <output data-testid="search">{useLocation().search}</output>;
export const currentSearch = () => (document.querySelector('[data-testid="search"]')?.textContent ?? '').replace(/^\?/, '');

export const renderAt = (path: string, ui: React.ReactNode, client?: HubClient) =>
  render(
    <ThemeProvider>
      <PlatformQueryProvider
        client={client ?? currentFleetClient ?? undefined}
        queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <MemoryRouter initialEntries={[path]}>
          {ui}
          <Search />
        </MemoryRouter>
      </PlatformQueryProvider>
    </ThemeProvider>,
  );
