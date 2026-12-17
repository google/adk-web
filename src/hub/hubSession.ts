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
 * `GET /api/v1/session` (`hub-session/v1`) as one React Query entry per HubClient (`hubKeys.session`),
 * so mode, cloud status, nav, activity, agents list and eval caching share one in-flight call and cached answer.
 */
import { queryOptions, type QueryClient } from '@tanstack/react-query';
import type { HubClient } from './HubClient.ts';
import type { HubSession } from './types.ts';
import { hubClientId } from './hubClientId.ts';
import { queryClientsFor, registeredHubQueryClient } from './hubQueryClient.ts';
import { hubKeys } from './queryKeys.ts';
import { staleFor } from './readPolicy.ts';

type SessionListener = (client: HubClient, session: HubSession) => void;

const inFlight = new WeakMap<HubClient, Promise<HubSession>>();
let lastSessionByClient = new WeakMap<HubClient, HubSession>();
const sessionListeners = new Set<SessionListener>();

function recordSession(client: HubClient, session: HubSession): void {
  lastSessionByClient.set(client, session);
  for (const listener of sessionListeners) listener(client, session);
}

/** Subscribes to `HubSession` updates resolved or seeded through the shared session cache. */
export function onHubSessionResolved(listener: SessionListener): () => void {
  sessionListeners.add(listener);
  return () => sessionListeners.delete(listener);
}

/** Last resolved or cached `HubSession` for `client`, if any. */
export function peekHubSession(client: HubClient): HubSession | undefined {
  return (
    registeredHubQueryClient(client)?.getQueryData<HubSession>(hubKeys.session(hubClientId(client))) ??
    lastSessionByClient.get(client)
  );
}

/** Fetches `GET /api/v1/session`, deduplicating concurrent default reads per client. */
function fetchHubSessionInFlight(client: HubClient, options?: { refresh?: boolean }): Promise<HubSession> {
  const refresh = Boolean(options?.refresh);
  let hit = refresh ? undefined : inFlight.get(client);
  if (!hit) {
    const req = refresh ? client.getSession(undefined, { refresh: true }) : client.getSession();
    const pending = req
      .then((session) => {
        recordSession(client, session);
        return session;
      })
      .finally(() => {
        if (inFlight.get(client) === pending) inFlight.delete(client);
      });
    inFlight.set(client, pending);
    hit = pending;
  }
  return hit;
}

export const hubSessionQuery = (client: HubClient) =>
  queryOptions<HubSession>({
    queryKey: hubKeys.session(hubClientId(client)),
    queryFn: () => fetchHubSessionInFlight(client),
    staleTime: staleFor('catalog'),
    retry: false,
  });

/**
 * Reads `GET /api/v1/session`: reuses the shared `hubKeys.session` entry in the registered/bound QueryClient when
 * mounted, otherwise deduplicates concurrent in-flight requests per client.
 */
export function readHubSession(client: HubClient): Promise<HubSession> {
  const qc = registeredHubQueryClient(client);
  if (qc) return qc.fetchQuery(hubSessionQuery(client));
  return fetchHubSessionInFlight(client);
}

/** Seeds an authoritative `HubSession` response across active session caches without issuing a refetch. */
export function seedHubSession(client: HubClient, session: HubSession, queryClient?: QueryClient): void {
  inFlight.delete(client);
  recordSession(client, session);
  const key = hubKeys.session(hubClientId(client));
  for (const qc of queryClientsFor(client, queryClient)) {
    qc.setQueryData(key, session);
  }
}

/** Forces a fresh `GET /api/v1/session?refresh=1` read and syncs the result across session caches. */
export async function refreshHubSession(client: HubClient, queryClient?: QueryClient): Promise<HubSession> {
  inFlight.delete(client);
  const targets = queryClientsFor(client, queryClient);
  const primary = targets[0];
  const key = hubKeys.session(hubClientId(client));
  await primary.cancelQueries({ queryKey: key, exact: true });
  const session = await primary.fetchQuery({
    ...hubSessionQuery(client),
    queryFn: () => fetchHubSessionInFlight(client, { refresh: true }),
    staleTime: staleFor('live'),
  });
  for (let i = 1; i < targets.length; i += 1) {
    targets[i].setQueryData(key, session);
  }
  return session;
}

/** Drops cached session entries so the next read re-fetches (after sign-in loss or cloud project switch). */
export function clearHubSessionCache(client?: HubClient, queryClient?: QueryClient): void {
  if (client) {
    inFlight.delete(client);
    lastSessionByClient.delete(client);
  } else {
    lastSessionByClient = new WeakMap();
  }
  for (const qc of queryClientsFor(client, queryClient)) {
    qc.removeQueries({ queryKey: hubKeys.sessionAll, type: 'inactive' });
    void qc.invalidateQueries({ queryKey: hubKeys.sessionAll });
  }
}
