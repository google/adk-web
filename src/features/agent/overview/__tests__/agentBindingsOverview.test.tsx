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

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import { ROUTES } from '../../../../routes.ts';
import { ACC_PANEL_LOADING } from '../../../../copy.ts';
import { ACC_EXT_BINDINGS_PANEL_NOT_FOUND_TITLE } from '../../../../copy/extBindings.ts';
import {
  clearAgentsListCache,
  type AgentPanelEntry,
  type AgentPanelsDoc,
  type AgentRow,
  type AgentsList,
  type ExtensionBindingsDoc,
  type HubClient,
  type HubSession,
} from '../../../../hub/index.ts';
import { createFakeHubClient } from '../../../../hub/testing/index.ts';
import {
  agentBindingsFromDocs,
  agentPanelPageRoute,
  bindingExtensionsFromHooks,
  coreAgentRow,
  extensionLabelFor,
  unreadFromBindingDocs,
} from '../../../../platform/extensions/extensionEntries.ts';
import { AgentOverviewPage } from '../AgentOverviewPage.tsx';
import { AgentPanelPage } from '../../panels/AgentPanelPage.tsx';
import { CrumbBack } from '../../../../ui/shared/testing/crumbBack.tsx';
import { TrailProbe } from '../../../navigation/__tests__/trailProbe.tsx';

import { PlatformQueryProvider } from '../../../../platform/query/index.ts';

let testHubClient: HubClient | undefined;
const agentsList = (rows: AgentRow[]): AgentsList => ({
  schema: 'agents-list/v1',
  rows,
  notes: [],
});

const makeSession = (overrides: Partial<HubSession> = {}): HubSession => ({
  schema: 'hub-session/v1',
  host: 'local',
  signed_in: true,
  credential_source: 'adc_user',
  email: 'you@example.com',
  catalog_projects: ['acme-prod'],
  capabilities: { cloud_writes: true },
  extension_entries: [],
  notes: [],
  ...overrides,
});

function installClient(overrides: Partial<HubClient>): void {
  const client = createFakeHubClient({ transport: 'http', ...overrides });
  testHubClient = client;
}

function Where() {
  const { pathname, search } = useLocation();
  return <div data-testid="where">{`${pathname}${search}`}</div>;
}

function renderRoutes(initialEntries: string[]): { queryClient: QueryClient } {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const adkRoutes = (
    <>
      <Routes>
        <Route path="/agents/:app" element={<AgentOverviewPage />} />
        <Route path="/agents/:app/ext/:extension/:page" element={<AgentPanelPage />} />
      </Routes>
      <Where />
      <TrailProbe />
      <CrumbBack />
    </>
  );
  render(
    <ThemeProvider>
      <PlatformQueryProvider client={testHubClient} queryClient={queryClient}>
        <MemoryRouter initialEntries={initialEntries}>
          <Routes>
            <Route path="/*" element={adkRoutes} />
          </Routes>
        </MemoryRouter>
      </PlatformQueryProvider>
    </ThemeProvider>,
  );
  return { queryClient };
}

describe('extension binding helpers (extensionEntries)', () => {
  it('extracts only extensions declaring bindings while keeping hook order', () => {
    expect(bindingExtensionsFromHooks(undefined)).toEqual([]);
    expect(
      bindingExtensionsFromHooks({
        harbor: ['entries', 'panels', 'settings'],
        substrate: ['entries', 'bindings', 'panels'],
        custom: ['status', 'bindings'],
      }),
    ).toEqual(['substrate', 'custom']);
  });

  it('selects core rows (local, cloud_run, agent_runtime, sample) and excludes extension/group rows', () => {
    const rows: AgentRow[] = [
      { agent: 'billing', target: 'substrate', where: 'Fleet', state: 'Ready', you_can: ['view'], extension: 'substrate', fleet: 'team' } as AgentRow,
      { agent: 'group:sub', target: 'substrate', where: 'Fleet', state: 'Ready', you_can: ['view'], extension: 'substrate', kind: 'group', fleet: 'team' } as AgentRow,
      { agent: 'billing', target: 'cloud_run', where: 'us-central1', state: 'Running', you_can: ['view', 'logs'] } as AgentRow,
      { agent: 'billing', target: 'local', where: 'workspace', state: 'Ready', you_can: ['view', 'build'] } as AgentRow,
    ];
    expect(coreAgentRow(rows)?.target).toBe('local');
    expect(coreAgentRow(rows, { fleet: null, target: 'cloud_run' })?.target).toBe('cloud_run');
    expect(coreAgentRow([rows[0], rows[1]])).toBeNull();
    expect(coreAgentRow([{ agent: 'starter', target: 'sample', where: 'Catalog', state: 'Ready', you_can: ['view'] } as AgentRow])?.target).toBe('sample');
    expect(coreAgentRow([{ agent: 'svc', target: 'agent_runtime', where: 'us-central1', state: 'Running', you_can: ['view'] } as AgentRow])?.target).toBe('agent_runtime');
  });

  it('filters bindings per agent, drops unmatched owns bindings, and deduplicates unread notices', () => {
    const rows: AgentRow[] = [
      { agent: 'billing', target: 'cloud_run', where: 'us-central1', state: 'Running', you_can: ['view'] } as AgentRow,
    ];
    const docs: ExtensionBindingsDoc[] = [
      {
        schema: 'extension-bindings/v1',
        extension: 'substrate',
        applies_to: 'binds',
        bindings: [
          { agent: 'billing', target: 'cloud_run', summary: 'Bound workspace', status: 'active' },
          { agent: 'other', summary: 'Ignored agent' },
        ],
        notes: [],
        unread: [{ source: 'substrate', label: 'Substrate', fleet: null, reason: 'timeout' }],
      },
      {
        schema: 'extension-bindings/v1',
        extension: 'harbor',
        applies_to: 'owns',
        bindings: [
          { agent: 'billing', target: 'harbor', summary: 'Owned row only' },
        ],
        notes: [],
        unread: [{ source: 'substrate', label: 'Substrate', fleet: null, reason: 'timeout' }],
      },
    ];
    expect(agentBindingsFromDocs('billing', docs, rows)).toEqual([
      {
        extension: 'substrate',
        binding: { agent: 'billing', target: 'cloud_run', summary: 'Bound workspace', status: 'active' },
      },
    ]);
    expect(unreadFromBindingDocs(docs)).toEqual([{ source: 'substrate', label: 'Substrate', fleet: null, reason: 'timeout' }]);
    expect(agentPanelPageRoute('billing', 'substrate', 'run stats')).toEqual({
      route: `${ROUTES.DEV_TOOLS_ADK_EXT}/substrate/run%20stats`,
      extra: { app: 'billing' },
    });
    expect(
      extensionLabelFor('substrate', {
        entries: [{ extension: 'substrate', mode: 'builder', label: 'Substrate', group: 'home' }],
      }),
    ).toBe('Substrate');
  });
});

describe('AgentBindingsOverview & AdkAgentPanelPage for core agents', () => {
  beforeEach(() => {
    localStorage.clear();
    clearAgentsListCache();
  });

  afterEach(() => {
    cleanup();
    testHubClient = undefined;
    vi.restoreAllMocks();
  });

  it('makes zero binding or panel calls and renders nothing extra when no extension declares bindings', async () => {
    const listExtensionBindings = vi.fn();
    const listAgentPanels = vi.fn();
    installClient({
      getSession: async () => makeSession({ extension_hooks: { harbor: ['entries', 'panels'] } }),
      listAgents: async () =>
        agentsList([
          { agent: 'billing', target: 'local', where: 'workspace', state: 'Ready', you_can: ['view', 'build'] } as AgentRow,
        ]),
      listExtensionBindings,
      listAgentPanels,
    });

    renderRoutes([`/agents/billing`]);

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'billing' })).toBeInTheDocument();
    });
    await new Promise((r) => setTimeout(r, 40));

    expect(listExtensionBindings).not.toHaveBeenCalled();
    expect(listAgentPanels).not.toHaveBeenCalled();
    expect(screen.queryByRole('heading', { name: 'Extensions on this agent' })).not.toBeInTheDocument();
  });

  it('queries only bindings-declaring extensions and makes zero listAgentPanels calls when none bind the agent', async () => {
    const listExtensionBindings = vi.fn(async (extension: string): Promise<ExtensionBindingsDoc> => ({
      schema: 'extension-bindings/v1',
      extension,
      applies_to: 'binds',
      bindings: [],
      notes: [],
    }));
    const listAgentPanels = vi.fn();
    installClient({
      getSession: async () =>
        makeSession({
          extension_hooks: {
            substrate: ['entries', 'bindings'],
            harbor: ['entries', 'settings'],
          },
        }),
      listAgents: async () =>
        agentsList([
          { agent: 'billing', target: 'cloud_run', where: 'us-central1', state: 'Running', you_can: ['view'] } as AgentRow,
        ]),
      listExtensionBindings,
      listAgentPanels,
    });

    renderRoutes([`/agents/billing`]);

    await waitFor(() => {
      expect(listExtensionBindings).toHaveBeenCalledWith('substrate', { agent: 'billing' }, expect.any(AbortSignal));
    });
    await new Promise((r) => setTimeout(r, 40));

    expect(listExtensionBindings).toHaveBeenCalledTimes(1);
    expect(listAgentPanels).not.toHaveBeenCalled();
    expect(screen.queryByRole('heading', { name: 'Extensions on this agent' })).not.toBeInTheDocument();
  });

  it('surfaces bindings and decorated agent panels on core Overview and opens /panel/<id>?app=<agent>', async () => {
    const listExtensionBindings = vi.fn(async (extension: string): Promise<ExtensionBindingsDoc> => ({
      schema: 'extension-bindings/v1',
      extension,
      applies_to: 'binds',
      bindings: [
        {
          agent: 'billing',
          target: 'cloud_run',
          summary: 'Bound workspace with live sessions',
          status: 'active',
        },
      ],
      notes: [],
    }));
    const agentPanelEntries: AgentPanelEntry[] = [
      {
        id: 'runs',
        title: 'Runs',
        extension: 'substrate',
        placement: { mode: 'agent', group: 'monitor' },
      },
      {
        id: 'templates',
        title: 'Templates',
        extension: 'substrate',
        placement: { mode: 'builder' },
      },
    ];
    const listAgentPanels = vi.fn(async (): Promise<AgentPanelsDoc> => ({
      schema: 'agent-panels/v1',
      agent: 'billing',
      extension: 'substrate',
      panels: agentPanelEntries,
      panel: null,
      notes: [],
    }));
    const getAgentPanel = vi.fn(async (_agent: string, panelId: string): Promise<AgentPanelsDoc> => ({
      schema: 'agent-panels/v1',
      agent: 'billing',
      extension: 'substrate',
      panels: [],
      panel: {
        extension: 'substrate',
        id: panelId,
        title: panelId === 'runs' ? 'Runs' : panelId,
        blocks: [
          {
            type: 'table',
            columns: ['Run', 'State'],
            rows: [['run-42', 'Completed']],
          },
        ],
      },
      notes: [],
    }));

    installClient({
      getSession: async () =>
        makeSession({
          extension_hooks: {
            substrate: ['entries', 'panels', 'bindings'],
            harbor: ['entries', 'panels'],
          },
          extension_entries: [
            {
              extension: 'substrate',
              label: 'Substrate',
              mode: 'builder',
              placement: { group: 'home' },
            },
          ],
        }),
      listAgents: async () =>
        agentsList([
          { agent: 'billing', target: 'cloud_run', where: 'us-central1', state: 'Running', you_can: ['view'] } as AgentRow,
        ]),
      listExtensionBindings,
      listAgentPanels,
      getAgentPanel,
    });

    renderRoutes([`/agents/billing?extension=stale`]);

    await waitFor(() => {
      expect(screen.getByText('Bound workspace with live sessions')).toBeInTheDocument();
    });

    expect(screen.getByRole('heading', { name: 'Extensions on this agent' })).toBeInTheDocument();
    // The object card: the title alone, the status as the corner dot, bindings as items, one CTA.
    const card = document.getElementById('agent-extension-card-substrate')!;
    expect(card).toBeInTheDocument();
    expect(card.querySelector('h3')?.textContent).toBe('Substrate');
    expect(card.querySelector('[data-object-card-status]')).toHaveAttribute('aria-label', 'active');
    expect(card.querySelector('[data-object-card-status]')).toHaveAttribute('data-object-card-status', 'positive');
    expect(screen.queryByText('Substrate status: active')).not.toBeInTheDocument();
    const binding = card.querySelector<HTMLElement>('[data-object-card-item="binding:0"]')!;
    expect(binding.querySelector('[data-object-card-label]')?.textContent).toBe('Bound workspace with live sessions');
    expect(binding.querySelector('[data-object-card-mark]')).toHaveAttribute('data-object-card-mark', 'done');
    // Its status and where it binds open on hover.
    fireEvent.pointerEnter(binding.querySelector('button')!, { pointerType: 'mouse' });
    const bindingCard = await screen.findByRole('dialog', { name: 'Bound workspace with live sessions' });
    expect(bindingCard.querySelector('[data-object-card-item-state]')?.textContent).toBe('active');
    expect(bindingCard.textContent).toContain('cloud_run');
    await waitFor(() => {
      expect(document.getElementById('agent-extension-card-substrate-open-runs')).toBeInTheDocument();
    });
    expect(listAgentPanels).toHaveBeenCalledWith('billing', { target: 'cloud_run', fleet: undefined }, expect.any(AbortSignal));

    // One footer CTA opens the first panel; the builder-only Templates panel is not offered.
    const footer = card.querySelector('[data-object-card-footer]')!;
    expect(footer.querySelectorAll('button')).toHaveLength(1);
    const runsLink = screen.getByRole('button', { name: 'Open Runs' });
    expect(footer.contains(runsLink)).toBe(true);
    expect(screen.queryByText(/Templates/i)).not.toBeInTheDocument();

    fireEvent.click(runsLink);

    await waitFor(() => {
      expect(screen.getByText('run-42')).toBeInTheDocument();
    });
    expect(getAgentPanel).toHaveBeenCalledWith('billing', 'runs', { target: 'cloud_run', fleet: undefined }, expect.any(AbortSignal));
    expect(screen.getByRole('link', { name: 'billing overview' })).toHaveAttribute(
      'href',
      `/agents/billing`,
    );
  });

  it('renders sub-tabs for multi-panel decorated core agents and shows not-found for unknown panels', async () => {
    const listAgentPanels = vi.fn(async (): Promise<AgentPanelsDoc> => ({
      schema: 'agent-panels/v1',
      agent: 'starter',
      extension: 'substrate',
      panels: [
        { id: 'runs', title: 'Runs', extension: 'substrate', placement: { mode: 'agent', group: 'monitor' } },
        { id: 'costs', title: 'Costs', extension: 'substrate', placement: { mode: 'agent', group: 'monitor' } },
      ],
      panel: null,
      notes: [],
    }));
    const getAgentPanel = vi.fn(async (_agent: string, panelId: string): Promise<AgentPanelsDoc> => ({
      schema: 'agent-panels/v1',
      agent: 'starter',
      extension: 'substrate',
      panels: [],
      panel: {
        extension: 'substrate',
        id: panelId,
        title: panelId === 'costs' ? 'Costs' : 'Runs',
        blocks: [
          {
            type: 'kv',
            items: [{ label: 'Panel key', value: `value-${panelId}` }],
          },
        ],
      },
      notes: [],
    }));

    installClient({
      getSession: async () =>
        makeSession({
          extension_entries: [
            { extension: 'substrate', label: 'Substrate', mode: 'builder', placement: { group: 'home' } },
          ],
        }),
      listAgents: async () =>
        agentsList([
          { agent: 'starter', target: 'agent_runtime', where: 'us-central1', state: 'Ready', you_can: ['view'] } as AgentRow,
        ]),
      listAgentPanels,
      getAgentPanel,
    });

    renderRoutes([`/agents/starter${ROUTES.DEV_TOOLS_ADK_EXT}/substrate/runs`]);

    await waitFor(() => {
      expect(screen.getByText('value-runs')).toBeInTheDocument();
    });
    expect(screen.getByRole('tab', { name: 'Runs' })).toHaveAttribute('aria-selected', 'true');

    fireEvent.click(screen.getByRole('tab', { name: 'Costs' }));

    await waitFor(() => {
      expect(screen.getByText('value-costs')).toBeInTheDocument();
    });
    expect(screen.getByTestId('where').textContent).toBe(
      `/agents/starter${ROUTES.DEV_TOOLS_ADK_EXT}/substrate/costs`,
    );

    cleanup();
    clearAgentsListCache();
    renderRoutes([`/agents/starter${ROUTES.DEV_TOOLS_ADK_EXT}/substrate/unknown`]);

    await waitFor(() => {
      expect(screen.getByText('Panel not available')).toBeInTheDocument();
    });
    expect(screen.getByText('No extension panel "unknown" is available for starter.')).toBeInTheDocument();
  });

  it("reads one item of a decorated core agent's panel, titles the page with it and hands the way back to the trail", async () => {
    const entry: AgentPanelEntry = { id: 'insights', title: 'Insights', extension: 'substrate', placement: { mode: 'agent', group: 'evaluate' } };
    const listAgentPanels = vi.fn(async (): Promise<AgentPanelsDoc> => ({ schema: 'agent-panels/v1', agent: 'starter', extension: 'substrate', panels: [entry], panel: null, notes: [] }));
    const getAgentPanel = vi.fn(async (_agent: string, panelId: string, query?: { item?: string }): Promise<AgentPanelsDoc> => ({
      schema: 'agent-panels/v1',
      agent: 'starter',
      extension: 'substrate',
      panels: [],
      panel: {
        extension: 'substrate',
        id: panelId,
        title: query?.item ? 'Slow replies' : 'Insights',
        blocks: [{ type: 'kv', items: [{ label: 'Body', value: query?.item ? `item-${query.item}` : 'list' }] }],
      },
      notes: [],
    }));
    installClient({
      getSession: async () => makeSession({ extension_entries: [{ extension: 'substrate', label: 'Substrate', mode: 'builder', placement: { group: 'home' } }] }),
      listAgents: async () => agentsList([{ agent: 'starter', target: 'agent_runtime', where: 'us-central1', state: 'Ready', you_can: ['view'] } as AgentRow]),
      listAgentPanels,
      getAgentPanel,
    });

    renderRoutes([`/agents/starter${ROUTES.DEV_TOOLS_ADK_EXT}/substrate/insights?item=ins-1`]);

    await waitFor(() => expect(screen.getByText('item-ins-1')).toBeInTheDocument());
    expect(getAgentPanel).toHaveBeenCalledWith('starter', 'insights', { target: 'agent_runtime', item: 'ins-1' }, expect.anything());
    const h1 = screen.getByRole('heading', { level: 1, name: 'Slow replies' });
    // The item's title is the whole h1 on its own lines, with no tag.
    expect(h1).toHaveAttribute('data-sdk-title-wrap', 'unclamped');
    expect(h1).not.toHaveAttribute('title');
    expect(h1.className).not.toMatch(/line-clamp|truncate/);
    expect(document.getElementById('adk-agent-panel-tag')).toBeNull();

    expect(screen.getByTestId('trail').textContent).toBe('Home / starter / Insights / Slow replies');
    // The page draws no way up of its own: the bar's Back opens the panel without the item.
    expect(screen.queryByRole('link', { name: /^Back to/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));

    await waitFor(() => expect(screen.getByText('list')).toBeInTheDocument());
    expect(screen.getByTestId('where').textContent).toBe(`/agents/starter${ROUTES.DEV_TOOLS_ADK_EXT}/substrate/insights`);
    expect(screen.getByTestId('trail').textContent).toBe('Home / starter');
    // The panel's own page keeps its one-line title and the tag.
    expect(screen.getByRole('heading', { level: 1, name: 'Insights' })).not.toHaveAttribute('data-sdk-title-wrap');
    expect(document.getElementById('adk-agent-panel-tag')).not.toBeNull();
  });

  it("says an item key no item can have is not available on a decorated core agent's panel, with no read and the way back", async () => {
    const entry: AgentPanelEntry = { id: 'insights', title: 'Insights', extension: 'substrate', placement: { mode: 'agent', group: 'evaluate' } };
    const getAgentPanel = vi.fn(async (): Promise<AgentPanelsDoc> => ({ schema: 'agent-panels/v1', agent: 'starter', extension: 'substrate', panels: [], panel: null, notes: [] }));
    installClient({
      getSession: async () => makeSession({ extension_entries: [{ extension: 'substrate', label: 'Substrate', mode: 'builder', placement: { group: 'home' } }] }),
      listAgents: async () => agentsList([{ agent: 'starter', target: 'agent_runtime', where: 'us-central1', state: 'Ready', you_can: ['view'] } as AgentRow]),
      listAgentPanels: async (): Promise<AgentPanelsDoc> => ({ schema: 'agent-panels/v1', agent: 'starter', extension: 'substrate', panels: [entry], panel: null, notes: [] }),
      getAgentPanel,
    });

    renderRoutes([`/agents/starter${ROUTES.DEV_TOOLS_ADK_EXT}/substrate/insights?item=a..b`]);

    await waitFor(() => expect(screen.getByText(/isn’t a valid item key/)).toBeInTheDocument());
    expect(screen.getByTestId('trail').textContent).toBe('Home / starter / Insights / a..b');
    expect(screen.getByRole('button', { name: 'Back' })).toBeInTheDocument();
    expect(getAgentPanel).not.toHaveBeenCalled();
  });

  it('disambiguates duplicate panel IDs across multiple binding extensions and retries failed panels reads', async () => {
    let failPanelsOnce = true;
    const listExtensionBindings = vi.fn(async (extension: string): Promise<ExtensionBindingsDoc> => ({
      schema: 'extension-bindings/v1',
      extension,
      applies_to: extension === 'audit' ? 'overlays' : 'binds',
      bindings: [
        {
          agent: 'billing',
          summary: extension === 'audit' ? 'Audit overlay enabled' : 'Workspace synced',
          status: extension === 'audit' ? 'warning' : 'ok',
        },
      ],
      notes: [],
    }));
    const listAgentPanels = vi.fn(async (): Promise<AgentPanelsDoc> => {
      if (failPanelsOnce) {
        failPanelsOnce = false;
        throw new Error('panels offline');
      }
      return {
        schema: 'agent-panels/v1',
        agent: 'billing',
        extension: 'substrate',
        panels: [
          { id: 'status', title: 'Sandbox', extension: 'substrate', placement: { mode: 'agent', group: 'operate' } },
          { id: 'status', title: 'Audit trail', extension: 'audit', placement: { mode: 'agent', group: 'operate' } },
        ],
        panel: null,
        notes: [],
      };
    });
    const getAgentPanel = vi.fn(async (_agent: string, panelId: string): Promise<AgentPanelsDoc> => ({
      schema: 'agent-panels/v1',
      agent: 'billing',
      extension: 'audit',
      panels: [],
      panel: {
        extension: 'audit',
        id: panelId,
        title: 'Audit trail',
        blocks: [{ type: 'kv', items: [{ label: 'Overlay', value: 'audit-only-value' }] }],
      },
      notes: [],
    }));

    installClient({
      getSession: async () =>
        makeSession({
          extension_hooks: {
            substrate: ['entries', 'panels', 'bindings'],
            audit: ['panels', 'bindings'],
          },
          extension_entries: [
            { extension: 'substrate', label: 'Substrate', mode: 'builder', placement: { group: 'home' } },
          ],
        }),
      listAgents: async () =>
        agentsList([
          { agent: 'billing', target: 'local', where: 'workspace', state: 'Ready', you_can: ['view'] } as AgentRow,
        ]),
      listExtensionBindings,
      listAgentPanels,
      getAgentPanel,
    });

    renderRoutes([`/agents/billing`]);

    await waitFor(() => {
      expect(screen.getByText('Workspace synced')).toBeInTheDocument();
      expect(screen.getByText('Audit overlay enabled')).toBeInTheDocument();
    });

    await waitFor(() => {
      expect(screen.getByText('Extension panels could not be loaded.')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

    await waitFor(() => {
      expect(document.getElementById('agent-extension-card-audit-open-status')).toBeInTheDocument();
    });
    expect(document.getElementById('agent-extension-card-substrate')).toBeInTheDocument();
    const audit = document.getElementById('agent-extension-card-audit')!;
    expect(audit.querySelector('[data-object-card-status]')).toHaveAttribute('aria-label', 'warning');
    expect(audit.querySelector('[data-object-card-status]')).toHaveAttribute('data-object-card-status', 'warning');
    // Each card's one CTA opens its own panel, so the shared `status` id lands on the right extension.
    expect(document.getElementById('agent-extension-card-substrate-open-status')?.textContent).toBe('Open Sandbox');
    const auditLink = document.getElementById('agent-extension-card-audit-open-status')!;
    expect(auditLink.textContent).toBe('Open Audit trail');
    expect(audit.querySelector('[data-object-card-footer]')?.contains(auditLink)).toBe(true);
    // The cards are one connected group.
    expect(document.getElementById('agent-bindings-cards')).toHaveAttribute('data-columns');

    fireEvent.click(auditLink);

    await waitFor(() => {
      expect(screen.getByText('audit-only-value')).toBeInTheDocument();
    });
  });

  it('opens the first panel from the one CTA and each further panel from its item\'s hover card', async () => {
    installClient({
      getSession: async () =>
        makeSession({
          extension_hooks: { substrate: ['entries', 'panels', 'bindings'] },
          extension_entries: [{ extension: 'substrate', label: 'Substrate', mode: 'builder', placement: { group: 'home' } }],
        }),
      listAgents: async () =>
        agentsList([{ agent: 'billing', target: 'local', where: 'workspace', state: 'Ready', you_can: ['view'] } as AgentRow]),
      listExtensionBindings: async (extension: string): Promise<ExtensionBindingsDoc> => ({
        schema: 'extension-bindings/v1',
        extension,
        applies_to: 'binds',
        bindings: [
          { agent: 'billing', summary: 'Workspace synced', status: 'ok' },
          { agent: 'billing', summary: 'Sessions replaying', status: 'failed' },
        ],
        notes: [],
      }),
      listAgentPanels: async (): Promise<AgentPanelsDoc> => ({
        schema: 'agent-panels/v1',
        agent: 'billing',
        extension: 'substrate',
        panels: [
          { id: 'runs', title: 'Runs', extension: 'substrate', placement: { mode: 'agent', group: 'monitor' } },
          { id: 'logs', title: 'Logs', extension: 'substrate', placement: { mode: 'agent', group: 'monitor' } },
        ],
        panel: null,
        notes: [],
      }),
    });

    renderRoutes([`/agents/billing`]);

    await waitFor(() => expect(document.getElementById('agent-extension-card-substrate-open-runs')).toBeInTheDocument());
    const card = document.getElementById('agent-extension-card-substrate')!;
    expect([...card.querySelectorAll('[data-object-card-label]')].map((l) => l.textContent)).toEqual([
      'Workspace synced',
      'Sessions replaying',
      'Logs',
    ]);
    // A failed binding's mark stays open in the error tone; the dot keeps the first status.
    const failed = card.querySelector('[data-object-card-item="binding:1"]')!;
    expect(failed.querySelector('[data-object-card-mark]')).toHaveAttribute('data-object-card-mark', 'open');
    expect(card.querySelector('[data-object-card-status]')).toHaveAttribute('aria-label', 'ok');
    expect(card.querySelector('[data-object-card-footer]')!.querySelectorAll('button')).toHaveLength(1);

    fireEvent.pointerEnter(card.querySelector('[data-object-card-item="panel:logs"] button')!, { pointerType: 'mouse' });
    const logsCard = await screen.findByRole('dialog', { name: 'Logs' });
    expect(logsCard.querySelector('#agent-extension-card-substrate-open-logs')?.textContent).toContain('Open Logs');
  });

  it('keeps ghost agents in empty state without panel reads', async () => {
    const listAgentPanels = vi.fn();
    const listExtensionBindings = vi.fn();
    installClient({
      getSession: async () => makeSession({ extension_hooks: { substrate: ['bindings', 'panels'] } }),
      listAgents: async () =>
        agentsList([
          { agent: 'other', target: 'local', where: 'workspace', state: 'Ready', you_can: ['view'] } as AgentRow,
        ]),
      listExtensionBindings,
      listAgentPanels,
    });

    renderRoutes([`/agents/ghost${ROUTES.DEV_TOOLS_ADK_EXT}/substrate/runs`]);

    await waitFor(() => {
      expect(screen.getByText(/doesn’t serve ghost/)).toBeInTheDocument();
    });
    expect(listAgentPanels).not.toHaveBeenCalled();
    expect(listExtensionBindings).not.toHaveBeenCalled();
  });

  it('surfaces binding query failures with Retry and updates rendered content when binding status/summary changes without changing length', async () => {
    let callCount = 0;
    const listExtensionBindings = vi.fn(async (): Promise<ExtensionBindingsDoc> => {
      callCount += 1;
      if (callCount === 1) {
        throw new Error('bindings temporarily unavailable');
      }
      if (callCount === 2) {
        return {
          schema: 'extension-bindings/v1',
          extension: 'agent-channels',
          applies_to: 'binds',
          bindings: [{ agent: 'billing', summary: 'Pending sync', status: 'pending' }],
          notes: [],
        };
      }
      return {
        schema: 'extension-bindings/v1',
        extension: 'agent-channels',
        applies_to: 'binds',
        bindings: [{ agent: 'billing', summary: 'Synced via Slack', status: 'ok' }],
        notes: [],
      };
    });

    installClient({
      getSession: async () =>
        makeSession({
          extension_hooks: { 'agent-channels': ['bindings', 'panels'] },
          extension_entries: [
            { extension: 'agent-channels', label: 'Agent Channels', mode: 'builder', placement: { group: 'home' } },
          ],
        }),
      listAgents: async () =>
        agentsList([
          { agent: 'billing', target: 'local', where: 'workspace', state: 'Ready', you_can: ['view'] } as AgentRow,
        ]),
      listExtensionBindings,
      listAgentPanels: async () => ({
        schema: 'agent-panels/v1',
        agent: 'billing',
        extension: 'agent-channels',
        panels: [],
        panel: null,
        notes: [],
      }),
    });

    const { queryClient } = renderRoutes([`/agents/billing`]);

    await waitFor(() => {
      expect(screen.getByText('Some extension details could not be loaded')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

    await waitFor(() => {
      expect(screen.getByText('Pending sync')).toBeInTheDocument();
      expect(document.querySelector('#agent-extension-card-agent-channels [data-object-card-status]')).toHaveAttribute('aria-label', 'pending');
    });

    await queryClient.refetchQueries({ queryKey: ['hub', 'extensions', 'agent-channels', 'bindings'] });
    await waitFor(() => {
      expect(screen.getByText('Synced via Slack')).toBeInTheDocument();
      expect(document.querySelector('#agent-extension-card-agent-channels [data-object-card-status]')).toHaveAttribute('aria-label', 'ok');
    });
  });

  it('shows loading and never shows the not-found empty state while binding panels read is pending', async () => {
    installClient({
      getSession: async () => makeSession({ extension_hooks: { substrate: ['panels'] } }),
      listAgents: async () =>
        agentsList([
          { agent: 'billing', target: 'local', where: 'workspace', state: 'Ready', you_can: ['view'] } as AgentRow,
        ]),
      listAgentPanels: () => new Promise(() => {}),
    });

    renderRoutes([`/agents/billing${ROUTES.DEV_TOOLS_ADK_EXT}/substrate/runs`]);

    await waitFor(() => {
      expect(document.getElementById('adk-agent-panel-loading')).toBeTruthy();
    });
    expect(screen.getByRole('status', { name: ACC_PANEL_LOADING })).toBeTruthy();
    expect(document.getElementById('adk-agent-panel-not-found')).toBeNull();
    expect(screen.queryByText(ACC_EXT_BINDINGS_PANEL_NOT_FOUND_TITLE)).toBeNull();
  });
});
