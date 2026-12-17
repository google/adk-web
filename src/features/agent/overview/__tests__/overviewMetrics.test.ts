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

// The Agent Overview's numbers (`overviewMetrics.ts`): the shared key metrics catalog (`agentKpiCatalog`) and its
// readings across Build, Evaluate, Ship and Operate.
import { describe, expect, it } from 'vitest';
import { ROUTES } from '../../../../routes.ts';
import type { AgentRow, EvalRunListDoc, TraceSeriesDoc } from '../../../../hub/index.ts';
import type { AdkAppGraph, MetricSummary } from '../../../../platform/core/adkTypes.ts';
import { decodeEvalRun } from '../../../../platform/evals/evalRunModel.ts';
import { overviewFactsOf, type OverviewFacts } from '../../../../platform/fleet/agentOverviewModel.ts';
import { agentKpiCatalog, agentKpiDefaults, agentTraceTargetsOf, type OverviewSources } from '../../../../platform/metrics/overviewMetrics.ts';
import { DASH, kpiTotals, loadingLine, type KpiSeries } from '../../../../platform/metrics/fleetKpis.ts';
import { KEY_METRICS_DEFAULT } from '../../../../platform/shared/keyMetricsStore.ts';
import {
  ACC_KM_GAP_INCIDENTS,
  ACC_KM_GAP_SPEND,
  ACC_KM_GAP_VULNERABILITIES,
  ACC_KM_NOT_DEPLOYED,
  ACC_KM_NO_LATENCY,
  ACC_KM_NO_TRACED_TURNS,
  ACC_KM_NO_TRAFFIC,
  ACC_KM_REQUESTS_24H,
  ACC_KM_SPEND,
  ACC_KM_SPEND_ESTIMATED,
  ACC_KM_SPEND_INLINE_LIST,
  ACC_KM_SPEND_MONTH,
  ACC_KM_VULNERABILITIES,
  ACC_OVERVIEW_NO_EVAL_RUNS,
  ACC_OVERVIEW_NO_TREE,
  ACC_OVERVIEW_NEEDS_REGISTRATION,
  ACC_OVERVIEW_NOT_DEPLOYED,
  ACC_OVERVIEW_NOT_MEASURED,
} from '../../../../copy.ts';

const row = (over: Partial<AgentRow>): AgentRow => ({ agent: 'a', target: 'local', where: 'agents/a', state: 'not deployed', state_kind: 'local', you_can: [], stage: 'Build', ...over });
const deployed = (env: string, over: Partial<AgentRow> = {}) => row({ env, target: 'cloud_run', where: 'p / r', state: 'serving', state_kind: 'serving', stage: 'Dev', ...over });
const facts = (over: Partial<OverviewFacts> = {}): OverviewFacts => ({ agent: 'a', rows: [row({})], runs: [], revision: null, revisionEnv: null, ...over });
const graph: AdkAppGraph = {
  name: 'a',
  root_agent: { name: 'root', model: 'gemini-2.5-flash', tools: [{ name: 't1' }, { name: 't2' }] as never, sub_agents: [{ name: 'helper', tools: [{ name: 't3' }] as never }] },
};
const summaries: MetricSummary[] = [
  { id: 'requests', label: 'Requests', value: 10_800, unit: 'requests' },
  { id: 'errors', label: 'Server errors', value: 97, unit: 'requests', detail: '0.9% of requests, last 24 hours' },
  { id: 'latency', label: 'p95 latency', value: 3_000, unit: 'ms' },
  { id: 'tokens', label: 'Tokens', value: 1_800_000, unit: 'count' },
];

describe('agentKpiCatalog (the shared list, A7)', () => {
  const traceDoc = (turns: number, errors: number, tokens: number, p95: number): TraceSeriesDoc => ({
    schema: 'trace-series/v1',
    agent: 'a',
    env: 'prod',
    source: 'cloud_trace',
    since: '',
    until: '',
    bucket_seconds: 86400,
    tokens: true,
    complete: true,
    buckets: [{ start: '', turns, errors, p50_ms: null, p95_ms: p95, input_tokens: tokens, output_tokens: 0 }],
  });
  const reads: KpiSeries[] = [{ target: { agent: 'a', env: 'prod' }, now: traceDoc(200, 4, 5000, 900), prior: traceDoc(100, 4, 2500, 1200) }];
  const live = facts({ rows: [row({}), deployed('prod')] });
  const keys = (s: OverviewSources, series = reads) => agentKpiCatalog({ sources: s, totals: kpiTotals(series) });
  const status = (catalog: ReturnType<typeof agentKpiCatalog>, key: string) => catalog.find((e) => e.key === key)!.status;

  it("keys Phil's seven, then ours, then Monitoring's other scorecards, so the default draws on every agent", () => {
    const catalog = keys({ facts: live, graph, summaries: [...summaries, { id: 'savings', label: 'Compaction savings', value: 3, unit: 'count' }] });
    expect(catalog.map((e) => e.key)).toEqual(['tokens', 'spend', 'active', 'incidents', 'requests', 'errors', 'latency', 'pass-rate', 'revision', 'model', 'tools', 'sub-agents', 'savings']);
    expect(KEY_METRICS_DEFAULT.every((k) => catalog.some((e) => e.key === k))).toBe(true);
    expect(catalog.every((e) => e.status.id === `agent-kpi-${e.key}`)).toBe(true);
  });

  it('reads Build from the agent tree, Evaluate from runs, and Ship from rows and serving revision', () => {
    const evaluated = facts({
      rows: [row({}), deployed('dev'), deployed('staging'), deployed('prod', { state: 'not deployed', state_kind: 'not-deployed' })],
      runs: [
        decodeEvalRun({
          run_id: 'r',
          state: 'COMPLETED',
          engine: 'agents-cli',
          counts: { total: 10, passed: 7, failed: 3, errored: 0, infra_excluded: 0 },
        })!,
      ],
      revision: 'r-42',
      revisionEnv: 'staging',
    });
    const catalog = keys({ facts: evaluated, graph, summaries: [] }, []);
    expect(status(catalog, 'model').value).toBe('gemini-2.5-flash');
    expect(status(catalog, 'tools').value).toBe('3');
    expect(status(catalog, 'sub-agents').value).toBe('1');
    expect(status(catalog, 'pass-rate').value).toBe('70%');
    expect(status(catalog, 'active').value).toBe('2');
    expect(status(catalog, 'revision').value).toBe('r-42');

    const emptyCatalog = keys({ facts: facts(), graph: null, summaries: [] }, []);
    expect(status(emptyCatalog, 'tools')).toMatchObject({ value: DASH, detail: ACC_OVERVIEW_NO_TREE });
    expect(status(emptyCatalog, 'pass-rate').detail).toBe(ACC_OVERVIEW_NO_EVAL_RUNS);
    expect(status(emptyCatalog, 'active')).toMatchObject({ value: '0', detail: ACC_OVERVIEW_NOT_DEPLOYED });
  });

  it('routes Build metrics to the Playground', () => {
    const catalog = keys({ facts: live, graph, summaries: [] });
    for (const k of ['model', 'tools', 'sub-agents']) {
      expect(catalog.find((e) => e.key === k)!.route).toBe(ROUTES.DEV_TOOLS_ADK_PLAYGROUND);
    }
  });

  it('reads tokens, requests, error rate and p95 from the trace series, with the prior 7 days as the trend', () => {
    const catalog = keys({ facts: live, graph, summaries: [] });
    expect(status(catalog, 'tokens')).toMatchObject({ value: '5,000', change: { direction: 'up', tone: 'neutral' } });
    expect(status(catalog, 'requests').value).toBe('200');
    expect(status(catalog, 'errors')).toMatchObject({ value: '2.0%', change: { direction: 'down', tone: 'good' } });
    expect(status(catalog, 'latency')).toMatchObject({ value: '900 ms', change: { direction: 'down', tone: 'good' } });
    expect(status(catalog, 'tokens').footer).toBeUndefined();
  });

  it("falls back to Monitoring's scorecard when the series has no traffic (not for latency), and says Not deployed with nothing serving", () => {
    const quiet: KpiSeries[] = [{ target: { agent: 'a', env: 'prod' }, now: traceDoc(0, 0, 0, 0), prior: null }];
    const catalog = keys({ facts: live, graph, summaries }, quiet);
    expect(status(catalog, 'requests').value).toBe('10.8K');
    expect(status(catalog, 'requests').change).toBeUndefined();
    // Latency is turn latency: Monitoring's request p95 never stands in for it, and when Cloud Monitoring has
    // requests it says no traced turns rather than claiming no traffic.
    expect(status(catalog, 'latency')).toMatchObject({ value: DASH, detail: ACC_KM_NO_TRACED_TURNS });
    const unmeasured = keys({ facts: live, graph, summaries: [{ id: 'savings', label: 'Compaction savings', unit: 'count' }] }, quiet);
    expect(status(unmeasured, 'requests').detail).toBe(ACC_KM_NO_TRAFFIC);
    expect(status(unmeasured, 'savings').detail).toBe(ACC_OVERVIEW_NOT_MEASURED);
    const local = agentKpiCatalog({ sources: { facts: facts(), graph, summaries: [] }, totals: kpiTotals([]) });
    expect(status(local, 'requests')).toMatchObject({ value: DASH, detail: ACC_KM_NOT_DEPLOYED });
  });

  it('never fills turn latency from Cloud Monitoring, formats error rate from summary.rate, and keeps idle zero-traffic honest', () => {
    const bqNoLatency: KpiSeries[] = [
      {
        target: { agent: 'a', env: 'prod' },
        now: {
          ...traceDoc(150, 3, 4200, 0),
          source: 'bigquery',
          buckets: [{ start: '', turns: 150, errors: 3, p50_ms: null, p95_ms: null, input_tokens: 4200, output_tokens: 0 }],
        },
        prior: null,
      },
    ];
    const cmSummaries: MetricSummary[] = [
      { id: 'requests', label: 'Requests', value: 500, unit: 'requests' },
      { id: 'errors', label: 'Server errors', value: 15, unit: 'requests', rate: 0.03, detail: '3.0% of requests, last 7 days' },
      { id: 'latency', label: 'p95 latency', value: 1_850, unit: 'ms', detail: 'median of buckets, last 7 days' },
    ];

    // A measured 7-day trace series ("Turns, 7 days") beats a 24-hour Monitoring summary; only a 7-day hub
    // Cloud Monitoring reading (`requestsReading`) wins for `Requests, 7 days`. Provenance lives in hover only.
    const hybrid = keys({ facts: live, graph, summaries: cmSummaries }, bqNoLatency);
    expect(status(hybrid, 'requests')).toMatchObject({ title: 'Turns, 7 days', value: '150' });
    expect(status(hybrid, 'requests').detail).toBeUndefined();
    expect(status(hybrid, 'requests').hover?.bullets?.map((b) => b.text)).toContain('Turns (BigQuery)');
    expect(status(hybrid, 'errors').value).toBe('2.0%');
    expect(status(hybrid, 'errors').detail).toBeUndefined();
    expect(status(hybrid, 'errors').hover?.bullets?.map((b) => b.text)).toContain('Turns (BigQuery)');
    expect(status(hybrid, 'tokens').value).toBe('4,200');
    expect(status(hybrid, 'latency')).toMatchObject({ value: DASH, detail: ACC_KM_NO_LATENCY });

    const withHubCmRequests = agentKpiCatalog({
      sources: { facts: live, graph, summaries: cmSummaries },
      totals: kpiTotals(bqNoLatency),
      requestsReading: {
        value: 500,
        previous: 400,
        deltaRatio: 0.25,
        basis: { kind: 'measured', source: 'cloud_monitoring', label: 'Requests · Cloud Monitoring' },
        env: 'prod',
        series: null,
      },
    });
    expect(status(withHubCmRequests, 'requests')).toMatchObject({
      title: 'Requests, 7 days',
      value: '500',
    });
    expect(status(withHubCmRequests, 'requests').detail).toBeUndefined();
    expect(status(withHubCmRequests, 'requests').hover?.bullets?.map((b) => b.text)).toContain('Measured: Requests · Cloud Monitoring');

    // Without Cloud Monitoring requests, the slot falls back to trace-series turns labeled "Turns, 7 days" with basis in hover.
    const turnsOnly = keys({ facts: live, graph, summaries: [] }, bqNoLatency);
    expect(status(turnsOnly, 'requests')).toMatchObject({ title: 'Turns, 7 days', value: '150' });
    expect(status(turnsOnly, 'requests').detail).toBeUndefined();
    expect(status(turnsOnly, 'requests').hover?.bullets?.map((b) => b.text)).toContain('Turns (BigQuery)');

    // With 0 trace-series turns (even when trace source is BigQuery), Monitoring's 24h summary backs Requests
    // titled honestly as "Requests, 24 hours" with "Last 24 hours" in hover, and Error rate uses summary.rate.
    const quiet: KpiSeries[] = [{ target: { agent: 'a', env: 'prod' }, now: { ...traceDoc(0, 0, 0, 0), source: 'bigquery' }, prior: null }];
    const fallback = keys({ facts: live, graph, summaries: cmSummaries }, quiet);
    expect(status(fallback, 'requests')).toMatchObject({
      title: ACC_KM_REQUESTS_24H,
      value: '500',
    });
    expect(status(fallback, 'requests').detail).toBeUndefined();
    expect(status(fallback, 'requests').hover?.meta).toBe('Last 24 hours');
    expect(status(fallback, 'requests').hover?.bullets?.map((b) => b.text)).toContain('Cloud Monitoring');
    expect(status(fallback, 'errors')).toMatchObject({ value: '3.0%', detail: '\u00a0' });
    expect(status(fallback, 'errors').hover?.bullets?.map((b) => b.text)).toEqual(['3.0% of requests, last 7 days']);
    expect(status(fallback, 'latency')).toMatchObject({ value: DASH, detail: ACC_KM_NO_TRACED_TURNS });

    // Another Monitoring scorecard in ms keeps the form of the Nov 24 drift fix (S03-3): the unit in the figure, how the
    // hub measured it in the hover card, nothing under the figure.
    const ttft: MetricSummary = { id: 'ttft', label: 'Time to first token', value: 1_200, unit: 'ms', detail: 'median of buckets, last 24 hours' };
    const withTtft = keys({ facts: live, graph, summaries: [...cmSummaries, ttft] }, quiet);
    expect(status(withTtft, 'ttft')).toMatchObject({ value: '1.2 s', unit: undefined, detail: '\u00a0' });
    expect(status(withTtft, 'ttft').hover?.bullets?.map((b) => b.text)).toEqual(['median of buckets, last 24 hours']);

    // When Cloud Monitoring also reports 0 requests, keep DASH + ACC_KM_NO_TRAFFIC rather than 0 with blank detail.
    const idleSummaries: MetricSummary[] = [
      { id: 'requests', label: 'Requests', value: 0, unit: 'requests' },
      { id: 'errors', label: 'Server errors', value: 0, unit: 'requests' },
      { id: 'latency', label: 'p95 latency', unit: 'ms' },
    ];
    const idle = keys({ facts: live, graph, summaries: idleSummaries }, quiet);
    expect(status(idle, 'requests')).toMatchObject({ value: DASH, detail: ACC_KM_NO_TRAFFIC });
    expect(status(idle, 'errors')).toMatchObject({ value: DASH, detail: ACC_KM_NO_TRAFFIC });
    expect(status(idle, 'latency')).toMatchObject({ value: DASH, detail: ACC_KM_NO_TRAFFIC });
  });

  it('keeps our readings under their shared keys and says why spend and incidents are a dash', () => {
    const catalog = keys({
      facts: facts({
        rows: [row({}), deployed('prod')],
        runs: [
          decodeEvalRun({
            run_id: 'r',
            state: 'COMPLETED',
            engine: 'agents-cli',
            counts: { total: 10, passed: 9, failed: 1, errored: 0, infra_excluded: 0 },
            finished_at: '2026-11-01T00:00:00Z',
          })!,
        ],
      }),
      graph,
      summaries: [],
    });
    expect(status(catalog, 'pass-rate').value).toBe('90%');
    expect(status(catalog, 'model').value).toBe('gemini-2.5-flash');
    expect(status(catalog, 'active').value).toBe('1');
    expect(status(catalog, 'spend')).toMatchObject({ value: DASH, detail: ACC_KM_GAP_SPEND });
    expect(status(catalog, 'incidents')).toMatchObject({ value: DASH, detail: ACC_KM_GAP_INCIDENTS });
    expect(catalog.find((e) => e.key === 'pass-rate')!.route).toBe(ROUTES.DEV_TOOLS_ADK_EVAL_RUNS);
  });

  it('dashes the series metrics while the reads are out', () => {
    const catalog = agentKpiCatalog({ sources: { facts: live, graph, summaries: [] } });
    expect(status(catalog, 'tokens').value).toBe(DASH);
  });
  it('waits, not Not deployed or a gap, while the revision read and Monitoring are out', () => {
    const empty: KpiSeries[] = [{ target: { agent: 'a', env: 'prod' }, now: null, prior: null }];
    const catalog = keys({ facts: facts({ rows: [row({}), deployed('prod')], revisionLoading: true }), graph }, empty);
    for (const key of ['revision', 'spend', 'tokens']) expect(status(catalog, key)).toMatchObject({ value: DASH, detail: '\u00a0' });
    const done = keys({ facts: facts({ rows: [row({}), deployed('prod')] }), graph, summaries: [] }, empty);
    expect(status(done, 'revision').detail).toBe(ACC_OVERVIEW_NOT_DEPLOYED);
    expect(status(done, 'spend').detail).toBe(ACC_KM_GAP_SPEND);
  });

  it("reads an extension's spend metric and waits for the metrics read before saying spend is a gap", () => {
    const sources = { facts: facts({ rows: [row({}), deployed('prod')] }), graph, summaries: [] };
    const waiting = agentKpiCatalog({ sources, metricsPending: true });
    expect(status(waiting, 'spend')).toMatchObject({ value: DASH, detail: '\u00a0' });
    const metered = agentKpiCatalog({ sources, spendRows: [{ ...deployed('prod'), details: [{ label: 'Spend', value: '$12.50' }] }] });
    expect(status(metered, 'spend').value).toBe('$12.50');
  });

  it('falls back to trace-series 7d estimated spend with trend and sparkline while preserving summary and row spend precedence', () => {
    const pricedDoc = (days: { start: string; cost: number }[]): TraceSeriesDoc => ({
      schema: 'trace-series/v1',
      agent: 'a',
      env: 'prod',
      source: 'cloud_trace',
      since: '',
      until: '',
      bucket_seconds: 86400,
      tokens: true,
      complete: true,
      cost: { source: 'cloudbilling_catalog', snapshot: '2026-11-16', priced_turns: 20, unpriced_turns: 0 },
      buckets: days.map((d) => ({ start: d.start, turns: 10, errors: 0, p50_ms: 100, p95_ms: 200, input_tokens: 500, output_tokens: 50, cost_usd: d.cost })),
    });
    const pricedSeries: KpiSeries[] = [
      {
        target: { agent: 'a', env: 'prod' },
        now: pricedDoc([
          { start: '2026-11-05T00:00:00Z', cost: 0.5 },
          { start: '2026-11-06T00:00:00Z', cost: 1.0 },
          { start: '2026-11-07T00:00:00Z', cost: 1.5 },
        ]),
        prior: pricedDoc([
          { start: '2026-11-01T00:00:00Z', cost: 1.0 },
          { start: '2026-11-02T00:00:00Z', cost: 1.0 },
        ]),
      },
    ];
    const totals = kpiTotals(pricedSeries);
    const baseSources: OverviewSources = { facts: live, graph, summaries: [] };

    // Trace-series fallback when summary and row spend are absent.
    const estimated = agentKpiCatalog({ sources: baseSources, totals });
    expect(status(estimated, 'spend')).toMatchObject({
      title: ACC_KM_SPEND_ESTIMATED,
      value: '$3.00',
      detail: ACC_KM_SPEND_INLINE_LIST,
      change: { direction: 'up', tone: 'neutral', amount: '50.0%' },
    });
    expect(status(estimated, 'spend').series?.values).toEqual([0.5, 1, 1.5]);

    // Row spend wins over trace-series estimate.
    const fromRow = agentKpiCatalog({
      sources: baseSources,
      totals,
      spendRows: [{ ...deployed('prod'), details: [{ label: 'Spend this month', value: '$18' }] }],
    });
    expect(status(fromRow, 'spend')).toMatchObject({ title: ACC_KM_SPEND_MONTH, value: '$18.00' });

    // Monitoring spend summary wins over both row spend and trace-series estimate.
    const fromSummary = agentKpiCatalog({
      sources: { ...baseSources, summaries: [{ id: 'spend', label: 'Spend', value: 45, unit: 'usd', detail: 'From billing' }] },
      totals,
      spendRows: [{ ...deployed('prod'), details: [{ label: 'Spend this month', value: '$18' }] }],
    });
    expect(status(fromSummary, 'spend')).toMatchObject({ title: ACC_KM_SPEND, value: '$45.00' });
  });

  it('keys Overview KPIs on row facts for eval-only, traces-only, eval+traces, and mixed (none + endpoint) agents', () => {
    const NOW = Date.UTC(2026, 10, 22, 12);
    const noneRow = (over: Partial<AgentRow>): AgentRow => ({
      agent: 'a',
      env: 'dev',
      target: 'none',
      where: 'acme-dev',
      state: 'Eval results only',
      state_kind: 'not-deployed',
      you_can: ['view'],
      stage: 'Build',
      ...over,
    });
    const harborDoc: EvalRunListDoc = {
      schema: 'eval-runs-list/v1',
      agent: 'a',
      runs: [
        {
          run_id: 'harbor-latest',
          state: 'COMPLETED',
          verdict: 'FAIL',
          eval_verdict: { verdict: 'regressed', baseline_run_id: 'harbor-base', dataset_changed: false, all_crashed: false },
          engine: 'harbor',
          display_name: 'candidate-v2',
          finished_at: '2026-11-21T10:00:00Z',
          dataset: { id: 'tasks', name: 'tasks' },
          metrics: [{ name: 'reward', producer: 'BENCHMARK_ORACLE', mean: 0.45, threshold: null, pass_rate: null }],
          counts: { total: 10, passed: 0, failed: 0, errored: 0, infra_excluded: 0, scored: 10 },
          labels: {},
        },
        {
          run_id: 'harbor-base',
          state: 'COMPLETED',
          verdict: 'PASS',
          eval_verdict: { verdict: 'passing', baseline_run_id: null, dataset_changed: false, all_crashed: false },
          engine: 'harbor',
          display_name: 'baseline-v1',
          finished_at: '2026-11-20T10:00:00Z',
          dataset: { id: 'tasks', name: 'tasks' },
          metrics: [{ name: 'reward', producer: 'BENCHMARK_ORACLE', mean: 0.85, threshold: null, pass_rate: null }],
          counts: { total: 10, passed: 0, failed: 0, errored: 0, infra_excluded: 0, scored: 10 },
          labels: { baseline: 'true' },
        },
      ],
    } as unknown as EvalRunListDoc;

    // 1. Eval-only: eval tiles only (latest score with change, runs in range, best score); no deployment or trace tiles.
    const evalOnlyFacts = overviewFactsOf('a', [noneRow({ has_evals: true, has_traces: false })], harborDoc);
    const evalOnlyCatalog = agentKpiCatalog({ sources: { facts: evalOnlyFacts, now: NOW }, totals: kpiTotals([]) });
    expect(evalOnlyCatalog.map((e) => e.key)).toEqual(['eval-score', 'eval-runs', 'eval-best', 'pass-rate']);
    expect(agentKpiDefaults(evalOnlyFacts, 'builder')).toEqual(['eval-score', 'eval-runs', 'eval-best']);
    expect(status(evalOnlyCatalog, 'eval-score')).toMatchObject({
      value: '0.45',
      detail: 'tasks',
      change: { direction: 'down', tone: 'bad', amount: '0.40' },
    });
    expect(status(evalOnlyCatalog, 'eval-runs')).toMatchObject({ value: '2', detail: 'in last 7 days' });
    expect(status(evalOnlyCatalog, 'eval-best')).toMatchObject({ value: '0.85', detail: 'tasks' });
    expect(agentTraceTargetsOf(evalOnlyFacts.rows, 6)).toEqual([]);

    // 2. Traces-only: trace tiles routed to Traces, never saying "Not deployed"; no deployment or eval tiles.
    const tracesOnlyFacts = overviewFactsOf('a', [noneRow({ state: 'added by hand', has_evals: false, has_traces: true })], null);
    const tracesOnlyCatalog = agentKpiCatalog({ sources: { facts: tracesOnlyFacts, now: NOW }, totals: kpiTotals([]) });
    expect(tracesOnlyCatalog.map((e) => e.key)).toEqual(['requests', 'errors', 'latency', 'tokens']);
    expect(tracesOnlyCatalog.every((e) => e.route === ROUTES.DEV_TOOLS_ADK_TRACES)).toBe(true);
    expect(status(tracesOnlyCatalog, 'requests').detail).toBe(ACC_KM_NO_TRAFFIC);
    expect(agentKpiDefaults(tracesOnlyFacts, 'builder')).toEqual(['requests', 'errors', 'latency', 'tokens']);
    expect(agentTraceTargetsOf(tracesOnlyFacts.rows, 6)).toEqual([{ agent: 'a', env: 'dev' }]);

    // 3. Eval + traces: both eval and trace tiles, no deployment tiles.
    const bothFacts = overviewFactsOf('a', [noneRow({ state: 'added by hand', has_evals: true, has_traces: true })], harborDoc);
    const bothCatalog = agentKpiCatalog({ sources: { facts: bothFacts, now: NOW }, totals: kpiTotals(reads) });
    expect(bothCatalog.map((e) => e.key)).toEqual([
      'eval-score',
      'eval-runs',
      'eval-best',
      'pass-rate',
      'requests',
      'errors',
      'latency',
      'tokens',
    ]);
    expect(agentKpiDefaults(bothFacts, 'builder')).toEqual(['eval-score', 'eval-runs', 'eval-best', 'requests']);
    expect(status(bothCatalog, 'requests').value).toBe('200');

    // 4. Mixed (none row with evals in dev + cloud_run row in prod): both deployment and eval tiles in catalog and defaults.
    const mixedFacts = overviewFactsOf('a', [noneRow({ env: 'dev', has_evals: true }), deployed('prod')], harborDoc);
    const mixedCatalog = agentKpiCatalog({ sources: { facts: mixedFacts, graph, summaries: [], now: NOW }, totals: kpiTotals(reads) });
    expect(mixedCatalog.map((e) => e.key)).toEqual(expect.arrayContaining(['active', 'errors', 'latency', 'eval-score', 'eval-runs', 'eval-best']));
    expect(agentKpiDefaults(mixedFacts, 'builder')).toEqual(['active', 'errors', 'latency', 'eval-score']);
    expect(agentKpiDefaults(mixedFacts, 'manager')).toEqual(['tokens', 'spend', 'active', 'eval-score']);
    expect(status(mixedCatalog, 'active').value).toBe('1');
    expect(status(mixedCatalog, 'eval-score').value).toBe('0.45');
  });

  it('reads env=local trace targets for local-only agents and labels measured local session metrics honestly', () => {
    const localRows = [row({})];
    expect(agentTraceTargetsOf(localRows, 6)).toEqual([{ agent: 'a', env: 'local' }]);
    // Deployed agents never mix local sessions into their trace targets.
    expect(agentTraceTargetsOf([row({}), deployed('prod')], 6)).toEqual([{ agent: 'a', env: 'prod' }]);

    const localSeries: KpiSeries[] = [
      {
        target: { agent: 'a', env: 'local' },
        now: {
          ...traceDoc(20, 0, 5000, 43369),
          env: 'local',
          source: 'local',
          buckets: [
            {
              start: '2026-11-26T00:00:00Z',
              turns: 20,
              errors: 0,
              p50_ms: 15000,
              p95_ms: 43369,
              input_tokens: 3000,
              output_tokens: 2000,
              latency_histogram: { bounds_ms: [10000, 40960, 57926], counts: [0, 18, 2, 0] },
            },
          ],
        },
        prior: null,
      },
    ];
    const measured = agentKpiCatalog({ sources: { facts: facts(), graph, summaries: [] }, totals: kpiTotals(localSeries) });
    expect(status(measured, 'active')).toMatchObject({ value: '0', detail: ACC_OVERVIEW_NOT_DEPLOYED });
    // Single active bucket carries exact p95_ms (43369 ms = 43.4 s); local-session provenance lives in hover only.
    expect(status(measured, 'latency').value).toBe('43.4 s');
    expect(status(measured, 'latency').detail).toBeUndefined();
    expect(status(measured, 'latency').hover?.bullets?.map((b) => b.text)).toContain('Local sessions');
    expect(status(measured, 'errors').value).toBe('0%');
    expect(status(measured, 'errors').detail).toBeUndefined();
    expect(status(measured, 'errors').hover?.bullets?.map((b) => b.text)).toContain('Local sessions');
    expect(status(measured, 'requests').value).toBe('20');
    expect(status(measured, 'requests').detail).toBeUndefined();
    expect(status(measured, 'requests').hover?.bullets?.map((b) => b.text)).toContain('Local sessions');

    // Hub `latencyReading` (from `fleet-metrics/v1`) wins for multi-day/multi-env rollups without UI histogram math.
    const fromHub = agentKpiCatalog({
      sources: { facts: facts(), graph, summaries: [] },
      totals: kpiTotals([]),
      latencyReading: {
        value: 43369,
        previous: 30000,
        deltaRatio: (43369 - 30000) / 30000,
        basis: { kind: 'measured', source: 'local', label: 'Turns · Local sessions' },
        env: 'local',
        series: [
          { start: '2026-11-25T00:00:00Z', value: 32000 },
          { start: '2026-11-26T00:00:00Z', value: 43369 },
        ],
      },
    });
    expect(status(fromHub, 'latency')).toMatchObject({
      value: '43.4 s',
      change: { direction: 'up', tone: 'bad' },
    });
    expect(status(fromHub, 'latency').detail).toBeUndefined();
    expect(status(fromHub, 'latency').hover?.bullets?.map((b) => b.text)).toContain('Measured: Turns · Local sessions');

    // When turns exist across multiple envs and the hub fleet-metrics read is still pending, show pending instead of "Not recorded by BigQuery".
    const multiEnvTotals = kpiTotals([
      { target: { agent: 'a', env: 'prod' }, now: traceDoc(20, 0, 500, 900), prior: null },
      { target: { agent: 'a', env: 'dev' }, now: traceDoc(10, 0, 200, 400), prior: null },
    ]);
    const pendingHub = agentKpiCatalog({
      sources: { facts: facts({ rows: [deployed('prod'), deployed('dev')] }), graph, summaries: [] },
      totals: multiEnvTotals,
      latencyPending: true,
    });
    expect(status(pendingHub, 'latency')).toMatchObject({ value: DASH, detail: loadingLine });

    // Local-only with 0 turns still says Not deployed.
    const empty = agentKpiCatalog({
      sources: { facts: facts(), graph, summaries: [] },
      totals: kpiTotals([{ target: { agent: 'a', env: 'local' }, now: traceDoc(0, 0, 0, 0), prior: null }]),
    });
    expect(status(empty, 'latency')).toMatchObject({ value: DASH, detail: ACC_KM_NOT_DEPLOYED });

    // Deployed agent whose hub reading falls back to Cloud Monitoring `latency_p95` labels the card honestly as "Request p95 latency".
    const cmFallback = agentKpiCatalog({
      sources: { facts: facts({ rows: [deployed('dev')] }), graph, summaries: [] },
      totals: kpiTotals([]),
      latencyReading: {
        metricId: 'latency_p95',
        value: 7016.3,
        previous: null,
        deltaRatio: null,
        basis: { kind: 'measured', source: 'cloud_monitoring', label: 'Requests · Cloud Monitoring' },
        env: 'dev',
        series: null,
      },
    });
    expect(status(cmFallback, 'latency')).toMatchObject({
      title: 'Request p95 latency',
      value: '7.0 s',
    });
    expect(status(cmFallback, 'latency').detail).toBeUndefined();
    expect(status(cmFallback, 'latency').hover?.bullets?.map((b) => b.text)).toContain('Measured: Requests · Cloud Monitoring');

    // Deployed BigQuery agent with no prior-period delta puts p95 latency and Error rate basis in hover only.
    const bqDeployed = agentKpiCatalog({
      sources: { facts: facts({ rows: [deployed('dev')] }), graph, summaries: [] },
      totals: kpiTotals([
        {
          target: { agent: 'a', env: 'dev' },
          now: { ...traceDoc(4, 0, 1447, 10841), source: 'bigquery' },
          prior: null,
        },
      ]),
      latencyReading: {
        metricId: 'turn_latency_p95',
        value: 10841,
        previous: null,
        deltaRatio: null,
        basis: { kind: 'measured', source: 'bigquery', label: 'Turns · BigQuery' },
        env: 'dev',
        series: null,
      },
    });
    expect(status(bqDeployed, 'latency')).toMatchObject({
      title: 'p95 latency',
      value: '10.8 s',
    });
    expect(status(bqDeployed, 'latency').detail).toBeUndefined();
    expect(status(bqDeployed, 'latency').hover?.bullets?.map((b) => b.text)).toContain('Measured: Turns · BigQuery');
    expect(status(bqDeployed, 'errors').value).toBe('0%');
    expect(status(bqDeployed, 'errors').detail).toBeUndefined();
    expect(status(bqDeployed, 'errors').hover?.bullets?.map((b) => b.text)).toContain('Turns (BigQuery)');
  });

  it('handles all-crash evals as Not measured, reads model from agent row, scopes pass-rate/runs, and matches local spend formatting', () => {
    const crashFacts = facts({
      rows: [row({ model: 'gemini-2.5-flash-lite' })],
      runs: [
        decodeEvalRun({
          run_id: 'older-half',
          state: 'COMPLETED',
          engine: 'agents-cli',
          counts: { total: 12, passed: 6, failed: 6, errored: 0, infra_excluded: 0 },
          finished_at: '2026-11-28T07:24:00Z',
        })!,
      ],
      evalSummary: {
        runCount: 8,
        datasetCount: 3,
        runTimes: [Date.parse('2026-11-28T07:25:00Z')],
        latest: decodeEvalRun({
          run_id: 'all-crash',
          display_name: 'Pirate Voice Benchmark',
          engine: 'agents-cli',
          scoring_mode: 'graded',
          state: 'FAILED',
          dataset: { id: 'pirate_bench', name: 'Pirate Voice Benchmark' },
          metrics: [{ name: 'pirate_auth', direction: 'higher', mean: null }],
          counts: { total: 12, passed: 0, failed: 0, errored: 12, agent_errors: 12, infra_excluded: 0 },
          finished_at: '2026-11-28T07:25:00Z',
          eval_verdict: { verdict: 'below_gate', baseline_run_id: null, dataset_changed: false, all_crashed: true },
        })!,
        baseline: null,
        headlineMetric: 'pirate_auth',
        best: { score: 1, graded: true, name: 'best', datasetName: 'Pirate Voice Benchmark' },
        verdict: 'failing',
        reason: 'Agent errored on all 12 trials',
      },
    });
    const localCostSeries: KpiSeries[] = [
      {
        target: { agent: 'a', env: 'local' },
        now: {
          ...traceDoc(6, 0, 1200, 500),
          source: 'local',
          buckets: [{ start: '2026-11-28T00:00:00Z', turns: 6, errors: 0, p50_ms: 400, p95_ms: 500, input_tokens: 1000, output_tokens: 200, cost_usd: 0.0674 }],
          cost: { source: 'cloudbilling_catalog', priced_turns: 6, unpriced_turns: 0 },
        },
        prior: null,
      },
    ];
    const cat = agentKpiCatalog({
      sources: { facts: crashFacts, graph: null, summaries: [], now: Date.parse('2026-11-28T08:00:00Z') },
      totals: kpiTotals(localCostSeries),
    });
    // All-crash latest run shows — / Not measured on both Latest score and Eval pass rate (never fake 0% or stale 50%).
    expect(status(cat, 'eval-score')).toMatchObject({ value: DASH, detail: ACC_OVERVIEW_NOT_MEASURED });
    expect(status(cat, 'pass-rate')).toMatchObject({ value: DASH, detail: ACC_OVERVIEW_NOT_MEASURED });
    // Model falls back to agent row's model when graph is absent.
    expect(status(cat, 'model').value).toBe('gemini-2.5-flash-lite');
    // Eval runs labels multi-dataset scope.
    expect(status(cat, 'eval-runs')).toMatchObject({ value: '8', detail: expect.stringContaining('all datasets') });
    // Local estimated spend uses shared 3-decimal formatter (<$0.10) and keeps Local sessions in hover only.
    expect(status(cat, 'spend').value).toBe('$0.067');
    expect(status(cat, 'spend').detail).toBeUndefined();
    expect(status(cat, 'spend').hover?.bullets?.map((b) => b.text).join(' ')).toContain('Local sessions');
  });

  it('keeps Security incidents and Vulnerabilities waiting while loading and dashed on signals error, preserves pinned Vulnerabilities while sources load, and labels GCS tokens', () => {
    const readySources = {
      schema: 'source-status/v1' as const,
      sources: [
        { id: 'scc', label: 'Security Command Center', category: 'security' as const, status: 'ready' as const, feeds: ['security_incidents'], requirements: [] },
        { id: 'osv', label: 'OSV', category: 'security' as const, status: 'ready' as const, feeds: ['vulnerable_agents', 'lockfile_cves'], requirements: [] },
      ],
      notes: [],
    };
    // 1. Signals pending with ready sources: waiting (never "0").
    const pendingSignals = agentKpiCatalog({
      sources: { facts: live, graph, summaries: [] },
      totals: kpiTotals(reads),
      signals: null,
      signalsPending: true,
      sourcesStatus: readySources,
      sourcesPending: false,
    });
    expect(status(pendingSignals, 'incidents')).toMatchObject({ value: DASH, detail: loadingLine });
    expect(status(pendingSignals, 'vulnerabilities')).toMatchObject({ title: ACC_KM_VULNERABILITIES, value: DASH, detail: loadingLine });

    // 2. Signals failed (absent, not pending) with ready sources: dash (never "0").
    const erroredSignals = agentKpiCatalog({
      sources: { facts: live, graph, summaries: [] },
      totals: kpiTotals(reads),
      signals: null,
      signalsPending: false,
      sourcesStatus: readySources,
      sourcesPending: false,
    });
    expect(status(erroredSignals, 'incidents')).toMatchObject({ value: DASH, detail: ACC_KM_GAP_INCIDENTS });
    expect(status(erroredSignals, 'vulnerabilities')).toMatchObject({ value: DASH, detail: ACC_KM_GAP_VULNERABILITIES });

    // 3. Sources still loading: emits waiting Vulnerabilities entry so a pinned card does not disappear.
    const loadingSources = agentKpiCatalog({
      sources: { facts: live, graph, summaries: [] },
      totals: kpiTotals(reads),
      signals: null,
      signalsPending: true,
      sourcesStatus: null,
      sourcesPending: true,
    });
    expect(status(loadingSources, 'vulnerabilities')).toMatchObject({ title: ACC_KM_VULNERABILITIES, value: DASH, detail: loadingLine });

    // 4. GCS-backed tokensReading puts Turns · Cloud Storage in hover only, never on the rest line.
    const gcsTokens = agentKpiCatalog({
      sources: { facts: live, graph, summaries: [] },
      totals: kpiTotals([]),
      tokensReading: {
        value: 3200,
        previous: null,
        deltaRatio: null,
        basis: { kind: 'measured', source: 'gcs' },
        env: 'prod',
        series: null,
      },
    });
    expect(status(gcsTokens, 'tokens').value).toBe('3,200');
    expect(status(gcsTokens, 'tokens').detail).toBeUndefined();
    expect(status(gcsTokens, 'tokens').hover?.bullets?.map((b) => b.text)).toContain('Measured: Turns (Cloud Storage)');
  });

  it('never renders "0 of 0 cases" in evaluate.pass-rate when a non-graded summary run has unknown counts', () => {
    const noCountsDoc: EvalRunListDoc = {
      schema: 'eval-runs-list/v1',
      runs: [
        {
          run_id: 'r-no-counts',
          state: 'COMPLETED',
          engine: 'vertex-eval-service',
          runnable_locally: false,
          scoring_mode: 'binary',
          created_at: '2026-11-20T00:00:00Z',
          dataset: { id: 'ds', name: 'smoke' },
          metrics: [{ name: 'accuracy', mean: 0.85, threshold: 0.8 }],
        },
      ],
      notes: [],
    } as unknown as EvalRunListDoc;
    const facts = overviewFactsOf('a', [row({ target: 'none', state: 'registered', state_kind: 'not-deployed', has_evals: true })], noCountsDoc);
    const catalog = agentKpiCatalog({ sources: { facts, now: Date.parse('2026-11-23T12:00:00Z') }, totals: kpiTotals([]) });
    const pr = status(catalog, 'pass-rate');
    expect(pr.value).toBe('85%');
    expect(pr.detail).not.toContain('0 of 0');
  });

  it('formats 1..5 Likert agents-cli metrics as compact x/5 on eval-score, best, and pass-rate instead of 500%', () => {
    const likertDoc: EvalRunListDoc = {
      schema: 'eval-runs-list/v1',
      runs: [
        {
          run_id: 'r-likert-latest',
          state: 'COMPLETED',
          engine: 'agents-cli',
          created_at: '2026-11-22T00:00:00Z',
          dataset: { id: 'basic-dataset', name: 'Basic Dataset' },
          metrics: [
            { name: 'custom_response_quality', producer: 'EVALUATOR_MODEL', direction: 'higher', mean: 4.5, pass_rate: null, scale: [1.0, 5.0] },
          ],
          counts: { total: 4, passed: 0, failed: 0, errored: 0, infra_excluded: 0, scored: 4, graded: 4 },
        },
      ],
      notes: [],
    } as unknown as EvalRunListDoc;
    const facts = overviewFactsOf('a', [row({ target: 'none', state: 'registered', state_kind: 'not-deployed', has_evals: true })], likertDoc);
    const catalog = agentKpiCatalog({ sources: { facts, now: Date.parse('2026-11-23T12:00:00Z') }, totals: kpiTotals([]) });
    expect(status(catalog, 'eval-score').value).toBe('4.5/5');
    expect(status(catalog, 'eval-best').value).toBe('4.5/5');
    expect(status(catalog, 'pass-rate').value).toBe('4.5/5');
  });

  it('shows Needs registration rather than 0 Not deployed for registered-no-record or unlisted agents', () => {
    const regMissingFacts = overviewFactsOf(
      'regional-support-cloud',
      [
        row({
          agent: 'regional-support-cloud',
          env: 'dev',
          target: 'cloud_run',
          state: 'registered, no record',
          state_kind: 'unknown',
          you_can: ['view'],
        }),
      ],
      null,
    );
    const catalog = agentKpiCatalog({ sources: { facts: regMissingFacts, now: Date.parse('2026-11-23T12:00:00Z') }, totals: kpiTotals([]) });
    expect(status(catalog, 'active')).toMatchObject({ value: DASH, detail: ACC_OVERVIEW_NEEDS_REGISTRATION });
    expect(status(catalog, 'revision')).toMatchObject({ value: DASH, detail: ACC_OVERVIEW_NEEDS_REGISTRATION });
  });
});
