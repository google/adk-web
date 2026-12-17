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
 * The Agent Overview's numbers: the shared Key metrics catalog (`agentKpiCatalog`). Pure, so every branch is tested.
 *
 * Every number has one owner, the page that shows it in full ("One owner per fact"): Build reads the agent tree the
 * Playground draws (`buildGraph`), Evaluate the eval runs (`/evals/runs`), Ship the agent's rows and
 * `/revisions`, and Operate Monitoring's scorecards (`monitoringSummaries`). A metric the source can't back reads
 * a dash with why, never a 0. Each metric opens its owner's page, so no tile is without an action.
 */
import { ROUTES } from '../../routes.ts';
import { countGraph, relativeTime } from '../core/format.ts';
import type { AgentRow, SignalsDoc, SourceStatusDoc } from '../../hub/index.ts';
import type { AdkAppGraph, MetricSummary } from '../core/adkTypes.ts';
import { hasVulnerabilitySources, securityIncidentsFromSignals, vulnerabilitiesFromSignals } from '../signals/index.ts';
import { fill } from '../shared/evalFormat.ts';
import {
  evalScoreFormatOf,
  formatEvalSummaryScore,
  runCountedTotal,
  runDisplayScore,
  runEffectiveGraded,
} from '../evals/evalVerdict.ts';
import type { EvalRun } from '../evals/evalRunModel.ts';
import { hasDeployableRow, hasEndpoint, hasEvals, hasTraces, isNeedsRegistrationAgent, isUnlisted } from '../core/extensionRowsModel.ts';
import { summaryValue } from './metricsModel.ts';
import { deployedEnvs, isActiveRow, isFailingRow, type OverviewFacts } from '../fleet/agentOverviewModel.ts';
import type { Status, StatusChange, StatusDetail } from '../shared/calm/StatusCard.tsx';
import { statusBucketSeries } from '../../ui/shared/calm/statusSeries.ts';
import { envLabelOf } from '../../ui/shared/environment.ts';
import type { KeyMetricsEntry } from './keyMetricsTypes.ts';
import {
  formatReadoutBasis,
  formatReadoutValue,
  formatReadoutWindow,
  hasExplicitBasis,
  type AgentReading,
  type DisplayedLatencyReading,
} from './readout/index.ts';
import { provenanceHoverOf, type Provenance } from './readout/provenanceHover.ts';
import { KEY_METRICS_DEFAULTS_BY_MODE, isMetricKey, type KeyMetricKey } from '../shared/keyMetricsStore.ts';
import {
  DASH,
  KPI_DETAIL_LABEL,
  formatKpiMs,
  incidentsOf,
  incidentsStatus,
  isServingRow,
  kpiChange,
  kpiTargetsOf,
  loadingLine,
  rowDetail,
  seriesSpendStatus,
  seriesStatuses,
  spendOf,
  spendStatus,
  waiting,
  type KpiTarget,
  type KpiTotals,
} from './fleetKpis.ts';
import {
  ACC_BM_CLOUD_MONITORING,
  ACC_BM_LOCAL_SESSIONS,
  ACC_BM_TURNS_BIGQUERY,
  ACC_BM_TURNS_CLOUD_TRACE,
  ACC_BM_TURNS_GCS,
} from '../../copy/builderMetrics.ts';
import {
  ACC_EVAL_KM_CHANGE_DOWN,
  ACC_EVAL_KM_CHANGE_FLAT,
  ACC_EVAL_KM_CHANGE_UP,
  ACC_EVAL_KM_VS_BASELINE,
  ACC_KM_ACTIVE,
  ACC_KM_H_LAST,
  ACC_KM_H_PRIOR,
  ACC_KM_INCIDENTS,
  ACC_KM_VULNERABILITIES,
  ACC_KM_GAP_VULNERABILITIES,
  ACC_KM_VULN_CONTAINER,
  ACC_KM_VULN_LOCKFILE,
  ACC_KM_LATENCY,
  ACC_KM_REQUEST_LATENCY,
  ACC_KM_NO_TRACED_TURNS,
  ACC_KM_NO_TRAFFIC,
  ACC_KM_REQUESTS,
  ACC_KM_REQUESTS_24H,
  ACC_KM_SPEND,
  ACC_KM_SPEND_ESTIMATED,
  ACC_KM_TURNS_7D,
  ACC_SPARK_7D,
  ACC_OVERVIEW_ALL_DATASETS,
  ACC_OVERVIEW_METRIC_BEST_SCORE,
  ACC_OVERVIEW_METRIC_DEPLOYMENTS,
  ACC_OVERVIEW_METRIC_EVAL_RUNS,
  ACC_OVERVIEW_METRIC_MODEL,
  ACC_OVERVIEW_METRIC_PASS_RATE,
  ACC_OVERVIEW_METRIC_REVISION,
  ACC_OVERVIEW_METRIC_SUB_AGENTS,
  ACC_OVERVIEW_METRIC_TOOLS,
  ACC_OVERVIEW_NO_EVAL_RUNS,
  ACC_OVERVIEW_NO_TREE,
  ACC_OVERVIEW_NEEDS_REGISTRATION,
  ACC_OVERVIEW_NOT_DEPLOYED,
  ACC_OVERVIEW_NOT_MEASURED,
  ACC_OVERVIEW_ROOT_AGENT,
  ACC_OVERVIEW_RUNS_ALL_IN_7D,
  ADK_EVAL_RUNS_NO_CHANGE,
  ADK_EXP_STATUS_RUNNING,
  ADK_EXPS_COL_SCORE,
  accKmPct,
  accKmVulnLockfile,
  accO28xPts,
  accOverviewCases,
  accOverviewInEnv,
  accOverviewLastRun,
  accOverviewOfEnvs,
  accOverviewRunsIn7d,
  accSpark,
} from '../../copy.ts';

const buildRoute = () => ROUTES.DEV_TOOLS_ADK_PLAYGROUND;

/** What the page has read so far. `undefined`: still loading; `null`: the source has nothing for this agent. */
export interface OverviewSources {
  facts: OverviewFacts;
  graph?: AdkAppGraph | null;
  /** Monitoring's scorecards on the deployment it opens (`monitoringSummaries`); `[]` when the hub serves none. */
  summaries?: readonly MetricSummary[] | null;
  now?: number;
}

/** One number as a tile draws it: the figure, its unit, and one muted line under it. */
interface MetricReading {
  value: string;
  unit?: string;
  sub: string;
  /** How the figure was measured: the card's hover card states it, never the line under the figure. */
  provenance?: Provenance;
}

interface OverviewMetric {
  id: string;
  label: string;
  route: string;
  read: (s: OverviewSources) => MetricReading;
}

const missing = (sub: string): MetricReading => ({ value: DASH, sub });
const loading: MetricReading = { value: DASH, sub: '\u00a0' };

const latestRun = (f: OverviewFacts) => f.runs.find((r) => r.state === 'COMPLETED' && r.counts.total > 0);
const runLabel = (r: EvalRun) => r.displayName ?? r.experimentName ?? r.runId;

/** The furthest environment the agent serves in, as `revisionEnvOf` reads it, else any deployed one. */
const liveEnvs = (f: OverviewFacts) => deployedEnvs(f.rows.filter((r) => !isFailingRow(r)));
/** Environments with a deployment that serves or is updating: a stopped or suspended one is not active (`isActiveRow`). */
const activeEnvs = (f: OverviewFacts) => deployedEnvs(f.rows.filter(isActiveRow));

const envsKnown = (f: OverviewFacts) => [...new Set(f.rows.filter((r) => r.target !== 'none').map((r) => r.env ?? '').filter(Boolean))];

function readGraph(s: OverviewSources, pick: (g: AdkAppGraph) => MetricReading): MetricReading {
  if (s.graph === undefined) return loading;
  if (s.graph === null || s.graph.note) return missing(ACC_OVERVIEW_NO_TREE);
  return pick(s.graph);
}

/**
 * A Monitoring scorecard as a tile reads it. Its `detail` says how the hub measured the figure ("median of buckets, last
 * 24 hours"), so it goes to the card's hover card, never under the figure. A p95 writes its unit
 * in the figure, as every Key metric does (`formatKpiMs`: "2.2 s"). Spend's price line ("$0.60/1M tokens · sample data")
 * goes to the hover card too: the figures stay, and the window, method, price and sample data move into the hover
 * card.
 */
function readSummary(s: OverviewSources, id: string): MetricReading {
  if (s.summaries === undefined) return loading;
  const summary = s.summaries?.find((m) => m.id === id);
  if (!summary || summary.value === undefined) return missing(liveEnvs(s.facts).length ? ACC_OVERVIEW_NOT_MEASURED : ACC_OVERVIEW_NOT_DEPLOYED);
  const { value, unit } = summaryValue(summary);
  const provenance: Provenance | undefined = summary.detail ? { basis: summary.detail } : undefined;
  if (id === 'errors' && summary.rate !== undefined) return { value: accKmPct((summary.rate * 100).toFixed(1)), sub: '\u00a0', provenance };
  if (summary.unit === 'ms') return { value: formatKpiMs(summary.value), sub: '\u00a0', provenance };
  return { value, unit: unit || undefined, sub: '\u00a0', provenance };
}

const CORE_METRICS: readonly OverviewMetric[] = [
  {
    id: 'build.model',
    label: ACC_OVERVIEW_METRIC_MODEL,
    get route() {
      return buildRoute();
    },
    read: (s) => {
      const rowModel =
        s.facts.rows.map((r) => r.model?.trim() || rowDetail(r, KPI_DETAIL_LABEL.model)).find(Boolean) ??
        (s.facts.evalSummary?.latest?.agent.model ?? s.facts.evalSummary?.latest?.inference.configuredModel)?.trim();
      if (s.graph && !s.graph.note && s.graph.root_agent.model) {
        return { value: s.graph.root_agent.model, sub: ACC_OVERVIEW_ROOT_AGENT };
      }
      if (rowModel) return { value: rowModel, sub: ACC_OVERVIEW_ROOT_AGENT };
      return readGraph(s, (g) => (g.root_agent.model ? { value: g.root_agent.model, sub: ACC_OVERVIEW_ROOT_AGENT } : missing(ACC_OVERVIEW_ROOT_AGENT)));
    },
  },
  {
    id: 'build.tools',
    label: ACC_OVERVIEW_METRIC_TOOLS,
    get route() {
      return buildRoute();
    },
    read: (s) => readGraph(s, (g) => ({ value: String(countGraph(g.root_agent).tools), sub: '\u00a0' })),
  },
  {
    id: 'build.sub-agents',
    label: ACC_OVERVIEW_METRIC_SUB_AGENTS,
    get route() {
      return buildRoute();
    },
    read: (s) => readGraph(s, (g) => ({ value: String(Math.max(0, countGraph(g.root_agent).agents - 1)), sub: '\u00a0' })),
  },
  {
    id: 'evaluate.pass-rate',
    label: ACC_OVERVIEW_METRIC_PASS_RATE,
    route: ROUTES.DEV_TOOLS_ADK_EVAL_RUNS,
    read: (s) => {
      const summary = s.facts.evalSummary;
      const latest = summary?.latest;
      if (latest?.evalVerdict?.allCrashed) return missing(ACC_OVERVIEW_NOT_MEASURED);
      if (latest) {
        const latestScore = runDisplayScore(latest, summary?.headlineMetric ?? null);
        if (latestScore === null) return missing(ACC_OVERVIEW_NOT_MEASURED);
        const latestScoreFormat = evalScoreFormatOf(latest, summary?.headlineMetric ?? null);
        const latestGraded = latestScoreFormat.kind === 'score';
        const latestTotal = runCountedTotal(latest);
        const when = relativeTime(latest.at, s.now);
        if (latestGraded || latestTotal <= 0) {
          const sub = [latest.dataset.name || runLabel(latest), when ? when.toLowerCase() : ''].filter(Boolean).join(', ');
          return { value: formatEvalSummaryScore(latestScore, latestScoreFormat), sub: sub || '\u00a0' };
        }
        const baseSub = accOverviewCases(latest.counts.passed, latestTotal, when);
        const scope = latest.dataset.name ? `${baseSub} (${latest.dataset.name})` : baseSub;
        return { value: formatEvalSummaryScore(latestScore, latestScoreFormat), sub: scope };
      }
      const run = latestRun(s.facts);
      if (run) {
        const when = relativeTime(run.at, s.now);
        const scope = accOverviewCases(run.counts.passed, run.counts.total, when);
        return { value: `${Math.round((run.counts.passed / run.counts.total) * 100)}%`, sub: scope };
      }
      return missing(
        s.facts.runs.some((r) => r.state === 'RUNNING') ? ADK_EXP_STATUS_RUNNING : ACC_OVERVIEW_NO_EVAL_RUNS,
      );
    },
  },
  {
    id: 'ship.deployments',
    label: ACC_OVERVIEW_METRIC_DEPLOYMENTS,
    route: ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS,
    read: (s) => {
      const live = activeEnvs(s.facts);
      if (!live.length) {
        return isNeedsRegistrationAgent(s.facts.rows)
          ? missing(ACC_OVERVIEW_NEEDS_REGISTRATION)
          : { value: '0', sub: ACC_OVERVIEW_NOT_DEPLOYED };
      }
      return { value: String(live.length), sub: accOverviewOfEnvs(Math.max(live.length, envsKnown(s.facts).length)) };
    },
  },
  {
    id: 'ship.revision',
    label: ACC_OVERVIEW_METRIC_REVISION,
    route: ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS,
    read: (s) =>
      s.facts.revision
        ? { value: s.facts.revision, sub: s.facts.revisionEnv ? accOverviewInEnv(envLabelOf(s.facts.revisionEnv)) : '\u00a0' }
        : s.facts.revisionLoading
          ? loading
          : missing(isNeedsRegistrationAgent(s.facts.rows) ? ACC_OVERVIEW_NEEDS_REGISTRATION : ACC_OVERVIEW_NOT_DEPLOYED),
  },
];

// ── Key metrics on the shared list ────────────────────────────────────────────────────────────────────────

/**
 * One agent's Key metrics catalog for the shared section (`SharedKeyMetricsSection`, `acc.kpis`): the fleet seven
 * (`tokens`, `spend`, `active`, `incidents`, `requests`, `errors`, `latency`), then ours (`pass-rate`,
 * `revision`, `model`, `tools`, `sub-agents`), then any other scorecard Monitoring shows for this agent, keyed by its id.
 * Keys are the shared list's: an Overview pick shows on the Homes and on every other agent that can back it.
 *
 * Tokens, Requests, Error rate and p95 latency come from the agent's trace series (`kpiTotals` over `useKpiSeries`,
 * `HubClient.getTraceSeries`, the prior 7 days for the trend); where the series has no traffic and Monitoring's
 * scorecard has a figure (the fixture's sample metrics), the scorecard's figure shows instead, except for p95 latency:
 * an agent's latency is its turn latency, so Monitoring's request latency never stands in for it (the card keeps its
 * dash and says why). Spend reads Monitoring's
 * scorecard, then the agent's one `details` spend ("Spend this month", `spendOf`: never summed over its rows), else
 * shows a gap. Active deployments is ours (`ship.deployments`); Security
 * incidents shows a gap. No footer: what makes up one agent's figure isn't in its record.
 */
export interface AgentKpiInput {
  sources: OverviewSources;
  /** The agent's trace-series totals; undefined while the reads are out. */
  totals?: KpiTotals;
  /** Hub-rolled-up latency (`turn_latency_p95` or Cloud Monitoring `latency_p95`) from `fleet-metrics/v1`, when present. */
  latencyReading?: AgentReading | DisplayedLatencyReading | null;
  /** Hub-rolled-up `tokens` from `fleet-metrics/v1`, when present. */
  tokensReading?: AgentReading | null;
  /** Hub-rolled-up Cloud Monitoring `requests` from `fleet-metrics/v1`, when present. */
  requestsReading?: AgentReading | null;
  /** Hub-rolled-up `spend` from `fleet-metrics/v1`, when present. */
  spendReading?: AgentReading | null;
  /** True while an agent-scoped hub `fleet-metrics/v1` read is still in flight. */
  latencyPending?: boolean;
  /** The status ids' prefix (`agent-kpi`). */
  prefix?: string;
  /** The facts' rows with an extension's spend metric filled in (`withMetricSpend`); defaults to the facts' rows. */
  spendRows?: readonly AgentRow[];
  /** The hub's metrics read is out: no spend yet is waiting, not a gap. */
  metricsPending?: boolean;
  /** Hub `signals/v1` document for Security incidents and Vulnerabilities. */
  signals?: SignalsDoc | null;
  /** True while `/api/v1/signals` is still in flight. */
  signalsPending?: boolean;
  /** Hub `source-status/v1` document (`feeds` declares which sources back security incidents vs vulnerabilities). */
  sourcesStatus?: SourceStatusDoc | null;
  /** True while `/api/v1/sources` is still in flight. */
  sourcesPending?: boolean;
  /** True when `/api/v1/sources` failed so known security-incident sources can fall back to `signals/v1`. */
  sourcesErrored?: boolean;
}

function traceSourceLabelOf(source: string | undefined): string | undefined {
  switch (source) {
    case 'local':
      return ACC_BM_LOCAL_SESSIONS;
    case 'bigquery':
      return ACC_BM_TURNS_BIGQUERY;
    case 'cloud_trace':
      return ACC_BM_TURNS_CLOUD_TRACE;
    case 'gcs':
      return ACC_BM_TURNS_GCS;
    case 'cloud_monitoring':
      return ACC_BM_CLOUD_MONITORING;
    default:
      return undefined;
  }
}

function readingSourceLabelOf(reading: AgentReading | DisplayedLatencyReading): string | undefined {
  if (reading.basis.source === 'local' || reading.env === 'local') return ACC_BM_LOCAL_SESSIONS;
  const label = reading.basis.label?.trim();
  if (label) return label;
  return traceSourceLabelOf(reading.basis.source);
}

function readingBasisText(basis: AgentReading['basis'], fallback: string | undefined): string | undefined {
  if (hasExplicitBasis(basis)) {
    return basis.label?.trim() || !fallback ? formatReadoutBasis(basis).text : formatReadoutBasis({ ...basis, label: fallback }).text;
  }
  return fallback;
}

function hubLatencyStatus(cardId: string, reading: AgentReading | DisplayedLatencyReading): Status {
  const isRequestLatency =
    ('metricId' in reading && reading.metricId === 'latency_p95') || reading.basis.source === 'cloud_monitoring';
  const title = isRequestLatency ? ACC_KM_REQUEST_LATENCY : ACC_KM_LATENCY;
  const change = kpiChange(reading.value, reading.previous, 'pct', 'up');
  const points = (reading.series ?? []).flatMap((p) =>
    p.value !== null && Number.isFinite(p.value) ? [{ start: p.start, value: p.value }] : [],
  );
  const lastStart = points[points.length - 1]?.start;
  const parsedEnd = lastStart ? Date.parse(lastStart) : NaN;
  const endMs = Number.isFinite(parsedEnd) ? parsedEnd : Date.now();
  const series = statusBucketSeries(points, accSpark(ACC_SPARK_7D), formatKpiMs, endMs);
  const details: StatusDetail[] = [
    { label: ACC_KM_H_LAST, value: formatKpiMs(reading.value) },
    ...(reading.previous !== null ? [{ label: ACC_KM_H_PRIOR, value: formatKpiMs(reading.previous) }] : []),
  ];
  const basis = readingBasisText(reading.basis, readingSourceLabelOf(reading));
  const hover = basis ? provenanceHoverOf({ window: formatReadoutWindow('7d'), basis }) : undefined;
  return {
    id: cardId,
    title,
    value: formatKpiMs(reading.value),
    ...(change ? { change } : {}),
    ...(series ? { series } : {}),
    details,
    ...(hover ? { hover } : {}),
  };
}

const statusOf = (id: string, title: string, r: MetricReading): Status => {
  const hover = r.provenance ? provenanceHoverOf(r.provenance) : undefined;
  return { id, title, value: r.value, unit: r.unit, detail: r.sub, ...(hover ? { hover } : {}) };
};

/** The shared keys ACC's own metrics take (`legacyKeyOf` maps the old picks the same way). */
const OURS: readonly (readonly [KeyMetricKey, string])[] = [
  ['pass-rate', 'evaluate.pass-rate'],
  ['revision', 'ship.revision'],
  ['model', 'build.model'],
  ['tools', 'build.tools'],
  ['sub-agents', 'build.sub-agents'],
];

/** One agent's Security incidents: reads `signals/v1` restricted to `security_incidents` sources in `/api/v1/sources`, else row details, else the gap. */
const agentIncidents = (
  cardId: string,
  agent: string,
  rows: Parameters<typeof incidentsOf>[0],
  signals?: SignalsDoc | null,
  signalsPending = false,
  sourcesStatus?: SourceStatusDoc | null,
  sourcesPending = false,
  sourcesErrored = false,
): Status => {
  const fromSignals = signalsPending
    ? null
    : securityIncidentsFromSignals(signals, sourcesStatus, new Set([agent]), sourcesErrored);
  if (fromSignals?.configured) {
    const count = fromSignals.byAgent.get(agent) ?? 0;
    const hover = provenanceHoverOf({
      counts: fromSignals.topTitles.length > 0 ? fromSignals.topTitles.join(', ') : undefined,
      basis: fromSignals.readySources.join(', '),
    });
    return {
      ...incidentsStatus(cardId, count > 0 ? new Map([[agent, count]]) : new Map(), true, hover),
      footer: undefined,
    };
  }
  const n = incidentsOf(rows);
  if (n !== null) {
    const status = incidentsStatus(cardId, new Map([['', n]]));
    return { ...status, footer: undefined };
  }
  if (signalsPending || sourcesPending) return waiting(cardId, ACC_KM_INCIDENTS, loadingLine);
  const status = incidentsStatus(cardId, undefined);
  return { ...status, footer: undefined };
};

/** Short subtitle describing what the Vulnerabilities count covers (for example `Lockfile CVEs (uv.lock)`). */
function vulnerabilitySubtitleOf(summary: ReturnType<typeof vulnerabilitiesFromSignals>): string | undefined {
  const primary = summary.signals[0];
  if (!primary) return undefined;
  if (primary.kind === 'osv.lockfile_cves') {
    const fileMatch = /\bin\s+([^\s]+)$/i.exec(primary.title.trim());
    return fileMatch?.[1] ? accKmVulnLockfile(fileMatch[1]) : ACC_KM_VULN_LOCKFILE;
  }
  if (primary.kind === 'artifact-analysis.cve') return ACC_KM_VULN_CONTAINER;
  return summary.readySources[0];
}

const ALLOWED_SIGNAL_HOSTS = new Set(['console.cloud.google.com', 'osv.dev']);

function safeSignalUrl(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' && ALLOWED_SIGNAL_HOSTS.has(parsed.hostname)
      ? parsed.toString()
      : undefined;
  } catch {
    return undefined;
  }
}

/** One agent's Vulnerabilities: reads `signals/v1` restricted to vulnerability sources (`osv`, `artifact_analysis`, etc.) in `/api/v1/sources`. */
const agentVulnerabilities = (
  cardId: string,
  agent: string,
  signals?: SignalsDoc | null,
  signalsPending = false,
  sourcesStatus?: SourceStatusDoc | null,
  sourcesPending = false,
): Status => {
  const fromSignals = signalsPending ? null : vulnerabilitiesFromSignals(signals, sourcesStatus, new Set([agent]));
  if (fromSignals?.configured) {
    const count = fromSignals.byAgent.get(agent) ?? 0;
    const primary = fromSignals.signals[0];
    const detail = vulnerabilitySubtitleOf(fromSignals);
    const consoleUrl = safeSignalUrl(primary?.links?.console_url);
    const hover = provenanceHoverOf({
      counts: fromSignals.topTitles.length > 0 ? fromSignals.topTitles.join(', ') : undefined,
      basis: fromSignals.readySources.join(', '),
      reason: primary?.reason || undefined,
    });
    return {
      id: cardId,
      title: ACC_KM_VULNERABILITIES,
      value: String(count),
      ...(detail ? { detail } : {}),
      ...(hover ? { hover } : {}),
      ...(consoleUrl && primary
        ? {
            link: {
              href: consoleUrl,
              label: primary.title,
            },
          }
        : {}),
    };
  }
  if (signalsPending || sourcesPending) return waiting(cardId, ACC_KM_VULNERABILITIES, loadingLine);
  return waiting(cardId, ACC_KM_VULNERABILITIES, ACC_KM_GAP_VULNERABILITIES);
};

const SERIES_KEYS = new Set(['tokens', 'requests', 'errors', 'latency', 'spend']);
const SEVEN_DAYS_MS = 7 * 86_400_000;

const hasEvalFacts = (f: OverviewFacts): boolean =>
  hasEvals(f.rows) || f.runs.length > 0 || (f.evalSummary?.runCount ?? 0) > 0;

const hasTraceFacts = (f: OverviewFacts, totals?: KpiTotals): boolean =>
  hasTraces(f.rows) || (totals?.now?.turns ?? 0) > 0;

/** Trace-series targets for one agent's Overview: serving endpoint rows, `none` rows with `has_traces`, else `env: 'local'`. */
export function agentTraceTargetsOf(rows: readonly AgentRow[], cap: number): KpiTarget[] {
  const base = kpiTargetsOf(rows, cap).targets;
  const seen = new Set(base.map((t) => `${t.agent}\u0000${t.env}`));
  const extras: KpiTarget[] = [];
  for (const r of rows) {
    if (isUnlisted(r) || r.target !== 'none' || !r.has_traces || !r.env) continue;
    const key = `${r.agent}\u0000${r.env}`;
    if (seen.has(key)) continue;
    seen.add(key);
    extras.push({ agent: r.agent, env: r.env });
  }
  const targets = [...base, ...extras].slice(0, cap);
  if (targets.length > 0) return targets;
  const localRow = rows.find((r) => !isUnlisted(r) && r.target === 'local');
  return localRow ? [{ agent: localRow.agent, env: 'local' }] : [];
}

/** Eval KPI tiles (latest score with change, runs in range, best score), backed by `evalSummary` or `runs`. */
function evalKpiEntries(sources: OverviewSources, id: (k: string) => string): KeyMetricsEntry[] {
  const f = sources.facts;
  const summary = f.evalSummary;
  const now = sources.now ?? Date.now();
  const cutoff = now - SEVEN_DAYS_MS;

  const runningRun = f.runs.find((r) => r.state === 'RUNNING');

  const latestStatus = (): Status => {
    const latest = summary?.latest;
    if (latest) {
      const latestScore = runDisplayScore(latest, summary?.headlineMetric ?? null);
      if (latest.evalVerdict?.allCrashed || latestScore === null) {
        return { id: id('eval-score'), title: ADK_EXPS_COL_SCORE, value: DASH, detail: ACC_OVERVIEW_NOT_MEASURED };
      }
      const latestScoreFormat = evalScoreFormatOf(latest, summary?.headlineMetric ?? null);
      const latestGraded = latestScoreFormat.kind === 'score' || runEffectiveGraded(latest, summary?.headlineMetric ?? null);
      const baseline = summary?.baseline;
      const baseScore = baseline ? runDisplayScore(baseline, summary?.headlineMetric ?? null) : null;
      let change: StatusChange | undefined;
      if (baseline && baseScore !== null) {
        const baseName = runLabel(baseline);
        const delta = latestScore - baseScore;
        const direction: StatusChange['direction'] = Math.abs(delta) < 1e-6 ? 'none' : delta > 0 ? 'up' : 'down';
        const amount =
          direction === 'none'
            ? ADK_EVAL_RUNS_NO_CHANGE
            : latestGraded
              ? Math.abs(delta).toFixed(2)
              : accO28xPts(String(Math.round(Math.abs(delta) * 100)));
        const tone: StatusChange['tone'] =
          summary?.verdict === 'regressed' ? 'bad' : direction === 'up' && Math.abs(delta) >= 0.05 ? 'good' : 'neutral';
        change = {
          direction,
          tone,
          amount,
          basis: fill(ACC_EVAL_KM_VS_BASELINE, { name: baseName }),
          label:
            direction === 'up'
              ? fill(ACC_EVAL_KM_CHANGE_UP, { amount, basis: baseName })
              : direction === 'down'
                ? fill(ACC_EVAL_KM_CHANGE_DOWN, { amount, basis: baseName })
                : fill(ACC_EVAL_KM_CHANGE_FLAT, { basis: baseName }),
        };
      }
      return {
        id: id('eval-score'),
        title: ADK_EXPS_COL_SCORE,
        value: formatEvalSummaryScore(latestScore, latestScoreFormat),
        detail: latest.dataset.name || runLabel(latest) || '\u00a0',
        ...(change ? { change } : {}),
      };
    }
    const run = latestRun(f);
    if (run) {
      const when = relativeTime(run.at, now);
      return {
        id: id('eval-score'),
        title: ADK_EXPS_COL_SCORE,
        value: `${Math.round((run.counts.passed / run.counts.total) * 100)}%`,
        detail: accOverviewCases(run.counts.passed, run.counts.total, when),
      };
    }
    if (runningRun) {
      return { id: id('eval-score'), title: ADK_EXPS_COL_SCORE, value: DASH, detail: ADK_EXP_STATUS_RUNNING };
    }
    return { id: id('eval-score'), title: ADK_EXPS_COL_SCORE, value: DASH, detail: ACC_OVERVIEW_NO_EVAL_RUNS };
  };

  const runsStatus = (): Status => {
    const total = summary ? summary.runCount : f.runs.length;
    if (total === 0) return { id: id('eval-runs'), title: ACC_OVERVIEW_METRIC_EVAL_RUNS, value: DASH, detail: ACC_OVERVIEW_NO_EVAL_RUNS };
    if (!summary && runningRun) {
      return { id: id('eval-runs'), title: ACC_OVERVIEW_METRIC_EVAL_RUNS, value: total.toLocaleString('en-US'), detail: ADK_EXP_STATUS_RUNNING };
    }
    const in7d = summary
      ? summary.runTimes.filter((t) => t >= cutoff).length
      : f.runs.filter((r) => r.at && Date.parse(r.at) >= cutoff).length;
    const latestAt = summary?.latest?.at ?? f.runs[0]?.at ?? '';
    const baseDetail =
      in7d > 0 ? (in7d === total ? ACC_OVERVIEW_RUNS_ALL_IN_7D : accOverviewRunsIn7d(in7d)) : latestAt ? accOverviewLastRun(relativeTime(latestAt, now)) : '';
    const scopeSuffix = (summary?.datasetCount ?? 0) > 1 ? ACC_OVERVIEW_ALL_DATASETS : '';
    const runningSuffix = runningRun ? ADK_EXP_STATUS_RUNNING : '';
    const detail = [baseDetail, scopeSuffix, runningSuffix].filter(Boolean).join(', ');
    return { id: id('eval-runs'), title: ACC_OVERVIEW_METRIC_EVAL_RUNS, value: total.toLocaleString('en-US'), detail: detail || '\u00a0' };
  };

  const bestStatus = (): Status => {
    if (summary?.best) {
      const bestFmt =
        summary.best.scoreFormat ??
        (summary.best.graded ? ({ kind: 'score', unit: null, scale: null } as const) : undefined);
      return {
        id: id('eval-best'),
        title: ACC_OVERVIEW_METRIC_BEST_SCORE,
        value: formatEvalSummaryScore(summary.best.score, bestFmt),
        detail: summary.best.datasetName || summary.best.name || '\u00a0',
      };
    }
    const scored = f.runs.filter((r) => r.state === 'COMPLETED' && r.counts.total > 0);
    const best = scored.reduce<(typeof scored)[number] | null>(
      (top, r) => (!top || r.counts.passed / r.counts.total > top.counts.passed / top.counts.total ? r : top),
      null,
    );
    if (best) {
      return {
        id: id('eval-best'),
        title: ACC_OVERVIEW_METRIC_BEST_SCORE,
        value: `${Math.round((best.counts.passed / best.counts.total) * 100)}%`,
        detail: accOverviewCases(best.counts.passed, best.counts.total, relativeTime(best.at, now)),
      };
    }
    return { id: id('eval-best'), title: ACC_OVERVIEW_METRIC_BEST_SCORE, value: DASH, detail: ACC_OVERVIEW_NO_EVAL_RUNS };
  };

  return [
    { key: 'eval-score', status: latestStatus(), route: ROUTES.DEV_TOOLS_ADK_EVAL_RUNS },
    { key: 'eval-runs', status: runsStatus(), route: ROUTES.DEV_TOOLS_ADK_EVAL_RUNS },
    { key: 'eval-best', status: bestStatus(), route: ROUTES.DEV_TOOLS_ADK_EVAL_RUNS },
  ];
}

/** Default KPI keys shown on an agent's Overview, keyed on the facts its rows currently carry. */
export function agentKpiDefaults(facts: OverviewFacts, mode: 'builder' | 'manager', totals?: KpiTotals): readonly string[] {
  const deployable = hasDeployableRow(facts.rows);
  const evals = hasEvalFacts(facts);
  const traces = hasTraceFacts(facts, totals);
  if (!deployable) {
    if (evals && traces) return ['eval-score', 'eval-runs', 'eval-best', 'requests'];
    if (evals) return ['eval-score', 'eval-runs', 'eval-best'];
    if (traces) return ['requests', 'errors', 'latency', 'tokens'];
    return [];
  }
  if (hasEndpoint(facts.rows) && hasEvals(facts.rows)) {
    return mode === 'manager'
      ? ['tokens', 'spend', 'active', 'eval-score']
      : ['active', 'errors', 'latency', 'eval-score'];
  }
  return KEY_METRICS_DEFAULTS_BY_MODE[mode];
}

export function agentKpiCatalog({ sources, totals, latencyReading, tokensReading, requestsReading, spendReading, latencyPending = false, prefix = 'agent-kpi', spendRows, metricsPending = false, signals, signalsPending = false, sourcesStatus, sourcesPending = false, sourcesErrored = false }: AgentKpiInput): KeyMetricsEntry[] {
  const id = (k: string) => `${prefix}-${k}`;
  const f = sources.facts;
  const deployable = hasDeployableRow(f.rows);
  const evals = hasEvalFacts(f);
  const traces = hasTraceFacts(f, totals);
  const metric = (core: string) => CORE_METRICS.find((m) => m.id === core)!;

  const withBasisHover = (s: Status, basis: string | undefined): Status => {
    if (s.value === DASH || s.hover || !basis) return s;
    const hover = provenanceHoverOf({ window: formatReadoutWindow('7d'), basis });
    return hover ? { ...s, hover } : s;
  };

  // No endpoint and no local repo: only show tiles backed by this entry's evals and/or traces, never deployment tiles.
  if (!deployable) {
    const out: KeyMetricsEntry[] = [];
    if (evals) {
      out.push(...evalKpiEntries(sources, id));
      for (const [key, core] of [['pass-rate', 'evaluate.pass-rate']] as const) {
        const m = metric(core);
        out.push({ key, status: statusOf(id(key), m.label, m.read(sources)), route: m.route });
      }
    }
    if (traces) {
      const traceSeries = seriesStatuses({ id, totals, nothingDeployed: false, latencyPending });
      const traceSource = traceSourceLabelOf(totals?.now?.source);
      out.push(
        { key: 'requests', status: withBasisHover(traceSeries.requests, traceSource), route: ROUTES.DEV_TOOLS_ADK_TRACES },
        { key: 'errors', status: withBasisHover(traceSeries.errors, traceSource), route: ROUTES.DEV_TOOLS_ADK_TRACES },
        { key: 'latency', status: latencyReading ? hubLatencyStatus(id('latency'), latencyReading) : withBasisHover(traceSeries.latency, traceSource), route: ROUTES.DEV_TOOLS_ADK_TRACES },
        { key: 'tokens', status: withBasisHover(traceSeries.tokens, traceSource), route: ROUTES.DEV_TOOLS_ADK_TRACES },
      );
    }
    return out;
  }

  const spend = spendOf(spendRows ?? f.rows);
  const serving = f.rows.filter(isServingRow);
  const localOnly = serving.length === 0 && !hasTraces(f.rows);
  const isLocalReading = Boolean(latencyReading && (latencyReading.basis.source === 'local' || latencyReading.env === 'local'));
  const hasLocalTurns = localOnly && ((totals?.now?.turns ?? 0) > 0 || isLocalReading);
  const series = seriesStatuses({ id, totals, nothingDeployed: localOnly && !hasLocalTurns, latencyPending });
  const seriesSourceLabel = hasLocalTurns ? ACC_BM_LOCAL_SESSIONS : traceSourceLabelOf(totals?.now?.source);
  const withSourceHover = (s: Status): Status => withBasisHover(s, seriesSourceLabel);
  const summary = (key: string) => sources.summaries?.find((m) => m.id === key && m.value !== undefined);
  const hasSummaryTraffic = (sources.summaries?.find((m) => m.id === 'requests')?.value ?? 0) > 0;
  const usableSummary = (key: 'tokens' | 'requests' | 'errors') => {
    const hit = summary(key);
    if (!hit) return undefined;
    if ((key === 'requests' || key === 'errors') && !hasSummaryTraffic && (hit.value ?? 0) === 0) return undefined;
    return hit;
  };
  /** A series card with no figure gives way to Monitoring's scorecard when that has one. */
  const orSummary = (key: 'tokens' | 'requests' | 'errors', s: Status): Status => {
    if (s.value !== DASH) return withSourceHover(s);
    // Monitoring's scorecard may still fill this card: wait for it.
    if (sources.summaries === undefined ? serving.length === 0 : !usableSummary(key)) return s;
    const fromSummary = statusOf(s.id, s.title, readSummary(sources, key));
    const hover =
      fromSummary.hover ??
      (fromSummary.value !== DASH ? provenanceHoverOf({ basis: ACC_BM_CLOUD_MONITORING }) : undefined);
    return { ...fromSummary, ...(hover ? { hover } : {}), change: undefined };
  };
  // Monitoring's spend is requests times a sample price: with no requests measured (`getMetrics` off the fixtures) it
  // reads $0.00 however many tokens the series counted, so it stands only on a non-zero figure, never beside zero
  // measured requests. A billing figure with no requests summary beside it still wins.
  const requestsZero = summary('requests')?.value === 0;
  const spendFigure = summary('spend');
  const spendSummary = !requestsZero && (spendFigure?.value ?? 0) > 0 ? spendFigure : undefined;
  const tokensCard = ((): Status => {
    const primary = orSummary('tokens', series.tokens);
    if (tokensReading && (primary.value === DASH || (primary.value === '0' && tokensReading.value > 0))) {
      const change = kpiChange(tokensReading.value, tokensReading.previous, 'pct');
      const sourceDetail =
        tokensReading.env === 'local'
          ? ACC_BM_LOCAL_SESSIONS
          : traceSourceLabelOf(tokensReading.basis.source);
      const basis = readingBasisText(tokensReading.basis, sourceDetail);
      const hover = basis ? provenanceHoverOf({ window: formatReadoutWindow('7d'), basis }) : undefined;
      return {
        id: id('tokens'),
        title: series.tokens.title,
        value: formatReadoutValue(tokensReading.value, 'tokens'),
        ...(change ? { change } : {}),
        ...(hover ? { hover } : {}),
      };
    }
    if (primary.value !== DASH) return primary;
    if (latencyPending) return { ...primary, detail: loadingLine };
    return primary;
  })();
  const spendCard = (() => {
    if (spendSummary) return statusOf(id('spend'), ACC_KM_SPEND, readSummary(sources, 'spend'));
    if (spend !== null) return spendStatus(id('spend'), spend, undefined, metricsPending);
    if (spendReading) {
      const isLocalSpend = spendReading.basis.source === 'local' || spendReading.env === 'local';
      const change =
        spendReading.previous !== null && spendReading.previous >= 0.01
          ? kpiChange(spendReading.value, spendReading.previous, 'pct')
          : undefined;
      const basis = readingBasisText(spendReading.basis, isLocalSpend ? ACC_BM_LOCAL_SESSIONS : undefined);
      const hover = basis ? provenanceHoverOf({ window: formatReadoutWindow('7d'), basis }) : undefined;
      return {
        id: id('spend'),
        title: spendReading.basis.kind === 'reported' ? ACC_KM_SPEND : ACC_KM_SPEND_ESTIMATED,
        value: formatReadoutValue(spendReading.value, 'usd'),
        ...(change ? { change } : {}),
        ...(hover ? { hover } : {}),
      };
    }
    if (sources.summaries === undefined || metricsPending || latencyPending) return spendStatus(id('spend'), null, undefined, true);
    if (totals?.now?.costUsd !== null && totals?.now?.costUsd !== undefined) return seriesSpendStatus({ id: id('spend'), totals });
    return spendStatus(id('spend'), null, undefined, false);
  })();
  // Prefer 7d Cloud Monitoring requests when measured, then the measured 7d trace series ("Turns, 7 days");
  // fall back to the 24h Monitoring scorecard only when the 7d series is unmeasured, titled and hovered honestly.
  const requestsCard = ((): Status => {
    if (requestsReading && requestsReading.basis.source === 'cloud_monitoring') {
      const change = kpiChange(requestsReading.value, requestsReading.previous, 'pct');
      const basis = readingBasisText(requestsReading.basis, ACC_BM_CLOUD_MONITORING);
      const hover = provenanceHoverOf({ window: formatReadoutWindow('7d'), basis });
      return {
        id: id('requests'),
        title: ACC_KM_REQUESTS,
        value: formatReadoutValue(requestsReading.value, 'count'),
        ...(change ? { change } : {}),
        ...(hover ? { hover } : {}),
      };
    }
    if (series.requests.value !== DASH) {
      return withSourceHover({ ...series.requests, title: ACC_KM_TURNS_7D });
    }
    const monRequests = usableSummary('requests');
    if (monRequests && (monRequests.value ?? 0) > 0) {
      const fromSummary = statusOf(id('requests'), ACC_KM_REQUESTS_24H, readSummary(sources, 'requests'));
      const detail = fromSummary.detail?.trim() ? fromSummary.detail : undefined;
      const hover =
        fromSummary.hover ??
        provenanceHoverOf({ window: formatReadoutWindow('1d'), basis: ACC_BM_CLOUD_MONITORING });
      return { ...fromSummary, detail, hover, change: undefined };
    }
    return orSummary('requests', series.requests);
  })();
  // Prefer the hub's fleet latency reading (`turn_latency_p95`, or Cloud Monitoring `latency_p95` when turn latency is
  // unmeasured), else trace-series (`totals.p95_ms`). Never falls back to the 24h Monitoring scorecard.
  const baseLatency = latencyReading ? hubLatencyStatus(id('latency'), latencyReading) : withSourceHover(series.latency);
  const latencyStatus =
    baseLatency.value === DASH && baseLatency.detail === ACC_KM_NO_TRAFFIC && hasSummaryTraffic
      ? { ...baseLatency, detail: ACC_KM_NO_TRACED_TURNS }
      : baseLatency;
  const hasVulnSource = hasVulnerabilitySources(sourcesStatus);
  const deployments = metric('ship.deployments');
  const entries: KeyMetricsEntry[] = [
    { key: 'tokens', status: tokensCard, route: ROUTES.DEV_TOOLS_ADK_MONITORING },
    {
      key: 'spend',
      status: spendCard,
      route: ROUTES.DEV_TOOLS_ADK_MONITORING,
    },
    { key: 'active', status: statusOf(id('active'), ACC_KM_ACTIVE, deployments.read(sources)), route: deployments.route },
    { key: 'incidents', status: agentIncidents(id('incidents'), f.agent, f.rows, signals, signalsPending, sourcesStatus, sourcesPending, sourcesErrored) },
    { key: 'requests', status: requestsCard, route: ROUTES.DEV_TOOLS_ADK_MONITORING },
    { key: 'errors', status: orSummary('errors', series.errors), route: ROUTES.DEV_TOOLS_ADK_MONITORING },
    { key: 'latency', status: latencyStatus, route: ROUTES.DEV_TOOLS_ADK_MONITORING },
    ...OURS.map(([key, core]): KeyMetricsEntry => {
      const m = metric(core);
      return { key, status: statusOf(id(key), m.label, m.read(sources)), route: m.route };
    }),
    ...(hasVulnSource || sourcesPending
      ? [{ key: 'vulnerabilities', status: agentVulnerabilities(id('vulnerabilities'), f.agent, signals, signalsPending, sourcesStatus, sourcesPending) }]
      : []),
    ...(hasEvals(f.rows) || (f.evalSummary?.runCount ?? 0) > 0 || f.runs.some((r) => r.state === 'RUNNING')
      ? evalKpiEntries(sources, id)
      : []),
  ];
  const taken = new Set([...entries.map((e) => e.key), ...SERIES_KEYS]);
  const extra = (sources.summaries ?? [])
    .filter((m) => !taken.has(m.id) && isMetricKey(m.id))
    .map((m): KeyMetricsEntry => ({ key: m.id, status: statusOf(id(m.id), m.label, readSummary(sources, m.id)), route: ROUTES.DEV_TOOLS_ADK_MONITORING }));
  return [...entries, ...extra];
}
