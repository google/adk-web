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

import { QueryClient } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createFakeHubClient } from '../testing/createFakeHubClient.ts';
import { HubError } from '../HubClient.ts';
import {
  REVISIONS_ERROR_CACHE_MS,
  clearHubClientCaches,
  isRuntimeUnreachable,
  revisionsQuery,
  runtimeReachabilityQuery,
} from '../hubCaches.ts';
import { clearAgentsListCache } from '../agentsList.ts';
import { setHubQueryClient } from '../hubQueryClient.ts';
import type { RevisionsDoc } from '../types.ts';

const makeRevisions = (agent: string, current: string): RevisionsDoc => ({
  schema: 'revisions/v1',
  agent,
  env: 'dev',
  target: 'cloud_run',
  resource: `projects/p/locations/us-central1/services/${agent}`,
  current,
  traffic: [{ revision: current, percent: 100 }],
  revisions: [{ id: current, created: '2026-11-27T00:00:00Z', state: 'serving' }],
});

describe('hubCaches', () => {
  afterEach(() => {
    setHubQueryClient(null);
    vi.restoreAllMocks();
  });

  it('keeps revisions error-TTL cache across clearAgentsListCache, narrows per-agent deploys, and clears all on project switch', async () => {
    let now = 1_700_000_000_000;
    vi.spyOn(Date, 'now').mockImplementation(() => now);

    const counts = { pirate: 0, billing: 0 };
    const listRevisions = vi.fn(async (agent: string) => {
      if (agent === 'pirate') {
        counts.pirate += 1;
        if (counts.pirate === 1) throw new HubError('Bad Gateway', 502, 'command_failed');
        return makeRevisions('pirate', `rev-p-${counts.pirate}`);
      }
      counts.billing += 1;
      if (counts.billing === 1) throw new HubError('Bad Gateway', 502, 'command_failed');
      return makeRevisions('billing', `rev-b-${counts.billing}`);
    });

    const client = createFakeHubClient({ listRevisions });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    setHubQueryClient(qc);

    // 1st call for each agent fails and populates per-agent negative cache entries.
    await expect(qc.fetchQuery(revisionsQuery(client, 'pirate', 'dev'))).rejects.toThrow('Bad Gateway');
    await expect(qc.fetchQuery(revisionsQuery(client, 'billing', 'dev'))).rejects.toThrow('Bad Gateway');
    expect(counts).toEqual({ pirate: 1, billing: 1 });

    // clearAgentsListCache does NOT drop revisions error-TTL entries.
    now += REVISIONS_ERROR_CACHE_MS - 1_000;
    clearAgentsListCache();
    await expect(qc.fetchQuery(revisionsQuery(client, 'pirate', 'dev'))).rejects.toThrow('Bad Gateway');
    await expect(qc.fetchQuery(revisionsQuery(client, 'billing', 'dev'))).rejects.toThrow('Bad Gateway');
    expect(counts).toEqual({ pirate: 1, billing: 1 });

    // Deploying `pirate` clears ONLY `pirate`, leaving `billing`'s negative cache intact.
    clearHubClientCaches(client, { agent: 'pirate', queryClient: qc });
    const pirateRev = await qc.fetchQuery(revisionsQuery(client, 'pirate', 'dev'));
    expect(pirateRev.current).toBe('rev-p-2');
    await expect(qc.fetchQuery(revisionsQuery(client, 'billing', 'dev'))).rejects.toThrow('Bad Gateway');
    expect(counts).toEqual({ pirate: 2, billing: 1 });

    // Switching projects (no `agent` option) clears every agent's revisions cache.
    clearHubClientCaches(client, { queryClient: qc });
    const billingRev = await qc.fetchQuery(revisionsQuery(client, 'billing', 'dev'));
    expect(billingRev.current).toBe('rev-b-2');
    expect(counts).toEqual({ pirate: 2, billing: 2 });
  });

  it('distinguishes 404 vs 502 and network failures in isRuntimeUnreachable and scopes reachability invalidation', async () => {
    expect(isRuntimeUnreachable(null)).toBe(false);
    expect(isRuntimeUnreachable(new HubError('Not Found', 404, 'not_found'))).toBe(false);
    expect(isRuntimeUnreachable(new HubError('Not Found', 404, 'runtime_error'))).toBe(false);
    expect(isRuntimeUnreachable(new HubError('pirate (nonexistent-env) has no deployment.', 404, 'not_deployed'))).toBe(true);
    expect(isRuntimeUnreachable(new HubError('Unauthorized', 401, 'unauthorized'))).toBe(false);
    expect(isRuntimeUnreachable(new HubError('Bad Gateway', 502, 'command_failed'))).toBe(true);
    expect(isRuntimeUnreachable(new HubError('Offline', 0, 'network_error'))).toBe(true);
    expect(isRuntimeUnreachable({ status: 404 })).toBe(false);
    expect(isRuntimeUnreachable({ status: 503 })).toBe(true);
    expect(isRuntimeUnreachable(new TypeError('Failed to fetch'))).toBe(true);

    const listRuntimeApps = vi.fn(async (target: string | { agent: string; env?: string }) => {
      const agent = typeof target === 'string' ? target : target.agent;
      return [agent];
    });
    const client = createFakeHubClient({ listRuntimeApps });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    setHubQueryClient(qc);

    const pirateTarget = { agent: 'pirate', env: 'dev' };
    const billingTarget = { agent: 'billing', env: 'dev' };
    expect(await qc.fetchQuery(runtimeReachabilityQuery(client, pirateTarget))).toEqual(['pirate']);
    expect(await qc.fetchQuery(runtimeReachabilityQuery(client, billingTarget))).toEqual(['billing']);
    expect(listRuntimeApps).toHaveBeenCalledTimes(2);

    // clearAgentsListCache leaves reachability queries cached.
    clearAgentsListCache();
    expect(await qc.fetchQuery(runtimeReachabilityQuery(client, pirateTarget))).toEqual(['pirate']);
    expect(await qc.fetchQuery(runtimeReachabilityQuery(client, billingTarget))).toEqual(['billing']);
    expect(listRuntimeApps).toHaveBeenCalledTimes(2);

    // Per-agent deploy clear invalidates only `pirate`, keeping `billing` cached.
    clearHubClientCaches(client, { agent: 'pirate', queryClient: qc });
    expect(await qc.fetchQuery(runtimeReachabilityQuery(client, pirateTarget))).toEqual(['pirate']);
    expect(await qc.fetchQuery(runtimeReachabilityQuery(client, billingTarget))).toEqual(['billing']);
    expect(listRuntimeApps).toHaveBeenCalledTimes(3);

    // Project switch clears all agents' reachability caches.
    clearHubClientCaches(client, { queryClient: qc });
    expect(await qc.fetchQuery(runtimeReachabilityQuery(client, billingTarget))).toEqual(['billing']);
    expect(listRuntimeApps).toHaveBeenCalledTimes(4);
  });
});
