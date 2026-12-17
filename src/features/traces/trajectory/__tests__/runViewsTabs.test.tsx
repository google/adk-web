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

// The trace's Run views tabs (Overview, Transcript, State, Raw) and the step's detail tabs: APG tabs keys from the tab
// that has focus (Right and Left wrap, Home, End), and the active tab names the tabpanel it labels
// (conformance `tr.tabs.run-views`).
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import { TrajectoryView } from '../TrajectoryView.tsx';
import { coreRun } from './fixtures.ts';
import { checkPattern } from '../../../../sdk/testing/checkPattern.ts';
import { formatReport } from '../../../../sdk/testing/engine.ts';
import { press } from '../../../../sdk/testing/input.ts';
import { resetInputTracking } from '../../../../sdk/core/kernel/index.ts';

vi.setConfig({ testTimeout: 30_000 });

const run = (step: () => Promise<void>) => act(step);

beforeEach(() => {
  Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1440 });
  act(() => {
    window.dispatchEvent(new Event('resize'));
  });
});
afterEach(() => {
  cleanup();
  resetInputTracking();
});

const show = () =>
  render(
    <ThemeProvider>
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <TrajectoryView id="tv" app="app" run={{ app: 'app', runId: 'r', source: 'fixture' }} model={coreRun()} />
        </MemoryRouter>
      </QueryClientProvider>
    </ThemeProvider>,
  );

const runViews = () => screen.getByRole('tablist', { name: 'Run views' });
const focusedTab = () => (document.activeElement as HTMLElement | null)?.textContent;

describe('the Run views tabs', () => {
  it('pass checkPattern("tabs"): one stop, wrapping arrows, Home, End, and the panel wiring', async () => {
    show();
    const report = await checkPattern(runViews(), 'tabs', { run });
    expect(report.passed, formatReport(report)).toBe(true);
  });

  it('move from the tab that has focus, wrap at both ends, and go to the ends with Home and End', async () => {
    show();
    const tabs = screen.getAllByRole('tab').filter((t) => runViews().contains(t));
    const names = tabs.map((t) => t.textContent);
    expect(names.length).toBeGreaterThanOrEqual(3);
    await act(async () => tabs[0]!.focus());
    await press(document, 'End', run);
    expect(focusedTab()).toBe(names.at(-1));
    await press(document, 'ArrowRight', run);
    expect(focusedTab()).toBe(names[0]);
    await press(document, 'ArrowLeft', run);
    expect(focusedTab()).toBe(names.at(-1));
    await press(document, 'Home', run);
    expect(focusedTab()).toBe(names[0]);
    // Focus on a tab other than the selected one (a click elsewhere, a screen reader's cursor): the arrows start there.
    await act(async () => tabs.at(-1)!.focus());
    await press(document, 'ArrowRight', run);
    expect(focusedTab()).toBe(names[0]);
  });

  it('name the tabpanel from the active tab, and the panel names the tab back', () => {
    show();
    const active = screen.getAllByRole('tab').find((t) => runViews().contains(t) && t.getAttribute('aria-selected') === 'true')!;
    const panel = document.getElementById(active.getAttribute('aria-controls') ?? '')!;
    expect(panel.getAttribute('role')).toBe('tabpanel');
    expect(panel.getAttribute('aria-labelledby')).toBe(active.id);
  });
});
