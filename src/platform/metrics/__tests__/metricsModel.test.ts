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

// What ACC draws from `metrics/v1` (metricsModel.ts): its own checks, where a row lands, the breakdown, one fleet's
// share and the table cells.
import { describe, expect, it } from 'vitest';
import type { MetricEntry, MetricsDoc } from '../../../hub/index.ts';
import { drawableMetrics, formatMetricValue, metricBreakdown, metricCell, metricColumns, metricTitle, narrowMetrics, rowMetrics } from '../metricsModel.ts';

const FLEET_A = 'p/z/c/ns-a';
const FLEET_B = 'p/z/c/ns-b';

const spend = (sources: MetricEntry['sources']): MetricEntry => ({
  id: 'spend',
  label: 'Spend',
  unit: 'usd',
  aggregate: 'sum',
  total: sources.reduce((sum, s) => sum + (s.total ?? 0), 0),
  sources,
});

const doc = (over: Partial<MetricsDoc> = {}): MetricsDoc => ({
  schema: 'metrics/v1',
  window: '7d',
  metrics: [
    spend([
      { extension: 'fleetx', label: 'Fleet X', fleet: FLEET_A, total: 10 },
      { extension: 'fleetx', label: 'Fleet X', fleet: FLEET_B, total: 2.8 },
      { extension: 'billing', label: 'Billing', fleet: null, total: 28.4 },
    ]),
    { id: 'spend_to_date', label: 'Spend to date', unit: 'usd', aggregate: 'latest', total: 9, sources: [{ extension: 'fleetx', label: 'Fleet X', fleet: FLEET_A, total: 9 }] },
  ],
  rows: [
    { agent: 'ivy', env: null, extension: 'fleetx', fleet: FLEET_A, values: { spend_to_date: 9 } },
    { agent: 'nightly', env: null, extension: 'fleetx', fleet: FLEET_A, values: { spend: 0.4 } },
    { agent: 'web', env: 'prod', extension: 'billing', fleet: null, values: { spend: 20 } },
    { agent: 'web', env: 'dev', extension: 'billing', fleet: null, values: { spend: 8.4 } },
  ],
  notes: [],
  ...over,
});

describe('metrics from extensions', () => {
  it('draws only known units and aggregates, one-line labels and finite values of 0 or more', () => {
    const raw = doc({
      metrics: [
        ...doc().metrics,
        { id: 'eur', label: 'Euros', unit: 'eur', aggregate: 'sum', total: 1, sources: [{ extension: 'x', label: 'X', fleet: null, total: 1 }] },
        { id: 'html', label: '<b>\nSpend</b>', unit: 'usd', aggregate: 'sum', total: 1, sources: [{ extension: 'x', label: 'X', fleet: null, total: 1 }] },
      ] as MetricEntry[],
      rows: [{ agent: 'ivy', env: null, extension: 'fleetx', fleet: FLEET_A, values: { spend_to_date: -1, spend: Number.NaN, eur: 3 } }],
    });

    const drawn = drawableMetrics(raw)!;

    expect(drawn.metrics.map((m) => m.id)).toEqual(['spend', 'spend_to_date']);
    expect(drawn.rows[0].values).toEqual({});
    expect(drawableMetrics({ schema: 'metrics/v1' } as unknown as MetricsDoc)).toBeNull();
  });

  it('counts a label in code points and drops control, bidi and zero-width characters, as core does', () => {
    const one = (label: string) => drawableMetrics(doc({ metrics: [{ ...doc().metrics[0], label }] }))!.metrics.length;

    expect(one('\u{1F4B0}'.repeat(40))).toBe(1);
    expect(one('\u{1F4B0}'.repeat(41))).toBe(0);
    for (const label of ['\u202eSpend', 'Sp\u200bend', '\u2066x\u2069', '\ufeffSpend', 'Sp\nend', '\ud800x']) expect(one(label)).toBe(0);
  });

  it('drops a value or total past the cap core keeps', () => {
    const drawn = drawableMetrics(
      doc({
        metrics: [{ ...doc().metrics[0], total: 1e16 }],
        rows: [{ agent: 'nightly', env: null, extension: 'fleetx', fleet: FLEET_A, values: { spend: 1e15 + 1 } }],
      }),
    )!;

    expect(drawn.metrics[0].total).toBeNull();
    expect(drawn.rows[0].values).toEqual({});
  });

  it("puts a fleet's row only on that extension's row in that fleet, and a fleetless row only on a core agent", () => {
    const d = doc();

    expect(rowMetrics(d, { agent: 'ivy', extension: 'fleetx', fleet: FLEET_A }).map((m) => [m.metric.id, m.value])).toEqual([['spend_to_date', 9]]);
    expect(rowMetrics(d, { agent: 'ivy', extension: 'fleetx', fleet: FLEET_B })).toEqual([]);
    expect(rowMetrics(d, { agent: 'ivy', extension: 'other', fleet: FLEET_A })).toEqual([]);
    expect(rowMetrics(d, { agent: 'ivy' })).toEqual([]);
    // A core agent known by name: its envs' sums added up; an extension row of the same name gets none of it.
    expect(rowMetrics(d, { agent: 'web' }).map((m) => m.value)).toEqual([28.4]);
    expect(rowMetrics(d, { agent: 'web', env: 'dev' }).map((m) => m.value)).toEqual([8.4]);
    expect(rowMetrics(d, { agent: 'web', extension: 'billing', fleet: FLEET_A })).toEqual([]);
  });

  it("breaks a total down by extension, adding up one extension's fleets, and narrows to one fleet's share", () => {
    const d = doc();

    expect(metricBreakdown(d.metrics[0])).toBe('Fleet X $12.80, Billing $28.40');
    const one = narrowMetrics(d, (s) => s.fleet === FLEET_B);
    expect(one.metrics.map((m) => [m.id, m.total])).toEqual([['spend', 2.8]]);
    expect(one.rows).toEqual([]);
  });

  it('titles a window metric with its window and a reading with its own label', () => {
    expect(metricTitle(doc().metrics[0], '7d')).toBe('Spend, 7 days');
    expect(metricTitle(doc().metrics[0], '24h')).toBe('Spend, 24 hours');
    expect(metricTitle(doc().metrics[1], '7d')).toBe('Spend to date');
    expect([formatMetricValue(1234.5, 'usd'), formatMetricValue(0.4, 'usd'), formatMetricValue(1_234_567, 'tokens'), formatMetricValue(3.25, 'seconds')]).toEqual([
      '$1,235',
      '$0.40',
      '1.2M',
      '3.3 s',
    ]);
  });

  it("fills the Spend column with a row's window value, else its running total marked to date", () => {
    const d = doc();

    expect(metricColumns(d).map((c) => [c.unit, c.title])).toEqual([['usd', 'Spend, 7 days']]);
    expect(metricCell(rowMetrics(d, { agent: 'nightly', extension: 'fleetx', fleet: FLEET_A }), 'usd', '7d')).toEqual({ text: '$0.40', value: 0.4, toDate: false, title: 'Spend, 7 days' });
    expect(metricCell(rowMetrics(d, { agent: 'ivy', extension: 'fleetx', fleet: FLEET_A }), 'usd', '7d')).toEqual({ text: '$9.00', value: 9, toDate: true, title: 'Spend to date' });
    expect(metricCell([], 'tokens', '7d')).toBeNull();
    expect(metricColumns(doc({ rows: [] }))).toEqual([]);
  });
});
