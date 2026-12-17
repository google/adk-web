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
 * Pure fact builders and attention-sort selectors for the All-agents Pick pages (`AccSectionPicks.tsx`),
 * computed strictly over HubClient wire data (`AgentRow[]`, `RevisionsDoc`, `TraceListDoc`, `TraceSeriesDoc`,
 * `MetricsDoc`, `AdkSessionItem[]`, `AdkAppGraph`) with zero sample-data mocks.
 */
import { HubError, isDeployTarget } from '../../hub/index.ts';
import type { AgentRow, FleetMetricsDoc, MetricsDoc, RevisionsDoc, TraceListDoc, TraceSeriesDoc } from '../../hub/types.ts';
import type { AdkAppGraph, Deployment, MetricsRange, MetricsResponse } from '../../platform/core/adkTypes.ts';
import { countGraph } from '../../platform/core/format.ts';
import { isFailingRow } from '../../platform/fleet/agentOverviewModel.ts';
import { classifyRowState } from '../../platform/fleet/rowState.ts';
import { compareEnvPromotion, compareEnvServing, envKeyOf } from '../../platform/fleet/agentDeploymentsModel.ts';
import { isEndpointRow, isExtensionAgentRow, isFleetlessAgentRow, isListedAgentRow, isServingRow } from '../../platform/fleet/fleetFacts.ts';
import {
  detailOf,
  isDeployedRow,
  type AgentGroup,
} from '../../platform/fleet/allAgentsModel.ts';
import { metricCell, rowMetrics } from '../../platform/metrics/metricsModel.ts';
import type { SessionItem } from '../traces/useSessionLists.ts';
import { agentKpiTotals, hasTraceSource, seriesTotals, type KpiTotals } from '../../platform/metrics/fleetKpis.ts';
import { displayLatencyIdOf, type AgentReadings } from '../../platform/metrics/readout/index.ts';
import { quantile } from '../traces/list/listModel.ts';
import { ACC_SCALE_DETAIL_MODEL, ADK_SESSION_EMPTY } from '../../copy.ts';

export type PickAgent = AgentGroup;

/** Search match across agent name, owner, team, or runtime. */
export function pickMatchesSearch(agent: PickAgent, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return (
    agent.agent.toLowerCase().includes(q) ||
    (agent.owner?.toLowerCase().includes(q) ?? false) ||
    (agent.team?.toLowerCase().includes(q) ?? false) ||
    agent.runtime.toLowerCase().includes(q)
  );
}

/** The primary core deployed row for an agent (Production first, live over failing). */
export function pickDeployTarget(agent: PickAgent): { env: string; target: string } | null {
  const candidates = agent.rows.filter(
    (r) =>
      isDeployTarget(r.target) &&
      r.extension === undefined &&
      !!r.env &&
      isDeployedRow(r),
  );
  if (!candidates.length) return null;
  const sorted = [...candidates].sort((a, b) => {
    const liveDiff = Number(!isFailingRow(b)) - Number(!isFailingRow(a));
    if (liveDiff !== 0) return liveDiff;
    return compareEnvServing(a, b);
  });
  return { env: sorted[0].env!, target: sorted[0].target };
}

/** Primary traceable row for `getTraceSeries` (Production first, only core trace targets). */
export function pickMonitoringSeriesTarget(agent: PickAgent): { env: string; row: AgentRow } | null {
  const candidates = agent.rows.filter(
    (r) =>
      hasTraceSource(r) &&
      !!r.env &&
      isDeployedRow(r) &&
      !isFailingRow(r),
  );
  if (!candidates.length) return null;
  const sorted = [...candidates].sort(compareEnvServing);
  return { env: sorted[0].env!, row: sorted[0] };
}

export interface PickTraceTarget {
  kind: 'deployed' | 'extension' | 'local' | 'none';
  env?: string;
  target?: string;
  fleet?: string;
}

export interface TraceReadError {
  rateLimited: boolean;
  retryAfterMs?: number;
  message: string;
}

/** Normalized per-agent trace read failure, preserving hub 429 `retry_after_ms` when sent. */
export function traceReadErrorOf(error: unknown): TraceReadError | null {
  if (!error) return null;
  if (error instanceof HubError) {
    const rateLimited = error.status === 429 || error.code === 'rate_limited';
    const rawMs = Number(error.details.retry_after_ms);
    const retryAfterMs = Number.isFinite(rawMs) && rawMs > 0 ? rawMs : undefined;
    return {
      rateLimited,
      ...(retryAfterMs !== undefined ? { retryAfterMs } : {}),
      message: error.message,
    };
  }
  return {
    rateLimited: false,
    message: error instanceof Error ? error.message : String(error),
  };
}

/** The env a local agent's traces read (`?env=local`: the repo's `artifacts/agent_events`). */
const LOCAL_TRACE_ENV = 'local';

/**
 * Where TracesPick reads `listTraces` for an agent: a serving environment first
 * (Production, then Staging, then Development), then a failed one; a local-only agent reads its local sessions
 * (`env: 'local'`, as the agents table's Latency does). A failed staging read 0 traces while its dev served 20.
 */
export function pickTraceTarget(agent: PickAgent): PickTraceTarget {
  const coreDeployed = agent.rows.filter(
    (r) =>
      isDeployTarget(r.target) &&
      r.extension === undefined &&
      isDeployedRow(r),
  );
  if (coreDeployed.length) {
    const best = [...coreDeployed].sort(
      (a, b) => Number(!isServingRow(a)) - Number(!isServingRow(b)) || compareEnvServing(a, b),
    )[0];
    return { kind: 'deployed', ...(best.env ? { env: best.env } : {}) };
  }
  const extRow = agent.rows.find((r) => isExtensionAgentRow(r) && !isFleetlessAgentRow(r));
  if (extRow) {
    return {
      kind: 'extension',
      target: extRow.target,
      ...(extRow.fleet ? { fleet: extRow.fleet } : {}),
    };
  }
  if (agent.rows.some((r) => r.target === 'local')) return { kind: 'local', env: LOCAL_TRACE_ENV };
  return { kind: 'none' };
}

// ── Playground ───────────────────────────────────────────────────────────────────────────────────────────────────

interface PlaygroundFact {
  /** Every conversation `adk web` keeps for the agent here, empty ones included. */
  conversations: number;
  /** Distinct first messages, most asked first, then most recently asked. */
  asks: string[];
  /** Some first messages are still loading. */
  pending: boolean;
  /** Newest conversation's last activity, epoch ms; unset with none. */
  lastAt?: number;
}

/** Normalize first messages so case/quote/spacing/trailing punctuation variations collapse. */
const askKey = (text: string) =>
  text
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/\s+/g, ' ')
    .replace(/[\s?.!]+$/, '')
    .trim();

export function playgroundPickOf(
  lists: Readonly<Record<string, readonly SessionItem[] | undefined>>,
  emptyTitle = ADK_SESSION_EMPTY,
): Map<string, PlaygroundFact> {
  const out = new Map<string, PlaygroundFact>();
  for (const [app, list] of Object.entries(lists)) {
    if (!list) continue;
    const asked = new Map<string, { text: string; n: number; at: number }>();
    let pending = false;
    let last = 0;
    for (const s of list) {
      last = Math.max(last, s.lastUpdateTime);
      const isShortIdFallback = s.id.length >= 8 && s.title === s.id.slice(0, 8);
      if (isShortIdFallback) {
        pending = true;
        continue;
      }
      if (!s.title || s.title === emptyTitle) continue;
      const key = askKey(s.title);
      if (!key) continue;
      const ask = asked.get(key);
      if (!ask) asked.set(key, { text: s.title, n: 1, at: s.lastUpdateTime });
      else {
        ask.n += 1;
        if (s.lastUpdateTime > ask.at) Object.assign(ask, { text: s.title, at: s.lastUpdateTime });
      }
    }
    const asks = [...asked.values()]
      .sort((a, b) => b.n - a.n || b.at - a.at || a.text.localeCompare(b.text))
      .map((a) => a.text);
    out.set(app, {
      conversations: list.length,
      asks,
      pending,
      ...(last ? { lastAt: last * 1000 } : {}),
    });
  }
  return out;
}

// ── Deployments ──────────────────────────────────────────────────────────────────────────────────────────────────

export type DeployPickState = 'failed' | 'updating' | 'stopped' | 'live' | 'none';

/** Worst first: failed, updating, stopped, live, never deployed. */
export const DEPLOY_PICK_RANK: Record<DeployPickState, number> = {
  failed: 4,
  updating: 3,
  stopped: 2,
  live: 1,
  none: 0,
};

export interface DeploymentsFact {
  /** The word the Status cell shows: the worst state of the agent's deployments. */
  state: DeployPickState;
  /** Every state its deployments are in (the Status facet reads `state` alone, the word the cell shows). */
  states: DeployPickState[];
  /** Environments with a serving deployment, in promotion order. */
  envs: string[];
  lastDeployAt?: number;
}

function parseDetailTime(rows: readonly AgentRow[]): number | undefined {
  for (const r of rows) {
    for (const d of r.details ?? []) {
      if (!/^last deploy/i.test(d.label.trim())) continue;
      const ms = Date.parse(d.value);
      if (Number.isFinite(ms)) return ms;
    }
  }
  return undefined;
}

export function deploymentsPickOf(
  agent: PickAgent,
  deployments?: readonly Deployment[],
  revisions?: RevisionsDoc | null,
  envKeys?: ReadonlySet<string>,
): DeploymentsFact {
  const deployed = agent.rows.filter(isDeployedRow);
  const envRows = new Map<string, AgentRow>();
  const stateSet = new Set<DeployPickState>();
  let hasFailed = false;
  let hasUpdating = false;
  let hasStopped = false;
  let hasLive = false;

  for (const r of agent.rows) {
    if (!isListedAgentRow(r) || !isEndpointRow(r) || isFleetlessAgentRow(r)) continue;
    const kind = classifyRowState(r);
    if (kind === 'not-deployed' || kind === 'local' || kind === 'unlisted' || kind === 'unknown') continue;
    if (envKeys && envKeys.size > 0 && (!r.env || !envKeys.has(envKeyOf(r.env)))) continue;
    if (kind === 'failed' || kind === 'missing') {
      hasFailed = true;
      stateSet.add('failed');
    } else if (kind === 'updating') {
      hasUpdating = true;
      stateSet.add('updating');
    } else if (kind === 'inactive') {
      hasStopped = true;
      stateSet.add('stopped');
    } else if (isDeployedRow(r)) {
      hasLive = true;
      stateSet.add('live');
    }
  }

  // Environments with a serving deployment only (`isServingRow`, as Active deployments counts them): a failed or stopped
  // environment shows through Status, never as a serving one.
  for (const r of agent.rows) {
    if (isServingRow(r) && !isFleetlessAgentRow(r)) {
      const key = envKeyOf(r.env!);
      if (!envRows.has(key)) envRows.set(key, r);
    }
  }

  const scopedDeployedCount =
    envKeys && envKeys.size > 0
      ? deployed.filter((r) => Boolean(r.env && envKeys.has(envKeyOf(r.env)))).length
      : deployed.length;

  const state: DeployPickState = hasFailed
    ? 'failed'
    : hasUpdating
      ? 'updating'
      : hasStopped
        ? 'stopped'
        : hasLive || scopedDeployedCount > 0
          ? 'live'
          : 'none';
  if (stateSet.size === 0) stateSet.add(state);

  // Display in promotion order: tier (`dev` -> `staging` -> `prod`), then manifest `order`, then name.
  const displayEnvs = [...envRows.entries()]
    .sort(([, a], [, b]) => compareEnvPromotion(a, b))
    .map(([key]) => key);

  const timestamps: number[] = [];
  for (const rev of revisions?.revisions ?? []) {
    const ms = Date.parse(rev.created);
    if (Number.isFinite(ms)) timestamps.push(ms);
  }
  for (const d of deployments ?? []) {
    if (!d.matchesApp) continue;
    for (const t of [d.updateTime, d.createTime]) {
      if (t) {
        const ms = Date.parse(t);
        if (Number.isFinite(ms)) timestamps.push(ms);
      }
    }
  }
  const detailTs = parseDetailTime(agent.rows);
  if (detailTs !== undefined) timestamps.push(detailTs);

  return {
    state,
    states: [...stateSet],
    envs: displayEnvs,
    ...(timestamps.length ? { lastDeployAt: Math.max(...timestamps) } : {}),
  };
}

export function activeRevisionOf(revisions?: RevisionsDoc | null): string | undefined {
  if (!revisions) return undefined;
  return revisions.current || revisions.revisions[0]?.id || undefined;
}

// ── Traces ───────────────────────────────────────────────────────────────────────────────────────────────────────

export interface TracesFact {
  runs: number;
  failed: number;
  failureRate: number | null;
  p95Ms: number | null;
  /** Epoch ms of newest trace; unset when no trace has a valid start. */
  lastRunAt?: number;
}

export function tracesPickOf(doc: TraceListDoc | null | undefined): TracesFact | undefined {
  if (!doc) return undefined;
  let failed = 0;
  const durations: number[] = [];
  let lastRunAt = 0;

  for (const t of doc.traces) {
    if (t.status === 'error') failed += 1;
    if (t.duration_ms !== undefined && t.duration_ms >= 0) durations.push(t.duration_ms);
    const ms = Date.parse(t.start);
    if (Number.isFinite(ms) && ms > 0) lastRunAt = Math.max(lastRunAt, ms);
  }

  const runs = doc.traces.length;
  return {
    runs,
    failed,
    failureRate: runs ? failed / runs : null,
    p95Ms: quantile(durations, 0.95),
    ...(lastRunAt > 0 ? { lastRunAt } : {}),
  };
}

// ── Monitoring ───────────────────────────────────────────────────────────────────────────────────────────────────

export interface MonitoringFact {
  requests?: number;
  errorRate?: number;
  usualErrorRate?: number;
  p95?: number;
}

const finite = (v: number | undefined | null): number | undefined =>
  v !== undefined && v !== null && Number.isFinite(v) ? v : undefined;

export function monitoringPickOf(
  series?: TraceSeriesDoc | null,
  metrics?: MetricsResponse | null,
): MonitoringFact | undefined {
  const totals = seriesTotals(series);
  const tile = (id: string) => metrics?.summaries.find((s) => s.id === id);
  const mRequests = finite(tile('requests')?.value);
  const mErrorRate = finite(tile('errors')?.rate);
  const mUsual = finite(tile('errors')?.previousRate);
  const mP95 = finite(tile('latency')?.value);

  if (totals && totals.turns > 0) {
    const p95 = totals.p95 ?? mP95;
    return {
      requests: totals.turns,
      errorRate: totals.errors / totals.turns,
      ...(mUsual !== undefined ? { usualErrorRate: mUsual } : {}),
      ...(p95 !== undefined && p95 !== null ? { p95 } : {}),
    };
  }

  const hasMetricsTraffic =
    (mRequests !== undefined && mRequests > 0) ||
    (mRequests === undefined && (mErrorRate !== undefined || mP95 !== undefined));
  if (hasMetricsTraffic) {
    return {
      requests: mRequests,
      errorRate: mErrorRate ?? (mRequests !== undefined && mRequests > 0 ? 0 : undefined),
      ...(mUsual !== undefined ? { usualErrorRate: mUsual } : {}),
      ...(mP95 !== undefined ? { p95: mP95 } : {}),
    };
  }

  if (totals) {
    return {
      requests: 0,
      errorRate: 0,
    };
  }

  if (mRequests !== undefined) {
    return {
      requests: mRequests,
      errorRate: mErrorRate ?? 0,
      ...(mUsual !== undefined ? { usualErrorRate: mUsual } : {}),
      ...(mP95 !== undefined ? { p95: mP95 } : {}),
    };
  }
  return undefined;
}

/**
 * The Monitoring pick's rows, from the hub's `fleet-metrics/v1` readings (`useAgentReadings`):
 * Cloud Monitoring requests & error rate (falling back to local turns only in a local-only workspace, matching Home),
 * and p95 from the same latency source the header shows (`displayLatencyIdOf(doc)`), falling back to the agent's
 * hub-selected displayed latency when measured.
 */
export function monitoringPickFactsFromReadings(
  agents: readonly PickAgent[],
  readings: AgentReadings,
  doc: FleetMetricsDoc,
): Map<string, MonitoringFact> {
  const activeMetric = doc.metrics.find((m) => m.id === 'active_deployments');
  const localOnlyWorkspace = activeMetric?.value === 0;
  const headerLatencyId = displayLatencyIdOf(doc);
  const out = new Map<string, MonitoringFact>();
  for (const a of agents) {
    const req =
      readings.get(a.agent, 'requests') ??
      (localOnlyWorkspace ? readings.get(a.agent, 'turns') : null);
    const err =
      readings.get(a.agent, 'error_rate') ??
      (localOnlyWorkspace ? readings.get(a.agent, 'turn_error_rate') : null);
    const lat =
      readings.get(a.agent, headerLatencyId) ??
      readings.getDisplayedLatency(a.agent);
    if (!req && !err && !lat) continue;
    out.set(a.agent, {
      ...(req ? { requests: req.value } : {}),
      ...(err ? { errorRate: err.value } : {}),
      ...(lat ? { p95: lat.value } : {}),
    });
  }
  return out;
}

/**
 * Legacy fallback when `fleet-metrics/v1` is absent: each agent's 7-day totals over trace-series reads
 * (`agentKpiTotals`), with multi-env p95 latency supplied by hub `fleet-metrics/v1` readings (`readings`).
 */
export function monitoringPickFactsOf(totals: KpiTotals | undefined, readings?: AgentReadings): Map<string, MonitoringFact> {
  const out = new Map<string, MonitoringFact>();
  for (const [agent, t] of agentKpiTotals(totals)) {
    const p95 = readings?.getDisplayedLatency(agent)?.value ?? t.p95;
    out.set(agent, { requests: t.turns, errorRate: t.turns > 0 ? t.errors / t.turns : 0, ...(p95 !== null ? { p95 } : {}) });
  }
  return out;
}

const ANOMALY_ERROR_FLOOR = 0.05;
const ANOMALY_ERROR_MIN = 0.01;
const ANOMALY_ERROR_MULTIPLE = 2;

type MonitoringAnomaly = 'errors' | 'spend' | 'both' | 'attention';

export function monitoringAnomalyOf(o: {
  errorRate?: number;
  usualErrorRate?: number;
  spend?: number;
  spendCap?: number;
  rowAttentionReason?: string | null;
  isFailing?: boolean;
}): MonitoringAnomaly | undefined {
  const { errorRate: rate, usualErrorRate: usual } = o;
  const errors =
    rate !== undefined &&
    (rate >= ANOMALY_ERROR_FLOOR ||
      (usual !== undefined && usual > 0 && rate >= ANOMALY_ERROR_MIN && rate >= ANOMALY_ERROR_MULTIPLE * usual));
  const spend = o.spend !== undefined && o.spendCap !== undefined && o.spend > o.spendCap;
  if (errors && spend) return 'both';
  if (errors) return 'errors';
  if (spend) return 'spend';
  if (o.isFailing || Boolean(o.rowAttentionReason)) return 'attention';
  return undefined;
}

export function monitoringAttentionOf(
  anomaly: MonitoringAnomaly | undefined,
  errorRate: number | undefined,
  agentStatus?: PickAgent['status'],
): number | undefined {
  if (anomaly === 'both' || anomaly === 'errors' || anomaly === 'spend') {
    return 3 + Math.min(0.99, errorRate ?? 0);
  }
  if (anomaly === 'attention') {
    return 2 + Math.min(0.99, errorRate ?? 0);
  }
  if (errorRate !== undefined) {
    return Math.min(0.99, errorRate);
  }
  if (agentStatus === 'healthy') return 0;
  return undefined;
}

export function monitoringSpendOf(
  agent: PickAgent,
  metricsDoc: MetricsDoc | null,
  window: MetricsRange | '7d' | '24h' = '7d',
): { text: string; value: number } | null {
  const metricsWindow = window === '24h' ? '24h' : '7d';
  if (metricsDoc) {
    for (const r of agent.rows) {
      const cell = metricCell(rowMetrics(metricsDoc, r), 'usd', metricsWindow);
      if (cell) return { text: cell.text, value: cell.value };
    }
    const core = metricCell(rowMetrics(metricsDoc, { agent: agent.agent }), 'usd', metricsWindow);
    if (core) return { text: core.text, value: core.value };
  }
  if (agent.spend && agent.spendValue !== null) {
    return { text: agent.spend, value: agent.spendValue };
  }
  return null;
}

// ── Inspector ────────────────────────────────────────────────────────────────────────────────────────────────────

export interface InspectorFact {
  runtime: string;
  model?: string;
  tools?: number;
  subAgents?: number;
}

export function inspectorPickOf(agent: PickAgent, graph?: AdkAppGraph | null): InspectorFact {
  const harness = agent.rows.find((r) => r.harness)?.harness;
  const runtime = harness || agent.runtime;
  const hasTree = Boolean(graph && !graph.note);
  const counts = hasTree ? countGraph(graph!.root_agent) : null;
  const model = (hasTree ? graph!.root_agent.model : undefined) ?? detailOf(agent.rows, ACC_SCALE_DETAIL_MODEL) ?? undefined;
  return {
    runtime,
    ...(model ? { model } : {}),
    ...(counts ? { tools: counts.tools, subAgents: Math.max(0, counts.agents - 1) } : {}),
  };
}

