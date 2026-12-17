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
 * `GET /api/v1/info` (`hub-info/v1`) as one shared React Query entry and synchronous read cache per HubClient,
 * flowing every resolved response through `applyHubCapabilities` so `targets`, `environments`, `default_region`,
 * and `trust_policy` share one subscription mechanism (`useHubCapabilitiesVersion`).
 */
import { queryOptions } from '@tanstack/react-query';
import type { HubClient } from './HubClient.ts';
import type { HubInfo, HubTrustRule, RuntimeInfo } from './types.ts';
import {
  DEFAULT_REGION_FALLBACK,
  activeDefaultRegion,
  activeTrustPolicyRules,
  resetHubDefaults,
} from './hubDefaults.ts';
import { hubClientId } from './hubClientId.ts';
import { hubQueryClient, registeredHubQueryClient } from './hubQueryClient.ts';
import { hubKeys } from './queryKeys.ts';
import { staleFor } from './readPolicy.ts';
import { applyHubCapabilities } from './targets.ts';

export { DEFAULT_REGION_FALLBACK };

const inFlight = new WeakMap<HubClient, Promise<HubInfo>>();
let cachedByClient = new WeakMap<HubClient, HubInfo>();

function withCallerAbort<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) {
    return Promise.reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (err) => {
        signal.removeEventListener('abort', onAbort);
        reject(err);
      },
    );
  });
}

function fetchHubInfoInFlight(client: HubClient, signal?: AbortSignal): Promise<HubInfo> {
  let hit = inFlight.get(client);
  if (!hit) {
    // Never bind a shared in-flight request to one caller's AbortSignal.
    hit = client
      .getInfo()
      .then((info) => {
        cachedByClient.set(client, info);
        applyHubCapabilities(info);
        return info;
      })
      .finally(() => inFlight.delete(client));
    inFlight.set(client, hit);
  }
  return withCallerAbort(hit, signal);
}

export const hubInfoQuery = (client: HubClient) =>
  queryOptions<HubInfo>({
    queryKey: hubKeys.info(hubClientId(client)),
    queryFn: ({ signal }) => fetchHubInfoInFlight(client, signal),
    staleTime: staleFor('static'),
    retry: false,
  });

/**
 * Reads `GET /api/v1/info`: reuses the shared `hubKeys.info` entry in the app's registered QueryClient when active,
 * otherwise deduplicates concurrent in-flight requests per client and applies hub capabilities/defaults.
 */
export function readHubInfo(client: HubClient): Promise<HubInfo> {
  const qc = registeredHubQueryClient();
  if (qc) return qc.fetchQuery(hubInfoQuery(client));
  return fetchHubInfoInFlight(client);
}

/** Last resolved `HubInfo` for `client`, from the QueryClient cache or the per-client cache, else `null`. */
function cachedHubInfo(client?: HubClient | null): HubInfo | null {
  if (!client) return null;
  const fromMap = cachedByClient.get(client);
  if (fromMap) return fromMap;
  const qc = registeredHubQueryClient();
  const fromQuery = qc?.getQueryData<HubInfo>(hubKeys.info(hubClientId(client)));
  if (fromQuery) {
    cachedByClient.set(client, fromQuery);
    return fromQuery;
  }
  return null;
}

/** Resolves the default GCP region from a `HubInfo` response, falling back to `DEFAULT_REGION_FALLBACK`. */
function defaultRegionOf(info?: HubInfo | null): string {
  const region = info?.default_region?.trim();
  return region || DEFAULT_REGION_FALLBACK;
}

/** Default GCP region served by `client`'s `/api/v1/info` (or the active hub handshake), else `DEFAULT_REGION_FALLBACK`. */
export function hubDefaultRegion(client?: HubClient | null): string {
  const info = cachedHubInfo(client);
  if (info) return defaultRegionOf(info);
  return activeDefaultRegion();
}

/** Trust policy rules served by `client`'s `/api/v1/info` (or the active hub handshake), or `undefined`. */
export function hubTrustPolicyRules(client?: HubClient | null): readonly HubTrustRule[] | undefined {
  const info = cachedHubInfo(client);
  if (info) return Array.isArray(info.trust_policy?.rules) ? info.trust_policy.rules : undefined;
  return activeTrustPolicyRules();
}

/** Drops cached `/api/v1/info` entries and resets active defaults so the next read re-fetches. */
export function clearHubInfoCache(): void {
  cachedByClient = new WeakMap<HubClient, HubInfo>();
  resetHubDefaults();
  const qc = hubQueryClient();
  qc.removeQueries({ queryKey: hubKeys.infoAll, type: 'inactive' });
  void qc.invalidateQueries({ queryKey: hubKeys.infoAll });
}

/** Finds the matching runtime capability entry for `agent` (plus optional deployed `env` or local `repo`). */
export function findRuntimeInfo(
  runtimes: readonly RuntimeInfo[] | undefined,
  agent: string,
  env?: string,
  repo?: string | null,
): RuntimeInfo | null {
  if (!agent) return null;
  return (
    runtimes?.find(
      (r) => r.agent === agent && (r.env ?? undefined) === (env ?? undefined) && (!repo || !r.repo || r.repo === repo),
    ) ?? null
  );
}

/** True unless `hub-info/v1` explicitly marks the local runtime as unsupported for its language. */
export function isLocalRuntimeSupported(
  runtimes: readonly RuntimeInfo[] | undefined,
  app: string,
  repo?: string | null,
): boolean {
  const agent = app.split('__variant_')[0];
  return findRuntimeInfo(runtimes, agent, undefined, repo)?.local_runtime_supported !== false;
}
