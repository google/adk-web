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
 * Saved experiments on Eval runs (eval-runs spec section 8): the section shows only when the agent has one, a
 * row opens Compare over its runs with its baseline first, and one whose runs are missing or not all on its dataset id and
 * version cannot open and says why. The sample fleet seeds a few; the HTTP and fixture clients list none without a call.
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { HashRouter, MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { EvalRunsView } from '../../runs/EvalRunsView.tsx';
import { HubError, type EvalExperimentListDoc, type EvalExperimentRecord, type EvalExperimentUpdateInput, type EvalRunDoc, type EvalRunListDoc, type HubClient } from '../../../../hub/index.ts';
import { HttpHubClient } from '../../../../hub/HttpHubClient.ts';
import { createFakeHubClient } from '../../../../hub/testing/createFakeHubClient.ts';
import { forgetKeptEvalRunsDb } from '../../../../hub/keptEvalRuns.ts';
import { fakeIndexedDb } from '../../../../hub/__tests__/fakeIndexedDb.ts';
import { decodeEvalRun } from '../../../../platform/evals/evalRunModel.ts';
import { buildModel } from '../../../../platform/evals/experimentStats.ts';
import { isSavedExperimentDiverged, resolveSaved, savedCompareParams, savedOpenParams } from '../savedExperiments.ts';
import { toast } from '../../../../sdk/patterns/toast/toastStore.ts';
import { agentUrl } from '../../../../platform/core/__tests__/agentUrl.ts';
import { CrumbBack } from '../../../../ui/shared/testing/crumbBack.tsx';
import { ACC_BREADCRUMB_BACK_ID } from '../../../../ui/shared/tabs/breadcrumbSubview.ts';
import { setAccHostOverride } from '../../../../platform/shared/mode.ts';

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
  dataset: { id: 'billing', name: 'billing', version: 'v-aaaa' },
  metrics: [{ name: 'reward', mean: 0.5 }],
  counts: { total: 2, passed: 1, failed: 1, errored: 0, infra_excluded: 0 },
  usage: {},
  labels: { fingerprint: id },
  ...over,
});

const RUNS = [
  runDoc('p1', { created_at: '2026-09-01T00:00:00Z' }),
  runDoc('p2', { created_at: '2026-09-02T00:00:00Z' }),
  runDoc('p4', { created_at: '2026-09-02T12:00:00Z' }),
  runDoc('p3', { created_at: '2026-09-03T00:00:00Z', dataset: { id: 'billing', name: 'billing', version: 'v-bbbb' } }),
  runDoc('s1', { created_at: '2026-08-01T00:00:00Z', dataset: { id: 'smoke', name: 'smoke', version: 'v-cccc' } }),
];

const saved = (id: string, runIds: string[], over: Partial<EvalExperimentRecord> = {}): EvalExperimentRecord => ({
  experiment_id: id,
  display_name: `Saved ${id}`,
  dataset_id: 'billing',
  dataset_version: 'v-aaaa',
  baseline_run_id: runIds[0] ?? null,
  run_ids: runIds,
  created_at: '2026-09-04T00:00:00Z',
  updated_at: '2026-09-04T00:00:00Z',
  ...over,
});

const listOf = (runs: unknown[]) => ({ schema: 'eval-runs-list/v1', agent: 'hub_agent', runs, notes: [] }) as unknown as EvalRunListDoc;

function hub(experiments: EvalExperimentRecord[]) {
  const listEvalExperiments = vi.fn(async (agent: string): Promise<EvalExperimentListDoc> => ({ schema: 'eval-experiments-list/v1', agent, experiments, notes: [] }));
  testHubClient = createFakeHubClient({
      transport: 'http',
      listEvalRuns: vi.fn(async () => listOf(RUNS)),
      getEvalRun: vi.fn(async (_a: string, id: string) => ({ schema: 'eval-runs-show/v1', run: RUNS.find((r) => r.run_id === id), cases: [], notes: [] }) as unknown as EvalRunDoc),
      listEvalExperiments,
    } as unknown as Partial<HubClient>);
  return { listEvalExperiments };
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
const byId = (id: string) => document.getElementById(id);

const renderAt = (search: string) =>
  render(
    <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[agentUrl('/eval-runs', search)]}>
        <Probe />
        <CrumbBack />
        <EvalRunsView />
      </MemoryRouter>
    </PlatformQueryProvider>,
  );

beforeEach(() => {
  vi.stubGlobal('indexedDB', fakeIndexedDb());
  forgetKeptEvalRunsDb();
});
afterEach(() => {
  cleanup();
  testHubClient = undefined;
  toast.dismiss();
});

describe('resolveSaved', () => {
  const model = buildModel(RUNS.map((r) => decodeEvalRun(r)!));

  it('opens Compare over its runs, the baseline first', () => {
    const s = resolveSaved(model, saved('ab', ['p1', 'p2'], { baseline_run_id: 'p2' }));
    expect(s.invalid).toBeNull();
    expect(savedCompareParams(s)).toEqual({ exp: 'p2,p1', base: 'p2' });
    expect(savedOpenParams(s)).toEqual({ saved: 'ab', exp: null, base: null });
  });

  it('computes divergence by run-ID set and effective baseline, ignoring non-baseline order', () => {
    const p1 = model.byId.get('p1')!;
    const p2 = model.byId.get('p2')!;
    const p4 = model.byId.get('p4')!;
    const s = resolveSaved(model, saved('abc', ['p1', 'p2', 'p4'], { baseline_run_id: 'p1' }));
    expect(isSavedExperimentDiverged(s, [p1, p2, p4])).toBe(false);
    expect(isSavedExperimentDiverged(s, [p1, p4, p2])).toBe(false);
    expect(isSavedExperimentDiverged(s, [p2, p1, p4])).toBe(true);
    expect(isSavedExperimentDiverged(s, [p1, p2])).toBe(true);

    const noBase = resolveSaved(model, saved('nb', ['p1', 'p2'], { baseline_run_id: null }));
    expect(isSavedExperimentDiverged(noBase, [p1, p2])).toBe(false);
    expect(isSavedExperimentDiverged(noBase, [p1, p2], false)).toBe(false);
    expect(isSavedExperimentDiverged(noBase, [p1, p2], true)).toBe(true);
    expect(isSavedExperimentDiverged(noBase, [p2, p1])).toBe(true);
  });

  it('cannot open with a run the agent lacks, a run on another dataset or another dataset version', () => {
    expect(resolveSaved(model, saved('x', ['p1', 'gone'])).invalid).toMatch(/Run gone is not among/);
    expect(resolveSaved(model, saved('x', ['p1', 's1'])).invalid).toMatch(/Run s1 is on smoke, not billing/);
    expect(resolveSaved(model, saved('x', ['p1', 'p3'])).invalid).toMatch(/Run p3 is on another version of billing/);
    expect(resolveSaved(model, saved('x', [])).invalid).toMatch(/pins no runs/);
  });

  it('cannot open when a run records no dataset version (strict, eval-runs spec)', () => {
    const unversioned = buildModel([decodeEvalRun(runDoc('u1', { dataset: { id: 'billing', name: 'billing' } }))!]);
    expect(resolveSaved(unversioned, saved('x', ['u1'])).invalid).toMatch(/Run u1 records no dataset version/);
  });
});

describe('Saved experiments on Eval runs', () => {
  it('shows no section when the agent has none', async () => {
    const { listEvalExperiments } = hub([]);
    renderAt('app=hub_agent');
    await waitFor(() => expect(byId('adk-eval-exp-row-p1')).toBeTruthy());
    await waitFor(() => expect(listEvalExperiments).toHaveBeenCalledWith('hub_agent', expect.anything()));
    expect(byId('adk-eval-exp-saved')).toBeNull();
  });

  it('lists them above the runs, and a row opens Compare by saved identity with its display name as heading', async () => {
    hub([saved('ab', ['p1', 'p2'], { display_name: 'Prompt A/B', baseline_run_id: 'p1' })]);
    renderAt('app=hub_agent');
    const row = await screen.findByRole('row', { name: 'Compare the runs of Prompt A/B' });
    expect(byId('adk-eval-exp-saved-title')?.textContent).toBe('Saved experiments');
    fireEvent.click(row);
    expect(params().get('saved')).toBe('ab');
    expect(params().get('exp')).toBeNull();
    expect(params().get('base')).toBeNull();
    expect(await screen.findByRole('heading', { level: 1, name: 'Prompt A/B' })).toBeTruthy();
    // Unmodified saved experiment hides primary Save as experiment and puts Save as new experiment in More.
    expect(screen.queryByRole('button', { name: 'Save as experiment' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Update experiment' })).toBeNull();
    fireEvent.click(byId('adk-eval-runs-more')!);
    expect(await screen.findByText('Save as new experiment')).toBeTruthy();
    expect(screen.queryByText('Clear saved baseline')).toBeNull();
  });

  it('shows a 1-run saved experiment display name as heading and resolves deep links via getEvalExperiment', async () => {
    const oneRun = saved('single-exp', ['p1'], { display_name: 'Single baseline run', baseline_run_id: null });
    const getEvalExperiment = vi.fn(async () => oneRun);
    testHubClient = createFakeHubClient({
        transport: 'http',
        listEvalRuns: vi.fn(async () => listOf(RUNS)),
        getEvalRun: vi.fn(async (_a: string, id: string) => ({ schema: 'eval-runs-show/v1', run: RUNS.find((r) => r.run_id === id), cases: [], notes: [] }) as unknown as EvalRunDoc),
        listEvalExperiments: vi.fn(async (agent: string): Promise<EvalExperimentListDoc> => ({ schema: 'eval-experiments-list/v1', agent, experiments: [], notes: [] })),
        getEvalExperiment,
      } as unknown as Partial<HubClient>);
    renderAt('app=hub_agent&saved=single-exp');
    expect(await screen.findByRole('heading', { level: 1, name: 'Single baseline run' })).toBeTruthy();
    expect(getEvalExperiment).toHaveBeenCalledWith('hub_agent', 'single-exp', expect.anything());
  });

  it('shows an error state with Back on 404 or invalid ?saved= deep links instead of falling through to All runs', async () => {
    testHubClient = createFakeHubClient({
        transport: 'http',
        listEvalRuns: vi.fn(async () => listOf(RUNS)),
        getEvalRun: vi.fn(async (_a: string, id: string) => ({ schema: 'eval-runs-show/v1', run: RUNS.find((r) => r.run_id === id), cases: [], notes: [] }) as unknown as EvalRunDoc),
        listEvalExperiments: vi.fn(async (agent: string): Promise<EvalExperimentListDoc> => ({ schema: 'eval-experiments-list/v1', agent, experiments: [], notes: [] })),
        getEvalExperiment: vi.fn(async () => Promise.reject(new HubError("Experiment 'deleted-exp' was not found.", 404, 'not_found'))),
      } as unknown as Partial<HubClient>);
    renderAt('app=hub_agent&saved=deleted-exp');
    const errEl = await waitFor(() => {
      const el = byId('adk-eval-exp-saved-error');
      expect(el).toBeTruthy();
      return el!;
    });
    expect(errEl.textContent).toContain("Experiment 'deleted-exp' was not found.");
    expect(byId('adk-eval-exp-row-p1')).toBeNull();

    // Clicking Back clears ?saved= and returns cleanly to All runs.
    await waitFor(() => expect(byId(ACC_BREADCRUMB_BACK_ID)).toBeTruthy());
    fireEvent.click(byId(ACC_BREADCRUMB_BACK_ID)!);
    await waitFor(() => expect(params().get('saved')).toBeNull());
    await waitFor(() => expect(byId('adk-eval-exp-row-p1')).toBeTruthy());

    // Invalid saved experiment deep link (mismatched dataset versions) also shows its reason with Back.
    cleanup();
    hub([saved('mixed', ['p1', 'p3'], { display_name: 'Mixed versions' })]);
    renderAt('app=hub_agent&saved=mixed');
    const invalidEl = await waitFor(() => {
      const el = byId('adk-eval-exp-saved-error');
      expect(el).toBeTruthy();
      return el!;
    });
    expect(await screen.findByRole('heading', { level: 1, name: 'Mixed versions' })).toBeTruthy();
    expect(invalidEl.textContent).toMatch(/another version of billing/);
    expect(byId('adk-eval-exp-row-p1')).toBeNull();
  });

  it('deletes a saved experiment from its row More on All runs, Rename on valid rows only, Delete on broken rows too (#1884)', async () => {
    let experiments = [saved('ab', ['p1', 'p2'], { display_name: 'Prompt A/B' }), saved('broken', ['p1', 'gone'], { display_name: 'Broken one' })];
    const deleteEvalExperiment = vi.fn(async (_agent: string, id: string) => {
      experiments = experiments.filter((e) => e.experiment_id !== id);
      return { schema: 'eval-experiment-delete/v1' as const, experiment_id: id, deleted: true as const };
    });
    testHubClient = createFakeHubClient({
      transport: 'http',
      listEvalRuns: vi.fn(async () => listOf(RUNS)),
      getEvalRun: vi.fn(async (_a: string, id: string) => ({ schema: 'eval-runs-show/v1', run: RUNS.find((r) => r.run_id === id), cases: [], notes: [] }) as unknown as EvalRunDoc),
      listEvalExperiments: vi.fn(async (agent: string): Promise<EvalExperimentListDoc> => ({ schema: 'eval-experiments-list/v1', agent, experiments, notes: [] })),
      canSaveEvalExperiment: () => true,
      updateEvalExperiment: vi.fn(),
      deleteEvalExperiment,
    } as unknown as Partial<HubClient>);
    renderAt('app=hub_agent');
    await waitFor(() => expect(byId('adk-eval-exp-saved-row-ab')).toBeTruthy());

    // A broken row offers Delete only, so a stale bookmark can always go.
    fireEvent.click(within(byId('adk-eval-exp-saved-row-broken')!).getByRole('button', { name: 'More for Broken one' }));
    expect(await screen.findByRole('menuitem', { name: 'Delete experiment' })).toBeTruthy();
    expect(screen.queryByRole('menuitem', { name: 'Rename experiment' })).toBeNull();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('menuitem', { name: 'Delete experiment' })).toBeNull());

    // A valid row offers Rename and Delete; Delete confirms that runs stay, then removes the row.
    fireEvent.click(within(byId('adk-eval-exp-saved-row-ab')!).getByRole('button', { name: 'More for Prompt A/B' }));
    expect(await screen.findByRole('menuitem', { name: 'Rename experiment' })).toBeTruthy();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete experiment' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog.textContent).toContain('Delete Prompt A/B?');
    expect(dialog.textContent).toContain('Its eval runs stay in All runs.');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(deleteEvalExperiment).toHaveBeenCalledWith('hub_agent', 'ab'));
    await waitFor(() => expect(byId('adk-eval-exp-saved-row-ab')).toBeNull());
    expect(toast.current()?.message).toBe('Deleted experiment Prompt A/B.');
    // The runs stay.
    expect(byId('adk-eval-exp-row-p1')).toBeTruthy();
  });

  it('deletes the open saved experiment from Compare More and goes back to All runs (#1884)', async () => {
    let experiments = [saved('ab', ['p1', 'p2'], { display_name: 'Prompt A/B' })];
    const getEvalExperiment = vi.fn(async () => saved('ab', ['p1', 'p2'], { display_name: 'Prompt A/B' }));
    const deleteEvalExperiment = vi.fn(async (_agent: string, id: string) => {
      experiments = experiments.filter((e) => e.experiment_id !== id);
      return { schema: 'eval-experiment-delete/v1' as const, experiment_id: id, deleted: true as const };
    });
    testHubClient = createFakeHubClient({
      transport: 'http',
      listEvalRuns: vi.fn(async () => listOf(RUNS)),
      getEvalRun: vi.fn(async (_a: string, id: string) => ({ schema: 'eval-runs-show/v1', run: RUNS.find((r) => r.run_id === id), cases: [], notes: [] }) as unknown as EvalRunDoc),
      listEvalExperiments: vi.fn(async (agent: string): Promise<EvalExperimentListDoc> => ({ schema: 'eval-experiments-list/v1', agent, experiments, notes: [] })),
      getEvalExperiment,
      canSaveEvalExperiment: () => true,
      updateEvalExperiment: vi.fn(),
      deleteEvalExperiment,
    } as unknown as Partial<HubClient>);
    renderAt('app=hub_agent&saved=ab');
    expect(await screen.findByRole('heading', { level: 1, name: 'Prompt A/B' })).toBeTruthy();

    fireEvent.click(byId('adk-eval-runs-more')!);
    fireEvent.click(await screen.findByText('Delete experiment'));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(deleteEvalExperiment).toHaveBeenCalledWith('hub_agent', 'ab'));
    await waitFor(() => expect(params().get('saved')).toBeNull());
    expect(toast.current()?.message).toBe('Deleted experiment Prompt A/B.');
    await waitFor(() => expect(byId('adk-eval-exp-saved-row-ab')).toBeNull());
    expect(getEvalExperiment).not.toHaveBeenCalled();
  });

  it('does not refetch getEvalExperiment under HashRouter when deleting the active saved experiment', async () => {
    let experiments = [saved('ab', ['p1', 'p2'], { display_name: 'Prompt A/B' })];
    const getEvalExperiment = vi.fn(async () => {
      throw new HubError('Not found', 404, 'not_found');
    });
    const deleteEvalExperiment = vi.fn(async (_agent: string, id: string) => {
      experiments = experiments.filter((e) => e.experiment_id !== id);
      return { schema: 'eval-experiment-delete/v1' as const, experiment_id: id, deleted: true as const };
    });
    testHubClient = createFakeHubClient({
      transport: 'http',
      listEvalRuns: vi.fn(async () => listOf(RUNS)),
      getEvalRun: vi.fn(async (_a: string, id: string) => ({ schema: 'eval-runs-show/v1', run: RUNS.find((r) => r.run_id === id), cases: [], notes: [] }) as unknown as EvalRunDoc),
      listEvalExperiments: vi.fn(async (agent: string): Promise<EvalExperimentListDoc> => ({ schema: 'eval-experiments-list/v1', agent, experiments, notes: [] })),
      getEvalExperiment,
      canSaveEvalExperiment: () => true,
      updateEvalExperiment: vi.fn(),
      deleteEvalExperiment,
    } as unknown as Partial<HubClient>);
    window.location.hash = `#${agentUrl('/eval-runs', 'app=hub_agent&saved=ab')}`;
    render(
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <HashRouter>
          <Probe />
          <EvalRunsView />
        </HashRouter>
      </PlatformQueryProvider>,
    );
    expect(await screen.findByRole('heading', { level: 1, name: 'Prompt A/B' })).toBeTruthy();

    fireEvent.click(byId('adk-eval-runs-more')!);
    fireEvent.click(await screen.findByText('Delete experiment'));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(deleteEvalExperiment).toHaveBeenCalledWith('hub_agent', 'ab'));
    await waitFor(() => expect(params().get('saved')).toBeNull());
    await waitFor(() => expect(byId('adk-eval-exp-row-p1')).toBeTruthy());
    expect(getEvalExperiment).not.toHaveBeenCalled();
    window.location.hash = '';
  });

  it('shows a failed delete in a toast and keeps the row (#1884)', async () => {
    const experiments = [saved('ab', ['p1', 'p2'], { display_name: 'Prompt A/B' })];
    testHubClient = createFakeHubClient({
      transport: 'http',
      listEvalRuns: vi.fn(async () => listOf(RUNS)),
      getEvalRun: vi.fn(async (_a: string, id: string) => ({ schema: 'eval-runs-show/v1', run: RUNS.find((r) => r.run_id === id), cases: [], notes: [] }) as unknown as EvalRunDoc),
      listEvalExperiments: vi.fn(async (agent: string): Promise<EvalExperimentListDoc> => ({ schema: 'eval-experiments-list/v1', agent, experiments, notes: [] })),
      canSaveEvalExperiment: () => true,
      deleteEvalExperiment: vi.fn(async () => Promise.reject(new HubError('disk full', 502, 'command_failed'))),
    } as unknown as Partial<HubClient>);
    renderAt('app=hub_agent');
    await waitFor(() => expect(byId('adk-eval-exp-saved-row-ab')).toBeTruthy());
    fireEvent.click(within(byId('adk-eval-exp-saved-row-ab')!).getByRole('button', { name: 'More for Prompt A/B' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete experiment' }));
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(toast.current()?.message).toBe('Could not delete Prompt A/B: disk full'));
    expect(byId('adk-eval-exp-saved-row-ab')).toBeTruthy();
  });

  it('hides saved experiment row actions when the hub cannot delete or rename (#1884)', async () => {
    hub([saved('ab', ['p1', 'p2'], { display_name: 'Prompt A/B' })]);
    renderAt('app=hub_agent');
    await waitFor(() => expect(byId('adk-eval-exp-saved-row-ab')).toBeTruthy());
    expect(within(byId('adk-eval-exp-saved-row-ab')!).queryByRole('button', { name: 'More for Prompt A/B' })).toBeNull();
  });

  it('offers Update experiment when a saved Compare diverges and Clear saved baseline in More', async () => {
    let current = saved('ab', ['p1', 'p2'], { display_name: 'Prompt A/B', baseline_run_id: 'p1' });
    const updateEvalExperiment = vi.fn(async (_agent: string, _id: string, input: EvalExperimentUpdateInput) => {
      current = {
        ...current,
        ...(input.run_ids ? { run_ids: input.run_ids } : {}),
        ...(input.baseline_run_id !== undefined ? { baseline_run_id: input.baseline_run_id } : {}),
        updated_at: '2026-09-05T00:00:00Z',
      };
      return current;
    });
    testHubClient = createFakeHubClient({
        transport: 'http',
        listEvalRuns: vi.fn(async () => listOf(RUNS)),
        getEvalRun: vi.fn(async (_a: string, id: string) => ({ schema: 'eval-runs-show/v1', run: RUNS.find((r) => r.run_id === id), cases: [], notes: [] }) as unknown as EvalRunDoc),
        listEvalExperiments: vi.fn(async (agent: string): Promise<EvalExperimentListDoc> => ({ schema: 'eval-experiments-list/v1', agent, experiments: [current], notes: [] })),
        canSaveEvalExperiment: () => true,
        updateEvalExperiment,
      } as unknown as Partial<HubClient>);
    renderAt('app=hub_agent&saved=ab');
    expect(await screen.findByRole('heading', { level: 1, name: 'Prompt A/B' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Update experiment' })).toBeNull();

    // Swapping baseline diverges the saved experiment and reveals primary Update experiment.
    fireEvent.click(screen.getByRole('button', { name: 'Swap the runs' }));
    const updateBtn = await screen.findByRole('button', { name: 'Update experiment' });
    fireEvent.click(updateBtn);
    await waitFor(() =>
      expect(updateEvalExperiment).toHaveBeenCalledWith('hub_agent', 'ab', {
        run_ids: ['p2', 'p1'],
        baseline_run_id: 'p2',
      }),
    );
    await waitFor(() => expect(params().get('exp')).toBeNull());
    expect(params().get('saved')).toBe('ab');
    expect(params().get('base')).toBeNull();
    expect(toast.current()?.message).toBe('Updated experiment Prompt A/B.');

    // Clear saved baseline lives in More when a baseline is pinned, and immediately drops the Baseline badge.
    fireEvent.click(byId('adk-eval-runs-more')!);
    fireEvent.click(await screen.findByText('Clear saved baseline'));
    await waitFor(() =>
      expect(updateEvalExperiment).toHaveBeenCalledWith('hub_agent', 'ab', {
        baseline_run_id: null,
      }),
    );
    expect(toast.current()?.message).toBe('Cleared saved baseline for Prompt A/B.');
    await waitFor(() => expect(byId('adk-eval-exp-results-chip-base')?.textContent).toContain('Reference'));
    expect(byId('adk-eval-exp-results-set-baseline-p2')).toBeTruthy();
  });

  it('labels unpinned saved experiments as Reference, promotes any run with Set as baseline, and offers Undo on chip removal', async () => {
    let current = saved('unpinned', ['p1', 'p2', 'p4'], { display_name: 'Three-way sweep', baseline_run_id: null });
    const updateEvalExperiment = vi.fn(async (_agent: string, _id: string, input: EvalExperimentUpdateInput) => {
      current = {
        ...current,
        ...(input.run_ids ? { run_ids: input.run_ids } : {}),
        ...(input.baseline_run_id !== undefined ? { baseline_run_id: input.baseline_run_id } : {}),
        updated_at: '2026-09-05T00:00:00Z',
      };
      return current;
    });
    testHubClient = createFakeHubClient({
        transport: 'http',
        listEvalRuns: vi.fn(async () => listOf(RUNS)),
        getEvalRun: vi.fn(async (_a: string, id: string) => ({ schema: 'eval-runs-show/v1', run: RUNS.find((r) => r.run_id === id), cases: [], notes: [] }) as unknown as EvalRunDoc),
        listEvalExperiments: vi.fn(async (agent: string): Promise<EvalExperimentListDoc> => ({ schema: 'eval-experiments-list/v1', agent, experiments: [current], notes: [] })),
        canSaveEvalExperiment: () => true,
        updateEvalExperiment,
      } as unknown as Partial<HubClient>);
    renderAt('app=hub_agent&saved=unpinned');
    expect(await screen.findByRole('heading', { level: 1, name: 'Three-way sweep' })).toBeTruthy();
    // Unpinned saved experiment shows Reference on chip A, no Baseline pill on pane A, and Set as baseline on every pane.
    expect(byId('adk-eval-exp-results-chip-base')?.textContent).toContain('Reference');
    expect(byId('adk-eval-exp-results-chip-base')?.textContent).not.toContain('Baseline');
    expect(byId('adk-eval-exp-results-set-baseline-p1')).toBeTruthy();
    expect(byId('adk-eval-exp-results-set-baseline-p4')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Update experiment' })).toBeNull();

    // Reordering challengers (C left into B) keeps slot A unpinned as Reference without marking diverged.
    fireEvent.keyDown(byId('adk-eval-exp-results-panes-p4-move')!, { key: 'ArrowLeft' });
    await waitFor(() => expect(params().get('exp')).toBe('p1,p4,p2'));
    expect(params().get('base')).toBeNull();
    expect(byId('adk-eval-exp-results-chip-base')?.textContent).toContain('Reference');
    expect(screen.queryByRole('button', { name: 'Update experiment' })).toBeNull();
    // Move p4 back so the subsequent Undo test checks restoring the initial saved view.
    fireEvent.keyDown(byId('adk-eval-exp-results-panes-p4-move')!, { key: 'ArrowRight' });
    await waitFor(() => expect(params().get('exp')).toBe('p1,p2,p4'));

    // Removing a run via × shows an inverse Undo toast that restores the exact saved view.
    fireEvent.click(byId('adk-eval-exp-results-remove-p4')!);
    expect(toast.current()?.message).toBe('Removed candidate p4.');
    expect(toast.current()?.variant).toBe('inverse');
    expect(toast.current()?.action?.label).toBe('Undo');
    expect(byId('adk-eval-exp-results-chip-p4')).toBeNull();
    toast.act(toast.current()!.key);
    await waitFor(() => expect(byId('adk-eval-exp-results-chip-p4')).toBeTruthy());
    expect(params().get('exp')).toBe('p1,p2,p4');
    expect(params().get('base')).toBeNull();

    // Clicking Set as baseline on run C (p4) promotes it to slot A, shows Baseline, and reveals Update experiment.
    fireEvent.click(byId('adk-eval-exp-results-set-baseline-p4')!);
    await waitFor(() => expect(byId('adk-eval-exp-results-chip-base')?.textContent).toContain('Baseline'));
    expect(params().get('base')).toBe('p4');
    const updateBtn = await screen.findByRole('button', { name: 'Update experiment' });
    fireEvent.click(updateBtn);
    await waitFor(() =>
      expect(updateEvalExperiment).toHaveBeenCalledWith('hub_agent', 'unpinned', {
        run_ids: ['p4', 'p1', 'p2'],
        baseline_run_id: 'p4',
      }),
    );
  });

  it('renames a saved experiment from More in the experiment details view and hides Rename in Manager', async () => {
    let current = saved('ab', ['p1', 'p2'], { display_name: 'Prompt A/B', baseline_run_id: 'p1' });
    const updateEvalExperiment = vi.fn(async (_agent: string, _id: string, input: EvalExperimentUpdateInput) => {
      current = {
        ...current,
        ...(input.display_name !== undefined ? { display_name: input.display_name } : {}),
        updated_at: '2026-09-05T00:00:00Z',
      };
      return current;
    });
    const mountHub = () =>
      { testHubClient = createFakeHubClient({
          transport: 'http',
          listEvalRuns: vi.fn(async () => listOf(RUNS)),
          getEvalRun: vi.fn(async (_a: string, id: string) => ({ schema: 'eval-runs-show/v1', run: RUNS.find((r) => r.run_id === id), cases: [], notes: [] }) as unknown as EvalRunDoc),
          listEvalExperiments: vi.fn(async (agent: string): Promise<EvalExperimentListDoc> => ({ schema: 'eval-experiments-list/v1', agent, experiments: [current], notes: [] })),
          canSaveEvalExperiment: () => true,
          updateEvalExperiment,
        } as unknown as Partial<HubClient>); }

    mountHub();
    renderAt('app=hub_agent&saved=ab');
    expect(await screen.findByRole('heading', { level: 1, name: 'Prompt A/B' })).toBeTruthy();

    fireEvent.click(byId('adk-eval-runs-more')!);
    fireEvent.click(await screen.findByText('Rename experiment'));
    const dialog = await screen.findByRole('dialog');
    const nameInput = within(dialog).getByLabelText('Experiment name') as HTMLInputElement;
    const submitBtn = within(dialog).getByRole('button', { name: 'Rename' }) as HTMLButtonElement;
    expect(nameInput.value).toBe('Prompt A/B');
    expect(submitBtn.disabled).toBe(true);

    fireEvent.change(nameInput, { target: { value: 'Prompt v2 vs baseline' } });
    expect(submitBtn.disabled).toBe(false);
    fireEvent.click(submitBtn);

    await waitFor(() =>
      expect(updateEvalExperiment).toHaveBeenCalledWith('hub_agent', 'ab', {
        display_name: 'Prompt v2 vs baseline',
      }),
    );
    expect(await screen.findByRole('heading', { level: 1, name: 'Prompt v2 vs baseline' })).toBeTruthy();
    expect(toast.current()?.message).toBe('Renamed experiment to Prompt v2 vs baseline.');
    expect(toast.current()?.variant).toBe('inverse');

    // Read-only Manager mode omits Rename experiment from More.
    cleanup();
    mountHub();
    renderAt('app=hub_agent&mode=manager&saved=ab');
    expect(await screen.findByRole('heading', { level: 1, name: 'Prompt v2 vs baseline' })).toBeTruthy();
    fireEvent.click(byId('adk-eval-runs-more')!);
    expect(await screen.findByText('Save as new experiment')).toBeTruthy();
    expect(screen.queryByText('Rename experiment')).toBeNull();
  });

  it('adds selected runs to an existing saved experiment from All runs SelectionRow, and hides the action in Manager', async () => {
    let current = saved('ab', ['p1', 'p2'], { display_name: 'Prompt A/B', baseline_run_id: 'p1' });
    const updateEvalExperiment = vi.fn(async (_agent: string, _id: string, input: EvalExperimentUpdateInput) => {
      current = { ...current, ...(input.run_ids ? { run_ids: input.run_ids } : {}) };
      return current;
    });
    const mountHub = () =>
      { testHubClient = createFakeHubClient({
          transport: 'http',
          listEvalRuns: vi.fn(async () => listOf(RUNS)),
          getEvalRun: vi.fn(async (_a: string, id: string) => ({ schema: 'eval-runs-show/v1', run: RUNS.find((r) => r.run_id === id), cases: [], notes: [] }) as unknown as EvalRunDoc),
          listEvalExperiments: vi.fn(async (agent: string): Promise<EvalExperimentListDoc> => ({ schema: 'eval-experiments-list/v1', agent, experiments: [current], notes: [] })),
          canSaveEvalExperiment: () => true,
          updateEvalExperiment,
        } as unknown as Partial<HubClient>); }

    mountHub();
    renderAt('app=hub_agent&datasetName=billing');
    await waitFor(() => expect(byId('adk-eval-exp-select-p4')).toBeTruthy());

    // Selecting a run on a different dataset version disables Add to experiment with a reason.
    fireEvent.click(byId('adk-eval-exp-select-p3')!);
    const disabledAdd = byId('adk-eval-exp-add-to-experiment') as HTMLButtonElement;
    expect(disabledAdd).toBeTruthy();
    expect(disabledAdd.disabled).toBe(true);
    expect(disabledAdd.getAttribute('aria-description')).toMatch(/No saved experiment matches dataset version v-bbbb/);
    fireEvent.click(byId('adk-eval-exp-select-p3')!);

    // Selecting p4 (matching v-aaaa) enables Add to experiment and submits merged run_ids via PATCH.
    fireEvent.click(byId('adk-eval-exp-select-p4')!);
    const addBtn = byId('adk-eval-exp-add-to-experiment') as HTMLButtonElement;
    expect(addBtn.disabled).toBe(false);
    fireEvent.click(addBtn);
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add runs' }));
    await waitFor(() =>
      expect(updateEvalExperiment).toHaveBeenCalledWith('hub_agent', 'ab', {
        run_ids: ['p1', 'p2', 'p4'],
      }),
    );
    expect(toast.current()?.message).toBe('Added 1 run to Prompt A/B.');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    // Manager read-only mode hides Add to experiment.
    cleanup();
    mountHub();
    renderAt('app=hub_agent&mode=manager&datasetName=billing');
    await waitFor(() => expect(byId('adk-eval-exp-select-p4')).toBeTruthy());
    fireEvent.click(byId('adk-eval-exp-select-p4')!);
    expect(byId('adk-eval-exp-add-to-experiment')).toBeNull();
  });

  it('shows one whose runs are on two dataset versions as one Compare cannot open, and why', async () => {
    hub([saved('mixed', ['p1', 'p3'])]);
    renderAt('app=hub_agent');
    const row = await screen.findByRole('row', { name: 'Compare the runs of Saved mixed' });
    expect(row.getAttribute('aria-disabled')).toBe('true');
    expect(byId('adk-eval-exp-saved-invalid-mixed')?.getAttribute('aria-description')).toMatch(/another version of billing/);
    fireEvent.click(row);
    expect(params().get('exp')).toBeNull();
  });

  it('follows the Dataset picker', async () => {
    hub([saved('ab', ['p1', 'p2'])]);
    renderAt('app=hub_agent&datasetName=smoke');
    await waitFor(() => expect(byId('adk-eval-exp-row-s1')).toBeTruthy());
    expect(byId('adk-eval-exp-saved')).toBeNull();
  });

  it('lets Edit columns add the Experiments column on runs pinned in saved experiments and filters in place on click', async () => {
    window.localStorage.clear();
    hub([
      saved('ab', ['p1', 'p2'], { display_name: 'Prompt A/B', baseline_run_id: 'p1' }),
      saved('p1-check', ['p1'], { display_name: 'Baseline check', baseline_run_id: 'p1' }),
    ]);
    renderAt('app=hub_agent&datasetName=billing');
    await waitFor(() => expect(byId('adk-eval-exp-row-p1')).toBeTruthy());
    // Experiments column is off by default and added via Edit columns.
    expect(byId('adk-eval-exp-savedexp-p1')).toBeNull();
    fireEvent.click(byId('adk-eval-exp-edit-cols')!);
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(dialog.querySelector('input[type="checkbox"][aria-label="Experiments"]') ?? screen.getByRole('checkbox', { name: 'Experiments' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    const expBtn = await waitFor(() => {
      const el = byId('adk-eval-exp-savedexp-p1');
      expect(el).toBeTruthy();
      return el!;
    });
    expect(expBtn.textContent).toBe('Prompt A/B');
    expect(expBtn.parentElement?.textContent).toContain('+1');
    expect(byId('adk-eval-exp-savedexp-p3')).toBeNull();
    fireEvent.click(expBtn);
    await waitFor(() => expect(params().get('savedExp')).toBe('ab'));
    expect(document.querySelectorAll('tr[id^="adk-eval-exp-row-"]')).toHaveLength(2);
    expect(byId('adk-eval-exp-compare-filtered-billing')).toBeTruthy();
    window.localStorage.clear();
  });

  it('offers Save as experiment in Compare: saves when writable, and shows a copyable CLI command twin when read-only', async () => {
    const saveEvalExperiment = vi.fn(async (_agent: string, input: { display_name: string; dataset_id: string; dataset_version: string; baseline_run_id?: string | null; run_ids: string[] }) => ({
      experiment_id: 'prompt-ab',
      ...input,
      created_at: '2026-09-05T00:00:00Z',
      updated_at: '2026-09-05T00:00:00Z',
    }));
    testHubClient = createFakeHubClient({
        transport: 'http',
        listEvalRuns: vi.fn(async () => listOf(RUNS)),
        getEvalRun: vi.fn(async (_a: string, id: string) => ({ schema: 'eval-runs-show/v1', run: RUNS.find((r) => r.run_id === id), cases: [], notes: [] }) as unknown as EvalRunDoc),
        listEvalExperiments: vi.fn(async (agent: string): Promise<EvalExperimentListDoc> => ({ schema: 'eval-experiments-list/v1', agent, experiments: [], notes: [] })),
        canSaveEvalExperiment: () => true,
        saveEvalExperiment,
      } as unknown as Partial<HubClient>);
    renderAt('app=hub_agent__variant_v2&exp=p1,p2&base=p1');
    const saveAction = await screen.findByRole('button', { name: 'Save as experiment' });
    fireEvent.click(saveAction);
    const firstInput = (await screen.findByLabelText('Experiment name')) as HTMLInputElement;
    const initialDefault = firstInput.value;
    fireEvent.change(firstInput, { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save experiment' }));
    expect(await screen.findByText('Enter an experiment name.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    // Reopening starts clean without stale input or validation error, and normalizes variant-suffixed app via agentId().
    fireEvent.click(saveAction);
    const input = (await screen.findByLabelText('Experiment name')) as HTMLInputElement;
    expect(input.value).toBe(initialDefault);
    expect(screen.queryByText('Enter an experiment name.')).toBeNull();
    fireEvent.change(input, { target: { value: 'Prompt A/B' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save experiment' }));
    await waitFor(() =>
      expect(saveEvalExperiment).toHaveBeenCalledWith('hub_agent', {
        display_name: 'Prompt A/B',
        dataset_id: 'billing',
        dataset_version: 'v-aaaa',
        baseline_run_id: 'p1',
        run_ids: ['p1', 'p2'],
      }),
    );
    await waitFor(() => expect(params().get('saved')).toBe('prompt-ab'));
    expect(params().get('exp')).toBeNull();
    expect(params().get('base')).toBeNull();
    expect(toast.current()?.message).toBe('Saved Prompt A/B.');

    cleanup();
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });
    hub([]);
    renderAt('app=hub_agent&exp=p1,p2&base=p1');
    fireEvent.click(await screen.findByRole('button', { name: 'Save as experiment' }));
    const copyBtn = await screen.findByRole('button', { name: 'Copy command' });
    expect(copyBtn).toBeTruthy();
    expect(byId('adk-eval-save-experiment-command')?.textContent).toBe(
      "agents-cli eval experiment save --agent hub_agent --name 'candidate p2 vs candidate p1' --run p1 --run p2 --baseline p1",
    );
    const readonlyName = screen.getByLabelText('Experiment name') as HTMLInputElement;
    fireEvent.change(readonlyName, { target: { value: "Prompt 'v2' vs v1" } });
    const expectedCmd =
      "agents-cli eval experiment save --agent hub_agent --name 'Prompt '\\''v2'\\'' vs v1' --run p1 --run p2 --baseline p1";
    expect(byId('adk-eval-save-experiment-command')?.textContent).toBe(expectedCmd);
    fireEvent.click(copyBtn);
    expect(writeText).toHaveBeenCalledWith(expectedCmd);
    expect(await screen.findByRole('button', { name: 'Copied' })).toBeTruthy();

    // Remote team hub (host: 'remote') falls back to the CLI command twin even when the transport has saveEvalExperiment.
    cleanup();
    setAccHostOverride('remote');
    try {
      testHubClient = createFakeHubClient({
          transport: 'http',
          listEvalRuns: vi.fn(async () => listOf(RUNS)),
          getEvalRun: vi.fn(async (_a: string, id: string) => ({ schema: 'eval-runs-show/v1', run: RUNS.find((r) => r.run_id === id), cases: [], notes: [] }) as unknown as EvalRunDoc),
          listEvalExperiments: vi.fn(async (agent: string): Promise<EvalExperimentListDoc> => ({ schema: 'eval-experiments-list/v1', agent, experiments: [], notes: [] })),
          canSaveEvalExperiment: () => true,
          saveEvalExperiment,
        } as unknown as Partial<HubClient>);
      renderAt('app=hub_agent&exp=p1,p2&base=p1');
      fireEvent.click(await screen.findByRole('button', { name: 'Save as experiment' }));
      expect(await screen.findByRole('button', { name: 'Copy command' })).toBeTruthy();
      expect(byId('adk-eval-save-experiment-command')?.textContent).toBe(
        "agents-cli eval experiment save --agent hub_agent --name 'candidate p2 vs candidate p1' --run p1 --run p2 --baseline p1",
      );
      expect(screen.queryByRole('button', { name: 'Save experiment' })).toBeNull();
    } finally {
      setAccHostOverride(null);
    }

    // Read-only Manager mode (?mode=manager) falls back to the CLI command twin even when the transport has saveEvalExperiment.
    cleanup();
    testHubClient = createFakeHubClient({
        transport: 'http',
        listEvalRuns: vi.fn(async () => listOf(RUNS)),
        getEvalRun: vi.fn(async (_a: string, id: string) => ({ schema: 'eval-runs-show/v1', run: RUNS.find((r) => r.run_id === id), cases: [], notes: [] }) as unknown as EvalRunDoc),
        listEvalExperiments: vi.fn(async (agent: string): Promise<EvalExperimentListDoc> => ({ schema: 'eval-experiments-list/v1', agent, experiments: [], notes: [] })),
        canSaveEvalExperiment: () => true,
        saveEvalExperiment,
      } as unknown as Partial<HubClient>);
    renderAt('app=hub_agent&mode=manager&exp=p1,p2&base=p1');
    fireEvent.click(await screen.findByRole('button', { name: 'Save as experiment' }));
    expect(await screen.findByRole('button', { name: 'Copy command' })).toBeTruthy();
    expect(byId('adk-eval-save-experiment-command')?.textContent).toContain('agents-cli eval experiment save --agent hub_agent');
    expect(screen.queryByRole('button', { name: 'Save experiment' })).toBeNull();

    // Unversioned runs disable Copy command because a null dataset_version bookmark cannot reopen.
    cleanup();
    const unversioned = [runDoc('u1', { dataset: { id: 'billing', name: 'billing' } }), runDoc('u2', { dataset: { id: 'billing', name: 'billing' } })];
    testHubClient = createFakeHubClient({
        transport: 'http',
        listEvalRuns: vi.fn(async () => listOf(unversioned)),
        getEvalRun: vi.fn(async (_a: string, id: string) => ({ schema: 'eval-runs-show/v1', run: unversioned.find((r) => r.run_id === id), cases: [], notes: [] }) as unknown as EvalRunDoc),
        listEvalExperiments: vi.fn(async (agent: string): Promise<EvalExperimentListDoc> => ({ schema: 'eval-experiments-list/v1', agent, experiments: [], notes: [] })),
      } as unknown as Partial<HubClient>);
    renderAt('app=hub_agent&exp=u1,u2&base=u1');
    fireEvent.click(await screen.findByRole('button', { name: 'Save as experiment' }));
    expect((await screen.findByRole('button', { name: 'Copy command' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('renders 64-char sha256 dataset versions as short 7-hex hashes with full version in kit tooltip in Saved experiments (#1900)', async () => {
    const sha = `sha256:${'3'.repeat(64)}`;
    const shortSha = '3'.repeat(7);
    const runs = [
      runDoc('p1', { dataset: { id: 'billing', name: 'Billing Benchmark', version: sha } }),
      runDoc('p2', { dataset: { id: 'billing', name: 'Billing Benchmark', version: sha } }),
    ];
    const exp = { ...saved('longver', ['p1', 'p2']), dataset_version: sha };
    testHubClient = createFakeHubClient({
        transport: 'http',
        listEvalRuns: vi.fn(async () => listOf(runs)),
        getEvalRun: vi.fn(async (_a: string, id: string) => ({ schema: 'eval-runs-show/v1', run: runs.find((r) => r.run_id === id), cases: [], notes: [] }) as unknown as EvalRunDoc),
        listEvalExperiments: vi.fn(async (agent: string): Promise<EvalExperimentListDoc> => ({ schema: 'eval-experiments-list/v1', agent, experiments: [exp], notes: [] })),
      } as unknown as Partial<HubClient>);
    renderAt('app=hub_agent&experiment=billing');
    await waitFor(() => expect(byId('adk-eval-exp-saved-row-longver')).toBeTruthy());
    const row = byId('adk-eval-exp-saved-row-longver')!;
    const verEl = row.querySelector<HTMLElement>(`[data-dataset-version="${sha}"]`)!;
    expect(verEl).toBeTruthy();
    expect(verEl.textContent).toBe(`Billing Benchmark (${shortSha})`);
    expect(verEl.getAttribute('title')).toBeNull();
    fireEvent.mouseEnter(verEl);
    await waitFor(() => expect(document.querySelector('[role="tooltip"]')?.textContent).toBe(`Billing Benchmark (billing) (${sha})`));
  });

  it('shows an inline ErrorState with Refresh on the runs list when listEvalExperiments fails', async () => {
    let fail = true;
    const listEvalExperiments = vi.fn(async (agent: string): Promise<EvalExperimentListDoc> => {
      if (fail) throw new HubError('experiments read failed', 502, 'command_failed');
      return { schema: 'eval-experiments-list/v1', agent, experiments: [saved('ab', ['p1', 'p2'])], notes: [] };
    });
    testHubClient = createFakeHubClient({
        transport: 'http',
        listEvalRuns: vi.fn(async () => listOf(RUNS)),
        getEvalRun: vi.fn(async (_a: string, id: string) => ({ schema: 'eval-runs-show/v1', run: RUNS.find((r) => r.run_id === id), cases: [], notes: [] }) as unknown as EvalRunDoc),
        listEvalExperiments,
      } as unknown as Partial<HubClient>);

    renderAt('app=hub_agent&experiment=billing');
    const alert = await waitFor(() => {
      const el = byId('adk-eval-exp-saved-error');
      expect(el).toBeTruthy();
      return el!;
    });
    expect(alert.getAttribute('role')).toBe('alert');
    expect(alert.getAttribute('data-sdk-variant')).toBe('inline');
    expect(alert.textContent).toContain('experiments read failed');
    expect(byId('adk-eval-exp-saved-row-ab')).toBeNull();

    fail = false;
    fireEvent.click(byId('adk-eval-exp-saved-error-retry')!);
    await waitFor(() => expect(byId('adk-eval-exp-saved-row-ab')).toBeTruthy());
    expect(byId('adk-eval-exp-saved-error')).toBeNull();
    expect(listEvalExperiments).toHaveBeenCalledTimes(2);
  });
});

describe('HttpHubClient saved experiments routes (#1158)', () => {
  it('calls GET /api/v1/agents/{agent}/evals/experiments', async () => {
    const payload: EvalExperimentListDoc = {
      schema: 'eval-experiments-list/v1',
      agent: 'hub_agent',
      experiments: [saved('ab', ['p1', 'p2'])],
      notes: [],
    };
    const fetchImpl = vi.fn((_input: RequestInfo | URL, _init?: RequestInit) =>
      Promise.resolve(new Response(JSON.stringify(payload), { status: 200, headers: { 'Content-Type': 'application/json' } })),
    );
    const doc = await new HttpHubClient('/api/v1', fetchImpl).listEvalExperiments('hub_agent');
    expect(doc).toEqual(payload);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl.mock.calls[0]?.[0]).toBe('/api/v1/agents/hub_agent/evals/experiments');
  });
});
