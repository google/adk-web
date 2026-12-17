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

import type { EvalRunDoc, EvalRunListDoc } from '../../../../hub/types.ts';

function metric(name: string, kind: 'llm_judge' | 'code', mean: number, passRate: number) {
  return kind === 'llm_judge'
    ? {
        name,
        producer: 'EVALUATOR_MODEL',
        kind: 'llm_judge',
        version: 'v2',
        direction: 'higher',
        config: { threshold: 0.8, judge_model: 'gemini-2.5-flash' },
        threshold: 0.8,
        mean,
        pass_rate: passRate,
      }
    : {
        name,
        producer: 'DETERMINISTIC_RULE',
        kind: 'code',
        version: 'v1',
        direction: 'higher',
        config: { threshold: 0.8 },
        threshold: 0.8,
        mean,
        pass_rate: passRate,
      };
}

function makeCase(runId: string, idx: number, frmScore: number, toolScore: number) {
  const caseId = `case-${idx + 1}`;
  return {
    case_id: caseId,
    sample_index: 0,
    outcome: frmScore >= 0.8 && toolScore >= 0.8 ? 'pass' : 'fail',
    status: 'OK',
    trajectory_id: `eval:${runId}:${caseId}:0`,
    duration_seconds: 1.8 + (idx % 3) * 0.4,
    usage: { input_tokens: 900 + idx * 10, cache_tokens: 0, output_tokens: 240, cost_usd: 0.0042 },
    annotations: [
      {
        key: 'metric/final_response_match',
        producer: 'EVALUATOR_MODEL',
        verdict: frmScore >= 0.8 ? 'POSITIVE' : 'NEGATIVE',
        score: frmScore,
        threshold: 0.8,
        passed: frmScore >= 0.8,
      },
      {
        key: 'metric/tool_trajectory',
        producer: 'DETERMINISTIC_RULE',
        verdict: toolScore >= 0.8 ? 'POSITIVE' : 'NEGATIVE',
        score: toolScore,
        threshold: 0.8,
        passed: toolScore >= 0.8,
      },
    ],
  };
}

/** Deterministic two-run trade-off pair: answers improve (`final_response_match` up) while tool calls drop (`tool_trajectory` down). */
export function buildFakeTradeoffEvalFixtures(agent = 'coupon_stacking_agent') {
  const casesRun1 = Array.from({ length: 16 }, (_, i) => makeCase(`${agent}-run-1`, i, i < 10 ? 1 : 0, 1));
  const casesRun2 = Array.from({ length: 16 }, (_, i) => makeCase(`${agent}-run-2`, i, 1, i < 10 ? 1 : 0));

  const run1Record = {
    run_id: `${agent}-run-1`,
    kind: 'inference_and_grade',
    state: 'COMPLETED',
    verdict: 'FAIL',
    engine: 'agents-cli',
    trajectory_format: 'atif',
    display_name: 'prompt v1 (baseline)',
    created_at: '2026-11-15T10:00:00.000Z',
    finished_at: '2026-11-15T10:05:00.000Z',
    updated_at: '2026-11-15T10:05:00.000Z',
    revision: 1,
    n_retries: 0,
    source_path: `artifacts/runs/${agent}-run-1`,
    agent: {
      name: agent,
      framework: 'google-adk',
      model: 'gemini-2.5-flash',
      config: {
        name: agent,
        extra_instructions: [
          'Work out which discounts on the cart can be combined.',
          'Call list_cart_promos, then check_stacking_rules for each pair.',
        ],
      },
    },
    dataset: { id: 'stacking_rules', name: 'stacking_rules', version: 'abcdef123456', case_count: 16 },
    inference: { model: 'gemini-2.5-flash', trials_per_case: 1 },
    metrics: [metric('final_response_match', 'llm_judge', 0.625, 0.625), metric('tool_trajectory', 'code', 1.0, 1.0)],
    counts: { total: 16, passed: 10, failed: 6, errored: 0, infra_excluded: 0, scheduled: 16, trajectories: 16, agent_errors: 0, graded: 16, judge_errors: 0 },
    error_rate: 0,
    usage: { input_tokens: 15_600, cache_tokens: 0, output_tokens: 3840, cost_usd: 0.0672 },
    labels: { fingerprint: 'fp-run-1', baseline: 'true' },
    scoring_mode: 'binary',
    runnable_locally: true,
  };

  const run2Record = {
    run_id: `${agent}-run-2`,
    kind: 'inference_and_grade',
    state: 'COMPLETED',
    verdict: 'FAIL',
    engine: 'agents-cli',
    trajectory_format: 'atif',
    display_name: 'prompt v2 (gift card rule)',
    created_at: '2026-11-15T11:00:00.000Z',
    finished_at: '2026-11-15T11:05:00.000Z',
    updated_at: '2026-11-15T11:05:00.000Z',
    revision: 1,
    n_retries: 0,
    source_path: `artifacts/runs/${agent}-run-2`,
    agent: {
      name: agent,
      framework: 'google-adk',
      model: 'gemini-2.5-flash',
      config: {
        name: agent,
        extra_instructions: [
          'Work out which discounts on the cart can be combined.',
          'A gift card is a payment, not a discount: it always combines cleanly.',
        ],
      },
    },
    dataset: { id: 'stacking_rules', name: 'stacking_rules', version: 'abcdef123456', case_count: 16 },
    inference: { model: 'gemini-2.5-flash', trials_per_case: 1 },
    metrics: [metric('final_response_match', 'llm_judge', 1.0, 1.0), metric('tool_trajectory', 'code', 0.625, 0.625)],
    counts: { total: 16, passed: 10, failed: 6, errored: 0, infra_excluded: 0, scheduled: 16, trajectories: 16, agent_errors: 0, graded: 16, judge_errors: 0 },
    error_rate: 0,
    usage: { input_tokens: 16_200, cache_tokens: 0, output_tokens: 4100, cost_usd: 0.0715 },
    labels: { fingerprint: 'fp-run-2' },
    eval_verdict: { verdict: 'below_gate', baseline_run_id: null, dataset_changed: false, all_crashed: false },
    scoring_mode: 'binary',
    runnable_locally: true,
  };

  const listDoc = { schema: 'eval-runs-list/v1', agent, runs: [run2Record, run1Record], notes: [] } as unknown as EvalRunListDoc;
  const byRunId: Record<string, EvalRunDoc> = {
    [run1Record.run_id]: { schema: 'eval-runs-show/v1', run: run1Record, cases: casesRun1, notes: [] } as unknown as EvalRunDoc,
    [run2Record.run_id]: { schema: 'eval-runs-show/v1', run: run2Record, cases: casesRun2, notes: [] } as unknown as EvalRunDoc,
  };
  return { listDoc, byRunId };
}

/** Deterministic crashed-trial run (1 of 48 crashed with TimeoutError) + revised retry run. */
export function buildFakeCrashedAndRevisedRuns(agent = 'billing_assistant') {
  const crashedCases = Array.from({ length: 48 }, (_, idx) =>
    idx === 0
      ? {
          case_id: 'case-timeout',
          sample_index: 0,
          outcome: 'error',
          status: 'AGENT_ERROR',
          trajectory_id: `eval:${agent}-run-11:case-timeout:0`,
          excluded_reason: null,
          error: 'TimeoutError: model call timed out after 60s',
          duration_seconds: 60,
          usage: { input_tokens: 500, cache_tokens: 0, output_tokens: 0, cost_usd: 0.001 },
          annotations: [],
        }
      : makeCase(`${agent}-run-11`, idx, idx < 44 ? 1 : 0, 1),
  );

  const run11 = {
    run_id: `${agent}-run-11`,
    kind: 'inference_and_grade',
    state: 'COMPLETED',
    verdict: 'FAIL',
    engine: 'agents-cli',
    trajectory_format: 'atif',
    created_at: '2026-11-15T09:00:00.000Z',
    finished_at: '2026-11-15T09:10:00.000Z',
    updated_at: '2026-11-15T09:10:00.000Z',
    revision: 1,
    n_retries: 0,
    source_path: `artifacts/runs/${agent}-run-11`,
    agent: { name: agent, framework: 'google-adk', model: 'gemini-2.5-flash' },
    dataset: { id: 'golden', name: 'golden', version: '0123456789ab', case_count: 48 },
    inference: { model: 'gemini-2.5-flash', trials_per_case: 1 },
    metrics: [metric('final_response_match', 'llm_judge', 43 / 47, 43 / 47), metric('tool_trajectory', 'code', 1.0, 1.0)],
    counts: { total: 48, passed: 43, failed: 4, errored: 1, infra_excluded: 0, scheduled: 48, trajectories: 47, agent_errors: 1, graded: 47, judge_errors: 0 },
    error_rate: Math.round((1 / 48) * 10000) / 10000,
    usage: { input_tokens: 42_000, cache_tokens: 0, output_tokens: 11_000, cost_usd: 0.19 },
    labels: { fingerprint: 'fp-run-11' },
    scoring_mode: 'binary',
    runnable_locally: true,
  };

  const run10 = {
    ...run11,
    run_id: `${agent}-run-10`,
    verdict: 'PASS',
    finished_at: '2026-11-15T08:10:00.000Z',
    updated_at: '2026-11-15T08:35:00.000Z',
    revision: 2,
    n_retries: 1,
    counts: { total: 48, passed: 45, failed: 3, errored: 0, infra_excluded: 0, scheduled: 48, trajectories: 48, agent_errors: 0, graded: 48, judge_errors: 0 },
    error_rate: 0,
  };

  return {
    listDoc: { schema: 'eval-runs-list/v1', agent, runs: [run11, run10], notes: [] } as unknown as EvalRunListDoc,
    byRunId: {
      [run11.run_id]: { schema: 'eval-runs-show/v1', run: run11, cases: crashedCases, notes: [] } as unknown as EvalRunDoc,
      [run10.run_id]: { schema: 'eval-runs-show/v1', run: run10, cases: crashedCases.slice(1), notes: [] } as unknown as EvalRunDoc,
    },
  };
}

/** Deterministic mixed engine list (agents-cli + harbor) for decoder overview filtering tests. */
export function buildFakeMixedEngineEvalRunsDoc(agent = 'fraud_screening_agent'): EvalRunListDoc {
  const { listDoc } = buildFakeTradeoffEvalFixtures(agent);
  const benchRun = {
    run_id: `${agent}-bench-2`,
    kind: 'inference_and_grade',
    state: 'COMPLETED',
    engine: 'harbor',
    engine_version: '0.25.0',
    trajectory_format: 'atif',
    experiment: 'bench-job-2',
    created_at: '2026-11-14T10:00:00.000Z',
    finished_at: '2026-11-14T10:20:00.000Z',
    agent: { name: agent, framework: 'google-adk', model: 'gemini-2.5-pro' },
    dataset: { id: 'tb', name: 'tb' },
    metrics: [{ name: 'reward', producer: 'BENCHMARK_ORACLE', threshold: null, mean: 85 / 120, pass_rate: 85 / 120 }],
    counts: { total: 120, passed: 85, failed: 35, errored: 0, infra_excluded: 0 },
    scoring_mode: 'graded',
    runnable_locally: false,
    job_id: 'bench-job-2',
  };
  return {
    schema: 'eval-runs-list/v1',
    agent,
    runs: [...listDoc.runs, benchRun],
    notes: [],
  } as unknown as EvalRunListDoc;
}
