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

// The Homes' Key metrics catalog over HubClient: which deployed rows a Home reads, the trace-series totals,
// the trends' tones, the footers with their bars, and a dash with the reason for every figure the
// hub can't back. No sample data: every reading here is a fake hub's answer.
import { QueryClient } from '@tanstack/react-query';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type {
  AgentRow,
  EvalRunSummaryDoc,
  FleetAgentMetrics,
  FleetMetric,
  FleetMetricsDoc,
  MetricsDoc,
  TraceSeriesBucket,
  TraceSeriesDoc,
} from '../../../hub/index.ts';
import { createFakeFleetHubClient } from '../../../hub/testing/createFakeHubClient.ts';
import { discoveredAgentCountOf } from '../../fleet/fleetFacts.ts';
import { parseMoney } from '../../core/format.ts';
import {
  BUILDER_KPI_READ_CAP,
  DASH,
  FLEET_KPI_KEYS,
  FLEET_KPI_READ_CAP,
  activeDeploymentsOf,
  activeDeploymentsQuery,
  activeDeploymentsStatus,
  fleetMetricsCatalog,
  formatKpiRate,
  kpiReadCapOf,
  breakdownRows,
  fleetKpiCatalog,
  hasTraceSource,
  cachedKpiSeries,
  kpiChange,
  kpiTargetsOf,
  kpiTotals,
  kpiWindows,
  splitKpiSeries,
  seriesSpendStatus,
  seriesTotals,
  sumTotals,
  traceSpendByAgentOf,
  type KpiSeries,
} from '../../metrics/fleetKpis.ts';
import {
  ACC_KM_F_ENVS,
  ACC_KM_F_NO_DEPLOYMENTS,
  ACC_KM_F_NO_ERRORS,
  ACC_KM_F_SPEND_AGENTS,
  ACC_KM_GAP_ENVS,
  ACC_KM_GAP_INCIDENTS,
  ACC_KM_NO_LATENCY,
  ACC_KM_GAP_MODELS,
  ACC_KM_GAP_SPEND,
  ACC_KM_H_BASIS,
  ACC_KM_H_COVERAGE,
  ACC_KM_H_SNAPSHOT,
  ACC_KM_NOT_DEPLOYED,
  ACC_KM_NO_TOKENS,
  ACC_KM_NO_TRAFFIC,
  ACC_KM_SPEND_BASIS_LIST,
  ACC_KM_SPEND_ESTIMATED,
  ACC_KM_SPEND_FALLBACK,
  ACC_KM_SPEND_INLINE_LIST,
  ACC_KM_SPEND_MONTH,
  accKmDiscoveredNote,
  accKmInEnvs,
} from '../../../copy.ts';

const row = (agent: string, env: string | undefined, over: Partial<AgentRow> = {}): AgentRow => ({
  agent,
  env,
  target: env ? 'cloud_run' : 'local',
  where: 'acme / us-central1',
  state: env ? 'serving' : 'not deployed',
  state_kind: env ? 'serving' : 'local',
  you_can: ['view'],
  stage: env ? 'Prod' : 'Build',
  ...over,
});

const bucket = (over: Partial<TraceSeriesBucket> = {}): TraceSeriesBucket => ({
  start: '2026-11-01T00:00:00Z',
  turns: 0,
  errors: 0,
  p50_ms: null,
  p95_ms: null,
  input_tokens: null,
  output_tokens: null,
  ...over,
});

const doc = (agent: string, env: string, buckets: TraceSeriesBucket[], tokens = true): TraceSeriesDoc => ({
  schema: 'trace-series/v1',
  agent,
  env,
  source: 'cloud_trace',
  since: '2026-11-01T00:00:00Z',
  until: '2026-11-08T00:00:00Z',
  bucket_seconds: 86400,
  tokens,
  complete: true,
  buckets,
});

const series = (agent: string, env: string, now: TraceSeriesBucket[], prior: TraceSeriesBucket[] = [], tokens = true): KpiSeries => ({
  target: { agent, env },
  now: doc(agent, env, now, tokens),
  prior: doc(agent, env, prior, tokens),
});

const entry = (catalog: ReturnType<typeof fleetKpiCatalog>, key: string) => catalog.find((e) => e.key === key)!;

describe('which rows a Home reads', () => {
  it('reads serving rows only, Production first, each agent and env once, up to the cap', () => {
    const rows = [
      row('zeta', 'dev'),
      row('alpha', 'prod'),
      row('alpha', 'prod'),
      row('local_only', undefined),
      row('broken', 'prod', { state: 'failed', state_kind: 'failed' }),
      row('parked', 'staging', { state: 'not deployed', state_kind: 'not-deployed' }),
      row('fleet', 'prod', { kind: 'group' }),
      row('beta', 'staging'),
    ];
    expect(kpiTargetsOf(rows).targets).toEqual([
      { agent: 'alpha', env: 'prod' },
      { agent: 'beta', env: 'staging' },
      { agent: 'zeta', env: 'dev' },
    ]);
    const many = Array.from({ length: FLEET_KPI_READ_CAP + 5 }, (_, i) => row(`a${String(i).padStart(2, '0')}`, 'prod'));
    const { targets, total } = kpiTargetsOf(many);
    expect(targets).toHaveLength(FLEET_KPI_READ_CAP);
    expect(total).toBe(FLEET_KPI_READ_CAP + 5);
  });

  it("reads a series only for rows the hub can trace: a core target's row, never an extension's (its agents, runs or eval-results-only agents)", () => {
    const sub = (agent: string, over: Partial<AgentRow> = {}) =>
      row(agent, 'dev', { target: 'substrate', extension: 'substrate', kind: 'actor', state: 'asleep', state_kind: 'inactive', where: 'p/z/c/n', fleet: 'p/z/c/n', ...over });
    const rows = [
      row('alpha', 'prod'),
      row('beta', 'dev', { target: 'agent_runtime' }),
      sub('ivy'),
      sub('task-d9736ec5'),
      sub('team-bot', { kind: 'team', state: 'ready', state_kind: 'serving' }),
      row('coder_agent', undefined, { target: 'harbor', extension: 'harbor', state: 'Eval results only', state_kind: 'not-deployed' }),
      row('task-1', 'dev'),
    ];
    const { targets, total } = kpiTargetsOf(rows);
    // A core agent named like a Substrate run is still a core agent.
    expect(targets).toEqual([
      { agent: 'alpha', env: 'prod' },
      { agent: 'beta', env: 'dev' },
      { agent: 'task-1', env: 'dev' },
    ]);
    // Serving rows only (`asleep` is `inactive`, not serving): alpha, beta, team-bot, task-1.
    expect(total).toBe(4);
    expect(rows.map((r) => hasTraceSource(r))).toEqual([true, true, false, false, false, false, true]);
    // It says what the hub can trace, not whether the row serves: callers keep their own filter for that.
    expect(hasTraceSource(row('failing', 'prod', { state: 'failed', state_kind: 'failed' }))).toBe(true);
    expect(hasTraceSource(row('mine', undefined))).toBe(false);
  });

  it('skips a Substrate catalog row of the core-first list: target substrate, no `extension` field, or a target core has no series for', () => {
    const rec = (agent: string, over: Partial<AgentRow> = {}) => row(agent, 'dev', { state: 'deployed', where: 'p/z/c/n', ...over });
    const rows = [rec('elia', { target: 'substrate' }), rec('hello', { target: 'substrate', fleet: 'p/z/c/n', kind: 'group' }), rec('byhand', { target: 'other' }), rec('gke-agent', { target: 'gke' })];
    expect(rows.map((r) => hasTraceSource(r))).toEqual([false, false, false, true]);
    expect(kpiTargetsOf(rows).targets).toEqual([{ agent: 'gke-agent', env: 'dev' }]);
  });

  it('asks for the last 7 days ending on the next whole hour so the current hour is included, and the 7 before', () => {
    const w = kpiWindows(new Date('2026-11-08T10:42:00Z'));
    expect(w.current).toEqual({ since: '2026-11-01T11:00:00.000Z', until: '2026-11-08T11:00:00.000Z', bucket: '1d' });
    expect(w.prior.until).toBe(w.current.since);
    expect(w.both).toEqual({ since: '2026-10-25T11:00:00.000Z', until: '2026-11-08T11:00:00.000Z', bucket: '1d', align: 'since' });
    // Exact hour boundary stays idempotent so cachedKpiSeries(new Date(w.both.until)) reproduces the same split.
    expect(kpiWindows(new Date(w.both.until))).toEqual(w);
  });

  // The 14 whole days `align: 'since'` makes, from the window's start.
  const daily = (w: ReturnType<typeof kpiWindows>, over: (day: number) => Partial<TraceSeriesBucket> = () => ({}), days = 14) =>
    Array.from({ length: days }, (_, i) => bucket({ start: new Date(Date.parse(w.both.since) + i * 86400_000).toISOString(), turns: 10, ...over(i) }));
  const read = (agent: string, w: ReturnType<typeof kpiWindows>, buckets: TraceSeriesBucket[], over: Partial<TraceSeriesDoc> = {}): TraceSeriesDoc => ({ ...doc(agent, 'prod', buckets), bucket_seconds: 86400, since: w.both.since, until: w.both.until, ...over });

  it('asks for 14 daily buckets that start at the window, so the weeks split 7 and 7', () => {
    const w = kpiWindows(new Date('2026-11-08T10:42:00Z'));
    expect(w.both).toMatchObject({ bucket: '1d', align: 'since' });
    const { now, prior } = splitKpiSeries(read('a', w, daily(w)), w);
    expect(now!.buckets).toHaveLength(7);
    expect(prior!.buckets).toHaveLength(7);
    expect(now!.since).toBe(w.current.since);
    expect(prior!.until).toBe(w.current.since);
    expect(splitKpiSeries(null, w)).toEqual({ now: null, prior: null });
  });

  it("keeps each week's own p95: a slow prior week does not dilute this week's", () => {
    const w = kpiWindows(new Date('2026-11-08T10:42:00Z'));
    // Hub-shaped 14-day read with daily buckets carrying histograms and per-half hub totals.
    const hubBuckets = daily(w, (i) => ({
      p95_ms: i < 7 ? 900 : 1200,
      latency_histogram: { bounds_ms: [100, 500, 1000, 2000], counts: i < 7 ? [0, 0, 10, 0, 0] : [0, 0, 0, 10, 0] },
    }));
    const { now, prior } = splitKpiSeries(
      read('a', w, hubBuckets, { totals: { p95_ms: 1150, previous_p95_ms: 900, current_p95_ms: 1200 } }),
      w,
    );
    expect(seriesTotals(now)!.p95).toBe(1200);
    expect(seriesTotals(prior)!.p95).toBe(900);

    // When only the current week has active days and only whole-window `totals.p95_ms` is given, `now` keeps it.
    const nowOnly = daily(w, (i) => (i >= 10 ? { turns: 10, p95_ms: i === 10 ? 200 : 400 } : { turns: 0, p95_ms: null }));
    const splitNowOnly = splitKpiSeries(read('a', w, nowOnly, { totals: { p95_ms: 380 } }), w);
    expect(seriesTotals(splitNowOnly.now)!.p95).toBe(380);
    expect(seriesTotals(splitNowOnly.prior)!.p95).toBeNull();
  });

  it.each(['2026-11-08T10:42:00Z', '2026-11-08T23:30:00Z'])('shows no change for flat traffic at %s', (at) => {
    const w = kpiWindows(new Date(at));
    const split = splitKpiSeries(read('a', w, daily(w)), w);
    const totals = kpiTotals([{ target: { agent: 'a', env: 'prod' }, ...split }]);
    expect(totals.now!.turns).toBe(70);
    expect(totals.prior!.turns).toBe(70);
    expect(kpiChange(totals.now!.turns, totals.prior!.turns, 'pct')?.direction).toBe('none');
  });

  it('never turns a read that stopped early into a 0: no prior week, and no this week when it counted nothing', () => {
    const w = kpiWindows(new Date('2026-11-08T10:42:00Z'));
    const some = splitKpiSeries(read('a', w, daily(w), { complete: false }), w);
    expect(some.prior).toBeNull();
    expect(seriesTotals(some.now)!.turns).toBe(70);
    expect(splitKpiSeries(read('a', w, daily(w, () => ({ turns: 0 })), { complete: false }), w)).toEqual({ now: null, prior: null });
  });

  it("leaves the fleet's prior unknown when a target read this week has no prior, but not for a target that failed outright", () => {
    const w = kpiWindows(new Date('2026-11-08T10:42:00Z'));
    const full = splitKpiSeries(read('a', w, daily(w)), w);
    const cut = splitKpiSeries(read('b', w, daily(w), { complete: false }), w);
    const target = (agent: string) => ({ agent, env: 'prod' });
    const partial = kpiTotals([
      { target: target('a'), ...full },
      { target: target('b'), ...cut },
    ]);
    expect(partial.prior).toBeNull();
    expect(partial.now!.turns).toBe(140);
    const failed = kpiTotals([
      { target: target('a'), ...full },
      { target: target('c'), now: null, prior: null },
    ]);
    expect(failed.prior!.turns).toBe(70);
  });

  it("reads an agent's cached series from the first environment that has a latency", () => {
    const w = kpiWindows(new Date('2026-11-08T10:42:00Z'));
    const client = new QueryClient();
    client.setQueryData(['acc', 'kpi-series', 'a', 'dev', 'both', w.both.until], read('a', w, daily(w)));
    client.setQueryData(
      ['acc', 'kpi-series', 'a', 'prod', 'both', w.both.until],
      read('a', w, daily(w, () => ({ p95_ms: 250 })), { totals: { p95_ms: 250, previous_p95_ms: 250, current_p95_ms: 250 } }),
    );
    expect(seriesTotals(cachedKpiSeries(client, 'a')!.now)!.p95).toBe(250);
    expect(cachedKpiSeries(client, 'nobody')).toBeNull();
  });
});

describe('trace-series totals', () => {
  it('adds tokens and turns across buckets without fabricating a weighted-mean p95; no token count is null, never 0', () => {
    const t = seriesTotals(doc('a', 'prod', [bucket({ turns: 10, errors: 1, p95_ms: 100, input_tokens: 50, output_tokens: 5 }), bucket({ turns: 30, p95_ms: 300, input_tokens: 10, output_tokens: 1 })]));
    expect(t).toEqual({ turns: 40, errors: 1, input: 60, output: 6, p95: null, costUsd: null, pricedTurns: 0, unpricedTurns: 0, source: 'cloud_trace' });
    expect(seriesTotals(doc('a', 'prod', [bucket({ turns: 3 })], false))!.input).toBeNull();
    expect(seriesTotals(null)).toBeNull();
    expect(sumTotals([null, null])).toBeNull();
  });

  it('tracks numeric cost_usd across buckets and targets, keeping missing or all-null cost as null', () => {
    const priced = {
      ...doc('a', 'prod', [bucket({ turns: 5, cost_usd: 0.4 }), bucket({ turns: 5, cost_usd: null })]),
      cost: { source: 'cloudbilling_catalog', snapshot: '2026-11-16', fallback: true, priced_turns: 5, unpriced_turns: 5 },
    };
    const t = seriesTotals(priced)!;
    expect(t.costUsd).toBeCloseTo(0.4);
    expect(t.pricedTurns).toBe(5);
    expect(t.unpricedTurns).toBe(5);
    expect(t.costMeta).toEqual({ source: 'cloudbilling_catalog', snapshot: '2026-11-16', fallback: true });

    const allNull = seriesTotals(doc('b', 'prod', [bucket({ turns: 4, cost_usd: null })]))!;
    expect(allNull.costUsd).toBeNull();

    const explicitZero = seriesTotals(doc('c', 'prod', [bucket({ turns: 2, cost_usd: 0 })]))!;
    expect(explicitZero.costUsd).toBe(0);

    const combined = sumTotals([t, allNull])!;
    expect(combined.costUsd).toBeCloseTo(0.4);
    expect(sumTotals([allNull, seriesTotals(doc('d', 'prod', [bucket({ turns: 1 })]))])!.costUsd).toBeNull();
  });

  it('reads money the way extension rows write it', () => {
    expect(parseMoney('$1,234.50')).toBe(1234.5);
    expect(parseMoney('-$5')).toBe(-5);
    expect(parseMoney('$-5')).toBe(-5);
    expect(parseMoney('-$12.4K')).toBe(-12_400);
    expect(parseMoney('spend - $12.50')).toBe(12.5);
    expect(parseMoney('$2.8k this month')).toBe(2800);
    expect(parseMoney('$12.4K')).toBe(12_400);
    expect(parseMoney('$10 thousand')).toBe(10_000);
    expect(parseMoney('$3 million')).toBe(3_000_000);
    expect(parseMoney('$2.5 billion')).toBe(2_500_000_000);
    expect(parseMoney('$1.5M')).toBe(1_500_000);
    expect(parseMoney('$12.50 monthly')).toBe(12.5);
    expect(parseMoney('none')).toBeNull();
    expect(parseMoney(undefined)).toBeNull();
  });
});

describe('a trend', () => {
  it('keeps usage muted and colors a rising error rate or latency bad', () => {
    expect(kpiChange(120, 100, 'pct')).toMatchObject({ direction: 'up', tone: 'neutral', amount: '20.0%' });
    expect(kpiChange(0.03, 0.01, 'pts', 'up')).toMatchObject({ direction: 'up', tone: 'bad', amount: '2.0 pts' });
    expect(kpiChange(80, 100, 'pct', 'up')).toMatchObject({ direction: 'down', tone: 'good' });
    expect(kpiChange(100, 100, 'pct', 'up')).toMatchObject({ direction: 'none', tone: 'neutral' });
    expect(kpiChange(5, null, 'pct')).toBeUndefined();
    expect(kpiChange(5, 0, 'pct')).toBeUndefined();
  });

  it("gives each breakdown row its share of the largest, for Patrick's bar", () => {
    expect(breakdownRows([{ label: 'a', value: 50 }, { label: 'b', value: 100 }, { label: 'c', value: 0 }, { label: 'd', value: 25 }, { label: 'e', value: 10 }], String)).toEqual([
      { label: 'b', value: '100', share: 1 },
      { label: 'a', value: '50', share: 0.5 },
      { label: 'd', value: '25', share: 0.25 },
    ]);
  });
});

describe('fleetKpiCatalog', () => {
  const rows = [row('alpha', 'prod', { details: [{ label: 'Model', value: 'gemini-2.5-pro' }] }), row('alpha', 'dev'), row('beta', 'prod', { details: [{ label: 'Model', value: 'gemini-2.5-flash' }] }), row('gamma', undefined)];
  const reads: KpiSeries[] = [
    series('alpha', 'prod', [bucket({ turns: 90, errors: 9, p95_ms: 800, input_tokens: 900, output_tokens: 100 })], [bucket({ turns: 60, errors: 3, p95_ms: 400, input_tokens: 500, output_tokens: 0 })]),
    series('alpha', 'dev', [bucket({ turns: 10, p95_ms: 200, input_tokens: 0, output_tokens: 0 })]),
    series('beta', 'prod', [bucket({ turns: 100, errors: 1, p95_ms: 100, input_tokens: 3000, output_tokens: 0 })], [bucket({ turns: 100, errors: 1, p95_ms: 100, input_tokens: 2000, output_tokens: 0 })]),
  ];
  const evals = {
    schema: 'eval-runs-summary/v1',
    errors: [],
    agents: [
      { schema: 'eval-runs-list/v1', agent: 'alpha', runs: [{ run_id: 'r1', state: 'COMPLETED', counts: { passed: 8, total: 10 }, finished_at: '2026-11-07T00:00:00Z' }], notes: [] },
      { schema: 'eval-runs-list/v1', agent: 'beta', runs: [{ run_id: 'r2', state: 'COMPLETED', counts: { passed: 4, total: 10 }, finished_at: '2026-11-07T00:00:00Z' }], notes: [] },
    ],
  } as unknown as EvalRunSummaryDoc;
  const catalog = fleetKpiCatalog({ rows, series: reads, servingRows: 3, evals });

  it("lists Phil's seven and the pass rate, keyed alike on every page, each card id under the prefix", () => {
    expect(catalog.map((e) => e.key)).toEqual([...FLEET_KPI_KEYS]);
    expect(catalog.every((e) => e.status.id === `acc-home-kpi-${e.key}`)).toBe(true);
    expect(entry(catalog, 'tokens').route).toBeTruthy();
    expect(entry(catalog, 'incidents').route).toBeUndefined();
  });

  it('adds tokens and requests over every deployment read, with a muted trend and the busiest agents', () => {
    const tokens = entry(catalog, 'tokens').status;
    expect(tokens.value).toBe('4,000');
    expect(tokens.change).toMatchObject({ direction: 'up', tone: 'neutral' });
    expect(tokens.footer!.rows.map((r) => [r.label, r.share])).toEqual([
      ['gemini-2.5-flash', 1],
      ['gemini-2.5-pro', 1000 / 3000],
    ]);
    const requests = entry(catalog, 'requests').status;
    expect(requests.value).toBe('200');
    expect(requests.footer!.rows.map((r) => r.label)).toEqual(['alpha', 'beta']);
  });

  it('colors a rising error rate bad and names the least reliable agents first', () => {
    const errors = entry(catalog, 'errors').status;
    expect(errors.value).toBe('5.0%');
    expect(errors.change).toMatchObject({ direction: 'up', tone: 'bad' });
    expect(errors.footer!.rows[0]).toMatchObject({ label: 'alpha', share: 1 });
  });

  it("weighs an agent's environments by turns in the error rate footer without averaging differing p95s", () => {
    // alpha: prod 9 errors in 90 turns, dev none in 10.
    expect(entry(catalog, 'errors').status.footer!.rows.find((r) => r.label === 'alpha')!.value).toBe('9.0%');
    expect(entry(catalog, 'latency').status.footer!.rows.find((r) => r.label === 'beta')!.value).toBe('100 ms');
  });

  it('counts active deployments by agent and splits them by canonical capitalized environment labels with bars', () => {
    const active = entry(catalog, 'active').status;
    expect(active.value).toBe('2');
    expect(active.detail).toBe(accKmInEnvs(2));
    expect(active.footer!.label).toBe(ACC_KM_F_ENVS);
    expect(active.footer!.rows).toEqual([
      { label: 'Production', value: '2', share: 1 },
      { label: 'Development', value: '1', share: 0.5 },
    ]);

    // Merges mixed wire aliases (`prd`/`prod`, `stg`/`staging`, `dev`/`development`) under canonical labels.
    const mixed = fleetKpiCatalog({
      rows: [row('a1', 'prd'), row('a2', 'prod'), row('a3', 'stg'), row('a4', 'dev'), row('a5', 'development')],
      series: [],
      servingRows: 5,
      evals: null,
    });
    expect(entry(mixed, 'active').status.footer!.rows).toEqual([
      { label: 'Production', value: '2', share: 1 },
      { label: 'Staging', value: '1', share: 0.5 },
      { label: 'Development', value: '2', share: 1 },
    ]);
  });

  it('waits on every card while the rows are out, and says nothing deployed once they answered empty', () => {
    const out = fleetKpiCatalog({ rows: [], series: [], servingRows: 0, evals: null, rowsPending: true });
    for (const k of FLEET_KPI_KEYS) expect(entry(out, k).status).toMatchObject({ value: DASH, detail: '\u00a0' });
    const done = fleetKpiCatalog({ rows: [], series: [], servingRows: 0, evals: null });
    expect(entry(done, 'tokens').status.detail).toBe(ACC_KM_NOT_DEPLOYED);
  });

  it('keeps Active deployments, Eval pass rate, and Security incidents live while fleet-metrics/v1 is pending', () => {
    const withIncidents = rows.map((r, i) => (i === 0 ? { ...r, details: [{ label: 'Security incidents', value: '2' }] } : r));
    const out = fleetKpiCatalog({
      rows: withIncidents,
      series: [],
      servingRows: 0,
      evals,
      fleetMetricsPending: true,
    });
    expect(entry(out, 'active').status).toMatchObject({ value: '2', detail: accKmInEnvs(2) });
    expect(entry(out, 'pass-rate').status.value).toBe('60%');
    expect(entry(out, 'incidents').status.value).toBe('2');
    for (const k of ['tokens', 'spend', 'requests', 'errors', 'latency'] as const) {
      expect(entry(out, k).status).toMatchObject({ value: DASH, detail: '\u00a0' });
    }
  });

  it('waits on spend, not the gap, while the metrics read is out', () => {
    const waiting = entry(fleetKpiCatalog({ rows, series: reads, servingRows: 3, evals, metricsPending: true }), 'spend').status;
    expect(waiting.detail).toBe('\u00a0');
    expect(waiting.detail).not.toBe(ACC_KM_GAP_SPEND);
    expect(entry(catalog, 'spend').status.detail).toBe(ACC_KM_GAP_SPEND);
  });

  it('says why spend and incidents are a dash (G1, G21), and reads spend from a row detail when one carries it', () => {
    expect(entry(catalog, 'spend').status).toMatchObject({ value: DASH, detail: ACC_KM_GAP_SPEND });
    expect(entry(catalog, 'incidents').status).toMatchObject({ value: DASH, detail: ACC_KM_GAP_INCIDENTS });
    const withSpend = fleetKpiCatalog({
      rows: [row('alpha', 'prod', { details: [{ label: 'Estimated spend', value: '$1500.00 of $2000' }] }), row('beta', 'prod', { details: [{ label: 'spend', value: '$500' }] })],
      series: [],
      servingRows: 2,
      evals: null,
    });
    expect(entry(withSpend, 'spend').status).toMatchObject({ value: '$2,000', title: ACC_KM_SPEND_MONTH });
  });

  it("counts one spend per agent when scale's sample rows copy it onto every environment and the local repo", () => {
    const details = [
      { label: 'Spend this month', value: '$1,200' },
      { label: 'Model', value: 'gemini-2.5-pro' },
    ];
    const scaled = ['prod', 'staging', 'dev', undefined].map((e) => row('alpha', e, { details }));
    const catalog = fleetKpiCatalog({ rows: [...scaled, row('beta', 'prod', { details: [{ label: 'Spend this month', value: '$300' }] })], series: [], servingRows: 4, evals: null });
    const spend = entry(catalog, 'spend').status;
    expect(spend.value).toBe('$1,500');
    expect(spend.footer!.rows).toEqual([{ label: 'gemini-2.5-pro', value: '$1,200', share: 1 }]);
  });

  it('labels pass-rate coverage against the agents the eval read asked about', () => {
    const pass = fleetKpiCatalog({ rows, series: reads, servingRows: 3, evals, evalAgents: 2 });
    expect(entry(pass, 'pass-rate').status.details).toEqual([{ label: expect.any(String), value: '2' }]);
  });

  it('averages the newest finished run per agent, lowest first in the footer', () => {
    const pass = entry(catalog, 'pass-rate').status;
    expect(pass.value).toBe('60%');
    expect(pass.footer!.rows.map((r) => r.label)).toEqual(['beta', 'alpha']);
  });

  it('says the model breakdown is a GAP (G5) when no row names its model', () => {
    const bare = fleetKpiCatalog({ rows: [row('alpha', 'prod')], series: [reads[0]], servingRows: 1, evals: null });
    expect(entry(bare, 'tokens').status.footer).toMatchObject({ rows: [], empty: ACC_KM_GAP_MODELS });
  });

  it('dashes the series metrics while reading, with nothing deployed, or when the source counts no tokens', () => {
    const loading = fleetKpiCatalog({ rows, servingRows: 3 });
    expect(entry(loading, 'tokens').status.value).toBe(DASH);
    expect(entry(loading, 'pass-rate').status.value).toBe(DASH);
    const nothing = fleetKpiCatalog({ rows: [row('gamma', undefined)], series: [], servingRows: 0, evals: null });
    expect(entry(nothing, 'requests').status).toMatchObject({ value: DASH, detail: ACC_KM_NOT_DEPLOYED });
    expect(entry(nothing, 'active').status.footer!.rows).toEqual([]);
    const tokenless = fleetKpiCatalog({ rows, series: [series('alpha', 'prod', [bucket({ turns: 5 })], [], false)], servingRows: 1, evals: null });
    expect(entry(tokenless, 'tokens').status).toMatchObject({ value: DASH, detail: ACC_KM_NO_TOKENS });
    const quiet = fleetKpiCatalog({ rows, series: [series('alpha', 'prod', [])], servingRows: 1, evals: null });
    expect(entry(quiet, 'requests').status).toMatchObject({ value: DASH, detail: ACC_KM_NO_TRAFFIC });
  });

  it('uses trace-series 7d estimated spend when metrics and row spend are absent, and preserves metrics/row precedence', () => {
    const costMeta = { source: 'cloudbilling_catalog', snapshot: '2026-11-16', fallback: true, priced_turns: 8, unpriced_turns: 2 };
    const pricedReads: KpiSeries[] = [
      {
        target: { agent: 'alpha', env: 'prod' },
        now: {
          ...doc('alpha', 'prod', [
            bucket({ start: '2026-11-05T00:00:00Z', turns: 3, cost_usd: 1.0 }),
            bucket({ start: '2026-11-06T00:00:00Z', turns: 3, cost_usd: 1.5 }),
            bucket({ start: '2026-11-07T00:00:00Z', turns: 4, cost_usd: 1.5 }),
          ]),
          cost: costMeta,
        },
        prior: doc('alpha', 'prod', [bucket({ start: '2026-11-01T00:00:00Z', turns: 8, cost_usd: 2.0 })]),
      },
      {
        target: { agent: 'beta', env: 'prod' },
        now: doc('beta', 'prod', [
          bucket({ start: '2026-11-05T00:00:00Z', turns: 2, cost_usd: 0.25 }),
          bucket({ start: '2026-11-06T00:00:00Z', turns: 3, cost_usd: 0.25 }),
          bucket({ start: '2026-11-07T00:00:00Z', turns: 3, cost_usd: 0.5 }),
        ]),
        prior: doc('beta', 'prod', [bucket({ start: '2026-11-01T00:00:00Z', turns: 4, cost_usd: 2.0 })]),
      },
    ];
    const totals = kpiTotals(pricedReads);
    expect(totals.daily.map((d) => d.costUsd)).toEqual([1.25, 1.75, 2.0]);
    const direct = seriesSpendStatus({ id: 's-spend', totals });
    expect(direct).toMatchObject({
      title: ACC_KM_SPEND_ESTIMATED,
      value: '$5.00',
      change: { direction: 'up', tone: 'neutral', amount: '25.0%' },
    });
    expect(direct.detail).toContain(ACC_KM_SPEND_INLINE_LIST);
    expect(direct.series?.values).toEqual([1.25, 1.75, 2]);
    expect(direct.details).toEqual(
      expect.arrayContaining([
        { label: ACC_KM_H_BASIS, value: ACC_KM_SPEND_BASIS_LIST },
        { label: ACC_KM_H_SNAPSHOT, value: '2026-11-16' },
        expect.objectContaining({ value: ACC_KM_SPEND_FALLBACK }),
        { label: ACC_KM_H_COVERAGE, value: '8 of 10 turns priced' },
      ]),
    );

    // Home catalog falls back to trace-series spend with per-agent footer.
    const fromSeries = fleetKpiCatalog({ rows, series: pricedReads, servingRows: 2, evals: null });
    const spendCard = entry(fromSeries, 'spend').status;
    expect(spendCard).toMatchObject({ title: ACC_KM_SPEND_ESTIMATED, value: '$5.00' });
    expect(spendCard.footer).toMatchObject({
      label: ACC_KM_F_SPEND_AGENTS,
      rows: [
        { label: 'alpha', value: '$4.00', share: 1, agent: 'alpha' },
        { label: 'beta', value: '$1.00', share: 0.25, agent: 'beta' },
      ],
    });

    // traceSpendByAgentOf maps each priced agent cleanly.
    const perAgent = traceSpendByAgentOf(pricedReads);
    expect(perAgent.get('alpha')).toMatchObject({ spendUsd: 4, pricedTurns: 8, unpricedTurns: 2, snapshot: '2026-11-16', fallback: true });
    expect(perAgent.get('beta')).toMatchObject({ spendUsd: 1 });

    // Row detail spend beats trace-series spend.
    const withRowSpend = fleetKpiCatalog({
      rows: [row('alpha', 'prod', { details: [{ label: 'Spend this month', value: '$99' }] }), row('beta', 'prod')],
      series: pricedReads,
      servingRows: 2,
      evals: null,
    });
    expect(entry(withRowSpend, 'spend').status).toMatchObject({ title: ACC_KM_SPEND_MONTH, value: '$99.00' });

    // Extension metrics/v1 USD metric beats both row spend and trace-series spend.
    const extMetrics: MetricsDoc = {
      schema: 'metrics/v1',
      window: '7d',
      metrics: [
        {
          id: 'spend',
          label: 'Metered spend',
          unit: 'usd',
          aggregate: 'sum',
          total: 42.5,
          sources: [{ extension: 'substrate', label: 'Substrate', fleet: null, total: 42.5 }],
        },
      ],
      rows: [],
      notes: [],
    };
    const withExtMetrics = fleetKpiCatalog({ rows, series: pricedReads, servingRows: 2, evals: null, metrics: extMetrics });
    expect(entry(withExtMetrics, 'spend').status).toMatchObject({ title: 'Metered spend, 7 days', value: '$42.50' });
  });
});

describe('the data seam (D11)', () => {
  it('reads through HubClient only: no lane file imports sample data or scenario modules', () => {
    const dir = path.resolve(__dirname, '..');
    for (const f of [
      '../metrics/fleetKpis.ts',
      '../../features/metrics/KeyMetricsSection.tsx',
      '../../features/metrics/KeyMetricsDialog.tsx',
      'keyMetricsStore.ts',
      '../metrics/overviewMetrics.ts',
    ]) {
      const src = fs.readFileSync(path.join(dir, f), 'utf8');
      expect(src, f).not.toMatch(/from '[^']*(hub\/scenario|_internal\/scenario|agentSeeds|fleet\/scale|OfflineHubClient|fixtureSeed|FixtureHubClient)/);
    }
  });
});

describe('one fact, one owner ([one fact one owner])', () => {
  it('writes a non-zero rate under 0.05% as <0.1%, never 0.0%', () => {
    expect(formatKpiRate(0.0004)).toBe('<0.1%');
    expect(formatKpiRate(0)).toBe('0%');
    expect(formatKpiRate(0.006)).toBe('0.6%');
  });

  it('reads every owned target in the Builder scope and keeps the Manager cap at 24', () => {
    const rows = Array.from({ length: 27 }, (_, i) => row(`agent_${String(i).padStart(2, '0')}`, i < 24 ? 'prod' : 'dev'));
    expect(kpiTargetsOf(rows, kpiReadCapOf(true)).targets).toHaveLength(27);
    expect(kpiTargetsOf(rows, kpiReadCapOf(false)).targets).toHaveLength(FLEET_KPI_READ_CAP);
    expect(BUILDER_KPI_READ_CAP).toBeGreaterThan(FLEET_KPI_READ_CAP);
  });

  it('builds Active deployments once: serving agents only, a failed environment never counted, a drill to exactly its environments', () => {
    const rows = [
      row('alpha', 'prod'),
      row('canary', 'dev'),
      row('canary', 'staging', { state: 'failed', state_kind: 'failed', attention: true }),
      row('local_only', undefined, { target: 'local', state: 'linked', state_kind: 'local' }),
    ];
    const active = activeDeploymentsOf(rows);
    expect(active.agents).toEqual(['alpha', 'canary']);
    expect(active.envs.map((e) => e.label)).toEqual(['Production', 'Development']);
    expect(activeDeploymentsQuery(active)).toEqual({ env: 'Production,Development', status: '' });
    const entry = fleetKpiCatalog({ rows, servingRows: 2 }).find((e) => e.key === 'active')!;
    expect(entry.status).toEqual(activeDeploymentsStatus(entry.status.id, active));
    expect(entry.query).toEqual(activeDeploymentsQuery(active));
  });

  it("counts an agent's own deployments only, as the hub does: an extension's row never serves, an extension-only agent is not in the N", () => {
    const rows = [
      row('alpha', 'prod'),
      row('alpha', 'staging', { extension: 'substrate' }),
      row('beta', 'dev', { state: 'failed', state_kind: 'failed', attention: 'Deploy failed' }),
      row('actor_1', 'prod', { extension: 'substrate' }),
      row('local_only', undefined),
    ];
    const active = activeDeploymentsOf(rows);
    expect(active.agents).toEqual(['alpha']);
    expect(active.envs.map((e) => `${e.label} ${e.agents.length}`)).toEqual(['Production 1']);
    // alpha, beta and local_only: actor_1 has no deployment of its own, and the Deployments pick offers it no card.
    expect(active.listed).toBe(3);
    expect(activeDeploymentsStatus('x', active).detail).toBe(accKmInEnvs(1));

    // When discovered (unlisted) agents exist, Active deployments keeps env count detail and adds discovered count breakdown.
    const withDiscovered = activeDeploymentsOf([
      ...rows,
      row('ghost-1', undefined, { env: undefined, state: 'unlisted', state_kind: 'unlisted' }),
      row('ghost-2', undefined, { env: undefined, state: 'unlisted', state_kind: 'unlisted' }),
    ]);
    expect(withDiscovered.discovered).toBe(2);
    const statusWithDiscovered = activeDeploymentsStatus('x', withDiscovered);
    expect(statusWithDiscovered.detail).toBe(accKmInEnvs(1));
    expect(statusWithDiscovered.hover?.bullets?.map((b) => b.text)).toContain(accKmDiscoveredNote(2));

    const builderMetric = fleetMetricsCatalog({
      doc: {
        schema: 'fleet-metrics/v1',
        range: '7d',
        start: '2026-11-18T00:00:00Z',
        end: '2026-11-25T00:00:00Z',
        metrics: [
          {
            id: 'active_deployments',
            label: 'Active deployments',
            unit: 'agents',
            kind: 'stock',
            value: 1,
            basis: { kind: 'measured', source: 'catalog' },
            coverage: { measured: 3, in_scope: 3 },
          },
        ],
        agents: [],
        notes: [],
      },
      discoveredCount: 2,
    }).find((e) => e.key === 'active')!;
    expect(builderMetric.status.hover?.bullets?.map((b) => b.text)).toContain(accKmDiscoveredNote(2));
  });

  it('never says "Nothing deployed yet" under serving agents on Builder Home: the breakdown, else the per-deployment rows, else the gap', () => {
    const metric = (over: Partial<FleetMetric> = {}): FleetMetric => ({
      id: 'active_deployments',
      label: 'Active deployments',
      unit: 'agents',
      kind: 'stock',
      value: 3,
      basis: { kind: 'measured', source: 'catalog', label: 'Deployments · Catalog' },
      coverage: { measured: 4, in_scope: 4 },
      ...over,
    });
    const fleetDoc = (m: FleetMetric, agents: FleetAgentMetrics[] = []): FleetMetricsDoc => ({
      schema: 'fleet-metrics/v1',
      range: '7d',
      start: '2026-11-18T00:00:00Z',
      end: '2026-11-25T00:00:00Z',
      metrics: [m],
      agents,
      notes: [],
    });
    const activeOf = (d: FleetMetricsDoc) => fleetMetricsCatalog({ doc: d }).find((e) => e.key === 'active')!;
    // The hub's breakdown comes most agents first; the card lists Production first, as the Manager's card does.
    const hub = activeOf(fleetDoc(metric({ breakdown: [{ key: 'dev', label: 'dev', value: 3, share: 1 }, { key: 'prod', label: 'prod', value: 2, share: 0.666667 }] })));
    expect(hub.status.footer?.label).toBe(ACC_KM_F_ENVS);
    expect(hub.status.footer?.rows.map((r) => `${r.label} ${r.value}`)).toEqual(['Production 2', 'Development 3']);
    // The figure opens Deployments on every environment it counts, with no status.
    expect(hub.query).toEqual({ env: 'Production,Development', status: '' });
    // A read without a breakdown counts the agents of its per-deployment rows (`prd` is Production).
    const perDeployment = activeOf(fleetDoc(metric(), [
      { agent: 'a', env: 'prod', values: {} },
      { agent: 'a', env: 'dev', values: {} },
      { agent: 'b', env: 'prd', values: {} },
    ]));
    expect(perDeployment.status.footer?.rows.map((r) => `${r.label} ${r.value}`)).toEqual(['Production 2', 'Development 1']);
    // Serving agents but no environment named: the footer says the hub lacks it; only nothing serving reads "Nothing deployed yet".
    expect(activeOf(fleetDoc(metric({ breakdown: [] }))).status.footer).toMatchObject({ rows: [], empty: ACC_KM_GAP_ENVS });
    const none = activeOf(fleetDoc(metric({ value: 0, breakdown: [] })));
    expect(none.status.footer).toMatchObject({ rows: [], empty: ACC_KM_F_NO_DEPLOYMENTS });
    expect(none.query).toBeUndefined();
    // Coherent empty footers on sibling cards: 0% errors with traffic reads No errors (never No traffic yet), BigQuery
    // unmeasured turn latency alongside measured turns reads Not recorded by BigQuery, and 0 active deployments makes
    // sibling cards say Nothing deployed yet.
    const healthyDoc: FleetMetricsDoc = {
      schema: 'fleet-metrics/v1',
      range: '7d',
      start: '2026-11-18T00:00:00Z',
      end: '2026-11-25T00:00:00Z',
      metrics: [
        metric({ value: 1 }),
        { id: 'requests', label: 'Requests', unit: 'count', kind: 'count', value: 500, basis: { kind: 'measured', source: 'cloud_monitoring' }, coverage: { measured: 1, in_scope: 1 } },
        { id: 'error_rate', label: 'Error rate', unit: 'ratio', kind: 'ratio', value: 0, basis: { kind: 'measured', source: 'cloud_monitoring' }, coverage: { measured: 1, in_scope: 1 } },
        { id: 'turns', label: 'Turns', unit: 'count', kind: 'count', value: 500, basis: { kind: 'measured', source: 'bigquery' }, coverage: { measured: 1, in_scope: 1 } },
        { id: 'turn_latency_p95', label: 'p95 latency', unit: 'ms', kind: 'percentile', value: null, basis: { kind: 'unmeasured', source: 'cloud_trace' }, coverage: { measured: 0, in_scope: 1 } },
        { id: 'tokens', label: 'Tokens', unit: 'tokens', kind: 'flow', value: null, basis: { kind: 'unmeasured', source: 'cloud_trace' }, coverage: { measured: 0, in_scope: 1 } },
      ],
      agents: [{ agent: 'checkout_assistant', env: 'prod', values: { requests: { value: 500, basis: { kind: 'measured', source: 'cloud_monitoring' } }, error_rate: { value: 0, basis: { kind: 'measured', source: 'cloud_monitoring' } } } }],
      notes: [],
    };
    const healthy = new Map(fleetMetricsCatalog({ doc: healthyDoc }).map((e) => [e.key, e.status.footer]));
    expect(healthy.get('errors')).toMatchObject({ rows: [], empty: ACC_KM_F_NO_ERRORS });
    expect(healthy.get('latency')).toMatchObject({ rows: [], empty: ACC_KM_NO_LATENCY });
    expect(healthy.get('tokens')).toMatchObject({ rows: [], empty: ACC_KM_NO_TOKENS });
  });

  it("puts the same Active deployments on Builder Home (fleet-metrics/v1) as on the Manager's Home and the Deployments pick (rows)", async () => {
    const client = createFakeFleetHubClient({ scenario: 'enterprise', now: Date.parse('2026-11-25T12:00:00Z') });
    const [metricsDoc, list] = await Promise.all([client.getFleetMetrics({ range: '7d' }), client.listAgents()]);
    const builder = fleetMetricsCatalog({ doc: metricsDoc, discoveredCount: discoveredAgentCountOf(list.rows) }).find((e) => e.key === 'active')!;
    const active = activeDeploymentsOf(list.rows);
    const manager = activeDeploymentsStatus(builder.status.id, active);
    expect(Number(builder.status.value)).toBeGreaterThan(0);
    expect(builder.status.value).toBe(manager.value);
    expect(builder.status.detail).toBe(manager.detail);
    expect(builder.status.footer?.rows.map((r) => [r.label, r.value])).toEqual(manager.footer!.rows.map((r) => [r.label, r.value]));
    expect(builder.status.footer?.rows.map((r) => r.label)).toEqual(['Production', 'Staging', 'Development']);
    expect(builder.query).toEqual(activeDeploymentsQuery(active));
  });

  it('reads hub totals.p95_ms without client histogram math, labels local-session fleet KPIs, and excludes local rows from deployed footers', () => {
    // Hub-provided `totals.p95_ms` is read directly; buckets without `totals` never trigger client histogram interpolation.
    const hubRolledUp: TraceSeriesDoc = {
      schema: 'trace-series/v1',
      agent: 'pirate',
      env: 'local',
      source: 'local',
      since: '2026-11-20T00:00:00Z',
      until: '2026-11-27T00:00:00Z',
      bucket_seconds: 86400,
      tokens: true,
      complete: true,
      totals: { p95_ms: 380 },
      buckets: [
        { start: '2026-11-25T00:00:00Z', turns: 10, errors: 0, p50_ms: 150, p95_ms: 190, input_tokens: 100, output_tokens: 50 },
        { start: '2026-11-26T00:00:00Z', turns: 10, errors: 0, p50_ms: 300, p95_ms: 390, input_tokens: 100, output_tokens: 50 },
      ],
    };
    expect(seriesTotals(hubRolledUp)?.p95).toBe(380);
    // Multi-target rollup belongs to the hub (`fleet-metrics/v1`): `sumTotals` never merges histograms client-side.
    expect(sumTotals([seriesTotals(hubRolledUp), seriesTotals({ ...hubRolledUp, agent: 'other', totals: { p95_ms: 520 } })])?.p95).toBeNull();

    const localFleetDoc: FleetMetricsDoc = {
      schema: 'fleet-metrics/v1',
      range: '7d',
      start: '2026-11-20T00:00:00Z',
      end: '2026-11-27T00:00:00Z',
      metrics: [
        {
          id: 'active_deployments',
          label: 'Active deployments',
          unit: 'agents',
          kind: 'stock',
          value: 0,
          basis: { kind: 'measured', source: 'catalog', label: 'Deployments · Catalog' },
          coverage: { measured: 1, in_scope: 1 },
          breakdown: [],
        },
        {
          id: 'requests',
          label: 'Requests',
          unit: 'count',
          kind: 'count',
          value: null,
          basis: { kind: 'unmeasured', source: 'cloud_monitoring', label: 'Requests · Cloud Monitoring' },
          coverage: { measured: 0, in_scope: 0 },
          source_id: 'cloud_monitoring',
        },
        {
          id: 'error_rate',
          label: 'Error rate',
          unit: 'ratio',
          kind: 'ratio',
          value: null,
          basis: { kind: 'unmeasured', source: 'cloud_monitoring', label: 'Requests · Cloud Monitoring' },
          coverage: { measured: 0, in_scope: 0 },
          source_id: 'cloud_monitoring',
        },
        {
          id: 'turns',
          label: 'Turns',
          unit: 'count',
          kind: 'count',
          value: 20,
          basis: { kind: 'measured', source: 'local', label: 'Turns · Local sessions' },
          coverage: { measured: 1, in_scope: 1 },
        },
        {
          id: 'turn_error_rate',
          label: 'Turn error rate',
          unit: 'ratio',
          kind: 'ratio',
          value: 0,
          basis: { kind: 'measured', source: 'local', label: 'Turns · Local sessions' },
          coverage: { measured: 1, in_scope: 1 },
        },
        {
          id: 'turn_latency_p95',
          label: 'p95 latency',
          unit: 'ms',
          kind: 'percentile',
          value: 380,
          basis: { kind: 'measured', source: 'local', label: 'Turns · Local sessions' },
          coverage: { measured: 1, in_scope: 1 },
        },
      ],
      agents: [
        {
          agent: 'pirate',
          env: 'local',
          target: 'local',
          values: {
            turns: {
              value: 20,
              basis: { kind: 'measured', source: 'local', label: 'Turns · Local sessions' },
            },
            turn_error_rate: {
              value: 0,
              basis: { kind: 'measured', source: 'local', label: 'Turns · Local sessions' },
            },
            turn_latency_p95: {
              value: 380,
              basis: { kind: 'measured', source: 'local', label: 'Turns · Local sessions' },
            },
          },
        },
      ],
      notes: [],
    };
    const cards = new Map(fleetMetricsCatalog({ doc: localFleetDoc }).map((e) => [e.key, e.status]));
    // Local turns / turn_error_rate substitute into requests / errors without leaving duplicate Turns / Turn error rate entries.
    expect(cards.has('turns')).toBe(false);
    expect(cards.has('turn_error_rate')).toBe(false);
    expect(cards.get('active')).toMatchObject({ value: '0', footer: { rows: [], empty: ACC_KM_F_NO_DEPLOYMENTS } });
    expect(cards.get('requests')).toMatchObject({
      title: 'Turns',
      value: '20',
      footer: { rows: [{ label: 'pirate', value: '20', agent: 'pirate' }] },
    });
    expect(cards.get('requests')?.detail).toBeUndefined();
    expect(cards.get('requests')?.hover?.bullets?.map((b) => b.text)).toContain('Measured: Turns · Local sessions');
    expect(cards.get('errors')).toMatchObject({
      value: '0%',
      footer: { rows: [], empty: ACC_KM_F_NO_ERRORS },
    });
    expect(cards.get('errors')?.detail).toBeUndefined();
    expect(cards.get('errors')?.hover?.bullets?.map((b) => b.text)).toContain('Measured: Turns · Local sessions');
    expect(cards.get('latency')).toMatchObject({
      value: '380 ms',
      footer: { rows: [{ label: 'pirate', value: '380 ms', agent: 'pirate' }] },
    });
    expect(cards.get('latency')?.detail).toBeUndefined();
    expect(cards.get('latency')?.hover?.bullets?.map((b) => b.text)).toContain('Measured: Turns · Local sessions');

    // Mixed fleet: local-only agents in `doc.agents[]` must not leak into deployed fleet KPI card footers.
    const mixedFleetDoc: FleetMetricsDoc = {
      schema: 'fleet-metrics/v1',
      range: '7d',
      start: '2026-11-20T00:00:00Z',
      end: '2026-11-27T00:00:00Z',
      metrics: [
        {
          id: 'active_deployments',
          label: 'Active deployments',
          unit: 'agents',
          kind: 'stock',
          value: 1,
          basis: { kind: 'measured', source: 'catalog', label: 'Deployments · Catalog' },
          coverage: { measured: 2, in_scope: 2 },
          breakdown: [{ key: 'prod', label: 'prod', value: 1, share: 1 }],
        },
        {
          id: 'turn_latency_p95',
          label: 'p95 latency',
          unit: 'ms',
          kind: 'percentile',
          value: 220,
          basis: { kind: 'measured', source: 'cloud_trace', label: 'Turns · Cloud Trace' },
          coverage: { measured: 1, in_scope: 1 },
        },
      ],
      agents: [
        {
          agent: 'alpha',
          env: 'prod',
          target: 'cloud_run',
          values: {
            turn_latency_p95: {
              value: 220,
              basis: { kind: 'measured', source: 'cloud_trace', label: 'Turns · Cloud Trace' },
            },
          },
        },
        {
          agent: 'pirate',
          env: 'local',
          target: 'local',
          values: {
            turn_latency_p95: {
              value: 6730,
              basis: { kind: 'measured', source: 'local', label: 'Turns · Local sessions' },
            },
          },
        },
      ],
      notes: [],
    };
    const mixedCards = new Map(fleetMetricsCatalog({ doc: mixedFleetDoc }).map((e) => [e.key, e.status]));
    expect(mixedCards.get('latency')).toMatchObject({
      value: '220 ms',
      footer: { rows: [{ label: 'alpha', value: '220 ms', agent: 'alpha' }] },
    });

    // When the hub selects Cloud Monitoring `latency_p95` (e.g. 11/11 vs 2/11 turn coverage), Builder Home's default
    // `latency` card displays Request p95 latency labeled as such, with Cloud Monitoring agents in the footer.
    const cmBasis = { kind: 'measured' as const, source: 'cloud_monitoring', label: 'Requests · Cloud Monitoring' };
    const cmSelectedDoc: FleetMetricsDoc = {
      schema: 'fleet-metrics/v1',
      range: '7d',
      start: '2026-11-20T00:00:00Z',
      end: '2026-11-27T00:00:00Z',
      display_latency_id: 'latency_p95',
      metrics: [
        { id: 'active_deployments', label: 'Active deployments', unit: 'agents', kind: 'stock', value: 11, basis: { kind: 'measured', source: 'catalog' }, coverage: { measured: 17, in_scope: 17 } },
        { id: 'latency_p95', label: 'Request p95 latency', unit: 'ms', kind: 'percentile', value: 14841.9, basis: cmBasis, coverage: { measured: 11, in_scope: 11 } },
        { id: 'turn_latency_p95', label: 'p95 latency', unit: 'ms', kind: 'percentile', value: 208000, basis: { kind: 'measured', source: 'cloud_trace', label: 'Turns · Cloud Trace' }, coverage: { measured: 2, in_scope: 11 } },
      ],
      agents: [
        { agent: 'pirate-r7b-86cf', env: 'dev', target: 'cloud_run', display_latency_id: 'latency_p95', values: { latency_p95: { value: 7016.3, basis: cmBasis } } },
        { agent: 'icon-motion-agent', env: 'dev', target: 'agent_runtime', display_latency_id: 'latency_p95', values: { latency_p95: { value: 54067.2, basis: cmBasis } } },
      ],
      notes: [],
    };
    const cmCards = new Map(fleetMetricsCatalog({ doc: cmSelectedDoc }).map((e) => [e.key, e.status]));
    expect(cmCards.get('latency')).toMatchObject({
      title: 'Request p95 latency',
      value: '14.8 s',
      footer: {
        rows: [
          { label: 'icon-motion-agent', value: '54.1 s', agent: 'icon-motion-agent' },
          { label: 'pirate-r7b-86cf', value: '7.0 s', agent: 'pirate-r7b-86cf' },
        ],
      },
    });
    expect(cmCards.get('latency')?.detail).toBeUndefined();

    // When only partial turn latency is available (e.g. Cloud Monitoring unavailable, 2 of 11 measured),
    // the card states the partial agent count ("2 of 11 agents") beside the figure.
    const partialTurnDoc: FleetMetricsDoc = {
      ...cmSelectedDoc,
      display_latency_id: 'turn_latency_p95',
      metrics: [
        cmSelectedDoc.metrics[0],
        { ...cmSelectedDoc.metrics[1], value: null, coverage: { measured: 0, in_scope: 11 } },
        cmSelectedDoc.metrics[2],
      ],
    };
    const partialCards = new Map(fleetMetricsCatalog({ doc: partialTurnDoc }).map((e) => [e.key, e.status]));
    expect(partialCards.get('latency')).toMatchObject({
      title: 'p95 latency',
      value: '208.0 s',
      detail: '2 of 11 agents',
    });

    // Mixed-source breakdown: when the fleet picks `turn_latency_p95` but `beta` only has Cloud Monitoring `latency_p95`,
    // Home's latency footer and `breakdowns.latency` both include `beta` via each agent's own `getDisplayedLatency`, labeled by source.
    const traceBasis = { kind: 'measured' as const, source: 'cloud_trace', label: 'Turns · Cloud Trace' };
    const mixedSourceDoc: FleetMetricsDoc = {
      schema: 'fleet-metrics/v1',
      range: '7d',
      start: '2026-11-20T00:00:00Z',
      end: '2026-11-27T00:00:00Z',
      display_latency_id: 'turn_latency_p95',
      metrics: [
        { id: 'active_deployments', label: 'Active deployments', unit: 'agents', kind: 'stock', value: 2, basis: { kind: 'measured', source: 'catalog' }, coverage: { measured: 2, in_scope: 2 } },
        { id: 'turn_latency_p95', label: 'p95 latency', unit: 'ms', kind: 'percentile', value: 1200, basis: traceBasis, coverage: { measured: 1, in_scope: 2 } },
        { id: 'latency_p95', label: 'Request p95 latency', unit: 'ms', kind: 'percentile', value: 4500, basis: cmBasis, coverage: { measured: 1, in_scope: 2 } },
      ],
      agents: [
        {
          agent: 'alpha',
          env: 'prod',
          target: 'cloud_run',
          display_latency_id: 'turn_latency_p95',
          values: { turn_latency_p95: { value: 1200, basis: traceBasis } },
        },
        {
          agent: 'beta',
          env: 'prod',
          target: 'cloud_run',
          display_latency_id: 'latency_p95',
          values: { latency_p95: { value: 4500, basis: cmBasis } },
        },
      ],
      notes: [],
    };
    const mixedCatalog = fleetKpiCatalog({
      rows: [row('alpha', 'prod'), row('beta', 'prod')],
      servingRows: 2,
      evals: null,
      fleetMetrics: mixedSourceDoc,
    });
    const mixedLatency = entry(mixedCatalog, 'latency');
    expect(mixedLatency.status.footer?.rows).toEqual([
      { label: 'beta', value: '4.5 s / request', share: 1, agent: 'beta' },
      { label: 'alpha', value: '1.2 s', share: 1200 / 4500, agent: 'alpha' },
    ]);
    expect(mixedLatency.breakdown?.rows).toEqual([
      { label: 'beta', agent: 'beta', value: '4.5 s', amount: 4500, source: 'Requests · Cloud Monitoring' },
      { label: 'alpha', agent: 'alpha', value: '1.2 s', amount: 1200, source: 'Turns · Cloud Trace' },
    ]);

    // Reverse mix: fleet picks Cloud Monitoring `latency_p95` ("Request p95 latency").
    // An agent carrying BOTH `latency_p95` and `turn_latency_p95` shows its own `latency_p95` (apples-to-apples with the card),
    // while an agent carrying ONLY `turn_latency_p95` falls back with `· turn`.
    const bothMetricsDoc: FleetMetricsDoc = {
      ...mixedSourceDoc,
      display_latency_id: 'latency_p95',
      agents: [
        {
          agent: 'alpha',
          env: 'prod',
          target: 'cloud_run',
          display_latency_id: 'turn_latency_p95',
          values: {
            turn_latency_p95: { value: 218100, basis: traceBasis },
            latency_p95: { value: 12000, basis: cmBasis },
          },
        },
        {
          agent: 'beta',
          env: 'prod',
          target: 'cloud_run',
          display_latency_id: 'latency_p95',
          values: { latency_p95: { value: 4500, basis: cmBasis } },
        },
        {
          agent: 'gamma',
          env: 'prod',
          target: 'cloud_run',
          display_latency_id: 'turn_latency_p95',
          values: { turn_latency_p95: { value: 1200, basis: traceBasis } },
        },
      ],
    };
    const reverseLatency = entry(
      fleetKpiCatalog({
        rows: [row('alpha', 'prod'), row('beta', 'prod'), row('gamma', 'prod')],
        servingRows: 3,
        evals: null,
        fleetMetrics: bothMetricsDoc,
      }),
      'latency',
    );
    expect(reverseLatency.status.footer?.rows).toEqual([
      { label: 'alpha', value: '12.0 s', share: 1, agent: 'alpha' },
      { label: 'beta', value: '4.5 s', share: 4500 / 12000, agent: 'beta' },
      { label: 'gamma', value: '1.2 s / turn', share: 1200 / 12000, agent: 'gamma' },
    ]);
    expect(reverseLatency.breakdown?.rows).toEqual([
      { label: 'alpha', agent: 'alpha', value: '12.0 s', amount: 12000, source: 'Requests · Cloud Monitoring' },
      { label: 'beta', agent: 'beta', value: '4.5 s', amount: 4500, source: 'Requests · Cloud Monitoring' },
      { label: 'gamma', agent: 'gamma', value: '1.2 s', amount: 1200, source: 'Turns · Cloud Trace' },
    ]);

    // Manager Home Tokens and Estimated spend breakdowns use fleet-metrics `by_model` (not only agents-list row.model,
    // which is null for deployed-only agents).
    const multiModelDoc: FleetMetricsDoc = {
      schema: 'fleet-metrics/v1',
      range: '7d',
      start: '2026-11-21T00:00:00Z',
      end: '2026-11-28T00:00:00Z',
      metrics: [
        {
          id: 'tokens',
          label: 'Tokens',
          unit: 'tokens',
          kind: 'count',
          value: 156594,
          basis: { kind: 'measured', source: 'bigquery', label: 'Turns · BigQuery' },
          coverage: { measured: 3, in_scope: 3 },
        },
        {
          id: 'spend',
          label: 'Estimated spend',
          unit: 'usd',
          kind: 'flow',
          value: 1.0048,
          basis: { kind: 'estimated', source: 'bigquery', label: 'Estimated · list price' },
          coverage: { measured: 3, in_scope: 3 },
          by_model: [
            { key: 'gemini-4-carbon', label: 'gemini-4-carbon', value: 0.9664, share: 0.9618 },
            { key: 'gemini-4-hydrogen', label: 'gemini-4-hydrogen', value: 0.0237, share: 0.0236 },
            { key: 'gemini-2.5-flash-lite', label: 'gemini-2.5-flash-lite', value: 0.0105, share: 0.0104 },
            { key: 'claude-sonnet-5-5', label: 'claude-sonnet-5-5', value: 0.0023, share: 0.0023 },
            { key: 'gemini-2.5-flash', label: 'gemini-2.5-flash', value: 0.0019, share: 0.0019 },
          ],
        },
      ],
      agents: [
        {
          agent: 'acc-design-agent',
          env: 'dev',
          target: 'cloud_run',
          values: {
            tokens: { value: 113645, basis: { kind: 'measured', source: 'bigquery' } },
            spend: {
              value: 0.9664,
              basis: { kind: 'estimated', source: 'bigquery' },
              by_model: [{ key: 'gemini-4-carbon', label: 'gemini-4-carbon', value: 0.9664, share: 1 }],
            },
          },
        },
        {
          agent: 'claude-sdk-agent',
          env: 'dev',
          target: 'cloud_run',
          values: {
            tokens: { value: 40863, basis: { kind: 'measured', source: 'bigquery' } },
            spend: {
              value: 0.026,
              basis: { kind: 'estimated', source: 'bigquery' },
              by_model: [
                { key: 'gemini-4-hydrogen', label: 'gemini-4-hydrogen', value: 0.0237, share: 0.9 },
                { key: 'claude-sonnet-5-5', label: 'claude-sonnet-5-5', value: 0.0023, share: 0.1 },
              ],
            },
          },
        },
        {
          agent: 'pirate-r11',
          env: 'dev',
          target: 'cloud_run',
          values: {
            tokens: { value: 2086, basis: { kind: 'measured', source: 'bigquery' } },
            spend: {
              value: 0.0105,
              basis: { kind: 'estimated', source: 'bigquery' },
              by_model: [{ key: 'gemini-2.5-flash-lite', label: 'gemini-2.5-flash-lite', value: 0.0105, share: 1 }],
            },
          },
        },
      ],
      notes: [],
    };
    const multiModelCatalog = fleetKpiCatalog({
      rows: [
        row('acc-design-agent', 'dev'),
        row('claude-sdk-agent', 'dev'),
        // Only pirate-r11 carries row.model; deployed-only rows have model: undefined.
        row('pirate-r11', 'dev', { model: 'gemini-2.5-flash-lite' }),
      ],
      servingRows: 3,
      evals: null,
      fleetMetrics: multiModelDoc,
    });
    const spendEntry = entry(multiModelCatalog, 'spend');
    expect(spendEntry.status.footer?.rows.map((r) => r.label)).toEqual([
      'gemini-4-carbon',
      'gemini-4-hydrogen',
      'gemini-2.5-flash-lite',
    ]);
    expect(spendEntry.breakdown?.rows.map((r) => r.label)).toEqual([
      'gemini-4-carbon',
      'gemini-4-hydrogen',
      'gemini-2.5-flash-lite',
      'claude-sonnet-5-5',
      'gemini-2.5-flash',
    ]);
    const tokensEntry = entry(multiModelCatalog, 'tokens');
    expect(tokensEntry.status.footer?.label).toBe('Top models by tokens (estimated from spend)');
    expect(tokensEntry.status.footer?.rows.map((r) => r.label)).toEqual([
      'gemini-4-carbon',
      'gemini-4-hydrogen',
      'claude-sonnet-5-5',
    ]);
    expect(tokensEntry.breakdown?.rows.map((r) => r.label)).toContain('gemini-4-carbon');
    expect(tokensEntry.breakdown?.rows.map((r) => r.label)).toContain('gemini-2.5-flash-lite');

    // Single-model agents require no spend-share approximation, so the footer keeps the exact label.
    const singleModelOnlyDoc: FleetMetricsDoc = {
      ...multiModelDoc,
      agents: multiModelDoc.agents.filter((a) => a.agent !== 'claude-sdk-agent'),
    };
    const singleModelCatalog = fleetKpiCatalog({
      rows: [row('acc-design-agent', 'dev'), row('pirate-r11', 'dev', { model: 'gemini-2.5-flash-lite' })],
      servingRows: 2,
      evals: null,
      fleetMetrics: singleModelOnlyDoc,
    });
    expect(entry(singleModelCatalog, 'tokens').status.footer?.label).toBe('Top models by tokens');
  });

  it('keeps Security incidents waiting while signals load and dashed on error even when SCC is ready', () => {
    const readyScc = {
      schema: 'source-status/v1' as const,
      sources: [
        { id: 'scc', label: 'Security Command Center', category: 'security' as const, status: 'ready' as const, feeds: ['security_incidents'], requirements: [] },
      ],
      notes: [],
    };
    const pending = fleetKpiCatalog({
      rows: [row('alpha', 'prod')],
      servingRows: 1,
      evals: null,
      signals: null,
      signalsPending: true,
      sourcesStatus: readyScc,
      sourcesPending: false,
    });
    expect(entry(pending, 'incidents').status).toMatchObject({ value: DASH, detail: '\u00a0' });

    const errored = fleetKpiCatalog({
      rows: [row('alpha', 'prod')],
      servingRows: 1,
      evals: null,
      signals: null,
      signalsPending: false,
      sourcesStatus: readyScc,
      sourcesPending: false,
    });
    expect(entry(errored, 'incidents').status).toMatchObject({ value: DASH, detail: ACC_KM_GAP_INCIDENTS });
  });

  it('counts distinct agents per model and sets read/agents on both Tokens and Spend by-model breakdowns', () => {
    const doc: FleetMetricsDoc = {
      schema: 'fleet-metrics/v1',
      range: '7d',
      start: '2026-11-21T00:00:00Z',
      end: '2026-11-28T00:00:00Z',
      metrics: [
        {
          id: 'tokens',
          label: 'Tokens',
          unit: 'tokens',
          kind: 'count',
          value: 3000,
          basis: { kind: 'measured', source: 'bigquery' },
          coverage: { measured: 2, in_scope: 3 },
          by_model: [
            { key: 'gemini-2.5-flash', label: 'gemini-2.5-flash', value: 2500, share: 2500 / 3000 },
            { key: 'gemini-2.5-pro', label: 'gemini-2.5-pro', value: 500, share: 500 / 3000 },
          ],
        },
        {
          id: 'spend',
          label: 'Estimated spend',
          unit: 'usd',
          kind: 'flow',
          value: 1.5,
          basis: { kind: 'estimated', source: 'bigquery' },
          coverage: { measured: 2, in_scope: 3 },
          by_model: [
            { key: 'gemini-2.5-flash', label: 'gemini-2.5-flash', value: 1.2, share: 0.8 },
            { key: 'gemini-2.5-pro', label: 'gemini-2.5-pro', value: 0.3, share: 0.2 },
          ],
        },
      ],
      agents: [
        // alpha serves in both dev and prod on gemini-2.5-flash -> counted once as 1 distinct agent.
        {
          agent: 'alpha',
          env: 'prod',
          target: 'cloud_run',
          values: {
            tokens: { value: 1000, basis: { kind: 'measured', source: 'bigquery' }, by_model: [{ key: 'gemini-2.5-flash', label: 'gemini-2.5-flash', value: 1000, share: 1 }] },
            spend: { value: 0.5, basis: { kind: 'estimated', source: 'bigquery' }, by_model: [{ key: 'gemini-2.5-flash', label: 'gemini-2.5-flash', value: 0.5, share: 1 }] },
          },
        },
        {
          agent: 'alpha',
          env: 'dev',
          target: 'cloud_run',
          values: {
            tokens: { value: 500, basis: { kind: 'measured', source: 'bigquery' }, by_model: [{ key: 'gemini-2.5-flash', label: 'gemini-2.5-flash', value: 500, share: 1 }] },
            spend: { value: 0.2, basis: { kind: 'estimated', source: 'bigquery' }, by_model: [{ key: 'gemini-2.5-flash', label: 'gemini-2.5-flash', value: 0.2, share: 1 }] },
          },
        },
        // beta uses both models -> gemini-2.5-flash has 2 distinct agents (alpha, beta), gemini-2.5-pro has 1 (beta).
        {
          agent: 'beta',
          env: 'prod',
          target: 'cloud_run',
          values: {
            tokens: {
              value: 1500,
              basis: { kind: 'measured', source: 'bigquery' },
              by_model: [
                { key: 'gemini-2.5-flash', label: 'gemini-2.5-flash', value: 1000, share: 2 / 3 },
                { key: 'gemini-2.5-pro', label: 'gemini-2.5-pro', value: 500, share: 1 / 3 },
              ],
            },
            spend: {
              value: 0.8,
              basis: { kind: 'estimated', source: 'bigquery' },
              by_model: [
                { key: 'gemini-2.5-flash', label: 'gemini-2.5-flash', value: 0.5, share: 0.625 },
                { key: 'gemini-2.5-pro', label: 'gemini-2.5-pro', value: 0.3, share: 0.375 },
              ],
            },
          },
        },
      ],
      notes: [],
    };
    const catalog = fleetKpiCatalog({
      rows: [
        row('alpha', 'prod', { model: 'gemini-2.5-flash' }),
        row('alpha', 'dev', { model: 'gemini-2.5-flash' }),
        row('beta', 'prod', { model: 'gemini-2.5-flash' }),
        row('gamma', 'prod', { model: 'gemini-2.5-flash' }),
      ],
      servingRows: 4,
      evals: null,
      fleetMetrics: doc,
    });

    const tokenFlash = entry(catalog, 'tokens').breakdown?.rows.find((r) => r.label === 'gemini-2.5-flash');
    const tokenPro = entry(catalog, 'tokens').breakdown?.rows.find((r) => r.label === 'gemini-2.5-pro');
    expect(tokenFlash).toMatchObject({ read: 2, agents: 3 });
    expect(tokenPro).toMatchObject({ read: 1, agents: 1 });

    const spendFlash = entry(catalog, 'spend').breakdown?.rows.find((r) => r.label === 'gemini-2.5-flash');
    const spendPro = entry(catalog, 'spend').breakdown?.rows.find((r) => r.label === 'gemini-2.5-pro');
    expect(spendFlash).toMatchObject({ read: 2, agents: 3 });
    expect(spendPro).toMatchObject({ read: 1, agents: 1 });
  });

  it('builds requests and error breakdowns from substituted local turns/turn_error_rate in local-only workspaces', () => {
    const localDoc: FleetMetricsDoc = {
      schema: 'fleet-metrics/v1',
      range: '7d',
      start: '2026-11-21T00:00:00Z',
      end: '2026-11-28T00:00:00Z',
      metrics: [
        {
          id: 'active_deployments',
          label: 'Active deployments',
          unit: 'count',
          kind: 'stock',
          value: 0,
          basis: { kind: 'measured', source: 'catalog' },
          coverage: { measured: 2, in_scope: 2 },
        },
        {
          id: 'requests',
          label: 'Requests',
          unit: 'count',
          kind: 'count',
          value: null,
          basis: { kind: 'unmeasured', source: 'none' },
          coverage: { measured: 0, in_scope: 0 },
        },
        {
          id: 'error_rate',
          label: 'Error rate',
          unit: 'ratio',
          kind: 'ratio',
          value: null,
          basis: { kind: 'unmeasured', source: 'none' },
          coverage: { measured: 0, in_scope: 0 },
        },
        {
          id: 'turns',
          label: 'Turns',
          unit: 'count',
          kind: 'count',
          value: 14,
          basis: { kind: 'measured', source: 'local', label: 'Local sessions' },
          coverage: { measured: 2, in_scope: 2 },
        },
        {
          id: 'turn_error_rate',
          label: 'Turn error rate',
          unit: 'ratio',
          kind: 'ratio',
          value: 0.25,
          basis: { kind: 'measured', source: 'local', label: 'Local sessions' },
          coverage: { measured: 2, in_scope: 2 },
        },
      ],
      agents: [
        {
          agent: 'local-a',
          env: 'local',
          target: 'local',
          values: {
            turns: { value: 10, basis: { kind: 'measured', source: 'local' } },
            turn_error_rate: { value: 0.2, basis: { kind: 'measured', source: 'local' } },
          },
        },
        {
          agent: 'local-b',
          env: 'local',
          target: 'local',
          values: {
            turns: { value: 4, basis: { kind: 'measured', source: 'local' } },
            turn_error_rate: { value: 0.5, basis: { kind: 'measured', source: 'local' } },
          },
        },
      ],
      notes: [],
    };
    const localRow = (agent: string): AgentRow => ({
      agent,
      target: 'local',
      where: `agents/${agent}`,
      state: 'not deployed',
      stage: 'Build',
      you_can: [],
    });
    const catalog = fleetKpiCatalog({
      rows: [localRow('local-a'), localRow('local-b')],
      servingRows: 0,
      evals: null,
      fleetMetrics: localDoc,
    });
    const reqEntry = entry(catalog, 'requests');
    expect(reqEntry.status).toMatchObject({ title: 'Turns', value: '14' });
    expect(reqEntry.breakdown).toMatchObject({
      by: 'agent',
      coverage: { read: 2, of: 2 },
      rows: [
        { label: 'local-a', agent: 'local-a', value: '10', amount: 10 },
        { label: 'local-b', agent: 'local-b', value: '4', amount: 4 },
      ],
    });
    const errEntry = entry(catalog, 'errors');
    expect(errEntry.status).toMatchObject({ value: '25%' });
    expect(errEntry.breakdown).toMatchObject({
      by: 'agent',
      coverage: { read: 2, of: 2 },
      rows: [
        { label: 'local-b', agent: 'local-b', value: '50%', amount: 0.5 },
        { label: 'local-a', agent: 'local-a', value: '20%', amount: 0.2 },
      ],
    });
  });

  it('rounds fractional spend-weighted token splits to integer token counts in footer and breakdown rows', () => {
    const doc: FleetMetricsDoc = {
      schema: 'fleet-metrics/v1',
      range: '7d',
      start: '2026-11-20T00:00:00Z',
      end: '2026-11-27T00:00:00Z',
      metrics: [
        {
          id: 'tokens',
          label: 'Tokens, 7 days',
          unit: 'tokens',
          kind: 'flow',
          value: 6821,
          basis: { kind: 'measured', source: 'cloud_trace', label: 'Turns · Cloud Trace' },
          coverage: { measured: 1, in_scope: 1 },
        },
      ],
      agents: [
        {
          agent: 'alpha',
          env: 'prod',
          target: 'cloud_run',
          values: {
            tokens: {
              value: 6821,
              basis: { kind: 'measured', source: 'cloud_trace', label: 'Turns · Cloud Trace' },
            },
            spend: {
              value: 1,
              basis: { kind: 'estimated', source: 'catalog', label: 'Estimated · list price' },
              by_model: [
                { key: 'gemini-2.5-flash-lite', label: 'gemini-2.5-flash-lite', value: 0.6, share: 0.6 },
                { key: 'gemini-2.5-flash', label: 'gemini-2.5-flash', value: 0.4, share: 0.4 },
              ],
            },
          },
        },
      ],
      notes: [],
    };
    const catalog = fleetKpiCatalog({
      rows: [row('alpha', 'prod')],
      servingRows: 1,
      evals: null,
      fleetMetrics: doc,
    });
    const tokEntry = entry(catalog, 'tokens');
    // 6821 * 0.6 = 4092.6 -> "4,093" (integer, never "4,092.6"); 6821 * 0.4 = 2728.4 -> "2,728".
    expect(tokEntry.status.footer?.rows.map((r) => [r.label, r.value])).toEqual([
      ['gemini-2.5-flash-lite', '4,093'],
      ['gemini-2.5-flash', '2,728'],
    ]);
    expect(tokEntry.breakdown?.rows.map((r) => [r.label, r.value])).toEqual([
      ['gemini-2.5-flash-lite', '4,093'],
      ['gemini-2.5-flash', '2,728'],
    ]);
  });

  it('supplements partial fleet spend by_model with row.model for unattributed agents without double-counting compact payloads', () => {
    const partialDoc: FleetMetricsDoc = {
      schema: 'fleet-metrics/v1',
      range: '7d',
      start: '2026-11-20T00:00:00Z',
      end: '2026-11-27T00:00:00Z',
      metrics: [
        {
          id: 'spend',
          label: 'Estimated spend',
          unit: 'usd',
          kind: 'flow',
          value: 1.6,
          basis: { kind: 'estimated', source: 'cloudbilling_catalog', label: 'Estimated · list price' },
          coverage: { measured: 2, in_scope: 2 },
          by_model: [{ key: 'gemini-3.8-flash', label: 'gemini-3.8-flash', value: 0.4, share: 1 }],
        },
      ],
      agents: [
        {
          agent: 'alpha',
          env: 'prod',
          target: 'cloud_run',
          values: {
            spend: {
              value: 0.4,
              basis: { kind: 'estimated', source: 'cloudbilling_catalog' },
              by_model: [{ key: 'gemini-3.8-flash', label: 'gemini-3.8-flash', value: 0.4, share: 1 }],
            },
          },
        },
        {
          agent: 'beta',
          env: 'prod',
          target: 'cloud_run',
          values: {
            spend: {
              value: 1.2,
              basis: { kind: 'estimated', source: 'cloudbilling_catalog' },
            },
          },
        },
      ],
      notes: [],
    };
    const partialSpend = entry(
      fleetKpiCatalog({
        rows: [
          { ...row('alpha', 'prod'), model: 'gemini-3.8-flash' },
          { ...row('beta', 'prod'), model: 'gemini-2.5-pro' },
        ],
        servingRows: 2,
        evals: null,
        fleetMetrics: partialDoc,
      }),
      'spend',
    );
    expect(partialSpend.breakdown?.rows.map((r) => [r.label, r.value])).toEqual([
      ['gemini-2.5-pro', '$1.20'],
      ['gemini-3.8-flash', '$0.40'],
    ]);

    // Compact payload where metric.by_model already covers 100% of metric.value while agent entry omits by_model: never double-count.
    const compactDoc: FleetMetricsDoc = {
      ...partialDoc,
      metrics: [
        {
          ...partialDoc.metrics[0]!,
          value: 1.2,
          coverage: { measured: 1, in_scope: 1 },
          by_model: [{ key: 'gemini-2.5-pro', label: 'gemini-2.5-pro', value: 1.2, share: 1 }],
        },
      ],
      agents: [partialDoc.agents[1]!],
    };
    const compactSpend = entry(
      fleetKpiCatalog({
        rows: [{ ...row('beta', 'prod'), model: 'gemini-2.5-pro' }],
        servingRows: 1,
        evals: null,
        fleetMetrics: compactDoc,
      }),
      'spend',
    );
    expect(compactSpend.breakdown?.rows.map((r) => [r.label, r.value])).toEqual([['gemini-2.5-pro', '$1.20']]);
  });
});
