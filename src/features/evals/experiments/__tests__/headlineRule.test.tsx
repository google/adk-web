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
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import type { EvalRunDoc, EvalRunListDoc } from '../../../../hub/index.ts';
import { createFakeHubClient } from '../../../../hub/testing/createFakeHubClient.ts';
import { decodeEvalRun, parseRuns, runPasses } from '../../../../platform/evals/evalRunModel.ts';
import { buildModel, criteriaOf, headlineOf } from '../../../../platform/evals/experimentStats.ts';
import { datasetHeadlinesOf, evalVerdictOf, evalVerdictReason, runDisplayScore } from '../../../../platform/evals/evalVerdict.ts';
import { evalFactFromHubList } from '../../../../platform/fleet/useFleetEvals.tsx';
import { evalSummaryOf } from '../../../../platform/fleet/agentOverviewModel.ts';
import { climbOf } from '../experimentClimb.ts';
import { EvalRunsView } from '../../runs/EvalRunsView.tsx';

import { PlatformQueryProvider, type HubClient } from '../../../../platform/query/index.ts';

let testHubClient: HubClient | undefined;
function twoMetricRun(
  id: string,
  started: string,
  metrics: { name: string; mean: number; direction?: 'higher' | 'lower'; threshold?: number | null }[],
  opts: { dataset?: string; labels?: Record<string, string>; engine?: string; passed?: number; total?: number } = {},
) {
  const dataset = opts.dataset ?? 'billing';
  const total = opts.total ?? 10;
  const passed = opts.passed ?? 8;
  return {
    run_id: id,
    state: 'COMPLETED',
    engine: opts.engine ?? 'agents-cli',
    display_name: id,
    created_at: started,
    finished_at: started,
    agent: { name: 'billing_bot', framework: 'adk', model: 'gemini-2.5-flash' },
    dataset: { id: dataset, name: dataset },
    metrics: metrics.map((m) => ({
      name: m.name,
      producer: 'EVALUATOR_MODEL',
      direction: m.direction ?? 'higher',
      mean: m.mean,
      pass_rate: m.mean,
      threshold: m.threshold ?? null,
    })),
    counts: { total, passed, failed: total - passed, errored: 0, infra_excluded: 0 },
    labels: opts.labels ?? {},
  };
}

function listDoc(runs: Record<string, unknown>[]): EvalRunListDoc {
  return {
    schema: 'eval-runs-list/v1',
    agent: 'billing_bot',
    runs: runs as unknown as EvalRunListDoc['runs'],
    notes: [],
  };
}

function renderWithHub(ui: React.ReactNode, hub: ReturnType<typeof createFakeHubClient>, url: string) {
  testHubClient = hub;
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <ThemeProvider>
      <PlatformQueryProvider client={testHubClient} queryClient={qc}>
        <MemoryRouter initialEntries={[url]}>{ui}</MemoryRouter>
      </PlatformQueryProvider>
    </ThemeProvider>,
  );
}

describe('One headline metric rule across All runs, Datasets, and Fleet (#1638, #1640)', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    window.localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('uses the newest run config order (not alphabetical) across All runs, Datasets tab, and Fleet', async () => {
    // Newest run lists z_tool FIRST, a_response SECOND; older run had the reverse order.
    const runs = [
      twoMetricRun('run-new', '2026-11-20T12:00:00Z', [
        { name: 'z_tool', mean: 0.91 },
        { name: 'a_response', mean: 0.62 },
      ]),
      twoMetricRun('run-old', '2026-11-19T12:00:00Z', [
        { name: 'a_response', mean: 0.95 },
        { name: 'z_tool', mean: 0.55 },
      ]),
    ];
    const doc = listDoc(runs);

    // 1. Model / criteriaOf picks z_tool first (newest run's order, not alphabetical a_response).
    const model = buildModel(runs.map((r) => decodeEvalRun(r)!));
    expect(criteriaOf(model.runs)).toEqual(['z_tool', 'a_response']);
    expect(headlineOf(model.datasets[0]!.criteria, null)).toBe('z_tool');

    // 2. Fleet & Home (evalVerdictOf / evalFactFromHubList) pick z_tool and read 0.91.
    const fact = evalVerdictOf(doc)!;
    expect(fact.headlineMetric).toBe('z_tool');
    expect(runDisplayScore(fact.latest!, fact.headlineMetric)).toBeCloseTo(0.91, 4);
    expect(evalFactFromHubList(doc).latest?.passRate).toBeCloseTo(0.91, 4);

    // 3. All runs table ranks by z_tool (run-new 0.91 above run-old 0.55) and shows the Sort and chart by picker.
    const hub = createFakeHubClient({
      listEvalRuns: async () => doc,
      listEvalDatasets: async () => ({
        schema: 'eval-dataset-list/v1',
        agent: 'billing_bot',
        datasets: [{ id: 'billing', name: 'billing', case_count: 10, format: 'adk-evalset', path: 'eval/billing.json', version: 'a'.repeat(12), tags: [] }],
        notes: [],
      }),
      getEvalDataset: async () => ({
        schema: 'eval-dataset-show/v1',
        agent: 'billing_bot',
        dataset: { id: 'billing', name: 'billing', format: 'adk-evalset', path: 'eval/billing.json', version: 'a'.repeat(12), case_count: 0, metadata: {}, cases: [] },
        notes: [],
      }),
    });

    const { unmount } = renderWithHub(<EvalRunsView app="billing_bot" />, hub, '/agents/billing_bot/eval-runs');
    await screen.findByText('run-new');
    const rowOrder = () => [...document.querySelectorAll('tr[id^="adk-eval-exp-row-"]')].map((r) => r.id);
    expect(rowOrder()).toEqual(['adk-eval-exp-row-run-new', 'adk-eval-exp-row-run-old']);
    expect(document.getElementById('adk-eval-exp-row-run-new')?.textContent).toContain('0.91');
    // Screen 1 shows metrics side by side without the global Score dropdown.
    expect(document.getElementById('adk-eval-exp-headline')).toBeNull();
    expect(document.getElementById('adk-eval-exp-kpi-metric.z_tool')?.textContent).toContain('z_tool');
    expect(document.getElementById('adk-eval-exp-kpi-metric.a_response')?.textContent).toContain('a_response');
    expect(document.getElementById('adk-eval-exp-table-billing-sort-metric:z_tool')?.textContent).toContain('z_tool');
    expect(document.getElementById('adk-eval-exp-table-billing-sort-metric:a_response')?.textContent).toContain('a_response');

    // Both z_tool (0.91) and a_response (0.62) show side by side on run-new's row by default.
    const newRowText = document.getElementById('adk-eval-exp-row-run-new')?.textContent ?? '';
    expect(newRowText).toContain('0.91');
    expect(newRowText).toContain('0.62');

    // Columns dialog exposes every eval metric tagged "Eval metric".
    fireEvent.click(document.getElementById('adk-eval-exp-edit-cols')!);
    const colsDialog = await screen.findByRole('dialog');
    expect(colsDialog.textContent).toContain('Eval metric');
    fireEvent.click(within(colsDialog).getByRole('button', { name: /Cancel/i }));

    // Sorting by a_response ranks run-old (0.95) above run-new (0.62).
    fireEvent.click(document.getElementById('adk-eval-exp-table-billing-sort-metric:a_response')!);
    await waitFor(() =>
      expect(rowOrder()).toEqual(['adk-eval-exp-row-run-old', 'adk-eval-exp-row-run-new']),
    );
    expect(document.getElementById('adk-eval-exp-row-run-old')?.textContent).toContain('0.95');
    unmount();
  });

  it('honors ?headline= across All runs reload and Datasets Runs tab', async () => {
    const runs = [
      twoMetricRun('run-new', '2026-11-20T12:00:00Z', [
        { name: 'z_tool', mean: 0.91 },
        { name: 'a_response', mean: 0.62 },
      ]),
      twoMetricRun('run-old', '2026-11-19T12:00:00Z', [
        { name: 'a_response', mean: 0.95 },
        { name: 'z_tool', mean: 0.55 },
      ]),
    ];
    const doc = listDoc(runs);
    const hub = createFakeHubClient({
      listEvalRuns: async () => doc,
      listEvalDatasets: async () => ({
        schema: 'eval-dataset-list/v1',
        agent: 'billing_bot',
        datasets: [{ id: 'billing', name: 'billing', case_count: 10, format: 'adk-evalset', path: 'eval/billing.json', version: 'a'.repeat(12), tags: [] }],
        notes: [],
      }),
      getEvalDataset: async () => ({
        schema: 'eval-dataset-show/v1',
        agent: 'billing_bot',
        dataset: { id: 'billing', name: 'billing', format: 'adk-evalset', path: 'eval/billing.json', version: 'a'.repeat(12), case_count: 0, metadata: {}, cases: [] },
        notes: [],
      }),
    });
    const rowOrder = () => [...document.querySelectorAll('tr[id^="adk-eval-exp-row-"]')].map((r) => r.id);

    // Reloading with ?headline=a_response preserves the picked metric and sort order.
    const { unmount: unmountReload } = renderWithHub(
      <EvalRunsView app="billing_bot" />,
      hub,
      '/agents/billing_bot/eval-runs?headline=a_response',
    );
    await screen.findByText('run-old');
    expect(rowOrder()).toEqual(['adk-eval-exp-row-run-old', 'adk-eval-exp-row-run-new']);
    expect(document.getElementById('adk-eval-exp-headline')).toBeNull();
    unmountReload();
  });

  it('always prefers reward over config order when reward is present', () => {
    const runs = [
      twoMetricRun(
        'harbor-1',
        '2026-11-20T12:00:00Z',
        [
          { name: 'resolved', mean: 0.4 },
          { name: 'reward', mean: 0.72 },
        ],
        { engine: 'harbor' },
      ),
    ];
    const decoded = runs.map((r) => decodeEvalRun(r)!);
    const model = buildModel(decoded);
    expect(headlineOf(model.datasets[0]!.criteria, null)).toBe('reward');
    const hl = datasetHeadlinesOf(decoded).get('billing')!;
    expect(hl.metric).toBe('reward');
    expect(runDisplayScore(decoded[0]!, hl.metric)).toBeCloseTo(0.72, 4);
  });

  it('shows Not scored on tooltip, sorts unscored runs last, skips them in climb, and flags no Fleet regression when baseline lacks the metric', async () => {
    const runs = [
      twoMetricRun('run-3', '2026-11-21T12:00:00Z', [
        { name: 'z_new_metric', mean: 0.7 },
        { name: 'a_old_metric', mean: 0.8 },
      ]),
      twoMetricRun('run-2', '2026-11-20T12:00:00Z', [
        { name: 'z_new_metric', mean: 0.85 },
        { name: 'a_old_metric', mean: 0.8 },
      ]),
      twoMetricRun('run-1', '2026-11-19T12:00:00Z', [
        { name: 'z_new_metric', mean: 0.6 },
        { name: 'a_old_metric', mean: 0.8 },
      ]),
      // Older explicit baseline only scored a_old_metric (lacks z_new_metric).
      twoMetricRun(
        'run-0-base',
        '2026-11-18T12:00:00Z',
        [{ name: 'a_old_metric', mean: 0.99 }],
        { labels: { baseline: 'true' }, passed: 10, total: 10 },
      ),
    ];
    const doc = listDoc(runs);

    // Fleet regression compares only on the same metric: baseline lacks z_new_metric, so no regression.
    expect(evalVerdictOf(doc)?.verdict).not.toBe('regressed');

    // Progress chart skips run-0-base (only 3 runs scored z_new_metric).
    const model = buildModel(runs.map((r) => decodeEvalRun(r)!));
    const climb = climbOf(model.datasets, model.stats, null, null);
    expect(climb?.headline).toBe('z_new_metric');
    expect(climb?.points.map((p) => p.exp.runId)).toEqual(['run-1', 'run-2', 'run-3']);

    // All runs puts unscored run-0-base last with a dash and "Not scored on z_new_metric" tooltip when ranked by z_new_metric.
    const hub = createFakeHubClient({ listEvalRuns: async () => doc });
    renderWithHub(<EvalRunsView app="billing_bot" />, hub, '/agents/billing_bot/eval-runs?headline=z_new_metric');
    await screen.findByText('run-0-base');
    const rowIds = () => [...document.querySelectorAll('tr[id^="adk-eval-exp-row-"]')].map((r) => r.id);
    expect(rowIds().at(-1)).toBe('adk-eval-exp-row-run-0-base');
    const unscoredRow = document.getElementById('adk-eval-exp-row-run-0-base')!;
    const dashTrigger = within(unscoredRow).getByLabelText('Not scored on z_new_metric');
    fireEvent.mouseEnter(dashTrigger);
    await waitFor(() => expect(screen.getByRole('tooltip').textContent).toBe('Not scored on z_new_metric'));

    // Reversing the metric header sort still keeps unscored run-0-base last.
    fireEvent.click(document.getElementById('adk-eval-exp-table-billing-sort-metric:z_new_metric')!);
    expect(rowIds().at(-1)).toBe('adk-eval-exp-row-run-0-base');
    fireEvent.click(document.getElementById('adk-eval-exp-table-billing-sort-metric:z_new_metric')!);
    expect(rowIds().at(-1)).toBe('adk-eval-exp-row-run-0-base');
  });

  it('respects lower-is-better direction in All runs sorting, climb records, and Fleet regression', async () => {
    const runs = [
      {
        ...twoMetricRun('run-slow', '2026-11-21T12:00:00Z', [{ name: 'latency_s', mean: 0.9, direction: 'lower' }]),
        eval_verdict: { verdict: 'regressed', baseline_run_id: 'run-fast', dataset_changed: false, all_crashed: false },
      },
      twoMetricRun('run-mid', '2026-11-20T12:00:00Z', [{ name: 'latency_s', mean: 0.5, direction: 'lower' }]),
      {
        ...twoMetricRun(
          'run-fast',
          '2026-11-19T12:00:00Z',
          [{ name: 'latency_s', mean: 0.2, direction: 'lower' }],
          { labels: { baseline: 'true' } },
        ),
        eval_verdict: { verdict: 'passing', baseline_run_id: null, dataset_changed: false, all_crashed: false },
      },
    ];
    const doc = listDoc(runs);

    // Wire eval_verdict regressed is surfaced directly.
    expect(evalVerdictOf(doc)?.verdict).toBe('regressed');

    // Progress chart tracks lower records.
    const model = buildModel(runs.map((r) => decodeEvalRun(r)!));
    const climb = climbOf(model.datasets, model.stats, null, null);
    expect(climb?.direction).toBe('lower');
    expect(climb?.points.map((p) => [p.exp.runId, p.record, p.best])).toEqual([
      ['run-fast', true, 0.2],
      ['run-mid', false, 0.2],
      ['run-slow', false, 0.2],
    ]);

    // All runs ranks lowest score first (run-fast 0.20 -> run-mid 0.50 -> run-slow 0.90) when ranked on latency_s.
    const hub = createFakeHubClient({ listEvalRuns: async () => doc });
    renderWithHub(<EvalRunsView app="billing_bot" />, hub, '/agents/billing_bot/eval-runs?headline=latency_s');
    await screen.findByText('run-fast');
    const rowIds = [...document.querySelectorAll('tr[id^="adk-eval-exp-row-"]')].map((r) => r.id);
    expect(rowIds).toEqual([
      'adk-eval-exp-row-run-fast',
      'adk-eval-exp-row-run-mid',
      'adk-eval-exp-row-run-slow',
    ]);
  });

  it('keeps unbounded metric means (> 1) unscaled, flips Fleet delta sign for lower-is-better, and reads verdict in runPasses', () => {
    const runs = [
      {
        ...twoMetricRun(
          'run-worse',
          '2026-11-21T12:00:00Z',
          [{ name: 'turn_count', mean: 2.5, direction: 'lower', threshold: 2.0 }],
        ),
        verdict: 'FAIL',
        eval_verdict: { verdict: 'regressed', baseline_run_id: 'run-base', dataset_changed: false, all_crashed: false },
      },
      {
        ...twoMetricRun(
          'run-base',
          '2026-11-20T12:00:00Z',
          [{ name: 'turn_count', mean: 1.5, direction: 'lower', threshold: 2.0 }],
          { passed: 10, labels: { baseline: 'true' } },
        ),
        verdict: 'PASS',
        eval_verdict: { verdict: 'passing', baseline_run_id: null, dataset_changed: false, all_crashed: false },
      },
    ];
    const doc = listDoc(runs);
    const decoded = runs.map((r) => decodeEvalRun(r)!);
    // Unbounded metric mean 2.5 stays 2.5 (never divided by 100 into 0.025).
    expect(runDisplayScore(decoded[0]!, 'turn_count')).toBe(2.5);
    expect(runDisplayScore(decoded[1]!, 'turn_count')).toBe(1.5);

    // Regression: 2.5 > 1.5 on lower-is-better -> regressed, reason says "rose", Fleet delta is negative.
    const verdict = evalVerdictOf(doc);
    expect(verdict?.verdict).toBe('regressed');
    expect(evalVerdictReason(verdict)).toContain('rose from 1.50 to 2.50');
    const fact = evalFactFromHubList(doc);
    expect(fact.latest?.delta).toBe(-100);

    // Improvement on lower-is-better: 1.5 <= 2.0 passes runPasses, 2.5 > 2.0 fails runPasses.
    const overviewRuns = parseRuns(runs);
    expect(runPasses(overviewRuns.find((r) => r.runId === 'run-base')!)).toBe(true);
    expect(runPasses(overviewRuns.find((r) => r.runId === 'run-worse')!)).toBe(false);

    // Overview bestRun picks the lowest score (1.5) for lower-is-better.
    expect(evalSummaryOf(doc)?.best?.score).toBe(1.5);

    // Lower-is-better improvement (baseline 2.5 -> latest 1.5) has positive Fleet delta (+100) and is not regressed.
    const improvedRuns = [
      {
        ...twoMetricRun(
          'run-improved',
          '2026-11-22T12:00:00Z',
          [{ name: 'turn_count', mean: 1.5, direction: 'lower', threshold: 2.0 }],
        ),
        verdict: 'PASS',
        eval_verdict: { verdict: 'passing', baseline_run_id: 'run-old-base', dataset_changed: false, all_crashed: false },
      },
      {
        ...twoMetricRun(
          'run-old-base',
          '2026-11-20T12:00:00Z',
          [{ name: 'turn_count', mean: 2.5, direction: 'lower', threshold: 2.0 }],
          { labels: { baseline: 'true' } },
        ),
        verdict: 'PASS',
        eval_verdict: { verdict: 'passing', baseline_run_id: null, dataset_changed: false, all_crashed: false },
      },
    ];
    const improvedFact = evalFactFromHubList(listDoc(improvedRuns));
    expect(improvedFact.latest?.delta).toBe(100);
    expect(improvedFact.latest?.regressed).toBe(0);
  });

  it('scopes All runs Sort and chart by to the active dataset (hidden on single-metric datasets), and shows plain dash for running runs', async () => {
    const runs = [
      twoMetricRun('h-1', '2026-11-21T12:00:00Z', [{ name: 'reward', mean: 0.8 }], { dataset: 'bench', engine: 'harbor' }),
      twoMetricRun(
        'a-1',
        '2026-11-20T12:00:00Z',
        [
          { name: 'z_tool', mean: 0.9 },
          { name: 'a_resp', mean: 0.7 },
        ],
        { dataset: 'billing' },
      ),
      {
        ...twoMetricRun('a-running', '2026-11-22T12:00:00Z', [], { dataset: 'billing' }),
        state: 'RUNNING',
      },
    ];
    const hub = createFakeHubClient({ listEvalRuns: async () => listDoc(runs) });
    const { unmount } = renderWithHub(<EvalRunsView app="billing_bot" />, hub, '/agents/billing_bot/eval-runs');
    await screen.findByText('a-running');
    // Global Sort and chart by dropdown is replaced by multi-metric KPIs, multi-metric columns, and Compare on Evaluations.
    expect(document.getElementById('adk-eval-exp-headline')).toBeNull();
    // Running run shows plain dash without "Not scored on" aria-label.
    const runningRow = document.getElementById('adk-eval-exp-row-a-running')!;
    expect(within(runningRow).queryByLabelText(/Not scored on/)).toBeNull();
    unmount();

    // Scoped to bench dataset (single metric: reward): Sort and chart by hides.
    renderWithHub(<EvalRunsView app="billing_bot" />, hub, '/agents/billing_bot/eval-runs?datasetName=bench');
    await screen.findByText('h-1');
    expect(document.getElementById('adk-eval-exp-headline')).toBeNull();
  });

  it('defaults Run detail to a metric the run measured and keeps Key metrics scoped to the latest run without borrowing older runs (P5)', async () => {
    const runs = [
      twoMetricRun(
        'run-pirate',
        '2026-11-26T12:25:00Z',
        [
          { name: 'pirate_rubric_quality', mean: 1.0 },
          { name: 'tool_policy_check', mean: 1.0 },
        ],
        { dataset: 'eval-dataset' },
      ),
      twoMetricRun(
        'run-translation',
        '2026-11-26T11:59:00Z',
        [
          { name: 'translation_quality', mean: 0.53 },
          { name: 'tool_policy_check', mean: 0.84 },
        ],
        { dataset: 'eval-dataset' },
      ),
    ];
    const hub = createFakeHubClient({
      listEvalRuns: async () => listDoc(runs),
      getEvalRun: async (_agent, runId) =>
        ({
          schema: 'eval-runs-show/v1',
          run: runs.find((r) => r.run_id === runId)!,
          cases: [
            {
              case_id: 'tr_polysemy',
              sample_index: 0,
              outcome: 'fail',
              status: 'OK',
              trajectory_id: `eval:${runId}:tr_polysemy:0`,
              duration_seconds: 12.4,
              annotations: [
                { key: 'metric/translation_quality', producer: 'EVALUATOR_MODEL', verdict: 'NEGATIVE', score: 0.33 },
                { key: 'metric/tool_policy_check', producer: 'DETERMINISTIC_RULE', verdict: 'POSITIVE', score: 0.84 },
              ],
            },
          ],
          notes: [],
        }) as unknown as EvalRunDoc,
    });

    // P5: Key metrics strip describes one run (the latest, run-pirate) and says Not measured rather than borrowing run-translation's 0.53.
    const listView = renderWithHub(<EvalRunsView app="billing_bot" />, hub, '/agents/billing_bot/eval-runs?headline=translation_quality');
    await screen.findByText('run-translation');
    const scoreKpi = document.getElementById('adk-eval-exp-kpi-metric.pirate_rubric_quality')!;
    expect(scoreKpi.textContent).toContain('pirate_rubric_quality');
    expect(scoreKpi.textContent).toContain('1.00');
    expect(scoreKpi.textContent).not.toContain('0.53');
    listView.unmount();

    // Bug 2: Run detail for run-translation surfaces translation_quality (which it measured) in tiles & Cases, plus time tile.
    renderWithHub(
      <EvalRunsView app="billing_bot" />,
      hub,
      '/agents/billing_bot/eval-runs?exp=run-translation',
    );
    await screen.findByText('tr_polysemy');
    expect(document.getElementById('adk-eval-exp-headline')).toBeNull();
    expect(document.getElementById('adk-eval-exp-results-tile-score')?.textContent).toContain('translation_quality');
    expect(document.getElementById('adk-eval-exp-results-fact-trials')?.textContent).toContain('1 of 1');
    expect(document.getElementById('adk-eval-exp-results-tile-time')?.textContent).toContain('12 s');
  });
});
