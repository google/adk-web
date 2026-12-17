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
 * Lettered marks on Compare's Summary, so it is clear which node is A and which is
 * B: every dumbbell mark carries its run's letter (A hollow, the others solid), and the legend at the title line's end
 * draws the same mark beside each run's name, so a mark reads as a run without a lookup.
 */
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { EvalRunsView } from '../../runs/EvalRunsView.tsx';
import { fixtureAgentEvals } from '../../../../platform/evals/evalsFixture.ts';
import { buildModel, defaultBaseline, runName } from '../../../../platform/evals/experimentStats.ts';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import { HAS_OPTIONAL_MODULES } from '../../../../hub/testing/hasOptionalModules.ts';
import { agentUrl } from '../../../../platform/core/__tests__/agentUrl.ts';

vi.mock('../../../../platform/core/runtimeScope.ts', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  listApps: () => Promise.resolve(['reference_harness', 'coding_assistant', 'gear_advisor']),
}));

const renderAt = (search: string) =>
  render(
    <ThemeProvider>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[agentUrl('/eval-runs', search)]}>
          <EvalRunsView />
        </MemoryRouter>
      </QueryClientProvider>
    </ThemeProvider>,
  );

const model = buildModel(fixtureAgentEvals('reference_harness', null).runs);
const tb = model.datasets.find((g) => g.dataset === 'terminal-bench-fast60');
const base = (tb ? defaultBaseline(tb.runs) : undefined)!;
const others = tb ? tb.runs.filter((e) => e !== base && e.finished) : [];
const kindOf = (el: Element | null | undefined) => el?.querySelector('[data-viz-run-mark]')?.getAttribute('data-viz-run-mark');

afterEach(cleanup);

describe.skipIf(!HAS_OPTIONAL_MODULES || !tb)('Compare Summary: every mark carries its run’s letter (`[lettered marks]`)', () => {
  it('letters each metric’s marks in the page’s order, A hollow and the others solid', async () => {
    renderAt(`app=reference_harness&exp=${base.runId},${others[0].runId}&base=${base.runId}`);
    await screen.findByRole('heading', { level: 1, name: 'Compare runs' });
    // A metric neither run scored draws no marks; every other row letters its marks.
    const rows = [...document.querySelectorAll('#adk-eval-exp-results-sum [role=listitem]')].filter((row) => row.querySelector('[data-viz-dumbbell-mark]'));
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      const marks = [...row.querySelectorAll('[data-viz-dumbbell-mark]')];
      const byLetter = new Map(marks.map((m) => [m.getAttribute('data-viz-dumbbell-mark'), m]));
      expect(kindOf(byLetter.get('A'))).toBe('reference');
      expect(kindOf(byLetter.get('B'))).toBe('run');
      expect(byLetter.get('A')?.textContent).toBe('A');
      expect(byLetter.get('B')?.textContent).toBe('B');
    }
  });

  it('draws the same mark beside each run’s name in the legend, three runs too', async () => {
    renderAt(`app=reference_harness&exp=${[base, ...others.slice(0, 2)].map((e) => e.runId).join(',')}&base=${base.runId}`);
    await screen.findByRole('heading', { level: 1, name: 'Compare runs' });
    const items = [...document.querySelectorAll('#adk-eval-exp-results-legend li')].filter((li) => li.querySelector('[data-viz-run-mark]'));
    const runs = [base, ...others.slice(0, 2)];
    expect(items).toHaveLength(runs.length);
    items.forEach((li, i) => {
      const mark = li.querySelector('[data-viz-run-mark]')!;
      expect(mark.textContent).toBe('ABC'[i]);
      expect(mark.getAttribute('data-viz-run-mark')).toBe(i === 0 ? 'reference' : 'run');
      expect(li.textContent).toContain(runName(runs[i]));
      // Keyed by run, so a new order fades each item in where it lands, with the chips.
      expect(li.getAttribute('data-acc-flip')).toBe(runs[i].runId);
    });
  });
});
