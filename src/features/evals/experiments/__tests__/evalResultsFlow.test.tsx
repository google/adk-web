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
 * The experiments page, over a hub: Back walks list → experiment → case, the sort the picker names is the order
 * drawn (and J and K walk it), and a KPI's comparison text breaks inside a long name. The case page: `casePage.test.tsx`.
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { EvalRunsView } from '../../runs/EvalRunsView.tsx';
import type { EvalRunListDoc, EvalTrajectoryDoc, HubClient } from '../../../../hub/index.ts';
import { createFakeHubClient } from '../../../../hub/testing/createFakeHubClient.ts';
import { resetHoverForTests } from '../../../../sdk/core/popups/hover.ts';
import { hover } from '../../../../sdk/testing/input.ts';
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

// An earlier run of the same harness: the page's score is compared with it.
const OLD = { ...RUN, run_id: 'r0', experiment: 'job-r0', display_name: 'harness/gemini-3-flash-preview-with-an-unbreakably-long-token', created_at: '2026-09-01T07:11:45Z', labels: { fingerprint: 'ccc' }, metrics: [{ name: 'reward', mean: 0.5 }] };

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
      getEvalRun: (_a: string, runId: string) => Promise.resolve({ schema: 'eval-runs-show/v1', run: runId === 'r0' ? OLD : RUN, cases: CASES, notes: [] } as never),
      getEvalTrajectory,
    } as Partial<HubClient>);
  return { getEvalTrajectory };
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
const rows = () => [...document.querySelectorAll<HTMLElement>('tr[id^="adk-eval-exp-results-row-"]')].map((r) => r.id.replace('adk-eval-exp-results-row-', ''));
const params = () => new URLSearchParams(seen.where);

beforeEach(() => {
  hub();
});
afterEach(() => {
  cleanup();
  resetHoverForTests();
  testHubClient = undefined;
});

describe('Back', () => {
  it('walks case → experiment → list, and J keeps one history entry', async () => {
    renderAt('app=hub_agent&experiment=tb');
    fireEvent.click(await screen.findByText('candidate r1', {}, { timeout: 5000 }));
    await waitFor(() => expect(params().get('exp')).toBe(EXP));
    await screen.findByText('alpha', {}, { timeout: 5000 });
    fireEvent.click(byId('adk-eval-exp-results-row-zeta')!);
    expect(params().get('case')).toBe('zeta');
    fireEvent.keyDown(window, { key: 'j' });
    expect(params().get('case')).toBe('mid');
    act(() => nav(-1));
    expect(params().get('case')).toBeNull();
    expect(params().get('exp')).toBe(EXP);
    act(() => nav(-1));
    expect(params().get('exp')).toBeNull();
    expect(params().get('tab')).toBeNull();
  });
});

describe('The experiments list', () => {
  it('lets the name column take what the others leave, with no fixed cap (the kit fits it: `[table kit only]`)', async () => {
    renderAt('app=hub_agent&experiment=tb');
    await screen.findByText('candidate r1', {}, { timeout: 5000 });
    const cell = document.querySelector('tr[id^="adk-eval-exp-row-"] td:nth-child(2)')!;
    expect(cell.className).not.toMatch(/(?:^|\s)!?(?:max-|min-)?w-/);
    expect(document.querySelector('#adk-eval-exp-table-tb th[data-col="experiment"]')).toBeTruthy();
  });
});

describe('Cases order', () => {
  it('opens lowest baseline score first with one experiment, and J follows it', async () => {
    renderAt(`app=hub_agent&exp=${EXP}&base=${EXP}`);
    await screen.findByText('alpha', {}, { timeout: 5000 });
    const order = rows();
    const named = order.filter((n) => n !== 'boom');
    expect(named).toEqual(['zeta', 'mid', 'alpha']);
    fireEvent.click(byId(`adk-eval-exp-results-row-${order[0]}`)!);
    fireEvent.keyDown(window, { key: 'j' });
    expect(params().get('case')).toBe(order[1]);
  });
});

describe('The experiment page', () => {
  it('lets the comparison text of a KPI break inside a long name', async () => {
    renderAt(`app=hub_agent&exp=${EXP}&base=${EXP}`);
    await screen.findByText('alpha', {}, { timeout: 5000 });
    await hover(byId('adk-eval-exp-results-tile-score')!.querySelector('h3 button')!, {}, (step) => act(step));
    const name = await screen.findByText(/vs previous run/);
    expect(name.className).toContain('break-words');
  });

  it('shows Run switcher, tonal Compare action, underline SubTabs (Cases and Configuration), and omits green Pass dots', async () => {
    renderAt(`app=hub_agent&exp=${EXP}&base=${EXP}`);
    await screen.findByText('alpha', {}, { timeout: 5000 });
    expect(byId('adk-eval-exp-run-switcher')).toBeTruthy();
    expect(byId('adk-eval-exp-compare-action')).toBeTruthy();
    expect(byId('adk-eval-exp-results-chips')).toBeNull();
    expect(document.querySelector('[data-sdk-positive-mark="true"]')).toBeNull();
    expect(byId('adk-eval-exp-results-fact-status')).toBeTruthy();

    // Switch to Configuration tab cleanly via SDK SubTabs.
    const cfgTab = screen.getByRole('tab', { name: /Configuration/i });
    fireEvent.click(cfgTab);
    await waitFor(() => expect(byId('adk-eval-exp-results-config') || byId('adk-eval-exp-results-config-empty')).toBeTruthy());
  });
});
