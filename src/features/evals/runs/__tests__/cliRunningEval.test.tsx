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

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import type { AgentRow, EvalRunListDoc, EvalRunSummaryDoc, HubClient } from '../../../../hub/index.ts';
import { createFakeHubClient } from '../../../../hub/testing/index.ts';
import { resetAccModeForTests } from '../../../../platform/shared/mode.ts';
import { decodeEvalRunsDoc, runningProgressFromCounts } from '../../../../platform/evals/evalRunModel.ts';
import { runRevisionOf } from '../../../../platform/evals/evalsSource.ts';
import { buildModel } from '../../../../platform/evals/experimentStats.ts';
import { overviewFactsOf } from '../../../../platform/fleet/agentOverviewModel.ts';
import { agentKpiCatalog } from '../../../../platform/metrics/overviewMetrics.ts';
import { stoppedHelp } from '../../experiments/ExperimentBits.tsx';
import { compareBlock } from '../../experiments/ExperimentsList.tsx';
import { resetEvalRunJobsForTests, startEvalRunJob } from '../../dialogs/evalRunJobStore.ts';
import { EvalRunsView } from '../EvalRunsView.tsx';

import { PlatformQueryProvider } from '../../../../platform/query/index.ts';

let testHubClient: HubClient | undefined;
function makeLocalRow(agent: string): AgentRow {
  return {
    agent,
    target: 'local',
    env: null,
    state: 'local',
    project: null,
    region: null,
    url: null,
    revision: null,
    repo: `/tmp/${agent}`,
    source: 'local',
    lifecycle: null,
  } as unknown as AgentRow;
}

function makeRunRecord(overrides: Record<string, unknown> = {}) {
  return {
    run_id: 'run-cli-1',
    kind: 'inference',
    state: 'RUNNING',
    engine: 'agents-cli',
    engine_version: '2.0.0',
    trajectory_format: 'atif',
    display_name: 'smoke',
    created_at: '2026-12-01T12:00:00Z',
    updated_at: '2026-12-01T12:00:10Z',
    agent: { name: 'demo_agent', framework: 'adk', model: 'gemini-2.5-flash' },
    code: { commit: 'abc1234', branch: 'main', dirty: false },
    dataset: { id: 'smoke', name: 'smoke', version: 'sha256:aaa111222333', case_count: 5 },
    metrics: [],
    counts: {
      total: 5,
      passed: 0,
      failed: 0,
      errored: 0,
      infra_excluded: 0,
      scheduled: 5,
      trajectories: 2,
      agent_errors: 0,
      graded: 0,
      judge_errors: 0,
    },
    usage: {},
    labels: {},
    ...overrides,
  };
}

function listDoc(agent: string, runs: unknown[]): EvalRunListDoc {
  return { schema: 'eval-runs-list/v1', agent, runs, notes: [] } as unknown as EvalRunListDoc;
}

function renderWithHub(ui: React.ReactElement, hub: HubClient, path: string) {
  testHubClient = hub;
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <PlatformQueryProvider client={testHubClient} queryClient={qc}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/agents/:app/eval-runs" element={ui} />
          <Route path="/eval-runs" element={ui} />
        </Routes>
      </MemoryRouter>
    </PlatformQueryProvider>,
  );
}

beforeEach(() => {
  resetAccModeForTests();
  resetEvalRunJobsForTests();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  resetEvalRunJobsForTests();
});

describe('CLI-started running eval runs in ACC (#2069)', () => {
  it('shows a CLI-started RUNNING run in the shared progress banner and table top with progress, then transitions in place', async () => {
    const finishedPrior = makeRunRecord({
      run_id: 'run-old',
      kind: 'inference_and_grade',
      state: 'COMPLETED',
      verdict: 'PASS',
      display_name: 'old run',
      created_at: '2026-12-01T11:00:00Z',
      finished_at: '2026-12-01T11:01:00Z',
      metrics: [{ name: 'response_match_score', producer: 'DETERMINISTIC_RULE', mean: 0.9, threshold: 0.8 }],
      counts: { total: 5, passed: 5, failed: 0, errored: 0, infra_excluded: 0, scheduled: 5, trajectories: 5, agent_errors: 0, graded: 5, judge_errors: 0 },
    });
    const running = makeRunRecord({ run_id: 'run-cli-1', display_name: 'live cli run' });
    let currentRuns: unknown[] = [running, finishedPrior];

    const hub = createFakeHubClient({
      listAgents: async () => ({
        schema: 'agents-list/v1',
        rows: [makeLocalRow('demo_agent')],
        notes: [],
      }),
      listEvalRuns: async () => listDoc('demo_agent', currentRuns),
    });

    renderWithHub(<EvalRunsView />, hub, '/agents/demo_agent/eval-runs');

    // Shared EvalRunProgress banner shows for CLI-started run without Cancel button.
    const banner = await waitFor(() => {
      const el = document.getElementById('adk-eval-run-progress');
      expect(el).not.toBeNull();
      return el!;
    });
    expect(banner.textContent).toContain('Eval run in progress');
    expect(banner.textContent).toContain('2 of 5');
    expect(document.getElementById('adk-eval-run-progress-cancel')).toBeNull();

    // Table shows ONE row for the running run at the top, with Running progress.
    const rows = screen.getAllByRole('row').slice(1);
    expect(rows[0].textContent).toContain('live cli run');
    expect(rows[0].textContent).toContain('Running');
    expect(rows[0].textContent).toContain('2/5');

    // Once the CLI run finishes (same run_id), polling picks it up and updates in place.
    currentRuns = [
      makeRunRecord({
        run_id: 'run-cli-1',
        kind: 'inference_and_grade',
        state: 'COMPLETED',
        verdict: 'PASS',
        display_name: 'live cli run',
        finished_at: '2026-12-01T12:01:00Z',
        revision: 2,
        metrics: [{ name: 'response_match_score', producer: 'DETERMINISTIC_RULE', mean: 0.95, threshold: 0.8 }],
        counts: { total: 5, passed: 5, failed: 0, errored: 0, infra_excluded: 0, scheduled: 5, trajectories: 5, agent_errors: 0, graded: 5, judge_errors: 0 },
      }),
      finishedPrior,
    ];

    await waitFor(
      () => {
        expect(document.getElementById('adk-eval-run-progress')).toBeNull();
        const updatedRow = screen.getByRole('row', { name: 'live cli run' });
        expect(updatedRow.textContent).toContain('Pass');
        expect(updatedRow.textContent).toContain('0.95');
      },
      { timeout: 6000 },
    );
  });

  it('does not render duplicate banners or rows when a run was launched from ACC Run eval', async () => {
    const running = makeRunRecord({ run_id: 'run-ui-1', display_name: 'ui run' });
    const hub = createFakeHubClient({
      listAgents: async () => ({
        schema: 'agents-list/v1',
        rows: [makeLocalRow('demo_agent')],
        notes: [],
      }),
      listEvalRuns: async () => listDoc('demo_agent', [running]),
      startEvalRun: async () => ({ job_id: 'job-123' }),
      streamJobEvents: async function* (_jobId, _offset, signal) {
        yield { offset: 0, type: 'progress', ts: '2026-12-01T12:00:00Z', step: 'generate', current: 1, total: 2, message: 'Running inference' };
        await new Promise<void>((resolve) => {
          signal?.addEventListener('abort', () => resolve(), { once: true });
        });
      },
    });
    testHubClient = hub;

    renderWithHub(<EvalRunsView />, hub, '/agents/demo_agent/eval-runs');

    await screen.findByRole('row', { name: 'ui run' });
    await act(async () => {
      void startEvalRunJob({ client: hub, agent: 'demo_agent', options: {} });
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    // Exactly one progress banner (with Cancel because UI launched it) and one table row.
    expect(document.querySelectorAll('#adk-eval-run-progress')).toHaveLength(1);
    expect(document.getElementById('adk-eval-run-progress-cancel')).not.toBeNull();
    expect(screen.getAllByRole('row', { name: 'ui run' })).toHaveLength(1);
  });

  it('reports accurate counts for a mid-inference STOPPED CLI run and blocks comparing RUNNING runs', () => {
    const runningDoc = makeRunRecord({ run_id: 'run-live', state: 'RUNNING' });
    const stoppedDoc = makeRunRecord({
      run_id: 'run-stopped',
      state: 'STOPPED',
      counts: { total: 5, passed: 0, failed: 0, errored: 0, infra_excluded: 0, scheduled: 5, trajectories: 2, agent_errors: 0 },
    });
    const doneDoc = makeRunRecord({
      run_id: 'run-done',
      state: 'COMPLETED',
      counts: { total: 5, passed: 5, failed: 0, errored: 0, infra_excluded: 0, scheduled: 5, trajectories: 5, agent_errors: 0 },
    });
    const { runs } = decodeEvalRunsDoc(listDoc('demo_agent', [runningDoc, stoppedDoc, doneDoc]));
    const model = buildModel(runs);
    const stoppedExp = model.byId.get('run-stopped')!;
    const runningExp = model.byId.get('run-live')!;
    const doneExp = model.byId.get('run-done')!;

    expect(stoppedHelp(stoppedExp)).toContain('2 completed, 0 errored, 3 pending');
    expect(compareBlock([runningExp, doneExp])).toMatch(/running/i);
  });

  it('surfaces an agent with an in-progress CLI run on the Fleet Runs list and Agent Overview', async () => {
    const running = makeRunRecord({ run_id: 'run-cli-first', display_name: 'first run' });
    const summary: EvalRunSummaryDoc = {
      schema: 'eval-runs-summary/v1',
      agents: [listDoc('demo_agent', [running])],
      errors: [],
    };
    const hub = createFakeHubClient({
      listAgents: async () => ({
        schema: 'agents-list/v1',
        rows: [makeLocalRow('demo_agent')],
        notes: [],
      }),
      summarizeEvalRuns: async () => summary,
    });

    renderWithHub(<EvalRunsView />, hub, '/eval-runs');

    const row = await waitFor(() => {
      const el = document.getElementById('adk-eval-runs-all-row-demo_agent');
      expect(el).not.toBeNull();
      return el!;
    });
    expect(within(row).getByText(/Running/)).toBeTruthy();
    expect(row.textContent).toContain('2/5');
    expect(row.textContent).toContain('smoke');

    // Agent Overview KPIs show Running instead of "No eval runs yet".
    const facts = overviewFactsOf('demo_agent', [makeLocalRow('demo_agent')], listDoc('demo_agent', [running]));
    const kpis = agentKpiCatalog({ sources: { facts, graph: null } });
    const scoreKpi = kpis.find((k) => k.key === 'eval-score');
    const runsKpi = kpis.find((k) => k.key === 'eval-runs');
    expect(scoreKpi?.status.detail).toContain('Running');
    expect(runsKpi?.status.detail).toContain('Running');
  });

  it('invalidates runRevisionOf across RUNNING -> STOPPED -> COMPLETED transitions at revision 1 and shares runningProgressFromCounts', () => {
    const [runningT1, runningT2, stopped, completed] = decodeEvalRunsDoc(
      listDoc('demo_agent', [
        makeRunRecord({ run_id: 'r1', revision: 1, state: 'RUNNING', updated_at: '2026-12-01T12:00:10Z' }),
        makeRunRecord({ run_id: 'r1', revision: 1, state: 'RUNNING', updated_at: '2026-12-01T12:00:25Z' }),
        makeRunRecord({ run_id: 'r1', revision: 1, state: 'STOPPED', updated_at: '2026-12-01T12:00:30Z' }),
        makeRunRecord({ run_id: 'r1', revision: 1, state: 'COMPLETED', updated_at: '2026-12-01T12:00:40Z' }),
      ]),
    ).runs;

    expect(runRevisionOf(runningT1)).not.toBe(runRevisionOf(runningT2));
    expect(runRevisionOf(runningT2)).not.toBe(runRevisionOf(stopped));
    expect(runRevisionOf(stopped)).not.toBe(runRevisionOf(completed));
    expect(runRevisionOf(completed)).toBe('1');

    expect(
      runningProgressFromCounts({ total: 4, passed: 0, failed: 0, errored: 0, infra_excluded: 0, scheduled: 4, trajectories: 2, agent_errors: 0 }),
    ).toEqual({ completed: 2, scheduled: 4, grading: false });
    expect(
      runningProgressFromCounts({ total: 4, passed: 0, failed: 0, errored: 0, infra_excluded: 0, scheduled: 4, trajectories: 4, agent_errors: 0 }),
    ).toEqual({ completed: 4, scheduled: 4, grading: true });
    expect(runningProgressFromCounts(undefined)).toBeNull();
  });
});
