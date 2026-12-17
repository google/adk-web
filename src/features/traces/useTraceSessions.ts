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
 * Session reader for the ADK Traces view, unified through `HubClient`:
 *   - Local agents served by `adk web`: reads full sessions via `adkSessions.ts` (`listSessions` / `getSession`).
 *   - Deployed agents without local service: resolves the operate deployment and reads trajectories via
 *     `HubClient.listTraces` / `HubClient.getTrace` (`listCloudSessions` / `getCloudSession` when `cloudDetails` is enabled).
 */
import { useMemo } from 'react';
import { useQueries, useQuery } from '@tanstack/react-query';
import { getCloudSession, listCloudSessions, listDeployments } from '../../platform/core/hubMappers.ts';
import { listApps } from '../../platform/core/runtimeScope.ts';
import { useHubClient } from '../../platform/query/index.ts';
import { getSession, listSessions } from './adkSessions.ts';
import { keys, operateDeployment } from '../../platform/core/state.ts';
import type { AdkSession, Deployment } from '../../platform/core/adkTypes.ts';
import { hubInfoQuery, isLocalRuntimeSupported, staleFor } from '../../hub/index.ts';

/** Maximum newest sessions read in full per agent. */
const TRACES_SESSION_CAP = 24;

export interface TraceSessions {
  /** Where the sessions come from: `local` (`adk web`), `cloud` (deployment), or `none`. */
  source: 'local' | 'cloud' | 'none';
  /** The deployment read, for `View logs` links; `null` for local agents. */
  deploymentId: string | null;
  /** Whether the session list or any full session is still loading. */
  loading: boolean;
  /** Sessions read so far, newest first. */
  sessions: AdkSession[];
}

export interface UseTraceSessionsOptions {
  /** Whether to eagerly hydrate deployed session trajectories via `getCloudSession` (`getTrace`). Defaults to `true`. */
  cloudDetails?: boolean;
}

const newest = <T extends { lastUpdateTime: number }>(list: readonly T[]) =>
  [...list].sort((a, b) => b.lastUpdateTime - a.lastUpdateTime).slice(0, TRACES_SESSION_CAP);

const mineOf = (deployments: readonly Deployment[] | undefined) =>
  (deployments ?? []).filter((d) => d.matchesApp).sort((a, b) => Number(b.state === 'ready') - Number(a.state === 'ready'));

const localList = (q: { data?: unknown }) => (Array.isArray(q.data) ? (q.data as AdkSession[]) : undefined);

const pending = (d: { isPending: boolean; fetchStatus: string }) => d.isPending && d.fetchStatus !== 'idle';

/** Reads each agent's sessions on shared query keys (`adkKeys`). */
function useTraceSessionsOf(
  apps: readonly string[],
  userId: string,
  options: UseTraceSessionsOptions = {},
): Map<string, TraceSessions> {
  const hub = useHubClient();
  const fetchCloudDetails = options.cloudDetails !== false;
  const here = useQuery({ queryKey: keys.apps, queryFn: () => listApps(hub), staleTime: staleFor('detail') });
  const herePending = pending(here);
  const hubInfo = useQuery({ ...hubInfoQuery(hub), enabled: apps.some(Boolean) });
  const infoPending = pending(hubInfo);
  const served = (app: string): boolean | undefined => {
    if (!app || herePending || infoPending) return undefined;
    if (!isLocalRuntimeSupported(hubInfo.data?.runtimes, app)) return false;
    if (here.data) return here.data.includes(app);
    return here.isError || here.failureCount > 0 || !herePending ? false : undefined;
  };
  const servedOf = apps.map(served);

  const localLists = useQueries({
    queries: apps.map((app, i) => ({
      queryKey: keys.sessions(app, userId),
      queryFn: ({ signal }) => listSessions(hub, app, userId, undefined, undefined, signal),
      enabled: servedOf[i] === true && !!app,
      staleTime: staleFor('activity'),
    })),
  });
  const localCandidates = apps.flatMap((app, i) => {
    const list = servedOf[i] === true ? localList(localLists[i]) : undefined;
    return list ? newest(list).map((s) => ({ app, s })) : [];
  });
  const localDetails = useQueries({
    queries: localCandidates.map(({ app, s }) => ({
      queryKey: ['adk', 'inspector', 'session', app, userId, s.id, s.lastUpdateTime] as const,
      queryFn: ({ signal }) => getSession(hub, app, userId, s.id, undefined, undefined, signal),
      staleTime: staleFor('static'),
    })),
  });

  const deploymentLists = useQueries({
    queries: apps.map((app, i) => ({
      queryKey: keys.deployments(app),
      queryFn: () => listDeployments(hub, app),
      enabled: fetchCloudDetails && !!app && servedOf[i] === false,
      staleTime: staleFor('status'),
    })),
  });
  const deployments = apps.map((_, i) =>
    servedOf[i] === false ? operateDeployment(mineOf(deploymentLists[i]?.data?.deployments)) : null,
  );
  const cloudLists = useQueries({
    queries: apps.map((app, i) => ({
      queryKey: ['adk', 'inspector', 'cloud-sessions', app, deployments[i]?.id ?? null] as const,
      queryFn: () => listCloudSessions(hub, app, deployments[i]!.id),
      enabled: fetchCloudDetails && !!deployments[i],
      staleTime: staleFor('catalog'),
      retry: false,
    })),
  });
  const cloudCandidates = fetchCloudDetails
    ? apps.flatMap((app, i) => {
        const d = deployments[i];
        if (!d) return [];
        const summaries = [...(cloudLists[i]?.data?.sessions ?? [])]
          .sort((a, b) => (b.startedAt ?? 0) - (a.startedAt ?? 0))
          .slice(0, TRACES_SESSION_CAP);
        return summaries.map((s) => ({
          app,
          d,
          s,
          traceId: s.traceIds[0] ?? s.id,
        }));
      })
    : [];
  const cloudDetails = useQueries({
    queries: cloudCandidates.map(({ app, d, s, traceId }) => ({
      queryKey: ['adk', 'inspector', 'cloud-session', app, d.id, traceId, s.startedAt ?? 0] as const,
      queryFn: () => getCloudSession(hub, app, d.id, traceId, userId),
      staleTime: staleFor('static'),
      retry: false,
    })),
  });

  const result = new Map<string, TraceSessions>();
  apps.forEach((app, i) => {
    const localListFailed = servedOf[i] === true && Boolean(localLists[i]?.isError);
    const local = servedOf[i] === true && !localListFailed;
    const cloud = servedOf[i] === false;
    const deployment = deployments[i];
    const list = deploymentLists[i];
    const details = local
      ? localDetails.filter((_, j) => localCandidates[j].app === app)
      : cloudDetails.filter((_, j) => cloudCandidates[j].app === app);
    const noDeployment =
      (cloud && (!fetchCloudDetails || list.isError || (list.isSuccess && !deployment) || (!pending(list) && list.data === undefined))) ||
      (localListFailed && !deployment);
    const listLoading =
      servedOf[i] === undefined ||
      (servedOf[i] === true
        ? localLists[i].isLoading
        : fetchCloudDetails && !noDeployment && (pending(list) || cloudLists[i].isLoading));
    result.set(app, {
      source: local ? 'local' : noDeployment ? 'none' : 'cloud',
      deploymentId: deployment?.id ?? null,
      loading: listLoading || details.some(pending),
      sessions: details.flatMap((d) => (d.data ? [d.data] : [])),
    });
  });

  const stamp = [...result]
    .map(
      ([app, t]) =>
        `${app}:${t.source}:${t.deploymentId}:${t.loading}:${t.sessions.map((s) => `${s.id}.${s.lastUpdateTime}.${s.events?.length ?? 0}`).join(',')}`,
    )
    .join('|');
  // eslint-disable-next-line react-hooks/exhaustive-deps -- stamp stands for useQueries results (new array each render).
  return useMemo(() => result, [stamp]);
}

const NO_SESSIONS: TraceSessions = { source: 'none', deploymentId: null, loading: true, sessions: [] };

export function useTraceSessions(app: string, userId: string, options?: UseTraceSessionsOptions): TraceSessions {
  const apps = useMemo(() => [app], [app]);
  return useTraceSessionsOf(apps, userId, options).get(app) ?? NO_SESSIONS;
}
