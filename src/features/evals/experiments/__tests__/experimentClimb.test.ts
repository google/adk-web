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
 * The Runs list's progress chart model: one point per finished run with a headline score and a start, oldest
 * first, the best so far at each point, on the most recently active dataset with at least CLIMB_MIN_RUNS runs, and a
 * candidate (harness and model) that narrows the points to one configuration's climb.
 */
import { describe, expect, it } from 'vitest';
import { CLIMB_MIN_RUNS, climbOf, isClimbPointBelowGate, multiClimbOf, normalizeClimbScore, scoredRunCountOf } from '../experimentClimb.ts';
import { decodeEvalRun, type EvalRun } from '../../../../platform/evals/evalRunModel.ts';
import { buildModel, candidateLabel, runLabelledName, varyingRunLabelsOf } from '../../../../platform/evals/experimentStats.ts';

const run = (
  id: string,
  started: string,
  score: number | null,
  over: {
    harness?: string;
    model?: string;
    dataset?: string;
    finished?: boolean;
    metrics?: { name: string; mean: number; scale?: [number, number]; threshold?: number; unit?: string; direction?: 'higher' | 'lower' }[];
    verdict?: 'PASS' | 'FAIL';
    counts?: Record<string, number>;
  } = {},
): EvalRun =>
  decodeEvalRun({
    run_id: id,
    state: over.finished === false ? 'RUNNING' : 'COMPLETED',
    ...(over.verdict ? { verdict: over.verdict } : {}),
    engine: 'harbor',
    created_at: started,
    agent: { name: over.harness ?? 'agent-a', harness: over.harness ?? 'agent-a', model: over.model ?? 'model-1' },
    dataset: { id: over.dataset ?? 'bench', name: over.dataset ?? 'bench' },
    metrics: over.metrics ?? (score === null ? [] : [{ name: 'reward', mean: score }]),
    counts: over.counts ?? { total: 2, passed: 1, failed: 1, errored: 0, infra_excluded: 0 },
    usage: {},
    labels: { fingerprint: id },
  })!;

const climb = (runs: EvalRun[], candidate: string | null = null, headline: string | null = null) => {
  const model = buildModel(runs);
  return climbOf(model.datasets, model.stats, headline, candidate);
};

describe('climbOf', () => {
  it('plots finished runs with a score and a start, oldest first, with the best so far', () => {
    const c = climb([
      run('r3', '2026-10-03T00:00:00Z', 0.4),
      run('r1', '2026-10-01T00:00:00Z', 0.5),
      run('r2', '2026-10-02T00:00:00Z', 0.3),
      run('r4', '2026-10-04T00:00:00Z', 0.7),
      run('running', '2026-10-05T00:00:00Z', 0.9, { finished: false }),
      run('unscored', '2026-10-06T00:00:00Z', null),
      run('undated', '', 0.95),
    ])!;
    expect(c.points.map((p) => p.exp.runId)).toEqual(['r1', 'r2', 'r3', 'r4']);
    expect(c.points.map((p) => p.best)).toEqual([0.5, 0.5, 0.5, 0.7]);
    expect(c.points.map((p) => p.record)).toEqual([true, false, false, true]);
    expect(c.points[0].at).toBe(Date.parse('2026-10-01T00:00:00Z'));
    expect(c.headline).toBe('reward');
  });

  it(`needs ${CLIMB_MIN_RUNS} runs to plot`, () => {
    expect(climb([run('r1', '2026-10-01T00:00:00Z', 0.5)])).toBeNull();
    const two = climb([run('r1', '2026-10-01T00:00:00Z', 0.5), run('r2', '2026-10-02T00:00:00Z', 0.6)])!;
    expect(two.points.map((p) => p.exp.runId)).toEqual(['r1', 'r2']);
    expect(two.points.map((p) => p.best)).toEqual([0.5, 0.6]);
  });

  it('draws the most recently active dataset that reaches CLIMB_MIN_RUNS', () => {
    const c = climb([
      run('old1', '2026-10-01T00:00:00Z', 0.5, { dataset: 'older-big' }),
      run('old2', '2026-10-02T00:00:00Z', 0.6, { dataset: 'older-big' }),
      run('old3', '2026-10-03T00:00:00Z', 0.7, { dataset: 'older-big' }),
      run('old4', '2026-10-04T00:00:00Z', 0.8, { dataset: 'older-big' }),
      run('new1', '2026-10-05T00:00:00Z', 0.5, { dataset: 'newer-hard' }),
      run('new2', '2026-10-06T00:00:00Z', 0.6, { dataset: 'newer-hard' }),
      run('tiny1', '2026-10-10T00:00:00Z', 0.9, { dataset: 'too-small' }),
    ])!;
    expect(c.dataset).toBe('newer-hard');
    expect(c.points).toHaveLength(2);
  });

  it('breaks a tie in latest start by run count, then by name', () => {
    const three = (dataset: string, lastDay: string) => [
      run(`${dataset}1`, '2026-10-01T00:00:00Z', 0.5, { dataset }),
      run(`${dataset}2`, '2026-10-02T00:00:00Z', 0.5, { dataset }),
      run(`${dataset}3`, lastDay, 0.5, { dataset }),
    ];
    const four = (dataset: string, lastDay: string) => [
      ...three(dataset, '2026-10-03T00:00:00Z'),
      run(`${dataset}4`, lastDay, 0.6, { dataset }),
    ];
    expect(climb([...three('alpha', '2026-10-09T00:00:00Z'), ...four('beta', '2026-10-09T00:00:00Z')])!.dataset).toBe('beta');
    expect(climb([...three('beta', '2026-10-03T00:00:00Z'), ...three('alpha', '2026-10-03T00:00:00Z')])!.dataset).toBe('alpha');
  });

  it('counts a run that only ties the best as no record', () => {
    const c = climb([run('r1', '2026-10-01T00:00:00Z', 0.5), run('r2', '2026-10-02T00:00:00Z', 0.5), run('r3', '2026-10-03T00:00:00Z', 0.7)])!;
    expect(c.points.map((p) => p.record)).toEqual([true, false, true]);
    expect(c.points.map((p) => p.best)).toEqual([0.5, 0.5, 0.7]);
  });

  it('plots runs that started at the same time, in run id order', () => {
    const c = climb([run('r10', '2026-10-01T00:00:00Z', 0.9), run('r2', '2026-10-01T00:00:00Z', 0.4), run('r1', '2026-10-01T00:00:00Z', 0.6)])!;
    expect(c.points.map((p) => p.exp.runId)).toEqual(['r1', 'r2', 'r10']);
    expect(c.points.map((p) => p.best)).toEqual([0.6, 0.6, 0.9]);
  });

  it('keeps a score above 1 as it is', () => {
    const c = climb([run('r1', '2026-10-01T00:00:00Z', 2), run('r2', '2026-10-02T00:00:00Z', 5), run('r3', '2026-10-03T00:00:00Z', 3)])!;
    expect(c.points.map((p) => p.best)).toEqual([2, 5, 5]);
  });

  it('offers each harness and model as a candidate, most runs first, and narrows to the one picked', () => {
    const runs = [
      run('a1', '2026-10-01T00:00:00Z', 0.2),
      run('b1', '2026-10-02T00:00:00Z', 0.9, { harness: 'agent-b', model: '' }),
      run('a2', '2026-10-03T00:00:00Z', 0.4),
      run('a3', '2026-10-04T00:00:00Z', 0.3),
    ];
    const all = climb(runs)!;
    expect(all.candidates).toEqual([
      { value: 'agent-a / model-1', label: 'agent-a / model-1', count: 3 },
      { value: 'agent-b', label: 'agent-b', count: 1 },
    ]);
    expect(all.candidate).toBeNull();
    expect(all.points.map((p) => p.best)).toEqual([0.2, 0.9, 0.9, 0.9]);

    const one = climb(runs, 'agent-a / model-1')!;
    expect(one.candidate).toBe('agent-a / model-1');
    expect(one.points.map((p) => p.exp.runId)).toEqual(['a1', 'a2', 'a3']);
    expect(one.points.map((p) => p.best)).toEqual([0.2, 0.4, 0.4]);
  });

  it('keeps the chart when the candidate picked has fewer runs, and ignores a candidate it does not know', () => {
    const runs = [
      run('a1', '2026-10-01T00:00:00Z', 0.2),
      run('a2', '2026-10-02T00:00:00Z', 0.4),
      run('b1', '2026-10-03T00:00:00Z', 0.9, { harness: 'agent-b' }),
    ];
    expect(climb(runs, 'agent-b / model-1')!.points).toHaveLength(1);
    const unknown = climb(runs, 'gone')!;
    expect(unknown.candidate).toBeNull();
    expect(unknown.points).toHaveLength(3);
  });

  it('scores on the headline the page picked', () => {
    const scored = (id: string, day: string, reward: number, resolved: number) =>
      run(id, day, reward, { metrics: [{ name: 'reward', mean: reward }, { name: 'resolved', mean: resolved }] });
    const c = climb(
      [scored('r1', '2026-10-01T00:00:00Z', 0.1, 0.9), scored('r2', '2026-10-02T00:00:00Z', 0.2, 0.8), scored('r3', '2026-10-03T00:00:00Z', 0.3, 0.7)],
      null,
      'resolved',
    )!;
    expect(c.headline).toBe('resolved');
    expect(c.points.map((p) => p.best)).toEqual([0.9, 0.9, 0.9]);
  });

  it('names a candidate by its harness, and its model when it has one', () => {
    expect(candidateLabel({ fingerprint: 'f', harness: 'h', model: 'm' })).toBe('h / m');
    expect(candidateLabel({ fingerprint: 'f', harness: 'h', model: '' })).toBe('h');
  });

  it('never credits a FAIL or agent-errored run as Best / record on the climb (r10 #3)', () => {
    const withStatus = (id: string, day: string, score: number, verdict: 'PASS' | 'FAIL', errored = 0) =>
      run(id, day, score, {
        verdict,
        counts: { total: 12, passed: 12 - errored, failed: 0, errored, agent_errors: errored, infra_excluded: 0 },
      });
    const c = climb([
      withStatus('fail-first', '2026-10-01T00:00:00Z', 0.4, 'FAIL'),
      withStatus('pass-clean', '2026-10-02T00:00:00Z', 0.9, 'PASS'),
      withStatus('half-crash', '2026-10-03T00:00:00Z', 1.0, 'FAIL', 6),
    ])!;
    expect(c.points.map((p) => p.exp.runId)).toEqual(['fail-first', 'pass-clean', 'half-crash']);
    expect(c.points.map((p) => p.best)).toEqual([null, 0.9, 0.9]);
    expect(c.points.map((p) => p.record)).toEqual([false, true, false]);
  });

  it('groups normalized [0, 1] metrics in multiClimbOf and prioritizes preferred metrics', () => {
    const scored = (id: string, day: string, a: number, b: number, lat: number) =>
      run(id, day, a, {
        metrics: [
          { name: 'task_success', mean: a },
          { name: 'tool_accuracy', mean: b },
          { name: 'latency_s', mean: lat },
        ],
      });
    const m = buildModel([
      scored('r1', '2026-10-01T00:00:00Z', 0.6, 0.7, 5.2),
      scored('r2', '2026-10-02T00:00:00Z', 0.85, 0.9, 4.1),
      scored('r3', '2026-10-03T00:00:00Z', 0.92, 0.95, 3.8),
    ]);
    const climb = multiClimbOf(m.datasets, m.stats, [{ name: 'latency_s', unit: 's', direction: 'lower' }], null, ['tool_accuracy'])!;
    expect(climb.series.map((s) => s.metric)).toEqual(['tool_accuracy', 'task_success']);
    expect(climb.domain).toEqual([0, 1]);
    expect(climb.runs.map((r) => r.runId)).toEqual(['r1', 'r2', 'r3']);
  });

  it('plots two runs in multiClimbOf and counts finished scored runs with scoredRunCountOf', () => {
    const m = buildModel([
      run('r1', '2026-10-01T00:00:00Z', 0.6, { dataset: 'two' }),
      run('r2', '2026-10-02T00:00:00Z', 0.85, { dataset: 'two' }),
      run('running', '2026-10-03T00:00:00Z', 0.9, { dataset: 'two', finished: false }),
      run('unscored', '2026-10-04T00:00:00Z', null, { dataset: 'two' }),
    ]);
    expect(scoredRunCountOf(m.datasets[0], m.stats)).toBe(2);
    expect(scoredRunCountOf(null, m.stats)).toBe(0);
    const mc = multiClimbOf(m.datasets, m.stats)!;
    expect(mc.runs.map((r) => r.runId)).toEqual(['r1', 'r2']);
  });

  it('normalizes mixed bounded scales, prioritizes failing gates, and keeps lower-is-better or out-of-range metrics single-only', () => {
    const r1 = run('r1', '2026-10-01T00:00:00Z', 0.5, {
      metrics: [
        { name: 'tool_trajectory', mean: 1.0, scale: [0, 1], threshold: 0.75, direction: 'higher' },
        { name: 'custom_quality', mean: 1.0, scale: [1, 5], threshold: 4.0, direction: 'higher' },
        { name: 'hallucinations_v1', mean: 0.9, scale: [0, 1], threshold: 0.85, direction: 'higher' },
        { name: 'error_rate', mean: 0.4, scale: [0, 1], threshold: 0.2, direction: 'lower' },
        { name: 'token_usage', mean: 1200, unit: 'tokens', direction: 'lower' },
        { name: 'clipped_score', mean: 1.4, scale: [0, 1], direction: 'higher' },
      ],
    });
    const r2 = run('r2', '2026-10-02T00:00:00Z', 0.8, {
      metrics: [
        { name: 'tool_trajectory', mean: 1.0, scale: [0, 1], threshold: 0.75, direction: 'higher' },
        { name: 'custom_quality', mean: 4.5, scale: [1, 5], threshold: 4.0, direction: 'higher' },
        { name: 'hallucinations_v1', mean: 0.78, scale: [0, 1], threshold: 0.85, direction: 'higher' },
        { name: 'error_rate', mean: 0.1, scale: [0, 1], threshold: 0.2, direction: 'lower' },
        { name: 'token_usage', mean: 1400, unit: 'tokens', direction: 'lower' },
        { name: 'clipped_score', mean: 0.9, scale: [0, 1], direction: 'higher' },
      ],
    });
    const m = buildModel([r1, r2]);
    const climb = multiClimbOf(m.datasets, m.stats)!;
    // Failing latest gates lead bounded series; lower-is-better, unit-bearing, and out-of-range stay in allSeries only.
    expect(climb.series.map((s) => s.metric)).toEqual(['hallucinations_v1', 'tool_trajectory', 'custom_quality']);
    expect(climb.normalized).toBe(true);
    expect(climb.allSeries.map((s) => s.metric)).toEqual([
      'hallucinations_v1',
      'tool_trajectory',
      'custom_quality',
      'error_rate',
      'token_usage',
      'clipped_score',
    ]);
    const customSeries = climb.series.find((s) => s.metric === 'custom_quality')!;
    expect(normalizeClimbScore(customSeries, 3.0)).toBeCloseTo(0.5);
    expect(isClimbPointBelowGate(customSeries, 3.0)).toBe(true);
    expect(isClimbPointBelowGate(customSeries, 4.0)).toBe(false);

    // Explicit ?headline= on an efficiency metric opens focused single-series view.
    const focused = multiClimbOf(m.datasets, m.stats, undefined, null, [], 'token_usage')!;
    expect(focused.initialFocusedMetric).toBe('token_usage');
  });

  it('extracts varying short run labels for colliding runs whose display_name echoes dataset id', () => {
    const base = {
      state: 'COMPLETED',
      engine: 'agents-cli',
      display_name: 'hillclimb-suite',
      agent: { name: 'issue_triage_workflow', framework: 'google-adk', model: 'gemini-3.8-flash' },
      dataset: { id: 'hillclimb-suite', name: 'hillclimb-suite' },
      metrics: [{ name: 'reward', mean: 0.8 }],
      counts: { total: 2, passed: 2, failed: 0, errored: 0, infra_excluded: 0 },
      usage: {},
    };
    const r7 = decodeEvalRun({ ...base, run_id: 'run-20261216-01', created_at: '2026-10-01T00:00:00Z', labels: { stage: 'v7', fingerprint: '8bf89d87ed62' } })!;
    const r8 = decodeEvalRun({ ...base, run_id: 'run-20261216-02', created_at: '2026-10-02T00:00:00Z', labels: { stage: 'v8', fingerprint: '8bf89d87ed62' } })!;
    const unique = decodeEvalRun({ ...base, run_id: 'run-u', display_name: 'unique-candidate', created_at: '2026-10-03T00:00:00Z', labels: { stage: 'v9', fingerprint: '8bf89d87ed62' } })!;
    const m = buildModel([r7, r8, unique]);
    const list = m.datasets[0].runs;
    const labels = varyingRunLabelsOf(list);
    expect(labels.get('run-20261216-01')).toBe('v7');
    expect(labels.get('run-20261216-02')).toBe('v8');
    expect(labels.has('run-u')).toBe(false);
    expect(runLabelledName(list.find((r) => r.runId === 'run-20261216-02')!, labels.get('run-20261216-02'))).toBe('v8, run-20261216-02');
    expect(runLabelledName(list.find((r) => r.runId === 'run-u')!, labels.get('run-u'))).toBe('unique-candidate');
  });
});
