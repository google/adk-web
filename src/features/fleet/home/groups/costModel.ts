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
 * Group 2 (`Cost & usage`) model backed by `fleet-metrics/v1` (`spend` flow, `spend_mtd` stock)
 * and `signals/v1` (`budget.breach` / `spend.spike`). Retires "Run spend" and "Spend to date"
 * headline labels and deletes all `details`-label parsing (`spendOf`, `agentBudgetUsd`).
 */
import {
  ACC_AGENT_STAT_NONE,
  ACC_COST_F_BREACHES,
  ACC_COST_F_SPEND,
  ACC_COST_F_SPIKES,
  ACC_COST_NO_BUDGETS,
  ACC_COST_NO_SPEND,
  ACC_DETAIL_LIMITS,
  ACC_DETAIL_SPIKES,
  ACC_HUB_FOOTER_NONE,
  ACC_MGR_COST_MODEL_OTHER,
  ACC_MGR_SUB_ONE_PCT,
  ACC_MGR_COST_MODEL_UNKNOWN,
  accStageAcrossTeams,
} from '../../../../copy.ts';
import {
  ACC_MM_COST_F_MTD,
  ACC_MM_COST_F_SPEND_TREND,
  ACC_MM_COST_MTD_TITLE,
  ACC_MM_COST_NO_BREACHES,
  ACC_MM_COST_NO_MTD,
  ACC_MM_COST_NO_SPEND,
  ACC_MM_COST_NO_SPIKES,
  ACC_MM_COST_SPEND_TITLE,
  accMmCostFooter,
  accMmCostFooterPartial,
  accMmCostMtdFooter,
  accMmFoldedCost,
  accMmTokensCacheCaption,
} from '../../../../copy/managerMetrics.ts';
import type {
  FleetMetric,
  FleetMetricBreakdownRow,
  FleetMetricsRange,
  MetricBasis,
  MetricCoverage,
  SignalRecord,
} from '../../../../hub/types.ts';
import type { Status, StatusFooterChartPoint } from '../../../../platform/shared/calm/StatusCard.tsx';
import {
  formatReadoutBasis,
  formatReadoutCoverage,
  formatReadoutValue,
  formatReadoutVsPrior,
  formatReadoutWindow,
  hasExplicitBasis,
  metricProvenanceOf,
  provenanceHoverOf,
} from '../../../../platform/metrics/readout/index.ts';
import { kpiChange } from '../../../../platform/metrics/fleetKpis.ts';
import { ROUTES } from '../../../../routes.ts';
import { restTextOf } from '../../../../sdk/core/text/restText.ts';
import { isServingRow } from '../../../../platform/fleet/fleetFacts.ts';
import type { TelemetryBreakdownItem } from '../../../../platform/views/viewTelemetry.ts';
import type { ManagerBarItem } from '../../manager/ManagerParts.tsx';
import { agentTeamOf, formatUsd } from '../../manager/managerModel.ts';
import { overBudgetSignals, spendSpikeSignals } from '../../manager/managerSignals.ts';
import type { ManagerHomeData } from '../managerHomeContext.tsx';
import type { ManagerDomainCardItem } from './ManagerDomainCardsSection.tsx';
import { unreported } from './unreported.ts';

export const COST_KPI_STORE_KEY = 'acc.managerHome.g2';
export const COST_DEFAULT_KEYS = ['spend', 'spend-mtd', 'spikes', 'tokens'] as const;

const UNMEASURED_BASIS: MetricBasis = {
  kind: 'unmeasured',
  source: 'catalog',
};

export interface CostMeasuredEntry {
  agent: string;
  model: string;
  spendUsd: number | null;
  spendMtdUsd: number | null;
  tokens: number | null;
  cacheHitPct: number | null;
  basis: MetricBasis;
  owner: string | null;
}

export interface CostBreachEntry {
  agent: string;
  spendMtdUsd: number | null;
  budgetUsd: number | null;
  title: string;
  reason: string;
  owner: string | null;
  signal: SignalRecord;
}

export interface UsageSpikeEntry {
  agent: string;
  dayUsd: number | null;
  thresholdUsd: number | null;
  detail: string;
  owner: string | null;
  signal: SignalRecord;
}

export interface CostSummaryModel {
  measured: CostMeasuredEntry[];
  breaches: CostBreachEntry[];
  breachesMeasured: boolean;
  spikes: UsageSpikeEntry[];
  spikesMeasured: boolean;
  totalSpend: number | null;
  totalSpendMtd: number | null;
  spendBasis: MetricBasis;
  spendMtdBasis: MetricBasis;
  spendRange: FleetMetricsRange;
  items: ManagerDomainCardItem[];
  statuses: Map<string, Status>;
  modelBars: ManagerBarItem[];
  /** The same split as rows a custom module of Spend by model reads (`sectionBreakdowns`), largest first. */
  modelRows: TelemetryBreakdownItem[];
}

function numVal(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw === 'string' && raw.trim().length > 0) {
    const parsed = Number(raw);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function rowModelForAgent(data: ManagerHomeData, agent: string, traceModel?: string): string {
  const rows = data.scope.byAgent.get(agent) ?? [];
  for (const r of rows) {
    const m = r.model?.trim();
    if (m) return m;
  }
  if (traceModel?.trim()) return traceModel.trim();
  return ACC_MGR_COST_MODEL_UNKNOWN;
}

function cacheHitPctFromBreakdown(breakdown: readonly FleetMetricBreakdownRow[] | undefined): number | null {
  if (!breakdown?.length) return null;
  let cached = 0;
  let uncached = 0;
  let sawCached = false;
  for (const row of breakdown) {
    if (row.key === 'input') return null;
    if (row.value === null || !Number.isFinite(row.value) || row.value < 0) continue;
    if (row.key === 'cached_input') {
      cached += row.value;
      sawCached = true;
    } else if (row.key === 'uncached_input') {
      uncached += row.value;
    }
  }
  const totalInput = cached + uncached;
  if (!sawCached || totalInput <= 0) return null;
  return Math.round((cached / totalInput) * 100);
}

function shortUtcDayLabel(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return iso;
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(ts);
}

function elapsedMonthDays(iso: string | undefined): number | null {
  if (!iso) return null;
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return null;
  const day = new Date(ts).getUTCDate();
  return day >= 1 ? day : null;
}

function kpiEntryAsChartStatus(
  data: ManagerHomeData,
  key: 'tokens' | 'requests',
  id: string,
): Status {
  const hit = data.kpis.find((e) => e.key === key);
  if (!hit || hit.status.value === ACC_AGENT_STAT_NONE) {
    return unreported({
      id,
      title: hit?.status.title ?? key,
      value: ACC_AGENT_STAT_NONE,
    });
  }
  const seriesVals = hit.status.series?.values.filter((v): v is number => v !== undefined) ?? [];
  const pts: StatusFooterChartPoint[] = seriesVals.map((v, idx) => ({
    label: hit.status.series?.points?.[idx] ?? String(idx + 1),
    value: v,
    tip: hit.status.series?.points?.[idx],
  }));
  const metric = data.fleetMetrics?.metrics.find((m) => m.id === key);
  const range = data.fleetMetrics?.range ?? '7d';
  const hover =
    hit.status.hover ??
    (metric && hasExplicitBasis(metric.basis)
      ? provenanceHoverOf({ window: formatReadoutWindow(range), ...metricProvenanceOf(metric, range) })
      : undefined);
  const cacheHitPct = key === 'tokens' ? cacheHitPctFromBreakdown(metric?.breakdown) : null;
  const caption =
    cacheHitPct !== null
      ? restTextOf({ counts: [accMmTokensCacheCaption(cacheHitPct)] })
      : hit.status.change?.label ?? hit.status.detail ?? ACC_HUB_FOOTER_NONE;
  return {
    id,
    title: hit.status.title,
    value: hit.status.value,
    unit: hit.status.unit,
    change: hit.status.change,
    detail: hit.status.detail,
    ...(hover ? { hover } : {}),
    footerChart: {
      label: hit.status.series?.label ?? hit.status.title,
      kind: 'line',
      points: pts,
      caption,
      unreported: pts.length === 0,
    },
  };
}

function isLocalMetricEntry(entry: { target?: string | null; env?: string | null }): boolean {
  return entry.target === 'local' || entry.env === 'local';
}

function allowLocalForMetric(
  metric: FleetMetric | undefined,
  hasNonLocalAgents: boolean,
): boolean {
  return metric?.basis.source === 'local' || (!metric && !hasNonLocalAgents);
}

function buildMetricSummary(
  data: ManagerHomeData,
  metric: FleetMetric | undefined,
  metricKey: 'spend' | 'spend_mtd',
  allowLocal: boolean,
): {
  total: number | null;
  basis: MetricBasis;
  coverage: MetricCoverage;
} {
  const fleetMetrics = data.fleetMetrics;
  const scoped = Boolean(data.scope.team);
  const listedScope = scoped || data.scope.byAgent.size > 0 ? new Set(data.scope.byAgent.keys()) : null;
  if (!fleetMetrics) {
    return {
      total: null,
      basis: UNMEASURED_BASIS,
      coverage: { measured: 0, in_scope: data.scope.byAgent.size },
    };
  }
  if (scoped) {
    const allowed = new Set(data.scope.byAgent.keys());
    const matching = fleetMetrics.agents.filter(
      (a) =>
        allowed.has(a.agent) &&
        (allowLocal || !isLocalMetricEntry(a)) &&
        a.values[metricKey]?.value !== null &&
        a.values[metricKey]?.value !== undefined,
    );
    const total =
      matching.length > 0
        ? matching.reduce((sum, a) => sum + (a.values[metricKey]?.value ?? 0), 0)
        : null;
    const basis = matching[0]?.values[metricKey]?.basis ?? metric?.basis ?? UNMEASURED_BASIS;
    const measuredAgents = new Set(matching.map((a) => a.agent)).size;
    const servingAgents = [...data.scope.byAgent.values()].filter((rows) => rows.some(isServingRow)).length;
    return {
      total,
      basis,
      coverage: { measured: measuredAgents, in_scope: allowLocal ? allowed.size : servingAgents || allowed.size },
    };
  }
  if (metric) {
    return {
      total: metric.value,
      basis: metric.basis,
      coverage: metric.coverage,
    };
  }
  const agents = fleetMetrics.agents.filter(
    (a) =>
      (!listedScope || listedScope.has(a.agent)) &&
      (allowLocal || !isLocalMetricEntry(a)) &&
      a.values[metricKey]?.value !== null &&
      a.values[metricKey]?.value !== undefined,
  );
  const total = agents.length > 0 ? agents.reduce((sum, a) => sum + (a.values[metricKey]?.value ?? 0), 0) : null;
  const measuredAgents = new Set(agents.map((a) => a.agent)).size;
  return {
    total,
    basis: agents[0]?.values[metricKey]?.basis ?? UNMEASURED_BASIS,
    coverage: { measured: measuredAgents, in_scope: data.scope.byAgent.size || measuredAgents },
  };
}

export function buildCostModel(data: ManagerHomeData): CostSummaryModel {
  const { scope, fleetMetrics, signals } = data;
  const spendRange: FleetMetricsRange = fleetMetrics?.range ?? '7d';
  const spendMetric = fleetMetrics?.metrics.find((m) => m.id === 'spend');
  const spendMtdMetric = fleetMetrics?.metrics.find((m) => m.id === 'spend_mtd');

  const hasNonLocalAgents = (fleetMetrics?.agents ?? []).some((e) => !isLocalMetricEntry(e));
  const allowLocalSpend = allowLocalForMetric(spendMetric, hasNonLocalAgents);
  const allowLocalMtd = allowLocalForMetric(spendMtdMetric, hasNonLocalAgents);

  const spendSummary = buildMetricSummary(data, spendMetric, 'spend', allowLocalSpend);
  const mtdSummary = buildMetricSummary(data, spendMtdMetric, 'spend_mtd', allowLocalMtd);

  const agentScope = scope.team || scope.byAgent.size > 0 ? new Set(scope.byAgent.keys()) : null;
  const byAgentAccum = new Map<string, CostMeasuredEntry>();
  const agentTokenCacheAccum = new Map<
    string,
    { cached: number; uncached: number; hasCache: boolean; missingCache: boolean }
  >();

  const byModelFromHub = new Map<string, number>();
  const agentsWithHubByModel = new Set<string>();

  for (const entry of fleetMetrics?.agents ?? []) {
    if (agentScope && !agentScope.has(entry.agent)) continue;
    const isLocal = isLocalMetricEntry(entry);
    const s = !isLocal || allowLocalSpend ? (entry.values.spend?.value ?? null) : null;
    const mtd = !isLocal || allowLocalMtd ? (entry.values.spend_mtd?.value ?? null) : null;
    const tok = !isLocal || allowLocalSpend ? (entry.values.tokens?.value ?? null) : null;
    if (s === null && mtd === null) continue;
    const agentByModel = s !== null ? (entry.values.spend?.by_model ?? []) : [];
    for (const row of agentByModel) {
      if (row.value !== null && Number.isFinite(row.value) && row.value > 0) {
        const label = (row.label || row.key).trim();
        if (label) {
          byModelFromHub.set(label, (byModelFromHub.get(label) ?? 0) + row.value);
          agentsWithHubByModel.add(entry.agent);
        }
      }
    }
    const topTraceModel = agentByModel.find((row) => row.value !== null && row.value > 0)?.label;
    const basis =
      entry.values.spend?.basis ??
      entry.values.spend_mtd?.basis ??
      (spendSummary.basis.kind !== 'unmeasured' ? spendSummary.basis : mtdSummary.basis);
    if (!isLocal || allowLocalSpend) {
      const tokBd = entry.values.tokens?.breakdown;
      const accum = agentTokenCacheAccum.get(entry.agent) ?? {
        cached: 0,
        uncached: 0,
        hasCache: false,
        missingCache: false,
      };
      if (tokBd?.length) {
        const hasThreeWay = tokBd.some((r) => r.key === 'cached_input') && !tokBd.some((r) => r.key === 'input');
        if (hasThreeWay) {
          for (const row of tokBd) {
            if (row.value === null || !Number.isFinite(row.value) || row.value < 0) continue;
            if (row.key === 'cached_input') {
              accum.cached += row.value;
              accum.hasCache = true;
            } else if (row.key === 'uncached_input') {
              accum.uncached += row.value;
            }
          }
        } else if (tokBd.some((r) => r.key === 'input') || (tok !== null && tok > 0)) {
          accum.missingCache = true;
        }
      } else if (tok !== null && tok > 0) {
        accum.missingCache = true;
      }
      agentTokenCacheAccum.set(entry.agent, accum);
    }
    const cacheAccum = agentTokenCacheAccum.get(entry.agent);
    const computedCacheHitPct =
      cacheAccum &&
      cacheAccum.hasCache &&
      !cacheAccum.missingCache &&
      cacheAccum.cached + cacheAccum.uncached > 0
        ? Math.round((cacheAccum.cached / (cacheAccum.cached + cacheAccum.uncached)) * 100)
        : null;
    const prev = byAgentAccum.get(entry.agent);
    if (prev) {
      prev.spendUsd = s !== null ? (prev.spendUsd ?? 0) + s : prev.spendUsd;
      prev.spendMtdUsd = mtd !== null ? (prev.spendMtdUsd ?? 0) + mtd : prev.spendMtdUsd;
      prev.tokens = tok !== null ? (prev.tokens ?? 0) + tok : prev.tokens;
      prev.cacheHitPct = computedCacheHitPct;
      if (prev.model === ACC_MGR_COST_MODEL_UNKNOWN && topTraceModel) {
        prev.model = topTraceModel;
      }
    } else {
      byAgentAccum.set(entry.agent, {
        agent: entry.agent,
        model: rowModelForAgent(data, entry.agent, topTraceModel),
        spendUsd: s,
        spendMtdUsd: mtd,
        tokens: tok,
        cacheHitPct: computedCacheHitPct,
        basis,
        owner: scope.ownersByAgent.get(entry.agent) ?? null,
      });
    }
  }

  // Fallback to top breakdown rows when `agents[]` is empty (for compact fleet-metrics payloads).
  if (byAgentAccum.size === 0 && !scope.team && spendMetric?.breakdown?.length) {
    for (const row of spendMetric.breakdown) {
      if (row.value === null) continue;
      byAgentAccum.set(row.key, {
        agent: row.key,
        model: rowModelForAgent(data, row.key),
        spendUsd: row.value,
        spendMtdUsd: null,
        tokens: null,
        cacheHitPct: null,
        basis: row.basis ?? spendMetric.basis,
        owner: scope.ownersByAgent.get(row.key) ?? null,
      });
    }
  }

  const measured = [...byAgentAccum.values()].sort(
    (a, b) => (b.spendUsd ?? b.spendMtdUsd ?? 0) - (a.spendUsd ?? a.spendMtdUsd ?? 0) || a.agent.localeCompare(b.agent),
  );

  // Signals: Limit breaches (`budget.breach`) & Usage spikes (`spend.spike`).
  const allSignals = signals?.signals ?? [];
  const breachSignals = overBudgetSignals(allSignals, agentScope ?? undefined);
  const spikeSignalsList = spendSpikeSignals(allSignals, agentScope ?? undefined);

  const budgetSource = signals?.sources.find((s) => s.source === 'budget');
  const spikeSource = signals?.sources.find((s) => s.source === 'spend_spike');
  const breachesMeasured = Boolean(
    signals && (breachSignals.length > 0 || budgetSource?.status === 'ready'),
  );
  const spikesMeasured = Boolean(
    signals && (spikeSignalsList.length > 0 || spikeSource?.status === 'ready'),
  );

  const breaches: CostBreachEntry[] = breachSignals
    .map((sig) => ({
      agent: sig.agent,
      spendMtdUsd: numVal(sig.evidence?.value),
      budgetUsd: numVal(sig.evidence?.threshold),
      title: sig.title,
      reason: sig.reason,
      owner: scope.ownersByAgent.get(sig.agent) ?? null,
      signal: sig,
    }))
    .sort((a, b) => (b.spendMtdUsd ?? 0) - (a.spendMtdUsd ?? 0) || a.agent.localeCompare(b.agent));

  const spikes: UsageSpikeEntry[] = spikeSignalsList
    .map((sig) => ({
      agent: sig.agent,
      dayUsd: numVal(sig.evidence?.value),
      thresholdUsd: numVal(sig.evidence?.threshold),
      detail: sig.evidence?.detail ?? sig.title,
      owner: scope.ownersByAgent.get(sig.agent) ?? null,
      signal: sig,
    }))
    .sort((a, b) => (b.dayUsd ?? 0) - (a.dayUsd ?? 0) || a.agent.localeCompare(b.agent));

  // 1. Spend (range flow) card
  const spendBasisFormatted = formatReadoutBasis(spendSummary.basis);
  const spendCoverageText = formatReadoutCoverage(spendSummary.coverage);
  const spendWindowText = formatReadoutWindow(spendRange);
  const measuredWithSpend = measured.filter((e): e is CostMeasuredEntry & { spendUsd: number } => e.spendUsd !== null);
  const spendTotal = spendSummary.total;
  const topSpendSharePct =
    spendTotal && spendTotal > 0 && measuredWithSpend[0]
      ? Math.round((measuredWithSpend[0].spendUsd / spendTotal) * 100)
      : 0;
  const spendBarPoints: StatusFooterChartPoint[] = measuredWithSpend.slice(0, 8).map((e) => ({
    label: e.agent,
    value: e.spendUsd,
    tip: `${e.agent}: ${formatUsd(e.spendUsd)} (${formatReadoutBasis(e.basis).text})`,
    to: { route: ROUTES.DEV_TOOLS_ADK_FLEET_DETAIL, query: { app: '', tab: '', view: 'cost.spend', agent: e.agent } },
  }));
  const rawSpendSeries = !scope.team
    ? spendMetric?.series ?? []
    : (() => {
        const totals = new Map<string, number>();
        for (const entry of fleetMetrics?.agents ?? []) {
          if (agentScope && !agentScope.has(entry.agent)) continue;
          const isLocal = isLocalMetricEntry(entry);
          if (isLocal && !allowLocalSpend) continue;
          for (const pt of entry.values.spend?.series ?? []) {
            if (pt.value === null || !Number.isFinite(pt.value)) continue;
            totals.set(pt.start, (totals.get(pt.start) ?? 0) + pt.value);
          }
        }
        return [...totals.entries()]
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([start, value]) => ({ start, value }));
      })();
  const spendLinePoints: StatusFooterChartPoint[] = rawSpendSeries
    .filter((pt): pt is { start: string; value: number } => pt.value !== null && Number.isFinite(pt.value))
    .map((pt) => {
      const dateLabel = shortUtcDayLabel(pt.start);
      return {
        label: dateLabel,
        value: pt.value,
        tip: `${dateLabel}: ${formatUsd(pt.value)}`,
      };
    });
  const useSpendTrendLine = spendLinePoints.length >= 3;
  const spendMeasuredCount = measuredWithSpend.length || spendSummary.coverage.measured;
  const spendInScopeCount = spendSummary.coverage.in_scope;
  const spendFooterText =
    spendInScopeCount > 0 && spendMeasuredCount < spendInScopeCount
      ? accMmCostFooterPartial(spendMeasuredCount, spendInScopeCount, topSpendSharePct)
      : accMmCostFooter(spendMeasuredCount, topSpendSharePct);
  const spendChange =
    !scope.team && spendTotal !== null && spendMetric?.previous_value != null && spendMetric.previous_value >= 0.01
      ? kpiChange(spendTotal, spendMetric.previous_value, 'pct', undefined, formatReadoutVsPrior(spendRange))
      : undefined;
  // The basis, coverage and window go in the hover card, never under the figure; the prior
  // week's figure joins them when the hub's own fleet total is the figure.
  const spendPrior = !scope.team && spendMetric ? metricProvenanceOf(spendMetric, spendRange).prior : undefined;
  const spendHover = hasExplicitBasis(spendSummary.basis)
    ? provenanceHoverOf({
        window: spendWindowText,
        basis: spendBasisFormatted.text,
        coverage: spendCoverageText,
        prior: spendPrior,
        caveats: spendSummary.basis.caveats,
      })
    : undefined;
  const spendBase: Status = {
    id: 'acc-g2-spend',
    title: ACC_MM_COST_SPEND_TITLE,
    value: spendTotal !== null ? formatReadoutValue(spendTotal, 'usd') : ACC_AGENT_STAT_NONE,
    ...(spendTotal !== null && spendChange ? { change: spendChange } : {}),
    hover: spendTotal !== null ? spendHover : undefined,
    footerChart: {
      label: useSpendTrendLine ? ACC_MM_COST_F_SPEND_TREND : ACC_COST_F_SPEND,
      kind: useSpendTrendLine ? 'line' : 'bars',
      points: useSpendTrendLine ? spendLinePoints : spendBarPoints,
      // The caption keeps the chart's counts; its basis is in the hover card.
      caption:
        spendTotal !== null
          ? restTextOf({ counts: [spendFooterText] })
          : ACC_MM_COST_NO_SPEND,
    },
  };
  const spendStatus: Status =
    spendTotal !== null
      ? spendBase
      : {
          ...unreported(spendBase),
          hover:
            spendMetric && hasExplicitBasis(spendSummary.basis)
              ? provenanceHoverOf({ basis: spendBasisFormatted.text, caveats: spendSummary.basis.caveats })
              : undefined,
          footerChart: {
            ...unreported(spendBase).footerChart!,
            caption: ACC_COST_NO_SPEND,
          },
        };

  // 2. Month to date (stock) card
  const mtdBasisFormatted = formatReadoutBasis(mtdSummary.basis);
  const mtdCoverageText = formatReadoutCoverage(mtdSummary.coverage);
  const measuredWithMtd = measured
    .filter((e): e is CostMeasuredEntry & { spendMtdUsd: number } => e.spendMtdUsd !== null)
    .sort((a, b) => b.spendMtdUsd - a.spendMtdUsd || a.agent.localeCompare(b.agent));
  const mtdTotal = mtdSummary.total;
  const topMtdSharePct =
    mtdTotal && mtdTotal > 0 && measuredWithMtd[0]
      ? Math.round((measuredWithMtd[0].spendMtdUsd / mtdTotal) * 100)
      : 0;
  const mtdPoints: StatusFooterChartPoint[] = measuredWithMtd.slice(0, 8).map((e) => ({
    label: e.agent,
    value: e.spendMtdUsd,
    tip: `${e.agent}: ${formatUsd(e.spendMtdUsd)} (${formatReadoutBasis(e.basis).text})`,
    to: { route: ROUTES.DEV_TOOLS_ADK_FLEET_DETAIL, query: { app: '', tab: '', view: 'cost.spend', agent: e.agent } },
  }));
  const mtdMeasuredCount = measuredWithMtd.length || mtdSummary.coverage.measured;
  const mtdInScopeCount = mtdSummary.coverage.in_scope;
  const elapsedDays = elapsedMonthDays(fleetMetrics?.end);
  const mtdFooterCount =
    mtdTotal !== null && mtdTotal > 0 && elapsedDays !== null
      ? accMmCostMtdFooter(formatReadoutValue(mtdTotal / elapsedDays, 'usd'), mtdMeasuredCount, mtdInScopeCount)
      : mtdInScopeCount > 0 && mtdMeasuredCount < mtdInScopeCount
        ? accMmCostFooterPartial(mtdMeasuredCount, mtdInScopeCount, topMtdSharePct)
        : accMmCostFooter(mtdMeasuredCount, topMtdSharePct);
  const mtdBase: Status = {
    id: 'acc-g2-spend-mtd',
    title: ACC_MM_COST_MTD_TITLE,
    value: mtdTotal !== null ? formatReadoutValue(mtdTotal, 'usd') : ACC_AGENT_STAT_NONE,
    // A stock names its window in its basis ("Estimated · month to date"), so the hover card has no subtitle.
    hover:
      mtdTotal !== null && hasExplicitBasis(mtdSummary.basis)
        ? provenanceHoverOf({ basis: mtdBasisFormatted.text, coverage: mtdCoverageText, caveats: mtdSummary.basis.caveats })
        : undefined,
    footerChart: {
      label: ACC_MM_COST_F_MTD,
      kind: 'bars',
      points: mtdPoints,
      caption:
        mtdTotal !== null
          ? restTextOf({ counts: [mtdFooterCount] })
          : ACC_MM_COST_NO_MTD,
    },
  };
  const mtdStatus: Status =
    mtdTotal !== null
      ? mtdBase
      : {
          ...unreported(mtdBase),
          // The hub's caveats say why it is missing ("not computed on the team instance yet").
          hover:
            spendMtdMetric && hasExplicitBasis(mtdSummary.basis)
              ? provenanceHoverOf({ basis: mtdBasisFormatted.text, reason: mtdSummary.basis.caveats?.join(' ') })
              : undefined,
          footerChart: {
            ...unreported(mtdBase).footerChart!,
            caption: ACC_MM_COST_NO_MTD,
          },
        };

  // 3. Usage spikes (`signals/v1` `spend.spike`)
  const spikeTeams = new Set(spikes.map((s) => agentTeamOf(scope.byAgent.get(s.agent) ?? [], []).label)).size;
  const spikesBase: Status = {
    id: 'acc-g2-spikes',
    title: ACC_DETAIL_SPIKES,
    value: spikes.length.toLocaleString('en-US'),
    detail: spikes.length > 0 ? accStageAcrossTeams(spikeTeams) : undefined,
    footer: {
      label: ACC_COST_F_SPIKES,
      kind: 'list',
      rows: spikes.slice(0, 3).map((s) => ({
        label: s.agent,
        value: s.dayUsd !== null ? formatUsd(s.dayUsd) : s.detail,
        tone: 'bad' as const,
        to: { route: ROUTES.DEV_TOOLS_ADK_FLEET_DETAIL, query: { app: '', tab: '', view: 'cost.spikes', agent: s.agent } },
      })),
      empty: ACC_MM_COST_NO_SPIKES,
    },
  };
  const spikesStatus = spikesMeasured ? spikesBase : unreported(spikesBase);

  // 4. Limit breaches (`signals/v1` `budget.breach`)
  const limitRows = breaches.slice(0, 3).map((b) => {
    const pct = b.spendMtdUsd !== null && b.budgetUsd && b.budgetUsd > 0 ? Math.round((b.spendMtdUsd / b.budgetUsd) * 100) : 100;
    return {
      label: b.agent,
      value: `${pct}%`,
      tone: 'bad' as const,
      to: { route: ROUTES.DEV_TOOLS_ADK_FLEET_DETAIL, query: { app: '', tab: '', view: 'cost.limits', agent: b.agent } },
    };
  });
  const rawLimitsStatus: Status = {
    id: 'acc-g2-limits',
    title: ACC_DETAIL_LIMITS,
    value: breaches.length.toLocaleString('en-US'),
    footer: {
      label: ACC_COST_F_BREACHES,
      kind: 'list',
      rows: limitRows,
      empty: ACC_MM_COST_NO_BREACHES,
    },
  };
  const limitsStatus: Status = breachesMeasured
    ? rawLimitsStatus
    : (() => {
        const base = unreported(rawLimitsStatus);
        return {
          ...base,
          footer: {
            ...base.footer!,
            empty: ACC_COST_NO_BUDGETS,
          },
        };
      })();

  const items: ManagerDomainCardItem[] = [
    { key: 'spend', view: 'cost.spend', status: spendStatus },
    { key: 'spend-mtd', view: 'cost.spend', status: mtdStatus },
    { key: 'spikes', view: 'cost.spikes', status: spikesStatus },
    { key: 'limits', view: 'cost.limits', status: limitsStatus },
    {
      key: 'tokens',
      view: 'kpis.tokens',
      status: kpiEntryAsChartStatus(data, 'tokens', 'acc-g2-tokens'),
    },
    {
      key: 'requests',
      view: 'kpis.requests',
      status: kpiEntryAsChartStatus(data, 'requests', 'acc-g2-requests'),
    },
  ];

  const statuses = new Map<string, Status>(items.map((item) => [item.key, item.status]));

  const byModel = new Map<string, number>();
  // Prefer hub-computed per-model spend from priced traces (`fleet-metrics/v1` `by_model`),
  // supplementing any remaining unattributed agents whose catalog `row.model` is known.
  if (!scope.team && spendMetric?.by_model?.length) {
    for (const row of spendMetric.by_model) {
      if (row.value !== null && Number.isFinite(row.value) && row.value > 0) {
        const label = (row.label || row.key).trim();
        if (label) byModel.set(label, (byModel.get(label) ?? 0) + row.value);
      }
    }
  } else if (byModelFromHub.size > 0) {
    for (const [model, spend] of byModelFromHub) byModel.set(model, spend);
  }
  if (byModel.size === 0) {
    for (const e of measuredWithSpend) {
      if (e.spendUsd > 0) {
        byModel.set(e.model, (byModel.get(e.model) ?? 0) + e.spendUsd);
      }
    }
  } else {
    let attributedSum = [...byModel.values()].reduce((sum, v) => sum + v, 0);
    for (const e of measuredWithSpend) {
      if (agentsWithHubByModel.has(e.agent) || e.spendUsd <= 0) continue;
      if (e.model === ACC_MGR_COST_MODEL_UNKNOWN) continue;
      if (spendTotal !== null && attributedSum + e.spendUsd > spendTotal + 1e-4) continue;
      byModel.set(e.model, (byModel.get(e.model) ?? 0) + e.spendUsd);
      attributedSum += e.spendUsd;
    }
  }
  const sortedModels = [...byModel.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const modelSum = sortedModels.reduce((s, [, v]) => s + v, 0);
  // When total spend exceeds attributed model spend (e.g. non-trace or unattributed spend),
  // include an explicit residual bar so shares sum to 100% of total spend.
  const barsSource: { model: string; spend: number; unattributed?: boolean }[] = [
    ...sortedModels.map(([model, spend]) => ({
      model,
      spend,
      ...(model === ACC_MGR_COST_MODEL_UNKNOWN ? { unattributed: true } : {}),
    })),
    ...(spendTotal !== null && modelSum > 0 && spendTotal - modelSum > 0.005
      ? [{ model: ACC_MGR_COST_MODEL_OTHER, spend: spendTotal - modelSum, unattributed: true }]
      : []),
  ];
  const topModel = Math.max(1e-9, ...barsSource.map((b) => b.spend));
  const grand = barsSource.reduce((s, b) => s + b.spend, 0) || 1;
  const modelBars: ManagerBarItem[] = barsSource.map(({ model, spend, unattributed }) => {
    const pct = (spend / grand) * 100;
    const pctLabel = spend > 0 && Math.round(pct) === 0 ? ACC_MGR_SUB_ONE_PCT : `${Math.round(pct)}%`;
    return {
      id: model,
      label: model,
      count: spend,
      total: topModel,
      value: `${formatUsd(spend)} (${pctLabel})`,
      ...(unattributed ? { unattributed: true } : {}),
    };
  });

  return {
    measured,
    breaches,
    breachesMeasured,
    spikes,
    spikesMeasured,
    totalSpend: spendTotal,
    totalSpendMtd: mtdTotal,
    spendBasis: spendSummary.basis,
    spendMtdBasis: mtdSummary.basis,
    spendRange,
    items,
    statuses,
    modelBars,
    modelRows: barsSource.map(({ model, spend }) => ({ label: model, value: spend, displayValue: formatUsd(spend) })),
  };
}

export function costGroupSummary(data: ManagerHomeData): string | null {
  const { totalSpend, totalSpendMtd, breaches } = buildCostModel(data);
  if (totalSpend === null && totalSpendMtd === null) return null;
  const spendText = totalSpend !== null ? formatReadoutValue(totalSpend, 'usd') : ACC_AGENT_STAT_NONE;
  const mtdText = totalSpendMtd !== null ? formatReadoutValue(totalSpendMtd, 'usd') : null;
  return accMmFoldedCost(spendText, mtdText, breaches.length);
}
