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

// The run page walked on every fleet agent's sample runs (jsdom): it opens on the run's first ask,
// shows only core while no lens or platform is declared, and its step panel follows the keys.
import React from 'react';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { traceFixtures } from '../../fixtures/index.ts';
import { TraceRunPage, ingestMapFor } from '../TraceRunPage.tsx';
import { loadTraceRun } from '../loadRun.ts';

// Rendering the whole page under jsdom is slow on a loaded machine.
vi.setConfig({ testTimeout: 30_000 });
const SLOW = { timeout: 10_000 };

const widthDesc = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 900 });
});
afterAll(() => {
  if (widthDesc) Object.defineProperty(HTMLElement.prototype, 'clientWidth', widthDesc);
});
afterEach(cleanup);

const renderPage = (app: string, runId: string) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ThemeProvider>
      <MemoryRouter initialEntries={[`/agents/${app}/traces?trace=${runId}`]}>
        <TraceRunPage app={app} runId={runId} onBack={() => {}} />
      </MemoryRouter>
</ThemeProvider>
    </QueryClientProvider>,
  );

const RUNS = Object.entries(traceFixtures()).flatMap(([app, fixtures]) => fixtures.map((f) => [app, f.file, f.format] as const));

describe('the run page on every sample run', () => {
  it.each(RUNS)('%s · %s', async (app, file, format) => {
    const ingest = ingestMapFor(app);
    const { container } = renderPage(app, file);
    if (format !== 'atif' && !ingest[format]) {
      // No installed extension reads the driver's format: the page says so, and draws nothing else.
      expect(await screen.findByRole('alert', {}, SLOW)).toHaveTextContent(`No installed extension reads ${format} runs`);
      expect(container.querySelector('[role="treegrid"]')).toBeNull();
      return;
    }
    const loaded = await loadTraceRun(app, file, ingest);
    const model = loaded!.model;
    await waitFor(() => expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(model.turns[0].ask), SLOW);
    await waitFor(() => expect(container.querySelector('[data-adk-page-body="shown"]')).toBeTruthy(), SLOW);

    // The one trajectory view: a treegrid of the run's steps, and the Run overview beside it.
    await waitFor(() => expect(container.querySelector('[role="treegrid"]')).toBeTruthy(), SLOW);
    expect(container.querySelectorAll('[role="row"][data-row]').length).toBeGreaterThan(0);
    const first = container.querySelector<HTMLElement>('[role="row"][data-row][tabindex="0"]') as HTMLElement;
    act(() => {
      first.focus();
      fireEvent.keyDown(first, { key: 'Enter' });
    });
    await waitFor(() => expect(first.getAttribute('aria-selected')).toBe('true'), SLOW);
    // No Approve or Deny anywhere in Traces.
    expect(screen.queryByRole('button', { name: /^(approve|deny)$/i })).toBeNull();
  });

  it('says so when the run is not in the agent’s traces', async () => {
    renderPage('llm_assistant', 'nope.atif.json');
    expect(await screen.findByText(/isn’t in llm_assistant’s traces/, {}, SLOW)).toBeTruthy();
  });
});
