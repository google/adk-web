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

// Run eval from ACC: the header's Run eval opens New eval run (the dataset, the hub's metrics preselected from
// the dataset's last run, no trials), Run starts `agents-cli eval run` on the hub, the page follows the job's
// `eval-run-event/v1` lines, refreshes the runs list when it ends and offers the new run; a reopened page reattaches to
// the job it remembers; a 409 `job_running` attaches to the running job; Manager keeps Run eval off with its reason.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useNavigate } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { HubError } from '../../../../hub/index.ts';
import type { EvalDatasetListDoc, EvalRunListDoc, HubClient, JobEvent } from '../../../../hub/index.ts';
import { createFakeHubClient } from '../../../../hub/testing/index.ts';
import { EvalRunsView } from '../../runs/EvalRunsView.tsx';

/** The dialog's own Run button: the page behind it can hold another "Run" (a column header's sort). */
const dialogRun = () => within(screen.getByRole('dialog')).getByRole('button', { name: 'Run' });
import { agentUrl } from '../../../../platform/core/__tests__/agentUrl.ts';
import { readEvalRunEvent, resetEvalRunJobsForTests } from '../evalRunJobStore.ts';
import { toast } from '../../../../sdk/patterns/toast/toastStore.ts';

import { PlatformQueryProvider } from '../../../../platform/query/index.ts';

let testHubClient: HubClient | undefined;
vi.mock('../../../../platform/core/runtimeScope.ts', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  listApps: () => Promise.resolve(['billing_assistant', 'support_agent']),
}));

const run = (id: string, agent: string, dataset = 'smoke') => ({
  run_id: id,
  kind: 'inference_and_grade',
  state: 'COMPLETED',
  engine: 'agents-cli',
  experiment: null,
  display_name: `run ${id}`,
  created_at: '2026-11-19T07:11:45Z',
  finished_at: '2026-11-19T07:15:45Z',
  agent: { name: agent, model: 'gemini-x' },
  dataset: { id: dataset, name: dataset },
  metrics: [{ name: 'final_response_match', producer: 'EVALUATOR_MODEL', threshold: 0.8, mean: 0.5, pass_rate: 0.5 }],
  counts: { total: 2, passed: 1, failed: 1, errored: 0, infra_excluded: 0 },
  usage: {},
  labels: { fingerprint: id },
});
const runList = (agent: string, runs: unknown[]) => ({ schema: 'eval-runs-list/v1', agent, runs, notes: [] }) as EvalRunListDoc;
const datasets = (agent: string) =>
  ({
    schema: 'eval-dataset-list/v1',
    agent,
    notes: [],
    datasets: [
      { id: 'refunds', name: 'refunds', format: 'agents-cli', path: 'evals/refunds.json', version: 'b'.repeat(12), case_count: 5, tags: [] },
      { id: 'smoke', name: 'smoke', format: 'agents-cli', path: 'evals/smoke.json', version: 'a'.repeat(12), case_count: 2, tags: [] },
    ],
  }) as EvalDatasetListDoc;

/** A job log the test feeds line by line, as the hub streams it. */
function jobLog() {
  const queue: JobEvent[] = [];
  let wake: (() => void) | null = null;
  let offset = 0;
  const push = (event: Omit<JobEvent, 'offset'>) => {
    queue.push({ ...event, offset: offset++ } as JobEvent);
    wake?.();
  };
  const eval_ = (event: Record<string, unknown>) => push({ type: 'stdout', text: JSON.stringify({ schema: 'eval-run-event/v1', ...event }) });
  async function* stream(): AsyncIterable<JobEvent> {
    for (;;) {
      while (queue.length) {
        const next = queue.shift()!;
        yield next;
        if (next.type === 'job_end') return;
      }
      await new Promise<void>((resolve) => (wake = resolve));
    }
  }
  return { push, eval: eval_, stream };
}

const hub = (over: Partial<HubClient>) => {
  const client = createFakeHubClient({ transport: 'http', listEvalDatasets: async (agent: string) => datasets(agent), ...over } as Partial<HubClient>);
  testHubClient = client;
  return client;
};

const renderAt = (search: string) =>
  render(
    <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[agentUrl('/eval-runs', search)]}>
        <EvalRunsView />
      </MemoryRouter>
    </PlatformQueryProvider>,
  );

const runEvalButton = async () => {
  const button = (await screen.findByRole('button', { name: 'Run eval' })) as HTMLButtonElement;
  await waitFor(() => expect(button.disabled).toBe(false));
  return button;
};

beforeEach(() => resetEvalRunJobsForTests());
afterEach(() => {
  cleanup();
  testHubClient = undefined;
  resetEvalRunJobsForTests();
  toast.dismiss();
});

describe('readEvalRunEvent', () => {
  it('reads _json_output.py lines, legacy eval-run-event/v1 stdout lines, and typed fixture lines, and nothing else', () => {
    expect(readEvalRunEvent({ offset: 0, type: 'stdout', text: '{"schema":"eval-run-event/v1","event":"progress","phase":"grade","status":"started"}' })).toMatchObject({ event: 'progress', phase: 'grade' });
    expect(readEvalRunEvent({ offset: 0, type: 'progress', ts: '2026-11-27T00:00:00.000Z', step: 'generate', current: 1, total: 2, message: 'Running inference' })).toMatchObject({ event: 'progress', phase: 'generate' });
    expect(
      readEvalRunEvent({
        offset: 1,
        type: 'result',
        ts: '2026-11-27T00:00:01.000Z',
        data: { schema: 'eval-run/v1', status: 'completed', verdict: 'PASS', run: { run_id: 'run-1', counts: { total: 2, passed: 2 } }, cases: [] },
      }),
    ).toMatchObject({ event: 'result', verdict: 'PASS', run: { run_id: 'run-1', counts: { total: 2, passed: 2 } } });
    expect(
      readEvalRunEvent({
        offset: 2,
        type: 'error',
        ts: '2026-11-27T00:00:02.000Z',
        error: { code: 'failed', message: 'Judge quota exhausted.', exit_code: 1, step: 'grade' },
      }),
    ).toMatchObject({ event: 'error', phase: 'grade', message: 'Judge quota exhausted.' });
    expect(readEvalRunEvent({ offset: 0, type: 'stdout', text: 'Packaging agent...' })).toBeNull();
    expect(readEvalRunEvent({ offset: 0, type: 'stdout', text: '{"type":"other"}' })).toBeNull();
  });
});

describe('Run eval', () => {
  it('opens New eval run with the dataset and metrics its last run used, defaults trials to 1, and starts the command', async () => {
    const startEvalRun = vi.fn(async () => ({ job_id: 'eval-run-1' }));
    const log = jobLog();
    hub({ listEvalRuns: async (agent: string) => runList(agent, [run('r1', agent)]), startEvalRun, streamJobEvents: () => log.stream() });
    renderAt('app=billing_assistant');
    fireEvent.click(await runEvalButton());

    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(document.getElementById('adk-eval-run-metric-FINAL_RESPONSE_MATCH')).toBeTruthy());
    expect(dialog.textContent).toContain('smoke');
    expect((document.getElementById('adk-eval-run-metric-FINAL_RESPONSE_MATCH') as HTMLInputElement).checked).toBe(true);
    expect((document.getElementById('adk-eval-run-metric-SAFETY') as HTMLInputElement).checked).toBe(false);
    expect(document.getElementById('adk-eval-run-threshold-FINAL_RESPONSE_MATCH')?.textContent).toContain('0.8');
    const trialsInput = document.getElementById('adk-eval-run-trials') as HTMLInputElement;
    expect(trialsInput.value).toBe('1');
    expect(document.getElementById('adk-eval-run-command')?.textContent).toBe('agents-cli eval run --dataset evals/smoke.json --metrics FINAL_RESPONSE_MATCH');

    fireEvent.change(trialsInput, { target: { value: '3' } });
    fireEvent.click(document.getElementById('adk-eval-run-metric-SAFETY')!);
    expect(document.getElementById('adk-eval-run-command')?.textContent).toBe('agents-cli eval run --dataset evals/smoke.json --metrics FINAL_RESPONSE_MATCH,SAFETY --trials 3');
    fireEvent.click(dialogRun());
    await waitFor(() =>
      expect(startEvalRun).toHaveBeenCalledWith(
        'billing_assistant',
        { dataset: 'evals/smoke.json', metrics: ['FINAL_RESPONSE_MATCH', 'SAFETY'], trials: 3 },
        expect.anything(),
      ),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('preselects deterministic local code metrics when no past runs exist, shows Local/Vertex badges, and avoids >= on lower-is-better thresholds', async () => {
    hub({
      listEvalRuns: async (agent: string) => runList(agent, []),
      listEvalMetrics: async () => ({
        schema: 'eval-metric-list/v1',
        metrics: [
          { name: 'rouge_1', kind: 'code', execution: 'local', direction: 'higher', default_threshold: 0.8 },
          { name: 'tool_trajectory', kind: 'code', execution: 'local', direction: 'higher', default_threshold: 1.0 },
          { name: 'token_usage', kind: 'efficiency', execution: 'local', direction: 'lower', default_threshold: 500 },
          { name: 'FINAL_RESPONSE_MATCH', kind: 'hosted', execution: 'vertex', direction: 'higher', default_threshold: null },
        ],
      }),
    });
    renderAt('app=billing_assistant');
    fireEvent.click(await runEvalButton());

    await waitFor(() => expect(document.getElementById('adk-eval-run-metric-rouge_1')).toBeTruthy());
    expect((document.getElementById('adk-eval-run-metric-rouge_1') as HTMLInputElement).checked).toBe(true);
    expect((document.getElementById('adk-eval-run-metric-tool_trajectory') as HTMLInputElement).checked).toBe(true);
    expect((document.getElementById('adk-eval-run-metric-FINAL_RESPONSE_MATCH') as HTMLInputElement).checked).toBe(false);
    expect(document.getElementById('adk-eval-run-threshold-rouge_1')?.textContent).toBe('≥0.8');
    expect(document.getElementById('adk-eval-run-threshold-tool_trajectory')?.textContent).toBe('≥1');
    expect(document.querySelector('[data-metric-execution="local"]')?.textContent).toBe('Local');
    expect(document.querySelector('[data-metric-execution="vertex"]')?.textContent).toBe('Vertex');

    fireEvent.click(document.getElementById('adk-eval-run-metric-token_usage')!);
    expect(document.getElementById('adk-eval-run-threshold-token_usage')?.textContent).toBe('500');
  });

  it('preselects versioned Vertex metrics, falls back across older runs on unknown metrics, and prefills trials from the last run', async () => {
    const metricsCatalog = {
      schema: 'eval-metric-list/v1' as const,
      metrics: [
        { name: 'rouge_1', kind: 'code' as const, execution: 'local' as const, direction: 'higher' as const, default_threshold: 0.8 },
        { name: 'tool_trajectory', kind: 'code' as const, execution: 'local' as const, direction: 'higher' as const, default_threshold: 1.0 },
        { name: 'final_response_match_v2', kind: 'judge' as const, execution: 'local' as const, direction: 'higher' as const, default_threshold: null },
        { name: 'hallucinations_v1', kind: 'judge' as const, execution: 'local' as const, direction: 'higher' as const, default_threshold: null },
        { name: 'FINAL_RESPONSE_MATCH', kind: 'hosted' as const, execution: 'vertex' as const, direction: 'higher' as const, aliases: ['final_response_match'] },
        { name: 'GROUNDING', kind: 'hosted' as const, execution: 'vertex' as const, direction: 'higher' as const, aliases: ['grounding'] },
        { name: 'HALLUCINATION', kind: 'hosted' as const, execution: 'vertex' as const, direction: 'higher' as const, aliases: ['hallucination'] },
      ],
    };

    // Case 1: legacy Vertex `grounding_v1` + uppercase `HALLUCINATION` select only Vertex `GROUNDING` and `HALLUCINATION`
    // (must NOT select local `hallucinations_v1`).
    hub({
      listEvalMetrics: async () => metricsCatalog,
      listEvalRuns: async (agent: string) =>
        runList(agent, [
          {
            ...run('r-vertex', agent, 'smoke'),
            created_at: '2026-11-20T10:00:00Z',
            finished_at: '2026-11-20T10:00:10Z',
            metrics: [
              { name: 'grounding_v1', producer: 'EVALUATOR_MODEL', threshold: null, mean: null, pass_rate: null },
              { name: 'HALLUCINATION', producer: 'EVALUATOR_MODEL', threshold: 0.5, mean: 0.95, pass_rate: 1.0 },
            ],
          },
          {
            ...run('r-local', agent, 'smoke'),
            created_at: '2026-11-20T09:00:00Z',
            finished_at: '2026-11-20T09:00:10Z',
            metrics: [{ name: 'hallucinations_v1', producer: 'EVALUATOR_MODEL', threshold: 0.5, mean: 0.9, pass_rate: 1.0 }],
            inference: { model: 'gemini-x', trials_per_case: 2 },
          },
        ]),
    });
    const first = renderAt('app=billing_assistant');
    fireEvent.click(await runEvalButton());
    await waitFor(() => expect(document.getElementById('adk-eval-run-metric-GROUNDING')).toBeTruthy());
    expect((document.getElementById('adk-eval-run-metric-GROUNDING') as HTMLInputElement).checked).toBe(true);
    expect((document.getElementById('adk-eval-run-metric-HALLUCINATION') as HTMLInputElement).checked).toBe(true);
    expect((document.getElementById('adk-eval-run-metric-hallucinations_v1') as HTMLInputElement).checked).toBe(false);
    expect((document.getElementById('adk-eval-run-metric-rouge_1') as HTMLInputElement).checked).toBe(false);
    expect((document.getElementById('adk-eval-run-trials') as HTMLInputElement).value).toBe('1');
    first.unmount();

    // Case 2: local `final_response_match_v2` matches only local (not Vertex `FINAL_RESPONSE_MATCH`),
    // unknown metrics on a newer run fall back to the previous matching run, and trials prefill from inference.trials_per_case.
    hub({
      listEvalMetrics: async () => metricsCatalog,
      listEvalRuns: async (agent: string) =>
        runList(agent, [
          {
            ...run('r-unknown', agent, 'smoke'),
            created_at: '2026-11-20T12:00:00Z',
            finished_at: '2026-11-20T12:00:10Z',
            metrics: [{ name: 'removed_custom_metric', producer: 'CUSTOM', threshold: null, mean: null, pass_rate: null }],
            inference: { model: 'gemini-x', trials_per_case: 3 },
          },
          {
            ...run('r-local-judge', agent, 'smoke'),
            created_at: '2026-11-20T11:00:00Z',
            finished_at: '2026-11-20T11:00:10Z',
            metrics: [{ name: 'final_response_match_v2', producer: 'EVALUATOR_MODEL', threshold: 0.5, mean: 0.8, pass_rate: 1.0 }],
            inference: { model: 'gemini-x', trials_per_case: 2 },
          },
        ]),
    });
    const second = renderAt('app=billing_assistant');
    fireEvent.click(await runEvalButton());
    await waitFor(() => expect(document.getElementById('adk-eval-run-metric-final_response_match_v2')).toBeTruthy());
    expect((document.getElementById('adk-eval-run-metric-final_response_match_v2') as HTMLInputElement).checked).toBe(true);
    expect((document.getElementById('adk-eval-run-metric-FINAL_RESPONSE_MATCH') as HTMLInputElement).checked).toBe(false);
    expect((document.getElementById('adk-eval-run-metric-rouge_1') as HTMLInputElement).checked).toBe(false);
    expect((document.getElementById('adk-eval-run-trials') as HTMLInputElement).value).toBe('3');
    expect(document.getElementById('adk-eval-run-command')?.textContent).toBe(
      'agents-cli eval run --dataset evals/smoke.json --metrics final_response_match_v2 --trials 3',
    );
    second.unmount();

    // Case 3: lowercase Vertex judge aliases (`hallucination`, `final_response_match`) preselect only the Vertex entries,
    // not the local ADK judges (`hallucinations_v1`, `final_response_match_v2`).
    hub({
      listEvalMetrics: async () => ({ ...metricsCatalog, default_metrics: ['hallucination', 'final_response_match'] }),
      listEvalRuns: async (agent: string) => runList(agent, []),
    });
    renderAt('app=billing_assistant');
    fireEvent.click(await runEvalButton());
    await waitFor(() => expect(document.getElementById('adk-eval-run-metric-HALLUCINATION')).toBeTruthy());
    expect((document.getElementById('adk-eval-run-metric-HALLUCINATION') as HTMLInputElement).checked).toBe(true);
    expect((document.getElementById('adk-eval-run-metric-FINAL_RESPONSE_MATCH') as HTMLInputElement).checked).toBe(true);
    expect((document.getElementById('adk-eval-run-metric-hallucinations_v1') as HTMLInputElement).checked).toBe(false);
    expect((document.getElementById('adk-eval-run-metric-final_response_match_v2') as HTMLInputElement).checked).toBe(false);
  });

  it('shows a warning icon and keeps Open run clickable when a completed eval has verdict FAIL', async () => {
    const log = jobLog();
    hub({
      listEvalRuns: async (agent: string) => runList(agent, [run('r1', agent)]),
      startEvalRun: async () => ({ job_id: 'eval-run-fail-verdict' }),
      streamJobEvents: () => log.stream(),
    });
    renderAt('app=billing_assistant');
    fireEvent.click(await runEvalButton());
    await waitFor(() => expect(document.getElementById('adk-eval-run-metric-FINAL_RESPONSE_MATCH')).toBeTruthy());
    fireEvent.click(dialogRun());

    await act(async () => {
      log.eval({ event: 'result', status: 'completed', verdict: 'FAIL', run: { run_id: 'r-fail', counts: { total: 2, passed: 0 } }, cases: [] });
      log.push({ type: 'job_end', state: 'succeeded', exit_code: 0 });
    });
    const progress = await waitFor(() => {
      const el = document.getElementById('adk-eval-run-progress');
      expect(el?.dataset.phase).toBe('succeeded');
      return el!;
    });
    expect(progress.getAttribute('role')).toBe('alert');
    expect(progress.dataset.tone).toBe('error');
    expect(progress.className).toContain('bg-ui-error-container');
    expect(progress.querySelector('.text-ui-error')).toBeTruthy();
    expect(progress.textContent).toContain('warning');
    expect(progress.textContent).toContain('Eval run finished: 0 of 2 cases passed');
    expect(document.getElementById('adk-eval-run-progress-open')).toBeTruthy();
  });

  it('keeps the neutral status banner when at least one case passes, and styles failed eval jobs in error red', async () => {
    const partialLog = jobLog();
    hub({
      listEvalRuns: async (agent: string) => runList(agent, [run('r1', agent)]),
      startEvalRun: async () => ({ job_id: 'eval-run-partial-verdict' }),
      streamJobEvents: () => partialLog.stream(),
    });
    const first = renderAt('app=billing_assistant');
    fireEvent.click(await runEvalButton());
    await waitFor(() => expect(document.getElementById('adk-eval-run-metric-FINAL_RESPONSE_MATCH')).toBeTruthy());
    fireEvent.click(dialogRun());

    await act(async () => {
      partialLog.eval({ event: 'result', status: 'completed', verdict: 'FAIL', run: { run_id: 'r-partial', counts: { total: 2, passed: 1 } }, cases: [] });
      partialLog.push({ type: 'job_end', state: 'succeeded', exit_code: 0 });
    });
    const partialProgress = await waitFor(() => {
      const el = document.getElementById('adk-eval-run-progress');
      expect(el?.dataset.phase).toBe('succeeded');
      return el!;
    });
    expect(partialProgress.getAttribute('role')).toBe('status');
    expect(partialProgress.dataset.tone).toBeUndefined();
    expect(partialProgress.className).not.toContain('bg-ui-error-container');
    first.unmount();

    const failLog = jobLog();
    hub({
      listEvalRuns: async (agent: string) => runList(agent, [run('r1', agent)]),
      startEvalRun: async () => ({ job_id: 'eval-run-crashed' }),
      streamJobEvents: () => failLog.stream(),
    });
    renderAt('app=billing_assistant');
    fireEvent.click(await runEvalButton());
    await waitFor(() => expect(document.getElementById('adk-eval-run-metric-FINAL_RESPONSE_MATCH')).toBeTruthy());
    fireEvent.click(dialogRun());

    await act(async () => {
      failLog.push({ type: 'job_end', state: 'failed', exit_code: 1, error: 'Eval worker crashed' });
    });
    const failedProgress = await waitFor(() => {
      const el = document.getElementById('adk-eval-run-progress');
      expect(el?.dataset.phase).toBe('failed');
      return el!;
    });
    expect(failedProgress.getAttribute('role')).toBe('alert');
    expect(failedProgress.dataset.tone).toBe('error');
    expect(failedProgress.className).toContain('bg-ui-error-container');
    expect(failedProgress.querySelector('.text-ui-error')).toBeTruthy();
  });

  it('reports INCONCLUSIVE runs accurately with judge error count instead of claiming all trials passed', async () => {
    const log = jobLog();
    hub({
      listEvalRuns: async (agent: string) => runList(agent, [run('r1', agent)]),
      startEvalRun: async () => ({ job_id: 'eval-run-inconclusive' }),
      streamJobEvents: () => log.stream(),
    });
    renderAt('app=billing_assistant');
    fireEvent.click(await runEvalButton());
    await waitFor(() => expect(document.getElementById('adk-eval-run-metric-FINAL_RESPONSE_MATCH')).toBeTruthy());
    fireEvent.click(dialogRun());

    await act(async () => {
      log.eval({
        event: 'result',
        status: 'completed',
        verdict: 'INCONCLUSIVE',
        run: {
          run_id: 'r-inc',
          counts: { total: 6, passed: 6, judge_errors: 18 },
          dataset: { case_count: 3 },
          inference: { trials_per_case: 2 },
        },
        cases: [],
      });
      log.push({ type: 'job_end', state: 'succeeded', exit_code: 0 });
    });
    const progress = await waitFor(() => {
      const el = document.getElementById('adk-eval-run-progress');
      expect(el?.dataset.phase).toBe('succeeded');
      return el!;
    });
    expect(progress.textContent).toContain('warning');
    expect(progress.textContent).toContain('Eval run inconclusive (18 judge errors)');
    expect(progress.textContent).not.toContain('trials passed');
  });

  it('asks for at least one metric before it runs', async () => {
    hub({ listEvalRuns: async (agent: string) => runList(agent, [run('r1', agent)]) });
    renderAt('app=billing_assistant');
    fireEvent.click(await runEvalButton());
    await waitFor(() => expect(document.getElementById('adk-eval-run-metric-FINAL_RESPONSE_MATCH')).toBeTruthy());
    fireEvent.click(document.getElementById('adk-eval-run-metric-FINAL_RESPONSE_MATCH')!);
    expect(await screen.findByText('Pick at least one metric.')).toBeTruthy();
    expect((dialogRun() as HTMLButtonElement).disabled).toBe(true);
  });

  it('follows the job on the page, then refreshes the list and offers the new run', async () => {
    const log = jobLog();
    let runs = [run('r1', 'billing_assistant')];
    const listEvalRuns = vi.fn(async (agent: string, _query?: { refresh?: boolean }) => runList(agent, runs));
    hub({ listEvalRuns, startEvalRun: async () => ({ job_id: 'eval-run-1' }), streamJobEvents: () => log.stream() });
    renderAt('app=billing_assistant');
    fireEvent.click(await runEvalButton());
    await waitFor(() => expect(document.getElementById('adk-eval-run-metric-FINAL_RESPONSE_MATCH')).toBeTruthy());
    fireEvent.click(dialogRun());

    await act(async () => {
      log.eval({ event: 'progress', phase: 'generate', status: 'started', step: 1, total_steps: 2 });
      log.eval({ event: 'log', phase: 'generate', message: 'Ran case refund-ask-1 (1/2)' });
    });
    const progress = await waitFor(() => {
      const el = document.getElementById('adk-eval-run-progress');
      expect(el?.textContent).toContain('Ran case refund-ask-1 (1/2)');
      return el!;
    });
    expect(progress.textContent).toContain('Step 1 of 2: running cases');
    expect(document.getElementById('adk-eval-run-progress-cancel')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Run eval' }) as HTMLButtonElement).disabled).toBe(true);

    const calls = listEvalRuns.mock.calls.length;
    runs = [...runs, run('r2', 'billing_assistant')];
    await act(async () => {
      log.eval({ event: 'progress', phase: 'grade', status: 'started', step: 2, total_steps: 2 });
      log.eval({ event: 'result', status: 'completed', run: { run_id: 'r2', counts: { total: 2, passed: 2 } }, cases: [] });
      log.push({ type: 'job_end', state: 'succeeded', exit_code: 0 });
    });
    await waitFor(() => expect(document.getElementById('adk-eval-run-progress')?.dataset.phase).toBe('succeeded'));
    expect(document.getElementById('adk-eval-run-progress')?.textContent).toContain('Eval run finished: 2 of 2 cases passed');
    expect(document.getElementById('adk-eval-run-progress-open')).toBeTruthy();
    await waitFor(() => expect(listEvalRuns.mock.calls.length).toBeGreaterThan(calls));
    // Wait a tick and verify post-settle invalidation did not re-fetch `/evals/runs` a second time after `refreshAgentEvals`.
    await act(async () => {
      await Promise.resolve();
    });
    const postSettleRefreshCalls = listEvalRuns.mock.calls
      .slice(calls)
      .filter(([, query]) => Boolean(query?.refresh));
    const postSettleNonRefreshCalls = listEvalRuns.mock.calls
      .slice(calls)
      .filter(([, query]) => !query?.refresh);
    expect(postSettleRefreshCalls.length).toBeGreaterThanOrEqual(1);
    expect(postSettleNonRefreshCalls).toHaveLength(0);
    // The result goes to the one toast owner, in the inverse look (N1).
    expect(toast.current()?.message).toBe('Eval run finished: 2 of 2 cases passed');
    expect(toast.current()?.action?.label).toBe('Open run');
    expect(toast.current()?.variant).toBe('inverse');
    expect(toast.current()?.id).toBe('adk-eval-snackbar');
    expect(window.localStorage.getItem('acc.evalRunJobs')).toBe('{}');
  });

  it('reattaches to the job this browser remembers when the page opens again', async () => {
    window.localStorage.setItem('acc.evalRunJobs', JSON.stringify({ billing_assistant: 'eval-run-7' }));
    const log = jobLog();
    const streamJobEvents = vi.fn(() => log.stream());
    hub({ listEvalRuns: async (agent: string) => runList(agent, [run('r1', agent)]), streamJobEvents });
    renderAt('app=billing_assistant');
    await waitFor(() => expect(streamJobEvents).toHaveBeenCalledWith('eval-run-7', 0, expect.anything()));
    await act(async () => log.eval({ event: 'progress', phase: 'grade', status: 'started', step: 2, total_steps: 2 }));
    await waitFor(() => expect(document.getElementById('adk-eval-run-progress')?.textContent).toContain('Step 2 of 2: grading'));
  });

  it('attaches to the running job when the hub answers 409 job_running', async () => {
    const log = jobLog();
    const streamJobEvents = vi.fn(() => log.stream());
    hub({
      listEvalRuns: async (agent: string) => runList(agent, [run('r1', agent)]),
      startEvalRun: async () => Promise.reject(new HubError('Job eval-run-busy is still running.', 409, 'job_running', { job_id: 'eval-run-busy' })),
      streamJobEvents,
    });
    renderAt('app=billing_assistant');
    fireEvent.click(await runEvalButton());
    await waitFor(() => expect(document.getElementById('adk-eval-run-metric-FINAL_RESPONSE_MATCH')).toBeTruthy());
    fireEvent.click(dialogRun());
    await waitFor(() => expect(streamJobEvents).toHaveBeenCalledWith('eval-run-busy', 0, expect.anything()));
    expect(document.getElementById('adk-eval-run-progress')?.dataset.phase).toBe('running');
  });

  it('says why a run did not start', async () => {
    hub({
      listEvalRuns: async (agent: string) => runList(agent, [run('r1', agent)]),
      startEvalRun: async () => Promise.reject(new HubError('No local repo for agent billing_assistant.', 404, 'not_found')),
    });
    renderAt('app=billing_assistant');
    fireEvent.click(await runEvalButton());
    await waitFor(() => expect(document.getElementById('adk-eval-run-metric-FINAL_RESPONSE_MATCH')).toBeTruthy());
    fireEvent.click(dialogRun());
    await waitFor(() => expect(document.getElementById('adk-eval-run-progress')?.textContent).toContain('No local repo for agent billing_assistant.'));
  });

  it('lists custom config metrics for the agent and never claims past results for metrics never run on the dataset', async () => {
    const listEvalMetrics = vi.fn(async () => ({
      schema: 'eval-metric-list/v1' as const,
      metrics: [
        {
          name: 'pirate_rubric_quality',
          kind: 'custom' as const,
          execution: 'local' as const,
          direction: 'higher' as const,
          default_threshold: 0.8,
          description: 'Custom metric from pirate_judge.py.',
        },
        {
          name: 'rouge_1',
          kind: 'code' as const,
          execution: 'local' as const,
          direction: 'higher' as const,
          default_threshold: null,
          description: 'ROUGE-1 F-measure of the final response.',
        },
        {
          name: 'tool_trajectory',
          kind: 'code' as const,
          execution: 'local' as const,
          direction: 'higher' as const,
          default_threshold: 1.0,
          description: 'Whether the tool calls match the expected ones.',
        },
      ],
    }));
    hub({
      listEvalMetrics,
      listEvalRuns: async (agent: string) =>
        runList(agent, [
          {
            ...run('r-pirate', agent, 'smoke'),
            metrics: [{ name: 'pirate_rubric_quality', producer: 'EVALUATOR_MODEL', threshold: 0.8, mean: 1.0, pass_rate: 1.0 }],
          },
        ]),
    });
    renderAt('app=billing_assistant');
    fireEvent.click(await runEvalButton());
    await waitFor(() => expect(document.getElementById('adk-eval-run-metric-pirate_rubric_quality')).toBeTruthy());
    expect(listEvalMetrics).toHaveBeenCalledWith(expect.anything(), 'billing_assistant');

    const metricsEl = document.getElementById('adk-eval-run-metrics')!;
    expect(metricsEl.textContent).toContain('Custom');
    // pirate_rubric_quality ran on smoke -> claims its last run's bar.
    expect(document.getElementById('adk-eval-run-metric-pirate_rubric_quality-help')?.textContent).toContain(
      'Its last run on this dataset passed at 0.8 or higher.',
    );
    // rouge_1 never ran on smoke and has no config threshold -> shows no default pass bar, never claims a past run.
    const rougeHelp = document.getElementById('adk-eval-run-metric-rouge_1-help')?.textContent ?? '';
    expect(rougeHelp).toContain('No pass bar unless you set one in eval config.');
    expect(rougeHelp).not.toContain('Default pass bar');
    expect(rougeHelp).not.toContain('Its last run');
    // tool_trajectory carries a threshold from eval_config.yaml -> names eval config, never default or last run.
    const toolHelp = document.getElementById('adk-eval-run-metric-tool_trajectory-help')?.textContent ?? '';
    expect(toolHelp).toContain('Pass bar from eval config: 1 or higher.');
    expect(toolHelp).not.toContain('Default pass bar');
    expect(toolHelp).not.toContain('Its last run');
  });

  it('keeps Run eval off, with its reason, in Manager', async () => {
    hub({ listEvalRuns: async (agent: string) => runList(agent, [run('r1', agent)]) });
    renderAt('app=billing_assistant&mode=manager');
    const button = (await screen.findByRole('button', { name: 'Run eval' })) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(document.getElementById('adk-eval-run-action-why')?.textContent).toContain('Read-only mode is on');
  });

  it('preselects eval_config.yaml default_metrics over a subset ad-hoc last run and matches datasets by id or stem', async () => {
    hub({
      listEvalDatasets: async (agent: string) =>
        ({
          schema: 'eval-dataset-list/v1',
          agent,
          notes: [],
          datasets: [
            {
              id: 'pirate-agent-eval',
              name: 'pirate-agent-eval',
              format: 'agents-cli',
              path: 'tests/eval/datasets/basic-dataset.json',
              version: 'a'.repeat(12),
              case_count: 19,
              tags: [],
            },
            {
              id: 'pirate-agent-holdout',
              name: 'pirate-agent-holdout',
              format: 'agents-cli',
              path: 'tests/eval/datasets/holdout-dataset.json',
              version: 'b'.repeat(12),
              case_count: 6,
              tags: [],
            },
          ],
        }) as EvalDatasetListDoc,
      listEvalMetrics: async () => ({
        schema: 'eval-metric-list/v1',
        default_metrics: [
          'pirate_translation_quality',
          'tool_call_policy',
          'final_response_quality',
          'multi_turn_task_success',
          'token_usage',
          'invocation_duration',
        ],
        metrics: [
          { name: 'pirate_translation_quality', kind: 'custom', execution: 'local', direction: 'higher', default_threshold: 0.9 },
          { name: 'tool_call_policy', kind: 'custom', execution: 'local', direction: 'higher', default_threshold: 1.0 },
          { name: 'final_response_quality', kind: 'custom', execution: 'vertex', direction: 'higher', default_threshold: 0.85 },
          { name: 'custom_response_quality', kind: 'custom', execution: 'local', direction: 'higher', default_threshold: null },
          { name: 'invocation_duration', kind: 'efficiency', execution: 'local', direction: 'lower', default_threshold: null },
          { name: 'token_usage', kind: 'efficiency', execution: 'local', direction: 'lower', default_threshold: null },
          { name: 'MULTI_TURN_TASK_SUCCESS', kind: 'hosted', execution: 'vertex', direction: 'higher', default_threshold: 0.85 },
        ],
      }),
      listEvalRuns: async (agent: string) =>
        runList(agent, [
          {
            ...run('r-adhoc', agent, 'basic-dataset'),
            created_at: '2026-11-27T00:25:00Z',
            finished_at: '2026-11-27T00:25:10Z',
            inference: { trials_per_case: 2 },
            metrics: [
              { name: 'token_usage', producer: 'CODE', threshold: null, mean: 1900, pass_rate: null },
              { name: 'invocation_duration', producer: 'CODE', threshold: null, mean: 12, pass_rate: null },
            ],
          },
        ]),
    });

    renderAt('app=billing_assistant');
    fireEvent.click(await runEvalButton());
    await waitFor(() => expect(document.getElementById('adk-eval-run-metric-pirate_translation_quality')).toBeTruthy());

    // Stem-recorded run on basic-dataset selects pirate-agent-eval and carries its trials=2.
    expect((document.getElementById('adk-eval-run-trials') as HTMLInputElement).value).toBe('2');
    // All 6 eval_config.yaml default_metrics are checked; unrelated custom_response_quality is unchecked.
    for (const name of [
      'pirate_translation_quality',
      'tool_call_policy',
      'final_response_quality',
      'invocation_duration',
      'token_usage',
      'MULTI_TURN_TASK_SUCCESS',
    ]) {
      expect((document.getElementById(`adk-eval-run-metric-${name}`) as HTMLInputElement).checked).toBe(true);
    }
    expect((document.getElementById('adk-eval-run-metric-custom_response_quality') as HTMLInputElement).checked).toBe(false);
    expect(document.getElementById('adk-eval-run-threshold-final_response_quality')?.textContent).toBe('≥0.85');
    expect(document.getElementById('adk-eval-run-threshold-MULTI_TURN_TASK_SUCCESS')?.textContent).toBe('≥0.85');
    expect(document.getElementById('adk-eval-run-command')?.textContent).toBe(
      'agents-cli eval run --dataset tests/eval/datasets/basic-dataset.json --metrics pirate_translation_quality,tool_call_policy,final_response_quality,invocation_duration,token_usage,MULTI_TURN_TASK_SUCCESS --trials 2',
    );
  });

  it('matches pre-branch runs recorded under a spaced display name via dataset.name and aliases', async () => {
    hub({
      listEvalDatasets: async (agent: string) =>
        ({
          schema: 'eval-dataset-list/v1',
          agent,
          notes: [],
          datasets: [
            {
              id: 'basic-dataset',
              name: 'Pirate agent eval',
              format: 'agents-cli',
              path: 'tests/eval/datasets/basic-dataset.json',
              aliases: ['Pirate agent eval'],
              version: 'a'.repeat(12),
              case_count: 19,
              tags: [],
            },
          ],
        }) as EvalDatasetListDoc,
      listEvalRuns: async (agent: string) =>
        runList(agent, [
          {
            ...run('r-spaced', agent, 'Pirate agent eval'),
            inference: { trials_per_case: 3 },
          },
        ]),
    });

    renderAt('app=billing_assistant');
    fireEvent.click(await runEvalButton());
    await waitFor(() => expect(document.getElementById('adk-eval-run-metric-FINAL_RESPONSE_MATCH')).toBeTruthy());
    expect((document.getElementById('adk-eval-run-metric-FINAL_RESPONSE_MATCH') as HTMLInputElement).checked).toBe(true);
    expect((document.getElementById('adk-eval-run-trials') as HTMLInputElement).value).toBe('3');
  });

  it('preselects the currently filtered dataset when opening Run eval from Evaluations', async () => {
    hub({
      listEvalDatasets: async (agent: string) => ({
        schema: 'eval-dataset-list/v1',
        agent,
        datasets: [
          { id: 'pirate-bench', name: 'Pirate Voice Benchmark', format: 'agents-cli', path: 'tests/eval/datasets/pirate-bench.json', version: 'a'.repeat(12), case_count: 12, tags: [] },
          { id: 'pirate-holdout', name: 'Pirate Holdout Set', format: 'agents-cli', path: 'tests/eval/datasets/pirate-holdout.json', version: 'b'.repeat(12), case_count: 6, tags: [] },
        ],
        notes: [],
      }),
      listEvalRuns: async (agent: string) =>
        runList(agent, [
          { ...run('r-holdout', agent, 'pirate-holdout'), created_at: '2026-11-27T05:37:34Z', finished_at: '2026-11-27T05:38:00Z' },
          { ...run('r-bench', agent, 'pirate-bench'), created_at: '2026-11-27T05:32:04Z', finished_at: '2026-11-27T05:37:00Z' },
        ]),
    });
    renderAt('app=billing_assistant&datasetName=pirate-bench');
    fireEvent.click(await runEvalButton());
    await waitFor(() => expect(document.getElementById('adk-eval-run-dataset')).toBeTruthy());
    expect(document.getElementById('adk-eval-run-dataset')?.textContent).toContain('Pirate Voice Benchmark');
    expect(document.getElementById('adk-eval-run-command')?.textContent).toContain('pirate-bench.json');
  });

  it('truncates long metric names with TruncatedText while keeping Custom/Local badges and threshold pills unclipped (round 4)', async () => {
    hub({
      listEvalMetrics: async () => ({
        schema: 'eval-metric-list/v1',
        metrics: [
          {
            name: 'pirate_persona_and_accuracy',
            kind: 'custom' as const,
            execution: 'local' as const,
            direction: 'higher' as const,
            default_threshold: 0.9,
            description: 'Custom pirate persona judge.',
          },
          {
            name: 'rubric_based_multi_turn_trajectory_quality_v1',
            kind: 'judge' as const,
            execution: 'local' as const,
            direction: 'higher' as const,
            default_threshold: null,
            description: 'Long built-in metric.',
          },
        ],
      }),
      listEvalRuns: async (agent: string) =>
        runList(agent, [
          {
            ...run('r-long', agent, 'smoke'),
            metrics: [{ name: 'pirate_persona_and_accuracy', producer: 'EVALUATOR_MODEL', threshold: 0.9, mean: 1.0, pass_rate: 1.0 }],
          },
        ]),
    });
    renderAt('app=billing_assistant');
    fireEvent.click(await runEvalButton());
    await waitFor(() => expect(document.getElementById('adk-eval-run-threshold-pirate_persona_and_accuracy')).toBeTruthy());

    const lines = [...document.querySelectorAll('[data-metric-line]')];
    expect(lines.length).toBe(2);
    for (const line of lines) {
      const nameEl = line.querySelector('[data-sdk-pattern="truncated-text"]');
      const badge = line.querySelector('[data-metric-execution]');
      expect(nameEl).toBeTruthy();
      expect(badge).toBeTruthy();
      expect(badge!.className).toContain('shrink-0');
      expect(badge!.parentElement!.className).toContain('flex');
      expect(badge!.parentElement!.parentElement!.className).not.toContain('truncate');
    }
  });

  it('bounds the metrics list in its own scroll area with many metrics so Trials, Cases, Command and footer stay visible (#1926)', async () => {
    const manyMetrics = Array.from({ length: 33 }, (_, i) => ({
      name: `metric_${String(i + 1).padStart(2, '0')}`,
      kind: (i < 3 ? 'custom' : 'code') as 'custom' | 'code',
      execution: 'local' as const,
      direction: 'higher' as const,
      default_threshold: i < 2 ? 0.9 : null,
      description: `Metric ${i + 1} description.`,
    }));
    hub({
      listEvalMetrics: async () => ({ schema: 'eval-metric-list/v1', metrics: manyMetrics }),
      listEvalRuns: async (agent: string) => runList(agent, [run('r1', agent)]),
    });
    renderAt('app=billing_assistant');
    fireEvent.click(await runEvalButton());
    await waitFor(() => expect(document.getElementById('adk-eval-run-metric-metric_33')).toBeTruthy());

    const list = document.getElementById('adk-eval-run-metrics')!;
    expect(list.className).toContain('overflow-y-auto');
    expect(list.className).toContain('max-h-');
    expect(list.className).toContain('relative');
    // Outer dialog body keeps `relative` so sr-only elements cannot inflate Dialog's overflow-hidden wrapper and shift footer.
    const form = document.getElementById('adk-eval-run')!;
    const body = form.querySelector('.overflow-y-auto')!;
    expect(body.className).toContain('relative');
    const footer = form.querySelector('footer')!;
    expect(footer.className).toContain('shrink-0');
    // Trials, Cases, Command and Cancel/Run footer are all present beside the bounded metrics list.
    expect(document.getElementById('adk-eval-run-trials')).toBeTruthy();
    expect(document.getElementById('adk-eval-run-cases')).toBeTruthy();
    expect(document.getElementById('adk-eval-run-command')).toBeTruthy();
    expect(within(footer).getByRole('button', { name: 'Cancel' })).toBeTruthy();
    expect(within(footer).getByRole('button', { name: 'Run' })).toBeTruthy();
  });

  it('supports optional Experiment selection (existing or new slug) and refreshes saved experiments on completion', async () => {
    const startEvalRun = vi.fn(async () => ({ job_id: 'eval-run-exp' }));
    const log = jobLog();
    const listEvalExperiments = vi.fn(async (agent: string) => ({
      schema: 'eval-experiments-list/v1' as const,
      agent,
      notes: [],
      experiments: [
        {
          experiment_id: 'smoke-ab',
          display_name: 'Smoke A/B',
          dataset_id: 'smoke',
          dataset_version: 'a'.repeat(12),
          baseline_run_id: 'r1',
          run_ids: ['r1'],
          created_at: '2026-11-20T00:00:00Z',
          updated_at: '2026-11-20T00:00:00Z',
        },
        {
          experiment_id: 'refunds-only',
          display_name: 'Refunds only',
          dataset_id: 'refunds',
          dataset_version: 'b'.repeat(12),
          baseline_run_id: 'r0',
          run_ids: ['r0'],
          created_at: '2026-11-20T00:00:00Z',
          updated_at: '2026-11-20T00:00:00Z',
        },
        {
          experiment_id: 'unversioned-smoke',
          display_name: 'Unversioned smoke',
          dataset_id: 'smoke',
          dataset_version: null,
          baseline_run_id: 'r1',
          run_ids: ['r1'],
          created_at: '2026-11-20T00:00:00Z',
          updated_at: '2026-11-20T00:00:00Z',
        },
        {
          experiment_id: 'bad--slug',
          display_name: 'Non-canonical slug',
          dataset_id: 'smoke',
          dataset_version: 'a'.repeat(12),
          baseline_run_id: 'r1',
          run_ids: ['r1'],
          created_at: '2026-11-20T00:00:00Z',
          updated_at: '2026-11-20T00:00:00Z',
        },
      ],
    }));
    hub({
      listEvalRuns: async (agent: string) => runList(agent, [run('r1', agent)]),
      listEvalExperiments,
      startEvalRun,
      streamJobEvents: () => log.stream(),
    });
    renderAt('app=billing_assistant');
    fireEvent.click(await runEvalButton());
    await waitFor(() => expect(document.getElementById('adk-eval-run-experiment')).toBeTruthy());

    // Open Experiment select: lists matching smoke experiment, omits other datasets, unversioned, and non-canonical IDs.
    fireEvent.click(document.getElementById('adk-eval-run-experiment')!);
    expect(await screen.findByRole('option', { name: /Smoke A\/B/ })).toBeTruthy();
    expect(screen.queryByRole('option', { name: /Refunds only/ })).toBeNull();
    expect(screen.queryByRole('option', { name: /Unversioned smoke/ })).toBeNull();
    expect(screen.queryByRole('option', { name: /Non-canonical slug/ })).toBeNull();
    fireEvent.click(screen.getByRole('option', { name: /Smoke A\/B/ }));
    expect(document.getElementById('adk-eval-run-command')?.textContent).toBe(
      'agents-cli eval run --dataset evals/smoke.json --metrics FINAL_RESPONSE_MATCH --experiment smoke-ab',
    );

    // Switch to New experiment… and validate canonical slug format and existing-ID collisions.
    fireEvent.click(document.getElementById('adk-eval-run-experiment')!);
    fireEvent.click(await screen.findByRole('option', { name: 'New experiment' }));
    const slugInput = (await waitFor(() => document.getElementById('adk-eval-run-experiment-new')!)) as HTMLInputElement;
    expect((dialogRun() as HTMLButtonElement).disabled).toBe(true);
    for (const bad of ['Bad_Slug!', '-', '-lead', 'trail-', 'two--hyphens']) {
      fireEvent.change(slugInput, { target: { value: bad } });
      expect(await screen.findByText('Use 1 to 64 lowercase letters, digits, or single hyphens between them.')).toBeTruthy();
      expect((dialogRun() as HTMLButtonElement).disabled).toBe(true);
    }
    for (const taken of ['smoke-ab', 'refunds-only']) {
      fireEvent.change(slugInput, { target: { value: taken } });
      expect(await screen.findByText('An experiment with this ID already exists.')).toBeTruthy();
      expect((dialogRun() as HTMLButtonElement).disabled).toBe(true);
    }

    fireEvent.change(slugInput, { target: { value: 'prompt-v12' } });
    expect((dialogRun() as HTMLButtonElement).disabled).toBe(false);
    expect(document.getElementById('adk-eval-run-command')?.textContent).toBe(
      'agents-cli eval run --dataset evals/smoke.json --metrics FINAL_RESPONSE_MATCH --experiment prompt-v12',
    );

    fireEvent.click(dialogRun());
    await waitFor(() =>
      expect(startEvalRun).toHaveBeenCalledWith(
        'billing_assistant',
        { dataset: 'evals/smoke.json', metrics: ['FINAL_RESPONSE_MATCH'], experiment: 'prompt-v12' },
        expect.anything(),
      ),
    );
    await waitFor(() => expect(document.getElementById('adk-eval-run-progress-experiment')?.textContent).toBe('Experiment: prompt-v12'));
    const expCallsBefore = listEvalExperiments.mock.calls.length;
    await act(async () => {
      log.eval({ event: 'result', status: 'completed', run: { run_id: 'r2', counts: { total: 2, passed: 2 } }, cases: [] });
      log.push({ type: 'job_end', state: 'succeeded', exit_code: 0 });
    });
    await waitFor(() => expect(listEvalExperiments.mock.calls.length).toBeGreaterThan(expCallsBefore));
    expect(document.getElementById('adk-eval-run-progress-experiment')?.textContent).toBe('Experiment: prompt-v12');
  });

  it('shows the existing saved experiment display name on EvalRunProgress line 1 and step/detail on line 2', async () => {
    const startEvalRun = vi.fn(async () => ({ job_id: 'eval-run-existing-exp' }));
    const log = jobLog();
    hub({
      listEvalRuns: async (agent: string) => runList(agent, [run('r1', agent)]),
      listEvalExperiments: async (agent: string) => ({
        schema: 'eval-experiments-list/v1' as const,
        agent,
        notes: [],
        experiments: [
          {
            experiment_id: 'smoke-ab',
            display_name: 'Smoke A/B',
            dataset_id: 'smoke',
            dataset_version: 'a'.repeat(12),
            baseline_run_id: 'r1',
            run_ids: ['r1'],
            created_at: '2026-11-20T00:00:00Z',
            updated_at: '2026-11-20T00:00:00Z',
          },
        ],
      }),
      startEvalRun,
      streamJobEvents: () => log.stream(),
    });
    renderAt('app=billing_assistant');
    fireEvent.click(await runEvalButton());
    await waitFor(() => expect(document.getElementById('adk-eval-run-experiment')).toBeTruthy());
    fireEvent.click(document.getElementById('adk-eval-run-experiment')!);
    fireEvent.click(await screen.findByRole('option', { name: /Smoke A\/B/ }));
    fireEvent.click(dialogRun());
    await waitFor(() => expect(document.getElementById('adk-eval-run-progress-experiment')?.textContent).toBe('Experiment: Smoke A/B'));

    await act(async () => {
      log.eval({ event: 'progress', phase: 'grade', status: 'started', step: 2, total_steps: 2 });
      log.eval({ event: 'log', phase: 'grade', message: 'Grading case 2 of 4...' });
    });
    const titleEl = document.getElementById('adk-eval-run-progress-title')!;
    const expEl = document.getElementById('adk-eval-run-progress-experiment')!;
    const stepLine = await waitFor(() => {
      const el = document.getElementById('adk-eval-run-progress-step-line');
      expect(el).toBeTruthy();
      return el!;
    });
    expect(titleEl.parentElement).toBe(expEl.parentElement);
    expect(stepLine).not.toBe(titleEl.parentElement);
    expect(document.getElementById('adk-eval-run-progress-step')?.textContent).toBe('Step 2 of 2: grading');
    expect(document.getElementById('adk-eval-run-progress-detail')?.textContent).toBe('Grading case 2 of 4...');
  });

  it('preselects metrics and trials from the selected experiment latest run ahead of eval_config.yaml default_metrics', async () => {
    hub({
      listEvalMetrics: async () => ({
        schema: 'eval-metric-list/v1',
        default_metrics: ['custom_response_quality'],
        metrics: [
          { name: 'custom_response_quality', kind: 'custom', execution: 'local', direction: 'higher', default_threshold: 0.8 },
          { name: 'GROUNDING', kind: 'hosted', execution: 'vertex', direction: 'higher', default_threshold: 0.7 },
          { name: 'rouge_1', kind: 'code', execution: 'local', direction: 'higher', default_threshold: 0.8 },
        ],
      }),
      listEvalRuns: async (agent: string) =>
        runList(agent, [
          {
            ...run('r-grounding', agent, 'smoke'),
            created_at: '2026-11-27T17:51:00Z',
            finished_at: '2026-11-27T17:51:26Z',
            inference: { trials_per_case: 2 },
            metrics: [{ name: 'GROUNDING', producer: 'EVALUATOR_MODEL', threshold: 0.7, mean: 0.9, pass_rate: 1.0 }],
          },
          {
            ...run('r-rouge', agent, 'smoke'),
            created_at: '2026-11-27T17:44:00Z',
            finished_at: '2026-11-27T17:44:51Z',
            inference: { trials_per_case: 1 },
            metrics: [{ name: 'rouge_1', producer: 'CODE', threshold: 0.8, mean: 0.6, pass_rate: 0.5 }],
          },
        ]),
      listEvalExperiments: async (agent: string) => ({
        schema: 'eval-experiments-list/v1' as const,
        agent,
        notes: [],
        experiments: [
          {
            experiment_id: 'manual-grounding',
            display_name: 'manually_saved_from_compare',
            dataset_id: 'smoke',
            dataset_version: 'a'.repeat(12),
            baseline_run_id: 'r-rouge',
            run_ids: ['r-rouge', 'r-grounding'],
            created_at: '2026-11-27T17:52:00Z',
            updated_at: '2026-11-27T17:52:00Z',
          },
          {
            experiment_id: 'rouge-only',
            display_name: 'Rouge check',
            dataset_id: 'smoke',
            dataset_version: 'a'.repeat(12),
            baseline_run_id: 'r-rouge',
            run_ids: ['r-rouge'],
            created_at: '2026-11-27T17:45:00Z',
            updated_at: '2026-11-27T17:45:00Z',
          },
        ],
      }),
    });

    renderAt('app=billing_assistant');
    fireEvent.click(await runEvalButton());
    await waitFor(() => expect(document.getElementById('adk-eval-run-metric-GROUNDING')).toBeTruthy());

    // With Experiment = None, eval_config.yaml default_metrics wins.
    expect((document.getElementById('adk-eval-run-metric-custom_response_quality') as HTMLInputElement).checked).toBe(true);
    expect((document.getElementById('adk-eval-run-metric-GROUNDING') as HTMLInputElement).checked).toBe(false);

    // Choosing manually_saved_from_compare preselects its latest run's metrics (GROUNDING) and trials (2).
    fireEvent.click(document.getElementById('adk-eval-run-experiment')!);
    fireEvent.click(await screen.findByRole('option', { name: /manually_saved_from_compare/ }));
    expect((document.getElementById('adk-eval-run-metric-GROUNDING') as HTMLInputElement).checked).toBe(true);
    expect((document.getElementById('adk-eval-run-metric-custom_response_quality') as HTMLInputElement).checked).toBe(false);
    expect((document.getElementById('adk-eval-run-trials') as HTMLInputElement).value).toBe('2');
    expect(document.getElementById('adk-eval-run-command')?.textContent).toBe(
      'agents-cli eval run --dataset evals/smoke.json --metrics GROUNDING --trials 2 --experiment manual-grounding',
    );

    // Switching to Rouge check switches metrics to rouge_1 and trials to 1.
    fireEvent.click(document.getElementById('adk-eval-run-experiment')!);
    fireEvent.click(await screen.findByRole('option', { name: /Rouge check/ }));
    expect((document.getElementById('adk-eval-run-metric-rouge_1') as HTMLInputElement).checked).toBe(true);
    expect((document.getElementById('adk-eval-run-metric-GROUNDING') as HTMLInputElement).checked).toBe(false);
    expect((document.getElementById('adk-eval-run-trials') as HTMLInputElement).value).toBe('1');

    // Switching back to None restores eval_config.yaml default_metrics.
    fireEvent.click(document.getElementById('adk-eval-run-experiment')!);
    fireEvent.click(await screen.findByRole('option', { name: 'None' }));
    expect((document.getElementById('adk-eval-run-metric-custom_response_quality') as HTMLInputElement).checked).toBe(true);
    expect((document.getElementById('adk-eval-run-metric-rouge_1') as HTMLInputElement).checked).toBe(false);
  });

  it('shows the selected metrics count and quiets the Experiment tooltip after changing Dataset (P13)', async () => {
    const { resetHoverForTests } = await import('../../../../sdk/core/popups/hover.ts');
    resetHoverForTests();
    hub({
      listEvalDatasets: async (agent: string) => ({
        schema: 'eval-dataset-list/v1',
        agent,
        datasets: [
          { id: 'holdout', name: 'Pirate Voice Holdout', format: 'agents-cli', path: 'tests/eval/datasets/holdout.json', case_count: 6, version: 'a'.repeat(12), tags: [] },
          { id: 'basic', name: 'basic-dataset', format: 'agents-cli', path: 'tests/eval/datasets/basic.json', case_count: 2, version: 'b'.repeat(12), tags: [] },
        ],
        notes: [],
      }),
      listEvalMetrics: async () => ({
        schema: 'eval-metric-list/v1',
        default_metrics: ['pirate_voice_and_accuracy', 'token_usage'],
        metrics: [
          { name: 'pirate_voice_and_accuracy', kind: 'custom', execution: 'local', direction: 'higher', default_threshold: 0.9 },
          { name: 'rouge_1', kind: 'code', execution: 'local', direction: 'higher' },
          { name: 'token_usage', kind: 'code', execution: 'local', direction: 'lower' },
        ],
      }),
      listEvalRuns: async (agent: string) => runList(agent, [run('r1', agent, 'holdout')]),
    });

    renderAt('app=billing_assistant');
    fireEvent.click(await runEvalButton());
    await waitFor(() => expect(document.getElementById('adk-eval-run-metrics-count')).toBeTruthy());

    // Selected count updates live beside the Metrics label.
    expect(document.getElementById('adk-eval-run-metrics-count')?.textContent).toBe('2 selected');
    fireEvent.click(document.getElementById('adk-eval-run-metric-rouge_1')!);
    expect(document.getElementById('adk-eval-run-metrics-count')?.textContent).toBe('3 selected');

    // Simulate a real pointer position over the Dataset option / uncovered Experiment field, then pick Dataset.
    window.dispatchEvent(new PointerEvent('pointermove', { clientX: 500, clientY: 300, pointerType: 'mouse' }));
    fireEvent.click(document.getElementById('adk-eval-run-dataset')!);
    fireEvent.click(await screen.findByRole('option', { name: /basic-dataset/ }));

    // A synthetic mouseenter at the same resting coordinates on the uncovered Experiment box does not open its tooltip.
    const expTrigger = document.getElementById('adk-eval-run-experiment')!;
    const expTipAnchor = expTrigger.parentElement!;
    fireEvent.mouseEnter(expTipAnchor, { clientX: 500, clientY: 300 });
    expect(document.querySelector('[role="tooltip"]')).toBeNull();

    // Moving the pointer genuinely re-arms hover, and focusing Trials per case dismisses the open tooltip.
    window.dispatchEvent(new PointerEvent('pointermove', { clientX: 520, clientY: 310, pointerType: 'mouse' }));
    fireEvent.mouseEnter(expTipAnchor, { clientX: 520, clientY: 310 });
    await waitFor(() => expect(document.querySelector('[role="tooltip"]')?.textContent).toContain('--experiment'));

    const trials = document.getElementById('adk-eval-run-trials')!;
    fireEvent.focusIn(trials);
    await waitFor(() => expect(document.querySelector('[role="tooltip"]')).toBeNull());
    resetHoverForTests();
  });

  it('closes New eval run on Escape and route navigation, stays closed on Back/Forward, and survives non-view query rewrites (P6)', async () => {
    hub({});
    let navTo: ((to: string | number) => void) | null = null;
    const NavCapture: React.FC = () => {
      const navigate = useNavigate();
      navTo = (to) => {
        if (typeof to === 'number') navigate(to);
        else navigate(to);
      };
      return null;
    };
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <PlatformQueryProvider client={testHubClient} queryClient={qc}>
        <MemoryRouter initialEntries={[agentUrl('/eval-runs', 'app=billing_assistant&tab=runs')]}>
          <NavCapture />
          <EvalRunsView />
        </MemoryRouter>
      </PlatformQueryProvider>,
    );

    // 1. Escape closes the dialog when no tooltip is open.
    fireEvent.click(await runEvalButton());
    await waitFor(() => expect(screen.getByRole('dialog')).toBeTruthy());
    await waitFor(() => expect(document.getElementById('adk-eval-run-trials')).toBeTruthy());
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    // 2. Normalizing a non-view param (?tab=runs -> stripped) keeps the dialog open and preserves form state.
    fireEvent.click(await runEvalButton());
    await waitFor(() => expect(document.getElementById('adk-eval-run-trials')).toBeTruthy());
    fireEvent.change(document.getElementById('adk-eval-run-trials')!, { target: { value: '3' } });
    act(() => {
      navTo?.(agentUrl('/eval-runs', 'app=billing_assistant'));
    });
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect((document.getElementById('adk-eval-run-trials') as HTMLInputElement).value).toBe('3');

    // 3. Navigating to a run closes the dialog, and navigating Back to the list does not reopen it.
    act(() => {
      navTo?.(agentUrl('/eval-runs', 'app=billing_assistant&run=r1'));
    });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    act(() => {
      navTo?.(-1);
    });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Run eval' })).toBeTruthy());
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('shows visible hover tooltips on metric threshold pills and Trials per case (r11 #7)', async () => {
    hub({
      listEvalMetrics: async () => ({
        schema: 'eval-metric-list/v1',
        default_metrics: ['pirate_voice_and_accuracy'],
        metrics: [
          {
            name: 'pirate_voice_and_accuracy',
            kind: 'custom',
            execution: 'local',
            direction: 'higher',
            default_threshold: 0.9,
            description: 'Custom pirate judge.',
          },
        ],
      }),
    });
    renderAt('app=billing_assistant');
    fireEvent.click(await runEvalButton());
    const thresholdPill = await waitFor(() => {
      const el = document.getElementById('adk-eval-run-threshold-pirate_voice_and_accuracy');
      expect(el).toBeTruthy();
      return el!;
    });

    // Hovering the threshold pill shows a visible kit tooltip explaining the bar and config file.
    fireEvent.mouseEnter(thresholdPill);
    await waitFor(() => expect(document.querySelector('[role="tooltip"]')?.textContent).toContain('eval config'));
    fireEvent.mouseLeave(thresholdPill);
    await waitFor(() => expect(document.querySelector('[role="tooltip"]')).toBeNull());

    // Hovering Trials per case field box shows its visible kit tooltip.
    const trialsBox = document.getElementById('adk-eval-run-trials')!.closest('[data-filled-field]')!.parentElement!;
    fireEvent.mouseEnter(trialsBox);
    await waitFor(() => expect(document.querySelector('[role="tooltip"]')?.textContent).toContain('--trials'));
  });

  it('shows an inline ErrorState with Refresh in NewEvalRunDialog when listEvalExperiments fails and retries without submitting', async () => {
    let fail = true;
    const startEvalRun = vi.fn();
    const listEvalExperiments = vi.fn(async (agent: string) => {
      if (fail) throw new HubError('saved experiments unavailable', 503, 'upstream');
      return {
        schema: 'eval-experiments-list/v1' as const,
        agent,
        notes: [],
        experiments: [
          {
            experiment_id: 'prompt-tune',
            display_name: 'Prompt tune',
            dataset_id: 'smoke',
            dataset_version: 'a'.repeat(12),
            baseline_run_id: 'r1',
            run_ids: ['r1'],
            created_at: '2026-11-20T00:00:00Z',
            updated_at: '2026-11-20T00:00:00Z',
          },
        ],
      };
    });
    hub({ listEvalExperiments, startEvalRun });
    renderAt('app=billing_assistant');
    fireEvent.click(await runEvalButton());

    const alert = await waitFor(() => {
      const el = document.getElementById('adk-eval-run-experiments-error');
      expect(el).toBeTruthy();
      return el!;
    });
    expect(alert.getAttribute('role')).toBe('alert');
    expect(alert.getAttribute('data-sdk-variant')).toBe('inline');
    expect(alert.textContent).toContain('saved experiments unavailable');

    fail = false;
    const callsBefore = listEvalExperiments.mock.calls.length;
    fireEvent.click(document.getElementById('adk-eval-run-experiments-error-retry')!);
    await waitFor(() => expect(document.getElementById('adk-eval-run-experiments-error')).toBeNull());
    expect(startEvalRun).not.toHaveBeenCalled();
    expect(listEvalExperiments.mock.calls.length).toBeGreaterThan(callsBefore);
  });

  it('settles as interrupted instead of succeeded when the event stream closes without job_end', async () => {
    window.localStorage.setItem('acc.evalRunJobs', JSON.stringify({ billing_assistant: 'eval-run-restarted' }));
    const listEvalRuns = vi.fn(async (agent: string) => runList(agent, [run('r1', agent)]));
    hub({
      listEvalRuns,
      async *streamJobEvents(): AsyncIterable<JobEvent> {
        yield {
          offset: 0,
          type: 'stdout',
          text: JSON.stringify({ schema: 'eval-run-event/v1', event: 'progress', phase: 'generate', status: 'started' }),
        };
      },
    });
    renderAt('app=billing_assistant');

    const progress = await waitFor(() => {
      const el = document.getElementById('adk-eval-run-progress');
      expect(el?.dataset.phase).toBe('interrupted');
      return el!;
    });
    expect(progress.textContent).toContain('warning');
    expect(progress.textContent).toContain('Eval run interrupted: the stream closed before the run finished.');
    expect(progress.textContent).not.toContain('Eval run finished');
    expect(document.getElementById('adk-eval-run-progress-open')).toBeNull();
    expect(document.getElementById('adk-eval-run-progress-dismiss')).toBeTruthy();
    expect(toast.current()?.message).toContain('Eval run interrupted');
    expect(toast.current()?.action).toBeUndefined();
    expect(window.localStorage.getItem('acc.evalRunJobs')).toBe('{}');
    expect((screen.getByRole('button', { name: 'Run eval' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('keeps the error message when the event stream closes without job_end after an error event', async () => {
    hub({
      listEvalRuns: async (agent: string) => runList(agent, [run('r1', agent)]),
      startEvalRun: async () => ({ job_id: 'eval-run-err-eof' }),
      async *streamJobEvents(): AsyncIterable<JobEvent> {
        yield {
          offset: 0,
          type: 'error',
          error: { code: 'failed', message: 'Judge quota exhausted.', exit_code: 1, step: 'grade' },
        };
      },
    });
    renderAt('app=billing_assistant');
    fireEvent.click(await runEvalButton());
    await waitFor(() => expect(document.getElementById('adk-eval-run-metric-FINAL_RESPONSE_MATCH')).toBeTruthy());
    fireEvent.click(dialogRun());

    const progress = await waitFor(() => {
      const el = document.getElementById('adk-eval-run-progress');
      expect(el?.dataset.phase).toBe('interrupted');
      return el!;
    });
    expect(progress.textContent).toContain('Eval run interrupted: Judge quota exhausted.');
    expect(toast.current()?.message).toBe('Eval run interrupted: Judge quota exhausted.');
  });

  it('disambiguates colliding dataset display names with relative path and singularizes 1 case (#2001)', async () => {
    hub({
      listEvalRuns: async (agent: string) => runList(agent, []),
      listEvalDatasets: async (agent: string) =>
        ({
          schema: 'eval-dataset-list/v1',
          agent,
          notes: [],
          datasets: [
            {
              id: 'unit_smoke',
              name: 'Failing Unit Smoke Test',
              format: 'adk-evalset',
              path: 'tests/unit_smoke.test.json',
              version: 'a'.repeat(12),
              case_count: 1,
              tags: [],
            },
            {
              id: 'adk_convention',
              name: 'Failing Unit Smoke Test',
              format: 'adk-evalset',
              path: 'test_files/adk_convention.test.json',
              version: 'b'.repeat(12),
              case_count: 2,
              tags: [],
            },
            {
              id: 'unique_suite',
              name: 'Unique Suite',
              format: 'agents-cli',
              path: 'evals/unique.json',
              version: 'c'.repeat(12),
              case_count: 1,
              tags: [],
            },
          ],
        }) as EvalDatasetListDoc,
    });
    renderAt('app=billing_assistant');
    fireEvent.click(await runEvalButton());

    await waitFor(() => expect(document.getElementById('adk-eval-run-dataset')).toBeTruthy());
    expect(document.getElementById('adk-eval-run-dataset')?.textContent).toContain(
      'Failing Unit Smoke Test (tests/unit_smoke.test.json) (1 case)',
    );
    expect(document.getElementById('adk-eval-run-dataset')?.textContent).not.toContain('1 cases');

    fireEvent.click(document.getElementById('adk-eval-run-dataset')!);
    expect(await screen.findByRole('option', { name: 'Failing Unit Smoke Test (tests/unit_smoke.test.json) (1 case)' })).toBeTruthy();
    const secondOption = screen.getByRole('option', { name: 'Failing Unit Smoke Test (test_files/adk_convention.test.json) (2 cases)' });
    expect(secondOption).toBeTruthy();
    expect(screen.getByRole('option', { name: 'Unique Suite (1 case)' })).toBeTruthy();

    fireEvent.click(secondOption);
    await waitFor(() =>
      expect(document.getElementById('adk-eval-run-command')?.textContent).toContain('--dataset test_files/adk_convention.test.json'),
    );
  });

  it('groups metrics into Project config, Local, Vertex, shows config_source and default_trials, and includes custom scale note', async () => {
    hub({
      listEvalRuns: async (agent: string) => runList(agent, []),
      listEvalMetrics: async () => ({
        schema: 'eval-metric-list/v1',
        default_metrics: ['rouge_1', 'clarity_custom'],
        config_source: 'tests/eval/eval_config.yaml',
        default_trials: 4,
        metrics: [
          {
            name: 'clarity_custom',
            kind: 'custom',
            execution: 'local',
            direction: 'higher',
            scale: [1, 5],
            default_threshold: 4,
            description: 'Custom 1-to-5 clarity score.',
          },
          { name: 'rouge_1', kind: 'code', execution: 'local', direction: 'higher', scale: [0, 1], default_threshold: 0.8 },
          { name: 'tool_trajectory', kind: 'code', execution: 'local', direction: 'higher', scale: [0, 1] },
          { name: 'HALLUCINATION', kind: 'hosted', execution: 'vertex', direction: 'lower', description: 'Checks factual grounding.' },
        ],
      }),
    });
    renderAt('app=billing_assistant');
    fireEvent.click(await runEvalButton());

    await waitFor(() => expect(document.getElementById('adk-eval-run-config')).toBeTruthy());
    expect(document.getElementById('adk-eval-run-config')?.textContent).toContain('tests/eval/eval_config.yaml');
    expect((document.getElementById('adk-eval-run-trials') as HTMLInputElement).value).toBe('4');
    expect(document.getElementById('adk-eval-run-metrics-group-config')?.textContent).toBe('Project config');
    expect(document.getElementById('adk-eval-run-metrics-group-local')?.textContent).toBe('Local');
    expect(document.getElementById('adk-eval-run-metrics-group-vertex')?.textContent).toBe('Vertex');
    expect(document.getElementById('adk-eval-run-metric-clarity_custom-help')?.textContent).toContain('Scale: 1 to 5.');
    expect((document.getElementById('adk-eval-run-metric-rouge_1') as HTMLInputElement).checked).toBe(true);
    expect((document.getElementById('adk-eval-run-metric-clarity_custom') as HTMLInputElement).checked).toBe(true);
    expect((document.getElementById('adk-eval-run-metric-tool_trajectory') as HTMLInputElement).checked).toBe(false);
  });

  it('preselects blank-slate metrics matching dataset reference fields without selecting paid judges', async () => {
    hub({
      listEvalRuns: async (agent: string) => runList(agent, []),
      listEvalMetrics: async () => ({
        schema: 'eval-metric-list/v1',
        metrics: [
          { name: 'rouge_1', kind: 'code', execution: 'local', direction: 'higher', scale: [0, 1] },
          { name: 'tool_trajectory', kind: 'code', execution: 'local', direction: 'higher', scale: [0, 1] },
          { name: 'token_usage', kind: 'efficiency', execution: 'local', direction: 'lower' },
          { name: 'COHERENCE', kind: 'hosted', execution: 'vertex', direction: 'higher' },
        ],
      }),
      getEvalDataset: async (agent: string, id: string) => ({
        schema: 'eval-dataset-show/v1',
        agent,
        notes: [],
        dataset: {
          id,
          name: id,
          format: 'agents-cli',
          path: 'tests/eval/datasets/smoke.json',
          version: 'sha256:abc',
          case_count: 1,
          metadata: {},
          cases: [
            {
              eval_case_id: 'hello-world',
              case_version: 'sha256:1',
              prompt: 'Say hello',
              reference: { response: 'Hello!' },
              metadata: {},
            },
          ],
        },
      }),
    });
    renderAt('app=billing_assistant');
    fireEvent.click(await runEvalButton());

    await waitFor(() => expect(document.getElementById('adk-eval-run-metric-rouge_1')).toBeTruthy());
    await waitFor(() => expect((document.getElementById('adk-eval-run-metric-tool_trajectory') as HTMLInputElement).checked).toBe(false));
    expect((document.getElementById('adk-eval-run-metric-rouge_1') as HTMLInputElement).checked).toBe(true);
    expect((document.getElementById('adk-eval-run-metric-COHERENCE') as HTMLInputElement).checked).toBe(false);
  });

  it('does not speculatively fetch getEvalDataset while listEvalMetrics or listEvalRuns is still pending', async () => {
    const getEvalDataset = vi.fn();
    type MetricDoc = Awaited<ReturnType<NonNullable<HubClient['listEvalMetrics']>>>;
    let resolveMetrics: ((doc: MetricDoc) => void) | undefined;
    hub({
      listEvalMetrics: () =>
        new Promise<MetricDoc>((resolve) => {
          resolveMetrics = resolve;
        }),
      listEvalRuns: async (agent: string) => runList(agent, [run('r1', agent)]),
      getEvalDataset,
    });
    renderAt('app=billing_assistant');
    fireEvent.click(await runEvalButton());
    await screen.findByRole('dialog');
    expect(getEvalDataset).not.toHaveBeenCalled();

    resolveMetrics?.({
      schema: 'eval-metric-list/v1',
      default_metrics: ['rouge_1'],
      metrics: [{ name: 'rouge_1', kind: 'code', execution: 'local', direction: 'higher', scale: [0, 1] }],
    });
    await waitFor(() => expect(document.getElementById('adk-eval-run-metric-rouge_1')).toBeTruthy());
    expect(getEvalDataset).not.toHaveBeenCalled();
  });

  it('renders Custom badge and Project config group for custom: true metrics even when kind is code or llm_judge (#2647)', async () => {
    hub({
      listEvalRuns: async (agent: string) => runList(agent, []),
      listEvalMetrics: async () => ({
        schema: 'eval-metric-list/v1',
        metrics: [
          {
            name: 'custom_code_check',
            kind: 'code',
            custom: true,
            execution: 'local',
            direction: 'higher',
            default_threshold: 1,
            custom_function_file: 'evals/checks.py',
            description: 'Custom Python function metric.',
          },
          {
            name: 'custom_rubric_judge',
            kind: 'llm_judge',
            custom: true,
            execution: 'local',
            direction: 'higher',
            default_threshold: 0.85,
            judge_model: 'gemini-2.5-pro',
            description: 'Custom LLM judge metric.',
          },
          {
            name: 'legacy_custom_metric',
            kind: 'custom',
            execution: 'local',
            direction: 'higher',
            description: 'Legacy custom metric without custom boolean.',
          },
          {
            name: 'rouge_1',
            kind: 'code',
            execution: 'local',
            direction: 'higher',
            description: 'Built-in code metric.',
          },
          {
            name: 'hallucinations_v1',
            kind: 'judge',
            execution: 'local',
            direction: 'higher',
            description: 'Built-in local judge metric.',
          },
          {
            name: 'SAFETY',
            kind: 'hosted',
            execution: 'vertex',
            direction: 'higher',
            description: 'Built-in hosted Vertex metric.',
          },
        ],
      }),
    });
    renderAt('app=billing_assistant');
    fireEvent.click(await runEvalButton());
    await waitFor(() => expect(document.getElementById('adk-eval-run-metric-custom_code_check')).toBeTruthy());

    const badgeOf = (name: string) =>
      document.getElementById(`adk-eval-run-metric-${name}`)?.closest('[data-metric-line]')?.querySelector('[data-metric-execution]')?.textContent;

    expect(badgeOf('custom_code_check')).toBe('Custom');
    expect(badgeOf('custom_rubric_judge')).toBe('Custom');
    expect(badgeOf('legacy_custom_metric')).toBe('Custom');
    expect(badgeOf('rouge_1')).toBe('Local');
    expect(badgeOf('hallucinations_v1')).toBe('Local');
    expect(badgeOf('SAFETY')).toBe('Vertex');

    const configGroup = document.getElementById('adk-eval-run-metrics-group-config')?.parentElement;
    const localGroup = document.getElementById('adk-eval-run-metrics-group-local')?.parentElement;
    const vertexGroup = document.getElementById('adk-eval-run-metrics-group-vertex')?.parentElement;
    expect(configGroup?.querySelector('#adk-eval-run-metric-custom_code_check')).toBeTruthy();
    expect(configGroup?.querySelector('#adk-eval-run-metric-custom_rubric_judge')).toBeTruthy();
    expect(configGroup?.querySelector('#adk-eval-run-metric-legacy_custom_metric')).toBeTruthy();
    expect(localGroup?.querySelector('#adk-eval-run-metric-rouge_1')).toBeTruthy();
    expect(localGroup?.querySelector('#adk-eval-run-metric-hallucinations_v1')).toBeTruthy();
    expect(vertexGroup?.querySelector('#adk-eval-run-metric-SAFETY')).toBeTruthy();
  });

  it('default preselection selects built-in code metrics and does not auto-select custom code metrics (#2647)', async () => {
    hub({
      listEvalRuns: async (agent: string) => runList(agent, []),
      listEvalMetrics: async () => ({
        schema: 'eval-metric-list/v1',
        metrics: [
          {
            name: 'custom_code_check',
            kind: 'code',
            custom: true,
            execution: 'local',
            direction: 'higher',
            custom_function_file: 'evals/checks.py',
          },
          {
            name: 'rouge_1',
            kind: 'code',
            execution: 'local',
            direction: 'higher',
          },
          {
            name: 'tool_trajectory',
            kind: 'code',
            execution: 'local',
            direction: 'higher',
          },
          {
            name: 'SAFETY',
            kind: 'hosted',
            execution: 'vertex',
            direction: 'higher',
          },
        ],
      }),
    });
    renderAt('app=billing_assistant');
    fireEvent.click(await runEvalButton());
    await waitFor(() => expect(document.getElementById('adk-eval-run-metric-rouge_1')).toBeTruthy());

    expect((document.getElementById('adk-eval-run-metric-rouge_1') as HTMLInputElement).checked).toBe(true);
    expect((document.getElementById('adk-eval-run-metric-tool_trajectory') as HTMLInputElement).checked).toBe(true);
    expect((document.getElementById('adk-eval-run-metric-custom_code_check') as HTMLInputElement).checked).toBe(false);
    expect((document.getElementById('adk-eval-run-metric-SAFETY') as HTMLInputElement).checked).toBe(false);
  });
});
