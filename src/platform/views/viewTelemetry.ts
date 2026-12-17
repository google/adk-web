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
 * Shared view reading types and agent drill-in routing for Composable Views.
 * All metric querying and aggregation run through the open data source pipeline.
 */
import { useMemo } from 'react';
import { ROUTES } from '../../routes.ts';
import {
  isFixtureTransport,
  type AgentRow,
  type FleetMetricsDoc,
  type FleetMetricSeriesPoint,
} from '../../hub/index.ts';
import { useHubClient } from '../query/index.ts';
import { isListedAgentRow, isServingRow, listedAgentNames } from '../fleet/fleetFacts.ts';
import { useHubAgents } from '../fleet/useHubAgents.ts';
import { useFleetMetrics } from '../metrics/readout/index.ts';
import { envKeyOf, envLabelOf } from '../../ui/shared/environment.ts';
import { compactNumber } from '../core/format.ts';
import type { ViewCardSpec, ViewGroupBy, ViewMetricId, ViewScope } from './viewTypes.ts';

export const DEFAULT_BREAKDOWN_LIMIT = 5;

export interface TelemetrySeriesPoint {
  readonly label: string;
  readonly value: number;
  readonly displayValue?: string;
}

export interface TelemetryBreakdownItem {
  readonly label: string;
  readonly value: number;
  readonly displayValue: string;
  /**
   * The row sums every item past the shown ones ("Other"), so a share chart draws its shares of the full total. It stays
   * the last row (`DonutShareChart`).
   */
  readonly rest?: boolean;
  readonly share?: number;
  readonly agent?: string;
  readonly env?: string;
}

export interface ViewMetricReading {
  readonly id: ViewMetricId;
  readonly provenance: 'live' | 'preview';
  readonly value: number;
  readonly displayValue: string;
  readonly hasValue?: boolean;
  readonly isAdditive?: boolean;
  readonly loading?: boolean;
  readonly unreadReason?: string;
  readonly unit?: string;
  readonly deltaText?: string;
  readonly deltaShort?: string;
  readonly deltaDirection?: 'up' | 'down' | 'flat';
  readonly upIsGood?: boolean | null;
  readonly series?: readonly TelemetrySeriesPoint[];
  readonly breakdown?: readonly TelemetryBreakdownItem[];
  readonly totalItems?: number;
  readonly basisLabel: string;
}

export interface ViewTelemetryState {
  readonly loading: boolean;
  readonly availableAgents: readonly string[];
  readonly availableEnvs: readonly string[];
  readonly filteredRows: readonly AgentRow[];
  readonly liveAgentMetrics: ReadonlyMap<string, Readonly<Partial<Record<ViewMetricId, number>>>>;
  readonly spendByModel: readonly TelemetryBreakdownItem[];
  /** Tokens by model, read like `spendByModel` (`readModelSplit`). */
  readonly tokensByModel: readonly TelemetryBreakdownItem[];
  readonly envMetrics: Readonly<Partial<Record<ViewMetricId, readonly TelemetryBreakdownItem[]>>>;
  readonly activeAgentBreakdown: readonly TelemetryBreakdownItem[];
  readonly metrics: Readonly<Record<ViewMetricId, ViewMetricReading>>;
}

const COST_DRILL_METRICS = new Set<string>(['spend', 'spend_mtd', 'tokens', 'latency_p95', 'turn_latency_p95', 'run_spend', 'run_tokens']);
const ERROR_DRILL_METRICS = new Set<string>(['error_rate', 'turn_error_rate', 'failed_requests']);
const QUALITY_DRILL_METRICS = new Set<string>(['pass_rate', 'eval_coverage']);

/** Routes an agent selection on an analytical card to the matching domain page. */
export function agentDrillTarget(
  metric: string | undefined,
  agent: string,
): { readonly route: string; readonly params: Record<string, string> } {
  if (metric && ERROR_DRILL_METRICS.has(metric)) {
    return { route: ROUTES.DEV_TOOLS_ADK_TRACES, params: { app: agent, status: 'error' } };
  }
  if (metric && COST_DRILL_METRICS.has(metric)) {
    return { route: ROUTES.DEV_TOOLS_ADK_MONITORING, params: { app: agent } };
  }
  if (metric && QUALITY_DRILL_METRICS.has(metric)) {
    return { route: ROUTES.DEV_TOOLS_ADK_EVAL_RUNS, params: { app: agent } };
  }
  return { route: ROUTES.DEV_TOOLS_ADK_AGENT_OVERVIEW, params: { app: agent } };
}

const EMPTY_DISPLAY_VALUE = '—';
const NO_TELEMETRY_BASIS = 'No telemetry reported in window';

/**
 * Counts as the Manager sections write them (`formatReadoutValue`): "6.5B", "144.2K", "1,234". A board and a section
 * showing one measure must read alike (not "6530.99M" beside "6.5B").
 */
export function compactCount(n: number): string {
  if (n >= 1_000) return compactNumber(Math.round(n));
  return String(Math.round(n));
}

/** Dollars as the sections write them: "$11.5K" from $10,000, "$1,898" from $100, else to the cent ("$18.4"). */
export function formatUsd(n: number): string {
  if (n >= 10_000) return `$${compactNumber(n)}`;
  if (n >= 100) return `$${Math.round(n).toLocaleString('en-US')}`;
  if (n >= 10) return `$${n.toFixed(1)}`;
  return `$${n.toFixed(2)}`;
}

/**
 * A measure's split by model, read the way Cost & usage reads Spend by model (`costModel.ts`): the fleet doc's own
 * `by_model` rows (unscoped), else each scoped agent's `by_model` added up, else each agent's reported figure under the
 * model its agent rows name. Never a made-up split: empty when none of them holds a figure.
 */
function readModelSplit(
  doc: FleetMetricsDoc | undefined,
  rows: readonly AgentRow[],
  metricId: 'spend' | 'tokens',
  allowedAgents: ReadonlySet<string> | null,
  envFilter: string,
): { label: string; value: number }[] {
  if (!doc) return [];
  const add = (into: Map<string, number>, label: string | undefined, value: number | null | undefined) => {
    const name = label?.trim();
    if (!name || value === null || value === undefined || !Number.isFinite(value) || value <= 0) return;
    into.set(name, (into.get(name) ?? 0) + value);
  };
  const out = new Map<string, number>();
  if (!allowedAgents && envFilter === 'all') {
    for (const r of doc.metrics.find((m) => m.id === metricId)?.by_model ?? []) add(out, r.label || r.key, r.value);
  }
  const agents = doc.agents.filter(
    (a) => (!allowedAgents || allowedAgents.has(a.agent)) && (envFilter === 'all' || (a.env ? envKeyOf(a.env) : '') === envFilter),
  );
  if (out.size === 0) {
    for (const a of agents) for (const r of a.values[metricId]?.by_model ?? []) add(out, r.label || r.key, r.value);
  }
  if (out.size === 0) {
    const modelOf = new Map<string, string>();
    for (const row of rows) if (row.model?.trim() && !modelOf.has(row.agent)) modelOf.set(row.agent, row.model.trim());
    for (const a of agents) add(out, modelOf.get(a.agent), a.values[metricId]?.value);
  }
  return [...out.entries()].map(([label, value]) => ({ label, value })).sort((x, y) => y.value - x.value || x.label.localeCompare(y.label));
}

function formatDurationMs(ms: number): string {
  if (ms >= 1000) return `${(ms / 1000).toFixed(1)}s`;
  return `${Math.round(ms)}ms`;
}

function formatMetricValue(metric: ViewMetricId, value: number): string {
  if (metric === 'spend') return formatUsd(value);
  if (metric === 'error_rate' || metric === 'pass_rate' || metric === 'eval_coverage') {
    return `${value.toFixed(1)}%`;
  }
  if (metric === 'latency_p95') return formatDurationMs(value);
  return compactCount(value);
}

const RATIO_OR_LATENCY_METRICS = new Set<string>([
  'error_rate',
  'latency_p95',
  'turn_latency_p95',
  'eval_coverage',
  'pass_rate',
]);

function mapWireSeries(
  points: readonly FleetMetricSeriesPoint[] | undefined,
): TelemetrySeriesPoint[] | null {
  if (!points || points.length === 0) return null;
  const valid = points.filter((pt) => pt.value !== null && Number.isFinite(pt.value));
  if (valid.length === 0) return null;
  return valid.map((pt, idx) => ({
    label: pt.start.slice(5, 10) || `T${idx + 1}`,
    value: pt.value ?? 0,
  }));
}

function mergeAgentSeries(
  allSeries: readonly (readonly FleetMetricSeriesPoint[])[],
  isRatioOrLatency: boolean,
): TelemetrySeriesPoint[] | null {
  if (allSeries.length === 0) return null;
  const buckets = new Map<string, { sum: number; count: number; label: string }>();
  for (const s of allSeries) {
    for (let idx = 0; idx < s.length; idx += 1) {
      const pt = s[idx]!;
      if (pt.value === null || !Number.isFinite(pt.value)) continue;
      const key = pt.start || `idx:${idx}`;
      const existing = buckets.get(key) ?? {
        sum: 0,
        count: 0,
        label: pt.start.slice(5, 10) || `T${idx + 1}`,
      };
      existing.sum += pt.value;
      existing.count += 1;
      buckets.set(key, existing);
    }
  }
  if (buckets.size === 0) return null;
  return [...buckets.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([, b]) => ({
      label: b.label,
      value: isRatioOrLatency ? b.sum / b.count : b.sum,
    }));
}

interface LiveRollup {
  readonly value: number | null;
  readonly previous: number | null;
  readonly series: TelemetrySeriesPoint[] | null;
  readonly basis: string;
}

function readLiveRollup(
  doc: FleetMetricsDoc | undefined,
  metricId: string,
  allowedAgents: ReadonlySet<string> | null,
  envFilter: string,
): LiveRollup {
  if (!doc) {
    return { value: null, previous: null, series: null, basis: NO_TELEMETRY_BASIS };
  }
  const isRatioOrLatency = RATIO_OR_LATENCY_METRICS.has(metricId);
  const matching = doc.agents.filter((a) => {
    if (allowedAgents && !allowedAgents.has(a.agent)) return false;
    if (envFilter !== 'all' && (a.env ? envKeyOf(a.env) : '') !== envFilter) return false;
    return true;
  });

  const agentSeriesList: (readonly FleetMetricSeriesPoint[])[] = [];
  const values: { val: number; prev: number | null; basis: string }[] = [];
  for (const agent of matching) {
    const reading = agent.values[metricId];
    if (reading && reading.value !== null && Number.isFinite(reading.value)) {
      values.push({
        val: reading.value,
        prev: reading.previous_value ?? null,
        basis: reading.basis.label ?? reading.basis.source,
      });
    }
    if (reading?.series && reading.series.length > 0) {
      agentSeriesList.push(reading.series);
    }
  }

  const isUnscoped = !allowedAgents && envFilter === 'all';
  if (isUnscoped) {
    const fm = doc.metrics.find((m) => m.id === metricId);
    if (fm && fm.value !== null && Number.isFinite(fm.value)) {
      const series =
        mapWireSeries(fm.series) ?? mergeAgentSeries(agentSeriesList, isRatioOrLatency);
      return {
        value: fm.value,
        previous: fm.previous_value ?? null,
        series,
        basis: fm.basis.label ?? fm.basis.source,
      };
    }
  }

  if (values.length === 0) {
    return { value: null, previous: null, series: null, basis: NO_TELEMETRY_BASIS };
  }

  const combined = isRatioOrLatency
    ? values.reduce((sum, v) => sum + v.val, 0) / values.length
    : values.reduce((sum, v) => sum + v.val, 0);
  const prevs = values.map((v) => v.prev).filter((v): v is number => v !== null);
  const previous =
    prevs.length > 0
      ? isRatioOrLatency
        ? prevs.reduce((sum, p) => sum + p, 0) / prevs.length
        : prevs.reduce((sum, p) => sum + p, 0)
      : null;

  return {
    value: combined,
    previous,
    series: mergeAgentSeries(agentSeriesList, isRatioOrLatency),
    basis: values[0]!.basis,
  };
}

function deltaInfo(
  val: number,
  prev: number | null,
): { text?: string; short?: string; dir?: 'up' | 'down' | 'flat' } {
  if (prev === null || prev === 0) return {};
  const pct = ((val - prev) / prev) * 100;
  if (Math.abs(pct) < 0.5) return { text: '0%', short: '0%', dir: 'flat' };
  const sign = pct > 0 ? '+' : '';
  const absPct = `${Math.abs(pct).toFixed(1)}%`;
  return {
    text: `${sign}${pct.toFixed(1)}% vs prior`,
    short: absPct,
    dir: pct > 0 ? 'up' : 'down',
  };
}

function emptyMetricReading(
  id: ViewMetricId,
  provenance: 'live' | 'preview',
  upIsGood: boolean | null,
): ViewMetricReading {
  return {
    id,
    provenance,
    value: 0,
    displayValue: EMPTY_DISPLAY_VALUE,
    upIsGood,
    breakdown: [],
    basisLabel: NO_TELEMETRY_BASIS,
  };
}

function buildRollupReading(
  id: ViewMetricId,
  rollup: LiveRollup,
  provenance: 'live' | 'preview',
  upIsGood: boolean | null,
  options: { scalePct?: boolean; unit?: string } = {},
): ViewMetricReading {
  if (rollup.value === null) {
    return emptyMetricReading(id, provenance, upIsGood);
  }
  const value = options.scalePct ? rollup.value * 100 : rollup.value;
  const previous =
    rollup.previous !== null
      ? options.scalePct
        ? rollup.previous * 100
        : rollup.previous
      : null;
  const delta = deltaInfo(value, previous);
  const series =
    rollup.series && options.scalePct
      ? rollup.series.map((pt) => ({ ...pt, value: pt.value * 100 }))
      : rollup.series;
  return {
    id,
    provenance,
    value,
    displayValue: formatMetricValue(id, value),
    ...(options.unit ? { unit: options.unit } : {}),
    ...(delta.text ? { deltaText: delta.text } : {}),
    ...(delta.short ? { deltaShort: delta.short } : {}),
    ...(delta.dir ? { deltaDirection: delta.dir } : {}),
    upIsGood,
    ...(series ? { series } : {}),
    basisLabel: rollup.basis,
  };
}

function accumulateMetric(
  acc: Partial<Record<ViewMetricId, { sum: number; count: number }>>,
  metric: ViewMetricId,
  value: number,
): void {
  const cur = acc[metric] ?? { sum: 0, count: 0 };
  cur.sum += value;
  cur.count += 1;
  acc[metric] = cur;
}

function finalizeAccumulator(
  acc: Partial<Record<ViewMetricId, { sum: number; count: number }>>,
): Partial<Record<ViewMetricId, number>> {
  const out: Partial<Record<ViewMetricId, number>> = {};
  for (const [key, entry] of Object.entries(acc) as [
    ViewMetricId,
    { sum: number; count: number },
  ][]) {
    if (entry.count === 0) continue;
    const isAvg = key === 'error_rate' || key === 'latency_p95' || key === 'eval_coverage' || key === 'pass_rate';
    const raw = isAvg ? entry.sum / entry.count : entry.sum;
    out[key] = key === 'error_rate' ? Number(raw.toFixed(1)) : raw;
  }
  return out;
}

export interface BuildFleetTelemetryInput {
  readonly allRows: readonly AgentRow[];
  readonly agentsLoading: boolean;
  readonly isScenario: boolean;
  readonly fleetDoc: FleetMetricsDoc | undefined;
  readonly metricsLoading: boolean;
  readonly scope: ViewScope;
}

export function buildFleetTelemetryState({
  allRows,
  agentsLoading,
  isScenario,
  fleetDoc,
  metricsLoading,
  scope,
}: BuildFleetTelemetryInput): ViewTelemetryState {
  const listedRows = allRows.filter(isListedAgentRow);
  const availableAgents = listedAgentNames(listedRows).sort((a, b) => a.localeCompare(b));
  const envSet = new Set<string>();
  for (const row of listedRows) {
    const env = row.env ? envKeyOf(row.env) : '';
    if (env) envSet.add(env);
  }
  const availableEnvs = [...envSet];

  const selectedAgentSet = scope.agents.length > 0 ? new Set(scope.agents) : null;
  const filteredRows = listedRows.filter((row) => {
    if (selectedAgentSet && !selectedAgentSet.has(row.agent)) return false;
    if (scope.env !== 'all' && (row.env ? envKeyOf(row.env) : '') !== scope.env) return false;
    return true;
  });

  const activeAgentNames = new Set(filteredRows.filter(isServingRow).map((r) => r.agent));
  const provenance: 'live' | 'preview' = isScenario ? 'preview' : 'live';

  const spendRead = readLiveRollup(fleetDoc, 'spend', selectedAgentSet, scope.env);
  const tokensRead = readLiveRollup(fleetDoc, 'tokens', selectedAgentSet, scope.env);
  const requestsRead = readLiveRollup(fleetDoc, 'requests', selectedAgentSet, scope.env);
  const errorRateRead = readLiveRollup(fleetDoc, 'error_rate', selectedAgentSet, scope.env);
  const latencyRead = readLiveRollup(fleetDoc, 'latency_p95', selectedAgentSet, scope.env);
  const passRateRead = readLiveRollup(fleetDoc, 'pass_rate', selectedAgentSet, scope.env);
  const evalCovRead = readLiveRollup(fleetDoc, 'eval_coverage', selectedAgentSet, scope.env);

  let failedRequestsReading: ViewMetricReading;
  if (requestsRead.value !== null && errorRateRead.value !== null) {
    const totalErrors = Math.round(requestsRead.value * errorRateRead.value);
    const prevErrors =
      requestsRead.previous !== null && errorRateRead.previous !== null
        ? Math.round(requestsRead.previous * errorRateRead.previous)
        : null;
    const errDelta = deltaInfo(totalErrors, prevErrors);
    failedRequestsReading = {
      id: 'failed_requests',
      provenance,
      value: totalErrors,
      displayValue: compactCount(totalErrors),
      ...(errDelta.text ? { deltaText: errDelta.text } : {}),
      ...(errDelta.short ? { deltaShort: errDelta.short } : {}),
      ...(errDelta.dir ? { deltaDirection: errDelta.dir } : {}),
      upIsGood: false,
      basisLabel: errorRateRead.basis,
    };
  } else {
    failedRequestsReading = emptyMetricReading('failed_requests', provenance, false);
  }

  const metrics: Record<ViewMetricId, ViewMetricReading> = {
    spend: buildRollupReading('spend', spendRead, provenance, false, { unit: 'usd' }),
    tokens: buildRollupReading('tokens', tokensRead, provenance, false),
    requests: buildRollupReading('requests', requestsRead, provenance, null),
    error_rate: buildRollupReading('error_rate', errorRateRead, provenance, false, {
      scalePct: true,
      unit: '%',
    }),
    failed_requests: failedRequestsReading,
    latency_p95: buildRollupReading('latency_p95', latencyRead, provenance, false, { unit: 'ms' }),
    active_agents: {
      id: 'active_agents',
      provenance,
      value: activeAgentNames.size,
      displayValue: String(activeAgentNames.size),
      upIsGood: true,
      basisLabel: 'Listed serving deployments',
    },
    pass_rate: buildRollupReading('pass_rate', passRateRead, provenance, true, { unit: '%' }),
    eval_coverage: buildRollupReading('eval_coverage', evalCovRead, provenance, true, { unit: '%' }),
  };

  // Real model breakdowns from `fleet-metrics/v1` `by_model`, else each agent's reported figure under the model its rows
  // name, as Cost & usage reads it (never synthesized).
  const spendByModel: TelemetryBreakdownItem[] = readModelSplit(fleetDoc, filteredRows, 'spend', selectedAgentSet, scope.env).map(
    ({ label, value }) => ({ label, value: Number(value.toFixed(2)), displayValue: formatUsd(value) }),
  );
  const tokensByModel: TelemetryBreakdownItem[] = readModelSplit(fleetDoc, filteredRows, 'tokens', selectedAgentSet, scope.env).map(
    ({ label, value }) => ({ label, value: Math.round(value), displayValue: compactCount(value) }),
  );

  const agentAcc = new Map<string, Partial<Record<ViewMetricId, { sum: number; count: number }>>>();
  const envAcc = new Map<string, Partial<Record<ViewMetricId, { sum: number; count: number }>>>();

  if (fleetDoc) {
    for (const entry of fleetDoc.agents) {
      if (selectedAgentSet && !selectedAgentSet.has(entry.agent)) continue;
      if (scope.env !== 'all' && (entry.env ? envKeyOf(entry.env) : '') !== scope.env) continue;

      const envLabel = envLabelOf(entry.env || 'local');
      let aBucket = agentAcc.get(entry.agent);
      if (!aBucket) {
        aBucket = {};
        agentAcc.set(entry.agent, aBucket);
      }
      let eBucket = envAcc.get(envLabel);
      if (!eBucket) {
        eBucket = {};
        envAcc.set(envLabel, eBucket);
      }

      const vSpend = entry.values.spend?.value;
      const vTokens = entry.values.tokens?.value;
      const vReqs = entry.values.requests?.value;
      const vErr = entry.values.error_rate?.value;
      const vLat = entry.values.latency_p95?.value;
      const vPass = entry.values.pass_rate?.value;
      const vCov = entry.values.eval_coverage?.value;

      if (vSpend !== null && vSpend !== undefined && Number.isFinite(vSpend)) {
        accumulateMetric(aBucket, 'spend', vSpend);
        accumulateMetric(eBucket, 'spend', vSpend);
      }
      if (vTokens !== null && vTokens !== undefined && Number.isFinite(vTokens)) {
        accumulateMetric(aBucket, 'tokens', vTokens);
        accumulateMetric(eBucket, 'tokens', vTokens);
      }
      if (vReqs !== null && vReqs !== undefined && Number.isFinite(vReqs)) {
        accumulateMetric(aBucket, 'requests', vReqs);
        accumulateMetric(eBucket, 'requests', vReqs);
      }
      if (vErr !== null && vErr !== undefined && Number.isFinite(vErr)) {
        accumulateMetric(aBucket, 'error_rate', vErr * 100);
        accumulateMetric(eBucket, 'error_rate', vErr * 100);
        if (vReqs !== null && vReqs !== undefined && Number.isFinite(vReqs)) {
          const failed = Math.round(vReqs * vErr);
          accumulateMetric(aBucket, 'failed_requests', failed);
          accumulateMetric(eBucket, 'failed_requests', failed);
        }
      }
      if (vLat !== null && vLat !== undefined && Number.isFinite(vLat)) {
        accumulateMetric(aBucket, 'latency_p95', vLat);
        accumulateMetric(eBucket, 'latency_p95', vLat);
      }
      if (vPass !== null && vPass !== undefined && Number.isFinite(vPass)) {
        accumulateMetric(aBucket, 'pass_rate', vPass);
        accumulateMetric(eBucket, 'pass_rate', vPass);
      }
      if (vCov !== null && vCov !== undefined && Number.isFinite(vCov)) {
        accumulateMetric(aBucket, 'eval_coverage', vCov);
        accumulateMetric(eBucket, 'eval_coverage', vCov);
      }
    }
  }

  const liveAgentMetrics = new Map<string, Partial<Record<ViewMetricId, number>>>();
  for (const [agent, acc] of agentAcc.entries()) {
    liveAgentMetrics.set(agent, finalizeAccumulator(acc));
  }

  const envMetricsMap: Partial<Record<ViewMetricId, TelemetryBreakdownItem[]>> = {};
  for (const [envLabel, acc] of envAcc.entries()) {
    const finalized = finalizeAccumulator(acc);
    for (const [metricId, val] of Object.entries(finalized) as [ViewMetricId, number][]) {
      const list = envMetricsMap[metricId] ?? [];
      list.push({
        label: envLabel,
        value: val,
        displayValue: formatMetricValue(metricId, val),
      });
      envMetricsMap[metricId] = list;
    }
  }

  // Real active deployment breakdowns from filtered AgentRow entries.
  const servingByAgent = new Map<string, number>();
  const servingAgentsByEnv = new Map<string, Set<string>>();
  for (const row of filteredRows) {
    if (!isServingRow(row)) continue;
    servingByAgent.set(row.agent, (servingByAgent.get(row.agent) ?? 0) + 1);
    const label = envLabelOf(row.env || 'local');
    const set = servingAgentsByEnv.get(label) ?? new Set<string>();
    set.add(row.agent);
    servingAgentsByEnv.set(label, set);
  }
  const activeAgentBreakdown: TelemetryBreakdownItem[] = [...servingByAgent.entries()].map(
    ([agent, count]) => ({
      label: agent,
      value: count,
      displayValue: compactCount(count),
    }),
  );
  envMetricsMap.active_agents = [...servingAgentsByEnv.entries()].map(([label, agents]) => ({
    label,
    value: agents.size,
    displayValue: compactCount(agents.size),
  }));

  return {
    loading: agentsLoading && metricsLoading && allRows.length === 0,
    availableAgents,
    availableEnvs,
    filteredRows,
    liveAgentMetrics,
    spendByModel,
    tokensByModel,
    envMetrics: envMetricsMap,
    activeAgentBreakdown,
    metrics,
  };
}

const NO_ROWS: readonly AgentRow[] = [];

export function useViewTelemetry(scope: ViewScope): ViewTelemetryState {
  const client = useHubClient();
  const hub = useHubAgents();
  const allRows: readonly AgentRow[] = hub.data?.rows ?? NO_ROWS;
  const agentsLoading = hub.isLoading;
  const { data: fleetDoc, isLoading: metricsLoading } = useFleetMetrics({ range: scope.range });

  // One builder for a view's telemetry (`buildFleetTelemetryState`), shared with the board's data bindings, so a board's
  // cards and its bound figures read and write every measure alike.
  const { agents, env, range } = scope;
  return useMemo(
    () =>
      buildFleetTelemetryState({
        allRows,
        agentsLoading,
        isScenario: isFixtureTransport(client),
        fleetDoc,
        metricsLoading,
        scope: { agents, env, range },
      }),
    [allRows, agentsLoading, client, fleetDoc, metricsLoading, agents, env, range],
  );
}

/**
 * Spend or tokens by model as the fleet reports it (the hub's `by_model`, else each agent's figure under the model its
 * rows name, as Cost & usage reads it), or null when nothing reports one.
 */
export function fleetModelSplit(telemetry: ViewTelemetryState, metric: 'spend' | 'tokens'): readonly TelemetryBreakdownItem[] | null {
  const split = metric === 'spend' ? telemetry.spendByModel : telemetry.tokensByModel;
  return split.length > 0 ? split : null;
}

function boundAndSortBreakdown(
  items: readonly TelemetryBreakdownItem[],
  card: Pick<ViewCardSpec, 'kind' | 'limit' | 'sort'>,
): { readonly breakdown: readonly TelemetryBreakdownItem[]; readonly totalItems: number } {
  const dir = card.sort === 'asc' ? 1 : -1;
  const sorted = [...items].sort((a, b) => (a.value - b.value) * dir || a.label.localeCompare(b.label));
  const totalItems = sorted.length;
  const explicitLimit =
    typeof card.limit === 'number' && Number.isFinite(card.limit) && card.limit >= 1
      ? Math.floor(card.limit)
      : undefined;
  const limit =
    explicitLimit ??
    (card.kind === 'bar_breakdown' || card.kind === 'table' ? DEFAULT_BREAKDOWN_LIMIT : undefined);
  return {
    breakdown: limit !== undefined && sorted.length > limit ? sorted.slice(0, limit) : sorted,
    totalItems,
  };
}

const VALID_VIEW_GROUP_BY = new Set<ViewGroupBy>(['none', 'agent', 'model', 'env']);

/** Resolves a card's real telemetry reading for any supported `(metric, groupBy)` combination. */
export function resolveCardReading(telemetry: ViewTelemetryState, card: ViewCardSpec): ViewMetricReading {
  const base = telemetry.metrics[card.metric];
  const groupBy: ViewGroupBy =
    card.groupBy && VALID_VIEW_GROUP_BY.has(card.groupBy as ViewGroupBy)
      ? (card.groupBy as ViewGroupBy)
      : 'none';
  if (groupBy === 'none') {
    if (!base.breakdown || base.breakdown.length === 0) return base;
    const bounded = boundAndSortBreakdown(base.breakdown, card);
    return { ...base, ...bounded };
  }

  let breakdown: readonly TelemetryBreakdownItem[] = [];
  if (groupBy === 'model') {
    // Spend and tokens by model are the fleet's own split (`fleetModelSplit`); no other measure has one.
    breakdown = card.metric === 'spend' || card.metric === 'tokens' ? (fleetModelSplit(telemetry, card.metric) ?? []) : [];
  } else if (groupBy === 'agent') {
    if (card.metric === 'active_agents') {
      breakdown = telemetry.activeAgentBreakdown;
    } else {
      const items: TelemetryBreakdownItem[] = [];
      for (const [agent, values] of telemetry.liveAgentMetrics.entries()) {
        const val = values[card.metric];
        if (val !== undefined && Number.isFinite(val)) {
          items.push({
            label: agent,
            value: val,
            displayValue: formatMetricValue(card.metric, val),
          });
        }
      }
      breakdown = items;
    }
  } else if (groupBy === 'env') {
    breakdown = telemetry.envMetrics[card.metric] ?? [];
  }

  const bounded = boundAndSortBreakdown(breakdown, card);
  return {
    ...base,
    ...bounded,
    basisLabel: `${base.basisLabel}, grouped by ${groupBy}`,
  };
}
