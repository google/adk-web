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
 * Shared Hub query options and unified per-client cache invalidation (`clearHubClientCaches`):
 * - `revisionsQuery` with a brief per-client negative cache so sibling mounts don't re-fire 502s.
 * - `runtimeReachabilityQuery` + `isRuntimeUnreachable` for deployed runtime `/list-apps` checks.
 * - `clearHubClientCaches(client?, options?)` clearing agents list, session, revisions (including error TTL),
 *   and runtime reachability together on project switches, or scoped to one agent on deploys.
 */
import { queryOptions, type QueryClient } from '@tanstack/react-query';
import { HubError, type HubClient } from './HubClient.ts';
import type { RevisionsDoc } from './types.ts';
import { targetOf, type RuntimeTarget } from './runtime.ts';
import { hubClientId } from './hubClientId.ts';
import { queryClientsFor } from './hubQueryClient.ts';
import { hubKeys } from './queryKeys.ts';
import { staleFor } from './readPolicy.ts';

/** Brief per-client negative cache for `/revisions` errors (e.g. 502 missing service) so sibling mounts don't re-fire. */
export const REVISIONS_ERROR_CACHE_MS = 15_000;

let revisionsErrorCache = new WeakMap<HubClient, Map<string, { error: unknown; expiresAt: number }>>();

async function listRevisionsCached(
  client: HubClient,
  agent: string,
  env: string,
  signal?: AbortSignal,
  resource?: string,
): Promise<RevisionsDoc> {
  const key = resource ? `${agent}\u0000${env}\u0000${resource}` : `${agent}\u0000${env}`;
  const map = revisionsErrorCache.get(client);
  const cached = map?.get(key);
  if (cached && cached.expiresAt > Date.now()) throw cached.error;
  try {
    const doc = await client.listRevisions(agent, resource ? { env, resource } : { env }, signal);
    map?.delete(key);
    return doc;
  } catch (error) {
    if (!signal?.aborted) {
      let entries = revisionsErrorCache.get(client);
      if (!entries) {
        entries = new Map();
        revisionsErrorCache.set(client, entries);
      }
      entries.set(key, { error, expiresAt: Date.now() + REVISIONS_ERROR_CACHE_MS });
    }
    throw error;
  }
}

/** Shared `/revisions` query options under `hubKeys.revisions` with per-client error-TTL caching. */
export const revisionsQuery = (client: HubClient, agent: string, env: string, resource?: string) =>
  queryOptions<RevisionsDoc>({
    queryKey: hubKeys.revisions(agent, env, resource),
    queryFn: ({ signal }) => listRevisionsCached(client, agent, env, signal, resource),
    staleTime: staleFor('catalog'),
    retry: false,
    refetchOnWindowFocus: false,
  });

/** True for 5xx, network errors, or hub 404 `not_deployed` where a deployed runtime cannot be reached; false for a runtime's own 404 (without `/list-apps`). */
export function isRuntimeUnreachable(err: unknown): boolean {
  if (!err) return false;
  if (err instanceof HubError) {
    return err.status === 0 || err.status >= 500 || err.code === 'not_deployed';
  }
  if (typeof err === 'object' && 'code' in err && (err as { code: unknown }).code === 'not_deployed') {
    return true;
  }
  if (typeof err === 'object' && 'status' in err && typeof (err as { status: unknown }).status === 'number') {
    const status = (err as { status: number }).status;
    return status === 0 || status >= 500;
  }
  return true;
}

/** Shared deployed runtime reachability query under `hubKeys.runtimeReachability`. */
export const runtimeReachabilityQuery = (client: HubClient, target: RuntimeTarget) => {
  const { agent, env, repo, resource } = targetOf(target);
  const key: (string | number)[] = [...hubKeys.runtimeReachability(hubClientId(client), agent, env ?? '')];
  if (repo) key.push('repo', repo);
  if (resource) key.push(resource);
  return queryOptions<string[]>({
    queryKey: key,
    queryFn: ({ signal }) => {
      const listFn =
        typeof client.listRuntimeApps === 'function'
          ? client.listRuntimeApps.bind(client)
          : client.listApps.bind(client);
      return listFn(target, signal);
    },
    staleTime: staleFor('catalog'),
    retry: false,
    refetchOnWindowFocus: false,
  });
};

export interface ClearHubCachesOptions {
  /** When set, narrows revisions error-TTL, revisions, and runtime reachability invalidation to this agent (deploys). */
  agent?: string;
  /** Additional QueryClient to invalidate when distinct from `hubQueryClient()`. */
  queryClient?: QueryClient;
  /** Skip clearing `hubKeys.sessionAll` when the caller just seeded an authoritative `HubSession`. */
  preserveSession?: boolean;
}

function invalidateKeys(qc: QueryClient, keys: readonly (readonly unknown[])[]): void {
  for (const queryKey of keys) {
    qc.removeQueries({ queryKey, type: 'inactive' });
    void qc.invalidateQueries({ queryKey });
  }
}

/** Clears the per-client negative `/revisions` error cache (all entries or scoped to one agent). */
export function clearRevisionsErrorCache(client?: HubClient, agent?: string): void {
  if (agent) {
    const map = client ? revisionsErrorCache.get(client) : undefined;
    if (map) {
      const prefix = `${agent}\u0000`;
      for (const k of map.keys()) {
        if (k.startsWith(prefix)) map.delete(k);
      }
    }
  } else if (client) {
    revisionsErrorCache.delete(client);
  } else {
    revisionsErrorCache = new WeakMap();
  }
}

/**
 * Clears per-client Hub caches together (agents list, session, revisions + negative error-TTL cache, and runtime
 * reachability). Call without `agent` on project switch to drop all entries, or with `{ agent }` when a deploy
 * of one agent settles so other agents keep their cached revisions errors and reachability probes.
 */
export function clearHubClientCaches(client?: HubClient, options?: QueryClient | ClearHubCachesOptions): void {
  const opts: ClearHubCachesOptions =
    options && 'invalidateQueries' in options ? { queryClient: options } : (options ?? {});
  const { agent, queryClient, preserveSession } = opts;

  clearRevisionsErrorCache(client, agent);

  const keysToClear: (readonly unknown[])[] = [
    hubKeys.agentsList.all,
    ...(preserveSession ? [] : [hubKeys.sessionAll]),
    agent ? hubKeys.revisionsForAgent(agent) : hubKeys.revisionsAll,
    agent && client
      ? hubKeys.runtimeReachabilityForAgent(hubClientId(client), agent)
      : hubKeys.runtimeReachabilityAll,
  ];

  for (const target of queryClientsFor(client, queryClient)) {
    invalidateKeys(target, keysToClear);
  }
}
