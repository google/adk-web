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
 * The Eval tab against a hub that serves route 11 (`/evals/runs`): every run comes from one list call with its
 * totals, a run's trials from its show call when it opens, a trial's trajectory from route 11c when it opens; the
 * fixture transport still answers from the fixture, and the route's notes, a 504 and the converter's incomplete
 * marker reach the page.
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { EvalRunsView } from '../../runs/EvalRunsView.tsx';
import { getAgentEvals, primeAgentEvals, agentEvalRunsKey } from '../../../../platform/evals/evalsSource.ts';
import { readHubRun } from '../../../../platform/evals/evalRunModel.ts';
import { PlatformQueryProvider } from '../../../../platform/query/index.ts';
import { buildModel } from '../../../../platform/evals/experimentStats.ts';
import { ADK_EXP_LOADING_TRIALS, ADK_PAGE_LOADING } from '../../../../copy.ts';
import { trialTrajectory } from '../ExperimentCase.tsx';
import { stoppedHelp } from '../ExperimentBits.tsx';
import { HubError } from '../../../../hub/index.ts';
import type { EvalRunDoc, EvalRunListDoc, EvalTrajectoryDoc, HubClient } from '../../../../hub/index.ts';
import { createFakeHubClient, HAS_OPTIONAL_MODULES } from '../../../../hub/testing/index.ts';
import { agentUrl } from '../../../../platform/core/__tests__/agentUrl.ts';

vi.mock('../../../../platform/core/runtimeScope.ts', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  listApps: () => Promise.resolve(['hub_agent']),
}));

const NO_METRICS: { name: string; producer: string; mean: number }[] = [];

const runDoc = (id: string, fingerprint: string, over: Record<string, unknown> = {}) => ({
  run_id: id,
  kind: 'inference_and_grade',
  state: 'COMPLETED',
  engine: 'harbor',
  experiment: `job-${id}`,
  display_name: `candidate ${id}`,
  created_at: '2026-09-03T07:11:45Z',
  source_path: `/artifacts/${id}`,
  agent: { name: 'hub_agent', framework: 'coding-agent', model: 'gemini-x' },
  dataset: { id: 'tb', name: 'tb' },
  metrics: NO_METRICS,
  counts: { total: 2, passed: 1, failed: 1, errored: 0, infra_excluded: 0 },
  usage: {},
  labels: { fingerprint },
  ...over,
});

const caseDoc = (id: string, score: number) => ({
  case_id: id,
  sample_index: 0,
  outcome: score ? 'pass' : 'fail',
  status: 'OK',
  trajectory_id: `harbor:j:${id}`,
  duration_seconds: 5,
  annotations: [{ key: 'metric/reward', producer: 'BENCHMARK_ORACLE', verdict: 'POSITIVE', score }],
});

const RUNS = [runDoc('r1', 'aaa', { labels: { fingerprint: 'aaa', baseline: 'true' } }), runDoc('r2', 'bbb', { conversion_incomplete: true, conversion_notes: ['2 trials had no result.json'] })];
const CASES: Record<string, ReturnType<typeof caseDoc>[]> = {
  r1: [caseDoc('fix-git', 1), caseDoc('regex', 0)],
  r2: [caseDoc('fix-git', 1), caseDoc('regex', 1)],
};

type Case = ReturnType<typeof caseDoc> | Record<string, unknown>;

let testHubClient: HubClient = createFakeHubClient();

function hubClient(
  over: {
    list?: () => Promise<EvalRunListDoc>;
    notes?: string[];
    runs?: ReturnType<typeof runDoc>[];
    cases?: Record<string, Case[]>;
    show?: (id: string) => Promise<EvalRunDoc> | undefined;
    trajectory?: () => Promise<EvalTrajectoryDoc>;
  } = {},
) {
  const runs = over.runs ?? RUNS;
  const cases = over.cases ?? CASES;
  const listEvalRuns = vi.fn(
    over.list ?? (() => Promise.resolve({ schema: 'eval-runs-list/v1', agent: 'hub_agent', runs, notes: over.notes ?? [] } as unknown as EvalRunListDoc)),
  );
  const getEvalRun = vi.fn(
    (_agent: string, id: string) =>
      over.show?.(id) ?? Promise.resolve({ schema: 'eval-runs-show/v1', run: runs.find((r) => r.run_id === id), cases: cases[id] ?? [], notes: [] } as unknown as EvalRunDoc),
  );
  const getEvalTrajectory = vi.fn(over.trajectory ?? (() => Promise.reject(new HubError('no trajectory', 404, 'x'))));
  const client = createFakeHubClient({ transport: 'http', listEvalRuns, getEvalRun, getEvalTrajectory } as Partial<HubClient>);
  testHubClient = client;
  return { listEvalRuns, getEvalRun, getEvalTrajectory };
}

const Where: React.FC = () => <output data-testid="where">{useLocation().search}</output>;
const where = () => new URLSearchParams(screen.getByTestId('where').textContent ?? '');

const renderAt = (search: string) =>
  render(
    <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[agentUrl('/eval-runs', search)]}>
        <EvalRunsView />
        <Where />
      </MemoryRouter>
    </PlatformQueryProvider>,
  );

const byId = (id: string) => document.getElementById(id);

afterEach(() => {
  cleanup();
  testHubClient = createFakeHubClient();
});

/** Run rows the list shows (a page of 25 at most). */
const shownRuns = () => document.querySelectorAll('[id^="adk-eval-exp-row-"]').length;

describe('Eval tab over the hub', () => {
  it('lists every run from one /evals/runs call and reads trials only for the runs Compare opens', async () => {
    const { listEvalRuns, getEvalRun } = hubClient();
    renderAt('app=hub_agent&experiment=tb');
    expect(await screen.findByText('candidate r1')).toBeTruthy();
    expect(listEvalRuns).toHaveBeenCalledWith('hub_agent', undefined, expect.anything());
    expect(getEvalRun).not.toHaveBeenCalled();
    // Baseline belongs to Compare and Saved experiments (eval-runs spec), never as a pill on a run row.
    expect(screen.queryByText('Baseline')).toBeNull();
    fireEvent.click(byId('adk-eval-exp-select-r1')!);
    fireEvent.click(byId('adk-eval-exp-select-r2')!);
    fireEvent.click(byId('adk-eval-exp-compare')!);
    expect(screen.getByRole('heading', { level: 1, name: 'Compare runs' })).toBeTruthy();
    await waitFor(() => expect(byId('adk-eval-exp-results-delta-r2')).toBeTruthy());
    expect(byId('adk-eval-exp-results-chip-base')?.textContent).toContain('candidate r1');
    expect(getEvalRun.mock.calls.map((c) => c[1]).sort()).toEqual(['r1', 'r2']);
  });

  it('shows a run row from its totals before its trials are read', async () => {
    hubClient({ runs: [runDoc('r1', 'aaa', { metrics: [{ name: 'reward', mean: 0.5 }], usage: { cost_usd: 3 } })] });
    renderAt('app=hub_agent&experiment=tb');
    const row = await screen.findByRole('row', { name: 'candidate r1' });
    expect(row.textContent).toContain('0.50');
    expect(row.textContent).toContain('$1.50');
  });

  it('says Stopped, never Running, for a run its runner stopped, with its counts in the help', async () => {
    const stopped = runDoc('r1', 'aaa', {
      state: 'STOPPED',
      labels: { fingerprint: 'aaa' },
      counts: { total: 10, passed: 3, failed: 1, errored: 1, infra_excluded: 0 },
    });
    const running = runDoc('r2', 'bbb', { state: 'RUNNING' });
    hubClient({ runs: [stopped, running] });
    renderAt('app=hub_agent&experiment=tb');
    const row = await screen.findByRole('row', { name: 'candidate r1' });
    expect(row.textContent).toContain('Stopped');
    expect(row.textContent).not.toContain('Running');
    expect(screen.getByRole('row', { name: 'candidate r2' }).textContent).toContain('Running');
    const model = buildModel((await getAgentEvals(testHubClient, 'hub_agent')).runs);
    expect(stoppedHelp(model.runs.find((e) => e.stopped)!)).toContain('4 completed, 1 errored, 5 pending');
  });

  it('keeps a stopped run out of the Running filter', async () => {
    hubClient({ runs: [runDoc('r1', 'aaa', { state: 'STOPPED', labels: { fingerprint: 'aaa' } }), runDoc('r2', 'bbb', { state: 'RUNNING' })] });
    renderAt('app=hub_agent&experiment=tb&status=running');
    expect(await screen.findByText('candidate r2')).toBeTruthy();
    expect(screen.queryByText('candidate r1')).toBeNull();
  });

  it('leaves pending out of the stopped help when every trial is accounted for', async () => {
    hubClient({ runs: [runDoc('r1', 'aaa', { state: 'STOPPED', labels: { fingerprint: 'aaa' }, counts: { total: 6, passed: 3, failed: 1, errored: 1, infra_excluded: 1 } })] });
    renderAt('app=hub_agent&experiment=tb');
    await screen.findByRole('row', { name: 'candidate r1' });
    const model = buildModel((await getAgentEvals(testHubClient, 'hub_agent')).runs);
    expect(stoppedHelp(model.runs.find((e) => e.stopped)!)).not.toContain('pending');
  });

  it('lists only stopped runs under the Stopped filter', async () => {
    hubClient({ runs: [runDoc('r1', 'aaa', { state: 'STOPPED', labels: { fingerprint: 'aaa' } }), runDoc('r2', 'bbb', { state: 'RUNNING' }), runDoc('r3', 'ccc')] });
    renderAt('app=hub_agent&experiment=tb&status=stopped');
    expect(await screen.findByText('candidate r1')).toBeTruthy();
    expect(screen.queryByText('candidate r2')).toBeNull();
    expect(screen.queryByText('candidate r3')).toBeNull();
  });

  it('shows Stopped status mark in the Run detail header for a STOPPED run', async () => {
    const stopped = runDoc('r1', 'aaa', {
      state: 'STOPPED',
      labels: { fingerprint: 'aaa' },
      counts: { total: 10, passed: 3, failed: 1, errored: 1, infra_excluded: 0 },
    });
    hubClient({ runs: [stopped] });
    renderAt('app=hub_agent&exp=r1&base=r1');
    await waitFor(() => expect(document.getElementById('adk-eval-exp-results-fact-status')?.textContent).toBe('Stopped'));
  });

  it('shows Errored state mark (not Fail verdict) in the Run detail header for an all-crashed run without a verdict', async () => {
    const crashed = runDoc('r1', 'aaa', {
      state: 'FAILED',
      verdict: undefined,
      labels: { fingerprint: 'aaa' },
      counts: { total: 4, passed: 0, failed: 0, errored: 4, agent_errors: 4, infra_excluded: 0 },
      error_rate: 1,
      error: 'All 4 trial(s) ended in AGENT_ERROR.',
    });
    hubClient({ runs: [crashed] });
    renderAt('app=hub_agent&exp=r1&base=r1');
    await waitFor(() => expect(document.getElementById('adk-eval-exp-results-fact-status')?.textContent).toBe('Errored'));
    expect(document.getElementById('adk-eval-exp-results-fact-errors')?.textContent).toContain('100%');
  });

  it('shows Errored header mark, judge error note, 0 of 4 Trials scored, and judge count alongside 0% agent error rate on run detail', async () => {
    const judgeErr = runDoc('r-judge', 'aaa', {
      state: 'COMPLETED',
      verdict: undefined,
      labels: { fingerprint: 'aaa' },
      metrics: [{ name: 'broken_judge', producer: 'EVALUATOR_MODEL', kind: 'llm_judge', direction: 'higher', threshold: null, mean: null, pass_rate: null }],
      counts: {
        total: 4,
        scheduled: 4,
        trajectories: 4,
        passed: 0,
        failed: 0,
        errored: 0,
        agent_errors: 0,
        graded: 0,
        judge_errors: 4,
        infra_excluded: 0,
      },
      error_rate: 0,
    });
    const unscoredCases = ['greeting', 'pirate_translate', 'simple_math', 'workspace_summary'].map((case_id) => ({
      case_id,
      sample_index: 0,
      outcome: 'scored' as const,
      status: 'OK' as const,
      trajectory_id: `eval:r-judge:${case_id}:0`,
      duration_seconds: 3.5,
      usage: { input_tokens: 800, output_tokens: 40, cost_usd: 0.004 },
      annotations: [{ key: 'metric/broken_judge', producer: 'EVALUATOR_MODEL', verdict: 'INFORMATIONAL', score: null, threshold: null, passed: null, comment: null }],
    }));
    hubClient({ runs: [judgeErr], cases: { 'r-judge': unscoredCases } });
    renderAt('app=hub_agent&exp=r-judge&base=r-judge');
    await waitFor(() => expect(document.getElementById('adk-eval-exp-results-fact-status')?.textContent).toBe('Errored'));
    const note = document.getElementById('adk-eval-exp-results-run-error');
    expect(note?.textContent).toContain('4 judge calls failed during grading');
    expect(note?.textContent).toContain('Error rate counts agent errors only');
    const trialsFact = document.getElementById('adk-eval-exp-results-fact-trials');
    expect(trialsFact?.textContent).toContain('0 of 4');
    const summaryText = document.body.textContent ?? '';
    expect(summaryText).toContain('0%');
    expect(summaryText).toContain('0 agent, 0 infra, 4 judge');
  });

  it('shows Finished status mark in the Run detail header for a no-criteria completed run (#2068)', async () => {
    const finished = runDoc('r-finished', 'aaa', {
      state: 'COMPLETED',
      verdict: undefined,
      labels: { fingerprint: 'aaa' },
      counts: {
        total: 4,
        scheduled: 4,
        trajectories: 4,
        passed: 0,
        failed: 0,
        errored: 0,
        agent_errors: 0,
        scored: 4,
        graded: 4,
        judge_errors: 0,
        infra_excluded: 0,
      },
      error_rate: 0,
    });
    hubClient({ runs: [finished] });
    renderAt('app=hub_agent&exp=r-finished&base=r-finished');
    await waitFor(() => expect(document.getElementById('adk-eval-exp-results-fact-status')?.textContent).toBe('Finished'));
  });

  it('enables Save when toggling Cases columns on single-run results and persists selection', async () => {
    const run = runDoc('r-cols', 'aaa', { state: 'COMPLETED' });
    hubClient({
      runs: [run],
      cases: {
        'r-cols': [
          {
            case_id: 'greeting',
            sample_index: 0,
            outcome: 'passed',
            status: 'OK',
            trajectory_id: 'eval:r-cols:greeting:0',
            duration_seconds: 1.5,
            usage: { input_tokens: 420, output_tokens: 30, cost_usd: 0.002 },
            annotations: [{ key: 'metric/reward', producer: 'BENCHMARK_ORACLE', verdict: 'PASS', score: 1, threshold: 0.8, passed: true, comment: null }],
          },
        ],
      },
    });
    renderAt('app=hub_agent&exp=r-cols&base=r-cols');
    await screen.findByText('greeting');
    fireEvent.click(byId('adk-eval-exp-results-cases-edit-cols')!);
    const save = byId('adk-eval-exp-results-cases-cols-dialog-save') as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.click(byId('adk-eval-exp-results-cases-cols-dialog-tokens')!);
    expect(save.disabled).toBe(false);
    fireEvent.click(save);
    await waitFor(() => expect(byId('adk-eval-exp-results-cases-cols-dialog-save')).toBeNull());
    expect(screen.getByText('Tokens / trial')).toBeTruthy();
  });

  it('leaves the cost blank when the list knows no tokens for a run', async () => {
    hubClient({ runs: [runDoc('r1', 'aaa', { usage: { input_tokens: 0, output_tokens: 0, cost_usd: 0 } })] });
    renderAt('app=hub_agent&experiment=tb');
    const row = await screen.findByRole('row', { name: 'candidate r1' });
    expect(row.textContent).not.toContain('$0');
  });

  it('shows one list with no tab row and marks an incomplete conversion', async () => {
    hubClient();
    renderAt('app=hub_agent&experiment=tb');
    await screen.findByText('candidate r2');
    expect(screen.queryByRole('group', { name: /runs|experiments/i })).toBeNull();
    expect(document.querySelectorAll('[data-incomplete]')).toHaveLength(1);
  });

  it('shows the route notes beside the runs and when there are none', async () => {
    const note = 'holds more than 50000 objects; point at a single job folder';
    hubClient({ notes: [note] });
    renderAt('app=hub_agent&experiment=tb');
    expect(await screen.findByText(note)).toBeTruthy();
    cleanup();
    hubClient({
      list: () => Promise.resolve({ schema: 'eval-runs-list/v1', agent: 'hub_agent', runs: [], notes: [note] } as EvalRunListDoc),
    });
    renderAt('app=hub_agent&experiment=tb');
    expect(await screen.findByText(note)).toBeTruthy();
  });

  it('shows the skeleton instead of the first eval, with no loading words, then the 504 message', async () => {
    const pending: ((e: Error) => void)[] = [];
    hubClient({ list: () => new Promise((_, reject) => pending.push(reject)) });
    renderAt('app=hub_agent&experiment=tb');
    await waitFor(() => expect(document.querySelector('[data-page-loading]')).toBeTruthy());
    expect(screen.queryByText(/Reading eval runs/)).toBeNull();
    expect(screen.queryByText('Run your first evaluation')).toBeNull();
    pending.forEach((fail) => fail(new HubError('command timed out', 504, 'command_timeout')));
    expect(await screen.findByText(/took too long/)).toBeTruthy();
    await waitFor(() => expect(document.querySelector('[data-page-loading]')).toBeNull());
    expect(screen.queryByText('Run your first evaluation')).toBeNull();
  });

  it('puts the 504 message on the list with a retry', async () => {
    hubClient({ list: () => Promise.reject(new HubError('command timed out', 504, 'command_timeout')) });
    renderAt('app=hub_agent&experiment=tb');
    expect(await screen.findByText(/took too long/)).toBeTruthy();
  });

  it.skipIf(!HAS_OPTIONAL_MODULES)('keeps the fixture transport on the fixture', async () => {
    const listEvalRuns = vi.fn();
    const hub = createFakeHubClient({ listEvalRuns } as Partial<HubClient>);
    testHubClient = hub;
    const evals = await getAgentEvals(hub, 'reference_harness');
    expect(evals.runs.length).toBeGreaterThan(0);
    expect(listEvalRuns).not.toHaveBeenCalled();
  });

  it('opens an old ?tab=runs, or a ?run= or ?compare= that names no run, on All runs, and reads no run one by one', async () => {
    for (const search of ['app=hub_agent&tab=runs', 'app=hub_agent&run=adkweb:hub_agent/r1', 'app=hub_agent&compare=a,b']) {
      const { listEvalRuns, getEvalRun } = hubClient();
      renderAt(search);
      await waitFor(() => expect(shownRuns()).toBe(2));
      expect(screen.getByRole('heading', { level: 1, name: 'Evaluations' })).toBeTruthy();
      expect(listEvalRuns).toHaveBeenCalled();
      expect(getEvalRun).not.toHaveBeenCalled();
      await waitFor(() => expect(where().has('run') || where().has('compare')).toBe(false));
      expect(where().has('exp')).toBe(false);
      cleanup();
    }
  });

  it('rewrites an old ?run= to that run and opens it', async () => {
    hubClient();
    renderAt('app=hub_agent&run=r2');
    await waitFor(() => expect(where().get('exp')).toBe('r2'));
    expect(where().has('run')).toBe(false);
    expect(await screen.findByRole('heading', { level: 1, name: 'candidate r2' })).toBeTruthy();
  });

  it('rewrites an old ?compare=A,B to both runs with A as the baseline', async () => {
    hubClient();
    renderAt('app=hub_agent&compare=r1,r2');
    await waitFor(() => expect(where().get('exp')).toBe('r1,r2'));
    expect(where().get('base')).toBe('r1');
    expect(where().has('compare')).toBe(false);
    expect(await screen.findByRole('heading', { level: 1, name: 'Compare runs' })).toBeTruthy();
  });

  it('waits for the live list before giving up on an old ?run= the kept list lacks', async () => {
    let resolve: (d: EvalRunListDoc) => void = () => {};
    hubClient({ list: () => new Promise<EvalRunListDoc>((r) => (resolve = r)) });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const list = (runs: unknown[]) => ({ schema: 'eval-runs-list/v1', agent: 'hub_agent', runs, notes: [] }) as unknown as EvalRunListDoc;
    primeAgentEvals(client, testHubClient, 'hub_agent', list([RUNS[0]]), Date.now() - 600_000);
    render(
      <PlatformQueryProvider client={testHubClient} queryClient={client}>
        <MemoryRouter initialEntries={['/agents/hub_agent/eval-runs?run=r2']}>
          <EvalRunsView />
          <Where />
        </MemoryRouter>
      </PlatformQueryProvider>,
    );
    await waitFor(() => expect(shownRuns()).toBe(1));
    expect(where().get('run')).toBe('r2');
    resolve(list(RUNS));
    await waitFor(() => expect(where().get('exp')).toBe('r2'));
    expect(where().has('run')).toBe(false);
  });

  it('pages a dataset of many runs and narrows them by search and filters in the URL', async () => {
    const runs = Array.from({ length: 30 }, (_, i) =>
      runDoc(`r${i}`, `f${i}`, { agent: { name: 'hub_agent', framework: i % 2 ? 'claude-code' : 'coding-agent', model: 'gemini-x' }, state: i === 3 ? 'RUNNING' : 'COMPLETED' }),
    );
    const { getEvalRun } = hubClient({ runs, cases: {} });
    renderAt('app=hub_agent&experiment=tb');
    await screen.findByText('candidate r29');
    expect(byId('adk-eval-exp-set-tb-count')?.textContent).toBe('3030 runs');
    expect(document.querySelectorAll('[id^="adk-eval-exp-row-"]')).toHaveLength(25);
    fireEvent.click(screen.getByText('Show more'));
    expect(document.querySelectorAll('[id^="adk-eval-exp-row-"]')).toHaveLength(30);
    expect(getEvalRun).not.toHaveBeenCalled();
    cleanup();

    renderAt('app=hub_agent&experiment=tb&harnessName=claude-code&q=r1');
    await screen.findByText('candidate r19');
    // r1, r11, r13 ... r19: the odd runs whose name holds "r1". The header count shows the matching rows.
    expect(shownRuns()).toBe(6);
    expect(byId('adk-eval-exp-set-tb-count')?.textContent).toBe('66 runs');
    expect(byId('adk-eval-exp-table-tb-filter-run-harness')?.getAttribute('aria-label')).toBe('Filter by Harness: claude-code');
    cleanup();

    renderAt('app=hub_agent&experiment=tb&status=running');
    await screen.findByText('candidate r3');
    expect(shownRuns()).toBe(1);
    // The Status header filter holds the URL's pick; Clear in its menu shows every run again.
    fireEvent.click(byId('adk-eval-exp-table-tb-filter-status')!);
    fireEvent.click(await screen.findByText('Clear'));
    await waitFor(() => expect(shownRuns()).toBe(25));
  });

  it('narrows the runs by score, cost, tokens and start day, kept in the URL', async () => {
    // r0 to r9: score i / 10, cost $0.1 a trial and 1,000 tokens a trial times i + 1, started on day i + 1.
    const runs = Array.from({ length: 10 }, (_, i) =>
      runDoc(`r${i}`, `f${i}`, {
        created_at: `2026-10-${String(i + 1).padStart(2, '0')}T08:00:00Z`,
        metrics: [{ name: 'reward', producer: 'BENCHMARK_ORACLE', mean: i / 10 }],
        counts: { total: 2, passed: 1, failed: 1, errored: 0, infra_excluded: 0 },
        usage: { input_tokens: 1500 * (i + 1), output_tokens: 500 * (i + 1), cost_usd: 0.2 * (i + 1) },
      }),
    );
    const { getEvalRun } = hubClient({ runs, cases: {} });
    renderAt('app=hub_agent&experiment=tb&score=..0.25');
    await screen.findByText('candidate r0');
    expect(shownRuns()).toBe(3);
    // No "More filters" pill or range fields above the table; a shared link's ranges still apply.
    expect(byId('adk-eval-exp-filter-more')).toBeNull();
    expect(byId('adk-eval-exp-ranges')).toBeNull();
    cleanup();

    renderAt('app=hub_agent&experiment=tb&cost=0.25..0.45&tokens=..4000&started=2026-10-03..');
    await screen.findByText('candidate r3');
    // r2 ($0.3, 3,000 tokens, Oct 3) and r3 ($0.4, 4,000 tokens, Oct 4).
    expect(shownRuns()).toBe(2);
    expect(getEvalRun).not.toHaveBeenCalled();
  });

  it('reads one task across runs on demand and opens a run at that task', async () => {
    const runs = [runDoc('r1', 'aaa'), runDoc('r2', 'bbb', { created_at: '2026-09-04T07:11:45Z' }), runDoc('r3', 'ccc', { dataset: { id: 'other', name: 'other' } })];
    const cases = { r1: [caseDoc('fix-git', 1), caseDoc('regex', 0)], r2: [caseDoc('regex', 1)], r3: [caseDoc('fix-git', 0)] };
    const { getEvalRun } = hubClient({ runs, cases });
    renderAt('app=hub_agent&exp=r1&base=r1&case=fix-git');
    fireEvent.click(await screen.findByRole('button', { name: 'This case across runs' }, { timeout: 5000 }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Case fix-git' })).toBeTruthy();
    // The case's dataset narrows the runs read: r1 and r2 of tb, not r3.
    await waitFor(() => expect(byId('adk-eval-exp-task-summary')?.textContent).toBe('1 of 2 runs read ran this case, mean score 1.00'));
    expect(getEvalRun.mock.calls.map((c) => c[1]).sort()).toEqual(['r1', 'r2']);
    expect(byId('adk-eval-exp-task-row-r2')).toBeNull();
    fireEvent.click(byId('adk-eval-exp-task-row-r1')!);
    expect(screen.getByRole('heading', { level: 1, name: 'fix-git' })).toBeTruthy();
    expect(byId('adk-eval-exp-case-header')).toBeTruthy();
    cleanup();

    // Every dataset, a page at a time: the newest run first.
    getEvalRun.mockClear();
    renderAt('app=hub_agent&task=fix-git');
    await waitFor(() => expect(byId('adk-eval-exp-task-summary')?.textContent).toBe('2 of 3 runs read ran this case, mean score 0.50'));
    expect(screen.getByText('Dataset')).toBeTruthy();
    expect(byId('adk-eval-exp-task-more')).toBeNull();
  });

  it('reads the task view a page at a time and starts over when the task or the filters change', async () => {
    const runs = Array.from({ length: 30 }, (_, i) => runDoc(`r${i}`, `f${i}`));
    const cases = Object.fromEntries(runs.map((r) => [r.run_id, [caseDoc('fix-git', 1)]]));
    hubClient({ runs, cases });
    renderAt('app=hub_agent&task=fix-git');
    await waitFor(() => expect(byId('adk-eval-exp-task-summary')?.textContent).toBe('25 of 25 runs read ran this case, mean score 1.00'));
    fireEvent.click(byId('adk-eval-exp-task-more')!);
    await waitFor(() => expect(byId('adk-eval-exp-task-summary')?.textContent).toBe('30 of 30 runs read ran this case, mean score 1.00'));

    // Open one run at the task, then the task across runs again: its dataset now narrows the list.
    fireEvent.click(byId('adk-eval-exp-task-row-r0')!);
    fireEvent.click(await screen.findByRole('button', { name: 'This case across runs' }, { timeout: 5000 }));
    await waitFor(() => expect(byId('adk-eval-exp-task-summary')?.textContent).toBe('25 of 25 runs read ran this case, mean score 1.00'));
  });

  it('says when an opened run cannot read its trials, with a retry, and keeps the list', async () => {
    const show = (id: string) => (id === 'r2' ? Promise.reject(new HubError('boom', 500, 'x')) : undefined);
    hubClient({ show });
    renderAt('app=hub_agent&exp=r2&base=r2');
    expect(await screen.findByText('Couldn’t read this run’s trials: boom', {}, { timeout: 5000 })).toBeTruthy();
    cleanup();
    renderAt('app=hub_agent&experiment=tb');
    expect(await screen.findByText('candidate r1')).toBeTruthy();
    expect(screen.getByText('candidate r2')).toBeTruthy();
  });

  it('shows loading and never the empty state while experiment list or run trials reads are pending', async () => {
    let releaseList: (doc: EvalRunListDoc) => void = () => {};
    hubClient({ list: () => new Promise<EvalRunListDoc>((r) => (releaseList = r)) });
    const listClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    // Seed run count > 0 so EvalRunsView delegates to useExperimentsView while full runs query is still pending.
    listClient.setQueryData(agentEvalRunsKey('hub_agent', null), { count: 1, notes: [] });
    render(
      <PlatformQueryProvider client={testHubClient} queryClient={listClient}>
        <MemoryRouter initialEntries={[agentUrl('/eval-runs', 'app=hub_agent')]}>
          <EvalRunsView />
        </MemoryRouter>
      </PlatformQueryProvider>,
    );

    await waitFor(() =>
      expect(document.querySelector('[data-async-surface="adk-eval-exp"][data-async-state="loading"]')).toBeTruthy(),
    );
    expect(byId('adk-eval-exp-loading')).toBeTruthy();
    expect(screen.getByText(ADK_PAGE_LOADING)).toBeTruthy();
    expect(document.querySelector('[data-acc-empty]')).toBeNull();
    expect(byId('adk-eval-exp-empty')).toBeNull();

    releaseList({ schema: 'eval-runs-list/v1', agent: 'hub_agent', runs: RUNS, notes: [] } as unknown as EvalRunListDoc);
    expect(await screen.findByText('candidate r1')).toBeTruthy();

    cleanup();

    let releaseTrials: (doc: EvalRunDoc) => void = () => {};
    hubClient({
      show: () => new Promise<EvalRunDoc>((r) => (releaseTrials = r)),
    });
    renderAt('app=hub_agent&exp=r2&base=r2');

    await waitFor(() =>
      expect(document.querySelector('[data-async-surface="adk-eval-exp-trials"][data-async-state="loading"]')).toBeTruthy(),
    );
    expect(byId('adk-eval-exp-trials-loading')).toBeTruthy();
    expect(screen.getByLabelText(ADK_EXP_LOADING_TRIALS)).toBeTruthy();
    expect(document.querySelector('[data-acc-empty]')).toBeNull();
    expect(byId('adk-eval-exp-empty')).toBeNull();

    releaseTrials({ schema: 'eval-runs-show/v1', run: RUNS[1], cases: CASES.r2, notes: [] } as unknown as EvalRunDoc);
    expect(await screen.findByText('fix-git')).toBeTruthy();
  });

  it('opens a trial trajectory from route 11c as a step tree with the Langfuse trace', async () => {
    const atif = {
      schema_version: 'ATIF-v1.7',
      session_id: 's',
      agent: { name: 'claude-code', version: '1', model_name: 'claude' },
      steps: [
        { step_id: 1, source: 'user', message: 'Fix the build', timestamp: '2026-09-03T07:11:45Z' },
        {
          step_id: 2,
          source: 'agent',
          message: 'Running make',
          timestamp: '2026-09-03T07:11:50Z',
          tool_calls: [{ tool_call_id: 'c1', function_name: 'Bash', arguments: { command: 'make' } }],
          observation: { results: [{ source_call_id: 'c1', content: 'ok' }] },
          metrics: { prompt_tokens: 100, completion_tokens: 5, cost_usd: 0.01 },
        },
      ],
    };
    const { getEvalTrajectory } = hubClient({
      trajectory: () =>
        Promise.resolve({
          schema: 'eval-trajectory/v1',
          run_id: 'r1',
          trajectory_id: 'harbor:j:fix-git',
          format: 'atif',
          trajectory: atif,
          details: { langfuse_trace_id: 'lf-123' },
          notes: [],
        }),
    });
    renderAt('app=hub_agent&exp=r1&base=r1&case=fix-git');
    expect(await screen.findByText('Langfuse trace lf-123')).toBeTruthy();
    expect(getEvalTrajectory).toHaveBeenCalledWith('hub_agent', 'r1', 'harbor:j:fix-git', undefined, expect.anything());
    expect(byId('adk-eval-exp-case-view')).toBeTruthy();
  });

  it('hides the final message of a trial that has neither an output nor steps', async () => {
    hubClient();
    renderAt('app=hub_agent&exp=r1&base=r1&case=fix-git');
    expect(await screen.findByText('Reading the trajectory.', {}, { timeout: 5000 })).toBeTruthy();
    expect(byId('adk-eval-exp-case-output')).toBeNull();
    expect(screen.queryByText('Final message')).toBeNull();
  });

  it.skipIf(!HAS_OPTIONAL_MODULES)('draws the trial’s inline steps when the route has no trajectory or fails', async () => {
    const [run] = (await getAgentEvals(testHubClient, 'reference_harness')).runs.filter((b) => b.trials.some((t) => t.steps?.length));
    const trial = run.trials.find((t) => t.steps?.length)!;
    const exp = buildModel([run]).runs.find((e) => e.trials.includes(trial))!;
    const doc = { schema: 'eval-trajectory/v1', run_id: 'r', trajectory_id: trial.trajectory_id, format: null, trajectory: null, notes: [] } as EvalTrajectoryDoc;
    expect(trialTrajectory(doc, exp, trial)?.steps).toHaveLength(trial.steps!.length);
    expect(trialTrajectory(undefined, exp, trial)?.steps).toHaveLength(trial.steps!.length);
    expect(trialTrajectory(doc, exp, { ...trial, steps: undefined })).toBeNull();
  });

  it('scores only grader annotations, falls back to passed, maps comments and sets judge errors aside', async () => {
    const ann = (key: string, producer: string, verdict: string, extra: Record<string, unknown> = {}) => ({ key, producer, verdict, ...extra });
    hubClient({
      runs: [RUNS[0]],
      cases: {
        r1: [
          {
            ...caseDoc('a', 1),
            annotations: [
              ann('metric/rule', 'DETERMINISTIC_RULE', 'NEGATIVE', { score: null, passed: false, comment: 'no match' }),
              ann('metric/graded', 'EVALUATOR_MODEL', 'POSITIVE', { score: 0.4 }),
              ann('note', 'HUMAN', 'POSITIVE', { score: 1 }),
              ann('info', 'EVALUATOR_MODEL', 'INFORMATIONAL', { score: 1 }),
            ],
          },
          { ...caseDoc('b', 0), status: 'JUDGE_ERROR', error: 'judge said no', annotations: [] },
        ],
      },
    });
    const bundle = await readHubRun(testHubClient, 'hub_agent', 'r1');
    const [a, b] = bundle.trials;
    expect(a.rewards).toEqual({ rule: 0, graded: 0.4 });
    expect(a.comments).toEqual({ rule: 'no match' });
    expect(b.exception).toBeNull();
    expect(b.excluded).toBe('judge said no');
  });

  it('keeps distinct runs separate even when they share a job, candidate and dataset (no implicit union)', async () => {
    const same = [runDoc('r1', 'aaa', { experiment: 'job' }), runDoc('r2', 'aaa', { experiment: 'job', state: 'RUNNING', conversion_incomplete: true, conversion_notes: ['gap'] })];
    hubClient({ runs: same, cases: { r1: [caseDoc('x', 1)], r2: [caseDoc('y', 1)] } });
    const model = buildModel((await getAgentEvals(testHubClient, 'hub_agent')).runs);
    expect(model.runs).toHaveLength(2);
    expect(model.byId.get('r2')).toMatchObject({ finished: false, incomplete: true, conversionNotes: ['gap'] });
  });

  it('labels Substrate bundles, surfaces candidate config diffs, shows all non-headline criteria, and leaves unscored agent errors out of Trials scored (#210, #211, #212, #213)', async () => {
    const subRuns = [
      runDoc('sub-base', 'fp-base', {
        source: 'substrate',
        experiment: 'customer-support-eval',
        display_name: 'baseline',
        source_path: '/tmp/substrate-quality/customer-support-eval',
        agent: {
          name: 'support_agent',
          framework: 'langgraph',
          model: 'gemini-2.5-flash',
          config: {
            name: 'langgraph',
            model_name: 'gemini-2.5-flash',
            kwargs: { temperature: 0.2 },
            skills: ['refund-policy'],
            mcp_servers: ['crm'],
            env: ['CRM_URL'],
          },
        },
        labels: { fingerprint: 'fp-base', baseline: 'true', source: 'substrate' },
      }),
      runDoc('sub-cand', 'fp-cand', {
        source: 'substrate',
        experiment: 'customer-support-eval',
        display_name: 'challenger',
        source_path: '/tmp/substrate-quality/customer-support-eval',
        agent: {
          name: 'support_agent',
          framework: 'langgraph',
          model: 'gemini-2.5-pro',
          config: {
            name: 'langgraph',
            model_name: 'gemini-2.5-pro',
            kwargs: { temperature: 0.0 },
            extra_instructions: ['Always verify order id first'],
            skills: ['refund-policy', 'exchange-policy'],
            mcp_servers: ['crm', 'inventory'],
            env: ['CRM_URL', 'INVENTORY_URL'],
          },
        },
        labels: { fingerprint: 'fp-cand', source: 'substrate' },
      }),
    ];
    const metricAnns = (r: number) => [
      { key: 'metric/reward', producer: 'EVALUATOR_MODEL', verdict: 'POSITIVE', score: r },
      { key: 'metric/policy_accuracy', producer: 'EVALUATOR_MODEL', verdict: 'INFORMATIONAL', score: r },
      { key: 'metric/resolution', producer: 'EVALUATOR_MODEL', verdict: 'INFORMATIONAL', score: r },
      { key: 'metric/tone', producer: 'EVALUATOR_MODEL', verdict: 'INFORMATIONAL', score: r },
      { key: 'metric/tool_use', producer: 'EVALUATOR_MODEL', verdict: 'INFORMATIONAL', score: r },
    ];
    hubClient({
      runs: subRuns,
      cases: {
        'sub-base': [
          { ...caseDoc('c1', 1), annotations: metricAnns(1) },
          { ...caseDoc('c2', 0), status: 'AGENT_ERROR', error: 'AgentTimeoutError', annotations: [] },
        ],
        'sub-cand': [
          { ...caseDoc('c1', 1), annotations: metricAnns(1) },
          { ...caseDoc('c2', 1), annotations: metricAnns(1) },
        ],
      },
    });
    const baseId = 'sub-base';
    const candId = 'sub-cand';
    renderAt(`app=hub_agent&exp=${baseId}&base=${baseId}`);
    expect(await screen.findByRole('heading', { level: 1, name: 'baseline' })).toBeTruthy();
    expect(byId('adk-eval-exp-results-fact-trials')?.textContent).toContain('1 of 2');
    // The score tile does not repeat the source, and the header draws no About menu.
    expect(byId('adk-eval-exp-results-tile-score')?.textContent).not.toContain('Substrate');
    expect(byId('adk-eval-runs-more')).toBeNull();

    cleanup();
    renderAt(`app=hub_agent&exp=${baseId},${candId}&base=${baseId}`);
    await screen.findByRole('heading', { level: 1, name: 'Compare runs' });
    expect(byId('adk-eval-exp-results-sum-crit-policy_accuracy')).toBeTruthy();
    expect(byId('adk-eval-exp-results-sum-crit-resolution')).toBeTruthy();
    expect(byId('adk-eval-exp-results-sum-crit-tone')).toBeTruthy();
    expect(byId('adk-eval-exp-results-sum-crit-tool_use')).toBeTruthy();
    expect(screen.queryByText(/0 changed/)).toBeNull();
    // Each run's column says what changed at its Configuration title, then lists only those settings.
    expect(screen.getAllByText(/6 changed/)).toHaveLength(2);
    expect(document.querySelectorAll('[data-config-key="extra_instructions"]')).toHaveLength(2);
  });
});

describe('progress chart over the hub', () => {
  const widthDesc = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
  beforeEach(() => Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 900 }));
  afterEach(() => {
    if (widthDesc) Object.defineProperty(HTMLElement.prototype, 'clientWidth', widthDesc);
  });

  // r0 to r3 on agent-a (0.2, 0.5, 0.4, 0.7) and r4 on agent-b (0.9), a day apart.
  const scores = [0.2, 0.5, 0.4, 0.7, 0.9];
  const runs = scores.map((mean, i) =>
    runDoc(`r${i}`, `f${i}`, {
      created_at: `2026-10-0${i + 1}T12:00:00Z`,
      agent: { name: 'hub_agent', framework: i === 4 ? 'agent-b' : 'agent-a', model: 'm1' },
      metrics: [{ name: 'reward', producer: 'BENCHMARK_ORACLE', mean }],
    }),
  );
  const points = () => [...document.querySelectorAll('[id^="adk-eval-exp-climb-point-"]')];
  // The run's day where the test runs: noon UTC is the same day from UTC-12 to UTC+11, this covers the rest.
  const day = (i: number) => new Date(runs[i].created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const ticks = (axis: 'x' | 'y') => [...byId(`adk-eval-exp-climb-${axis}-ticks`)!.querySelectorAll('text')].map((t) => t.textContent);

  it('plots each run over time with the best so far, names a run on hover and opens it on click', async () => {
    hubClient({ runs, cases: { r1: [caseDoc('fix-git', 1)] } });
    renderAt('app=hub_agent&experiment=tb');
    await screen.findByText('candidate r0');
    expect(points()).toHaveLength(5);
    expect(document.querySelectorAll('[data-record]')).toHaveLength(4);
    expect(byId('adk-eval-exp-climb-trend')?.getAttribute('d')).toBeTruthy();
    expect(byId('adk-eval-exp-climb-best')?.textContent).toBe('Best 0.90');
    const captionEl = () => document.querySelector('#adk-eval-exp-climb-card [data-sdk-part="chart-card-caption"]');
    expect(captionEl()?.textContent).toBe('');
    expect(byId('adk-eval-exp-climb-card-title')?.textContent).toBe('reward');
    expect(byId('adk-eval-exp-climb-section')?.textContent).toContain('5 runs');
    expect(ticks('x').every((t) => /^Oct \d+$/.test(t!))).toBe(true);
    const r1 = byId('adk-eval-exp-climb-point-r1')!;
    expect(r1).toBeTruthy();
    fireEvent.mouseEnter(r1);
    expect(captionEl()?.textContent).toMatch(new RegExp(`^candidate r1, ${day(1)}.*: reward 0\\.50$`));
    fireEvent.click(r1);
    expect(await screen.findByRole('heading', { level: 1, name: 'candidate r1' })).toBeTruthy();
  });

  it('narrows to one candidate, kept in the URL', async () => {
    hubClient({ runs, cases: {} });
    renderAt('app=hub_agent&experiment=tb');
    await screen.findByText('candidate r0');
    fireEvent.click(byId('adk-eval-exp-climb-candidate')!);
    const menu = await screen.findByRole('listbox');
    expect(within(menu).getByText('1 run')).toBeTruthy();
    fireEvent.click(within(menu).getByText('agent-a / m1'));
    expect(points()).toHaveLength(4);
    expect(byId('adk-eval-exp-climb-best')?.textContent).toBe('Best 0.70');
    // The list below keeps every run.
    expect(shownRuns()).toBe(5);
    cleanup();

    renderAt('app=hub_agent&experiment=tb&climb=agent-b / m1');
    await screen.findByText('candidate r0');
    expect(points()).toHaveLength(1);
  });

  it('moves between runs with the arrow keys and opens one with Enter', async () => {
    hubClient({ runs, cases: {} });
    renderAt('app=hub_agent&experiment=tb');
    await screen.findByText('candidate r0');
    const plot = document.querySelector<HTMLElement>('#adk-eval-exp-climb-card [data-sdk-part="chart-card-plot"]')!;
    const captionEl = () => document.querySelector('#adk-eval-exp-climb-card [data-sdk-part="chart-card-caption"]');
    // The first press lands on the newest run.
    fireEvent.keyDown(plot, { key: 'ArrowLeft' });
    expect(captionEl()?.textContent).toMatch(/^candidate r4, .*: reward 0\.90$/);
    fireEvent.keyDown(plot, { key: 'ArrowLeft' });
    expect(captionEl()?.textContent).toMatch(/^candidate r3, /);
    fireEvent.keyDown(plot, { key: 'Home' });
    fireEvent.keyDown(plot, { key: 'Enter' });
    expect(await screen.findByRole('heading', { level: 1, name: 'candidate r0' })).toBeTruthy();
  });

  it('drops a picked candidate from the URL once the filters leave it out', async () => {
    hubClient({ runs, cases: {} });
    renderAt('app=hub_agent&experiment=tb&harnessName=agent-a&climb=agent-b / m1');
    await screen.findByText('candidate r0');
    expect(points()).toHaveLength(4);
    fireEvent.click(byId('adk-eval-exp-table-tb-filter-run-harness')!);
    fireEvent.click(within(await screen.findByRole('menu')).getByText('Clear'));
    await waitFor(() => expect(points()).toHaveLength(5));
  });

  it('labels the time axis with the hour when every run is on one day', async () => {
    const sameDay = runs.slice(0, 3).map((r, i) => ({ ...r, created_at: `2026-10-01T1${i}:00:00Z` }));
    hubClient({ runs: sameDay, cases: {} });
    renderAt('app=hub_agent&experiment=tb');
    await screen.findByText('candidate r0');
    const x = ticks('x');
    expect(x.length).toBeGreaterThan(1);
    expect(x.every((t) => /\d:\d\d/.test(t!) && !/Oct/.test(t!))).toBe(true);
  });

  it('scales the score axis past 1 for a score above 1', async () => {
    const big = runs.slice(0, 3).map((r, i) => ({ ...r, metrics: [{ name: 'reward', producer: 'BENCHMARK_ORACLE', mean: [2.5, 4, 3][i] }] }));
    hubClient({ runs: big, cases: {} });
    renderAt('app=hub_agent&experiment=tb');
    await screen.findByText('candidate r0');
    expect(ticks('y')).toEqual(['0', '1', '2', '3', '4']);
    expect(byId('adk-eval-exp-climb-best')?.textContent).toBe('Best 4.00');
  });

  it('follows the list filters, plots at two runs, and shows a preliminary card below two', async () => {
    hubClient({ runs, cases: {} });
    renderAt('app=hub_agent&experiment=tb&score=0.6..');
    await screen.findByText('candidate r3');
    expect(points()).toHaveLength(2);
    cleanup();

    renderAt('app=hub_agent&experiment=tb&score=0.8..');
    await screen.findByText('candidate r4');
    expect(byId('adk-eval-exp-climb-empty')?.textContent).toContain('Fewer than 2 runs match the current filters.');
    const clearBtn = byId('adk-eval-exp-climb-clear');
    expect(clearBtn).toBeTruthy();
    fireEvent.click(clearBtn!);
    await waitFor(() => expect(points()).toHaveLength(5));
  });

  it('shows a calm preliminary card when only one completed scored run exists', async () => {
    hubClient({ runs: runs.slice(0, 1), cases: {} });
    renderAt('app=hub_agent&experiment=tb');
    await screen.findByText('candidate r0');
    expect(byId('adk-eval-exp-climb-empty')?.textContent).toContain(
      '1 completed run on this dataset. Run another eval to track trends over time.',
    );
    expect(byId('adk-eval-exp-climb-clear')).toBeNull();
  });

  it('spaces two runs horizontally when they share an identical start timestamp', async () => {
    const sameTs = runs.slice(0, 2).map((r) => ({ ...r, created_at: '2026-10-01T12:00:00Z' }));
    hubClient({ runs: sameTs, cases: {} });
    renderAt('app=hub_agent&experiment=tb');
    await screen.findByText('candidate r0');
    const circles = [...byId('adk-eval-exp-climb-chart')!.querySelectorAll('circle')].map((c) => Number(c.getAttribute('cx')));
    expect(circles).toHaveLength(2);
    expect(circles[1]).toBeGreaterThan(circles[0]);
  });

  it('keeps multi-metric chart header quiet at rest without dataset name and isolates on legend click', async () => {
    const multiRuns = runs.slice(0, 3).map((r, i) => ({
      ...r,
      metrics: [
        { name: 'reward', producer: 'BENCHMARK_ORACLE', mean: [0.4, 0.7, 0.9][i] },
        { name: 'tool_accuracy', producer: 'BENCHMARK_ORACLE', mean: [0.6, 0.8, 0.95][i] },
      ],
    }));
    hubClient({ runs: multiRuns, cases: {} });
    renderAt('app=hub_agent&experiment=tb');
    await screen.findByText('candidate r0');

    const cardTitle = byId('adk-eval-exp-climb-card-title');
    expect(cardTitle?.textContent).toBe('Score over time');
    expect(cardTitle?.querySelector('.sr-only')?.textContent).toBe('Score over time');
    expect(cardTitle?.textContent).not.toContain('tb');
    const captionEl = document.querySelector('#adk-eval-exp-climb-card [data-sdk-part="chart-card-caption"]');
    expect(captionEl?.textContent).toBe('');

    const legendGroup = screen.getByRole('group', { name: 'Score over time' });
    const rewardBtn = within(legendGroup).getByRole('button', { name: 'reward' });
    fireEvent.click(rewardBtn);
    expect(byId('adk-eval-exp-climb-card-title')?.textContent).toBe('reward');
    expect(rewardBtn.getAttribute('aria-pressed')).toBe('true');

    fireEvent.click(within(legendGroup).getByRole('button', { name: 'All metrics' }));
    expect(byId('adk-eval-exp-climb-card-title')?.querySelector('.sr-only')?.textContent).toBe('Score over time');
  });

  it('includes a non-zero lower scale bound on the y-axis ticks and baseline', async () => {
    const likert = runs.slice(0, 3).map((r, i) => ({
      ...r,
      metrics: [{ name: 'helpfulness', producer: 'EVALUATOR_MODEL', direction: 'higher', scale: [1, 5] as [number, number], mean: [2, 3, 4.5][i] }],
    }));
    hubClient({ runs: likert, cases: {} });
    renderAt('app=hub_agent&experiment=tb');
    await screen.findByText('candidate r0');
    expect(ticks('y')).toEqual(['1', '2', '3', '4', '5']);
  });
});
