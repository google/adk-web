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

// Compare runs' baseline picker picks a value, so it is a select (a combobox that pops a
// listbox, `checkPattern('select')`), not a kit `Menu`. Add run stays a menu of actions.
import React, { useEffect } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { EvalRunsView } from '../../runs/EvalRunsView.tsx';
import { runJobId } from '../../../../platform/evals/evalRunModel.ts';
import { fixtureAgentEvals } from '../../../../platform/evals/evalsFixture.ts';
import { buildModel, defaultBaseline } from '../../../../platform/evals/experimentStats.ts';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import { HAS_OPTIONAL_MODULES } from '../../../../hub/testing/hasOptionalModules.ts';
import { agentUrl } from '../../../../platform/core/__tests__/agentUrl.ts';
import { checkPattern } from '../../../../sdk/testing/checkPattern.ts';
import { formatReport } from '../../../../sdk/testing/engine.ts';
import { pointer, press } from '../../../../sdk/testing/input.ts';
import { resetInputTracking } from '../../../../sdk/core/kernel/index.ts';

vi.mock('../../../../platform/core/runtimeScope.ts', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  listApps: () => Promise.resolve(['reference_harness', 'coding_assistant', 'gear_advisor']),
}));

const run = (step: () => Promise<void>) => act(step);
const key = (combo: string) => press(document, combo, run);

const seen = { search: '' };
const Probe: React.FC = () => {
  const { search } = useLocation();
  useEffect(() => {
    seen.search = search;
  }, [search]);
  return null;
};

const model = buildModel(fixtureAgentEvals('reference_harness', null).runs);
const tb = model.datasets.find((g) => g.dataset === 'terminal-bench-fast60');
const base = (tb ? defaultBaseline(tb.runs) : undefined)!;
const cand = tb?.runs.find((e) => e !== base && e.finished)!;

const renderCompare = () =>
  render(
    <ThemeProvider>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[agentUrl('/eval-runs', `app=reference_harness&exp=${base.runId},${cand.runId}&base=${base.runId}`)]}>
          <EvalRunsView />
          <Probe />
        </MemoryRouter>
      </QueryClientProvider>
    </ThemeProvider>,
  );

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  resetInputTracking();
});

const basePick = () => document.getElementById('adk-eval-exp-results-base-pick')!;

describe.skipIf(!HAS_OPTIONAL_MODULES || !tb)('V4F-04: the baseline picker is a select', () => {
  it('is a combobox that pops a listbox and passes checkPattern("select")', async () => {
    renderCompare();
    await screen.findByRole('heading', { level: 1, name: 'Compare runs' });
    const trigger = basePick();
    expect(trigger).toHaveAttribute('role', 'combobox');
    expect(trigger).toHaveAttribute('aria-haspopup', 'listbox');
    const report = await checkPattern(trigger, 'select', { run, activate: false });
    expect(report.passed, formatReport(report)).toBe(true);
  });

  it('opens on the current baseline, never as a menu; a keyboard pick makes the other run the baseline', async () => {
    renderCompare();
    await screen.findByRole('heading', { level: 1, name: 'Compare runs' });
    await act(async () => basePick().focus());
    await key('ArrowDown');
    expect(document.querySelector('[role="menu"]')).toBeNull();
    const active = document.getElementById(basePick().getAttribute('aria-activedescendant')!);
    expect(active).toHaveAttribute('aria-selected', 'true');
    const options = screen.getAllByRole('option');
    const target = options.findIndex((o) => o.getAttribute('aria-selected') !== 'true' && o.textContent?.includes(runJobId(cand)));
    expect(target).toBeGreaterThanOrEqual(0);
    await key('Home');
    for (let step = 0; step < target; step++) await key('ArrowDown');
    await key('Enter');
    expect(new URLSearchParams(seen.search).get('base')).toBe(cand.runId);
  });

  it('Add run stays a menu of actions', async () => {
    renderCompare();
    await screen.findByRole('heading', { level: 1, name: 'Compare runs' });
    await pointer(document.getElementById('adk-eval-exp-results-add')!, {}, run);
    expect(document.querySelector('[role="menu"]')).not.toBeNull();
  });
});
