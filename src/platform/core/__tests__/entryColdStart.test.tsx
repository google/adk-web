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

// An extension's entry on a cold start reads its own pages first (03-hooks.md 3.2: a hook costs a Python start and the
// hub's slots are few): no eval summary, merged metrics or trace series is asked for on load or after it settles (C9
// removed background nav badge polling), and the first page's body is asked for together with the pages list, never after it.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { ROUTES } from '../../../routes.ts';
import { HubError, type HubClient, type TraceSeriesDoc } from '../../../hub/index.ts';
import { createFakeHubClient } from '../../../hub/testing/createFakeHubClient.ts';
import { UiStateProvider } from '../../../contexts/UiStateContext.tsx';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { Shell } from '../../../app/Shell.tsx';
import { PlatformQueryProvider } from '../../query/index.ts';
import { panelKeys } from '../../extensions/agentPanelsSource.ts';
import { ExtensionEntryPage } from '../../../features/extensions/entries/ExtensionEntryPage.tsx';
import { rememberEntryPage, rememberedEntryPage } from '../../../features/extensions/entries/entryFirstPage.ts';
import { resetAccModeForTests, setAccMode } from '../../shared/mode.ts';
import { completeOnboarding, resetOnboarding } from '../../onboarding/onboardingSession.ts';
import { restoreViewport } from '../../../ui/shared/testing/viewport.ts';
import { SUBSTRATE_AS_SERVED, servedActions, servedPanel, servedPanels, servedRows, servedSession, servedTabs } from './fixtures/fakeFleetExtension.ts';

const ext = SUBSTRATE_AS_SERVED;
const FLEET_ROW = servedRows(ext)[0];
const pages = (mode: 'builder' | 'manager', admin = false) => servedPanels(ext, 'fleet-ns', { admin }).panels.filter((p) => p.placement?.mode === mode);

/** A read the test finishes by hand. */
const held = <T,>() => {
  let release: (value: T) => void = () => {};
  const promise = new Promise<T>((resolve) => (release = resolve));
  return { promise, release };
};

let currentHub: HubClient = createFakeHubClient();

function serve(over: Partial<HubClient> = {}, { admin = false } = {}) {
  const client = createFakeHubClient({
    transport: 'http',
    getSession: async () => servedSession(ext),
    listAgents: async () => ({ schema: 'agents-list/v1', rows: servedRows(ext) }),
    listAgentTabs: vi.fn(async (agent: string) => servedTabs(ext, agent)),
    listAgentActions: vi.fn(async (agent: string) => servedActions(ext, agent, { admin })),
    listAgentPanels: vi.fn(async (agent: string) => servedPanels(ext, agent, { admin })),
    getAgentPanel: vi.fn(async (agent: string, id: string) => servedPanel(ext, agent, id, { admin })),
    summarizeEvalRuns: vi.fn(async () => ({ schema: 'eval-runs-summary/v1' as const, agents: [], errors: [] })),
    getMetrics: vi.fn(async (window) => ({ schema: 'metrics/v1' as const, window, metrics: [], rows: [], notes: [] })),
    getTraceSeries: vi.fn(async (agent: string) => ({ schema: 'trace-series/v1' as const, agent, env: 'prod', bucket: '1d', buckets: [], notes: [] }) as unknown as TraceSeriesDoc),
    ...over,
  });
  currentHub = client;
  return client;
}

const renderEntry = (mode: 'builder' | 'manager', search = '', queries = new QueryClient({ defaultOptions: { queries: { retry: false } } })) => {
  setAccMode(mode);
  render(
    <PlatformQueryProvider client={currentHub} queryClient={queries}>
      <ThemeProvider>
        <UiStateProvider>
          <MemoryRouter initialEntries={[`${ROUTES.DEV_TOOLS_ADK_ENTRY}/${ext.name}/${mode}${search}`]}>
            <Shell>
              <Routes>
                <Route path={`${ROUTES.DEV_TOOLS_ADK_ENTRY}/:extension/:mode/:page?`} element={<ExtensionEntryPage />} />
                <Route path="*" element={null} />
              </Routes>
            </Shell>
          </MemoryRouter>
        </UiStateProvider>
      </ThemeProvider>
    </PlatformQueryProvider>,
  );
  return queries;
};

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

beforeEach(() => {
  completeOnboarding('builder', { allModes: true, client: createFakeHubClient() });
  window.localStorage.clear();
});
afterEach(() => {
  cleanup();
  restoreViewport();
  resetOnboarding(createFakeHubClient());
  currentHub = createFakeHubClient();
  resetAccModeForTests();
});

describe.each(['builder', 'manager'] as const)('the %s entry on a cold start', (mode) => {
  it('asks for no eval summary, metrics or trace series before or after the entry body settles', async () => {
    const body = held<Awaited<ReturnType<HubClient['getAgentPanel']>>>();
    const client = serve({ getAgentPanel: vi.fn(() => body.promise) }, { admin: true });
    renderEntry(mode);

    await waitFor(() => expect(client.getAgentPanel).toHaveBeenCalled());
    await wait(600);
    expect(client.summarizeEvalRuns).not.toHaveBeenCalled();
    expect(client.getMetrics).not.toHaveBeenCalled();
    expect(client.getTraceSeries).not.toHaveBeenCalled();

    body.release(servedPanel(ext, 'fleet-ns', pages(mode, true)[0].id, { admin: true }));
    await screen.findByRole('tablist', { name: `${ext.label} pages` });
    await wait(100);
    expect(client.summarizeEvalRuns).not.toHaveBeenCalled();
    expect(client.getMetrics).not.toHaveBeenCalled();
    expect(client.getTraceSeries).not.toHaveBeenCalled();
  });
});

describe('the first page body', () => {
  const [first, second] = pages('builder');

  it('is asked for with the pages list when the URL names the page', async () => {
    const list = held<Awaited<ReturnType<HubClient['listAgentPanels']>>>();
    const client = serve({ listAgentPanels: vi.fn(() => list.promise) });
    renderEntry('builder', `/${second.id}`);

    await waitFor(() => expect(client.getAgentPanel).toHaveBeenCalledWith('fleet-ns', second.id, expect.anything(), expect.anything()));
    expect(client.listAgentPanels).toHaveBeenCalled();
    expect(screen.queryByRole('tablist', { name: `${ext.label} pages` })).toBeNull();

    list.release(servedPanels(ext, 'fleet-ns'));
    expect(await screen.findByRole('tablist', { name: `${ext.label} pages` })).toBeTruthy();
    expect(vi.mocked(client.getAgentPanel).mock.calls.filter((c) => c[1] === second.id)).toHaveLength(1);
  });

  it("is the first page the hook listed last time when the URL names none, whatever that page is", async () => {
    const list = held<Awaited<ReturnType<HubClient['listAgentPanels']>>>();
    const client = serve({ listAgentPanels: vi.fn(() => list.promise) });
    rememberEntryPage(FLEET_ROW, 'builder', second.id);
    renderEntry('builder');

    await waitFor(() => expect(client.getAgentPanel).toHaveBeenCalledWith('fleet-ns', second.id, expect.anything(), expect.anything()));
    expect(client.getAgentPanel).not.toHaveBeenCalledWith('fleet-ns', first.id, expect.anything(), expect.anything());
    list.release(servedPanels(ext, 'fleet-ns'));
    await screen.findByRole('tablist', { name: `${ext.label} pages` });
  });

  it('is not asked for before the list when nothing names a page: the list says which', async () => {
    const list = held<Awaited<ReturnType<HubClient['listAgentPanels']>>>();
    const client = serve({ listAgentPanels: vi.fn(() => list.promise) });
    renderEntry('builder');

    await waitFor(() => expect(client.listAgentPanels).toHaveBeenCalled());
    await wait(100);
    expect(client.getAgentPanel).not.toHaveBeenCalled();
    list.release(servedPanels(ext, 'fleet-ns'));
    await waitFor(() => expect(client.getAgentPanel).toHaveBeenCalledWith('fleet-ns', first.id, expect.anything(), expect.anything()));
  });

  it('remembers the first page the list gives, for the next cold start', async () => {
    serve();
    renderEntry('builder');
    await screen.findByRole('tablist', { name: `${ext.label} pages` });
    cleanup();

    const client = serve({ listAgentPanels: vi.fn(() => new Promise<never>(() => {})) });
    renderEntry('builder');
    await waitFor(() => expect(client.getAgentPanel).toHaveBeenCalledWith('fleet-ns', first.id, expect.anything(), expect.anything()));
  });

  it('stops being watched once the list is in, when the page it guessed is listed but not first', async () => {
    const client = serve();
    rememberEntryPage(FLEET_ROW, 'builder', second.id);
    const queries = renderEntry('builder');
    await screen.findByRole('tablist', { name: `${ext.label} pages` });
    await waitFor(() => expect(client.getAgentPanel).toHaveBeenCalledWith('fleet-ns', first.id, expect.anything(), expect.anything()));
    // The page draws the list's first; nothing keeps the hidden guess fresh (a refetch on focus would ask the hook again).
    expect(queries.getQueryCache().find({ queryKey: panelKeys.body(FLEET_ROW, second.id), exact: true })?.getObserversCount() ?? 0).toBe(0);
  });

  it('forgets a remembered page the list lacks and offers no other (a member on an entry whose page is for admins)', async () => {
    const client = serve();
    rememberEntryPage(FLEET_ROW, 'manager', 'audit');
    renderEntry('manager');
    await waitFor(() => expect(client.getAgentPanel).toHaveBeenCalledWith('fleet-ns', 'audit', expect.anything(), expect.anything()));
    await waitFor(() => expect(client.listAgentPanels).toHaveBeenCalled());
    await waitFor(() => expect(rememberedEntryPage(FLEET_ROW, 'manager')).toBeUndefined());
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('is dropped when the list lacks the page: the page shows the list\'s first and the early read is gone', async () => {
    const list = held<Awaited<ReturnType<HubClient['listAgentPanels']>>>();
    const client = serve({ listAgentPanels: vi.fn(() => list.promise) });
    rememberEntryPage(FLEET_ROW, 'builder', 'retired');
    const queries = renderEntry('builder');
    await waitFor(() => expect(client.getAgentPanel).toHaveBeenCalledWith('fleet-ns', 'retired', expect.anything(), expect.anything()));

    list.release(servedPanels(ext, 'fleet-ns'));
    await screen.findByRole('tablist', { name: `${ext.label} pages` });
    await waitFor(() => expect(client.getAgentPanel).toHaveBeenCalledWith('fleet-ns', first.id, expect.anything(), expect.anything()));
    await waitFor(() => expect(queries.getQueryState(panelKeys.body(FLEET_ROW, 'retired'))).toBeUndefined());
    expect(screen.getByRole('tab', { name: first.title, selected: true })).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('a body read that fails with a 5xx', () => {
  const [first] = pages('builder');
  const busy = (status = 500) => new HubError(`HTTP ${status}`, status, 'bad_response');
  const failing = (times: number, status = 500) => {
    let calls = 0;
    return vi.fn(async (agent: string, id: string) => {
      if (++calls <= times) throw busy(status);
      return servedPanel(ext, agent, id);
    });
  };

  it("is asked again within 2 s when the entry's own read failed (no early guess), and the page draws", async () => {
    const client = serve({ getAgentPanel: failing(1) });
    renderEntry('builder');
    await waitFor(() => expect(client.getAgentPanel).toHaveBeenCalledTimes(1));
    const failedAt = Date.now();
    await waitFor(() => expect(client.getAgentPanel).toHaveBeenCalledTimes(2), { timeout: 3000 });
    expect(Date.now() - failedAt).toBeLessThan(2000);
    expect(await screen.findByRole('tablist', { name: `${ext.label} pages` })).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('does not hold the normal read back when the early read failed, once the list arrives', async () => {
    const list = held<Awaited<ReturnType<HubClient['listAgentPanels']>>>();
    const client = serve({ listAgentPanels: vi.fn(() => list.promise), getAgentPanel: failing(1, 502) });
    rememberEntryPage(FLEET_ROW, 'builder', first.id);
    renderEntry('builder');
    await waitFor(() => expect(client.getAgentPanel).toHaveBeenCalledTimes(1));
    list.release(servedPanels(ext, 'fleet-ns'));
    await waitFor(() => expect(client.getAgentPanel).toHaveBeenCalledTimes(2), { timeout: 3000 });
    expect(await screen.findByRole('tablist', { name: `${ext.label} pages` })).toBeTruthy();
  });

  it('is retried twice at most', async () => {
    const client = serve({ getAgentPanel: failing(99) });
    renderEntry('builder');
    await waitFor(() => expect(client.getAgentPanel).toHaveBeenCalledTimes(3), { timeout: 5000 });
    await wait(1500);
    expect(client.getAgentPanel).toHaveBeenCalledTimes(3);
  }, 10_000);

  it("is not retried for the hub's own failure (a hook that timed out) or a 4xx", async () => {
    const client = serve({ getAgentPanel: vi.fn(async () => { throw new HubError('its hook took longer than 20s.', 502, 'command_failed'); }) });
    renderEntry('builder');
    await waitFor(() => expect(client.getAgentPanel).toHaveBeenCalledTimes(1));
    await wait(1500);
    expect(client.getAgentPanel).toHaveBeenCalledTimes(1);
  });

  it('is not retried for a 4xx', async () => {
    const client = serve({ getAgentPanel: vi.fn(async () => { throw busy(404); }) });
    renderEntry('builder');
    await waitFor(() => expect(client.getAgentPanel).toHaveBeenCalledTimes(1));
    await wait(1500);
    expect(client.getAgentPanel).toHaveBeenCalledTimes(1);
  });
});
