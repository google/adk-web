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
 * One run's page shows every metric it scored: a card per metric (mean, change against the previous run, the
 * pass bar and pass rate, and what the metric is: kind, judge model, which way is better), the error rate, then cost,
 * time and trials, in one connected group. Read from the sample fleet's agents-cli runs (eval-runs spec fields).
 */
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { resetHoverForTests } from '../../../../sdk/core/popups/hover.ts';
import { hover } from '../../../../sdk/testing/input.ts';
import { EvalRunsView } from '../../runs/EvalRunsView.tsx';
import { configDiffOf, isListSettingKey, isLongTextSettingKey, listValuesOf, metricKindText } from '../ExperimentResults.tsx';
import { decodeEvalRun } from '../../../../platform/evals/evalRunModel.ts';
import { buildModel, previousRun } from '../../../../platform/evals/experimentStats.ts';
import { buildFakeCrashedAndRevisedRuns, buildFakeTradeoffEvalFixtures } from './fakeEvalRunFixtures.ts';
import type { EvalRunDoc, EvalRunListDoc, HubClient } from '../../../../hub/index.ts';
import { createFakeHubClient } from '../../../../hub/testing/createFakeHubClient.ts';
import { agentUrl } from '../../../../platform/core/__tests__/agentUrl.ts';

import { PlatformQueryProvider } from '../../../../platform/query/index.ts';

let testHubClient: HubClient | undefined;
vi.mock('../../../../platform/core/runtimeScope.ts', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  listApps: () => Promise.resolve(['coupon_stacking_agent', 'checkout_assistant']),
}));

const FAKE_BY_AGENT: Record<string, { listDoc: EvalRunListDoc; byRunId: Record<string, EvalRunDoc> }> = {
  coupon_stacking_agent: buildFakeTradeoffEvalFixtures('coupon_stacking_agent'),
  checkout_assistant: buildFakeCrashedAndRevisedRuns('checkout_assistant'),
};
/** The canonical run id the page opens a run by (`run_id`). */
function experimentIdOf(_agent: string, runId: string) {
  return runId;
}

function serve(agent: string) {
  const fx = FAKE_BY_AGENT[agent];
  const client = createFakeHubClient({
    transport: 'http',
    listEvalRuns: vi.fn(() => Promise.resolve(fx.listDoc)),
    getEvalRun: vi.fn((_agent: string, id: string) => Promise.resolve(fx.byRunId[id])),
  } as Partial<HubClient>);
  testHubClient = client;
}

const renderRun = (agent: string, runId: string) => {
  serve(agent);
  return render(
    <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[agentUrl('/eval-runs', `app=${agent}&exp=${experimentIdOf(agent, runId)}`)]}>
        <EvalRunsView />
      </MemoryRouter>
    </PlatformQueryProvider>,
  );
};

const byId = (id: string) => document.getElementById(id);
const tileIds = () => [...byId('adk-eval-exp-results-tiles')!.children].map((t) => t.id.replace('adk-eval-exp-results-tile-', ''));
const runStep = (step: () => Promise<void>) => act(step);

afterEach(() => {
  cleanup();
  resetHoverForTests();
  testHubClient = undefined;
});

describe('one run shows every metric (#1446)', () => {
  it('draws a card per metric in TileGroup, omits 0% error rate at rest, and shows provenance on hover', async () => {
    renderRun('coupon_stacking_agent', 'coupon_stacking_agent-run-2');
    await waitFor(() => expect(byId('adk-eval-exp-results-tile-metric-tool_trajectory')).toBeTruthy());
    expect(tileIds()).toEqual(['score', 'metric-tool_trajectory', 'cost', 'time']);
    expect(byId('adk-eval-exp-results-fact-errors')).toBeNull();
    expect(byId('adk-eval-exp-results-fact-trials')).toBeTruthy();
    expect(byId('adk-eval-exp-results-tile-cost')).toBeTruthy();
    expect(byId('adk-eval-exp-results-tile-time')).toBeTruthy();
    const frm = byId('adk-eval-exp-results-tile-score')!;
    expect(frm.querySelector('h3')?.textContent).toBe('final_response_match');
    // Passing metrics omit ScoreBar and resting pass-bar clutter, moving the threshold into HoverCard.
    expect(frm.querySelector('[data-metric-bar]')).toBeNull();
    expect(frm.querySelector('[data-viz="score-bar"]')).toBeNull();
    // Resting card face hides kind/judge prose and comparison basis until title hover/focus.
    expect(frm.querySelector('[data-metric-kind]')).toBeNull();
    await hover(frm.querySelector('h3 button')!, {}, runStep);
    await waitFor(() => expect(document.querySelector('[data-metric-kind]')?.textContent).toBe('LLM judge, judge gemini-2.5-flash, Higher is better'));
    const frmCardText = document.querySelector('[data-sdk-pattern="hover-card"]')?.textContent ?? '';
    expect(frmCardText).toContain('Threshold 0.80');
    expect(frmCardText).not.toContain('% passed');

    const tool = byId('adk-eval-exp-results-tile-metric-tool_trajectory')!;
    await hover(tool.querySelector('h3 button')!, {}, runStep);
    await waitFor(() => expect(document.querySelector('[data-metric-kind]')?.textContent).toBe('Code, Higher is better'));
    expect(document.querySelector('[data-sdk-pattern="hover-card"]')?.textContent).toContain('vs previous run');
  });

  it('surfaces non-zero error rate in the facts strip with agent and infra counts', async () => {
    renderRun('checkout_assistant', 'checkout_assistant-run-11');
    await waitFor(() => expect(byId('adk-eval-exp-results-fact-errors')).toBeTruthy());
    const errors = byId('adk-eval-exp-results-fact-errors')!;
    // 1 crashed trial of 48.
    expect(errors.textContent).toContain('2.1%');
    await waitFor(() => expect(errors.textContent).toContain('1 agent, 0 infra'));
  });

  it('respects declared code/llm_judge kind over catalog custom, and labels untagged custom metrics as Custom (#1901)', async () => {
    expect(metricKindText({ kind: 'llm_judge', direction: 'higher' }, { name: 'pirate_quality', kind: 'custom' })).toBe('LLM judge, Higher is better');
    expect(metricKindText({ kind: 'code', direction: 'higher' }, { name: 'pirate_code_checks', kind: 'custom' })).toBe('Code, Higher is better');
    expect(metricKindText({ kind: 'custom', direction: 'higher' }, { name: 'untagged_fn', kind: 'custom' })).toBe('Custom, Higher is better');
    expect(metricKindText({ direction: 'higher' }, { name: 'untagged_fn', kind: 'custom' })).toBe('Custom, Higher is better');
    expect(metricKindText({ direction: 'higher' }, { name: 'untagged_fn', custom: true })).toBe('Custom, Higher is better');
    expect(metricKindText({ direction: 'higher' }, { name: 'pirate_quality', kind: 'llm_judge', custom: true })).toBe('LLM judge, Higher is better');
    expect(metricKindText({ direction: 'higher' }, { name: 'my_code', kind: 'code', custom: true })).toBe('Code, Higher is better');
    // Built-in catalog entries with no kind in the run snapshot do not trigger the custom catalog fallback.
    expect(metricKindText({ direction: 'higher' }, { name: 'rouge_1', kind: 'code' })).toBe('Higher is better');
    expect(metricKindText({ direction: 'higher' }, { name: 'coherence', kind: 'llm_judge' })).toBe('Higher is better');
    expect(metricKindText({ kind: 'code', direction: 'lower' }, { name: 'token_usage', kind: 'efficiency' })).toBe('Code, Lower is better');
    expect(metricKindText({ kind: 'code', direction: 'higher' }, { name: 'tool_trajectory', kind: 'code' })).toBe('Code, Higher is better');

    const run = {
      run_id: 'run-step0',
      kind: 'inference_and_grade',
      state: 'COMPLETED',
      engine: 'agents-cli',
      trajectory_format: 'atif',
      display_name: 'basic-dataset',
      created_at: '2026-11-26T23:16:05Z',
      finished_at: '2026-11-26T23:16:18Z',
      agent: { name: 'coupon_stacking_agent', framework: 'google-adk', model: 'gemini-2.5-flash-lite' },
      code: { commit: null, branch: null, dirty: null },
      dataset: { id: 'basic-dataset', name: 'basic-dataset' },
      metrics: [
        { name: 'pirate_code_checks', producer: 'DETERMINISTIC_RULE', kind: 'code', direction: 'higher', mean: 1.0 },
        { name: 'untagged_custom', producer: 'DETERMINISTIC_RULE', kind: 'custom', direction: 'higher', mean: 0.9 },
        { name: 'custom_response_quality', producer: 'EVALUATOR_MODEL', kind: 'llm_judge', direction: 'higher', mean: 5.0 },
      ],
      counts: { total: 2, passed: 2, failed: 0, errored: 0, infra_excluded: 0 },
      usage: { input_tokens: 1740, output_tokens: 593, cost_usd: 0.014 },
      labels: { fingerprint: 'fp0' },
    };
    const cases = [
      {
        case_id: 'greeting',
        sample_index: 0,
        outcome: 'pass',
        status: 'OK',
        trajectory_id: 'eval:run-step0:greeting:0',
        duration_seconds: 3.5,
        annotations: [
          { key: 'metric/pirate_code_checks', producer: 'DETERMINISTIC_RULE', verdict: 'POSITIVE', score: 1.0 },
          { key: 'metric/untagged_custom', producer: 'DETERMINISTIC_RULE', verdict: 'INFORMATIONAL', score: 0.9 },
          { key: 'metric/custom_response_quality', producer: 'EVALUATOR_MODEL', verdict: 'INFORMATIONAL', score: 5.0 },
        ],
      },
    ];
    testHubClient = createFakeHubClient({
        transport: 'http',
        listEvalRuns: vi.fn(async () => ({ schema: 'eval-runs-list/v1', agent: 'coupon_stacking_agent', runs: [run], notes: [] }) as unknown as EvalRunListDoc),
        getEvalRun: vi.fn(async () => ({ schema: 'eval-runs-show/v1', run, cases, notes: [] }) as unknown as EvalRunDoc),
        listEvalMetrics: vi.fn(async () => ({
          schema: 'eval-metric-list/v1',
          metrics: [
            { name: 'pirate_code_checks', kind: 'custom', execution: 'local', direction: 'higher' },
            { name: 'untagged_custom', kind: 'custom', execution: 'local', direction: 'higher' },
            { name: 'custom_response_quality', kind: 'custom', execution: 'local', direction: 'higher' },
          ],
        })),
      } as Partial<HubClient>);
    render(
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[agentUrl('/eval-runs', 'app=coupon_stacking_agent&exp=run-step0')]}>
          <EvalRunsView />
        </MemoryRouter>
      </PlatformQueryProvider>,
    );
    await waitFor(() => expect(byId('adk-eval-exp-results-tile-score')?.querySelector('h3 button')).toBeTruthy());
    await hover(byId('adk-eval-exp-results-tile-score')!.querySelector('h3 button')!, {}, runStep);
    await waitFor(() => expect(document.querySelector('[data-metric-kind]')?.textContent).toBe('Code, Higher is better'));
    await hover(byId('adk-eval-exp-results-tile-metric-untagged_custom')!.querySelector('h3 button')!, {}, runStep);
    await waitFor(() => expect(document.querySelector('[data-metric-kind]')?.textContent).toBe('Custom, Higher is better'));
    await hover(byId('adk-eval-exp-results-tile-metric-custom_response_quality')!.querySelector('h3 button')!, {}, runStep);
    await waitFor(() => expect(document.querySelector('[data-metric-kind]')?.textContent).toBe('LLM judge, Higher is better'));
  });

  it('shows FAIL verdict chip, marks failing metric & case, formats metric units, and shows Dataset changed across dataset versions (round 4)', async () => {
    const priorDifferentVersion = {
      run_id: 'run-old',
      kind: 'inference_and_grade',
      state: 'COMPLETED',
      verdict: 'PASS',
      engine: 'agents-cli',
      trajectory_format: 'atif',
      display_name: 'Pirate Holdout Suite',
      created_at: '2026-11-27T09:26:00Z',
      finished_at: '2026-11-27T09:26:30Z',
      agent: { name: 'coupon_stacking_agent', framework: 'google-adk', model: 'gemini-2.5-flash-lite' },
      code: { commit: null, branch: null, dirty: null },
      dataset: { id: 'pirate_holdout', name: 'Pirate Holdout Suite', version: 'sha256:9b855ee84be0', case_count: 3 },
      metrics: [
        { name: 'pirate_persona_and_accuracy', producer: 'EVALUATOR_MODEL', kind: 'llm_judge', direction: 'higher', threshold: 0.9, mean: 1.0, pass_rate: 1.0 },
        { name: 'pirate_voice_and_tool_check', producer: 'DETERMINISTIC_RULE', kind: 'code', direction: 'higher', threshold: 1.0, mean: 1.0, pass_rate: 1.0 },
        { name: 'token_usage', producer: 'DETERMINISTIC_RULE', kind: 'code', direction: 'lower', unit: 'tokens', mean: 3251 },
        { name: 'invocation_duration', producer: 'DETERMINISTIC_RULE', kind: 'code', direction: 'lower', unit: 's', mean: 18.46 },
      ],
      counts: { total: 6, passed: 6, failed: 0, errored: 0, infra_excluded: 0, cases_total: 3, cases_passed: 3, cases_failed: 0 },
      usage: { input_tokens: 10000, output_tokens: 2000, cost_usd: 0.08 },
      labels: { fingerprint: 'fp-old' },
    };
    const failingRun = {
      ...priorDifferentVersion,
      run_id: 'run-fail',
      verdict: 'FAIL',
      created_at: '2026-11-27T09:28:42Z',
      finished_at: '2026-11-27T09:29:26Z',
      dataset: { id: 'pirate_holdout', name: 'Pirate Holdout Suite', version: 'sha256:9f72ec4f3814', case_count: 4 },
      metrics: [
        { name: 'pirate_persona_and_accuracy', producer: 'EVALUATOR_MODEL', kind: 'llm_judge', direction: 'higher', threshold: 0.9, mean: 1.0, pass_rate: 1.0 },
        { name: 'pirate_voice_and_tool_check', producer: 'DETERMINISTIC_RULE', kind: 'code', direction: 'higher', threshold: 1.0, mean: 0.9375, pass_rate: 0.75 },
        { name: 'token_usage', producer: 'DETERMINISTIC_RULE', kind: 'code', direction: 'lower', unit: 'tokens', mean: 3016.25 },
        { name: 'invocation_duration', producer: 'DETERMINISTIC_RULE', kind: 'code', direction: 'lower', unit: 's', mean: 8.57 },
      ],
      counts: { total: 8, passed: 6, failed: 2, errored: 0, infra_excluded: 0, cases_total: 4, cases_passed: 3, cases_failed: 1 },
      labels: { fingerprint: 'fp-fail' },
    };
    const cases = [
      {
        case_id: 'case_pass',
        sample_index: 0,
        outcome: 'pass',
        status: 'OK',
        trajectory_id: 'eval:run-fail:case_pass:0',
        duration_seconds: 9.0,
        annotations: [
          { key: 'metric/pirate_persona_and_accuracy', producer: 'EVALUATOR_MODEL', verdict: 'POSITIVE', score: 1.0, threshold: 0.9, passed: true },
          { key: 'metric/pirate_voice_and_tool_check', producer: 'DETERMINISTIC_RULE', verdict: 'POSITIVE', score: 1.0, threshold: 1.0, passed: true },
          { key: 'metric/token_usage', producer: 'DETERMINISTIC_RULE', verdict: 'INFORMATIONAL', score: 3900 },
          { key: 'metric/invocation_duration', producer: 'DETERMINISTIC_RULE', verdict: 'INFORMATIONAL', score: 9.0 },
        ],
      },
      {
        case_id: 'case_unpassable',
        sample_index: 0,
        outcome: 'fail',
        status: 'OK',
        trajectory_id: 'eval:run-fail:case_unpassable:0',
        duration_seconds: 8.14,
        annotations: [
          { key: 'metric/pirate_persona_and_accuracy', producer: 'EVALUATOR_MODEL', verdict: 'POSITIVE', score: 1.0, threshold: 0.9, passed: true },
          { key: 'metric/pirate_voice_and_tool_check', producer: 'DETERMINISTIC_RULE', verdict: 'NEGATIVE', score: 0.75, threshold: 1.0, passed: false },
          { key: 'metric/token_usage', producer: 'DETERMINISTIC_RULE', verdict: 'INFORMATIONAL', score: 2132.5 },
          { key: 'metric/invocation_duration', producer: 'DETERMINISTIC_RULE', verdict: 'INFORMATIONAL', score: 8.14 },
        ],
      },
    ];
    testHubClient = createFakeHubClient({
        transport: 'http',
        listEvalRuns: vi.fn(async () => ({ schema: 'eval-runs-list/v1', agent: 'coupon_stacking_agent', runs: [failingRun, priorDifferentVersion], notes: [] }) as unknown as EvalRunListDoc),
        getEvalRun: vi.fn(async () => ({ schema: 'eval-runs-show/v1', run: failingRun, cases, notes: [] }) as unknown as EvalRunDoc),
      } as Partial<HubClient>);
    render(
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[agentUrl('/eval-runs', 'app=coupon_stacking_agent&exp=run-fail')]}>
          <EvalRunsView />
        </MemoryRouter>
      </PlatformQueryProvider>,
    );
    // Run detail status fact shows Fail in the slimmed summary strip.
    await waitFor(() => expect(byId('adk-eval-exp-results-fact-status')?.textContent).toBe('Fail'));

    // Failing metric card shows a clean threshold line without ScoreBar or extra red dots.
    const failingCard = byId('adk-eval-exp-results-tile-metric-pirate_voice_and_tool_check')!;
    expect(failingCard.querySelector('[data-metric-failed="true"]')?.textContent).toBe('75% passed, threshold 1.00');
    expect(failingCard.querySelector('.text-ui-error')?.textContent).toBeTruthy();
    expect(failingCard.querySelector('[data-viz="score-bar"]')).toBeNull();
    expect(failingCard.querySelector('.bg-ui-error')).toBeNull();
    const titleSpan = failingCard.querySelector('h3 [data-sdk-pattern="truncated-text"]')!;
    expect(titleSpan).toBeTruthy();
    expect(titleSpan.textContent).toBe('pirate_voice_and_tool_check');
    expect(titleSpan.className).toContain('truncate');
    expect(byId('adk-eval-exp-results-tile-score')?.querySelector('[data-metric-failed]')).toBeNull();

    // Dataset version mismatch stays off the resting card face and shows "Dataset changed" in the title HoverCard.
    expect(failingCard.textContent).not.toContain('Dataset changed');
    expect(failingCard.textContent).not.toContain('vs previous run');
    await hover(failingCard.querySelector('h3 button')!, {}, runStep);
    await waitFor(() => expect(document.querySelector('[data-sdk-pattern="hover-card"]')?.textContent).toContain('Dataset changed'));

    // token_usage strips redundant unit from figure when header already names token, while invocation_duration keeps "8.57 s".
    expect(byId('adk-eval-exp-results-tile-metric-token_usage')?.textContent).toContain('3,016');
    expect(byId('adk-eval-exp-results-tile-metric-token_usage')?.textContent).not.toContain('3,016 tokens');
    expect(byId('adk-eval-exp-results-tile-metric-invocation_duration')?.textContent).toContain('8.57 s');

    // Failing case is surfaced first and marked with the failed secondary metric name (no redundant red dot).
    const caseRows = [...document.querySelectorAll('#adk-eval-exp-results-cases-table tbody tr')];
    expect(caseRows[0].id).toBe('adk-eval-exp-results-row-case_unpassable');
    expect(caseRows[0].querySelector('[data-case-failed]')?.textContent).toBe('Failed pirate_voice_and_tool_check');
    expect(caseRows[0].querySelector('.bg-ui-error')).toBeNull();
    expect(caseRows[1].querySelector('[data-case-failed]')).toBeNull();
  });

  it('skips an intervening errored run when finding previousExperiment and rendering Run detail deltas (P8)', async () => {
    const earlierScored = {
      run_id: 'run-20261127-225512-9268',
      kind: 'inference_and_grade',
      state: 'COMPLETED',
      verdict: 'PASS',
      engine: 'agents-cli',
      trajectory_format: 'atif',
      display_name: 'basic-dataset',
      created_at: '2026-11-27T22:55:12Z',
      finished_at: '2026-11-27T22:55:40Z',
      agent: { name: 'coupon_stacking_agent', framework: 'google-adk', model: 'gemini-2.5-flash-lite', definition_version: 'def:d306aee1' },
      code: { commit: null, branch: null, dirty: null },
      dataset: { id: 'basic-dataset', name: 'basic-dataset', version: 'sha256:c618e6', case_count: 2 },
      metrics: [
        { name: 'pirate_voice_and_accuracy', producer: 'EVALUATOR_MODEL', kind: 'llm_judge', direction: 'higher', threshold: 0.9, mean: 1.0, pass_rate: 1.0 },
        { name: 'token_usage', producer: 'DETERMINISTIC_RULE', kind: 'code', direction: 'lower', unit: 'tokens', mean: 2000 },
        { name: 'invocation_duration', producer: 'DETERMINISTIC_RULE', kind: 'code', direction: 'lower', unit: 's', mean: 10.0 },
      ],
      counts: { total: 2, passed: 2, failed: 0, errored: 0, infra_excluded: 0, cases_total: 2, cases_passed: 2, cases_failed: 0 },
      usage: { input_tokens: 1500, output_tokens: 500, cost_usd: 0.01 },
      labels: { fingerprint: 'c4bc0a6e2fff' },
    };
    const middleErrored = {
      run_id: 'run-20261127-225625-e2b3',
      kind: 'inference_and_grade',
      state: 'FAILED',
      verdict: 'FAIL',
      engine: 'agents-cli',
      trajectory_format: 'atif',
      display_name: 'basic-dataset',
      created_at: '2026-11-27T22:56:25Z',
      finished_at: '2026-11-27T22:56:26Z',
      agent: { name: 'coupon_stacking_agent', framework: 'google-adk', model: null, definition_version: 'def:8e2bfede' },
      code: { commit: null, branch: null, dirty: null },
      dataset: { id: 'basic-dataset', name: 'basic-dataset', version: 'sha256:c618e6', case_count: 2 },
      metrics: [
        { name: 'pirate_voice_and_accuracy', producer: 'EVALUATOR_MODEL', kind: 'llm_judge', direction: 'higher', threshold: 0.9, mean: null, pass_rate: null },
        { name: 'token_usage', producer: 'DETERMINISTIC_RULE', kind: 'code', direction: 'lower', unit: 'tokens', mean: null },
        { name: 'invocation_duration', producer: 'DETERMINISTIC_RULE', kind: 'code', direction: 'lower', unit: 's', mean: null },
      ],
      counts: { total: 2, passed: 0, failed: 0, errored: 2, infra_excluded: 0, agent_errors: 2, graded: 0, cases_total: 2, cases_passed: 0, cases_failed: 2 },
      usage: { input_tokens: null, output_tokens: null, cost_usd: null, duration_seconds: 0.002, timed_trials: 2 },
      labels: { fingerprint: 'eb93a27ae340' },
    };
    const latestRun = {
      ...earlierScored,
      run_id: 'run-20261127-230011-82c5',
      verdict: 'FAIL',
      created_at: '2026-11-27T23:00:11Z',
      finished_at: '2026-11-27T23:00:32Z',
      metrics: [
        { name: 'pirate_voice_and_accuracy', producer: 'EVALUATOR_MODEL', kind: 'llm_judge', direction: 'higher', threshold: 0.9, mean: 1.0, pass_rate: 1.0 },
        { name: 'strict_concise_gate', producer: 'DETERMINISTIC_RULE', kind: 'code', direction: 'higher', threshold: 0.9, mean: 0.0, pass_rate: 0.0 },
        { name: 'token_usage', producer: 'DETERMINISTIC_RULE', kind: 'code', direction: 'lower', unit: 'tokens', mean: 2200 },
        { name: 'invocation_duration', producer: 'DETERMINISTIC_RULE', kind: 'code', direction: 'lower', unit: 's', mean: 12.0 },
      ],
      counts: { total: 2, passed: 0, failed: 2, errored: 0, infra_excluded: 0, cases_total: 2, cases_passed: 0, cases_failed: 2 },
    };
    const latestCases = [
      {
        case_id: 'greeting',
        sample_index: 0,
        outcome: 'fail',
        status: 'OK',
        trajectory_id: 'eval:run-20261127-230011-82c5:greeting:0',
        duration_seconds: 12.0,
        annotations: [
          { key: 'metric/pirate_voice_and_accuracy', producer: 'EVALUATOR_MODEL', verdict: 'POSITIVE', score: 1.0, threshold: 0.9, passed: true },
          { key: 'metric/strict_concise_gate', producer: 'DETERMINISTIC_RULE', verdict: 'NEGATIVE', score: 0.0, threshold: 0.9, passed: false },
          { key: 'metric/token_usage', producer: 'DETERMINISTIC_RULE', verdict: 'INFORMATIONAL', score: 2200 },
          { key: 'metric/invocation_duration', producer: 'DETERMINISTIC_RULE', verdict: 'INFORMATIONAL', score: 12.0 },
        ],
      },
    ];
    const erroredCases = [
      {
        case_id: 'greeting',
        sample_index: 0,
        outcome: 'error',
        status: 'AGENT_ERROR',
        trajectory_id: 'eval:run-20261127-225625-e2b3:greeting:0',
        error: 'Connection refused',
        annotations: [],
      },
    ];

    // Pure model check: both summary-only and loaded-trials errored runs are skipped.
    const modelSummaryOnly = buildModel([
      decodeEvalRun(earlierScored)!,
      decodeEvalRun(middleErrored)!,
      decodeEvalRun(latestRun, latestCases)!,
    ]);
    const latestExp1 = modelSummaryOnly.byId.get(latestRun.run_id)!;
    expect(previousRun(modelSummaryOnly.runs, latestExp1)?.runId).toBe(earlierScored.run_id);

    const modelWithErroredTrials = buildModel([
      decodeEvalRun(earlierScored)!,
      decodeEvalRun(middleErrored, erroredCases)!,
      decodeEvalRun(latestRun, latestCases)!,
    ]);
    const latestExp2 = modelWithErroredTrials.byId.get(latestRun.run_id)!;
    expect(previousRun(modelWithErroredTrials.runs, latestExp2)?.runId).toBe(earlierScored.run_id);

    // End-to-end Run detail check: metric cards compare against 9268 instead of saying "No earlier run".
    testHubClient = createFakeHubClient({
        transport: 'http',
        listEvalRuns: vi.fn(
          async () =>
            ({
              schema: 'eval-runs-list/v1',
              agent: 'coupon_stacking_agent',
              runs: [latestRun, middleErrored, earlierScored],
              notes: [],
            }) as unknown as EvalRunListDoc,
        ),
        getEvalRun: vi.fn(
          async () => ({ schema: 'eval-runs-show/v1', run: latestRun, cases: latestCases, notes: [] }) as unknown as EvalRunDoc,
        ),
      } as Partial<HubClient>);
    render(
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter
          initialEntries={[agentUrl('/eval-runs', 'app=coupon_stacking_agent&exp=run-20261127-230011-82c5')]}
        >
          <EvalRunsView />
        </MemoryRouter>
      </PlatformQueryProvider>,
    );
    await waitFor(() => expect(byId('adk-eval-exp-results-tile-score')?.querySelector('h3 button')).toBeTruthy());
    await hover(byId('adk-eval-exp-results-tile-score')!.querySelector('h3 button')!, {}, runStep);
    await waitFor(() =>
      expect(document.querySelector('[data-sdk-pattern="hover-card"]')?.textContent).toContain('run-20261127-225512-9268'),
    );
    await hover(byId('adk-eval-exp-results-tile-metric-token_usage')!.querySelector('h3 button')!, {}, runStep);
    await waitFor(() =>
      expect(document.querySelector('[data-sdk-pattern="hover-card"]')?.textContent).toContain('run-20261127-225512-9268'),
    );
    await hover(byId('adk-eval-exp-results-tile-metric-invocation_duration')!.querySelector('h3 button')!, {}, runStep);
    await waitFor(() =>
      expect(document.querySelector('[data-sdk-pattern="hover-card"]')?.textContent).toContain('run-20261127-225512-9268'),
    );
  });

  it('shows Not measured, 0 of 5 Trials scored, run error banner, and labeled error rows on a crashed run (round 8 P1/P2)', async () => {
    const priorPass = {
      run_id: 'run-20261128-014713-4242',
      kind: 'inference_and_grade',
      state: 'COMPLETED',
      verdict: 'PASS',
      engine: 'agents-cli',
      trajectory_format: 'atif',
      display_name: 'Pirate Voice Holdout Suite',
      created_at: '2026-11-28T01:47:13Z',
      finished_at: '2026-11-28T01:48:00Z',
      agent: { name: 'coupon_stacking_agent', framework: 'google-adk', model: 'gemini-2.5-flash-lite', definition_version: 'def:c45c610f' },
      code: { commit: null, branch: null, dirty: null },
      dataset: { id: 'pirate_voice_holdout', name: 'Pirate Voice Holdout Suite', version: 'sha256:5d173b22', case_count: 5 },
      metrics: [
        { name: 'pirate_voice_and_helpfulness', producer: 'EVALUATOR_MODEL', kind: 'llm_judge', direction: 'higher', threshold: 0.85, scale: [0, 1], mean: 1.0, pass_rate: 1.0 },
        { name: 'custom_response_quality', producer: 'EVALUATOR_MODEL', kind: 'llm_judge', direction: 'higher', threshold: null, scale: [1, 5], mean: 5.0, pass_rate: null },
        { name: 'token_usage', producer: 'DETERMINISTIC_RULE', kind: 'code', direction: 'lower', unit: 'tokens', mean: 1775.3 },
        { name: 'invocation_duration', producer: 'DETERMINISTIC_RULE', kind: 'code', direction: 'lower', unit: 's', mean: 8.59 },
      ],
      counts: { total: 5, passed: 5, failed: 0, errored: 0, infra_excluded: 0, graded: 5, cases_total: 5, cases_passed: 5, cases_failed: 0 },
      usage: { input_tokens: 5000, output_tokens: 1000, cost_usd: 0.05 },
      labels: { fingerprint: '8525ac29d802' },
    };
    const crashedRun = {
      run_id: 'run-20261128-015104-1ef3',
      kind: 'inference_and_grade',
      state: 'FAILED',
      verdict: 'FAIL',
      error: 'All 5 trial(s) ended in AGENT_ERROR.',
      engine: 'agents-cli',
      trajectory_format: 'atif',
      display_name: 'Pirate Voice Holdout Suite',
      created_at: '2026-11-28T01:51:04Z',
      finished_at: '2026-11-28T01:51:05Z',
      agent: { name: 'coupon_stacking_agent', framework: 'google-adk', model: null, definition_version: 'def:aab2a790' },
      code: { commit: null, branch: null, dirty: null },
      dataset: { id: 'pirate_voice_holdout', name: 'Pirate Voice Holdout Suite', version: 'sha256:5d173b22', case_count: 5 },
      metrics: [
        { name: 'pirate_voice_and_helpfulness', producer: 'EVALUATOR_MODEL', kind: 'llm_judge', direction: 'higher', threshold: 0.85, scale: [0, 1], mean: null, pass_rate: null },
        { name: 'custom_response_quality', producer: 'EVALUATOR_MODEL', kind: 'llm_judge', direction: 'higher', threshold: null, scale: [1, 5], mean: null, pass_rate: null },
        { name: 'token_usage', producer: 'DETERMINISTIC_RULE', kind: 'code', direction: 'lower', unit: 'tokens', mean: null },
        { name: 'invocation_duration', producer: 'DETERMINISTIC_RULE', kind: 'code', direction: 'lower', unit: 's', mean: null },
      ],
      counts: { total: 5, passed: 0, failed: 0, errored: 5, infra_excluded: 0, agent_errors: 5, graded: 0, cases_total: 5, cases_passed: 0, cases_failed: 5 },
      usage: { input_tokens: null, output_tokens: null, cost_usd: null, duration_seconds: 0.3, timed_trials: 5 },
      labels: { fingerprint: 'd71d5e80c4c1' },
    };
    const priorCases = Array.from({ length: 5 }, (_, i) => ({
      case_id: `holdout_${i}`,
      sample_index: 0,
      outcome: 'pass',
      status: 'OK',
      trajectory_id: `eval:run-20261128-014713-4242:holdout_${i}:0`,
      duration_seconds: 8.59,
      annotations: [
        { key: 'metric/pirate_voice_and_helpfulness', producer: 'EVALUATOR_MODEL', verdict: 'POSITIVE', score: 1.0, threshold: 0.85, passed: true },
        { key: 'metric/custom_response_quality', producer: 'EVALUATOR_MODEL', verdict: 'INFORMATIONAL', score: 5.0 },
        { key: 'metric/token_usage', producer: 'DETERMINISTIC_RULE', verdict: 'INFORMATIONAL', score: 1775.3 },
        { key: 'metric/invocation_duration', producer: 'DETERMINISTIC_RULE', verdict: 'INFORMATIONAL', score: 8.59 },
      ],
    }));
    const crashedCases = Array.from({ length: 5 }, (_, i) => ({
      case_id: `holdout_${i}`,
      sample_index: 0,
      outcome: 'error',
      status: 'AGENT_ERROR',
      trajectory_id: `eval:run-20261128-015104-1ef3:holdout_${i}:0`,
      error: 'Connection refused',
      duration_seconds: 0.06,
      annotations: [],
    }));
    const hub = createFakeHubClient({
      transport: 'http',
      listEvalRuns: vi.fn(
        async () =>
          ({
            schema: 'eval-runs-list/v1',
            agent: 'coupon_stacking_agent',
            runs: [crashedRun, priorPass],
            notes: [],
          }) as unknown as EvalRunListDoc,
      ),
      getEvalRun: vi.fn(async (_agent: string, id: string) => {
        const isCrash = id === crashedRun.run_id;
        return {
          schema: 'eval-runs-show/v1',
          run: isCrash ? crashedRun : priorPass,
          cases: isCrash ? crashedCases : priorCases,
          notes: [],
        } as unknown as EvalRunDoc;
      }),
    } as Partial<HubClient>);
    testHubClient = hub;

    // 1. Run detail for crashed 1ef3
    render(
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter
          initialEntries={[agentUrl('/eval-runs', 'app=coupon_stacking_agent&exp=run-20261128-015104-1ef3')]}
        >
          <EvalRunsView />
        </MemoryRouter>
      </PlatformQueryProvider>,
    );
    await waitFor(() => expect(byId('adk-eval-exp-results-run-error')?.textContent).toContain('All 5 trial(s) ended in AGENT_ERROR.'));
    expect(byId('adk-eval-exp-results-fact-trials')?.textContent).toContain('0 of 5');
    // Unmeasured cost omits fake "$0.000 total" subtitle / tile.
    expect(byId('adk-eval-exp-results-tile-cost')).toBeNull();
    expect(byId('adk-eval-exp-results-facts')?.textContent ?? '').not.toContain('$0');
    for (const tid of [
      'adk-eval-exp-results-tile-score',
      'adk-eval-exp-results-tile-metric-custom_response_quality',
      'adk-eval-exp-results-tile-metric-token_usage',
      'adk-eval-exp-results-tile-metric-invocation_duration',
    ]) {
      const txt = byId(tid)?.textContent ?? '';
      expect(txt, tid).toContain('Not measured');
      expect(txt, tid).not.toContain('0.00');
      expect(txt, tid).not.toContain('No earlier run of this harness on this dataset');
    }
    const row0 = byId('adk-eval-exp-results-row-holdout_0')!;
    expect(row0.querySelector('[data-case-error]')?.textContent).toBe('Agent error');
    expect(row0.querySelector('[data-case-status="error"]')?.textContent).toBe('Error');

    // 2. Case view for crashed case shows dash (never 0.00) alongside "No metric scored this trial."
    cleanup();
    render(
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter
          initialEntries={[
            agentUrl('/eval-runs', 'app=coupon_stacking_agent&exp=run-20261128-015104-1ef3&case=holdout_0'),
          ]}
        >
          <EvalRunsView />
        </MemoryRouter>
      </PlatformQueryProvider>,
    );
    await waitFor(() => expect(byId('adk-eval-exp-case-header')).toBeTruthy());
    const caseHeader = byId('adk-eval-exp-case-header')!.textContent!;
    expect(caseHeader).toContain('No metric scored this trial.');
    expect(caseHeader).not.toContain('0.00');

    // 3. Compare 4242 vs 1ef3: no 0.00 imputation on [1,5], Trials scored 0 of 5, labeled error rows
    cleanup();
    render(
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter
          initialEntries={[
            agentUrl(
              '/eval-runs',
              'app=coupon_stacking_agent&exp=run-20261128-014713-4242,run-20261128-015104-1ef3&base=run-20261128-014713-4242',
            ),
          ]}
        >
          <EvalRunsView />
        </MemoryRouter>
      </PlatformQueryProvider>,
    );
    await waitFor(() => expect(byId('adk-eval-exp-results-B-trials')?.textContent).toContain('0 of 5'));
    expect(byId('adk-eval-exp-results-B-cost')?.textContent).not.toContain('$0');
    const qualitySum = byId('adk-eval-exp-results-sum-crit-custom_response_quality')?.textContent ?? '';
    expect(qualitySum).toContain('5/5 → –');
    expect(qualitySum).not.toContain('0.00');
    // Agent errors row makes the all-crash comparison read worse instead of n/a.
    const errSum = byId('adk-eval-exp-results-sum-crit-agent_error_rate')?.textContent ?? '';
    expect(errSum).toContain('0% → 100%');
    expect(byId('adk-eval-exp-results-verdict-agent_error_rate')?.getAttribute('data-verdict')).toBe('worse');
    expect(byId('adk-eval-exp-results-verdict')?.textContent).toContain('Agent errors worse (+100%)');
    // Crashed cases are grouped under "Errored in B", never "Passed in both" or "Same score".
    expect(byId('adk-eval-exp-results-A-group-errored-in-b')?.textContent).toContain('Errored in B');
    expect(byId('adk-eval-exp-results-A-group-both-pass')).toBeNull();
    expect(byId('adk-eval-exp-results-A-group-same')).toBeNull();
    // Missing model on the all-crash run is treated as unknown, not a change to "not set".
    expect(byId('adk-eval-exp-results-change-model')).toBeNull();
    const cmpCrashRow = byId('adk-eval-exp-results-row-holdout_0-B')!;
    expect(cmpCrashRow.querySelector('[data-case-error]')?.textContent).toContain('1 error');
  });

  it('shows identical per-completed-trial Cost, Tokens, and Time across Runs table, Key metrics, Run detail, and Compare on a half-crash run (r11 #3)', async () => {
    const cleanRun = {
      run_id: 'run-20261128-043307-2e24',
      kind: 'inference_and_grade',
      state: 'COMPLETED',
      verdict: 'PASS',
      engine: 'agents-cli',
      engine_version: '2.0.0a1',
      display_name: 'Pirate Voice Suite',
      created_at: '2026-11-28T04:33:07Z',
      finished_at: '2026-11-28T04:34:30Z',
      agent: { name: 'pirate-r9e', harness: 'google-adk', model: 'gemini-2.5-flash-lite' },
      dataset: { id: 'pirate_suite', name: 'Pirate Voice Suite', version: 'sha256:a4ff69baa81f', case_count: 12 },
      inference: { model: 'gemini-2.5-flash-lite', trials_per_case: 1 },
      metrics: [
        { name: 'pirate_authenticity_and_accuracy', producer: 'EVALUATOR_MODEL', kind: 'llm_judge', direction: 'higher', threshold: 0.9, mean: 1.0, pass_rate: 1.0 },
        { name: 'token_usage', producer: 'DETERMINISTIC_RULE', kind: 'code', direction: 'lower', unit: 'tokens', mean: 1800 },
        { name: 'invocation_duration', producer: 'DETERMINISTIC_RULE', kind: 'code', direction: 'lower', unit: 's', mean: 14.0 },
      ],
      counts: { total: 12, scheduled: 12, passed: 12, failed: 0, errored: 0, agent_errors: 0, graded: 12, infra_excluded: 0, cases_total: 12, cases_passed: 12, cases_failed: 0 },
      usage: { input_tokens: 18000, output_tokens: 3600, cost_usd: 0.144, duration_seconds: 168, timed_trials: 12 },
      labels: { fingerprint: 'fp-clean' },
    };
    const halfCrashRun = {
      run_id: 'run-20261128-044957-2a61',
      kind: 'inference_and_grade',
      state: 'COMPLETED',
      verdict: 'FAIL',
      engine: 'agents-cli',
      engine_version: '2.0.0a1',
      display_name: 'Pirate Voice Suite',
      created_at: '2026-11-28T04:49:57Z',
      finished_at: '2026-11-28T04:50:56Z',
      agent: { name: 'pirate-r9e', harness: 'google-adk', model: 'gemini-2.5-flash-lite' },
      dataset: { id: 'pirate_suite', name: 'Pirate Voice Suite', version: 'sha256:a4ff69baa81f', case_count: 12 },
      inference: { model: 'gemini-2.5-flash-lite', trials_per_case: 1 },
      metrics: [
        { name: 'pirate_authenticity_and_accuracy', producer: 'EVALUATOR_MODEL', kind: 'llm_judge', direction: 'higher', threshold: 0.9, mean: 1.0, pass_rate: 1.0 },
        { name: 'token_usage', producer: 'DETERMINISTIC_RULE', kind: 'code', direction: 'lower', unit: 'tokens', mean: 1706.17 },
        { name: 'invocation_duration', producer: 'DETERMINISTIC_RULE', kind: 'code', direction: 'lower', unit: 's', mean: 14.51 },
      ],
      counts: { total: 12, scheduled: 12, passed: 6, failed: 0, errored: 6, agent_errors: 6, graded: 6, infra_excluded: 0, cases_total: 12, cases_passed: 6, cases_failed: 6 },
      usage: { input_tokens: 8400, output_tokens: 1837, cost_usd: 0.067, duration_seconds: 89, timed_trials: 12 },
      error_rate: 0.5,
      labels: { fingerprint: 'fp-half' },
    };
    const cleanCases = Array.from({ length: 12 }, (_, i) => ({
      case_id: `suite_${i}`,
      sample_index: 0,
      outcome: 'pass',
      status: 'OK',
      trajectory_id: `eval:clean:suite_${i}:0`,
      duration_seconds: 14.0,
      usage: { input_tokens: 1500, output_tokens: 300, cost_usd: 0.012 },
      annotations: [
        { key: 'metric/pirate_authenticity_and_accuracy', producer: 'EVALUATOR_MODEL', verdict: 'POSITIVE', score: 1.0, threshold: 0.9, passed: true },
        { key: 'metric/token_usage', producer: 'DETERMINISTIC_RULE', verdict: 'INFORMATIONAL', score: 1800 },
        { key: 'metric/invocation_duration', producer: 'DETERMINISTIC_RULE', verdict: 'INFORMATIONAL', score: 14.0 },
      ],
    }));
    const halfCrashCases = [
      ...Array.from({ length: 6 }, (_, i) => ({
        case_id: `suite_${i}`,
        sample_index: 0,
        outcome: 'pass',
        status: 'OK',
        trajectory_id: `eval:half:suite_${i}:0`,
        duration_seconds: (89 - 0.6) / 6,
        usage: { input_tokens: 8400 / 6, output_tokens: 1837 / 6, cost_usd: 0.067 / 6 },
        annotations: [
          { key: 'metric/pirate_authenticity_and_accuracy', producer: 'EVALUATOR_MODEL', verdict: 'POSITIVE', score: 1.0, threshold: 0.9, passed: true },
          { key: 'metric/token_usage', producer: 'DETERMINISTIC_RULE', verdict: 'INFORMATIONAL', score: 10237 / 6 },
          { key: 'metric/invocation_duration', producer: 'DETERMINISTIC_RULE', verdict: 'INFORMATIONAL', score: 14.51 },
        ],
      })),
      ...Array.from({ length: 6 }, (_, i) => ({
        case_id: `suite_${i + 6}`,
        sample_index: 0,
        outcome: 'error',
        status: 'AGENT_ERROR',
        error: 'ValueError: crashed on turn 0',
        trajectory_id: `eval:half:suite_${i + 6}:0`,
        duration_seconds: 0.1,
        annotations: [],
      })),
    ];

    const hub = createFakeHubClient({
      listEvalRuns: async () =>
        ({
          schema: 'eval-runs-list/v1',
          agent: 'pirate-r9e',
          runs: [halfCrashRun, cleanRun],
          notes: [],
        }) as unknown as EvalRunListDoc,
      getEvalRun: async (_agent: string, runId: string) =>
        ({
          schema: 'eval-runs-show/v1',
          run: runId === halfCrashRun.run_id ? halfCrashRun : cleanRun,
          cases: runId === halfCrashRun.run_id ? halfCrashCases : cleanCases,
          notes: [],
        }) as unknown as EvalRunDoc,
    } as Partial<HubClient>);
    testHubClient = hub;

    // 1. Runs table + Key metrics (list-only): $0.067 / 6 = $0.011, 89 / 6 = 15 s (never diluted across crashed trials)
    render(
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[agentUrl('/eval-runs', 'app=pirate-r9e&datasetName=pirate_suite')]}>
          <EvalRunsView />
        </MemoryRouter>
      </PlatformQueryProvider>,
    );
    await waitFor(() => expect(byId('adk-eval-exp-kpi-cost')?.textContent).toContain('$0.011'));
    expect(byId('adk-eval-exp-kpi-duration')?.textContent).toContain('15 s');
    const halfRow = byId('adk-eval-exp-row-run-20261128-044957-2a61')!;
    expect(halfRow.textContent).toContain('$0.011');

    // 2. Run detail (trials loaded): Cost/trial $0.011 ($0.067 total in HoverCard), matching invocation_duration (14.51 s) dedupes Time/trial, token_usage 1,706
    cleanup();
    render(
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter
          initialEntries={[agentUrl('/eval-runs', 'app=pirate-r9e&exp=run-20261128-044957-2a61')]}
        >
          <EvalRunsView />
        </MemoryRouter>
      </PlatformQueryProvider>,
    );
    await waitFor(() => expect(byId('adk-eval-exp-results-tile-cost')?.textContent).toContain('$0.011'));
    await hover(byId('adk-eval-exp-results-tile-cost')!.querySelector('h3 button')!, {}, runStep);
    await waitFor(() => expect(document.querySelector('[data-sdk-pattern="hover-card"]')?.textContent).toContain('$0.067 total'));
    expect(byId('adk-eval-exp-results-tile-metric-invocation_duration')?.textContent).toContain('14.51 s');
    expect(byId('adk-eval-exp-results-tile-time')).toBeNull();
    expect(byId('adk-eval-exp-results-tile-metric-token_usage')?.textContent).toContain('1,706');
    await hover(byId('adk-eval-exp-results-tile-metric-token_usage')!.querySelector('h3 button')!, {}, runStep);
    await waitFor(() => expect(document.querySelector('[data-sdk-pattern="hover-card"]')?.textContent).toContain('difference of means'));

    // 3. Compare (trials loaded): summary footer & Card B both show $0.011, 1,706 tokens/trial, 15 s/trial
    cleanup();
    render(
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter
          initialEntries={[
            agentUrl(
              '/eval-runs',
              'app=pirate-r9e&exp=run-20261128-043307-2e24,run-20261128-044957-2a61&base=run-20261128-043307-2e24',
            ),
          ]}
        >
          <EvalRunsView />
        </MemoryRouter>
      </PlatformQueryProvider>,
    );
    await waitFor(() => expect(byId('adk-eval-exp-results-B-cost')?.textContent).toContain('$0.011'));
    expect(byId('adk-eval-exp-results-B-time')?.textContent).toContain('15 s');
    expect(byId('adk-eval-exp-results-B-tokens')?.textContent).toContain('1,706');
    const summaryFigures = byId('adk-eval-exp-results-verdict-figures')?.textContent ?? '';
    expect(summaryFigures).toContain('$0.012 → $0.011');
    expect(summaryFigures).toContain('1,800 → 1,706');
  });

  it('shows crash spend totals on an all-crash run tile and labels disjoint loaded runs as difference of means', async () => {
    const allCrashRun = {
      run_id: 'run-ac-spend',
      kind: 'inference_and_grade',
      state: 'FAILED',
      verdict: 'FAIL',
      engine: 'agents-cli',
      display_name: 'All crash spend',
      created_at: '2026-11-28T05:00:00Z',
      finished_at: '2026-11-28T05:01:00Z',
      agent: { name: 'pirate-r9e', harness: 'google-adk', model: 'gemini-2.5-flash-lite' },
      dataset: { id: 'disjoint_ds', name: 'Disjoint Suite', version: 'sha256:v1', case_count: 2 },
      metrics: [{ name: 'quality', producer: 'EVALUATOR_MODEL', kind: 'llm_judge', direction: 'higher', mean: null }],
      counts: { total: 2, scheduled: 2, passed: 0, failed: 0, errored: 2, agent_errors: 2, graded: 0, infra_excluded: 0 },
      usage: { input_tokens: 600, output_tokens: 100, cost_usd: 0.055, duration_seconds: 24, timed_trials: 2 },
      error_rate: 1,
      labels: { fingerprint: 'fp-ac' },
    };
    const priorDisjoint = {
      run_id: 'run-disj-1',
      kind: 'inference_and_grade',
      state: 'COMPLETED',
      verdict: 'PASS',
      engine: 'agents-cli',
      display_name: 'Prior subset',
      created_at: '2026-11-28T03:00:00Z',
      finished_at: '2026-11-28T03:01:00Z',
      agent: { name: 'pirate-r9e', harness: 'google-adk', model: 'gemini-2.5-flash-lite' },
      dataset: { id: 'disjoint_ds', name: 'Disjoint Suite', version: 'sha256:v1', case_count: 2 },
      metrics: [{ name: 'quality', producer: 'EVALUATOR_MODEL', kind: 'llm_judge', direction: 'higher', mean: 0.5 }],
      counts: { total: 2, scheduled: 2, passed: 2, failed: 0, errored: 0, agent_errors: 0, graded: 2, infra_excluded: 0 },
      usage: { input_tokens: 400, output_tokens: 100, cost_usd: 0.02, duration_seconds: 10, timed_trials: 2 },
      labels: { fingerprint: 'fp-d1' },
    };
    const latestDisjoint = {
      ...priorDisjoint,
      run_id: 'run-disj-2',
      display_name: 'Latest subset',
      created_at: '2026-11-28T04:00:00Z',
      finished_at: '2026-11-28T04:01:00Z',
      metrics: [{ name: 'quality', producer: 'EVALUATOR_MODEL', kind: 'llm_judge', direction: 'higher', mean: 1.0 }],
      labels: { fingerprint: 'fp-d2' },
    };
    const mkCase = (cid: string, scoreVal: number) => ({
      case_id: cid,
      sample_index: 0,
      outcome: 'pass',
      status: 'OK',
      trajectory_id: `ok:${cid}`,
      duration_seconds: 5,
      usage: { input_tokens: 200, output_tokens: 50, cost_usd: 0.01 },
      annotations: [{ key: 'metric/quality', producer: 'EVALUATOR_MODEL', verdict: 'POSITIVE', score: scoreVal }],
    });
    const crashCases = ['x1', 'x2'].map((cid) => ({
      case_id: cid,
      sample_index: 0,
      outcome: 'error',
      status: 'AGENT_ERROR',
      error: 'Timeout',
      trajectory_id: `err:${cid}`,
      duration_seconds: 12,
      usage: { input_tokens: 300, output_tokens: 50, cost_usd: 0.0275 },
      annotations: [],
    }));
    const hub = createFakeHubClient({
      listEvalRuns: async () =>
        ({
          schema: 'eval-runs-list/v1',
          agent: 'pirate-r9e',
          runs: [allCrashRun, latestDisjoint, priorDisjoint],
          notes: [],
        }) as unknown as EvalRunListDoc,
      getEvalRun: async (_agent: string, runId: string) =>
        ({
          schema: 'eval-runs-show/v1',
          run: runId === allCrashRun.run_id ? allCrashRun : runId === latestDisjoint.run_id ? latestDisjoint : priorDisjoint,
          cases:
            runId === allCrashRun.run_id
              ? crashCases
              : runId === latestDisjoint.run_id
                ? [mkCase('c_b1', 1), mkCase('c_b2', 1)]
                : [mkCase('c_a1', 0.5), mkCase('c_a2', 0.5)],
          notes: [],
        }) as unknown as EvalRunDoc,
    } as Partial<HubClient>);
    testHubClient = hub;

    // 1. All-crash run shows real total spend/time in the facts strip even though per-completed-trial average is null (–).
    render(
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[agentUrl('/eval-runs', 'app=pirate-r9e&exp=run-ac-spend')]}>
          <EvalRunsView />
        </MemoryRouter>
      </PlatformQueryProvider>,
    );
    await waitFor(() => expect(byId('adk-eval-exp-results-tile-cost')?.textContent).toContain('$0.055 total'));
    expect(byId('adk-eval-exp-results-tile-time')?.textContent).toContain('24 s total');

    // 2. Two loaded runs with 0 shared scored cases (same case count, 0 errors) label delta as "(difference of means)" in HoverCard.
    cleanup();
    const { buildModel } = await import('../../../../platform/evals/experimentStats.ts');
    const { decodeEvalRun } = await import('../../../../platform/evals/evalRunModel.ts');
    const m = buildModel([
      decodeEvalRun(priorDisjoint, [mkCase('c_a1', 0.5), mkCase('c_a2', 0.5)])!,
      decodeEvalRun(latestDisjoint, [mkCase('c_b1', 1), mkCase('c_b2', 1)])!,
    ]);
    const latestExp = m.byId.get('run-disj-2')!;
    const { ResultsSummary } = await import('../ExperimentResults.tsx');
    render(
      <ResultsSummary
        c={{
          model: m,
          group: m.datasets[0],
          exps: [latestExp],
          headline: 'quality',
          current: null,
          onBase: () => {},
          onAdd: () => {},
          onRemove: () => {},
          onOpenCase: () => {},
        }}
      />,
    );
    await hover(byId('adk-eval-exp-results-tile-score')!.querySelector('h3 button')!, {}, runStep);
    await waitFor(() => expect(document.querySelector('[data-sdk-pattern="hover-card"]')?.textContent).toContain('difference of means'));
  });

  it('shows semantic directional deltas without single-run sparklines, wires figure HoverCard, dedupes matching Time/trial, and omits duplicate Cases heading', async () => {
    const r1 = {
      run_id: 'run-r1',
      kind: 'inference_and_grade',
      state: 'COMPLETED',
      verdict: 'PASS',
      engine: 'agents-cli',
      trajectory_format: 'atif',
      display_name: 'v1 baseline',
      created_at: '2026-12-16T05:40:00Z',
      finished_at: '2026-12-16T05:41:00Z',
      agent: { name: 'coupon_stacking_agent', framework: 'google-adk', model: 'gemini-2.5-flash' },
      code: { commit: null, branch: null, dirty: null },
      dataset: { id: 'red-herring-elimination', name: 'red-herring-elimination', version: 'sha256:d48c8c60', case_count: 2 },
      metrics: [
        { name: 'custom_response_quality', producer: 'EVALUATOR_MODEL', kind: 'llm_judge', direction: 'higher', scale: [1, 5], threshold: 4.0, mean: 5.0, pass_rate: 1.0 },
        { name: 'token_usage', producer: 'DETERMINISTIC_RULE', kind: 'code', direction: 'lower', unit: 'tokens', mean: 18126 },
        { name: 'invocation_duration', producer: 'DETERMINISTIC_RULE', kind: 'code', direction: 'lower', unit: 's', mean: 44.72 },
      ],
      counts: { total: 2, passed: 2, failed: 0, errored: 0, infra_excluded: 0, cases_total: 2, cases_passed: 2, cases_failed: 0 },
      usage: { input_tokens: 30000, output_tokens: 6252, cost_usd: 0.088, duration_seconds: 89.44 },
      labels: { fingerprint: 'fp-1' },
    };
    const r2 = {
      ...r1,
      run_id: 'run-r2',
      display_name: 'v2 delegation',
      created_at: '2026-12-16T05:51:57Z',
      finished_at: '2026-12-16T05:52:55Z',
      metrics: [
        { name: 'custom_response_quality', producer: 'EVALUATOR_MODEL', kind: 'llm_judge', direction: 'higher', scale: [1, 5], threshold: 4.0, mean: 5.0, pass_rate: 1.0 },
        { name: 'token_usage', producer: 'DETERMINISTIC_RULE', kind: 'code', direction: 'lower', unit: 'tokens', mean: 12493 },
        { name: 'invocation_duration', producer: 'DETERMINISTIC_RULE', kind: 'code', direction: 'lower', unit: 's', mean: 57.28 },
      ],
      usage: { input_tokens: 20000, output_tokens: 4986, cost_usd: 0.062 },
    };
    const mkCases = (dur: number, tok: number) => [
      {
        case_id: 'rule_out_payments_db',
        sample_index: 0,
        outcome: 'pass',
        status: 'OK',
        trajectory_id: `t-${dur}`,
        duration_seconds: dur,
        usage: { cost_usd: dur > 50 ? 0.031 : 0.044 },
        annotations: [
          { key: 'metric/custom_response_quality', producer: 'EVALUATOR_MODEL', verdict: 'POSITIVE', score: 5.0, threshold: 4.0, passed: true },
          { key: 'metric/token_usage', producer: 'DETERMINISTIC_RULE', verdict: 'INFORMATIONAL', score: tok },
          { key: 'metric/invocation_duration', producer: 'DETERMINISTIC_RULE', verdict: 'INFORMATIONAL', score: dur },
        ],
      },
    ];
    testHubClient = createFakeHubClient({
      transport: 'http',
      listEvalRuns: vi.fn(async () => ({ schema: 'eval-runs-list/v1', agent: 'coupon_stacking_agent', runs: [r2, r1], notes: [] }) as unknown as EvalRunListDoc),
      getEvalRun: vi.fn(async (_agent: string, runId: string) =>
        ({
          schema: 'eval-runs-show/v1',
          run: runId === 'run-r1' ? r1 : r2,
          cases: runId === 'run-r1' ? mkCases(44.72, 18126) : mkCases(57.28, 12493),
          notes: [],
        }) as unknown as EvalRunDoc,
      ),
    } as Partial<HubClient>);

    render(
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[agentUrl('/eval-runs', 'app=coupon_stacking_agent&exp=run-r2')]}>
          <EvalRunsView />
        </MemoryRouter>
      </PlatformQueryProvider>,
    );

    await waitFor(() => expect(byId('adk-eval-exp-results-tile-metric-token_usage')).toBeTruthy());

    // Passing quality tile hides bar at rest and displays clean No change text.
    const qualTile = byId('adk-eval-exp-results-tile-score')!;
    expect(qualTile.querySelector('[data-metric-bar]')).toBeNull();
    expect(qualTile.querySelector('[data-acc-status-trend]')?.textContent).toContain('No change');

    // Token drop (lowerIsBetter) gets a positive down arrow and percentage delta without hardcoded neutral grey.
    const tokTile = byId('adk-eval-exp-results-tile-metric-token_usage')!;
    const tokDelta = tokTile.querySelector('[data-acc-status-trend] [data-tone]')!;
    expect(tokDelta.getAttribute('data-tone')).toBe('good');
    expect(tokDelta.textContent).toContain('31%');

    // Duration increase (lowerIsBetter) gets a bad up arrow.
    const durTile = byId('adk-eval-exp-results-tile-metric-invocation_duration')!;
    const durDelta = durTile.querySelector('[data-acc-status-trend] [data-tone]')!;
    expect(durDelta.getAttribute('data-tone')).toBe('bad');
    expect(durDelta.textContent).toContain('12.56 s');

    // Cost / trial shows its directional delta, while redundant matching Time / trial is suppressed in favor of invocation_duration.
    expect(byId('adk-eval-exp-results-tile-cost')?.querySelector('[data-acc-status-trend] [data-tone="good"]')).toBeTruthy();
    expect(byId('adk-eval-exp-results-tile-time')).toBeNull();

    // Hovering the hero figure opens the read-only HoverCard provenance.
    const durButtons = [...durTile.querySelectorAll('button')];
    const durFigureBtn = durButtons.find((b) => b.textContent?.includes('57.28 s'))!;
    await hover(durFigureBtn, {}, runStep);
    await waitFor(() => expect(document.querySelector('[data-sdk-pattern="hover-card"]')?.textContent).toContain('v1 baseline'));

    // Single-run tiles no longer draw inline sparklines.
    expect(byId('adk-eval-exp-results-tiles')?.querySelector('[role="img"]')).toBeNull();

    // Cases tab renders without a duplicate "Cases" TableSection heading beneath it, while keeping Edit columns on the tab row.
    expect(byId('adk-eval-exp-results-cases-title')).toBeNull();
    expect(byId('adk-eval-exp-results-cases-edit-cols')).toBeTruthy();
    expect(byId('adk-eval-exp-results-cases-table')?.getAttribute('aria-label')).toBe('Cases');

    // Configuration tab consistently renders Evaluation, Metrics, and dynamic Agent configuration sections.
    fireEvent.click(screen.getByRole('tab', { name: /Configuration/i }));
    await waitFor(() => expect(byId('adk-eval-exp-results-config-evaluation')).toBeTruthy());
    expect(byId('adk-eval-exp-results-config-evaluation')?.textContent).toContain('red-herring-elimination');
    expect(byId('adk-eval-exp-results-config-evaluation')?.textContent).toContain('run-r2');
    expect(byId('adk-eval-exp-results-config-metrics')?.textContent).toContain('custom_response_quality');
    expect(byId('adk-eval-exp-results-config-metrics')?.textContent).toContain('Pass bar 4/5');
    expect(byId('adk-eval-exp-results-config-agent')?.textContent).toContain('google-adk');
    expect(byId('adk-eval-exp-results-config-agent')?.textContent).toContain('gemini-2.5-flash');

    // When wall-clock trial duration diverges from invocation_duration (e.g. runner container overhead), keep Time / trial visible.
    cleanup();
    const overheadCases = [
      {
        ...mkCases(57.28, 12493)[0],
        duration_seconds: 120,
      },
    ];
    testHubClient = createFakeHubClient({
      transport: 'http',
      listEvalRuns: vi.fn(async () => ({ schema: 'eval-runs-list/v1', agent: 'coupon_stacking_agent', runs: [r2, r1], notes: [] }) as unknown as EvalRunListDoc),
      getEvalRun: vi.fn(async () =>
        ({
          schema: 'eval-runs-show/v1',
          run: r2,
          cases: overheadCases,
          notes: [],
        }) as unknown as EvalRunDoc,
      ),
    } as Partial<HubClient>);
    render(
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[agentUrl('/eval-runs', 'app=coupon_stacking_agent&exp=run-r2')]}>
          <EvalRunsView />
        </MemoryRouter>
      </PlatformQueryProvider>,
    );
    await waitFor(() => expect(byId('adk-eval-exp-results-tile-metric-invocation_duration')).toBeTruthy());
    expect(byId('adk-eval-exp-results-tile-time')?.textContent).toContain('2 min');
  });

  it('omits threshold bar on passing binary metrics, deduplicates equal pass rate, and maps tiny deltas to No change', async () => {
    const priorRun = {
      run_id: 'run-prev',
      kind: 'inference_and_grade',
      state: 'COMPLETED',
      verdict: 'PASS',
      engine: 'agents-cli',
      trajectory_format: 'atif',
      display_name: 'prompt v11',
      created_at: '2026-12-16T05:40:00Z',
      finished_at: '2026-12-16T05:41:00Z',
      agent: { name: 'coupon_stacking_agent', framework: 'google-adk', model: 'gemini-2.5-flash' },
      code: { commit: null, branch: null, dirty: null },
      dataset: { id: 'checkout_faq', name: 'checkout_faq', version: 'sha256:072af16', case_count: 48 },
      metrics: [
        { name: 'final_response_match', producer: 'EVALUATOR_MODEL', kind: 'llm_judge', direction: 'higher', threshold: 0.8, mean: 0.92, pass_rate: 0.92 },
        { name: 'tool_trajectory', producer: 'DETERMINISTIC_RULE', kind: 'code', direction: 'higher', threshold: 0.8, mean: 0.982, pass_rate: 0.98 },
        { name: 'policy_compliance', producer: 'DETERMINISTIC_RULE', kind: 'code', direction: 'higher', threshold: 0.8, mean: 0.7, pass_rate: 0.7 },
      ],
      counts: { total: 48, passed: 45, failed: 3, errored: 0, infra_excluded: 0, cases_total: 48, cases_passed: 45, cases_failed: 3 },
      usage: { input_tokens: 10000, output_tokens: 2000, cost_usd: 0.096 },
      labels: { fingerprint: 'fp-prev' },
    };
    const nextRun = {
      ...priorRun,
      run_id: 'run-next',
      display_name: 'prompt v12',
      created_at: '2026-12-16T06:40:00Z',
      finished_at: '2026-12-16T06:41:00Z',
      metrics: [
        { name: 'final_response_match', producer: 'EVALUATOR_MODEL', kind: 'llm_judge', direction: 'higher', threshold: 0.8, mean: 0.94, pass_rate: 0.94 },
        { name: 'tool_trajectory', producer: 'DETERMINISTIC_RULE', kind: 'code', direction: 'higher', threshold: 0.8, mean: 0.98, pass_rate: 0.98 },
        { name: 'policy_compliance', producer: 'DETERMINISTIC_RULE', kind: 'code', direction: 'higher', threshold: 0.8, mean: 0.65, pass_rate: 0.65 },
      ],
    };
    testHubClient = createFakeHubClient({
      transport: 'http',
      listEvalRuns: vi.fn(async () => ({ schema: 'eval-runs-list/v1', agent: 'coupon_stacking_agent', runs: [nextRun, priorRun], notes: [] }) as unknown as EvalRunListDoc),
      getEvalRun: vi.fn(async (_agent: string, runId: string) =>
        ({ schema: 'eval-runs-show/v1', run: runId === 'run-prev' ? priorRun : nextRun, cases: [], notes: [] }) as unknown as EvalRunDoc,
      ),
    } as Partial<HubClient>);

    render(
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[agentUrl('/eval-runs', 'app=coupon_stacking_agent&exp=run-next')]}>
          <EvalRunsView />
        </MemoryRouter>
      </PlatformQueryProvider>,
    );

    const frmTile = await waitFor(() => {
      const el = byId('adk-eval-exp-results-tile-score');
      expect(el).toBeTruthy();
      return el!;
    });
    expect(frmTile.querySelector('[data-metric-bar]')).toBeNull();
    expect(frmTile.querySelector('.text-ui-error')).toBeNull();
    await hover(frmTile.querySelector('h3 button')!, {}, runStep);
    await waitFor(() => {
      const tip = document.querySelector('[data-sdk-pattern="hover-card"]')?.textContent ?? '';
      expect(tip).toContain('Threshold 0.80');
      expect(tip).not.toContain('94% passed');
    });

    const toolTile = byId('adk-eval-exp-results-tile-metric-tool_trajectory')!;
    expect(toolTile.querySelector('[data-metric-bar]')).toBeNull();
    expect(toolTile.querySelector('[data-acc-status-trend]')?.textContent).toContain('No change');
    expect(toolTile.querySelector('[data-acc-status-trend]')?.textContent).not.toContain('0.00');

    const policyTile = byId('adk-eval-exp-results-tile-metric-policy_compliance')!;
    expect(policyTile.querySelector('.text-ui-error')?.textContent).toBe('0.65');
    expect(policyTile.querySelector('[data-metric-failed="true"]')?.textContent).toBe('Threshold 0.80');
  });

  it('renders arbitrary framework config fields, lists, and nested objects dynamically on Configuration', async () => {
    const customRun = {
      run_id: 'run-custom-cfg',
      kind: 'inference_and_grade',
      state: 'COMPLETED',
      verdict: 'PASS',
      engine: 'langgraph-eval',
      engine_version: '0.4.2',
      trajectory_format: 'atif',
      batch_id: 'nightly-sweep',
      created_at: '2026-12-16T06:00:00Z',
      finished_at: '2026-12-16T06:01:00Z',
      agent: {
        name: 'planner',
        framework: 'langgraph',
        model: 'gemini-3.0-pro',
        config: {
          max_turns: 12,
          custom_tools: ['web_search', 'code_exec'],
          generation_config: { temperature: 0.2, top_p: 0.9 },
          system_prompt: 'Always verify facts before replying.\nShow sources.',
        },
      },
      code: { commit: null, branch: null, dirty: null },
      dataset: { id: 'core-routing', name: 'core-routing', version: 'sha256:bffec650', case_count: 4 },
      inference: { model: 'gemini-3.0-pro', trials_per_case: 2 },
      metrics: [
        { name: 'accuracy', producer: 'EVALUATOR_MODEL', kind: 'llm_judge', direction: 'higher', threshold: 0.8, mean: 0.9 },
      ],
      counts: { total: 8, passed: 8, failed: 0, errored: 0, infra_excluded: 0, cases_total: 4, cases_passed: 4, cases_failed: 0 },
      usage: { input_tokens: 1000, output_tokens: 500, cost_usd: 0.01, duration_seconds: 12 },
      labels: {},
    };
    testHubClient = createFakeHubClient({
      transport: 'http',
      listEvalRuns: vi.fn(async () => ({ schema: 'eval-runs-list/v1', agent: 'planner', runs: [customRun], notes: [] }) as unknown as EvalRunListDoc),
      getEvalRun: vi.fn(async () => ({ schema: 'eval-runs-show/v1', run: customRun, cases: [], notes: [] }) as unknown as EvalRunDoc),
    } as Partial<HubClient>);

    render(
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[agentUrl('/eval-runs', 'app=planner&exp=run-custom-cfg')]}>
          <EvalRunsView />
        </MemoryRouter>
      </PlatformQueryProvider>,
    );

    await waitFor(() => expect(screen.getByRole('tab', { name: /Configuration/i })).toBeTruthy());
    fireEvent.click(screen.getByRole('tab', { name: /Configuration/i }));
    await waitFor(() => expect(byId('adk-eval-exp-results-config-custom-generation_config')).toBeTruthy());

    const evalText = byId('adk-eval-exp-results-config-evaluation')!.textContent!;
    expect(evalText).toContain('Langgraph-eval 0.4.2');
    expect(evalText).toContain('4 cases');
    expect(evalText).toContain('nightly-sweep');
    expect(evalText).toContain('2');

    const agentText = byId('adk-eval-exp-results-config-agent')!.textContent!;
    expect(agentText).toContain('Max turns');
    expect(agentText).toContain('12');
    expect(agentText).toContain('Custom tools');
    expect(agentText).toContain('web_search');
    expect(agentText).toContain('code_exec');

    const genText = byId('adk-eval-exp-results-config-custom-generation_config')!.textContent!;
    expect(genText).toContain('Temperature');
    expect(genText).toContain('0.2');

    const instText = byId('adk-eval-exp-results-config-instructions')!.textContent!;
    expect(instText).toContain('Always verify facts before replying.');
  });

  it('redacts secret-like dynamic config keys while preserving token budgets, env names, and truncating large objects', async () => {
    const largeMetadata = {
      entries: Array.from({ length: 200 }, (_, i) => `metadata_entry_${i}_${'x'.repeat(25)}`),
    };
    const secretRun = {
      run_id: 'run-secret-cfg',
      kind: 'inference_and_grade',
      state: 'COMPLETED',
      verdict: 'PASS',
      engine: 'agents-cli',
      trajectory_format: 'atif',
      created_at: '2026-12-16T06:00:00Z',
      finished_at: '2026-12-16T06:01:00Z',
      agent: {
        name: 'planner',
        framework: 'langgraph',
        model: 'gemini-2.5-pro',
        config: {
          api_key: 'sk-snake-secret',
          apiKey: 'sk-camel-secret',
          auth_token: 'tok-auth-secret',
          clientSecret: 'cs-camel-secret',
          credentials: { client_id: 'cid-123', client_secret: 'csec-456' },
          secrets: ['arr-secret-1', 'arr-secret-2'],
          auth: { password: 'pw-nested-secret', username: 'alice' },
          settings: {
            token: 'settings-token-secret',
            maxTokens: 2048,
            temperature: 0.3,
          },
          max_tokens: 4096,
          output_tokens: 1024,
          token_limit: 8192,
          thinking_budget: 512,
          env: ['OPENAI_API_KEY', 'VERTEX_PROJECT'],
          generation_config: {
            temperature: 0.2,
            large_metadata: largeMetadata,
          },
        },
      },
      code: { commit: null, branch: null, dirty: null },
      dataset: { id: 'core-routing', name: 'core-routing', version: 'sha256:bffec650', case_count: 1 },
      inference: { model: 'gemini-2.5-pro', trials_per_case: 1 },
      metrics: [{ name: 'accuracy', producer: 'EVALUATOR_MODEL', kind: 'llm_judge', direction: 'higher', mean: 1.0 }],
      counts: { total: 1, passed: 1, failed: 0, errored: 0, infra_excluded: 0, cases_total: 1, cases_passed: 1, cases_failed: 0 },
      usage: { input_tokens: 100, output_tokens: 50, cost_usd: 0.01, duration_seconds: 5 },
      labels: {},
    };

    const decoded = decodeEvalRun(secretRun)!;
    const diff = configDiffOf([decoded]);
    const values = diff.settings[0]!;

    // Secret keys and nested secret fields are redacted and not exposed as list values.
    expect(values.get('api_key')).toBe('Redacted');
    expect(values.get('apiKey')).toBe('Redacted');
    expect(values.get('auth_token')).toBe('Redacted');
    expect(values.get('clientSecret')).toBe('Redacted');
    expect(values.get('credentials')).toBe('Redacted');
    expect(values.get('secrets')).toBe('Redacted');
    expect(values.get('auth.password')).toBe('Redacted');
    expect(values.get('settings.token')).toBe('Redacted');
    expect(isListSettingKey('secrets', [decoded])).toBe(false);
    expect(listValuesOf(decoded, 'secrets')).toEqual([]);

    // Safe token-budget, model, temperature, username, and env var name keys are preserved.
    expect(values.get('model')).toBe('gemini-2.5-pro');
    expect(values.get('max_tokens')).toBe('4096');
    expect(values.get('output_tokens')).toBe('1024');
    expect(values.get('token_limit')).toBe('8192');
    expect(values.get('thinking_budget')).toBe('512');
    expect(values.get('settings.maxTokens')).toBe('2048');
    expect(values.get('settings.temperature')).toBe('0.3');
    expect(values.get('generation_config.temperature')).toBe('0.2');
    expect(values.get('auth.username')).toBe('alice');
    expect(values.get('env names')).toBe('OPENAI_API_KEY, VERTEX_PROJECT');
    expect(isListSettingKey('env names', [decoded])).toBe(true);
    expect(listValuesOf(decoded, 'env names')).toEqual(['OPENAI_API_KEY', 'VERTEX_PROJECT']);

    // Large serialized plain objects are capped at 4,000 chars with ellipsis suffix.
    const capped = values.get('generation_config.large_metadata')!;
    expect(capped.length).toBe(4000);
    expect(capped.endsWith('…')).toBe(true);
    expect(isLongTextSettingKey('generation_config.large_metadata', [decoded])).toBe(true);

    // Render Configuration tab and verify no raw secrets leak into the DOM.
    testHubClient = createFakeHubClient({
      transport: 'http',
      listEvalRuns: vi.fn(async () => ({ schema: 'eval-runs-list/v1', agent: 'planner', runs: [secretRun], notes: [] }) as unknown as EvalRunListDoc),
      getEvalRun: vi.fn(async () => ({ schema: 'eval-runs-show/v1', run: secretRun, cases: [], notes: [] }) as unknown as EvalRunDoc),
    } as Partial<HubClient>);

    render(
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[agentUrl('/eval-runs', 'app=planner&exp=run-secret-cfg')]}>
          <EvalRunsView />
        </MemoryRouter>
      </PlatformQueryProvider>,
    );

    await waitFor(() => expect(screen.getByRole('tab', { name: /Configuration/i })).toBeTruthy());
    fireEvent.click(screen.getByRole('tab', { name: /Configuration/i }));
    await waitFor(() => expect(byId('adk-eval-exp-results-config-agent')).toBeTruthy());

    const configRootText = byId('adk-eval-exp-results-config')!.textContent!;
    expect(configRootText).toContain('Redacted');
    expect(configRootText).not.toContain('sk-snake-secret');
    expect(configRootText).not.toContain('sk-camel-secret');
    expect(configRootText).not.toContain('tok-auth-secret');
    expect(configRootText).not.toContain('cs-camel-secret');
    expect(configRootText).not.toContain('csec-456');
    expect(configRootText).not.toContain('arr-secret-1');
    expect(configRootText).not.toContain('pw-nested-secret');
    expect(configRootText).not.toContain('settings-token-secret');
    expect(configRootText).toContain('4096');
    expect(configRootText).toContain('2048');
    expect(configRootText).toContain('OPENAI_API_KEY');
    expect(configRootText).toContain('VERTEX_PROJECT');
    expect(configRootText).toContain('alice');
  });
});
