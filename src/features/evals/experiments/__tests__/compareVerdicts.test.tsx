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
 * Compare's verdict per metric: `compareRuns` is the one seam the Compare views read, a verdict for every
 * metric both runs scored in that metric's direction (the noise test unchanged), cost and tokens per trial beside it;
 * the Summary says every metric that moved, regressions on metrics other than the sort-and-chart-by one included, and
 * What changed shows the candidates' differing settings as a word diff. Read from the sample fleet's
 * coupon_stacking_agent prompt change (a trade-off story).
 */
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { EvalRunsView } from '../../runs/EvalRunsView.tsx';
import { decodeEvalRun, decodeEvalRunDetail, type EvalRun } from '../../../../platform/evals/evalRunModel.ts';
import { AGENT_ERROR_METRIC, buildModel, compareRuns } from '../../../../platform/evals/experimentStats.ts';
import { DeltaChip, metricDelta, runVerdictDetail } from '../ExperimentBits.tsx';
import { compareCaseGroups, compareVerdict } from '../ExperimentCompare.tsx';
import { configDiffOf, type ResultsContext } from '../ExperimentResults.tsx';
import { wordDiff } from '../wordDiff.ts';
import { buildFakeTradeoffEvalFixtures } from './fakeEvalRunFixtures.ts';
import type { EvalRunDoc, EvalRunListDoc, HubClient } from '../../../../hub/index.ts';
import { createFakeHubClient } from '../../../../hub/testing/createFakeHubClient.ts';
import { agentUrl } from '../../../../platform/core/__tests__/agentUrl.ts';

import { PlatformQueryProvider } from '../../../../platform/query/index.ts';

let testHubClient: HubClient | undefined;
vi.mock('../../../../platform/core/runtimeScope.ts', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  listApps: () => Promise.resolve(['coupon_stacking_agent']),
}));

const AGENT = 'coupon_stacking_agent';
const tradeoff = buildFakeTradeoffEvalFixtures(AGENT);
const runOf = (runId: string) => decodeEvalRunDetail(tradeoff.byRunId[runId]);
const model = buildModel([runOf(`${AGENT}-run-1`), runOf(`${AGENT}-run-2`)]);
const before = model.byId.get(`${AGENT}-run-1`)!;
const after = model.byId.get(`${AGENT}-run-2`)!;
const METRICS = ['final_response_match', 'tool_trajectory'];

const byId = (id: string) => document.getElementById(id);

afterEach(() => {
  cleanup();
  testHubClient = undefined;
});

describe('compareRuns: a verdict per metric (#1447)', () => {
  it('reads the prompt change as answers better and tool use worse, beyond noise, with cost and tokens per trial', () => {
    const r = compareRuns(model, before, after, METRICS);
    expect(r.metrics.map((m) => [m.metric, m.verdict])).toEqual([
      ['final_response_match', 'better'],
      ['tool_trajectory', 'worse'],
    ]);
    for (const m of r.metrics) {
      // The same change and p the model's own comparison reports: no new math.
      expect(m.delta).toBe(model.comparison(before, after, m.metric).delta);
      expect(m.p).toBe(model.comparison(before, after, m.metric).p);
      expect(m.direction).toBe('higher');
    }
    expect(r.cost.base).toBe(model.stats(before, METRICS[0]).cost.avg);
    expect(r.cost.cand).toBe(model.stats(after, METRICS[0]).cost.avg);
  });

  it('flips the verdict for a lower-is-better metric and skips a metric one run did not score', () => {
    const lower = (e: EvalRun): EvalRun => {
      const m = e.metricsByName.get('tool_trajectory')!;
      const next = new Map(e.metricsByName);
      next.set('tool_trajectory', { ...m, direction: 'lower' });
      return { ...e, metricsByName: next };
    };
    const r = compareRuns(model, lower(before), lower(after), [...METRICS, 'not_scored']);
    expect(r.metrics.map((m) => [m.metric, m.direction, m.verdict])).toEqual([
      ['final_response_match', 'higher', 'better'],
      ['tool_trajectory', 'lower', 'better'],
    ]);
  });

  it('diffs words, keeping the text whole when joined', () => {
    const parts = wordDiff('Gift cards never stack.', 'Gift cards always stack.');
    expect(parts).toEqual([
      { text: 'Gift cards ', kind: 'same' },
      { text: 'never ', kind: 'removed' },
      { text: 'always ', kind: 'added' },
      { text: 'stack.', kind: 'same' },
    ]);
  });
});

describe('Compare reads every metric (#1447)', () => {
  const renderCompare = () => {
    testHubClient = createFakeHubClient({
        transport: 'http',
        listEvalRuns: vi.fn(() => Promise.resolve(tradeoff.listDoc as EvalRunListDoc)),
        getEvalRun: vi.fn((_agent: string, id: string) => Promise.resolve(tradeoff.byRunId[id] as EvalRunDoc)),
      } as Partial<HubClient>);
    return render(
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[agentUrl('/eval-runs', `app=${AGENT}&exp=${before.runId},${after.runId}&base=${before.runId}`)]}>
          <EvalRunsView />
        </MemoryRouter>
      </PlatformQueryProvider>,
    );
  };

  it('says each metric that moved, the regression too, and marks each Summary row with its verdict', async () => {
    renderCompare();
    await waitFor(() => expect(byId('adk-eval-exp-results-verdict-tool_trajectory')).toBeTruthy(), { timeout: 5000 });
    const verdict = byId('adk-eval-exp-results-verdict')!.textContent!;
    expect(verdict).toMatch(/^B against A: final_response_match better \(\+\d\.\d\d\), tool_trajectory worse \(−\d\.\d\d\)\./);
    expect(verdict).toMatch(/Cases on final_response_match: 0 worse, \d+ better\./);
    expect(byId('adk-eval-exp-results-verdict-final_response_match')?.getAttribute('data-verdict')).toBe('better');
    expect(byId('adk-eval-exp-results-verdict-tool_trajectory')?.getAttribute('data-verdict')).toBe('worse');
    expect(byId('adk-eval-exp-results-verdict-figures')?.textContent).toMatch(/^Cost per completed trial \$[\d.]+ → \$[\d.]+/);
    expect(byId('adk-eval-exp-results-matrix-table')).toBeNull();
    expect(byId('adk-eval-exp-results-computed')?.getAttribute('aria-label')).toBe('Computed in Agent Command Center');
    const hubChip = byId('adk-eval-exp-results-hub-verdict')?.querySelector('[data-hub-verdict]');
    expect(hubChip?.textContent).toContain('Failing');
    expect(hubChip?.getAttribute('data-hub-verdict')).toBe('below_gate');
    expect(hubChip?.getAttribute('aria-label')).toContain('no earlier passing run');
  });

  it('shows what changed between the candidates at the top, the instructions as a word diff', async () => {
    renderCompare();
    await waitFor(() => expect(byId('adk-eval-exp-results-change-extra_instructions')).toBeTruthy(), { timeout: 5000 });
    const changes = byId('adk-eval-exp-results-changes-title')!;
    expect(changes.textContent).toBe('What changed');
    // Above the Summary.
    expect(changes.compareDocumentPosition(byId('adk-eval-exp-results-summary-title')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const diff = byId('adk-eval-exp-results-change-extra_instructions-B')!;
    expect(diff.querySelector('ins')).toBeTruthy();
    expect(diff.textContent).toContain(after.config.extra_instructions!.join(', ').split(' ').slice(-1)[0]);
  });

  it('respects lower-is-better direction, dynamic x-axis scale, and count-metric grouping for efficiency metrics', async () => {
    const mkRun = (id: string, started: string, durationMean: number) => ({
      run_id: id,
      kind: 'inference_and_grade',
      state: 'COMPLETED',
      engine: 'agents-cli',
      trajectory_format: 'atif',
      display_name: `holdout (${id})`,
      created_at: started,
      finished_at: started,
      agent: { name: AGENT, framework: 'google-adk', model: 'gemini-2.5-flash-lite' },
      code: { commit: 'abc1234', branch: 'main', dirty: false },
      dataset: { id: 'holdout', name: 'holdout', version: 'sha256:same' },
      metrics: [
        { name: 'tool_call_count', producer: 'DETERMINISTIC_RULE', direction: 'lower', unit: 'calls', mean: 0.33, threshold: null, pass_rate: null },
        { name: 'invocation_duration', producer: 'DETERMINISTIC_RULE', direction: 'lower', unit: 's', mean: durationMean, threshold: null, pass_rate: null },
      ],
      counts: { total: 3, passed: 3, failed: 0, errored: 0, infra_excluded: 0 },
      usage: { input_tokens: 1000, output_tokens: 500, cost_usd: 0.05 },
      labels: { fingerprint: 'fp1' },
    });
    const mkCases = (runId: string, durs: [number, number, number]) => [
      {
        case_id: 'case_fast',
        sample_index: 0,
        outcome: 'pass',
        status: 'OK',
        trajectory_id: `eval:${runId}:case_fast:0`,
        duration_seconds: durs[0],
        annotations: [
          { key: 'metric/tool_call_count', producer: 'DETERMINISTIC_RULE', verdict: 'INFORMATIONAL', score: 0 },
          { key: 'metric/invocation_duration', producer: 'DETERMINISTIC_RULE', verdict: 'INFORMATIONAL', score: durs[0] },
        ],
      },
      {
        case_id: 'case_slow_a',
        sample_index: 0,
        outcome: 'pass',
        status: 'OK',
        trajectory_id: `eval:${runId}:case_slow_a:0`,
        duration_seconds: durs[1],
        annotations: [
          { key: 'metric/tool_call_count', producer: 'DETERMINISTIC_RULE', verdict: 'INFORMATIONAL', score: 1 },
          { key: 'metric/invocation_duration', producer: 'DETERMINISTIC_RULE', verdict: 'INFORMATIONAL', score: durs[1] },
        ],
      },
      {
        case_id: 'case_slow_b',
        sample_index: 0,
        outcome: 'pass',
        status: 'OK',
        trajectory_id: `eval:${runId}:case_slow_b:0`,
        duration_seconds: durs[2],
        annotations: [
          { key: 'metric/tool_call_count', producer: 'DETERMINISTIC_RULE', verdict: 'INFORMATIONAL', score: 0 },
          { key: 'metric/invocation_duration', producer: 'DETERMINISTIC_RULE', verdict: 'INFORMATIONAL', score: durs[2] },
        ],
      },
    ];
    const runA = mkRun('run-a', '2026-11-26T12:52:44Z', 25.95);
    const runB = mkRun('run-b', '2026-11-26T12:51:44Z', 32.05);
    testHubClient = createFakeHubClient({
        transport: 'http',
        listEvalRuns: async () =>
          ({ schema: 'eval-runs-list/v1', agent: AGENT, runs: [runA, runB], notes: [] }) as unknown as EvalRunListDoc,
        getEvalRun: async (_agent: string, id: string) =>
          ({
            schema: 'eval-runs-show/v1',
            run: id === 'run-a' ? runA : runB,
            cases: id === 'run-a' ? mkCases('run-a', [14.03, 34.12, 29.71]) : mkCases('run-b', [10.7, 54.85, 30.59]),
            notes: [],
          }) as unknown as EvalRunDoc,
      } as Partial<HubClient>);

    const expA = 'run-a';
    const expB = 'run-b';

    // 1. On tool_call_count (count metric, lower-is-better): unchanged 0 and 1 cases sit in Same score, NEVER Failed/Passed in both.
    const countView = render(
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[agentUrl('/eval-runs', `app=${AGENT}&exp=${expA},${expB}&base=${expA}&headline=tool_call_count`)]}>
          <EvalRunsView />
        </MemoryRouter>
      </PlatformQueryProvider>,
    );
    await waitFor(() => expect(byId('adk-eval-exp-results-A-group-same')).toBeTruthy(), { timeout: 5000 });
    expect(byId('adk-eval-exp-results-A-group-both-fail')).toBeNull();
    expect(byId('adk-eval-exp-results-A-group-both-pass')).toBeNull();
    expect(byId('adk-eval-exp-results-A-group-same')?.textContent).toContain('3');
    countView.unmount();

    // 2. On invocation_duration (seconds, lower-is-better): slower cases are Worse in B (2), faster case is Better in B (1),
    // column B moved-cases matches the Summary banner, and the dumbbell scales above 1.0 instead of stacking both marks at 100%.
    render(
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[agentUrl('/eval-runs', `app=${AGENT}&exp=${expA},${expB}&base=${expA}&headline=invocation_duration`)]}>
          <EvalRunsView />
        </MemoryRouter>
      </PlatformQueryProvider>,
    );
    await waitFor(() => expect(byId('adk-eval-exp-results-A-group-worse')).toBeTruthy(), { timeout: 5000 });
    expect(byId('adk-eval-exp-results-verdict')?.textContent).toContain('2 worse, 1 better');
    expect(byId('adk-eval-exp-results-B-headline')?.textContent).toContain('2 worse, 1 better');
    expect(byId('adk-eval-exp-results-A-group-worse')?.textContent).toContain('2');
    expect(byId('adk-eval-exp-results-A-group-better')?.textContent).toContain('1');
    // Faster case (-3.33 s) gets positive green arrow; slower case (+20.73 s) gets error red arrow.
    const fastChip = byId(`adk-eval-exp-results-case-case_fast-${expB}`)!;
    const slowChip = byId(`adk-eval-exp-results-case-case_slow_a-${expB}`)!;
    expect(fastChip.textContent).toContain('−3.33 s');
    expect(fastChip.querySelector('.text-ui-positive')).toBeTruthy();
    expect(slowChip.textContent).toContain('+20.73 s');
    expect(slowChip.querySelector('.text-ui-error')).toBeTruthy();
    // Dumbbell row for invocation_duration plots marks at distinct positions well below 100% with scaled axis ticks.
    const durRow = byId('adk-eval-exp-results-sum-crit-invocation_duration')!;
    const [markA, markB] = [...durRow.querySelectorAll<HTMLElement>('[data-viz-dumbbell-mark]')];
    expect(parseFloat(markA.style.left)).toBeLessThan(90);
    expect(parseFloat(markB.style.left)).toBeLessThan(95);
    expect(parseFloat(markA.style.left)).toBeLessThan(parseFloat(markB.style.left));
    const durAxis = document.querySelector('[data-viz-dumbbell-row-axis="crit-invocation_duration"]');
    expect(durAxis?.textContent).toContain('40 s');
  });

  it('demotes definition_version and candidate.fingerprint to Facts and avoids leading with hashes (#1901)', async () => {
    const fullSha = 'sha256:b5eba9ca1b9416a4cb5a2b57a533de8cdd40448d807a2d52fb02462514f91021';
    const shortSha = 'b5eba9c';
    const mkRun = (id: string, fp: string, defVer?: string, defScope?: { sources: string[]; agent_directory?: string; file_count?: number }) => ({
      run_id: id,
      kind: 'inference_and_grade',
      state: 'COMPLETED',
      engine: 'agents-cli',
      trajectory_format: 'atif',
      display_name: `pirate (${id})`,
      created_at: '2026-11-26T23:38:01Z',
      finished_at: '2026-11-26T23:40:29Z',
      agent: {
        name: AGENT,
        framework: 'google-adk',
        model: 'gemini-2.5-flash-lite',
        ...(defVer ? { definition_version: defVer } : {}),
        ...(defScope ? { definition_scope: defScope } : {}),
      },
      code: { commit: null, branch: null, dirty: null },
      dataset: { id: 'pirate', name: 'pirate', version: fullSha },
      metrics: [{ name: 'quality', producer: 'EVALUATOR_MODEL', direction: 'higher', mean: 0.9, threshold: 0.85, pass_rate: 1 }],
      counts: { total: 1, passed: 1, failed: 0, errored: 0, infra_excluded: 0 },
      usage: { input_tokens: 100, output_tokens: 50, cost_usd: 0.01 },
      labels: { fingerprint: fp },
    });
    const mkCase = (runId: string) => [
      {
        case_id: 'c1',
        sample_index: 0,
        outcome: 'pass',
        status: 'OK',
        trajectory_id: `eval:${runId}:c1:0`,
        duration_seconds: 5,
        annotations: [{ key: 'metric/quality', producer: 'EVALUATOR_MODEL', verdict: 'POSITIVE', score: 0.9 }],
      },
    ];
    const serveTwo = (rA: ReturnType<typeof mkRun>, rB: ReturnType<typeof mkRun>) => {
      testHubClient = createFakeHubClient({
          transport: 'http',
          listEvalRuns: async () => ({ schema: 'eval-runs-list/v1', agent: AGENT, runs: [rA, rB], notes: [] }) as unknown as EvalRunListDoc,
          getEvalRun: async (_agent: string, id: string) =>
            ({ schema: 'eval-runs-show/v1', run: id === rA.run_id ? rA : rB, cases: mkCase(id), notes: [] }) as unknown as EvalRunDoc,
        } as Partial<HubClient>);
    };

    // 1. Different agent.definition_version without readable config diff: demotes hashes to Facts and shows plain fallback copy.
    serveTwo(mkRun('run-a', 'f91ab8aa5e60', 'def:df0601ed'), mkRun('run-b', 'c4389cdd500d', 'def:112b874d'));
    const expA = 'run-a';
    const expB = 'run-b';
    const view1 = render(
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[agentUrl('/eval-runs', `app=${AGENT}&exp=${expA},${expB}&base=${expA}`)]}>
          <EvalRunsView />
        </MemoryRouter>
      </PlatformQueryProvider>,
    );
    await waitFor(() => expect(byId('adk-eval-exp-results-A-config-def-opaque')).toBeTruthy(), { timeout: 5000 });
    // No top "What changed" card or redundant Summary notice when only an opaque fingerprint changed: Configuration already reports it.
    expect(byId('adk-eval-exp-results-changes-note')).toBeNull();
    expect(byId('adk-eval-exp-results-changes-title')).toBeNull();
    expect(byId('adk-eval-exp-results-changes-card')).toBeNull();
    expect(byId('adk-eval-exp-results-change-definition_version')).toBeNull();
    // Compare A/B metadata cards shorten 71-char sha256 dataset version with full value in kit tooltip.
    const dsFactA = byId('adk-eval-exp-results-A-fact-dataset')!;
    const verSpanA = dsFactA.querySelector<HTMLElement>(`[data-dataset-version="${fullSha}"]`)!;
    expect(verSpanA).toBeTruthy();
    expect(verSpanA.textContent).toBe(`pirate (version ${shortSha})`);
    expect(verSpanA.getAttribute('title')).toBeNull();
    fireEvent.mouseEnter(verSpanA);
    await waitFor(() => expect(document.querySelector('[role="tooltip"]')?.textContent).toBe(`pirate (version ${fullSha})`));
    expect(byId('adk-eval-exp-results-A-fact-definition')?.textContent).toContain('def:df0601ed');
    expect(byId('adk-eval-exp-results-B-fact-definition')?.textContent).toContain('def:112b874d');
    expect(byId('adk-eval-exp-results-A-config-title')?.parentElement?.textContent).toContain('0 changed, 2 same');
    expect(byId('adk-eval-exp-results-A-config-same')).toBeNull();
    expect(byId('adk-eval-exp-results-A-config-def-opaque')?.textContent).toBe(
      'Agent code or definition changed. Detailed diff is unavailable for this run.',
    );
    view1.unmount();

    // 2. Different candidate.fingerprint with no definition_version: avoids exposing raw fingerprint in What changed.
    serveTwo(mkRun('run-a', 'f91ab8aa5e60'), mkRun('run-b', 'c4389cdd500d'));
    const view2 = render(
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[agentUrl('/eval-runs', `app=${AGENT}&exp=${expA},${expB}&base=${expA}`)]}>
          <EvalRunsView />
        </MemoryRouter>
      </PlatformQueryProvider>,
    );
    await waitFor(() => expect(byId('adk-eval-exp-results-A-config-def-opaque')).toBeTruthy(), { timeout: 5000 });
    expect(byId('adk-eval-exp-results-change-fingerprint')).toBeNull();
    expect(byId('adk-eval-exp-results-A-config-def-opaque')?.textContent).toBe(
      'Agent code or definition changed. Detailed diff is unavailable for this run.',
    );
    expect(byId('adk-eval-exp-results-A-config-same')).toBeNull();
    view2.unmount();

    // 3. Same config AND same fingerprint: still reports one shared configuration.
    serveTwo(mkRun('run-a', 'f91ab8aa5e60', 'def:df0601ed'), mkRun('run-b', 'f91ab8aa5e60', 'def:df0601ed'));
    const expBSame = 'run-b';
    const view3 = render(
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[agentUrl('/eval-runs', `app=${AGENT}&exp=${expA},${expBSame}&base=${expA}`)]}>
          <EvalRunsView />
        </MemoryRouter>
      </PlatformQueryProvider>,
    );
    await waitFor(() => expect(byId('adk-eval-exp-results-A-config-same')).toBeTruthy(), { timeout: 5000 });
    expect(byId('adk-eval-exp-results-A-config-title')?.parentElement?.textContent).toContain('0 changed, 2 same');
    view3.unmount();

    // 4. Upgrade boundary (legacy run without definition_scope vs new run with definition_scope):
    // hides fake definition_version / fingerprint diff and qualifies Configuration as not comparable.
    const localScope = { sources: ['app_info', 'agent_dir'], agent_directory: 'app', file_count: 6 };
    serveTwo(mkRun('run-a', 'f91ab8aa5e60', 'def:df0601ed'), mkRun('run-b', 'c4389cdd500d', 'def:112b874d', localScope));
    const view4 = render(
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[agentUrl('/eval-runs', `app=${AGENT}&exp=${expA},${expB}&base=${expA}`)]}>
          <EvalRunsView />
        </MemoryRouter>
      </PlatformQueryProvider>,
    );
    await waitFor(() => expect(byId('adk-eval-exp-results-A-config-def-incomparable')).toBeTruthy(), { timeout: 5000 });
    expect(byId('adk-eval-exp-results-changes')).toBeNull();
    expect(byId('adk-eval-exp-results-change-definition_version')).toBeNull();
    expect(byId('adk-eval-exp-results-change-fingerprint')).toBeNull();
    expect(byId('adk-eval-exp-results-A-config-def-incomparable')?.textContent).toContain('not comparable (different definition scope)');
    view4.unmount();

    // 5. Local run vs --url run (different definition_scope.sources): also hides fake diff and qualifies as not comparable.
    const remoteScope = { sources: ['app_info'] };
    serveTwo(mkRun('run-a', 'f91ab8aa5e60', 'def:df0601ed', localScope), mkRun('run-b', 'c4389cdd500d', 'def:112b874d', remoteScope));
    const view5 = render(
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[agentUrl('/eval-runs', `app=${AGENT}&exp=${expA},${expB}&base=${expA}`)]}>
          <EvalRunsView />
        </MemoryRouter>
      </PlatformQueryProvider>,
    );
    await waitFor(() => expect(byId('adk-eval-exp-results-A-config-def-incomparable')).toBeTruthy(), { timeout: 5000 });
    expect(byId('adk-eval-exp-results-changes')).toBeNull();
    expect(byId('adk-eval-exp-results-A-config-def-incomparable')?.textContent).toContain('not comparable (different definition scope)');
    view5.unmount();

    // 5b. Same sources but different agent_directory: also hides fake diff and qualifies as not comparable.
    const otherDirScope = { sources: ['app_info', 'agent_dir'], agent_directory: 'src/app', file_count: 6 };
    serveTwo(mkRun('run-a', 'f91ab8aa5e60', 'def:df0601ed', localScope), mkRun('run-b', 'c4389cdd500d', 'def:112b874d', otherDirScope));
    const view5b = render(
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[agentUrl('/eval-runs', `app=${AGENT}&exp=${expA},${expB}&base=${expA}`)]}>
          <EvalRunsView />
        </MemoryRouter>
      </PlatformQueryProvider>,
    );
    await waitFor(() => expect(byId('adk-eval-exp-results-A-config-def-incomparable')).toBeTruthy(), { timeout: 5000 });
    expect(byId('adk-eval-exp-results-changes')).toBeNull();
    expect(byId('adk-eval-exp-results-A-config-def-incomparable')?.textContent).toContain('not comparable (different definition scope)');
    view5b.unmount();

    // 6. Two runs sharing the same definition_scope.sources and agent_directory: names the directory and file count cleanly.
    serveTwo(mkRun('run-a', 'f91ab8aa5e60', 'def:df0601ed', localScope), mkRun('run-b', 'c4389cdd500d', 'def:112b874d', localScope));
    render(
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[agentUrl('/eval-runs', `app=${AGENT}&exp=${expA},${expB}&base=${expA}`)]}>
          <EvalRunsView />
        </MemoryRouter>
      </PlatformQueryProvider>,
    );
    await waitFor(() => expect(byId('adk-eval-exp-results-A-config-def-opaque')).toBeTruthy(), { timeout: 5000 });
    expect(byId('adk-eval-exp-results-change-definition_version')).toBeNull();
    expect(byId('adk-eval-exp-results-A-config-def-opaque')?.textContent).toBe(
      'Agent code or definition changed in app (6 files). Detailed diff is unavailable for this run.',
    );
    expect(byId('adk-eval-exp-results-A-fact-definition')?.textContent).toContain('def:df0601ed');
  });

  it('plots a 1-5 metric on a 0..5 (or declared 1..5) axis instead of jumping to 0..10', async () => {
    const mkRun = (id: string, qMean: number, scale?: [number, number]) => ({
      run_id: id,
      kind: 'inference_and_grade',
      state: 'COMPLETED',
      engine: 'agents-cli',
      trajectory_format: 'atif',
      display_name: `bench (${id})`,
      created_at: '2026-11-27T05:32:04Z',
      finished_at: '2026-11-27T05:37:01Z',
      agent: { name: AGENT, framework: 'google-adk', model: 'gemini-2.5-flash-lite' },
      code: { commit: null, branch: null, dirty: null },
      dataset: { id: 'pirate-bench', name: 'Pirate Voice Benchmark', version: 'sha256:same' },
      metrics: [
        {
          name: 'custom_response_quality',
          producer: 'EVALUATOR_MODEL',
          kind: 'llm_judge',
          direction: 'higher',
          ...(scale ? { scale } : {}),
          mean: qMean,
          threshold: null,
          pass_rate: null,
        },
      ],
      counts: { total: 1, passed: 1, failed: 0, errored: 0, infra_excluded: 0 },
      usage: { input_tokens: 100, output_tokens: 50, cost_usd: 0.01 },
      labels: { fingerprint: 'fp1' },
    });
    const mkCase = (runId: string, q: number) => [
      {
        case_id: 'c1',
        sample_index: 0,
        outcome: 'pass',
        status: 'OK',
        trajectory_id: `eval:${runId}:c1:0`,
        duration_seconds: 5,
        annotations: [{ key: 'metric/custom_response_quality', producer: 'EVALUATOR_MODEL', verdict: 'INFORMATIONAL', score: q }],
      },
    ];
    // 1. Without declared scale: 4.83 -> 5.00 plots on [0, 5], NOT [0, 10].
    const rA = mkRun('r-a', 4.83);
    const rB = mkRun('r-b', 5.0);
    testHubClient = createFakeHubClient({
        transport: 'http',
        listEvalRuns: async () => ({ schema: 'eval-runs-list/v1', agent: AGENT, runs: [rA, rB], notes: [] }) as unknown as EvalRunListDoc,
        getEvalRun: async (_agent: string, id: string) =>
          ({ schema: 'eval-runs-show/v1', run: id === 'r-a' ? rA : rB, cases: mkCase(id, id === 'r-a' ? 4.83 : 5.0), notes: [] }) as unknown as EvalRunDoc,
      } as Partial<HubClient>);
    const expA = 'r-a';
    const expB = 'r-b';
    const view1 = render(
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[agentUrl('/eval-runs', `app=${AGENT}&exp=${expA},${expB}&base=${expA}`)]}>
          <EvalRunsView />
        </MemoryRouter>
      </PlatformQueryProvider>,
    );
    await waitFor(() => expect(byId('adk-eval-exp-results-sum-crit-custom_response_quality')).toBeTruthy(), { timeout: 5000 });
    const axis1 = document.querySelector('[data-viz-dumbbell-row-axis="crit-custom_response_quality"]') ?? document.getElementById('adk-eval-exp-results-sum');
    expect(axis1?.textContent).toContain('2.5');
    expect(axis1?.textContent).toContain('5');
    expect(axis1?.textContent).not.toContain('10');
    view1.unmount();

    // 2. With declared scale [1, 5]: plots on [1, 5] with ticks 1, 3, 5.
    const rA2 = mkRun('r-a', 4.83, [1, 5]);
    const rB2 = mkRun('r-b', 5.0, [1, 5]);
    testHubClient = createFakeHubClient({
        transport: 'http',
        listEvalRuns: async () => ({ schema: 'eval-runs-list/v1', agent: AGENT, runs: [rA2, rB2], notes: [] }) as unknown as EvalRunListDoc,
        getEvalRun: async (_agent: string, id: string) =>
          ({ schema: 'eval-runs-show/v1', run: id === 'r-a' ? rA2 : rB2, cases: mkCase(id, id === 'r-a' ? 4.83 : 5.0), notes: [] }) as unknown as EvalRunDoc,
      } as Partial<HubClient>);
    render(
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[agentUrl('/eval-runs', `app=${AGENT}&exp=${expA},${expB}&base=${expA}`)]}>
          <EvalRunsView />
        </MemoryRouter>
      </PlatformQueryProvider>,
    );
    await waitFor(() => expect(byId('adk-eval-exp-results-sum-crit-custom_response_quality')).toBeTruthy(), { timeout: 5000 });
    const axis2 = document.getElementById('adk-eval-exp-results-sum');
    expect(axis2?.textContent).toContain('3');
    expect(axis2?.textContent).not.toContain('10');
    // Compare Errors row displays 0% when measured with zero errors (consistent with Run detail / Overview).
    expect(byId('adk-eval-exp-results-A-errors')?.textContent).toContain('0%');
  });

  it('shows Pass as well as Fail on Compare cards (#1927) and explains why a metric is No clear change (#1928)', async () => {
    const mkRun = (id: string, created: string, verdict: 'PASS' | 'FAIL', meanTool: number, meanQuality: number) => ({
      run_id: id,
      kind: 'inference_and_grade',
      state: 'COMPLETED',
      verdict,
      engine: 'agents-cli',
      trajectory_format: 'atif',
      display_name: `bench (${id})`,
      created_at: created,
      finished_at: created,
      agent: { name: AGENT, framework: 'google-adk', model: 'gemini-2.5-flash-lite' },
      code: { commit: 'abc1234', branch: 'main', dirty: false },
      dataset: { id: 'pirate-bench', name: 'pirate-bench', version: 'sha256:v1' },
      metrics: [
        { name: 'tool_call_count', producer: 'DETERMINISTIC_RULE', direction: 'lower', unit: 'calls', mean: meanTool, threshold: null, pass_rate: null },
        { name: 'custom_response_quality', producer: 'EVALUATOR_MODEL', direction: 'higher', mean: meanQuality, threshold: null, pass_rate: null },
      ],
      counts: { total: 4, passed: verdict === 'PASS' ? 4 : 2, failed: verdict === 'PASS' ? 0 : 2, errored: 0, infra_excluded: 0, cases_total: 2, cases_failed: verdict === 'PASS' ? 0 : 1 },
      usage: { input_tokens: 1000, output_tokens: 500, cost_usd: 0.04 },
      labels: { fingerprint: id },
    });
    const mkCases = (runId: string, tools: [number, number, number, number]) => [
      { case_id: 'c1', sample_index: 0, outcome: 'pass', status: 'OK', trajectory_id: `eval:${runId}:c1:0`, annotations: [{ key: 'metric/tool_call_count', producer: 'DETERMINISTIC_RULE', verdict: 'INFORMATIONAL', score: tools[0] }, { key: 'metric/custom_response_quality', producer: 'EVALUATOR_MODEL', verdict: 'INFORMATIONAL', score: 5 }] },
      { case_id: 'c1', sample_index: 1, outcome: 'pass', status: 'OK', trajectory_id: `eval:${runId}:c1:1`, annotations: [{ key: 'metric/tool_call_count', producer: 'DETERMINISTIC_RULE', verdict: 'INFORMATIONAL', score: tools[1] }, { key: 'metric/custom_response_quality', producer: 'EVALUATOR_MODEL', verdict: 'INFORMATIONAL', score: 5 }] },
      { case_id: 'c2', sample_index: 0, outcome: 'pass', status: 'OK', trajectory_id: `eval:${runId}:c2:0`, annotations: [{ key: 'metric/tool_call_count', producer: 'DETERMINISTIC_RULE', verdict: 'INFORMATIONAL', score: tools[2] }, { key: 'metric/custom_response_quality', producer: 'EVALUATOR_MODEL', verdict: 'INFORMATIONAL', score: 5 }] },
      { case_id: 'c2', sample_index: 1, outcome: 'pass', status: 'OK', trajectory_id: `eval:${runId}:c2:1`, annotations: [{ key: 'metric/tool_call_count', producer: 'DETERMINISTIC_RULE', verdict: 'INFORMATIONAL', score: tools[3] }, { key: 'metric/custom_response_quality', producer: 'EVALUATOR_MODEL', verdict: 'INFORMATIONAL', score: 5 }] },
    ];
    const rFail = mkRun('r-fail', '2026-11-27T11:51:00Z', 'FAIL', 1.5, 5.0);
    const rPass = mkRun('r-pass', '2026-11-27T11:57:00Z', 'PASS', 1.0, 5.0);
    testHubClient = createFakeHubClient({
        transport: 'http',
        listEvalRuns: async () => ({ schema: 'eval-runs-list/v1', agent: AGENT, runs: [rFail, rPass], notes: [] }) as unknown as EvalRunListDoc,
        getEvalRun: async (_agent: string, id: string) =>
          ({ schema: 'eval-runs-show/v1', run: id === 'r-fail' ? rFail : rPass, cases: mkCases(id, id === 'r-fail' ? [2, 2, 1, 1] : [1, 1, 1, 1]), notes: [] }) as unknown as EvalRunDoc,
      } as Partial<HubClient>);
    const expA = 'r-fail';
    const expB = 'r-pass';
    render(
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[agentUrl('/eval-runs', `app=${AGENT}&exp=${expA},${expB}&base=${expA}`)]}>
          <EvalRunsView />
        </MemoryRouter>
      </PlatformQueryProvider>,
    );
    await waitFor(() => expect(byId('adk-eval-exp-results-verdict-tool_call_count')).toBeTruthy(), { timeout: 5000 });

    // Compare cards display both Fail and Pass chips.
    const heads = [...document.querySelectorAll('[data-acc-col-head]')];
    expect(heads[0].querySelector('[data-run-verdict="FAIL"]')?.textContent).toBe('Fail');
    expect(heads[1].querySelector('[data-run-verdict="PASS"]')?.textContent).toBe('Pass');

    // No clear change explains why inline (within noise with trial count & p); equal means share CLI's "Same" wording.
    const toolVerdict = byId('adk-eval-exp-results-verdict-tool_call_count')!;
    expect(toolVerdict.getAttribute('data-verdict')).toBe('unclear');
    expect(toolVerdict.textContent).toMatch(/No clear change \(within noise: 8 trials, p=/);
    const sameVerdict = byId('adk-eval-exp-results-verdict-custom_response_quality')!;
    expect(sameVerdict.getAttribute('data-verdict')).toBe('same');
    expect(sameVerdict.textContent).toBe('Same');
  });

  it('appends an Agent errors comparison row (lower is better) so half-crash and all-crash candidates read worse, and explains FAIL verdicts', () => {
    const mkRun = (id: string, created: string) => ({
      run_id: id,
      state: 'COMPLETED',
      engine: 'agents-cli',
      created_at: created,
      agent: { name: AGENT, framework: 'google-adk' },
      dataset: { id: 'ds', name: 'ds' },
      metrics: [{ name: 'quality', producer: 'EVALUATOR_MODEL', direction: 'higher', mean: 0.7 }],
      counts: { total: 24, passed: 24, failed: 0, errored: 0, infra_excluded: 0 },
      labels: { fingerprint: id },
    });
    const baseCases = Array.from({ length: 12 }, (_, i) => [0, 1].map((t) => ({
      case_id: `c${i}`,
      sample_index: t,
      outcome: 'pass',
      status: 'OK',
      trajectory_id: `b:${i}:${t}`,
      annotations: [{ key: 'metric/quality', producer: 'EVALUATOR_MODEL', verdict: 'POSITIVE', score: 0.7 }],
    }))).flat();
    const halfCrashCases = Array.from({ length: 12 }, (_, i) => [
      {
        case_id: `c${i}`,
        sample_index: 0,
        outcome: 'pass',
        status: 'OK',
        trajectory_id: `h:${i}:0`,
        annotations: [{ key: 'metric/quality', producer: 'EVALUATOR_MODEL', verdict: 'POSITIVE', score: 0.9 }],
      },
      {
        case_id: `c${i}`,
        sample_index: 1,
        outcome: 'error',
        status: 'AGENT_ERROR',
        trajectory_id: `h:${i}:1`,
        error: 'Connection refused',
        annotations: [],
      },
    ]).flat();
    const m = buildModel([
      decodeEvalRun(mkRun('base', '2026-11-28T01:00:00Z'), baseCases)!,
      decodeEvalRun(mkRun('half', '2026-11-28T02:00:00Z'), halfCrashCases)!,
    ]);
    const baseExp = m.runs.find((e) => e.runId === 'base')!;
    const halfExp = m.runs.find((e) => e.runId === 'half')!;
    const cmp = compareRuns(m, baseExp, halfExp, ['quality']);
    const q = cmp.metrics.find((x) => x.metric === 'quality')!;
    const err = cmp.metrics.find((x) => x.metric === AGENT_ERROR_METRIC)!;
    expect(q.verdict).toBe('better');
    expect(q.delta).toBeCloseTo(0.2, 6);
    expect(err.direction).toBe('lower');
    expect(err.base).toBeCloseTo(0, 6);
    expect(err.cand).toBeCloseTo(0.5, 6);
    expect(err.p).not.toBeNull();
    expect(err.p!).toBeLessThan(0.05);
    expect(err.verdict).toBe('worse');

    // Clean vs clean omits agent_error_rate.
    expect(compareRuns(m, baseExp, baseExp, ['quality']).metrics.find((x) => x.metric === AGENT_ERROR_METRIC)).toBeUndefined();

    // Small 2x1 all-crash vs clean baseline still reads worse.
    const smallModel = buildModel([
      decodeEvalRun(mkRun('s-base', '2026-11-28T01:00:00Z'), baseCases.slice(0, 2))!,
      decodeEvalRun(
        { ...mkRun('s-crash', '2026-11-28T02:00:00Z'), state: 'FAILED' },
        [
          { case_id: 'c0', sample_index: 0, outcome: 'error', status: 'AGENT_ERROR', trajectory_id: 'x:0', error: 'Boom', annotations: [] },
          { case_id: 'c1', sample_index: 0, outcome: 'error', status: 'AGENT_ERROR', trajectory_id: 'x:1', error: 'Boom', annotations: [] },
        ],
      )!,
    ]);
    const sCmp = compareRuns(
      smallModel,
      smallModel.runs.find((e) => e.runId === 's-base')!,
      smallModel.runs.find((e) => e.runId === 's-crash')!,
      ['quality'],
    );
    expect(sCmp.metrics.map((x) => [x.metric, x.verdict])).toEqual([[AGENT_ERROR_METRIC, 'worse']]);

    // Crashes only in unshared cases: reports run rates as unclear (never "same").
    const unsharedModel = buildModel([
      decodeEvalRun(mkRun('u-base', '2026-11-28T01:00:00Z'), baseCases.slice(0, 2))!,
      decodeEvalRun(
        mkRun('u-cand', '2026-11-28T02:00:00Z'),
        [
          ...baseCases.slice(0, 2),
          { case_id: 'c_extra', sample_index: 0, outcome: 'error', status: 'AGENT_ERROR', trajectory_id: 'u:extra', error: 'Boom', annotations: [] },
        ],
      )!,
    ]);
    const uErr = compareRuns(
      unsharedModel,
      unsharedModel.runs.find((e) => e.runId === 'u-base')!,
      unsharedModel.runs.find((e) => e.runId === 'u-cand')!,
      ['quality'],
    ).metrics.find((x) => x.metric === AGENT_ERROR_METRIC)!;
    expect(uErr.base).toBeCloseTo(0, 6);
    expect(uErr.cand).toBeCloseTo(1 / 3, 6);
    expect(uErr.delta).toBeNull();
    expect(uErr.p).toBeNull();
    expect(uErr.verdict).toBe('unclear');

    // Thresholded Harbor/legacy FAIL excludes infra_excluded and names trials honestly ("1 of 10 trials failed").
    expect(runVerdictDetail('FAIL', { total: 12, passed: 9, failed: 0, errored: 1, infra_excluded: 2 })).toBe('1 of 10 trials failed');
    // Case-level counts still say "cases failed".
    expect(runVerdictDetail('FAIL', { total: 4, passed: 2, failed: 2, errored: 0, infra_excluded: 0, cases_total: 2, cases_passed: 1, cases_failed: 1 })).toBe('1 of 2 cases failed');
  });

  it('groups fully and tied-partially errored cases into error groups (never Passed/Same) and compares model vs configured_model like with like', () => {
    const mkRun = (id: string, created: string, model: string | null, configuredModel?: string | null) => ({
      run_id: id,
      state: 'COMPLETED',
      engine: 'agents-cli',
      created_at: created,
      agent: { name: AGENT, framework: 'google-adk', model },
      ...(configuredModel ? { inference: { model, configured_model: configuredModel } } : {}),
      dataset: { id: 'ds', name: 'ds' },
      metrics: [{ name: 'quality', producer: 'EVALUATOR_MODEL', direction: 'higher', mean: 0.5 }],
      counts: { total: 4, passed: 2, failed: 0, errored: 2, infra_excluded: 0 },
      labels: { fingerprint: id },
    });
    const okCase = (id: string, score: number, sample = 0) => ({
      case_id: id,
      sample_index: sample,
      outcome: score >= 1 ? 'pass' : 'fail',
      status: 'OK',
      trajectory_id: `ok:${id}:${sample}`,
      annotations: [{ key: 'metric/quality', producer: 'EVALUATOR_MODEL', verdict: score >= 1 ? 'POSITIVE' : 'NEGATIVE', score }],
    });
    const errCase = (id: string, sample = 0) => ({
      case_id: id,
      sample_index: sample,
      outcome: 'error',
      status: 'AGENT_ERROR',
      trajectory_id: `err:${id}:${sample}`,
      error: 'Boom',
      annotations: [],
    });
    const m = buildModel([
      decodeEvalRun(mkRun('a', '2026-11-28T01:00:00Z', 'gemini-2.5-flash-001', 'gemini-flash-latest'), [
        okCase('c_pass_to_err', 1.0),
        okCase('c_partial_to_err', 0.5),
        errCase('c_err_both'),
        errCase('c_err_to_pass'),
        okCase('c_both_pass', 1.0),
        // Partially errored tied case: A passes 2/2, B passes 1/2 + 1 AGENT_ERROR (delta === 0 -> Errored in B, never Passed in both).
        okCase('c_partial_err_in_b', 1.0, 0),
        okCase('c_partial_err_in_b', 1.0, 1),
        // Partially errored tied in both: A 1/2 + 1 err, B 1/2 + 1 err (delta === 0 -> Errored in both, never Passed in both).
        okCase('c_partial_err_both', 1.0, 0),
        errCase('c_partial_err_both', 1),
        // Partially errored regression: A passes 2/2, B fails 1/2 + 1 AGENT_ERROR (delta === -1 -> stays in Worse in B).
        okCase('c_partial_err_worse', 1.0, 0),
        okCase('c_partial_err_worse', 1.0, 1),
      ])!,
      decodeEvalRun(mkRun('b', '2026-11-28T02:00:00Z', null, 'gemini-flash-latest'), [
        errCase('c_pass_to_err'),
        errCase('c_partial_to_err'),
        errCase('c_err_both'),
        okCase('c_err_to_pass', 1.0),
        okCase('c_both_pass', 1.0),
        okCase('c_partial_err_in_b', 1.0, 0),
        errCase('c_partial_err_in_b', 1),
        okCase('c_partial_err_both', 1.0, 0),
        errCase('c_partial_err_both', 1),
        okCase('c_partial_err_worse', 0.0, 0),
        errCase('c_partial_err_worse', 1),
      ])!,
    ]);
    const expA = m.runs.find((e) => e.runId === 'a')!;
    const expB = m.runs.find((e) => e.runId === 'b')!;
    const groups = compareCaseGroups({
      model: m,
      group: m.datasets[0],
      exps: [expA, expB],
      headline: 'quality',
    } as unknown as ResultsContext);
    expect(groups.map((g) => [g.key, g.label, g.cases])).toEqual([
      ['worse', 'Worse in B', ['c_partial_err_worse']],
      ['errored-in-b', 'Errored in B', ['c_partial_err_in_b', 'c_partial_to_err', 'c_pass_to_err']],
      ['errored-both', 'Errored in both', ['c_err_both', 'c_partial_err_both']],
      ['errored-in-a', 'Errored in A', ['c_err_to_pass']],
      ['both-pass', 'Passed in both', ['c_both_pass']],
    ]);

    // Same configured alias (`gemini-flash-latest`) vs observed resolved id (`gemini-2.5-flash-001`) on A
    // and unrecorded observed model on crashed B: candidate.model displays configured_model for B, while
    // configDiffOf compares observed with observed and configured with configured (NO false change).
    expect(expB.candidate.model).toBe('gemini-flash-latest');
    expect(expB.config.model_name).toBeUndefined();
    const diffSameAlias = configDiffOf([expA, expB]);
    expect(diffSameAlias.changed).not.toContain('model');
    expect(diffSameAlias.changed).not.toContain('configured_model');
    // Token deltas format as percentages when baseline is provided, and keep raw integer fallback without a baseline.
    expect(metricDelta(-2728.6, 'tokens')).toBe('−2,729');
    expect(metricDelta(323, 'tokens', 1385)).toBe('+23%');
    expect(metricDelta(-2728.6, 'tokens', 4346)).toBe('−63%');
    expect(metricDelta(0, 'tokens', 1000)).toBe('±0%');

    // Different configured alias on crashed run IS flagged as configured_model changed (not observed model).
    const expBadAlias = buildModel([
      decodeEvalRun(mkRun('bad', '2026-11-28T02:30:00Z', null, 'gemini-bad-model'), [errCase('c_both_pass')])!,
    ]).runs[0];
    const diffBadAlias = configDiffOf([expA, expBadAlias]);
    expect(diffBadAlias.changed).not.toContain('model');
    expect(diffBadAlias.changed).toContain('configured_model');

    // Legacy run without configured_model vs newer run with configured_model (distinct explicit fingerprints
    // because legacy hashed observed model while newer hashes configured_model): no false model or fingerprint diff.
    const expLegacy = buildModel([
      decodeEvalRun(
        { ...mkRun('leg', '2026-11-28T00:30:00Z', 'gemini-2.5-flash-001'), labels: { fingerprint: 'fp-legacy-observed' } },
        [okCase('c_both_pass', 1.0)],
      )!,
    ]).runs[0];
    const expNewFp = buildModel([
      decodeEvalRun(
        { ...mkRun('new', '2026-11-28T02:45:00Z', 'gemini-2.5-flash-001', 'gemini-flash-latest'), labels: { fingerprint: 'fp-new-configured' } },
        [okCase('c_both_pass', 1.0)],
      )!,
    ]).runs[0];
    const diffLegacy = configDiffOf([expLegacy, expNewFp]);
    expect(diffLegacy.changed).not.toContain('model');
    expect(diffLegacy.changed).not.toContain('configured_model');
    expect(diffLegacy.changed).not.toContain('fingerprint');

    // When both runs record configured_model (like with like) and only their explicit fingerprints differ,
    // configDiffOf flags opaqueDefinitionChanged instead of pushing a raw fingerprint row.
    const expNewFp2 = buildModel([
      decodeEvalRun(
        { ...mkRun('new2', '2026-11-28T02:50:00Z', 'gemini-2.5-flash-001', 'gemini-flash-latest'), labels: { fingerprint: 'fp-new-other' } },
        [okCase('c_both_pass', 1.0)],
      )!,
    ]).runs[0];
    const opaqueDiff = configDiffOf([expNewFp, expNewFp2]);
    expect(opaqueDiff.changed).toEqual([]);
    expect(opaqueDiff.opaqueDefinitionChanged).toBe(true);

    // Two distinct known observed models still show as changed.
    const expC = buildModel([
      decodeEvalRun(mkRun('c', '2026-11-28T03:00:00Z', 'gemini-3.8-flash', 'gemini-3.8-flash'), [okCase('c_both_pass', 1.0)])!,
    ]).runs[0];
    expect(configDiffOf([expA, expC]).changed).toContain('model');

    // Arbitrary runner/framework config fields diff automatically without UI allowlists.
    const withCustomConfig = (id: string, maxTurns: number, temp: number) =>
      buildModel([
        decodeEvalRun(
          {
            ...mkRun(id, '2026-11-28T03:00:00Z', 'gemini-2.5-flash-001', 'gemini-flash-latest'),
            agent: {
              name: AGENT,
              framework: 'langgraph',
              model: 'gemini-2.5-flash-001',
              config: { max_turns: maxTurns, generation_config: { temperature: temp } },
            },
          },
          [okCase('c_both_pass', 1.0)],
        )!,
      ]).runs[0];
    const customDiff = configDiffOf([withCustomConfig('cust-a', 4, 0.2), withCustomConfig('cust-b', 8, 0.7)]);
    expect(customDiff.changed).toContain('max_turns');
    expect(customDiff.changed).toContain('generation_config.temperature');
  });

  it('uses shared-case means with "on N shared cases" and names errored cases in Compare Summary narrative on partial crashes', () => {
    const mkRun = (id: string, created: string, tokMean: number, errored: number) => ({
      run_id: id,
      state: 'COMPLETED',
      engine: 'agents-cli',
      created_at: created,
      agent: { name: AGENT, framework: 'google-adk', model: 'gemini-2.5-flash-lite' },
      dataset: { id: 'ds', name: 'ds' },
      metrics: [
        { name: 'quality', producer: 'EVALUATOR_MODEL', direction: 'higher', mean: 1.0 },
        { name: 'token_usage', producer: 'DETERMINISTIC_RULE', direction: 'lower', unit: 'tokens', mean: tokMean },
      ],
      counts: { total: 12, passed: 12 - errored, failed: 0, errored, agent_errors: errored, infra_excluded: 0 },
      labels: { fingerprint: id },
    });
    const okCase = (id: string, tokens: number) => ({
      case_id: id,
      sample_index: 0,
      outcome: 'pass',
      status: 'OK',
      trajectory_id: `ok:${id}`,
      annotations: [
        { key: 'metric/quality', producer: 'EVALUATOR_MODEL', verdict: 'POSITIVE', score: 1.0 },
        { key: 'metric/token_usage', producer: 'DETERMINISTIC_RULE', verdict: 'INFORMATIONAL', score: tokens },
      ],
    });
    const errCase = (id: string) => ({
      case_id: id,
      sample_index: 0,
      outcome: 'error',
      status: 'AGENT_ERROR',
      trajectory_id: `err:${id}`,
      error: 'Boom',
      annotations: [],
    });
    // Baseline: c0..c5 = 1000 tokens, c6..c11 = 3000 tokens (full mean = 2000; shared c0..c5 mean = 1000).
    // Candidate: c0..c5 = 900 tokens, c6..c11 = AGENT_ERROR (shared mean = 900; paired delta = -100).
    const baseCases = Array.from({ length: 12 }, (_, i) => okCase(`c${i}`, i < 6 ? 1000 : 3000));
    const candCases = Array.from({ length: 12 }, (_, i) => (i < 6 ? okCase(`c${i}`, 900) : errCase(`c${i}`)));
    const m = buildModel([
      decodeEvalRun(mkRun('base12', '2026-11-28T01:00:00Z', 2000, 0), baseCases)!,
      decodeEvalRun(mkRun('half6', '2026-11-28T02:00:00Z', 900, 6), candCases)!,
    ]);
    const expA = m.runs.find((e) => e.runId === 'base12')!;
    const expB = m.runs.find((e) => e.runId === 'half6')!;

    // compareRuns returns shared-case means so cand - base === delta (900 - 1000 === -100).
    const rc = compareRuns(m, expA, expB, ['quality', 'token_usage']);
    const tok = rc.metrics.find((x) => x.metric === 'token_usage')!;
    expect(tok.base).toBeCloseTo(1000, 6);
    expect(tok.cand).toBeCloseTo(900, 6);
    expect(tok.delta).toBeCloseTo(-100, 6);
    expect(tok.cand! - tok.base!).toBeCloseTo(tok.delta!, 6);

    // Narrative includes "6 errored in B" alongside "0 worse · 0 better".
    const verdict = compareVerdict({
      model: m,
      group: m.datasets[0],
      exps: [expA, expB],
      headline: 'quality',
    } as unknown as ResultsContext);
    expect(verdict).toContain('Cases on quality: 0 worse, 0 better, 6 errored in B.');

    // Render full Compare page: Summary readout uses shared-case means (1,000 → 900 −100) + "on 6 shared cases".
    testHubClient = createFakeHubClient({
        transport: 'http',
        listEvalRuns: vi.fn(async () => ({
          schema: 'eval-runs-list/v1' as const,
          agent: AGENT,
          runs: [mkRun('base12', '2026-11-28T01:00:00Z', 2000, 0), mkRun('half6', '2026-11-28T02:00:00Z', 900, 6)] as never,
          notes: [],
        })),
        getEvalRun: vi.fn(async (_agent, id) => ({
          schema: 'eval-runs-show/v1' as const,
          agent: AGENT,
          run: (id === 'base12' ? mkRun('base12', '2026-11-28T01:00:00Z', 2000, 0) : mkRun('half6', '2026-11-28T02:00:00Z', 900, 6)) as never,
          cases: (id === 'base12' ? baseCases : candCases) as never,
          notes: [],
        })),
      });
    render(
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[agentUrl('/eval-runs', `app=${AGENT}&exp=${expA.runId},${expB.runId}&base=${expA.runId}`)]}>
          <EvalRunsView />
        </MemoryRouter>
      </PlatformQueryProvider>,
    );
    return waitFor(() => {
      const tokSum = byId('adk-eval-exp-results-sum-crit-token_usage')?.textContent ?? '';
      expect(tokSum).toContain('1,000 → 900');
      expect(tokSum).toContain('−10%');
      expect(tokSum).toContain('on 6 shared cases');
      expect(tokSum).not.toContain('2,000 → 900');
      expect(byId('adk-eval-exp-results-verdict')?.textContent).toContain('6 errored in B');
    });
  });

  it('groups 3-run errors consistently between A and B without pulling C-only errors into Errored in B or mislabeling Errored in every run', () => {
    const mkRun = (id: string, started: string) => ({
      run_id: id,
      kind: 'inference_and_grade',
      state: 'COMPLETED',
      engine: 'agents-cli',
      display_name: id,
      created_at: started,
      finished_at: started,
      agent: { name: AGENT, framework: 'google-adk', model: 'gemini-2.5-flash-lite' },
      dataset: { id: 'tri', name: 'tri', version: 'sha256:v1' },
      metrics: [{ name: 'quality', producer: 'EVALUATOR_MODEL', direction: 'higher', mean: 0.5 }],
      counts: { total: 4, passed: 2, failed: 0, errored: 2, infra_excluded: 0 },
      labels: { fingerprint: `fp-${id}` },
    });
    const okC = (id: string) => ({
      case_id: id,
      sample_index: 0,
      outcome: 'pass',
      status: 'OK',
      trajectory_id: `ok:${id}`,
      annotations: [{ key: 'metric/quality', producer: 'EVALUATOR_MODEL', verdict: 'POSITIVE', score: 1 }],
    });
    const errC = (id: string) => ({
      case_id: id,
      sample_index: 0,
      outcome: 'error',
      status: 'AGENT_ERROR',
      trajectory_id: `err:${id}`,
      error: 'Boom',
      annotations: [],
    });
    // c_only_c: ok in A and B, errored only in C -> must NOT land in Errored in B.
    // c_ab_not_c: errored in A and B, ok in C -> must land in "Errored in A and B" (NOT "Errored in every run").
    // c_all_three: errored in A, B, and C.
    const m = buildModel([
      decodeEvalRun(mkRun('rA', '2026-11-28T01:00:00Z'), [okC('c_only_c'), errC('c_ab_not_c'), errC('c_all_three')])!,
      decodeEvalRun(mkRun('rB', '2026-11-28T02:00:00Z'), [okC('c_only_c'), errC('c_ab_not_c'), errC('c_all_three')])!,
      decodeEvalRun(mkRun('rC', '2026-11-28T03:00:00Z'), [errC('c_only_c'), okC('c_ab_not_c'), errC('c_all_three')])!,
    ]);
    const [eA, eB, eC] = ['rA', 'rB', 'rC'].map((id) => m.runs.find((e) => e.runId === id)!);
    const groups = compareCaseGroups({
      model: m,
      group: m.datasets[0],
      exps: [eA, eB, eC],
      headline: 'quality',
    } as unknown as ResultsContext);
    expect(groups.find((g) => g.key === 'errored-in-b')).toBeUndefined();
    const bothGroup = groups.find((g) => g.key === 'errored-both')!;
    expect(bothGroup.cases).toEqual(['c_ab_not_c', 'c_all_three']);
    expect(bothGroup.label).toBe('Errored in A and B');

    // When every case in errored-both actually errored in A, B, and C, the label reads "Errored in every run".
    const mAll = buildModel([
      decodeEvalRun(mkRun('rA2', '2026-11-28T01:00:00Z'), [errC('c_all_three')])!,
      decodeEvalRun(mkRun('rB2', '2026-11-28T02:00:00Z'), [errC('c_all_three')])!,
      decodeEvalRun(mkRun('rC2', '2026-11-28T03:00:00Z'), [errC('c_all_three')])!,
    ]);
    const [eA2, eB2, eC2] = ['rA2', 'rB2', 'rC2'].map((id) => mAll.runs.find((e) => e.runId === id)!);
    const groupsAll = compareCaseGroups({
      model: mAll,
      group: mAll.datasets[0],
      exps: [eA2, eB2, eC2],
      headline: 'quality',
    } as unknown as ResultsContext);
    expect(groupsAll.find((g) => g.key === 'errored-both')?.label).toBe('Errored in every run');
  });

  it('shows crash spend totals on all-crash runs in Compare panes and explains unshared-case errors instead of saying no shared cases', async () => {
    const baseRun = {
      run_id: 'u-clean',
      kind: 'inference_and_grade',
      state: 'COMPLETED',
      verdict: 'PASS',
      engine: 'agents-cli',
      display_name: 'Clean run',
      created_at: '2026-11-28T01:00:00Z',
      finished_at: '2026-11-28T01:01:00Z',
      agent: { name: AGENT, framework: 'google-adk', model: 'gemini-2.5-flash-lite' },
      dataset: { id: 'unshared_ds', name: 'unshared_ds', version: 'sha256:v1' },
      metrics: [{ name: 'quality', producer: 'EVALUATOR_MODEL', direction: 'higher', mean: 1 }],
      counts: { total: 1, passed: 1, failed: 0, errored: 0, agent_errors: 0, infra_excluded: 0 },
      usage: { input_tokens: 500, output_tokens: 100, cost_usd: 0.05, duration_seconds: 10 },
      labels: { fingerprint: 'fp-uc' },
    };
    const candRun = {
      ...baseRun,
      run_id: 'u-err',
      display_name: 'Unshared error run',
      created_at: '2026-11-28T02:00:00Z',
      finished_at: '2026-11-28T02:01:00Z',
      verdict: 'FAIL',
      counts: { total: 2, passed: 1, failed: 0, errored: 1, agent_errors: 1, infra_excluded: 0 },
      usage: { input_tokens: 900, output_tokens: 200, cost_usd: 0.12, duration_seconds: 25 },
      error_rate: 0.5,
      labels: { fingerprint: 'fp-ue' },
    };
    const allCrashRun = {
      ...baseRun,
      run_id: 'u-all-crash',
      display_name: 'All crash run',
      state: 'FAILED',
      verdict: 'FAIL',
      created_at: '2026-11-28T03:00:00Z',
      finished_at: '2026-11-28T03:01:00Z',
      metrics: [{ name: 'quality', producer: 'EVALUATOR_MODEL', direction: 'higher', mean: null }],
      counts: { total: 2, passed: 0, failed: 0, errored: 2, agent_errors: 2, infra_excluded: 0 },
      usage: { input_tokens: 600, output_tokens: 100, cost_usd: 0.042, duration_seconds: 18 },
      error_rate: 1,
      labels: { fingerprint: 'fp-ac' },
    };
    const okShared = {
      case_id: 'shared_1',
      sample_index: 0,
      outcome: 'pass',
      status: 'OK',
      trajectory_id: 'ok:shared_1',
      duration_seconds: 10,
      usage: { input_tokens: 500, output_tokens: 100, cost_usd: 0.05 },
      annotations: [{ key: 'metric/quality', producer: 'EVALUATOR_MODEL', verdict: 'POSITIVE', score: 1 }],
    };
    const errUnshared = {
      case_id: 'only_cand_err',
      sample_index: 0,
      outcome: 'error',
      status: 'AGENT_ERROR',
      trajectory_id: 'err:only_cand_err',
      error: 'Timeout',
      duration_seconds: 15,
      usage: { input_tokens: 400, output_tokens: 100, cost_usd: 0.07 },
      annotations: [],
    };
    const allCrashCases = [
      { ...errUnshared, case_id: 'shared_1', trajectory_id: 'err:ac1', duration_seconds: 9, usage: { input_tokens: 300, output_tokens: 50, cost_usd: 0.021 } },
      { ...errUnshared, case_id: 'shared_2', trajectory_id: 'err:ac2', duration_seconds: 9, usage: { input_tokens: 300, output_tokens: 50, cost_usd: 0.021 } },
    ];

    // 1. Crashes only in unshared cases: Agent errors row says "errors only in unshared cases", not "no shared cases".
    testHubClient = createFakeHubClient({
        transport: 'http',
        listEvalRuns: vi.fn(async () => ({
          schema: 'eval-runs-list/v1' as const,
          agent: AGENT,
          runs: [baseRun, candRun, allCrashRun] as never,
          notes: [],
        })),
        getEvalRun: vi.fn(async (_agent, id) => ({
          schema: 'eval-runs-show/v1' as const,
          agent: AGENT,
          run: (id === 'u-clean' ? baseRun : id === 'u-err' ? candRun : allCrashRun) as never,
          cases: (id === 'u-clean' ? [okShared] : id === 'u-err' ? [okShared, errUnshared] : allCrashCases) as never,
          notes: [],
        })),
      });
    const idClean = 'u-clean';
    const idErr = 'u-err';
    const idCrash = 'u-all-crash';
    render(
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[agentUrl('/eval-runs', `app=${AGENT}&exp=${idClean},${idErr}&base=${idClean}`)]}>
          <EvalRunsView />
        </MemoryRouter>
      </PlatformQueryProvider>,
    );
    await waitFor(() => expect(byId('adk-eval-exp-results-verdict-agent_error_rate')).toBeTruthy());
    const errRow = byId('adk-eval-exp-results-verdict-agent_error_rate')!.textContent ?? '';
    expect(errRow).toContain('errors only in unshared cases');
    expect(errRow).not.toContain('no shared cases');

    // 2. All-crash run in Compare panes still displays real crash spend totals even when avg is null (–).
    cleanup();
    render(
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[agentUrl('/eval-runs', `app=${AGENT}&exp=${idClean},${idCrash}&base=${idClean}`)]}>
          <EvalRunsView />
        </MemoryRouter>
      </PlatformQueryProvider>,
    );
    await waitFor(() => expect(byId('adk-eval-exp-results-B-cost')?.textContent).toContain('$0.042 total'));
    expect(byId('adk-eval-exp-results-B-time')?.textContent).toContain('18 s total');
  });

  it('shows wire eval_verdict in Compare Summary when present and shows no hub verdict when absent (D13 / #2120)', async () => {
    const mkRun = (id: string, evalVerdict?: Record<string, unknown> | null) => ({
      run_id: id,
      kind: 'inference_and_grade',
      state: 'COMPLETED',
      verdict: evalVerdict ? (evalVerdict.verdict === 'passing' ? 'PASS' : 'FAIL') : undefined,
      ...(evalVerdict !== undefined ? { eval_verdict: evalVerdict } : {}),
      engine: 'agents-cli',
      trajectory_format: 'atif',
      display_name: id,
      created_at: '2026-11-28T01:00:00Z',
      finished_at: '2026-11-28T01:01:00Z',
      agent: { name: AGENT, framework: 'google-adk', model: 'gemini-2.5-flash' },
      code: { commit: 'abc1234', branch: 'main', dirty: false },
      dataset: { id: 'holdout', name: 'holdout', version: 'sha256:same' },
      metrics: [{ name: 'quality', producer: 'EVALUATOR_MODEL', mean: id.endsWith('-b') ? 0.4 : 1.0 }],
      counts: { total: 2, passed: id.endsWith('-b') ? 0 : 2, failed: id.endsWith('-b') ? 2 : 0, errored: 0, infra_excluded: 0 },
      usage: { input_tokens: 100, output_tokens: 50, cost_usd: 0.01 },
      labels: { fingerprint: id },
    });
    const mkCases = (runId: string, score: number) => [
      {
        case_id: 'c1',
        sample_index: 0,
        outcome: score >= 0.5 ? 'pass' : 'fail',
        status: 'OK',
        trajectory_id: `eval:${runId}:c1:0`,
        annotations: [{ key: 'metric/quality', producer: 'EVALUATOR_MODEL', verdict: score >= 0.5 ? 'POSITIVE' : 'NEGATIVE', score }],
      },
      {
        case_id: 'c2',
        sample_index: 0,
        outcome: score >= 0.5 ? 'pass' : 'fail',
        status: 'OK',
        trajectory_id: `eval:${runId}:c2:0`,
        annotations: [{ key: 'metric/quality', producer: 'EVALUATOR_MODEL', verdict: score >= 0.5 ? 'POSITIVE' : 'NEGATIVE', score }],
      },
    ];

    // 1. Challenger carries wire eval_verdict regressed -> Compare shows hub verdict "Regressed" with baseline display label in tooltip,
    // keeps "Computed in ACC" for ACC's own permutation sentence, and prefers list's eval_verdict over show's.
    const regA = { ...mkRun('reg-a', { verdict: 'passing', baseline_run_id: null, dataset_changed: false, all_crashed: false }), display_name: 'Baseline v1' };
    const regB = mkRun('reg-b', { verdict: 'regressed', baseline_run_id: 'reg-a', dataset_changed: false, all_crashed: false });
    testHubClient = createFakeHubClient({
        transport: 'http',
        listEvalRuns: async () => ({ schema: 'eval-runs-list/v1', agent: AGENT, runs: [regA, regB], notes: [] }) as unknown as EvalRunListDoc,
        // Even if `eval-runs-show/v1` returns a less-informed single-run verdict, Compare prefers the list's cross-run verdict.
        getEvalRun: async (_agent: string, id: string) =>
          ({
            schema: 'eval-runs-show/v1',
            run: id === 'reg-a' ? { ...regA, eval_verdict: null } : mkRun(id, { verdict: 'below_gate', baseline_run_id: null, dataset_changed: false, all_crashed: false }),
            cases: mkCases(id, id === 'reg-b' ? 0.4 : 1.0),
            notes: [],
          }) as unknown as EvalRunDoc,
      } as Partial<HubClient>);
    const v1 = render(
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[agentUrl('/eval-runs', `app=${AGENT}&exp=reg-a,reg-b&base=reg-a`)]}>
          <EvalRunsView />
        </MemoryRouter>
      </PlatformQueryProvider>,
    );
    await waitFor(() => expect(byId('adk-eval-exp-results-hub-verdict')).toBeTruthy());
    const regChip = byId('adk-eval-exp-results-hub-verdict')?.querySelector('[data-hub-verdict]');
    expect(regChip?.getAttribute('role')).toBe('status');
    expect(regChip?.textContent).toContain('Regressed');
    expect(regChip?.getAttribute('data-hub-verdict')).toBe('regressed');
    expect(regChip?.getAttribute('data-hub-baseline')).toBe('reg-a');
    expect(regChip?.getAttribute('aria-label')).toContain('Baseline v1');
    expect(byId('adk-eval-exp-results-computed')?.getAttribute('aria-label')).toBe('Computed in Agent Command Center');
    v1.unmount();

    // 2. Runs without eval_verdict (older CLI / score-only) -> NO hub verdict rendered, score delta stats and "Computed in ACC" still shown.
    const plainA = mkRun('plain-a');
    const plainB = mkRun('plain-b');
    testHubClient = createFakeHubClient({
        transport: 'http',
        listEvalRuns: async () => ({ schema: 'eval-runs-list/v1', agent: AGENT, runs: [plainA, plainB], notes: [] }) as unknown as EvalRunListDoc,
        getEvalRun: async (_agent: string, id: string) =>
          ({
            schema: 'eval-runs-show/v1',
            run: id === 'plain-a' ? plainA : plainB,
            cases: mkCases(id, id === 'plain-b' ? 0.4 : 1.0),
            notes: [],
          }) as unknown as EvalRunDoc,
      } as Partial<HubClient>);
    render(
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[agentUrl('/eval-runs', `app=${AGENT}&exp=plain-a,plain-b&base=plain-a`)]}>
          <EvalRunsView />
        </MemoryRouter>
      </PlatformQueryProvider>,
    );
    await waitFor(() => expect(byId('adk-eval-exp-results-verdict')).toBeTruthy());
    expect(byId('adk-eval-exp-results-hub-verdict')).toBeNull();
    expect(byId('adk-eval-exp-results-computed')?.getAttribute('aria-label')).toBe('Computed in Agent Command Center');
  });

  it('shows human-readable instructions, tool/capability set diffs, modified files, and commit compare link in What changed', async () => {
    const longBase = `You are a helpful support agent. ${'Always verify order numbers carefully before proceeding. '.repeat(7)}`;
    const longCand = `You are a helpful support agent. ${'Always verify order numbers carefully before proceeding. '.repeat(7)}Cite policy IDs.`;
    const runA = {
      run_id: 'r-human-a',
      kind: 'inference_and_grade',
      state: 'COMPLETED',
      engine: 'agents-cli',
      trajectory_format: 'atif',
      display_name: 'support (a)',
      created_at: '2026-12-09T10:00:00Z',
      finished_at: '2026-12-09T10:01:00Z',
      agent: {
        name: AGENT,
        framework: 'google-adk',
        model: 'gemini-2.5-flash',
        definition_version: 'def:16b61bb7',
        config: {
          instructions: longBase,
          tools: ['lookup', 'search'],
          capabilities: ['Models'],
        },
      },
      code: {
        repository: 'github.com/acme/bot',
        commit: '1111111abcdef',
        branch: 'main',
        dirty: false,
      },
      dataset: { id: 'ds', name: 'ds', version: 'sha256:same' },
      metrics: [{ name: 'quality', producer: 'EVALUATOR_MODEL', direction: 'higher', mean: 0.7, threshold: 0.8, pass_rate: 0.7 }],
      counts: { total: 1, passed: 0, failed: 1, errored: 0, infra_excluded: 0 },
      labels: { fingerprint: 'fp-a' },
    };
    const runB = {
      run_id: 'r-human-b',
      kind: 'inference_and_grade',
      state: 'COMPLETED',
      engine: 'agents-cli',
      trajectory_format: 'atif',
      display_name: 'support (b)',
      created_at: '2026-12-09T10:05:00Z',
      finished_at: '2026-12-09T10:06:00Z',
      agent: {
        name: AGENT,
        framework: 'google-adk',
        model: 'gemini-2.5-flash',
        definition_version: 'def:0717ff67',
        config: {
          instructions: longCand,
          tools: ['refund', 'search'],
          capabilities: ['Compaction', 'Models'],
        },
      },
      code: {
        repository: 'github.com/acme/bot',
        commit: '2222222fedcba',
        branch: 'main',
        dirty: true,
        changed_files: ['app/tools.py'],
      },
      dataset: { id: 'ds', name: 'ds', version: 'sha256:same' },
      metrics: [{ name: 'quality', producer: 'EVALUATOR_MODEL', direction: 'higher', mean: 1.0, threshold: 0.8, pass_rate: 1 }],
      counts: { total: 1, passed: 1, failed: 0, errored: 0, infra_excluded: 0 },
      labels: { fingerprint: 'fp-b' },
    };
    const mkCases = (runId: string, score: number) => [
      {
        case_id: 'c1',
        sample_index: 0,
        outcome: score >= 0.8 ? 'pass' : 'fail',
        status: 'OK',
        trajectory_id: `eval:${runId}:c1:0`,
        annotations: [{ key: 'metric/quality', producer: 'EVALUATOR_MODEL', verdict: score >= 0.8 ? 'POSITIVE' : 'NEGATIVE', score }],
      },
    ];
    testHubClient = createFakeHubClient({
        transport: 'http',
        listEvalRuns: async () => ({ schema: 'eval-runs-list/v1', agent: AGENT, runs: [runA, runB], notes: [] }) as unknown as EvalRunListDoc,
        getEvalRun: async (_agent: string, id: string) =>
          ({
            schema: 'eval-runs-show/v1',
            run: id === 'r-human-a' ? runA : runB,
            cases: mkCases(id, id === 'r-human-a' ? 0.7 : 1.0),
            notes: [],
          }) as unknown as EvalRunDoc,
      } as Partial<HubClient>);

    render(
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[agentUrl('/eval-runs', `app=${AGENT}&exp=r-human-a,r-human-b&base=r-human-a`)]}>
          <EvalRunsView />
        </MemoryRouter>
      </PlatformQueryProvider>,
    );

    await waitFor(() => expect(byId('adk-eval-exp-results-change-instructions')).toBeTruthy(), { timeout: 5000 });
    expect(byId('adk-eval-exp-results-change-definition_version')).toBeNull();
    // Human-readable labels instead of raw snake_case schema keys.
    expect(byId('adk-eval-exp-results-change-instructions')?.textContent).toContain('Instructions');
    expect(byId('adk-eval-exp-results-change-tools')?.textContent).toContain('Tools');
    expect(byId('adk-eval-exp-results-change-tools-B')?.textContent).toContain('+ refund');
    expect(byId('adk-eval-exp-results-change-tools-B')?.textContent).toContain('− lookup');
    expect(byId('adk-eval-exp-results-change-capabilities-B')?.textContent).toContain('+ Compaction');
    expect(byId('adk-eval-exp-results-change-changed_files')?.textContent).toContain('Modified files');
    expect(byId('adk-eval-exp-results-change-changed_files-B')?.textContent).toContain('+ app/tools.py');

    // Long instructions clamp with Show full diff toggle.
    const toggle = byId('adk-eval-exp-results-change-instructions-B-toggle')!;
    expect(toggle.textContent).toBe('Show full diff');
    expect(byId('adk-eval-exp-results-change-instructions-B')?.className).toContain('line-clamp-6');
    fireEvent.click(toggle);
    expect(toggle.textContent).toBe('Show less');
    expect(byId('adk-eval-exp-results-change-instructions-B')?.className).not.toContain('line-clamp-6');

    // Commit compare link renders safely on revision change.
    const compareLink = byId('adk-eval-exp-results-change-revision-compare-B') as HTMLAnchorElement;
    expect(compareLink).toBeTruthy();
    expect(compareLink.href).toBe('https://github.com/acme/bot/compare/1111111abcdef...2222222fedcba');

    // Definition hashes sit in Facts metadata, and structured diffs keep the full What changed card.
    expect(byId('adk-eval-exp-results-changes-title')).toBeTruthy();
    expect(byId('adk-eval-exp-results-changes-card')).toBeTruthy();
    expect(byId('adk-eval-exp-results-changes-note')).toBeNull();
    expect(byId('adk-eval-exp-results-A-fact-definition')?.textContent).toContain('def:16b61bb7');
    expect(byId('adk-eval-exp-results-B-fact-definition')?.textContent).toContain('def:0717ff67');
  });

  it('formats percent-unit deltas in DeltaChip using metricDelta with directional status arrows', () => {
    const { container } = render(
      <div>
        <DeltaChip id="pct-worse" change={0.5} significant lowerIsBetter unit="percent" />
        <DeltaChip id="pct-better" change={-0.052} significant lowerIsBetter unit="percent" />
        <DeltaChip id="pct-noise" change={0.08} significant={false} lowerIsBetter unit="percent" />
        <DeltaChip id="pct-zero" change={0.0001} significant lowerIsBetter unit="percent" />
        <DeltaChip id="pct-null" change={null} significant lowerIsBetter unit="percent" />
      </div>,
    );
    expect(byId('pct-worse')?.textContent).toContain('+50%');
    expect(byId('pct-worse')?.getAttribute('data-state')).toBe('up');
    expect(byId('pct-worse')?.querySelector('.text-ui-error')).toBeTruthy();

    expect(byId('pct-better')?.textContent).toContain('−5.2%');
    expect(byId('pct-better')?.getAttribute('data-state')).toBe('down');
    expect(byId('pct-better')?.querySelector('.text-ui-positive')).toBeTruthy();

    expect(byId('pct-noise')?.textContent).toContain('+8.0%');
    expect(byId('pct-noise')?.getAttribute('data-state')).toBe('noise');

    expect(byId('pct-zero')?.textContent).toContain('±0%');
    expect(byId('pct-zero')?.getAttribute('data-state')).toBe('noise');

    expect(container.textContent).toContain('–');
  });

  it('covers every multi-run compareVerdict branch including secondary regressions on headline winners, lower-is-better, ties, and disjoint cases', () => {
    type CaseSpec = { id: string; rm?: number; lat?: number; err?: boolean };
    const mk = (
      id: string,
      created: string,
      cases: CaseSpec[],
      opts?: { rmDir?: 'higher' | 'lower'; noMetrics?: boolean },
    ) => {
      const scoredRm = cases.filter((c) => typeof c.rm === 'number').map((c) => c.rm!);
      const scoredLat = cases.filter((c) => typeof c.lat === 'number').map((c) => c.lat!);
      const errs = cases.filter((c) => c.err).length;
      const runDoc = {
        run_id: id,
        kind: 'inference_and_grade',
        state: 'COMPLETED',
        engine: 'agents-cli',
        created_at: created,
        agent: { name: AGENT, harness: 'support_assistant', model: 'gemini-2.5-pro' },
        dataset: { id: 'ds', name: 'ds', version: 'sha256:v1' },
        metrics: opts?.noMetrics
          ? []
          : [
              ...(scoredRm.length
                ? [{ name: 'response_match', producer: 'EVALUATOR_MODEL', direction: opts?.rmDir ?? 'higher', mean: scoredRm.reduce((a, b) => a + b, 0) / scoredRm.length }]
                : []),
              ...(scoredLat.length
                ? [{ name: 'latency_s', producer: 'DETERMINISTIC_RULE', direction: 'lower', unit: 's', mean: scoredLat.reduce((a, b) => a + b, 0) / scoredLat.length }]
                : []),
            ],
        counts: { total: cases.length, passed: cases.length - errs, failed: 0, errored: errs, agent_errors: errs, infra_excluded: 0 },
        labels: { fingerprint: `fp-${id}` },
      };
      const rawCases = cases.map((c) => ({
        case_id: c.id,
        sample_index: 0,
        outcome: c.err ? 'error' : 'pass',
        status: c.err ? 'AGENT_ERROR' : 'OK',
        trajectory_id: `eval:${id}:${c.id}:0`,
        ...(c.err ? { error: 'Boom' } : {}),
        annotations: c.err
          ? []
          : [
              ...(typeof c.rm === 'number'
                ? [{ key: 'metric/response_match', producer: 'EVALUATOR_MODEL', verdict: 'POSITIVE', score: c.rm }]
                : []),
              ...(typeof c.lat === 'number'
                ? [{ key: 'metric/latency_s', producer: 'DETERMINISTIC_RULE', verdict: 'INFORMATIONAL', score: c.lat }]
                : []),
            ],
      }));
      return decodeEvalRun(runDoc, rawCases)!;
    };
    const eight = (rm: number, lat: number): CaseSpec[] =>
      Array.from({ length: 8 }, (_, i) => ({ id: `c${i}`, rm, lat }));
    const verdictFor = (runs: EvalRun[], headline = 'response_match') => {
      const m = buildModel(runs);
      const exps = runs.map((r) => m.byId.get(r.runId)!);
      return compareVerdict({ model: m, group: m.datasets[0]!, exps, headline } as unknown as ResultsContext);
    };

    // 1. Headline winner (B) ALSO regressed on secondary metric latency_s -> MUST still report secondary regression.
    expect(
      verdictFor([
        mk('a', '2026-12-10T10:00:00Z', eight(0.5, 1.0)),
        mk('b', '2026-12-10T10:01:00Z', eight(0.9, 3.0)),
        mk('c', '2026-12-10T10:02:00Z', eight(0.7, 1.0)),
      ]),
    ).toBe('B leads on response_match at 0.90 (+0.40 vs A); 2 runs beat A, 1 run regressed on another metric.');

    // 2. Lower-is-better headline (`latency_s`): lowest value wins.
    expect(
      verdictFor(
        [
          mk('a', '2026-12-10T10:00:00Z', eight(0.8, 2.5)),
          mk('b', '2026-12-10T10:01:00Z', eight(0.8, 1.2)),
          mk('c', '2026-12-10T10:02:00Z', eight(0.8, 3.4)),
        ],
        'latency_s',
      ),
    ).toBe('B leads on latency_s at 1.20 s (−1.30 s vs A); 1 run beat A, 1 run regressed.');

    // 3. Baseline A leads while challengers regressed on headline.
    expect(
      verdictFor([
        mk('a', '2026-12-10T10:00:00Z', eight(0.95, 1.0)),
        mk('b', '2026-12-10T10:01:00Z', eight(0.5, 1.0)),
        mk('c', '2026-12-10T10:02:00Z', eight(0.4, 1.0)),
      ]),
    ).toBe('A leads on response_match at 0.95; 2 runs regressed against A.');

    // 4. 2-way tie and 3-way tie with significant gains.
    expect(
      verdictFor([
        mk('a', '2026-12-10T10:00:00Z', eight(0.5, 1.0)),
        mk('b', '2026-12-10T10:01:00Z', eight(0.9, 1.0)),
        mk('c', '2026-12-10T10:02:00Z', eight(0.9, 1.0)),
      ]),
    ).toBe('B and C tie for best on response_match at 0.90; 2 runs beat A.');
    expect(
      verdictFor([
        mk('a', '2026-12-10T10:00:00Z', eight(0.5, 1.0)),
        mk('b', '2026-12-10T10:01:00Z', eight(0.9, 1.0)),
        mk('c', '2026-12-10T10:02:00Z', eight(0.9, 1.0)),
        mk('d', '2026-12-10T10:03:00Z', eight(0.9, 1.0)),
      ]),
    ).toBe('3 runs tie for best on response_match at 0.90; 3 runs beat A.');

    // 5. All runs share cases with identical scores -> "No clear change ... across N runs." (does not double-count A).
    expect(
      verdictFor([
        mk('a', '2026-12-10T10:00:00Z', eight(0.8, 1.0)),
        mk('b', '2026-12-10T10:01:00Z', eight(0.8, 1.0)),
        mk('c', '2026-12-10T10:02:00Z', eight(0.8, 1.0)),
      ]),
    ).toBe('No clear change on response_match across 3 runs.');

    // 6. Small within-noise difference on 1 shared case -> uses "no clear change vs A" (never "no significant change").
    expect(
      verdictFor([
        mk('a', '2026-12-10T10:00:00Z', [{ id: 'c0', rm: 0.8, lat: 1.0 }]),
        mk('b', '2026-12-10T10:01:00Z', [{ id: 'c0', rm: 0.85, lat: 1.0 }]),
        mk('c', '2026-12-10T10:02:00Z', [{ id: 'c0', rm: 0.8, lat: 1.0 }]),
      ]),
    ).toBe('B leads on response_match at 0.85 (+0.05 vs A); no clear change vs A.');

    // 7. Disjoint cases (no shared cases with A): never claims "no clear change".
    expect(
      verdictFor([
        mk('a', '2026-12-10T10:00:00Z', [{ id: 'only_a', rm: 0.5, lat: 1.0 }]),
        mk('b', '2026-12-10T10:01:00Z', [{ id: 'only_b', rm: 0.9, lat: 1.0 }]),
        mk('c', '2026-12-10T10:02:00Z', [{ id: 'only_c', rm: 0.7, lat: 1.0 }]),
      ]),
    ).toBe('B leads on response_match at 0.90; no shared cases with A.');
    expect(
      verdictFor([
        mk('a', '2026-12-10T10:00:00Z', [{ id: 'only_a', rm: 0.8, lat: 1.0 }]),
        mk('b', '2026-12-10T10:01:00Z', [{ id: 'only_b', rm: 0.8, lat: 1.0 }]),
        mk('c', '2026-12-10T10:02:00Z', [{ id: 'only_c', rm: 0.8, lat: 1.0 }]),
      ]),
    ).toBe('No shared scored cases with A on response_match.');

    // 8. No scores recorded on headline across any run.
    expect(
      verdictFor([
        mk('a', '2026-12-10T10:00:00Z', [{ id: 'c0', err: true }], { noMetrics: true }),
        mk('b', '2026-12-10T10:01:00Z', [{ id: 'c0', err: true }], { noMetrics: true }),
        mk('c', '2026-12-10T10:02:00Z', [{ id: 'c0', err: true }], { noMetrics: true }),
      ]),
    ).toBe('No scores recorded on response_match across 3 runs.');
  });

  it('disambiguates unnamed 5-run timestamped comparisons, wraps the legend inside Summary, and renders a semantic Metrics by run Table', async () => {
    const specs = [
      { id: 'run-20261126-125729-5d75', short: '…5d75', ts: '2026-12-10T10:00:00Z', rm: 0.55, help: 3.2, lat: 2.1, errCount: 0, cost: 0.012, tokIn: 1000, tokOut: 200 },
      { id: 'run-20261126-125729-6e86', short: '…6e86', ts: '2026-12-10T10:10:00Z', rm: 0.78, help: 4.1, lat: 2.09, errCount: 0, cost: 0.014, tokIn: 1100, tokOut: 240 },
      { id: 'run-20261126-125729-7f97', short: '…7f97', ts: '2026-12-10T10:20:00Z', rm: 0.84, help: 4.3, lat: 1.4, errCount: 0, cost: 0.011, tokIn: 950, tokOut: 190 },
      { id: 'run-20261126-125729-8a08', short: '…8a08', ts: '2026-12-10T10:30:00Z', rm: 0.77, help: null, lat: 2.4, errCount: 6, cost: 0.015, tokIn: 1200, tokOut: 250 },
      { id: 'run-20261126-125729-9b19', short: '…9b19', ts: '2026-12-10T10:40:00Z', rm: 0.92, help: 4.6, lat: 1.6, errCount: 0, cost: 0.013, tokIn: 1050, tokOut: 210 },
    ] as const;

    const mkRun = (s: (typeof specs)[number]) => ({
      run_id: s.id,
      kind: 'inference_and_grade',
      state: 'COMPLETED',
      engine: 'agents-cli',
      trajectory_format: 'atif',
      created_at: s.ts,
      finished_at: s.ts,
      agent: { name: AGENT, harness: 'support_assistant', model: 'gemini-2.5-pro', definition_version: `def:${s.id}` },
      dataset: { id: 'support_suite', name: 'Support Suite', version: 'sha256:samever' },
      metrics: [
        { name: 'response_match', producer: 'EVALUATOR_MODEL', direction: 'higher', mean: s.rm, threshold: 0.8, pass_rate: s.rm >= 0.8 ? 1 : 0 },
        ...(s.help !== null
          ? [{ name: 'helpfulness_rubric', producer: 'EVALUATOR_MODEL', direction: 'higher', scale: [1, 5], mean: s.help, threshold: 4.0, pass_rate: s.help >= 4 ? 1 : 0 }]
          : []),
        { name: 'latency_s', producer: 'DETERMINISTIC_RULE', direction: 'lower', unit: 's', mean: s.lat, threshold: null, pass_rate: null },
      ],
      counts: { total: 12, passed: 12 - s.errCount, failed: 0, errored: s.errCount, agent_errors: s.errCount, infra_excluded: 0 },
      usage: { input_tokens: s.tokIn * 12, output_tokens: s.tokOut * 12, cost_usd: s.cost * 12, duration_seconds: s.lat * 12 },
      labels: { fingerprint: `fp-${s.id}` },
    });

    const mkCases = (s: (typeof specs)[number]) =>
      Array.from({ length: 12 }, (_, idx) => {
        const isErr = idx < s.errCount;
        // Run B has slightly noisy latency around A's 2.10 so its delta is non-significant (within noise).
        const latScore = s.id === 'run-20261126-125729-6e86' ? (idx % 2 === 0 ? 1.9 : 2.28) : s.lat;
        return {
          case_id: `case_${idx + 1}`,
          sample_index: 0,
          outcome: isErr ? 'error' : 'pass',
          status: isErr ? 'AGENT_ERROR' : 'OK',
          trajectory_id: `eval:${s.id}:case_${idx + 1}:0`,
          duration_seconds: latScore,
          ...(isErr ? { error: 'Timeout' } : {}),
          usage: { input_tokens: s.tokIn, output_tokens: s.tokOut, cost_usd: s.cost },
          annotations: isErr
            ? []
            : [
                { key: 'metric/response_match', producer: 'EVALUATOR_MODEL', verdict: 'POSITIVE', score: s.rm },
                ...(s.help !== null
                  ? [{ key: 'metric/helpfulness_rubric', producer: 'EVALUATOR_MODEL', verdict: 'POSITIVE', score: s.help }]
                  : []),
                { key: 'metric/latency_s', producer: 'DETERMINISTIC_RULE', verdict: 'INFORMATIONAL', score: latScore },
              ],
        };
      });

    const rawRuns = specs.map(mkRun);
    testHubClient = createFakeHubClient({
      transport: 'http',
      listEvalRuns: async () => ({ schema: 'eval-runs-list/v1', agent: AGENT, runs: rawRuns, notes: [] }) as unknown as EvalRunListDoc,
      getEvalRun: async (_agent: string, id: string) => {
        const s = specs.find((x) => x.id === id)!;
        return { schema: 'eval-runs-show/v1', run: mkRun(s), cases: mkCases(s), notes: [] } as unknown as EvalRunDoc;
      },
    } as Partial<HubClient>);

    render(
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[agentUrl('/eval-runs', `app=${AGENT}&exp=${specs.map((s) => s.id).join(',')}&base=${specs[0].id}&headline=response_match`)]}>
          <EvalRunsView />
        </MemoryRouter>
      </PlatformQueryProvider>,
    );

    await waitFor(() => expect(byId('adk-eval-exp-results-matrix-table')).toBeTruthy(), { timeout: 5000 });

    // 1. Disambiguated run labels keep distinguishing tails (`…5d75`..`…9b19`) in chips and legend, with full label in kit Tooltip.
    expect(byId('adk-eval-exp-results-chip-base')?.textContent).toContain('…5d75');
    expect(byId('adk-eval-exp-results-chip-base')?.textContent).not.toContain('support_assistant');
    for (const s of specs.slice(1)) {
      const chip = byId(`adk-eval-exp-results-chip-${s.id}`)!;
      expect(chip.textContent).toContain(s.short);
      expect(chip.textContent).not.toContain('support_assistant');
    }
    const baseChipSpan = [...byId('adk-eval-exp-results-chip-base')!.querySelectorAll<HTMLElement>('span')].find(
      (el) => el.textContent === '…5d75',
    )!;
    expect(baseChipSpan.getAttribute('tabindex')).toBeNull();
    fireEvent.mouseEnter(baseChipSpan);
    await waitFor(() =>
      expect(document.querySelector('[role="tooltip"]')?.textContent).toBe(
        'support_assistant / gemini-2.5-pro (run-20261126-125729-5d75)',
      ),
    );
    fireEvent.mouseLeave(baseChipSpan);

    // 2. Legend sits inside the Summary card (wrapping freely, never clipped in section-header-end) with all 5 marks + pass bar.
    const summaryCard = byId('adk-eval-exp-results-summary-card')!;
    const legend = byId('adk-eval-exp-results-legend')!;
    expect(summaryCard.contains(legend)).toBe(true);
    expect(legend.className).toContain('flex-wrap');
    const summarySection = byId('adk-eval-exp-results-summary-title')!.closest('section')!;
    expect(summarySection.querySelector('[data-sdk-part="section-header-end"]')).toBeNull();
    const legendItems = [...legend.querySelectorAll('li')].filter((li) => li.querySelector('[data-viz-run-mark]'));
    expect(legendItems).toHaveLength(5);
    specs.forEach((s, i) => {
      expect(legendItems[i]!.textContent).toContain(s.short);
      expect(legendItems[i]!.querySelector('[data-viz-run-mark]')?.textContent).toBe('ABCDE'[i]);
      expect(legendItems[i]!.querySelector('[data-viz-run-mark]')?.getAttribute('data-viz-run-mark')).toBe(i === 0 ? 'reference' : 'run');
    });
    expect(legend.textContent).toContain('Pass bar');

    // 3. Concise single-sentence verdict surfaces secondary regression on D even though all 4 challengers beat A on response_match.
    const verdict = byId('adk-eval-exp-results-verdict')!.textContent!;
    expect(verdict).toBe('E leads on response_match at 0.92 (+0.37 vs A); 4 runs beat A, 1 run regressed on another metric.');

    // 4. Dumbbell rows use compact Best readouts while the owned semantic SDK Table holds every metric, pass bar, and run cell.
    expect(byId('adk-eval-exp-results-sum-crit-response_match')?.textContent).toContain('Best E 0.92');
    expect(byId('adk-eval-exp-results-sum-crit-helpfulness_rubric')?.textContent).toContain('Best E 4.6/5');
    expect(byId('adk-eval-exp-results-sum-crit-latency_s')?.textContent).toContain('Best C 1.40 s');

    const table = byId('adk-eval-exp-results-matrix-table')!;
    expect(table.tagName).toBe('TABLE');
    expect(table.getAttribute('aria-labelledby')).toBe('adk-eval-exp-results-matrix-title');
    const headers = [...table.querySelectorAll('thead th')];
    expect(headers).toHaveLength(6);
    expect(headers[0]!.textContent).toBe('Metric');
    expect(headers[1]!.textContent).toContain('…5d75');
    expect(headers[1]!.textContent).toContain('Baseline');

    // Pass bar text uses "Pass bar" matching legend terminology and compact custom [1, 5] formatting.
    const helpRow = byId('adk-eval-exp-results-matrix-row-helpfulness_rubric')!;
    expect(helpRow.textContent).toContain('Pass bar 4/5');
    // Unscored metric cell on D shows a clean dash (–).
    const nullHelpCell = helpRow.querySelector('[data-matrix-cell="helpfulness_rubric:D"]')!;
    expect(nullHelpCell.textContent?.trim()).toBe('–');

    // Best-in-row cell has accessible sr-only text alongside visual emphasis and significant DeltaChip.
    const bestRmCell = table.querySelector('[data-matrix-cell="response_match:E"]')!;
    expect(bestRmCell.getAttribute('data-best')).toBe('true');
    expect(bestRmCell.textContent).toContain('0.92');
    expect(bestRmCell.textContent).toContain('+0.37');
    expect(bestRmCell.querySelector('.sr-only')?.textContent).toBe('Best in row');
    expect(bestRmCell.querySelector('.text-ui-positive')).toBeTruthy();

    // Lower-is-better latency_s: B is within noise (muted chip, no arrow), C is best (+arrow), D regressed (error arrow).
    const noiseLatCell = table.querySelector('[data-matrix-cell="latency_s:B"]')!;
    expect(noiseLatCell.querySelector('[data-state="noise"]')).toBeTruthy();
    const bestLatCell = table.querySelector('[data-matrix-cell="latency_s:C"]')!;
    expect(bestLatCell.getAttribute('data-best')).toBe('true');
    expect(bestLatCell.textContent).toContain('1.40 s');
    expect(bestLatCell.textContent).toContain('−0.70 s');
    expect(bestLatCell.querySelector('.text-ui-positive')).toBeTruthy();
    const worseLatCell = table.querySelector('[data-matrix-cell="latency_s:D"]')!;
    expect(worseLatCell.textContent).toContain('2.40 s');
    expect(worseLatCell.textContent).toContain('+0.30 s');
    expect(worseLatCell.querySelector('.text-ui-error')).toBeTruthy();

    // Agent errors row renders percent-unit DeltaChip (+50% with error arrow on D).
    const errRow = byId('adk-eval-exp-results-matrix-row-agent_error_rate')!;
    const errDCell = errRow.querySelector('[data-matrix-cell="agent_error_rate:D"]')!;
    expect(errDCell.textContent).toContain('50%');
    expect(errDCell.textContent).toContain('+50%');
    expect(errDCell.querySelector('.text-ui-error')).toBeTruthy();

    // Aligned cost and tokens rows sit inside the same semantic Table.
    expect(byId('adk-eval-exp-results-verdict-figures')).toBeNull();
    expect(byId('adk-eval-exp-results-matrix-row-cost')?.textContent).toContain('$0.012');
    expect(byId('adk-eval-exp-results-matrix-row-cost')?.textContent).toContain('$0.013');
    expect(byId('adk-eval-exp-results-matrix-row-tokens')?.textContent).toContain('1,200');

    // 5. Opaque definition change omits the empty What changed section (Configuration panes still report it).
    expect(byId('adk-eval-exp-results-changes-note')).toBeNull();
    expect(byId('adk-eval-exp-results-changes-title')).toBeNull();
    expect(byId('adk-eval-exp-results-changes-card')).toBeNull();
    expect(byId('adk-eval-exp-results-A-config-def-opaque')).toBeTruthy();
  });
});
