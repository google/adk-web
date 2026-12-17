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

// Single `EvalRun` decoder (`evalRunModel.ts`) on eval-runs spec run.json fields:
// metric metadata, RFC counts and error rate, revisions, trials per case, wire `eval_verdict`, and
// single-decode sharing across Overview, Fleet, Runs, and Compare.
import { describe, expect, it } from 'vitest';
import {
  buildFakeCrashedAndRevisedRuns,
  buildFakeMixedEngineEvalRunsDoc,
  buildFakeTradeoffEvalFixtures,
} from '../../__tests__/fakeEvalRunFixtures.ts';
import {
  decodeEvalRun,
  decodeEvalRunDetail,
  decodeEvalRunsDoc,
  overviewRunsOf,
} from '../../../../../platform/evals/evalRunModel.ts';
import { evalRunKey, runRevisionOf } from '../../../../../platform/evals/evalsSource.ts';

const crashedFx = buildFakeCrashedAndRevisedRuns('checkout_assistant');
const runDetailOf = (_name: string, runId: string) => decodeEvalRunDetail(crashedFx.byRunId[runId]);

/** A run as agents-cli wrote it before the RFC: no metric kinds, no RFC counts, no revision. */
const LEGACY = {
  run_id: 'legacy-1',
  state: 'COMPLETED',
  engine: 'agents-cli',
  agent: { name: 'a', model: 'gemini-2.5-flash' },
  dataset: { id: 'ds', name: 'ds' },
  metrics: [
    { name: 'final_response_match', producer: 'EVALUATOR_MODEL', threshold: 0.8, mean: 0.9, pass_rate: 0.9 },
    { name: 'tool_trajectory', producer: 'DETERMINISTIC_RULE', threshold: 0.8, mean: 0.95, pass_rate: 0.9 },
  ],
  counts: { total: 10, passed: 8, failed: 1, errored: 1, infra_excluded: 0 },
};

describe('EvalRun decoder: RFC run.json fields', () => {
  it('reads metric kind, version, direction and judge model, the RFC counts, error rate, revision and trials per case', () => {
    const run = runDetailOf('checkout_assistant', 'checkout_assistant-run-11');
    expect(run.metricsByName.get('final_response_match')).toMatchObject({
      kind: 'llm_judge',
      producer: 'EVALUATOR_MODEL',
      version: 'v2',
      direction: 'higher',
      judgeModel: 'gemini-2.5-flash',
      threshold: 0.8,
    });
    expect(run.metricsByName.get('tool_trajectory')).toMatchObject({
      kind: 'code',
      producer: 'DETERMINISTIC_RULE',
      version: 'v1',
      direction: 'higher',
      threshold: 0.8,
    });
    expect(run.counts).toMatchObject({
      total: 48,
      errored: 1,
      scheduled: 48,
      trajectories: 47,
      agent_errors: 1,
      graded: 47,
      judge_errors: 0,
    });
    expect(run.errorRate).toBeCloseTo(1 / 48, 4);
    expect([run.inference.trialsPerCase, run.revision, run.retries]).toEqual([1, 1, 0]);
    expect(run.updatedAt).toBe(run.finishedAt);
    expect(run.dataset.version).toMatch(/^[0-9a-f]{12}$/);
  });

  it('reads the crashed trial as an agent error with no scores', () => {
    const run = runDetailOf('checkout_assistant', 'checkout_assistant-run-11');
    const crashed = run.trials.filter((t) => t.exception);
    expect(crashed).toHaveLength(1);
    expect(crashed[0]).toMatchObject({ rewards: null, excluded: null, exception: expect.stringMatching(/TimeoutError/) });
    expect(run.counts.agent_errors).toBe(1);
  });

  it('reads a run a retry revised in place', () => {
    const run = runDetailOf('checkout_assistant', 'checkout_assistant-run-10');
    expect([run.revision, run.retries]).toEqual([2, 1]);
    expect(Date.parse(run.updatedAt!)).toBeGreaterThan(Date.parse(run.finishedAt));
  });

  it('reads the trade-off story: same pass count, answers up, tool use down, the prompt change in candidate config', () => {
    const { runs } = decodeEvalRunsDoc(buildFakeTradeoffEvalFixtures('coupon_stacking_agent').listDoc);
    const [after, before] = runs;
    expect(after.counts.passed).toBe(before.counts.passed);
    expect(after.metricsByName.get('final_response_match')!.mean!).toBeGreaterThan(
      before.metricsByName.get('final_response_match')!.mean!,
    );
    expect(after.metricsByName.get('tool_trajectory')!.mean!).toBeLessThan(
      before.metricsByName.get('tool_trajectory')!.mean!,
    );
    expect(after.candidate.name).toMatch(/prompt v2/);
    expect(after.config.extra_instructions?.join(' ')).toMatch(/gift card/);
    expect(after.config.extra_instructions).not.toEqual(before.config.extra_instructions);
  });

  it('takes the threshold from config when the metric carries none', () => {
    const run = decodeEvalRun({
      ...LEGACY,
      metrics: [{ name: 'm', kind: 'code', threshold: null, config: { threshold: 0.7 }, mean: 0.75 }],
    })!;
    expect(run.metricsByName.get('m')?.threshold).toBe(0.7);
  });

  it('reads a lower-is-better metric', () => {
    const run = decodeEvalRun({
      ...LEGACY,
      metrics: [{ name: 'latency', kind: 'code', direction: 'lower', mean: 2.1 }],
    })!;
    expect(run.metricsByName.get('latency')).toMatchObject({ kind: 'code', direction: 'lower' });
  });
});

describe('EvalRun decoder: runs written before the RFC', () => {
  it('reads a legacy agents-cli run from today\u2019s fields', () => {
    const run = decodeEvalRun(LEGACY)!;
    expect(run.metricsByName.get('final_response_match')).toMatchObject({ kind: 'llm_judge', producer: 'EVALUATOR_MODEL' });
    expect(run.metricsByName.get('tool_trajectory')).toMatchObject({ kind: 'code', producer: 'DETERMINISTIC_RULE' });
    expect(run.errorRate).toBeCloseTo(0.1);
    expect(run.counts).toEqual(LEGACY.counts);
    expect(run.revision).toBeUndefined();
    expect(run.retries).toBeUndefined();
    expect(run.updatedAt).toBeUndefined();
    expect(run.inference.trialsPerCase).toBeUndefined();
    expect(run.dataset.version).toBeUndefined();
    expect(run.evalVerdict).toBeNull();
  });

  it('reads a Harbor sample run with no RFC kind and no wire eval_verdict', () => {
    const doc = buildFakeMixedEngineEvalRunsDoc('fraud_screening_agent');
    const harbor = decodeEvalRunsDoc(doc).runs.find((r) => r.runId === 'fraud_screening_agent-bench-2')!;
    expect(harbor.metricsByName.get('reward')).toMatchObject({ producer: 'BENCHMARK_ORACLE' });
    expect(harbor.metricsByName.get('reward')?.kind).toBeUndefined();
    expect(harbor.counts).toEqual({ total: 120, passed: 85, failed: 35, errored: 0, infra_excluded: 0 });
    expect(harbor.errorRate).toBe(0);
    expect(harbor.evalVerdict).toBeNull();
    expect(harbor.revision).toBeUndefined();
    expect(harbor.dataset.version).toBeUndefined();
  });

  it('leaves the error rate out when no case counts', () => {
    const run = decodeEvalRun({ ...LEGACY, counts: { total: 2, passed: 0, failed: 0, errored: 0, infra_excluded: 2 } })!;
    expect(run.errorRate).toBeUndefined();
  });
});

describe('run query key', () => {
  it('names the revision, else the update time, so an in-place update is read again', () => {
    const revised = runDetailOf('checkout_assistant', 'checkout_assistant-run-10');
    expect(runRevisionOf(revised)).toBe('2');
    const updatedOnly = decodeEvalRun({ ...LEGACY, updated_at: '2026-11-09T03:21:10Z' })!;
    expect(runRevisionOf(updatedOnly)).toBe('2026-11-09T03:21:10Z');
    expect(runRevisionOf(decodeEvalRun(LEGACY)!)).toBe('');
    expect(runRevisionOf(undefined)).toBe('');
    expect(evalRunKey('a', 'r', null, '2')).not.toEqual(evalRunKey('a', 'r', null, '1'));
    expect(evalRunKey('a', 'r', null)).toEqual(['eval-run', 'a', 'r', '', '']);
  });
});

describe('decodeEvalRunsDoc: one EvalRun model across Overview, Fleet, Runs, and Compare', () => {
  it('feeds Overview and Runs/Compare from one decode of a mixed agents-cli + Harbor doc', () => {
    const doc = buildFakeMixedEngineEvalRunsDoc('fraud_screening_agent');
    const decoded = decodeEvalRunsDoc(doc);
    expect(decoded.runs.length).toBeGreaterThan(2);

    const overview = overviewRunsOf(decoded.runs);
    expect(overview.every((r) => !r.runId.includes('-bench-'))).toBe(true);
    expect(decoded.runs.some((r) => r.engine === 'harbor')).toBe(true);
    expect(overview[0]!.verdict).toBeDefined();
    expect(decoded.runs.find((r) => r.runId === overview[0]!.runId)?.verdict).toBe(overview[0]!.verdict);
  });

  it('preserves per-trial passes and thresholds for non-agents-cli runners without engine special-casing', () => {
    const harborRun = {
      ...LEGACY,
      run_id: 'harbor-j-0123456789ab',
      engine: 'harbor',
      runnable_locally: false,
      scoring_mode: 'graded',
      metrics: [{ name: 'reward', producer: 'BENCHMARK_ORACLE', threshold: 0.7, mean: 0.5, pass_rate: 0.5 }],
      labels: { source: 'harbor', fingerprint: '0123456789ab' },
    };
    const run = decodeEvalRun(harborRun, [
      {
        case_id: 'c1',
        status: 'OK',
        trajectory_id: 'harbor:j:c1__0',
        annotations: [{ key: 'metric/reward', producer: 'BENCHMARK_ORACLE', verdict: 'POSITIVE', score: 1.0, threshold: 1.0, passed: true }],
      },
      {
        case_id: 'c2',
        status: 'OK',
        trajectory_id: 'harbor:j:c2__0',
        annotations: [{ key: 'metric/reward', producer: 'BENCHMARK_ORACLE', verdict: 'NEGATIVE', score: 0.0, threshold: 1.0, passed: false }],
      },
    ])!;
    expect(run.trials[0]!.passes).toEqual({ reward: { passed: true, threshold: 1.0 } });
    expect(run.trials[1]!.passes).toEqual({ reward: { passed: false, threshold: 1.0 } });
  });
});
