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

// An extension action that returns a one-time link opens it in a tab ACC opens at the click: the tab shows
// "Opening <agent>" on an ACC route, runs the action there and goes on to the link, or says what went wrong.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { HubError, type AgentActionResult, type AgentActionSpec, type AgentActionsDoc, type AgentRow, type HubClient } from '../../../hub/index.ts';
import { createFakeHubClient } from '../../../hub/testing/createFakeHubClient.ts';
import { resetAccModeForTests } from '../../../platform/shared/mode.ts';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { AgentActions } from '../../../platform/fleet/AgentActions.tsx';
import { ActionTabPage } from '../ActionTabPage.tsx';
import { openActionTab, takeActionTabRequest, type ActionTabRequest } from '../../../platform/fleet/actionTab.ts';

import { PlatformQueryProvider } from '../../../platform/query/index.ts';

let testHubClient: HubClient | undefined;
const FLEET = 'proj/zone/cluster/ns';
const LINK = 'https://boxes.example/s/elia/?acli_link=secret-token';
const row: AgentRow = { agent: 'elia', target: 'substrate', extension: 'substrate', where: FLEET, fleet: FLEET, state: 'asleep', you_can: ['view'], stage: 'Dev' };
const OPEN: AgentActionSpec = { extension: 'substrate', id: 'open', title: 'Open', destructive: false, result: 'url', params: [] };
const doc = (...actions: AgentActionSpec[]): AgentActionsDoc => ({ schema: 'agent-actions/v1', agent: 'elia', actions, notes: [] });
const result = (over: Partial<AgentActionResult> = {}): AgentActionResult => ({
  schema: 'agent-action-result/v1',
  agent: 'elia',
  extension: 'substrate',
  action: 'open',
  outcome: 'ok',
  message: 'open elia within a minute',
  url: LINK,
  one_time: true,
  ...over,
});

type Run = HubClient['runAgentAction'];

const open = vi.fn();
beforeEach(() => {
  open.mockReset();
  vi.stubGlobal('open', open);
  localStorage.clear();
});
afterEach(() => {
  cleanup();
  testHubClient = undefined;
  resetAccModeForTests();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  document.head.querySelectorAll('meta[name="referrer"]').forEach((m) => m.remove());
});

const fakeTab = () => ({ opener: 'set' as unknown, closed: false, close: vi.fn() });

/** Clicks Open on elia's row and returns the address of the tab it opened; `keep` leaves the row on the page. */
const clickOpen = async (run: Run, { keep = false } = {}): Promise<string> => {
  const tab = fakeTab();
  open.mockReturnValue(tab);
  testHubClient = createFakeHubClient({ transport: 'http', listAgentActions: vi.fn(async () => doc(OPEN)), runAgentAction: run });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <PlatformQueryProvider client={testHubClient} queryClient={client}>
      <MemoryRouter><AgentActions id="acts" row={row} /></MemoryRouter>
    </PlatformQueryProvider>,
  );
  fireEvent.click(await screen.findByRole('button', { name: 'Open elia' }));
  expect(tab.opener).toBeNull();
  if (!keep) cleanup();
  return open.mock.calls[0][0] as string;
};

/** The opened tab's page, at the route the click opened, mounted twice over as the app's StrictMode does. */
const renderTab = (address: string, leave = vi.fn()) => {
  const route = new URL(address).hash.slice(1);
  render(
    <React.StrictMode>
      <PlatformQueryProvider client={testHubClient}>
        <MemoryRouter initialEntries={[route]}>
          <ActionTabPage leave={leave} />
        </MemoryRouter>
      </PlatformQueryProvider>
    </React.StrictMode>,
  );
  return leave;
};

describe('an action that returns a link', () => {
  it('opens an ACC tab at the click, before and without running the action in this page', async () => {
    const run = vi.fn<Run>();
    const address = await clickOpen(run);

    expect(open).toHaveBeenCalledTimes(1);
    expect(open.mock.calls[0][1]).toBe('_blank');
    expect(new URL(address).origin).toBe(window.location.origin);
    expect(new URL(address).hash).toMatch(/^#\/open\?key=[\w-]+$/);
    expect(run).not.toHaveBeenCalled();
  });

  it('the tab says it is opening the agent, runs the action as the click asked and replaces itself with the link', async () => {
    let answer!: (r: AgentActionResult) => void;
    const run = vi.fn<Run>(() => new Promise((resolve) => (answer = resolve)));
    const address = await clickOpen(run);
    const leave = renderTab(address);

    expect(screen.getByRole('heading', { name: 'Opening elia' })).toBeTruthy();
    expect(document.title).toBe('Opening elia');
    await waitFor(() => expect(run).toHaveBeenCalledWith('elia', 'open', {}, { target: 'substrate', fleet: FLEET }, undefined, { confirmed: false }));
    await act(async () => answer(result()));

    await waitFor(() => expect(leave).toHaveBeenCalledWith(LINK));
    expect(leave).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenCalledTimes(1);
    // The link goes to no page text, and the tab sends no referrer to it.
    expect(document.body.textContent).not.toContain('secret-token');
    expect(document.head.querySelector('meta[name="referrer"]')?.getAttribute('content')).toBe('no-referrer');
  });

  it('the page that opened the tab shows the extension’s message once the tab went on, and never gets the link', async () => {
    const run = vi.fn<Run>().mockResolvedValue(result());
    const address = await clickOpen(run, { keep: true });
    expect(screen.getByText('Opened a new tab for elia.')).toBeTruthy();
    // What the tab writes for the opener. In a browser the opener hears it through the `storage` event of its own
    // window; here both run in one page, where the SDK storage tells the opener at once (same key, same page).
    const writes = vi.spyOn(Storage.prototype, 'setItem');
    const leave = renderTab(address);
    await waitFor(() => expect(leave).toHaveBeenCalledWith(LINK));

    const reported = writes.mock.calls.find(([key]) => String(key).startsWith('acc-action-tab-report:'));
    expect(reported).toBeTruthy();
    writes.mockRestore();
    const [name, report] = reported!;
    expect(report).not.toContain('secret-token');
    act(() => window.dispatchEvent(new StorageEvent('storage', { key: name, newValue: report })));

    expect(await screen.findByText('open elia within a minute')).toBeTruthy();
    expect(localStorage.getItem(name)).toBeNull();
  });

  it('shows the extension’s notice next to the buttons once the tab went on', async () => {
    const notice = 'A newer build is available. Update keeps your files and conversations.';
    const run = vi.fn<Run>().mockResolvedValue(result({ notice }));
    const address = await clickOpen(run, { keep: true });
    const leave = renderTab(address);
    await waitFor(() => expect(leave).toHaveBeenCalledWith(LINK));

    const name = Object.keys(localStorage).find((k) => k.startsWith('acc-action-tab-report:'))!;
    act(() => window.dispatchEvent(new StorageEvent('storage', { key: name, newValue: localStorage.getItem(name) })));

    expect(await screen.findByText('open elia within a minute')).toBeTruthy();
    expect(screen.getByText(notice).id).toBe('acts-outcome-notice');
  });

  it('says an agent that must move to a newer build first needs the update, not that it changed', async () => {
    const said = 'elia must move to the latest build before it opens. Use Move to latest in the console.';
    const run = vi.fn<Run>().mockRejectedValue(new HubError(said, 409, 'needs_update'));
    const address = await clickOpen(run);
    renderTab(address);

    expect((await screen.findByRole('alert')).textContent).toBe(`Update elia before Open. ${said}`);
    expect(screen.queryByText(/changed before/)).toBeNull();
  });

  it('says what went wrong in plain words and runs the action again on Try again', async () => {
    const run = vi.fn<Run>().mockRejectedValueOnce(new HubError('the console is restarting', 502, 'extension_failed')).mockResolvedValueOnce(result());
    const address = await clickOpen(run);
    const leave = renderTab(address);

    expect(await screen.findByRole('heading', { name: 'Couldn’t open elia' })).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toBe('Open failed. the console is restarting');
    expect(leave).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

    await waitFor(() => expect(leave).toHaveBeenCalledWith(LINK));
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('shows a refusal’s own message at once, with no second run', async () => {
    const run = vi.fn<Run>().mockResolvedValue(result({ url: undefined, one_time: undefined, outcome: 'refused', message: 'paused by an admin in the console' }));
    const address = await clickOpen(run);
    const leave = renderTab(address);

    expect((await screen.findByRole('alert')).textContent).toBe('paused by an admin in the console');
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(leave).not.toHaveBeenCalled();
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('runs the action again while the agent is still waking or being created, keeping the opening screen', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const starting = (state: string) => result({ url: undefined, one_time: undefined, state, message: 'elia is still starting' });
    const run = vi.fn<Run>().mockResolvedValueOnce(starting('waking')).mockResolvedValueOnce(starting('creating')).mockResolvedValueOnce(result());
    const address = await clickOpen(run);
    const leave = renderTab(address);
    await waitFor(() => expect(run).toHaveBeenCalledTimes(1));

    await act(() => vi.advanceTimersByTimeAsync(5_000));
    expect(run).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('heading', { name: 'Opening elia' })).toBeTruthy();
    await act(() => vi.advanceTimersByTimeAsync(5_000));

    await waitFor(() => expect(leave).toHaveBeenCalledWith(LINK));
    expect(run).toHaveBeenCalledTimes(3);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('stops after about five minutes of waking and shows the last message with Try again', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const run = vi.fn<Run>().mockResolvedValue(result({ url: undefined, one_time: undefined, state: 'waking', message: 'elia is still waking' }));
    const address = await clickOpen(run);
    const leave = renderTab(address);
    await waitFor(() => expect(run).toHaveBeenCalledTimes(1));

    await act(() => vi.advanceTimersByTimeAsync(5 * 60_000));

    expect((await screen.findByRole('alert')).textContent).toBe('elia is still waking');
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(run.mock.calls.length).toBeGreaterThan(50);
    expect(run.mock.calls.length).toBeLessThanOrEqual(61);
    expect(leave).not.toHaveBeenCalled();
  });

  it('says it is still working after a while', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const address = await clickOpen(vi.fn<Run>(() => new Promise(() => {})));
    renderTab(address);
    expect(screen.getByRole('status').textContent).toBe('This tab moves on by itself as soon as the link is ready.');

    await act(() => vi.advanceTimersByTimeAsync(8_000));

    expect(screen.getByRole('status').textContent).toBe('Still working. An agent that was asleep can take a minute to wake.');
  });

  it('never leaves for a link that is not https', async () => {
    const run = vi.fn<Run>().mockResolvedValue(result({ url: 'http://boxes.example/s/elia/' }));
    const address = await clickOpen(run);
    const leave = renderTab(address);

    expect((await screen.findByRole('alert')).textContent).toBe('The link the action returned isn’t an https address, so it wasn’t opened');
    expect(leave).not.toHaveBeenCalled();
  });

  it('runs nothing for a tab no click opened, or opened once already', async () => {
    const run = vi.fn<Run>().mockResolvedValue(result());
    const address = await clickOpen(run);
    renderTab(address);
    await waitFor(() => expect(run).toHaveBeenCalledTimes(1));
    cleanup();

    // The same address again (a reload, or a copy of it): the request was used up.
    renderTab(address);
    expect(screen.getByRole('heading', { name: 'Nothing to open here' })).toBeTruthy();
    cleanup();
    renderTab(`${window.location.origin}/#/open?key=made-up`);
    expect(screen.getByRole('heading', { name: 'Nothing to open here' })).toBeTruthy();
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('runs nothing once the click is more than a minute old', async () => {
    const run = vi.fn<Run>().mockResolvedValue(result());
    const address = await clickOpen(run);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + 61_000);
    renderTab(address);

    expect(screen.getByRole('heading', { name: 'Nothing to open here' })).toBeTruthy();
    expect(run).not.toHaveBeenCalled();
  });

  it('is drawn in ACC’s dark theme on its content canvas', async () => {
    const address = await clickOpen(vi.fn<Run>(() => new Promise(() => {})));
    const route = new URL(address).hash.slice(1);
    render(
      <PlatformQueryProvider client={testHubClient}>
        <ThemeProvider>
          <MemoryRouter initialEntries={[route]}>
            <ActionTabPage leave={vi.fn()} />
          </MemoryRouter>
        </ThemeProvider>
      </PlatformQueryProvider>,
    );

    await waitFor(() => expect(document.documentElement.classList.contains('dark')).toBe(true));
    expect(document.getElementById('acc-action-tab')?.classList.contains('ui-canvas')).toBe(true);
  });

  it('keeps its animation still for someone who asks for reduced motion', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce'), media: query, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {} }));
    const address = await clickOpen(vi.fn<Run>(() => new Promise(() => {})));
    renderTab(address);

    expect(document.querySelector('[data-motion]')?.getAttribute('data-motion')).toBe('still');
  });
});

const request = (over: Partial<ActionTabRequest> = {}): ActionTabRequest => ({
  agent: 'elia',
  action: 'open',
  title: 'Open',
  params: {},
  target: 'substrate',
  fleet: FLEET,
  confirmed: false,
  group: false,
  ...over,
});

/** Opens the tab for `over` directly, as a click would, and draws it. */
const renderRequest = (over: Partial<ActionTabRequest>, run: Run, close = vi.fn()) => {
  open.mockReturnValue(fakeTab());
  testHubClient = createFakeHubClient({ transport: 'http', runAgentAction: run });
  const leave = vi.fn();
  const { key } = openActionTab(request(over))!;
  render(
    <PlatformQueryProvider client={testHubClient}>
      <MemoryRouter initialEntries={[`/open?key=${key}`]}>
        <ActionTabPage leave={leave} close={close} />
      </MemoryRouter>
    </PlatformQueryProvider>,
  );
  return { key, leave, close };
};

describe('the tab of an action', () => {
  it('names the action and the fleet when a fleet’s own action fails, and runs a starting one only once', async () => {
    const run = vi.fn<Run>().mockResolvedValue(result({ agent: 'fleet-ns', action: 'new-agent', url: undefined, one_time: undefined, state: 'creating', message: 'created pine; pine is still starting' }));
    renderRequest({ agent: 'fleet-ns', action: 'new-agent', title: 'New agent', group: true }, run);

    expect(screen.getByRole('heading', { name: 'New agent in fleet-ns' })).toBeTruthy();
    expect(await screen.findByRole('heading', { name: 'Couldn’t run New agent in fleet-ns' })).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toBe('created pine; pine is still starting');
    // Running New agent again would try to create pine a second time.
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('offers no Try again for a destructive action the person confirmed, and never runs it again by itself', async () => {
    const run = vi.fn<Run>().mockResolvedValue(result({ action: 'wipe', url: undefined, one_time: undefined, state: 'waking', message: 'elia is still waking' }));
    renderRequest({ action: 'wipe', title: 'Wipe', confirmed: true }, run);

    expect((await screen.findByRole('alert')).textContent).toBe('elia is still waking');
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    expect(run).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenCalledWith('elia', 'wipe', {}, { target: 'substrate', fleet: FLEET }, undefined, { confirmed: true });
  });

  it('clears the requests no tab took and the reports nobody read when a tab takes its own', () => {
    open.mockReturnValue(fakeTab());
    localStorage.setItem('acc-action-tab:old', JSON.stringify({ ...request(), expires: Date.now() - 1 }));
    localStorage.setItem('acc-action-tab-report:old', JSON.stringify({ opened: true, text: 'x', stale: false }));
    localStorage.setItem('acc-action-tab:fresh', JSON.stringify({ ...request(), expires: Date.now() + 60_000 }));
    const { key } = openActionTab(request())!;
    localStorage.setItem('acc-action-tab:old', JSON.stringify({ ...request(), expires: Date.now() - 1 }));
    localStorage.setItem('acc-action-tab-report:old', '{}');

    expect(takeActionTabRequest(key)).toMatchObject({ agent: 'elia' });

    expect(Object.keys(localStorage).sort()).toEqual(['acc-action-tab:fresh']);
  });

  it('keys each request with 128 random bits, even where crypto.randomUUID is missing (plain http)', () => {
    open.mockReturnValue(fakeTab());
    const real = globalThis.crypto;
    vi.stubGlobal('crypto', { getRandomValues: (a: Uint8Array) => real.getRandomValues(a) });

    const keys = [openActionTab(request())!.key, openActionTab(request())!.key];

    expect(keys[0]).toMatch(/^[0-9a-f]{32}$/);
    expect(keys[0]).not.toBe(keys[1]);
  });
});

describe('the tab of a created agent', () => {
  const NEW = { agent: 'fleet-ns', action: 'new-agent', title: 'New agent', group: true, creates: 'pine', params: { name: 'pine' } };
  const created = (state: string) => result({ agent: 'fleet-ns', action: 'new-agent', url: undefined, one_time: undefined, state, message: 'created pine; pine is still starting' });
  const reportOf = (key: string) => JSON.parse(localStorage.getItem(`acc-action-tab-report:${key}`)!);

  it('shows Starting <agent>, retries Open every few seconds and goes on to the link', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const run = vi.fn<Run>().mockResolvedValueOnce(created('creating')).mockResolvedValueOnce(created('waking')).mockResolvedValueOnce(result({ agent: 'pine' }));
    const { leave } = renderRequest(NEW, run);
    expect(await screen.findByRole('heading', { name: 'Starting pine' })).toBeTruthy();
    await waitFor(() => expect(document.title).toBe('Starting pine'));
    await waitFor(() => expect(run).toHaveBeenCalledTimes(2));
    expect(run.mock.calls[1]).toEqual(['pine', 'open', {}, { target: 'substrate', fleet: FLEET }, undefined, { confirmed: false }]);

    await act(() => vi.advanceTimersByTimeAsync(5_000));
    await act(() => vi.advanceTimersByTimeAsync(5_000));
    await waitFor(() => expect(leave).toHaveBeenCalledWith(LINK));
    expect(run).toHaveBeenCalledTimes(3);
    expect(run.mock.calls.filter((c) => c[1] === 'new-agent')).toHaveLength(1);
  });

  it('gives up after about a minute, says to open it from its row and offers no second create', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const run = vi.fn<Run>().mockResolvedValue(created('waking'));
    const { key, leave } = renderRequest(NEW, run);
    await waitFor(() => expect(run).toHaveBeenCalledTimes(2));

    await act(() => vi.advanceTimersByTimeAsync(70_000));

    expect((await screen.findByRole('alert')).textContent).toBe('pine is still starting. Open it from its row in Agent Command Center once it is awake.');
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    expect(run.mock.calls.length).toBeGreaterThanOrEqual(12);
    expect(run.mock.calls.length).toBeLessThanOrEqual(14);
    expect(leave).not.toHaveBeenCalled();
    expect(reportOf(key)).toMatchObject({ opened: false, created: true });
  });

  it('hands a Google consent link to the opener in the report and closes, without leaving for it', async () => {
    const consent = 'https://accounts.google.com/o/oauth2/v2/auth?state=s1';
    const run = vi.fn<Run>().mockResolvedValue(result({ agent: 'fleet-ns', action: 'new-agent', url: consent, same_tab: true, message: 'continue Google access grant' }));
    const { key, leave, close } = renderRequest(NEW, run);

    await waitFor(() => expect(close).toHaveBeenCalledTimes(1));
    expect(leave).not.toHaveBeenCalled();
    expect(reportOf(key)).toMatchObject({ created: true, google: consent });
  });

  it('keeps a consent link to another origin out of the report', async () => {
    const run = vi.fn<Run>().mockResolvedValue(result({ agent: 'fleet-ns', action: 'new-agent', url: LINK, same_tab: true }));
    const { key, leave, close } = renderRequest(NEW, run);

    await waitFor(() => expect(leave).toHaveBeenCalledWith(LINK));
    expect(close).not.toHaveBeenCalled();
    expect(reportOf(key).google).toBeUndefined();
  });

  it('shows a Continue in Agent Command Center screen when the tab is still open after asking to close, with no Try again', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const consent = 'https://accounts.google.com/o/oauth2/v2/auth?state=s1';
    const run = vi.fn<Run>().mockResolvedValue(result({ agent: 'fleet-ns', action: 'new-agent', url: consent, same_tab: true }));
    const { close } = renderRequest(NEW, run);
    await waitFor(() => expect(close).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('heading', { name: 'Continue in Agent Command Center' })).toBeNull();

    await act(() => vi.advanceTimersByTimeAsync(1_500));

    expect(screen.getByRole('heading', { name: 'Continue in Agent Command Center' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('closes once under StrictMode', async () => {
    const consent = 'https://accounts.google.com/o/oauth2/v2/auth?state=s1';
    const run = vi.fn<Run>().mockResolvedValue(result({ agent: 'fleet-ns', action: 'new-agent', url: consent, same_tab: true }));
    open.mockReturnValue(fakeTab());
    testHubClient = createFakeHubClient({ transport: 'http', runAgentAction: run });
    const { key } = openActionTab(request(NEW))!;
    const close = vi.fn();
    render(
      <React.StrictMode>
        <PlatformQueryProvider client={testHubClient}>
          <MemoryRouter initialEntries={[`/open?key=${key}`]}>
            <ActionTabPage leave={vi.fn()} close={close} />
          </MemoryRouter>
        </PlatformQueryProvider>
      </React.StrictMode>,
    );
    await waitFor(() => expect(close).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 50));
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('offers no Try again when a created agent’s tab fails', async () => {
    const run = vi.fn<Run>().mockRejectedValue(new HubError('bad', 400, 'bad_params', {}));
    renderRequest(NEW, run);
    await screen.findByRole('alert');
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });
});
