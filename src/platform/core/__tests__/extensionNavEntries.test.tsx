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

// An extension's entries in the left nav (03-hooks.md 3.1.2), with no core change: at most one per mode, named after
// the extension and declared in its manifest, so the session lists them and the nav draws them at once. Its Builder
// entry sits in the Builder nav after Overview and Search; its Manager entry sits after Fleet health and Fleet, for
// everyone (a member who opens it reads that admins see its pages); its agents get one tab in the group a page names. Each opens a page with the extension's pages of that mode as sub-tabs, and the entry's header holds
// the group's actions marked for it. The old section at the nav's foot is gone. Core renders the test-only Fake Fleet
// and Substrate, as the hub serves each, and expects the same nav and pages but for the names.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { ROUTES } from '../../../routes.ts';
import type { AgentRow, HubClient, ListAgentsOptions } from '../../../hub/index.ts';
import { createFakeHubClient } from '../../../hub/testing/createFakeHubClient.ts';
import { trackHubReads, type TrackedHub } from '../../../hub/testing/trackHubReads.ts';
import { UiStateProvider } from '../../../contexts/UiStateContext.tsx';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { Shell } from '../../../app/Shell.tsx';
import { ACC_NAV_SEARCH_ID } from '../../../app/shell/TopBarSearch.tsx';
import { openAccCommandBar } from '../../../platform/ask/askBarStore.ts';
import { panelKeys } from '../../extensions/agentPanelsSource.ts';
import { ExtensionHostProvider } from '../../extensions/index.ts';
import { AgentPanelPage } from '../../../features/agent/panels/AgentPanelPage.tsx';
import { ExtensionEntryPage, ExtensionEntrySurface, type EntryExtraTab } from '../../../features/extensions/entries/ExtensionEntryPage.tsx';
import { fleetGroupPath } from '../../fleet/fleetGroupModel.ts';

/** The action dialog's field ids (the entry header's runner). */
const PARAM = 'adk-extension-entry-actions-dialog-param';

/** A dialog pick's options as [value, words], read from its open menu, which then closes. */
async function pickOptions(fieldId: string): Promise<[string, string][]> {
  fireEvent.click(document.getElementById(fieldId)!);
  const prefix = `${fieldId}-option-`;
  const items = await waitFor(() => {
    const found = [...document.querySelectorAll<HTMLElement>(`[id^="${prefix}"]`)];
    if (!found.length) throw new Error(`no options for ${fieldId}`);
    return found;
  });
  const words = (el: HTMLElement) => {
    const copy = el.cloneNode(true) as HTMLElement;
    copy.querySelectorAll('[aria-hidden="true"]').forEach((n) => n.remove());
    return copy.textContent ?? '';
  };
  const options = items.map((el): [string, string] => [el.id.slice(prefix.length), words(el)]);
  fireEvent.keyDown(items[0], { key: 'Escape' });
  await waitFor(() => expect(document.querySelector(`[id^="${prefix}"]`)).toBeNull());
  return options;
}

/** Picks `value` in a dialog pick: opens its menu and presses the option. */
async function pick(fieldId: string, value: string) {
  fireEvent.click(document.getElementById(fieldId)!);
  fireEvent.click(
    await waitFor(() => {
      const el = document.getElementById(`${fieldId}-option-${value}`);
      if (!el) throw new Error(`no option ${value} in ${fieldId}`);
      return el;
    }),
  );
}
import { getAccModeSnapshot, resetAccModeForTests, setAccMode, setAccModeVisit } from '../../shared/mode.ts';
import { setSessionReadOnly } from '../../shared/readOnlyStore.ts';
import { completeOnboarding, resetOnboarding } from '../../onboarding/onboardingSession.ts';
import { restoreViewport } from '../../../ui/shared/testing/viewport.ts';
import {
  ACC_ACTIONS_MANAGER_OFF,
  ACC_ACTIONS_MANAGER_VISIT,
  ACC_ACTIONS_SWITCH_TO_BUILDER,
  ADK_PAGE_REFRESH,
  accExtensionEntryAdminsOnly,
  accExtensionEntryNoneBody,
  accW3AskDetailEntry,
} from '../../../copy.ts';
import { AGENT_PLACEMENT, FAKE_FLEET, SUBSTRATE_AS_SERVED, servedActions, servedPanel, servedPanels, servedRows, servedSession, servedTabs, type ServedExtension } from './fixtures/fakeFleetExtension.ts';

import { PlatformQueryProvider } from '../../query/index.ts';

let testHubClient: HubClient | undefined;
const Where: React.FC = () => {
  const location = useLocation();
  return <output data-testid="where">{location.pathname + location.search}</output>;
};
const where = () => new URL(`http://x${(screen.getByTestId('where').textContent ?? '')}`);

let activeHub: TrackedHub | null = null;
const settled = () => activeHub!.settled();

function serve(ext: ServedExtension, { admin = false } = {}, over: Partial<HubClient> = {}) {
  const client = createFakeHubClient({
    transport: 'http',
    getSession: async () => servedSession(ext),
    listAgents: async () => ({ schema: 'agents-list/v1', rows: servedRows(ext) }),
    listAgentTabs: vi.fn(async (agent: string) => servedTabs(ext, agent)),
    listAgentActions: vi.fn(async (agent: string) => servedActions(ext, agent, { admin })),
    listAgentPanels: vi.fn(async (agent: string) => servedPanels(ext, agent, { admin })),
    getAgentPanel: vi.fn(async (agent: string, id: string) => servedPanel(ext, agent, id, { admin })),
    listEvalRuns: vi.fn(async (agent: string) => ({ schema: 'eval-runs-list/v1' as const, agent, runs: [], notes: [] })),
    ...over,
  });
  activeHub = trackHubReads(client);
  testHubClient = activeHub.client;
  return client;
}

const newClient = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });

/** The shell in a mode, expanded on a wide window, with the entry and agent tab pages routed, as a person sees it. */
const renderNav = (mode: 'builder' | 'manager', { entry = ROUTES.DEV_TOOLS_ADK_HOME as string, client = newClient() } = {}) => {
  setAccMode(mode);
  const pages = [
    <Route key="e" path={`${ROUTES.DEV_TOOLS_ADK_ENTRY}/:extension/:mode/:page?`} element={<ExtensionEntryPage />} />,
    <Route key="p" path={`/agents/:app${ROUTES.DEV_TOOLS_ADK_EXT}/:extension/:page`} element={<AgentPanelPage />} />,
  ];
  return render(
    <PlatformQueryProvider client={testHubClient} queryClient={client}>
      <ExtensionHostProvider>
        <ThemeProvider>
          <UiStateProvider>
            <MemoryRouter initialEntries={[entry]}>
              <Shell>
                <Routes>
                  {pages}
                  <Route path="*" element={null} />
                </Routes>
              </Shell>
              <Where />
            </MemoryRouter>
          </UiStateProvider>
        </ThemeProvider>
      </ExtensionHostProvider>
    </PlatformQueryProvider>,
  );
};

const navRow = (id: string) => document.querySelector<HTMLElement>(`[data-acc-mode-nav] [data-nav-row="${CSS.escape(id)}"]`);
const navRows = () => [...document.querySelectorAll('[data-acc-mode-nav] [data-nav-row]')].map((e) => e.getAttribute('data-nav-row')!);
function openCommandBarAndType(value: string) {
  const btn = document.getElementById(ACC_NAV_SEARCH_ID);
  if (btn) fireEvent.click(btn);
  else act(() => openAccCommandBar());
  const bar = document.querySelector<HTMLElement>(
    '[data-home-search-shell="bar"][data-home-search-expanded="true"], [data-acc-command-bar]',
  )!;
  expect(bar).toBeTruthy();
  fireEvent.change(within(bar).getByRole('combobox'), { target: { value } });
  return bar;
}
function entryOption(label: string, mode?: 'builder' | 'manager') {
  const bar = openCommandBarAndType(label.slice(0, 3));
  const match = within(bar)
    .getAllByRole('option')
    .find((o) => o.textContent?.includes(label) && (!mode || o.textContent.includes(accW3AskDetailEntry(mode))));
  expect(match).toBeTruthy();
  return match!;
}
const menuRows = () => [...document.querySelectorAll('#adk-extension-entry-more-menu [data-acc-menu-item]')].map((r) => r.textContent);
const tabs = (label: string) => within(screen.getByRole('tablist', { name: `${label} pages` })).getAllByRole('tab');
const tabNames = (label: string) => tabs(label).map((t) => t.textContent);

beforeEach(() => {
  // What an earlier test's entry remembered as its first page. Cleared before onboarding is completed, not after: the
  // modes it has shown are kept in storage, and without them a Manager test opens the onboarding over an inert shell.
  window.localStorage.clear();
  completeOnboarding('builder', { allModes: true, client: createFakeHubClient() });
});
afterEach(() => {
  cleanup();
  activeHub = null;
  restoreViewport();
  resetOnboarding(createFakeHubClient());
  testHubClient = undefined;
  resetAccModeForTests();
});

describe.each([FAKE_FLEET, SUBSTRATE_AS_SERVED])('the entries of an extension core has no code for: $label', (ext) => {
  const builder = `entry:builder:${ext.name}`;
  const manager = `entry:manager:${ext.name}`;

  it("Builder: gives a member its Builder entry in Search (not the left panel) and omits the Manager entry", async () => {
    const client = serve(ext);
    renderNav('builder');
    await settled();

    const option = entryOption(ext.label, 'builder');
    expect(option).toBeTruthy();
    expect(navRow(builder)).toBeNull();
    expect(navRow(manager)).toBeNull();
    // No section at the nav's foot any more, and the fleet is no entry of its own.
    expect(document.querySelector('[data-acc-nav-groups]')).toBeNull();
    expect(document.querySelector('[data-nav-row^="group"]')).toBeNull();
    // Nothing was read to draw the entry: opening it reads the pages list.
    expect(client.listAgentPanels).not.toHaveBeenCalled();
    expect(document.body.textContent).not.toMatch(/actor/i);
  });

  it("Manager: gives a member and an admin the Manager entry in Search (not the left panel) and no Builder entry", async () => {
    for (const admin of [false, true]) {
      serve(ext, { admin });
      renderNav('manager');
      await settled();
      expect(entryOption(ext.label, 'manager')).toBeTruthy();
      expect(navRow(manager)).toBeNull();
      expect(navRow(builder)).toBeNull();
      cleanup();
    }
  });

  it('draws both entries from the session before the agents list or any pages list is read', async () => {
    const never = new Promise<never>(() => {});
    const readSession = async () => servedSession(ext);
    const getSession = vi.fn(readSession);
    const client = serve(ext, {}, { getSession, listAgents: () => never, listAgentPanels: vi.fn(() => never) });
    renderNav('builder');
    await act(async () => {
      await Promise.all(getSession.mock.results.map((r) => r.value));
      await new Promise((r) => setTimeout(r, 0));
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(entryOption(ext.label, 'builder')).toBeTruthy();
    expect(navRow(builder)).toBeNull();
    expect(client.listAgentPanels).not.toHaveBeenCalled();
    cleanup();

    const getSession2 = vi.fn(readSession);
    serve(ext, {}, { getSession: getSession2, listAgents: () => never, listAgentPanels: vi.fn(() => never) });
    renderNav('manager');
    await act(async () => {
      await Promise.all(getSession2.mock.results.map((r) => r.value));
      await new Promise((r) => setTimeout(r, 0));
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(entryOption(ext.label, 'manager')).toBeTruthy();
    expect(navRow(manager)).toBeNull();
  });

  it('draws no entry for an extension the session does not list, however many rows it has', async () => {
    serve(ext, {}, { getSession: async () => servedSession(ext, []) });
    renderNav('builder');
    await settled();
    const bar = openCommandBarAndType(ext.label.slice(0, 3));
    expect(
      Array.from(bar.querySelectorAll('[role="option"]')).some(
        (o) => o.textContent?.includes(ext.label) && o.textContent?.includes(accW3AskDetailEntry('builder')),
      ),
    ).toBe(false);
    expect(navRow(builder)).toBeNull();
    expect(navRows()).toEqual(expect.not.arrayContaining([builder, manager]));
  });

  it('draws no entry when the hub predates the field, or the session cannot be read', async () => {
    serve(ext, {}, { getSession: async () => ({ ...servedSession(ext), extension_entries: undefined }) });
    renderNav('builder');
    await settled();
    let bar = openCommandBarAndType(ext.label.slice(0, 3));
    expect(
      Array.from(bar.querySelectorAll('[role="option"]')).some(
        (o) => o.textContent?.includes(ext.label) && o.textContent?.includes(accW3AskDetailEntry('builder')),
      ),
    ).toBe(false);
    expect(navRow(builder)).toBeNull();
    cleanup();

    serve(ext, {}, { getSession: async () => Promise.reject(new Error('down')) });
    renderNav('builder');
    await settled();
    bar = openCommandBarAndType(ext.label.slice(0, 3));
    expect(
      Array.from(bar.querySelectorAll('[role="option"]')).some(
        (o) => o.textContent?.includes(ext.label) && o.textContent?.includes(accW3AskDetailEntry('builder')),
      ),
    ).toBe(false);
    expect(navRow(builder)).toBeNull();
  });

  it('opens the Builder entry and the Manager entry from Search', async () => {
    serve(ext, { admin: true });
    renderNav('builder');
    await settled();
    fireEvent.click(entryOption(ext.label, 'builder'));
    expect(where().pathname).toBe(`${ROUTES.DEV_TOOLS_ADK_ENTRY}/${ext.name}/builder`);
    cleanup();

    serve(ext, { admin: true });
    renderNav('manager');
    await settled();
    fireEvent.click(entryOption(ext.label, 'manager'));
    expect(where().pathname).toBe(`${ROUTES.DEV_TOOLS_ADK_ENTRY}/${ext.name}/manager`);
  });

  it("offers no row action whose action the hook doesn't list for the person", async () => {
    serve(ext, {}, { listAgentActions: vi.fn(async (agent: string) => ({ ...servedActions(ext, agent), actions: [] })) });
    renderNav('builder', { entry: `${ROUTES.DEV_TOOLS_ADK_ENTRY}/${ext.name}/builder/templates` });
    await settled();

    expect(screen.getByRole('table')).toBeTruthy();
    expect(document.getElementById('adk-extension-entry-more') ?? document.getElementById('adk-extension-entry-tag')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Add an agent/ })).toBeNull();
    expect(within(screen.getByRole('table')).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Template', 'What it is']);
  });

  it('opens the Manager entry on the fleet whose hook lists Manager pages for the person, not the first fleet', async () => {
    const other = 'acme-prod/europe-west1-b/fleet-cluster/aaa';
    // "aaa" sorts first; the person is an admin of fleet-ns only.
    const rows = [...servedRows(ext).map((r) => ({ ...r, where: other, fleet: other, agent: r.kind === ext.kinds.group ? 'aaa' : `aaa-${r.agent}` })), ...servedRows(ext)];
    const client = serve(ext, {}, {
      listAgents: async () => ({ schema: 'agents-list/v1', rows }),
      listAgentPanels: vi.fn(async (agent: string) => ({ ...servedPanels(ext, 'fleet-ns', { admin: agent === 'fleet-ns' }), agent })),
      getAgentPanel: vi.fn(async (agent: string, id: string) => servedPanel(ext, agent, id, { admin: agent === 'fleet-ns' })),
    });
    renderNav('manager', { entry: ROUTES.DEV_TOOLS_ADK_FLEET });
    await settled();

    fireEvent.click(entryOption(ext.label, 'manager'));
    await settled();
    expect(tabNames(ext.label)).toEqual(['Audit', 'Tasks and approvals']);
    expect(client.getAgentPanel).toHaveBeenCalledWith('fleet-ns', 'audit', expect.anything(), expect.anything());
    // Only one fleet lists Manager pages: no fleet strip.
    expect(screen.queryByRole('tablist', { name: `${ext.label} fleets` })).toBeNull();
  });

  it('with two fleets listing its pages, picks one in a strip whose panel holds the pages', async () => {
    const other = 'acme-prod/europe-west1-b/fleet-cluster/aaa';
    const rows = [...servedRows(ext).map((r) => ({ ...r, where: other, fleet: other, agent: r.kind === ext.kinds.group ? 'aaa' : `aaa-${r.agent}` })), ...servedRows(ext)];
    serve(ext, {}, {
      listAgents: async () => ({ schema: 'agents-list/v1', rows }),
      listAgentPanels: vi.fn(async (agent: string) => ({ ...servedPanels(ext, 'fleet-ns'), agent })),
    });
    renderNav('builder', { entry: `${ROUTES.DEV_TOOLS_ADK_ENTRY}/${ext.name}/builder` });
    await settled();

    const strip = screen.getByRole('tablist', { name: `${ext.label} fleets` });
    expect(within(strip).getAllByRole('tab').map((t) => t.textContent)).toEqual(['aaa', 'fleet-ns']);
    const panel = document.getElementById('adk-extension-entry-fleets-tabpanel')!;
    expect(panel.getAttribute('role')).toBe('tabpanel');
    expect(panel.getAttribute('aria-labelledby')).toBe(within(strip).getAllByRole('tab')[0].id);
    expect(within(panel).getByRole('tablist', { name: `${ext.label} pages` })).toBeTruthy();
    fireEvent.click(within(strip).getByRole('tab', { name: 'fleet-ns' }));
    expect(Object.fromEntries(where().searchParams)).toMatchObject({ fleet: servedRows(ext)[0].fleet, target: ext.target });
  });

  it("opens the Builder entry on its pages, its action in the header, reading the pages list once with the nav", async () => {
    const client = serve(ext);
    const queries = newClient();
    renderNav('builder', { client: queries });
    await settled();

    fireEvent.click(entryOption(ext.label, 'builder'));
    await settled();
    expect(where().pathname).toBe(`${ROUTES.DEV_TOOLS_ADK_ENTRY}/${ext.name}/builder`);
    expect(screen.getByRole('heading', { level: 1, name: ext.label })).toBeTruthy();
    expect(document.getElementById('adk-extension-entry-tag')?.textContent).toBe('Extension');
    expect(tabNames(ext.label)).toEqual(['My usage', 'Templates']);
    expect(document.querySelector('[data-acc-sidebar]')).toBeNull();
    // Add an agent is for this entry and primary: the header's button.
    expect(document.getElementById('adk-extension-entry-primary')?.textContent).toBe('Add an agent');
    expect(vi.mocked(client.listAgentPanels).mock.calls.filter((c) => c[0] === 'fleet-ns')).toHaveLength(1);
    expect(queries.getQueryData(panelKeys.list(servedRows(ext)[0]))).toHaveLength(2);

    // It opens on the first page the hook lists, My usage, with no page segment.
    expect(screen.getByRole('tab', { name: 'My usage' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('table', { name: 'By person' }).textContent).toContain('ivy@example.com');
    fireEvent.click(screen.getByRole('tab', { name: 'Templates' }));
    await settled();
    expect(where().pathname).toBe(`${ROUTES.DEV_TOOLS_ADK_ENTRY}/${ext.name}/builder/templates`);
    expect(screen.getByRole('button', { name: 'Add an agent: Basic' })).toBeTruthy();
  });

  it("offers New agent on each Templates row whose hidden key it takes, with the template filled in and labelled", async () => {
    serve(ext);
    renderNav('builder', { entry: `${ROUTES.DEV_TOOLS_ADK_ENTRY}/${ext.name}/builder/templates` });
    await settled();

    const basic = screen.getByRole('button', { name: 'Add an agent: Basic' });
    expect(screen.getByRole('button', { name: 'Add an agent: Research' })).toBeTruthy();
    // Its key is not one of the action's choices: no button.
    expect(screen.queryByRole('button', { name: 'Add an agent: Retired' })).toBeNull();
    fireEvent.click(basic);
    expect(screen.getByText('Add an agent in fleet-ns')).toBeTruthy();
    // The params' labels name the fields, and the choices' labels name the options; the value stays the id.
    expect(screen.getByLabelText('Agent name')).toBeTruthy();
    // The pick is the filled field with its label inside, opened on the row's template.
    expect(document.getElementById(`${PARAM}-template-label`)?.textContent).toBe('Template');
    expect(document.getElementById(`${PARAM}-template-value`)?.textContent).toBe('Basic');
    expect(await pickOptions(`${PARAM}-template`)).toEqual([
      ['', 'Default'],
      ['basic', 'Basic'],
      ['research', 'Research'],
    ]);
  });

  it("opens the ACC page a table row links to, on the row's own fleet", async () => {
    serve(ext, { admin: true });
    renderNav('manager', { entry: `${ROUTES.DEV_TOOLS_ADK_ENTRY}/${ext.name}/manager/tasks` });
    await settled();

    const table = screen.getByRole('table', { name: 'Waiting' });
    fireEvent.click(within(table).getByRole('link', { name: /push to main/ }));
    await settled();

    expect(where().pathname).toBe(`/agents/ivy${ROUTES.DEV_TOOLS_ADK_TRACES}`);
    expect(Object.fromEntries(where().searchParams)).toEqual({ fleet: servedRows(ext)[0].fleet, target: ext.target, trace: 'ivy-run-1' });
  });

  it("opens an admin's Manager entry on its pages with its actions, and none of the Builder's", async () => {
    serve(ext, { admin: true });
    renderNav('manager', { entry: `${ROUTES.DEV_TOOLS_ADK_ENTRY}/${ext.name}/manager` });
    await settled();

    expect(tabNames(ext.label)).toEqual(['Audit', 'Tasks and approvals']);
    expect(document.querySelector('[data-acc-sidebar]')).toBeNull();
    expect(screen.getByText(/ivy: started by ivy@example.com/)).toBeTruthy();
    // The extension marks Pause fleet for Manager: it runs here, with no read-only line.
    const more = document.getElementById('adk-extension-entry-more')!;
    expect(more).toBeTruthy();
    fireEvent.click(more);
    expect(menuRows()).toContain('stop_circlePause fleet');
    expect(menuRows().filter((r) => /New agent/.test(r ?? ''))).toEqual([]);
    expect(screen.queryByText(ACC_ACTIONS_MANAGER_OFF)).toBeNull();
    // Destructive: it asks first, and runs nothing until confirmed.
    fireEvent.click([...document.querySelectorAll('#adk-extension-entry-more-menu [data-acc-menu-item]')].find((r) => /Pause fleet/.test(r.textContent ?? ''))!);
    expect(screen.getByText('Pause every agent?')).toBeTruthy();
  });

  it("links the Manager entry to its fleet's page, where the agents are listed", async () => {
    serve(ext, { admin: true });
    renderNav('manager', { entry: `${ROUTES.DEV_TOOLS_ADK_ENTRY}/${ext.name}/manager` });
    await settled();

    const link = screen.getByRole('button', { name: /^Agents in / });
    fireEvent.click(link);
    await settled();

    expect(where().pathname).toBe(fleetGroupPath({ fleet: servedRows(ext)[0].fleet!, target: ext.target }));
  });

  it('keeps the read-only line on the Manager entry when the extension marks no action for Manager', async () => {
    serve(ext, { admin: true }, { listAgentActions: vi.fn(async (agent: string) => ({ ...servedActions(ext, agent, { admin: true }), actions: [] })) });
    setSessionReadOnly(true);
    renderNav('manager', { entry: `${ROUTES.DEV_TOOLS_ADK_ENTRY}/${ext.name}/manager` });
    await settled();

    expect(screen.getByText(ACC_ACTIONS_MANAGER_OFF)).toBeTruthy();
    expect(screen.queryByRole('button', { name: ACC_ACTIONS_SWITCH_TO_BUILDER })).toBeNull();
    expect(document.getElementById('adk-extension-entry-more')).toBeNull();
    expect(document.getElementById('adk-extension-entry-primary')).toBeNull();
  });

  it("opens the Manager entry in Manager's nav, with its marked actions, even when the stored mode is Builder", async () => {
    serve(ext, { admin: true });
    renderNav('builder', { entry: `${ROUTES.DEV_TOOLS_ADK_ENTRY}/${ext.name}/manager` });
    await settled();

    expect(tabNames(ext.label)).toEqual(['Audit', 'Tasks and approvals']);
    expect(document.querySelector('[data-acc-sidebar]')).toBeNull();
    fireEvent.click(document.getElementById('adk-extension-entry-more')!);
    expect(menuRows()).toContain('stop_circlePause fleet');
    expect(screen.queryByText(ACC_ACTIONS_MANAGER_OFF)).toBeNull();
  });

  it("says you're in Manager on a Builder entry opened from Manager, with Switch to Builder and no placeholder", async () => {
    serve(ext, { admin: true });
    setSessionReadOnly(true);
    renderNav('manager', { entry: `${ROUTES.DEV_TOOLS_ADK_ENTRY}/${ext.name}/builder` });
    act(() => setAccModeVisit('builder')); // AdkRoutes does this on a deep link
    await settled();

    expect(screen.getByText(ACC_ACTIONS_MANAGER_VISIT, { exact: false })).toBeTruthy();
    expect(screen.getByRole('button', { name: ACC_ACTIONS_SWITCH_TO_BUILDER })).toBeTruthy();
    expect(screen.queryByText(ACC_ACTIONS_MANAGER_OFF)).toBeNull();
    expect(document.getElementById('adk-extension-entry-primary')).toBeNull();
    expect(document.querySelector('[data-action-placeholder]')).toBeNull();
    expect(document.getElementById('adk-extension-entry-more')).toBeNull();
  });

  it('shows the actions in place once Switch to Builder saves Builder', async () => {
    serve(ext, { admin: true });
    setSessionReadOnly(true);
    renderNav('manager', { entry: `${ROUTES.DEV_TOOLS_ADK_ENTRY}/${ext.name}/builder` });
    act(() => setAccModeVisit('builder'));
    await settled();

    fireEvent.click(screen.getByRole('button', { name: ACC_ACTIONS_SWITCH_TO_BUILDER }));
    await settled();

    const first = document.getElementById('adk-extension-entry-primary') ?? document.getElementById('adk-extension-entry-more');
    expect(first).toBeTruthy();
    expect(screen.queryByRole('button', { name: ACC_ACTIONS_SWITCH_TO_BUILDER })).toBeNull();
    expect(getAccModeSnapshot().storedMode).toBe('builder');
    expect(document.activeElement).toBe(first);
    expect(where().pathname).toContain(`/${ext.name}/builder`);
  });

  it('tells a member who opens the Manager entry that admins see its pages, and reads no page body for it', async () => {
    const client = serve(ext);
    renderNav('manager', { entry: ROUTES.DEV_TOOLS_ADK_FLEET });
    await settled();
    fireEvent.click(entryOption(ext.label, 'manager'));
    await settled();

    // The admins line is the body of the page's empty-state lockup, not the
    // generic "lists no pages" body.
    expect(screen.getByText(accExtensionEntryAdminsOnly(ext.label)).closest('[data-acc-empty="page"]')).toBeTruthy();
    expect(screen.queryByText(accExtensionEntryNoneBody(ext.label))).toBeNull();
    expect(client.getAgentPanel).not.toHaveBeenCalled();
    expect(document.getElementById('adk-extension-entry-more')).toBeNull();
    expect(document.getElementById('adk-extension-entry-primary')).toBeNull();
    expect(document.body.textContent).not.toContain(ext.label + ' lists');
  });

  it('shows the entry page as loading while the agents list is still coming, then the pages', async () => {
    let release: (v: Awaited<ReturnType<HubClient['listAgents']>>) => void = () => {};
    const slow = new Promise<Awaited<ReturnType<HubClient['listAgents']>>>((r) => (release = r));
    serve(ext, {}, { listAgents: () => slow });
    renderNav('builder', { entry: `${ROUTES.DEV_TOOLS_ADK_ENTRY}/${ext.name}/builder` });

    expect(screen.getByLabelText('Loading the extension’s pages')).toBeTruthy();
    expect(document.querySelector('[data-async-surface="adk-extension-entry"][data-async-state="loading"]')).toBeTruthy();
    expect(document.getElementById('adk-extension-entry-none')).toBeNull();
    expect(document.querySelector('[data-acc-empty]')).toBeNull();
    release({ schema: 'agents-list/v1', rows: servedRows(ext) });
    await settled();
    expect(tabNames(ext.label)).toEqual(['My usage', 'Templates']);
  });

  it('shows loading and never the empty state while agent entry or panel list reads are pending', async () => {
    let releaseAgents: (v: Awaited<ReturnType<HubClient['listAgents']>>) => void = () => {};
    const slowAgents = new Promise<Awaited<ReturnType<HubClient['listAgents']>>>((r) => (releaseAgents = r));
    let markPanelsAsked: () => void = () => {};
    const panelsAsked = new Promise<void>((r) => (markPanelsAsked = r));
    let releasePanels: (v: Awaited<ReturnType<HubClient['listAgentPanels']>>) => void = () => {};
    const slowPanels = new Promise<Awaited<ReturnType<HubClient['listAgentPanels']>>>((r) => (releasePanels = r));
    serve(ext, {}, {
      listAgents: () => slowAgents,
      listAgentPanels: () => {
        markPanelsAsked();
        return slowPanels;
      },
    });
    renderNav('builder', { entry: `/agents/ivy${ROUTES.DEV_TOOLS_ADK_EXT}/${ext.name}/budget` });

    expect(screen.getByLabelText('Loading the extension’s pages')).toBeTruthy();
    expect(document.querySelector('[data-async-surface="adk-extension-entry"][data-async-state="loading"]')).toBeTruthy();
    expect(document.getElementById('adk-extension-entry-not-served')).toBeNull();
    expect(document.querySelector('[data-acc-empty]')).toBeNull();

    await act(async () => {
      releaseAgents({ schema: 'agents-list/v1', rows: servedRows(ext) });
      await panelsAsked;
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(document.querySelector('[data-async-surface="adk-extension-entry"][data-async-state="loading"]')).toBeTruthy();
    expect(document.getElementById('adk-extension-entry-loading')).toBeTruthy();
    expect(document.getElementById('adk-extension-entry-none')).toBeNull();
    expect(document.querySelector('[data-acc-empty]')).toBeNull();

    releasePanels(servedPanels(ext, 'ivy'));
    await settled();
    expect(tabNames(ext.label)).toEqual(['Budget', 'Activity']);
  });

  it('says it could not read the extensions, with Refresh, when the agents list fails, never that there is nothing', async () => {
    // The first rows arrive; the read, with the extensions' rows, fails.
    const listAgents = vi.fn(async (opts?: ListAgentsOptions | AbortSignal) => {
      if (opts && !(opts instanceof AbortSignal)) opts.onRows?.([], { source: 'local', status: 'ok', notes: [] });
      await Promise.resolve();
      throw new Error('hub is down');
    });
    serve(ext, {}, { listAgents });
    renderNav('builder', { entry: `${ROUTES.DEV_TOOLS_ADK_ENTRY}/${ext.name}/builder` });
    await settled();

    expect(screen.getByRole('alert')).toBeTruthy();
    expect(screen.queryByText('Nothing here for you')).toBeNull();
    expect(document.getElementById('adk-extension-entry-unread-retry') ?? document.querySelector('[id$="-retry"]')).toBeTruthy();
  });

  it('says there is nothing yet when the extension has no fleet row, as a Builder entry from the session still opens', async () => {
    serve(ext, {}, { listAgents: async () => ({ schema: 'agents-list/v1', rows: [] }) });
    renderNav('builder');
    await settled();
    fireEvent.click(entryOption(ext.label, 'builder'));
    await settled();

    expect(screen.getByText('Nothing here for you')).toBeTruthy();
  });

  it("says it couldn't read the extension, with Refresh, when the pages hook timed out, never that there is nothing", async () => {
    const unread = [{ source: ext.name, label: ext.label, fleet: null, reason: 'its hook took longer than 20s.' }];
    const timedOut = vi.fn(async (agent: string) => ({ ...servedPanels(ext, agent, { admin: true }), panels: [], unread }));
    serve(ext, { admin: true }, { listAgentPanels: timedOut });
    renderNav('manager', { entry: `${ROUTES.DEV_TOOLS_ADK_ENTRY}/${ext.name}/manager` });
    await settled();

    expect(screen.getByRole('alert').textContent).toContain(`Couldn’t read ${ext.label}: its hook took longer than 20s.`);
    expect(screen.queryByText('Nothing here for you')).toBeNull();
    const asked = timedOut.mock.calls.length;
    fireEvent.click(document.getElementById('adk-extension-entry-error-retry')!);
    await settled();
    expect(timedOut.mock.calls.length).toBeGreaterThan(asked);
  });

  it("says it couldn't read the extension when its rows are missing because its agents hook failed", async () => {
    const unread = [{ source: ext.name, label: ext.label, fleet: null, reason: 'its hook took longer than 20s.' }];
    serve(ext, {}, { listAgents: async () => ({ schema: 'agents-list/v1', rows: [], unread }) });
    renderNav('builder', { entry: `${ROUTES.DEV_TOOLS_ADK_ENTRY}/${ext.name}/builder` });
    await settled();

    expect(screen.getByRole('alert').textContent).toContain(`Couldn’t read ${ext.label}`);
    expect(screen.queryByText('Nothing here for you')).toBeNull();
  });

  it("opens an agent's page of the extension at its own path, on that page", async () => {
    serve(ext);
    renderNav('builder', { entry: `/agents/ivy${ROUTES.DEV_TOOLS_ADK_EXT}/${ext.name}/activity` });
    await settled();

    expect(tabNames(ext.label)).toEqual(['Budget', 'Activity']);
    expect(where().pathname).toBe(`/agents/ivy${ROUTES.DEV_TOOLS_ADK_EXT}/${ext.name}/activity`);
    expect(screen.getByRole('tab', { name: 'Activity' }).getAttribute('aria-selected')).toBe('true');
  });

  describe('on an agent', () => {
    const entry = (page = 'budget', query = '', agent = 'ivy') => `/agents/${agent}${ROUTES.DEV_TOOLS_ADK_EXT}/${ext.name}/${page}${query}`;
    const FLEET = servedRows(ext)[0].fleet!;
    // An agent another extension runs, and one ACC runs itself.
    const otherRows = (): AgentRow[] => [
      { agent: 'coder_agent', target: 'harbor', kind: 'agent', where: 'gs://lab/jobs', state: 'Eval results only', you_can: ['view'], stage: 'Build', extension: 'harbor', extension_label: 'Harbor' },
      { agent: 'billing', target: 'local', where: 'agents/billing', state: 'linked', you_can: ['build', 'eval'], stage: 'Build' },
    ];
    const withOthers = { listAgents: async () => ({ schema: 'agents-list/v1' as const, rows: [...servedRows(ext), ...otherRows()] }) };
    // Open is the extension's primary action on an agent, as Substrate marks it.
    const openIsPrimary = (admin = false) =>
      vi.fn(async (agent: string) => {
        const doc = servedActions(ext, agent, { admin });
        return { ...doc, actions: doc.actions.map((a) => (a.id === 'open' ? { ...a, primary: true as const } : a)) };
      });
    const fleetReads = (client: HubClient) =>
      [client.listAgentPanels, client.getAgentPanel, client.listAgentActions].flatMap((fn) => vi.mocked(fn).mock.calls.filter((c) => c[0] === 'fleet-ns'));

    it('keeps the agent in the path across the extension pages', async () => {
      serve(ext);
      renderNav('builder', { entry: entry() });
      expect(where().pathname).toBe(entry());
      await settled();
      expect(tabNames(ext.label)).toEqual(['Budget', 'Activity']);
    });

    it("shows only the agent's own pages, with a way back to its Overview and no lifecycle action, and reads nothing of the fleet", async () => {
      const client = serve(ext, {}, { listAgentActions: openIsPrimary() });
      renderNav('builder', { entry: entry() });
      await settled();

      expect(tabNames(ext.label)).toEqual(['Budget', 'Activity']);
      // The first of its pages, from the agent's panels route (the Overview's and the agent tab's own list).
      expect(screen.getByRole('tab', { name: 'Budget' }).getAttribute('aria-selected')).toBe('true');
      // The meter's tile names it by its title.
      expect(screen.getByText('Agent budget')).toBeTruthy();
      expect(screen.queryByRole('table', { name: 'By agent' })).toBeNull();
      fireEvent.click(screen.getByRole('tab', { name: 'Activity' }));
      await settled();
      expect(where().pathname).toBe(entry('activity'));
      expect(screen.getByText('ivy woke')).toBeTruthy();
      // Open, Suspend and the rest stay on the Overview: no header button or menu, and no Key metrics here.
      expect(document.getElementById('adk-extension-entry-primary')).toBeNull();
      expect(document.getElementById('adk-extension-entry-more')).toBeNull();
      expect(document.querySelector('[data-action-placeholder]')).toBeNull();
      expect(screen.queryByRole('button', { name: /^(Open|Suspend|Leave a note)$/ })).toBeNull();
      expect(document.getElementById('adk-extension-entry-filter')!.textContent).toContain('Filtered to ivy');
      expect(fleetReads(client)).toEqual([]);
      expect(vi.mocked(client.listAgentPanels).mock.calls.every((c) => c[0] === 'ivy')).toBe(true);

      fireEvent.click(screen.getByRole('button', { name: 'ivy: Overview' }));
      await settled();
      expect(where().pathname).toBe('/agents/ivy');
    });

    describe('with actions a page names beside a line', () => {
      const pages = (agent: string) => {
        const doc = servedPanels(ext, agent);
        const agentPage = (id: string, title: string) => ({ extension: ext.name, id, title, placement: AGENT_PLACEMENT });
        return { ...doc, panels: [...doc.panels, agentPage('tasks', 'Runs'), agentPage('configuration', 'Configuration')] };
      };
      const body = (agent: string, id: string) => {
        const base = servedPanel(ext, agent, id);
        const blocks =
          id === 'tasks'
            ? [{ type: 'notice' as const, tone: 'warning' as const, text: '1 approval waiting on this agent’s runs.', action: { id: 'approve' } }, { type: 'notice' as const, tone: 'neutral' as const, text: 'Nothing else.' }]
            : [
                {
                  type: 'kv' as const,
                  items: [
                    { label: 'Harness', value: 'ADK' },
                    { label: 'Build', value: 'Older build', action: { id: 'move-to-latest' } },
                  ],
                },
              ];
        return { ...base, panel: { extension: ext.name, id, title: id === 'tasks' ? 'Runs' : 'Configuration', blocks } };
      };
      const waiting = [{ id: 'ap-1', title: 'Write REVIEW.md', since: 1762450000 }];
      const listed = (list: string[]) =>
        vi.fn(async (agent: string) => {
          const doc = servedActions(ext, agent);
          const all = [
            ...doc.actions,
            {
              extension: ext.name,
              id: 'approve',
              title: 'Approve',
              destructive: false,
              result: 'state' as const,
              kind: 'approval' as const,
              waiting,
              params: [
                { name: 'approval', required: true, choices: ['ap-1'] },
                { name: 'decision', required: true, choices: ['allow', 'deny'] },
              ],
            },
            { extension: ext.name, id: 'move-to-latest', title: 'Move to latest', destructive: true, confirm: 'Recreate ivy on the current build?', result: 'state' as const, params: [] },
          ];
          return { ...doc, actions: all.filter((a) => a.id === 'open' || list.includes(a.id)) };
        });
      const over = (list: string[]): Partial<HubClient> => ({
        listAgentPanels: vi.fn(async (agent: string) => pages(agent)),
        getAgentPanel: vi.fn(async (agent: string, id: string) => (id === 'tasks' || id === 'configuration' ? body(agent, id) : servedPanel(ext, agent, id))),
        listAgentActions: listed(list),
      });

      it('offers Approve beside the approvals that wait on Runs, opening the approval dialog', async () => {
        const run = vi.fn(async () => ({ schema: 'agent-action-result/v1' as const, agent: 'ivy', extension: ext.name, action: 'approve', outcome: 'ok' as const, message: 'allowed', state: 'allowed' }));
        serve(ext, {}, { ...over(['approve', 'move-to-latest']), runAgentAction: run });
        renderNav('builder', { entry: entry('tasks') });
        await settled();

        const approve = screen.getByRole('button', { name: 'Approve' });
        expect(within(approve.closest('section')!).getByText(/1 approval waiting/)).toBeTruthy();
        // The other notice names no action: one button on the page.
        expect(screen.queryByRole('button', { name: 'Move to latest' })).toBeNull();
        fireEvent.click(approve);
        expect(document.getElementById(`${PARAM}-approval`)).toBeTruthy();
        await pick(`${PARAM}-approval`, 'ap-1');
        await pick(`${PARAM}-decision`, 'allow');
        fireEvent.click(document.getElementById('adk-extension-entry-actions-dialog-confirm')!);
        await settled();
        expect(run).toHaveBeenCalledWith('ivy', 'approve', { approval: 'ap-1', decision: 'allow' }, expect.objectContaining({ target: ext.target }), undefined, { confirmed: false });
      });

      it('offers Move to latest beside the build line on Configuration, and confirms before it runs', async () => {
        const run = vi.fn();
        serve(ext, {}, { ...over(['approve', 'move-to-latest']), runAgentAction: run });
        renderNav('builder', { entry: entry('configuration') });
        await settled();

        const move = screen.getByRole('button', { name: 'Move to latest' });
        expect(move.closest('div')!.textContent).toContain('Build');
        expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
        fireEvent.click(move);
        expect(screen.getByText('Recreate ivy on the current build?')).toBeTruthy();
        expect(run).not.toHaveBeenCalled();
      });

      it("draws no button for an action the hook doesn't list for the person", async () => {
        serve(ext, {}, over([]));
        renderNav('builder', { entry: entry('configuration') });
        await settled();
        expect(screen.getByText('Older build')).toBeTruthy();
        expect(screen.queryByRole('button', { name: 'Move to latest' })).toBeNull();
      });

      it('draws no button on Budget or Activity, which name no action', async () => {
        serve(ext, {}, over(['approve', 'move-to-latest']));
        renderNav('builder', { entry: entry() });
        await settled();
        expect(screen.getByText('Agent budget')).toBeTruthy();
        expect(screen.queryByRole('button', { name: /Approve|Move to latest/ })).toBeNull();
      });
    });

    it('clears the agent from the header and goes back to the fleet pages', async () => {
      const client = serve(ext);
      renderNav('builder', { entry: entry('activity') });
      await settled();
      expect(screen.getByText('Filtered to ivy')).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'Clear the agent filter' }));
      await settled();

      expect(tabNames(ext.label)).toEqual(['My usage', 'Templates']);
      // The agent's page id is no page of the fleet.
      expect(where().pathname).toBe(`${ROUTES.DEV_TOOLS_ADK_ENTRY}/${ext.name}/builder`);
      expect(within(screen.getByRole('table', { name: 'By agent' })).getAllByRole('row')).toHaveLength(5);
      expect(screen.queryByText(/Filtered to/)).toBeNull();
      expect(vi.mocked(client.getAgentPanel).mock.calls.some((c) => c[0] === 'fleet-ns' && c[1] === 'usage')).toBe(true);
    });

    it('keeps the fleet it names for the agent it serves', async () => {
      const client = serve(ext);
      renderNav('builder', { entry: entry('budget', `?fleet=${encodeURIComponent(FLEET)}&target=${ext.target}`) });
      await settled();
      expect(tabNames(ext.label)).toEqual(['Budget', 'Activity']);
      expect(vi.mocked(client.listAgentPanels).mock.calls[0]).toEqual(['ivy', { target: ext.target, fleet: FLEET }, expect.anything()]);
    });

    it("says it doesn't serve an agent another extension runs, with Clear filter, and reads nothing", async () => {
      const client = serve(ext, {}, withOthers);
      renderNav('builder', { entry: entry('budget', '', 'coder_agent') });
      await settled();

      expect(screen.getByText(`${ext.label} doesn’t serve coder_agent`)).toBeTruthy();
      expect(screen.queryByRole('tablist', { name: `${ext.label} pages` })).toBeNull();
      expect(document.getElementById('adk-extension-entry-primary')).toBeNull();
      expect(fleetReads(client)).toEqual([]);
      fireEvent.click(screen.getByRole('button', { name: 'Clear filter' }));
      await settled();
      expect(tabNames(ext.label)).toEqual(['My usage', 'Templates']);
      expect(where().pathname).toBe(`${ROUTES.DEV_TOOLS_ADK_ENTRY}/${ext.name}/builder`);
    });

    it("says the page isn't there for an agent ACC runs itself, since no panel of this extension is listed for it", async () => {
      serve(ext, {}, { ...withOthers, listAgentPanels: vi.fn(async (agent: string) => ({ ...servedPanels(ext, agent), panels: [] })) });
      renderNav('builder', { entry: entry('budget', '', 'billing') });
      await settled();
      expect(screen.getByText('Panel not available')).toBeTruthy();
    });

    it("says it doesn't serve an agent nobody lists", async () => {
      serve(ext, {}, withOthers);
      renderNav('builder', { entry: entry('budget', '', 'nobody') });
      await settled();
      expect(screen.getByText(`${ext.label} doesn’t serve nobody`)).toBeTruthy();
    });

    it('shows loading until the agents list names the agent, never the wrong state', async () => {
      let release: (v: Awaited<ReturnType<HubClient['listAgents']>>) => void = () => {};
      const slow = new Promise<Awaited<ReturnType<HubClient['listAgents']>>>((r) => (release = r));
      // The first rows come at once; the extensions' rows come with the slow final list.
      const listAgents = vi.fn(async (opts?: ListAgentsOptions | AbortSignal) => {
        if (opts && !(opts instanceof AbortSignal)) opts.onRows?.(otherRows(), { source: 'local', status: 'ok', notes: [] });
        return slow;
      });
      const client = serve(ext, {}, { listAgents });
      renderNav('builder', { entry: entry() });

      expect(screen.getByLabelText('Loading the extension’s pages')).toBeTruthy();
      expect(screen.queryByText(/doesn’t serve/)).toBeNull();
      expect(client.listAgentPanels).not.toHaveBeenCalled();
      release({ schema: 'agents-list/v1', rows: [...servedRows(ext), ...otherRows()] });
      await settled();
      expect(tabNames(ext.label)).toEqual(['Budget', 'Activity']);
      expect(screen.queryByText(/doesn’t serve/)).toBeNull();
    });

    it("says it couldn't read the extension, not that it doesn't serve the agent, when its agents hook failed", async () => {
      const unread = [{ source: ext.name, label: ext.label, fleet: null, reason: 'its hook took longer than 20s.' }];
      serve(ext, {}, { listAgents: async () => ({ schema: 'agents-list/v1', rows: otherRows(), unread }) });
      renderNav('builder', { entry: entry() });
      await settled();
      expect(screen.getByRole('alert').textContent).toContain(`Couldn’t read ${ext.label}`);
      expect(screen.queryByText(/doesn’t serve/)).toBeNull();
    });

    it("keeps a Builder entry opened from Manager read-only: the agent's pages, and no action read or button", async () => {
      const client = serve(ext, { admin: true }, { listAgentPanels: vi.fn(async (agent: string) => ({ ...servedPanels(ext, agent), panels: [...servedPanels(ext, agent).panels] })) });
      setSessionReadOnly(true);
      renderNav('manager', { entry: entry() });
      act(() => setAccModeVisit('builder'));
      await settled();

      expect(tabNames(ext.label)).toEqual(['Budget', 'Activity']);
      expect(document.getElementById('adk-extension-entry-primary')).toBeNull();
      expect(document.getElementById('adk-extension-entry-more')).toBeNull();
      expect(client.listAgentActions).not.toHaveBeenCalled();
    });

    it('drops the agent page and keeps the fleet when Clear filter drops the agent', async () => {
      serve(ext);
      renderNav('builder', { entry: entry('activity', `?fleet=${encodeURIComponent(FLEET)}&target=${ext.target}`) });
      await settled();
      expect(screen.getByText('ivy woke')).toBeTruthy();
      fireEvent.click(document.getElementById('adk-extension-entry-filter-clear')!);
      await settled();
      expect(where().pathname).toBe(`${ROUTES.DEV_TOOLS_ADK_ENTRY}/${ext.name}/builder`);
      expect(Object.fromEntries(where().searchParams)).toEqual({ fleet: FLEET, target: ext.target });
    });
  });

  it('with All agents shows every row and no filter', async () => {
    serve(ext);
    renderNav('builder', { entry: `${ROUTES.DEV_TOOLS_ADK_ENTRY}/${ext.name}/builder` });
    await settled();
    const table = screen.getByRole('table', { name: 'By agent' });
    expect(within(table).getAllByRole('row')).toHaveLength(5);
    expect(screen.queryByText(/Filtered to/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Clear the agent filter' })).toBeNull();
  });
});

/**
 * The extension's page around its entry, as `ExtensionDetailsPage` draws it: the frame's icon
 * run, the extension's pages, then one tab of the host's own that reads the agents list and shows what it is handed.
 */
const EmbedHost: React.FC<{ ext: ServedExtension; onRefresh: () => void; actionsInTabs?: boolean }> = ({ ext, onRefresh, actionsInTabs = false }) => {
  const [page, setPage] = React.useState<string | null>(null);
  const tab: EntryExtraTab = {
    key: 'agents',
    title: 'Agents',
    placement: 'start',
    freshness: { updatedAt: 0, refreshing: false, onRefresh },
    render: ({ add }) => (
      <div data-testid="host-tab">
        {add && (
          <button
            id={add.id}
            type="button"
            aria-label={add.label}
            data-labeled={add.labeled ? 'true' : undefined}
            onClick={add.onClick}
          />
        )}
      </div>
    ),
  };
  return (
    <ExtensionEntrySurface
      extension={ext.name}
      mode="builder"
      embed={{
        page,
        onPage: setPage,
        extraTabs: [tab],
        actionsInTabs,
        frame: (parts) =>
          actionsInTabs ? (
            <section>{parts.children}</section>
          ) : (
            <section>
              <div data-testid="frame-icons">{parts.actions}</div>
              {parts.children}
            </section>
          ),
        empty: () => tab.render({}),
      }}
    />
  );
};

describe("the entry inside its extension's page (`[extension details]`)", () => {
  const ext = SUBSTRATE_AS_SERVED;
  const renderEmbed = (actionsInTabs = false) => {
    const onRefresh = vi.fn();
    setAccMode('builder');
    render(
      <PlatformQueryProvider client={testHubClient} queryClient={newClient()}>
        <ExtensionHostProvider>
          <ThemeProvider>
            <UiStateProvider>
              <MemoryRouter initialEntries={['/extensions/ax-substrate']}>
                <EmbedHost ext={ext} onRefresh={onRefresh} actionsInTabs={actionsInTabs} />
              </MemoryRouter>
            </UiStateProvider>
          </ThemeProvider>
        </ExtensionHostProvider>
      </PlatformQueryProvider>,
    );
    return onRefresh;
  };
  const icons = () => screen.getByTestId('frame-icons');
  /** The fleet's actions with Add an agent served as Substrate serves New agent: it opens the New agent modal. */
  const asNewAgent = (doc: ReturnType<typeof servedActions>) => ({
    ...doc,
    actions: doc.actions.map((a) => (a.id === 'add-agent' ? { ...a, presentation: { kind: 'route' as const, route: 'new-agent' } } : a)),
  });

  it("hands its New agent to the host's tab for its table's header, and keeps the header's refresh on every tab", async () => {
    serve(ext, {}, { listAgentActions: vi.fn(async (agent: string) => asNewAgent(servedActions(ext, agent))) });
    const onRefresh = renderEmbed();
    await settled();
    // Agents leads by default; the add action sits in the agents table's header, so no button ends the tab row.
    expect(tabNames(ext.label)).toEqual(['Agents', 'My usage', 'Templates']);
    expect(document.querySelector('[data-ext-tabs-row]')).toBeNull();
    const addBtn = within(screen.getByTestId('host-tab')).getByRole('button', { name: 'Add an agent' });
    expect(addBtn.id).toBe('adk-extension-entry-primary');
    expect(addBtn.dataset.labeled).toBe('true');
    // On the host's tab the refresh reads what that tab shows.
    fireEvent.click(within(icons()).getByRole('button', { name: ADK_PAGE_REFRESH }));
    expect(onRefresh).toHaveBeenCalledTimes(1);
    // The refresh shows in every tab.
    fireEvent.click(screen.getByRole('tab', { name: 'Templates' }));
    await settled();
    expect(document.querySelector('[data-ext-tabs-row]')).toBeNull();
    expect(document.getElementById('adk-extension-entry-primary')).toBeNull();
    expect(within(icons()).getByRole('button', { name: ADK_PAGE_REFRESH })).toBeTruthy();
  });

  it('keeps a primary that is not New agent at the end of its tab row, and hands the tab nothing', async () => {
    serve(ext);
    renderEmbed();
    await settled();
    expect(within(screen.getByTestId('host-tab')).queryByRole('button')).toBeNull();
    const tabRow = document.querySelector<HTMLElement>('[data-ext-tabs-row]');
    expect(tabRow).toBeTruthy();
    expect(within(tabRow!).getByRole('button', { name: 'Add an agent' }).id).toBe('adk-extension-entry-primary');
    expect(within(icons()).getByRole('button', { name: ADK_PAGE_REFRESH })).toBeTruthy();
  });

  it('places Refresh and More (never New agent) at the end of the sub-tabs row when embedded without a page header (`actionsInTabs`)', async () => {
    const builderActions = (agent: string) => {
      const doc = asNewAgent(servedActions(ext, agent, { admin: true }));
      return {
        ...doc,
        actions: doc.actions.map((a) => ({ ...a, entry: 'builder' as const })),
      };
    };
    serve(ext, { admin: true }, { listAgentActions: vi.fn(async (agent: string) => builderActions(agent)) });
    const onRefresh = renderEmbed(true);
    await settled();

    // Agents leads by default: New agent sits inside the Agents view, while Refresh and More sit at the end of the sub-tabs row.
    expect(tabNames(ext.label)).toEqual(['Agents', 'My usage', 'Templates']);
    const agentsTabRow = document.querySelector<HTMLElement>('[data-ext-tabs-row]')!;
    expect(agentsTabRow).toBeTruthy();
    expect(within(agentsTabRow).queryByRole('button', { name: 'Add an agent' })).toBeNull();
    expect(within(agentsTabRow).getByRole('button', { name: ADK_PAGE_REFRESH })).toBeTruthy();
    expect(within(agentsTabRow).getByRole('button', { name: 'More' }).id).toBe('adk-extension-entry-more');
    expect(within(screen.getByTestId('host-tab')).getByRole('button', { name: 'Add an agent' }).id).toBe('adk-extension-entry-primary');
    fireEvent.click(within(agentsTabRow).getByRole('button', { name: ADK_PAGE_REFRESH }));
    expect(onRefresh).toHaveBeenCalledTimes(1);

    // On a non-Agents tab, Refresh and the fleet overflow More menu stay at the end of the sub-tabs row; New agent stays out of the tab bar.
    fireEvent.click(screen.getByRole('tab', { name: 'My usage' }));
    await settled();
    const tabRow = document.querySelector<HTMLElement>('[data-ext-tabs-row]')!;
    expect(tabRow).toBeTruthy();
    expect(within(tabRow).queryByRole('button', { name: 'Add an agent' })).toBeNull();
    expect(within(tabRow).getByRole('button', { name: ADK_PAGE_REFRESH })).toBeTruthy();
    const moreBtn = within(tabRow).getByRole('button', { name: 'More' });
    expect(moreBtn.id).toBe('adk-extension-entry-more');
    fireEvent.click(moreBtn);
    expect(menuRows().some((r) => /Pause fleet/.test(r ?? ''))).toBe(true);
    fireEvent.keyDown(document.getElementById('adk-extension-entry-more-menu')!, { key: 'Escape' });
  });
});
