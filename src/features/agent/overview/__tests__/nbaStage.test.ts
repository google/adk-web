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

// The next best action's stage (the 'Run an eval' CTA sits on the Evaluate module): the next best action sits on the stage it works in when the agent skipped that stage, and on the
// current stage otherwise.
import { describe, expect, it } from 'vitest';
import type { AgentRow, AgentRowLifecycle } from '../../../../hub/index.ts';
import { nbaStageOf, nbaWorkStageOf, nextBestAction, overviewStages, type OverviewFacts } from '../../../../platform/fleet/agentOverviewModel.ts';
import { lifecycleRingViewOf } from '../ring/lifecycleRingView.ts';
import { ROUTES } from '../../../../routes.ts';

const row = (env: string, over: Partial<AgentRow> = {}): AgentRow => ({
  agent: 'a',
  env,
  target: 'agent_runtime',
  where: 'acme / us-central1',
  state: 'serving',
  state_kind: 'serving',
  you_can: ['view', 'chat', 'eval', 'deploy'],
  stage: env === 'prod' ? 'Prod' : env === 'staging' ? 'Staging' : 'Dev',
  ...over,
});
const facts = (rows: AgentRow[], over: Partial<OverviewFacts> = {}): OverviewFacts => ({ agent: 'a', rows, runs: [], revision: null, revisionEnv: null, ...over });

const skippedProdLc = (next: AgentRowLifecycle['next_action']): AgentRowLifecycle => ({
  stage: 'Operate',
  entered_at: null,
  gates: [
    { stage: 'Build', env: null, passed: true },
    { stage: 'Evaluate', env: 'prod', passed: false, blocker: 'no-eval', evidence: null },
    { stage: 'Ship', env: 'prod', passed: true },
    { stage: 'Operate', env: 'prod', passed: false, blocker: 'no-eval' },
  ],
  blockers: [],
  next_action: next,
  loop: { closes: { done: false, evidence: null }, lap: 0 },
});

describe('nbaStageOf', () => {
  it('puts Run an eval on a skipped Evaluate, not on the current Operate stage', () => {
    const f = facts([row('prod', { lifecycle: skippedProdLc({ label: 'Run an eval', route: 'eval-runs' }) })]);
    expect(overviewStages(f).map((s) => `${s.id}:${s.state}`)).toEqual(['Build:done', 'Evaluate:skipped', 'Ship:done', 'Operate:current']);
    const nba = nextBestAction(f);
    expect(nba.kind).toBe('run-eval');
    expect(nbaStageOf(overviewStages(f), nba)).toBe('Evaluate');
    expect(lifecycleRingViewOf(f).nextAt).toBe('Evaluate');
  });

  it('puts Create an eval dataset there too, when hub lifecycle asks for a dataset', () => {
    const f = facts([row('prod', { lifecycle: skippedProdLc({ label: 'Create an eval dataset', route: 'datasets' }) })]);
    expect(nextBestAction(f).kind).toBe('create-dataset');
    expect(lifecycleRingViewOf(f).nextAt).toBe('Evaluate');
  });

  it('keeps an action on the current stage when the stage it works in is finished or current', () => {
    // Serving in Development with a passing eval: Deploy to Staging stays on the current Operate.
    const promoteLc: AgentRowLifecycle = {
      stage: 'Operate',
      entered_at: null,
      gates: [
        { stage: 'Build', env: null, passed: true },
        { stage: 'Evaluate', env: null, passed: true, evidence: { run_id: 'r' } },
        { stage: 'Ship', env: 'dev', passed: true },
        { stage: 'Operate', env: 'prod', passed: false, blocker: 'not-deployed' },
      ],
      blockers: [],
      next_action: { label: 'Deploy to Staging', route: 'deployments', env: 'staging' },
      loop: { closes: { done: false, evidence: null }, lap: 0 },
    };
    const promote = facts([row('dev', { lifecycle: promoteLc })]);
    const view = lifecycleRingViewOf(promote);
    expect(view.next.kind).toBe('deploy');
    expect(view.current).toBe('Operate');
    expect(view.nextAt).toBe('Operate');

    // A local agent with no eval: Evaluate is current, and the action sits there.
    const localLc: AgentRowLifecycle = {
      stage: 'Evaluate',
      entered_at: null,
      gates: [
        { stage: 'Build', env: null, passed: true },
        { stage: 'Evaluate', env: 'dev', passed: false, blocker: 'no-eval' },
        { stage: 'Ship', env: 'dev', passed: false, blocker: 'not-deployed' },
        { stage: 'Operate', env: 'prod', passed: false, blocker: 'not-deployed' },
      ],
      blockers: [],
      next_action: { label: 'Run an eval', route: 'eval-runs' },
      loop: { closes: { done: false, evidence: null }, lap: 0 },
    };
    const local = facts([{ agent: 'a', target: 'local', where: '~/a', state: 'not deployed', state_kind: 'local', you_can: ['eval', 'deploy'], stage: 'Build', lifecycle: localLc }]);
    expect(lifecycleRingViewOf(local).nextAt).toBe('Evaluate');
  });

  it('names the stage each action works in', () => {
    expect(nbaWorkStageOf({ kind: 'run-eval', route: ROUTES.DEV_TOOLS_ADK_EVAL_RUNS })).toBe('Evaluate');
    expect(nbaWorkStageOf({ kind: 'deploy', route: ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS })).toBe('Ship');
    expect(nbaWorkStageOf({ kind: 'latency', route: ROUTES.DEV_TOOLS_ADK_MONITORING })).toBe('Operate');
    expect(nbaWorkStageOf({ kind: 'view', route: ROUTES.DEV_TOOLS_ADK_EVAL_RUNS })).toBe('Evaluate');
    expect(nbaWorkStageOf({ kind: 'attention', route: ROUTES.DEV_TOOLS_ADK_PLAYGROUND })).toBeNull();
  });
});
