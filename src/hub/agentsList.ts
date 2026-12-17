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
 * Route 1 (`agents-list/v1`) as one React Query entry per HubClient, in the hub's QueryClient
 * (`hubQueryClient.ts`): Home, the nav, the fleet, the gate and every imperative reader (a deployments list, the traces
 * source) share the call in flight and its answer, and the rows so far while a streaming hub sends them. It keeps an
 * extension fleet's last good rows when its hook fails (`lastGoodRows.ts`). A failed call is never kept.
 */
import { QueryClient, queryOptions, type Query } from '@tanstack/react-query';
import type { HubClient } from './HubClient.ts';
import type { AgentRow, AgentRowLifecycle, AgentsList } from './types.ts';
import { hubClientId } from './hubClientId.ts';
import { hubQueryClient, hubQueryClientFor } from './hubQueryClient.ts';
import { clearHubSessionCache, readHubSession } from './hubSession.ts';
import { hubKeys } from './queryKeys.ts';
import { loadKeptRows, saveKeptRows, withLastGoodRows } from './lastGoodRows.ts';
import { staleFor } from './readPolicy.ts';

export { hubClientId };

/** Lists published while their read still streams (`onRows`): a snapshot of the rows so far, not the final list. */
const partials = new WeakSet<AgentsList>();
const pendingRefresh = new WeakSet<HubClient>();

/** Marks the next `GET /api/v1/agents` read for `client` to bypass the hub's server-side cache (`?refresh=1`). */
export function requestAgentsListRefresh(client: HubClient): void {
  pendingRefresh.add(client);
}

/** Whether `list` holds only the rows that had arrived when it was published, the read still going. */
export const isPartialAgentsList = (list: AgentsList | undefined): boolean => !!list && partials.has(list);

type ListQuery = Query<AgentsList, Error, AgentsList, readonly unknown[]>;

/** A list still streaming in, or one missing a hook's rows (`unread`, so Try again reads again), is never fresh. */
const unsettled = (query: ListQuery): boolean => isPartialAgentsList(query.state.data) || !!query.state.data?.unread?.length;

/** How long an imperative read reuses an answer: the hub keeps route 1 for 5 s, so a read seconds later asks again. */
const sharedStale = (query: ListQuery): number => (unsettled(query) ? staleFor('live') : staleFor('activity'));

const fullKey = (client: HubClient) => hubKeys.agentsList.of(hubClientId(client), 'full');

/**
 * Route 1's query. A streaming hub (`?stream=1`) publishes every row known so far into the entry as each source
 * finishes, so a page draws the rows as they arrive; the final document replaces them.
 */
export const agentsListQuery = (client: HubClient) =>
  queryOptions<AgentsList, Error, AgentsList, readonly unknown[]>({
    queryKey: fullKey(client),
    queryFn: async ({ client: queryClient }) => {
      const refresh = pendingRefresh.delete(client);
      const notes: string[] = [];
      const list = await client.listAgents({
        all: false,
        ...(refresh ? { refresh: true } : {}),
        onRows: (rows, event) => {
          notes.push(...event.notes);
          const partial: AgentsList = { schema: 'agents-list/v1', rows, notes: [...notes] };
          partials.add(partial);
          queryClient.setQueryData(fullKey(client), partial);
        },
      });
      return keepLastGoodRows(client, list);
    },
    staleTime: (query) => (unsettled(query) ? staleFor('live') : staleFor('catalog')),
    // `peekAgentsList` answers with the latest list whatever its age.
    gcTime: Infinity,
  });

/**
 * The agents no record lists (the unregistered agents), found across every location (`?unlisted=1`): slow, so read once
 * the list's first rows are in, and kept as long as the catalog.
 */
export const unlistedAgentsQuery = (client: HubClient) =>
  queryOptions<AgentsList, Error, AgentsList, readonly unknown[]>({
    queryKey: hubKeys.agentsList.of(hubClientId(client), 'unlisted'),
    queryFn: ({ signal }) => client.listAgents({ all: false, unlisted: true, signal }),
    staleTime: staleFor('catalog'),
  });

/**
 * Each managed agent's canonical `lifecycle` block (`?lifecycle=1`), read separately so the main
 * `agentsListQuery` stays fast, hits the warmed cache, and shares its canonical `FleetSnapshot` with `/fleet/metrics`
 * and `/signals`. Keyed under `hubKeys.agentsList.all` so `clearAgentsListCache()` invalidates it too.
 */
export const agentsLifecycleQuery = (client: HubClient) =>
  queryOptions<ReadonlyMap<string, AgentRowLifecycle>, Error, ReadonlyMap<string, AgentRowLifecycle>, readonly unknown[]>({
    queryKey: hubKeys.agentsList.of(hubClientId(client), 'lifecycle'),
    queryFn: async ({ signal }) => {
      const list = await client.listAgents({ all: false, lifecycle: true, signal });
      const byAgent = new Map<string, AgentRowLifecycle>();
      for (const row of list.rows) {
        if (row.lifecycle && !byAgent.has(row.agent)) byAgent.set(row.agent, row.lifecycle);
      }
      return byAgent;
    },
    staleTime: staleFor('catalog'),
  });

/**
 * `client.listAgents()`, shared with every caller in flight or within the shared freshness. `partial` answers with the
 * first rows that arrive (a streaming hub's first source is the local repos), or the final list on a hub that doesn't
 * stream: for a read that needs only rows the first source holds.
 */
export function readAgentsList(client: HubClient, options?: { partial?: boolean }): Promise<AgentsList> {
  const qc = hubQueryClientFor(client);
  const final = qc.fetchQuery({ ...agentsListQuery(client), staleTime: sharedStale });
  if (!options?.partial) return final;
  const query = qc.getQueryCache().find<AgentsList, Error, AgentsList>({ queryKey: fullKey(client), exact: true });
  const now = query?.state.data;
  if (now && query && (query.state.fetchStatus === 'fetching' || !query.isStaleByTime(staleFor('activity')))) {
    void final.catch(() => undefined);
    return Promise.resolve(now);
  }
  return new Promise<AgentsList>((resolve, reject) => {
    const stop = qc.getQueryCache().subscribe((event) => {
      const data = event.query.state.data as AgentsList | undefined;
      if (event.query.queryHash === query?.queryHash && data && data !== now) {
        stop();
        resolve(data);
      }
    });
    final.then(
      (list) => {
        stop();
        resolve(list);
      },
      (err: unknown) => {
        stop();
        reject(err);
      },
    );
  });
}

const rowKey = (r: AgentRow) => `${r.agent}\0${r.target}\0${r.where}\0${r.env ?? ''}`;

/** `list` with the unlisted read's rows it doesn't already hold, after its own. */
export function mergeUnlistedRows(list: AgentsList | undefined, extra: AgentsList | undefined): AgentsList | undefined {
  if (!list || !extra?.rows.length) return list;
  const seen = new Set(list.rows.map(rowKey));
  const added = extra.rows.filter((r) => !seen.has(rowKey(r)));
  return added.length ? { ...list, rows: [...list.rows, ...added] } : list;
}

/** Cached `?unlisted=1` rows without starting a fetch; null before any unlisted read. */
export function peekUnlistedAgents(client: HubClient): AgentsList | null {
  return hubQueryClientFor(client).getQueryData<AgentsList>(unlistedAgentsQuery(client).queryKey) ?? null;
}

/** Shared `?unlisted=1` fetch (joins any in-flight read from `useHubAgents`). */
export function readUnlistedAgents(client: HubClient): Promise<AgentsList> {
  return hubQueryClientFor(client).fetchQuery(unlistedAgentsQuery(client));
}

/** The rows a page already has, without a call: the latest list (including cached unlisted rows); null before any read. */
export function peekAgentsList(client: HubClient): AgentsList | null {
  const full = hubQueryClientFor(client).getQueryData<AgentsList>(fullKey(client));
  if (!full) return null;
  return mergeUnlistedRows(full, peekUnlistedAgents(client) ?? undefined) ?? full;
}

/**
 * Forgets kept agents-list and session entries, so the next read calls the hub (after an action on an agent):
 * lists no page shows are dropped, and the ones on screen read again. Leaves revisions error-TTL and runtime
 * reachability caches intact; use `clearHubClientCaches` on project switch or agent deploys.
 */
export function clearAgentsListCache(target?: QueryClient | HubClient): void {
  const shared = hubQueryClient();
  const clear = (qc: QueryClient) => {
    qc.removeQueries({ queryKey: hubKeys.agentsList.all, type: 'inactive' });
    void qc.invalidateQueries({ queryKey: hubKeys.agentsList.all });
  };
  clear(shared);
  const extra = target
    ? target instanceof QueryClient
      ? target
      : hubQueryClientFor(target)
    : null;
  if (extra && extra !== shared) clear(extra);
  clearHubSessionCache();
}

/** Who the hub reads as ("" when signed out); null when it can't say, so nothing is kept or given back. */
const signedInEmail = (client: HubClient): Promise<string | null> =>
  readHubSession(client).then(
    (session) => session.email ?? '',
    () => null,
  );

/** An extension fleet whose hook failed (`unread`) gets back the rows it last sent in this tab, for this person (`withLastGoodRows`). */
async function keepLastGoodRows(client: HubClient, list: AgentsList): Promise<AgentsList> {
  if (!list.unread?.length) {
    // Nothing to give back, so the list doesn't wait for who is signed in to keep its rows.
    if (list.rows.some((r) => r.extension)) void signedInEmail(client).then((email) => email !== null && keep(list, email));
    return list;
  }
  const email = await signedInEmail(client);
  return email === null ? list : keep(list, email);
}

function keep(list: AgentsList, email: string): AgentsList {
  const { list: out, kept } = withLastGoodRows(list, loadKeptRows(email));
  saveKeptRows(email, kept);
  return out;
}
