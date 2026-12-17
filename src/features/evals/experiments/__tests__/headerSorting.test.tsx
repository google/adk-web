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

/** The cases table and the experiments list sort from their column headers; J and K follow the cases' order; no sort pill. */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { EvalRunsView } from '../../runs/EvalRunsView.tsx';
import type { EvalRunListDoc, EvalTrajectoryDoc, HubClient } from '../../../../hub/index.ts';
import { createFakeHubClient } from '../../../../hub/testing/createFakeHubClient.ts';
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
  metrics: [{ name: 'reward', mean: 0.9 }],
  counts: { total: 5, passed: 3, failed: 2, errored: 0, infra_excluded: 0 },
  usage: { cost_usd: 2 },
  labels: { fingerprint: 'aaa', baseline: 'true' },
};

// An earlier run of the same harness: the page's score is compared with it.
const OLD = { ...RUN, run_id: 'r0', experiment: 'job-r0', display_name: 'harness/gemini-3-flash-preview-with-an-unbreakably-long-token', created_at: '2026-09-01T07:11:45Z', labels: { fingerprint: 'ccc' }, metrics: [{ name: 'reward', mean: 0.5 }], counts: { total: 9, passed: 3, failed: 3, errored: 3, infra_excluded: 0 }, usage: { cost_usd: 18 } };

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

// Alphabetical: alpha, mid, zeta. By baseline score, lowest first: zeta, mid, alpha.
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
    { step_id: 2, source: 'agent', message: 'Running make', timestamp: '2026-09-03T07:11:50Z' },
  ],
};

const hub = () => {
  const getEvalTrajectory = vi.fn((_a: string, _r: string, trajectoryId: string) =>
    Promise.resolve({
      schema: 'eval-trajectory/v1',
      run_id: 'r1',
      trajectory_id: trajectoryId,
      format: 'atif',
      trajectory: ATIF,
      details: trajectoryId.includes('boom') ? { exception_message: 'Timed out after 900 s', langfuse_trace_id: 'lf-9' } : {},
      notes: [],
    } as unknown as EvalTrajectoryDoc),
  );
  testHubClient = createFakeHubClient({
      transport: 'http',
      listEvalRuns: () => Promise.resolve({ schema: 'eval-runs-list/v1', agent: 'hub_agent', runs: [RUN, OLD], notes: [] } as unknown as EvalRunListDoc),
      getEvalRun: () => Promise.resolve({ schema: 'eval-runs-show/v1', run: RUN, cases: CASES, notes: [] } as never),
      getEvalTrajectory,
    } as Partial<HubClient>);
  return { getEvalTrajectory };
};

const seen: { nav: ReturnType<typeof useNavigate> | null; where: string } = { nav: null, where: '' };
const Probe: React.FC = () => {
  const navigate = useNavigate();
  const { search } = useLocation();
  React.useEffect(() => {
    seen.nav = navigate;
    seen.where = search;
  });
  return null;
};

const renderAt = (search: string) =>
  render(
    <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/elsewhere', agentUrl('/eval-runs', search)]} initialIndex={1}>
        <Probe />
        <EvalRunsView />
      </MemoryRouter>
    </PlatformQueryProvider>,
  );

const EXP = 'r1';
const byId = (id: string) => document.getElementById(id);
const params = () => new URLSearchParams(seen.where);

beforeEach(() => {
  hub();
});
afterEach(() => {
  cleanup();
  window.localStorage.clear();
  testHubClient = undefined;
});


const caseRows = () => [...document.querySelectorAll<HTMLElement>('tr[id^="adk-eval-exp-results-row-"]')].map((r) => r.id.replace('adk-eval-exp-results-row-', ''));
const sortBtn = (id: string) => byId(id) as HTMLElement;

describe('Cases table', () => {
  it('keeps its default order, has no sort pill, and sorts from its headers', async () => {
    renderAt(`app=hub_agent&exp=${EXP}&base=${EXP}`);
    await screen.findByText('alpha', {}, { timeout: 5000 });
    expect(byId('adk-eval-exp-results-sort')).toBeNull();
    expect(screen.queryByText('Sort cases')).toBeNull();
    const named = (list: string[]) => list.filter((n) => n !== 'boom');
    expect(named(caseRows())).toEqual(['zeta', 'mid', 'alpha']);

    fireEvent.click(sortBtn('adk-eval-exp-results-cases-table-sort-case'));
    expect(named(caseRows())).toEqual(['alpha', 'mid', 'zeta']);
    expect(document.querySelector('#adk-eval-exp-results-cases-table th[data-col], #adk-eval-exp-results-cases-table th[aria-sort="ascending"]')).toBeTruthy();
    fireEvent.click(sortBtn('adk-eval-exp-results-cases-table-sort-case'));
    expect(named(caseRows())).toEqual(['zeta', 'mid', 'alpha']);

    fireEvent.click(sortBtn('adk-eval-exp-results-cases-table-sort-metric:reward'));
    expect(named(caseRows())).toEqual(['alpha', 'mid', 'zeta']);
    fireEvent.click(sortBtn('adk-eval-exp-results-cases-table-sort-metric:reward'));
    expect(named(caseRows())).toEqual(['zeta', 'mid', 'alpha']);
  });

  it('walks J and K in the order the header sets', async () => {
    renderAt(`app=hub_agent&exp=${EXP}&base=${EXP}`);
    await screen.findByText('alpha', {}, { timeout: 5000 });
    fireEvent.click(sortBtn('adk-eval-exp-results-cases-table-sort-case'));
    const order = caseRows();
    expect(order.slice(0, 2)).toEqual(['alpha', 'boom']);
    fireEvent.click(byId('adk-eval-exp-results-row-alpha')!);
    fireEvent.keyDown(window, { key: 'j' });
    expect(params().get('case')).toBe(order[1]);
    fireEvent.keyDown(window, { key: 'k' });
    expect(params().get('case')).toBe('alpha');
  });
});

describe('Experiments list', () => {
  it('keeps its order and sorts from the headers', async () => {
    renderAt('app=hub_agent&experiment=tb');
    await screen.findByText('candidate r1', {}, { timeout: 5000 });
    const names = () => [...document.querySelectorAll('tr[id^="adk-eval-exp-row-"] td:nth-child(2)')].map((c) => c.textContent ?? '');
    const initial = names();
    expect(initial.length).toBe(2);
    const head = document.querySelector('#adk-eval-exp-table-tb th[aria-sort]');
    expect(head).toBeTruthy();
    fireEvent.click(sortBtn('adk-eval-exp-table-tb-sort-experiment'));
    const asc = names();
    expect(asc).toEqual([...initial].sort((a, b) => a.localeCompare(b)));
    fireEvent.click(sortBtn('adk-eval-exp-table-tb-sort-experiment'));
    expect(names()).toEqual([...asc].reverse());
    fireEvent.click(sortBtn('adk-eval-exp-table-tb-sort-started'));
    const started = names();
    expect(started[0]).toContain('r1');
  });
});

describe('Experiments list: every figure sorts', () => {
  // r1: score 0.9, no errors, $0.40 a trial, 5 trials. The earlier run: score 0.5, 3 errors, $2 a trial, 9 trials.
  const order = () => [...document.querySelectorAll('tr[id^="adk-eval-exp-row-"]')].map((r) => (r.textContent?.includes('candidate r1') ? 'r1' : 'old'));
  it.each([
    ['metric:reward', ['r1', 'old']],
    ['errors', ['old', 'r1']],
    ['cost', ['old', 'r1']],
  ])('puts the highest %s first, then the lowest', async (key, high) => {
    renderAt('app=hub_agent&experiment=tb');
    await screen.findByText('candidate r1', {}, { timeout: 5000 });
    fireEvent.click(sortBtn(`adk-eval-exp-table-tb-sort-${key}`));
    expect(order()).toEqual(high);
    expect(document.querySelector(`#adk-eval-exp-table-tb th[aria-sort="descending"]`)).toBeTruthy();
    fireEvent.click(sortBtn(`adk-eval-exp-table-tb-sort-${key}`));
    expect(order()).toEqual([...high].reverse());
  });

  it('keeps default columns concise, fitted by the kit, and lets picked columns (Time, Trials) sort too', async () => {
    renderAt('app=hub_agent&experiment=tb');
    await screen.findByText('candidate r1', {}, { timeout: 5000 });
    const table = byId('adk-eval-exp-table-tb')!;
    // The kit fits the columns to their content: no hand-set minimum width, no resize edge.
    expect(table.style.minWidth).toBe('');
    expect(table.querySelectorAll('thead [role="separator"]')).toHaveLength(0);
    // Default columns: Checkbox, Candidate, Status, metric:reward, Errors (differs: 0 vs 3), Cost, Started (constant Model hidden).
    expect([...table.querySelectorAll('thead th[data-col]')].map((th) => th.getAttribute('data-col'))).toEqual(['select', 'experiment', 'status', 'metric:reward', 'errors', 'cost', 'started']);
    // Pick Time / trial and Trials from Edit columns and verify both sort.
    fireEvent.click(byId('adk-eval-exp-edit-cols')!);
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('checkbox', { name: /Time \/ trial/i }));
    fireEvent.click(within(dialog).getByRole('checkbox', { name: /Trials/i }));
    fireEvent.click(within(dialog).getByRole('button', { name: /Save/i }));
    await waitFor(() => expect(byId('adk-eval-exp-table-tb-sort-time')).toBeTruthy());
    fireEvent.click(sortBtn('adk-eval-exp-table-tb-sort-time'));
    expect(document.querySelector('#adk-eval-exp-table-tb th[aria-sort="descending"]')).toBeTruthy();
    fireEvent.click(sortBtn('adk-eval-exp-table-tb-sort-trials'));
    expect(order()).toEqual(['old', 'r1']);
  });
});
