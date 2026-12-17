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

// The Overview's lifecycle and next best action agree with the hub's facts and with Home's Needs attention:
// env aliases, typed attention, threshold-passing runs, production with no eval, continuous improvement,
// and the Key metrics' spend and active deployments.
import { describe, expect, it } from 'vitest';
import { ROUTES } from '../../../../routes.ts';
import type { AgentRow, AgentRowLifecycle, SignalRecord, TraceSeriesDoc } from '../../../../hub/index.ts';
import type { MetricSummary } from '../../../../platform/core/adkTypes.ts';
import { kpiTotals, type KpiSeries } from '../../../../platform/metrics/fleetKpis.ts';
import { nbaCommandOf, nbaSpotOf, nbaWords, stageDetail } from '../AgentLifecycle.tsx';
import {
  blockerFor,
  continuousImprovementActive,
  deployedEnvs,
  nextBestAction,
  overviewStages,
  type OverviewFacts,
} from '../../../../platform/fleet/agentOverviewModel.ts';
import { decodeEvalRun, parseRuns, runPasses, runVerdict, type EvalRun } from '../../../../platform/evals/evalRunModel.ts';
import { agentKpiCatalog } from '../../../../platform/metrics/overviewMetrics.ts';
import {
  ACC_OVERVIEW_NBA_CREATE_DATASET,
  ACC_OVERVIEW_NBA_ERROR_RATE,
  ACC_OVERVIEW_NBA_EVAL_REGRESSED,
  ACC_OVERVIEW_NBA_IMPROVE,
  ACC_OVERVIEW_NBA_LATENCY,
  ACC_OVERVIEW_NBA_MONITOR,
  ACC_OVERVIEW_NBA_RUN_EVAL,
  ACC_OVERVIEW_NBA_VIEW_EVALS,
  ACC_SCALE_DETAIL_SPEND,
  accOverviewBlockNoEval,
  accOverviewNext,
} from '../../../../copy.ts';

const OWNER: AgentRow['you_can'] = ['view', 'chat', 'eval', 'deploy'];
const row = (env: string, over: Partial<AgentRow> = {}): AgentRow => ({
  agent: 'a',
  env,
  target: 'cloud_run',
  where: 'acme / us-central1',
  state: 'serving',
  state_kind: 'serving',
  you_can: OWNER,
  stage: 'Prod',
  ...over,
});
const run = (over: Record<string, unknown> = {}): EvalRun =>
  decodeEvalRun({
    run_id: (over.id as string) ?? 'r1',
    state: (over.state as string) ?? 'COMPLETED',
    engine: 'agents-cli',
    ...(over.verdict !== undefined ? { verdict: over.verdict } : {}),
    ...(over.isControl ? { is_control: true } : {}),
    ...(over.stopped ? { state: 'STOPPED' } : {}),
    counts: {
      total: (over.total as number) ?? 20,
      passed: (over.passed as number) ?? 18,
      failed: Math.max(0, ((over.total as number) ?? 20) - ((over.passed as number) ?? 18)),
      errored: 0,
      infra_excluded: 0,
    },
    ...(over.metrics ? { metrics: over.metrics } : {}),
    finished_at: (over.at as string) ?? '2026-11-10T00:00:00Z',
  })!;
const passingRun = (id = 'r-pass'): EvalRun => run({ id, verdict: 'PASS', passed: 20, total: 20, metrics: [{ name: 'm', threshold: 0.8, mean: 0.95 }] });
const facts = (rows: AgentRow[], over: Partial<OverviewFacts> = {}): OverviewFacts => ({ agent: 'a', rows, runs: [], revision: null, revisionEnv: null, ...over });
const current = (f: OverviewFacts) => overviewStages(f).find((s) => s.state === 'current')!;

const lc = (over: Partial<AgentRowLifecycle> = {}): AgentRowLifecycle => ({
  stage: 'Operate',
  entered_at: null,
  gates: [
    { stage: 'Build', env: null, passed: true },
    { stage: 'Evaluate', env: null, passed: true },
    { stage: 'Ship', env: 'prod', passed: true },
    { stage: 'Operate', env: 'prod', passed: true },
  ],
  blockers: [],
  next_action: { label: ACC_OVERVIEW_NBA_IMPROVE, route: 'traces', env: 'prod' },
  loop: { closes: { done: true, evidence: null }, lap: 1 },
  ...over,
});

describe('env aliases (prd, stg)', () => {
  it('reads a prd row as Production and an stg row as Staging', () => {
    const operateLc = lc({
      stage: 'Operate',
      gates: [
        { stage: 'Build', env: null, passed: true },
        { stage: 'Evaluate', env: null, passed: true },
        { stage: 'Ship', env: 'stg', passed: true },
        { stage: 'Operate', env: 'prd', passed: true },
      ],
      next_action: { label: 'Turn failed traces into eval cases', route: 'traces', env: 'prd' },
      loop: { closes: { done: true }, lap: 1 },
    });
    const f = facts([row('dev', { lifecycle: operateLc }), row('stg', { lifecycle: operateLc }), row('prd', { lifecycle: operateLc })], {
      runs: [passingRun()],
    });
    expect(blockerFor(f, 'Prod')).toBeNull();
    expect(blockerFor(f, 'Staging')).toBeNull();
    expect(current(f).id).toBe('Operate');
    expect(continuousImprovementActive(f)).toBe(true);
    expect(nextBestAction(f).kind).toBe('improve');
  });

  it('groups aliases in deployedEnvs, in stage order', () => {
    expect(deployedEnvs([row('prd'), row('prod'), row('dev'), row('stg')])).toEqual(['dev', 'stg', 'prd']);
  });

  it('spots a prd deploy as the production deploy', () => {
    expect(nbaSpotOf({ kind: 'deploy', route: ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS, env: 'prd' })).toBe('deployments:prod');
  });
});

const sig = (over: Partial<SignalRecord>): SignalRecord => ({
  id: 'sig-1',
  agent: 'a',
  env: 'prod',
  category: 'reliability',
  kind: 'cloud-monitoring.alert',
  severity: 'high',
  title: 'Alert firing',
  reason: 'Alert open',
  links: { fix_route: '/agents/a/monitoring' },
  source: 'cloud_monitoring',
  first_seen: '2026-11-24T10:00:00Z',
  last_seen: '2026-11-24T10:00:00Z',
  state: 'open',
  admitted_to_attention: true,
  ...over,
});

describe('typed attention agrees with Home (via signals/v1)', () => {
  it('routes an error rate over the alert to Monitoring', () => {
    const reason = 'Error rate 7.2% is over the 5% alert';
    const f = facts([row('prod', { lifecycle: lc() })], {
      runs: [passingRun()],
      signals: [sig({ id: 'err-1', evidence: { metric: 'error_rate' }, reason })],
    });
    const nba = nextBestAction(f);
    expect(nba).toMatchObject({ kind: 'error-rate', route: ROUTES.DEV_TOOLS_ADK_MONITORING });
    expect(nbaSpotOf(nba)).toBe('monitoring:error-rate');
    expect(nbaWords(nba)).toEqual({ title: ACC_OVERVIEW_NBA_ERROR_RATE, why: reason });
    expect(nbaCommandOf(nba)).toBeUndefined();
    expect(current(f).id).toBe('Operate');
  });

  it('never parses row.attention prose or overrides lifecycle.next_action without a signal', () => {
    const f = facts([row('prod', { attention: 'Error rate 7.2% is over the 5% alert', lifecycle: lc() })], {
      runs: [passingRun()],
    });
    expect(nextBestAction(f).kind).toBe('improve');
  });

  it('routes a latency signal to Monitoring latency', () => {
    const reason = 'p95 latency 11.1s exceeds the 8.0s SLO';
    const nba = nextBestAction(
      facts([row('prod')], {
        signals: [sig({ id: 'lat-1', evidence: { metric: 'latency_p95' }, reason })],
      }),
    );
    expect(nba).toMatchObject({ kind: 'latency', route: ROUTES.DEV_TOOLS_ADK_MONITORING });
    expect(nbaSpotOf(nba)).toBe('monitoring:latency');
    expect(nbaWords(nba)).toEqual({ title: ACC_OVERVIEW_NBA_LATENCY, why: reason });
  });

  it('opens an eval regression as Home does: compare baseline and latest, Evaluate current', () => {
    const reason = 'Eval pass rate fell from 91% to 78%';
    const regLc = lc({
      stage: 'Evaluate',
      blockers: [{ kind: 'eval.regression', reason }],
      next_action: { label: 'Review the regressed eval run', route: 'eval-runs' },
      loop: { closes: { done: false }, lap: 0 },
    });
    const f = facts([row('prod', { lifecycle: regLc })], {
      runs: [passingRun()],
      evalCompare: { latest: 'run-9', baseline: 'run-1' },
      signals: [
        sig({
          id: 'eval-1',
          category: 'quality',
          kind: 'eval.regression',
          reason,
          links: { fix_route: '/agents/a/eval-runs?compare=run-1,run-9' },
          source: 'eval',
        }),
      ],
    });
    const nba = nextBestAction(f);
    expect(nba).toMatchObject({ kind: 'eval-regressed', route: ROUTES.DEV_TOOLS_ADK_EVAL_RUNS, params: { compare: 'run-1,run-9' } });
    expect(nbaSpotOf(nba)).toBe('eval-runs:compare');
    expect(nbaWords(nba)).toEqual({ title: ACC_OVERVIEW_NBA_EVAL_REGRESSED, why: reason });
    expect(nbaCommandOf(nba)).toBe('agents-cli eval run');
    expect(current(f).id).toBe('Evaluate');
  });

  it('opens the latest run when a regression has no baseline, and nothing when no run is known', () => {
    const reason = 'Eval pass rate fell from 91% to 78%';
    const evalSig = sig({
      id: 'eval-1',
      category: 'quality',
      kind: 'eval.regression',
      reason,
      links: { fix_route: '/agents/a/eval-runs' },
      source: 'eval',
    });
    expect(nextBestAction(facts([row('prod')], { evalCompare: { latest: 'run-9', baseline: null }, signals: [evalSig] })).params).toEqual({ run: 'run-9' });
    expect(nextBestAction(facts([row('prod')], { signals: [evalSig] })).params).toBeUndefined();
  });

  it('keeps a deploy failure and any other reason on Deployments (`deployments:failed`)', () => {
    const failed = nextBestAction(
      facts([row('prod', { state: 'failed', state_kind: 'failed' })], {
        signals: [sig({ id: 'err-1', evidence: { metric: 'error_rate' } })],
      }),
    );
    expect(failed.kind).toBe('deploy-failed');
    expect(nbaSpotOf(failed)).toBe('deployments:failed');
    const other = nextBestAction(
      facts([row('prod')], {
        signals: [
          sig({
            id: 'ext-1',
            kind: 'substrate.attention',
            title: 'Container crashed on start',
            reason: 'Container crashed on start',
            links: { fix_route: '/agents/a/deployments' },
            source: 'substrate',
          }),
        ],
      }),
    );
    expect(other).toMatchObject({ kind: 'attention', route: ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS });
    expect(nbaSpotOf(other)).toBe('deployments:failed');
  });

  it('never overrides lifecycle.next_action with arbitrary admitted signals like budget.breach, and degrades eval.inconclusive to view without eval permission', () => {
    const budget = facts([row('prod', { lifecycle: lc() })], {
      runs: [passingRun()],
      signals: [
        sig({
          id: 'budget-1',
          category: 'cost',
          kind: 'budget.breach',
          title: 'Monthly budget exceeded',
          reason: 'Over monthly budget',
          links: { fix_route: '/agents/a/monitoring' },
          source: 'budget',
        }),
      ],
    });
    expect(nextBestAction(budget).kind).toBe('improve');

    const viewerInc = nextBestAction(
      facts([row('prod', { you_can: ['view'], missing_role_hint: 'roles/aiplatform.user', lifecycle: lc() })], {
        signals: [
          sig({
            id: 'inc-1',
            category: 'quality',
            kind: 'eval.inconclusive',
            title: 'Latest eval inconclusive',
            reason: '2 judge errors',
            links: { fix_route: '/agents/a/eval-runs?run=r3' },
            source: 'eval',
          }),
        ],
      }),
    );
    expect(viewerInc).toMatchObject({ kind: 'view', route: ROUTES.DEV_TOOLS_ADK_EVAL_RUNS, role: 'roles/aiplatform.user' });
  });

  it('puts the error rate before a latency breach (Home’s order)', () => {
    const f = facts([row('staging', { stage: 'Prod' }), row('prod')], {
      signals: [
        sig({ id: 'lat-1', env: 'staging', evidence: { metric: 'latency_p95' }, reason: 'p95 latency 9s exceeds the 8s SLO' }),
        sig({ id: 'err-1', env: 'prod', evidence: { metric: 'error_rate' }, reason: 'Error rate 6% is over the 5% alert' }),
      ],
    });
    expect(nextBestAction(f).kind).toBe('error-rate');
  });
});

describe('passing runs: canonical verdict supplied by the Hub', () => {
  it('reads canonical PASS / FAIL / INCONCLUSIVE verdicts and returns null when absent, unfinished, stopped, or control', () => {
    expect(runVerdict(run({ verdict: 'PASS' }))).toBe(true);
    expect(runPasses(run({ verdict: 'PASS' }))).toBe(true);
    expect(runVerdict(run({ verdict: 'FAIL' }))).toBe(false);
    expect(runPasses(run({ verdict: 'FAIL' }))).toBe(false);
    expect(runVerdict(run({ verdict: 'INCONCLUSIVE' }))).toBeNull();
    expect(runPasses(run({ verdict: 'INCONCLUSIVE' }))).toBe(false);
    // Without a Hub verdict, UI never re-derives thresholds or case counts locally.
    expect(runVerdict(run({ metrics: [{ name: 'response_match_score', threshold: 0.8, mean: 0.84 }] }))).toBeNull();
    expect(runPasses(run({ metrics: [{ name: 'response_match_score', threshold: 0.8, mean: 0.84 }] }))).toBe(false);
    expect(runVerdict(run({ state: 'RUNNING', verdict: 'PASS' }))).toBeNull();
    expect(runVerdict(run({ stopped: true, verdict: 'PASS' }))).toBeNull();
    expect(runVerdict(run({ isControl: true, verdict: 'PASS' }))).toBeNull();
  });

  it('returns null verdict and false runPasses for unthresholded runs without a Hub verdict', () => {
    expect(runVerdict(run({ metrics: [{ name: 'm', threshold: null, mean: 1 }] }))).toBeNull();
    expect(runVerdict(run({ passed: 20, total: 20 }))).toBeNull();
    expect(runPasses(run({ passed: 20, total: 20 }))).toBe(false);
  });

  it('parses run verdict, judge_errors, and metrics from eval-runs-list/v1', () => {
    const [parsed] = parseRuns([
      {
        run_id: 'r',
        state: 'COMPLETED',
        verdict: 'PASS',
        engine: 'agents-cli',
        counts: { total: 10, passed: 7, judge_errors: 0 },
        metrics: [{ name: 'tool_trajectory_avg_score', producer: 'DETERMINISTIC_RULE', threshold: 0.6, mean: 0.7, pass_rate: 0.7 }],
        finished_at: '2026-11-10',
      },
    ]);
    expect(parsed!.metrics).toMatchObject([{ name: 'tool_trajectory_avg_score', threshold: 0.6, mean: 0.7 }]);
    expect(parsed!.verdict).toBe('PASS');
    expect(runPasses(parsed!)).toBe(true);

    const [judgeErrored] = parseRuns([
      {
        run_id: 'r-judge-err',
        state: 'COMPLETED',
        verdict: 'INCONCLUSIVE',
        engine: 'agents-cli',
        counts: { total: 1, passed: 1, failed: 0, errored: 0, judge_errors: 1 },
        metrics: [{ name: 'final_response_quality', producer: 'EVALUATOR_MODEL', threshold: 0.8, mean: null, pass_rate: null }],
        finished_at: '2026-11-26T12:00:00Z',
      },
    ]);
    expect(judgeErrored?.counts.judge_errors).toBe(1);
    expect(runVerdict(judgeErrored!)).toBeNull();
    expect(runPasses(judgeErrored!)).toBe(false);

    const [failedRun] = parseRuns([
      {
        run_id: 'r-fail',
        state: 'COMPLETED',
        verdict: 'FAIL',
        engine: 'agents-cli',
        counts: { total: 12, passed: 10, failed: 2, errored: 0 },
        finished_at: '2026-11-27T05:37:34Z',
      },
    ]);
    expect(runVerdict(failedRun!)).toBe(false);
    expect(runPasses(failedRun!)).toBe(false);
  });

  it('reads wire eval_verdict with dataset_changed=true as failing (not regressed) across dataset versions', async () => {
    const { evalVerdictFromRuns } = await import('../../../../platform/evals/evalVerdict.ts');
    const runs = [
      decodeEvalRun({
        run_id: 'r-v2',
        state: 'COMPLETED',
        verdict: 'FAIL',
        eval_verdict: { verdict: 'below_gate', baseline_run_id: null, dataset_changed: true, all_crashed: false },
        engine: 'agents-cli',
        dataset: { id: 'pirate_holdout', name: 'Pirate Holdout', version: 'sha256:9f72ec4f' },
        counts: { total: 8, passed: 6, failed: 2, errored: 0 },
        metrics: [{ name: 'quality', producer: 'EVALUATOR_MODEL', threshold: 0.8, mean: 0.75, pass_rate: 0.75 }],
        finished_at: '2026-11-27T09:32:00Z',
      })!,
      decodeEvalRun({
        run_id: 'r-v1',
        state: 'COMPLETED',
        verdict: 'PASS',
        eval_verdict: { verdict: 'passing', baseline_run_id: null, dataset_changed: false, all_crashed: false },
        engine: 'agents-cli',
        dataset: { id: 'pirate_holdout', name: 'Pirate Holdout', version: 'sha256:9b855ee8' },
        labels: { baseline: 'true' },
        counts: { total: 6, passed: 6, failed: 0, errored: 0 },
        metrics: [{ name: 'quality', producer: 'EVALUATOR_MODEL', threshold: 0.8, mean: 1.0, pass_rate: 1.0 }],
        finished_at: '2026-11-27T09:26:00Z',
      })!,
    ];
    const fact = evalVerdictFromRuns(runs);
    expect(fact?.verdict).toBe('failing');
    expect(fact?.baseline).toBeNull();
  });
});

describe('live in production with no eval', () => {
  const noEvalProdLc = (next: AgentRowLifecycle['next_action']): AgentRowLifecycle =>
    lc({
      stage: 'Operate',
      gates: [
        { stage: 'Build', env: null, passed: true },
        { stage: 'Evaluate', env: 'prod', passed: false, blocker: 'no-eval' },
        { stage: 'Ship', env: 'prod', passed: true },
        { stage: 'Operate', env: 'prod', passed: false, blocker: 'no-eval' },
      ],
      next_action: next,
      loop: { closes: { done: false }, lap: 0 },
    });

  it('carries a no-eval blocker on the current stage, and the owner runs an eval', () => {
    const f = facts([row('prod', { lifecycle: noEvalProdLc({ label: ACC_OVERVIEW_NBA_RUN_EVAL, route: 'eval-runs' }) })]);
    const stage = current(f);
    expect(stage).toMatchObject({ id: 'Operate', blocker: { kind: 'no-eval', env: 'prod' } });
    expect(stageDetail(stage)).toBe(accOverviewNext(accOverviewBlockNoEval('Production')));
    const nba = nextBestAction(f);
    expect(nba).toMatchObject({ kind: 'run-eval', route: ROUTES.DEV_TOOLS_ADK_EVAL_RUNS, env: 'prod' });
    expect(nbaWords(nba).title).toBe(ACC_OVERVIEW_NBA_RUN_EVAL);
    expect(nbaCommandOf(nba)).toBe('agents-cli eval run');
  });

  it('asks an owner with no dataset to create one first', () => {
    const nba = nextBestAction(facts([row('prod', { lifecycle: noEvalProdLc({ label: ACC_OVERVIEW_NBA_CREATE_DATASET, route: 'datasets' }) })]));
    expect(nba).toMatchObject({ kind: 'create-dataset', route: ROUTES.DEV_TOOLS_ADK_DATASETS });
    expect(nbaSpotOf(nba)).toBe('datasets:new');
    expect(nbaWords(nba).title).toBe(ACC_OVERVIEW_NBA_CREATE_DATASET);
    expect(nbaCommandOf(nba)).toBeUndefined();
  });

  it('gives someone else’s agent the view path, with the role to ask for', () => {
    const nba = nextBestAction(
      facts([row('prod', { you_can: ['view'], missing_role_hint: 'roles/aiplatform.user', lifecycle: noEvalProdLc({ label: ACC_OVERVIEW_NBA_RUN_EVAL, route: 'eval-runs' }) })]),
    );
    expect(nba).toMatchObject({ kind: 'view', route: ROUTES.DEV_TOOLS_ADK_EVAL_RUNS, role: 'roles/aiplatform.user' });
    expect(nbaWords(nba)).toEqual({ title: ACC_OVERVIEW_NBA_VIEW_EVALS, why: `${accOverviewBlockNoEval('Production')}. Ask for roles/aiplatform.user` });
    expect(nbaCommandOf(nba)).toBeUndefined();
  });
});

describe('continuous improvement', () => {
  it('turns failing traces into eval cases once production evals pass', () => {
    const f = facts([row('prod', { lifecycle: lc() })], { runs: [passingRun()] });
    expect(current(f).id).toBe('Operate');
    expect(continuousImprovementActive(f)).toBe(true);
    const nba = nextBestAction(f);
    expect(nba).toMatchObject({ kind: 'improve', route: ROUTES.DEV_TOOLS_ADK_TRACES, params: { failed: '1', env: 'prod' } });
    expect(nbaWords(nba).title).toBe(ACC_OVERVIEW_NBA_IMPROVE);
    expect(nbaCommandOf(nba)).toBeUndefined();
  });

  it('keeps Open monitoring for a viewer who can’t add eval cases', () => {
    const nba = nextBestAction(facts([row('prod', { you_can: ['view'], lifecycle: lc() })], { runs: [passingRun()] }));
    expect(nba.kind).toBe('monitor');
    expect(nbaWords(nba).title).toBe(ACC_OVERVIEW_NBA_MONITOR);
  });
});

describe('Key metrics: spend and active deployments', () => {
  const traceDoc = (tokens: number): TraceSeriesDoc => ({
    schema: 'trace-series/v1',
    agent: 'a',
    env: 'prod',
    source: 'cloud_trace',
    since: '',
    until: '',
    bucket_seconds: 86400,
    tokens: true,
    complete: true,
    buckets: [{ start: '', turns: 400, errors: 2, p50_ms: null, p95_ms: 900, input_tokens: tokens, output_tokens: 0 }],
  });
  const reads: KpiSeries[] = [{ target: { agent: 'a', env: 'prod' }, now: traceDoc(16_800_000), prior: traceDoc(15_000_000) }];
  const unmeasured: MetricSummary[] = [
    { id: 'tokens', label: 'Tokens', value: 0, unit: 'count' },
    { id: 'spend', label: 'Spend', value: 0, unit: 'usd', detail: '$0.60/1M tokens · sample data' },
  ];
  const spend = (f: OverviewFacts, summaries: MetricSummary[]) =>
    agentKpiCatalog({ sources: { facts: f, summaries }, totals: kpiTotals(reads) }).find((e) => e.key === 'spend')!.status;

  it('never shows $0.00 beside non-zero tokens: the row’s month spend stands in', () => {
    const s = spend(facts([row('prod', { details: [{ label: ACC_SCALE_DETAIL_SPEND, value: '$412.30' }] })]), unmeasured);
    expect(s.value).not.toBe('$0.00');
    expect(s.value).toContain('412');
  });

  it('shows a dash with the gap, never $0.00, when nothing backs a spend', () => {
    const s = spend(facts([row('prod')]), unmeasured);
    expect(s.value).not.toMatch(/\$0\.00/);
  });

  it('keeps Monitoring’s spend when requests were measured', () => {
    const s = spend(facts([row('prod')]), [{ id: 'requests', label: 'Requests', value: 9_000, unit: 'requests' }, { id: 'spend', label: 'Spend', value: 12.4, unit: 'usd' }]);
    expect(s.value).toContain('12.4');
  });

  it('counts a stopped deployment as not active', () => {
    const f = facts([row('dev', { stage: 'Prod' }), row('staging', { state: 'stopped', state_kind: 'inactive' }), row('prod', { state: 'updating', state_kind: 'updating' })]);
    const active = agentKpiCatalog({ sources: { facts: f, summaries: [] }, totals: kpiTotals(reads) }).find((e) => e.key === 'active')!.status;
    expect(active.value).toBe('2');
  });
});

describe('the current stage names its cause', () => {
  it('keeps the regression NBA and stage attention when an eval regression fires', () => {
    const reason = 'Eval pass rate fell from 91% to 78%';
    const regStagingLc = lc({
      stage: 'Evaluate',
      gates: [
        { stage: 'Build', env: null, passed: true },
        { stage: 'Evaluate', env: 'staging', passed: false, blocker: 'no-eval' },
        { stage: 'Ship', env: 'staging', passed: true },
        { stage: 'Operate', env: 'prod', passed: false, blocker: 'not-deployed' },
      ],
      blockers: [{ kind: 'eval.regression', reason }],
      next_action: { label: 'Review the regressed eval run', route: 'eval-runs' },
      loop: { closes: { done: false }, lap: 0 },
    });
    const f = facts([row('dev', { stage: 'Staging', lifecycle: regStagingLc }), row('staging', { stage: 'Staging', lifecycle: regStagingLc })], {
      evalCompare: { latest: 'run-9', baseline: 'run-8' },
      signals: [
        sig({
          id: 'eval-reg-staging',
          env: 'staging',
          category: 'quality',
          kind: 'eval.regression',
          reason,
          links: { fix_route: '/agents/a/eval-runs?compare=run-8,run-9' },
          source: 'eval',
        }),
      ],
    });
    const stage = current(f);
    expect(stage).toMatchObject({ id: 'Evaluate', blocker: { kind: 'no-eval', env: 'staging' } });
    expect(stageDetail(stage)).toBe(reason);
    expect(nbaWords(nextBestAction(f)).title).toBe(ACC_OVERVIEW_NBA_EVAL_REGRESSED);
  });

  it('says an unexplained regression in the hub’s words', () => {
    const reason = 'Eval pass rate fell from 91% to 78%';
    const regLc = lc({ stage: 'Evaluate', blockers: [{ kind: 'eval.regression', reason }], next_action: { label: 'Review the regressed eval run', route: 'eval-runs' }, loop: { closes: { done: false }, lap: 0 } });
    const f = facts([row('prod', { attention: reason, lifecycle: regLc })]);
    expect(stageDetail(current(f))).toBe(reason);
  });

  it('says the error rate or latency breach instead of Live in production, in prod and before it', () => {
    const err = 'Error rate 7.2% is over the 5% alert';
    const prod = current(
      facts([row('prod', { lifecycle: lc() })], {
        signals: [sig({ id: 'err-1', evidence: { metric: 'error_rate' }, reason: err })],
      }),
    );
    expect(prod.id).toBe('Operate');
    expect(stageDetail(prod)).toBe(err);
    const slow = 'p95 latency 11.1s exceeds the 8.0s SLO';
    const staging = current(
      facts([row('dev', { stage: 'Staging', lifecycle: lc() }), row('staging', { stage: 'Staging', lifecycle: lc() })], {
        signals: [sig({ id: 'lat-1', env: 'staging', evidence: { metric: 'latency_p95' }, reason: slow })],
      }),
    );
    expect(stageDetail(staging)).toBe(slow);
  });

  it('reads gates and next step from row.lifecycle for 2-env (dev, prod) and custom prod-tier (eu-live) agents', () => {
    const envs = (...pairs: readonly [string, 'dev' | 'staging' | 'prod' | null][]) =>
      pairs.map(([name, tier]) => ({ name, tier }));

    const devProd = facts([
      row('dev', {
        stage: 'Dev',
        tier: 'dev',
        lifecycle: {
          stage: 'Ship',
          gates: [
            { stage: 'Build', env: null, passed: true },
            { stage: 'Evaluate', env: null, passed: true },
            { stage: 'Ship', env: 'dev', passed: true },
            { stage: 'Operate', env: 'prod', passed: false, blocker: 'not-deployed' },
          ],
          blockers: [],
          next_action: { label: 'Deploy to prod', route: 'deployments', env: 'prod' },
          loop: { closes: { done: false }, lap: 0 },
        },
      }),
    ]);
    expect(nextBestAction(devProd)).toMatchObject({ kind: 'deploy', env: 'prod' });

    const customProd = facts([
      row('eu-live', {
        stage: 'Prod',
        tier: 'prod',
        lifecycle: {
          stage: 'Operate',
          gates: [
            { stage: 'Build', env: null, passed: true },
            { stage: 'Evaluate', env: null, passed: true },
            { stage: 'Ship', env: 'eu-live', passed: true },
            { stage: 'Operate', env: 'eu-live', passed: true },
          ],
          blockers: [],
          next_action: { label: 'Turn failed traces into eval cases', route: 'traces', env: 'eu-live' },
          loop: { closes: { done: false }, lap: 1 },
        },
      }),
    ]);
    expect(nextBestAction(customProd)).toMatchObject({ kind: 'improve', env: 'eu-live', params: { failed: '1', env: 'eu-live' } });

    // Lifecycle Operate gate with env: null falls back to declared prod env (`eu-live`) instead of literal `prod`.
    const lcCustomProd = facts([
      row('', {
        target: 'local',
        env: undefined,
        state: 'linked',
        stage: 'Build',
        environments: envs(['dev', 'dev'], ['eu-live', 'prod']),
      }),
      row('dev', {
        stage: 'Dev',
        tier: 'dev',
        lifecycle: {
          stage: 'Ship',
          gates: [
            { stage: 'Build', env: null, passed: true },
            { stage: 'Evaluate', env: null, passed: true },
            { stage: 'Ship', env: 'dev', passed: true },
            { stage: 'Operate', env: null, passed: false },
          ],
          blockers: [],
          next_action: { label: 'Deploy to prod', route: 'deployments' },
          loop: { closes: { done: false }, lap: 0 },
        },
      }),
    ]);
    const customProdNba = nextBestAction(lcCustomProd);
    expect(customProdNba).toMatchObject({ kind: 'deploy', env: 'eu-live', envTier: 'prod' });
    expect(nbaSpotOf(customProdNba)).toBe('deployments:prod');

    // Alphabetical hub Ship gates (`eu-live` before `sandbox`) pick `sandbox` (dev tier) in promotion order.
    const lcAlphabeticalShip = facts([
      row('', {
        target: 'local',
        env: undefined,
        state: 'linked',
        stage: 'Build',
        environments: envs(['eu-live', 'prod'], ['sandbox', 'dev']),
        lifecycle: {
          stage: 'Evaluate',
          gates: [
            { stage: 'Build', env: null, passed: true },
            { stage: 'Evaluate', env: null, passed: true },
            { stage: 'Ship', env: 'eu-live', passed: false, blocker: 'not-deployed' },
            { stage: 'Ship', env: 'sandbox', passed: false, blocker: 'not-deployed' },
            { stage: 'Operate', env: 'eu-live', passed: false, blocker: 'not-deployed' },
          ],
          blockers: [],
          next_action: { label: 'Deploy the agent', route: 'deployments' },
          loop: { closes: { done: false }, lap: 0 },
        },
      }),
    ]);
    const shipNba = nextBestAction(lcAlphabeticalShip);
    expect(shipNba).toMatchObject({ kind: 'deploy', env: 'sandbox', envTier: 'dev' });
    expect(nbaSpotOf(shipNba)).toBe('deployments:promote');
  });
});
