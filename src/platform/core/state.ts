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

// Shared state for the ADK pages: which agent and user the URL names, and the
// server data every page reads (agents, cloud status, deployments), cached by
// react-query so a page switch doesn't refetch what the rail just showed.
import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { useHref, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { ROUTES, agentOfPath, fleetDetailPath, stripAgent } from '../../routes.ts';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  HubError,
  getHubCapabilitiesVersion,
  hubDefaultRegion,
  hubKeys,
  hubSessionQuery,
  isFixtureTransport,
  refreshHubSession,
  staleFor,
  subscribeHubCapabilities,
  type HubSession,
} from '../../hub/index.ts';
import { compareEnvServing, envServingRankOf } from '../../lib/environment.ts';
import { deriveCloudStatus, useCloudOverride } from '../cloud/cloudStatus.ts';
import { useHubClient } from '../query/index.ts';
import { listDeployments } from './hubMappers.ts';
import { listApps } from './runtimeScope.ts';
import type { CloudStatus, Deployment, MetricsRange } from './adkTypes.ts';
import { factsFor } from './agentFacts.ts';

/** The user id `adk web` sessions run as unless the URL says otherwise (the dev UI's default). */
const ADK_DEFAULT_USER = 'user';

/** How long the agents-list queries (apps, deployments, hub rows) stay fresh: a focus or remount within it doesn't refetch. */
export const AGENTS_LIST_STALE_MS = staleFor('catalog');

/** The read policy's `staleFor`, for archetype modules, which read hub code only through this kit file. */
export { staleFor };

/** The note a push leaves on the entry that opens a case panel: closing the panel then goes back one entry instead of adding one. */
export const OPENED_CASE_STATE = { opened: 'case' } as const;
export const openedCase = (state: unknown) => (state as { opened?: string } | null)?.opened === 'case';

export const keys = {
  apps: ['adk', 'apps'] as const,
  version: ['adk', 'version'] as const,
  deployments: (app: string) => ['adk', 'deployments', app] as const,
  sessions: (app: string, userId: string, repo?: string | null) =>
    repo ? (['adk', 'sessions', app, userId, repo] as const) : (['adk', 'sessions', app, userId] as const),
  graph: (app: string, repo?: string | null) => hubKeys.agentGraph(app, undefined, repo),
  facts: (app: string) => ['adk', 'facts', app] as const,
  /** One deployment's metrics over a range: Monitoring and Home's production numbers share it. */
  metrics: (app: string, deploymentId: string | undefined, range: string) => ['adk', 'metrics', app, deploymentId, range] as const,
};

/** The agent the path names (`/agents/<app>/...`), read anywhere under the router: the shell sits outside the route element, so `useParams` can't. */
export const useApp = (): string => agentOfPath(useLocation().pathname);

/**
 * The page's agent (`/agents/support_agent/...`), user and session from the URL (`?userId=user&session=…`,
 * the dev UI's own parameters). With no agent in the path it is empty: a stage page shows its All view,
 * never a silent first agent.
 */
export function useParams() {
  const client = useHubClient();
  const [params, setParams] = useSearchParams();
  const apps = useQuery({ queryKey: keys.apps, queryFn: () => listApps(client), staleTime: AGENTS_LIST_STALE_MS, refetchOnWindowFocus: false });
  const app = useApp();
  const userId = params.get('userId') || ADK_DEFAULT_USER;
  const sessionId = params.get('session') || '';

  // A replace keeps the entry's state, so a note left by the push that opened it (`state`) survives a step or a filter.
  const location = useLocation();
  const stateRef = useRef<unknown>(null);
  useEffect(() => {
    stateRef.current = location.state;
  }, [location.state]);

  const update = useCallback(
    (patch: Record<string, string | null>, options?: { push?: boolean; state?: unknown }) => {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          for (const [key, value] of Object.entries(patch)) {
            if (value) next.set(key, value);
            else next.delete(key);
          }
          return next;
        },
        // Opening something (an experiment, a run, a case) pushes, so Back walks out of it; filters, search and J/K replace.
        { replace: !options?.push, state: options?.push ? options.state : stateRef.current },
      );
    },
    [setParams],
  );

  return { app, userId, sessionId, apps: apps.data ?? [], appsLoading: apps.isLoading, update, params };
}

/** Which of the rows named `app` a page is about: an extension fleet's (`fleet`, `target`), when the URL says. */
export interface AgentRowScope {
  fleet: string | null;
  target: string | null;
}

/** The URL's row scope: two fleets can each have a row of one name. */
export function useRowScope(): AgentRowScope {
  const [params] = useSearchParams();
  const fleet = params.get('fleet');
  const target = params.get('target');
  return useMemo(() => ({ fleet, target }), [fleet, target]);
}

/** The URL keys that say which row of the agent's name a page is about (`repo`: which local repo, only when the name is ambiguous); they stay only while the agent does. */
const ROW_SCOPE_KEYS = ['fleet', 'target', 'repo'] as const;

/**
 * The URL keys every navigation keeps (T10, T11: the top bar's scope sticks across a nav click): the user,
 * and Manager's team (`?scope=group:<id>`, `ia/accScope.ts`; any other `scope` value is a page's own and drops). An
 * empty value in `extra` drops one. The agent is in the path, kept the same way.
 */
const KEPT_KEYS = ['userId', 'scope'] as const;
const kept = (key: (typeof KEPT_KEYS)[number], value: string | null) => !!value && (key !== 'scope' || value.startsWith('group:'));

/** Pages that belong to no agent: a move to one leaves the agent. */
const NO_AGENT_ROUTES: readonly string[] = [
  ROUTES.DEV_TOOLS_ADK_FLEET,
  ROUTES.DEV_TOOLS_ADK_FLEET_DETAIL,
  ROUTES.DEV_TOOLS_ADK_GROUPS,
  ROUTES.DEV_TOOLS_ADK_ENTRY,
  ROUTES.DEV_TOOLS_ADK_NEW_AGENT,
  ROUTES.DEV_TOOLS_ADK_EXTENSIONS,
  ROUTES.DEV_TOOLS_ADK_OPEN,
  ROUTES.DEV_TOOLS_ADK_WELCOME,
];

/** Whether `route` is a page that belongs to no agent. */
export const isNoAgentRoute = (route: string): boolean => NO_AGENT_ROUTES.includes(`/${route.split('/')[1]}`);

/** `route` for `app`: an agent's Overview is `/agents/<app>`, any other page `/agents/<app><route>`; none for a page that is no agent's. */
const routeFor = (route: string, app: string): string => {
  const overview = route === ROUTES.DEV_TOOLS_ADK_HOME || route === ROUTES.DEV_TOOLS_ADK_AGENT_OVERVIEW;
  if (!app || isNoAgentRoute(route)) return route === ROUTES.DEV_TOOLS_ADK_AGENT_OVERVIEW ? ROUTES.DEV_TOOLS_ADK_HOME : route;
  const base = `/agents/${encodeURIComponent(app)}`;
  return overview ? base : `${base}${route}`;
};

/** The page an ADK move lands on: `route` (under `/agents/<app>` for an agent), with the URL's scope, user and (while the agent stays) row scope kept, then `extra` applied. */
export const deployTargetOf = (route: string, params: URLSearchParams, extra: Record<string, string>, current = ''): string => {
  const next = new URLSearchParams();
  for (const key of KEPT_KEYS) {
    const value = params.get(key);
    if (kept(key, value)) next.set(key, value!);
  }
  for (const key of ROW_SCOPE_KEYS) {
    const value = params.get(key);
    if (current && value && (extra.app === undefined || extra.app === current)) next.set(key, value);
  }
  // `extra.app` names the agent the page is about, in the path; an empty one leaves the agent behind. Another empty value drops the parameter.
  const { app = current, ...rest } = extra;
  // A Manager detail's `view` is its path (`fleet-detail/<group>/<detail>`); any other page keeps `view` in the query.
  const detailPath = route === ROUTES.DEV_TOOLS_ADK_FLEET_DETAIL && rest.view ? fleetDetailPath(rest.view) : null;
  if (detailPath) delete rest.view;
  for (const [k, v] of Object.entries(rest)) {
    if (v) next.set(k, v);
    else next.delete(k);
  }
  const search = next.toString();
  // A route that is the current pathname already holds its agent; the agent is the one `extra.app` or the path names.
  const path = detailPath ?? routeFor(stripAgent(route), app);
  return search ? `${path}?${search}` : path;
};

/** Navigates between ADK pages, keeping the scope (agent or team) and user in the URL, and the agent's row scope while it stays. */
export function useAppNavigate() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const app = useApp();
  return useCallback(
    (route: string, extra: Record<string, string> = {}, options?: { state?: unknown; replace?: boolean }) => {
      navigate(deployTargetOf(route, params, extra, app), options);
    },
    [navigate, params, app],
  );
}

/**
 * The href of the page `useAdkNavigate(route, extra)` goes to, under the URL's product mode:
 * a link's `href`, so a modified or middle click opens that page in a new tab and the browser shows where the link goes.
 */
export function useAppHref(route: string, extra: Record<string, string> = {}): string {
  const [params] = useSearchParams();
  return useHref(deployTargetOf(route, params, extra, useApp()));
}

export function useCloudStatus(options?: { enabled?: boolean }) {
  const client = useHubClient();
  const queryClient = useQueryClient();
  const override = useCloudOverride(client);
  useHubCapabilitiesVersion();
  const defaultRegion = hubDefaultRegion(client);
  const select = useCallback(
    (session: HubSession) => deriveCloudStatus(client, session, override, defaultRegion),
    [client, override, defaultRegion],
  );
  const query = useQuery({
    ...hubSessionQuery(client),
    enabled: options?.enabled,
    select,
  });
  const refetch = useCallback(
    async (refetchOptions?: { throwOnError?: boolean }): Promise<CloudStatus | undefined> => {
      try {
        const session = await refreshHubSession(client, queryClient);
        return deriveCloudStatus(client, session);
      } catch (error) {
        if (refetchOptions?.throwOnError) throw error;
        return undefined;
      }
    },
    [client, queryClient],
  );
  return { ...query, refetch };
}

/**
 * The agent's facts: the shared fixture (`factsFor`) on the fixture transport, else null, so archetypes resolve from
 * the app-info graph and the harness API. No network read: the hub's facts route is gone.
 */
export function useAgentFacts(app: string, env?: string) {
  const client = useHubClient();
  const facts = isFixtureTransport(client) ? factsFor(app) : null;
  return useQuery({
    queryKey: env ? [...keys.facts(app), env] : keys.facts(app),
    queryFn: () => facts,
    placeholderData: () => facts ?? undefined,
    enabled: !!app,
    staleTime: staleFor('detail'),
  });
}

function useDeployments(app: string) {
  const client = useHubClient();
  return useQuery({
    queryKey: keys.deployments(app),
    queryFn: () => listDeployments(client, app),
    enabled: !!app,
    staleTime: AGENTS_LIST_STALE_MS,
    refetchOnWindowFocus: false,
  });
}

/** The agent's own deployments, live ones first: what Sessions, Logs and Monitoring read from. */
export function useAppDeployments(app: string) {
  const query = useDeployments(app);
  const mine = useMemo<Deployment[]>(() => {
    const list = (query.data?.deployments ?? []).filter((d) => d.matchesApp);
    return [...list].sort((a, b) => Number(b.state === 'ready') - Number(a.state === 'ready'));
  }, [query.data]);
  return { ...query, mine };
}

const isRetryableStatus = (status: number) => status === 408 || status === 429 || status >= 500;

/** Retry server errors, request timeouts (408), and rate limits (429) once; other 4xx errors won't change on retry. */
export const retry = (count: number, error: unknown) => {
  if (count >= 1) return false;
  if (error instanceof HubError && error.status > 0) return isRetryableStatus(error.status);
  return true;
};

/** Cap automatic query retries at 5 s so a long 429 Retry-After never strands a spinner before showing the error. */
export const MAX_RETRY_DELAY_MS = 5_000;

/** Retry delay honoring a hub 429's `retry_after_ms` (capped at 5 s), else exponential backoff capped at 5 s. */
export const retryDelay = (attempt: number, error: unknown): number => {
  if (error instanceof HubError) {
    const ms = Number(error.details.retry_after_ms);
    if (Number.isFinite(ms) && ms > 0) return Math.min(ms, MAX_RETRY_DELAY_MS);
  }
  return Math.min(1000 * 2 ** attempt, MAX_RETRY_DELAY_MS);
};

/** What Monitoring opens on: the agent's Cloud Run service when it has one, over the last day. Home's production numbers read the same. */
export const ADK_MONITORING_DEFAULT = { prefer: 'cloud_run', range: '1d' } as const satisfies { prefer: Deployment['target']; range: MetricsRange };

/**
 * Which of an agent's deployments an Operate page opens on: `wanted` when it is
 * one of them, else a live one in the furthest tier it serves (production when
 * it is live there, so a production alert opens on production), on the `prefer`
 * target when one is, ordered by manifest order then longest-running first (a
 * fresh deploy has no traffic to read yet), else the first. Home's production
 * numbers read the one Monitoring opens.
 */
export function operateDeployment(mine: Deployment[], prefer?: Deployment['target'], wanted?: string | null): Deployment | null {
  const live = mine
    .filter((d) => d.state !== 'failed')
    .sort((a, b) => {
      const rankDiff = envServingRankOf(a) - envServingRankOf(b);
      if (rankDiff !== 0) return rankDiff;
      if (a.order !== undefined || b.order !== undefined) {
        const orderDiff = compareEnvServing(a, b);
        if (orderDiff !== 0) return orderDiff;
      }
      return Date.parse(a.createTime ?? '') - Date.parse(b.createTime ?? '');
    });
  const topRank = live.length ? envServingRankOf(live[0]) : -1;
  const furthest = live.filter((d) => envServingRankOf(d) === topRank);
  return mine.find((d) => d.id === wanted) ?? furthest.find((d) => d.target === prefer) ?? live[0] ?? mine[0] ?? null;
}

/** Subscribes a React view to `hub-info/v1` target/environment capability updates so pre-handshake renders refresh. */
export function useHubCapabilitiesVersion(): number {
  return useSyncExternalStore(subscribeHubCapabilities, getHubCapabilitiesVersion, getHubCapabilitiesVersion);
}

/**
 * The deployment an Operate page reads from: `?deployment=` when it names one
 * of the agent's, else its first live one. Picking another writes the URL, so
 * it carries across Sessions, Logs and Monitoring.
 */
export function useSelectedDeployment(prefer?: Deployment['target']) {
  const { app, params, update } = useParams();
  const { mine, isLoading, error, refetch } = useAppDeployments(app);
  const deployment = operateDeployment(mine, prefer, params.get('deployment'));
  const select = useCallback((id: string) => update({ deployment: id }), [update]);
  return { app, deployments: mine, deployment, select, isLoading, error, refetch };
}
