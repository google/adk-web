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
 * Per-agent readings from `fleet-metrics/v1`: the one place a surface gets an agent's number for a metric.
 * The hub reads every serving deployment once and rolls the fleet up; this turns its per-deployment
 * rows into one reading per agent, so a table cell, a card footer and a hover card agree.
 *
 * One reading per agent, from its deployments in scope:
 *   - a count or flow (requests, turns, tokens, spend) adds its deployments up (no series: the steps of two
 *     environments are not one series);
 *   - a ratio, percentile or stock never averages: it takes one deployment, Production first (`envServingRankOf`),
 *     then the larger value among deployments of the same rank (the one that needs attention), with its series.
 *
 * An agent the read did not measure has no reading (`null`), and the surface draws its usual zero state.
 */
import { useMemo } from 'react';
import type { DisplayLatencyMetricId, FleetAgentMetricValue, FleetMetricsDoc, FleetMetricSeriesPoint, MetricBasis } from '../../../hub/index.ts';
import { envServingRankOf } from '../../../ui/shared/environment.ts';
import { useFleetMetrics } from './useFleetMetrics.ts';
import { useFleetMetricsScope } from './fleetMetricsScope.tsx';

/** One agent's figure for one metric over the read's window. */
export interface AgentReading {
  value: number;
  /** The prior window's figure, when the read compared one. */
  previous: number | null;
  /** `(value - previous) / previous`, or null without a prior figure to compare. */
  deltaRatio: number | null;
  basis: MetricBasis;
  /** The environment the figure comes from; null when it adds several up. */
  env: string | null;
  /** The current window step by step, oldest first, when the read carried it. */
  series: readonly FleetMetricSeriesPoint[] | null;
}

/** One agent's hub-selected latency reading, carrying which metric id the hub chose. */
export interface DisplayedLatencyReading extends AgentReading {
  metricId: DisplayLatencyMetricId;
}

export interface AgentReadings {
  /** The agent's reading for `metricId`, or null when no deployment of it measured one. */
  get(agent: string, metricId: string): AgentReading | null;
  /** Hub-selected latency reading for `agent` (from `display_latency_id` on `doc.agents[]`), or null. */
  getDisplayedLatency(agent: string): DisplayedLatencyReading | null;
}

export const NO_AGENT_READINGS: AgentReadings = { get: () => null, getDisplayedLatency: () => null };

/** Hub-selected fleet latency metric id, defaulting to turn latency when omitted. */
export const displayLatencyIdOf = (doc: FleetMetricsDoc | null | undefined): DisplayLatencyMetricId =>
  doc?.display_latency_id ?? 'turn_latency_p95';

/** Metric kinds whose deployments add up into the agent's figure; the rest take one deployment. */
const ADDITIVE_KINDS = new Set(['count', 'flow']);

const finite = (v: number | null | undefined): v is number => typeof v === 'number' && Number.isFinite(v);

interface Candidate {
  env: string | null;
  rank: number;
  value: FleetAgentMetricValue & { value: number };
}

function readingOf(candidates: readonly Candidate[], additive: boolean): AgentReading {
  if (additive && candidates.length > 1) {
    const value = candidates.reduce((sum, c) => sum + c.value.value, 0);
    const prevs = candidates.map((c) => c.value.previous_value);
    const previous = prevs.every(finite) ? prevs.reduce((sum, p) => sum + p, 0) : null;
    return { value, previous, deltaRatio: ratioOf(value, previous), basis: candidates[0].value.basis, env: null, series: null };
  }
  const best = candidates.reduce((a, b) => (b.rank < a.rank || (b.rank === a.rank && b.value.value > a.value.value) ? b : a));
  const previous = finite(best.value.previous_value) ? best.value.previous_value : null;
  return {
    value: best.value.value,
    previous,
    deltaRatio: ratioOf(best.value.value, previous),
    basis: best.value.basis,
    env: best.env,
    series: best.value.series?.length ? best.value.series : null,
  };
}

const ratioOf = (value: number, previous: number | null): number | null => (previous ? (value - previous) / previous : null);

/** The per-agent readings of one `fleet-metrics/v1` document (reads `tier`/`order` directly from `doc.agents[]`). */
export function agentReadingsOf(doc: FleetMetricsDoc | null | undefined): AgentReadings {
  if (!doc) return NO_AGENT_READINGS;
  const kindOf = new Map(doc.metrics.map((m) => [m.id, m.kind]));
  const byKey = new Map<string, Candidate[]>();
  const latencyByAgent = new Map<string, (Candidate & { metricId: DisplayLatencyMetricId })[]>();
  for (const row of doc.agents) {
    const rank =
      'tier' in row || typeof row.order === 'number'
        ? envServingRankOf(row)
        : row.env
          ? envServingRankOf(row.env)
          : Number.MAX_SAFE_INTEGER;
    for (const [metricId, value] of Object.entries(row.values)) {
      if (!finite(value.value)) continue;
      const key = `${row.agent}\u0000${metricId}`;
      const list = byKey.get(key) ?? [];
      list.push({ env: row.env ?? null, rank, value: value as Candidate['value'] });
      byKey.set(key, list);
    }
    const chosenId: DisplayLatencyMetricId = row.display_latency_id ?? 'turn_latency_p95';
    const chosenVal = row.values[chosenId];
    if (chosenVal && finite(chosenVal.value)) {
      const list = latencyByAgent.get(row.agent) ?? [];
      list.push({ env: row.env ?? null, rank, value: chosenVal as Candidate['value'], metricId: chosenId });
      latencyByAgent.set(row.agent, list);
    }
  }
  const cache = new Map<string, AgentReading | null>();
  const latencyCache = new Map<string, DisplayedLatencyReading | null>();
  return {
    get(agent, metricId) {
      const key = `${agent}\u0000${metricId}`;
      if (cache.has(key)) return cache.get(key)!;
      const candidates = byKey.get(key);
      const reading = candidates?.length ? readingOf(candidates, ADDITIVE_KINDS.has(kindOf.get(metricId) ?? '')) : null;
      cache.set(key, reading);
      return reading;
    },
    getDisplayedLatency(agent) {
      if (latencyCache.has(agent)) return latencyCache.get(agent)!;
      const candidates = latencyByAgent.get(agent);
      if (!candidates?.length) {
        latencyCache.set(agent, null);
        return null;
      }
      const best = candidates.reduce((a, b) => (b.rank < a.rank || (b.rank === a.rank && b.value.value > a.value.value) ? b : a));
      const previous = finite(best.value.previous_value) ? best.value.previous_value : null;
      const reading: DisplayedLatencyReading = {
        value: best.value.value,
        previous,
        deltaRatio: ratioOf(best.value.value, previous),
        basis: best.value.basis,
        env: best.env,
        series: best.value.series?.length ? best.value.series : null,
        metricId: best.metricId,
      };
      latencyCache.set(agent, reading);
      return reading;
    },
  };
}

/**
 * The per-agent readings of the surface's fleet read (`useFleetMetricsScope`): the same query, and so the same cached
 * document, its Key metrics cards read. `enabled: false` reads nothing and returns no readings.
 */
export function useAgentReadings(options: { enabled?: boolean } = {}): { readings: AgentReadings; pending: boolean } {
  const scope = useFleetMetricsScope();
  const enabled = scope.enabled && (options.enabled ?? true);
  const read = useFleetMetrics(scope.query, { enabled });
  const readings = useMemo(() => agentReadingsOf(read.data), [read.data]);
  return { readings, pending: enabled && read.isPending };
}
