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

// Unit tests for Builder module Pick Key metrics (`accModuleMetrics.ts`):
// verifies pure agreement between KPI cards and the real Hub-backed Pick table facts, pending `–` guards,
// and zero prototype fixtures.
import { describe, expect, it } from 'vitest';
import type { AgentRow, FleetMetricsDoc, TraceListDoc, TraceSeriesDoc } from '../../../hub/types.ts';
import { ACC_SCALE_DETAIL_CHECK_IN } from '../../../copy.ts';
import { agentGroupsOf, groupKey, groupRowsByAgent } from '../../fleet/allAgentsModel.ts';
import { activeDeploymentsOf, fleetKpiCatalog, kpiTotals, type KpiSeries } from '../../metrics/fleetKpis.ts';
import { agentReadingsOf } from '../../metrics/readout/index.ts';
import {
  deploymentsPickOf,
  inspectorPickOf,
  monitoringPickFactsOf,
  tracesPickOf,
  type PickAgent,
} from '../../../features/navigation/agentPickFacts.ts';
import {
  datasetsPickStatuses,
  deploymentsPickStatuses,
  evalRunsPickStatuses,
  inspectorPickStatuses,
  monitoringPickStatuses,
  playgroundPickStatuses,
  tracesPickStatuses,
} from '../../../features/navigation/moduleMetrics.ts';

const NOW = Date.UTC(2026, 10, 12, 12, 0, 0);

const row = (agent: string, over: Partial<AgentRow> = {}): AgentRow => ({
  agent,
  target: 'cloud_run',
  env: 'prd',
  where: 'proj-1 / us-central1',
  state: 'serving',
  state_kind: 'serving',
  you_can: ['view'],
  stage: 'Prod',
  ...over,
});

const groupFor = (rows: AgentRow[]): PickAgent[] => agentGroupsOf(groupRowsByAgent(rows));
const valueOf = (statuses: readonly { id: string; value: string }[], suffix: string) =>
  statuses.find((s) => s.id.endsWith(`-${suffix}`))!.value;

describe('accModuleMetrics pure Hub-backed selectors ([module pages])', () => {
  it('Deployments: the first card is Home\'s Active deployments on the same rows, then Failed deploys and Not deployed ([one fact one owner])', () => {
    const rows = [
      row('alpha', { env: 'prd', state: 'serving', state_kind: 'serving' }),
      row('alpha', { env: 'dev', state: 'serving', state_kind: 'serving' }),
      row('beta', { env: 'dev', state: 'failed', state_kind: 'failed', attention: true }),
      row('local_only', { target: 'local', env: undefined, state: 'linked', state_kind: 'local', stage: 'Build' }),
    ];
    const agents = groupFor(rows);
    const facts = new Map(agents.map((a) => [a.agent, deploymentsPickOf(a)]));
    const statuses = deploymentsPickStatuses('x', agents, facts, activeDeploymentsOf(rows));

    // Serving agents only: beta's one deployment failed, so it shows as Failed, never as active.
    expect(valueOf(statuses, 'active')).toBe('1');
    expect(statuses[0].detail).toBe('in 2 envs');
    expect(statuses[0].footer?.rows.map((r) => `${r.label} ${r.value}`)).toEqual(['Production 1', 'Development 1']);
    expect(valueOf(statuses, 'failed')).toBe('1');
    expect(valueOf(statuses, 'none')).toBe('1');
    // Guard: the pick's card and Home's card come from one function on one set of rows.
    const home = fleetKpiCatalog({ rows, servingRows: 0 }).find((e) => e.key === 'active')!.status;
    expect({ ...statuses[0], id: '' }).toEqual({ ...home, id: '' });
  });

  it('Traces: holds `–` before reads settle and aggregates runs, agents, failed count, and failure % once read', () => {
    const agents = groupFor([row('a'), row('b'), row('c')]);
    const empty = tracesPickStatuses('x', agents, new Map());
    expect(empty.map((s) => s.value)).toEqual(['–', '–', '–', '–']);

    const docA: TraceListDoc = {
      schema: 'trace-list/v1',
      agent: 'a',
      source: 'cloud_trace',
      content_captured: true,
      bigquery_provisioned: false,
      traces: [
        { id: 't1', start: '2026-11-11T10:00:00Z', duration_ms: 300, status: 'error', source: 'deployed' },
        { id: 't2', start: '2026-11-11T09:00:00Z', duration_ms: 200, status: 'ok', source: 'deployed' },
      ],
    };
    const docB: TraceListDoc = {
      schema: 'trace-list/v1',
      agent: 'b',
      source: 'cloud_trace',
      content_captured: true,
      bigquery_provisioned: false,
      traces: [{ id: 't3', start: '2026-11-11T08:00:00Z', duration_ms: 100, status: 'ok', source: 'deployed' }],
    };
    const docC: TraceListDoc = {
      schema: 'trace-list/v1',
      agent: 'c',
      source: 'cloud_trace',
      content_captured: true,
      bigquery_provisioned: false,
      traces: [],
    };
    const facts = new Map([
      ['a', tracesPickOf(docA)!],
      ['b', tracesPickOf(docB)!],
      ['c', tracesPickOf(docC)!],
    ]);
    const settled = tracesPickStatuses('x', agents, facts);
    expect(valueOf(settled, 'traces')).toBe('3');
    expect(valueOf(settled, 'agents')).toBe('2');
    expect(settled.find((s) => s.id.endsWith('-agents'))!.detail).toBe('of 3 agents');
    expect(valueOf(settled, 'failed')).toBe('1');
    expect(valueOf(settled, 'failure')).toBe('33%');

    const partial = tracesPickStatuses('x', agents, new Map([['a', tracesPickOf(docA)!]]), false, 2);
    expect(valueOf(partial, 'agents')).toBe('1');
    expect(partial.find((s) => s.id.endsWith('-agents'))!.detail).toBe('of 3 agents, 2 could not be read');

    const allUnread = tracesPickStatuses('x', agents, new Map(), false, 3);
    expect(valueOf(allUnread, 'agents')).toBe('–');
    expect(allUnread.find((s) => s.id.endsWith('-agents'))!.detail).toBe('of 3 agents, 3 could not be read');
  });

  it('Monitoring: its Requests, Error rate and p95 cards are Home\'s catalog cards over the same reads, its rows each agent\'s figure ([one fact one owner])', () => {
    const rows = [row('a'), row('a', { env: 'dev' }), row('b'), row('c')];
    const agents = groupFor(rows);
    const waiting = new Map(fleetKpiCatalog({ rows, servingRows: 4 }).map((e) => [e.key, e.status]));
    const pending = monitoringPickStatuses('x', agents, undefined, {
      requests: waiting.get('requests')!,
      errors: waiting.get('errors')!,
      latency: waiting.get('latency')!,
    });
    expect(pending.map((s) => s.value)).toEqual(['–', '–', '–', '–']);

    const doc = (agent: string, env: string, turns: number, errors: number, p95: number): TraceSeriesDoc => ({
      schema: 'trace-series/v1',
      agent,
      env,
      source: 'cloud_trace',
      since: '2026-11-04T12:00:00Z',
      until: '2026-11-11T12:00:00Z',
      bucket_seconds: 86400,
      tokens: true,
      complete: true,
      buckets: [{ start: '2026-11-10T12:00:00Z', turns, errors, p50_ms: 100, p95_ms: p95, input_tokens: 10, output_tokens: 10 }],
    });
    const series: KpiSeries[] = [
      { target: { agent: 'a', env: 'prd' }, now: doc('a', 'prd', 600, 6, 400), prior: null },
      { target: { agent: 'a', env: 'dev' }, now: doc('a', 'dev', 300, 3, 400), prior: null },
      { target: { agent: 'b', env: 'prd' }, now: doc('b', 'prd', 100, 10, 800), prior: null },
    ];
    const traceBasis = { kind: 'measured' as const, source: 'cloud_trace', label: 'Turns · Cloud Trace' };
    const fleetMetrics: FleetMetricsDoc = {
      schema: 'fleet-metrics/v1',
      range: '7d',
      start: '2026-11-04T12:00:00Z',
      end: '2026-11-11T12:00:00Z',
      metrics: [
        { id: 'turn_latency_p95', label: 'p95 latency', unit: 'ms', kind: 'percentile', value: 450, basis: traceBasis, coverage: { measured: 2, in_scope: 2 } },
      ],
      agents: [
        { agent: 'a', env: 'prd', target: 'cloud_run', values: { turn_latency_p95: { value: 400, basis: traceBasis } } },
        { agent: 'a', env: 'dev', target: 'cloud_run', values: { turn_latency_p95: { value: 400, basis: traceBasis } } },
        { agent: 'b', env: 'prd', target: 'cloud_run', values: { turn_latency_p95: { value: 800, basis: traceBasis } } },
      ],
      notes: [],
    };
    const facts = monitoringPickFactsOf(kpiTotals(series), agentReadingsOf(fleetMetrics));
    // a's two environments add up first: 900 turns, 9 errors, and its multi-env p95 comes from hub fleet-metrics.
    expect(facts.get('a')).toEqual({ requests: 900, errorRate: 0.01, p95: 400 });
    expect(facts.get('b')).toEqual({ requests: 100, errorRate: 0.1, p95: 800 });
    const fleet = new Map(fleetKpiCatalog({ rows, series, servingRows: 4 }).map((e) => [e.key, e.status]));
    const settled = monitoringPickStatuses('x', agents, facts, {
      requests: fleet.get('requests')!,
      errors: fleet.get('errors')!,
      latency: fleet.get('latency')!,
    });
    expect(valueOf(settled, 'requests')).toBe(fleet.get('requests')!.value);
    // 19 errors / 1,000 requests = 1.9%, the figure Home's Error rate shows.
    expect(valueOf(settled, 'errors')).toBe('1.9%');
    expect(valueOf(settled, 'errors')).toBe(fleet.get('errors')!.value);
    // Without hub fleet-metrics, differing agent p95 percentiles are never combined via client weighted-mean p95.
    expect(valueOf(settled, 'latency')).toBe('–');
    // With hub fleet-metrics, the Monitoring pick latency card displays the hub's rolled-up fleet p95.
    const withHub = new Map(fleetKpiCatalog({ rows, series, servingRows: 4, fleetMetrics }).map((e) => [e.key, e.status]));
    expect(withHub.get('latency')?.value).toBe('450 ms');
    expect(valueOf(settled, 'agents')).toBe('2');
    expect(settled.find((s) => s.id.endsWith('-agents'))!.detail).toBe('of 3 agents');
  });

  it('Playground: counts chat-ready rows and newest activity without N+1 listSessions reads', () => {
    const agents = groupFor([
      row('local_bot', {
        target: 'local',
        env: undefined,
        state: 'linked',
        stage: 'Build',
        details: [{ label: ACC_SCALE_DETAIL_CHECK_IN, value: new Date(NOW - 3_600_000).toISOString() }],
      }),
      row('chat_bot', { you_can: ['view', 'chat'] }),
      row('readonly_bot', { you_can: ['view'] }),
    ]);
    const statuses = playgroundPickStatuses('x', agents);
    expect(valueOf(statuses, 'agents')).toBe('3');
    expect(valueOf(statuses, 'ready')).toBe('2');
    expect(statuses.find((s) => s.id.endsWith('-ready'))!.detail).toBe('of 3 agents');
    const latest = statuses.find((s) => s.id.endsWith('-latest'))!;
    expect(latest.value).not.toBe('–');
    expect(latest.detail).toBe('local_bot');
  });

  it('Inspect: counts local agents and sums graph tool & sub-agent counts', () => {
    const agents = groupFor([
      row('local_a', { target: 'local', env: undefined, state: 'linked', stage: 'Build' }),
      row('cloud_b', { target: 'cloud_run', state: 'serving' }),
    ]);
    const facts = new Map([
      [
        'local_a',
        inspectorPickOf(agents[0]!, {
          name: 'local_a',
          root_agent: {
            name: 'local_a',
            tools: [{ name: 'search' }, { name: 'lookup' }],
            sub_agents: [{ name: 'worker_1' }],
          },
        }),
      ],
      ['cloud_b', inspectorPickOf(agents[1]!)],
    ]);
    const statuses = inspectorPickStatuses('x', agents, facts);
    expect(valueOf(statuses, 'agents')).toBe('2');
    expect(valueOf(statuses, 'local')).toBe('1');
    expect(valueOf(statuses, 'tools')).toBe('2');
    expect(valueOf(statuses, 'sub-agents')).toBe('1');

    // Same-name local repos key their InspectorPick facts by `groupKey(a)`.
    const sameName = groupFor([
      row('dup_bot', { target: 'local', env: undefined, repo: '/repos/one', state: 'linked', stage: 'Build' }),
      row('dup_bot', { target: 'local', env: undefined, repo: '/repos/two', state: 'linked', stage: 'Build' }),
    ]);
    const keyedByGroup = new Map([
      [
        groupKey(sameName[0]!),
        inspectorPickOf(sameName[0]!, {
          name: 'dup_bot',
          root_agent: { name: 'dup_bot', tools: [{ name: 't1' }], sub_agents: [{ name: 's1' }, { name: 's2' }] },
        }),
      ],
      [
        groupKey(sameName[1]!),
        inspectorPickOf(sameName[1]!, {
          name: 'dup_bot',
          root_agent: { name: 'dup_bot', tools: [{ name: 't2' }, { name: 't3' }], sub_agents: [] },
        }),
      ],
    ]);
    const dupStatuses = inspectorPickStatuses('dup', sameName, keyedByGroup);
    expect(valueOf(dupStatuses, 'agents')).toBe('2');
    expect(valueOf(dupStatuses, 'local')).toBe('2');
    expect(valueOf(dupStatuses, 'tools')).toBe('3');
    expect(valueOf(dupStatuses, 'sub-agents')).toBe('2');
  });

  it('Evaluations and Datasets: match evaluated counts, pass rate, cases, and missing-dataset counts', () => {
    const evals = evalRunsPickStatuses(
      'x',
      [
        { score: 0.9, graded: false, status: 'passing' },
        { score: 0.6, graded: false, status: 'regressed' },
        { score: 0.5, graded: false, status: 'failing' },
      ],
      4,
    );
    expect(valueOf(evals, 'agents')).toBe('3');
    expect(evals.find((s) => s.id.endsWith('-agents'))!.detail).toBe('of 4 agents');
    expect(valueOf(evals, 'average')).toBe('67%');
    expect(valueOf(evals, 'regressions')).toBe('2');
    expect(valueOf(evals, 'passing')).toBe('1');

    const ds = datasetsPickStatuses(
      'y',
      [
        { agent: 'a', datasetName: 'smoke', caseCount: 5 },
        { agent: 'a', datasetName: 'full', caseCount: 7 },
        { agent: 'b', datasetName: null, caseCount: null },
      ],
      2,
    );
    expect(valueOf(ds, 'datasets')).toBe('2');
    expect(valueOf(ds, 'cases')).toBe('12');
    expect(valueOf(ds, 'without')).toBe('1');
    expect(ds.find((s) => s.id.endsWith('-without'))!.detail).toBe('of 2 agents');

    const likert = evalRunsPickStatuses(
      'likert',
      [
        { score: 5, graded: true, scoreFormat: { kind: 'score', unit: null, scale: [1, 5] }, status: 'finished' },
        { score: 4, graded: true, scoreFormat: { kind: 'score', unit: null, scale: [1, 5] }, status: 'finished' },
      ],
      2,
    );
    expect(likert.find((s) => s.id.endsWith('-average'))?.title).toBe('Average score');
    expect(valueOf(likert, 'average')).toBe('4.5/5');

    const duration = evalRunsPickStatuses(
      'dur',
      [{ score: 8.5, graded: true, scoreFormat: { kind: 'score', unit: 's', scale: null }, status: 'finished' }],
      1,
    );
    expect(duration.find((s) => s.id.endsWith('-average'))?.title).toBe('Average score');
    expect(valueOf(duration, 'average')).toBe('8.50 s');

    // Mixed scales: never blend a 1..5 Likert score with a 0..1 pass rate into an inflated percent.
    const mixedWithPercent = evalRunsPickStatuses(
      'mix-pct',
      [
        { score: 5, graded: true, scoreFormat: { kind: 'score', unit: null, scale: [1, 5] }, status: 'finished' },
        { score: 0.8, graded: false, status: 'passing' },
      ],
      2,
    );
    expect(mixedWithPercent.find((s) => s.id.endsWith('-average'))?.title).toBe('Average pass rate');
    expect(valueOf(mixedWithPercent, 'average')).toBe('80%');

    const mixedScoresOnly = evalRunsPickStatuses(
      'mix-score',
      [
        { score: 5, graded: true, scoreFormat: { kind: 'score', unit: null, scale: [1, 5] }, status: 'finished' },
        { score: 8.5, graded: true, scoreFormat: { kind: 'score', unit: 's', scale: null }, status: 'finished' },
      ],
      2,
    );
    expect(mixedScoresOnly.find((s) => s.id.endsWith('-average'))?.title).toBe('Average score');
    expect(valueOf(mixedScoresOnly, 'average')).toBe('–');
  });
});

describe('pick tiles while their reads are pending', () => {
  const agents = groupFor([row('a')]);
  const waitingLine = '\u00a0';
  // Monitoring's Requests, Error rate and p95 are Home's cards; here they read the dash.
  const dash = (key: string) => ({ id: `x-${key}`, title: key, value: '\u2013' });
  const dashFleet = { requests: dash('requests'), errors: dash('errors'), latency: dash('latency') };

  it.each([
    ['traces', () => tracesPickStatuses('x', agents, new Map(), true), () => tracesPickStatuses('x', agents, new Map())],
    ['monitoring', () => monitoringPickStatuses('x', agents, undefined, dashFleet), () => monitoringPickStatuses('x', agents, new Map(), dashFleet)],
    ['inspector', () => inspectorPickStatuses('x', agents, new Map(), true), () => inspectorPickStatuses('x', agents, new Map())],
  ])('%s: a tile that would read the dash waits instead, and reads the dash once settled', (_n, pending, settled) => {
    const dashed = settled().filter((s) => s.value === '–').map((s) => s.id);
    expect(dashed.length).toBeGreaterThan(0);
    for (const s of pending().filter((t) => dashed.includes(t.id))) expect(s.detail).toBe(waitingLine);
    for (const s of settled()) expect(s.detail).not.toBe(waitingLine);
  });
});
