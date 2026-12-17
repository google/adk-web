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
 * The Homes' Key metrics (built over `HubClient`): the
 * catalog both Homes show through the shared section (`SharedKeyMetricsSection`), and the trace-series read that both
 * this catalog and one agent's (`agentKpiCatalog` in `agent/overview/overviewMetrics.ts`) stand on.
 *
 * Where each figure comes from (no number is invented; a figure the reads can't back is a dash with the reason):
 *
 * | Key | Read | GAP |
 * | --- | --- | --- |
 * | `tokens` | `getTraceSeries` input + output tokens, 7 days, per deployed row (one 14-day read); trend: the prior 7 days | footer by model |
 * | `spend` | the extensions' merged spend for the window (`metrics/v1`, each source's share), else one `details` spend line per agent (`KPI_DETAIL_LABEL.spend`: sample rows) | none |
 * | `ext-tokens` | the extensions' merged tokens for the window (`metrics/v1`), an entry of its own beside `tokens` | none |
 * | `active` | `listAgents`: agents with a deployed, healthy row; footer: per environment | none |
 * | `incidents` | one `details` count per agent (`KPI_DETAIL_LABEL.incidents`: sample rows) | a hub read |
 * | `requests`, `errors`, `latency` | `getTraceSeries` turns, errors, p95 | a fleet read |
 * | `pass-rate` | `summarizeEvalRuns`: each agent's newest finished run | none |
 *
 * A Home reads at most `kpiReadCapOf` deployed rows (Production first: the Builder's 48, the Manager's 24) until the hub has a fleet read; the
 * hover card says how many it read. The scenario client (`_internal/scenario/`, the `scale` slice) answers the same calls with
 * sample readings, so nothing here imports sample data.
 *
 * The footers carry subtle bars: each breakdown row's `share` draws
 * an `InlineBar` behind its name, in the palette's bar ink (`--acc-bar`, `VIZ_BAR`), so the UI kit palette keeps it
 * quiet and Color pops tints it.
 */
import { useMemo, useState } from 'react';
import { useQueries, useQuery, type QueryClient } from '@tanstack/react-query';
import {
  hubClientId,
  hubKeys,
  targetSupports,
  type AgentRow,
  type EvalRunSummaryDoc,
  type FleetMetric,
  type FleetMetricsDoc,
  type FleetMetricsQuery,
  type HubUnread,
  type MetricEntry,
  type MetricsDoc,
  type SignalsDoc,
  type SourceStatusDoc,
  type SourceStatusEntry,
  type SourcesQuery,
  type TraceSeriesDoc,
} from '../../hub/index.ts';
import { useHubClient } from '../query/index.ts';
import {
  agentReadingsOf,
  displayLatencyIdOf,
  fleetMetricHoverOf,
  formatReadoutValue,
  formatReadoutVsPrior,
  formatReadoutWindow,
  provenanceHoverOf,
  useFleetMetrics,
  useFleetMetricsScope,
  type AgentReadings,
  type DisplayedLatencyReading,
} from './readout/index.ts';
import { securityIncidentsFromSignals, useSignals } from '../signals/index.ts';
import { ROUTES } from '../../routes.ts';
import type { Status, StatusChange, StatusDetail, StatusFooter, StatusHover } from '../shared/calm/StatusCard.tsx';
import { statusBucketSeries } from '../../ui/shared/calm/statusSeries.ts';
import { compareEnvServing, envKeyOf, envLabelOf, envServingRankOf, type EnvTierRole } from '../../ui/shared/environment.ts';
import { formatMetricValue, keyMetricCards, metricTitle, narrowMetrics } from './metricsModel.ts';
import { useHubMetrics, useHubMetricsPending, useHubMetricsUnread } from './useHubMetrics.ts';
import { compactNumber, parseMoney } from '../core/format.ts';
import { parseRuns } from '../evals/evalRunModel.ts';
import { AGENTS_LIST_STALE_MS } from '../core/state.ts';
import { EVAL_ALL_SUMMARY_KEY, readEvalSummariesChunked } from '../fleet/allAgentsRunsModel.ts';
import { discoveredAgentCountOf, isServingRow, listedAgentNames, listedAgentRows } from '../fleet/fleetFacts.ts';
import { useAgentRows } from '../fleet/useHubAgents.ts';
import type { KeyMetricsBreakdown, KeyMetricsBreakdownRow, KeyMetricsEntry } from './keyMetricsTypes.ts';
import type { KeyMetricKey } from '../shared/keyMetricsStore.ts';
import {
  ACC_KM_ACTIVE,
  ACC_KM_ERRORS,
  ACC_KM_F_ENVS,
  ACC_KM_F_ERRORS,
  ACC_KM_F_EVAL_COVERAGE,
  ACC_KM_F_LATENCY,
  ACC_KM_F_MODELS_SPEND,
  ACC_KM_F_MODELS_TOKENS,
  ACC_KM_F_MODELS_TOKENS_ESTIMATED,
  ACC_KM_F_NO_DATA,
  ACC_KM_F_NO_DEPLOYMENTS,
  ACC_KM_F_NO_RUNS,
  ACC_KM_F_NO_TRAFFIC,
  ACC_KM_F_PASS_RATE,
  ACC_KM_F_INCIDENTS,
  ACC_KM_F_NO_ERRORS,
  ACC_KM_F_NO_INCIDENTS,
  ACC_KM_F_REQUESTS,
  ACC_KM_F_SPEND_AGENTS,
  ACC_KM_F_SPEND_MTD,
  ACC_KM_F_TOKENS_AGENTS,
  ACC_KM_F_TURNS,
  ACC_KM_GAP_ENVS,
  ACC_KM_GAP_INCIDENTS,
  ACC_KM_GAP_MODELS,
  ACC_KM_GAP_SPEND,
  ACC_KM_H_AGENTS_RUN,
  ACC_KM_H_BASIS,
  ACC_KM_H_COVERAGE,
  ACC_KM_H_INPUT,
  ACC_KM_H_LAST,
  ACC_KM_H_OUTPUT,
  ACC_KM_H_PER_DAY,
  ACC_KM_H_PRICE_CACHE,
  ACC_KM_H_PRIOR,
  ACC_KM_H_READ,
  ACC_KM_H_SERVING,
  ACC_KM_H_SNAPSHOT,
  ACC_KM_INCIDENTS,
  ACC_KM_LATENCY,
  ACC_KM_REQUEST_LATENCY,
  ACC_KM_NO_CHANGE,
  ACC_KM_NO_RUNS,
  ACC_KM_NO_LATENCY,
  ACC_KM_NO_TOKENS,
  ACC_KM_NO_TRAFFIC,
  ACC_KM_NOT_DEPLOYED,
  ACC_KM_PASS_RATE,
  ACC_KM_REQUESTS,
  ACC_KM_SPEND,
  ACC_KM_SPEND_BASIS_LIST,
  ACC_KM_SPEND_BASIS_REPORTED,
  ACC_KM_SPEND_ESTIMATED,
  ACC_KM_SPEND_FALLBACK,
  ACC_KM_SPEND_INLINE_FALLBACK,
  ACC_KM_SPEND_INLINE_LIST,
  ACC_KM_SPEND_INLINE_REPORTED,
  ACC_KM_SPEND_MONTH,
  ACC_KM_TOKENS,
  ACC_KM_VS_PRIOR,
  ACC_METRIC_UNREAD,
  ACC_SPARK_7D,
  accExtensionUnread,
  ACC_SCALE_DETAIL_IDENTITY,
  ACC_SCALE_DETAIL_MODEL,
  ACC_SCALE_DETAIL_SPEND,
  ACC_SCALE_DETAIL_INCIDENTS,
  ACC_SCALE_DETAIL_P95,
  accKmAgentsInScope,
  accKmChange,
  accKmDiscoveredNote,
  accKmInEnvs,
  accKmLatencyRequestValue,
  accKmLatencyTurnValue,
  accKmPct,
  accKmPricedTurns,
  accKmPricedTurnsShort,
  accKmPts,
  accKmRead,
  accKmReadingMore,
  accSpark,
} from '../../copy.ts';
import { ACC_BM_LOCAL_SESSIONS } from '../../copy/builderMetrics.ts';
import { accMrBasisLine } from '../../copy/metricsReadout.ts';
import { ACC_SOURCES_NOT_SET_UP, accSourcesSetupActionAria } from '../../copy/sources.ts';
import { staleFor } from '../../hub/index.ts';

export const DASH = '\u2013';
/** The window every Key metric reads: the last 7 days, against the 7 before for the trend. */
const KPI_DAYS = 7;
/** Deployed rows a Home reads trace series for, until the hub serves a fleet read. */
export const FLEET_KPI_READ_CAP = 24;
/**
 * The Builder's scope (every hub agent) reads every serving target up to this many (`[one fact one
 * owner]`): at 24 an owned fleet of 27 targets lost 3 dev targets, so Home and Monitoring disagreed. Manager keeps 24.
 */
export const BUILDER_KPI_READ_CAP = 48;
/** The read cap of a scope: the Builder's agents, or the Manager's org. */
export const kpiReadCapOf = (builder: boolean): number => (builder ? BUILDER_KPI_READ_CAP : FLEET_KPI_READ_CAP);
/** The query param that narrows a pick page to exact agents (`PICK_AGENT_PARAM`), owned here so the catalog can drill to it. */
export const KPI_AGENT_PARAM = 'agent';
/** Agents one `summarizeEvalRuns` read asks about (the route's chunk). */
const EVAL_SUMMARY_CAP = 100;

const NO_ROWS: readonly AgentRow[] = [];

/**
 * GAP fields a row may carry as `details` lines, matched on the label, case-insensitively, first label first.
 * Spend: the scale slice's sample rows (`ACC_SCALE_DETAIL_SPEND`), an extension's rows (`Estimated spend`, which
 * `withMetricSpend` fills from the metric `spend_to_date`), or a plain `Spend`. Model: `ACC_SCALE_DETAIL_MODEL`. Identity:
 * the account a deployment runs as (`ACC_SCALE_DETAIL_IDENTITY`).
 */
export const KPI_DETAIL_LABEL = {
  model: [ACC_SCALE_DETAIL_MODEL],
  spend: [ACC_SCALE_DETAIL_SPEND, 'Estimated spend', 'Spend'],
  incidents: [ACC_SCALE_DETAIL_INCIDENTS, 'Security incidents'],
  p95: [ACC_SCALE_DETAIL_P95, 'Latency (p95)', 'p95'],
  identity: [ACC_SCALE_DETAIL_IDENTITY],
} as const satisfies Record<string, readonly string[]>;

// ── Rows ────────────────────────────────────────────────────────────────────────────────────────────────────────

export { isServingRow };

/** Active deployments' environment order, everywhere it lists them: Production first (`compareEnvServing`). */
const byServingRank = (a: { key: string; tier?: EnvTierRole | null; order?: number }, b: { key: string; tier?: EnvTierRole | null; order?: number }): number =>
  compareEnvServing({ env: a.key, tier: a.tier, order: a.order }, { env: b.key, tier: b.tier, order: b.order });

/** The agents behind Active deployments: who serves, of how many listed agents, split by environment. */
export interface ActiveDeployments {
  /** Agents with at least one serving deployment (`isServingRow`), by name. */
  agents: string[];
  /**
   * Listed agents that can serve (not unlisted, not a fleet's own row, not extension-only): the "of N agents". The hub
   * counts the same agents (`scope_from_rows` over its core listing), so Builder Home's card says the same N.
   */
  listed: number;
  /** Each environment with a serving deployment, Production first, with its serving agents. */
  envs: { key: string; label: string; agents: string[]; tier?: EnvTierRole | null; order?: number }[];
  /** Distinct discovered (`unlisted`) agents in scope not already listed in catalog. */
  discovered?: number;
}

/**
 * Active deployments, the one owner: Home's card and the Deployments pick's first card both
 * call it on the scope's rows, so the figure, its "of N agents" and the environment footer agree everywhere. It follows
 * the hub's rule (`fleet_metrics.py` `scope_from_rows`, behind Builder Home's `active_deployments`): only an agent's own
 * deployments count, never an extension's row, and an extension-only agent is in neither the figure nor its N (the
 * Deployments pick marks it unavailable, so it counts in no card).
 */
export function activeDeploymentsOf(rows: readonly AgentRow[]): ActiveDeployments {
  const core = listedAgentRows(rows).filter((r) => r.extension === undefined);
  const serving = core.filter(isServingRow);
  const byEnv = new Map<string, { rep: AgentRow; agents: Set<string> }>();
  for (const r of serving) {
    const key = envKeyOf(r.env!);
    const entry = byEnv.get(key);
    if (!entry) {
      byEnv.set(key, { rep: r, agents: new Set([r.agent]) });
    } else {
      entry.agents.add(r.agent);
      if (compareEnvServing(r, entry.rep) < 0) entry.rep = r;
    }
  }
  const discovered = discoveredAgentCountOf(rows);
  return {
    agents: [...new Set(serving.map((r) => r.agent))].sort(),
    listed: new Set(core.map((r) => r.agent)).size,
    ...(discovered > 0 ? { discovered } : {}),
    envs: [...byEnv.entries()]
      .sort(([, a], [, b]) => compareEnvServing(a.rep, b.rep))
      .map(([key, { rep, agents }]) => ({
        key,
        label: envLabelOf(key),
        agents: [...agents].sort(),
        ...('tier' in rep ? { tier: rep.tier } : {}),
        ...(typeof rep.order === 'number' ? { order: rep.order } : {}),
      })),
  };
}

/** Where Active deployments drills: the Deployments table narrowed to every environment it counts (exactly its agents). */
const activeEnvQuery = (
  envs: readonly { key: string; agents: number; tier?: EnvTierRole | null; order?: number }[],
): Record<string, string> => ({
  env: envs
    .filter((e) => e.agents > 0)
    .sort(byServingRank)
    .map((e) => envLabelOf(e.key))
    .join(','),
  status: '',
});

/** `activeEnvQuery` over the rows' Active deployments (Home's card, the Deployments pick). */
export const activeDeploymentsQuery = (active: Pick<ActiveDeployments, 'envs'>): Record<string, string> =>
  activeEnvQuery(
    active.envs.map((e) => ({
      key: e.key,
      agents: e.agents.length,
      ...('tier' in e ? { tier: e.tier } : {}),
      ...(typeof e.order === 'number' ? { order: e.order } : {}),
    })),
  );

/**
 * The Active deployments footer (`ACC_KM_F_ENVS`), one owner for both Homes' cards: each environment with a serving
 * agent, Production first (`compareEnvServing`), at most three, its serving agents as the figure.
 */
export function activeEnvFooterRows(
  envs: readonly { key: string; agents: number; tier?: EnvTierRole | null; order?: number }[],
): StatusDetail[] {
  const shown = envs.filter((e) => e.agents > 0).sort(byServingRank);
  const max = Math.max(0, ...shown.map((e) => e.agents));
  return shown.slice(0, 3).map((e) => ({ label: envLabelOf(e.key), value: compactNumber(e.agents), share: max ? e.agents / max : 0 }));
}

/** The Active deployments card, one builder for Home and the Deployments pick. */
export function activeDeploymentsStatus(id: string, active: ActiveDeployments): Status {
  const discovered = active.discovered ?? 0;
  return {
    id,
    title: ACC_KM_ACTIVE,
    value: compactNumber(active.agents.length),
    detail: active.envs.length > 0 ? accKmInEnvs(active.envs.length) : undefined,
    details: [{ label: ACC_KM_H_SERVING, value: compactNumber(active.agents.length) }],
    ...(discovered > 0 ? { hover: { bullets: [{ text: accKmDiscoveredNote(discovered) }] } } : {}),
    footer: {
      label: ACC_KM_F_ENVS,
      rows: activeEnvFooterRows(
        active.envs.map((e) => ({
          key: e.key,
          agents: e.agents.length,
          ...('tier' in e ? { tier: e.tier } : {}),
          ...(typeof e.order === 'number' ? { order: e.order } : {}),
        })),
      ),
      empty: ACC_KM_F_NO_DEPLOYMENTS,
    },
  };
}

/**
 * Whether the hub can read a trace series for the row: a deployed agent of a core target with Cloud Trace series.
 * It names what traces rather than what doesn't: an extension's row (its agents, runs, fleets, eval-results-only
 * agents, and a catalog record of its target in the core-first list, which has no `extension` field) has none, since the
 * series route asks the catalog, which doesn't list it; asking anyway is a 502 per row and a command started for nothing.
 * It doesn't say whether the row serves: a caller keeps its own filter for that.
 */
export const hasTraceSource = (r: AgentRow): boolean => targetSupports(r.target, 'trace_series') && r.extension === undefined;

/** One trace-series read: an agent in one environment. */
export interface KpiTarget {
  agent: string;
  env: string;
}

/**
 * The deployed rows to read, Production first then by name, each agent and environment once, at most `cap`: those with a
 * trace source (`hasTraceSource`). `total` counts every serving row, so the cards say how many of them the reads cover.
 */
export function kpiTargetsOf(rows: readonly AgentRow[], cap = FLEET_KPI_READ_CAP): { targets: KpiTarget[]; total: number } {
  const seen = new Set<string>();
  const serving = rows.filter(isServingRow);
  const all = serving
    .filter(hasTraceSource)
    .filter((r) => {
      const k = `${r.agent}\u0000${r.env!}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .sort((a, b) => envServingRankOf(a) - envServingRankOf(b) || a.agent.localeCompare(b.agent) || a.env!.localeCompare(b.env!))
    .map((r) => ({ agent: r.agent, env: r.env! }));
  return { targets: all.slice(0, cap), total: new Set(serving.map((r) => `${r.agent}\u0000${r.env}`)).size };
}

/** A GAP field from a row's `details`: the first of `labels` the row carries. */
export function rowDetail(r: AgentRow, labels: readonly string[]): string | undefined {
  for (const label of labels) {
    const hit = r.details?.find((d) => d.label.trim().toLowerCase() === label.toLowerCase());
    if (hit) return hit.value;
  }
  return undefined;
}

/** Rows grouped by agent, in first-seen order. */
function rowsByAgent(rows: readonly AgentRow[]): Map<string, AgentRow[]> {
  const out = new Map<string, AgentRow[]>();
  for (const r of rows) {
    const list = out.get(r.agent);
    if (list) list.push(r);
    else out.set(r.agent, [r]);
  }
  return out;
}

// ── Trace series ────────────────────────────────────────────────────────────────────────────────────────────────

type KpiWindow = { since: string; until: string; bucket: string; align?: 'since' };

/**
 * Both windows, ending on the next whole hour (so every read in the current hour shares one cache key AND includes
 * traffic from `[hourStart, now]`). `both` spans the two: the one read per target (a Cloud Trace list costs 25 of the
 * project's 300 read units a minute), in daily buckets that start at `since`, so `splitKpiSeries` cuts it
 * exactly at `current.since`.
 */
export function kpiWindows(now: Date = new Date()): { current: KpiWindow; prior: KpiWindow; both: KpiWindow } {
  const hour = 3600_000;
  const day = 86400_000;
  const until = Math.ceil(now.getTime() / hour) * hour;
  const since = until - KPI_DAYS * day;
  const iso = (t: number) => new Date(t).toISOString();
  return {
    current: { since: iso(since), until: iso(until), bucket: '1d' },
    prior: { since: iso(since - KPI_DAYS * day), until: iso(since), bucket: '1d' },
    both: { since: iso(since - KPI_DAYS * day), until: iso(until), bucket: '1d', align: 'since' as const },
  };
}

/**
 * One 14-day series (`bucket: '1d'`, `align: 'since'`: 14 whole days from `current.since` back) as this week's and the
 * week before's, 7 buckets each with the CLI's own percentiles, so the trend compares equal spans and the sparklines
 * have no partial first day. A read that stopped early (`complete: false`) undercounts its earliest days, so its prior
 * week is `null` (never a 0), and its current week too when it counted no turns.
 */
export function splitKpiSeries(doc: TraceSeriesDoc | null | undefined, w: ReturnType<typeof kpiWindows>): { now: TraceSeriesDoc | null; prior: TraceSeriesDoc | null } {
  if (!doc) return { now: null, prior: null };
  const cut = Date.parse(w.current.since);
  const { totals, ...rest } = doc;
  const nowBuckets = doc.buckets.filter((b) => Date.parse(b.start) >= cut);
  const priorBuckets = doc.buckets.filter((b) => Date.parse(b.start) < cut);
  const nowActive = nowBuckets.some((b) => b.turns > 0);
  const priorActive = priorBuckets.some((b) => b.turns > 0);
  const equalHalves =
    priorBuckets.length > 0 &&
    priorBuckets.length === nowBuckets.length &&
    priorBuckets.length + nowBuckets.length === doc.buckets.length;
  // Prefer per-half hub totals (`current_p95_ms` / `previous_p95_ms`) on equal-half 14-day reads;
  // otherwise keep window `totals` only when every active turn sits inside that single half.
  const nowTotals =
    totals === undefined
      ? undefined
      : equalHalves && totals.current_p95_ms !== undefined
        ? { p95_ms: totals.current_p95_ms }
        : !priorActive
          ? { p95_ms: totals.p95_ms }
          : undefined;
  const priorTotals =
    totals === undefined
      ? undefined
      : equalHalves && totals.previous_p95_ms !== undefined
        ? { p95_ms: totals.previous_p95_ms }
        : !nowActive
          ? { p95_ms: totals.p95_ms }
          : undefined;
  const now: TraceSeriesDoc = {
    ...rest,
    since: w.current.since,
    until: w.current.until,
    buckets: nowBuckets,
    ...(nowTotals !== undefined ? { totals: nowTotals } : {}),
  };
  const prior: TraceSeriesDoc = {
    ...rest,
    since: w.prior.since,
    until: w.prior.until,
    buckets: priorBuckets,
    ...(priorTotals !== undefined ? { totals: priorTotals } : {}),
  };
  if (doc.complete) return { now, prior };
  return { now: nowActive ? now : null, prior: null };
}

/** The trace series Home already read for an agent (`useKpiSeries`), as this week's and the week before's; none while unread. */
export function cachedKpiSeries(queryClient: QueryClient, agent: string): { now: TraceSeriesDoc | null; prior: TraceSeriesDoc | null } | null {
  let first: { now: TraceSeriesDoc | null; prior: TraceSeriesDoc | null } | null = null;
  for (const [key, data] of queryClient.getQueriesData<TraceSeriesDoc>({ queryKey: ['acc', 'kpi-series', agent] })) {
    if (!data || key[4] !== 'both') continue;
    const split = splitKpiSeries(data, kpiWindows(new Date(String(key[5]))));
    first ??= split;
    // An agent in several environments: the first with a latency reading speaks for it.
    if (split.now?.buckets.some((b) => b.p95_ms !== null)) return split;
  }
  return first;
}

/** One target's two reads; `null` when the read failed or answered nothing. */
export interface KpiSeries {
  target: KpiTarget;
  now: TraceSeriesDoc | null;
  prior: TraceSeriesDoc | null;
}

interface SeriesCostMeta {
  source?: string;
  snapshot?: string;
  assumptions?: string;
  fallback?: boolean;
}

export interface SeriesTotals {
  turns: number;
  errors: number;
  /** Null when the source counts no tokens (`tokens: false`): no data, never 0. */
  input: number | null;
  output: number | null;
  /** Hub-rolled-up window p95 (`trace-series/v1` `totals.p95_ms`), else exact single-bucket `p95_ms`, or null. */
  p95: number | null;
  /** Sum of `cost_usd` across buckets when at least one bucket carries a finite numeric cost; null otherwise. */
  costUsd: number | null;
  pricedTurns: number;
  unpricedTurns: number;
  costMeta?: SeriesCostMeta;
  /** Trace source that produced this series (`bigquery`, `cloud_trace`, `local`, `gcs`, ...), when uniform. */
  source?: string;
}

function mergeCostMeta(list: readonly (SeriesCostMeta | undefined)[]): SeriesCostMeta | undefined {
  const metas = list.filter((m): m is SeriesCostMeta => !!m);
  if (!metas.length) return undefined;
  const sources = [...new Set(metas.map((m) => m.source).filter((s): s is string => Boolean(s)))];
  const snapshots = metas.map((m) => m.snapshot).filter((s): s is string => Boolean(s)).sort();
  const assumptions = metas.map((m) => m.assumptions).find((s): s is string => Boolean(s));
  const hasFallback = metas.some((m) => m.fallback !== undefined);
  const fallback = hasFallback ? metas.some((m) => m.fallback === true) : undefined;
  const source = sources.length === 1 ? sources[0] : sources.length > 1 ? 'mixed' : undefined;
  const snapshot = snapshots.length ? snapshots[snapshots.length - 1] : undefined;
  if (!source && !snapshot && !assumptions && fallback === undefined) return undefined;
  return {
    ...(source ? { source } : {}),
    ...(snapshot ? { snapshot } : {}),
    ...(assumptions ? { assumptions } : {}),
    ...(fallback !== undefined ? { fallback } : {}),
  };
}

function finiteMs(v: number | null | undefined): number | null {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v * 10) / 10 : null;
}

export function seriesTotals(doc: TraceSeriesDoc | null | undefined): SeriesTotals | null {
  if (!doc) return null;
  let turns = 0;
  let errors = 0;
  let input = 0;
  let output = 0;
  let costSum = 0;
  let hasCost = false;
  for (const b of doc.buckets) {
    turns += b.turns;
    errors += b.errors;
    input += b.input_tokens ?? 0;
    output += b.output_tokens ?? 0;
    if (typeof b.cost_usd === 'number' && Number.isFinite(b.cost_usd)) {
      hasCost = true;
      costSum += b.cost_usd;
    }
  }
  const costMeta: SeriesCostMeta | undefined = doc.cost
    ? {
        ...(doc.cost.source ? { source: doc.cost.source } : {}),
        ...(doc.cost.snapshot ? { snapshot: doc.cost.snapshot } : {}),
        ...(doc.cost.assumptions ? { assumptions: doc.cost.assumptions } : {}),
        ...(doc.cost.fallback !== undefined ? { fallback: doc.cost.fallback } : {}),
      }
    : undefined;
  const hasMeta = costMeta && Object.keys(costMeta).length > 0;
  const timedBuckets = doc.buckets.filter((b) => b.turns > 0);
  // Read hub-computed `totals.p95_ms` when present, else exact `p95_ms` only when a single active bucket covers the window.
  const p95 =
    doc.totals !== undefined
      ? finiteMs(doc.totals.p95_ms)
      : timedBuckets.length === 1
        ? finiteMs(timedBuckets[0].p95_ms)
        : null;
  return {
    turns,
    errors,
    input: doc.tokens ? input : null,
    output: doc.tokens ? output : null,
    p95,
    costUsd: hasCost ? costSum : null,
    pricedTurns: doc.cost?.priced_turns ?? 0,
    unpricedTurns: doc.cost?.unpriced_turns ?? 0,
    ...(hasMeta ? { costMeta } : {}),
    ...(doc.source ? { source: doc.source } : {}),
  };
}

/** Several targets' totals added up; tokens and cost stay null only when no source counted them. */
export function sumTotals(list: readonly (SeriesTotals | null)[]): SeriesTotals | null {
  const got = list.filter((t): t is SeriesTotals => t !== null);
  if (!got.length) return null;
  const counted = got.filter((t) => t.input !== null);
  const costed = got.filter((t) => t.costUsd !== null);
  const costMeta = mergeCostMeta((costed.length ? costed : got).map((t) => t.costMeta));
  const withTurns = got.filter((t) => t.turns > 0);
  const sourcePool = withTurns.length ? withTurns : got;
  const distinctSources = [...new Set(sourcePool.map((t) => t.source).filter((s): s is string => Boolean(s)))];
  const source = distinctSources.length === 1 ? distinctSources[0] : undefined;
  // Multi-target percentile rollups belong to the hub (`fleet-metrics/v1`); keep p95 only for one active target.
  const p95 = withTurns.length === 1 ? withTurns[0].p95 : null;
  return {
    turns: got.reduce((n, t) => n + t.turns, 0),
    errors: got.reduce((n, t) => n + t.errors, 0),
    input: counted.length ? counted.reduce((n, t) => n + (t.input ?? 0), 0) : null,
    output: counted.length ? counted.reduce((n, t) => n + (t.output ?? 0), 0) : null,
    p95,
    costUsd: costed.length ? costed.reduce((n, t) => n + (t.costUsd ?? 0), 0) : null,
    pricedTurns: got.reduce((n, t) => n + t.pricedTurns, 0),
    unpricedTurns: got.reduce((n, t) => n + t.unpricedTurns, 0),
    ...(costMeta ? { costMeta } : {}),
    ...(source ? { source } : {}),
  };
}

export const kpiSeriesKey = (t: KpiTarget, until: string) => ['acc', 'kpi-series', t.agent, t.env, 'both', until] as const;

/**
 * Both windows' trace series for each target, from one `HubClient.getTraceSeries` read of the two weeks; undefined
 * until every read settled; a failed read is `null` (its card says what it lacks, never a 0).
 */
/**
 * The trace series of `targets`, as each read answers: `series` holds the targets whose read has settled, in
 * target order, and `pending` counts the reads still out. Undefined only while every read is still out, so a page
 * draws its figures from the first answer on instead of after the slowest of up to 48 reads.
 */
export function useKpiSeries(targets: readonly KpiTarget[]): { series: KpiSeries[] | undefined; pending: number } {
  const hub = useHubClient();
  const [windows] = useState(() => kpiWindows());
  const reads = useQueries({
    queries: targets.map((t) => ({
      queryKey: kpiSeriesKey(t, windows.both.until),
      queryFn: ({ signal }: { signal: AbortSignal }) => hub.getTraceSeries(t.agent, { env: t.env, ...windows.both }, signal),
      staleTime: staleFor('detail'),
      retry: false,
      refetchOnWindowFocus: false,
    })),
  });
  const pending = reads.filter((r) => r.isPending).length;
  // Which reads have settled and when: the memo rebuilds as each one answers, not on every render.
  const stamp = reads.map((r) => (r.isPending ? '-' : `${r.dataUpdatedAt}:${r.errorUpdatedAt}`)).join(',');
  const series = useMemo(
    () =>
      targets.length > 0 && pending === targets.length
        ? undefined
        : targets.flatMap((target, i) => (reads[i]?.isPending ? [] : [{ target, ...splitKpiSeries(reads[i]?.data, windows) }])),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- stamp stands for useQueries reads (new array each render).
    [targets, stamp],
  );
  return { series, pending };
}

// ── Formatting and trends ───────────────────────────────────────────────────────────────────────────────────────

// A non-zero rate under 0.05% reads "<0.1%", never "0.0%" beside a true "0%".
const pct = (ratio: number) => (ratio > 0 && ratio < 0.0005 ? '<0.1%' : `${(ratio * 100).toFixed(ratio > 0 && ratio < 0.1 ? 1 : 0)}%`);
const ms = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(1)} s` : `${Math.round(v)} ms`);
/** An error rate as every Key metric writes it ("0.6%", "12%"): a table showing the same figure uses it too. */
export const formatKpiRate = pct;
/** A p95 as every Key metric writes it ("1.9 s", "350 ms"). */
export const formatKpiMs = ms;
const usd = (v: number) => formatReadoutValue(v, 'usd');

/**
 * A change against the prior 7 days. `pts`: a ratio's difference in points; `pct`: the relative change. `badWhen`:
 * which way is bad news (the error rate and latency rising); unset for usage, whose arrow stays muted (Color rule 3).
 */
export function kpiChange(
  now: number,
  prior: number | null | undefined,
  unit: 'pts' | 'pct',
  badWhen?: 'up' | 'down',
  basis: string = ACC_KM_VS_PRIOR,
): StatusChange | undefined {
  if (prior === null || prior === undefined) return undefined;
  if (unit === 'pct' && prior === 0) return undefined;
  const d = unit === 'pts' ? (now - prior) * 100 : (now / prior - 1) * 100;
  const direction = Math.abs(d) < 0.05 ? 'none' : d > 0 ? 'up' : 'down';
  const amount = direction === 'none' ? ACC_KM_NO_CHANGE : unit === 'pts' ? accKmPts(Math.abs(d).toFixed(1)) : accKmPct(Math.abs(d).toFixed(1));
  const tone = !badWhen || direction === 'none' ? 'neutral' : direction === badWhen ? 'bad' : 'good';
  return { direction, tone, amount, basis, label: accKmChange(direction, amount, basis) };
}

const rows = (...r: (StatusDetail | false | null | undefined)[]) => r.filter((x): x is StatusDetail => !!x);

/** Up to three breakdown rows, largest first, each with its share of the largest for the bar behind it. */
export function breakdownRows(
  items: readonly { label: string; value: number; agent?: string }[],
  format: (v: number) => string,
  limit = 3,
): StatusDetail[] {
  const top = [...items].filter((i) => i.value > 0).sort((a, b) => b.value - a.value || a.label.localeCompare(b.label)).slice(0, limit);
  const max = top[0]?.value ?? 0;
  // A row that names one agent carries its id, so the card links it to the agent's Overview.
  return top.map((i) => ({ label: i.label, value: format(i.value), share: max ? i.value / max : 0, ...(i.agent ? { agent: i.agent } : {}) }));
}

// ── Readings both catalogs share ────────────────────────────────────────────────────────────────────────────────

export interface KpiDailyBucket {
  start: string;
  turns: number;
  errors: number;
  tokens: number | null;
  p95: number | null;
  costUsd: number | null;
}

function dailyBuckets(series: readonly KpiSeries[]): KpiDailyBucket[] {
  const maxLen = Math.max(0, ...series.map((s) => s.now?.buckets.length ?? 0));
  if (maxLen < 2) return [];
  const out: KpiDailyBucket[] = [];
  for (let i = 0; i < maxLen; i++) {
    let start = '';
    let turns = 0;
    let errors = 0;
    let tokenSum = 0;
    let hasTokens = false;
    let costSum = 0;
    let hasCost = false;
    let activeDayCount = 0;
    let singleDayExactP95: number | null = null;
    for (const s of series) {
      const doc = s.now;
      if (!doc || !doc.buckets.length) continue;
      const offset = maxLen - doc.buckets.length;
      const idx = i - offset;
      if (idx < 0) continue;
      const b = doc.buckets[idx];
      if (!start && b.start) start = b.start;
      turns += b.turns;
      errors += b.errors;
      if (doc.tokens && (b.input_tokens !== null || b.output_tokens !== null)) {
        hasTokens = true;
        tokenSum += (b.input_tokens ?? 0) + (b.output_tokens ?? 0);
      }
      if (typeof b.cost_usd === 'number' && Number.isFinite(b.cost_usd)) {
        hasCost = true;
        costSum += b.cost_usd;
      }
      if (b.turns > 0) {
        activeDayCount += 1;
        singleDayExactP95 = activeDayCount === 1 ? finiteMs(b.p95_ms) : null;
      }
    }
    out.push({ start, turns, errors, tokens: hasTokens ? tokenSum : null, p95: singleDayExactP95, costUsd: hasCost ? costSum : null });
  }
  return out;
}

/** Totals for each target's two windows, all of them added up, plus aligned daily buckets for sparklines. */
export function kpiTotals(series: readonly KpiSeries[]) {
  const per = series.map((s) => ({ target: s.target, now: seriesTotals(s.now), prior: seriesTotals(s.prior) }));
  // A target read this week with no prior week (an unfinished read) makes the fleet's prior unknown: the trend never compares unequal sets.
  const prior = per.some((p) => p.now !== null && p.prior === null) ? null : sumTotals(per.map((p) => p.prior));
  return { per, now: sumTotals(per.map((p) => p.now)), prior, daily: dailyBuckets(series) };
}

export type KpiTotals = ReturnType<typeof kpiTotals>;

/**
 * Each agent's figure this window, the one owner: its targets' totals added up first
 * (`sumTotals`), so counts sum and a rate or p95 weighs each environment by its turns. Home's footers and detail rows, the
 * agents table's Latency and the Monitoring pick's rows all read it. An agent no read answered has no entry.
 */
export function agentKpiTotals(totals: KpiTotals | undefined): Map<string, SeriesTotals> {
  const per = new Map<string, (SeriesTotals | null)[]>();
  for (const p of totals?.per ?? []) per.set(p.target.agent, [...(per.get(p.target.agent) ?? []), p.now]);
  const out = new Map<string, SeriesTotals>();
  for (const [agent, list] of per) {
    const sum = sumTotals(list);
    if (sum) out.set(agent, sum);
  }
  return out;
}

/** The card a series metric shows while its reads are out, or when there is nothing to read. */
export const waiting = (id: string, title: string, detail: string): Status => ({ id, title, value: DASH, detail });

export interface SeriesStatusInput {
  id: (key: KeyMetricKey) => string;
  totals?: KpiTotals;
  /** No serving deployment to read: the dash says Not deployed. */
  nothingDeployed: boolean;
  /** Hub latency rollup is still loading (for example multi-env `/fleet/metrics`); keeps a pending state instead of "No latency". */
  latencyPending?: boolean;
  /** Extra hover rows (how many deployments a Home read). */
  extra?: StatusDetail[];
  /** Footers (the Homes'); one agent's cards carry none. */
  footers?: { tokens?: StatusFooter; requests?: StatusFooter; errors?: StatusFooter; latency?: StatusFooter };
}

export const loadingLine = '\u00a0';

/** Tokens, Requests, Error rate and p95 latency from trace series: one builder for a Home and for one agent. */
export function seriesStatuses({ id, totals, nothingDeployed, latencyPending = false, extra = [], footers = {} }: SeriesStatusInput): Record<'tokens' | 'requests' | 'errors' | 'latency', Status> {
  const none = nothingDeployed ? ACC_KM_NOT_DEPLOYED : undefined;
  if (!totals || none) {
    const detail = none ?? loadingLine;
    return {
      tokens: waiting(id('tokens'), ACC_KM_TOKENS, detail),
      requests: waiting(id('requests'), ACC_KM_REQUESTS, detail),
      errors: waiting(id('errors'), ACC_KM_ERRORS, detail),
      latency: waiting(id('latency'), ACC_KM_LATENCY, detail),
    };
  }
  const { now, prior, daily } = totals;
  const turns = now?.turns ?? 0;
  const tokens = now && now.input !== null ? now.input + (now.output ?? 0) : null;
  const priorTokens = prior && prior.input !== null ? prior.input + (prior.output ?? 0) : null;
  const rate = turns ? (now?.errors ?? 0) / turns : null;
  const priorRate = prior?.turns ? prior.errors / prior.turns : null;
  const endMs = (() => {
    const lastStart = daily[daily.length - 1]?.start;
    const parsed = lastStart ? Date.parse(lastStart) : NaN;
    return Number.isFinite(parsed) ? parsed : Date.now();
  })();
  const sparkLabel = accSpark(ACC_SPARK_7D);
  const tokensChange = tokens !== null ? kpiChange(tokens, priorTokens, 'pct') : undefined;
  const requestsChange = turns ? kpiChange(turns, prior?.turns, 'pct') : undefined;
  const errorsChange = rate !== null ? kpiChange(rate, priorRate, 'pts', 'up') : undefined;
  const latencyChange = now?.p95 !== null && now?.p95 !== undefined ? kpiChange(now.p95, prior?.p95, 'pct', 'up') : undefined;
  const tokensSeries = statusBucketSeries(
    daily.flatMap((d) => (d.tokens !== null ? [{ start: d.start, value: d.tokens }] : [])),
    sparkLabel,
    compactNumber,
    endMs,
  );
  const requestsSeries = statusBucketSeries(
    daily.map((d) => ({ start: d.start, value: d.turns })),
    sparkLabel,
    compactNumber,
    endMs,
  );
  const errorsSeries = statusBucketSeries(
    daily.flatMap((d) => (d.turns > 0 ? [{ start: d.start, value: d.errors / d.turns }] : [])),
    sparkLabel,
    pct,
    endMs,
  );
  const latencySeries = statusBucketSeries(
    daily.flatMap((d) => (d.p95 !== null ? [{ start: d.start, value: d.p95 }] : [])),
    sparkLabel,
    ms,
    endMs,
  );
  return {
    tokens:
      tokens === null
        ? { ...waiting(id('tokens'), ACC_KM_TOKENS, now ? ACC_KM_NO_TOKENS : ACC_KM_NO_TRAFFIC), details: extra.length ? extra : undefined, footer: footers.tokens }
        : {
            id: id('tokens'),
            title: ACC_KM_TOKENS,
            value: compactNumber(tokens),
            change: tokensChange,
            ...(tokensSeries ? { series: tokensSeries } : {}),
            details: rows(
              { label: ACC_KM_H_INPUT, value: compactNumber(now?.input ?? 0) },
              { label: ACC_KM_H_OUTPUT, value: compactNumber(now?.output ?? 0) },
              priorTokens !== null && { label: ACC_KM_H_PRIOR, value: compactNumber(priorTokens) },
              ...extra,
            ),
            footer: footers.tokens,
          },
    requests: turns
      ? {
          id: id('requests'),
          title: ACC_KM_REQUESTS,
          value: compactNumber(turns),
          change: requestsChange,
          ...(requestsSeries ? { series: requestsSeries } : {}),
          details: rows(
            { label: ACC_KM_H_PER_DAY, value: compactNumber(Math.round(turns / KPI_DAYS)) },
            prior && { label: ACC_KM_H_PRIOR, value: compactNumber(prior.turns) },
            ...extra,
          ),
          footer: footers.requests,
        }
      : { ...waiting(id('requests'), ACC_KM_REQUESTS, ACC_KM_NO_TRAFFIC), footer: footers.requests },
    errors:
      rate !== null
        ? {
            id: id('errors'),
            title: ACC_KM_ERRORS,
            value: pct(rate),
            change: errorsChange,
            ...(errorsSeries ? { series: errorsSeries } : {}),
            details: rows({ label: ACC_KM_H_LAST, value: pct(rate) }, priorRate !== null && { label: ACC_KM_H_PRIOR, value: pct(priorRate) }, ...extra),
            footer: footers.errors,
          }
        : { ...waiting(id('errors'), ACC_KM_ERRORS, ACC_KM_NO_TRAFFIC), footer: footers.errors },
    latency:
      now?.p95 !== null && now?.p95 !== undefined
        ? {
            id: id('latency'),
            title: ACC_KM_LATENCY,
            value: ms(now.p95),
            change: latencyChange,
            ...(latencySeries ? { series: latencySeries } : {}),
            details: rows({ label: ACC_KM_H_LAST, value: ms(now.p95) }, prior?.p95 != null && { label: ACC_KM_H_PRIOR, value: ms(prior.p95) }, ...extra),
            footer: footers.latency,
          }
        : {
            ...waiting(id('latency'), ACC_KM_LATENCY, turns ? (latencyPending ? loadingLine : ACC_KM_NO_LATENCY) : ACC_KM_NO_TRAFFIC),
            footer: footers.latency,
          },
  };
}

/**
 * One agent's spend from its rows' `details` (until the hub serves it): the first row that carries one. Never a sum:
 * an agent's environment and local rows share one figure (the scale slice copies `details` across them).
 */
export function spendOf(agentRows: readonly AgentRow[]): number | null {
  for (const r of agentRows) {
    const v = parseMoney(rowDetail(r, KPI_DETAIL_LABEL.spend));
    if (v !== null) return v;
  }
  return null;
}

/**
 * `rows` with each extension agent's running spend (`spend_to_date`, a `latest` USD metric of `metrics/v1`) as its
 * `Estimated spend` detail, when the row carries no spend of its own: the Manager's Cost and budgets, Teams Spend and
 * over-budget alerts read spend through `spendOf`, and an extension that sends its spend as a metric no longer sends it
 * as a detail. Rows are returned as they came when nothing is added.
 */
export function withMetricSpend(rows: readonly AgentRow[], doc: MetricsDoc | null | undefined): readonly AgentRow[] {
  const toDate = doc?.metrics.find((m) => m.id === 'spend_to_date' && m.unit === 'usd' && m.aggregate === 'latest');
  if (!doc || !toDate) return rows;
  const byAgent = new Map<string, { env: string | null; value: number }[]>();
  for (const m of doc.rows) {
    const value = m.values[toDate.id];
    if (m.fleet === null || typeof value !== 'number') continue;
    const key = `${m.extension}\u0000${m.fleet}\u0000${m.agent}`;
    byAgent.set(key, [...(byAgent.get(key) ?? []), { env: m.env, value }]);
  }
  if (!byAgent.size) return rows;
  let changed = false;
  const out = rows.map((r) => {
    if (!r.extension || !r.fleet || rowDetail(r, KPI_DETAIL_LABEL.spend) !== undefined) return r;
    // A metric row lands on a row of its environment, or on any row when it names none (`metricsModel`'s `lands`).
    const hit = byAgent.get(`${r.extension}\u0000${r.fleet}\u0000${r.agent}`)?.find((m) => m.env === null || !r.env || m.env === r.env);
    if (!hit) return r;
    changed = true;
    return { ...r, details: [...(r.details ?? []), { label: KPI_DETAIL_LABEL.spend[1], value: `$${hit.value.toFixed(2)}` }] };
  });
  return changed ? out : rows;
}

/** `withMetricSpend` over the hub's current metrics, for a page that reads rows through `spendOf`. */
export function useRowsWithMetricSpend(rows: readonly AgentRow[], enabled = true): readonly AgentRow[] {
  const metrics = useHubMetrics(undefined, enabled);
  return useMemo(() => withMetricSpend(rows, metrics), [rows, metrics]);
}

/** A details-sourced spend is month-to-date ("Spend this month"); with none, the dash shows a gap. */
export const spendStatus = (id: string, spend: number | null, footer?: StatusFooter, pending = false): Status =>
  spend === null ? { ...waiting(id, ACC_KM_SPEND, pending ? loadingLine : ACC_KM_GAP_SPEND), footer } : { id, title: ACC_KM_SPEND_MONTH, value: usd(spend), footer };

/** 7-day estimated spend card built from `trace-series/v1` `cost_usd` buckets, honestly labeled with basis and coverage. */
export function seriesSpendStatus({
  id,
  totals,
  extra = [],
  footer,
}: {
  id: string;
  totals: KpiTotals;
  extra?: StatusDetail[];
  footer?: StatusFooter;
}): Status {
  const { now, prior, daily } = totals;
  const costUsd = now?.costUsd;
  if (!now || costUsd === null || costUsd === undefined) {
    return { ...waiting(id, ACC_KM_SPEND, ACC_KM_GAP_SPEND), ...(footer ? { footer } : {}) };
  }
  const priorCost = prior?.costUsd;
  // Omit relative % when prior spend is sub-cent (< $0.01) to prevent misleading multi-thousand-% spikes.
  const change =
    priorCost !== null && priorCost !== undefined && priorCost >= 0.01
      ? kpiChange(costUsd, priorCost, 'pct')
      : undefined;
  const endMs = (() => {
    const lastStart = daily[daily.length - 1]?.start;
    const parsed = lastStart ? Date.parse(lastStart) : NaN;
    return Number.isFinite(parsed) ? parsed : Date.now();
  })();
  const sparkLabel = accSpark(ACC_SPARK_7D);
  const series = statusBucketSeries(
    daily.flatMap((d) => (d.costUsd !== null ? [{ start: d.start, value: d.costUsd }] : [])),
    sparkLabel,
    usd,
    endMs,
  );
  const meta = now.costMeta;
  const reported = meta?.source === 'reported';
  const priced = now.pricedTurns;
  const totalTurns = priced + now.unpricedTurns;
  const isLocal = now.source === 'local';
  const inlineParts = isLocal
    ? []
    : [
        reported ? ACC_KM_SPEND_INLINE_REPORTED : ACC_KM_SPEND_INLINE_LIST,
        meta?.fallback ? ACC_KM_SPEND_INLINE_FALLBACK : '',
        now.unpricedTurns > 0 ? accKmPricedTurnsShort(priced, totalTurns) : '',
      ].filter(Boolean);
  const hover = isLocal
    ? provenanceHoverOf({
        window: formatReadoutWindow('7d'),
        basis: accMrBasisLine(reported ? ACC_KM_SPEND_BASIS_REPORTED : ACC_KM_SPEND_BASIS_LIST, ACC_BM_LOCAL_SESSIONS),
        coverage: now.unpricedTurns > 0 ? accKmPricedTurns(priced, totalTurns) : undefined,
      })
    : undefined;
  return {
    id,
    title: reported ? ACC_KM_SPEND : ACC_KM_SPEND_ESTIMATED,
    value: usd(costUsd),
    ...(change ? { change } : {}),
    ...(series ? { series } : {}),
    ...(inlineParts.length > 0 ? { detail: inlineParts.join(', ') } : {}),
    ...(hover ? { hover } : {}),
    details: rows(
      { label: ACC_KM_H_BASIS, value: reported ? ACC_KM_SPEND_BASIS_REPORTED : ACC_KM_SPEND_BASIS_LIST },
      meta?.snapshot ? { label: ACC_KM_H_SNAPSHOT, value: meta.snapshot } : undefined,
      meta?.fallback && { label: ACC_KM_H_PRICE_CACHE, value: ACC_KM_SPEND_FALLBACK },
      now.unpricedTurns > 0 && { label: ACC_KM_H_COVERAGE, value: accKmPricedTurns(priced, totalTurns) },
      priorCost !== null && priorCost !== undefined && { label: ACC_KM_H_PRIOR, value: usd(priorCost) },
      ...extra,
    ),
    ...(footer ? { footer } : {}),
  };
}

interface TraceAgentSpend {
  spendUsd: number;
  pricedTurns: number;
  unpricedTurns: number;
  snapshot?: string;
  fallback?: boolean;
  source?: string;
}

/** Per-agent 7d trace-series spend summed across each agent's traced environments; agents with no priced buckets are omitted. */
export function traceSpendByAgentOf(series: readonly KpiSeries[] | undefined): ReadonlyMap<string, TraceAgentSpend> {
  const out = new Map<string, TraceAgentSpend>();
  if (!series?.length) return out;
  const byAgent = new Map<string, SeriesTotals[]>();
  for (const s of series) {
    const t = seriesTotals(s.now);
    if (!t || t.costUsd === null) continue;
    const list = byAgent.get(s.target.agent);
    if (list) list.push(t);
    else byAgent.set(s.target.agent, [t]);
  }
  for (const [agent, totals] of byAgent) {
    const sum = sumTotals(totals);
    if (!sum || sum.costUsd === null) continue;
    out.set(agent, {
      spendUsd: sum.costUsd,
      pricedTurns: sum.pricedTurns,
      unpricedTurns: sum.unpricedTurns,
      ...(sum.costMeta?.snapshot ? { snapshot: sum.costMeta.snapshot } : {}),
      ...(sum.costMeta?.fallback !== undefined ? { fallback: sum.costMeta.fallback } : {}),
      ...(sum.costMeta?.source ? { source: sum.costMeta.source } : {}),
    });
  }
  return out;
}

/** One agent's open security incidents from its rows' `details` (until the hub serves them): the first row's count. */
export function incidentsOf(agentRows: readonly AgentRow[]): number | null {
  for (const r of agentRows) {
    const v = rowDetail(r, KPI_DETAIL_LABEL.incidents);
    const n = v === undefined ? NaN : Number(v.trim());
    if (Number.isFinite(n) && n >= 0) return n;
  }
  return null;
}

/**
 * Security incidents: the total of the agents that carry a count, with the agents that have the most in the footer; a
 * dash with the gap when no security source is configured (a live hub with no ready security producer).
 */
export function incidentsStatus(
  id: string,
  byAgent?: ReadonlyMap<string, number>,
  configured = false,
  hover?: StatusHover,
): Status {
  if (!configured && !byAgent?.size) return waiting(id, ACC_KM_INCIDENTS, ACC_KM_GAP_INCIDENTS);
  const total = [...(byAgent?.values() ?? [])].reduce((a, b) => a + b, 0);
  return {
    id,
    title: ACC_KM_INCIDENTS,
    value: String(total),
    ...(hover ? { hover } : {}),
    footer: {
      label: ACC_KM_F_INCIDENTS,
      rows: breakdownRows([...(byAgent ?? [])].map(([a, value]) => ({ label: a, value, agent: a })), String),
      empty: ACC_KM_F_NO_INCIDENTS,
    },
  };
}

/** Each agent's newest finished run (Harbor runs left out, as the Eval runs page does). */
function latestRunsOf(evals: EvalRunSummaryDoc | null | undefined): { agent: string; passed: number; total: number }[] {
  return (evals?.agents ?? []).flatMap((doc) => {
    const agent = typeof doc.agent === 'string' ? doc.agent : '';
    const run = parseRuns(doc.runs ?? []).find((r) => r.state === 'COMPLETED' && r.counts.total > 0);
    return agent && run ? [{ agent, passed: run.counts.passed, total: run.counts.total }] : [];
  });
}

// ── The Homes' catalog ──────────────────────────────────────────────────────────────────────────────────────────

export interface FleetKpiInput {
  /** `listAgents` rows (every row the viewer sees). */
  rows: readonly AgentRow[];
  /** The trace-series reads that have answered; undefined while every one is out. */
  series?: readonly KpiSeries[];
  /** How many trace-series reads are still out: the series cards show the answered ones and say how many remain. */
  seriesPending?: number;
  /** How many serving rows there are; the reads cover `series.length` of them. */
  servingRows: number;
  /** `summarizeEvalRuns` over the Home's agents; undefined while out, null when the read failed. */
  evals?: EvalRunSummaryDoc | null;
  /** How many agents the eval read asked about (at most `EVAL_SUMMARY_CAP`); unset, every agent. */
  evalAgents?: number;
  /** The extensions' merged metrics (`metrics/v1`): their spend and tokens card replaces the one the rows or series can't back. */
  metrics?: MetricsDoc | null;
  /** Extensions whose metrics hook failed: their spend and tokens say so, never a dash or a guess. */
  metricsUnread?: readonly HubUnread[];
  /** The first metrics read is out: spend waits instead of saying the gap. */
  metricsPending?: boolean;
  /** The rows are still being read: every card waits, since no rows would read as nothing deployed. */
  rowsPending?: boolean;
  /** Hub `fleet-metrics/v1` document, when read: backs fleet Key metrics rollups and breakdowns without client fan-out. */
  fleetMetrics?: FleetMetricsDoc | null;
  /** True while `/api/v1/fleet/metrics` is still in flight; holds only fleet-metrics-backed cards in waiting state. */
  fleetMetricsPending?: boolean;
  /** Hub `signals/v1` document backing Security incidents when a `security_incidents` source is ready. */
  signals?: SignalsDoc | null;
  /** True while `/api/v1/signals` is still in flight. */
  signalsPending?: boolean;
  /** Hub `source-status/v1` document (`feeds` declares which sources feed `security_incidents`). */
  sourcesStatus?: SourceStatusDoc | null;
  /** True while `/api/v1/sources` is still in flight. */
  sourcesPending?: boolean;
  /** True when `/api/v1/sources` failed so known security-incident sources (`scc`, `agent_anomaly_detection`) can fall back to `signals/v1`. */
  sourcesErrored?: boolean;
  /** The status ids' prefix (`acc-home-kpi`). */
  prefix?: string;
}

/** Where each metric opens, under the gear's "Metric opens its page". */
const KPI_ROUTES: Partial<Record<KeyMetricKey, string>> = {
  tokens: ROUTES.DEV_TOOLS_ADK_MONITORING,
  spend: ROUTES.DEV_TOOLS_ADK_MONITORING,
  requests: ROUTES.DEV_TOOLS_ADK_MONITORING,
  errors: ROUTES.DEV_TOOLS_ADK_MONITORING,
  latency: ROUTES.DEV_TOOLS_ADK_MONITORING,
  active: ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS,
  'pass-rate': ROUTES.DEV_TOOLS_ADK_EVAL_RUNS,
  revision: ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS,
};

/** The Home's keys, in the order its dialog lists them. */
export const FLEET_KPI_KEYS = ['tokens', 'spend', 'active', 'incidents', 'requests', 'errors', 'latency', 'pass-rate'] as const satisfies readonly KeyMetricKey[];

/** One row per source under a merged total ("Substrate $12.80"), each extension's fleets added up. */
const metricSources = (m: MetricEntry): StatusDetail[] => {
  const byLabel = new Map<string, number>();
  for (const src of m.sources) if (src.total !== null) byLabel.set(src.label, (byLabel.get(src.label) ?? 0) + src.total);
  return [...byLabel].map(([label, v]) => ({ label, value: formatMetricValue(v, m.unit) }));
};

const sourceInScope = (rows: readonly AgentRow[]) => {
  const fleets = new Set(rows.flatMap((r) => (r.extension && r.fleet ? [`${r.extension}\u0000${r.fleet}`] : [])));
  const core = rows.some((r) => !r.extension);
  return (s: { extension: string; fleet: string | null }) => (s.fleet === null ? core : fleets.has(`${s.extension}\u0000${s.fleet}`));
};

/**
 * The metrics of the sources `rows` hold: a source with a fleet stays when a row of its extension and fleet is there, one
 * without a fleet (an extension that bills core agents) when a core row is. Fleet health's team scope uses it, so a team
 * without an extension never shows that extension's numbers next to its own deployments.
 */
export function metricsInScope(doc: MetricsDoc | null, rows: readonly AgentRow[]): MetricsDoc | null {
  if (!doc) return null;
  const narrowed = narrowMetrics(doc, sourceInScope(rows));
  return narrowed.metrics.length ? narrowed : null;
}

/**
 * Each agent's value of the metric `metricId` over the doc's window, its rows (one per environment or source) added up,
 * for the agents `inScope` holds: the breakdown under a window metric's card.
 */
function metricByAgent(doc: MetricsDoc, metricId: string, inScope: ReadonlyMap<string, unknown>): Map<string, number> {
  const out = new Map<string, number>();
  for (const r of doc.rows) {
    const v = r.values[metricId];
    if (typeof v === 'number' && inScope.has(r.agent)) out.set(r.agent, (out.get(r.agent) ?? 0) + v);
  }
  return out;
}

/** Every metric a Home can show, with their footers and bars, in the dialog's order. */
export function fleetKpiCatalog({ rows: all, series, seriesPending = 0, servingRows, evals, evalAgents, metrics, metricsUnread = [], metricsPending = false, rowsPending = false, fleetMetrics, fleetMetricsPending = false, signals, signalsPending = false, sourcesStatus, sourcesPending = false, sourcesErrored = false, prefix = 'acc-home-kpi' }: FleetKpiInput): KeyMetricsEntry[] {
  const id = (k: KeyMetricKey) => `${prefix}-${k}`;
  const listed = listedAgentRows(all);
  const byAgentRows = rowsByAgent(listed);
  const agents = [...byAgentRows.keys()];
  const serving = listed.filter(isServingRow);
  const totals = series ? kpiTotals(series) : undefined;

  // Model and spend per agent: prefer schema `row.model`, falling back to legacy `details` lines.
  const modelOf = new Map<string, string>();
  for (const r of listed) {
    const m = r.model?.trim() || rowDetail(r, KPI_DETAIL_LABEL.model);
    if (m && !modelOf.has(r.agent)) modelOf.set(r.agent, m);
  }
  // One figure per agent from its environments' totals added up first (`sumTotals`): counts sum, while an error rate and
  // a p95 weigh each environment by its turns. Adding each environment's rate or p95 overstated them (1.1 s in three
  // environments read 3.4 s).
  const perAgentTotals = agentKpiTotals(totals);
  const byAgent = (pick: (t: SeriesTotals) => number | null) => {
    const out = new Map<string, number>();
    for (const [agent, sum] of perAgentTotals) {
      const v = pick(sum);
      if (v !== null) out.set(agent, v);
    }
    return out;
  };
  const tokensBy = byAgent((t) => (t.input === null ? null : t.input + (t.output ?? 0)));
  const spendBy = new Map<string, number>();
  const incidentsBy = new Map<string, number>();
  for (const [agent, agentRows] of byAgentRows) {
    const v = spendOf(agentRows);
    if (v !== null) spendBy.set(agent, v);
    const n = incidentsOf(agentRows);
    if (n !== null) incidentsBy.set(agent, n);
  }
  const byModel = (values: Map<string, number>) => {
    const out = new Map<string, number>();
    for (const [agent, v] of values) {
      const m = modelOf.get(agent);
      if (m) out.set(m, (out.get(m) ?? 0) + v);
    }
    return [...out].map(([label, value]) => ({ label, value }));
  };
  const modelsFooter = (label: string, values: Map<string, number>, format: (v: number) => string): StatusFooter => ({
    label,
    rows: breakdownRows(byModel(values), format),
    empty: modelOf.size ? ACC_KM_F_NO_TRAFFIC : ACC_KM_GAP_MODELS,
  });
  const agentFooter = (label: string, pick: (t: SeriesTotals) => number | null, format: (v: number) => string): StatusFooter => ({
    label,
    rows: breakdownRows(
      [...byAgent(pick)].map(([a, value]) => ({ label: a, value, agent: a })),
      format,
    ),
    empty: ACC_KM_F_NO_TRAFFIC,
  });
  // Every row behind each card, from the card's own read and window: its detail page lists
  // them all, so they add up to the figure and the footer's top three lead them.
  const ranked = (items: KeyMetricsBreakdownRow[]) => items.sort((a, b) => b.amount - a.amount || a.label.localeCompare(b.label));
  const perAgent = (values: ReadonlyMap<string, number>, format: (v: number) => string): KeyMetricsBreakdownRow[] =>
    ranked([...values].map(([agent, amount]) => ({ label: agent, agent, value: format(amount), amount, ...(modelOf.has(agent) ? { model: modelOf.get(agent) } : {}) })));
  const coverage = series ? { read: series.length, of: servingRows } : undefined;
  const seriesBreakdown = (pick: (t: SeriesTotals) => number | null, format: (v: number) => string): KeyMetricsBreakdown => ({
    by: 'agent',
    rows: perAgent(byAgent(pick), format),
    ...(coverage ? { coverage } : {}),
  });
  // Tokens by model: every model the serving fleet runs where the hub can trace it, with how many of its agents the capped
  // read reached. A model none of whose agents was read shows no figure, never a zero.
  const traceable = new Map<string, Set<string>>();
  for (const r of serving) {
    const m = modelOf.get(r.agent);
    if (!m || !hasTraceSource(r)) continue;
    const set = traceable.get(m) ?? new Set<string>();
    set.add(r.agent);
    traceable.set(m, set);
  }
  const tokensRead = new Map<string, { amount: number; agents: number }>();
  for (const [agent, amount] of tokensBy) {
    const m = modelOf.get(agent);
    if (!m) continue;
    const t = tokensRead.get(m) ?? { amount: 0, agents: 0 };
    tokensRead.set(m, { amount: t.amount + amount, agents: t.agents + 1 });
  }
  const tokensByModel = ranked(
    [...new Set([...traceable.keys(), ...tokensRead.keys()])].map((m) => {
      const t = tokensRead.get(m);
      return { label: m, value: t ? compactNumber(t.amount) : DASH, amount: t?.amount ?? 0, agents: Math.max(traceable.get(m)?.size ?? 0, t?.agents ?? 0), read: t?.agents ?? 0 };
    }),
  );
  const breakdowns: Partial<Record<KeyMetricKey, KeyMetricsBreakdown>> = {
    tokens: { by: 'model', rows: tokensByModel, ...(coverage ? { coverage } : {}) },
    spend: { by: 'agent', rows: perAgent(spendBy, usd) },
    requests: seriesBreakdown((t) => t.turns, compactNumber),
    errors: seriesBreakdown((t) => (t.turns ? t.errors / t.turns : null), pct),
    latency: seriesBreakdown((t) => t.p95, ms),
  };

  const read = series ? [{ label: ACC_KM_H_READ, value: accKmRead(series.length, servingRows) }] : [];
  const drawn = seriesStatuses({
    id,
    totals,
    nothingDeployed: servingRows === 0,
    extra: read,
    footers: {
      tokens: modelsFooter(ACC_KM_F_MODELS_TOKENS, tokensBy, compactNumber),
      requests: agentFooter(ACC_KM_F_REQUESTS, (t) => t.turns, compactNumber),
      errors: agentFooter(ACC_KM_F_ERRORS, (t) => (t.turns ? t.errors / t.turns : null), pct),
      latency: agentFooter(ACC_KM_F_LATENCY, (t) => t.p95, ms),
    },
  });
  // Reads still out: each series card shows what has answered and says how many remain, never a blank wait.
  const reading = (st: Status): Status => (series && seriesPending > 0 && !rowsPending ? { ...st, detail: accKmReadingMore(seriesPending) } : st);
  const s = { tokens: reading(drawn.tokens), requests: reading(drawn.requests), errors: reading(drawn.errors), latency: reading(drawn.latency) };

  // Active deployments: agents with a healthy deployed row; the footer splits them by environment.
  const activeFacts = activeDeploymentsOf(all);
  const active = activeDeploymentsStatus(id('active'), activeFacts);

  // Eval pass rate: the mean of each agent's newest finished run.
  const runs = latestRunsOf(evals);
  const passRate: Status =
    evals === undefined
      ? waiting(id('pass-rate'), ACC_KM_PASS_RATE, loadingLine)
      : runs.length
        ? {
            id: id('pass-rate'),
            title: ACC_KM_PASS_RATE,
            value: pct(runs.reduce((n, r) => n + r.passed / r.total, 0) / runs.length),
            details: [{ label: ACC_KM_H_AGENTS_RUN, value: accKmRead(runs.length, evalAgents ?? agents.length) }],
            footer: {
              label: ACC_KM_F_PASS_RATE,
              rows: [...runs]
                .sort((a, b) => a.passed / a.total - b.passed / b.total || a.agent.localeCompare(b.agent))
                .slice(0, 3)
                .map((r) => ({ label: r.agent, value: pct(r.passed / r.total), share: r.passed / r.total, agent: r.agent })),
              empty: ACC_KM_F_NO_RUNS,
            },
          }
        : waiting(id('pass-rate'), ACC_KM_PASS_RATE, ACC_KM_NO_RUNS);

  const signalIncidents = signalsPending
    ? null
    : securityIncidentsFromSignals(signals, sourcesStatus, new Set(agents), sourcesErrored);
  const effectiveIncidentsBy = signalIncidents?.configured ? signalIncidents.byAgent : incidentsBy;
  const incidentsCard: Status = signalIncidents?.configured
    ? incidentsStatus(
        id('incidents'),
        signalIncidents.byAgent,
        true,
        provenanceHoverOf({
          counts: signalIncidents.topTitles.length > 0 ? signalIncidents.topTitles.join(', ') : undefined,
          basis: signalIncidents.readySources.join(', '),
        }),
      )
    : incidentsBy.size > 0
      ? incidentsStatus(id('incidents'), incidentsBy)
      : signalsPending || sourcesPending
        ? waiting(id('incidents'), ACC_KM_INCIDENTS, loadingLine)
        : incidentsStatus(id('incidents'), undefined);

  const spendTotal = spendBy.size ? [...spendBy.values()].reduce((a, b) => a + b, 0) : null;
  const seriesSpend =
    spendTotal === null && !metricsPending && totals?.now?.costUsd !== null && totals?.now?.costUsd !== undefined
      ? seriesSpendStatus({
          id: id('spend'),
          totals,
          extra: read,
          footer: agentFooter(ACC_KM_F_SPEND_AGENTS, (t) => t.costUsd, usd),
        })
      : null;
  const byKey: Record<(typeof FLEET_KPI_KEYS)[number], Status> = {
    tokens: s.tokens,
    spend:
      seriesSpend ??
      spendStatus(id('spend'), spendTotal, spendTotal === null ? undefined : modelsFooter(ACC_KM_F_MODELS_SPEND, spendBy, usd), metricsPending),
    active,
    incidents: incidentsCard,
    requests: s.requests,
    errors: s.errors,
    latency: s.latency,
    'pass-rate': passRate,
  };
  // When `fleet-metrics/v1` is still loading, hold only the metrics it owns so row/eval/signal cards stay live.
  if (fleetMetricsPending) {
    for (const key of ['tokens', 'spend', 'requests', 'errors', 'latency'] as const) {
      byKey[key] = waiting(byKey[key].id, byKey[key].title, loadingLine);
      delete breakdowns[key];
    }
  } else if (fleetMetrics && fleetMetrics.metrics.length > 0) {
    const hubEntries = new Map(fleetMetricsCatalog({ doc: fleetMetrics, prefix }).map((e) => [e.key, e]));
    const hubMetricsById = new Map(fleetMetrics.metrics.map((m) => [m.id, m]));
    const hubReadings = agentReadingsOf(fleetMetrics);
    const hubAgentValues = (metricId: string, localMetric: boolean): Map<string, number> => {
      const out = new Map<string, number>();
      for (const row of fleetMetrics.agents) {
        if (!byAgentRows.has(row.agent)) continue;
        if (!localMetric && (row.target === 'local' || row.env === 'local')) continue;
        if (out.has(row.agent)) continue;
        const r = hubReadings.get(row.agent, metricId);
        if (!r) continue;
        if (!localMetric && (r.basis.source === 'local' || r.env === 'local')) continue;
        out.set(row.agent, r.value);
      }
      return out;
    };

    const eligibleFleetAgents = (localMetric: boolean) =>
      fleetMetrics.agents.filter((row) => byAgentRows.has(row.agent) && (localMetric || (row.target !== 'local' && row.env !== 'local')));
    const allFleetAgentsInScope = (localMetric: boolean) =>
      fleetMetrics.agents
        .filter((row) => localMetric || (row.target !== 'local' && row.env !== 'local'))
        .every((row) => byAgentRows.has(row.agent));

    /** Distinct measured agents per model from in-scope `fleetMetrics.agents` rows. */
    const distinctAgentsByModel = (
      metricId: 'tokens' | 'spend',
      localMetric: boolean,
    ): Map<string, Set<string>> => {
      const out = new Map<string, Set<string>>();
      const add = (label: string, agent: string) => {
        const set = out.get(label) ?? new Set<string>();
        set.add(agent);
        out.set(label, set);
      };
      for (const entry of eligibleFleetAgents(localMetric)) {
        const val = entry.values[metricId]?.value;
        if (typeof val !== 'number' || !Number.isFinite(val) || val <= 0) continue;
        const primary = entry.values[metricId]?.by_model;
        const agentByModel = primary?.length ? primary : metricId === 'tokens' ? entry.values.spend?.by_model : undefined;
        if (agentByModel?.length) {
          for (const row of agentByModel) {
            const hasWeight =
              (typeof row.value === 'number' && Number.isFinite(row.value) && row.value > 0) ||
              (typeof row.share === 'number' && Number.isFinite(row.share) && row.share > 0);
            if (!hasWeight) continue;
            add(row.label || row.key, entry.agent);
          }
        } else {
          const m = modelOf.get(entry.agent);
          if (m) add(m, entry.agent);
        }
      }
      return out;
    };

    /** Model totals and distinct agent counts from `fleet-metrics/v1` `by_model` (metric-level when unscoped, else summed across in-scope agents). */
    const hubSpendByModel = (metric: FleetMetric): Map<string, { amount: number; agents: number }> => {
      const localMetric = metric.basis.source === 'local';
      const agentsByModel = distinctAgentsByModel('spend', localMetric);
      const amounts = new Map<string, number>();
      const eligible = eligibleFleetAgents(localMetric);
      const agentsWithByModel = new Set<string>();
      for (const entry of eligible) {
        if (entry.values.spend?.by_model?.some((row) => typeof row.value === 'number' && Number.isFinite(row.value) && row.value > 0)) {
          agentsWithByModel.add(entry.agent);
        }
      }
      if (allFleetAgentsInScope(localMetric) && metric.by_model?.length) {
        for (const row of metric.by_model) {
          if (typeof row.value === 'number' && Number.isFinite(row.value) && row.value > 0) {
            const label = row.label || row.key;
            amounts.set(label, (amounts.get(label) ?? 0) + row.value);
          }
        }
      }
      if (amounts.size === 0) {
        for (const entry of eligible) {
          const agentByModel = entry.values.spend?.by_model;
          if (agentByModel?.length) {
            for (const row of agentByModel) {
              if (typeof row.value === 'number' && Number.isFinite(row.value) && row.value > 0) {
                const label = row.label || row.key;
                amounts.set(label, (amounts.get(label) ?? 0) + row.value);
              }
            }
          } else {
            const v = entry.values.spend?.value;
            const m = modelOf.get(entry.agent);
            if (m && typeof v === 'number' && Number.isFinite(v) && v > 0) {
              amounts.set(m, (amounts.get(m) ?? 0) + v);
            }
          }
        }
      } else {
        let attributedSum = [...amounts.values()].reduce((sum, v) => sum + v, 0);
        const metricTotal = typeof metric.value === 'number' && Number.isFinite(metric.value) ? metric.value : null;
        for (const entry of eligible) {
          if (agentsWithByModel.has(entry.agent)) continue;
          const v = entry.values.spend?.value;
          const m = modelOf.get(entry.agent);
          if (!m || typeof v !== 'number' || !Number.isFinite(v) || v <= 0) continue;
          if (metricTotal !== null && attributedSum + v > metricTotal + 1e-4) continue;
          amounts.set(m, (amounts.get(m) ?? 0) + v);
          attributedSum += v;
        }
      }
      const byModel = new Map<string, { amount: number; agents: number }>();
      for (const [label, amount] of amounts) {
        byModel.set(label, { amount, agents: agentsByModel.get(label)?.size ?? 0 });
      }
      return byModel;
    };

    const hubTokensByModelMap = (
      metric: FleetMetric,
    ): { byModel: Map<string, { amount: number; agents: number }>; estimatedBySpendShare: boolean } => {
      const localMetric = metric.basis.source === 'local';
      const agentsByModel = distinctAgentsByModel('tokens', localMetric);
      const byModel = new Map<string, { amount: number; agents: number }>();
      let estimatedBySpendShare = false;
      if (allFleetAgentsInScope(localMetric) && metric.by_model?.length) {
        const amounts = new Map<string, number>();
        for (const row of metric.by_model) {
          if (typeof row.value === 'number' && Number.isFinite(row.value) && row.value > 0) {
            const label = row.label || row.key;
            amounts.set(label, (amounts.get(label) ?? 0) + row.value);
          }
        }
        if (amounts.size > 0) {
          for (const [label, amount] of amounts) {
            byModel.set(label, { amount, agents: agentsByModel.get(label)?.size ?? 0 });
          }
          return { byModel, estimatedBySpendShare: false };
        }
      }
      const seenPerAgent = new Set<string>();
      for (const entry of eligibleFleetAgents(localMetric)) {
        const tok = entry.values.tokens?.value;
        if (typeof tok !== 'number' || !Number.isFinite(tok) || tok <= 0) continue;
        const tokenByModel = entry.values.tokens?.by_model;
        const spendByModel = entry.values.spend?.by_model;
        const agentByModel = tokenByModel?.length ? tokenByModel : spendByModel;
        if (agentByModel?.length) {
          // Splitting tokens across multiple models by spend share is an approximation when models differ in price.
          if (!tokenByModel?.length && agentByModel.length > 1) estimatedBySpendShare = true;
          const totalShare = agentByModel.reduce(
            (sum, r) => sum + (typeof r.share === 'number' && r.share > 0 ? r.share : typeof r.value === 'number' && r.value > 0 ? r.value : 0),
            0,
          );
          for (const row of agentByModel) {
            const weight =
              typeof row.share === 'number' && row.share > 0
                ? row.share
                : typeof row.value === 'number' && row.value > 0 && totalShare > 0
                  ? row.value / totalShare
                  : 0;
            if (weight <= 0) continue;
            const label = row.label || row.key;
            const prev = byModel.get(label) ?? { amount: 0, agents: 0 };
            const agentKey = `${label}\0${entry.agent}`;
            const isNew = !seenPerAgent.has(agentKey);
            seenPerAgent.add(agentKey);
            byModel.set(label, { amount: prev.amount + tok * weight, agents: prev.agents + (isNew ? 1 : 0) });
          }
        } else {
          const m = modelOf.get(entry.agent);
          if (!m) continue;
          const prev = byModel.get(m) ?? { amount: 0, agents: 0 };
          const agentKey = `${m}\0${entry.agent}`;
          const isNew = !seenPerAgent.has(agentKey);
          seenPerAgent.add(agentKey);
          byModel.set(m, { amount: prev.amount + tok, agents: prev.agents + (isNew ? 1 : 0) });
        }
      }
      return { byModel, estimatedBySpendShare };
    };

    const hubTokensEntry = hubEntries.get('tokens');
    const hubTokensMetric = hubMetricsById.get('tokens');
    if (hubTokensEntry && hubTokensMetric) {
      const hubTokensByAgent = hubAgentValues('tokens', hubTokensMetric.basis.source === 'local');
      const { byModel: tokenModels, estimatedBySpendShare } = hubTokensByModelMap(hubTokensMetric);
      const formatTokenInt = (n: number) => compactNumber(Math.round(n));
      const tokenModelItems = [...tokenModels.entries()].map(([label, { amount }]) => ({ label, value: amount }));
      const tokenFooterRows = breakdownRows(tokenModelItems, formatTokenInt);
      const tokenFooterLabel = estimatedBySpendShare ? ACC_KM_F_MODELS_TOKENS_ESTIMATED : ACC_KM_F_MODELS_TOKENS;
      byKey.tokens = {
        ...hubTokensEntry.status,
        title: ACC_KM_TOKENS,
        footer:
          tokenFooterRows.length > 0
            ? { label: tokenFooterLabel, empty: ACC_KM_F_NO_DATA, rows: tokenFooterRows }
            : hubTokensEntry.status.footer,
      };
      if (tokenModels.size > 0) {
        const hubModelRows = ranked(
          [...new Set([...traceable.keys(), ...tokenModels.keys()])].map((m) => {
            const t = tokenModels.get(m);
            return {
              label: m,
              value: t ? formatTokenInt(t.amount) : DASH,
              amount: t?.amount ?? 0,
              agents: Math.max(traceable.get(m)?.size ?? 0, t?.agents ?? 0),
              read: t?.agents ?? 0,
            };
          }),
        );
        breakdowns.tokens = {
          by: 'model',
          rows: hubModelRows,
          coverage: { read: hubTokensMetric.coverage.measured, of: hubTokensMetric.coverage.in_scope },
        };
      } else {
        breakdowns.tokens = {
          by: 'agent',
          rows: perAgent(hubTokensByAgent, formatTokenInt),
          coverage: { read: hubTokensMetric.coverage.measured, of: hubTokensMetric.coverage.in_scope },
        };
      }
    }

    const hubSpendEntry = hubEntries.get('spend');
    const hubSpendMetric = hubMetricsById.get('spend');
    if (hubSpendEntry && hubSpendMetric) {
      const hubSpendByAgent = hubAgentValues('spend', hubSpendMetric.basis.source === 'local');
      const spendModels = hubSpendByModel(hubSpendMetric);
      const spendModelItems = [...spendModels.entries()].map(([label, { amount }]) => ({ label, value: amount }));
      const spendFooterRows = breakdownRows(spendModelItems, usd);
      byKey.spend = {
        ...hubSpendEntry.status,
        title: hubSpendMetric.basis.kind === 'estimated' ? ACC_KM_SPEND_ESTIMATED : ACC_KM_SPEND,
        footer:
          spendFooterRows.length > 0
            ? { label: ACC_KM_F_MODELS_SPEND, empty: ACC_KM_F_NO_DATA, rows: spendFooterRows }
            : hubSpendEntry.status.footer,
      };
      breakdowns.spend =
        spendModels.size > 0
          ? {
              by: 'model',
              rows: ranked(
                [...spendModels.entries()].map(([m, s]) => ({
                  label: m,
                  value: usd(s.amount),
                  amount: s.amount,
                  agents: Math.max(traceable.get(m)?.size ?? 0, s.agents),
                  read: s.agents,
                })),
              ),
              coverage: { read: hubSpendMetric.coverage.measured, of: hubSpendMetric.coverage.in_scope },
            }
          : {
              by: 'agent',
              rows: perAgent(hubSpendByAgent, usd),
              coverage: { read: hubSpendMetric.coverage.measured, of: hubSpendMetric.coverage.in_scope },
            };
    }

    const hubRequestsEntry = hubEntries.get('requests');
    const rawRequestsMetric = hubMetricsById.get('requests');
    const hubRequestsMetric = localSubstituteFor(fleetMetrics, rawRequestsMetric) ?? rawRequestsMetric;
    if (hubRequestsEntry && hubRequestsMetric) {
      const hubReqByAgent = hubAgentValues(hubRequestsMetric.id, hubRequestsMetric.basis.source === 'local');
      byKey.requests = {
        ...hubRequestsEntry.status,
        title:
          rawRequestsMetric && hubRequestsMetric.id !== rawRequestsMetric.id
            ? hubRequestsEntry.status.title
            : ACC_KM_REQUESTS,
      };
      breakdowns.requests = {
        by: 'agent',
        rows: perAgent(hubReqByAgent, compactNumber),
        coverage: { read: hubRequestsMetric.coverage.measured, of: hubRequestsMetric.coverage.in_scope },
      };
    }

    const hubErrorsEntry = hubEntries.get('errors');
    const rawErrorsMetric = hubMetricsById.get('error_rate');
    const hubErrorsMetric = localSubstituteFor(fleetMetrics, rawErrorsMetric) ?? rawErrorsMetric;
    if (hubErrorsEntry && hubErrorsMetric) {
      const hubErrByAgent = hubAgentValues(hubErrorsMetric.id, hubErrorsMetric.basis.source === 'local');
      byKey.errors = { ...hubErrorsEntry.status, title: ACC_KM_ERRORS };
      breakdowns.errors = {
        by: 'agent',
        rows: perAgent(hubErrByAgent, pct),
        coverage: { read: hubErrorsMetric.coverage.measured, of: hubErrorsMetric.coverage.in_scope },
      };
    }

    const displayLatencyId = displayLatencyIdOf(fleetMetrics);
    const hubLatencyEntry = hubEntries.get('latency');
    const hubLatencyMetric = hubMetricsById.get(displayLatencyId);
    if (hubLatencyEntry && hubLatencyMetric) {
      const localMetric = hubLatencyMetric.basis.source === 'local';
      const latencyRows: KeyMetricsBreakdownRow[] = [];
      const seenLatencyAgents = new Set<string>();
      for (const row of fleetMetrics.agents) {
        if (!byAgentRows.has(row.agent)) continue;
        if (!localMetric && (row.target === 'local' || row.env === 'local')) continue;
        if (seenLatencyAgents.has(row.agent)) continue;
        seenLatencyAgents.add(row.agent);
        const r = agentLatencyForCard(hubReadings, row.agent, displayLatencyId);
        if (!r) continue;
        if (!localMetric && (r.basis.source === 'local' || r.env === 'local')) continue;
        latencyRows.push({
          label: row.agent,
          agent: row.agent,
          value: ms(r.value),
          amount: r.value,
          source: latencySourceLabelOf(r),
          ...(modelOf.has(row.agent) ? { model: modelOf.get(row.agent) } : {}),
        });
      }
      byKey.latency = hubLatencyEntry.status;
      breakdowns.latency = { by: 'agent', rows: ranked(latencyRows) };
    }
  }
  // The extensions' own spend and tokens for the window, each with every source's share. Spend takes the `spend` key (the
  // rows no longer carry it; the hint says the metrics route backs it). The `tokens` card stays as it builds it: the
  // extension's tokens are a card of their own (`ext-tokens`), whether or not a trace series arrives.
  const extra: KeyMetricsEntry[] = [];
  const unreadStatus = (status: Status): Status => ({
    ...status,
    value: ACC_METRIC_UNREAD,
    detail: accExtensionUnread([...new Set(metricsUnread.map((u) => u.label ?? u.source))]),
    details: metricsUnread.map((u) => ({ label: u.label ?? u.source, value: u.reason })),
  });
  if (metrics) {
    for (const m of keyMetricCards(metrics)) {
      const usdMetric = m.unit === 'usd';
      // The window's figure by model, from the metric's own rows: the same breakdown as Tokens beside it; the detail lists
      // each agent's figure, so it adds up to the card.
      const values = metricByAgent(metrics, m.id, byAgentRows);
      const format = usdMetric ? usd : compactNumber;
      const status: Status = {
        id: usdMetric ? id('spend') : `${prefix}-ext-tokens`,
        title: metricTitle(m, metrics.window),
        value: formatMetricValue(m.total ?? 0, m.unit),
        details: metricSources(m),
        footer: modelsFooter(usdMetric ? ACC_KM_F_MODELS_SPEND : ACC_KM_F_MODELS_TOKENS, values, format),
      };
      const breakdown: KeyMetricsBreakdown = { by: 'agent', rows: perAgent(values, format) };
      if (usdMetric) {
        byKey.spend = status;
        breakdowns.spend = breakdown;
      } else extra.push({ key: 'ext-tokens', status, route: KPI_ROUTES.tokens, breakdown });
    }
  }
  // A failed metrics hook is said, in place of what it would have sent.
  if (metricsUnread.length) {
    if (!metrics?.metrics.some((m) => m.unit === 'usd')) {
      byKey.spend = unreadStatus(byKey.spend);
      delete breakdowns.spend;
    }
    if (!extra.length) extra.push({ key: 'ext-tokens', status: unreadStatus({ id: `${prefix}-ext-tokens`, title: ACC_KM_TOKENS, value: DASH }), route: KPI_ROUTES.tokens });
  }
  if (rowsPending) return FLEET_KPI_KEYS.map((key) => ({ key, status: waiting(byKey[key].id, byKey[key].title, loadingLine), route: KPI_ROUTES[key] }));
  // The table each figure's exact rows land on: Active deployments opens Deployments on every
  // environment it counts; Security incidents opens Monitoring on exactly the agents with an open incident.
  const incidentAgents = [...effectiveIncidentsBy].filter(([, n]) => n > 0).map(([a]) => a).sort();
  const queries: Partial<Record<KeyMetricKey, Record<string, string>>> = {
    active: activeDeploymentsQuery(activeFacts),
    ...(incidentAgents.length ? { incidents: { [KPI_AGENT_PARAM]: incidentAgents.join(',') } } : {}),
  };
  return [
    ...FLEET_KPI_KEYS.map((key) => {
      const breakdown = breakdowns[key];
      const query = queries[key];
      return { key, status: byKey[key], route: KPI_ROUTES[key], ...(query ? { query } : {}), ...(breakdown ? { breakdown } : {}) };
    }),
    ...extra,
  ];
}

/**
 * The trace-series reads behind a scope's error rate, p95 latency and requests: every
 * serving target with a trace source, Production first, at most the scope's cap (`kpiReadCapOf`: the Builder's
 * agents 48, the Manager's org 24). Home's catalog and the Monitoring pick both call it, so they share one query per target.
 */
export function useFleetKpiSeries(rows: readonly AgentRow[], enabled = true): { targets: KpiTarget[]; total: number; series: KpiSeries[] | undefined; pending: number } {
  const { targets, total } = useMemo(
    () => (enabled ? kpiTargetsOf(rows, kpiReadCapOf(true)) : { targets: [] as KpiTarget[], total: 0 }),
    [rows, enabled],
  );
  const { series, pending } = useKpiSeries(targets);
  return { targets, total, series, pending };
}

/**
 * Default 4 Builder Home Key metrics cards (`fleet-metrics/v1`). Latency is turn latency (`turn_latency_p95`, a user
 * message to the agent's reply, as LLM observability tools define it); request latency (`latency_p95`, Cloud
 * Monitoring) and the other turn counts stay opt-in in the Edit picker.
 */
export const BUILDER_FLEET_KPI_DEFAULTS: readonly string[] = ['active', 'requests', 'errors', 'latency'];

/** Catalog order for Builder Home Key metrics backed by `fleet-metrics/v1`. */
const BUILDER_FLEET_KPI_ORDER: readonly string[] = [
  'active',
  'requests',
  'errors',
  'latency',
  'tokens',
  'spend',
  'spend_mtd',
  'eval_coverage',
  'turns',
  'turn_error_rate',
  'request_latency',
  'turn_latency',
];

const FLEET_METRIC_TO_KPI_KEY: Readonly<Record<string, string>> = {
  active_deployments: 'active',
  requests: 'requests',
  error_rate: 'errors',
  turn_latency_p95: 'latency',
  latency_p95: 'request_latency',
  tokens: 'tokens',
  spend: 'spend',
  spend_mtd: 'spend_mtd',
  eval_coverage: 'eval_coverage',
  turns: 'turns',
  turn_error_rate: 'turn_error_rate',
};

/** Maps a `fleet-metrics/v1` metric id to its Key metrics card key. */
const fleetMetricKeyOf = (metricId: string): string => FLEET_METRIC_TO_KPI_KEY[metricId] ?? metricId;

const BUILDER_FLEET_ROUTES: Readonly<Record<string, string>> = {
  active: ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS,
  requests: ROUTES.DEV_TOOLS_ADK_MONITORING,
  errors: ROUTES.DEV_TOOLS_ADK_MONITORING,
  latency: ROUTES.DEV_TOOLS_ADK_MONITORING,
  tokens: ROUTES.DEV_TOOLS_ADK_MONITORING,
  turns: ROUTES.DEV_TOOLS_ADK_MONITORING,
  turn_error_rate: ROUTES.DEV_TOOLS_ADK_MONITORING,
  request_latency: ROUTES.DEV_TOOLS_ADK_MONITORING,
  turn_latency: ROUTES.DEV_TOOLS_ADK_MONITORING,
  spend: ROUTES.DEV_TOOLS_ADK_HOME,
  spend_mtd: ROUTES.DEV_TOOLS_ADK_HOME,
  eval_coverage: ROUTES.DEV_TOOLS_ADK_EVAL_RUNS,
};

const BUILDER_FOOTER_META: Readonly<Record<string, { label: string; empty: string }>> = {
  active: { label: ACC_KM_F_ENVS, empty: ACC_KM_F_NO_DEPLOYMENTS },
  requests: { label: ACC_KM_F_REQUESTS, empty: ACC_KM_F_NO_TRAFFIC },
  errors: { label: ACC_KM_F_ERRORS, empty: ACC_KM_F_NO_TRAFFIC },
  latency: { label: ACC_KM_F_LATENCY, empty: ACC_KM_F_NO_TRAFFIC },
  tokens: { label: ACC_KM_F_TOKENS_AGENTS, empty: ACC_KM_F_NO_TRAFFIC },
  spend: { label: ACC_KM_F_SPEND_AGENTS, empty: ACC_KM_F_NO_DATA },
  spend_mtd: { label: ACC_KM_F_SPEND_MTD, empty: ACC_KM_F_NO_DATA },
  eval_coverage: { label: ACC_KM_F_EVAL_COVERAGE, empty: ACC_KM_F_NO_RUNS },
  turns: { label: ACC_KM_F_TURNS, empty: ACC_KM_F_NO_TRAFFIC },
  turn_error_rate: { label: ACC_KM_F_ERRORS, empty: ACC_KM_F_NO_TRAFFIC },
  request_latency: { label: ACC_KM_F_LATENCY, empty: ACC_KM_F_NO_TRAFFIC },
  turn_latency: { label: ACC_KM_F_LATENCY, empty: ACC_KM_F_NO_TRAFFIC },
};

export interface FleetMetricsSourceAction {
  entry: SourceStatusEntry;
  actionLabel: string;
  onOpen: () => void;
}

export interface FleetMetricsCatalogInput {
  doc: FleetMetricsDoc;
  prefix?: string;
  sourceSetupFor?: (sourceId: string) => FleetMetricsSourceAction | undefined;
  discoveredCount?: number;
}

/**
 * Active deployments' environments in a `fleet-metrics/v1` read: the metric's breakdown (`fleet_metrics.py`
 * `_active_deployments`, each environment's distinct serving agents), two spellings of one environment (`prd`, `prod`)
 * added up; a read without one counts the agents of its per-deployment rows (the hub sends one per serving deployment).
 */
export function activeEnvsOfFleetMetric(
  metric: FleetMetric,
  doc: FleetMetricsDoc,
): { key: string; agents: number; tier?: EnvTierRole | null; order?: number }[] {
  const agentsBy = new Map<string, Set<string>>();
  const metaBy = new Map<string, { env: string; tier?: EnvTierRole | null; order?: number }>();
  for (const row of doc.agents) {
    if (!row.env || row.target === 'local') continue;
    const key = envKeyOf(row.env);
    const set = agentsBy.get(key) ?? new Set<string>();
    set.add(row.agent);
    agentsBy.set(key, set);
    const candidate = {
      env: row.env,
      ...('tier' in row ? { tier: row.tier } : {}),
      ...(typeof row.order === 'number' ? { order: row.order } : {}),
    };
    const prev = metaBy.get(key);
    if (!prev || compareEnvServing(candidate, prev) < 0) metaBy.set(key, candidate);
  }
  const byKey = new Map<string, number>();
  const seenKeys = new Map<string, number>();
  for (const r of metric.breakdown ?? []) {
    const name = r.key || r.label;
    if (!name || typeof r.value !== 'number' || !Number.isFinite(r.value) || r.value <= 0) continue;
    const key = envKeyOf(name);
    byKey.set(key, (byKey.get(key) ?? 0) + r.value);
    seenKeys.set(key, (seenKeys.get(key) ?? 0) + 1);
  }
  // Two wire spellings of one environment (`prd`, `prod`): when `doc.agents` lists the serving deployments, never count an
  // agent deployed under both spellings twice.
  for (const [key, count] of seenKeys) {
    const distinct = agentsBy.get(key)?.size;
    if (count > 1 && distinct !== undefined && distinct > 0) {
      byKey.set(key, Math.min(byKey.get(key)!, distinct));
    }
  }
  if (!byKey.size && !metric.breakdown?.length) {
    for (const [key, set] of agentsBy) byKey.set(key, set.size);
  }
  return [...byKey].map(([key, agents]) => {
    const meta = metaBy.get(key);
    return {
      key,
      agents,
      ...(meta && 'tier' in meta ? { tier: meta.tier } : {}),
      ...(meta && typeof meta.order === 'number' ? { order: meta.order } : {}),
    };
  });
}

function emptyBuilderFooterOf(metric: FleetMetric, key: string, doc: FleetMetricsDoc, fallback: string): string {
  const active = doc.metrics.find((m) => m.id === 'active_deployments');
  if (
    (active && active.value === 0 && metric.value === null) ||
    (metric.id !== 'active_deployments' && metric.id !== 'eval_coverage' && metric.coverage.in_scope === 0)
  ) {
    return ACC_KM_F_NO_DEPLOYMENTS;
  }
  if ((key === 'errors' || key === 'turn_error_rate') && metric.value === 0 && metric.coverage.measured > 0) {
    return ACC_KM_F_NO_ERRORS;
  }
  if (metric.value === null && metric.coverage.measured === 0) {
    const turns = doc.metrics.find((m) => m.id === 'turns');
    const requests = doc.metrics.find((m) => m.id === 'requests');
    const hasTraffic = (typeof turns?.value === 'number' && turns.value > 0) || (typeof requests?.value === 'number' && requests.value > 0);
    if (hasTraffic && key === 'latency') return ACC_KM_NO_LATENCY;
    if (hasTraffic && key === 'tokens') return ACC_KM_NO_TOKENS;
  }
  return fallback;
}

function latencySourceLabelOf(reading: DisplayedLatencyReading): string {
  const label = reading.basis.label?.trim();
  if (label) return label;
  return reading.metricId === 'latency_p95' || reading.basis.source === 'cloud_monitoring'
    ? ACC_KM_REQUEST_LATENCY
    : ACC_KM_LATENCY;
}

/**
 * Per-agent latency for a card showing `cardMetricId`: prefer the agent's reading for `cardMetricId` so rows match
 * the headline metric apples-to-apples (e.g. `latency_p95` under `Request p95 latency`), and fall back to the agent's
 * own displayed latency only when it lacks `cardMetricId`.
 */
function agentLatencyForCard(
  readings: AgentReadings,
  agent: string,
  cardMetricId: 'turn_latency_p95' | 'latency_p95',
): DisplayedLatencyReading | null {
  const direct = readings.get(agent, cardMetricId);
  if (direct) return { ...direct, metricId: cardMetricId };
  return readings.getDisplayedLatency(agent);
}

function fleetMetricFooter(metric: FleetMetric, key: string, doc: FleetMetricsDoc, readings: AgentReadings): StatusFooter {
  const meta = BUILDER_FOOTER_META[key] ?? { label: metric.label, empty: ACC_KM_F_NO_DATA };
  const format = (v: number) => formatReadoutValue(v, metric.unit);
  if (key === 'active') {
    // The same rows as the Manager's card (`activeEnvFooterRows`). "Nothing deployed yet" only when nothing serves: a
    // read that counts serving agents but names no environment says so instead.
    const rows = activeEnvFooterRows(activeEnvsOfFleetMetric(metric, doc));
    const serving = typeof metric.value === 'number' && metric.value > 0;
    return { label: meta.label, empty: serving ? ACC_KM_GAP_ENVS : meta.empty, rows };
  }
  const empty = emptyBuilderFooterOf(metric, key, doc, meta.empty);
  if (metric.breakdown?.length) {
    const valid = metric.breakdown
      .filter((r): r is typeof r & { value: number } => typeof r.value === 'number' && Number.isFinite(r.value) && r.value > 0)
      .sort((a, b) => b.value - a.value || a.label.localeCompare(b.label))
      .slice(0, 3);
    const max = valid[0]?.value ?? 0;
    return {
      label: meta.label,
      empty,
      rows: valid.map((r) => ({
        label: r.label,
        value: format(r.value),
        share: r.share ?? (max ? r.value / max : 0),
        agent: r.key,
      })),
    };
  }
  if (!doc.agents.length) {
    return { label: meta.label, empty, rows: [] };
  }
  // One figure per agent, as every surface reads it (`agentReadingsOf`): never a client-side mean of percentiles.
  // Exclude local-only agents from deployed fleet KPI footers in mixed fleets (local rollups stay separate).
  const localMetric = metric.basis.source === 'local';
  const eligibleAgents = new Set(
    doc.agents
      .filter((row) => localMetric || (row.target !== 'local' && row.env !== 'local'))
      .map((row) => row.agent),
  );
  if (key === 'latency') {
    const cardMetricId = metric.id === 'latency_p95' ? 'latency_p95' : 'turn_latency_p95';
    const latencyItems = [...eligibleAgents].flatMap((agent) => {
      const reading = agentLatencyForCard(readings, agent, cardMetricId);
      if (!reading || reading.value <= 0) return [];
      if (!localMetric && (reading.basis.source === 'local' || reading.env === 'local')) return [];
      return [{ label: agent, value: reading.value, agent, metricId: reading.metricId }];
    });
    const top = latencyItems.sort((a, b) => b.value - a.value || a.label.localeCompare(b.label)).slice(0, 3);
    const max = top[0]?.value ?? 0;
    return {
      label: meta.label,
      empty,
      rows: top.map((item) => {
        const formatted = format(item.value);
        const value =
          item.metricId === metric.id
            ? formatted
            : item.metricId === 'latency_p95'
              ? accKmLatencyRequestValue(formatted)
              : accKmLatencyTurnValue(formatted);
        return { label: item.label, value, share: max ? item.value / max : 0, agent: item.agent };
      }),
    };
  }
  const items = [...eligibleAgents].flatMap((agent) => {
    const reading = readings.get(agent, metric.id);
    if (!reading) return [];
    if (!localMetric && (reading.basis.source === 'local' || reading.env === 'local')) return [];
    return [{ label: agent, value: reading.value, agent }];
  });
  return {
    label: meta.label,
    empty,
    rows: breakdownRows(items, format),
  };
}

/**
 * In a local-only workspace (0 active deployments), resolve the local-session turn metric that substitutes for
 * unmeasured `requests` / `error_rate` (shared by `fleetMetricsCatalog` and `fleetKpiCatalog` breakdowns).
 */
function localSubstituteFor(doc: FleetMetricsDoc, rawMetric: FleetMetric | undefined): FleetMetric | undefined {
  if (!rawMetric || rawMetric.value !== null) return undefined;
  const activeMetric = doc.metrics.find((m) => m.id === 'active_deployments');
  if (activeMetric?.value !== 0) return undefined;
  const subId = rawMetric.id === 'requests' ? 'turns' : rawMetric.id === 'error_rate' ? 'turn_error_rate' : null;
  if (!subId) return undefined;
  return doc.metrics.find(
    (m) => m.id === subId && m.basis.source === 'local' && m.value !== null && Number.isFinite(m.value),
  );
}

/**
 * Builds calm `StatusCard` entries for Builder Home directly from `fleet-metrics/v1` (`useFleetMetrics`),
 * keeping hub rollups, sparklines, breakdown footers, and hover-only `basis` / `coverage` / `caveats`.
 */
export function fleetMetricsCatalog({
  doc,
  prefix = 'acc-home-kpis',
  sourceSetupFor,
  discoveredCount = 0,
}: FleetMetricsCatalogInput): KeyMetricsEntry[] {
  const sparkLabel = accSpark(formatReadoutWindow(doc.range));
  const vsBasis = formatReadoutVsPrior(doc.range);
  const docEndMs = Date.parse(doc.end);
  const fallbackEndMs = Number.isFinite(docEndMs) ? docEndMs : Date.now();
  const readings = agentReadingsOf(doc);
  const displayLatencyId = displayLatencyIdOf(doc);
  // Dedupe: when local turns / turn_error_rate stand in for the default Requests / Error rate slots,
  // drop their duplicate raw metric entries so the Edit dialog never lists "Turns" twice.
  const substitutedMetricIds = new Set<string>();
  for (const raw of doc.metrics) {
    const sub = localSubstituteFor(doc, raw);
    if (sub) substitutedMetricIds.add(sub.id);
  }

  const entries = doc.metrics
    .filter((rawMetric) => !substitutedMetricIds.has(rawMetric.id))
    .map((rawMetric, index): { order: number; index: number; entry: KeyMetricsEntry } => {
    const key =
      rawMetric.id === displayLatencyId
        ? 'latency'
        : rawMetric.id === 'turn_latency_p95'
          ? 'turn_latency'
          : rawMetric.id === 'latency_p95'
            ? 'request_latency'
            : fleetMetricKeyOf(rawMetric.id);
    const localSubstitute = localSubstituteFor(doc, rawMetric);
    const metric: FleetMetric = localSubstitute
      ? {
          ...localSubstitute,
          // Keep "Turns" when local turns back the Requests slot so local turns are never mislabeled as HTTP requests.
          label: rawMetric.id === 'requests' ? localSubstitute.label : rawMetric.label,
          source_id: undefined,
        }
      : rawMetric;
    const statusId = `${prefix}-${key}`;
    const setup = metric.source_id ? sourceSetupFor?.(metric.source_id) : undefined;
    const hasValue = metric.value !== null && metric.value !== undefined && Number.isFinite(metric.value);
    const badWhen =
      key === 'errors' || key === 'latency' || key === 'turn_error_rate' || key === 'request_latency' || key === 'turn_latency'
        ? 'up'
        : key === 'eval_coverage'
          ? 'down'
          : undefined;
    // Omit relative % on USD spend when the prior baseline is sub-cent (< $0.01) to prevent misleading multi-thousand-% spikes.
    const validPrior =
      metric.unit === 'usd'
        ? metric.previous_value !== null && metric.previous_value !== undefined && metric.previous_value >= 0.01
        : true;
    const change =
      hasValue && validPrior
        ? kpiChange(metric.value!, metric.previous_value, metric.unit === 'ratio' ? 'pts' : 'pct', badWhen, vsBasis)
        : undefined;
    const seriesPoints = (metric.series ?? []).flatMap((pt) =>
      pt.value !== null && Number.isFinite(pt.value) ? [{ start: pt.start, value: pt.value }] : [],
    );
    const lastStart = seriesPoints[seriesPoints.length - 1]?.start;
    const parsedLast = lastStart ? Date.parse(lastStart) : NaN;
    const endMs = Number.isFinite(parsedLast) ? parsedLast : fallbackEndMs;
    const series = statusBucketSeries(seriesPoints, sparkLabel, (v) => formatReadoutValue(v, metric.unit), endMs);
    const partialLatencyScope =
      hasValue &&
      key === 'latency' &&
      metric.coverage.in_scope > 1 &&
      metric.coverage.measured > 0 &&
      metric.coverage.measured < metric.coverage.in_scope;
    const activeEnvsCount = key === 'active' ? activeEnvsOfFleetMetric(metric, doc).length : 0;
    const detail = setup
      ? ACC_SOURCES_NOT_SET_UP
      : key === 'active'
        ? activeEnvsCount > 0
          ? accKmInEnvs(activeEnvsCount)
          : undefined
        : partialLatencyScope
          ? accKmAgentsInScope(metric.coverage.measured, metric.coverage.in_scope)
          : undefined;
    const baseHover = fleetMetricHoverOf(metric, doc.range, 'data-acc-status-hovercard');
    const hover =
      key === 'active' && discoveredCount > 0
        ? { ...baseHover, bullets: [...(baseHover.bullets ?? []), { text: accKmDiscoveredNote(discoveredCount) }] }
        : baseHover;
    const status: Status = {
      id: statusId,
      title: metric.label,
      value: formatReadoutValue(metric.value, metric.unit),
      ...(change && !setup ? { change } : {}),
      ...(series && !setup ? { series } : {}),
      ...(detail ? { detail } : {}),
      ...(setup
        ? {
            detailAction: {
              id: `${statusId}-setup`,
              label: setup.actionLabel,
              ariaLabel: accSourcesSetupActionAria(setup.entry.label),
              onClick: setup.onOpen,
            },
          }
        : {}),
      ...(!setup ? { footer: fleetMetricFooter(metric, key, doc, readings) } : {}),
      hover,
    };
    const route = setup ? undefined : BUILDER_FLEET_ROUTES[key];
    // Active deployments opens Deployments on every environment it counts, as the Manager's card does (`[one fact one
    // owner]` rule 6), so the table holds exactly the agents behind the figure.
    const activeEnvs = key === 'active' && route ? activeEnvsOfFleetMetric(metric, doc) : [];
    const query = activeEnvs.length ? activeEnvQuery(activeEnvs) : undefined;
    const order = BUILDER_FLEET_KPI_ORDER.indexOf(key);
    return {
      order: order >= 0 ? order : BUILDER_FLEET_KPI_ORDER.length + index,
      index,
      entry: { key, status, ...(route ? { route } : {}), ...(query ? { query } : {}) },
    };
  });

  return entries.sort((a, b) => a.order - b.order || a.index - b.index).map((item) => item.entry);
}

/** Reads `GET /api/v1/sources` (`source-status/v1`) through the active `HubClient`. */
export function useBuilderSources(query?: SourcesQuery, options: { enabled?: boolean } = {}) {
  const client = useHubClient();
  const normalized: SourcesQuery = query ?? {};
  return useQuery<SourceStatusDoc, Error>({
    queryKey: hubKeys.sources(hubClientId(client), normalized),
    queryFn: ({ signal }) => client.listSources(normalized, signal),
    staleTime: staleFor('detail'),
    refetchOnWindowFocus: false,
    retry: false,
    enabled: options.enabled ?? true,
  });
}

/** Filters `source-status/v1` entries down to sources whose status is `needs_setup` or `no_access`. */
function needsSetupSourcesOf(doc: SourceStatusDoc | undefined): SourceStatusEntry[] {
  return (doc?.sources ?? []).filter((entry) => entry.status === 'needs_setup' || entry.status === 'no_access');
}

/** Builder Home Key metrics backed by `fleet-metrics/v1` (`useFleetMetrics`) and `source-status/v1`. */
export function useBuilderFleetMetrics(scoped?: FleetMetricsQuery, options: { enabled?: boolean } = {}) {
  const surface = useFleetMetricsScope();
  const query = scoped ?? surface.query;
  const metricsQuery = useFleetMetrics(query, { enabled: (options.enabled ?? true) && (scoped !== undefined || surface.enabled) });
  const sourcesQuery = useBuilderSources(undefined, options);
  const needsSetupSources = useMemo(() => needsSetupSourcesOf(sourcesQuery.data), [sourcesQuery.data]);
  return {
    metricsQuery,
    sourcesQuery,
    metrics: metricsQuery.data?.metrics ?? [],
    range: metricsQuery.data?.range ?? query.range ?? '7d',
    needsSetupSources,
  };
}

export interface UseFleetKpiStateOptions {
  rows?: readonly AgentRow[];
  rowsPending?: boolean;
  prefix?: string;
  /** Pre-fetched scoped `fleet-metrics/v1` state (skips duplicate unscoped read when caller owns the scope). */
  fleetMetrics?: { data?: FleetMetricsDoc | null; isPending: boolean };
  /** Pre-fetched scoped `signals/v1` state. */
  signals?: { data?: SignalsDoc | null; isPending: boolean };
  /** Pre-fetched scoped `source-status/v1` state. */
  sources?: { data?: SourceStatusDoc | null; isPending: boolean; isError?: boolean };
}

/**
 * A Home's catalog, read live: `listAgents` (the shared agents-list read), trace series for up to
 * `FLEET_KPI_READ_CAP` serving rows, and `summarizeEvalRuns` over the Home's agents. `rows` narrows the Home (Manager's
 * team scope); unset, every row the viewer sees.
 */
export function useFleetKpiState(opts: UseFleetKpiStateOptions = {}): {
  kpis: KeyMetricsEntry[];
  series: KpiSeries[] | undefined;
} {
  const hub = useHubClient();
  const listed = useAgentRows();
  const allMetrics = useHubMetrics();
  const allUnread = useHubMetricsUnread();
  const metricsPending = useHubMetricsPending();
  const rows = opts.rows ?? listed.data ?? NO_ROWS;
  // Rows the caller passes are its own to wait on; otherwise this hook's own read.
  const rowsPending = opts.rowsPending ?? (opts.rows === undefined && listed.isPending);
  // A scoped Home (the Manager's team) shows only the sources its rows hold.
  const metrics = useMemo(() => (opts.rows ? metricsInScope(allMetrics, opts.rows) : allMetrics), [allMetrics, opts.rows]);
  const metricsUnread = useMemo(() => {
    if (!opts.rows) return allUnread;
    const inScope = sourceInScope(opts.rows);
    return allUnread.filter((u) => inScope({ extension: u.source, fleet: u.fleet ?? null }));
  }, [allUnread, opts.rows]);
  const fleetScope = useFleetMetricsScope();
  const fleetMetricsQuery = useFleetMetrics(fleetScope.query, {
    enabled: opts.fleetMetrics === undefined && fleetScope.enabled,
  });
  const fleetMetrics = opts.fleetMetrics !== undefined ? (opts.fleetMetrics.data ?? null) : (fleetMetricsQuery.data ?? null);
  const fleetMetricsPending =
    opts.fleetMetrics !== undefined ? opts.fleetMetrics.isPending : fleetScope.enabled && fleetMetricsQuery.isPending;
  const hubHasFleetMetrics = (fleetMetrics?.metrics.length ?? 0) > 0;
  // Skip per-agent trace-series fan-out when `/fleet/metrics` is active and supplies fleet rollups (avoids Cloud Trace quota burn and split sources).
  const needsClientSeries = !fleetMetricsPending && !hubHasFleetMetrics;
  const { series, total, pending: seriesPending } = useFleetKpiSeries(rows, needsClientSeries);
  const signalsQuery = useSignals({ view: 'all' }, { enabled: opts.signals === undefined });
  const signals =
    opts.signals !== undefined ? (opts.signals.data ?? null) : signalsQuery.isStreaming ? null : (signalsQuery.data ?? null);
  const signalsPending =
    opts.signals !== undefined ? opts.signals.isPending : signalsQuery.isPending || signalsQuery.isStreaming;
  const sourcesQuery = useBuilderSources(undefined, { enabled: opts.sources === undefined });
  const sourcesStatus = opts.sources !== undefined ? (opts.sources.data ?? null) : (sourcesQuery.data ?? null);
  const sourcesPending = opts.sources !== undefined ? opts.sources.isPending : sourcesQuery.isPending;
  const sourcesErrored = opts.sources !== undefined ? Boolean(opts.sources.isError) : sourcesQuery.isError;
  // The agents the eval read asks about: the first `EVAL_SUMMARY_CAP` by name. The query is keyed on exactly these.
  const agents = useMemo(() => listedAgentNames(rows).sort().slice(0, EVAL_SUMMARY_CAP), [rows]);
  const evals = useQuery({
    queryKey: [...EVAL_ALL_SUMMARY_KEY, agents.join(',')] as const,
    queryFn: ({ signal }) => readEvalSummariesChunked(agents, signal, hub),
    enabled: agents.length > 0,
    staleTime: AGENTS_LIST_STALE_MS,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const evalsDoc = useMemo<EvalRunSummaryDoc | null | undefined>(() => {
    if (!agents.length) return null;
    if (evals.isPending) return undefined;
    if (!evals.data) return null;
    return {
      schema: 'eval-runs-summary/v1',
      agents: Object.values(evals.data.byAgent),
      errors: evals.data.failedAgents.map((agent) => ({
        agent,
        message: evals.data.error?.message ?? '',
      })),
    };
  }, [agents.length, evals.isPending, evals.data]);
  const kpis = useMemo(
    () =>
      fleetKpiCatalog({
        rows,
        series,
        seriesPending,
        servingRows: total,
        evals: evalsDoc,
        evalAgents: agents.length,
        metrics,
        metricsUnread,
        metricsPending,
        rowsPending,
        fleetMetrics,
        fleetMetricsPending,
        signals,
        signalsPending,
        sourcesStatus,
        sourcesPending,
        sourcesErrored,
        prefix: opts.prefix,
      }),
    [rows, series, seriesPending, total, evalsDoc, agents.length, metrics, metricsUnread, metricsPending, rowsPending, fleetMetricsPending, fleetMetrics, signals, signalsPending, sourcesStatus, sourcesPending, sourcesErrored, opts.prefix],
  );
  return { kpis, series };
}

export function useFleetKpiCatalog(opts: UseFleetKpiStateOptions = {}): KeyMetricsEntry[] {
  return useFleetKpiState(opts).kpis;
}
