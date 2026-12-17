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

// Monitoring's turn charts read the selected deployment's `trace-series/v1`: the series renders, tokens show
// only when the source counts them, a capped read says so, an undeployed or idle agent gets an empty state, and the
// bucket follows the range inside the route's cap.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { MonitoringView } from '../../MonitoringView.tsx';
import type { MetricsRange } from '../../../../platform/core/adkTypes.ts';
import type { ReadQuery, TraceSeriesDoc } from '../../../../hub/index.ts';
import { createFakeHubClient } from '../../../../hub/testing/index.ts';
import { TURN_BUCKET, TURN_SERIES_MAX_BUCKETS, turnBucketCount, turnCharts, turnSeriesWindow } from '../turnSeries.ts';
import {
  getOperateHubClient,
  renderOperate,
  resetOperateBackend,
  withOperateClient,
  stubOperateBackend,
} from '../../../../platform/shared/__tests__/operateFixture.tsx';
import {
  ACC_KM_NO_LATENCY,
  ADK_METRICS_RANGE_7D,
  ACC_TURNS_READ_FAILED,
  ADK_PAGE_LOADING,
  ADK_TURNS_CHART_COST,
  ADK_TURNS_COST_ZERO,
  ADK_TURNS_EMPTY_TITLE,
  ADK_TURNS_NOT_READ_TITLE,
  ADK_TURNS_NOT_DEPLOYED_TITLE,
  ADK_TURNS_SERIES_COST,
} from '../../../../copy.ts';

const ID = 'adk-monitoring-turns';
const byId = (id: string) => document.getElementById(id);

const series = (patch: Partial<TraceSeriesDoc> = {}): TraceSeriesDoc => ({
  schema: 'trace-series/v1',
  agent: 'gear_advisor',
  env: 'run',
  source: 'cloud_trace',
  since: '2026-11-03T00:00:00Z',
  until: '2026-11-03T03:00:00Z',
  bucket_seconds: 3600,
  tokens: true,
  complete: true,
  buckets: [
    { start: '2026-11-03T00:00:00Z', turns: 4, errors: 1, p50_ms: 800, p95_ms: 2400, input_tokens: 1200, output_tokens: 300 },
    { start: '2026-11-03T01:00:00Z', turns: 0, errors: 0, p50_ms: null, p95_ms: null, input_tokens: 0, output_tokens: 0 },
    { start: '2026-11-03T02:00:00Z', turns: 6, errors: 0, p50_ms: 700, p95_ms: 1900, input_tokens: 1800, output_tokens: 420 },
  ],
  notes: [],
  ...patch,
});

const calls: { agent: string; query?: ReadQuery }[] = [];

/** The operate fixture's hub, answering `getTraceSeries` with `doc` and recording each query. */
function serveSeries(doc: TraceSeriesDoc | ((q?: ReadQuery) => TraceSeriesDoc)) {
  const base = getOperateHubClient();
  withOperateClient(
    createFakeHubClient({
      listAgents: base.listAgents.bind(base),
      getTraceSeries: async (agent, query) => {
        calls.push({ agent, query });
        return typeof doc === 'function' ? doc(query) : doc;
      },
    }),
  );
}

describe('Monitoring turn charts', () => {
  beforeEach(() => {
    calls.length = 0;
    stubOperateBackend();
  });
  afterEach(() => {
    cleanup();
    resetOperateBackend();
  });

  it('charts turns, errors, latency and tokens from the selected deployment', async () => {
    serveSeries(series());
    renderOperate('/agents/gear_advisor/monitoring', <MonitoringView />);
    await waitFor(() => expect(byId(`${ID}-chart-turns`)).toBeTruthy());
    expect(byId(`${ID}-chart-errors`)).toBeTruthy();
    expect(byId(`${ID}-chart-latency`)).toBeTruthy();
    expect(byId(`${ID}-chart-tokens`)).toBeTruthy();
    expect(byId(`${ID}-chart-turns`)!.textContent).toContain('10 turns');
    // No notes under the charts: no source, caveat or cost line.
    expect(byId(`${ID}-notes`)).toBeNull();
    expect(document.body.textContent).not.toContain('From Cloud Trace');
    // Turns is a card of the page's one board, first and full width, with its own grip.
    const board = byId('adk-monitoring-board')!;
    expect(byId(`${ID}-chart-turns`)!.closest('[data-acc-columns]')).toBe(board);
    expect(byId(`${ID}-chart-errors`)!.closest('[data-acc-columns]')).toBe(board);
    expect(board.querySelector('[data-acc-col="turns:turns"] [data-acc-col-grip]')).toBeTruthy();
    expect(byId(`${ID}-chart-turns`)!.className).toContain('rounded-es-small');
    expect(byId(`${ID}-chart-errors`)!.className).toContain('rounded-ss-small');
    expect(calls[0].agent).toBe('gear_advisor');
    expect(calls[0].query?.env).toBeTruthy();
    expect(calls[0].query?.bucket).toBe(TURN_BUCKET['1d'].flag);
  });

  it('leaves tokens out, with no note, when the source has no token counts', async () => {
    const doc = series({ tokens: false });
    doc.buckets = doc.buckets.map((b) => ({ ...b, input_tokens: null, output_tokens: null }));
    serveSeries(doc);
    renderOperate('/agents/gear_advisor/monitoring', <MonitoringView />);
    await waitFor(() => expect(byId(`${ID}-chart-turns`)).toBeTruthy());
    expect(byId(`${ID}-chart-tokens`)).toBeNull();
    expect(byId(`${ID}-notes`)).toBeNull();
  });

  it('keeps a capped read’s hub notes under Details, with no caveat line under the charts', async () => {
    serveSeries(series({ complete: false, notes: ['Read the newest 1000 traces; earlier buckets undercount.'] }));
    renderOperate('/agents/gear_advisor/monitoring', <MonitoringView />);
    await waitFor(() => expect(byId(`${ID}-chart-turns`)).toBeTruthy());
    expect(byId(`${ID}-notes`)).toBeNull();
    expect(byId(`${ID}-details`)!.textContent).toContain('newest 1000 traces');
  });

  it('keeps "No turns in this range" for a returned document with no turns, the raw notes only under Details', async () => {
    const raw = 'BigQuery trajectory query failed (Table-valued function not found: `123456789012.t.v1_trajectories_window`)';
    serveSeries(series({ buckets: [], notes: [raw] }));
    renderOperate('/agents/gear_advisor/monitoring', <MonitoringView />);
    await waitFor(() => expect(byId(`${ID}-empty`)).toBeTruthy());
    expect(byId(`${ID}-error`)).toBeNull();
    expect(byId(`${ID}-empty`)!.textContent).not.toContain('BigQuery');
    expect(byId(`${ID}-details`)!.tagName).toBe('DETAILS');
    expect(byId(`${ID}-details`)!.textContent).toContain(raw);
    expect(byId(`${ID}-notes`)).toBeNull();
  });

  it('says it could not read monitoring data when the read itself fails, with the reason only under Details', async () => {
    const base = getOperateHubClient();
    withOperateClient(
      createFakeHubClient({
        listAgents: base.listAgents.bind(base),
        getTraceSeries: async () => {
          throw new Error('BigQuery quota exceeded');
        },
      }),
    );
    renderOperate('/agents/gear_advisor/monitoring', <MonitoringView />);
    // The query retries a server error once, after a delay.
    await waitFor(() => expect(byId(`${ID}-error`)).toBeTruthy(), { timeout: 5000 });
    expect(byId(`${ID}-error`)!.textContent).toContain(ACC_TURNS_READ_FAILED);
    expect(byId(`${ID}-error`)!.textContent).not.toContain('BigQuery');
    expect(byId(`${ID}-error-retry`)).toBeTruthy();
    expect(byId(`${ID}-details`)!.textContent).toContain('BigQuery quota exceeded');
  });

  it('shows the not-deployed state for source: local', async () => {
    serveSeries(series({ source: 'local', buckets: [], tokens: false, notes: ['gear_advisor is not deployed.'] }));
    renderOperate('/agents/gear_advisor/monitoring', <MonitoringView />);
    await waitFor(() => expect(byId(`${ID}-not-deployed`)).toBeTruthy());
    expect(byId(`${ID}-not-deployed`)!.textContent).toContain(ADK_TURNS_NOT_DEPLOYED_TITLE);
    expect(byId(`${ID}-chart-turns`)).toBeNull();
  });

  it('shows the empty state when the range has no turns', async () => {
    const doc = series();
    doc.buckets = doc.buckets.map((b) => ({ ...b, turns: 0, errors: 0, p50_ms: null, p95_ms: null }));
    serveSeries(doc);
    renderOperate('/agents/gear_advisor/monitoring', <MonitoringView />);
    await waitFor(() => expect(byId(`${ID}-empty`)).toBeTruthy());
    expect(byId(`${ID}-empty`)!.textContent).toContain(ADK_TURNS_EMPTY_TITLE);
    expect(byId(`${ID}-chart-turns`)).toBeNull();
  });

  it('says "Not read yet", with a refresh, when a cut-short read counted no turns', async () => {
    const doc = series();
    doc.buckets = doc.buckets.map((b) => ({ ...b, turns: 0, errors: 0, p50_ms: null, p95_ms: null }));
    doc.complete = false;
    serveSeries(doc);
    renderOperate('/agents/gear_advisor/monitoring', <MonitoringView />);
    await waitFor(() => expect(byId(`${ID}-not-read`)).toBeTruthy());
    expect(byId(`${ID}-not-read`)!.textContent).toContain(ADK_TURNS_NOT_READ_TITLE);
    expect(byId(`${ID}-empty`)).toBeNull();
  });

  it('refetches with the bucket for a new range', async () => {
    serveSeries(series());
    renderOperate('/agents/gear_advisor/monitoring', <MonitoringView />);
    await waitFor(() => expect(byId(`${ID}-chart-turns`)).toBeTruthy());
    // The header's range menu replaced the segmented range.
    fireEvent.click(byId('adk-monitoring-range')!);
    fireEvent.click(await screen.findByText(ADK_METRICS_RANGE_7D));
    await waitFor(() => expect(calls.some((c) => c.query?.bucket === TURN_BUCKET['7d'].flag)).toBe(true));
  });

  it('renders the cost chart, with no provenance note, when doc.cost is present', async () => {
    const withCost = series({
      buckets: [
        { start: '2026-11-03T00:00:00Z', turns: 4, errors: 1, p50_ms: 800, p95_ms: 2400, input_tokens: 1200, output_tokens: 300, cost_usd: 0.48 },
        { start: '2026-11-03T01:00:00Z', turns: 0, errors: 0, p50_ms: null, p95_ms: null, input_tokens: 0, output_tokens: 0, cost_usd: null },
        { start: '2026-11-03T02:00:00Z', turns: 6, errors: 0, p50_ms: 700, p95_ms: 1900, input_tokens: 1800, output_tokens: 420, cost_usd: 0.76 },
      ],
      cost: {
        source: 'cloudbilling_catalog',
        snapshot: '2026-11-16',
        assumptions: 'GCP Cloud Billing list price, standard on-demand tier',
        fallback: true,
        priced_turns: 8,
        unpriced_turns: 2,
      },
    });
    serveSeries(withCost);
    renderOperate('/agents/gear_advisor/monitoring', <MonitoringView />);
    await waitFor(() => expect(byId(`${ID}-chart-cost`)).toBeTruthy());
    expect(byId(`${ID}-chart-cost`)!.textContent).toContain(ADK_TURNS_CHART_COST);
    expect(byId(`${ID}-chart-cost`)!.textContent).toContain('$1.24');
    // The takeaway keeps the priced share; the basis, snapshot and fallback footnote is gone.
    expect(byId(`${ID}-chart-cost`)!.textContent).toContain('8 of 10 turns priced');
    expect(byId(`${ID}-notes`)).toBeNull();
    expect(document.body.textContent).not.toContain('snapshot 2026-11-16');
  });

  it('shows loading and never shows an empty state while the turn series read is pending', async () => {
    const base = getOperateHubClient();
    withOperateClient(
      createFakeHubClient({
        listAgents: base.listAgents.bind(base),
        getTraceSeries: () => new Promise(() => {}),
      }),
    );
    renderOperate('/agents/gear_advisor/monitoring', <MonitoringView />);
    await waitFor(() =>
      expect(document.querySelector('[data-async-surface="adk-monitoring-turns"][data-async-state="loading"]')).toBeTruthy(),
    );
    expect(screen.getAllByRole('status', { name: ADK_PAGE_LOADING }).length).toBeGreaterThan(0);
    expect(byId(`${ID}-empty`)).toBeNull();
    expect(byId(`${ID}-not-deployed`)).toBeNull();
    expect(byId(`${ID}-not-read`)).toBeNull();
    expect(screen.queryByText(ADK_TURNS_EMPTY_TITLE)).toBeNull();
    expect(screen.queryByText(ADK_TURNS_NOT_DEPLOYED_TITLE)).toBeNull();
    expect(screen.queryByText(ADK_TURNS_NOT_READ_TITLE)).toBeNull();
  });
});


describe('turn series model', () => {
  it('picks a bucket per range inside the 1440-bucket cap', () => {
    const now = new Date('2026-11-03T12:34:56Z');
    expect(TURN_BUCKET['1h'].flag).toBe('5m');
    expect(TURN_BUCKET['1d'].flag).toBe('1h');
    expect(TURN_BUCKET['7d'].flag).toBe('1d');
    for (const range of ['1h', '6h', '1d', '7d', '30d'] as MetricsRange[]) {
      expect(turnBucketCount(range, now)).toBeLessThanOrEqual(TURN_SERIES_MAX_BUCKETS);
      expect(turnBucketCount(range, now)).toBeGreaterThan(1);
    }
    expect(turnSeriesWindow('1h', now)).toEqual({ since: '2026-11-03T11:34:56.000Z', until: '2026-11-03T12:34:56.000Z', bucket: '5m' });
  });

  it('keeps null percentiles and tokens as gaps, never zero', () => {
    const doc = series();
    const latency = turnCharts(doc, '1d').find((c) => c.chart.id === 'latency')!;
    expect(latency.chart.series.find((s) => s.name === 'p95')!.points[1].value).toBeUndefined();
    expect(turnCharts(series({ tokens: false }), '1d').some((c) => c.chart.id === 'tokens')).toBe(false);
  });

  it('plots Turn error rate at 0% calmly when every bucket has zero errors', () => {
    const doc = series();
    doc.buckets = doc.buckets.map((b) => ({ ...b, errors: 0 }));
    const errors = turnCharts(doc, '1d').find((c) => c.chart.id === 'errors')!;
    expect(errors.chart.kind).toBe('lines');
    expect(errors.chart.unit).toBe('ratio');
    expect(errors.chart.error).toBeUndefined();
    expect(errors.takeaway).toBe('0% turn error rate across 10 turns');
    expect(errors.chart.series[0].points.map((p) => p.value)).toEqual([0, undefined, 0]);
    expect(errors.formatReadout?.(1)).toMatch(/: no turns$/);
  });

  it('formats singular and plural counts in Turn error rate takeaway and readout', () => {
    const errors = turnCharts(series(), '1d').find((c) => c.chart.id === 'errors')!;
    expect(errors.takeaway).toBe('10% turn error rate (1 of 10 turns)');
    expect(errors.formatReadout?.(0)).toMatch(/: 25% \(1 of 4 turns\)$/);
    const oneTurnDoc = series({
      buckets: [{ start: '2026-11-03T00:00:00Z', turns: 1, errors: 1, p50_ms: 800, p95_ms: 800, input_tokens: 100, output_tokens: 50 }],
    });
    const single = turnCharts(oneTurnDoc, '1d').find((c) => c.chart.id === 'errors')!;
    expect(single.takeaway).toBe('100% turn error rate (1 of 1 turn)');
    expect(single.formatReadout?.(0)).toMatch(/: 100% \(1 of 1 turn\)$/);
  });

  it('says BigQuery records no latency, as Key metrics does, when it counted turns but timed none', () => {
    const doc = series({ source: 'bigquery' });
    doc.buckets = doc.buckets.map((b) => ({ ...b, p50_ms: null, p95_ms: null }));
    expect(turnCharts(doc, '1d').find((c) => c.chart.id === 'latency')!.chart.error).toBe(ACC_KM_NO_LATENCY);
    // Cloud Trace with a quiet range is a gap, not a reason.
    const quiet = series();
    quiet.buckets = quiet.buckets.map((b) => ({ ...b, p50_ms: null, p95_ms: null }));
    expect(turnCharts(quiet, '1d').find((c) => c.chart.id === 'latency')!.chart.error).toBeUndefined();
  });

  it('omits the cost chart when no bucket carries numeric cost_usd', () => {
    expect(turnCharts(series(), '1d').some((c) => c.chart.id === 'cost')).toBe(false);
    const nullCosts = series({
      buckets: series().buckets.map((b) => ({ ...b, cost_usd: null })),
    });
    expect(turnCharts(nullCosts, '1d').some((c) => c.chart.id === 'cost')).toBe(false);
  });

  it('builds an estimated list-price cost bar chart with gaps for null buckets and provenance notes', () => {
    const withCost = series({
      buckets: [
        { start: '2026-11-03T00:00:00Z', turns: 4, errors: 1, p50_ms: 800, p95_ms: 2400, input_tokens: 1200, output_tokens: 300, cost_usd: 0.48 },
        { start: '2026-11-03T01:00:00Z', turns: 0, errors: 0, p50_ms: null, p95_ms: null, input_tokens: 0, output_tokens: 0, cost_usd: null },
        { start: '2026-11-03T02:00:00Z', turns: 6, errors: 0, p50_ms: 700, p95_ms: 1900, input_tokens: 1800, output_tokens: 420, cost_usd: 0.76 },
      ],
      cost: {
        source: 'cloudbilling_catalog',
        snapshot: '2026-11-16',
        assumptions: 'GCP Cloud Billing list price, standard on-demand tier, USD/1M tokens',
        fallback: true,
        priced_turns: 8,
        unpriced_turns: 2,
      },
    });
    const charts = turnCharts(withCost, '1d');
    const cost = charts.find((c) => c.chart.id === 'cost')!;
    expect(cost).toBeTruthy();
    expect(cost.chart.title).toBe(ADK_TURNS_CHART_COST);
    expect(cost.chart.kind).toBe('bars');
    expect(cost.chart.unit).toBe('usd');
    expect(cost.chart.series[0].name).toBe(ADK_TURNS_SERIES_COST);
    expect(cost.chart.series[0].points.map((p) => p.value)).toEqual([0.48, undefined, 0.76]);
    expect(cost.takeaway).toContain('$1.24');
    expect(cost.takeaway).toContain('list price');
    expect(cost.takeaway).toContain('8 of 10 turns priced');

    const zeroCost = series({
      buckets: series().buckets.map((b) => ({ ...b, cost_usd: 0 })),
      cost: { source: 'cloudbilling_catalog', snapshot: '2026-11-16', priced_turns: 10, unpriced_turns: 0 },
    });
    const zeroChart = turnCharts(zeroCost, '1d').find((c) => c.chart.id === 'cost')!;
    expect(zeroChart.chart.error).toBe(ADK_TURNS_COST_ZERO);
    expect(zeroChart.takeaway).toContain('$0');
  });
});
