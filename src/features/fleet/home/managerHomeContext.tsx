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
 * Shared Hub-backed state for Manager Home's 6 foldable/reorderable groups and its detail views.
 * Provided once by `FleetPage` and `ManagerHomeDetailPage` over `useManagerScope()`, `useFleetMetrics()`,
 * `useSignals()`, `listSources()`, `useFleetKpiState()`, `useAgentEvalRead()`, and `useAllAgentsEvalModel()`
 * so groups and folded summaries share one data pass.
 */
import React, { createContext, useCallback, useContext, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  hubClientId,
  hubKeys,
  staleFor,
  type FleetMetricsDoc,
  type FleetMetricsQuery,
  type FleetMetricsRange,
  type MetricsDoc,
  type SignalsDoc,
  type SourceQueryDoc,
  type SourceStatusDoc,
} from '../../../hub/index.ts';
import { envKeyOf } from '../../../ui/shared/environment.ts';
import type { KeyMetricsEntry } from '../../metrics/KeyMetricsSection.tsx';
import { useFleetKpiState } from '../../../platform/metrics/fleetKpis.ts';
import {
  DEFAULT_FLEET_METRICS_QUERY,
  FleetMetricsScopeProvider,
  sameFleetMetricsQuery,
  useFleetMetrics,
  useFleetMetricsScope,
} from '../../../platform/metrics/readout/index.ts';
import { useSignals } from '../../../platform/signals/index.ts';
import { useHubClient } from '../../../platform/query/index.ts';
import {
  useAllAgentsEvalModel,
  type AllAgentsEvalModelResult,
} from '../../../platform/fleet/allAgentsRunsModel.ts';
import { useManagerScope, type ManagerScopeState } from '../manager/managerModel.ts';
import type { FleetEvalFact } from '../../../platform/fleet/fleetModel.ts';
import { useAgentEvalRead } from '../tables/useAgentEvalFacts.ts';
import { listedGroupsOf, type AgentGroup } from '../../../platform/fleet/allAgentsModel.ts';
import { fill } from '../../../platform/shared/evalFormat.ts';
import {
  ACC_MGR_READ_FAILED,
  ACC_MGR_READ_PART_EVALS,
  ACC_MGR_READ_PART_METRICS,
  ACC_MGR_READ_PART_SIGNALS,
  ACC_MGR_READ_PART_SOURCES,
} from '../../../copy/managerHome.ts';
import { accEvalSummaryPartialFailed } from '../../../copy/eval.ts';

export interface ManagerHomeData {
  scope: ManagerScopeState;
  agentGroups: AgentGroup[];
  kpis: KeyMetricsEntry[];
  /** The fleet read every Manager surface shares (`FleetMetricsScopeProvider`): its cards and its agents table. */
  fleetMetricsScope?: FleetMetricsQuery;
  /** False while a team has no agents: the scope's reads wait. */
  fleetMetricsEnabled?: boolean;
  fleetMetrics?: FleetMetricsDoc | null;
  signals?: SignalsDoc | null;
  sourcesStatus?: SourceStatusDoc | null;
  billingQuery?: SourceQueryDoc | null;
  readErrorMessage?: string | null;
  retryReadErrors?: () => void;
  refreshSources?: () => Promise<void>;
  evals: Readonly<Record<string, FleetEvalFact | undefined>>;
  evalsPending?: boolean;
  evalModel: AllAgentsEvalModelResult;
  /** Optional metrics map kept for backward compatibility in pure model tests. */
  metrics?: { day: MetricsDoc | null; week: MetricsDoc | null };
  openAgent: (agent: string, repo?: string) => void;
  openAgentIn: (route: string, agent: string) => void;
}

const ManagerHomeContext = createContext<ManagerHomeData | null>(null);

export const ManagerHomeProvider: React.FC<{
  value: ManagerHomeData;
  children: React.ReactNode;
}> = ({ value, children }) => (
  <ManagerHomeContext.Provider value={value}>
    <FleetMetricsScopeProvider query={value.fleetMetricsScope ?? DEFAULT_FLEET_METRICS_QUERY} enabled={value.fleetMetricsEnabled ?? true}>
      {children}
    </FleetMetricsScopeProvider>
  </ManagerHomeContext.Provider>
);

/**
 * The Manager Home data when the host has it, else none, with the providers always in place: a host whose sections
 * gain or lose their Manager data (a view's first Manager section added, or its Undo) changes a value here, never the
 * tree, so nothing under it mounts again. `scopesMetrics`: the fleet reads below take Manager Home's query (as under
 * `ManagerHomeProvider`); otherwise they keep the scope above. A query that asks for the same read as the scope above
 * (Manager with no team: 7 days, every agent) keeps the scope above, so a Builder add of a first Manager section does
 * not render every fleet read on the page again (its Key metrics and its Agents table).
 */
export const ManagerHomeSlot: React.FC<{
  value: ManagerHomeData | null;
  scopesMetrics: boolean;
  children: React.ReactNode;
}> = ({ value, scopesMetrics, children }) => {
  const outer = useFleetMetricsScope();
  const own = scopesMetrics && value !== null;
  const ownQuery = own ? (value.fleetMetricsScope ?? DEFAULT_FLEET_METRICS_QUERY) : outer.query;
  return (
    <ManagerHomeContext.Provider value={value}>
      <FleetMetricsScopeProvider
        query={sameFleetMetricsQuery(ownQuery, outer.query) ? outer.query : ownQuery}
        enabled={own ? (value.fleetMetricsEnabled ?? true) : outer.enabled}
      >
        {children}
      </FleetMetricsScopeProvider>
    </ManagerHomeContext.Provider>
  );
};

export function useManagerHomeData(): ManagerHomeData {
  const ctx = useContext(ManagerHomeContext);
  if (!ctx) throw new Error('useManagerHomeData must be used inside ManagerHomeProvider');
  return ctx;
}

function filterFleetMetricsByEnv(
  doc: FleetMetricsDoc | null,
  envFilter: string | null,
  inScopeCount: number,
): FleetMetricsDoc | null {
  if (!doc || !envFilter) return doc;
  const agents = doc.agents.filter((a) => Boolean(a.env && envKeyOf(a.env) === envFilter));
  const metrics = doc.metrics.map((metric) => {
    const vals: number[] = [];
    const prevs: number[] = [];
    const modelTotals = new Map<string, { label: string; value: number }>();
    const seriesTotals = new Map<string, number>();
    const breakdownTotals = new Map<string, { label: string; value: number }>();
    const isAdditive = metric.kind === 'count' || metric.kind === 'flow';
    for (const entry of agents) {
      const reading = entry.values[metric.id];
      if (!reading || reading.value === null || !Number.isFinite(reading.value)) continue;
      vals.push(reading.value);
      if (reading.previous_value !== null && reading.previous_value !== undefined && Number.isFinite(reading.previous_value)) {
        prevs.push(reading.previous_value);
      }
      if (reading.by_model?.length) {
        for (const row of reading.by_model) {
          if (row.value === null || !Number.isFinite(row.value) || row.value <= 0) continue;
          const prev = modelTotals.get(row.key);
          modelTotals.set(row.key, {
            label: row.label || row.key,
            value: (prev?.value ?? 0) + row.value,
          });
        }
      }
      if (isAdditive && reading.breakdown?.length) {
        for (const row of reading.breakdown) {
          if (row.value === null || !Number.isFinite(row.value) || row.value < 0) continue;
          const prev = breakdownTotals.get(row.key);
          breakdownTotals.set(row.key, {
            label: row.label || row.key,
            value: (prev?.value ?? 0) + row.value,
          });
        }
      }
      if (isAdditive && reading.series?.length) {
        for (const pt of reading.series) {
          if (pt.value === null || !Number.isFinite(pt.value)) continue;
          seriesTotals.set(pt.start, (seriesTotals.get(pt.start) ?? 0) + pt.value);
        }
      }
    }
    const value =
      vals.length > 0
        ? isAdditive
          ? vals.reduce((sum, v) => sum + v, 0)
          : vals.reduce((sum, v) => sum + v, 0) / vals.length
        : null;
    const previous_value =
      prevs.length > 0
        ? isAdditive
          ? prevs.reduce((sum, v) => sum + v, 0)
          : prevs.reduce((sum, v) => sum + v, 0) / prevs.length
        : null;
    const totalModelValue = [...modelTotals.values()].reduce((sum, r) => sum + r.value, 0);
    const by_model =
      modelTotals.size > 0
        ? [...modelTotals.entries()]
            .map(([key, item]) => ({
              key,
              label: item.label,
              value: item.value,
              share: totalModelValue > 0 ? item.value / totalModelValue : 0,
            }))
            .sort((a, b) => (b.value ?? 0) - (a.value ?? 0))
        : undefined;
    // When some agents report 2-way (`input`, `output`) and others report 3-way (`uncached_input`,
    // `cached_input`, `output`), collapse cleanly to 2-way so cache hit % is never computed on a partial numerator.
    if (
      breakdownTotals.has('input') &&
      (breakdownTotals.has('cached_input') || breakdownTotals.has('uncached_input'))
    ) {
      const mergedInput =
        (breakdownTotals.get('input')?.value ?? 0) +
        (breakdownTotals.get('uncached_input')?.value ?? 0) +
        (breakdownTotals.get('cached_input')?.value ?? 0);
      const existingLabel = breakdownTotals.get('input')?.label || 'Input';
      breakdownTotals.delete('uncached_input');
      breakdownTotals.delete('cached_input');
      breakdownTotals.set('input', { label: existingLabel, value: mergedInput });
    }
    const totalBreakdownValue = [...breakdownTotals.values()].reduce((sum, r) => sum + r.value, 0);
    const breakdown =
      breakdownTotals.size > 0
        ? [...breakdownTotals.entries()].map(([key, item]) => ({
            key,
            label: item.label,
            value: item.value,
            share: totalBreakdownValue > 0 ? item.value / totalBreakdownValue : 0,
          }))
        : undefined;
    const series =
      seriesTotals.size > 0
        ? [...seriesTotals.entries()]
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([start, v]) => ({ start, value: v }))
        : undefined;
    return {
      ...metric,
      value,
      previous_value,
      delta: value !== null && previous_value !== null ? value - previous_value : null,
      coverage: { measured: vals.length, in_scope: inScopeCount },
      by_model,
      breakdown,
      ...(series ? { series } : {}),
    };
  });
  return { ...doc, agents, metrics };
}

export function useBuildManagerHomeData({
  openAgent,
  openAgentIn,
  env,
  agents,
  range = '7d',
}: {
  openAgent: (agent: string, repo?: string) => void;
  openAgentIn: (route: string, agent: string) => void;
  env?: string;
  agents?: readonly string[];
  range?: FleetMetricsRange;
}): ManagerHomeData {
  const scope = useManagerScope({ env, agents });
  const client = useHubClient();
  const project = scope.team?.projects.length === 1 ? scope.team.projects[0] : undefined;
  const scopedAgents = useMemo(() => {
    const explicit = agents && agents.length > 0 ? [...agents].sort() : undefined;
    if (scope.team) {
      return [...scope.byAgent.keys()].sort();
    }
    return explicit;
  }, [scope.team, scope.byAgent, agents]);
  const fleetMetricsEnabled = !scope.team || (scopedAgents !== undefined && scopedAgents.length > 0);
  const agentGroups = useMemo(() => listedGroupsOf(scope.allAgentsByAgent), [scope.allAgentsByAgent]);
  const fleetMetricsScope = useMemo<FleetMetricsQuery>(
    () => ({
      range,
      ...(project ? { project } : {}),
      ...(scopedAgents && scopedAgents.length > 0 ? { agent: scopedAgents } : {}),
    }),
    [range, project, scopedAgents],
  );
  const fleetMetricsQuery = useFleetMetrics(fleetMetricsScope, { enabled: fleetMetricsEnabled });
  const signalsQuery = useSignals({ view: 'all', ...(project ? { project } : {}) });
  const sourcesQuery = useQuery<SourceStatusDoc, Error>({
    queryKey: hubKeys.sources(hubClientId(client), project ? { project } : {}),
    queryFn: ({ signal }) => client.listSources(project ? { project } : {}, signal),
    staleTime: staleFor('catalog'),
    refetchOnWindowFocus: false,
    retry: false,
  });
  const rawFleetMetrics = fleetMetricsEnabled ? (fleetMetricsQuery.data ?? null) : null;
  const fleetMetrics = useMemo(
    () => filterFleetMetricsByEnv(rawFleetMetrics, scope.envFilter, scope.byAgent.size),
    [rawFleetMetrics, scope.envFilter, scope.byAgent.size],
  );
  const agentFilterSet = useMemo(
    () => (agents && agents.length > 0 ? new Set(agents) : null),
    [agents],
  );
  const rawSignals = signalsQuery.isStreaming ? null : (signalsQuery.data ?? null);
  const signals = useMemo<SignalsDoc | null>(() => {
    if (!rawSignals || (!scope.envFilter && !agentFilterSet)) return rawSignals;
    return {
      ...rawSignals,
      signals: rawSignals.signals.filter((s) => {
        if (agentFilterSet && !agentFilterSet.has(s.agent)) return false;
        if (scope.envFilter && !(s.env ? envKeyOf(s.env) === scope.envFilter : scope.byAgent.has(s.agent))) {
          return false;
        }
        return true;
      }),
    };
  }, [rawSignals, scope.envFilter, scope.byAgent, agentFilterSet]);
  const sourcesStatus = sourcesQuery.data ?? null;
  const billingReady = Boolean(
    sourcesStatus?.sources.some((s) => s.id === 'cloud_billing_export' && s.status === 'ready') &&
      typeof client.querySource === 'function',
  );
  const billingQueryReq = useQuery<SourceQueryDoc, Error>({
    queryKey: hubKeys.sourceQuery(hubClientId(client), 'cloud_billing_export', {
      measure: ['project_vertex_spend', 'agent_billed_spend'],
      range,
      ...(project ? { project } : {}),
    }),
    queryFn: ({ signal }) =>
      client.querySource(
        'cloud_billing_export',
        {
          measure: ['project_vertex_spend', 'agent_billed_spend'],
          range,
          ...(project ? { project } : {}),
        },
        signal,
      ),
    enabled: billingReady,
    staleTime: staleFor('catalog'),
    refetchOnWindowFocus: false,
    retry: false,
  });
  const billingQuery = billingReady ? (billingQueryReq.data ?? null) : null;
  const fleetMetricsError = fleetMetricsEnabled ? ((fleetMetricsQuery.error as Error | null) ?? null) : null;
  const signalsError = (signalsQuery.error as Error | null) ?? null;
  const sourcesError = (sourcesQuery.error as Error | null) ?? null;
  // Pass the team-scoped queries into `useFleetKpiState` because `useBuildManagerHomeData` runs outside `FleetMetricsScopeProvider`.
  const { kpis } = useFleetKpiState({
    rows: scope.listedRows,
    rowsPending: !scope.hub.data && !scope.hub.error,
    prefix: 'acc-manager-home-kpi',
    fleetMetrics: {
      data: fleetMetrics,
      isPending: fleetMetricsEnabled && fleetMetricsQuery.isPending,
    },
    signals: {
      data: signals,
      isPending: signalsQuery.isPending || signalsQuery.isStreaming,
    },
    sources: {
      data: sourcesStatus,
      isPending: sourcesQuery.isPending,
      isError: sourcesQuery.isError,
    },
  });
  const { evals, pending: evalsPending, error: evalReadError, failedAgents: evalReadFailedAgents, retry: retryEvals } = useAgentEvalRead(scope.listedAgents);
  const evalModel = useAllAgentsEvalModel({ rows: scope.scopedRows });
  const evalsError = evalReadError ?? evalModel.error ?? evalModel.partialError;
  const failedEvalAgents = evalReadFailedAgents.length > 0 ? evalReadFailedAgents : evalModel.failedSummaryAgents;

  const readErrorMessage = useMemo(() => {
    const failed: { label: string; error: Error }[] = [];
    if (fleetMetricsError) failed.push({ label: ACC_MGR_READ_PART_METRICS, error: fleetMetricsError });
    if (signalsError) failed.push({ label: ACC_MGR_READ_PART_SIGNALS, error: signalsError });
    if (sourcesError) failed.push({ label: ACC_MGR_READ_PART_SOURCES, error: sourcesError });
    if (evalsError) failed.push({ label: ACC_MGR_READ_PART_EVALS, error: evalsError });
    if (!failed.length) return null;
    if (failed.length === 1 && evalsError && failedEvalAgents.length > 0) {
      return accEvalSummaryPartialFailed(failedEvalAgents, evalsError.message);
    }
    return fill(ACC_MGR_READ_FAILED, {
      parts: failed.map((f) => f.label).join(', '),
      message: failed[0].error.message,
    });
  }, [fleetMetricsError, signalsError, sourcesError, evalsError, failedEvalAgents]);

  const retryReadErrors = useCallback(() => {
    if (fleetMetricsError) void fleetMetricsQuery.refetch();
    if (signalsError) void signalsQuery.refetch();
    if (sourcesError) void sourcesQuery.refetch();
    if (evalReadError) retryEvals();
    if (evalModel.error || evalModel.partialError) evalModel.refetch();
  }, [fleetMetricsError, fleetMetricsQuery, signalsError, signalsQuery, sourcesError, sourcesQuery, evalReadError, retryEvals, evalModel]);

  const refreshSources = useCallback(async () => {
    await Promise.all([sourcesQuery.refetch(), signalsQuery.refetch()]);
  }, [sourcesQuery, signalsQuery]);

  return useMemo(
    () => ({
      scope,
      agentGroups,
      kpis,
      fleetMetricsScope,
      fleetMetricsEnabled,
      fleetMetrics,
      signals,
      sourcesStatus,
      billingQuery,
      readErrorMessage,
      retryReadErrors,
      refreshSources,
      evals,
      evalsPending,
      evalModel,
      openAgent,
      openAgentIn,
    }),
    [
      scope,
      agentGroups,
      kpis,
      fleetMetricsScope,
      fleetMetricsEnabled,
      fleetMetrics,
      signals,
      sourcesStatus,
      billingQuery,
      readErrorMessage,
      retryReadErrors,
      refreshSources,
      evals,
      evalsPending,
      evalModel,
      openAgent,
      openAgentIn,
    ],
  );
}
