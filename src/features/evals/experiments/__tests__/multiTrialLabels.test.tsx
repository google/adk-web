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

// Multi-trial runs: trials are labeled as trials (with `N cases × K`) rather than cases across Compare,
// single-run summary tiles, Dataset > Runs tab, Run eval completion toast/status, and eval verdict reasons.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import type { EvalDatasetDoc, EvalDatasetListDoc, EvalRunDoc, EvalRunListDoc, HubClient, JobEvent } from '../../../../hub/index.ts';
import { createFakeHubClient } from '../../../../hub/testing/index.ts';
import { agentUrl } from '../../../../platform/core/__tests__/agentUrl.ts';
import { decodeEvalRun } from '../../../../platform/evals/evalRunModel.ts';
import { evalVerdictOf, evalVerdictReason } from '../../../../platform/evals/evalVerdict.ts';
import { EvalRunsView } from '../../runs/EvalRunsView.tsx';
import { resetEvalRunJobsForTests } from '../../dialogs/evalRunJobStore.ts';
import { toast } from '../../../../sdk/patterns/toast/toastStore.ts';

import { PlatformQueryProvider } from '../../../../platform/query/index.ts';

let testHubClient: HubClient | undefined;
vi.mock('../../../../platform/core/runtimeScope.ts', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  listApps: () => Promise.resolve(['billing_assistant']),
}));

const AGENT = 'billing_assistant';
const DS_ID = 'pirate_voice_benchmark';
const DS_VER = 'sha256:b5eba9ca1b94';

function makeRun(opts: {
  runId: string;
  createdAt: string;
  caseCount: number;
  trialsPerCase: number;
  passed: number;
  failed: number;
  mean: number;
  fingerprint: string;
}) {
  const total = opts.caseCount * opts.trialsPerCase;
  const verdict = opts.failed > 0 || opts.mean < 0.9 ? 'FAIL' : 'PASS';
  return {
    run_id: opts.runId,
    kind: 'inference_and_grade',
    state: 'COMPLETED',
    verdict,
    eval_verdict: {
      verdict: verdict === 'PASS' ? 'passing' : 'below_gate',
      baseline_run_id: null,
      dataset_changed: false,
      all_crashed: false,
    },
    engine: 'agents-cli',
    engine_version: '2.0.0a1',
    trajectory_format: 'atif',
    experiment: null,
    batch_id: null,
    display_name: DS_ID,
    created_at: opts.createdAt,
    finished_at: opts.createdAt,
    agent: { name: AGENT, framework: 'google-adk', model: 'gemini-2.5-flash-lite' },
    code: { commit: null, branch: null, dirty: null },
    dataset: { id: DS_ID, name: DS_ID, version: DS_VER, case_count: opts.caseCount },
    inference: { model: 'gemini-2.5-flash-lite', trials_per_case: opts.trialsPerCase },
    metrics: [
      {
        name: 'pirate_authenticity',
        producer: 'EVALUATOR_MODEL',
        direction: 'higher',
        threshold: 0.9,
        mean: opts.mean,
        pass_rate: opts.passed / total,
        kind: 'llm_judge',
      },
    ],
    counts: {
      total,
      passed: opts.passed,
      failed: opts.failed,
      errored: 0,
      infra_excluded: 0,
      scheduled: total,
      trajectories: total,
      agent_errors: 0,
      graded: total,
      judge_errors: 0,
    },
    usage: { input_tokens: 1000 * total, output_tokens: 500 * total, cost_usd: 0.03 * total, duration_seconds: 10 * total, timed_trials: total },
    labels: { fingerprint: opts.fingerprint },
  };
}

function makeCases(runId: string, caseCount: number, trialsPerCase: number, passedCount: number) {
  const rows = [];
  let idx = 0;
  for (let c = 0; c < caseCount; c++) {
    for (let t = 0; t < trialsPerCase; t++) {
      const ok = idx < passedCount;
      idx++;
      rows.push({
        case_id: `case_${c + 1}`,
        sample_index: t,
        outcome: ok ? 'pass' : 'fail',
        status: 'OK',
        trajectory_id: `eval:${runId}:case_${c + 1}:${t}`,
        duration_seconds: 10,
        usage: { input_tokens: 1000, output_tokens: 500, cost_usd: 0.03 },
        annotations: [
          {
            key: 'metric/pirate_authenticity',
            producer: 'EVALUATOR_MODEL',
            verdict: ok ? 'POSITIVE' : 'NEGATIVE',
            score: ok ? 1.0 : 0.5,
            threshold: 0.9,
            passed: ok,
          },
        ],
      });
    }
  }
  return rows;
}

const SINGLE_RUN = makeRun({
  runId: 'run-single',
  createdAt: '2026-11-27T02:54:28Z',
  caseCount: 12,
  trialsPerCase: 1,
  passed: 9,
  failed: 3,
  mean: 0.875,
  fingerprint: 'fp_single',
});

const MULTI_RUN = makeRun({
  runId: 'run-multi',
  createdAt: '2026-11-27T02:59:05Z',
  caseCount: 12,
  trialsPerCase: 2,
  passed: 24,
  failed: 0,
  mean: 1.0,
  fingerprint: 'fp_multi',
});

const LIST_DOC = {
  schema: 'eval-runs-list/v1',
  agent: AGENT,
  runs: [MULTI_RUN, SINGLE_RUN],
  notes: [],
} as unknown as EvalRunListDoc;

const SHOW_DOCS: Record<string, EvalRunDoc> = {
  'run-single': {
    schema: 'eval-runs-show/v1',
    run: SINGLE_RUN,
    cases: makeCases('run-single', 12, 1, 9),
    notes: [],
  } as unknown as EvalRunDoc,
  'run-multi': {
    schema: 'eval-runs-show/v1',
    run: MULTI_RUN,
    cases: makeCases('run-multi', 12, 2, 24),
    notes: [],
  } as unknown as EvalRunDoc,
};

function setupHub(overrides: Partial<HubClient> = {}) {
  const client = createFakeHubClient({
    transport: 'http',
    listEvalRuns: async () => LIST_DOC,
    getEvalRun: async (_a, id) => SHOW_DOCS[id]!,
    listEvalDatasets: async () =>
      ({
        schema: 'eval-dataset-list/v1',
        agent: AGENT,
        notes: [],
        datasets: [{ id: DS_ID, name: DS_ID, format: 'agents-cli', path: 'tests/eval/datasets/pirate-bench.json', version: DS_VER, case_count: 12, tags: [] }],
      }) as EvalDatasetListDoc,
    getEvalDataset: async () =>
      ({
        schema: 'eval-dataset-show/v1',
        agent: AGENT,
        notes: [],
        dataset: {
          id: DS_ID,
          name: DS_ID,
          format: 'agents-cli',
          path: 'tests/eval/datasets/pirate-bench.json',
          version: DS_VER,
          case_count: 12,
          metadata: {},
          cases: Array.from({ length: 12 }, (_, i) => ({
            eval_case_id: `case_${i + 1}`,
            prompt: `Prompt ${i + 1}`,
            reference: { response: `Answer ${i + 1}`, tool_calls: [] },
            metadata: {},
          })),
        },
      }) as unknown as EvalDatasetDoc,
    listEvalMetrics: async () => ({ schema: 'eval-metric-list/v1', agent: AGENT, metrics: [{ name: 'pirate_authenticity', kind: 'llm_judge', execution: 'local', default_threshold: 0.9 }], notes: [] }) as never,
    ...overrides,
  });
  testHubClient = client;
  return client;
}

afterEach(() => {
  cleanup();
  resetEvalRunJobsForTests();
  toast.dismiss();
  testHubClient = undefined;
});

describe('multi-trial runs label trials and cases honestly (#1905)', () => {
  it('propagates dataset.case_count and inference.trials_per_case onto EvalRun', () => {
    const run = decodeEvalRun(MULTI_RUN)!;
    expect(run.dataset.caseCount).toBe(12);
    expect(run.inference.trialsPerCase).toBe(2);
  });

  it('uses one "Trials passed" row label with per-run "N cases × K" breakdown in a mixed 1-trial vs 2-trial Compare', async () => {
    setupHub();
    const baseId = 'run-single';
    const multiId = 'run-multi';
    render(
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[agentUrl('/eval-runs', `app=${AGENT}&base=${encodeURIComponent(baseId)}&exp=${encodeURIComponent(baseId)},${encodeURIComponent(multiId)}`)]}>
          <EvalRunsView />
        </MemoryRouter>
      </PlatformQueryProvider>,
    );

    const singlePassed = await waitFor(() => {
      const el = document.getElementById('adk-eval-exp-results-A-passed');
      expect(el).toBeTruthy();
      return el!;
    });
    const multiPassed = document.getElementById('adk-eval-exp-results-B-passed')!;
    expect(singlePassed.textContent).toContain('Trials passed');
    expect(singlePassed.textContent).not.toContain('Cases passed');
    expect(singlePassed.textContent).toContain('9 of 12');
    expect(singlePassed.textContent).toContain('12 cases × 1');

    expect(multiPassed.textContent).toContain('Trials passed');
    expect(multiPassed.textContent).not.toContain('Cases passed');
    expect(multiPassed.textContent).toContain('24 of 24');
    expect(multiPassed.textContent).toContain('12 cases × 2');

    const singleTrials = document.getElementById('adk-eval-exp-results-A-trials')!;
    const multiTrials = document.getElementById('adk-eval-exp-results-B-trials')!;
    expect(singleTrials.textContent).toContain('Trials scored');
    expect(singleTrials.textContent).toContain('12 of 12');
    expect(singleTrials.textContent).toContain('12 cases × 1');
    expect(multiTrials.textContent).toContain('Trials scored');
    expect(multiTrials.textContent).toContain('24 of 24');
    expect(multiTrials.textContent).toContain('12 cases × 2');
  });

  it('keeps "Cases passed" across both columns when comparing two single-trial runs', async () => {
    const secondSingle = makeRun({
      runId: 'run-single-2',
      createdAt: '2026-11-27T02:58:00Z',
      caseCount: 12,
      trialsPerCase: 1,
      passed: 11,
      failed: 1,
      mean: 0.95,
      fingerprint: 'fp_single_2',
    });
    setupHub({
      listEvalRuns: async () =>
        ({
          schema: 'eval-runs-list/v1',
          agent: AGENT,
          runs: [secondSingle, SINGLE_RUN],
          notes: [],
        }) as unknown as EvalRunListDoc,
      getEvalRun: async (_a, id) =>
        id === 'run-single-2'
          ? ({ schema: 'eval-runs-show/v1', run: secondSingle, cases: makeCases('run-single-2', 12, 1, 11), notes: [] } as unknown as EvalRunDoc)
          : SHOW_DOCS[id]!,
    });
    const baseId = 'run-single';
    const otherId = 'run-single-2';
    render(
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[agentUrl('/eval-runs', `app=${AGENT}&base=${encodeURIComponent(baseId)}&exp=${encodeURIComponent(baseId)},${encodeURIComponent(otherId)}`)]}>
          <EvalRunsView />
        </MemoryRouter>
      </PlatformQueryProvider>,
    );

    const aPassed = await waitFor(() => {
      const el = document.getElementById('adk-eval-exp-results-A-passed');
      expect(el).toBeTruthy();
      return el!;
    });
    const bPassed = document.getElementById('adk-eval-exp-results-B-passed')!;
    expect(aPassed.textContent).toContain('Cases passed');
    expect(aPassed.textContent).toContain('9 of 12');
    expect(aPassed.textContent).not.toContain('cases ×');
    expect(bPassed.textContent).toContain('Cases passed');
    expect(bPassed.textContent).toContain('11 of 12');
    expect(bPassed.textContent).not.toContain('cases ×');
  });

  it('shows "12 cases × 2" under Trials scored on a single multi-trial run page', async () => {
    setupHub();
    const multiId = 'run-multi';
    render(
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[agentUrl('/eval-runs', `app=${AGENT}&exp=${encodeURIComponent(multiId)}`)]}>
          <EvalRunsView />
        </MemoryRouter>
      </PlatformQueryProvider>,
    );

    const trialsFact = await waitFor(() => {
      const el = document.getElementById('adk-eval-exp-results-fact-trials');
      expect(el).toBeTruthy();
      return el!;
    });
    expect(trialsFact.textContent).toContain('24 of 24');
    expect(trialsFact.textContent).toContain('12 cases × 2');
  });

  it('labels the Run eval completion toast and progress line as trials with case × trial breakdown', async () => {
    const queue: JobEvent[] = [];
    let wake: (() => void) | null = null;
    let offset = 0;
    const push = (event: Omit<JobEvent, 'offset'>) => {
      queue.push({ ...event, offset: offset++ } as JobEvent);
      wake?.();
    };
    const stream = async function* () {
      for (;;) {
        while (queue.length) {
          const next = queue.shift()!;
          yield next;
          if (next.type === 'job_end') return;
        }
        await new Promise<void>((resolve) => (wake = resolve));
      }
    };
    setupHub({
      startEvalRun: vi.fn(async () => ({ job_id: 'job-mt-1' })),
      streamJobEvents: vi.fn(() => stream()),
    });

    render(
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[agentUrl('/eval-runs', `app=${AGENT}`)]}>
          <EvalRunsView />
        </MemoryRouter>
      </PlatformQueryProvider>,
    );

    const runEvalBtn = (await screen.findByRole('button', { name: 'Run eval' })) as HTMLButtonElement;
    await waitFor(() => expect(runEvalBtn.disabled).toBe(false));
    fireEvent.click(runEvalBtn);
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Run' }).hasAttribute('disabled')).toBe(false));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Run' }));

    await waitFor(() => expect(document.getElementById('adk-eval-run-progress')).toBeTruthy());
    await act(async () => {
      push({
        type: 'stdout',
        text: JSON.stringify({
          schema: 'eval-run-event/v1',
          event: 'result',
          status: 'completed',
          verdict: 'PASS',
          run: {
            run_id: 'run-20261127-031448-22f4',
            dataset: { id: 'pirate_voice_holdout', name: 'pirate_voice_holdout', case_count: 4 },
            inference: { model: 'gemini-2.5-flash-lite', trials_per_case: 2 },
            counts: { total: 8, passed: 8, failed: 0, errored: 0, infra_excluded: 0, scheduled: 8 },
          },
          cases: [],
        }),
      });
      push({ type: 'job_end', state: 'succeeded' });
    });

    await waitFor(() =>
      expect(document.getElementById('adk-eval-run-progress')?.textContent).toContain('Eval run finished: 8 of 8 trials passed (4 cases × 2)'),
    );
    expect(toast.current()?.message).toBe('Eval run finished: 8 of 8 trials passed (4 cases × 2)');
  });

  it('says trials (with case × trial breakdown) in evalVerdictReason for a failing multi-trial run', () => {
    const failingMulti = makeRun({
      runId: 'run-fail-mt',
      createdAt: '2026-11-27T03:00:00Z',
      caseCount: 12,
      trialsPerCase: 2,
      passed: 18,
      failed: 6,
      mean: 0.75,
      fingerprint: 'fp_fail',
    });
    const doc = {
      schema: 'eval-runs-list/v1',
      agent: AGENT,
      runs: [failingMulti],
      notes: [],
    } as unknown as EvalRunListDoc;
    const fact = evalVerdictOf(doc);
    expect(fact?.verdict).toBe('failing');
    expect(evalVerdictReason(fact)).toBe('Latest eval passed 18 of 24 trials (12 cases × 2), under its bar');

    const singleDoc = {
      ...doc,
      runs: [SINGLE_RUN],
    } as unknown as EvalRunListDoc;
    const singleFact = evalVerdictOf(singleDoc);
    expect(singleFact?.verdict).toBe('failing');
    expect(evalVerdictReason(singleFact)).toBe('Latest eval passed 9 of 12 cases, under its bar');
  });
});
