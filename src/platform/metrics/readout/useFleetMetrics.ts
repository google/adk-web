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

import { queryOptions, useQuery } from '@tanstack/react-query';
import { hubClientId, hubKeys, staleFor, type FleetMetricsDoc, type FleetMetricsQuery, type HubClient } from '../../../hub/index.ts';
import { useHubClient, useHubQueryClient } from '../../query/index.ts';

const FLEET_METRICS_STALE_MS = staleFor('detail');

export function fleetMetricsQuery(query?: FleetMetricsQuery, client?: HubClient) {
  const resolvedClient = client;
  const normalized: FleetMetricsQuery = query ?? {};
  return queryOptions<FleetMetricsDoc, Error>({
    queryKey: hubKeys.fleetMetrics(resolvedClient ? hubClientId(resolvedClient) : 0, normalized),
    queryFn: ({ signal }) => {
      if (!resolvedClient) throw new Error('fleetMetricsQuery requires a HubClient');
      return resolvedClient.getFleetMetrics(normalized, signal);
    },
    staleTime: FLEET_METRICS_STALE_MS,
    refetchOnWindowFocus: false,
    retry: false,
  });
}

/**
 * Reads `GET /api/v1/fleet/metrics` (`fleet-metrics/v1`) through the active `HubClient`, in the platform's
 * `QueryClient` (the app's, or the canonical hub one outside a provider), so every surface shares one cached read.
 */
export function useFleetMetrics(query?: FleetMetricsQuery, options: { enabled?: boolean } = {}) {
  const client = useHubClient();
  const queryClient = useHubQueryClient();
  const base = fleetMetricsQuery(query, client);
  return useQuery(
    {
      ...base,
      enabled: options.enabled ?? true,
    },
    queryClient,
  );
}
