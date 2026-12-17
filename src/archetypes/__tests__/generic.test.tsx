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

// The generic module's note (plan Phase 4.5; exit criterion "an unknown agent kind renders through generic with a
// clear note; never silently treated as LlmAgent"): wherever an agent whose kind no module claims renders, generic
// says "No dedicated support for {kind} yet", in its own words (generic/copy.ts). voice_concierge is that agent
// (`kind: live`).
import React from 'react';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ThemeProvider } from '../../contexts/ThemeContext.tsx';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { PlaygroundPanel } from '../../features/playground/PlaygroundPanel.tsx';
import { TraceRunPage } from '../../features/traces/run/TraceRunPage.tsx';
import type { ArchetypeModule } from '../contract.ts';
import { genericNoSupport } from '../generic/copy.ts';
import { archetypesFor, registerArchetype } from '../registry.ts';
import { exampleRun } from './fakeModule.ts';

vi.setConfig({ testTimeout: 30_000 });
const SLOW = { timeout: 10_000 };
const APP = 'voice_concierge';
const RUN = 'voice_run.atif.json';

/**
 * A sample run of voice_concierge, until a trace source lists real ones. It comes the way every sample run does,
 * from a registered module's `operate.traceFixtures`; this one claims no node, so the agent still resolves to generic.
 */
const voiceRuns: ArchetypeModule = {
  id: 'voice-sample-runs',
  label: 'Voice sample runs',
  claims: () => false,
  operate: { traceFixtures: { runs: { [APP]: [{ file: RUN, format: 'atif' }] }, load: async (file) => (file === RUN ? exampleRun(APP, 'live') : null) } },
};

let unregister: () => void = () => {};
const widthDesc = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
const innerWidthDesc = Object.getOwnPropertyDescriptor(window, 'innerWidth');
beforeAll(() => {
  unregister = registerArchetype(voiceRuns);
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 900 });
  Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1440 });
});
afterAll(() => {
  unregister();
  if (widthDesc) Object.defineProperty(HTMLElement.prototype, 'clientWidth', widthDesc);
  if (innerWidthDesc) Object.defineProperty(window, 'innerWidth', innerWidthDesc);
});
afterEach(cleanup);

const NOTE = 'No dedicated support for live yet';

describe('an agent whose kind no module claims', () => {
  it('resolves to generic, whose note names the kind', () => {
    expect(archetypesFor(APP).modules.map((m) => m.id)).toEqual(['generic']);
    expect(genericNoSupport(['live'])).toBe(NOTE);
  });

  it('gets the note in the Playground panel', () => {
    const noop = vi.fn();
    render(
      <PlaygroundPanel
        app={APP}
        onClose={noop}
        onOpenTab={noop}
        userId="user"
        onUserChange={noop}
        streaming={false}
        onStreamingChange={noop}
        artifacts={[]}
        onOpenArtifact={noop}
        entries={{}}
        session={null}
        state={{}}
      />,
    );
    expect(document.getElementById('adk-playground-panel-generic-note')?.textContent).toBe(NOTE);
  });

  it('gets the note on the Traces run page, as the run’s kind', async () => {
    const { container } = render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ThemeProvider>
        <MemoryRouter initialEntries={[`/agents/${APP}/traces?trace=${RUN}`]}>
          <TraceRunPage app={APP} runId={RUN} onBack={() => {}} />
        </MemoryRouter>
</ThemeProvider>
      </QueryClientProvider>,
    );
    await waitFor(() => expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(`What does ${APP} do?`), SLOW);
    expect(container.querySelector('h1')).toBeTruthy();
    // The run's kind sits in Run details inside Run overview.
    const rd = await waitFor(() => {
      const el = document.getElementById('adk-trace-run-view-detail-rd');
      expect(el).toBeTruthy();
      return el!;
    }, SLOW);
    fireEvent.click(rd);
    expect(rd.parentElement!.textContent).toContain(NOTE);
  });
});
