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
 * A Key metrics card's detail lists every row behind its figure (the Tokens
 * view once showed 3 models while Cost showed more). The breakdown comes from the card's own read and window: its rows add up
 * to the figure, the footer's top three lead them, and Tokens by model names every model the serving fleet runs.
 */
import { describe, expect, it } from 'vitest';
import { ACC_SCALE_DETAIL_MODEL } from '../../../../../copy.ts';
import type { AgentRow } from '../../../../../hub/types.ts';
import { createFakeFleetHubClient } from '../../../../../hub/testing/createFakeHubClient.ts';
import { drawableMetrics } from '../../../../../platform/metrics/metricsModel.ts';
import { parseMoney } from '../../../../../platform/core/format.ts';
import {
  fleetKpiCatalog,
  hasTraceSource,
  isServingRow,
  kpiTargetsOf,
  kpiWindows,
  rowDetail,
  splitKpiSeries,
} from '../../../../../platform/metrics/fleetKpis.ts';
import type { KeyMetricsEntry } from '../../../../metrics/KeyMetricsSection.tsx';

const NOW = Date.parse('2026-11-16T12:00:00Z');

async function sampleCatalog(scenario: 'small' | 'growing' | 'enterprise') {
  const client = createFakeFleetHubClient({ scenario, now: NOW });
  const rows = (await client.listAgents()).rows;
  const { targets, total } = kpiTargetsOf(rows);
  const windows = kpiWindows(new Date(NOW));
  const series = await Promise.all(
    targets.map(async (target) => ({ target, ...splitKpiSeries(await client.getTraceSeries(target.agent, { env: target.env, ...windows.both }), windows) })),
  );
  const metrics = drawableMetrics(await client.getMetrics('7d'));
  return { rows, catalog: fleetKpiCatalog({ rows, series, servingRows: total, metrics }) };
}

const entry = (catalog: KeyMetricsEntry[], key: string) => catalog.find((e) => e.key === key)!;
const amountOf = (value: string) => {
  const m = /(-?[\d,]*\.?\d+)\s*([kKMB])?/.exec(value);
  return m ? Number(m[1].replace(/,/g, '')) * ({ k: 1e3, K: 1e3, M: 1e6, B: 1e9 }[m[2] ?? ''] ?? 1) : NaN;
};
/** Half the unit of the figure's last digit ("2.2B": 0.05B): how far a rounded figure may sit from its sum. */
const roundingOf = (value: string) => {
  const m = /(-?[\d,]*\.?(\d+))\s*([kKMB])?/.exec(value);
  if (!m) return 0;
  const decimals = m[1].includes('.') ? m[2].length : 0;
  return 0.5 * 10 ** -decimals * ({ k: 1e3, K: 1e3, M: 1e6, B: 1e9 }[m[3] ?? ''] ?? 1);
};

describe('Key metrics breakdowns', () => {
  for (const scenario of ['small', 'growing', 'enterprise'] as const) {
    it(`list every row behind each card on the ${scenario} fleet, the footer's rows first`, async () => {
      const { catalog } = await sampleCatalog(scenario);
      for (const key of ['tokens', 'spend', 'requests', 'errors', 'latency', 'ext-tokens']) {
        const e = entry(catalog, key);
        expect(e?.breakdown, key).toBeDefined();
        const rows = e.breakdown!.rows;
        const footer = e.status.footer?.rows ?? [];
        expect(rows.length, key).toBeGreaterThanOrEqual(footer.length);
        // The footer's rows are the breakdown's first: per agent the same names; per model the same models.
        if (e.breakdown!.by === 'agent' && key !== 'spend' && key !== 'ext-tokens') expect(rows.slice(0, footer.length).map((r) => r.label), key).toEqual(footer.map((r) => r.label));
        for (let i = 1; i < rows.length; i++) expect(rows[i - 1].amount, key).toBeGreaterThanOrEqual(rows[i].amount);
      }
      // Counts and sums add up to the figure (to the card's rounding).
      for (const key of ['tokens', 'spend', 'requests', 'ext-tokens']) {
        const e = entry(catalog, key);
        const sum = e.breakdown!.rows.reduce((s, r) => s + r.amount, 0);
        expect(Math.abs(sum - amountOf(e.status.value)), `${key}: ${e.status.value} vs ${sum}`).toBeLessThanOrEqual(Math.max(roundingOf(e.status.value), sum * 0.01));
      }
    });
  }

  it('names every model the serving fleet runs in Tokens by model, with how many of its agents the read reached', async () => {
    const { rows, catalog } = await sampleCatalog('enterprise');
    const tokens = entry(catalog, 'tokens').breakdown!;
    expect(tokens.by).toBe('model');
    expect(tokens.coverage!.read).toBeLessThan(tokens.coverage!.of);
    const fleetModels = new Set(rows.filter((r) => isServingRow(r) && hasTraceSource(r)).map((r: AgentRow) => rowDetail(r, [ACC_SCALE_DETAIL_MODEL])).filter(Boolean));
    expect(new Set(tokens.rows.map((r) => r.label))).toEqual(fleetModels);
    expect(fleetModels.size).toBeGreaterThan(3);
    for (const r of tokens.rows) {
      expect(r.read!).toBeLessThanOrEqual(r.agents!);
      if (r.read === 0) expect(r.amount).toBe(0);
    }
  });

  it("breaks Spend (7d) down by agent from the metric's own rows, so a model's agents add up to its footer row", async () => {
    const { catalog } = await sampleCatalog('enterprise');
    const spend = entry(catalog, 'spend');
    for (const f of spend.status.footer!.rows) {
      const ofModel = spend.breakdown!.rows.filter((r) => r.model === f.label).reduce((s, r) => s + r.amount, 0);
      expect(Math.abs(ofModel - parseMoney(f.value)!) / ofModel, f.label).toBeLessThan(0.01);
    }
  });
});
