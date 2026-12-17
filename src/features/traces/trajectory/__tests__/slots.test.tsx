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

// What lenses and platform contributions put in the one trajectory view: step blocks, run facts, marks and badges,
// and nothing when none is declared (strict gating).
import React from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { TraceContributions, ResolvedTraceLens } from '../../registry.ts';
import type { ExtensionTracePlatform } from '../../traceSlots.ts';
import { TrajectoryView } from '../TrajectoryView.tsx';
import { coreRun } from './fixtures.ts';

// The split view (Run overview beside the steps) opens from 1280 px.
beforeEach(() => Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1440 }));
afterEach(cleanup);

const lens: ResolvedTraceLens = {
  moduleId: 'test-lens',
  id: 'llm-agent',
  matches: () => true,
  palette: {},
  stepRenderers: [{ id: 'facts', kinds: ['agent', 'tool'], blocks: () => [{ kind: 'facts', title: 'Lens facts', rows: [{ label: 'Node', value: 'n1' }] }] }],
};
const platform: ExtensionTracePlatform = {
  extensionId: 'test-platform',
  timelineMarks: async () => [{ id: 'm1', label: 'Wake', step: 2, kind: 'wake' }],
  runFacts: async () => [{ label: 'Actor', value: 'alice' }],
  stepBadges: async () => ({ 1: { label: 'Cold start', tone: 'bad' } }),
};

const show = (contributions: TraceContributions) =>
  render(
    <ThemeProvider>
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <TrajectoryView id="tv" app="app" run={{ app: 'app', runId: 'r', source: 'fixture' }} model={coreRun()} contributions={contributions} />
        </MemoryRouter>
      </QueryClientProvider>
    </ThemeProvider>,
  );

const toolRow = () => screen.getAllByRole('row').find((r) => r.dataset.kind === 'tool') as HTMLElement;

describe('declared slots', () => {
  it('adds a lens’s step blocks to the Tool tab', () => {
    show({ lenses: [lens], platform: [] });
    fireEvent.click(toolRow());
    expect(screen.getByText('Lens facts')).toBeTruthy();
  });

  it('shows a platform’s run facts and marks on the Run overview, and its badge on the step', async () => {
    show({ lenses: [], platform: [platform] });
    // The mark is on the Run overview's Events list and, with its label, on the run band.
    await waitFor(() => expect(document.querySelector('[data-trace-mark="wake"]')?.textContent).toContain('Wake'));
    expect(document.querySelector('[data-mark-labels]')?.textContent).toContain('Wake');
    fireEvent.click(screen.getByRole('button', { name: /Run details/ }));
    expect(screen.getByText('alice')).toBeTruthy();
    fireEvent.click(toolRow());
    expect(document.querySelector('[data-trace-badges]')?.textContent).toBe('Cold start');
    // Above the tab body of any step, not on the Tool tab only.
    fireEvent.click(screen.getAllByRole('row').find((r) => r.dataset.kind === 'model')!);
    expect(document.querySelector('[data-trace-badges]')?.textContent).toBe('Cold start');
  });

  it('draws no band, episodes, facts or badges when no lens and no platform is declared', () => {
    const { container } = show({ lenses: [], platform: [] });
    // The band is every run's; the phase strip is the lens's.
    expect(container.querySelector('[id$="-band"] button[tabindex="-1"]')).toBeNull();
    expect(container.querySelector('[data-kind="ep"]')).toBeNull();
    expect(container.querySelector('[data-trace-badges]')).toBeNull();
    expect(screen.queryByText('Events')).toBeNull();
  });
});
