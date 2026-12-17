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

import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { act, render, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { hover } from '../../../../sdk/testing/input.ts';
import { EvalRunsView } from '../../runs/EvalRunsView.tsx';
import { fixtureAgentEvals } from '../../../../platform/evals/evalsFixture.ts';
import { buildModel, defaultBaseline } from '../../../../platform/evals/experimentStats.ts';
import { ACC_GROUP_GAP, groupCornerClass } from '../../../../ui/shared/calm/statusGroup.ts';
import { sourceLabel } from '../ExperimentBits.tsx';
import { HAS_OPTIONAL_MODULES } from '../../../../hub/testing/hasOptionalModules.ts';
import { ADK_EXP_SCORE_DETAIL } from '../../../../copy.ts';

vi.mock('../../../../platform/core/runtimeScope.ts', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  listApps: () => Promise.resolve(['reference_harness', 'coding_assistant', 'gear_advisor']),
}));

const model = buildModel(fixtureAgentEvals('reference_harness', null).runs);
const tb = model.datasets.find((g) => g.dataset === 'terminal-bench-fast60');
const base = (tb ? defaultBaseline(tb.runs) : undefined)!;
const METRIC_TILES = ['score', 'metric-tests_passed', 'cost', 'time'];

const renderResults = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[`/agents/reference_harness/eval-runs?exp=${base.runId}`]}>
        <EvalRunsView />
      </MemoryRouter>
    </QueryClientProvider>,
  );

describe.skipIf(!HAS_OPTIONAL_MODULES || !tb)('one run’s results summary (`[joined tiles]`)', () => {
  it('joins scored metric tiles in TileGroup with inline operational telemetry strip above', async () => {
    renderResults();
    await waitFor(() => expect(document.getElementById('adk-eval-exp-results-tiles')).toBeTruthy());
    const facts = document.getElementById('adk-eval-exp-results-facts')!;
    expect(facts).toBeTruthy();
    expect(facts.getAttribute('data-fact-layout')).toBe('inline');
    expect(document.getElementById('adk-eval-exp-results-fact-status')).toBeTruthy();
    expect(document.getElementById('adk-eval-exp-results-fact-trials')).toBeTruthy();

    const group = document.getElementById('adk-eval-exp-results-tiles')!;
    expect(group.getAttribute('data-sdk-pattern')).toBe('tile-group');
    expect(group.className.split(' ')).toEqual(expect.arrayContaining(['grid', ACC_GROUP_GAP]));
    expect(group.className).not.toMatch(/(?<![\w-])gap-3(?![\w-])/);
    const tiles = [...group.children] as HTMLElement[];
    expect(tiles.map((t) => t.id)).toEqual(METRIC_TILES.map((k) => `adk-eval-exp-results-tile-${k}`));
    // Unmeasured (jsdom), the group is one row: the first tile rounds its start, the last its end.
    tiles.forEach((t, i) => {
      for (const c of groupCornerClass(i, METRIC_TILES.length, { columns: METRIC_TILES.length, phone: false }).split(' ')) expect(t.classList.contains(c), `${t.id} ${c}`).toBe(true);
    });
    expect(tiles[0].classList.contains('rounded-ss-card')).toBe(true);
    expect(tiles[METRIC_TILES.length - 1].classList.contains('rounded-ee-card')).toBe(true);
  });

  // No "agents-cli · Mean over 48 cases" line or verbose provenance prose on the resting card face.
  it('keeps the resting score tile calm and moves provenance details into its HoverCard', async () => {
    renderResults();
    await waitFor(() => expect(document.getElementById('adk-eval-exp-results-tile-score')).toBeTruthy());
    const tile = document.getElementById('adk-eval-exp-results-tile-score')!;
    expect(tile.textContent).not.toContain(ADK_EXP_SCORE_DETAIL.split('{')[0].trim());
    expect(tile.textContent).not.toContain(`${sourceLabel(base.source)} ·`);
    expect(tile.textContent).not.toContain('vs previous run');

    const titleBtn = tile.querySelector('h3 button')!;
    await hover(titleBtn, {}, (step) => act(step));
    await waitFor(() => expect(document.querySelector('[data-sdk-pattern="hover-card"]')).toBeTruthy());
    const hoverText = document.querySelector('[data-sdk-pattern="hover-card"]')?.textContent ?? '';
    expect(hoverText).toContain(titleBtn.textContent ?? '');
  });
});
