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

// When the extension that serves an agent marks a route 13 tab `replaces: playground` and the tab is an https
// link, the agent's Playground nav row and the run page's Playground button open it in a new browser tab. Any serving
// extension can (the test-only Fake Fleet as well as Substrate); a tab from another extension, an http or
// `javascript:` URL, or a tab whose local server must start first never can, and an ADK agent keeps its Playground.
import React from 'react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { agentOfPath } from '../../../routes.ts';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { QueryClient } from '@tanstack/react-query';
import goldenClaude from '../../traces/atif/__tests__/golden/claude_session.atif.json';
import { SnackbarProvider } from '../../../contexts/SnackbarContext.tsx';
import { UiStateProvider } from '../../../contexts/UiStateContext.tsx';
import type { AgentRow, AgentTabsDoc, HubClient } from '../../../hub/index.ts';
import { createFakeHubClient } from '../../../hub/testing/index.ts';
import { PlatformQueryProvider } from '../../../platform/query/index.ts';
import { keys } from '../../../platform/core/state.ts';
import { setAgentsListForTests } from '../../../platform/fleet/useHubAgents.ts';
import type { TabsHookEntry } from '../../../platform/fleet/fleetTabsSource.ts';
import { analyze } from '../../traces/atif/analyze.ts';
import { TraceRunPage } from '../../traces/run/TraceRunPage.tsx';
import type { TraceRunLoader } from '../../traces/run/loadRun.ts';
import { resetAgentTabRulesForTests, setAgentEvalDataOverride, setAgentTabHubRows } from '../../../platform/extensions/agentTabRules.ts';
import { playgroundLinkFor, usePlayground } from '../../../platform/extensions/playgroundLink.ts';
import { TRAJ_REPLAY_STEP } from '../../../copy.ts';
import { resetAccModeForTests, setAccHostOverride } from '../../../platform/shared/mode.ts';
import {
  FAKE_FLEET,
  FLEET_WHERE,
  SUBSTRATE_AS_SERVED,
  servedActions,
  servedRows,
  servedTabs,
  servedTabsReplacingPlayground,
  servedTabsWithPlaygroundAction,
  type ServedExtension,
} from '../../../platform/core/__tests__/fixtures/fakeFleetExtension.ts';

vi.setConfig({ testTimeout: 30_000 });

const ADK_ROW: AgentRow = { agent: 'billing_assistant', target: 'local', where: './agents/billing_assistant', state: 'linked', you_can: ['build'], stage: 'Dev' };

const session = (over: Partial<TabsHookEntry> = {}): TabsHookEntry => ({
  extension: 'fakefleet',
  id: 'session',
  title: 'Session',
  group: 'operate',
  url: 'https://fleet-console.example.com/s/ivy/',
  replaces: 'playground',
  startable: false,
  ...over,
});

describe('playgroundLinkFor', () => {
  it('takes the serving extension\'s https tab that replaces playground', () => {
    expect(playgroundLinkFor([session()], ['fakefleet'])).toEqual({ url: 'https://fleet-console.example.com/s/ivy/', title: 'Session' });
  });

  it('takes the serving extension\'s tab that names an action instead of a page', () => {
    expect(playgroundLinkFor([session({ url: undefined, action: 'open' })], ['fakefleet'])).toEqual({ title: 'Session', action: 'open' });
  });

  it.each([
    ['another extension\'s action', session({ extension: 'other', url: undefined, action: 'open' })],
    ['an action tab whose local server must start first', session({ url: undefined, action: 'open', startable: true })],
    ['another extension', session({ extension: 'other' })],
    ['an http URL', session({ url: 'http://10.0.0.5/#/s/ivy' })],
    ['a javascript: URL', session({ url: 'javascript:alert(1)' })],
    ['a tab whose local server must start first', session({ startable: true })],
    ['a tab that replaces nothing', session({ replaces: undefined })],
  ])('ignores %s', (_case, entry) => {
    expect(playgroundLinkFor([entry], ['fakefleet'])).toBeNull();
  });
});

const Where: React.FC = () => {
  const location = useLocation();
  return <output data-testid="where">{(location.pathname + location.search)}</output>;
};

let testHubClient: HubClient | undefined;

function serve(rows: AgentRow[], tabs: (agent: string) => AgentTabsDoc, over: Partial<HubClient> = {}) {
  const listAgentTabs = vi.fn(async (agent: string) => tabs(agent));
  const client = createFakeHubClient({
    transport: 'http',
    listAgents: async () => ({ schema: 'agents-list/v1', rows }),
    listAgentTabs,
    ...over,
  });
  testHubClient = client;
  const query = new QueryClient({ defaultOptions: { queries: { retry: false, enabled: false, staleTime: Infinity } } });
  setAgentTabHubRows(rows, { client, queryClient: query });
  query.setQueryData(keys.apps, [ADK_ROW.agent]);
  setAgentsListForTests({ schema: 'agents-list/v1', rows }, { client, queryClient: query });
  query.setQueryData(keys.deployments(ADK_ROW.agent), { deployments: [] });
  return { query, listAgentTabs };
}

const PlaygroundProbe: React.FC<{ app: string }> = ({ app }) => {
  const { opener, served } = usePlayground(app);
  return (
    <div data-testid="playground-probe-state" data-served={String(served)}>
      {opener && (
        <button type="button" data-testid="playground-probe" onClick={opener.open}>
          {opener.title} open_in_new
        </button>
      )}
    </div>
  );
};

const renderNav = (query: QueryClient, entry: string) => {
  const app = agentOfPath(entry);
  return render(
    <PlatformQueryProvider client={testHubClient} queryClient={query}>
      <UiStateProvider>
        <SnackbarProvider>
          <ThemeProvider>
          <MemoryRouter initialEntries={[entry]}>
            <PlaygroundProbe app={app} />
            <Where />
          </MemoryRouter>
</ThemeProvider>
        </SnackbarProvider>
      </UiStateProvider>
    </PlatformQueryProvider>,
  );
};

const playgroundTrigger = () => screen.queryByTestId('playground-probe');
const probeServed = () => screen.getByTestId('playground-probe-state').getAttribute('data-served');

let openSpy: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  localStorage.clear();
  openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);
});
afterEach(() => {
  cleanup();
  openSpy.mockRestore();
  testHubClient = undefined;
  resetAgentTabRulesForTests();
  resetAccModeForTests();
});

describe.each([FAKE_FLEET, SUBSTRATE_AS_SERVED])('an agent of $label whose session replaces playground', (ext: ServedExtension) => {
  const rows = () => [ADK_ROW, ...servedRows(ext)];

  it('its Playground opener is the session, marked as a link, and opens it in a new tab', async () => {
    const { query } = serve(rows(), (agent) => servedTabsReplacingPlayground(ext, agent));
    setAgentEvalDataOverride('ivy', false);
    renderNav(query, '/agents/ivy');

    const row = await waitFor(() => {
      const el = playgroundTrigger();
      expect(el?.textContent).toContain('Session');
      return el!;
    });
    expect(row.textContent).toContain('open_in_new');
    fireEvent.click(row);

    expect(openSpy).toHaveBeenCalledWith(`${ext.console}/s/ivy/`, '_blank', 'noopener,noreferrer');
    expect(screen.getByTestId('where').textContent).toBe('/agents/ivy');
    expect(document.body.textContent).not.toMatch(/actor/i);
  });

  it('the run page\'s Playground button opens the session in a new tab', async () => {
    serve(rows(), (agent) => servedTabsReplacingPlayground(ext, agent));
    // The run page loads its run through a query, so queries run here.
    const query = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const load: TraceRunLoader = async (app, runId) => {
      const result = analyze(goldenClaude);
      return result.ok ? { ref: { app, runId, source: 'fixture' }, model: result.model } : null;
    };
    render(
      <PlatformQueryProvider client={testHubClient} queryClient={query}>
        <ThemeProvider>
        <MemoryRouter initialEntries={['/agents/ivy/traces?trace=run-1']}>
          <TraceRunPage app="ivy" runId="run-1" onBack={() => {}} load={load} />
        </MemoryRouter>
</ThemeProvider>
      </PlatformQueryProvider>,
    );

    // Routes 1 and 13 and the run load all resolve first, which can pass 1 s when the whole suite runs.
    const button = await screen.findByRole('button', { name: 'Open Session' }, { timeout: 5000 });
    fireEvent.click(button);

    expect(openSpy).toHaveBeenCalledWith(`${ext.console}/s/ivy/`, '_blank', 'noopener,noreferrer');
  });

  it("the run page offers no step replay, which would land on Traces", async () => {
    serve(rows(), (agent) => servedTabsReplacingPlayground(ext, agent));
    const query = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const load: TraceRunLoader = async (app, runId) => {
      const result = analyze(goldenClaude);
      return result.ok ? { ref: { app, runId, source: 'fixture' }, model: result.model } : null;
    };
    render(
      <PlatformQueryProvider client={testHubClient} queryClient={query}>
        <ThemeProvider>
        <MemoryRouter initialEntries={[`/agents/ivy/traces?trace=run-1`]}>
          <TraceRunPage app="ivy" runId="run-1" onBack={() => {}} load={load} />
        </MemoryRouter>
</ThemeProvider>
      </PlatformQueryProvider>,
    );

    await waitFor(() => expect(document.querySelector('[role="treegrid"]')).toBeTruthy(), { timeout: 5000 });
    // Replay lives in the Playground: not on a run page, whichever step is open.
    for (const step of document.querySelectorAll<HTMLElement>('[role="row"][data-row^="s"]')) {
      fireEvent.click(step);
      expect(screen.queryByRole('button', { name: TRAJ_REPLAY_STEP })).toBeNull();
    }
    expect(document.getElementById('adk-trace-run-replay-step')).toBeNull();
  });

  it('a session on plain http never becomes the Playground', async () => {
    const http = (agent: string): AgentTabsDoc => {
      const doc = servedTabsReplacingPlayground(ext, agent);
      return { ...doc, tabs: doc.tabs.map((t) => ({ ...t, url: t.url?.replace('https:', 'http:') })) };
    };
    const { query, listAgentTabs } = serve(rows(), http);
    setAgentEvalDataOverride('ivy', false);
    renderNav(query, '/agents/ivy');

    await waitFor(() => expect(listAgentTabs).toHaveBeenCalled());
    await waitFor(() => expect(query.isFetching()).toBe(0));
    expect(probeServed()).toBe('true');
    expect(playgroundTrigger()).toBeNull();
    expect(openSpy).not.toHaveBeenCalled();
  });

  it('without `replaces`, usePlayground returns no opener', async () => {
    const { query, listAgentTabs } = serve(rows(), (agent) => servedTabs(ext, agent));
    setAgentEvalDataOverride('ivy', false);
    renderNav(query, '/agents/ivy');

    await waitFor(() => expect(listAgentTabs).toHaveBeenCalled());
    await waitFor(() => expect(query.isFetching()).toBe(0));
    expect(probeServed()).toBe('true');
    expect(playgroundTrigger()).toBeNull();
  });
});

/** The request the click left for the tab it opened (`actionTab.ts`). */
const tabRequest = () => JSON.parse(localStorage.getItem(Object.keys(localStorage).find((k) => k.startsWith('acc-action-tab:'))!)!);
const tabRoute = () => new URL(openSpy.mock.calls[0][0] as string).hash;

const renderRunPage = (query: QueryClient) => {
  const load: TraceRunLoader = async (app, runId) => {
    const result = analyze(goldenClaude);
    return result.ok ? { ref: { app, runId, source: 'fixture' }, model: result.model } : null;
  };
  render(
    <PlatformQueryProvider client={testHubClient} queryClient={query}>
      <ThemeProvider>
      <MemoryRouter initialEntries={['/agents/ivy/traces?trace=run-1']}>
        <TraceRunPage app="ivy" runId="run-1" onBack={() => {}} load={load} />
      </MemoryRouter>
</ThemeProvider>
    </PlatformQueryProvider>,
  );
};

// The serving extension's Playground may name an action instead of a page. ACC runs it as the person through
// route 18 and opens the link it returns, so the agent's live UI opens in one click; any serving extension can.
describe.each([FAKE_FLEET, SUBSTRATE_AS_SERVED])('an agent of $label whose Playground names its Open action', (ext: ServedExtension) => {
  const rows = () => [ADK_ROW, ...servedRows(ext)];
  const actions = (agent: string) => servedActions(ext, agent);

  it('its Playground opener opens a tab at the click, which runs Open as you', async () => {
    const tab = { opener: 'set' as unknown };
    openSpy.mockReturnValue(tab as unknown as Window);
    const runAgentAction = vi.fn();
    const { query } = serve(rows(), (agent) => servedTabsWithPlaygroundAction(ext, agent), { listAgentActions: vi.fn(async (agent: string) => actions(agent)), runAgentAction });
    setAgentEvalDataOverride('ivy', false);
    renderNav(query, '/agents/ivy');

    const row = await waitFor(() => {
      const el = playgroundTrigger();
      expect(el?.textContent).toContain('Session');
      return el!;
    });
    expect(row.textContent).toContain('open_in_new');
    fireEvent.click(row);

    // The tab opens inside the click on ACC's own route, so no popup blocker stops it; it runs Open there.
    expect(openSpy).toHaveBeenCalledTimes(1);
    expect(tabRoute()).toMatch(/^#\/open\?key=/);
    expect(tab.opener).toBeNull();
    expect(tabRequest()).toMatchObject({ agent: 'ivy', action: 'open', params: {}, target: ext.target, fleet: FLEET_WHERE, confirmed: false, group: false });
    expect(runAgentAction).not.toHaveBeenCalled();
    expect(screen.getByTestId('where').textContent).toBe('/agents/ivy');
    expect(document.body.textContent).not.toMatch(/actor/i);
  });

  it('the run page\'s Playground button opens the same tab', async () => {
    openSpy.mockReturnValue({ opener: null } as unknown as Window);
    serve(rows(), (agent) => servedTabsWithPlaygroundAction(ext, agent), { listAgentActions: vi.fn(async (agent: string) => actions(agent)) });
    renderRunPage(new QueryClient({ defaultOptions: { queries: { retry: false } } }));

    fireEvent.click(await screen.findByRole('button', { name: 'Open Session' }, { timeout: 5000 }));

    expect(tabRoute()).toMatch(/^#\/open\?key=/);
    expect(tabRequest()).toMatchObject({ agent: 'ivy', action: 'open' });
  });

  it('says so when the browser blocked the tab', async () => {
    openSpy.mockReturnValue(null);
    const { query } = serve(rows(), (agent) => servedTabsWithPlaygroundAction(ext, agent), { listAgentActions: vi.fn(async (agent: string) => actions(agent)) });
    setAgentEvalDataOverride('ivy', false);
    renderNav(query, '/agents/ivy');

    fireEvent.click(
      await waitFor(() => {
        const el = playgroundTrigger();
        expect(el?.textContent).toContain('Session');
        return el!;
      }),
    );

    // The product toast shows it (the toast pattern), and the SDK's polite region reads it once.
    const blocked = 'Your browser blocked the new tab. Allow pop-ups for this site, then try again.';
    await waitFor(() => expect(document.querySelector('[data-sdk-pattern="toast"] [data-sdk-part="toast-message"]')?.textContent).toBe(blocked));
    expect(document.querySelector('[data-sdk-announcer="polite"]')?.textContent).toBe(blocked);
    expect(Object.keys(localStorage).filter((k) => k.startsWith('acc-action-tab:'))).toEqual([]);
  });

  it('someone else\'s agent, which lists no Open for you, gets no Playground link', async () => {
    const listAgentActions = vi.fn(async (agent: string) => ({ ...actions(agent), actions: [] }));
    const runAgentAction = vi.fn();
    const { query } = serve(rows(), (agent) => servedTabsWithPlaygroundAction(ext, agent), { listAgentActions, runAgentAction });
    setAgentEvalDataOverride('ivy', false);
    renderNav(query, '/agents/ivy');

    await waitFor(() => expect(listAgentActions).toHaveBeenCalled());
    await waitFor(() => expect(query.isFetching()).toBe(0));
    expect(probeServed()).toBe('true');
    expect(playgroundTrigger()).toBeNull();
    cleanup();

    renderRunPage(new QueryClient({ defaultOptions: { queries: { retry: false } } }));
    await screen.findByRole('button', { name: 'Download' }, { timeout: 5000 });
    await waitFor(() => expect(listAgentActions).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole('button', { name: /Session|Playground/ })).toBeNull();
    expect(runAgentAction).not.toHaveBeenCalled();
  });

  it('on a team instance whose hub runs none of its actions, gets no Playground link', async () => {
    setAccHostOverride('remote');
    const listAgentActions = vi.fn(async (agent: string) => actions(agent));
    const { query, listAgentTabs } = serve(rows(), (agent) => servedTabsWithPlaygroundAction(ext, agent), { listAgentActions });
    setAgentEvalDataOverride('ivy', false);
    renderNav(query, '/agents/ivy');

    await waitFor(() => expect(listAgentTabs).toHaveBeenCalled());
    await waitFor(() => expect(query.isFetching()).toBe(0));
    expect(probeServed()).toBe('true');
    expect(playgroundTrigger()).toBeNull();
    expect(listAgentActions).not.toHaveBeenCalled();
  });
});

describe('an ADK agent', () => {
  it('keeps ACC\'s Playground and never asks route 13 for it', async () => {
    const { query, listAgentTabs } = serve([ADK_ROW, ...servedRows(FAKE_FLEET)], (agent) => servedTabsReplacingPlayground(FAKE_FLEET, agent));
    setAgentEvalDataOverride(ADK_ROW.agent, false);
    renderNav(query, `/agents/${ADK_ROW.agent}`);

    await waitFor(() => expect(query.isFetching()).toBe(0));
    expect(probeServed()).toBe('false');
    expect(playgroundTrigger()).toBeNull();
    expect(openSpy).not.toHaveBeenCalled();
    expect(listAgentTabs).not.toHaveBeenCalled();
  });
});

// The run page measures its panel; jsdom has no layout.
const widthDesc = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 900 });
});
afterAll(() => {
  if (widthDesc) Object.defineProperty(HTMLElement.prototype, 'clientWidth', widthDesc);
});
