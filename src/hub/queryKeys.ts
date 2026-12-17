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

/**
 * The React Query keys of hub reads, from one factory, so a page, a prefetch and an imperative read name the same entry.
 * Every key starts with `hub`.
 */

/** Which agents list an entry holds: route 1's, the fleet's (route 1's plus the fixture supplement, fixture
 * transport only), the unregistered agents (`?unlisted=1`, read after the list), or the canonical
 * lifecycle blocks (`?lifecycle=1`, read separately so the main list stays fast and hits the warm cache). */
export type AgentsListKind = 'full' | 'fleet' | 'unlisted' | 'lifecycle';

export const hubKeys = {
  all: ['hub'] as const,
  /** `GET /api/v1/info` (`hub-info/v1`), keyed by HubClient number so two transports never share an answer. */
  infoAll: ['hub', 'info'] as const,
  info: (client: number) => ['hub', 'info', client] as const,
  /** `GET /api/v1/session` (`hub-session/v1`), keyed by HubClient number so every surface shares one read. */
  sessionAll: ['hub', 'session'] as const,
  session: (client: number) => ['hub', 'session', client] as const,
  agentsList: {
    all: ['hub', 'agents-list'] as const,
    /** `client` is the HubClient's number (`agentsList.ts`), so two transports never share an answer. */
    of: (client: number, kind: AgentsListKind) => ['hub', 'agents-list', client, kind] as const,
  },
  /** `GET /agents/search?q=` (Agent Registry search plus local repos by name). */
  agentsSearch: (client: number, query: string) => ['hub', 'agents-search', client, query] as const,
  /** `GET /agents/{agent}/evals/datasets` (`eval-dataset-list/v1`). */
  evalDatasetsAll: ['hub', 'eval-datasets'] as const,
  evalDatasets: (agent: string) => ['hub', 'eval-datasets', agent] as const,
  /** `GET /agents/{agent}/evals/datasets/{id}` (`eval-dataset-show/v1`). */
  evalDataset: (agent: string, id: string) => ['hub', 'eval-dataset', agent, id] as const,
  /** `GET /agents/{agent}/evals/runs` with no environment (`eval-runs-list/v1`): the Overview's and a prefetch's. */
  evalRuns: (agent: string) => ['hub', 'eval-runs', agent] as const,
  /** `GET /eval/metrics` (`eval-metric-list/v1`), optionally scoped to one agent. */
  evalMetricsAll: ['hub', 'eval-metrics'] as const,
  evalMetrics: (agent?: string) => (agent ? (['hub', 'eval-metrics', agent] as const) : (['hub', 'eval-metrics'] as const)),
  /** `GET /agents/{agent}/evals/experiments` (`eval-experiments-list/v1`). */
  evalExperiments: (agent: string) => ['hub', 'eval-experiments', agent] as const,
  evalExperiment: (agent: string, id: string) => ['hub', 'eval-experiment', agent, id] as const,
  /** `GET /agents/{agent}/evals/runs/{runId}/labels` (`eval-labels-list/v1`). */
  evalLabels: (agent: string, runId: string, caseId?: string | null) =>
    caseId ? (['hub', 'eval-labels', agent, runId, caseId] as const) : (['hub', 'eval-labels', agent, runId] as const),
  /** `GET /agents/{agent}/revisions?env=` (`revisions/v1`). */
  revisionsAll: ['hub', 'revisions'] as const,
  revisionsForAgent: (agent: string) => ['hub', 'revisions', agent] as const,
  revisions: (agent: string, env: string, resource?: string) =>
    resource ? (['hub', 'revisions', agent, env, resource] as const) : (['hub', 'revisions', agent, env] as const),
  /** `GET /agents/{agent}/graph` (`agent-graph/v1`). */
  agentGraphAll: ['hub', 'agent-graph'] as const,
  agentGraph: (agent: string, env?: string | null, repo?: string | null) =>
    env
      ? (['hub', 'agent-graph', agent, env] as const)
      : repo
        ? (['hub', 'agent-graph', agent, 'repo', repo] as const)
        : (['hub', 'agent-graph', agent] as const),
  /** Deployed runtime reachability probe (`/envs/{env}/runtime/list-apps`). */
  runtimeReachabilityAll: ['hub', 'runtime-reachability'] as const,
  runtimeReachabilityForClient: (client: number) =>
    ['hub', 'runtime-reachability', client] as const,
  runtimeReachabilityForAgent: (client: number, agent: string) =>
    ['hub', 'runtime-reachability', client, agent] as const,
  runtimeReachability: (client: number, agent: string, env: string) =>
    ['hub', 'runtime-reachability', client, agent, env] as const,
  /** Every panels read of one agent (its list and bodies), to drop them after an action. */
  agentPanelsAll: (agent: string) => ['hub', 'agents', agent, 'panels'] as const,
  /** A row's panels list (route 14). */
  agentPanels: (agent: string, target: string, fleet = '') => ['hub', 'agents', agent, 'panels', target, fleet] as const,
  /** One panel's body, or the page of one `item` of it: each item has its own entry. */
  agentPanel: (agent: string, target: string, fleet: string, id: string, item = '') =>
    (item ? (['hub', 'agents', agent, 'panels', target, fleet, id, item] as const) : (['hub', 'agents', agent, 'panels', target, fleet, id] as const)),
  /** Every bindings read of one extension (whole list and per-agent), to drop them all after a bind. */
  extensionBindingsAll: (extension: string) => ['hub', 'extensions', extension, 'bindings'] as const,
  /** An extension's bindings (route 18b); `agent` narrows it to one agent, '' is every agent it binds. */
  extensionBindings: (extension: string, agent = '') => ['hub', 'extensions', extension, 'bindings', agent] as const,
  /** One agent's job actions for a bind dialog (distinct prefix from `AgentActions`'s own key). */
  agentJobActions: (agent: string) => ['hub', 'agent-job-actions', agent] as const,
  /** An extension's own pages list (route 19x); also the prefix of its page bodies, to drop them all at once. */
  extensionPages: (extension: string) => ['hub', 'extensions', extension, 'pages'] as const,
  /** One of an extension's own pages (route 20x). */
  extensionPage: (extension: string, id: string) => ['hub', 'extensions', extension, 'pages', id] as const,
  /** An extension's own local-only actions (route 17x). */
  extensionActions: (extension: string) => ['hub', 'extensions', extension, 'actions'] as const,
  /** A row's extension tabs (route 13). */
  agentTabs: (agent: string, target: string, fleet = '') => ['hub', 'agents', agent, 'tabs', target, fleet] as const,
  /** `GET /api/v1/fleet/metrics` (route 26), keyed by HubClient number and query. */
  fleetMetricsAll: ['hub', 'fleet-metrics'] as const,
  fleetMetrics: (client: number, query: unknown = {}) => ['hub', 'fleet-metrics', client, query] as const,
  /** `GET /api/v1/signals` (route 27), keyed by HubClient number and query. */
  signalsAll: ['hub', 'signals'] as const,
  signals: (client: number, query: unknown = {}) => ['hub', 'signals', client, query] as const,
  /** `GET /api/v1/signals/detail` (route 27b), keyed by HubClient number and query. */
  signalDetail: (client: number, query: unknown = {}) => ['hub', 'signal-detail', client, query] as const,
  /** `GET /api/v1/sources` (route 29), keyed by HubClient number and query. */
  sources: (client: number, query: unknown = {}) => ['hub', 'sources', client, query] as const,
  /** All lazy `GET /api/v1/sources/{source}/catalog` entries for one HubClient (for bulk refresh). */
  sourceCatalogAll: (client: number) => ['hub', 'source-catalog', client] as const,
  /** `GET /api/v1/sources/{source}/catalog` (route 29b), keyed by HubClient number, source, and query. */
  sourceCatalog: (client: number, source: string, query: unknown = {}) => ['hub', 'source-catalog', client, source, query] as const,
  /** `GET /api/v1/sources/{source}/query` (route 29c), keyed by HubClient number, source, and query. */
  sourceQuery: (client: number, source: string, query: unknown = {}) => ['hub', 'source-query', client, source, query] as const,
};
