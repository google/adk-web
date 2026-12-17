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

// Monitoring's derived series and takeaways (monitoringModel.ts).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HttpHubClient, isFixtureTransport } from '../../../hub/index.ts';
import { createFakeHubClient } from '../../../hub/testing/createFakeHubClient.ts';
import type { MetricsResponse } from '../../../platform/core/adkTypes.ts';
import { alertReference, errorRateChart, errorRateDelta, errorRates, errorTakeaway, latencyTakeaway, monitoringSummaries, requestTotals, sampleDataHoverOf, summaryHoverOf, summaryRestText, summarySpark, tokenVolumeTakeaway } from '../monitoringModel.ts';

const times = ['2026-10-21T10:00:00Z', '2026-10-21T10:15:00Z', '2026-10-21T10:30:00Z', '2026-10-21T10:45:00Z'];
const pts = (values: (number | undefined)[]) => values.map((value, i) => ({ time: times[i], value }));

const metrics: MetricsResponse = {
  start: times[0],
  end: times[3],
  bucketSeconds: 900,
  summaries: [
    { id: 'requests', label: 'Requests', value: 400, unit: 'requests' },
    { id: 'errors', label: 'Server errors', value: 30, unit: 'requests', rate: 0.075, previousRate: 0.03 },
    { id: 'latency', label: 'p95 latency', value: 2000, unit: 'ms' },
  ],
  charts: [
    {
      id: 'requests',
      title: 'Requests',
      unit: 'requests',
      kind: 'bars',
      series: [
        { name: '2xx', color: 'success', points: pts([98, 0, 90, 85]) },
        { name: '4xx', color: 'warning', points: pts([1, 0, 2, 3]) },
        { name: '5xx', color: 'error', points: pts([1, 0, 8, 12]) },
      ],
    },
    { id: 'latency', title: 'Request latency', unit: 'ms', kind: 'lines', series: [{ name: 'p95', color: 'primary', points: pts([1800, 2000, 2100, 5200]) }] },
  ],
};

describe('monitoringModel', () => {
  it('derives the error rate per bucket, with no value where nothing was served', () => {
    expect(requestTotals(metrics)).toEqual([100, 0, 100, 100]);
    expect(errorRates(metrics)).toEqual([0.01, undefined, 0.08, 0.12]);
    const chart = errorRateChart(metrics)!;
    expect(chart.unit).toBe('ratio');
    expect(chart.series[0].points.map((p) => p.value)).toEqual([0.01, undefined, 0.08, 0.12]);
  });

  it('gives each scorecard the series its number summarizes', () => {
    expect(summarySpark(metrics, metrics.summaries[0])).toEqual([100, 0, 100, 100]);
    expect(summarySpark(metrics, metrics.summaries[2])).toEqual([1800, 2000, 2100, 5200]);
    expect(summarySpark(metrics, { id: 'sessions', label: 'Sessions', unit: 'sessions' })).toBeNull();
  });

  it('reads a rise in errors as bad news', () => {
    expect(errorRateDelta(metrics.summaries[1])).toEqual({ direction: 'up', tone: 'bad', amount: '4.5 pts' });
    expect(errorRateDelta({ ...metrics.summaries[1], rate: 0.01 })?.tone).toBe('good');
    expect(errorRateDelta(metrics.summaries[0])).toBeNull();
  });

  it('says since when the error rate has been over the alert, else its peak', () => {
    const chart = errorRateChart(metrics)!;
    expect(errorTakeaway(chart, '1d', 0.05)).toMatch(/^Over the 5% alert since /);
    expect(errorTakeaway(chart, '1d', 0.2)).toMatch(/^Under the 20% alert; peak 12% at /);
    expect(errorTakeaway(chart, '1d', undefined)).toMatch(/^Peak 12% at /);
    expect(alertReference(0.05)).toEqual({ value: 0.05, label: 'Alert 5%', overIsBad: true });
    expect(alertReference(undefined)).toBeUndefined();
  });

  it('compares the latest p95 with the typical one', () => {
    expect(latencyTakeaway(metrics)).toBe('p95 is 5.2 s now, against 2 s typical');
  });
});

describe("a summary tile's rest line and hover card (`[provenance in hover]`, Phil's decision 5 (b), 2026-11-24)", () => {
  const response = (summaries: MetricsResponse['summaries']): MetricsResponse => ({ start: '', end: '', bucketSeconds: 900, summaries, charts: [] });
  const requests = { id: 'requests', label: 'Requests', value: 12_400, unit: 'requests' };
  const errors = { id: 'errors', label: 'Server errors', value: 1_703, unit: 'requests', rate: 0.1377, detail: '13.8% of requests, last 24 hours' };
  const tokens = { id: 'tokens', label: 'Tokens', value: 37_200_000, unit: 'count', detail: '3,000 per request · sample data' };
  const latency = { id: 'latency', label: 'p95 latency', value: 1_100, unit: 'ms', detail: 'median of buckets, last 24 hours' };
  const spend = { id: 'spend', label: 'Estimated spend', value: 22.28, unit: 'usd', detail: '$0.60/1M tokens · sample data' };

  it('builds the rest line from typed values only, never from the hub detail', () => {
    const m = response([requests, errors, latency]);
    expect(summaryRestText(errors, m)).toBe('13.8% of requests');
    expect(summaryRestText(tokens, m)).toBe('3,000 per request');
    expect(summaryRestText(latency, m)).toBe('');
    expect(summaryRestText(spend, m)).toBe('');
    expect(summaryRestText(requests, m)).toBe('');
    // Tokens per request needs both totals and some requests.
    expect(summaryRestText(tokens, response([]))).toBe('');
    expect(summaryRestText(tokens, response([{ ...requests, value: 0 }]))).toBe('');
  });

  it('puts the hub detail in the hover card as sent, with no window subtitle (the hub line names it)', () => {
    const hover = summaryHoverOf(spend);
    expect(hover?.meta).toBeUndefined();
    expect(hover?.bullets?.map((b) => b.text)).toEqual(['$0.60/1M tokens · sample data']);
    expect(summaryHoverOf(errors)?.bullets?.map((b) => b.text)).toEqual(['13.8% of requests, last 24 hours']);
    expect(summaryHoverOf(requests)).toBeUndefined();
  });

  it('says "Sample data" in the hover card of a demo figure whose rest line keeps its count', () => {
    const hover = sampleDataHoverOf('data-test-card');
    expect(hover?.bullets?.map((b) => b.text)).toEqual(['Sample data']);
    expect(hover?.marker).toBe('data-test-card');
    expect(tokenVolumeTakeaway(response([requests, tokens]))).toMatch(/^[\d.]+[KM]? tokens over range$/);
  });
});

describe('token and spend derivations read straight from the hub metrics response', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const tokensSummary = { id: 'tokens', label: 'Tokens', value: 930_000, unit: 'count' };
  const spendSummary = { id: 'spend', label: 'Estimated spend', value: 0.558, unit: 'usd' };
  const metricsWithTokens: MetricsResponse = {
    ...metrics,
    summaries: [...metrics.summaries, tokensSummary, spendSummary],
    charts: [
      ...metrics.charts,
      {
        id: 'token-volume',
        title: 'Token volume',
        unit: 'count',
        kind: 'bars',
        series: [
          { name: 'Prompt', color: 'primary', points: pts([223_200, 0, 223_200, 223_200]) },
          { name: 'Output', color: 'tertiary', points: pts([86_800, 0, 86_800, 86_800]) },
        ],
      },
    ],
  };

  it('returns null/empty when the metrics response carries no token or spend data (HTTP and scenario hubs)', () => {
    for (const client of [new HttpHubClient('/api/v1'), createFakeHubClient({ transport: 'http' })]) {
      expect(isFixtureTransport(client)).toBe(false);
      expect(summarySpark(metrics, tokensSummary)).toBeNull();
      expect(summarySpark(metrics, spendSummary)).toBeNull();
      expect(monitoringSummaries('billing_assistant', metrics, isFixtureTransport(client)).map((s) => s.id)).toEqual(['requests', 'errors', 'latency']);
      expect(tokenVolumeTakeaway(metrics)).toBe('');
    }
  });

  it('derives sparklines and takeaway from the response when present (OfflineHubClient)', () => {
    expect(summarySpark(metricsWithTokens, tokensSummary)).toEqual([310_000, 0, 310_000, 310_000]);
    expect(summarySpark(metricsWithTokens, spendSummary)).toEqual([0.186, 0, 0.186, 0.186]);
    expect(monitoringSummaries('billing_assistant', metricsWithTokens, true).map((s) => s.id)).toEqual([
      'requests',
      'errors',
      'latency',
      'tokens',
      'spend',
    ]);
    expect(tokenVolumeTakeaway(metricsWithTokens)).toBe('930K tokens over range');
  });
});
