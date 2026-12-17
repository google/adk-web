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

// The Agent Overview: the lifecycle model's stages, blockers and next best action for every branch, and the page
// over a fake hub for a local, a deployed and a catalog-only agent.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import { ROUTES } from '../../../../routes.ts';
import type { AgentRow, AgentRowLifecycle, EvalRunListDoc, HubClient, RevisionsDoc, SignalRecord } from '../../../../hub/index.ts';
import { createFakeHubClient } from '../../../../hub/testing/createFakeHubClient.ts';
import { resetAccModeForTests, setAccHostOverride, setAccMode } from '../../../../platform/shared/mode.ts';
import { setSessionReadOnly } from '../../../../platform/shared/readOnlyStore.ts';
import { CliStepDialog } from '../../../../platform/lifecycle/CliStepDialog.tsx';
import { AgentOverviewPage } from '../AgentOverviewPage.tsx';
import { blockerText, nbaWords, stageDetail } from '../AgentLifecycle.tsx';
import {
  blockerFor,
  continuousImprovementActive,
  nextBestAction,
  overviewFactsOf,
  overviewStages,
  type OverviewFacts,
} from '../../../../platform/fleet/agentOverviewModel.ts';
import { decodeEvalRun, parseRuns, type EvalRun } from '../../../../platform/evals/evalRunModel.ts';
import {
  accAgentCopyCommandFor,
  ACC_CLI_LEAD,
  ACC_O28_NBA_SCAFFOLD,
  ACC_OVERVIEW_EVAL_PASSING,
  ACC_OVERVIEW_IN_PROD,
  ACC_OVERVIEW_NA_EVAL_ONLY,
  ACC_OVERVIEW_NA_EVAL_TRACES,
  ACC_OVERVIEW_NA_TRACES_ONLY,
  ACC_OVERVIEW_NBA_ATTENTION,
  ACC_OVERVIEW_NBA_ATTENTION_WHY,
  ACC_OVERVIEW_NBA_DEPLOY_FAILED,
  ACC_OVERVIEW_NBA_EVAL_FAILED,
  ACC_OVERVIEW_NBA_EVAL_REGRESSED,
  ACC_OVERVIEW_NBA_MONITOR,
  ACC_OVERVIEW_NBA_RUN_EVAL,
  ACC_OVERVIEW_NBA_VIEW,
  ACC_OVERVIEW_NBA_VIEW_DATASETS,
  ACC_OVERVIEW_NBA_VIEW_EVALS,
  ACC_OVERVIEW_NBA_VIEW_TRACES,
  ACC_OVERVIEW_STAGE_NA,
  ACC_AGENT_NOT_FOUND_TITLE,
  BUTTON_DONE,
  accOverviewBlockNoEval,
  accOverviewBlockNotDeployed,
  accOverviewBlocked,
  accOverviewNbaDeploy,
  accOverviewNext,
  ACC_OVERVIEW_STAGE_CURRENT,
} from '../../../../copy.ts';

import { PlatformQueryProvider } from '../../../../platform/query/index.ts';

let testHubClient: HubClient | undefined;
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
const passingRun = (id = 'run-pass'): EvalRun =>
  decodeEvalRun({
    run_id: id,
    state: 'COMPLETED',
    verdict: 'PASS',
    engine: 'agents-cli',
    counts: { total: 5, passed: 5, failed: 0, errored: 0, infra_excluded: 0 },
    finished_at: '2026-11-01T00:00:00Z',
    metrics: [{ name: 'quality', threshold: 0.8, mean: 0.92 }],
  })!;
const facts = (rows: AgentRow[], runs: EvalRun[] = []): OverviewFacts => ({ agent: rows[0]?.agent ?? 'a', rows, runs, revision: null, revisionEnv: null });

const lc = (over: Partial<AgentRowLifecycle> = {}): AgentRowLifecycle => ({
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
  ...over,
});

describe('agentOverviewModel: stages and blockers', () => {
  it('fills the ADLC stages behind the current one from row.lifecycle, marks it, and leaves the rest ahead', () => {
    const operateLc = lc({
      stage: 'Operate',
      gates: [
        { stage: 'Build', env: null, passed: true },
        { stage: 'Evaluate', env: null, passed: true },
        { stage: 'Ship', env: 'staging', passed: true },
        { stage: 'Operate', env: 'prod', passed: false, blocker: 'not-deployed' },
      ],
    });
    const f = facts([env('a', 'dev', { stage: 'Staging', lifecycle: operateLc }), env('a', 'staging', { stage: 'Staging', lifecycle: operateLc })], [passingRun()]);
    expect(overviewStages(f).map((s) => `${s.id}:${s.state}`)).toEqual([
      'Build:done',
      'Evaluate:done',
      'Ship:done',
      'Operate:current',
    ]);
  });

  it('says what blocks each stage: no passing eval, then no deployment', () => {
    const shipLc = lc({
      stage: 'Evaluate',
      gates: [
        { stage: 'Build', env: null, passed: true },
        { stage: 'Evaluate', env: null, passed: true },
        { stage: 'Ship', env: 'dev', passed: false, blocker: 'not-deployed' },
        { stage: 'Operate', env: 'prod', passed: false, blocker: 'not-deployed' },
      ],
    });
    const noEval = facts([local('a', { lifecycle: lc() })]);
    expect(blockerFor(noEval, 'Dev')).toEqual({ kind: 'no-eval', env: 'dev' });
    expect(blockerFor(noEval, 'Build')).toBeNull();
    expect(blockerFor(noEval, 'Evaluate')).toEqual({ kind: 'no-eval', env: 'dev' });

    const withPass = facts([local('a', { lifecycle: shipLc })], [passingRun()]);
    expect(blockerFor(withPass, 'Dev')).toEqual({ kind: 'not-deployed', env: 'dev' });
    expect(blockerFor(withPass, 'Staging')).toEqual({ kind: 'not-deployed', env: 'staging' });
    expect(blockerFor(withPass, 'Prod')).toEqual({ kind: 'not-deployed', env: 'prod' });
    expect(blockerFor(withPass, 'Build')).toBeNull();
    expect(blockerFor(withPass, 'Evaluate')).toBeNull();
    expect(blockerFor(withPass, 'Ship')).toEqual({ kind: 'not-deployed', env: 'dev' });
  });

  it('words the current stage by the next one, stages ahead by their own, and Prod as the end', () => {
    const [, evaluate, ship] = overviewStages(facts([local('a', { lifecycle: lc() })]));
    expect(stageDetail(evaluate)).toBe(accOverviewNext(accOverviewBlockNoEval('Development')));
    expect(stageDetail(ship)).toBe(accOverviewBlocked(accOverviewBlockNotDeployed('Development')));
    const prodLc = lc({
      stage: 'Operate',
      gates: [
        { stage: 'Build', env: null, passed: true },
        { stage: 'Evaluate', env: null, passed: true },
        { stage: 'Ship', env: 'prod', passed: true },
        { stage: 'Operate', env: 'prod', passed: true },
      ],
    });
    const operate = overviewStages(facts([env('a', 'prod', { stage: 'Prod', lifecycle: prodLc })], [passingRun()]))[3]!;
    expect(stageDetail(operate)).toBe(ACC_OVERVIEW_IN_PROD);
  });
});

describe('agentOverviewModel: next best action', () => {
  it('opens the failing deployment first', () => {
    const nba = nextBestAction(facts([env('a', 'dev', { state: 'not ready', state_kind: 'failed', attention: true }), local('a', { stage: 'Dev', attention: 'Lint fails' })]));
    expect(nba).toMatchObject({ kind: 'deploy-failed', route: ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS, env: 'dev' });
    expect(nbaWords(nba).title).toBe(ACC_OVERVIEW_NBA_DEPLOY_FAILED);
  });

  it('fixes an attention signal next, on the page its fix route names', () => {
    const baseSig: SignalRecord = {
      id: 'sig-1',
      agent: 'a',
      category: 'reliability',
      kind: 'custom.attention',
      severity: 'high',
      title: 'Lint fails',
      reason: 'Lint fails',
      links: { fix_route: '/agents/a/playground' },
      source: 'custom',
      first_seen: '2026-11-24T10:00:00Z',
      last_seen: '2026-11-24T10:00:00Z',
      state: 'open',
      admitted_to_attention: true,
    };
    const nba = nextBestAction({ ...facts([local('a')]), signals: [baseSig] });
    expect(nba).toMatchObject({ kind: 'attention', route: ROUTES.DEV_TOOLS_ADK_PLAYGROUND });
    expect(nbaWords(nba)).toEqual({ title: ACC_OVERVIEW_NBA_ATTENTION, why: 'Lint fails' });
    expect(
      nextBestAction({
        ...facts([env('a', 'dev')]),
        signals: [{ ...baseSig, links: { fix_route: '/agents/a/deployments' } }],
      }).route,
    ).toBe(ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS);
  });

  it('routes Build to the Playground and never points local attention at a stopped run', () => {
    expect(overviewStages(facts([local('a', { lifecycle: lc() })]))[0].route).toBe(ROUTES.DEV_TOOLS_ADK_PLAYGROUND);
    const stopped = parseRuns([{ run_id: 'gone', state: 'STOPPED', engine: 'agents-cli', counts: { total: 5, passed: 0 }, finished_at: '2026-11-03' }]);
    expect(nextBestAction({ ...facts([local('a', { lifecycle: lc() })]), runs: stopped })).not.toHaveProperty('params');
  });

  it('ignores unlisted rows and raw row.attention prose without a signal', () => {
    expect(nextBestAction(facts([local('a', { lifecycle: lc() }), env('a', 'x', { state: 'unlisted', state_kind: 'unlisted', attention: 'stray service' })])).kind).toBe('run-eval');
    const blankSig: SignalRecord = {
      id: 'sig-blank',
      agent: 'a',
      category: 'reliability',
      kind: 'custom.attention',
      severity: 'medium',
      title: '   ',
      reason: '   ',
      links: { fix_route: '/agents/a/playground' },
      source: 'custom',
      first_seen: '2026-11-24T10:00:00Z',
      last_seen: '2026-11-24T10:00:00Z',
      state: 'open',
      admitted_to_attention: true,
    };
    expect(nbaWords(nextBestAction({ ...facts([local('a')]), signals: [blankSig] })).why).toBe(ACC_OVERVIEW_NBA_ATTENTION_WHY);
  });

  it('words eval gate blockers honestly in Overview instead of "No passing eval"', () => {
    expect(blockerText({ kind: 'eval.regression', env: 'dev' })).toBe('Latest eval regressed');
    expect(blockerText({ kind: 'eval.below_gate', env: 'dev' })).toBe('Latest eval failed');
    expect(blockerText({ kind: 'eval.inconclusive', env: 'dev' })).toBe('Latest eval inconclusive');
    expect(blockerText({ kind: 'no-eval', env: 'dev' })).toBe('No passing eval for Development');
  });

  it('opens the failing run when hub lifecycle reports eval.below_gate', () => {
    const failedRunLc = lc({
      stage: 'Evaluate',
      gates: [
        { stage: 'Build', env: null, passed: true },
        { stage: 'Evaluate', env: 'dev', passed: false, blocker: 'no-eval' },
        { stage: 'Ship', env: 'dev', passed: false, blocker: 'not-deployed' },
        { stage: 'Operate', env: 'prod', passed: false, blocker: 'not-deployed' },
      ],
      blockers: [{ kind: 'eval.below_gate', reason: '2 of 10 cases failed.' }],
      next_action: { label: ACC_OVERVIEW_NBA_EVAL_FAILED, route: 'eval-runs' },
    });
    const nba = nextBestAction({ ...facts([local('a', { lifecycle: failedRunLc })]), evalCompare: { latest: 'run-9', baseline: null } });
    expect(nba).toMatchObject({ kind: 'eval-failed', route: ROUTES.DEV_TOOLS_ADK_EVAL_RUNS, params: { run: 'run-9' } });
    expect(nbaWords(nba).title).toBe(ACC_OVERVIEW_NBA_EVAL_FAILED);
  });

  it('runs an eval when hub lifecycle asks to run one', () => {
    const nba = nextBestAction(facts([local('a', { lifecycle: lc() })]));
    expect(nba).toMatchObject({ kind: 'run-eval', route: ROUTES.DEV_TOOLS_ADK_EVAL_RUNS, env: 'dev' });
    expect(nbaWords(nba).title).toBe(ACC_OVERVIEW_NBA_RUN_EVAL);
  });

  it('deploys to the next environment once its eval passes', () => {
    const deployStagingLc = lc({
      stage: 'Ship',
      gates: [
        { stage: 'Build', env: null, passed: true },
        { stage: 'Evaluate', env: null, passed: true },
        { stage: 'Ship', env: 'dev', passed: true },
        { stage: 'Operate', env: 'prod', passed: false, blocker: 'not-deployed' },
      ],
      next_action: { label: accOverviewNbaDeploy('Staging'), route: 'deployments', env: 'staging' },
    });
    const nba = nextBestAction(facts([local('a', { stage: 'Dev', lifecycle: deployStagingLc }), env('a', 'dev', { lifecycle: deployStagingLc })], [passingRun()]));
    expect(nba).toMatchObject({ kind: 'deploy', route: ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS, params: { deploy: '1', deployEnv: 'staging' }, env: 'staging' });
    expect(nbaWords(nba).title).toBe(accOverviewNbaDeploy('Staging'));
  });

  it('opens monitoring in Prod when the viewer can’t act on its evals', () => {
    const noEvalProdLc = lc({
      stage: 'Evaluate',
      gates: [
        { stage: 'Build', env: null, passed: true },
        { stage: 'Evaluate', env: 'prod', passed: false, blocker: 'no-eval' },
        { stage: 'Ship', env: 'prod', passed: true },
        { stage: 'Operate', env: 'prod', passed: true },
      ],
      next_action: { label: 'Run evals', route: 'eval-runs' },
    });
    const nba = nextBestAction(facts([env('a', 'prod', { stage: 'Prod', you_can: ['view'], lifecycle: noEvalProdLc })]));
    expect(nba).toMatchObject({ kind: 'view', route: ROUTES.DEV_TOOLS_ADK_EVAL_RUNS });
    const prodOkLc = lc({
      stage: 'Operate',
      gates: [
        { stage: 'Build', env: null, passed: true },
        { stage: 'Evaluate', env: null, passed: true },
        { stage: 'Ship', env: 'prod', passed: true },
        { stage: 'Operate', env: 'prod', passed: true },
      ],
      next_action: { label: 'Turn failed traces into eval cases', route: 'traces', env: 'prod' },
      loop: { closes: { done: true }, lap: 1 },
    });
    const monitored = nextBestAction(facts([env('a', 'prod', { stage: 'Prod', you_can: ['view'], lifecycle: prodOkLc })], [passingRun()]));
    expect(monitored).toMatchObject({ kind: 'monitor', route: ROUTES.DEV_TOOLS_ADK_MONITORING });
    expect(nbaWords(monitored).title).toBe(ACC_OVERVIEW_NBA_MONITOR);
  });

  it('runs an eval in Prod when nothing was ever evaluated', () => {
    const prodNoEvalLc = lc({
      stage: 'Operate',
      gates: [
        { stage: 'Build', env: null, passed: true },
        { stage: 'Evaluate', env: 'prod', passed: false, blocker: 'no-eval' },
        { stage: 'Ship', env: 'prod', passed: true },
        { stage: 'Operate', env: 'prod', passed: false, blocker: 'no-eval' },
      ],
      next_action: { label: ACC_OVERVIEW_NBA_RUN_EVAL, route: 'eval-runs' },
    });
    const nba = nextBestAction(facts([env('a', 'prod', { stage: 'Prod', lifecycle: prodNoEvalLc })]));
    expect(nba).toMatchObject({ kind: 'run-eval', route: ROUTES.DEV_TOOLS_ADK_EVAL_RUNS, env: 'prod' });
    expect(nbaWords(nba).title).toBe(ACC_OVERVIEW_NBA_RUN_EVAL);
  });

  it('opens deployments, with the role to ask for, when the viewer can’t do the next step', () => {
    const shipLc = lc({
      stage: 'Ship',
      gates: [
        { stage: 'Build', env: null, passed: true },
        { stage: 'Evaluate', env: null, passed: true },
        { stage: 'Ship', env: 'dev', passed: true },
        { stage: 'Operate', env: 'staging', passed: false, blocker: 'not-deployed' },
      ],
      next_action: { label: 'Deploy to Staging', route: 'deployments', env: 'staging' },
    });
    const nba = nextBestAction(facts([env('a', 'dev', { you_can: ['view'], missing_role_hint: 'roles/run.developer', lifecycle: shipLc })], [passingRun()]));
    expect(nba).toMatchObject({ kind: 'view', route: ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS, role: 'roles/run.developer' });
    expect(nbaWords(nba)).toEqual({ title: ACC_OVERVIEW_NBA_VIEW, why: `${accOverviewBlockNotDeployed('Staging')}. Ask for roles/run.developer` });
  });

  it('downgrades deploy and eval-run actions to view when writes are disallowed', () => {
    const shipLc = lc({
      stage: 'Ship',
      gates: [
        { stage: 'Build', env: null, passed: true },
        { stage: 'Evaluate', env: null, passed: true },
        { stage: 'Ship', env: 'dev', passed: true },
        { stage: 'Operate', env: 'prod', passed: false, blocker: 'not-deployed' },
      ],
      next_action: { label: accOverviewNbaDeploy('Production'), route: 'deployments', env: 'prod' },
    });
    const deployNba = nextBestAction({ ...facts([local('a', { lifecycle: shipLc })], [passingRun()]), canWriteCloud: false });
    expect(deployNba).toMatchObject({ kind: 'view', route: ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS });
    expect(deployNba.params).toBeUndefined();
    expect(nbaWords(deployNba).title).toBe(ACC_OVERVIEW_NBA_VIEW);

    const staleEvalLc = lc({
      stage: 'Evaluate',
      blockers: [{ kind: 'eval.stale', reason: 'Eval predates latest commit.' }],
      next_action: { label: ACC_OVERVIEW_NBA_RUN_EVAL, route: 'eval-runs' },
    });
    const evalNba = nextBestAction({ ...facts([local('a', { lifecycle: staleEvalLc })]), canWrite: false });
    expect(evalNba).toMatchObject({ kind: 'view', route: ROUTES.DEV_TOOLS_ADK_EVAL_RUNS });
    expect(nbaWords(evalNba).title).toBe(ACC_OVERVIEW_NBA_VIEW_EVALS);

    // Local Builder with cloud_writes off still keeps local eval-run while downgrading deploy.
    const localEvalOnlyNba = nextBestAction({ ...facts([local('a', { lifecycle: staleEvalLc })]), canWrite: true, canWriteCloud: false });
    expect(localEvalOnlyNba).toMatchObject({ kind: 'run-eval', route: ROUTES.DEV_TOOLS_ADK_EVAL_RUNS });

    const noDatasetLc = lc({ stage: 'Build', next_action: { label: 'Add an eval dataset', route: 'datasets' } });
    const datasetNba = nextBestAction({ ...facts([local('a', { lifecycle: noDatasetLc })]), canWrite: false });
    expect(datasetNba).toMatchObject({ kind: 'view', route: ROUTES.DEV_TOOLS_ADK_DATASETS });
    expect(nbaWords(datasetNba).title).toBe(ACC_OVERVIEW_NBA_VIEW_DATASETS);
  });
});

describe('agentOverviewModel: parsing hub docs', () => {
  it('keeps non-Harbor runs, newest first', () => {
    const runs = parseRuns([
      { run_id: 'old', state: 'COMPLETED', engine: 'agents-cli', counts: { total: 4, passed: 2 }, finished_at: '2026-10-01' },
      { run_id: 'bench', state: 'COMPLETED', engine: 'harbor', counts: { total: 1, passed: 1 }, finished_at: '2026-11-03' },
      { run_id: 'new', state: 'COMPLETED', engine: 'agents-cli', counts: { total: 5, passed: 5 }, finished_at: '2026-11-02' },
    ]);
    expect(runs.map((r) => r.runId)).toEqual(['new', 'old']);
  });
});

// ── The page over a fake hub ────────────────────────────────────────────────

const Where: React.FC = () => {
  const location = useLocation();
  return <output data-testid="where">{location.pathname + location.search}</output>;
};

function renderPage(app: string, rows: AgentRow[], evals: Partial<EvalRunListDoc> = {}, revisions: Partial<RevisionsDoc> = {}, extra: Partial<HubClient> = {}) {
  testHubClient = createFakeHubClient({
      transport: 'http',
      listAgents: async () => ({ schema: 'agents-list/v1', rows }),
      listEvalRuns: async (agent: string) => ({ schema: 'eval-runs-list/v1', agent, runs: [], notes: [], ...evals }) as EvalRunListDoc,
      listRevisions: async (agent: string, query?: { env?: string }) =>
        ({ schema: 'revisions/v1', agent, env: query?.env ?? '', traffic: [], revisions: [], notes: [], ...revisions }) as RevisionsDoc,
      ...extra,
    });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <PlatformQueryProvider client={testHubClient} queryClient={queryClient}>
      <ThemeProvider>
        <MemoryRouter initialEntries={[`/agents/${app}`]}>
          <Routes>
            <Route path="*" element={<AgentOverviewPage />} />
          </Routes>
          <Where />
        </MemoryRouter>
      </ThemeProvider>
    </PlatformQueryProvider>,
  );
}

/** The lifecycle ring's stage items, in order, as `stage:state` (the ring's own states: done, current, open). */
const stagesShown = async () => {
  const list = await screen.findByRole('list', { name: 'Lifecycle stages' });
  return [...list.querySelectorAll<HTMLElement>(':scope > li[data-ring-item]')].map(
    (li) =>
      `${li.dataset.ringItem}:${li.dataset.ringCurrent === 'true' ? 'current' : li.dataset.ringFinished === 'true' ? 'done' : li.dataset.ringState === 'skipped' ? 'skipped' : 'open'}`,
  );
};

afterEach(() => {
  cleanup();
  testHubClient = undefined;
  resetAccModeForTests();
});

describe('AdkAgentOverviewPage', () => {
  it('renders a local agent at Evaluate (Build done) on the ring, Run an eval as a button in its item, and opens Eval runs', async () => {
    // A scaffolded agent has its dataset (`agents-cli create`), so the first eval can run.
    const withDataset = { listEvalDatasets: async (agent: string) => ({ schema: 'eval-dataset-list/v1', agent, datasets: [{ id: 'basic', name: 'basic' }], notes: [] }) } as unknown as Partial<HubClient>;
    renderPage('gear_advisor', [local('gear_advisor', { lifecycle: lc() })], {}, {}, withDataset);
    expect(await stagesShown()).toEqual(['Build:done', 'Evaluate:current', 'Ship:open', 'Operate:open']);
    // The ring: one segment per stage, Evaluate the current one, plus the Continuous improvement loop below Operate.
    const ring = screen.getByRole('img', { name: /gear_advisor's development lifecycle: in the Evaluate stage, 1 of 4 finished/ });
    expect([...ring.querySelectorAll<SVGGElement>('[data-ring-segment]')].map((g) => `${g.dataset.ringSegment}:${g.dataset.segState}`)).toEqual([
      'Build:done',
      'Evaluate:current',
      'Ship:open',
      'Operate:open',
    ]);
    expect(document.querySelector('[data-ring-improve-loop]')?.getAttribute('data-improve-active')).toBe('false');
    // The current stage's item: its status in ink, its row the model's next step, and the action under it.
    const evaluate = document.querySelector<HTMLElement>('li[data-ring-item="Evaluate"]')!;
    expect(evaluate.getAttribute('aria-current')).toBe('step');
    expect(within(evaluate).getByText(ACC_OVERVIEW_STAGE_CURRENT)).toBeTruthy();
    expect(evaluate.querySelector('[data-ring-step-label]')!.textContent).toContain(accOverviewNext(accOverviewBlockNoEval('Development')));
    const nba = within(evaluate).getByRole('button', { name: /^Run an eval/ });
    // Why stays in the button's name, not its label; the CLI copy twin sits next to it in row-action reveal.
    expect(nba.getAttribute('aria-label')).toContain(accOverviewBlockNoEval('Development'));
    expect(nba.textContent).toBe('Run an eval');
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const cmd = document.getElementById('agent-nba-cmd')!;
    expect(cmd).toBeTruthy();
    expect(nba.contains(cmd)).toBe(false);
    expect(cmd.closest('[class*="group-hover:opacity-100"]')).not.toBeNull();
    expect(cmd.getAttribute('aria-label')).toBe(accAgentCopyCommandFor(ACC_OVERVIEW_NBA_RUN_EVAL));
    fireEvent.click(cmd);
    expect(writeText).toHaveBeenCalledWith('agents-cli eval run');
    expect(screen.getByTestId('where').textContent).toBe('/agents/gear_advisor');

    fireEvent.click(nba);
    expect(screen.getByTestId('where').textContent).toBe(`/agents/gear_advisor${ROUTES.DEV_TOOLS_ADK_EVAL_RUNS}?spot=eval-runs%3Arun`);
  });

  it('renders a deployed agent with its gates, its finished stages filled, and Deploy to prod action', async () => {
    const shipLc = lc({
      stage: 'Ship',
      gates: [
        { stage: 'Build', env: null, passed: true },
        { stage: 'Evaluate', env: null, passed: true },
        { stage: 'Ship', env: 'staging', passed: true },
        { stage: 'Operate', env: 'prod', passed: false, blocker: 'not-deployed' },
      ],
      next_action: { label: 'Deploy to prod', route: 'deployments', env: 'prod' },
    });
    renderPage(
      'billing',
      [
        local('billing', { stage: 'Staging', lifecycle: shipLc }),
        env('billing', 'dev', { stage: 'Staging', lifecycle: shipLc }),
        env('billing', 'staging', { stage: 'Staging', lifecycle: shipLc }),
      ],
      {},
      { current: 'billing-00042', resource: 'projects/p/locations/l/services/billing', target: 'cloud_run' },
    );
    expect(await stagesShown()).toEqual(['Build:done', 'Evaluate:done', 'Ship:current', 'Operate:open']);
    expect([...document.querySelectorAll<HTMLElement>('[data-ring-glyph]')].map((g) => g.dataset.glyphFilled)).toEqual(['true', 'true', 'false', 'false']);
    const deployNba = screen.getByRole('button', { name: /^Deploy to prod/i });
    expect(deployNba).toBeTruthy();
    fireEvent.click(deployNba);
    // The deploy dialog opens on the environment the action names.
    expect(screen.getByTestId('where').textContent).toMatch(new RegExp(`/agents/billing${ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS}\\?deploy=1&deployEnv=prod&spot=deployments%3Aprod$`));
  });

  it('stays in loading skeleton while ?lifecycle=1 is still in flight (never flashes a guessed stage)', async () => {
    let resolveLifecycle!: (rows: AgentRow[]) => void;
    const bareRow = local('pending_bot');
    const readyRow = local('pending_bot', { lifecycle: lc() });
    renderPage('pending_bot', [bareRow], {}, {}, {
      listAgents: async (opts) => {
        if (opts && !(opts instanceof AbortSignal) && opts.lifecycle) {
          return { schema: 'agents-list/v1', rows: await new Promise<AgentRow[]>((r) => { resolveLifecycle = r; }) };
        }
        return { schema: 'agents-list/v1', rows: [bareRow] };
      },
    });
    // While ?lifecycle=1 is pending, Overview never flashes a guessed stage.
    await waitFor(() => expect(resolveLifecycle).toBeTypeOf('function'));
    expect(screen.queryByRole('list', { name: 'Lifecycle stages' })).toBeNull();
    act(() => {
      resolveLifecycle([readyRow]);
    });
    expect(await stagesShown()).toEqual(['Build:done', 'Evaluate:current', 'Ship:open', 'Operate:open']);
  });

  it('omits Powered by (C3) and renders AccCliStepDialog for ?cli=scaffold', async () => {
    render(
      <ThemeProvider>
        <MemoryRouter initialEntries={[`/agents/gear_advisor${ROUTES.DEV_TOOLS_ADK_PLAYGROUND}?cli=scaffold`]}>
          <CliStepDialog />
          <Where />
        </MemoryRouter>
      </ThemeProvider>,
    );
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(ACC_O28_NBA_SCAFFOLD)).toBeTruthy();
    expect(within(dialog).getByText(ACC_CLI_LEAD)).toBeTruthy();
    expect(dialog.textContent).toContain('agents-cli scaffold enhance .');
    fireEvent.click(within(dialog).getByRole('button', { name: BUTTON_DONE }));
    expect(screen.getByTestId('where').textContent).toBe(`/agents/gear_advisor${ROUTES.DEV_TOOLS_ADK_PLAYGROUND}`);
  });

  it('renders a catalog-only agent with no local repo and no About menu in the header', async () => {
    const skippedLc = lc({
      stage: 'Operate',
      gates: [
        { stage: 'Build', env: null, passed: true },
        { stage: 'Evaluate', env: 'prod', passed: false, blocker: 'no-eval', evidence: null },
        { stage: 'Ship', env: 'prod', passed: true },
        { stage: 'Operate', env: 'prod', passed: false, blocker: 'no-eval' },
      ],
      next_action: { label: 'Run an eval', route: 'eval-runs' },
    });
    renderPage('docs_qa', [env('docs_qa', 'prod', { stage: 'Prod', you_can: ['view'], framework: 'adk', lifecycle: skippedLc })]);
    // Deployed with no eval run: Evaluate is skipped, not finished, and says where it went.
    expect(await stagesShown()).toEqual(['Build:done', 'Evaluate:skipped', 'Ship:done', 'Operate:current']);
    const evaluate = document.querySelector<HTMLElement>('li[data-ring-item="Evaluate"]')!;
    expect(evaluate.querySelector('[data-ring-status]')?.textContent).toBe('Skipped');
    expect(evaluate.querySelector('[data-ring-step]')?.textContent).toContain('Deployed to Production with no eval run');
    const ring = screen.getByRole('img', { name: /docs_qa's development lifecycle: in the Operate stage, 2 of 4 finished, Evaluate skipped/ });
    expect(ring.querySelector('[data-ring-segment="Evaluate"]')?.getAttribute('data-seg-state')).toBe('skipped');
    const lifecycle = document.querySelector<HTMLElement>('section[aria-labelledby="adk-agent-overview-lifecycle-title"]')!;
    // No eval for production and the viewer can't run one: the eval runs page, with what blocks it.
    expect(within(lifecycle).getByRole('button', { name: /Open eval runs. No passing eval for Production/ })).toBeTruthy();
    expect(document.getElementById('adk-agent-overview-more')).toBeNull();
  });

  it('says so when the hub has no record of the agent', async () => {
    renderPage('ghost', [local('someone_else')]);
    expect(await screen.findByText(ACC_AGENT_NOT_FOUND_TITLE)).toBeTruthy();
  });

  it('handles eval-only, traces-only, eval+traces, and mixed (none + endpoint) lifecycles', () => {
    const noneRow = (agent: string, over: Partial<AgentRow>): AgentRow => ({
      agent,
      env: 'dev',
      target: 'none',
      where: 'acme-dev',
      state: 'Eval results only',
      state_kind: 'not-deployed',
      you_can: ['view'],
      stage: 'Build',
      ...over,
    });
    const passingHarbor: EvalRunListDoc = {
      schema: 'eval-runs-list/v1',
      agent: 'coder_agent',
      env: null,
      gates: [],
      runs: [
        {
          run_id: 'harbor-1',
          state: 'COMPLETED',
          verdict: 'PASS',
          eval_verdict: { verdict: 'passing', baseline_run_id: null, dataset_changed: false, all_crashed: false },
          engine: 'harbor',
          display_name: 'candidate',
          finished_at: '2026-11-20T12:00:00Z',
          dataset: { id: 'bench', name: 'bench' },
          metrics: [{ name: 'reward', producer: 'BENCHMARK_ORACLE', mean: 1.0, threshold: 1.0, pass_rate: 1.0 }],
          counts: { total: 1, passed: 1, failed: 0, errored: 0, infra_excluded: 0 },
          labels: {},
        },
      ],
    } as unknown as EvalRunListDoc;
    const regressedHarbor = {
      schema: 'eval-runs-list/v1',
      agent: 'adk-eval-skill',
      env: null,
      gates: [],
      runs: [
        {
          run_id: 'harbor-2',
          state: 'COMPLETED',
          verdict: 'FAIL',
          eval_verdict: { verdict: 'regressed', baseline_run_id: 'harbor-1', dataset_changed: false, all_crashed: false },
          engine: 'harbor',
          display_name: 'v7',
          finished_at: '2026-11-22T12:00:00Z',
          dataset: { id: 'tasks', name: 'tasks' },
          metrics: [{ name: 'reward', producer: 'BENCHMARK_ORACLE', mean: 0.45, threshold: null, pass_rate: null }],
          counts: { total: 10, passed: 0, failed: 0, errored: 0, infra_excluded: 0, scored: 10 },
          labels: {},
        },
        {
          run_id: 'harbor-1',
          state: 'COMPLETED',
          engine: 'harbor',
          display_name: 'baseline',
          finished_at: '2026-11-21T12:00:00Z',
          dataset: { id: 'tasks', name: 'tasks' },
          metrics: [{ name: 'reward', producer: 'BENCHMARK_ORACLE', mean: 0.85, threshold: null, pass_rate: null }],
          counts: { total: 10, passed: 0, failed: 0, errored: 0, infra_excluded: 0, scored: 10 },
          labels: { baseline: 'true' },
        },
      ],
    } as unknown as EvalRunListDoc;

    // Eval-only with passing Harbor eval: Evaluate sees the passing eval (no blocker), Ship/Operate are not applicable.
    const evalOnlyLc = lc({
      stage: 'Evaluate',
      gates: [
        { stage: 'Build', env: null, passed: true },
        { stage: 'Evaluate', env: null, passed: true, evidence: { run_id: 'harbor-1', dataset: 'bench' } },
        { stage: 'Ship', env: 'dev', passed: false, blocker: 'not-deployed' },
        { stage: 'Operate', env: 'prod', passed: false, blocker: 'not-deployed' },
      ],
      next_action: { label: ACC_OVERVIEW_NBA_VIEW_EVALS, route: 'eval-runs' },
    });
    const evalOnly = overviewFactsOf('coder_agent', [noneRow('coder_agent', { has_evals: true, has_traces: false, lifecycle: evalOnlyLc })], passingHarbor);
    expect(blockerFor(evalOnly, 'Evaluate')).toBeNull();
    expect(blockerFor(evalOnly, 'Ship')).toBeNull();
    expect(blockerFor(evalOnly, 'Operate')).toBeNull();
    const evalOnlyStages = overviewStages(evalOnly);
    expect(evalOnlyStages.map((s) => `${s.id}:${s.state}`)).toEqual(['Build:done', 'Evaluate:current', 'Ship:ahead', 'Operate:ahead']);
    expect(stageDetail(evalOnlyStages[1]!)).toBe(ACC_OVERVIEW_EVAL_PASSING);
    expect(evalOnlyStages[2]).toMatchObject({ notApplicable: true, blocker: null, note: ACC_OVERVIEW_NA_EVAL_ONLY });
    expect(evalOnlyStages[3]).toMatchObject({ notApplicable: true, blocker: null, note: ACC_OVERVIEW_NA_EVAL_ONLY });
    expect(stageDetail(evalOnlyStages[2]!)).toBeNull();
    expect(nbaWords(nextBestAction(evalOnly)).title).toBe(ACC_OVERVIEW_NBA_VIEW_EVALS);

    // Eval-only with unjudged Harbor runs (no verdict / Finished): never claims "Latest eval passing".
    const unjudgedHarbor = {
      ...passingHarbor,
      runs: [
        {
          run_id: 'harbor-unjudged',
          state: 'COMPLETED',
          engine: 'harbor',
          display_name: 'candidate',
          finished_at: '2026-11-20T12:00:00Z',
          dataset: { id: 'bench', name: 'bench' },
          metrics: [{ name: 'reward', producer: 'BENCHMARK_ORACLE', mean: 0.72, threshold: null, pass_rate: null }],
          counts: { total: 10, passed: 0, failed: 0, errored: 0, infra_excluded: 0, scored: 10 },
          labels: {},
        },
      ],
    } as unknown as EvalRunListDoc;
    const evalOnlyUnjudged = overviewFactsOf('coder_agent', [noneRow('coder_agent', { has_evals: true, has_traces: false, lifecycle: evalOnlyLc })], unjudgedHarbor);
    expect(evalOnlyUnjudged.evalSummary?.verdict).toBe('finished');
    expect(stageDetail(overviewStages(evalOnlyUnjudged)[1]!)).toBeNull();

    // Eval-only with regressed Harbor eval: Evaluate shows regression attention and Fix CTA; Ship/Operate stay not applicable.
    const regressedLc = lc({
      stage: 'Evaluate',
      gates: [
        { stage: 'Build', env: null, passed: true },
        { stage: 'Evaluate', env: null, passed: true },
      ],
      blockers: [{ kind: 'eval.regression', reason: 'Latest run dropped from 0.85 to 0.45.' }],
      next_action: { label: ACC_OVERVIEW_NBA_EVAL_REGRESSED, route: 'eval-runs' },
    });
    const regressed = overviewFactsOf('adk-eval-skill', [noneRow('adk-eval-skill', { has_evals: true, has_traces: false, lifecycle: regressedLc })], regressedHarbor);
    const regStages = overviewStages(regressed);
    expect(regStages[1]?.attention).toContain('0.85');
    expect(regStages[2]).toMatchObject({ notApplicable: true, blocker: null });
    expect(nbaWords(nextBestAction(regressed)).title).toBe(ACC_OVERVIEW_NBA_EVAL_REGRESSED);

    // Traces-only: Ship/Operate not applicable with traces-only note; NBA opens Traces.
    const tracesOnlyLc = lc({
      stage: 'Build',
      gates: [{ stage: 'Build', env: null, passed: true }],
      next_action: { label: ACC_OVERVIEW_NBA_VIEW_TRACES, route: 'traces' },
    });
    const tracesOnly = overviewFactsOf('trace-bot', [noneRow('trace-bot', { state: 'added by hand', has_evals: false, has_traces: true, lifecycle: tracesOnlyLc })], null);
    const traceStages = overviewStages(tracesOnly);
    expect(traceStages[2]).toMatchObject({ notApplicable: true, blocker: null, note: ACC_OVERVIEW_NA_TRACES_ONLY });
    expect(nbaWords(nextBestAction(tracesOnly)).title).toBe(ACC_OVERVIEW_NBA_VIEW_TRACES);

    // Eval + traces with passing eval: Evaluate passing, Ship/Operate not applicable with combined note.
    const evalAndTraces = overviewFactsOf('both-bot', [noneRow('both-bot', { state: 'added by hand', has_evals: true, has_traces: true, lifecycle: evalOnlyLc })], passingHarbor);
    expect(overviewStages(evalAndTraces)[2]).toMatchObject({ notApplicable: true, blocker: null, note: ACC_OVERVIEW_NA_EVAL_TRACES });

    // Mixed (none row with passing Harbor eval in dev + cloud_run serving in prod): Ship/Operate behave normally and Evaluate is done.
    const mixedLc = lc({
      stage: 'Operate',
      gates: [
        { stage: 'Build', env: null, passed: true },
        { stage: 'Evaluate', env: null, passed: true },
        { stage: 'Ship', env: 'prod', passed: true },
        { stage: 'Operate', env: 'prod', passed: true },
      ],
      loop: { closes: { done: true }, lap: 1 },
    });
    const mixed = overviewFactsOf(
      'mixed-bot',
      [noneRow('mixed-bot', { env: 'dev', has_evals: true, has_traces: false, lifecycle: mixedLc }), env('mixed-bot', 'prod', { stage: 'Prod', lifecycle: mixedLc })],
      passingHarbor,
    );
    const mixedStages = overviewStages(mixed);
    expect(mixedStages.map((s) => `${s.id}:${s.state}`)).toEqual(['Build:done', 'Evaluate:done', 'Ship:done', 'Operate:current']);
    expect(mixedStages.every((s) => !s.notApplicable)).toBe(true);
    expect(continuousImprovementActive(mixed)).toBe(true);
  });

  it('renders an eval-only none agent with eval KPIs, passing Evaluate, and Not applicable Ship/Operate', async () => {
    const coderLc = lc({
      stage: 'Evaluate',
      gates: [
        { stage: 'Build', env: null, passed: true },
        { stage: 'Evaluate', env: null, passed: true, evidence: { run_id: 'harbor-1', dataset: 'terminal-bench' } },
        { stage: 'Ship', env: 'dev', passed: false, blocker: 'not-deployed' },
        { stage: 'Operate', env: 'prod', passed: false, blocker: 'not-deployed' },
      ],
      next_action: { label: ACC_OVERVIEW_NBA_VIEW_EVALS, route: 'eval-runs' },
    });
    renderPage(
      'coder_agent',
      [
        {
          agent: 'coder_agent',
          env: 'dev',
          target: 'none',
          where: 'acme-dev',
          state: 'Eval results only',
          state_kind: 'not-deployed',
          you_can: ['view'],
          stage: 'Build',
          has_evals: true,
          has_traces: false,
          lifecycle: coderLc,
        },
      ],
      {
        runs: [
          {
            run_id: 'harbor-1',
            state: 'COMPLETED',
            verdict: 'PASS',
            eval_verdict: { verdict: 'passing', baseline_run_id: null, dataset_changed: false, all_crashed: false },
            engine: 'harbor',
            display_name: 'candidate',
            finished_at: '2026-11-20T12:00:00Z',
            dataset: { id: 'terminal-bench', name: 'terminal-bench' },
            metrics: [{ name: 'reward', producer: 'BENCHMARK_ORACLE', mean: 1.0, threshold: 1.0, pass_rate: 1.0 }],
            counts: { total: 1, passed: 1, failed: 0, errored: 0, infra_excluded: 0 },
            labels: {},
          },
        ] as unknown as EvalRunListDoc['runs'],
      },
    );
    expect(await stagesShown()).toEqual(['Build:done', 'Evaluate:current', 'Ship:open', 'Operate:open']);
    const kpis = document.getElementById('agent-kpis')!;
    expect(kpis.textContent).toContain('Latest score');
    expect(kpis.textContent).toContain('1.00');
    expect(kpis.textContent).toContain('Eval runs');
    expect(kpis.textContent).toContain('Best score');
    expect(kpis.textContent).not.toContain('Not deployed');
    expect(kpis.textContent).not.toContain('Active deployments');

    const evaluate = document.querySelector<HTMLElement>('li[data-ring-item="Evaluate"]')!;
    expect(evaluate.textContent).toContain(ACC_OVERVIEW_EVAL_PASSING);
    expect(evaluate.textContent).not.toContain('No passing eval');

    const ship = document.querySelector<HTMLElement>('li[data-ring-item="Ship"]')!;
    expect(ship.querySelector('[data-ring-status]')?.textContent).toBe(ACC_OVERVIEW_STAGE_NA);
    expect(ship.textContent).toContain(ACC_OVERVIEW_NA_EVAL_ONLY);
    expect(ship.textContent).not.toContain('Blocked');

    const operate = document.querySelector<HTMLElement>('li[data-ring-item="Operate"]')!;
    expect(operate.querySelector('[data-ring-status]')?.textContent).toBe(ACC_OVERVIEW_STAGE_NA);
    expect(operate.textContent).not.toContain('Blocked');
  });

  it('shows Development blockers and hub Deploy CTA when dev deployment is missing (#1917)', async () => {
    const lifecycle: AgentRowLifecycle = {
      stage: 'Evaluate',
      gates: [
        { stage: 'Build', env: null, passed: true },
        { stage: 'Evaluate', env: null, passed: true, evidence: { run_id: 'r1', dataset: 'pirate_core' } },
        { stage: 'Ship', env: null, passed: false },
        { stage: 'Operate', env: null, passed: false },
      ],
      blockers: [],
      next_action: { label: 'Deploy the agent', route: 'deployments' },
      loop: { closes: { done: false }, lap: 0 },
    };
    renderPage(
      'pirate-agent',
      [
        local('pirate-agent', { state: 'linked', lifecycle }),
        env('pirate-agent', 'dev', {
          state: 'missing',
          state_kind: 'missing',
          stage: 'Dev',
          you_can: ['view'],
          attention: 'Deployment missing in Cloud Run',
          lifecycle,
        }),
      ],
      {
        runs: [
          {
            run_id: 'r1',
            state: 'COMPLETED',
            engine: 'agents-cli',
            counts: { total: 5, passed: 5, failed: 0, errored: 0, infra_excluded: 0 },
            finished_at: '2026-11-27T11:37:37Z',
          },
        ] as unknown as EvalRunListDoc['runs'],
      },
    );
    expect(await stagesShown()).toEqual(['Build:done', 'Evaluate:current', 'Ship:open', 'Operate:open']);
    const card = document.getElementById('agent-life-cycle-card')!;
    expect(card.textContent).toContain('Next: Not deployed to Development');
    expect(card.textContent).toContain('Blocked: Not deployed to Development');
    expect(card.textContent).not.toContain('Staging');
    const nbaBtn = document.getElementById('agent-overview-nba')!;
    expect(nbaBtn.textContent).toContain('Deploy the agent');
    expect(nbaBtn.textContent).not.toContain(ACC_OVERVIEW_NBA_DEPLOY_FAILED);
    fireEvent.click(nbaBtn);
    expect(screen.getByTestId('where').textContent).toBe('/agents/pirate-agent/deployments?deploy=1&deployEnv=dev&spot=deployments%3Apromote');
  });

  it('offers no deploy or eval-run action in local Manager mode, and hides mutating CLI commands (#484)', async () => {
    setAccMode('manager');
    setSessionReadOnly(true);
    const shipLc = lc({
      stage: 'Ship',
      gates: [
        { stage: 'Build', env: null, passed: true },
        { stage: 'Evaluate', env: null, passed: true },
        { stage: 'Ship', env: 'dev', passed: true },
        { stage: 'Operate', env: 'prod', passed: false, blocker: 'not-deployed' },
      ],
      next_action: { label: accOverviewNbaDeploy('Production'), route: 'deployments', env: 'prod' },
    });
    renderPage('gear_advisor', [local('gear_advisor', { stage: 'Dev', lifecycle: shipLc }), env('gear_advisor', 'dev', { lifecycle: shipLc })], {
      runs: [
        { run_id: 'r1', state: 'COMPLETED', engine: 'agents-cli', counts: { total: 5, passed: 5, failed: 0, errored: 0, infra_excluded: 0 }, finished_at: '2026-11-01' },
      ] as unknown as EvalRunListDoc['runs'],
    });
    await stagesShown();
    const deployNba = document.getElementById('agent-overview-nba')!;
    expect(deployNba.textContent).toBe(ACC_OVERVIEW_NBA_VIEW);
    expect(document.getElementById('agent-nba-cmd')).toBeNull();
    fireEvent.click(deployNba);
    expect(screen.getByTestId('where').textContent).toBe('/agents/gear_advisor/deployments?spot=deployments%3Aprod');

    cleanup();
    renderPage('gear_advisor', [local('gear_advisor', { lifecycle: lc() })]);
    await stagesShown();
    const evalNba = document.getElementById('agent-overview-nba')!;
    expect(evalNba.textContent).toBe(ACC_OVERVIEW_NBA_VIEW_EVALS);
    expect(document.getElementById('agent-nba-cmd')).toBeNull();
    fireEvent.click(evalNba);
    expect(screen.getByTestId('where').textContent).toBe('/agents/gear_advisor/eval-runs');
  });

  it('offers no deploy or eval-run action on a remote host, and hides mutating CLI commands (#484)', async () => {
    setAccHostOverride('remote');
    const shipLc = lc({
      stage: 'Ship',
      gates: [
        { stage: 'Build', env: null, passed: true },
        { stage: 'Evaluate', env: null, passed: true },
        { stage: 'Ship', env: 'dev', passed: true },
        { stage: 'Operate', env: 'prod', passed: false, blocker: 'not-deployed' },
      ],
      next_action: { label: accOverviewNbaDeploy('Production'), route: 'deployments', env: 'prod' },
    });
    renderPage('gear_advisor', [local('gear_advisor', { stage: 'Dev', lifecycle: shipLc }), env('gear_advisor', 'dev', { lifecycle: shipLc })], {
      runs: [
        { run_id: 'r1', state: 'COMPLETED', engine: 'agents-cli', counts: { total: 5, passed: 5, failed: 0, errored: 0, infra_excluded: 0 }, finished_at: '2026-11-01' },
      ] as unknown as EvalRunListDoc['runs'],
    });
    await stagesShown();
    const deployNba = document.getElementById('agent-overview-nba')!;
    expect(deployNba.textContent).toBe(ACC_OVERVIEW_NBA_VIEW);
    expect(document.getElementById('agent-nba-cmd')).toBeNull();
    fireEvent.click(deployNba);
    expect(screen.getByTestId('where').textContent).toBe('/agents/gear_advisor/deployments?spot=deployments%3Aprod');

    cleanup();
    renderPage('gear_advisor', [local('gear_advisor', { lifecycle: lc() })]);
    await stagesShown();
    const evalNba = document.getElementById('agent-overview-nba')!;
    expect(evalNba.textContent).toBe(ACC_OVERVIEW_NBA_VIEW_EVALS);
    expect(document.getElementById('agent-nba-cmd')).toBeNull();

    cleanup();
    renderPage('gear_advisor', [
      local('gear_advisor', { lifecycle: shipLc }),
      env('gear_advisor', 'dev', { state: 'failed', state_kind: 'failed', lifecycle: shipLc }),
    ]);
    await stagesShown();
    expect(document.getElementById('agent-overview-nba')?.textContent).toBe(ACC_OVERVIEW_NBA_DEPLOY_FAILED);
    expect(document.getElementById('agent-nba-cmd')).toBeNull();
  });

  it('renders Register CTA and preserves display_name on registered-no-record Overview', async () => {
    renderPage('claims-triage-routing-agent-v2.1', [
      {
        agent: 'claims-triage-routing-agent-v2.1',
        display_name: 'Claims Triage & Routing Agent (v2.1)',
        env: 'dev',
        target: 'agent_runtime',
        where: 'acme-staging / us-central1',
        state: 'registered, no record',
        state_kind: 'unknown',
        you_can: ['view'],
        stage: 'Dev',
        url: 'projects/acme-staging/locations/us-central1/reasoningEngines/1234',
      },
    ]);
    await waitFor(() => expect(document.getElementById('adk-agent-overview-register')).toBeTruthy());
    expect(screen.getByRole('heading', { level: 1, name: 'Claims Triage & Routing Agent (v2.1)' })).toBeTruthy();
  });
});
