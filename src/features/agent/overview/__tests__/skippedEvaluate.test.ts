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

// A skipped Evaluate (agents that skipped the evaluation stage but have been deployed): the one lifecycle owner marks Evaluate skipped, not finished, for an agent deployed with no eval run, and
// every surface that reads it (the ring, the agents table's dashes and card, the Fleet map line) says so.
import { describe, expect, it } from 'vitest';
import type { AgentRow, AgentRowLifecycle, LifecycleStage } from '../../../../hub/index.ts';
import { lifecycleMiniName, lifecycleTracksOf } from '../lifecycle/lifecycleMini.ts';
import { stageDetail } from '../AgentLifecycle.tsx';
import { agentLifecycleOf, evalSkipped, overviewStages, type OverviewFacts } from '../../../../platform/fleet/agentOverviewModel.ts';
import { decodeEvalRun, type EvalRun } from '../../../../platform/evals/evalRunModel.ts';
import { ringViewOf } from '../ring/lifecycleRingView.ts';
import { ringStagePaint } from '../ring/ringPaint.ts';
import { accMapLifecycle } from '../../../../copy.ts';

const lc = (
  stage: LifecycleStage,
  opts: { evalPassed?: boolean; evalEnv?: string; evalEvidence?: Record<string, unknown> | null } = {},
): AgentRowLifecycle => ({
  stage,
  entered_at: null,
  gates: [
    { stage: 'Build', env: null, passed: true },
    {
      stage: 'Evaluate',
      env: opts.evalPassed ? null : (opts.evalEnv ?? 'dev'),
      passed: Boolean(opts.evalPassed),
      ...(opts.evalPassed ? {} : { blocker: 'no-eval' as const }),
      evidence: opts.evalEvidence ?? null,
    },
    { stage: 'Ship', env: opts.evalEnv ?? 'dev', passed: stage === 'Ship' || stage === 'Operate' },
    { stage: 'Operate', env: 'prod', passed: stage === 'Operate' },
  ],
  blockers: [],
  next_action: { label: 'Run an eval', route: 'eval-runs' },
  loop: { closes: { done: false, evidence: null }, lap: 0 },
});

const row = (env: string, over: Partial<AgentRow> = {}): AgentRow => ({
  agent: 'a',
  env,
  target: 'cloud_run',
  where: 'acme / us-central1',
  state: 'serving',
  state_kind: 'serving',
  you_can: ['view', 'chat', 'eval', 'deploy'],
  stage: env === 'prod' ? 'Prod' : env === 'staging' ? 'Staging' : 'Dev',
  ...over,
});
const local = (over: Partial<AgentRow> = {}): AgentRow => ({
  agent: 'a',
  target: 'local',
  where: '~/code/a',
  state: 'not deployed',
  state_kind: 'local',
  you_can: ['build', 'eval', 'deploy'],
  stage: 'Build',
  ...over,
});
const run = (over: Record<string, unknown> = {}): EvalRun =>
  decodeEvalRun({
    run_id: 'r1',
    state: 'COMPLETED',
    engine: 'agents-cli',
    counts: { total: 20, passed: 12, failed: 8, errored: 0, infra_excluded: 0 },
    finished_at: '2026-11-10T00:00:00Z',
    ...over,
  })!;
const facts = (rows: AgentRow[], over: Partial<OverviewFacts> = {}): OverviewFacts => ({ agent: 'a', rows, runs: [], revision: null, revisionEnv: null, ...over });
const states = (f: OverviewFacts) => overviewStages(f).map((s) => `${s.id}:${s.state}`);

describe('Evaluate skipped', () => {
  it('marks Evaluate skipped for an agent deployed with no eval run, and names the furthest environment', () => {
    const lifecycle = lc('Operate', { evalPassed: false, evalEnv: 'staging' });
    const f = facts([row('dev', { lifecycle }), row('staging', { lifecycle }), local({ state: 'linked', lifecycle })]);
    expect(evalSkipped(f)).toBe(true);
    expect(states(f)).toEqual(['Build:done', 'Evaluate:skipped', 'Ship:done', 'Operate:current']);
    const evaluate = overviewStages(f).find((s) => s.id === 'Evaluate')!;
    expect(evaluate.blocker).toEqual({ kind: 'no-eval', env: 'staging' });
    expect(stageDetail(evaluate)).toBe('Deployed to Staging with no eval run');
  });

  it('counts a skipped stage as not finished, and lists it', () => {
    const lifecycle = agentLifecycleOf(facts([row('prod', { lifecycle: lc('Operate', { evalPassed: false, evalEnv: 'prod' }) })]))!;
    expect(lifecycle.current).toBe('Operate');
    expect(lifecycle.finished).toBe(2);
    expect(lifecycle.skipped).toEqual(['Evaluate']);
  });

  it('keeps Evaluate finished once any eval ran, even a failing one, and current for a local agent with none', () => {
    const withRunLc = lc('Operate', { evalPassed: false, evalEnv: 'staging', evalEvidence: { run_id: 'r1' } });
    expect(states(facts([row('staging', { lifecycle: withRunLc })], { runs: [run()] }))).toContain('Evaluate:done');
    const localLc = lc('Evaluate', { evalPassed: false, evalEnv: 'dev' });
    expect(states(facts([local({ lifecycle: localLc })]))).toEqual(['Build:done', 'Evaluate:current', 'Ship:ahead', 'Operate:ahead']);
    expect(evalSkipped(facts([local({ lifecycle: localLc })]))).toBe(false);
  });

  it('marks a failing first deploy with no eval run skipped too: the deploy was attempted', () => {
    const failedLc = lc('Ship', { evalPassed: false, evalEnv: 'staging' });
    expect(states(facts([row('staging', { state: 'failed', state_kind: 'failed', lifecycle: failedLc })]))).toEqual(['Build:done', 'Evaluate:skipped', 'Ship:current', 'Operate:ahead']);
  });

  it('draws the skip on every surface: an empty dash, a hollow ring segment, and the words', () => {
    const skippedLc = lc('Operate', { evalPassed: false, evalEnv: 'staging' });
    const f = facts([row('dev', { lifecycle: skippedLc }), row('staging', { lifecycle: skippedLc })]);
    const lifecycle = agentLifecycleOf(f)!;
    const tracks = lifecycleTracksOf(lifecycle);
    expect(tracks.map((t) => `${t.stage}:${t.state}:${t.status}`)).toEqual([
      'Build:done:Finished',
      'Evaluate:skipped:Skipped',
      'Ship:done:Finished',
      'Operate:current:Current stage',
    ]);
    expect(lifecycleMiniName(lifecycle)).toBe('Lifecycle: in the Operate stage, 2 of 4 finished, Evaluate skipped');
    const ring = ringViewOf('a', lifecycle.stages, { kind: 'view', route: '/' });
    const evaluate = ring.stages.find((s) => s.id === 'Evaluate')!;
    expect(evaluate.state).toBe('skipped');
    expect(evaluate.status).toBe('Skipped');
    expect(evaluate.lead).toBe('Skipped.');
    expect(evaluate.steps.map((s) => `${s.label}:${s.state}`)).toEqual(['Deployed to Staging with no eval run:missing']);
    expect(ringStagePaint(evaluate, ring.current)).toBe('hollow');
    expect(ring.name).toBe("a's development lifecycle: in the Operate stage, 2 of 4 finished, Evaluate skipped");
    expect(accMapLifecycle(lifecycle.current, lifecycle.finished, lifecycle.stages.length, lifecycle.skipped)).toBe(
      'Operate: 2 of 4 finished, Evaluate skipped',
    );
  });
});
