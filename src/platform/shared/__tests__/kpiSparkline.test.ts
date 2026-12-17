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

// TraceSeriesDoc daily buckets build sparkline series on Key metrics cards when change is shown
// and at least 2 daily buckets exist.
import { describe, expect, it } from 'vitest';
import type { TraceSeriesBucket, TraceSeriesDoc } from '../../../hub/index.ts';
import { fleetKpiCatalog, kpiTotals, seriesStatuses, seriesTotals, type KpiSeries } from '../../metrics/fleetKpis.ts';

const bucket = (start: string, over: Partial<TraceSeriesBucket> = {}): TraceSeriesBucket => ({
  start,
  turns: 0,
  errors: 0,
  p50_ms: null,
  p95_ms: null,
  input_tokens: null,
  output_tokens: null,
  ...over,
});

const doc = (agent: string, env: string, buckets: TraceSeriesBucket[]): TraceSeriesDoc => ({
  schema: 'trace-series/v1',
  agent,
  env,
  source: 'cloud_trace',
  since: '2026-11-05T00:00:00Z',
  until: '2026-11-08T00:00:00Z',
  bucket_seconds: 86400,
  tokens: true,
  complete: true,
  buckets,
});

describe('fleet KPI sparklines from TraceSeriesDoc', () => {
  it('aggregates daily buckets across targets in kpiTotals', () => {
    const s1: KpiSeries = {
      target: { agent: 'a', env: 'prod' },
      now: doc('a', 'prod', [
        bucket('2026-11-06T00:00:00Z', { turns: 100, errors: 2, p95_ms: 400, input_tokens: 1000, output_tokens: 500 }),
        bucket('2026-11-07T00:00:00Z', { turns: 200, errors: 6, p95_ms: 600, input_tokens: 2000, output_tokens: 1000 }),
      ]),
      prior: doc('a', 'prod', [bucket('2026-11-05T00:00:00Z', { turns: 100, errors: 1, p95_ms: 300 })]),
    };
    expect(seriesTotals(s1.now)?.turns).toBe(300);
    const totals = kpiTotals([s1]);
    expect(totals.daily).toHaveLength(2);
    expect(totals.daily.map((b) => b.start)).toEqual(['2026-11-06T00:00:00Z', '2026-11-07T00:00:00Z']);
    expect(totals.daily.map((b) => b.turns)).toEqual([100, 200]);
  });

  it('attaches series on fleet & seriesStatuses cards that have both change and >=2 daily buckets', () => {
    const s: KpiSeries = {
      target: { agent: 'a', env: 'prod' },
      now: doc('a', 'prod', [
        bucket('2026-11-05T00:00:00Z', { turns: 100, errors: 1, p95_ms: 300, input_tokens: 1000, output_tokens: 500 }),
        bucket('2026-11-06T00:00:00Z', { turns: 150, errors: 3, p95_ms: 400, input_tokens: 1500, output_tokens: 500 }),
        bucket('2026-11-07T00:00:00Z', { turns: 200, errors: 4, p95_ms: 500, input_tokens: 2000, output_tokens: 1000 }),
      ]),
      prior: doc('a', 'prod', [
        bucket('2026-11-02T00:00:00Z', { turns: 100, errors: 1, p95_ms: 250, input_tokens: 800, output_tokens: 200 }),
      ]),
    };
    const rows = [
      { agent: 'a', env: 'prod', target: 'cloud_run' as const, where: 'acme', state: 'serving' as const, you_can: ['view' as const], stage: 'Prod' as const },
    ];
    const fleet = fleetKpiCatalog({ rows, series: [s], servingRows: 1, evals: null });
    const req = fleet.find((e) => e.key === 'requests')!.status;
    expect(req.change).toBeTruthy();
    expect(req.series?.values).toEqual([100, 150, 200]);
    expect(req.series?.points).toHaveLength(3);

    const agentCards = seriesStatuses({ id: (k) => `agent-${k}`, totals: kpiTotals([s]), nothingDeployed: false });
    expect(agentCards.errors.series?.values).toEqual([0.01, 0.02, 0.02]);
  });
});
