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

// The lifecycle ring's view of ACC's Overview model (`lifecycleRingView.ts`): four ADLC stages in order, one step each
// (a finished stage whole, the rest empty), the model's line for a stage as its row (failing only on the current stage
// whose gate failed or whose hub blocker fired), the model's status words, the figure's name, and the next best action,
// all projected directly from hub `row.lifecycle`.
import { describe, expect, it } from 'vitest';
import type { AgentRow, AgentRowLifecycle } from '../../../../../hub/index.ts';
import {
  agentLifecycleOf,
  nextBestAction,
  overviewStages,
  type OverviewFacts,
  type OverviewStage,
} from '../../../../../platform/fleet/agentOverviewModel.ts';
import { stageDetail } from '../../AgentLifecycle.tsx';
import { RING_STAGE_GLYPH, RING_STAGE_IDS, lifecycleRingViewOf, ringViewOf } from '../lifecycleRingView.ts';
import { ACC_OVERVIEW_STAGE_AHEAD, ACC_OVERVIEW_STAGE_CURRENT, ACC_OVERVIEW_STAGE_DONE, accRingName } from '../../../../../copy.ts';

const local = (agent: string, over: Partial<AgentRow> = {}): AgentRow => ({
  agent,
  target: 'local',
  where: `agents/${agent}`,
  state: 'not deployed',
  state_kind: 'local',
  you_can: ['build', 'eval', 'deploy'],
  stage: 'Build',
  ...over,
});
const env = (agent: string, name: string, over: Partial<AgentRow> = {}): AgentRow => ({
  agent,
  env: name,
  target: 'cloud_run',
  where: 'acme-prod / us-central1',
  state: 'serving',
  state_kind: 'serving',
  you_can: ['view', 'chat', 'eval', 'deploy'],
  stage: 'Dev',
  ref: 'abc1234',
  ...over,
});
const facts = (rows: AgentRow[]): OverviewFacts => ({ agent: rows[0]?.agent ?? 'a', rows, runs: [], revision: null, revisionEnv: null });

describe('lifecycleRingViewOf', () => {
  it('draws the four flywheel stages in order, clockwise from Build, each with its glyph and route', () => {
    const lc: AgentRowLifecycle = {
      stage: 'Evaluate',
      gates: [
        { stage: 'Build', env: null, passed: true },
        { stage: 'Evaluate', env: 'dev', passed: false, blocker: 'no-eval' },
        { stage: 'Ship', env: 'dev', passed: false, blocker: 'not-deployed' },
        { stage: 'Operate', env: 'prod', passed: false, blocker: 'not-deployed' },
      ],
      blockers: [],
      next_action: { label: 'Run an eval', route: 'eval-runs' },
      loop: { closes: { done: false }, lap: 0 },
    };
    const f = facts([local('gear_advisor', { lifecycle: lc })]);
    const view = lifecycleRingViewOf(f);
    expect(RING_STAGE_IDS).toEqual(['Build', 'Evaluate', 'Ship', 'Operate']);
    expect(view.stages.map((s) => s.id)).toEqual(RING_STAGE_IDS);
    expect(view.stages.map((s) => s.glyph)).toEqual(RING_STAGE_IDS.map((id) => RING_STAGE_GLYPH[id]));
    expect(view.stages.map((s) => s.route)).toEqual(overviewStages(f).map((s) => s.route));
    expect(view.agent).toBe('gear_advisor');
    expect(view.improveActive).toBe(false);
    expect(view.next).toEqual(nextBestAction(f));
  });

  it('stays neutral and returns null from agentLifecycleOf when row.lifecycle is absent (loading)', () => {
    const f = facts([local('gear_advisor')]);
    expect(agentLifecycleOf(f)).toBeNull();
    expect(overviewStages(f).map((s) => `${s.id}:${s.state}`)).toEqual([
      'Build:ahead',
      'Evaluate:ahead',
      'Ship:ahead',
      'Operate:ahead',
    ]);
  });

  it('maps done / current / ahead to whole / empty / empty, one step each, with the model’s status words', () => {
    const lc: AgentRowLifecycle = {
      stage: 'Ship',
      gates: [
        { stage: 'Build', env: null, passed: true },
        { stage: 'Evaluate', env: null, passed: true },
        { stage: 'Ship', env: 'staging', passed: true },
        { stage: 'Operate', env: 'prod', passed: false, blocker: 'not-deployed' },
      ],
      blockers: [],
      next_action: { label: 'Deploy to prod', route: 'deployments', env: 'prod' },
      loop: { closes: { done: false }, lap: 0 },
    };
    const f = facts([
      local('billing', { stage: 'Staging', lifecycle: lc }),
      env('billing', 'dev', { stage: 'Staging', lifecycle: lc }),
      env('billing', 'staging', { stage: 'Staging', lifecycle: lc }),
    ]);
    const view = lifecycleRingViewOf(f);
    expect(view.current).toBe('Ship');
    expect(view.stages.map((s) => `${s.id}:${s.state}:${s.share}:${s.done}/${s.total}`)).toEqual([
      'Build:done:1:1/1',
      'Evaluate:done:1:1/1',
      'Ship:current:0:0/1',
      'Operate:open:0:0/1',
    ]);
    expect(view.stages.map((s) => s.status)).toEqual([ACC_OVERVIEW_STAGE_DONE, ACC_OVERVIEW_STAGE_DONE, ACC_OVERVIEW_STAGE_CURRENT, ACC_OVERVIEW_STAGE_AHEAD]);
    expect(view.name).toBe(accRingName('billing', 'Ship', 2, 4));
  });

  it('gives a stage the model’s line as its one row: none once finished, the next step on the current stage, the blocker ahead', () => {
    const lc: AgentRowLifecycle = {
      stage: 'Evaluate',
      gates: [
        { stage: 'Build', env: null, passed: true },
        { stage: 'Evaluate', env: 'dev', passed: false, blocker: 'no-eval' },
        { stage: 'Ship', env: 'dev', passed: false, blocker: 'not-deployed' },
        { stage: 'Operate', env: 'prod', passed: false, blocker: 'not-deployed' },
      ],
      blockers: [],
      next_action: { label: 'Run an eval', route: 'eval-runs' },
      loop: { closes: { done: false }, lap: 0 },
    };
    const f = facts([local('gear_advisor', { lifecycle: lc })]);
    const model = overviewStages(f);
    const view = lifecycleRingViewOf(f);
    view.stages.forEach((s, i) => {
      const detail = stageDetail(model[i]!);
      expect(s.steps.map((st) => st.label)).toEqual(detail ? [detail] : []);
    });
    expect(view.stages[0]!.steps).toEqual([]);
    expect(view.stages[1]!.steps[0]!.state).toBe('missing');
  });

  it('marks only the current stage failing when it has attention; a stage ahead with a blocker reads missing', () => {
    const lc: AgentRowLifecycle = {
      stage: 'Evaluate',
      gates: [
        { stage: 'Build', env: null, passed: true },
        { stage: 'Evaluate', env: 'staging', passed: false, blocker: 'no-eval' },
        { stage: 'Ship', env: 'staging', passed: false, blocker: 'not-deployed' },
        { stage: 'Operate', env: 'prod', passed: false, blocker: 'not-deployed' },
      ],
      blockers: [{ kind: 'eval.below_gate', reason: 'Eval pass rate fell from 91% to 78%' }],
      next_action: { label: 'Pass the eval gate', route: 'eval-runs' },
      loop: { closes: { done: false }, lap: 0 },
    };
    const f = facts([local('a', { stage: 'Dev', lifecycle: lc }), env('a', 'dev', { attention: 'Eval pass rate fell from 91% to 78%', lifecycle: lc })]);
    const view = lifecycleRingViewOf(f);
    expect(view.current).toBe('Evaluate');
    const evaluate = view.stages.find((s) => s.id === 'Evaluate')!;
    expect(evaluate.failing).toBe(true);
    expect(evaluate.steps.map((st) => st.state)).toEqual(['failing']);
    for (const s of view.stages.filter((s) => s.state === 'open')) {
      expect(s.failing).toBe(false);
      expect(s.steps.every((st) => st.state === 'missing')).toBe(true);
    }
  });

  it('reads In production as a done row and marks improveActive when row.lifecycle closes the loop', () => {
    const lc: AgentRowLifecycle = {
      stage: 'Operate',
      gates: [
        { stage: 'Build', env: null, passed: true },
        { stage: 'Evaluate', env: null, passed: true },
        { stage: 'Ship', env: 'prod', passed: true },
        { stage: 'Operate', env: 'prod', passed: true },
      ],
      blockers: [],
      next_action: { label: 'Open monitoring', route: '/agents/p/monitoring' },
      loop: { closes: { done: true, evidence: { source: 'prod_traces' } }, lap: 3 },
    };
    const f = facts([env('p', 'prod', { stage: 'Prod', lifecycle: lc })]);
    const view = lifecycleRingViewOf(f);
    const here = view.stages.find((s) => s.id === view.current)!;
    expect(here.id).toBe('Operate');
    expect(view.improveActive).toBe(true);
    expect(view.lap).toBe(3);
    expect(here.steps.map((st) => st.state)).toEqual(['done']);
    expect(view.next.label).toBe('Open monitoring');
    expect(view.next.route).toBe('/monitoring');
  });

  it('builds the same view from a stage list and an action (`ringViewOf`)', () => {
    const model: OverviewStage[] = RING_STAGE_IDS.map((id, i) => ({ id, state: i < 3 ? 'done' : i === 3 ? 'current' : 'ahead', blocker: null, route: '/x' }));
    const view = ringViewOf('z', model, { kind: 'monitor', route: '/m' });
    expect(view.current).toBe('Operate');
    expect(view.stages.filter((s) => s.share === 1).map((s) => s.id)).toEqual(['Build', 'Evaluate', 'Ship']);
    expect(view.next).toEqual({ kind: 'monitor', route: '/m' });
  });

  it('uses the hub lifecycle.next_action label and route directly on Overview instead of contradicting it', () => {
    const blocked = facts([
      local('pirate', {
        lifecycle: {
          stage: 'Evaluate',
          gates: [
            { stage: 'Build', passed: true },
            { stage: 'Evaluate', passed: true, evidence: { run_id: '5c29', dataset: 'pirate-bench' } },
          ],
          blockers: [{ kind: 'eval.below_gate', reason: 'Eval run b060 is below its thresholds.' }],
          next_action: { label: 'Pass the eval gate', route: 'eval-runs' },
          loop: { closes: { done: false }, lap: 0 },
        },
      }),
    ]);
    const blockedNext = nextBestAction(blocked);
    expect(blockedNext.route).toBe('/eval-runs');
    expect(blockedNext.label).toBe('Pass the eval gate');
    expect(blockedNext.kind).toBe('eval-failed');

    const ready = facts([
      local('pirate', {
        lifecycle: {
          stage: 'Evaluate',
          gates: [
            { stage: 'Build', passed: true },
            { stage: 'Evaluate', passed: true, evidence: { run_id: '18e1', dataset: 'pirate-holdout' } },
          ],
          blockers: [],
          next_action: { label: 'Deploy the agent', route: 'deployments', env: 'dev' },
          loop: { closes: { done: false }, lap: 0 },
        },
      }),
    ]);
    const readyNext = nextBestAction(ready);
    expect(readyNext.route).toBe('/deployments');
    expect(readyNext.label).toBe('Deploy the agent');
    expect(readyNext.kind).toBe('deploy');
  });

  it('reads hub gate envs and custom manifest tiers directly when dev/sandbox deployment is missing', () => {
    const defaultLc: AgentRowLifecycle = {
      stage: 'Evaluate',
      gates: [
        { stage: 'Build', env: null, passed: true },
        { stage: 'Evaluate', env: null, passed: true, evidence: { run_id: 'run-20261127-113737-362d', dataset: 'pirate_core' } },
        { stage: 'Ship', env: 'dev', passed: false, blocker: 'not-deployed' },
        { stage: 'Operate', env: 'prod', passed: false, blocker: 'not-deployed' },
      ],
      blockers: [],
      next_action: { label: 'Deploy the agent', route: 'deployments', env: 'dev' },
      loop: { closes: { done: false }, lap: 0 },
    };
    const rows = [
      local('pirate-agent', { state: 'linked', lifecycle: defaultLc }),
      env('pirate-agent', 'dev', {
        state: 'missing',
        state_kind: 'missing',
        stage: 'Dev',
        you_can: ['view'],
        attention: 'Deployment missing in Cloud Run',
        lifecycle: defaultLc,
      }),
    ];
    const view = lifecycleRingViewOf(facts(rows));
    expect(view.current).toBe('Evaluate');
    expect(view.stages.find((s) => s.id === 'Evaluate')?.steps.map((st) => st.label)).toEqual([
      'Next: Not deployed to Development',
    ]);
    expect(view.stages.find((s) => s.id === 'Ship')?.steps.map((st) => st.label)).toEqual([
      'Blocked: Not deployed to Development',
    ]);
    expect(view.stages.find((s) => s.id === 'Operate')?.steps.map((st) => st.label)).toEqual([
      'Blocked: Not deployed to Production',
    ]);
    expect(view.next).toEqual({
      kind: 'deploy',
      route: '/deployments',
      label: 'Deploy the agent',
      params: { deploy: '1', deployEnv: 'dev' },
      env: 'dev',
      envTier: 'dev',
    });

    // Hub lifecycle gates carry declared manifest env names (`sandbox`, `eu-live`).
    const customLc: AgentRowLifecycle = {
      stage: 'Evaluate',
      gates: [
        { stage: 'Build', env: null, passed: true },
        { stage: 'Evaluate', env: null, passed: true, evidence: { run_id: 'run-1', dataset: 'pirate_core' } },
        { stage: 'Ship', env: 'sandbox', passed: false, blocker: 'not-deployed' },
        { stage: 'Operate', env: 'eu-live', passed: false, blocker: 'not-deployed' },
      ],
      blockers: [],
      next_action: { label: 'Deploy the agent', route: 'deployments', env: 'sandbox' },
      loop: { closes: { done: false }, lap: 0 },
    };
    const customRows = [
      local('pirate-agent', {
        state: 'linked',
        environments: [
          { name: 'eu-live', tier: 'prod' },
          { name: 'sandbox', tier: 'dev' },
        ],
        lifecycle: customLc,
      }),
      env('pirate-agent', 'sandbox', {
        state: 'missing',
        state_kind: 'missing',
        stage: 'Dev',
        tier: 'dev',
        you_can: ['view'],
        attention: 'Deployment missing in Cloud Run',
        lifecycle: customLc,
      }),
    ];
    const customView = lifecycleRingViewOf(facts(customRows));
    expect(customView.stages.find((s) => s.id === 'Evaluate')?.steps.map((st) => st.label)).toEqual([
      'Next: Not deployed to sandbox',
    ]);
    expect(customView.stages.find((s) => s.id === 'Ship')?.steps.map((st) => st.label)).toEqual([
      'Blocked: Not deployed to sandbox',
    ]);
    expect(customView.stages.find((s) => s.id === 'Operate')?.steps.map((st) => st.label)).toEqual([
      'Blocked: Not deployed to eu-live',
    ]);
    expect(customView.next).toEqual({
      kind: 'deploy',
      route: '/deployments',
      label: 'Deploy the agent',
      params: { deploy: '1', deployEnv: 'sandbox' },
      env: 'sandbox',
      envTier: 'dev',
    });
  });

  it('follows hub blockers and ignores missing rows alongside serving deployments', () => {
    const blockedLc: AgentRowLifecycle = {
      stage: 'Evaluate',
      gates: [
        { stage: 'Build', passed: true },
        { stage: 'Evaluate', passed: true },
      ],
      blockers: [{ kind: 'eval.below_gate', reason: 'Eval run b060 is below its thresholds.' }],
      next_action: { label: 'Pass the eval gate', route: 'eval-runs' },
      loop: { closes: { done: false }, lap: 0 },
    };
    const blockedView = lifecycleRingViewOf(
      facts([
        local('bot', { state: 'linked', lifecycle: blockedLc }),
        env('bot', 'dev', { state: 'missing', state_kind: 'missing', stage: 'Dev', attention: 'Deployment missing in Cloud Run', lifecycle: blockedLc }),
      ]),
    );
    expect(blockedView.stages.find((s) => s.id === 'Evaluate')?.steps).toEqual([
      { id: 'Evaluate-attention', label: 'Eval run b060 is below its thresholds.', state: 'failing' },
    ]);
    expect(blockedView.next).toMatchObject({
      kind: 'eval-failed',
      route: '/eval-runs',
      label: 'Pass the eval gate',
    });

    const shipLc: AgentRowLifecycle = {
      stage: 'Ship',
      gates: [
        { stage: 'Build', passed: true },
        { stage: 'Evaluate', passed: true },
        { stage: 'Ship', env: 'dev', passed: true },
        { stage: 'Operate', env: 'prod', passed: false, blocker: 'not-deployed' },
      ],
      blockers: [],
      next_action: { label: 'Deploy to prod', route: 'deployments', env: 'prod' },
      loop: { closes: { done: false }, lap: 0 },
    };
    const shipView = lifecycleRingViewOf(
      facts([
        env('bot', 'dev', { state: 'serving', stage: 'Dev', lifecycle: shipLc }),
        env('bot', 'staging', {
          state: 'missing',
          state_kind: 'missing',
          stage: 'Staging',
          attention: 'Deployment missing in Cloud Run',
          lifecycle: shipLc,
        }),
      ]),
    );
    const shipStage = shipView.stages.find((s) => s.id === 'Ship')!;
    expect(shipStage.state).toBe('current');
    expect(shipStage.failing).toBe(false);
    expect(shipStage.steps).toEqual([
      { id: 'Ship-not-deployed', label: 'Next: Not deployed to Production', state: 'missing' },
    ]);
  });
});
