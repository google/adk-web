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

// One eval verdict per agent, from eval facts only, said the same on every page.
// - `evalVerdictOf`: Regressed (below its baseline), Failing (a failed gate, or the latest real run under its bar), Passing.
// - The enterprise sample: Home's eval facts (`withVerdictFact`, the Failing set), Evaluations (`buildAllAgentsEvalRows`)
//   and Datasets (the rendered table) give every agent the same verdict; a deploy failure never sets one.
// - No eval status word is "Needs attention" or "Below gate".
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import type { AgentRow, EvalRunListDoc, HubClient } from '../../../../hub/index.ts';
import { createFakeFleetHubClient } from '../../../../hub/testing/createFakeHubClient.ts';
import * as evalCopy from '../../../../copy/eval.ts';
import { ROUTES } from '../../../../routes.ts';
import { resetAccModeForTests } from '../../../../platform/shared/mode.ts';
import { isOwnedBy } from '../../../../platform/core/__tests__/fixtures/ownedBy.ts';
import { groupRowsByAgent } from '../../../../platform/fleet/allAgentsModel.ts';
import { withVerdictFact } from '../../../fleet/tables/useAgentEvalFacts.ts';
import { evalFactFromHubList } from '../../../../platform/fleet/useFleetEvals.tsx';
import { evalSummaryOf, nextBestAction, overviewFactsOf } from '../../../../platform/fleet/agentOverviewModel.ts';
import { fleetEvalRegressed, fleetLifecycle, fleetReady, type FleetAgent } from '../../../../platform/fleet/fleetModel.ts';
import { fleetMapOrder } from '../../../../platform/fleet/fleetMapModel.ts';
import { agentActivityOf } from '../../../../platform/fleet/agentAvatarModel.ts';
import { agentKpiCatalog } from '../../../../platform/metrics/overviewMetrics.ts';
import { DatasetsView } from '../../datasets/DatasetsView.tsx';
import { buildAllAgentsEvalRows } from '../../../../platform/fleet/allAgentsRunsModel.ts';
import { evalVerdictOf, evalVerdictReason } from '../../../../platform/evals/evalVerdict.ts';


import { PlatformQueryProvider } from '../../../../platform/query/index.ts';

let testHubClient: HubClient | undefined;
const NOW = Date.now();
const H = 3_600_000;
const iso = (ago: number) => new Date(NOW - ago).toISOString();
const run = (id: string, ago: number, passed: number, total: number, more: Record<string, unknown> = {}) => {
  const verdict = 'verdict' in more ? more.verdict : passed === total ? 'PASS' : 'FAIL';
  const defaultEvalVerdict =
    verdict === 'PASS'
      ? { verdict: 'passing', baseline_run_id: null, dataset_changed: false, all_crashed: false }
      : verdict === 'FAIL'
        ? { verdict: 'below_gate', baseline_run_id: null, dataset_changed: false, all_crashed: false }
        : undefined;
  return {
    run_id: id,
    engine: 'agents-cli',
    state: 'COMPLETED',
    verdict,
    ...(defaultEvalVerdict ? { eval_verdict: defaultEvalVerdict } : {}),
    created_at: iso(ago),
    dataset: { id: 'golden', name: 'golden' },
    counts: { total, passed, failed: total - passed },
    ...more,
  };
};
const doc = (runs: unknown[]): EvalRunListDoc =>
  ({ schema: 'eval-runs-list/v1', agent: 'a', runs, notes: [] }) as unknown as EvalRunListDoc;
const thresholds = (mean: number) => ({ metrics: [{ name: 'final_response_match', threshold: 0.8, mean }] });

describe('evalVerdictOf: the one eval verdict', () => {
  it('is null with no run, Passing over the bar, Failing under it', () => {
    expect(evalVerdictOf(doc([]))).toBeNull();
    expect(evalVerdictOf(doc([run('r1', H, 10, 10, thresholds(0.9))]))?.verdict).toBe('passing');
    // Failed case fails the run even when metric mean clears its threshold (matches CLI eval run & run_passed).
    expect(evalVerdictOf(doc([run('r1', H, 9, 10, thresholds(0.9))]))?.verdict).toBe('failing');
    expect(evalVerdictOf(doc([run('r1', H, 6, 10, thresholds(0.6))]))?.verdict).toBe('failing');
    // No threshold: every case must pass.
    expect(evalVerdictOf(doc([run('r1', H, 9, 10)]))?.verdict).toBe('failing');
  });

  it('reads wire eval_verdict regressed and its baseline_run_id', () => {
    const runs = [
      run('r2', H, 6, 10, {
        ...thresholds(0.6),
        eval_verdict: { verdict: 'regressed', baseline_run_id: 'r1', dataset_changed: false, all_crashed: false },
      }),
      run('r1', 2 * H, 10, 10, { ...thresholds(0.9) }),
    ];
    const fact = evalVerdictOf(doc(runs));
    expect(fact?.verdict).toBe('regressed');
    expect(fact?.baseline?.runId).toBe('r1');
  });

  it('leaves a control run out: the newest real run decides', () => {
    const runs = [run('c1', H, 0, 10, { labels: { control: 'true' } }), run('r1', 2 * H, 10, 10, thresholds(0.9))];
    expect(evalVerdictOf(doc(runs))?.latest?.runId).toBe('r1');
    expect(evalVerdictOf(doc(runs))?.verdict).toBe('passing');
  });

  it('treats a latest FAILED all-crashed run as Failing and ignores stopped FAILED runs', () => {
    const earlierPass = run('run-9268', 2 * H, 2, 2, { verdict: 'PASS', metrics: [{ name: 'pirate_voice', threshold: 0.9, mean: 1.0 }] });
    const crashedFail = {
      ...run('run-e2b3', H, 0, 2, {
        state: 'FAILED',
        verdict: 'FAIL',
        eval_verdict: { verdict: 'below_gate', baseline_run_id: null, dataset_changed: false, all_crashed: true },
        metrics: [{ name: 'pirate_voice', threshold: 0.9, mean: null }],
        counts: { total: 2, passed: 0, failed: 0, errored: 2, agent_errors: 2, cases_total: 2, cases_passed: 0, cases_failed: 2 },
      }),
    };
    const fact = evalVerdictOf(doc([crashedFail, earlierPass]));
    expect(fact?.latest?.runId).toBe('run-e2b3');
    expect(fact?.verdict).toBe('failing');
    expect(evalVerdictReason(fact)).toBe('Agent errored on all 2 trials');

    const crashed12 = {
      ...crashedFail,
      run_id: 'run-1b58',
      counts: { total: 12, passed: 0, failed: 0, errored: 12, agent_errors: 12, graded: 0, cases_total: 12, cases_passed: 0, cases_failed: 12 },
    };
    expect(evalVerdictReason(evalVerdictOf(doc([crashed12])))).toBe('Agent errored on all 12 trials');

    const stopped = { ...crashedFail, run_id: 'run-stopped', state: 'STOPPED' };
    const stoppedFact = evalVerdictOf(doc([stopped, earlierPass]));
    expect(stoppedFact?.latest?.runId).toBe('run-9268');
    expect(stoppedFact?.verdict).toBe('passing');

    // Legacy wire records (state=FAILED + labels.stopped='true') normalize at ingress to STOPPED.
    const legacyStopped = { ...crashedFail, run_id: 'run-legacy-stopped', labels: { stopped: 'true' } };
    const legacyFact = evalVerdictOf(doc([legacyStopped, earlierPass]));
    expect(legacyFact?.latest?.runId).toBe('run-9268');
    expect(legacyFact?.verdict).toBe('passing');

    // A COMPLETED run with a stray stopped label stays COMPLETED (only FAILED + stopped normalizes).
    const completedLabeled = { ...crashedFail, run_id: 'run-comp-labeled', state: 'COMPLETED', verdict: 'FAIL', labels: { stopped: 'true' } };
    const completedLabeledFact = evalVerdictOf(doc([completedLabeled, earlierPass]));
    expect(completedLabeledFact?.latest?.runId).toBe('run-comp-labeled');
    expect(completedLabeledFact?.verdict).toBe('failing');
  });

  it('reports all-crash run with wire all_crashed=true as failing with null score and agent-error reason', () => {
    const baseline = run('run-base', 2 * H, 10, 10, { verdict: 'PASS', labels: { baseline: 'true' } });
    const allCrashNoMetrics = {
      ...run('run-crash-no-metric', H, 0, 10, {
        state: 'FAILED',
        verdict: 'FAIL',
        eval_verdict: { verdict: 'below_gate', baseline_run_id: null, dataset_changed: false, all_crashed: true },
        counts: { total: 10, passed: 0, failed: 0, errored: 10, agent_errors: 10, graded: 0, cases_total: 10, cases_passed: 0, cases_failed: 10 },
      }),
    };
    const fact = evalVerdictOf(doc([allCrashNoMetrics, baseline]));
    expect(fact?.latest?.evalVerdict?.allCrashed).toBe(true);
    expect(fact?.verdict).toBe('failing');
    expect(evalVerdictReason(fact)).toBe('Agent errored on all 10 trials');

    const [row] = buildAllAgentsEvalRows({
      agentRows: [{ agent: 'a', env: 'dev', target: 'local', where: 'local', state: 'running', you_can: [], stage: 'Dev' }],
      summariesByAgent: { a: doc([allCrashNoMetrics, baseline]) },
      now: NOW,
    });
    expect(row.status).toBe('failing');
    expect(row.regressed).toBe(false);
    expect(row.score).toBeNull();
    expect(row.reason).toBe('Agent errored on all 10 trials');
  });

  it('follows wire eval_verdict for any runner and shows finished (no verdict) when eval_verdict is absent', () => {
    const harborFail = {
      run_id: 'harbor-thr-fail',
      engine: 'harbor',
      runnable_locally: false,
      scoring_mode: 'graded',
      state: 'COMPLETED',
      verdict: 'FAIL',
      eval_verdict: { verdict: 'below_gate', baseline_run_id: null, dataset_changed: false, all_crashed: false },
      created_at: iso(H),
      dataset: { id: 'tb-bench', name: 'tb-bench' },
      metrics: [{ name: 'reward', threshold: 0.7, mean: 0.76 }],
      counts: { total: 25, passed: 19, failed: 4, errored: 2 },
    };
    const failFact = evalVerdictOf(doc([harborFail]));
    expect(failFact?.verdict).toBe('failing');
    expect(failFact?.missesBar).toBe(true);

    const harborUnjudged = {
      ...harborFail,
      run_id: 'harbor-unjudged',
      verdict: undefined,
      eval_verdict: undefined,
      metrics: [{ name: 'reward', threshold: null, mean: 0.76 }],
    };
    const unjudgedFact = evalVerdictOf(doc([harborUnjudged]));
    expect(unjudgedFact?.verdict).toBe('finished');
    expect(unjudgedFact?.missesBar).toBe(false);

    // No criteria + judge errors -> no wire eval_verdict ('finished').
    const unjudgedJudgeErr = {
      ...harborUnjudged,
      run_id: 'harbor-unjudged-jerr',
      counts: { total: 4, passed: 0, failed: 0, errored: 1, judge_errors: 1, scored: 3 },
    };
    expect(evalVerdictOf(doc([unjudgedJudgeErr]))?.verdict).toBe('finished');

    // All trials crashed with wire eval_verdict all_crashed=true -> failing everywhere.
    const unjudgedAllCrash = {
      run_id: 'run-unjudged-all-crash',
      engine: 'agents-cli',
      state: 'FAILED',
      eval_verdict: { verdict: 'below_gate', baseline_run_id: null, dataset_changed: false, all_crashed: true },
      created_at: iso(H),
      dataset: { id: 'tb-bench', name: 'tb-bench' },
      metrics: [{ name: 'custom_quality', threshold: null, mean: null }],
      counts: { total: 4, passed: 0, failed: 0, errored: 4, agent_errors: 4, graded: 0, infra_excluded: 0 },
    };
    const crashOnlyFact = evalVerdictOf(doc([unjudgedAllCrash]));
    expect(crashOnlyFact?.verdict).toBe('failing');
    expect(crashOnlyFact?.missesBar).toBe(true);
    expect(crashOnlyFact?.latest?.evalVerdict?.allCrashed).toBe(true);
    expect(evalVerdictReason(crashOnlyFact)).toBe('Agent errored on all 4 trials');

    // Latest all-crashed run after an older passing run -> failing, never falling back to passing.
    const olderPass = {
      run_id: 'run-older-pass',
      engine: 'agents-cli',
      state: 'COMPLETED',
      verdict: 'PASS',
      eval_verdict: { verdict: 'passing', baseline_run_id: null, dataset_changed: false, all_crashed: false },
      created_at: iso(2 * H),
      dataset: { id: 'tb-bench', name: 'tb-bench' },
      metrics: [{ name: 'custom_quality', threshold: 0.9, mean: 1.0 }],
      counts: { total: 4, passed: 4, failed: 0, errored: 0, infra_excluded: 0 },
    };
    const afterPassDoc = doc([unjudgedAllCrash, olderPass]);
    const afterPassFact = evalVerdictOf(afterPassDoc);
    expect(afterPassFact?.verdict).toBe('failing');
    expect(afterPassFact?.latest?.runId).toBe('run-unjudged-all-crash');
    expect(afterPassFact?.latest?.evalVerdict?.allCrashed).toBe(true);
    expect(evalVerdictReason(afterPassFact)).toBe('Agent errored on all 4 trials');
    const [afterPassRow] = buildAllAgentsEvalRows({
      agentRows: [{ agent: 'pirate', env: 'dev', target: 'local', where: 'local', state: 'running', you_can: [], stage: 'Dev' }],
      summariesByAgent: { pirate: afterPassDoc },
      now: NOW,
    });
    expect(afterPassRow.status).toBe('failing');
    expect(afterPassRow.score).toBeNull();
    expect(afterPassRow.reason).toBe('Agent errored on all 4 trials');

    // Run without counts leaves total=0 (unknown) rather than fabricating total=10.
    const noCountsFail = {
      run_id: 'harbor-no-counts',
      engine: 'harbor',
      runnable_locally: false,
      state: 'COMPLETED',
      verdict: 'FAIL',
      eval_verdict: { verdict: 'below_gate', baseline_run_id: null, dataset_changed: false, all_crashed: false },
      created_at: iso(H),
      dataset: { id: 'tb-bench', name: 'tb-bench' },
      metrics: [{ name: 'reward', threshold: 0.9, mean: 0.6 }],
    };
    const noCountsFact = evalVerdictOf(doc([noCountsFail]));
    expect(noCountsFact?.verdict).toBe('failing');
    expect(noCountsFact?.latest?.counts.total).toBe(0);
    expect(noCountsFact?.latest?.counts.passed).toBe(0);
    expect(evalVerdictReason(noCountsFact)).toBe('Latest eval is under its bar');
  });

  it('skips a newer unscored inference-only COMPLETED run so Fleet, Overview, and Evaluations keep the older scored passing run', () => {
    const inferenceOnly = {
      run_id: 'run-2',
      engine: 'agents-cli',
      kind: 'inference_only',
      state: 'COMPLETED',
      created_at: iso(H),
      finished_at: iso(H),
      dataset: { id: 'smoke', name: 'smoke' },
      metrics: [],
      counts: { total: 0, passed: 0, failed: 0, errored: 0, infra_excluded: 0 },
    };
    const scoredPass = {
      run_id: 'run-1',
      engine: 'agents-cli',
      kind: 'inference_and_grade',
      state: 'COMPLETED',
      verdict: 'PASS',
      eval_verdict: { verdict: 'passing', baseline_run_id: null, dataset_changed: false, all_crashed: false },
      created_at: iso(2 * H),
      finished_at: iso(2 * H),
      dataset: { id: 'smoke', name: 'smoke' },
      metrics: [{ name: 'quality', threshold: 0.8, mean: 0.9 }],
      counts: { total: 10, passed: 9, failed: 1, errored: 0, infra_excluded: 0 },
    };
    const runsDoc = doc([inferenceOnly, scoredPass]);

    const fact = evalVerdictOf(runsDoc);
    expect(fact?.verdict).toBe('passing');
    expect(fact?.latest?.runId).toBe('run-1');

    const fleet = evalFactFromHubList(runsDoc);
    expect(fleet.runs).toBe(1);
    expect(fleet.verdict).toBe('passing');
    expect(fleet.latest?.id).toBe('run-1');
    expect(fleet.latest?.passRate).toBeCloseTo(0.9, 6);

    const overview = evalSummaryOf(runsDoc);
    expect(overview?.runCount).toBe(1);
    expect(overview?.verdict).toBe('passing');
    expect(overview?.latest?.runId).toBe('run-1');
    expect(overview?.best?.score).toBeCloseTo(0.9, 6);

    const [row] = buildAllAgentsEvalRows({
      agentRows: [{ agent: 'a', env: 'dev', target: 'local', where: 'local', state: 'running', you_can: [], stage: 'Dev' }],
      summariesByAgent: { a: runsDoc },
      now: NOW,
    });
    expect(row.status).toBe('passing');
    expect(row.latestRunId).toBe('run-1');
    expect(row.score).toBeCloseTo(0.9, 6);
  });

  it('uses under-bar hover copy instead of "fell" when headline rose (0.80 -> 0.85) while another gated metric failed', () => {
    const basePass = {
      run_id: 'r-base',
      engine: 'agents-cli',
      state: 'COMPLETED',
      verdict: 'PASS',
      eval_verdict: { verdict: 'passing', baseline_run_id: null, dataset_changed: false, all_crashed: false },
      created_at: iso(2 * H),
      dataset: { id: 'smoke', name: 'smoke' },
      metrics: [
        { name: 'quality', threshold: 0.75, mean: 0.8 },
        { name: 'safety', threshold: 0.95, mean: 1.0 },
      ],
      counts: { total: 10, passed: 10, failed: 0, errored: 0, infra_excluded: 0 },
    };
    const regressedOnOtherMetric = {
      run_id: 'r-new',
      engine: 'agents-cli',
      state: 'COMPLETED',
      verdict: 'FAIL',
      eval_verdict: { verdict: 'regressed', baseline_run_id: 'r-base', dataset_changed: false, all_crashed: false },
      created_at: iso(H),
      dataset: { id: 'smoke', name: 'smoke' },
      metrics: [
        { name: 'quality', threshold: 0.75, mean: 0.85 },
        { name: 'safety', threshold: 0.95, mean: 0.6 },
      ],
      counts: { total: 10, passed: 8, failed: 2, errored: 0, infra_excluded: 0 },
    };
    const fact = evalVerdictOf(doc([regressedOnOtherMetric, basePass]));
    expect(fact?.verdict).toBe('regressed');
    const reason = evalVerdictReason(fact);
    expect(reason).not.toMatch(/fell/i);
    expect(reason).toContain('8 of 10');

    // Genuine drop on the headline metric still says "fell from ... to ...".
    const droppedHeadline = {
      ...regressedOnOtherMetric,
      run_id: 'r-drop',
      metrics: [
        { name: 'quality', threshold: 0.75, mean: 0.65 },
        { name: 'safety', threshold: 0.95, mean: 1.0 },
      ],
    };
    expect(evalVerdictReason(evalVerdictOf(doc([droppedHeadline, basePass])))).toContain('fell from 80% to 65%');
  });

  it('never treats a passing run with a negative delta (r1 PASS 19/20 -> r2 PASS 18/20) as regressed on Fleet map, lifecycle, readiness, or avatar', () => {
    const r1 = {
      run_id: 'r1',
      engine: 'agents-cli',
      state: 'COMPLETED',
      verdict: 'PASS',
      eval_verdict: { verdict: 'passing', baseline_run_id: null, dataset_changed: false, all_crashed: false },
      created_at: iso(2 * H),
      finished_at: iso(2 * H),
      dataset: { id: 'smoke', name: 'smoke' },
      counts: { total: 20, passed: 19, failed: 1, errored: 0, infra_excluded: 0 },
    };
    const r2 = {
      run_id: 'r2',
      engine: 'agents-cli',
      state: 'COMPLETED',
      verdict: 'PASS',
      eval_verdict: { verdict: 'passing', baseline_run_id: 'r1', dataset_changed: false, all_crashed: false },
      created_at: iso(H),
      finished_at: iso(H),
      dataset: { id: 'smoke', name: 'smoke' },
      counts: { total: 20, passed: 18, failed: 2, errored: 0, infra_excluded: 0 },
    };
    const fact = evalFactFromHubList(doc([r2, r1]));
    expect(fact.verdict).toBe('passing');
    expect(fact.latest?.delta).toBe(-5);
    expect(fleetEvalRegressed(fact)).toBe(false);

    const agentRow: AgentRow = {
      agent: 'a',
      env: 'prd',
      target: 'cloud_run',
      where: 'p / us-central1',
      state: 'serving',
      state_kind: 'serving',
      you_can: ['view'],
      stage: 'Prod',
    };
    const localAgent: FleetAgent = {
      app: 'a',
      team: 'core',
      local: true,
      deployments: [{ id: 'd1', name: 'a', env: 'prd', target: 'cloud_run', variant: 'main', state: 'ready', revision: '', url: '', updatedAt: '' }],
      status: 'live',
      attention: null,
      metrics: null,
    } as unknown as FleetAgent;

    expect(fleetLifecycle(localAgent, fact).kind).not.toBe('regressed');
    expect(fleetReady(localAgent, fact)).toBe(true);

    const [entry] = fleetMapOrder([agentRow], { evals: { a: fact } });
    expect(entry.kind).toBe('agent');
    if (entry.kind === 'agent') {
      expect(entry.health).toBe('healthy');
      expect(entry.reason).toBeNull();
    }

    const activity = agentActivityOf({ agent: 'a', rows: [agentRow], evals: fact }, NOW);
    expect(activity.status).toBe('ready');
  });

  it('keeps latest score, baseline, Compare pair, and Evaluations row on the same verdict run across two datasets', () => {
    const harborUngraded = {
      run_id: 'harbor-tb',
      engine: 'harbor',
      state: 'COMPLETED',
      created_at: iso(H),
      finished_at: iso(H),
      dataset: { id: 'terminal-bench', name: 'terminal-bench' },
      metrics: [{ name: 'reward', mean: 0.4 }],
      counts: { total: 10, passed: 0, failed: 0, errored: 0, infra_excluded: 0, scored: 10 },
    };
    const smokeRegressed = {
      run_id: 'smoke-2',
      engine: 'agents-cli',
      state: 'COMPLETED',
      verdict: 'FAIL',
      eval_verdict: { verdict: 'regressed', baseline_run_id: 'smoke-1', dataset_changed: false, all_crashed: false },
      created_at: iso(2 * H),
      finished_at: iso(2 * H),
      dataset: { id: 'smoke', name: 'smoke' },
      metrics: [{ name: 'quality', threshold: 0.8, mean: 0.5 }],
      counts: { total: 10, passed: 5, failed: 5, errored: 0, infra_excluded: 0 },
    };
    const smokeBaseline = {
      run_id: 'smoke-1',
      engine: 'agents-cli',
      state: 'COMPLETED',
      verdict: 'PASS',
      eval_verdict: { verdict: 'passing', baseline_run_id: null, dataset_changed: false, all_crashed: false },
      created_at: iso(3 * H),
      finished_at: iso(3 * H),
      dataset: { id: 'smoke', name: 'smoke' },
      metrics: [{ name: 'quality', threshold: 0.8, mean: 1.0 }],
      counts: { total: 10, passed: 10, failed: 0, errored: 0, infra_excluded: 0 },
    };
    const runsDoc = doc([harborUngraded, smokeRegressed, smokeBaseline]);

    const fleet = evalFactFromHubList(runsDoc);
    expect(fleet.verdict).toBe('regressed');
    expect(fleet.latest?.id).toBe('smoke-2');
    expect(fleet.latest?.datasetId).toBe('smoke');
    expect(fleet.latest?.baselineId).toBe('smoke-1');
    expect(fleet.latest?.passRate).toBeCloseTo(0.5, 6);

    const overview = evalSummaryOf(runsDoc);
    expect(overview?.latest?.runId).toBe('smoke-2');
    expect(overview?.latest?.dataset.id).toBe('smoke');
    expect(overview?.baseline?.runId).toBe('smoke-1');
    expect(overview?.verdict).toBe('regressed');

    const agentRow: AgentRow = {
      agent: 'a',
      env: 'dev',
      target: 'local',
      where: 'local',
      state: 'running',
      you_can: [],
      stage: 'Dev',
      lifecycle: {
        stage: 'Evaluate',
        gates: [],
        blockers: [],
        loop: { closes: { done: false }, lap: 0 },
        next_action: { label: 'Compare runs', route: 'eval-runs', env: 'dev' },
      },
    };
    const facts = overviewFactsOf('a', [agentRow], runsDoc, {
      evalCompare: fleet.latest ? { latest: fleet.latest.id, baseline: fleet.latest.baselineId } : null,
      signals: [
        {
          id: 'sig-eval-reg',
          agent: 'a',
          env: 'dev',
          category: 'quality',
          kind: 'eval.regression',
          severity: 'high',
          state: 'open',
          admitted_to_attention: true,
          title: 'Eval regressed',
          reason: 'smoke regressed',
          links: { fix_route: '/agents/a/eval-runs' },
          source: 'eval',
          first_seen: iso(2 * H),
          last_seen: iso(2 * H),
        },
      ],
    });
    const scoreKpi = agentKpiCatalog({
      sources: { facts },
    }).find((k) => k.key === 'eval-score');
    expect(scoreKpi?.status.value).toBe('50%');
    expect(scoreKpi?.status.detail).toBe('smoke');
    expect(scoreKpi?.status.change?.basis).toContain('smoke-1');
    expect(nextBestAction(facts).params).toEqual({ compare: 'smoke-1,smoke-2' });

    const [row] = buildAllAgentsEvalRows({
      agentRows: [agentRow],
      summariesByAgent: { a: runsDoc },
      now: NOW,
    });
    expect(row.status).toBe('regressed');
    expect(row.datasetId).toBe('smoke');
    expect(row.latestRunId).toBe('smoke-2');
    expect(row.score).toBeCloseTo(0.5, 6);
    expect(row.baselineScore).toBeCloseTo(1.0, 6);
  });

  it('orders verdict candidates by created_at descending (matching CLI _newest_first) when a slower regressed run finishes after a faster passing run', () => {
    const slowRegressed = {
      run_id: 'slow-reg',
      engine: 'agents-cli',
      state: 'COMPLETED',
      verdict: 'FAIL',
      eval_verdict: { verdict: 'regressed', baseline_run_id: 'older-pass', dataset_changed: false, all_crashed: false },
      created_at: iso(5 * H),
      finished_at: iso(1 * H),
      dataset: { id: 'smoke', name: 'smoke' },
      counts: { total: 10, passed: 5, failed: 5, errored: 0, infra_excluded: 0 },
    };
    const fastPassing = {
      run_id: 'fast-pass',
      engine: 'agents-cli',
      state: 'COMPLETED',
      verdict: 'PASS',
      eval_verdict: { verdict: 'passing', baseline_run_id: 'older-pass', dataset_changed: false, all_crashed: false },
      created_at: iso(4 * H),
      finished_at: iso(3.5 * H),
      dataset: { id: 'smoke', name: 'smoke' },
      counts: { total: 10, passed: 10, failed: 0, errored: 0, infra_excluded: 0 },
    };
    const olderPass = {
      run_id: 'older-pass',
      engine: 'agents-cli',
      state: 'COMPLETED',
      verdict: 'PASS',
      eval_verdict: { verdict: 'passing', baseline_run_id: null, dataset_changed: false, all_crashed: false },
      created_at: iso(6 * H),
      finished_at: iso(5.5 * H),
      dataset: { id: 'smoke', name: 'smoke' },
      counts: { total: 10, passed: 10, failed: 0, errored: 0, infra_excluded: 0 },
    };
    const runsDoc = doc([slowRegressed, fastPassing, olderPass]);

    const fact = evalVerdictOf(runsDoc);
    expect(fact?.verdict).toBe('passing');
    expect(fact?.latest?.runId).toBe('fast-pass');
    expect(evalFactFromHubList(runsDoc).verdict).toBe('passing');
    expect(evalFactFromHubList(runsDoc).latest?.id).toBe('fast-pass');
    expect(evalSummaryOf(runsDoc)?.verdict).toBe('passing');
    expect(evalSummaryOf(runsDoc)?.latest?.runId).toBe('fast-pass');
  });
});

describe('the enterprise sample: one verdict on Home, Evaluations and Datasets', () => {
  afterEach(() => {
    cleanup();
    testHubClient = undefined;
    resetAccModeForTests();
  });

  async function ownedFleet() {
    const client = createFakeFleetHubClient({ scenario: 'enterprise', owned: '24', now: NOW });
    const list = await client.listAgents();
    const owned = new Map([...groupRowsByAgent(list.rows)].filter(([, rows]) => isOwnedBy(rows, 'you@example.com')));
    const agents = [...owned.keys()];
    const summary = await client.summarizeEvalRuns(agents);
    const docs: Record<string, EvalRunListDoc> = {};
    for (const d of summary.agents ?? []) if (typeof d.agent === 'string') docs[d.agent] = d;
    return { client, owned, docs, rows: [...owned.values()].flat() as AgentRow[] };
  }

  it('Home eval facts and the Evaluations rows state every agent`s verdict, and no deploy fact sets one', async () => {
    const { owned, docs, rows } = await ownedFleet();
    expect(owned.size).toBe(24);
    const evalRows = new Map(buildAllAgentsEvalRows({ agentRows: rows, summariesByAgent: docs }).map((r) => [r.agent, r]));
    const verdicts: Record<string, string> = {};
    for (const agent of owned.keys()) {
      const verdict = evalVerdictOf(docs[agent])?.verdict ?? 'no-eval';
      verdicts[agent] = verdict;
      expect(evalRows.get(agent)?.status, agent).toBe(verdict);
      const home = withVerdictFact(evalFactFromHubList(docs[agent]), docs[agent]);
      // Home says "Eval regressed" when `latest.regressed > 0`, "Eval failing" for the Failing set.
      expect((home.latest?.regressed ?? 0) > 0, agent).toBe(verdict === 'regressed');
    }
    expect(verdicts.incident_responder).toBe('regressed');
    expect(verdicts.synth_agent_0007).toBe('failing');
    expect(verdicts.billing_assistant).toBe('passing');
  });

  it('Datasets lists every owned agent, the latest run`s dataset with the agent`s verdict, in the verdict words', async () => {
    const { client, owned, docs } = await ownedFleet();
    const ownedClient: HubClient = Object.assign(Object.create(client) as HubClient, {
      listAgents: async (...args: Parameters<HubClient['listAgents']>) => {
        const res = await client.listAgents(...args);
        return { ...res, rows: res.rows.filter((r) => owned.has(r.agent)) };
      },
    });
    testHubClient = ownedClient;
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <PlatformQueryProvider client={testHubClient} queryClient={qc}>
        <MemoryRouter initialEntries={[ROUTES.DEV_TOOLS_ADK_DATASETS]}>
          <DatasetsView />
        </MemoryRouter>
      </PlatformQueryProvider>,
    );
    await waitFor(() => expect(document.getElementById('adk-datasets-all-table')).toBeTruthy(), { timeout: 15_000 });
    while (document.getElementById('adk-datasets-all-more')) fireEvent.click(document.getElementById('adk-datasets-all-more')!);
    const trs = [...document.querySelectorAll<HTMLElement>('#adk-datasets-all-table tbody tr')];
    expect(new Set(trs.map((tr) => tr.dataset.agent)).size).toBe(owned.size);
    for (const agent of owned.keys()) {
      const fact = evalVerdictOf(docs[agent]);
      if (!fact?.latest) continue;
      const tr = trs.find((t) => t.dataset.agent === agent && t.dataset.dataset === fact.latest!.dataset.name);
      expect(tr?.dataset.status, agent).toBe(fact.verdict);
    }
    const words = new Set(trs.map((tr) => tr.lastElementChild?.textContent?.trim()));
    expect(words.has('Needs attention')).toBe(false);
    expect(words.has('Below gate')).toBe(false);
  }, 30_000);
});

describe('eval status copy', () => {
  it('never says "Needs attention" or "Below gate" as an eval status', () => {
    const strings = Object.values(evalCopy as Record<string, unknown>).filter((v): v is string => typeof v === 'string');
    expect(strings).not.toContain('Needs attention');
    expect(strings).not.toContain('Below gate');
    expect([evalCopy.ACC_EVAL_VERDICT_REGRESSED, evalCopy.ACC_EVAL_VERDICT_FAILING, evalCopy.ACC_EVAL_VERDICT_PASSING, evalCopy.ACC_EVAL_VERDICT_NEVER_RUN]).toEqual([
      'Regressed',
      'Failing',
      'Passing',
      'Never run',
    ]);
  });
});
