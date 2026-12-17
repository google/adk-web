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
 * The Eval runs page against route 6's fixture: one list with no tab row, a row opens one experiment, two checked open Compare with the baseline chip, the delta chip and the
 * noise badge, the cases filter narrows rows, and a case opens the peek drawer that J and K walk.
 */
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { EvalRunsView } from '../../runs/EvalRunsView.tsx';
import { CrumbBack } from '../../../../ui/shared/testing/crumbBack.tsx';
import { ACC_BREADCRUMB_BACK_ID } from '../../../../ui/shared/tabs/breadcrumbSubview.ts';
import { fixtureAgentEvals } from '../../../../platform/evals/evalsFixture.ts';
import { buildModel, defaultBaseline, runName } from '../../../../platform/evals/experimentStats.ts';
import { HAS_OPTIONAL_MODULES } from '../../../../hub/testing/hasOptionalModules.ts';
import { agentUrl } from '../../../../platform/core/__tests__/agentUrl.ts';

vi.mock('../../../../platform/core/runtimeScope.ts', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  listApps: () => Promise.resolve(['reference_harness', 'coding_assistant', 'gear_advisor']),
}));

const renderAt = (search: string) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[agentUrl('/eval-runs', search)]}>
        <EvalRunsView />
        <CrumbBack />
      </MemoryRouter>
    </QueryClientProvider>,
  );

const model = buildModel(fixtureAgentEvals('reference_harness', null).runs);
const tbFound = model.datasets.find((g) => g.dataset === 'terminal-bench-fast60');
const tb = tbFound!;
const base = (tbFound ? defaultBaseline(tbFound.runs) : undefined)!;
const cand = tbFound?.runs.find((e) => e !== base && e.finished)!;
const byId = (id: string) => document.getElementById(id);

afterEach(cleanup);

describe.skipIf(!HAS_OPTIONAL_MODULES || !tbFound)('Eval runs list', () => {
  it('is one list with no tab row, whatever the old link asked for', async () => {
    renderAt('app=reference_harness&tab=runs');
    expect((await screen.findAllByText(/terminal-bench-fast60/)).length).toBeGreaterThan(0);
    expect(screen.queryByRole('group', { name: /runs|experiments/i })).toBeNull();
    expect(screen.queryByRole('tab')).toBeNull();
  });

  it('opens on the most recently active dataset with one table', async () => {
    renderAt('app=reference_harness');
    await waitFor(() => expect(byId('adk-eval-exp-table-terminal-bench-fast60')).toBeTruthy());
    expect(byId('adk-eval-exp-table-swe-bench-lite-8')).toBeNull();
    expect(byId(`adk-eval-exp-row-${base.runId}`)).toBeTruthy();
    expect(byId('adk-eval-exp-set-terminal-bench-fast60-count')?.textContent).toContain(String(tb.runs.length));
  });

  it('scopes the runs to one dataset, as an old link to its folder does', async () => {
    renderAt('app=reference_harness&experiment=terminal-bench-fast60');
    await waitFor(() => expect(byId(`adk-eval-exp-row-${base.runId}`)).toBeTruthy());
    await waitFor(() => expect(byId('adk-eval-exp-table-swe-bench-lite-8')).toBeNull());
    expect(screen.getByRole('heading', { level: 1, name: 'Evaluations' })).toBeTruthy();
  });

  it('opens one run from its row', async () => {
    renderAt('app=reference_harness&experiment=terminal-bench-fast60');
    await waitFor(() => expect(byId('adk-eval-exp-table-terminal-bench-fast60')).toBeTruthy());
    fireEvent.click(byId(`adk-eval-exp-row-${cand.runId}`)!);
    expect(screen.getByRole('heading', { level: 1, name: cand.candidate.name })).toBeTruthy();
    expect(byId('adk-eval-exp-results-tile-score')).toBeTruthy();
    expect(byId('adk-eval-exp-run-switcher')?.textContent).toContain(cand.candidate.name!);
    expect(byId('adk-eval-exp-results-facts')).toBeTruthy();
  });

  it('compares two checked runs with the flagged baseline first, a delta chip and a noise badge', async () => {
    renderAt('app=reference_harness&experiment=terminal-bench-fast60');
    await waitFor(() => expect(byId('adk-eval-exp-table-terminal-bench-fast60')).toBeTruthy());
    fireEvent.click(byId(`adk-eval-exp-select-${cand.runId}`)!);
    fireEvent.click(byId(`adk-eval-exp-select-${base.runId}`)!);
    fireEvent.click(byId('adk-eval-exp-compare')!);
    expect(screen.getByRole('heading', { level: 1, name: 'Compare runs' })).toBeTruthy();
    expect(byId('adk-eval-exp-results-chip-base')?.textContent).toContain(base.candidate.name!);
    expect(byId(`adk-eval-exp-results-chip-${cand.runId}`)).toBeTruthy();
    const noise = byId(`adk-eval-exp-results-noise-${cand.runId}`)!;
    const cmp = model.comparison(base, cand, 'reward');
    expect(noise.getAttribute('data-noise')).toBe(typeof cmp.p === 'number' && cmp.p < 0.05 ? 'significant' : 'noise');
    expect(byId(`adk-eval-exp-results-delta-${cand.runId}`)).toBeTruthy();
  });

  it('groups the cases by how each moved, the regressions first, and opens the lead run’s case page', async () => {
    const cmp = model.comparison(base, cand, 'reward');
    renderAt(`app=reference_harness&exp=${base.runId},${cand.runId}&base=${base.runId}`);
    await screen.findByRole('heading', { level: 1, name: 'Compare runs' });
    // One button per case in the baseline's column, the same case on its line in B's.
    const rows = () => [...document.querySelectorAll<HTMLElement>('button[id^="adk-eval-exp-results-row-"]')];
    expect(rows()).toHaveLength(tb.cases.length);
    expect(document.querySelectorAll('[id^="adk-eval-exp-results-row-"][id$="-B"]')).toHaveLength(tb.cases.length);
    const worse = byId('adk-eval-exp-results-A-group-worse');
    if (cmp.worse) expect(worse?.textContent).toBe(`Worse in B${cmp.worse}`);
    else expect(worse).toBeNull();
    const order = rows().map((r) => r.id.replace('adk-eval-exp-results-row-', ''));
    expect(order.slice(0, cmp.worse).every((n) => (cmp.perCase.get(n)?.delta ?? 0) < 0)).toBe(true);

    const first = rows()[0];
    fireEvent.click(first);
    expect(byId('adk-eval-exp-case')).toBeTruthy();
    expect(byId('adk-eval-exp-peek')).toBeNull();
    const activeRunTab = byId('adk-eval-exp-case')?.querySelector('[id^="adk-eval-exp-case-runs-"][aria-selected="true"]');
    expect(activeRunTab?.textContent).toContain(runName(base));
    expect(activeRunTab?.textContent).not.toContain(runName(cand));
    expect(byId('adk-eval-exp-case-tcount')?.textContent).toBe('1 of 3');
    fireEvent.click(byId('adk-eval-exp-case-tnext')!);
    expect(byId('adk-eval-exp-case-tcount')?.textContent).toBe('2 of 3');
    fireEvent.click(byId(ACC_BREADCRUMB_BACK_ID)!);
    expect(rows()).toHaveLength(tb.cases.length);
  });

  it('does not badge a running run as Best (#217)', async () => {
    renderAt('app=reference_harness&experiment=terminal-bench-fast60');
    await waitFor(() => expect(byId('adk-eval-exp-table-terminal-bench-fast60')).toBeTruthy());
    const running = tb.runs.find((e) => !e.finished)!;
    expect(running).toBeTruthy();
    const runningRow = byId(`adk-eval-exp-row-${running.runId}`)!;
    expect(runningRow.textContent).toContain('Running');
    expect(runningRow.textContent).not.toContain('Best');
    expect(byId(`adk-eval-exp-behind-${running.runId}`)).toBeNull();
  });
});
