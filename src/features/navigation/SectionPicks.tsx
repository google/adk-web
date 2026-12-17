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
 * Concrete All-agents Pick pages for Deployments, Traces, Monitoring, Playground, and Inspect:
 *
 *   - DeploymentsPick (4 cols): [Agent, Status, Environments, Last deploy]
 *   - TracesPick (4 cols): [Agent, Failed, Traces, Last activity]
 *   - MonitoringPick (4 cols): [Agent, Error rate, p95 latency, Requests]
 *   - PlaygroundPick (3 cols): [Agent, Runtime, Last activity] (no Summary & zero N+1 session fetches)
 *   - InspectorPick (4 cols): [Agent, Model, Tools, Sub-agents] (no Runtime)
 *
 * Body row text stays strictly in primary ink (never muted gray).
 */
import React, { useCallback, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQueries, useQuery } from '@tanstack/react-query';
import { ROUTES } from '../../routes.ts';
import { HubError, hubInfoQuery, hubKeys, isDeployTarget, staleFor, toAdkAppGraph, type TraceListDoc } from '../../hub/index.ts';
import { compactNumber, compactTime } from '../../platform/core/format.ts';
import { listDeployments } from '../../platform/core/hubMappers.ts';
import { useHubClient } from '../../platform/query/index.ts';
import type { AdkAppGraph, Deployment } from '../../platform/core/adkTypes.ts';
import { keys, retry, retryDelay, useAppNavigate } from '../../platform/core/state.ts';
import { fill } from '../../platform/shared/evalFormat.ts';
import { envKeyOf, envLabelOf } from '../../platform/fleet/agentDeploymentsModel.ts';
import {
  activeDeploymentsOf,
  activeDeploymentsQuery,
  fleetKpiCatalog,
  fleetMetricsCatalog,
  formatKpiMs,
  formatKpiRate,
  kpiTargetsOf,
  kpiTotals,
  useFleetKpiSeries,
  useKpiSeries,
} from '../../platform/metrics/fleetKpis.ts';
import {
  displayLatencyIdOf,
  useAgentReadings,
  useFleetMetrics,
  useFleetMetricsScope,
} from '../../platform/metrics/readout/index.ts';
import { ACC_CELL_TRUNCATE } from '../../ui/shared/table/Table.tsx';
import { useHubAgents } from '../../platform/fleet/useHubAgents.ts';
import { extensionLabelOf } from '../../platform/core/extensionRowsModel.ts';
import { listedAgentRows } from '../../platform/fleet/fleetFacts.ts';
import { agentGroupsOf, groupKey, groupRowsByAgent, unlistedLast } from '../../platform/fleet/allAgentsModel.ts';
import { useVisitTimes } from '../../platform/navigation/pins.ts';
import { agentLastChangeOf, recentFirst } from '../../platform/navigation/recent.ts';
import { useCapabilities } from '../../platform/shared/capabilitiesStore.ts';
import { PageStatusMark, type PageStatusTone } from '../../platform/shared/PageFrame.tsx';
import {
  DEPLOY_PICK_RANK,
  deploymentsPickOf,
  inspectorPickOf,
  monitoringPickFactsFromReadings,
  monitoringPickFactsOf,
  pickDeployTarget,
  pickMonitoringSeriesTarget,
  pickTraceTarget,
  traceReadErrorOf,
  tracesPickOf,
  type DeployPickState,
  type PickAgent,
  type TraceReadError,
} from './agentPickFacts.ts';
import {
  AgentPickPage,
  PICK_AGENT_PARAM,
  PICK_PAGE_SIZE,
  PickFigure,
  PickNone,
  PickPending,
  PickTime,
  type PickColumn,
  type PickRowError,
} from './AgentPickPage.tsx';
import {
  deploymentsPickStatuses,
  inspectorPickStatuses,
  monitoringPickStatuses,
  playgroundPickStatuses,
  tracesPickStatuses,
} from './moduleMetrics.ts';
import {
  ACC_AGENT_DEPLOY_FAILED,
  ACC_AGENT_DEPLOY_LIVE,
  ACC_AGENT_DEPLOY_STOPPED,
  ACC_AGENT_DEPLOY_UPDATING,
  ACC_ENV_NOT_DEPLOYED,
  ACC_HV2_COL_RUNTIME,
  ACC_HV2_FLEET_EMPTY_BODY,
  ACC_HV2_FLEET_EMPTY_COMMAND,
  ACC_HV2_FLEET_EMPTY_TITLE,
  ACC_IA_NAV_INSPECTOR,
  ACC_INSPECTOR_PICK_MODEL,
  ACC_INSPECTOR_PICK_SUB_AGENTS,
  ACC_INSPECTOR_PICK_TOOLS,
  ACC_KM_REQUEST_LATENCY,
  ACC_MONITORING_ALL_EMPTY_BODY,
  ACC_MONITORING_ALL_EMPTY_COMMAND,
  ACC_MONITORING_ALL_EMPTY_TITLE,
  ACC_PICK_ENVS,
  ACC_PICK_ERROR_RATE,
  ACC_PICK_LAST_DEPLOY,
  ACC_PICK_P95,
  ACC_PICK_REQUESTS,
  ACC_PICK_STATUS,
  ACC_STAGE_GAP_EXTENSION_FALLBACK,
  ACC_TRACES_PICK_FAILURE,
  ACC_TRACES_PICK_LAST,
  ACC_TRACES_PICK_RATE_LIMITED,
  ACC_TRACES_PICK_READ_ERROR,
  ACC_TRACES_PICK_RETRY,
  ACC_TRACES_PICK_TRACES,
  ADK_FLEET_HUB_ERROR,
  ADK_NAV_DEPLOYMENTS,
  ADK_NAV_MONITORING,
  ADK_NAV_PLAYGROUND,
  ADK_NAV_TRACES,
  ADK_PAGE_RANGE_7D,
  ACC_PICK_FILTER_ABOVE_ZERO,
  ACC_PICK_FILTER_ABOVE_ZERO_PCT,
  ACC_PICK_FILTER_ZERO,
  ACC_PICK_FILTER_ZERO_PCT,
  ADK_SESSIONS_COL_LAST,
  accStageGapExtension,
  accStageGapNoLocalRepo,
  accStageGapNotOffered,
  accStageGapViewOnly,
  accTracesPickRateLimitedRetry,
  accTracesPickRetryAgent,
  accTracesPickWindow,
} from '../../copy.ts';

const TRACES_PICK_LIMIT = 20;
const ENV_TIER_ORDER: Record<string, number> = { dev: 0, stg: 1, prod: 2 };

const pctText = (ratio: number) => `${Math.round(ratio * 100)}%`;

function isPendingQuery(q?: { isLoading?: boolean; isFetching?: boolean; data?: unknown }): boolean {
  if (!q) return false;
  return Boolean((q.isLoading || q.isFetching) && q.data === undefined);
}

/** Never auto-retry 429s on Fleet Traces: the row disables Retry until `retry_after_ms` elapses so retries never storm quota. */
function tracesPickRetry(count: number, err: unknown): boolean {
  if (err instanceof HubError && (err.status === 429 || err.code === 'rate_limited')) return false;
  return retry(count, err);
}

function useVisibleSlice(ordered: readonly PickAgent[]) {
  const [slice, setSlice] = useState<readonly PickAgent[]>([]);
  const onVisibleChange = useCallback((next: readonly PickAgent[]) => {
    setSlice((prev) =>
      prev.length === next.length && prev.every((a, i) => a.agent === next[i]?.agent) ? prev : next,
    );
  }, []);
  const visible = useMemo(
    () => (slice.length > 0 ? slice : ordered.slice(0, PICK_PAGE_SIZE)),
    [slice, ordered],
  );
  return { visible, onVisibleChange };
}

function useHubPickList() {
  const hub = useHubAgents();
  const visitAt = useVisitTimes();
  const rows = useMemo(() => hub.data?.rows ?? [], [hub.data?.rows]);
  const agents = useMemo(() => unlistedLast(recentFirst(agentGroupsOf(groupRowsByAgent(rows)), visitAt)), [rows, visitAt]);
  const error = hub.error && !hub.data ? fill(ADK_FLEET_HUB_ERROR, { message: String(hub.error) }) : undefined;
  return {
    agents,
    rows,
    loading: !hub.data && !hub.error,
    error,
    cloudReady: !hub.extensionsPending,
    refetch: () => void hub.refetch(),
  };
}

function countCell(count: number | undefined, waiting: boolean, format: (n: number) => string = (n) => n.toLocaleString('en-US')): React.ReactNode {
  if (count !== undefined) return <PickFigure text={format(count)} />;
  return waiting ? <PickPending /> : <PickNone />;
}

const DEPLOY_WORD: Record<DeployPickState, { tone: PageStatusTone; label: string }> = {
  failed: { tone: 'error', label: ACC_AGENT_DEPLOY_FAILED },
  updating: { tone: 'busy', label: ACC_AGENT_DEPLOY_UPDATING },
  stopped: { tone: 'neutral', label: ACC_AGENT_DEPLOY_STOPPED },
  live: { tone: 'positive', label: ACC_AGENT_DEPLOY_LIVE },
  none: { tone: 'neutral', label: ACC_ENV_NOT_DEPLOYED },
};

function extensionStageReason(stage: string, agent: PickAgent): string {
  const extRow = agent.rows.find((r) => Boolean(r.extension));
  return accStageGapExtension(stage, agent.agent, (extRow ? extensionLabelOf(extRow) : '') || ACC_STAGE_GAP_EXTENSION_FALLBACK);
}

// ── Deployments ───────────────────────────────────────────────────────────────────────────────────────────────────

/** Failed deploys and Not deployed open the rows whose Status reads that word; Active deployments is built per page. */
const DEPLOY_STATUS_LINKS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  failed: { status: 'failed', env: '', [PICK_AGENT_PARAM]: '' },
  none: { status: 'none', env: '', [PICK_AGENT_PARAM]: '' },
};

/** Each card lands on exactly its rows: the agents with traces, or those with a failed one. */
const TRACES_METRIC_LINKS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  traces: { traces: 'zero,above', sort: 'runs' },
  agents: { traces: 'zero,above', sort: '' },
  failed: { traces: 'above', sort: 'failure' },
  failure: { traces: 'zero,above', sort: 'failure' },
};

/** Requests, Error rate and p95 latency open active agents sorted by their column; Agents monitored includes measured 0-request agents too. */
const MONITORING_METRIC_LINKS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  requests: { traffic: 'active', sort: 'requests', [PICK_AGENT_PARAM]: '' },
  errors: { traffic: 'active', sort: 'errorRate', [PICK_AGENT_PARAM]: '' },
  latency: { traffic: 'active', sort: 'p95', [PICK_AGENT_PARAM]: '' },
  agents: { traffic: 'zero,active', sort: '', [PICK_AGENT_PARAM]: '' },
};

const PLAYGROUND_METRIC_LINKS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  agents: { runtime: '', sort: '' },
  ready: { runtime: '', sort: 'last' },
  latest: { runtime: '', sort: 'last' },
};

const INSPECTOR_METRIC_LINKS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  agents: { model: '', sort: '' },
  local: { model: '', sort: 'agent' },
  tools: { model: '', sort: 'tools' },
  'sub-agents': { model: '', sort: 'subAgents' },
};

export const DeploymentsPick: React.FC = () => {
  const hub = useHubClient();
  const navigate = useAppNavigate();
  const [params] = useSearchParams();
  const pickedEnv = params.get('env');
  const { agents, rows, loading, error, refetch } = useHubPickList();

  const unavailable = useCallback((a: PickAgent): string | null => {
    if (a.status === 'unlisted' && !a.rows.some((r) => isDeployTarget(r.target))) {
      return accStageGapNotOffered(ADK_NAV_DEPLOYMENTS, a.agent);
    }
    if (a.extension && !a.rows.some((r) => !r.extension)) return extensionStageReason(ADK_NAV_DEPLOYMENTS, a);
    return null;
  }, []);
  // A row the page marks unavailable carries no facts: its cells show the dash and it counts in no card or filter option.
  const offered = useMemo(() => agents.filter((a) => !unavailable(a)), [agents, unavailable]);

  const { visible, onVisibleChange } = useVisibleSlice(agents);
  const targets = useMemo(
    () =>
      visible
        .map((a) => ({ agent: a.agent, target: pickDeployTarget(a) }))
        .filter((x): x is { agent: string; target: { env: string; target: string } } => x.target !== null),
    [visible],
  );

  const deployQueries = useQueries({
    queries: targets.map(({ agent }) => ({
      queryKey: keys.deployments(agent),
      queryFn: () => listDeployments(hub, agent),
      staleTime: staleFor('catalog'),
      retry: false,
      refetchOnWindowFocus: false,
    })),
  });

  const deployMap = useMemo(() => {
    const map = new Map<string, readonly Deployment[]>();
    targets.forEach((t, i) => {
      const data = deployQueries[i]?.data?.deployments;
      if (data) map.set(t.agent, data);
    });
    return map;
  }, [targets, deployQueries]);

  const allFacts = useMemo(
    () => new Map(offered.map((a) => [a.agent, deploymentsPickOf(a, deployMap.get(a.agent))])),
    [offered, deployMap],
  );

  const pickedEnvKeys = useMemo(
    () =>
      new Set(
        (pickedEnv ?? '')
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
          .map((s) => envKeyOf(s)),
      ),
    [pickedEnv],
  );

  const facts = useMemo(
    () =>
      pickedEnvKeys.size > 0
        ? new Map(offered.map((a) => [a.agent, deploymentsPickOf(a, deployMap.get(a.agent), undefined, pickedEnvKeys)]))
        : allFacts,
    [offered, deployMap, pickedEnvKeys, allFacts],
  );

  const columns = useMemo<PickColumn[]>(
    () => [
      {
        key: 'status',
        label: ACC_PICK_STATUS,
        descendingFirst: true,
        value: (a) => {
          const f = facts.get(a.agent);
          return f ? DEPLOY_PICK_RANK[f.state] : undefined;
        },
        // Single-valued: the word the cell shows, so each option counts the rows that read it.
        facet: {
          param: 'status',
          normalize: (raw) => raw.trim().toLowerCase(),
          values: (a) => {
            const f = facts.get(a.agent);
            return f ? [f.state] : [];
          },
          labelOf: (id) => DEPLOY_WORD[id as DeployPickState]?.label ?? id,
          order: ['live', 'updating', 'failed', 'stopped', 'none'],
        },
        cell: (a) => {
          const f = facts.get(a.agent);
          return f ? <PageStatusMark {...DEPLOY_WORD[f.state]} /> : <PickNone />;
        },
      },
      {
        key: 'envs',
        label: ACC_PICK_ENVS,
        shrink: true,
        descendingFirst: true,
        value: (a) => {
          const envs = facts.get(a.agent)?.envs ?? [];
          return envs.length ? 1 + Math.max(...envs.map((e) => ENV_TIER_ORDER[e] ?? -1)) : undefined;
        },
        // Serving environments only, the ones Active deployments counts; a failed one shows through Status.
        facet: {
          param: 'env',
          normalize: (raw) => envLabelOf(envKeyOf(raw)),
          values: (a) => (allFacts.get(a.agent)?.envs ?? []).map((e) => envLabelOf(envKeyOf(e))),
          order: ['Production', 'Staging', 'Development'],
        },
        cell: (a) => {
          const envs = allFacts.get(a.agent)?.envs ?? [];
          return envs.length ? envs.map((e) => envLabelOf(e)).join(', ') : <PickNone />;
        },
      },
      {
        key: 'lastDeploy',
        label: ACC_PICK_LAST_DEPLOY,
        descendingFirst: true,
        value: (a) => facts.get(a.agent)?.lastDeployAt,
        cell: (a) => {
          const at = facts.get(a.agent)?.lastDeployAt;
          return at ? <PickTime text={compactTime(at)} /> : <PickNone />;
        },
      },
    ],
    [facts, allFacts],
  );

  // The first card is Home's Active deployments on the same rows (`activeDeploymentsOf`); the strip hides its footer.
  const active = useMemo(() => activeDeploymentsOf(rows), [rows]);
  const metrics = useMemo(() => deploymentsPickStatuses('adk-deployments-pick-kpis', agents, allFacts, active), [agents, allFacts, active]);
  const metricLinks = useMemo(
    () => ({ ...DEPLOY_STATUS_LINKS, active: { ...activeDeploymentsQuery(active), sort: '', [PICK_AGENT_PARAM]: '' } }),
    [active],
  );

  return (
    <AgentPickPage
      id="adk-deployments-pick"
      route={ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS}
      title={ADK_NAV_DEPLOYMENTS}
      loading={loading}
      error={error}
      onRetry={refetch}
      agents={agents}
      columns={columns}
      unavailable={unavailable}
      onVisibleChange={onVisibleChange}
      onOpen={(app, repo) =>
        navigate(ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS, {
          app,
          repo: repo ?? '',
          ...(pickedEnv && !pickedEnv.includes(',') ? { env: pickedEnv } : {}),
          ...(params.get('view') === 'logs' ? { view: 'logs' } : {}),
        })
      }
      emptyTitle={ACC_HV2_FLEET_EMPTY_TITLE}
      emptyBody={ACC_HV2_FLEET_EMPTY_BODY}
      emptyCommand={ACC_HV2_FLEET_EMPTY_COMMAND}
      metricsKey="deployments"
      metrics={metrics}
      metricLinks={metricLinks}
    />
  );
};

// ── Traces ────────────────────────────────────────────────────────────────────────────────────────────────────────

export const TracesPick: React.FC = () => {
  const hub = useHubClient();
  const navigate = useAppNavigate();
  const { agents, loading, error, refetch } = useHubPickList();

  // List only listed agents, matching Builder Home and Fleet Monitoring (exclude unlisted shadow services).
  const listedAgents = useMemo(() => agents.filter((a) => a.status !== 'unlisted'), [agents]);

  const { visible, onVisibleChange } = useVisibleSlice(listedAgents);
  const visibleSet = useMemo(() => new Set(visible.map((a) => a.agent)), [visible]);
  // Visible rows enqueue first (pinned, filtered, sorted order) ahead of the remaining first-page fill-in,
  // so HttpHubClient.traceListGate finishes the rows on screen before queued background rows.
  const targets = useMemo(() => {
    const seen = new Set<string>();
    return [...visible, ...listedAgents.slice(0, PICK_PAGE_SIZE)]
      .filter((a) => !seen.has(a.agent) && Boolean(seen.add(a.agent)))
      .map((a) => ({ agent: a.agent, target: pickTraceTarget(a) }))
      .filter((x) => x.target.kind !== 'none');
  }, [listedAgents, visible]);

  const queries = useQueries({
    queries: targets.map(({ agent, target }) => ({
      queryKey: ['adk', 'traces', agent, target.env ?? null, target.target ?? null, target.fleet ?? null, 'pick'] as const,
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        hub.listTraces(
          agent,
          {
            ...(target.env ? { env: target.env } : {}),
            ...(target.target ? { target: target.target } : {}),
            ...(target.fleet ? { fleet: target.fleet } : {}),
            limit: TRACES_PICK_LIMIT,
            priority: visibleSet.has(agent),
          },
          signal,
        ),
      staleTime: staleFor('catalog'),
      retry: tracesPickRetry,
      retryDelay,
      refetchOnWindowFocus: false,
    })),
  });

  const traceState = useMemo(() => {
    const map = new Map<
      string,
      { doc?: TraceListDoc; pending: boolean; readError: TraceReadError | null; errorUpdatedAt: number; retryRow: () => void }
    >();
    targets.forEach((t, i) => {
      const q = queries[i];
      const pending = isPendingQuery(q);
      const readError = !pending && q?.isError && q.data === undefined ? traceReadErrorOf(q.error) : null;
      map.set(t.agent, {
        doc: q?.data,
        pending,
        readError,
        errorUpdatedAt: q?.errorUpdatedAt ?? 0,
        retryRow: () => {
          void q?.refetch();
        },
      });
    });
    return map;
  }, [targets, queries]);

  const facts = useMemo(() => {
    const map = new Map<string, NonNullable<ReturnType<typeof tracesPickOf>>>();
    for (const [agent, entry] of traceState) {
      const f = tracesPickOf(entry.doc);
      if (f) map.set(agent, f);
    }
    return map;
  }, [traceState]);

  const unavailable = useCallback((a: PickAgent): string | null => {
    const target = pickTraceTarget(a);
    if (target.kind === 'none') return accStageGapNotOffered(ADK_NAV_TRACES, a.agent);
    return null;
  }, []);

  const waiting = useCallback((a: PickAgent) => Boolean(traceState.get(a.agent)?.pending), [traceState]);

  const rowError = useCallback(
    (a: PickAgent): PickRowError | null => {
      const entry = traceState.get(a.agent);
      const err = entry?.readError;
      if (!entry || !err) return null;
      const retryAtMs =
        err.rateLimited && err.retryAfterMs !== undefined && entry.errorUpdatedAt > 0
          ? entry.errorUpdatedAt + err.retryAfterMs
          : undefined;
      const label = err.rateLimited ? ACC_TRACES_PICK_RATE_LIMITED : ACC_TRACES_PICK_READ_ERROR;
      return {
        label,
        ...(err.rateLimited && retryAtMs !== undefined ? { waitingLabel: accTracesPickRateLimitedRetry, retryAtMs } : {}),
        detail: err.message || label,
        tone: err.rateLimited ? 'warning' : 'error',
        retryText: ACC_TRACES_PICK_RETRY,
        retryLabel: accTracesPickRetryAgent(a.agent),
        onRetry: entry.retryRow,
      };
    },
    [traceState],
  );

  const columns = useMemo<PickColumn[]>(() => {
    const hint = accTracesPickWindow(TRACES_PICK_LIMIT);
    const ran = (a: PickAgent) => {
      const f = facts.get(a.agent);
      return f && f.runs > 0 ? f : undefined;
    };
    const figure = (a: PickAgent, text: string | undefined) =>
      text !== undefined ? <PickFigure text={text} /> : waiting(a) ? <PickPending w="w-8" /> : <PickNone />;

    return [
      {
        key: 'failure',
        label: ACC_TRACES_PICK_FAILURE,
        hint,
        numeric: true,
        descendingFirst: true,
        value: (a) => ran(a)?.failureRate ?? undefined,
        // The words the column shows, one per row with a figure: 0% or above it.
        facet: {
          param: 'traces',
          values: (a) => {
            const r = ran(a);
            if (!r) return [];
            return r.failed > 0 ? ['above'] : ['zero'];
          },
          labelOf: (id) => (id === 'above' ? ACC_PICK_FILTER_ABOVE_ZERO_PCT : ACC_PICK_FILTER_ZERO_PCT),
          order: ['zero', 'above'],
        },
        cell: (a) => {
          const r = ran(a);
          return figure(a, r?.failureRate != null ? pctText(r.failureRate) : undefined);
        },
      },
      {
        key: 'runs',
        label: ACC_TRACES_PICK_TRACES,
        hint,
        numeric: true,
        descendingFirst: true,
        value: (a) => facts.get(a.agent)?.runs,
        cell: (a) => {
          const runs = facts.get(a.agent)?.runs;
          if (runs !== undefined) return <PickFigure text={runs.toLocaleString('en-US')} />;
          return waiting(a) ? <PickPending w="w-6" /> : <PickNone />;
        },
      },
      {
        key: 'last',
        label: ACC_TRACES_PICK_LAST,
        descendingFirst: true,
        value: (a) => facts.get(a.agent)?.lastRunAt,
        cell: (a) => {
          const at = facts.get(a.agent)?.lastRunAt;
          if (at) return <PickTime text={compactTime(at)} />;
          return waiting(a) ? <PickPending w="w-10" /> : <PickNone />;
        },
      },
    ];
  }, [facts, waiting]);

  const pending = [...traceState.values()].some((e) => e.pending);
  const unreadCount = useMemo(() => {
    let n = 0;
    for (const entry of traceState.values()) {
      if (entry.readError) n += 1;
    }
    return n;
  }, [traceState]);
  const metrics = useMemo(
    () => tracesPickStatuses('adk-traces-pick-kpis', listedAgents, facts, pending, unreadCount),
    [listedAgents, facts, pending, unreadCount],
  );

  return (
    <AgentPickPage
      id="adk-traces-pick"
      route={ROUTES.DEV_TOOLS_ADK_TRACES}
      title={ADK_NAV_TRACES}
      loading={loading}
      error={error}
      onRetry={refetch}
      agents={listedAgents}
      columns={columns}
      unavailable={unavailable}
      rowPending={waiting}
      rowError={rowError}
      onVisibleChange={onVisibleChange}
      onOpen={(app, repo) => navigate(ROUTES.DEV_TOOLS_ADK_TRACES, { app, repo: repo ?? '' })}
      emptyTitle={ACC_HV2_FLEET_EMPTY_TITLE}
      emptyBody={ACC_HV2_FLEET_EMPTY_BODY}
      emptyCommand={ACC_HV2_FLEET_EMPTY_COMMAND}
      metricsKey="traces"
      metrics={metrics}
      metricLinks={TRACES_METRIC_LINKS}
    />
  );
};

// ── Monitoring ────────────────────────────────────────────────────────────────────────────────────────────────────

export const MonitoringPick: React.FC<{ spendCap?: number }> = () => {
  const navigate = useAppNavigate();
  const { canWrite } = useCapabilities();
  const { agents, rows, loading, error, refetch } = useHubPickList();

  // Count and list only listed agents (unlisted shadow services are excluded from Monitoring).
  const listedAgents = useMemo(() => agents.filter((a) => a.status !== 'unlisted'), [agents]);
  const listedRows = useMemo(() => listedAgentRows(rows), [rows]);

  // Home's shared hub read: `fleet-metrics/v1` via `useAgentReadings` + `useFleetMetrics`.
  const fleetScope = useFleetMetricsScope();
  const fleetEnabled = fleetScope.enabled && listedAgents.length > 0;
  const fleetMetricsRead = useFleetMetrics(fleetScope.query, { enabled: fleetEnabled });
  const { readings: fleetReadings, pending: fleetReadingsPending } = useAgentReadings({ enabled: listedAgents.length > 0 });
  const fleetMetrics = fleetMetricsRead.data ?? null;
  const hasHubFleetMetrics = Boolean(fleetMetrics && (fleetMetrics.metrics.length > 0 || fleetMetrics.agents.length > 0));
  const needsLegacySeries = !hasHubFleetMetrics && !fleetReadingsPending;

  // Legacy trace-series fallback only when the client serves an empty `fleet-metrics/v1` (e.g. unit-test fakes).
  const { series, total, targets } = useFleetKpiSeries(needsLegacySeries ? listedRows : []);
  const { visible, onVisibleChange } = useVisibleSlice(listedAgents);
  const extraTargets = useMemo(() => {
    if (!needsLegacySeries) return [];
    const read = new Set(targets.map((t) => `${t.agent}\u0000${t.env}`));
    return visible.flatMap((a) => kpiTargetsOf(a.rows, Number.POSITIVE_INFINITY).targets).filter((t) => !read.has(`${t.agent}\u0000${t.env}`));
  }, [needsLegacySeries, visible, targets]);
  const { series: extraSeries } = useKpiSeries(extraTargets);

  const baseFacts = useMemo(() => {
    if (hasHubFleetMetrics && fleetMetrics) {
      return monitoringPickFactsFromReadings(listedAgents, fleetReadings, fleetMetrics);
    }
    return needsLegacySeries && series ? monitoringPickFactsOf(kpiTotals(series), fleetReadings) : undefined;
  }, [hasHubFleetMetrics, fleetMetrics, listedAgents, fleetReadings, needsLegacySeries, series]);

  const facts = useMemo(() => {
    if (hasHubFleetMetrics && fleetMetrics) return baseFacts;
    return needsLegacySeries && series
      ? monitoringPickFactsOf(kpiTotals([...series, ...(extraSeries ?? [])]), fleetReadings)
      : undefined;
  }, [hasHubFleetMetrics, fleetMetrics, baseFacts, needsLegacySeries, series, extraSeries, fleetReadings]);

  const waiting = useCallback(
    (a: PickAgent) => {
      if (fleetReadingsPending) return pickMonitoringSeriesTarget(a) !== null;
      if (hasHubFleetMetrics) return false;
      return (!series || !extraSeries) && !facts?.has(a.agent) && pickMonitoringSeriesTarget(a) !== null;
    },
    [fleetReadingsPending, hasHubFleetMetrics, series, extraSeries, facts],
  );

  const unavailable = useCallback((a: PickAgent): string | null => {
    if (pickMonitoringSeriesTarget(a)) return null;
    if (a.extension && !a.rows.some((r) => !r.extension)) return extensionStageReason(ADK_NAV_MONITORING, a);
    return accStageGapNotOffered(ADK_NAV_MONITORING, a.agent);
  }, []);

  const p95ColumnLabel =
    hasHubFleetMetrics && displayLatencyIdOf(fleetMetrics) === 'latency_p95' ? ACC_KM_REQUEST_LATENCY : ACC_PICK_P95;

  const columns = useMemo<PickColumn[]>(() => {
    const hint = ADK_PAGE_RANGE_7D;
    const figure = (a: PickAgent, text: string | undefined) =>
      text !== undefined ? <PickFigure text={text} /> : waiting(a) ? <PickPending /> : <PickNone />;

    return [
      {
        key: 'errorRate',
        label: ACC_PICK_ERROR_RATE,
        hint,
        numeric: true,
        descendingFirst: true,
        value: (a) => {
          const f = facts?.get(a.agent);
          if (!f || f.errorRate === undefined) return undefined;
          if (!hasHubFleetMetrics && (f.requests ?? 0) <= 0) return undefined;
          return f.errorRate;
        },
        cell: (a) => {
          const f = facts?.get(a.agent);
          const rate =
            f && f.errorRate !== undefined && (hasHubFleetMetrics || (f.requests ?? 0) > 0) ? f.errorRate : undefined;
          return figure(a, rate !== undefined ? formatKpiRate(rate) : undefined);
        },
      },
      {
        key: 'p95',
        label: p95ColumnLabel,
        hint,
        numeric: true,
        descendingFirst: true,
        value: (a) => {
          const f = facts?.get(a.agent);
          if (!f || f.p95 === undefined) return undefined;
          if (!hasHubFleetMetrics && (f.requests ?? 0) <= 0) return undefined;
          return f.p95;
        },
        cell: (a) => {
          const f = facts?.get(a.agent);
          const p95 = f && f.p95 !== undefined && (hasHubFleetMetrics || (f.requests ?? 0) > 0) ? f.p95 : undefined;
          if (p95 != null) return <PickFigure text={formatKpiMs(p95)} />;
          return waiting(a) ? <PickPending /> : <PickNone />;
        },
      },
      {
        key: 'requests',
        label: ACC_PICK_REQUESTS,
        hint,
        numeric: true,
        descendingFirst: true,
        value: (a) => facts?.get(a.agent)?.requests,
        // The words the column shows, one per row with a figure: 0 or above it.
        facet: {
          param: 'traffic',
          values: (a) => {
            const f = facts?.get(a.agent);
            if (!f || f.requests === undefined) return [];
            return f.requests > 0 ? ['active'] : ['zero'];
          },
          labelOf: (id) => (id === 'active' ? ACC_PICK_FILTER_ABOVE_ZERO : ACC_PICK_FILTER_ZERO),
          order: ['zero', 'active'],
        },
        cell: (a) => countCell(facts?.get(a.agent)?.requests, waiting(a), compactNumber),
      },
    ];
  }, [facts, waiting, hasHubFleetMetrics, p95ColumnLabel]);

  const metrics = useMemo(() => {
    const prefix = 'adk-monitoring-pick-kpis';
    if (hasHubFleetMetrics && fleetMetrics) {
      const hubCatalog = new Map(fleetMetricsCatalog({ doc: fleetMetrics, prefix }).map((e) => [e.key, e.status]));
      const fallback = new Map(fleetKpiCatalog({ rows: listedRows, servingRows: total, fleetMetrics, prefix }).map((e) => [e.key, e.status]));
      const activeMetric = fleetMetrics.metrics.find((m) => m.id === 'active_deployments');
      const localOnly = activeMetric?.value === 0;
      const coverageMetric = localOnly
        ? fleetMetrics.metrics.find((m) => m.id === 'turns' && m.coverage.in_scope > 0)
        : fleetMetrics.metrics.find(
            (m) => (m.id === 'requests' || m.id === 'error_rate' || m.id === 'latency_p95') && m.coverage.in_scope > 0,
          );
      return monitoringPickStatuses(
        prefix,
        listedAgents,
        baseFacts,
        {
          requests: hubCatalog.get('requests') ?? fallback.get('requests')!,
          errors: hubCatalog.get('errors') ?? fallback.get('errors')!,
          latency: hubCatalog.get('latency') ?? fallback.get('latency')!,
        },
        coverageMetric?.coverage ?? null,
      );
    }
    const fleet = new Map(
      fleetKpiCatalog({ rows: listedRows, series, servingRows: total, fleetMetrics, prefix }).map((e) => [e.key, e.status]),
    );
    return monitoringPickStatuses(prefix, listedAgents, baseFacts, {
      requests: fleet.get('requests')!,
      errors: fleet.get('errors')!,
      latency: fleet.get('latency')!,
    });
  }, [hasHubFleetMetrics, fleetMetrics, listedAgents, listedRows, baseFacts, series, total]);

  return (
    <AgentPickPage
      id="adk-monitoring-pick"
      route={ROUTES.DEV_TOOLS_ADK_MONITORING}
      title={ADK_NAV_MONITORING}
      loading={loading}
      error={error}
      onRetry={refetch}
      agents={listedAgents}
      columns={columns}
      unavailable={unavailable}
      onVisibleChange={onVisibleChange}
      onOpen={(app, repo) => navigate(ROUTES.DEV_TOOLS_ADK_MONITORING, { app, repo: repo ?? '' })}
      emptyTitle={ACC_MONITORING_ALL_EMPTY_TITLE}
      emptyBody={ACC_MONITORING_ALL_EMPTY_BODY}
      emptyCommand={canWrite ? ACC_MONITORING_ALL_EMPTY_COMMAND : ''}
      metricsKey="monitoring"
      metrics={metrics}
      metricLinks={MONITORING_METRIC_LINKS}
    />
  );
};

// ── Playground ────────────────────────────────────────────────────────────────────────────────────────────────────

export const PlaygroundPick: React.FC = () => {
  const navigate = useAppNavigate();
  const { agents, loading, error, refetch } = useHubPickList();

  const unavailable = useCallback((a: PickAgent): string | null => {
    const canChat = a.rows.some((r) => r.you_can.includes('chat') || r.target === 'local');
    if (canChat) return null;
    if (a.status === 'unlisted') return accStageGapNotOffered(ADK_NAV_PLAYGROUND, a.agent);
    if (a.extension && !a.rows.some((r) => !r.extension)) return extensionStageReason(ADK_NAV_PLAYGROUND, a);
    return accStageGapViewOnly(ADK_NAV_PLAYGROUND, a.agent);
  }, []);

  const columns = useMemo<PickColumn[]>(
    () => [
      {
        key: 'runtime',
        label: ACC_HV2_COL_RUNTIME,
        shrink: true,
        value: (a) => a.runtime,
        facet: {
          param: 'runtime',
          // The word the cell shows, so options partition the rows.
          values: (a) => [a.runtime],
        },
        cell: (a) => <span className={ACC_CELL_TRUNCATE}>{a.runtime}</span>,
      },
      {
        key: 'last',
        label: ADK_SESSIONS_COL_LAST,
        descendingFirst: true,
        value: (a) => {
          const at = agentLastChangeOf(a);
          return at > 0 ? at : undefined;
        },
        cell: (a) => {
          const at = agentLastChangeOf(a);
          return at > 0 ? <PickTime text={compactTime(at)} /> : <PickNone />;
        },
      },
    ],
    [],
  );

  const metrics = useMemo(() => playgroundPickStatuses('adk-playground-pick-kpis', agents), [agents]);

  return (
    <AgentPickPage
      id="adk-playground-pick"
      route={ROUTES.DEV_TOOLS_ADK_PLAYGROUND}
      title={ADK_NAV_PLAYGROUND}
      loading={loading}
      error={error}
      onRetry={refetch}
      agents={agents}
      columns={columns}
      unavailable={unavailable}
      onOpen={(app, repo) => navigate(ROUTES.DEV_TOOLS_ADK_PLAYGROUND, { app, repo: repo ?? '' })}
      emptyTitle={ACC_HV2_FLEET_EMPTY_TITLE}
      emptyBody={ACC_HV2_FLEET_EMPTY_BODY}
      emptyCommand={ACC_HV2_FLEET_EMPTY_COMMAND}
      metricsKey="playground"
      metrics={metrics}
      metricLinks={PLAYGROUND_METRIC_LINKS}
    />
  );
};

// ── Inspect ───────────────────────────────────────────────────────────────────────────────────────────────────────

export const InspectorPick: React.FC = () => {
  const hub = useHubClient();
  const navigate = useAppNavigate();
  const { agents, loading, error, refetch } = useHubPickList();

  const { visible, onVisibleChange } = useVisibleSlice(agents);
  const infoQuery = useQuery({
    ...hubInfoQuery(hub),
    refetchOnWindowFocus: false,
  });

  const reachable = useMemo(
    () => (infoQuery.data?.runtimes ?? []).filter((r) => r.reachable && r.routes.some((rt) => rt.includes('app-info'))),
    [infoQuery.data],
  );

  // A runtime belongs to one (agent, repo): a group with a `repo` (same-name local repos) takes only its own runtime.
  const isReachable = useCallback(
    (a: PickAgent) => reachable.some((r) => r.agent === a.agent && (!a.repo || r.repo === a.repo)),
    [reachable],
  );

  const targets = useMemo(() => visible.filter(isReachable), [visible, isReachable]);

  const appQueries = useQueries({
    queries: targets.map((a) => ({
      queryKey: hubKeys.agentGraph(a.agent, undefined, a.repo),
      queryFn: async ({ signal }: { signal: AbortSignal }) =>
        toAdkAppGraph(await hub.getAgentGraph(a.agent, a.repo ? { repo: a.repo } : undefined, signal)),
      staleTime: staleFor('detail'),
      retry: false,
      refetchOnWindowFocus: false,
    })),
  });

  const appsByKey = useMemo(() => {
    const map = new Map<string, AdkAppGraph>();
    targets.forEach((a, i) => {
      const data = appQueries[i]?.data;
      if (data) map.set(groupKey(a), data);
    });
    return map;
  }, [targets, appQueries]);

  const unavailable = useCallback((a: PickAgent): string | null => {
    if (a.rows.some((r) => r.target === 'local')) return null;
    if (a.extension && !a.rows.some((r) => !r.extension)) return extensionStageReason(ACC_IA_NAV_INSPECTOR, a);
    return accStageGapNoLocalRepo(ACC_IA_NAV_INSPECTOR, a.agent);
  }, []);

  const facts = useMemo(
    () => new Map(agents.map((a) => [groupKey(a), inspectorPickOf(a, appsByKey.get(groupKey(a)))])),
    [agents, appsByKey],
  );

  // The model and counts come from the info read, then the agent's own app-info read.
  const waiting = useCallback(
    (a: PickAgent) => infoQuery.isPending || (!appsByKey.has(groupKey(a)) && appQueries[targets.findIndex((t) => groupKey(t) === groupKey(a))]?.isPending === true),
    [infoQuery.isPending, appsByKey, appQueries, targets],
  );

  const columns = useMemo<PickColumn[]>(
    () => [
      {
        key: 'model',
        label: ACC_INSPECTOR_PICK_MODEL,
        shrink: true,
        value: (a) => facts.get(groupKey(a))!.model,
        facet: {
          param: 'model',
          values: (a) => {
            const m = facts.get(groupKey(a))?.model;
            return m ? [m] : [];
          },
        },
        cell: (a) => {
          const model = facts.get(groupKey(a))!.model;
          return model ? <span className={ACC_CELL_TRUNCATE}>{model}</span> : waiting(a) ? <PickPending /> : <PickNone />;
        },
      },
      {
        key: 'tools',
        label: ACC_INSPECTOR_PICK_TOOLS,
        numeric: true,
        descendingFirst: true,
        value: (a) => facts.get(groupKey(a))!.tools,
        cell: (a) => countCell(facts.get(groupKey(a))!.tools, waiting(a)),
      },
      {
        key: 'subAgents',
        label: ACC_INSPECTOR_PICK_SUB_AGENTS,
        numeric: true,
        descendingFirst: true,
        value: (a) => facts.get(groupKey(a))!.subAgents,
        cell: (a) => countCell(facts.get(groupKey(a))!.subAgents, waiting(a)),
      },
    ],
    [facts, waiting],
  );

  const pending = infoQuery.isPending || appQueries.some((q) => q.isPending);
  const metrics = useMemo(() => inspectorPickStatuses('adk-inspector-pick-kpis', agents, facts, pending), [agents, facts, pending]);

  return (
    <AgentPickPage
      id="adk-inspector-pick"
      route={ROUTES.DEV_TOOLS_ADK_INSPECTOR}
      title={ACC_IA_NAV_INSPECTOR}
      loading={loading}
      error={error}
      onRetry={refetch}
      agents={agents}
      columns={columns}
      unavailable={unavailable}
      onVisibleChange={onVisibleChange}
      onOpen={(app, repo) => navigate(ROUTES.DEV_TOOLS_ADK_INSPECTOR, { app, repo: repo ?? '' })}
      emptyTitle={ACC_HV2_FLEET_EMPTY_TITLE}
      emptyBody={ACC_HV2_FLEET_EMPTY_BODY}
      emptyCommand={ACC_HV2_FLEET_EMPTY_COMMAND}
      metricsKey="inspect"
      metrics={metrics}
      metricLinks={INSPECTOR_METRIC_LINKS}
    />
  );
};
