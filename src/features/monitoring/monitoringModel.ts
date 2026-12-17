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

// What Monitoring derives from the metrics response for its charts (UI kit
// Data Viz guide: the takeaway first, the evidence under it). Pure, so the
// numbers are tested: the error rate per bucket, the series each scorecard's
// sparkline draws, and the sentences under the chart titles.
import type { TraceSeriesDoc } from '../../hub/index.ts';
import type { MetricChart, MetricSummary, MetricsRange, MetricsResponse } from '../../platform/core/adkTypes.ts';
import type { MonitoringKpi } from './SummaryTile.tsx';
import { compactNumber } from '../../platform/core/format.ts';
import { fill } from '../../platform/shared/evalFormat.ts';
import { archetypesFor } from '../../archetypes/registry.ts';
import { vizOverSince, vizTone, type VizDirection, type VizTone } from '../../ui/shared/dataviz/viz.ts';
import { restTextOf } from '../../sdk/core/text/restText.ts';
import { provenanceHoverOf } from '../../platform/metrics/readout/provenanceHover.ts';
import type { StatusHover } from '../../platform/shared/calm/StatusCard.tsx';
import { formatMetricTime, formatMetricValue } from './MetricChartCard.tsx';
import {
  ACC_MON_KPI_COST,
  ACC_MON_KPI_COST_REPORTED,
  ACC_MON_KPI_TOKENS,
  ACC_MON_KPI_TURNS,
  ACC_MON_KPI_TURN_ERRORS,
  ACC_MON_KPI_TURN_LATENCY,
  ACC_MON_TRACE_SOURCE_BIGQUERY,
  ACC_MON_TRACE_SOURCE_CLOUD_TRACE,
  ACC_MON_TRACE_SOURCE_GCS,
  ACC_MON_TRACE_SOURCE_SERVED,
  ADK_METRICS_ALERT_LINE,
  ADK_METRICS_ERROR_PEAK,
  ADK_METRICS_ERROR_RATE,
  ADK_METRICS_ERRORS_OF_REQUESTS,
  ADK_METRICS_LATENCY_TAKEAWAY,
  ADK_METRICS_OVER_ALERT_SINCE,
  ADK_METRICS_PTS,
  ADK_METRICS_TOKENS_PER_REQUEST,
  ADK_METRICS_TOKEN_TAKEAWAY,
  ADK_METRICS_UNDER_ALERT,
  accMonKpiCostBasis,
  accMonKpiLatencyPeak,
  accMonKpiSource,
  accMonKpiTokensSplit,
  accMonKpiTurnsOf,
} from '../../copy.ts';

type Values = (number | undefined)[];

const seriesOf = (m: MetricsResponse, chart: string, name?: string): Values =>
  m.charts.find((c) => c.id === chart)?.series.find((s) => !name || s.name === name)?.points.map((p) => p.value) ?? [];

/** Each bucket's requests (2xx + 4xx + 5xx). */
export function requestTotals(m: MetricsResponse): Values {
  const series = m.charts.find((c) => c.id === 'requests')?.series ?? [];
  return (series[0]?.points ?? []).map((_, i) => {
    const vals = series.map((s) => s.points[i]?.value);
    return vals.every((v) => v === undefined) ? undefined : vals.reduce<number>((sum, v) => sum + (v ?? 0), 0);
  });
}

/** 5xx as a share of each bucket's requests; no value for a bucket with no traffic. */
export function errorRates(m: MetricsResponse): Values {
  const totals = requestTotals(m);
  const server = seriesOf(m, 'requests', '5xx');
  return totals.map((t, i) => (t ? (server[i] ?? 0) / t : undefined));
}

/** The error rate as a chart of its own, beside Requests: one tracked line, unit `ratio`. */
export function errorRateChart(m: MetricsResponse): MetricChart | null {
  const requests = m.charts.find((c) => c.id === 'requests');
  if (!requests?.series[0]) return null;
  const rates = errorRates(m);
  return {
    id: 'error-rate',
    title: ADK_METRICS_ERROR_RATE,
    unit: 'ratio',
    kind: 'lines',
    series: [{ name: ADK_METRICS_ERROR_RATE, color: 'error', points: requests.series[0].points.map((p, i) => ({ time: p.time, value: rates[i] })) }],
  };
}

/** Each bucket's total tokens across the `token-volume` chart's series (Prompt + Output), or null when absent. */
function tokenTotals(m: MetricsResponse): Values | null {
  const series = m.charts.find((c) => c.id === 'token-volume')?.series ?? [];
  if (!series.length || !series[0]?.points.length) return null;
  return series[0].points.map((_, i) => {
    const vals = series.map((s) => s.points[i]?.value);
    return vals.every((v) => v === undefined) ? undefined : vals.reduce<number>((sum, v) => sum + (v ?? 0), 0);
  });
}

/** The sparkline under each scorecard: requests, the error rate, p95, tokens, and spend. Sessions have no series. */
export function summarySpark(m: MetricsResponse, summary: MetricSummary): Values | null {
  switch (summary.id) {
    case 'requests':
      return requestTotals(m);
    case 'errors':
      return errorRates(m);
    case 'latency':
      return seriesOf(m, 'latency', 'p95');
    case 'tokens':
      return tokenTotals(m);
    case 'spend': {
      const tokens = tokenTotals(m);
      if (!tokens) return null;
      const totalTokens = m.summaries.find((s) => s.id === 'tokens')?.value;
      const totalSpend = summary.value ?? m.summaries.find((s) => s.id === 'spend')?.value;
      if (!totalTokens || totalSpend === undefined) return null;
      const usdPerToken = totalSpend / totalTokens;
      return tokens.map((t) => (t !== undefined ? Math.round(t * usdPerToken * 1000) / 1000 : undefined));
    }
    default:
      return null;
  }
}

/** Each bucket's start under a scorecard's sparkline (`summarySpark`): p95 reads the latency chart, tokens/spend read token-volume, the rest Requests. */
export function summarySparkTimes(m: MetricsResponse, summary: MetricSummary): string[] {
  const chartId = summary.id === 'latency' ? 'latency' : summary.id === 'tokens' || summary.id === 'spend' ? 'token-volume' : 'requests';
  const chart = m.charts.find((c) => c.id === chartId);
  return (chart?.series[0]?.points ?? []).map((p) => p.time);
}

export function tokenVolumeTakeaway(m: MetricsResponse): string {
  const totalTokens = m.summaries.find((s) => s.id === 'tokens')?.value;
  if (totalTokens === undefined) return '';
  return fill(ADK_METRICS_TOKEN_TAKEAWAY, { total: compactNumber(totalTokens) });
}

/**
 * A summary tile's line under its trend, at rest (the
 * figures stay; the window, method, price and sample data go in the hover card). It is built from typed values only:
 * Server errors' rate ("13.8% of requests", the tile's second figure) and Tokens per request ("3,000 per request", when
 * both totals exist and requests > 0). Every other tile has no line. The hub's `detail` never prints here: it goes to the
 * tile's hover card as sent (`summaryHoverOf`).
 */
export function summaryRestText(summary: MetricSummary, m: MetricsResponse): string {
  if (summary.id === 'errors' && summary.rate !== undefined && Number.isFinite(summary.rate)) {
    return restTextOf({ context: fill(ADK_METRICS_ERRORS_OF_REQUESTS, { rate: (summary.rate * 100).toFixed(1) }) });
  }
  if (summary.id === 'tokens' && summary.value !== undefined) {
    const requests = m.summaries.find((s) => s.id === 'requests')?.value;
    if (requests !== undefined && requests > 0) {
      return restTextOf({ context: fill(ADK_METRICS_TOKENS_PER_REQUEST, { rate: compactNumber(Math.round(summary.value / requests)) }) });
    }
  }
  return '';
}

/**
 * A summary tile's hover card, on its figure: the tile's title and the hub's `detail` as one bullet, as sent (the method,
 * the price, "sample data"; never parsed or split). No subtitle: the hub's line names its window, and the page's range
 * menu shows it (the window twice is noise; the Overview p95 card's precedent). A summary with no
 * `detail` has no fact to state, so no hover card (`provenanceHoverOf`).
 */
export function summaryHoverOf(summary: MetricSummary): StatusHover | undefined {
  if (!summary.detail?.trim()) return undefined;
  return provenanceHoverOf({ basis: summary.detail }, 'data-acc-summary-hovercard');
}


/** Server errors' change in points from the window before: a rise is bad news. */
export function errorRateDelta(summary: MetricSummary): { direction: VizDirection; tone: VizTone; amount: string } | null {
  if (summary.rate === undefined || summary.previousRate === undefined) return null;
  const pts = Math.round((summary.rate - summary.previousRate) * 1000) / 10;
  const direction: VizDirection = pts > 0 ? 'up' : pts < 0 ? 'down' : 'none';
  return { direction, tone: vizTone(direction, false), amount: fill(ADK_METRICS_PTS, { delta: Math.abs(pts).toFixed(1) }) };
}

const pct = (x: number) => formatMetricValue(x, 'ratio');

/** The error-rate chart's reference line: the agent's alert policy, when it has one. */
export const alertReference = (threshold: number | undefined) =>
  threshold === undefined ? undefined : { value: threshold, label: fill(ADK_METRICS_ALERT_LINE, { threshold: pct(threshold) }), overIsBad: true };

function errorPeakIndex(chart: MetricChart): number {
  const values = (chart.series[0]?.points ?? []).map((p) => p.value);
  let peak = -1;
  values.forEach((v, i) => {
    if (v !== undefined && (peak < 0 || v > (values[peak] ?? 0))) peak = i;
  });
  return peak;
}

/** Bucket index that the error-rate takeaway names, or undefined when reporting time over the alert. */
export function errorTakeawayMark(chart: MetricChart, threshold: number | undefined): number | undefined {
  const values = (chart.series[0]?.points ?? []).map((p) => p.value);
  if (threshold !== undefined && vizOverSince(values, threshold) !== null) return undefined;
  const peak = errorPeakIndex(chart);
  return peak < 0 ? undefined : peak;
}

/**
 * The error rate's takeaway: since when it has been over the alert, else its
 * peak and when (beside the alert when there is one).
 */
export function errorTakeaway(chart: MetricChart, range: MetricsRange, threshold: number | undefined): string {
  const points = chart.series[0]?.points ?? [];
  const values = points.map((p) => p.value);
  if (threshold !== undefined) {
    const since = vizOverSince(values, threshold);
    if (since !== null) return fill(ADK_METRICS_OVER_ALERT_SINCE, { threshold: pct(threshold), time: formatMetricTime(points[since].time, range) });
  }
  const peak = errorPeakIndex(chart);
  if (peak < 0) return '';
  const vars = { peak: pct(values[peak]!), time: formatMetricTime(points[peak].time, range) };
  return threshold !== undefined ? fill(ADK_METRICS_UNDER_ALERT, { ...vars, threshold: pct(threshold) }) : fill(ADK_METRICS_ERROR_PEAK, vars);
}

/** Latency's takeaway: the latest p95 against the range's typical p95 (Monitoring's own summary). */
export function latencyTakeaway(m: MetricsResponse): string {
  const p95 = seriesOf(m, 'latency', 'p95');
  const now = [...p95].reverse().find((v) => v !== undefined);
  const typical = m.summaries.find((s) => s.id === 'latency')?.value;
  if (now === undefined || typical === undefined) return '';
  return fill(ADK_METRICS_LATENCY_TAKEAWAY, { now: formatMetricValue(now, 'ms'), typical: formatMetricValue(typical, 'ms') });
}

export { summaryValue } from '../../platform/metrics/metricsModel.ts';
export { sampleDataHoverOf } from '../../platform/metrics/readout/provenanceHover.ts';

/** Every scorecard Monitoring shows for `app`: the hub's summaries, then its archetype modules' (`operate.kpis`). */
export function monitoringSummaries(app: string, m: MetricsResponse, isFixture: boolean): MetricSummary[] {
  const kpis = archetypesFor(app).modules.flatMap((mod) => mod.operate?.kpis ?? []);
  return [...m.summaries, ...kpis.flatMap((k) => k.summaries(app, m, isFixture))];
}

const traceSourceLabel = (source: string): string => {
  switch (source) {
    case 'cloud_trace':
      return ACC_MON_TRACE_SOURCE_CLOUD_TRACE;
    case 'bigquery':
      return ACC_MON_TRACE_SOURCE_BIGQUERY;
    case 'gcs':
      return ACC_MON_TRACE_SOURCE_GCS;
    case 'served':
      return ACC_MON_TRACE_SOURCE_SERVED;
    default:
      return source;
  }
};

/**
 * Trace-derived headline KPI tiles for Monitoring's top `TileGroup`.
 * Includes `Turns`, `Turn error rate`, and `Turn p95 latency` when no Cloud Monitoring summaries are present,
 * and `Tokens` + `Estimated cost` in both trace-only and dual-layer deployments (unless already provided by fixture summaries).
 */
export function traceKpiTiles(
  doc: TraceSeriesDoc | undefined,
  options: { hasCloudMetrics: boolean; existingSummaryIds: ReadonlySet<string>; alert?: number },
): MonitoringKpi[] {
  if (!doc || doc.source === 'local') return [];
  const turns = doc.buckets.reduce((n, b) => n + b.turns, 0);
  if (turns <= 0) return [];
  const errors = doc.buckets.reduce((n, b) => n + b.errors, 0);
  const sparkTimes = doc.buckets.map((b) => b.start);
  const sourceHover = accMonKpiSource(traceSourceLabel(doc.source));
  const out: MonitoringKpi[] = [];

  if (!options.hasCloudMetrics) {
    out.push({
      id: 'turns',
      title: ACC_MON_KPI_TURNS,
      value: turns.toLocaleString('en-US'),
      spark: doc.buckets.map((b) => b.turns),
      sparkTimes,
      sparkUnit: 'Turns',
      hover: provenanceHoverOf({ basis: sourceHover }, 'data-acc-summary-hovercard'),
    });

    const errRate = turns > 0 ? errors / turns : 0;
    const counts = accMonKpiTurnsOf(errors, turns);
    out.push({
      id: 'turn-errors',
      title: ACC_MON_KPI_TURN_ERRORS,
      value: formatMetricValue(errRate, 'ratio'),
      rest: restTextOf({ context: counts }),
      spark: doc.buckets.map((b) => (b.turns > 0 ? b.errors / b.turns : undefined)),
      sparkTimes,
      sparkUnit: 'ratio',
      alert: options.alert,
      overIsBad: true,
      hover: provenanceHoverOf({ counts, basis: sourceHover }, 'data-acc-summary-hovercard'),
    });

    const p95s = doc.buckets.flatMap((b) => (b.p95_ms === null ? [] : [b.p95_ms]));
    const latestP95 = p95s.length ? p95s[p95s.length - 1] : undefined;
    const peakP95 = p95s.length ? Math.max(...p95s) : undefined;
    const latestFormatted = latestP95 !== undefined ? formatMetricValue(latestP95, 'ms') : undefined;
    const peakFormatted = peakP95 !== undefined ? formatMetricValue(peakP95, 'ms') : undefined;
    out.push({
      id: 'turn-latency',
      title: ACC_MON_KPI_TURN_LATENCY,
      value: latestFormatted ?? '\u2013',
      rest:
        peakFormatted && latestFormatted && peakFormatted !== latestFormatted
          ? restTextOf({ context: accMonKpiLatencyPeak(peakFormatted) })
          : '',
      spark: doc.buckets.map((b) => (b.p95_ms === null ? undefined : b.p95_ms)),
      sparkTimes,
      sparkUnit: 'ms',
      hover: provenanceHoverOf({ basis: sourceHover }, 'data-acc-summary-hovercard'),
    });
  }

  if (doc.tokens && !options.existingSummaryIds.has('tokens')) {
    const input = doc.buckets.reduce((n, b) => n + (b.input_tokens ?? 0), 0);
    const output = doc.buckets.reduce((n, b) => n + (b.output_tokens ?? 0), 0);
    const total = input + output;
    out.push({
      id: 'tokens',
      title: ACC_MON_KPI_TOKENS,
      value: compactNumber(total),
      rest: restTextOf({ context: accMonKpiTokensSplit(compactNumber(input), compactNumber(output)) }),
      spark: doc.buckets.map((b) =>
        b.input_tokens === null && b.output_tokens === null ? undefined : (b.input_tokens ?? 0) + (b.output_tokens ?? 0),
      ),
      sparkTimes,
      sparkUnit: 'tokens',
      hover: provenanceHoverOf(
        { counts: accMonKpiTokensSplit(input.toLocaleString('en-US'), output.toLocaleString('en-US')), basis: sourceHover },
        'data-acc-summary-hovercard',
      ),
    });
  }

  const hasCost = doc.buckets.some((b) => typeof b.cost_usd === 'number' && Number.isFinite(b.cost_usd));
  if (hasCost && !options.existingSummaryIds.has('spend')) {
    const totalCost = doc.buckets.reduce(
      (n, b) => n + (typeof b.cost_usd === 'number' && Number.isFinite(b.cost_usd) ? b.cost_usd : 0),
      0,
    );
    const reported = doc.cost?.source === 'reported';
    const priced = doc.cost?.priced_turns ?? turns;
    const totalCount = priced + (doc.cost?.unpriced_turns ?? 0);
    out.push({
      id: 'cost',
      title: reported ? ACC_MON_KPI_COST_REPORTED : ACC_MON_KPI_COST,
      value: formatMetricValue(totalCost, 'usd'),
      spark: doc.buckets.map((b) => (typeof b.cost_usd === 'number' && Number.isFinite(b.cost_usd) ? b.cost_usd : undefined)),
      sparkTimes,
      sparkUnit: 'usd',
      hover: provenanceHoverOf(
        { basis: accMonKpiCostBasis(priced, totalCount, reported), coverage: sourceHover },
        'data-acc-summary-hovercard',
      ),
    });
  }

  return out;
}
