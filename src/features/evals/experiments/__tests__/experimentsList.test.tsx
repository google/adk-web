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
 * The Eval runs page opens on All runs: every run, one table per dataset, the header's Dataset picker and the Batch
 * column (a Harbor job or `--experiment` name, one click to its runs) in place of the interim experiment folders. An
 * old `?experiment=` folder link becomes the dataset or batch filter; the kept list and Refresh sit on the list.
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { EvalRunsView } from '../../runs/EvalRunsView.tsx';
import { CrumbBack } from '../../../../ui/shared/testing/crumbBack.tsx';
import { ACC_BREADCRUMB_BACK_ID } from '../../../../ui/shared/tabs/breadcrumbSubview.ts';
import type { EvalRunDoc, EvalRunListDoc, HubClient } from '../../../../hub/index.ts';
import { createFakeHubClient } from '../../../../hub/testing/createFakeHubClient.ts';
import { forgetKeptEvalRunsDb, saveKeptEvalRuns } from '../../../../hub/keptEvalRuns.ts';
import { fakeIndexedDb } from '../../../../hub/__tests__/fakeIndexedDb.ts';
import { ACC_EVAL_KM_TITLE, ADK_EXP_RUNS_TITLE } from '../../../../copy.ts';
import { DatasetVersionText, shortDatasetVersion } from '../ExperimentBits.tsx';
import { agentUrl } from '../../../../platform/core/__tests__/agentUrl.ts';

import { PlatformQueryProvider } from '../../../../platform/query/index.ts';

let testHubClient: HubClient | undefined;
vi.mock('../../../../platform/core/runtimeScope.ts', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  listApps: () => Promise.resolve(['hub_agent']),
}));

const runDoc = (id: string, over: Record<string, unknown> = {}) => ({
  run_id: id,
  kind: 'inference_and_grade',
  state: 'COMPLETED',
  engine: 'agents-cli',
  experiment: null,
  display_name: `candidate ${id}`,
  created_at: '2026-09-03T07:11:45Z',
  agent: { name: 'hub_agent', framework: 'coding-agent', model: 'gemini-x' },
  dataset: { id: 'billing', name: 'billing' },
  metrics: [{ name: 'reward', mean: 0.5 }],
  counts: { total: 2, passed: 1, failed: 1, errored: 0, infra_excluded: 0 },
  usage: {},
  labels: { fingerprint: id },
  ...over,
});

const harbor = (job: string, fp: string, over: Record<string, unknown> = {}) =>
  runDoc(`harbor-${job}-${fp}`, { engine: 'harbor', experiment: job, labels: { fingerprint: fp }, dataset: { id: 'tb', name: 'tb' }, ...over });

const RUNS = [
  runDoc('a1', { created_at: '2026-09-01T00:00:00Z', metrics: [{ name: 'reward', mean: 0.4 }] }),
  runDoc('a2', { created_at: '2026-09-02T00:00:00Z', metrics: [{ name: 'reward', mean: 0.9 }] }),
  runDoc('a3', { created_at: '2026-09-03T00:00:00Z', experiment: 'retrieval-fix', metrics: [{ name: 'reward', mean: 0.6 }] }),
  runDoc('s1', { created_at: '2026-08-01T00:00:00Z', dataset: { id: 'smoke', name: 'smoke' }, metrics: [{ name: 'reward', mean: 0.2 }] }),
  harbor('nightly', '0123456789ab', { created_at: '2026-07-01T00:00:00Z' }),
  harbor('weekly', 'ba9876543210', { created_at: '2026-07-02T00:00:00Z' }),
];

const listOf = (runs: unknown[]) => ({ schema: 'eval-runs-list/v1', agent: 'hub_agent', runs, notes: [] }) as unknown as EvalRunListDoc;

const caseDoc = (id: string) => ({ case_id: id, sample_index: 0, outcome: 'pass', status: 'OK', trajectory_id: `t:${id}`, duration_seconds: 5, annotations: [{ key: 'metric/reward', producer: 'BENCHMARK_ORACLE', verdict: 'POSITIVE', score: 1 }] });

function hub(runs: unknown[] = RUNS, cases: unknown[] = []) {
  const listEvalRuns = vi.fn(() => Promise.resolve(listOf(runs)));
  const getEvalRun = vi.fn((_agent: string, id: string) => Promise.resolve({ schema: 'eval-runs-show/v1', run: (runs as { run_id: string }[]).find((r) => r.run_id === id), cases, notes: [] } as unknown as EvalRunDoc));
  testHubClient = createFakeHubClient({ transport: 'http', listEvalRuns, getEvalRun } as unknown as Partial<HubClient>);
  return { listEvalRuns, getEvalRun };
}

const seen = { where: '' };
const Probe: React.FC = () => {
  const { search } = useLocation();
  React.useEffect(() => {
    seen.where = search;
  });
  return null;
};
const params = () => new URLSearchParams(seen.where);

const renderAt = (search: string) =>
  render(
    <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[agentUrl('/eval-runs', search)]}>
        <Probe />
        <EvalRunsView />
        <CrumbBack />
      </MemoryRouter>
    </PlatformQueryProvider>,
  );

const byId = (id: string) => document.getElementById(id);
const runRows = () => [...document.querySelectorAll('tr[id^="adk-eval-exp-row-"]')];

beforeEach(() => {
  vi.stubGlobal('indexedDB', fakeIndexedDb());
  forgetKeptEvalRunsDb();
});
afterEach(() => {
  cleanup();
  testHubClient = undefined;
});

describe('All runs', () => {
  it('opens on the most recently active dataset with a single Evaluation runs table and no All datasets option', async () => {
    hub();
    renderAt('app=hub_agent');
    // Most recently active dataset is billing (Sep, 3 runs); smoke (Aug) and tb (Jul) are in the header picker.
    await waitFor(() => expect(runRows()).toHaveLength(3));
    expect(screen.getByRole('heading', { level: 1, name: 'Evaluations' })).toBeTruthy();
    expect(document.querySelector('tr[id^="adk-eval-exps-row-"]')).toBeNull();
    expect(byId('adk-eval-exp-set-billing-title')?.textContent).toBe(ADK_EXP_RUNS_TITLE);
    const tables = [...document.querySelectorAll('table[id^="adk-eval-exp-table-"]')].map((t) => t.id);
    expect(tables).toEqual(['adk-eval-exp-table-billing']);
    const datasetPill = byId('adk-eval-exp-dataset')!;
    expect(datasetPill.textContent).toContain('Dataset:');
    expect(datasetPill.textContent).toContain('billing');
    fireEvent.click(datasetPill);
    const menu = await screen.findByRole('listbox');
    expect(within(menu).queryByText('All datasets')).toBeNull();
    const buttons = [...menu.querySelectorAll('button')];
    expect(buttons).toHaveLength(3);
    expect(buttons[0].textContent).toContain('billing');
    expect(buttons[1].textContent).toContain('smoke');
    expect(buttons[2].textContent).toContain('tb');
    expect(within(menu).getByText('3 runs')).toBeTruthy();
    expect(within(menu).getByText('1 run')).toBeTruthy();
    expect(within(menu).getByText('2 runs')).toBeTruthy();
  });

  it('names each run\'s batch: a Harbor job, or the --experiment name a person chose', async () => {
    hub([...RUNS, harbor('nightly', 'cccccccccccc', { experiment: 'sweep', created_at: '2026-07-03T00:00:00Z' })]);
    renderAt('app=hub_agent&datasetName=billing');
    await waitFor(() => expect(runRows()).toHaveLength(3));
    expect(byId('adk-eval-exp-batch-a3')?.textContent).toBe('retrieval-fix');
    expect(byId('adk-eval-exp-batch-a1')).toBeNull();
    cleanup();
    renderAt('app=hub_agent&datasetName=tb');
    await waitFor(() => expect(runRows()).toHaveLength(3));
    expect(byId('adk-eval-exp-batch-harbor-nightly-0123456789ab')?.textContent).toBe('nightly');
    expect(byId('adk-eval-exp-batch-harbor-nightly-cccccccccccc')?.textContent).toBe('sweep');
    expect(byId('adk-eval-exp-table-tb-filter-batch')?.closest('th')).toBeTruthy();
  });

  it('filters to a batch in place on click without replacing the Evaluations title, and offers Compare these runs', async () => {
    hub([...RUNS, harbor('nightly', 'cccccccccccc', { created_at: '2026-07-03T00:00:00Z' })]);
    renderAt('app=hub_agent&datasetName=tb');
    await waitFor(() => expect(runRows()).toHaveLength(3));
    expect(screen.getAllByRole('columnheader', { name: 'Candidate' }).length).toBeGreaterThan(0);
    fireEvent.click(byId('adk-eval-exp-batch-harbor-nightly-0123456789ab')!);
    expect(params().get('batch')).toBe('nightly');
    expect(params().get('exp')).toBeNull();
    expect(await screen.findByRole('heading', { level: 1, name: 'Evaluations' })).toBeTruthy();
    expect(runRows()).toHaveLength(2);
    const compareBatch = byId('adk-eval-exp-compare-filtered-tb');
    expect(compareBatch).toBeTruthy();
    fireEvent.click(compareBatch!);
    expect(params().get('exp')?.split(',').sort()).toEqual(['harbor-nightly-0123456789ab', 'harbor-nightly-cccccccccccc']);
  });

  it('opens on the matching dataset when a shared ?batch= link omits datasetName, and falls back on a stale datasetName', async () => {
    hub([...RUNS, harbor('nightly', 'cccccccccccc', { created_at: '2026-07-03T00:00:00Z' })]);
    renderAt('app=hub_agent&batch=nightly');
    await waitFor(() => expect(byId('adk-eval-exp-table-tb')).toBeTruthy());
    expect(runRows()).toHaveLength(2);
    expect(byId('adk-eval-exp-dataset')?.textContent).toContain('tb');
    cleanup();
    renderAt('app=hub_agent&datasetName=gone');
    await waitFor(() => expect(byId('adk-eval-exp-table-billing')).toBeTruthy());
    expect(runRows()).toHaveLength(3);
  });

  it('blocks Compare when checked runs come from different dataset versions', async () => {
    hub([
      runDoc('v1', { dataset: { id: 'billing', name: 'billing', version: 'sha256:aaaa' } }),
      runDoc('v2', { dataset: { id: 'billing', name: 'billing', version: 'sha256:bbbb' } }),
    ]);
    renderAt('app=hub_agent');
    await waitFor(() => expect(runRows()).toHaveLength(2));
    fireEvent.click(byId('adk-eval-exp-select-v1')!);
    fireEvent.click(byId('adk-eval-exp-select-v2')!);
    const btn = byId('adk-eval-exp-compare') as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    expect(btn.getAttribute('aria-description')).toMatch(/same dataset version/);
  });

  it('keeps the table head and Clear action when a stale ?batch= filter matches no run', async () => {
    hub();
    renderAt('app=hub_agent&batch=gone');
    await waitFor(() => expect(byId('adk-eval-exp-clear-billing')).toBeTruthy());
    expect(runRows()).toHaveLength(0);
    fireEvent.click(byId('adk-eval-exp-clear-billing')!);
    await waitFor(() => expect(params().get('batch')).toBeNull());
    await waitFor(() => expect(runRows()).toHaveLength(3));
  });

  it('keeps Compare pickers and ?exp= links on one dataset version', async () => {
    const versioned = [
      runDoc('nov', { dataset: { id: 'billing', name: 'billing' } }),
      runDoc('v1a', { dataset: { id: 'billing', name: 'billing', version: 'sha256:aaaa' } }),
      runDoc('v1b', { dataset: { id: 'billing', name: 'billing', version: 'sha256:aaaa' } }),
      runDoc('v2', { dataset: { id: 'billing', name: 'billing', version: 'sha256:bbbb' } }),
    ];
    hub(versioned);
    // Unversioned first run must not allow two differing versions to compare together.
    renderAt('app=hub_agent&exp=nov,v1a,v2');
    await waitFor(() => expect(byId('adk-eval-exp-results-chip-base')).toBeTruthy());
    expect(byId('adk-eval-exp-results-chip-v2')).toBeNull();
    // Add picker excludes v2 (different dataset version).
    fireEvent.click(byId('adk-eval-exp-results-add')!);
    const menu = await screen.findByRole('menu');
    expect(within(menu).queryByText('candidate v1b')).toBeTruthy();
    expect(within(menu).queryByText('candidate v2')).toBeNull();
  });

  it('scopes the page to one dataset from the header\'s Dataset picker', async () => {
    hub();
    renderAt('app=hub_agent');
    await waitFor(() => expect(runRows()).toHaveLength(3));
    fireEvent.click(byId('adk-eval-exp-dataset')!);
    fireEvent.click(within(await screen.findByRole('listbox')).getByText('smoke'));
    await waitFor(() => expect(params().get('datasetName')).toBe('smoke'));
    expect(runRows()).toHaveLength(1);
    expect(byId('adk-eval-exp-set-smoke-title')?.textContent).toBe(ADK_EXP_RUNS_TITLE);
    // Key metrics follow the picked dataset too.
    expect(document.querySelector('[id^="adk-eval-exp-kpi-metric."]')?.textContent).toContain('0.20');
  });

  it('keeps Refresh on the list, and Compare shows once two runs of one dataset are checked', async () => {
    hub();
    renderAt('app=hub_agent');
    await waitFor(() => expect(runRows()).toHaveLength(3));
    expect(byId('adk-eval-runs-hub-refresh')).toBeTruthy();
    expect(byId('adk-eval-exp-compare')).toBeNull();
    fireEvent.click(byId('adk-eval-exp-select-a1')!);
    fireEvent.click(byId('adk-eval-exp-select-a2')!);
    fireEvent.click(byId('adk-eval-exp-compare')!);
    expect(params().get('exp')?.split(',').sort()).toEqual(['a1', 'a2']);
  });

  it('draws the kept list at once and refreshes it', async () => {
    const ann = { origin: window.location.origin, email: 'ann@example.com' };
    await saveKeptEvalRuns(ann, 'hub_agent', undefined, listOf([runDoc('old')]));
    const listEvalRuns = vi.fn(() => new Promise<EvalRunListDoc>(() => undefined));
    const getSession = vi.fn(() => Promise.resolve({ schema: 'hub-session/v1', host: 'remote', signed_in: true, email: ann.email, capabilities: { cloud_writes: true } }));
    testHubClient = createFakeHubClient({ transport: 'http', listEvalRuns, getSession } as unknown as Partial<HubClient>);
    renderAt('app=hub_agent');
    await waitFor(() => expect(byId('adk-eval-exp-row-old')).toBeTruthy());
    // The read shows on the refresh button (busy, its tooltip says Refreshing), never as a label.
    expect(byId('adk-eval-runs-hub-refresh')?.getAttribute('aria-disabled')).toBe('true');
    expect(screen.queryByText(/Updated/)).toBeNull();
  });

  it('narrows the active dataset\'s runs by a search in the URL, on name or batch', async () => {
    hub();
    renderAt('app=hub_agent&datasetName=smoke&q=smok');
    await waitFor(() => expect(runRows()).toHaveLength(1));
    expect(byId('adk-eval-exp-row-s1')).toBeTruthy();
    cleanup();
    renderAt('app=hub_agent&q=retrieval');
    await waitFor(() => expect(runRows()).toHaveLength(1));
    expect(byId('adk-eval-exp-row-a3')).toBeTruthy();
  });
});

describe('An old ?experiment= folder link', () => {
  it('becomes the dataset filter for a dataset\'s default folder', async () => {
    hub();
    renderAt('app=hub_agent&experiment=billing');
    await waitFor(() => expect(params().get('datasetName')).toBe('billing'));
    expect(params().get('experiment')).toBeNull();
    await waitFor(() => expect(runRows()).toHaveLength(3));
  });

  it('becomes the batch filter for a named folder', async () => {
    hub();
    renderAt('app=hub_agent&experiment=retrieval-fix&experimentDataset=billing');
    await waitFor(() => expect(params().get('batch')).toBe('retrieval-fix'));
    expect(params().get('experimentDataset')).toBeNull();
    expect(await screen.findByRole('heading', { level: 1, name: 'Evaluations' })).toBeTruthy();
    expect(runRows()).toHaveLength(1);
    expect(screen.getByText('candidate a3')).toBeTruthy();
  });

  it('opens on the default dataset for a name that matches none', async () => {
    hub();
    renderAt('app=hub_agent&experiment=nope');
    await waitFor(() => expect(params().get('experiment')).toBeNull());
    expect(screen.getByRole('heading', { level: 1, name: 'Evaluations' })).toBeTruthy();
    await waitFor(() => expect(runRows()).toHaveLength(3));
  });
});

describe('A dataset\'s runs table', () => {
  it('filters score, cost, tokens and the start day from their column heads ([table treatment])', async () => {
    hub();
    renderAt('app=hub_agent&datasetName=billing');
    await waitFor(() => expect(runRows()).toHaveLength(3));
    const scoreFilterBtn = document.querySelector<HTMLButtonElement>('[id^="adk-eval-exp-table-billing-filter-metric:"]')!;
    expect(scoreFilterBtn.closest('th')).toBeTruthy();
    for (const key of ['cost', 'started']) expect(byId(`adk-eval-exp-table-billing-filter-${key}`)?.closest('th')).toBeTruthy();
    fireEvent.click(scoreFilterBtn);
    const float = await screen.findByRole('dialog', { name: /Score filter/ });
    fireEvent.change(within(float).getByLabelText(/Lowest Score/), { target: { value: '0.5' } });
    await waitFor(() => expect(params().get('score')).toBe('0.5..'));
    expect(scoreFilterBtn.getAttribute('aria-label')).toBe('Filter by Score: 0.5 or more');
    fireEvent.keyDown(within(float).getByLabelText(/Lowest Score/), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog', { name: /Score filter/ })).toBeNull());
  });

  it('lists its runs in today\'s table, with no select-all checkbox, showing Compare in the table selection row once rows are checked', async () => {
    hub();
    renderAt('app=hub_agent&datasetName=billing');
    await waitFor(() => expect(runRows()).toHaveLength(3));
    // The table's header names its rows.
    expect(byId('adk-eval-exp-set-billing-title')?.textContent).toBe(ADK_EXP_RUNS_TITLE);
    expect(document.querySelector('thead input[type="checkbox"]')).toBeNull();
    expect(byId('adk-eval-exp-compare')).toBeNull();
    expect(byId('adk-eval-runs-hub-refresh')).toBeTruthy();
    // The total sits in the table header, no count line or filter toolbar above the table.
    expect(byId('adk-eval-exp-set-billing-count')?.textContent).toBe('33 runs');
    expect(byId('adk-eval-exp-count')).toBeNull();
    expect(byId('adk-eval-exp-filter-dataset')).toBeNull();
    expect(byId('adk-eval-exp-filter-harness')).toBeNull();
    expect(byId('adk-eval-exp-filter-more')).toBeNull();
    // Default columns hide constant/empty fields (Model, Harness, Errors) and keep Batch (present) + Status, Score, Cost, Started.
    expect(byId('adk-eval-exp-table-billing-filter-batch')?.closest('th')).toBeTruthy();
    expect(byId('adk-eval-exp-table-billing-filter-model')).toBeNull();
    expect(byId('adk-eval-exp-table-billing-filter-status')?.closest('th')).toBeTruthy();
    expect(byId('adk-eval-exp-table-billing-filter-run-harness')).toBeNull();
    expect(byId('adk-eval-exp-edit-cols')).toBeTruthy();
    for (const r of runRows()) expect(r.querySelector('[style*="font-family"]')).toBeNull();
    for (const r of runRows()) fireEvent.click(r.querySelector('input[type="checkbox"]')!);
    expect(byId('adk-eval-exp-compare')).toBeTruthy();
    fireEvent.click(byId('adk-eval-exp-bulk-billing-clear')!);
    await waitFor(() => expect(byId('adk-eval-exp-compare')).toBeNull());
  });

  it('shows conditional columns (Model, Harness, Dataset version, Status, Errors) automatically when rows differ, and keeps custom Edit columns picks', async () => {
    window.localStorage.clear();
    hub([
      runDoc('c1', {
        created_at: '2026-09-01T00:00:00Z',
        agent: { name: 'hub_agent', framework: 'coding-agent', model: 'gemini-a' },
        dataset: { id: 'billing', name: 'billing', version: 'v1' },
        state: 'COMPLETED',
        counts: { total: 2, passed: 2, failed: 0, errored: 0, infra_excluded: 0 },
      }),
      runDoc('c2', {
        created_at: '2026-09-02T00:00:00Z',
        agent: { name: 'hub_agent', framework: 'claude', model: 'gemini-b' },
        dataset: { id: 'billing', name: 'billing', version: 'v2' },
        state: 'RUNNING',
        counts: { total: 2, passed: 0, failed: 1, errored: 1, infra_excluded: 0 },
      }),
    ]);
    renderAt('app=hub_agent&datasetName=billing');
    await waitFor(() => expect(runRows()).toHaveLength(2));
    for (const key of ['version', 'run-harness', 'model', 'status']) {
      expect(byId(`adk-eval-exp-table-billing-filter-${key}`)?.closest('th')).toBeTruthy();
    }
    expect(byId('adk-eval-exp-table-billing-sort-errors')?.closest('th')).toBeTruthy();
    // Batch is absent on both rows so it stays hidden.
    expect(byId('adk-eval-exp-table-billing-filter-batch')).toBeNull();

    // Custom picks in Edit columns show even when a column is constant across rows.
    cleanup();
    hub();
    renderAt('app=hub_agent&datasetName=billing');
    await waitFor(() => expect(runRows()).toHaveLength(3));
    expect(byId('adk-eval-exp-table-billing-filter-model')).toBeNull();
    fireEvent.click(byId('adk-eval-exp-edit-cols')!);
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Model' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(byId('adk-eval-exp-table-billing-filter-model')?.closest('th')).toBeTruthy());
    window.localStorage.clear();
  });

  it('goes back from one case across runs (?task=) to the runs it was opened from', async () => {
    hub(RUNS, [caseDoc('fix-git')]);
    renderAt('app=hub_agent&datasetName=billing&task=fix-git');
    await waitFor(() => expect(byId('adk-eval-exp-task-summary')).toBeTruthy());
    fireEvent.click(byId(ACC_BREADCRUMB_BACK_ID)!);
    await waitFor(() => expect(params().get('task')).toBeNull());
    expect(params().get('datasetName')).toBe('billing');
    expect(await screen.findByRole('heading', { level: 1, name: 'Evaluations' })).toBeTruthy();
    await waitFor(() => expect(runRows()).toHaveLength(3));
  });

  it('goes back from a run opened at a case across runs to All runs', async () => {
    hub(RUNS, [caseDoc('fix-git')]);
    renderAt('app=hub_agent&task=fix-git');
    const taskRow = await waitFor(() => { const r = byId('adk-eval-exp-task-row-a3'); expect(r).toBeTruthy(); return r!; });
    // The runs' header names its rows, never the case the page title names.
    expect(byId('adk-eval-exp-task-runs-title')?.textContent).toBe(ADK_EXP_RUNS_TITLE);
    fireEvent.click(taskRow);
    await waitFor(() => expect(params().get('exp')).toBe('a3'));
    // The case page first, then the run's cases, then All runs.
    expect(params().get('case')).toBe('fix-git');
    fireEvent.click(await waitFor(() => { const b = byId(ACC_BREADCRUMB_BACK_ID); expect(b).toBeTruthy(); return b!; }));
    await waitFor(() => expect(params().get('case')).toBeNull());
    fireEvent.click(byId(ACC_BREADCRUMB_BACK_ID)!);
    await waitFor(() => expect(params().get('exp')).toBeNull());
    expect(await screen.findByRole('heading', { level: 1, name: 'Evaluations' })).toBeTruthy();
  });

  it('opens a run from a batch\'s runs, and Back returns to Evaluations with the batch filter kept', async () => {
    hub();
    renderAt('app=hub_agent&batch=retrieval-fix');
    await waitFor(() => expect(runRows()).toHaveLength(1));
    fireEvent.click(byId('adk-eval-exp-row-a3')!);
    expect(params().get('exp')).toBe('a3');
    expect(params().get('batch')).toBe('retrieval-fix');
    await waitFor(() => expect(byId(ACC_BREADCRUMB_BACK_ID)).toBeTruthy());
    fireEvent.click(byId(ACC_BREADCRUMB_BACK_ID)!);
    await waitFor(() => expect(params().get('exp')).toBeNull());
    expect(params().get('batch')).toBe('retrieval-fix');
    expect(await screen.findByRole('heading', { level: 1, name: 'Evaluations' })).toBeTruthy();
  });
});

describe('The old ?exp= link', () => {
  it('opens that run, and its Back goes to All runs', async () => {
    hub();
    renderAt('app=hub_agent&exp=a3&base=a3');
    expect(await screen.findByRole('heading', { level: 1, name: 'candidate a3' })).toBeTruthy();
    await waitFor(() => expect(byId(ACC_BREADCRUMB_BACK_ID)).toBeTruthy());
    fireEvent.click(byId(ACC_BREADCRUMB_BACK_ID)!);
    await waitFor(() => expect(params().get('exp')).toBeNull());
    expect(params().get('experiment')).toBeNull();
    expect(await screen.findByRole('heading', { level: 1, name: 'Evaluations' })).toBeTruthy();
  });

  it('draws no About menu on a run detail page', async () => {
    hub();
    renderAt('app=hub_agent&exp=a3&base=a3');
    await screen.findByRole('heading', { level: 1, name: 'candidate a3' });
    await act(async () => undefined);
    expect(within(document.body).queryByText('Harbor job')).toBeNull();
    expect(byId('adk-eval-runs-more')).toBeNull();
  });
});

describe('ExperimentsList Key metrics inline editing', () => {
  it('adds the 5th KPI (Trials) via the tail Ghost Card and reverts on Cancel back to the 4 default KPIs', async () => {
    window.localStorage.clear();
    hub(
      RUNS.map((r) => ({
        ...r,
        usage: { duration_seconds: 10, timed_trials: 2 },
      })),
    );
    renderAt('app=hub_agent&experiment=billing');
    await waitFor(() => expect(document.querySelectorAll('#adk-eval-exp-kpis [data-acc-status-item]').length).toBe(4));

    fireEvent.click(byId('adk-eval-exp-kpis-edit')!);
    expect(byId('adk-eval-exp-kpis-cancel')).toBeTruthy();
    expect(byId('adk-eval-exp-kpis-save')).toBeTruthy();
    expect(byId('adk-eval-exp-kpis-reset')).toBeNull();

    // Add the 5th KPI (Trials) via the tail Ghost Card catalog menu, then Cancel to revert to the 4 defaults.
    fireEvent.click(byId('adk-eval-exp-kpis-ghost-card')!);
    const trialsItem = await waitFor(() => {
      const el = byId('adk-eval-exp-kpis-add-catalog-trials');
      expect(el).toBeTruthy();
      return el!;
    });
    fireEvent.click(trialsItem);
    await waitFor(() => expect(document.querySelectorAll('#adk-eval-exp-kpis [data-acc-status-item]').length).toBe(5));

    fireEvent.click(byId('adk-eval-exp-kpis-cancel')!);
    await waitFor(() => expect(byId('adk-eval-exp-kpis-save')).toBeNull());
    expect(document.querySelectorAll('#adk-eval-exp-kpis [data-acc-status-item]').length).toBe(4);
  });
});

describe('ExperimentsList Key metrics: clean title and run detail on hover ([kpi scope on hover])', () => {
  it('titles the section Key metrics beside Edit, and names the latest run as every card hover card subtitle', async () => {
    window.localStorage.clear();
    hub(
      RUNS.map((r) => ({
        ...r,
        usage: { duration_seconds: 10, timed_trials: 2 },
      })),
    );
    renderAt('app=hub_agent&experiment=billing');
    await waitFor(() => expect(document.querySelectorAll('#adk-eval-exp-kpis [data-acc-status-item]').length).toBe(4));
    const row = document.querySelector('#adk-eval-exp-kpis [data-section-title-row]')!;
    expect(row.querySelector('h2, h3')?.textContent).toBe(ACC_EVAL_KM_TITLE);
    expect(row.children).toHaveLength(2);
    const cards = [...document.querySelectorAll<HTMLElement>('#adk-eval-exp-kpis [data-acc-status-item]')];
    expect(cards).toHaveLength(4);
    for (const card of cards) {
      const trigger = card.querySelector<HTMLElement>('[data-acc-status-hover-trigger="figure"]')!;
      fireEvent.pointerEnter(trigger, { pointerType: 'mouse' });
      const hover = document.querySelector('[data-acc-status-hovercard]')!;
      expect(hover.querySelector('[data-hover-title]')?.textContent).toBe(card.querySelector('[data-acc-status-head] > span')?.textContent);
      expect(hover.querySelector('[data-hover-meta]')?.textContent).toBe('Latest run: candidate a3');
      fireEvent.pointerLeave(trigger);
      await waitFor(() => expect(document.querySelector('[data-acc-status-hovercard]')).toBeNull());
    }
  });
});

describe('Evaluation runs list polish (#1900)', () => {
  it('shows Time / trial in Key metrics from the run list usage duration without fetching trials', async () => {
    window.localStorage.clear();
    const listOnly = runDoc('timed-1', {
      dataset: { id: 'holdout', name: 'holdout' },
      counts: { total: 6, passed: 5, failed: 0, errored: 1, infra_excluded: 0 },
      usage: { input_tokens: 1000, output_tokens: 200, cost_usd: 0.06, duration_seconds: 139.005, timed_trials: 5 },
    });
    const client = hub([listOnly]);
    renderAt('app=hub_agent&experiment=holdout');
    // 139.005 s across 5 completed non-errored trials = 27.80 s -> 28 s (crashed trial excluded from denominator).
    await waitFor(() => expect(byId('adk-eval-exp-kpi-duration')?.textContent).toContain('28 s'));
    expect(client.getEvalRun).not.toHaveBeenCalled();
  });

  it('omits the Time per completed trial tile when no run measured duration', async () => {
    window.localStorage.clear();
    const unmeasured = runDoc('untimed-1', {
      dataset: { id: 'holdout', name: 'holdout' },
      counts: { total: 4, passed: 3, failed: 1, errored: 0, infra_excluded: 0 },
      usage: { input_tokens: 1000, output_tokens: 200, cost_usd: 0.04 },
    });
    hub([unmeasured]);
    renderAt('app=hub_agent&datasetName=holdout');
    await waitFor(() => expect(document.querySelector('[id^="adk-eval-exp-kpi-metric."]')).toBeTruthy());
    expect(byId('adk-eval-exp-kpi-cost')).toBeTruthy();
    expect(byId('adk-eval-exp-kpi-errors')).toBeTruthy();
    expect(byId('adk-eval-exp-kpi-duration')).toBeNull();
  });

  it('omits ScoreBar and formats units for unbounded token_usage and latency metrics via evalMetricDisplay', async () => {
    window.localStorage.clear();
    const r1 = runDoc('tok-1', {
      dataset: { id: 'pirate', name: 'pirate' },
      metrics: [
        { name: 'token_usage', producer: 'DETERMINISTIC_RULE', direction: 'lower', unit: 'tokens', mean: 1952.5 },
        { name: 'latency_s', producer: 'DETERMINISTIC_RULE', direction: 'lower', unit: 's', mean: 8.57 },
      ],
    });
    const r2 = runDoc('tok-2', {
      dataset: { id: 'pirate', name: 'pirate' },
      metrics: [
        { name: 'token_usage', producer: 'DETERMINISTIC_RULE', direction: 'lower', unit: 'tokens', mean: 2344.03 },
        { name: 'latency_s', producer: 'DETERMINISTIC_RULE', direction: 'lower', unit: 's', mean: 12.1 },
      ],
    });
    hub([r1, r2]);
    renderAt('app=hub_agent&experiment=pirate');
    await waitFor(() => expect(document.body.textContent).toContain('1,953'));
    const numSpan = [...document.querySelectorAll('td span')].find((el) => el.textContent === '1,953')!;
    expect(numSpan.closest('td')!.className).toContain('tabular-nums');
    expect(numSpan.closest('td')!.querySelector('[data-viz="score-bar"]')).toBeNull();
  });

  it('filters by pass/fail/inconclusive verdicts and sorts the Status column via runStatusSortRank', async () => {
    window.localStorage.clear();
    const passRun = runDoc('v-pass', { dataset: { id: 'pirate', name: 'pirate' }, verdict: 'PASS' });
    const failRun = runDoc('v-fail', { dataset: { id: 'pirate', name: 'pirate' }, verdict: 'FAIL' });
    const incRun = runDoc('v-inc', { dataset: { id: 'pirate', name: 'pirate' }, verdict: 'INCONCLUSIVE' });
    hub([passRun, failRun, incRun]);
    renderAt('app=hub_agent&experiment=pirate&status=fail');
    await waitFor(() => expect(document.querySelector('[data-run-verdict="FAIL"]')).toBeTruthy());
    expect(document.querySelector('[data-run-verdict="PASS"]')).toBeNull();
    expect(document.querySelector('[data-run-verdict="INCONCLUSIVE"]')).toBeNull();

    cleanup();
    renderAt('app=hub_agent&experiment=pirate&status=inconclusive');
    await waitFor(() => expect(document.querySelector('[data-run-verdict="INCONCLUSIVE"]')).toBeTruthy());
    expect(document.querySelector('[data-run-verdict="PASS"]')).toBeNull();
    expect(document.querySelector('[data-run-verdict="FAIL"]')).toBeNull();

    cleanup();
    renderAt('app=hub_agent&experiment=pirate');
    await waitFor(() => expect(document.querySelector('[data-run-verdict="FAIL"]')).toBeTruthy());
    const statusSortBtn = document.querySelector<HTMLButtonElement>('#adk-eval-exp-table-pirate-sort-status');
    expect(statusSortBtn).toBeTruthy();
    fireEvent.click(statusSortBtn!);
    await waitFor(() => {
      const verdicts = [...document.querySelectorAll('#adk-eval-exp-table-pirate tbody [data-run-verdict]')].map((el) =>
        el.getAttribute('data-run-verdict'),
      );
      expect(verdicts).toEqual(['FAIL', 'INCONCLUSIVE', 'PASS']);
    });
  });

  it('renders 64-char sha256 dataset versions as short 7-hex hashes without sha256 prefix and full digest in kit tooltip', async () => {
    window.localStorage.clear();
    const v1 = `sha256:${'a'.repeat(64)}`;
    const v2 = `sha256:${'b'.repeat(64)}`;
    hub([
      runDoc('v1', { dataset: { id: 'pirate', name: 'pirate', version: v1 } }),
      runDoc('v2', { dataset: { id: 'pirate', name: 'pirate', version: v2 } }),
    ]);
    renderAt('app=hub_agent&experiment=pirate');
    await waitFor(() => expect(document.body.textContent).toContain('a'.repeat(7)));
    const versionEl = document.querySelector<HTMLElement>(`[data-dataset-version="${v1}"]`)!;
    expect(versionEl).toBeTruthy();
    expect(versionEl.textContent).toBe('a'.repeat(7));
    expect(versionEl.getAttribute('title')).toBeNull();
    fireEvent.mouseEnter(versionEl);
    await waitFor(() => expect(document.querySelector('[role="tooltip"]')?.textContent).toBe(v1));
    expect(shortDatasetVersion('sha256:c618e6')).toBe('sha256:c618e6');
    expect(shortDatasetVersion('abcdef0123456789')).toBe('abcdef0');

    cleanup();
    render(<DatasetVersionText version={v1} currentVersion={v1} />);
    const currentEl = document.querySelector<HTMLElement>(`[data-dataset-version="${v1}"]`)!;
    expect(currentEl.textContent).toBe(`Current (${'a'.repeat(7)})`);
    fireEvent.mouseEnter(currentEl);
    await waitFor(() => expect(document.querySelector('[role="tooltip"]')?.textContent).toBe(v1));
  });

  it('shows declared dataset display names in the Dataset picker with dataset id in tooltip when they differ', async () => {
    window.localStorage.clear();
    hub([
      runDoc('r-bench', {
        created_at: '2026-11-27T05:32:04Z',
        dataset: { id: 'pirate-bench', name: 'Pirate Voice Benchmark' },
      }),
      runDoc('r-holdout', {
        created_at: '2026-11-27T05:37:34Z',
        dataset: { id: 'pirate-holdout', name: 'Pirate Holdout Set' },
      }),
    ]);
    renderAt('app=hub_agent&datasetName=pirate-bench');
    const picker = await waitFor(() => {
      const el = byId('adk-eval-exp-dataset');
      expect(el).toBeTruthy();
      return el!;
    });
    expect(picker.textContent).toContain('Pirate Voice Benchmark');
    expect(picker.textContent).not.toContain('pirate-bench');
    fireEvent.mouseEnter(picker.parentElement!);
    await waitFor(() => expect(document.querySelector('[role="tooltip"]')?.textContent).toBe('pirate-bench'));
  });

  it('shows wire FAIL/PASS verdicts in Status column, 0% in Errors KPI when measured, and picks older run as Baseline on Compare (round 4)', async () => {
    window.localStorage.clear();
    const olderPass = runDoc('r-old', {
      created_at: '2026-11-27T09:10:00Z',
      verdict: 'PASS',
      dataset: { id: 'pirate_holdout', name: 'Pirate Holdout Suite', version: 'sha256:9f72ec4f3814' },
      counts: { total: 8, passed: 8, failed: 0, errored: 0, infra_excluded: 0, cases_total: 4, cases_passed: 4, cases_failed: 0 },
      error_rate: 0,
    });
    const newerFail = runDoc('r-new', {
      created_at: '2026-11-27T09:28:42Z',
      verdict: 'FAIL',
      dataset: { id: 'pirate_holdout', name: 'Pirate Holdout Suite', version: 'sha256:9f72ec4f3814' },
      counts: { total: 8, passed: 6, failed: 2, errored: 0, infra_excluded: 0, cases_total: 4, cases_passed: 3, cases_failed: 1 },
      error_rate: 0,
    });
    hub([newerFail, olderPass]);
    renderAt('app=hub_agent&datasetName=pirate_holdout');

    // Status column auto-shows when a run failed, displaying Fail and Pass verdicts.
    await waitFor(() => expect(document.querySelector('[data-run-verdict="FAIL"]')).toBeTruthy());
    expect(document.querySelector('[data-run-verdict="FAIL"]')?.textContent).toBe('Fail');
    expect(document.querySelector('[data-run-verdict="PASS"]')?.textContent).toBe('Pass');

    // Errors KPI shows 0% (not –) when measured with 0 errors.
    expect(byId('adk-eval-exp-kpi-errors')?.textContent).toContain('0%');

    // Checking both runs (newer first in table) opens Compare with the OLDER run as Baseline.
    const boxes = screen.getAllByRole('checkbox');
    fireEvent.click(boxes[0]);
    fireEvent.click(boxes[1]);
    fireEvent.click(await screen.findByRole('button', { name: 'Compare' }));
    await waitFor(() => expect(params().get('base')).toBe('r-old'));
    expect(params().get('exp')).toBe('r-old,r-new');
  });

  it('keeps Key metrics scoped to the latest errored run without borrowing an older run score (P5)', async () => {
    window.localStorage.clear();
    const olderPass = runDoc('r-pass', {
      created_at: '2026-11-27T22:55:12Z',
      verdict: 'PASS',
      dataset: { id: 'basic-dataset', name: 'basic-dataset' },
      metrics: [{ name: 'pirate_voice_and_accuracy', producer: 'EVALUATOR_MODEL', mean: 1.0, pass_rate: 1.0 }],
      counts: { total: 2, passed: 2, failed: 0, errored: 0, infra_excluded: 0 },
      usage: { input_tokens: 1000, output_tokens: 200, cost_usd: 0.024, duration_seconds: 12.6, timed_trials: 2 },
      error_rate: 0,
    });
    const latestErr = runDoc('r-err', {
      created_at: '2026-11-27T22:56:25Z',
      verdict: 'FAIL',
      dataset: { id: 'basic-dataset', name: 'basic-dataset' },
      metrics: [{ name: 'pirate_voice_and_accuracy', producer: 'EVALUATOR_MODEL', mean: null, pass_rate: null }],
      counts: { total: 2, passed: 0, failed: 0, errored: 2, infra_excluded: 0 },
      usage: { input_tokens: 0, output_tokens: 0, cost_usd: null, duration_seconds: 0.004, timed_trials: 2 },
      error_rate: 1.0,
    });
    hub([latestErr, olderPass]);
    renderAt('app=hub_agent&datasetName=basic-dataset');
    await waitFor(() => expect(byId('adk-eval-exp-kpi-errors')?.textContent).toContain('100%'));

    // Score and Cost cards describe latestErr (– Not measured), never borrowing olderPass's 1.00 or $0.012.
    const scoreCard = byId('adk-eval-exp-kpi-metric.pirate_voice_and_accuracy')!;
    expect(scoreCard.textContent).toContain('pirate_voice_and_accuracy');
    expect(scoreCard.textContent).toContain('–');
    expect(scoreCard.textContent).toContain('Not measured');
    expect(scoreCard.textContent).not.toContain('1.00');

    const costCard = byId('adk-eval-exp-kpi-cost')!;
    expect(costCard.textContent).toContain('–');
    expect(costCard.textContent).toContain('Not measured');
    expect(costCard.textContent).not.toContain('$0.012');

    // Hover subtitle on Score card names the same latest run as Errors.
    const scoreTrigger = scoreCard.querySelector<HTMLElement>('[data-acc-status-hover-trigger="figure"]')!;
    fireEvent.pointerEnter(scoreTrigger, { pointerType: 'mouse' });
    const hover = document.querySelector('[data-acc-status-hovercard]')!;
    expect(hover.querySelector('[data-hover-meta]')?.textContent).toBe('Latest run: candidate r-err');
    fireEvent.pointerLeave(scoreTrigger);
  });

  it('fits optional Model, Dataset version and Errors columns with squeeze so Cost / trial and Started stay in view (P6)', async () => {
    const { fitAccColumns } = await import('../../../../ui/shared/table/tableColumns.ts');
    // Simulates the 1440px Evaluations table room (~1096px) with long run names, long headline metric, Model and Errors.
    const specs = [
      { key: 'select', fixed: 44 },
      { key: 'experiment', fill: true, floor: 160 },
      { key: 'model', shrink: true },
      { key: 'status' },
      { key: 'score' },
      { key: 'errors' },
      { key: 'cost' },
      { key: 'started' },
    ];
    const measured = {
      content: { select: 44, experiment: 315, model: 108, status: 88, score: 245, errors: 62, cost: 115, started: 106 },
      head: { select: 0, experiment: 80, model: 78, status: 88, score: 245, errors: 62, cost: 115, started: 95 },
    };
    const fit = fitAccColumns(specs, measured, 1096, { squeeze: true });
    const total = fit.shown.reduce((sum, k) => sum + fit.widths[k], 0);
    expect(total).toBeLessThanOrEqual(1096.5);
    expect(fit.widths.cost).toBeGreaterThanOrEqual(115);
    expect(fit.widths.started).toBeGreaterThanOrEqual(106);
  });

  it('matches the Finished status filter strictly to completed runs without a verdict (never Pass, Fail, or crashed runs)', async () => {
    window.localStorage.clear();
    const passRun = runDoc('s-pass', { state: 'COMPLETED', verdict: 'PASS', dataset: { id: 'holdout', name: 'holdout' } });
    const scoreFailRun = runDoc('s-fail', { state: 'COMPLETED', verdict: 'FAIL', dataset: { id: 'holdout', name: 'holdout' } });
    const finishedRun = runDoc('s-finished', { state: 'COMPLETED', dataset: { id: 'holdout', name: 'holdout' } });
    const crashedRun = runDoc('s-crash', {
      state: 'FAILED',
      verdict: 'FAIL',
      dataset: { id: 'holdout', name: 'holdout' },
      counts: { total: 5, passed: 0, failed: 0, errored: 5, infra_excluded: 0 },
      error_rate: 1,
    });
    hub([crashedRun, finishedRun, scoreFailRun, passRun]);
    renderAt('app=hub_agent&datasetName=holdout');
    await waitFor(() => expect(document.getElementById('adk-eval-exp-table-holdout-filter-status')).toBeTruthy());

    // Status filter counts match the displayed status words: Fail=1, Errored=1, Pass=1, Finished=1, With errors=1.
    fireEvent.click(document.getElementById('adk-eval-exp-table-holdout-filter-status')!);
    const menu = await screen.findByRole('menu');
    const items = [...menu.querySelectorAll('[role="menuitemcheckbox"]')].map((el) => el.textContent?.replace(/\s+/g, ' ').trim());
    expect(items).toContain('Fail1');
    expect(items).toContain('Errored1');
    expect(items).toContain('Pass1');
    expect(items).toContain('Finished1');
    expect(items).toContain('With errors1');

    // Filtering by Finished shows only the unjudged completed run (never Pass, Fail, or crashed).
    cleanup();
    renderAt('app=hub_agent&datasetName=holdout&status=finished');
    await waitFor(() => expect(document.getElementById('adk-eval-exp-row-s-finished')).toBeTruthy());
    expect(document.getElementById('adk-eval-exp-row-s-pass')).toBeNull();
    expect(document.getElementById('adk-eval-exp-row-s-fail')).toBeNull();
    expect(document.getElementById('adk-eval-exp-row-s-crash')).toBeNull();
  });

  it('ranks passing runs above failing/half-crash runs, never labels a FAIL/errored run Best, and renders dash for unscored Vs best (r10 #3)', async () => {
    window.localStorage.clear();
    window.localStorage.setItem('acc.evalRuns.cols', JSON.stringify(['status', 'score', 'vs-best', 'errors', 'cost', 'started']));
    const passOld = runDoc('r-pass-old', {
      created_at: '2026-11-28T07:07:21Z',
      verdict: 'PASS',
      dataset: { id: 'pirate_bench', name: 'Pirate Voice Benchmark' },
      metrics: [{ name: 'quality', producer: 'EVALUATOR_MODEL', mean: 1.0, pass_rate: 1.0 }],
      counts: { total: 12, passed: 12, failed: 0, errored: 0, infra_excluded: 0 },
    });
    const passNew = runDoc('r-pass-new', {
      created_at: '2026-11-28T07:16:00Z',
      verdict: 'PASS',
      dataset: { id: 'pirate_bench', name: 'Pirate Voice Benchmark' },
      metrics: [{ name: 'quality', producer: 'EVALUATOR_MODEL', mean: 1.0, pass_rate: 1.0 }],
      counts: { total: 12, passed: 12, failed: 0, errored: 0, infra_excluded: 0 },
    });
    const scoreFail = runDoc('r-score-fail', {
      created_at: '2026-11-28T07:20:23Z',
      verdict: 'FAIL',
      dataset: { id: 'pirate_bench', name: 'Pirate Voice Benchmark' },
      metrics: [{ name: 'quality', producer: 'EVALUATOR_MODEL', mean: 0.25, pass_rate: 0 }],
      counts: { total: 12, passed: 0, failed: 12, errored: 0, infra_excluded: 0 },
    });
    const halfCrash = runDoc('r-half-crash', {
      created_at: '2026-11-28T07:24:21Z',
      verdict: 'FAIL',
      dataset: { id: 'pirate_bench', name: 'Pirate Voice Benchmark' },
      metrics: [{ name: 'quality', producer: 'EVALUATOR_MODEL', mean: 1.0, pass_rate: 1.0 }],
      counts: { total: 12, passed: 6, failed: 0, errored: 6, agent_errors: 6, infra_excluded: 0 },
    });
    const allCrash = runDoc('r-all-crash', {
      created_at: '2026-11-28T07:25:09Z',
      state: 'FAILED',
      verdict: 'FAIL',
      dataset: { id: 'pirate_bench', name: 'Pirate Voice Benchmark' },
      metrics: [{ name: 'quality', producer: 'EVALUATOR_MODEL', mean: null, pass_rate: null }],
      counts: { total: 12, passed: 0, failed: 0, errored: 12, agent_errors: 12, infra_excluded: 0 },
    });
    hub([allCrash, halfCrash, scoreFail, passNew, passOld]);
    renderAt('app=hub_agent&datasetName=pirate_bench&headline=quality');
    await waitFor(() => expect(document.querySelectorAll('tr[id^="adk-eval-exp-row-"]').length).toBe(5));

    const rows = [...document.querySelectorAll<HTMLTableRowElement>('tr[id^="adk-eval-exp-row-"]')];
    expect(rows.map((r) => r.id.replace('adk-eval-exp-row-', '').split('@')[0])).toEqual([
      'r-pass-new',
      'r-pass-old',
      'r-half-crash',
      'r-score-fail',
      'r-all-crash',
    ]);
    // Vs best column is index 4 (checkbox, candidate, status, score, vs-best).
    const vsBest = (r: HTMLTableRowElement) => r.querySelectorAll('td')[4]?.textContent?.trim();
    expect(vsBest(rows[0])).toBe('Best');
    expect(vsBest(rows[1])).toBe('Best');
    expect(vsBest(rows[2])).toBe('–');
    expect(vsBest(rows[3])).toContain('0.75');
    expect(vsBest(rows[4])).toBe('–');
  });

  it('treats a state=FAILED run without a wire verdict as Errored (run state, not Fail verdict) in RunStatus and Errored filter', async () => {
    window.localStorage.clear();
    const passRun = runDoc('nf-pass', { state: 'COMPLETED', verdict: 'PASS', dataset: { id: 'holdout', name: 'holdout' } });
    const failedNoVerdict = runDoc('nf-crash', {
      state: 'FAILED',
      verdict: undefined,
      dataset: { id: 'holdout', name: 'holdout' },
      counts: { total: 3, passed: 0, failed: 0, errored: 3, infra_excluded: 0 },
      error_rate: 1,
    });
    hub([failedNoVerdict, passRun]);
    renderAt('app=hub_agent&datasetName=holdout');
    await waitFor(() => expect(document.getElementById('adk-eval-exp-row-nf-crash')).toBeTruthy());

    // RunStatus renders "Errored" (run state, never "Fail" verdict or "Finished").
    const crashRow = document.getElementById('adk-eval-exp-row-nf-crash')!;
    expect(crashRow.querySelector('[data-run-status="errored"]')?.textContent).toBe('Errored');
    expect(crashRow.querySelector('[data-run-verdict]')).toBeNull();

    // Status filter counts Errored=1 and Pass=1 (0 Fail, 0 Finished).
    fireEvent.click(document.getElementById('adk-eval-exp-table-holdout-filter-status')!);
    const menu = await screen.findByRole('menu');
    const items = [...menu.querySelectorAll('[role="menuitemcheckbox"]')].map((el) => el.textContent?.replace(/\s+/g, ' ').trim());
    expect(items).toContain('Errored1');
    expect(items).toContain('Pass1');
    expect(items.some((s) => s.startsWith('Fail'))).toBe(false);
    expect(items.some((s) => s.startsWith('Finished'))).toBe(false);

    // Filtering by status=errored keeps nf-crash and excludes nf-pass.
    cleanup();
    renderAt('app=hub_agent&datasetName=holdout&status=errored');
    await waitFor(() => expect(document.getElementById('adk-eval-exp-row-nf-crash')).toBeTruthy());
    expect(document.getElementById('adk-eval-exp-row-nf-pass')).toBeNull();
  });

  it('prefers Errored over a legacy FAIL verdict when state=FAILED and zero trials were graded', async () => {
    window.localStorage.clear();
    const legacyAllCrash = runDoc('legacy-crash', {
      state: 'FAILED',
      verdict: 'FAIL',
      dataset: { id: 'holdout', name: 'holdout' },
      counts: { total: 4, passed: 0, failed: 0, errored: 4, agent_errors: 4, graded: 0, infra_excluded: 0 },
      error_rate: 1,
    });
    hub([legacyAllCrash]);
    renderAt('app=hub_agent&datasetName=holdout');
    await waitFor(() => expect(document.getElementById('adk-eval-exp-row-legacy-crash')).toBeTruthy());
    const row = document.getElementById('adk-eval-exp-row-legacy-crash')!;
    expect(row.querySelector('[data-run-status="errored"]')?.textContent).toBe('Errored');
    expect(row.querySelector('[data-run-verdict]')).toBeNull();
  });

  it('surfaces judge errors on a no-verdict run as Errored with judge error count in the Errors column', async () => {
    window.localStorage.clear();
    const judgeErrRun = runDoc('judge-err', {
      state: 'COMPLETED',
      verdict: undefined,
      dataset: { id: 'holdout', name: 'holdout' },
      counts: { total: 4, passed: 0, failed: 0, errored: 0, judge_errors: 4, scored: 4, infra_excluded: 0 },
      error_rate: 0,
    });
    const okRun = runDoc('ok-run', {
      state: 'COMPLETED',
      verdict: undefined,
      dataset: { id: 'holdout', name: 'holdout' },
      counts: { total: 4, passed: 0, failed: 0, errored: 0, judge_errors: 0, scored: 4, infra_excluded: 0 },
      error_rate: 0,
    });
    hub([judgeErrRun, okRun]);
    renderAt('app=hub_agent&datasetName=holdout');
    await waitFor(() => expect(document.getElementById('adk-eval-exp-row-judge-err')).toBeTruthy());

    const row = document.getElementById('adk-eval-exp-row-judge-err')!;
    expect(row.querySelector('[data-run-status="errored"]')?.textContent).toBe('Errored');
    expect(row.querySelector('[data-run-verdict]')).toBeNull();
    expect(row.textContent).toContain('4 judge');

    fireEvent.click(document.getElementById('adk-eval-exp-table-holdout-filter-status')!);
    const menu = await screen.findByRole('menu');
    const items = [...menu.querySelectorAll('[role="menuitemcheckbox"]')].map((el) => el.textContent?.replace(/\s+/g, ' ').trim());
    expect(items).toContain('Errored1');
    expect(items).toContain('Finished1');
    expect(items).toContain('With errors1');
  });

  it('orders Evaluation runs above Saved experiments, formats custom scales with "/ max", and exposes metric descriptions in hover/column tooltips', async () => {
    window.localStorage.clear();
    const scaledRun = runDoc('scaled-1', {
      dataset: { id: 'holdout', name: 'holdout' },
      metrics: [{ name: 'clarity_rubric', mean: 1, scale: [1, 5] }],
    });
    testHubClient = createFakeHubClient({
      transport: 'http',
      listEvalRuns: async (agent: string) => ({
        schema: 'eval-runs-list/v1',
        agent,
        runs: [scaledRun],
        notes: [],
      }),
      listEvalMetrics: async () => ({
        schema: 'eval-metric-list/v1',
        metrics: [
          {
            name: 'clarity_rubric',
            kind: 'custom',
            execution: 'local',
            direction: 'higher',
            scale: [1, 5],
            description: 'Rates clarity from 1 (unclear) to 5 (crisp).',
          },
        ],
      }),
      listEvalExperiments: async (agent: string) => ({
        schema: 'eval-experiments-list/v1',
        agent,
        experiments: [
          {
            schema: 'eval-experiment/v1',
            experiment_id: 'saved-alpha',
            display_name: 'Saved Alpha',
            dataset_id: 'holdout',
            dataset_version: null,
            baseline_run_id: 'scaled-1',
            run_ids: ['scaled-1'],
            created_at: '2026-10-01T00:00:00Z',
            updated_at: '2026-10-01T00:00:00Z',
          },
        ],
        notes: [],
      }),
    } as unknown as Partial<HubClient>);

    renderAt('app=hub_agent&datasetName=holdout');
    await waitFor(() => expect(document.getElementById('adk-eval-exp-row-scaled-1')).toBeTruthy());
    await waitFor(() => expect(document.getElementById('adk-eval-exp-saved')).toBeTruthy());

    // Evaluation runs table precedes Saved experiments.
    const tableSection = document.getElementById('adk-eval-exp-set-holdout')!;
    const savedSection = document.getElementById('adk-eval-exp-saved')!;
    expect(tableSection.compareDocumentPosition(savedSection) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    // Non-[0, 1] scale formats as compact "1/5" in both Key metrics and table row.
    const scoreKpi = document.getElementById('adk-eval-exp-kpi-metric.clarity_rubric')!;
    expect(scoreKpi.textContent).toContain('1/5');
    expect(document.getElementById('adk-eval-exp-row-scaled-1')?.textContent).toContain('1/5');

    // Hovering Key metrics score card shows metric description and scale in StatusHover bullets.
    const scoreTrigger = scoreKpi.querySelector<HTMLElement>('[data-acc-status-hover-trigger="figure"]')!;
    fireEvent.pointerEnter(scoreTrigger, { pointerType: 'mouse' });
    await waitFor(() => expect(document.querySelector('[data-acc-status-hovercard]')).toBeTruthy());
    const hoverCard = document.querySelector('[data-acc-status-hovercard]')!;
    expect(hoverCard.textContent).toContain('Rates clarity from 1 (unclear) to 5 (crisp).');
    expect(hoverCard.textContent).toContain('Scale: 1 to 5');
    fireEvent.pointerLeave(scoreTrigger);

    // Column header renders metric description tooltip on hover.
    const clarityHeader = screen.getByRole('columnheader', { name: /clarity_rubric/ });
    fireEvent.mouseEnter(within(clarityHeader).getByRole('button', { name: /clarity_rubric/ }));
    await waitFor(() => expect(screen.getByRole('tooltip').textContent).toContain('Rates clarity from 1'));
  });

  it('drops local dataset-echo candidate prefixes, supports opt-in Run & Labels columns, and searches runId and user labels', async () => {
    window.localStorage.clear();
    hub([
      runDoc('run-echo-1', {
        display_name: 'billing',
        created_at: '2026-10-03T00:00:00Z',
        dataset: { id: 'billing', name: 'billing' },
        labels: { team: 'search', tier: 'gold' },
      }),
      runDoc('run-echo-2', {
        display_name: 'billing',
        created_at: '2026-10-02T00:00:00Z',
        dataset: { id: 'billing', name: 'billing' },
      }),
      runDoc('run-named-2', {
        display_name: 'router-v2',
        created_at: '2026-10-01T00:00:00Z',
        dataset: { id: 'billing', name: 'billing' },
        labels: { env: 'prod' },
      }),
    ]);
    renderAt('app=hub_agent&datasetName=billing');
    await waitFor(() => expect(runRows()).toHaveLength(3));

    // Dataset echo `<dataset>` across runs (`<dataset> (<run_id>)`) renders cleanly as `<run_id>`, while distinct display_name stays `router-v2`.
    const echoRow = byId('adk-eval-exp-row-run-echo-1')!;
    expect(echoRow.getAttribute('aria-label')).toBe('run-echo-1');
    expect(byId('adk-eval-exp-row-run-echo-2')?.getAttribute('aria-label')).toBe('run-echo-2');
    expect(byId('adk-eval-exp-row-run-named-2')?.getAttribute('aria-label')).toBe('router-v2');

    // Run and Labels columns are hidden by default and enabled via Edit columns.
    expect(byId('adk-eval-exp-table-billing-sort-run')).toBeNull();
    expect(byId('adk-eval-exp-table-billing-sort-labels')).toBeNull();
    fireEvent.click(byId('adk-eval-exp-edit-cols')!);
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Run' }));
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Labels' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(byId('adk-eval-exp-table-billing-sort-run')?.closest('th')).toBeTruthy());
    expect(byId('adk-eval-exp-table-billing-sort-labels')?.closest('th')).toBeTruthy();
    expect(echoRow.textContent).toContain('run-echo-1');
    expect(echoRow.textContent).toContain('team: search, tier: gold');

    // Search matches user labels (`tier: gold`) and run ID (`run-named-2`).
    fireEvent.click(screen.getByRole('button', { name: 'Search runs' }));
    const searchInput = (await screen.findByPlaceholderText('Search')) as HTMLInputElement;
    fireEvent.change(searchInput, { target: { value: 'tier: gold' } });
    await waitFor(() => expect(runRows()).toHaveLength(1));
    expect(runRows()[0].id).toBe('adk-eval-exp-row-run-echo-1');

    fireEvent.change(searchInput, { target: { value: 'run-named-2' } });
    await waitFor(() => expect(runRows()).toHaveLength(1));
    expect(runRows()[0].id).toBe('adk-eval-exp-row-run-named-2');
    window.localStorage.clear();
  });

  it('offers tonal Compare in the Screen 1 header defaulting to the two latest compatible runs and updating to Compare (2)', async () => {
    window.localStorage.clear();
    hub();
    renderAt('app=hub_agent&datasetName=billing');
    await waitFor(() => expect(runRows()).toHaveLength(3));
    const compareBtn = screen.getByRole('button', { name: 'Compare' });
    expect(compareBtn).toBeTruthy();
    fireEvent.click(byId('adk-eval-exp-select-a2')!);
    fireEvent.click(byId('adk-eval-exp-select-a3')!);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Compare (2)' })).toBeTruthy());
  });

  it('right-aligns Errors like numeric figure columns and prioritizes latest-run metrics over retired ones', async () => {
    window.localStorage.clear();
    hub([
      runDoc('run-new', {
        display_name: 'latest run',
        created_at: '2026-10-05T00:00:00Z',
        dataset: { id: 'billing', name: 'billing' },
        metrics: [{ name: 'current_quality', producer: 'EVALUATOR_MODEL', direction: 'higher', mean: 0.91 }],
        counts: { total: 4, passed: 4, failed: 0, errored: 0, infra_excluded: 0 },
      }),
      runDoc('run-old', {
        display_name: 'legacy run',
        created_at: '2026-10-01T00:00:00Z',
        dataset: { id: 'billing', name: 'billing' },
        metrics: [
          { name: 'legacy_a', producer: 'EVALUATOR_MODEL', direction: 'higher', mean: 0.8 },
          { name: 'legacy_b', producer: 'EVALUATOR_MODEL', direction: 'higher', mean: 0.7 },
          { name: 'legacy_c', producer: 'EVALUATOR_MODEL', direction: 'higher', mean: 0.6 },
        ],
        counts: { total: 4, passed: 3, failed: 0, errored: 1, infra_excluded: 0 },
      }),
    ]);
    renderAt('app=hub_agent&datasetName=billing');
    await waitFor(() => expect(runRows()).toHaveLength(2));

    // Latest-run metric comes first in Key metrics and default table columns even when an older run scored 3 retired metrics.
    expect(byId('adk-eval-exp-kpi-metric.current_quality')).toBeTruthy();
    const cols = [...document.querySelectorAll('#adk-eval-exp-table-billing thead th[data-col]')].map((th) => th.getAttribute('data-col'));
    expect(cols).toContain('metric:current_quality');
    expect(cols.indexOf('metric:current_quality')).toBeLessThan(cols.indexOf('metric:legacy_a'));

    // Errors header and body cell match Cost numeric right alignment.
    const errTh = document.querySelector('#adk-eval-exp-table-billing thead th[data-col="errors"]')!;
    const costTh = document.querySelector('#adk-eval-exp-table-billing thead th[data-col="cost"]')!;
    expect(errTh.className).toContain('text-right');
    expect(costTh.className).toContain('text-right');
    const errIdx = [...errTh.parentElement!.children].indexOf(errTh);
    const errCell = byId('adk-eval-exp-row-run-old')!.children[errIdx]!;
    expect(errCell.className).toContain('text-right');
    window.localStorage.clear();
  });

  it('scopes saved metric columns per dataset without dropping metrics or wipes across datasets', async () => {
    window.localStorage.clear();
    hub([
      runDoc('r-a', {
        display_name: 'run alpha',
        dataset: { id: 'alpha', name: 'alpha' },
        metrics: [{ name: 'rouge_1', producer: 'EVALUATOR_MODEL', mean: 0.9 }],
      }),
      runDoc('r-b', {
        display_name: 'run beta',
        dataset: { id: 'beta', name: 'beta' },
        metrics: [{ name: 'accuracy', producer: 'EVALUATOR_MODEL', mean: 0.8 }],
      }),
    ]);
    renderAt('app=hub_agent&datasetName=alpha');
    await screen.findByText('run alpha');

    fireEvent.click(byId('adk-eval-exp-edit-cols')!);
    fireEvent.click(byId('adk-eval-exp-cols-dialog-time')!);
    fireEvent.click(byId('adk-eval-exp-cols-dialog-save')!);
    await waitFor(() => expect(byId('adk-eval-exp-cols-dialog-save')).toBeNull());
    expect(window.localStorage.getItem('acc.evalRuns.cols:hub_agent:alpha')).toContain('metric:rouge_1');

    // Switch to dataset beta: accuracy metric still shows and saving beta does not erase alpha's columns.
    cleanup();
    renderAt('app=hub_agent&datasetName=beta');
    await screen.findByText('run beta');
    const betaCols = [...document.querySelectorAll('#adk-eval-exp-table-beta thead th[data-col]')].map((th) => th.getAttribute('data-col'));
    expect(betaCols).toContain('metric:accuracy');
    expect(window.localStorage.getItem('acc.evalRuns.cols:hub_agent:alpha')).toContain('metric:rouge_1');
    window.localStorage.clear();
  });

  it('formats unit-bearing Key metrics deltas without trailing score decimals and suppresses sub-5% token noise', async () => {
    hub([
      runDoc('r-1', {
        display_name: 'run 1',
        created_at: '2026-09-01T00:00:00Z',
        metrics: [{ name: 'token_usage', unit: 'tokens', direction: 'lower', mean: 1385.25 }],
      }),
      runDoc('r-2', {
        display_name: 'run 2',
        created_at: '2026-09-02T00:00:00Z',
        metrics: [{ name: 'token_usage', unit: 'tokens', direction: 'lower', mean: 1707.75 }],
      }),
    ]);
    renderAt('app=hub_agent&datasetName=billing');
    await screen.findByText('run 2');
    const card = byId('adk-eval-exp-kpi-metric.token_usage')!;
    expect(card.textContent).toContain('1,708');
    expect(card.textContent).toContain('23%');
    expect(card.textContent).not.toContain('322.50');
    expect(card.querySelector('[class*="text-ui-error"]')).toBeTruthy();

    cleanup();
    hub([
      runDoc('r-a', {
        display_name: 'run a',
        created_at: '2026-09-01T00:00:00Z',
        metrics: [{ name: 'token_usage', unit: 'tokens', direction: 'lower', mean: 2000 }],
      }),
      runDoc('r-b', {
        display_name: 'run b',
        created_at: '2026-09-02T00:00:00Z',
        metrics: [{ name: 'token_usage', unit: 'tokens', direction: 'lower', mean: 2040 }],
      }),
    ]);
    renderAt('app=hub_agent&datasetName=billing');
    await screen.findByText('run b');
    const quietCard = byId('adk-eval-exp-kpi-metric.token_usage')!;
    expect(quietCard.textContent).toContain('2%');
    expect(quietCard.querySelector('[class*="text-ui-error"]')).toBeNull();
  });

  it('surfaces varying short labels (ignoring constant fingerprint), prioritizes failing gated columns, and exposes +N climb metrics picker', async () => {
    hub([
      runDoc('run-v1', {
        display_name: null,
        created_at: '2026-09-01T00:00:00Z',
        labels: { stage: 'v1', fingerprint: 'abcdef123456' },
        metrics: [
          { name: 'tool_trajectory', mean: 0.5, scale: [0, 1], threshold: 0.75, direction: 'higher' },
          { name: 'rouge_1', mean: 0.2, scale: [0, 1], threshold: 0.35, direction: 'higher' },
          { name: 'final_response_match_v2', mean: 0.4, scale: [0, 1], threshold: 0.75, direction: 'higher' },
          { name: 'hallucinations_v1', mean: 0.9, scale: [0, 1], threshold: 0.85, direction: 'higher' },
          { name: 'custom_response_quality', mean: 2.0, scale: [1, 5], threshold: 4.0, direction: 'higher' },
          { name: 'token_usage', mean: 1200, unit: 'tokens', direction: 'lower' },
        ],
      }),
      runDoc('run-v2', {
        display_name: null,
        created_at: '2026-09-02T00:00:00Z',
        labels: { stage: 'v2', fingerprint: 'abcdef123456' },
        metrics: [
          { name: 'tool_trajectory', mean: 1.0, scale: [0, 1], threshold: 0.75, direction: 'higher' },
          { name: 'rouge_1', mean: 0.7, scale: [0, 1], threshold: 0.35, direction: 'higher' },
          { name: 'final_response_match_v2', mean: 1.0, scale: [0, 1], threshold: 0.75, direction: 'higher' },
          { name: 'hallucinations_v1', mean: 0.78, scale: [0, 1], threshold: 0.85, direction: 'higher' },
          { name: 'custom_response_quality', mean: 5.0, scale: [1, 5], threshold: 4.0, direction: 'higher' },
          { name: 'token_usage', mean: 1450, unit: 'tokens', direction: 'lower' },
        ],
      }),
    ]);
    renderAt('app=hub_agent&datasetName=billing');
    await screen.findByText(/v2, coding-agent \/ gemini-x/);

    // Failing gate hallucinations_v1 appears in default columns alongside Status + Candidate.
    const cols = [...document.querySelectorAll('#adk-eval-exp-table-billing thead th[data-col]')].map((th) => th.getAttribute('data-col'));
    expect(cols).toContain('metric:hallucinations_v1');

    // Overflow Select trigger shows +2 for the 2 metrics outside the default 4 series (custom_response_quality + token_usage).
    const moreTrigger = byId('adk-eval-exp-climb-more-metrics')!;
    expect(moreTrigger).toBeTruthy();
    expect(moreTrigger.textContent).toBe('+2');

    // Selecting token_usage focuses it in native scale and shows its title + All metrics reset button.
    fireEvent.click(moreTrigger);
    const tokenOpt = await screen.findByRole('option', { name: /token_usage/ });
    fireEvent.click(tokenOpt);
    expect(byId('adk-eval-exp-climb-card-title')?.textContent).toBe('token_usage');
    expect(screen.getByRole('button', { name: 'All metrics' })).toBeTruthy();
  });
});
