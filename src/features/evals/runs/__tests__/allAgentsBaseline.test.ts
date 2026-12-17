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

/** Verdicts and baselines come from wire `eval_verdict`; controls and stopped runs never become latest; the mean and chart count the same runs. */
import { describe, expect, it } from 'vitest';
import type { AgentRow, EvalRunListDoc } from '../../../../hub/index.ts';
import { evalFactFromHubList } from '../../../../platform/fleet/useFleetEvals.tsx';
import { fleetEvalRegressed } from '../../../../platform/fleet/fleetModel.ts';
import { evalVerdictOf } from '../../../../platform/evals/evalVerdict.ts';
import {
  buildAllAgentsEvalRows,
  summarizeAllAgentsEvals,
} from '../../../../platform/fleet/allAgentsRunsModel.ts';

const NOW = Date.parse('2026-11-10T12:00:00Z');
const row = (agent: string): AgentRow => ({ agent, env: 'prd', stage: 'Prod', target: 'cloud_run', where: 'p / us-central1', state: 'serving', you_can: ['view'] });

const run = (
  id: string,
  mean: number,
  minutesAgo: number,
  labels: Record<string, string> = {},
  more: Record<string, unknown> = {},
) => ({
  run_id: id,
  engine: 'harbor',
  experiment: 'exp',
  state: 'COMPLETED',
  created_at: new Date(NOW - minutesAgo * 60_000).toISOString(),
  dataset: { id: 'tasks', name: 'tasks' },
  metrics: [{ name: 'reward', mean }],
  counts: { total: 20, scored: 20 },
  labels,
  ...more,
});

const doc = (agent: string, runs: unknown[]): EvalRunListDoc => ({ schema: 'eval-runs-list/v1', agent, notes: [], runs }) as unknown as EvalRunListDoc;

const rowOf = (runs: unknown[]) => buildAllAgentsEvalRows({ agentRows: [row('a')], summariesByAgent: { a: doc('a', runs) }, now: NOW })[0];

describe('wire eval_verdict and baseline_run_id', () => {
  it('shows no verdict (finished) and no baseline when runs omit eval_verdict (score-only or older CLI)', () => {
    const r = rowOf([run('now', 0.2, 1), run('before', 1, 60, { baseline: 'true' })]);
    expect(r.regressed).toBe(false);
    expect(r.baselineScore).toBeNull();
    expect(r.status).toBe('finished');
    expect(evalVerdictOf(doc('a', [run('now', 0.2, 1), run('before', 1, 60, { baseline: 'true' })]))?.verdict).toBe('finished');
  });

  it('reads regressed and baseline_run_id directly from wire eval_verdict', () => {
    const runs = [
      run('now', 0.2, 1, {}, { eval_verdict: { verdict: 'regressed', baseline_run_id: 'base', dataset_changed: false, all_crashed: false } }),
      run('base', 1, 60, {}, { eval_verdict: { verdict: 'passing', baseline_run_id: null, dataset_changed: false, all_crashed: false } }),
      run('mid', 0.1, 30),
    ];
    const r = rowOf(runs);
    expect(r.baselineScore).toBe(1);
    expect(r.regressed).toBe(true);
    expect(r.status).toBe('regressed');
    expect(evalVerdictOf(doc('a', runs))?.verdict).toBe('regressed');
    expect(evalFactFromHubList(doc('a', runs)).latest?.baselineId).toBe('base');
  });

  it('keeps baseline null when wire eval_verdict sets baseline_run_id null (e.g. gate failure with no prior pass on this dataset)', () => {
    const golden = { id: 'golden', name: 'golden' };
    const smoke = { id: 'smoke', name: 'smoke' };
    const elsewhere = [
      run('now', 0.2, 1, {}, { dataset: golden, eval_verdict: { verdict: 'below_gate', baseline_run_id: null, dataset_changed: false, all_crashed: false } }),
      run('base', 1, 60, { baseline: 'true' }, { dataset: smoke, eval_verdict: { verdict: 'passing', baseline_run_id: null, dataset_changed: false, all_crashed: false } }),
    ];
    expect(evalVerdictOf(doc('a', elsewhere))?.verdict).toBe('failing');
    expect(rowOf(elsewhere).baselineScore).toBeNull();
    expect(evalFactFromHubList(doc('a', elsewhere)).latest?.baselineId).toBeNull();
  });
});

describe('a stopped run is never the latest', () => {
  const stopped = run('stopped', 0, 1, {}, { state: 'STOPPED' });
  it('is skipped, so it neither becomes latest nor regresses', () => {
    const runs = [
      stopped,
      run('base', 1, 60, { baseline: 'true' }, { eval_verdict: { verdict: 'passing', baseline_run_id: null, dataset_changed: false, all_crashed: false } }),
    ];
    expect(evalVerdictOf(doc('a', runs))?.latest?.runId).toBe('base');
    expect(evalVerdictOf(doc('a', runs))?.verdict).toBe('passing');
    expect(rowOf(runs).regressed).toBe(false);
  });
});

describe('a control is never a regression', () => {
  const control = { harbor_agent: 'nop' };
  const reference = { harbor_agent: 'oracle', baseline: 'true' };
  it('skips the no-op agent against the reference fix', () => {
    const runs = [run('nop', 0, 1, control), run('oracle', 1, 1, reference)];
    expect(rowOf(runs).regressed).toBe(false);
    expect(evalVerdictOf(doc('a', runs))).toBeNull();
  });
  it('honours a run labelled as a control', () => {
    const runs = [
      run('c', 0, 1, { control: 'true' }),
      run('base', 1, 60, { baseline: 'true' }, { eval_verdict: { verdict: 'passing', baseline_run_id: null, dataset_changed: false, all_crashed: false } }),
    ];
    expect(rowOf(runs).regressed).toBe(false);
    expect(evalVerdictOf(doc('a', runs))?.latest?.runId).toBe('base');
  });
});

describe('the mean and the chart', () => {
  it('count the same runs, controls left out', () => {
    const agentRows = [row('a'), row('b')];
    const summariesByAgent = {
      a: doc('a', [run('a-nop', 0, 5, { harbor_agent: 'nop' }), run('a1', 0.4, 10), run('a0', 0.6, 20)]),
      b: doc('b', [run('b-oracle', 1, 5, { harbor_agent: 'oracle' })]),
    };
    const summary = summarizeAllAgentsEvals(buildAllAgentsEvalRows({ agentRows, summariesByAgent, now: NOW }));
    expect(summary.meanScore).toBeCloseTo(0.5, 5);
    expect(summary.trend).toHaveLength(1);
    expect(summary.trend[0].meanScore).toBeCloseTo(0.5, 5);
    expect(summary.trend[0].runCount).toBe(2);
    expect(summary.regressedCount).toBe(0);
  });
  it('reads no mean when every run is a control', () => {
    const summary = summarizeAllAgentsEvals(
      buildAllAgentsEvalRows({ agentRows: [row('a')], summariesByAgent: { a: doc('a', [run('n', 0, 5, { harbor_agent: 'nop' })]) }, now: NOW }),
    );
    expect(summary.meanScore).toBeNull();
    expect(summary.trend).toHaveLength(0);
  });
});

describe('a control on the fleet pages', () => {
  const tour = doc('a', [run('nop', 0, 1, { harbor_agent: 'nop' }), run('oracle', 1, 1, { harbor_agent: 'oracle', baseline: 'true' })]);
  it('never reads as a regression on Fleet, and has nothing to compare with', () => {
    const fact = evalFactFromHubList(tour);
    expect(fleetEvalRegressed(fact)).toBe(false);
    expect(fact.latest?.delta ?? null).toBeNull();
  });
  it('shows no baseline on Eval trends for a control', () => {
    const r = rowOf([run('nop', 0, 1, { harbor_agent: 'nop' }), run('oracle', 1, 1, { harbor_agent: 'oracle', baseline: 'true' })]);
    expect(r.baselineScore).toBeNull();
    expect(r.regressed).toBe(false);
  });
  it('lets the newest real run stand in for a newer control', () => {
    const runs = [
      run('nop', 0, 1, { harbor_agent: 'nop' }),
      run('real', 0.8, 30, {}, { eval_verdict: { verdict: 'passing', baseline_run_id: 'base', dataset_changed: false, all_crashed: false } }),
      run('base', 0.9, 60, { baseline: 'true' }, { eval_verdict: { verdict: 'passing', baseline_run_id: null, dataset_changed: false, all_crashed: false } }),
    ];
    const fact = evalFactFromHubList(doc('a', runs));
    expect(fact.latest?.id).toBe('real');
    expect(fact.latest?.delta).toBe(-10);
    const r = rowOf(runs);
    expect(r.score).toBeCloseTo(0.8, 5);
    expect(r.baselineScore).toBeCloseTo(0.9, 5);
  });
});

describe('the dataset beside the experiment', () => {
  const tb = { id: 'tb', name: 'terminal-bench' };
  it('keeps the dataset name apart from the experiment the latest run names', () => {
    const r = rowOf([run('now', 0.5, 1, {}, { engine: 'agents-cli', experiment: 'sweep', dataset: tb })]);
    expect(r.targetName).toBe('sweep');
    expect(r.datasetName).toBe('terminal-bench');
  });

  it('names a Harbor run by its dataset, not its job', () => {
    const r = rowOf([run('harbor-nightly-abc', 0.5, 1, {}, { experiment: 'nightly', dataset: tb })]);
    expect(r.targetName).toBe('terminal-bench');
    expect(r.datasetName).toBe('terminal-bench');
  });
});
