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
 * The Agent Overview's reads, all through `HubClient`: the agent's `agents-list/v1` rows (the shared cached read
 * Home and the nav use), its eval runs (`/evals/runs`), and the serving revision of the furthest environment it
 * serves in (`/revisions`). Local, deployed and catalog-only agents all read the same way; a read that fails leaves its
 * facts empty rather than failing the page, except the rows, which the page needs.
 *
 * `useOverviewReadings` adds Monitoring's scorecards on the deployment Monitoring opens (`adkKeys.metrics` with
 * `ADK_MONITORING_DEFAULT`) and passively reuses any already-cached agent tree (`adkKeys.graph`) without
 * triggering `/app-info` on Overview open (Overview renders no graph section; Inspect and Playground own it).
 */
import { useCallback, useMemo, useSyncExternalStore } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { isFixtureTransport } from '../../../hub/index.ts';
import { getMetrics } from '../../../platform/core/hubMappers.ts';
import { useHubClient } from '../../../platform/query/index.ts';
import { useCapabilities } from '../../../platform/shared/capabilitiesStore.ts';
import { ADK_MONITORING_DEFAULT, keys, operateDeployment, useAppDeployments } from '../../../platform/core/state.ts';
import type { AdkAppGraph, MetricSummary } from '../../../platform/core/adkTypes.ts';
import { mergeRowLifecycle, useAgentRows, useAgentsLifecycle, useHubAgents } from '../../../platform/fleet/useHubAgents.ts';
import { useSignals } from '../../../platform/signals/index.ts';
import { hasDeployableRow, isUnlisted } from '../../../platform/core/extensionRowsModel.ts';
import { evalFactFromHubList } from '../../../platform/fleet/useFleetEvals.tsx';
import { EVAL_RUNNING_POLL_MS, useHasActiveCliEval } from '../../../platform/evals/evalsSource.ts';
import { monitoringSummaries } from '../../monitoring/monitoringModel.ts';
import {
  extensionAgentRow,
  lifecycleTracked,
  overviewFactsOf,
  revisionEnvOf,
  rowLifecycleOf,
  type OverviewFacts,
} from '../../../platform/fleet/agentOverviewModel.ts';
import { hubAgent, overviewDatasetsQuery, overviewEvalsQuery, overviewRevisionsQuery } from '../../../platform/fleet/agentOverviewQueries.ts';
export { hubAgent, overviewDatasetsQuery, overviewEvalsQuery, overviewRevisionsQuery } from '../../../platform/fleet/agentOverviewQueries.ts';

export function useAgentOverview(app: string): { facts: OverviewFacts | null; isLoading: boolean; error: Error | null; refetch: () => void } {
  const hubClient = useHubClient();
  const agent = hubAgent(app);
  const [searchParams] = useSearchParams();
  const { canWrite, canWriteCloud } = useCapabilities({ params: searchParams });
  const rowsQuery = useAgentRows();
  const hub = useHubAgents({ unlistedIfMissing: agent });
  const primaryRows = useMemo(() => (rowsQuery.data ?? []).filter((r) => r.agent === agent), [rowsQuery.data, agent]);
  const baseRows = useMemo(
    () => (primaryRows.length ? primaryRows : (hub.data?.rows ?? []).filter((r) => r.agent === agent)),
    [primaryRows, hub.data, agent],
  );
  const known = baseRows.length > 0;
  const unlistedOnly = known && baseRows.every(isUnlisted);
  const tracked = known && !unlistedOnly && lifecycleTracked(baseRows);
  const { byAgent: hubLifecycles, pending: lifecyclePending } = useAgentsLifecycle(tracked);
  const rows = useMemo(() => mergeRowLifecycle(baseRows, hubLifecycles), [baseRows, hubLifecycles]);
  const waitingLifecycle = tracked && !rowLifecycleOf(rows)?.stage && lifecyclePending;
  const activeCliEval = useHasActiveCliEval(agent || undefined);
  const evals = useQuery({
    ...overviewEvalsQuery(agent, hubClient),
    enabled: known && !unlistedOnly,
    retry: false,
    refetchOnWindowFocus: false,
    refetchInterval: (query) => {
      if (activeCliEval) return EVAL_RUNNING_POLL_MS;
      const runs = query.state.data?.runs;
      if (
        Array.isArray(runs) &&
        runs.some((r) => typeof r === 'object' && r !== null && String((r as { state?: unknown }).state ?? '').toUpperCase() === 'RUNNING')
      ) {
        return EVAL_RUNNING_POLL_MS;
      }
      return false;
    },
  });
  // Core has no revisions of an agent an extension serves or an unlisted service.
  const env = !unlistedOnly && extensionAgentRow(rows) === null ? revisionEnvOf(rows) : null;
  const revisions = useQuery({ ...overviewRevisionsQuery(agent, env ?? '', undefined, hubClient), enabled: known && !!env, retry: false, refetchOnWindowFocus: false });
  // Datasets matter only before the first eval: with no run, an owner with no dataset creates one first.
  const doc = evals.data;
  const noEvalYet = !!doc && !(Array.isArray(doc.runs) && doc.runs.length);
  const datasets = useQuery({ ...overviewDatasetsQuery(app, hubClient), enabled: known && !unlistedOnly && noEvalYet, retry: false, refetchOnWindowFocus: false });
  const signalsQuery = useSignals({ view: 'attention' }, { enabled: known && !unlistedOnly });
  const facts = useMemo<OverviewFacts | null>(() => {
    if (!known) return null;
    const current = revisions.data?.current;
    const latest = doc ? evalFactFromHubList(doc).latest : null;
    return overviewFactsOf(agent, rows, doc, {
      revision: typeof current === 'string' ? current : null,
      revisionEnv: env,
      evalCompare: latest ? { latest: latest.id, baseline: latest.baselineId } : null,
      ...(datasets.data ? { datasets: datasets.data.length } : {}),
      revisionLoading: !!env && revisions.isPending,
      ...(signalsQuery.data?.signals ? { signals: signalsQuery.data.signals } : {}),
      canWrite,
      canWriteCloud,
    });
  }, [known, agent, rows, doc, revisions.data, revisions.isPending, env, datasets.data, signalsQuery.data, canWrite, canWriteCloud]);
  const waitingSupplement = primaryRows.length === 0 && rowsQuery.data !== undefined && hub.isLoading;
  return {
    facts,
    // The page waits for the rows and the eval facts its next best action reads; revisions only fill a fact.
    isLoading:
      rowsQuery.isLoading ||
      waitingSupplement ||
      waitingLifecycle ||
      (known && !unlistedOnly && (evals.isLoading || (noEvalYet && datasets.isLoading))),
    error: (rowsQuery.error as Error | null) ?? null,
    refetch: () => {
      void rowsQuery.refetch();
      void hub.refetch();
      if (!unlistedOnly) void evals.refetch();
      if (env) void revisions.refetch();
    },
  };
}

/** Cached agent tree (never probed by Overview) and Monitoring's scorecards: `undefined` while loading, `null` when none. */
export function useOverviewReadings(app: string): { graph: AdkAppGraph | null | undefined; summaries: readonly MetricSummary[] | null | undefined } {
  const hubClient = useHubClient();
  // An agent an extension serves or an unlisted service has no deployment core reads, so Monitoring is skipped once the rows say so.
  const rowsQuery = useAgentRows();
  const agent = hubAgent(app);
  const hub = useHubAgents({ unlistedIfMissing: agent });
  const primary = (rowsQuery.data ?? []).filter((r) => r.agent === agent);
  const matched = primary.length ? primary : (hub.data?.rows ?? []).filter((r) => r.agent === agent);
  const unlistedOnly = matched.length > 0 && matched.every(isUnlisted);
  const rowsPending = rowsQuery.isPending && hub.isPending;
  const skipReads =
    (rowsQuery.data === undefined && hub.data === undefined) ||
    unlistedOnly ||
    !hasDeployableRow(matched) ||
    extensionAgentRow(matched) !== null;
  const deployments = useAppDeployments(skipReads ? '' : app);
  const deployment = operateDeployment(deployments.mine, ADK_MONITORING_DEFAULT.prefer);
  const metrics = useQuery({
    queryKey: keys.metrics(app, deployment?.id, ADK_MONITORING_DEFAULT.range),
    queryFn: ({ signal }) => getMetrics(hubClient, app, deployment!.id, ADK_MONITORING_DEFAULT.range, signal),
    enabled: !!deployment,
    retry: false,
  });
  // Overview renders no graph section; subscribe passively to both bare `keys.graph(app)` and env-scoped
  // `[...keys.graph(app), env]` keys so optional Build KPIs update when Inspect/Playground caches the tree later.
  const queryClient = useQueryClient();
  const preferredGraphEnv = revisionEnvOf(matched);
  const readCachedGraph = useCallback((): AdkAppGraph | null => {
    if (!app) return null;
    const direct = queryClient.getQueryData<AdkAppGraph>(keys.graph(app));
    if (direct) return direct;
    const entries = queryClient.getQueriesData<AdkAppGraph>({ queryKey: keys.graph(app) });
    if (preferredGraphEnv) {
      const envHit = entries.find(([k, d]) => d !== undefined && k.length === 4 && k[3] === preferredGraphEnv)?.[1];
      if (envHit) return envHit;
    }
    return entries.find(([, d]) => d !== undefined)?.[1] ?? null;
  }, [queryClient, app, preferredGraphEnv]);
  const subscribeGraph = useCallback(
    (onStoreChange: () => void) => {
      if (!app) return () => {};
      const prefix = keys.graph(app);
      return queryClient.getQueryCache().subscribe((event) => {
        const k = event.query.queryKey;
        if (k.length >= prefix.length && prefix.every((part, i) => k[i] === part)) {
          onStoreChange();
        }
      });
    },
    [queryClient, app],
  );
  const graph = useSyncExternalStore(subscribeGraph, readCachedGraph, readCachedGraph);
  const summaries = useMemo(() => {
    if (rowsPending || deployments.isLoading) return undefined;
    if (!deployment || metrics.isError) return null;
    return metrics.data ? monitoringSummaries(app, metrics.data, isFixtureTransport(hubClient)) : undefined;
  }, [rowsPending, deployments.isLoading, deployment, metrics.isError, metrics.data, app, hubClient]);
  return { graph, summaries };
}
