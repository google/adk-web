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
 * The agents table's Latency (p95): each agent's turn latency over the last 7 days from the
 * surface's one hub fleet read (`useAgentReadings`, backed by `fleet-metrics/v1`). The hub owns both deployed and
 * local-only turn p95 rollups, so the table never fires per-agent `getTraceSeries` reads or recomputes percentiles.
 *
 * An agent with no turn timing (no traces, or a BigQuery trace source) has no figure, and the cell keeps its dash.
 */
import { useMemo } from 'react';
import { useAgentReadings } from '../../../platform/metrics/readout/index.ts';
import type { AgentGroup } from '../../../platform/fleet/allAgentsModel.ts';

/** One agent's Latency (p95) cell and its hover card. */
export interface LatencyFact {
  p95Ms: number;
  /** Daily p95 for the hover card's sparkline, oldest first; `undefined` marks a day with no timed turn. */
  series?: (number | undefined)[];
  /** Change against the 7 days before, as a ratio; null without a prior week to compare. */
  deltaRatio?: number | null;
  /** True when measured from local sessions (`env=local`) rather than a deployed environment. */
  isLocal?: boolean;
  /** True when the hub selected Cloud Monitoring request p95 (`latency_p95`) because turn latency was unmeasured. */
  isRequestLatency?: boolean;
}

const LOCAL_ENV = 'local';

export function useAgentLatency(groups: readonly AgentGroup[]): ReadonlyMap<string, LatencyFact> {
  const { readings } = useAgentReadings({ enabled: groups.length > 0 });
  return useMemo(() => {
    const out = new Map<string, LatencyFact>();
    for (const g of groups) {
      const reading = readings.getDisplayedLatency(g.agent);
      if (!reading) continue;
      out.set(g.agent, {
        p95Ms: reading.value,
        deltaRatio: reading.deltaRatio,
        series: reading.series?.map((p) => p.value ?? undefined),
        isLocal: reading.basis.source === LOCAL_ENV || reading.env === LOCAL_ENV,
        isRequestLatency: reading.metricId === 'latency_p95' || reading.basis.source === 'cloud_monitoring',
      });
    }
    return out;
  }, [groups, readings]);
}
