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
 * A case is one page, in one column (`?exp=<run>&case=<case>[&trial=<id>][&step=<n>]`): the case header, then the
 * trial's trajectory (figures, chart, Timeline / Graph / Context, Story, tool calls) with no side panel, the step
 * opened inline under its row, the trajectory read through the one query key, Back to the run's cases, J and K and
 * the trial arrows stepping on the page, and the old `?case=`, `?trajectory=` and `?run=` links landing on it.
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { EvalRunsView } from '../../runs/EvalRunsView.tsx';
import { decodeEvalRun } from '../../../../platform/evals/evalRunModel.ts';
import { Criteria } from '../ExperimentCase.tsx';
import { CrumbBack } from '../../../../ui/shared/testing/crumbBack.tsx';
import { ACC_BREADCRUMB_BACK_ID } from '../../../../ui/shared/tabs/breadcrumbSubview.ts';
import type { EvalRunListDoc, EvalTrajectoryDoc, HubClient } from '../../../../hub/index.ts';
import { createFakeHubClient } from '../../../../hub/testing/createFakeHubClient.ts';
import { mockViewport, restoreViewport } from '../../../../ui/shared/testing/viewport.ts';
import { agentUrl } from '../../../../platform/core/__tests__/agentUrl.ts';

import { PlatformQueryProvider } from '../../../../platform/query/index.ts';

let testHubClient: HubClient | undefined;
vi.mock('../../../../platform/core/runtimeScope.ts', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  listApps: () => Promise.resolve(['hub_agent']),
}));

const RUN = {
  run_id: 'r1',
  kind: 'inference_and_grade',
  state: 'COMPLETED',
  engine: 'harbor',
  experiment: 'job-r1',
  display_name: 'candidate r1',
  created_at: '2026-09-03T07:11:45Z',
  source_path: '/artifacts/r1',
  agent: { name: 'hub_agent', framework: 'coding-agent', model: 'gemini-x' },
  dataset: { id: 'tb', name: 'tb' },
  metrics: [],
  counts: { total: 5, passed: 3, failed: 2, errored: 0, infra_excluded: 0 },
  usage: {},
  labels: { fingerprint: 'aaa', baseline: 'true' },
};
const OLD = { ...RUN, run_id: 'r0', experiment: 'job-r0', display_name: 'candidate r0', created_at: '2026-09-01T07:11:45Z', labels: { fingerprint: 'ccc' }, metrics: [{ name: 'reward', mean: 0.5 }] };

const caseDoc = (id: string, score: number, over: Record<string, unknown> = {}) => ({
  case_id: id,
  sample_index: 0,
  outcome: score ? 'pass' : 'fail',
  status: 'OK',
  trajectory_id: `harbor:j:${id}__aaa`,
  duration_seconds: 5,
  annotations: [{ key: 'metric/reward', producer: 'BENCHMARK_ORACLE', verdict: 'POSITIVE', score }],
  ...over,
});

// By baseline score, lowest first: zeta, mid, alpha.
const CASES = [
  caseDoc('alpha', 1),
  caseDoc('alpha', 1, { sample_index: 1, trajectory_id: 'harbor:j:alpha__bbb' }),
  caseDoc('mid', 0.6),
  caseDoc('zeta', 0.2),
  caseDoc('boom', 0, { status: 'AGENT_ERROR', error: 'AgentTimeoutError', annotations: [] }),
];

const ATIF = {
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
    { step_id: 3, source: 'agent', message: 'Build passes', timestamp: '2026-09-03T07:11:55Z' },
  ],
};

const trajectoryDoc = (trajectoryId: string) =>
  ({
    schema: 'eval-trajectory/v1',
    run_id: 'r1',
    trajectory_id: trajectoryId,
    format: 'atif',
    trajectory: ATIF,
    details: trajectoryId.includes('boom') ? { exception_message: 'Timed out after 900 s', langfuse_trace_id: 'lf-9' } : {},
    notes: [],
  }) as unknown as EvalTrajectoryDoc;

const hub = (over: Partial<HubClient> = {}) => {
  const getEvalTrajectory = vi.fn((_a: string, _r: string, trajectoryId: string) => Promise.resolve(trajectoryDoc(trajectoryId)));
  const getEvalRun = vi.fn((_a: string, runId: string) => Promise.resolve({ schema: 'eval-runs-show/v1', run: runId === 'r0' ? OLD : RUN, cases: CASES, notes: [] } as never));
  testHubClient = createFakeHubClient({
      transport: 'http',
      listEvalRuns: () => Promise.resolve({ schema: 'eval-runs-list/v1', agent: 'hub_agent', runs: [RUN, OLD], notes: [] } as unknown as EvalRunListDoc),
      getEvalRun,
      getEvalTrajectory,
      ...over,
    } as Partial<HubClient>);
  return { getEvalTrajectory, getEvalRun };
};

const seen: { nav: ReturnType<typeof useNavigate> | null; where: string; path: string } = { nav: null, where: '', path: '' };
const nav = (to: string | number, options?: { replace?: boolean }) => (seen.nav as (t: string | number, o?: { replace?: boolean }) => void)(to, options);
const Probe: React.FC = () => {
  const navigate = useNavigate();
  const { search, pathname } = useLocation();
  React.useEffect(() => {
    seen.nav = navigate;
    seen.where = search;
    seen.path = pathname;
  });
  return null;
};

const renderAt = (search: string, client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) =>
  render(
    <ThemeProvider>
      <PlatformQueryProvider client={testHubClient} queryClient={client}>
        <MemoryRouter initialEntries={['/elsewhere', agentUrl('/eval-runs', search)]} initialIndex={1}>
          <Probe />
          <EvalRunsView />
          <CrumbBack />
        </MemoryRouter>
      </PlatformQueryProvider>
    </ThemeProvider>,
  );

const EXP = 'r1';
const OLD_EXP = 'r0';
const FULL = 'harbor:j:alpha__aaa';
const base = `app=hub_agent&exp=${EXP}&base=${EXP}`;
const byId = (id: string) => document.getElementById(id);
const params = () => new URLSearchParams(seen.where);
const CASE = 'adk-eval-exp-case';
const TRACE = `${CASE}-view`;
const selected = () => document.querySelector<HTMLElement>('[role="row"][aria-selected="true"]');
// The view reads `window.innerWidth` for its layout (split from 1280 px, drill-in below 900 px).
const setWidth = (w: number) => {
  mockViewport(w);
  Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: w });
};
const detail = () => document.querySelector<HTMLElement>('[aria-label="Step details"]');
const toolRow = () => document.querySelector<HTMLElement>('[role="row"][data-kind="tool"]');

beforeEach(() => {
  hub();
});
afterEach(() => {
  cleanup();
  testHubClient = undefined;
  restoreViewport();
  Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1024 });
});

describe('The case page', () => {
  it('is one column with no side panel: the header, then the one trajectory view and Download', async () => {
    renderAt(`${base}&case=alpha`);
    await waitFor(() => expect(byId(TRACE)).toBeTruthy(), { timeout: 5000 });
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('alpha');
    // No panel anywhere: not the case drawer, not the Run panel of the trace page.
    expect(document.querySelector('[data-acc-settings-panel-slot]')).toBeNull();
    expect(byId('adk-eval-exp-peek')).toBeNull();
    expect(byId('adk-trace-run-panel')).toBeNull();
    // The header: slim FactList (Status + conditional multi-trial stepper), full-width Evaluation TileGroup, and TrajectoryView without duplicate heading.
    const header = byId(`${CASE}-header`)!;
    expect(byId(`${CASE}-facts`)?.getAttribute('data-fact-layout')).toBe('inline');
    expect(byId(`${CASE}-status`)?.textContent).toBe('Pass');
    expect(byId(`${CASE}-tcount`)?.textContent).toBe('1 of 2');
    expect(byId(`${CASE}-criteria`)?.textContent).toContain('reward');
    expect(header.textContent).not.toContain('Cost / trial');
    expect(header.textContent).not.toContain('Time / trial');
    expect(screen.getByRole('heading', { name: 'Evaluation' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Trajectory' })).toBeNull();
    expect(byId(`${CASE}-case-switcher`) ?? byId('adk-eval-exp-case-switcher')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Reviews & annotations' })).toBeTruthy();
    expect(byId(`${CASE}-labels-add`)).toBeTruthy();
    expect(byId(`${CASE}-labels-blind-switch`)).toBeNull();
    expect(screen.getByRole('treegrid', { name: 'Steps on a timeline' })).toBeTruthy();
    expect(byId(`${CASE}-download`)).toBeTruthy();
    // The mode switch sits inside the trajectory card header, not the page header; the figures use dense tiles.
    expect(byId(`${CASE}-view-switcher`)).toBeNull();
    expect(byId(`${TRACE}-mode`)).toBeTruthy();
    expect(byId(`${TRACE}-kpis`)?.textContent).toContain('Steps');
    expect(screen.getAllByRole('radio').map((r) => r.textContent)).toEqual(expect.arrayContaining(['Waterfall', 'Context']));
    // An eval case is not made into an eval case.
    expect(screen.queryByRole('button', { name: 'Make an eval case' })).toBeNull();
    expect(byId(`${CASE}-playground`)).toBeNull();
    // The page is read before the trajectory: header first in the document.
    expect(header.compareDocumentPosition(byId(TRACE)!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('offers Open in Playground when the trial kept its ADK events, and opens its session read only there', async () => {
    hub({ getEvalTrajectory: (_a: string, _r: string, id: string) => Promise.resolve({ ...trajectoryDoc(id), adk_events_available: true } as never) });
    renderAt(`${base}&case=alpha`);
    await waitFor(() => expect(byId(`${CASE}-playground`)).toBeTruthy(), { timeout: 5000 });
    fireEvent.click(byId(`${CASE}-playground`)!);
    await waitFor(() => expect(seen.path).toBe('/agents/hub_agent/playground'));
    expect(params().get('session')).toBe(`eval~${EXP}:${FULL}`);
  });

  it('opens a step in the view and keeps the step in the URL', async () => {
    renderAt(`${base}&case=alpha`);
    await waitFor(() => expect(toolRow()).toBeTruthy(), { timeout: 5000 });
    // No failing step in this trial: nothing is picked, and the URL stays clean.
    expect(params().get('step')).toBeNull();
    fireEvent.click(toolRow()!);
    await waitFor(() => expect(params().get('step')).toBe('2'));
    expect(selected()).toBe(toolRow());
    expect(detail()!.textContent).toContain('Bash');
    expect(document.querySelector('[data-acc-settings-panel-slot]')).toBeNull();
  });

  it('draws Waterfall and Context on the same selection, and keeps the picked step across them', async () => {
    renderAt(`${base}&case=alpha`);
    await waitFor(() => expect(toolRow()).toBeTruthy(), { timeout: 5000 });
    fireEvent.click(toolRow()!);
    await waitFor(() => expect(params().get('step')).toBe('2'));
    fireEvent.click(screen.getByRole('radio', { name: 'Context' }));
    expect(byId('adk-trace-run-context-call')?.getAttribute('data-step')).toBe('2');
    fireEvent.click(screen.getByRole('radio', { name: 'Waterfall' }));
    expect(screen.getByRole('treegrid', { name: 'Steps on a timeline' })).toBeTruthy();
    expect(params().get('step')).toBe('2');
  });

  it('keeps the mode in the URL: the header switch writes ?view=, the link opens on it, Waterfall leaves it out', async () => {
    renderAt(`${base}&case=alpha&view=context`);
    await waitFor(() => expect(byId('adk-trace-run-context-call')).toBeTruthy(), { timeout: 5000 });
    expect(screen.getByRole('radio', { name: 'Context' }).getAttribute('aria-checked')).toBe('true');
    fireEvent.click(screen.getByRole('radio', { name: 'Waterfall' }));
    await waitFor(() => expect(params().get('view')).toBeNull());
    expect(screen.getByRole('treegrid', { name: 'Steps on a timeline' })).toBeTruthy();
  });

  describe('opens on the first failing step', () => {
    const failing = {
      ...ATIF,
      steps: [
        ATIF.steps[0],
        { ...ATIF.steps[1], observation: { results: [{ source_call_id: 'c1', content: 'Error: boom' }] } },
        {
          step_id: 4,
          source: 'agent',
          message: 'Retrying',
          timestamp: '2026-09-03T07:11:58Z',
          tool_calls: [{ tool_call_id: 'c2', function_name: 'Bash', arguments: { command: 'make again' } }],
          observation: { results: [{ source_call_id: 'c2', content: 'Error: boom again' }] },
        },
      ],
    };
    const withTrajectory = (trajectory: unknown) => hub({ getEvalTrajectory: (_a: string, _r: string, id: string) => Promise.resolve({ ...trajectoryDoc(id), trajectory } as never) });

    it('selecting the first error, with its parents open, and leaves ?step= alone', async () => {
      withTrajectory(failing);
      setWidth(1440);
      renderAt(`${base}&case=alpha`);
      await waitFor(() => expect(selected()).toBeTruthy(), { timeout: 5000 });
      expect(selected()!.dataset.kind).toBe('tool');
      expect(selected()!.textContent).toContain('make');
      expect(selected()!.textContent).not.toContain('again');
      expect(detail()!.textContent).toContain('boom');
      expect(params().get('step')).toBeNull();
    });

    it('keeps a step the link names instead', async () => {
      withTrajectory(failing);
      setWidth(1440);
      renderAt(`${base}&case=alpha&step=4`);
      await waitFor(() => expect(selected()).toBeTruthy(), { timeout: 5000 });
      expect(selected()!.textContent).toContain('Retrying');
    });

    it('keeps the list in front on a phone: the failing step is picked, the detail waits for a tap', async () => {
      withTrajectory(failing);
      setWidth(412);
      renderAt(`${base}&case=alpha`);
      await waitFor(() => expect(selected()).toBeTruthy(), { timeout: 5000 });
      expect(screen.getByRole('treegrid', { name: 'Steps on a timeline' })).toBeTruthy();
      expect(detail()).toBeNull();
    });

    it('opens the detail on the failing step beside the list at 1440 px', async () => {
      withTrajectory(failing);
      setWidth(1440);
      renderAt(`${base}&case=alpha`);
      await waitFor(() => expect(detail()).toBeTruthy(), { timeout: 5000 });
    });
  });

  describe('criteria are uniform TileGroup tiles with HoverCard provenance and Explain disclosure', () => {
    it('show the name and score in full-width tiles, headline first, without ScoreBar or duplicate header costs', async () => {
      renderAt(`${base}&case=alpha`);
      await waitFor(() => expect(toolRow()).toBeTruthy(), { timeout: 5000 });
      const box = byId(`${CASE}-criteria`)!;
      expect(box.textContent).toContain('reward');
      expect(box.textContent).toContain('1.00');
      expect(box.querySelector('[data-viz="score-bar"]')).toBeNull();
      expect(byId(`${CASE}-header`)?.textContent).not.toContain('Trial Trial');
    });

    it('surfaces failing criteria first with miss line, opens first failing rationale via Explain, and puts passing bar in HoverCard', () => {
      render(
        <ThemeProvider>
          <Criteria
            id="c"
            headline="rouge_1"
            trial={{
              rewards: { rouge_1: 0.09, tool_trajectory: 1, judge: 0.4 },
              passes: { rouge_1: { passed: false, threshold: 0.8 }, tool_trajectory: { passed: true, threshold: 1 }, judge: { passed: false } },
              comments: { rouge_1: 'Missing key answer.', tool_trajectory: 'Transfer succeeded cleanly.' },
            } as never}
          />
        </ThemeProvider>,
      );
      const tileOf = (name: string) => byId(`c-criterion-${name}`)!;
      const failLine = (name: string) => tileOf(name).querySelector<HTMLElement>('[data-criterion-miss]');
      expect(failLine('rouge_1')?.textContent).toBe('Misses the pass bar of 0.80');
      expect(failLine('rouge_1')?.className).toContain('text-ui-error');
      expect(failLine('judge')?.textContent).toBe('Misses its pass bar');

      // Tiles stay uniform: passing bar and judge comments are kept off the card face.
      expect(tileOf('rouge_1').textContent).not.toContain('Missing key answer.');
      expect(tileOf('tool_trajectory').querySelector('[data-passed="true"]')).toBeTruthy();
      expect(tileOf('tool_trajectory').textContent).not.toContain('Meets pass bar of 1.00');
      expect(tileOf('tool_trajectory').textContent).not.toContain('Transfer succeeded cleanly.');

      // Hovering the passing tile's figure shows the pass bar provenance in HoverCard.
      fireEvent.pointerEnter(tileOf('tool_trajectory').querySelector('[data-passed="true"]')!.closest('button')!);
      expect(document.body.textContent).toContain('Meets pass bar of 1.00');

      // Failing rationale opens by default in the connected panel below, and Explain switches across metrics.
      expect(byId('c-explanation')?.textContent).toContain('Missing key answer.');
      fireEvent.click(byId('c-explain-tool_trajectory')!);
      expect(byId('c-explanation')?.textContent).toContain('Transfer succeeded cleanly.');
      fireEvent.click(byId('c-explain-tool_trajectory')!);
      expect(byId('c-explanation')).toBeNull();
    });

    it('say nothing about a pass bar for a metric the grader gave no verdict', () => {
      render(
        <ThemeProvider>
          <Criteria id="c" headline="reward" trial={{ rewards: { reward: 1, token_usage: 3240 } } as never} />
        </ThemeProvider>,
      );
      expect(document.querySelector('#c-criteria [data-passed]')).toBeNull();
    });

    it('moves passing pass-bar note to HoverCard and keeps failure line for misses on lower-is-better metrics', () => {
      render(
        <ThemeProvider>
          <Criteria
            id="c"
            headline="latency"
            trial={{ rewards: { latency: 40, tokens: 20 }, passes: { latency: { passed: false, threshold: 30 }, tokens: { passed: true, threshold: 30 } } } as never}
          />
        </ThemeProvider>,
      );
      expect(byId('c-criterion-latency')?.querySelector('[data-criterion-miss]')?.textContent).toBe('Misses the pass bar of 30.00');
      const tokensTile = byId('c-criterion-tokens')!;
      expect(tokensTile.querySelector('[data-passed="true"]')).toBeTruthy();
      expect(tokensTile.textContent).not.toContain('Meets pass bar of 30.00');
      fireEvent.pointerEnter(tokensTile.querySelector('[data-passed="true"]')!.closest('button')!);
      expect(document.body.textContent).toContain('Meets pass bar of 30.00');
    });

    it('omits the Trial fact when a case has only 1 trial', async () => {
      renderAt(`${base}&case=mid`);
      await waitFor(() => expect(byId(`${CASE}-facts`)).toBeTruthy(), { timeout: 5000 });
      expect(byId(`${CASE}-tprev`)).toBeNull();
      expect(byId(`${CASE}-tnext`)).toBeNull();
      expect(byId(`${CASE}-tcount`)).toBeNull();
      expect(byId(`${CASE}-trial-id`)).toBeNull();
    });

    const gatedHub = (run: Record<string, unknown>, annotations: unknown[]) => {
      const cases = [...CASES, caseDoc('gated', 0.09, { annotations })];
      hub({
        listEvalRuns: () => Promise.resolve({ schema: 'eval-runs-list/v1', agent: 'hub_agent', runs: [run], notes: [] } as unknown as EvalRunListDoc),
        getEvalRun: vi.fn(() => Promise.resolve({ schema: 'eval-runs-show/v1', run, cases, notes: [] } as never)),
      });
    };

    it('read the verdict and the bar from an agents-cli run’s scores, the last row for a metric winning', async () => {
      const LOCAL = { ...RUN, engine: 'agents-cli', experiment: null };
      gatedHub(LOCAL, [
        { key: 'metric/reward', producer: 'DETERMINISTIC_RULE', verdict: 'POSITIVE', score: 0.9, threshold: 0.8, passed: true },
        { key: 'metric/reward', producer: 'DETERMINISTIC_RULE', verdict: 'NEGATIVE', score: 0.09, threshold: 0.8, passed: false },
        { key: 'metric/token_usage', producer: 'DETERMINISTIC_RULE', verdict: 'INFORMATIONAL', score: 3240, threshold: null, passed: null },
      ]);
      renderAt(`app=hub_agent&exp=${encodeURIComponent('r1')}&case=gated`);
      expect(await screen.findByText('Misses the pass bar of 0.80', {}, { timeout: 5000 })).toBeTruthy();
      expect(document.querySelectorAll(`#${CASE}-criteria [data-passed]`)).toHaveLength(1);
    });

    it('say Trial failed on an unthresholded binary oracle trial and omit it for informational rows', async () => {
      gatedHub(RUN, [
        { key: 'metric/reward', producer: 'BENCHMARK_ORACLE', verdict: 'NEGATIVE', score: 0, threshold: 1.0, passed: false },
        { key: 'metric/graded', producer: 'BENCHMARK_ORACLE', verdict: 'INFORMATIONAL', score: 0.6, threshold: null, passed: null },
      ]);
      renderAt(`${base}&case=gated`);
      expect(await screen.findByText('Trial failed', {}, { timeout: 5000 })).toBeTruthy();
      expect(document.querySelectorAll(`#${CASE}-criteria [data-passed]`)).toHaveLength(1);
    });

    it('keeps passing rationales collapsed until Explain is clicked', () => {
      render(
        <ThemeProvider>
          <Criteria
            id="c"
            headline="correct"
            trial={{ rewards: { correct: 0.2, tidy: 1 }, comments: { correct: 'Missed the edge case.', tidy: 'Clean.' } } as never}
          />
        </ThemeProvider>,
      );
      expect(byId('c-explanation')).toBeNull();
      expect(byId('c-criterion-correct')?.textContent).not.toContain('Missed the edge case.');
      expect(byId('c-criterion-tidy')?.textContent).not.toContain('Clean.');
      fireEvent.click(byId('c-explain-correct')!);
      expect(byId('c-explanation')?.textContent).toContain('Missed the edge case.');
      expect(byId('c-criteria')?.querySelector('[data-viz="score-bar"]')).toBeNull();
    });

    it('formats metrics cleanly in Criteria tiles across bounded scores, duration, and token usage', () => {
      const exp = decodeEvalRun({
        run_id: 'r-metrics',
        state: 'COMPLETED',
        engine: 'agents-cli',
        agent: { name: 'a' },
        dataset: { id: 'ds', name: 'ds' },
        metrics: [
          { name: 'pirate_translation_quality', kind: 'llm_judge', direction: 'higher', scale: [0, 1] },
          { name: 'invocation_duration', kind: 'code', direction: 'lower', unit: 's' },
          { name: 'token_usage', kind: 'code', direction: 'lower', unit: 'tokens' },
        ],
      })!;
      render(
        <Criteria
          id="c"
          headline="pirate_translation_quality"
          exp={exp}
          trial={{
            rewards: {
              pirate_translation_quality: 0.5,
              tool_call_policy: 1,
              invocation_duration: 8.69,
              token_usage: 2790,
            },
          } as never}
        />,
      );
      expect(byId('c-criterion-pirate_translation_quality')?.textContent).toContain('0.50');
      expect(byId('c-criterion-tool_call_policy')?.textContent).toContain('1.00');
      expect(byId('c-criterion-invocation_duration')?.textContent).toContain('8.69 s');
      expect(byId('c-criterion-token_usage')?.textContent).toContain('2,790');
    });
  });

  it('keeps the open step and ?step= when the list is read again', async () => {
    // A refetch brings a changed list and cases, so the run and every row are new objects (a score moved).
    let reads = 0;
    const getEvalRun = vi.fn((_a: string, runId: string) => {
      reads += 1;
      const cases = CASES.map((c) => ({ ...c, annotations: c.annotations.map((a) => ({ ...a, score: Math.max(0, a.score - reads / 100) })) }));
      return Promise.resolve({ schema: 'eval-runs-show/v1', run: runId === 'r0' ? OLD : RUN, cases, notes: [] } as never);
    });
    const listEvalRuns = () => Promise.resolve({ schema: 'eval-runs-list/v1', agent: 'hub_agent', runs: [{ ...RUN, usage: { cost_usd: 1 + reads } }, OLD], notes: [] } as unknown as EvalRunListDoc);
    hub({ getEvalRun, listEvalRuns });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    renderAt(`${base}&case=alpha`, client);
    await waitFor(() => expect(toolRow()).toBeTruthy(), { timeout: 5000 });
    fireEvent.click(toolRow()!);
    await waitFor(() => expect(params().get('step')).toBe('2'));
    const before = byId(`${CASE}-header`)!.textContent;
    await act(async () => {
      await client.refetchQueries({ type: 'all' });
    });
    // The page shows the new read, and still the step.
    await waitFor(() => expect(byId(`${CASE}-header`)!.textContent).not.toBe(before));
    expect(selected()).toBeTruthy();
    expect(params().get('step')).toBe('2');
  });

  it('opens a link that names the trial and the step on that trial, step in view', async () => {
    renderAt(`${base}&case=alpha&trial=bbb&step=3`);
    await waitFor(() => expect(byId(`${CASE}-tcount`)?.textContent).toBe('2 of 2'));
    await waitFor(() => expect(selected()?.textContent).toContain('Build passes'), { timeout: 5000 });
  });

  it('shows the error and the Langfuse id of an errored trial, with its trajectory', async () => {
    renderAt(`${base}&case=boom`);
    expect(await screen.findByText('Timed out after 900 s', {}, { timeout: 5000 })).toBeTruthy();
    expect(screen.getByText('Langfuse trace lf-9')).toBeTruthy();
    await waitFor(() => expect(byId(TRACE)).toBeTruthy());
  });

  describe('an agents-cli trial whose trajectory read names no error', () => {
    // A local agents-cli run: no trajectory file for a crash, so the read has notes and no details.
    const LOCAL = { ...RUN, engine: 'agents-cli', experiment: null };
    const noFile = (_a: string, _r: string, trajectoryId: string) =>
      Promise.resolve({ schema: 'eval-trajectory/v1', run_id: 'r1', trajectory_id: trajectoryId, format: null, trajectory: null, details: {}, notes: [`r1: trajectory ${trajectoryId} has no file.`] } as unknown as EvalTrajectoryDoc);
    const localHub = (cases: unknown[], run: Record<string, unknown> = LOCAL) => {
      const { getEvalTrajectory } = hub({
        listEvalRuns: () => Promise.resolve({ schema: 'eval-runs-list/v1', agent: 'hub_agent', runs: [run], notes: [] } as unknown as EvalRunListDoc),
        getEvalRun: vi.fn(() => Promise.resolve({ schema: 'eval-runs-show/v1', run, cases, notes: [] } as never)),
      });
      getEvalTrajectory.mockImplementation(noFile);
    };
    const at = (run: Record<string, unknown>) => `app=hub_agent&exp=${encodeURIComponent(String(run.run_id))}`;

    it('shows the run’s error for a crash and replaces raw missing-file trajectory note with a clean empty state (P9)', async () => {
      localHub([...CASES.slice(0, 4), caseDoc('boom', 0, { status: 'AGENT_ERROR', error: '/run_sse failed on turn 0: Read timed out.', annotations: [] })]);
      renderAt(`${at(LOCAL)}&case=boom`);
      await waitFor(() => expect(byId(`${CASE}-error`)?.textContent).toBe('/run_sse failed on turn 0: Read timed out.'), { timeout: 5000 });
      await waitFor(() => expect(byId(`${CASE}-trajectory-empty`)?.textContent).toBe('No trajectory recorded: the agent errored before responding.'), { timeout: 5000 });
      expect(document.body.textContent).not.toContain('has no file.');
    });

    it('shows the judge’s error for a judge failure, and nothing for an infrastructure exclusion', async () => {
      localHub([...CASES.slice(0, 4), caseDoc('judged', 0, { status: 'JUDGE_ERROR', error: 'judge returned no verdict', annotations: [] }), caseDoc('skipped', 0, { status: 'INFRA_EXCLUDED', excluded_reason: 'Missing verifier reward', annotations: [] })]);
      renderAt(`${at(LOCAL)}&case=judged`);
      await waitFor(() => expect(byId(`${CASE}-error`)?.textContent).toBe('judge returned no verdict'), { timeout: 5000 });
      cleanup();
      renderAt(`${at(LOCAL)}&case=skipped`);
      await waitFor(() => expect(byId(`${CASE}-header`)).toBeTruthy(), { timeout: 5000 });
      expect(byId(`${CASE}-error`)).toBeNull();
    });

    it('shows no error when the run gave only the status', async () => {
      localHub([...CASES.slice(0, 4), caseDoc('boom', 0, { status: 'AGENT_ERROR', error: null, annotations: [] })]);
      renderAt(`${at(LOCAL)}&case=boom`);
      await waitFor(() => expect(byId(`${CASE}-header`)?.textContent).toContain('Agent error'), { timeout: 5000 });
      expect(byId(`${CASE}-error`)).toBeNull();
    });

    it('leaves a Harbor trial to its trajectory’s details: its exception is a type name', async () => {
      localHub([...CASES.slice(0, 4), caseDoc('boom', 0, { status: 'AGENT_ERROR', error: 'AgentTimeoutError', annotations: [] })], RUN);
      renderAt(`${base}&case=boom`);
      await waitFor(() => expect(byId(`${CASE}-header`)?.textContent).toContain('Agent error'), { timeout: 5000 });
      expect(byId(`${CASE}-error`)).toBeNull();
    });
  });

  it('keeps the trajectory’s own message over the run’s error', async () => {
    renderAt(`${base}&case=boom`);
    expect(await screen.findByText('Timed out after 900 s', {}, { timeout: 5000 })).toBeTruthy();
    expect(screen.queryByText('AgentTimeoutError')).toBeNull();
  });

  it('shows the loading line while the trajectory is read and the error line when it fails, header in place', async () => {
    const { getEvalTrajectory } = hub();
    getEvalTrajectory.mockImplementation(() => new Promise(() => {}));
    renderAt(`${base}&case=mid`);
    expect(await screen.findByText('Reading the trajectory.', {}, { timeout: 5000 })).toBeTruthy();
    expect(byId(`${CASE}-header`)).toBeTruthy();
    cleanup();
    getEvalTrajectory.mockImplementation(() => Promise.reject(new Error('hub down')));
    renderAt(`${base}&case=mid`);
    expect(await screen.findByText(/Couldn’t read the trajectory: hub down/, {}, { timeout: 5000 })).toBeTruthy();
    expect(byId(`${CASE}-header`)).toBeTruthy();
  });
});

describe('The trajectory read', () => {
  it('is asked of the hub once, through the query key the case already used', async () => {
    const { getEvalTrajectory } = hub();
    renderAt(`${base}&case=alpha`);
    await waitFor(() => expect(byId(TRACE)).toBeTruthy(), { timeout: 5000 });
    expect(getEvalTrajectory).toHaveBeenCalledTimes(1);
    expect(getEvalTrajectory).toHaveBeenCalledWith('hub_agent', 'r1', FULL, undefined, expect.anything());
  });

  it('is instant, and asks the hub nothing, when it is already in the cache', async () => {
    const { getEvalTrajectory } = hub();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryData(['eval-trajectory', 'hub_agent', 'r1', FULL], trajectoryDoc(FULL));
    renderAt(`${base}&case=alpha`, client);
    await waitFor(() => expect(byId(TRACE)).toBeTruthy(), { timeout: 5000 });
    expect(getEvalTrajectory).not.toHaveBeenCalled();
  });

  it('is read again only for a trial stepped to', async () => {
    const { getEvalTrajectory } = hub();
    renderAt(`${base}&case=alpha`);
    await waitFor(() => expect(byId(TRACE)).toBeTruthy(), { timeout: 5000 });
    fireEvent.click(byId(`${CASE}-tnext`)!);
    await waitFor(() => expect(getEvalTrajectory).toHaveBeenCalledTimes(2));
    expect(getEvalTrajectory.mock.calls[1][2]).toBe('harbor:j:alpha__bbb');
    fireEvent.click(byId(`${CASE}-tprev`)!);
    await waitFor(() => expect(byId(TRACE)).toBeTruthy());
    expect(getEvalTrajectory).toHaveBeenCalledTimes(2);
  });
});

describe('Stepping on the page', () => {
  it('walks the trials with the arrows, in the URL, without leaving the page', async () => {
    renderAt(`${base}&case=alpha`);
    await waitFor(() => expect(byId(TRACE)).toBeTruthy(), { timeout: 5000 });
    expect((byId(`${CASE}-tprev`) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(byId(`${CASE}-tnext`)!);
    expect(params().get('trial')).toBe('bbb');
    expect(byId(`${CASE}-tcount`)?.textContent).toBe('2 of 2');
    expect((byId(`${CASE}-tnext`) as HTMLButtonElement).disabled).toBe(true);
    await waitFor(() => expect(byId(TRACE)).toBeTruthy());
    expect(params().get('case')).toBe('alpha');
    expect(byId(`${CASE}-header`)).toBeTruthy();
  });

  it('walks the cases with J and K in the table’s order, dropping the trial and the step, with one history entry', async () => {
    renderAt('app=hub_agent&experiment=tb');
    fireEvent.click(await screen.findByText('candidate r1', {}, { timeout: 5000 }));
    await waitFor(() => expect(params().get('exp')).toBe(EXP));
    await screen.findByText('alpha', {}, { timeout: 5000 });
    fireEvent.click(byId('adk-eval-exp-results-row-zeta')!);
    expect(params().get('case')).toBe('zeta');
    await waitFor(() => expect(byId(TRACE)).toBeTruthy(), { timeout: 5000 });
    fireEvent.keyDown(window, { key: 'j' });
    expect(params().get('case')).toBe('mid');
    expect(params().get('trial')).toBeNull();
    expect(params().get('step')).toBeNull();
    await waitFor(() => expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('mid'));
    fireEvent.keyDown(window, { key: 'k' });
    expect(params().get('case')).toBe('zeta');
    // Back leaves the case page for the cases, one entry for the whole walk.
    act(() => nav(-1));
    expect(params().get('case')).toBeNull();
    expect(params().get('exp')).toBe(EXP);
    expect(byId('adk-eval-exp-results-row-zeta')).toBeTruthy();
  });

  it('has J and K as buttons in the header', async () => {
    renderAt(`${base}&case=mid`);
    await screen.findByRole('heading', { level: 1, name: 'mid' }, { timeout: 5000 });
    expect((byId(`${CASE}-prev`) as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(byId(`${CASE}-next`)!);
    expect(params().get('case')).not.toBe('mid');
    expect(params().get('case')).toBeTruthy();
  });

  it('keeps J and K for the page: a field keeps its own keys', async () => {
    renderAt(`${base}&case=zeta`);
    await screen.findByRole('heading', { level: 1, name: 'zeta' }, { timeout: 5000 });
    const input = document.createElement('input');
    document.body.append(input);
    fireEvent.keyDown(input, { key: 'j' });
    input.remove();
    expect(params().get('case')).toBe('zeta');
  });
});

describe('Back', () => {
  it('returns to the run’s cases the entry that opening the case added, so the next Back leaves the page', async () => {
    renderAt(`${base}`);
    await screen.findByText('alpha', {}, { timeout: 5000 });
    fireEvent.click(byId('adk-eval-exp-results-row-mid')!);
    expect(params().get('case')).toBe('mid');
    fireEvent.click(byId(ACC_BREADCRUMB_BACK_ID)!);
    await waitFor(() => expect(params().get('case')).toBeNull());
    expect(params().get('exp')).toBe(EXP);
    expect(byId('adk-eval-exp-results-row-mid')).toBeTruthy();
    act(() => nav(-1));
    await waitFor(() => expect(seen.path).toBe('/elsewhere'));
  });

  it('puts focus on the top bar’s Back when a case opens, and on the case’s row when Back returns', async () => {
    renderAt(base);
    await screen.findByText('alpha', {}, { timeout: 5000 });
    fireEvent.click(byId('adk-eval-exp-results-row-mid')!);
    await waitFor(() => expect(byId(`${CASE}-header`)).toBeTruthy());
    expect(document.activeElement).toBe(byId(ACC_BREADCRUMB_BACK_ID));
    fireEvent.click(byId(ACC_BREADCRUMB_BACK_ID)!);
    await waitFor(() => expect(byId('adk-eval-exp-results-row-mid')).toBeTruthy());
    expect(document.activeElement).toBe(byId('adk-eval-exp-results-row-mid'));
  });

  it('keeps the cases’ filter and their place in the list', async () => {
    renderAt(base);
    await screen.findByText('alpha', {}, { timeout: 5000 });
    // The cases filter is a header filter on the Case column.
    fireEvent.click(byId('adk-eval-exp-results-cases-table-filter-case')!);
    fireEvent.click(await waitFor(() => byId('adk-eval-exp-results-cases-table-filter-case-errors')!));
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    const scroller = byId('adk-eval-runs')!.firstElementChild as HTMLElement;
    scroller.scrollTop = 240;
    fireEvent.scroll(scroller);
    fireEvent.click(byId('adk-eval-exp-results-row-boom')!);
    await waitFor(() => expect(byId(`${CASE}-header`)).toBeTruthy());
    expect(scroller.scrollTop).toBe(0);
    fireEvent.click(byId(ACC_BREADCRUMB_BACK_ID)!);
    await waitFor(() => expect(byId('adk-eval-exp-results-row-boom')).toBeTruthy());
    expect(byId('adk-eval-exp-results-row-mid')).toBeNull();
    expect(scroller.scrollTop).toBe(240);
  });

  it('drops the case on a link that opened on it, with no history to walk, and Escape does the same', async () => {
    renderAt(`${base}&case=mid`);
    await screen.findByRole('heading', { level: 1, name: 'mid' }, { timeout: 5000 });
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => expect(params().get('case')).toBeNull());
    expect(seen.path).toContain('eval-runs');
    expect(params().get('exp')).toBe(EXP);
  });
});

describe('From Compare', () => {
  it('opens the lead run’s page and leaves Compare its columns of cases', async () => {
    const { getEvalTrajectory } = hub();
    renderAt(`app=hub_agent&exp=${EXP},${OLD_EXP}&base=${EXP}`);
    await waitFor(() => expect(byId('adk-eval-exp-results-row-alpha')).toBeTruthy(), { timeout: 5000 });
    fireEvent.click(byId('adk-eval-exp-results-row-mid')!);
    await waitFor(() => expect(byId(TRACE)).toBeTruthy(), { timeout: 5000 });
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('mid');
    expect(byId(`${CASE}-runs-tab-${EXP}`)?.getAttribute('aria-selected')).toBe('true');
    expect(byId(`${CASE}-runs-tab-${EXP}`)?.textContent).not.toContain('·');
    expect(byId(`${CASE}-runs-tab-${OLD_EXP}`)?.getAttribute('aria-selected')).toBe('false');
    expect(getEvalTrajectory).toHaveBeenCalledTimes(1);
    expect(getEvalTrajectory.mock.calls[0][1]).toBe('r1');
    expect(params().get('exp')).toBe(`${EXP},${OLD_EXP}`);
    expect(params().get('caseRun')).toBeNull();
    fireEvent.click(byId(ACC_BREADCRUMB_BACK_ID)!);
    await waitFor(() => expect(byId('adk-eval-exp-results-row-mid')).toBeTruthy());
    // Both runs are still columns: the case sits on its line in each.
    expect(byId('adk-eval-exp-results-row-mid-B')).toBeTruthy();
    expect(document.activeElement).toBe(byId('adk-eval-exp-results-row-mid'));
  });

  it('opens Column B directly on run B (?caseRun=), switches runs via SubTabs, and keeps caseRun across J/K', async () => {
    const { getEvalTrajectory } = hub();
    renderAt(`app=hub_agent&exp=${EXP},${OLD_EXP}&base=${EXP}`);
    await waitFor(() => expect(byId('adk-eval-exp-results-row-mid-B')).toBeTruthy(), { timeout: 5000 });
    fireEvent.click(byId('adk-eval-exp-results-row-mid-B')!);
    await waitFor(() => expect(byId(TRACE)).toBeTruthy(), { timeout: 5000 });
    expect(params().get('base')).toBe(EXP);
    expect(params().get('caseRun')).toBe(OLD_EXP);
    expect(byId(`${CASE}-runs-tab-${OLD_EXP}`)?.getAttribute('aria-selected')).toBe('true');
    expect(getEvalTrajectory.mock.calls[0][1]).toBe(OLD_EXP);
    // J steps to the next case while staying on candidate r0.
    fireEvent.keyDown(window, { key: 'j' });
    await waitFor(() => expect(params().get('case')).toBe('alpha'));
    expect(params().get('caseRun')).toBe(OLD_EXP);
    expect(byId(`${CASE}-runs-tab-${OLD_EXP}`)?.getAttribute('aria-selected')).toBe('true');
    // SubTabs switches cleanly back to Baseline A and clears ?caseRun=.
    fireEvent.click(byId(`${CASE}-runs-tab-${EXP}`)!);
    await waitFor(() => expect(params().get('caseRun')).toBeNull());
    expect(byId(`${CASE}-runs-tab-${EXP}`)?.getAttribute('aria-selected')).toBe('true');
    expect(getEvalTrajectory.mock.calls.at(-1)?.[1]).toBe(EXP);
  });

  it('opens the case across runs from the page', async () => {
    renderAt(`${base}&case=mid`);
    fireEvent.click(await screen.findByRole('button', { name: 'This case across runs' }, { timeout: 5000 }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Case mid' })).toBeTruthy();
  });
});

describe('Old links', () => {
  it('opens ?case= on the page', async () => {
    renderAt(`${base}&case=mid`);
    await waitFor(() => expect(byId(TRACE)).toBeTruthy(), { timeout: 5000 });
    expect(byId(`${CASE}-header`)).toBeTruthy();
  });

  it('opens ?step= with the case on that step', async () => {
    renderAt(`${base}&case=alpha&step=2`);
    await waitFor(() => expect(selected()?.textContent).toContain('Running make'), { timeout: 5000 });
  });

  it('opens ?trajectory= on the case page, with the trial and the step, and rewrites the link', async () => {
    renderAt(`${base}&case=alpha&trajectory=r1:harbor:j:alpha__bbb&step=2`);
    await waitFor(() => expect(selected()?.textContent).toContain('Running make'), { timeout: 5000 });
    expect(params().get('trajectory')).toBeNull();
    expect(params().get('trial')).toBe('bbb');
    expect(params().get('case')).toBe('alpha');
    expect(params().get('exp')).toBe(EXP);
    expect(byId(`${CASE}-tcount`)?.textContent).toBe('2 of 2');
    expect(byId('adk-trace-run')).toBeNull();
  });

  it('opens a bare ?trajectory= by finding its run and its case', async () => {
    renderAt(`app=hub_agent&trajectory=r1:${FULL}`);
    await waitFor(() => expect(byId(`${CASE}-header`)).toBeTruthy(), { timeout: 5000 });
    expect(params().get('exp')).toBe(EXP);
    expect(params().get('case')).toBe('alpha');
    expect(params().get('trial')).toBe('aaa');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('alpha');
  });

  it.each([
    ['a parent hop in the run', `..:${FULL}`],
    ['a parent hop in the trial', 'r1:..'],
    ['a slash in the trial', 'r1:a/b'],
    ['a trial over 256 characters', `r1:${'x'.repeat(300)}`],
    ['no trial', 'r1:'],
    ['a run the agent does not have', `nope-run:${FULL}`],
    ['a trial the run does not have', 'r1:harbor:j:nothing__zzz'],
  ])('drops ?trajectory= with %s, asks the hub for no trajectory, and lands on the run', async (_name, value) => {
    const { getEvalTrajectory } = hub();
    renderAt(`${base}&trajectory=${encodeURIComponent(value)}&step=2`);
    await waitFor(() => expect(params().get('trajectory')).toBeNull());
    await screen.findByText('alpha', {}, { timeout: 5000 });
    expect(getEvalTrajectory).not.toHaveBeenCalled();
    expect(params().get('exp')).toBe(EXP);
    expect(byId(`${CASE}-header`)).toBeNull();
  });

  it('opens ?run= and ?compare= with a case on the case page', async () => {
    renderAt('app=hub_agent&run=r1&case=mid');
    await waitFor(() => expect(byId(`${CASE}-header`)).toBeTruthy(), { timeout: 5000 });
    expect(params().get('exp')).toBe(EXP);
    expect(params().get('run')).toBeNull();
    cleanup();
    renderAt('app=hub_agent&compare=r1,r0&case=mid');
    await waitFor(() => expect(byId(`${CASE}-header`)).toBeTruthy(), { timeout: 5000 });
    expect(params().get('exp')).toBe(`${EXP},${OLD_EXP}`);
    expect(params().get('compare')).toBeNull();
    expect(byId(`${CASE}-runs-tab-${EXP}`)?.getAttribute('aria-selected')).toBe('true');
  });

  it('shortens canonical eval trial IDs without duplicating "Trial" while truncating long opaque IDs via the truncated-text SDK owner', async () => {
    const canonicalId = 'eval:results_20261126_115947:alpha:0';
    const canonicalSecondId = 'eval:results_20261126_115947:alpha:1';
    const opaqueLongId = 'harbor:results_20261126_115947:tr_polysemy_left_right_back_very_long_trial_name:0';
    const opaqueSecondId = 'harbor:results_20261126_115947:tr_polysemy_left_right_back_very_long_trial_name:1';
    hub({
      getEvalRun: async () =>
        ({
          schema: 'eval-runs-show/v1',
          run: RUN,
          cases: [
            {
              case_id: 'alpha',
              sample_index: 0,
              outcome: 'fail',
              status: 'OK',
              trajectory_id: canonicalId,
              duration_seconds: 5,
              annotations: [{ key: 'metric/reward', producer: 'BENCHMARK_ORACLE', verdict: 'NEGATIVE', score: 0 }],
            },
            {
              case_id: 'alpha',
              sample_index: 1,
              outcome: 'pass',
              status: 'OK',
              trajectory_id: canonicalSecondId,
              duration_seconds: 5,
              annotations: [{ key: 'metric/reward', producer: 'BENCHMARK_ORACLE', verdict: 'POSITIVE', score: 1 }],
            },
            {
              case_id: 'mid',
              sample_index: 0,
              outcome: 'fail',
              status: 'OK',
              trajectory_id: opaqueLongId,
              duration_seconds: 5,
              annotations: [{ key: 'metric/reward', producer: 'BENCHMARK_ORACLE', verdict: 'NEGATIVE', score: 0 }],
            },
            {
              case_id: 'mid',
              sample_index: 1,
              outcome: 'pass',
              status: 'OK',
              trajectory_id: opaqueSecondId,
              duration_seconds: 5,
              annotations: [{ key: 'metric/reward', producer: 'BENCHMARK_ORACLE', verdict: 'POSITIVE', score: 1 }],
            },
          ],
          notes: [],
        }) as never,
    });
    renderAt(`${base}&case=alpha`);
    await waitFor(() => expect(byId(`${CASE}-trial-id`)).toBeTruthy(), { timeout: 5000 });
    expect(byId(`${CASE}-trial-id`)?.textContent).toBe('0');
    expect(byId(`${CASE}-facts`)?.textContent).not.toContain('Trial Trial');
    cleanup();
    renderAt(`${base}&case=mid`);
    await waitFor(() => expect(byId(`${CASE}-trial-id`)).toBeTruthy(), { timeout: 5000 });
    const trialEl = byId(`${CASE}-trial-id`)!;
    expect(trialEl.dataset.sdkPattern).toBe('truncated-text');
    expect(trialEl.className).toContain('truncate');
    expect(trialEl.textContent).toContain(opaqueLongId);
  });
});

describe('On a phone and on a desktop', () => {
  it.each([412, 1440])('is one column at %ipx: no panel slot, the view under the header', async (width) => {
    setWidth(width);
    renderAt(`${base}&case=alpha`);
    await waitFor(() => expect(toolRow()).toBeTruthy(), { timeout: 5000 });
    fireEvent.click(toolRow()!);
    await waitFor(() => expect(detail()).toBeTruthy());
    expect(document.querySelector('[data-acc-settings-panel-slot]')).toBeNull();
    expect(byId(TRACE)!.contains(detail())).toBe(true);
  });

  it('renders a native ATIF 2.0 eval trajectory (`com.google.agent-eval`, multi-agent `step.agent_name`, synthetic observation filtered)', async () => {
    const nativeV2 = {
      schema_version: 'ATIF-v2.0',
      schema_kind: 'trajectory',
      session_id: 'sess-v2-paris',
      trajectory_id: FULL,
      agent: { name: 'coordinator', version: 'def:0000', model: { name: 'gemini-2.5-flash' } },
      steps: [
        {
          step_id: 1,
          source: 'user',
          start_time: '2026-10-30T12:00:00Z',
          end_time: '2026-10-30T12:00:00Z',
          content: [{ type: 'text', text: 'Weather in Paris?' }],
          extensions: { 'com.google.agent-eval': { turn_index: 0, invocation_id: 'e-1' } },
        },
        {
          step_id: 2,
          source: 'agent',
          agent_name: 'weather_agent',
          start_time: '2026-10-30T12:00:01Z',
          end_time: '2026-10-30T12:00:02Z',
          model: { name: 'gemini-2.5-flash' },
          content: [{ type: 'action', action_id: 'call-1' }],
          actions: [
            {
              action_id: 'call-1',
              type: 'tool',
              name: 'get_weather',
              arguments: { city: 'Paris' },
              output: [{ type: 'text', text: '{"temp_c": 18}' }],
              extensions: { 'com.google.agent-eval': { function_name: 'get_weather' } },
            },
            {
              action_id: '2-obs-0',
              type: 'internal',
              name: 'observation',
              output: [{ type: 'text', text: 'synthetic banner' }],
              extensions: { 'com.google.agent-eval': { synthetic_observation: true } },
            },
          ],
          metrics: { input_tokens: 400, output_tokens: 30, reasoning_tokens: 20 },
          extensions: { 'com.google.agent-eval': { turn_index: 0, author: 'weather_agent', llm_call_count: 1 } },
        },
        {
          step_id: 3,
          source: 'agent',
          agent_name: 'responder_agent',
          start_time: '2026-10-30T12:00:03Z',
          end_time: '2026-10-30T12:00:04Z',
          model: { name: 'gemini-2.5-flash' },
          content: [{ type: 'text', text: 'It is 18 C in Paris.' }],
          metrics: { input_tokens: 450, output_tokens: 12 },
          extensions: { 'com.google.agent-eval': { turn_index: 0, author: 'responder_agent', final_response: true } },
        },
      ],
      extensions: {
        'com.google.agent-eval': {
          conventions: 'rfc1167-shared-scorer-ext/v0',
          eval: { final_state: { last_city: 'Paris' } },
        },
      },
    };
    hub({
      getEvalTrajectory: (_a: string, _r: string, id: string) =>
        Promise.resolve({ ...trajectoryDoc(id), trajectory: nativeV2, adk_events_available: true } as never),
    });
    setWidth(1440);
    renderAt(`${base}&case=alpha`);
    await waitFor(() => expect(byId(`${CASE}-playground`)).toBeTruthy(), { timeout: 5000 });
    await waitFor(() => expect(byId(TRACE)?.textContent).toContain('get_weather'), { timeout: 5000 });
    // Synthetic observation action must not render as a tool call row, and multi-agent actors appear.
    const toolRows = Array.from(byId(TRACE)!.querySelectorAll('[data-kind="tool"]')).map((el) => el.textContent ?? '');
    expect(toolRows.length).toBeGreaterThan(0);
    expect(toolRows.some((t) => t.includes('get_weather'))).toBe(true);
    expect(toolRows.some((t) => t.includes('observation'))).toBe(false);
    const traceText = byId(TRACE)?.textContent ?? '';
    expect(traceText).toContain('weather_agent');
    expect(traceText).toContain('responder_agent');
  });

  it('drills into a subagent child trajectory in a multi-trajectory ATIF 2.0 eval bundle and returns to parent', async () => {
    const bundleV2 = {
      schema_version: 'ATIF-v2.0',
      schema_kind: 'bundle',
      session_id: 'sess-sub',
      trajectories: [
        {
          schema_version: 'ATIF-v2.0',
          schema_kind: 'trajectory',
          session_id: 'sess-sub',
          trajectory_id: FULL,
          child_trajectory_ids: ['child-sub-1'],
          agent: { name: 'coordinator', version: '1.0' },
          steps: [
            { step_id: 1, source: 'user', content: [{ type: 'text', text: 'Delegate weather' }] },
            {
              step_id: 2,
              source: 'agent',
              agent_name: 'coordinator',
              content: [{ type: 'action', action_id: 'call-sub' }],
              actions: [
                {
                  action_id: 'call-sub',
                  type: 'tool',
                  name: 'weather_subagent',
                  arguments: { city: 'Paris' },
                  output: [{ type: 'text', text: '{"temp_c": 18}' }],
                  canonical: { type: 'subagent', subagent: { trajectory_id: 'child-sub-1', agent_name: 'sub_weather' } },
                },
              ],
            },
          ],
        },
        {
          schema_version: 'ATIF-v2.0',
          schema_kind: 'trajectory',
          session_id: 'sess-sub',
          trajectory_id: 'child-sub-1',
          parent_trajectory_id: FULL,
          parent_action_id: 'call-sub',
          parent_reason: 'subagent',
          agent: { name: 'sub_weather', version: '1.0' },
          steps: [
            { step_id: 1, source: 'agent', agent_name: 'sub_weather', content: [{ type: 'text', text: 'Subagent fetched 18C.' }] },
          ],
        },
      ],
    };
    hub({
      getEvalTrajectory: (_a: string, _r: string, id: string) =>
        Promise.resolve({ ...trajectoryDoc(id), trajectory: bundleV2 } as never),
    });
    setWidth(1440);
    renderAt(`${base}&case=alpha`);
    await waitFor(() => expect(toolRow()).toBeTruthy(), { timeout: 5000 });
    fireEvent.click(toolRow()!);
    const openChildBtn = await screen.findByRole('button', { name: /Open sub_weather/i });
    fireEvent.click(openChildBtn);
    await waitFor(() => expect(byId(TRACE)?.textContent).toContain('Subagent fetched 18C.'), { timeout: 5000 });
    const backBtn = byId(`${CASE}-parent-trajectory`);
    expect(backBtn).toBeTruthy();
    fireEvent.click(backBtn!);
    await waitFor(() => expect(byId(TRACE)?.textContent).toContain('weather_subagent'), { timeout: 5000 });
  });
});
