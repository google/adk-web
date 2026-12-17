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

// The Overview of an agent an extension serves (a Substrate agent), laid out as any agent's: its name with the
// extension's label as a tag, key metrics from its row and its panels (state, attention, a meter), recent activity from
// a panel's timeline, Status and the links no panel covers; its actions in the header's menu for its owner, and only
// the owner can act on someone else's; Powered by names the extension the hub says serves it.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import { ROUTES } from '../../../../routes.ts';
import {
  HubError,
  fixtureSession,
  type AgentActionsDoc,
  type AgentPanelsDoc,
  type AgentRow,
  type AgentTabsDoc,
  type HubClient,
} from '../../../../hub/index.ts';
import { createFakeHubClient } from '../../../../hub/testing/createFakeHubClient.ts';
import { keys } from '../../../../platform/core/state.ts';
import { getAccModeSnapshot, refreshAccModeSession, resetAccModeForTests, setAccHostOverride, setAccMode, setAccModeVisit } from '../../../../platform/shared/mode.ts';
import { setSessionReadOnly } from '../../../../platform/shared/readOnlyStore.ts';
import { AgentOverviewPage } from '../AgentOverviewPage.tsx';
import { resetAccSpotPending } from '../../../../ui/shared/Spot.tsx';
import { ACC_ACTIONS_MANAGER_VISIT, ACC_ACTIONS_SWITCH_TO_BUILDER, ADK_FLEET_ACTIONS_REMOTE } from '../../../../copy.ts';

import { PlatformQueryProvider } from '../../../../platform/query/index.ts';

let testHubClient: HubClient | undefined;
const FLEET = 'acli-dev/us-central1-a/acli-substrate-poc/acli-substrate';
const CONSOLE = 'https://acli-console.example.run.app';
const fleetRow: AgentRow = { agent: 'acli-substrate', target: 'substrate', where: FLEET, fleet: FLEET, kind: 'fleet', state: '6 agents (2 awake)', you_can: ['view'], stage: 'Dev' };
const elia: AgentRow = {
  agent: 'elia',
  target: 'substrate',
  extension: 'substrate',
  extension_label: 'Substrate',
  where: FLEET,
  fleet: FLEET,
  kind: 'actor',
  state: 'awake',
  you_can: ['view', 'chat'],
  stage: 'Dev',
  harness: 'claude-code',
  attention: '1 approval waiting',
};

// Someone else's agent: the extension lets this person view it, not chat with it.
const bob: AgentRow = { ...elia, agent: 'bob', state: 'asleep', you_can: ['view'], attention: undefined };

const tab = (id: string, title: string, url: string, over: Partial<AgentTabsDoc['tabs'][number]> = {}) => ({
  extension: 'substrate',
  scope: 'user' as const,
  id,
  title,
  group: 'operate' as const,
  url,
  embed: false,
  startable: false,
  ...over,
});
const tabsDoc = (agent: string): AgentTabsDoc => ({
  schema: 'agent-tabs/v1',
  agent,
  serving: 'substrate',
  replaced: ['playground'],
  tabs: [
    tab('session', 'Session', `${CONSOLE}/#/s/${agent}`, { replaces: 'playground' }),
    tab('budget', 'Budget', `${CONSOLE}/#/u/${agent}/budget`),
    tab('quality', 'Quality', `${CONSOLE}/#/quality?actor=${agent}`, { group: 'evaluate' }),
  ],
  notes: [],
});
const actionsDoc = (agent: string): AgentActionsDoc => ({
  schema: 'agent-actions/v1',
  agent,
  notes: [],
  actions: [
    { extension: 'substrate', id: 'open', title: 'Open', destructive: false, result: 'url', params: [] },
    {
      extension: 'substrate',
      id: 'connect-acp',
      title: 'Connect over ACP',
      destructive: false,
      result: 'info',
      params: [],
      info: { title: 'Connect over ACP', blocks: [{ label: 'Command', text: `agents-cli substrate open ${agent} --acp` }] },
    },
    { extension: 'substrate', id: 'suspend', title: 'Suspend', destructive: false, result: 'state', params: [] },
  ],
});
const panelsDoc = (agent: string): AgentPanelsDoc => ({
  schema: 'agent-panels/v1',
  agent,
  extension: 'substrate',
  panels: [
    { extension: 'substrate', id: 'budget', title: 'Budget', placement: { mode: 'agent', group: 'operate' } },
    { extension: 'substrate', id: 'activity', title: 'Activity', placement: { mode: 'agent', group: 'operate' } },
  ],
  panel: null,
  notes: [],
});
const events = Array.from({ length: 7 }, (_, i) => ({ time: `2026-11-05T0${9 - i}:00:00Z`, title: `Event ${i + 1}`, tone: 'neutral' as const }));
const panelDoc = (agent: string, id: string): AgentPanelsDoc => ({
  ...panelsDoc(agent),
  panels: [],
  panel:
    id === 'budget'
      ? {
          extension: 'substrate',
          id,
          title: 'Budget',
          blocks: [
            { type: 'meter', title: 'Agent budget', label: 'Model spend', value: 4.2, max: 5, unit: 'USD', tone: 'warning' },
            { type: 'kv', items: [{ label: 'Model', value: 'gemini-2.5-pro' }] },
          ],
        }
      : { extension: 'substrate', id, title: 'Activity', blocks: [{ type: 'timeline', items: events }] },
});

const Where: React.FC = () => {
  const location = useLocation();
  return <output data-testid="where">{location.pathname + location.search}</output>;
};

function renderPage(app: string, over: Partial<HubClient> = {}, query = '') {
  const client = {
    listAgentTabs: vi.fn(async (agent: string) => tabsDoc(agent)),
    listAgentActions: vi.fn(async (agent: string) => actionsDoc(agent)),
    listAgentPanels: vi.fn(async (agent: string) => panelsDoc(agent)),
    getAgentPanel: vi.fn(async (agent: string, id: string) => panelDoc(agent, id)),
    runAgentAction: vi.fn(async (agent: string, action: string) => ({
      schema: 'agent-action-result/v1' as const,
      agent,
      extension: 'substrate',
      action,
      outcome: 'ok' as const,
      message: `${action} done`,
    })),
  };
  testHubClient = createFakeHubClient({
      transport: 'http',
      listAgents: async () => ({ schema: 'agents-list/v1', rows: [fleetRow, elia, bob] }),
      listEvalRuns: async (agent: string) => ({ schema: 'eval-runs-list/v1', agent, runs: [], notes: [] }),
      ...client,
      ...over,
    });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <ThemeProvider>
      <PlatformQueryProvider client={testHubClient} queryClient={queryClient}>
        <MemoryRouter initialEntries={[`/agents/${app}${query}`]}>
          <Routes>
            <Route path="*" element={<AgentOverviewPage />} />
          </Routes>
          <Where />
        </MemoryRouter>
      </PlatformQueryProvider>
    </ThemeProvider>,
  );
  return { ...client, queryClient };
}

/** Whether any query under `key` fetched. */
const fetched = (client: QueryClient, key: readonly unknown[]) =>
  client.getQueryCache().findAll({ queryKey: key }).some((q) => q.state.dataUpdatedAt > 0 || q.state.fetchStatus !== 'idle' || q.state.errorUpdatedAt > 0);

const overview = async () => {
  await waitFor(() => expect(document.getElementById('adk-agent-overview-ext')).toBeTruthy());
  return document.getElementById('adk-agent-overview-ext')!;
};
const card = (id: string) => document.getElementById(`adk-agent-overview-ext-${id}`)!;
const menuRows = () => [...document.querySelectorAll<HTMLElement>('#adk-agent-overview-more-menu [data-acc-menu-item]')].map((r) => r.textContent);
const openMenu = () => fireEvent.click(document.getElementById('adk-agent-overview-more')!);

afterEach(() => {
  cleanup();
  testHubClient = undefined;
  resetAccModeForTests();
});

describe('AdkAgentOverviewPage: an agent an extension serves', () => {
  it('lands a Needs attention item (a waiting approval) on the Attention card: the spot fill alone (`[attention lands]`)', async () => {
    renderPage('elia', {}, '?spot=overview:attention');
    await overview();
    const spot = await waitFor(() => {
      const el = document.querySelector('[data-acc-spot~="overview:attention"][data-acc-spot-landed]');
      expect(el).toBeTruthy();
      return el!;
    });
    expect(spot.contains(card('attention'))).toBe(true);
    expect(card('attention').textContent).toContain('1 approval waiting');
    expect(document.querySelector('[data-acc-spot-callout]')).toBeNull();
    resetAccSpotPending();
  });

  it('reads as any agent: its name with the extension as a tag, then state and attention as key metrics', async () => {
    renderPage('elia');
    await overview();
    expect(screen.getByRole('heading', { level: 1, name: 'elia' })).toBeTruthy();
    expect(document.getElementById('adk-agent-overview-tag')?.textContent).toBe('Substrate');
    expect(screen.getByRole('heading', { name: 'Key metrics' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Extensions on this agent' })).toBeTruthy();
    const extCard = document.getElementById('agent-extension-card-substrate')!;
    expect(extCard).toBeTruthy();
    // The owner state is no subtitle: it opens from the card's title, with the dot's words first.
    expect(extCard.textContent).not.toContain('awake (claude-code)');
    expect(extCard.querySelector('[data-object-card-status]')?.getAttribute('aria-label')).toBeTruthy();
    fireEvent.pointerEnter(extCard.querySelector('[data-object-card-summary-trigger]')!, { pointerType: 'mouse' });
    await waitFor(() => expect(document.querySelector('[data-object-card-summary]')?.textContent).toContain('awake (claude-code)'));
    expect(card('state').textContent).toContain('awake');
    expect(card('state').textContent).toContain('claude-code');
    expect(card('attention').textContent).toContain('Warning');
    expect(card('attention').textContent).toContain('1 approval waiting');
    // No debug heading, no raw `you_can` or stage, no Pages card: panels and pages are in the nav.
    expect(document.body.textContent).not.toMatch(/From the Substrate extension|You can|Stage/);
    expect(screen.queryByRole('region', { name: 'Pages' })).toBeNull();
    // The ADK views' facts (lifecycle, pillars) read deployments and eval runs this agent doesn't have.
    expect(document.getElementById('adk-agent-overview-lifecycle-title')).toBeNull();
    expect(document.getElementById('adk-agent-overview-pillars-title')).toBeNull();
    expect(document.body.textContent).not.toMatch(/actor/i);
  });

  const entryAt = () => {
    const url = new URL(`http://x${screen.getByTestId('where').textContent}`);
    return { path: url.pathname, ...Object.fromEntries(url.searchParams) };
  };

  it("draws the first meter and the newest events its panels send, each opening the matching tab of the extension's entry", async () => {
    const { getAgentPanel } = renderPage('elia');
    await overview();
    // The meter is a Key metrics cell: the title, the figure with its
    // "of" line, footer rows for the share used and the amount left (no track bar, no pill button), and the panel's page
    // as the foot's quiet text action.
    await waitFor(() => expect(card('meter')).toBeTruthy());
    expect(within(card('meter')).getByText('Budget')).toBeTruthy();
    expect(card('meter').querySelector('[data-acc-status-figure]')?.textContent).toBe('$4.20');
    expect(within(card('meter')).getByText('of $5.00')).toBeTruthy();
    expect(screen.queryByRole('progressbar')).toBeNull();
    const rows = card('meter').querySelector<HTMLElement>('[data-acc-status-footer]')!;
    expect(rows.textContent).toMatch(/Used\s*84%/);
    expect(rows.textContent).toMatch(/Left\s*\$0\.80/);
    // The extension's sentence is the rows' tooltip, not a line in the cell; the rows name the meter for a screen reader.
    expect(screen.getByLabelText('Model spend: $4.20 of $5.00')).toBeTruthy();
    expect(card('meter').querySelector('[data-acc-status-foot] button')?.className).not.toMatch(/border|bg-ui-accent/);
    // The cells run through the Key metrics owner: a grip on every cell and Edit on the section.
    expect(document.querySelectorAll('#adk-agent-overview-ext-metrics [data-acc-status-grip]').length).toBe(
      document.querySelectorAll('#adk-agent-overview-ext-metrics [data-sdk-part="metric-grid-cell"]').length,
    );
    expect(document.getElementById('adk-agent-overview-ext-metrics-edit')).toBeTruthy();
    const recent = await screen.findByRole('region', { name: 'Recent activity' });
    expect(within(recent).getAllByRole('listitem').map((li) => li.textContent?.match(/Event \d/)?.[0])).toEqual(['Event 1', 'Event 2', 'Event 3', 'Event 4', 'Event 5']);
    expect(getAgentPanel).toHaveBeenCalledWith('elia', 'budget', { target: 'substrate', fleet: FLEET }, expect.anything());

    fireEvent.click(within(recent).getByRole('button', { name: 'Open activity' }));
    expect(entryAt()).toMatchObject({ path: `/agents/elia${ROUTES.DEV_TOOLS_ADK_EXT}/substrate/activity`, target: 'substrate' });
    fireEvent.click(within(card('meter')).getByRole('button', { name: 'Open budget' }));
    expect(entryAt()).toMatchObject({ path: `/agents/elia${ROUTES.DEV_TOOLS_ADK_EXT}/substrate/budget`, target: 'substrate' });
  });

  it("links only the extension's pages no panel covers and that aren't its Playground", async () => {
    const { listAgentTabs } = renderPage('elia');
    await overview();
    const links = await waitFor(() => {
      const el = document.getElementById('adk-agent-overview-ext-links-list');
      expect(el?.querySelector('a')).toBeTruthy();
      return el!;
    });
    expect([...links.querySelectorAll('a')].map((a) => [a.textContent, a.getAttribute('href')])).toEqual([['Open Qualityopen_in_new', `${CONSOLE}/#/quality?actor=elia`]]);
    expect(links.querySelector('a')!.getAttribute('rel')).toContain('noopener');
    expect(listAgentTabs).toHaveBeenCalledWith('elia', { target: 'substrate', fleet: FLEET }, expect.anything());
  });

  it("shows the row's harness and fleet in Status", async () => {
    renderPage('elia');
    await overview();
    const status = card('status');
    const value = (label: string) => within(status).getByText(label).nextElementSibling?.textContent;
    expect([value('Harness'), value('Fleet')]).toEqual(['claude-code', 'acli-substrate']);
  });

  it("puts its owner's actions in the header's menu and runs one from there", async () => {
    const { listAgentActions, runAgentAction } = renderPage('elia');
    await overview();
    openMenu();
    await waitFor(() => expect(menuRows()).toEqual(['Actions', 'open_in_newOpen', 'terminalConnect over ACP', 'boltSuspend']));
    // The header holds them: the Status card doesn't point at them.
    expect(within(card('status')).queryByText('Actions')).toBeNull();
    fireEvent.click(document.querySelector<HTMLElement>('[data-acc-menu-item="adk-agent-overview-action-suspend"]')!);
    await waitFor(() => expect(runAgentAction).toHaveBeenCalledWith('elia', 'suspend', {}, { target: 'substrate', fleet: FLEET }, undefined, { confirmed: false }));
    expect(await screen.findByText('suspend done')).toBeTruthy();
    expect(listAgentActions).toHaveBeenCalledWith('elia', { target: 'substrate', fleet: FLEET }, expect.anything());
  });

  it("opens Connect over ACP from the header's menu as a dialog, with no run", async () => {
    const { runAgentAction } = renderPage('elia');
    await overview();
    openMenu();
    await waitFor(() => expect(document.querySelector('[data-acc-menu-item="adk-agent-overview-action-connect-acp"]')).toBeTruthy());

    fireEvent.click(document.querySelector<HTMLElement>('[data-acc-menu-item="adk-agent-overview-action-connect-acp"]')!);

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('group', { name: 'Command' }).textContent).toContain('agents-cli substrate open elia --acp');
    expect(runAgentAction).not.toHaveBeenCalled();
  });

  it("on someone else's agent says only the owner can act, and offers no actions", async () => {
    renderPage('bob', { listAgentActions: vi.fn(async (agent: string) => ({ ...actionsDoc(agent), actions: [] })) });
    await overview();
    expect(await within(card('status')).findByText('Only its owner can act on it')).toBeTruthy();
    expect(document.getElementById('adk-agent-overview-more')).toBeNull();
    expect(document.body.textContent).not.toMatch(/open locally/i);
  });

  it('on your own agent with no actions (an extension with no actions hook) says nothing about them, not that only the owner can act', async () => {
    // The hub answers an extension with no actions hook with an empty list and no notes.
    const listAgentActions = vi.fn(async (agent: string) => ({ ...actionsDoc(agent), actions: [] }));
    renderPage('elia', { listAgentActions });
    await overview();
    await waitFor(() => expect(listAgentActions).toHaveBeenCalled());
    expect(within(card('status')).queryByText('Actions')).toBeNull();
    expect(within(card('status')).queryByText('Only its owner can act on it')).toBeNull();
    expect(document.getElementById('adk-agent-overview-more')).toBeNull();
  });

  it("shows the hub's note when the actions hook failed (200 with a note), with Try again, and claims nothing about the owner", async () => {
    const failed = { ...actionsDoc('bob'), actions: [], notes: ['Skipped the actions of extension substrate: the console timed out'] };
    renderPage('bob', { listAgentActions: vi.fn(async () => failed) });
    await overview();
    expect(await within(card('status')).findByText(/the console timed out/)).toBeTruthy();
    expect(within(card('status')).getByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(within(card('status')).queryByText('Only its owner can act on it')).toBeNull();
  });

  it('while the actions load, holds their place in the menu as a disabled row of bones, with no words, leaving Status as it will stay', async () => {
    renderPage('elia', { listAgentActions: vi.fn(() => new Promise<AgentActionsDoc>(() => undefined)) });
    await overview();
    expect(within(card('status')).queryByText('Loading actions')).toBeNull();
    openMenu();
    // The kit row's bones in place of its glyph and words: no "Loading" on screen.
    expect(menuRows()).toEqual(['Actions', '']);
    const loading = document.querySelector<HTMLElement>('[data-acc-menu-item="adk-agent-overview-actions-loading"]')!;
    expect(loading.querySelectorAll('[data-skeleton-bone]').length).toBeGreaterThan(0);
    expect(loading.getAttribute('aria-disabled') === 'true' || loading.hasAttribute('disabled') || loading.closest('[aria-disabled="true"]') !== null).toBe(true);
  });

  it('draws the glyph each action names, so two destructive ones differ, and falls back without one', async () => {
    const destructive = { extension: 'substrate', destructive: true, confirm: 'Sure?', result: 'state' as const, params: [] };
    const actions = [
      { ...destructive, id: 'move-to-latest', title: 'Move to latest', icon: 'update' as const },
      { ...destructive, id: 'end', title: 'End', icon: 'end' as const },
      { ...destructive, id: 'reset', title: 'Reset' },
    ];
    renderPage('elia', { listAgentActions: vi.fn(async (agent: string) => ({ ...actionsDoc(agent), actions })) });
    await overview();
    openMenu();
    await waitFor(() => expect(menuRows()).toEqual(['Actions', 'upgradeMove to latest', 'deleteEnd', 'stop_circleReset']));
  });

  it('runs a destructive action from the menu only after its dialog, confirmed', async () => {
    const end = { extension: 'substrate', id: 'end', title: 'End', destructive: true, confirm: 'End elia? This deletes its workspace and conversation.', result: 'state' as const, params: [] };
    const { runAgentAction } = renderPage('elia', { listAgentActions: vi.fn(async (agent: string) => ({ ...actionsDoc(agent), actions: [end] })) });
    await overview();
    openMenu();
    await waitFor(() => expect(menuRows()).toEqual(['Actions', 'stop_circleEnd']));
    fireEvent.click(document.querySelector<HTMLElement>('[data-acc-menu-item="adk-agent-overview-action-end"]')!);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('End elia? This deletes its workspace and conversation.')).toBeTruthy();
    expect(runAgentAction).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'End' }));
    await waitFor(() => expect(runAgentAction).toHaveBeenCalledWith('elia', 'end', {}, { target: 'substrate', fleet: FLEET }, undefined, { confirmed: true }));
  });

  it("says why actions can't be listed, and lists them again on Try again", async () => {
    let calls = 0;
    const listAgentActions = vi.fn(async (agent: string) => {
      calls += 1;
      if (calls === 1) throw new HubError('the console timed out', 502, 'command_failed');
      return actionsDoc(agent);
    });
    renderPage('elia', { listAgentActions });
    await overview();
    fireEvent.click(await within(card('status')).findByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(listAgentActions).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(within(card('status')).queryByRole('button', { name: 'Try again' })).toBeNull());
  });

  it('on the team instance says actions run elsewhere when the session does not name the extension', async () => {
    setAccHostOverride('remote');
    const { listAgentActions } = renderPage('elia');
    await overview();
    expect(within(card('status')).getByText(ADK_FLEET_ACTIONS_REMOTE)).toBeTruthy();
    expect(listAgentActions).not.toHaveBeenCalled();
  });

  it('in a visit from Manager says so with Switch to Builder, which lists the actions in the header', async () => {
    setAccMode('manager');
    setSessionReadOnly(true);
    act(() => setAccModeVisit('builder'));
    renderPage('elia');
    await overview();
    expect(within(card('status')).getByText(ACC_ACTIONS_MANAGER_VISIT, { exact: false })).toBeTruthy();

    fireEvent.click(within(card('status')).getByRole('button', { name: ACC_ACTIONS_SWITCH_TO_BUILDER }));

    await waitFor(() => expect(document.getElementById('adk-agent-overview-more')).toBeTruthy());
    expect(screen.queryByRole('button', { name: ACC_ACTIONS_SWITCH_TO_BUILDER })).toBeNull();
  });

  it('on the team instance runs the actions of an extension the session names', async () => {
    const base = await fixtureSession();
    const over: Partial<HubClient> = {
      getSession: async () => ({
        ...base,
        host: 'remote',
        credential_source: 'iap_user',
        capabilities: { cloud_writes: false, extension_actions: ['substrate'] },
      }),
    };
    // Read before the page mounts, so it never starts as local.
    testHubClient = createFakeHubClient({ transport: 'http', ...over });
    await refreshAccModeSession(testHubClient);
    renderPage('elia', over);
    await overview();
    openMenu();
    await waitFor(() => expect(menuRows()).toContain('boltSuspend'));
    expect(getAccModeSnapshot().host).toBe('remote');
  });

  it("says why its pages are missing when the panels read fails, and still links the extension's pages", async () => {
    renderPage('elia', {
      listAgentPanels: vi.fn(async () => {
        throw new HubError('agents-cli hub panels: the console could not be read', 502, 'command_failed');
      }),
    });
    await overview();
    expect(await screen.findByText(/the console could not be read/)).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Recent activity' })).toBeNull();
    // With no panel to cover it, the console's Budget page stays a link.
    await waitFor(() => expect(document.getElementById('adk-agent-overview-ext-link-budget')).toBeTruthy());
  });

  it.each([
    // Budget (meter) and Activity (timeline) come first: the two parallel reads find both.
    { order: ['budget', 'activity', 'tasks', 'configuration'], read: ['budget', 'activity'] },
    // The timeline is third: one more read, then it stops.
    { order: ['budget', 'tasks', 'activity', 'configuration'], read: ['budget', 'tasks', 'activity'] },
    // The timeline is last: every panel is read, one at a time after the first two.
    { order: ['budget', 'tasks', 'configuration', 'activity'], read: ['budget', 'tasks', 'configuration', 'activity'] },
  ])("reads panel bodies in order and stops once it has a meter and a timeline: $read", async ({ order, read }) => {
    const titles: Record<string, string> = { budget: 'Budget', activity: 'Activity', tasks: 'Tasks', configuration: 'Configuration' };
    const body = (agent: string, id: string): AgentPanelsDoc =>
      id === 'budget' || id === 'activity'
        ? panelDoc(agent, id)
        : { ...panelsDoc(agent), panels: [], panel: { extension: 'substrate', id, title: titles[id], blocks: [{ type: 'kv', items: [{ label: 'Harness', value: 'Claude Code' }] }] } };
    const getAgentPanel = vi.fn(async (agent: string, id: string) => body(agent, id));
    renderPage('elia', {
      listAgentPanels: vi.fn(async (agent: string) => ({ ...panelsDoc(agent), panels: order.map((id) => ({ extension: 'substrate', id, title: titles[id], placement: { mode: 'agent' as const, group: 'operate' } })) })),
      getAgentPanel,
    });
    await overview();
    // The meter's rows carry its words for assistive tech (the bar's name before C-05).
    expect(await screen.findByLabelText('Model spend: $4.20 of $5.00')).toBeTruthy();
    expect(await screen.findByRole('region', { name: 'Recent activity' })).toBeTruthy();
    await new Promise((r) => setTimeout(r, 20));
    expect(getAgentPanel.mock.calls.map((c) => c[1])).toEqual(read);
  });

  it('reads no deployments, no agent graph and no revisions for an agent an extension serves', async () => {
    const listRevisions = vi.fn(async () => ({ schema: 'revisions/v1' as const, agent: 'elia', env: 'dev', traffic: [], revisions: [], notes: [] }));
    // Substrate's rows name the fleet's stage as `env`, as a deployed row does.
    const { queryClient } = renderPage('elia', {
      listRevisions,
      listAgents: async () => ({ schema: 'agents-list/v1', rows: [fleetRow, { ...elia, env: 'dev' }] }),
    } as Partial<HubClient>);
    await overview();
    await new Promise((r) => setTimeout(r, 0));
    expect(fetched(queryClient, keys.deployments('elia'))).toBe(false);
    expect(fetched(queryClient, keys.graph('elia'))).toBe(false);
    // Core has no revisions of an extension's agent; on the team instance the read cost a child and a 502.
    expect(listRevisions).not.toHaveBeenCalled();
  });

  it('still reads the deployments of an agent no extension serves', async () => {
    const { queryClient } = renderPage('gear_advisor', {
      listAgents: async () => ({ schema: 'agents-list/v1', rows: [{ agent: 'gear_advisor', target: 'local', where: 'agents/gear_advisor', state: 'not deployed', you_can: ['build'], stage: 'Build' }] }),
    });
    await waitFor(() => expect(fetched(queryClient, keys.deployments('gear_advisor'))).toBe(true));
  });

  it('keeps the ADK sections for an agent no extension serves', async () => {
    renderPage('gear_advisor', {
      listAgents: async () => ({ schema: 'agents-list/v1', rows: [{ agent: 'gear_advisor', target: 'local', where: 'agents/gear_advisor', state: 'not deployed', you_can: ['build'], stage: 'Build' }] }),
    });
    await waitFor(() => expect(document.getElementById('adk-agent-overview-lifecycle-title')).toBeTruthy());
    expect(document.getElementById('adk-agent-overview-ext')).toBeNull();
    expect(document.getElementById('adk-agent-overview-tag')).toBeNull();
  });

  it('keeps the ADK Overview for an agent with a local repo, even when an extension lists one under the same name', async () => {
    renderPage('elia', {
      listAgents: async () => ({
        schema: 'agents-list/v1',
        rows: [fleetRow, elia, { agent: 'elia', target: 'local', where: 'agents/elia', state: 'not deployed', you_can: ['build'], stage: 'Build' }],
      }),
    });
    await waitFor(() => expect(document.getElementById('adk-agent-overview-lifecycle-title')).toBeTruthy());
    expect(document.getElementById('adk-agent-overview-ext')).toBeNull();
  });

  it('shows a page that starts a local server as unavailable with how to start it, not as a link', async () => {
    const studio = tab('studio', 'Studio', 'https://localhost:8790/', { startable: true });
    renderPage('elia', { listAgentTabs: vi.fn(async (agent: string) => ({ ...tabsDoc(agent), tabs: [studio] })) });
    await overview();
    const links = await waitFor(() => {
      const el = document.getElementById('adk-agent-overview-ext-link-studio');
      expect(el).toBeTruthy();
      return el!;
    });
    expect(links.textContent).toMatch(/agents-cli hub tabs start substrate\/studio --agent elia/);
    expect(document.querySelector('#adk-agent-overview-ext-links-list a')).toBeNull();
  });

  it('on the team instance says a local-server page opens only from your own machine', async () => {
    setAccHostOverride('remote');
    const studio = tab('studio', 'Studio', 'https://localhost:8790/', { startable: true });
    renderPage('elia', { listAgentTabs: vi.fn(async (agent: string) => ({ ...tabsDoc(agent), tabs: [studio] })) });
    await overview();
    expect(await screen.findByText(/team instance can’t open it/)).toBeTruthy();
  });
});

describe("AdkAgentOverviewPage: an extension it couldn't read", () => {
  const unread = [{ source: 'substrate', label: 'Substrate', fleet: FLEET, reason: 'its hook took longer than 20s.' }];
  const notChecked: AgentRow = { ...fleetRow, extension: 'substrate', extension_label: 'Substrate', kind: 'group', state: 'not checked' };

  afterEach(() => window.sessionStorage.clear());

  it('keeps an agent its last read listed on its extension layout, with the error and Try again', async () => {
    window.sessionStorage.clear();
    renderPage('elia');
    await overview();
    cleanup();

    const listAgents = vi.fn(async () => ({ schema: 'agents-list/v1' as const, rows: [notChecked], unread }));
    renderPage('elia', { listAgents });

    await overview();
    expect(document.getElementById('adk-agent-overview-tag')?.textContent).toBe('Substrate');
    expect(document.getElementById('adk-agent-overview-unread')?.textContent).toContain('Couldn’t read Substrate: its hook took longer than 20s.');
    expect(document.getElementById('adk-agent-overview-no-record')).toBeNull();
    const asked = listAgents.mock.calls.length;
    fireEvent.click(document.getElementById('adk-agent-overview-unread-retry')!);
    await waitFor(() => expect(listAgents.mock.calls.length).toBeGreaterThan(asked));
  });

  it('says it couldn\'t read the extension, not that the agent has no record, when nothing was kept', async () => {
    window.sessionStorage.clear();
    renderPage('elia', { listAgents: async () => ({ schema: 'agents-list/v1' as const, rows: [notChecked], unread }) });

    await waitFor(() => expect(document.getElementById('adk-agent-overview-unread')).toBeTruthy());
    expect(document.getElementById('adk-agent-overview-unread')!.textContent).toContain('Couldn’t read Substrate');
    expect(document.getElementById('adk-agent-overview-no-record')).toBeNull();
  });

  it('filters google-access, revoke-google-access, and setup-google-access out of the Overview More menu (#846)', async () => {
    const withIdentityDialogs = (agent: string): AgentActionsDoc => ({
      ...actionsDoc(agent),
      actions: [
        ...actionsDoc(agent).actions,
        { extension: 'substrate', id: 'google-access', title: 'Google access', destructive: false, result: 'state', params: [] },
        { extension: 'substrate', id: 'revoke-google-access', title: 'Revoke Google access', destructive: true, confirm: 'Revoke?', result: 'state', params: [] },
        { extension: 'substrate', id: 'setup-google-access', title: 'Set up Google access', destructive: false, result: 'info', params: [] },
      ],
    });
    renderPage('elia', { listAgentActions: vi.fn(async (agent: string) => withIdentityDialogs(agent)) });
    await overview();
    openMenu();
    await waitFor(() => expect(document.querySelector('[data-acc-menu-item="adk-agent-overview-action-suspend"]')).toBeTruthy());
    expect(document.querySelector('[data-acc-menu-item="adk-agent-overview-action-google-access"]')).toBeNull();
    expect(document.querySelector('[data-acc-menu-item="adk-agent-overview-action-revoke-google-access"]')).toBeNull();
    expect(document.querySelector('[data-acc-menu-item="adk-agent-overview-action-setup-google-access"]')).toBeNull();
  });
});
