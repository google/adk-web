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

// "Replay from here": the action only where the Playground passes `replay`, only on a user message, above the tabs.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import type { AtifModel } from '../../../../platform/traces/atifModel.ts';
import { TraceRunPage } from '../../run/TraceRunPage.tsx';
import { TrajectoryView } from '../TrajectoryView.tsx';
import { coreRun } from './fixtures.ts';

vi.setConfig({ testTimeout: 30_000 });

const setWidth = (w: number) => {
  Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: w });
  act(() => {
    window.dispatchEvent(new Event('resize'));
  });
};
beforeEach(() => setWidth(1440));
afterEach(cleanup);

const show = (model: AtifModel, props: Partial<React.ComponentProps<typeof TrajectoryView>> = {}) =>
  render(
    <ThemeProvider>
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <TrajectoryView id="tv" app="app" run={{ app: 'app', runId: 'r', source: 'fixture' }} model={model} {...props} />
        </MemoryRouter>
      </QueryClientProvider>
    </ThemeProvider>,
  );
// coreRun's rows: s1 and s5 are user messages, s2, s4, s6 and s8 model calls, s3 and s7 tool calls.
const row = (id: string) => screen.getAllByRole('row').find((r) => r.dataset.row === id) as HTMLElement;
const replayButton = () => screen.queryByRole('button', { name: 'Replay from here' });

describe('Replay from here in the trajectory view', () => {
  it('shows only with `replay`, and only on a user message', () => {
    const { unmount } = show(coreRun());
    fireEvent.click(row('s5'));
    expect(replayButton()).toBeNull();
    unmount();

    show(coreRun(), { replay: { onReplay: vi.fn() } });
    for (const model of ['s2', 's4', 's6', 's8']) {
      fireEvent.click(row(model));
      expect(replayButton()).toBeNull();
    }
    for (const tool of ['s3', 's7']) {
      fireEvent.click(row(tool));
      expect(replayButton()).toBeNull();
    }
    fireEvent.click(row('s5'));
    expect(replayButton()).toBeTruthy();
  });

  it('sits above the tabs, not in the tab panel, and says what it does', async () => {
    show(coreRun(), { replay: { onReplay: vi.fn() } });
    fireEvent.click(row('s5'));
    const button = replayButton()!;
    expect(button.closest('[role="tabpanel"]')).toBeNull();
    expect(button.compareDocumentPosition(screen.getByRole('tablist')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.mouseEnter(button);
    expect(button.getAttribute('title')).toBeNull();
    expect(await screen.findByText(/re-run/)).toBeTruthy();
  });

  it('hands over the step and its message on a click, at 1440 px and on a phone', () => {
    const onReplay = vi.fn();
    const { unmount } = show(coreRun(), { replay: { onReplay } });
    fireEvent.click(row('s5'));
    fireEvent.click(replayButton()!);
    expect(onReplay).toHaveBeenLastCalledWith({ stepId: 4, prompt: 'Cancel order ORD-1002' });
    unmount();

    setWidth(390);
    show(coreRun(), { replay: { onReplay }, compact: true });
    fireEvent.click(row('s5'));
    fireEvent.click(replayButton()!);
    expect(onReplay).toHaveBeenLastCalledWith({ stepId: 4, prompt: 'Cancel order ORD-1002' });
  });
});

describe('Replay stays in the Playground', () => {
  it('the Traces page never shows it, whichever step is open', async () => {
    const load = async (app: string, runId: string) => ({ ref: { app, runId, source: 'fixture' as const }, model: coreRun() });
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ThemeProvider>
          <MemoryRouter initialEntries={['/agents/app/traces?trace=r']}>
            <TraceRunPage app="app" runId="r" onBack={() => {}} load={load} />
          </MemoryRouter>
        </ThemeProvider>
      </QueryClientProvider>,
    );
    await screen.findByRole('treegrid', {}, { timeout: 10_000 });
    for (const step of document.querySelectorAll<HTMLElement>('[role="row"][data-row^="s"]')) {
      fireEvent.click(step);
      expect(replayButton()).toBeNull();
    }
  });

  // Every `<TrajectoryView` outside the Playground (the Traces page, the Eval case) leaves `replay` off.
  const sources = import.meta.glob('../../../**/*.tsx', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
  it('only the Playground’s Trace tab passes `replay`', () => {
    const users = Object.entries(sources).filter(([f, src]) => /<TrajectoryView\b/.test(src) && !/\.test\.tsx$/.test(f) && !f.endsWith('TrajectoryView.tsx'));
    expect(users.map(([f]) => f.split('/').pop()).sort()).toEqual(['ExperimentCase.tsx', 'TraceTab.tsx', 'TrajectoryPage.tsx']);
    for (const [f, src] of users) expect(/\breplay\b/.test(src), f).toBe(f.endsWith('TraceTab.tsx'));
  });
});
