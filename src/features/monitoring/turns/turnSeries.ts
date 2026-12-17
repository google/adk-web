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

// The agent's own turns per time bucket, from `HubClient.getTraceSeries` (route 7b, `trace-series/v1`), drawn as
// Monitoring's turn charts. The hub buckets the turns; this file only picks the window and the bucket for a
// range and maps the buckets onto `AdkMetricChart`'s shape. No sample data: an undeployed agent answers `source: local`.
import type { TraceSeriesBucket, TraceSeriesDoc } from '../../../hub/index.ts';
import { resolveDeploymentScope } from '../../../platform/core/runtimeScope.ts';
import type { HubClient } from '../../../platform/query/index.ts';
import { compactNumber } from '../../../platform/core/format.ts';
import type { MetricChart, MetricsRange } from '../../../platform/core/adkTypes.ts';
import { fill } from '../../../platform/shared/evalFormat.ts';
import { VIZ_INK, VIZ_SERIES } from '../../../ui/shared/dataviz/viz.ts';
import { formatMetricTime, formatMetricValue } from '../MetricChartCard.tsx';
import {
  ACC_KM_NO_LATENCY,
  ADK_TURNS_CHART_COST,
  ADK_TURNS_CHART_ERROR_RATE,
  ADK_TURNS_CHART_TOKENS,
  ADK_TURNS_CHART_TURN_LATENCY,
  ADK_TURNS_CHART_TURNS,
  ADK_TURNS_COST_ZERO,
  ADK_TURNS_LATENCY_PEAK,
  ADK_TURNS_SERIES_COST,
  ADK_TURNS_SERIES_ERRORS,
  ADK_TURNS_SERIES_INPUT,
  ADK_TURNS_SERIES_OUTPUT,
  ADK_TURNS_SERIES_P50,
  ADK_TURNS_SERIES_P95,
  ADK_TURNS_SERIES_TURNS,
  ADK_TURNS_TOKENS_TOTAL,
  ADK_TURNS_TOTAL,
  TRACES_KPI_COST,
  accMonNoTrafficReadout,
  accMonRatioReadout,
  adkTurnsCostPartial,
  adkTurnsCostReportedPartial,
  adkTurnsCostReportedTotal,
  adkTurnsCostTotal,
  adkTurnsErrorRateSummary,
  adkTurnsZeroErrorRate,
} from '../../../copy.ts';

/** The route's bucket cap (`MAX_BUCKETS` in `cmd_trace_series.py`). */
export const TURN_SERIES_MAX_BUCKETS = 1440;

const RANGE_SECONDS: Record<MetricsRange, number> = {
  '1h': 3600,
  '6h': 6 * 3600,
  '1d': 86400,
  '7d': 7 * 86400,
  '30d': 30 * 86400,
};

/** The bucket for each range: a dozen to a few dozen bars, far inside the cap. */
export const TURN_BUCKET: Record<MetricsRange, { flag: string; seconds: number }> = {
  '1h': { flag: '5m', seconds: 300 },
  '6h': { flag: '15m', seconds: 900 },
  '1d': { flag: '1h', seconds: 3600 },
  '7d': { flag: '1d', seconds: 86400 },
  '30d': { flag: '1d', seconds: 86400 },
};

/** The query for a range ending now: `since` and `until` as ISO-8601 and the bucket flag. */
export function turnSeriesWindow(range: MetricsRange, now: Date = new Date()): { since: string; until: string; bucket: string } {
  const until = new Date(Math.floor(now.getTime() / 1000) * 1000);
  const since = new Date(until.getTime() - RANGE_SECONDS[range] * 1000);
  return { since: since.toISOString(), until: until.toISOString(), bucket: TURN_BUCKET[range].flag };
}

/** Buckets the route returns for a range: whole buckets since the epoch covering `[since, until)`. */
export function turnBucketCount(range: MetricsRange, now: Date = new Date()): number {
  const { since, until } = turnSeriesWindow(range, now);
  const step = TURN_BUCKET[range].seconds * 1000;
  const first = Math.floor(Date.parse(since) / step) * step;
  return Math.ceil((Date.parse(until) - first) / step);
}

export const turnSeriesKey = (app: string, deploymentId: string | undefined, range: MetricsRange) =>
  ['adk', 'turn-series', app, deploymentId, range] as const;

/** One deployment's turn series over a range. */
export const readTurnSeries = (hub: HubClient, app: string, deploymentId: string, range: MetricsRange, signal?: AbortSignal): Promise<TraceSeriesDoc> => {
  const scope = resolveDeploymentScope(hub, app, deploymentId);
  return hub.getTraceSeries(
    app.split('__variant_')[0],
    { env: scope.env, ...(scope.resource ? { resource: scope.resource } : {}), ...turnSeriesWindow(range) },
    signal,
  );
};

export const totalTurns = (doc: TraceSeriesDoc) => doc.buckets.reduce((n, b) => n + b.turns, 0);

const points = (doc: TraceSeriesDoc, value: (b: TraceSeriesBucket) => number | null) =>
  doc.buckets.map((b) => {
    const v = value(b);
    return { time: b.start, value: v === null ? undefined : v };
  });

const sum = (doc: TraceSeriesDoc, value: (b: TraceSeriesBucket) => number | null) => doc.buckets.reduce((n, b) => n + (value(b) ?? 0), 0);

const formatTurnUsd = (v: number): string => {
  if (v === 0) return '$0';
  if (v >= 10_000) return `$${compactNumber(v)}`;
  if (v >= 100) return `$${Math.round(v).toLocaleString('en-US')}`;
  return v >= 0.01 ? `$${v.toFixed(2)}` : `$${v.toFixed(4)}`;
};

export interface TurnChart {
  chart: MetricChart;
  takeaway?: string;
  emphasis?: string;
  inks?: Record<string, string>;
  formatReadout?: (bucketIndex: number) => string | null;
}

/**
 * The series as charts: turns, turn error rate, p50 and p95 turn latency, and tokens only when the source counts
 * them (`tokens: false` is "no data", never zero). Turn error rate plots 0% as a calm baseline instead of an empty box.
 */
export function turnCharts(doc: TraceSeriesDoc, range: MetricsRange): TurnChart[] {
  const turns = totalTurns(doc);
  const errors = sum(doc, (b) => b.errors);
  const charts: TurnChart[] = [
    {
      chart: {
        id: 'turns',
        title: ADK_TURNS_CHART_TURNS,
        unit: ADK_TURNS_CHART_TURNS,
        kind: 'bars',
        series: [{ name: ADK_TURNS_SERIES_TURNS, color: 'primary', points: points(doc, (b) => b.turns) }],
      },
      takeaway: fill(ADK_TURNS_TOTAL, { total: compactNumber(turns) }),
      inks: { [ADK_TURNS_SERIES_TURNS]: VIZ_SERIES[1] },
    },
    {
      chart: {
        id: 'errors',
        title: ADK_TURNS_CHART_ERROR_RATE,
        unit: 'ratio',
        kind: 'lines',
        series: [{ name: ADK_TURNS_SERIES_ERRORS, color: 'error', points: points(doc, (b) => (b.turns > 0 ? b.errors / b.turns : null)) }],
      },
      emphasis: ADK_TURNS_SERIES_ERRORS,
      takeaway:
        errors === 0
          ? adkTurnsZeroErrorRate(compactNumber(turns), turns === 1)
          : adkTurnsErrorRateSummary(
              formatMetricValue(turns ? errors / turns : 0, 'ratio'),
              compactNumber(errors),
              compactNumber(turns),
              turns === 1,
            ),
      inks: { [ADK_TURNS_SERIES_ERRORS]: VIZ_INK.bad },
      formatReadout: (index: number) => {
        const b = doc.buckets[index];
        if (!b) return null;
        const time = formatMetricTime(b.start, range);
        if (b.turns <= 0) return accMonNoTrafficReadout(time, 'turns');
        return accMonRatioReadout(time, formatMetricValue(b.errors / b.turns, 'ratio'), b.errors, b.turns, 'turn', 'turns');
      },
    },
  ];
  const p95 = doc.buckets.reduce<TraceSeriesBucket | null>((top, b) => (b.p95_ms !== null && (top?.p95_ms ?? -1) < b.p95_ms ? b : top), null);
  charts.push({
    chart: {
      id: 'latency',
      title: ADK_TURNS_CHART_TURN_LATENCY,
      unit: 'ms',
      kind: 'lines',
      series: [
        { name: ADK_TURNS_SERIES_P50, color: 'secondary', points: points(doc, (b) => b.p50_ms) },
        { name: ADK_TURNS_SERIES_P95, color: 'primary', points: points(doc, (b) => b.p95_ms) },
      ],
      // BigQuery counts sessions, not timed turns (its p50 and p95 are null): a reason, as Key metrics says it, not "No data".
      ...(!p95 && doc.source === 'bigquery' && turns > 0 ? { error: ACC_KM_NO_LATENCY } : {}),
    },
    emphasis: ADK_TURNS_SERIES_P95,
    takeaway: p95 ? fill(ADK_TURNS_LATENCY_PEAK, { peak: formatMetricValue(p95.p95_ms!, 'ms'), time: formatMetricTime(p95.start, range) }) : undefined,
  });
  if (doc.tokens) {
    const input = sum(doc, (b) => b.input_tokens);
    const output = sum(doc, (b) => b.output_tokens);
    charts.push({
      chart: {
        id: 'tokens',
        title: ADK_TURNS_CHART_TOKENS,
        unit: ADK_TURNS_CHART_TOKENS,
        kind: 'bars',
        series: [
          { name: ADK_TURNS_SERIES_INPUT, color: 'secondary', points: points(doc, (b) => b.input_tokens) },
          { name: ADK_TURNS_SERIES_OUTPUT, color: 'primary', points: points(doc, (b) => b.output_tokens) },
        ],
      },
      takeaway: fill(ADK_TURNS_TOKENS_TOTAL, { input: compactNumber(input), output: compactNumber(output) }),
      inks: { [ADK_TURNS_SERIES_INPUT]: VIZ_SERIES[0], [ADK_TURNS_SERIES_OUTPUT]: VIZ_SERIES[1] },
    });
  }
  const hasCost = doc.buckets.some((b) => typeof b.cost_usd === 'number' && Number.isFinite(b.cost_usd));
  if (hasCost) {
    const cost = sum(doc, (b) => (typeof b.cost_usd === 'number' && Number.isFinite(b.cost_usd) ? b.cost_usd : null));
    const usdText = formatTurnUsd(cost);
    const meta = doc.cost;
    const reported = meta?.source === 'reported';
    const takeaway =
      meta && meta.unpriced_turns > 0
        ? (reported ? adkTurnsCostReportedPartial : adkTurnsCostPartial)(usdText, meta.priced_turns, meta.priced_turns + meta.unpriced_turns)
        : reported
          ? adkTurnsCostReportedTotal(usdText)
          : adkTurnsCostTotal(usdText);
    charts.push({
      chart: {
        id: 'cost',
        title: reported ? TRACES_KPI_COST : ADK_TURNS_CHART_COST,
        unit: 'usd',
        kind: 'bars',
        series: [
          {
            name: ADK_TURNS_SERIES_COST,
            color: 'primary',
            points: points(doc, (b) => (typeof b.cost_usd === 'number' && Number.isFinite(b.cost_usd) ? b.cost_usd : null)),
          },
        ],
        ...(cost === 0 ? { error: ADK_TURNS_COST_ZERO } : {}),
      },
      takeaway,
      inks: { [ADK_TURNS_SERIES_COST]: VIZ_SERIES[1] },
    });
  }
  return charts;
}
