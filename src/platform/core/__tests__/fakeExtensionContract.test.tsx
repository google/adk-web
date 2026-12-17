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

// Any extension gets what Substrate gets in ACC, with no core change: core renders the test-only Fake Fleet
// (fixtures/fakeFleetExtension.ts, a twin of cli/tests/fixtures/fake_fleet_extension) and Substrate, as the hub
// serves each, through the same routes, and both show the same rows, Overview cards, pages, actions, fleet and trace
// source and panels, each under its own label: the Overview reads as any agent's, and its panels are nav pages.
// The fleet's own page is the Fleet page filtered to it (fleet/group/__tests__/fleetGroupPage.test.tsx). The
// fake sends the generic kinds (`group`, `agent`) and Substrate the old ones.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { ROUTES } from '../../../routes.ts';
import { fixtureSession, type HubClient } from '../../../hub/index.ts';
import { createFakeHubClient } from '../../../hub/testing/createFakeHubClient.ts';
import { AgentOverviewPage } from '../../../features/agent/overview/AgentOverviewPage.tsx';
import { FleetExtensionRows } from '../../../features/fleet/extensionRows/FleetExtensionRows.tsx';
import { groupExtensionFleets } from '../extensionRowsModel.ts';
import { fleetMapColumns } from '../../fleet/fleetMapModel.ts';
import { getAccModeSnapshot, refreshAccModeSession, resetAccModeForTests } from '../../shared/mode.ts';
import { AgentPanelPage } from '../../../features/agent/panels/AgentPanelPage.tsx';
import { fleetGroupPath } from '../../fleet/fleetGroupModel.ts';
import { FleetMatrix } from '../../../features/fleet/FleetMatrix.tsx';
import { AGENT_PLACEMENT, FAKE_FLEET, FLEET_WHERE, SUBSTRATE_AS_SERVED, servedActions, servedPanel, servedPanels, servedMetrics, servedRows, servedTabs, servedTeamRow, servedTraces, type ServedExtension } from './fixtures/fakeFleetExtension.ts';

import { PlatformQueryProvider } from '../../query/index.ts';

let testHubClient: HubClient | undefined;
vi.mock('../../fleet/fleetModel.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../fleet/fleetModel.ts')>();
  return { ...real, useFleet: () => ({ agents: [], unlisted: [], isLoading: false }) };
});
const { buildFleet } = await import('../../fleet/fleetModel.ts');

const { TracesView } = await import('../../../features/traces/TracesView.tsx');

const recent = new Date(Date.now() - 20 * 60_000).toISOString();

function serve(ext: ServedExtension, over: Partial<HubClient> = {}) {
  const client = createFakeHubClient({
    transport: 'http',
    listAgents: async () => ({ schema: 'agents-list/v1', rows: servedRows(ext) }),
    listEvalRuns: async (agent: string) => ({ schema: 'eval-runs-list/v1', agent, runs: [], notes: [] }),
    listAgentTabs: vi.fn(async (agent: string) => servedTabs(ext, agent)),
    listAgentActions: vi.fn(async (agent: string) => servedActions(ext, agent)),
    listTraces: vi.fn(async (agent: string) => servedTraces(ext, agent, recent)),
    listAgentPanels: vi.fn(async (agent: string) => servedPanels(ext, agent)),
    getAgentPanel: vi.fn(async (agent: string, id: string) => servedPanel(ext, agent, id)),
    ...over,
  });
  testHubClient = client;
  return client;
}

const renderAt = (path: string, element: React.ReactNode) =>
  render(
    <ThemeProvider>
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/agents/:app/ext/:extension/:page" element={element} />
            <Route path="*" element={element} />
          </Routes>
        </MemoryRouter>
      </PlatformQueryProvider>
    </ThemeProvider>,
  );

afterEach(() => {
  cleanup();
  testHubClient = undefined;
  resetAccModeForTests();
});

describe.each([FAKE_FLEET, SUBSTRATE_AS_SERVED])('an extension core has no code for: $label', (ext) => {
  it("opens its agent on an Overview laid out as any agent's, with its label as the tag and its actions in the menu", async () => {
    const client = serve(ext);
    renderAt(`/agents/ivy`, <AgentOverviewPage />);
    await waitFor(() => expect(document.getElementById('adk-agent-overview-ext')).toBeTruthy());
    const card = (id: string) => document.getElementById(`adk-agent-overview-ext-${id}`)!;

    expect(screen.getByRole('heading', { level: 1, name: 'ivy' })).toBeTruthy();
    expect(document.getElementById('adk-agent-overview-tag')?.textContent).toBe(ext.label);
    expect(card('state').textContent).toContain('awake');
    expect(card('attention').textContent).toContain('1 approval waiting');
    const value = (label: string) => within(card('status')).getByText(label).nextElementSibling?.textContent;
    expect([value('Harness'), value('Fleet')]).toEqual(['claude-code', 'fleet-ns']);
    // Its row's details follow, as it sent them, with their tone.
    expect([value('Estimated spend'), value('Last active'), value('Owner')]).toEqual(['$4.20 of $5', '2 min ago', 'ivy@example.com']);
    expect(within(card('status')).getByText('Estimated spend').nextElementSibling?.className).toContain('text-ui-warning');

    // Its panels feed the meter and the recent activity; the Budget panel covers the console's Budget link.
    expect(await screen.findByLabelText('Model spend: $4.20 of $5.00')).toBeTruthy();
    expect(await screen.findByRole('region', { name: 'Recent activity' })).toBeTruthy();
    expect(client.listAgentPanels).toHaveBeenCalledWith('ivy', { target: ext.target, fleet: FLEET_WHERE }, expect.anything());
    const links = await waitFor(() => {
      const el = document.querySelector<HTMLAnchorElement>('#adk-agent-overview-ext-links-list a');
      expect(el).toBeTruthy();
      return el!;
    });
    expect(links.getAttribute('href')).toBe(`${ext.console}/s/ivy/`);
    expect(document.getElementById('adk-agent-overview-ext-link-budget')).toBeNull();
    expect(client.listAgentTabs).toHaveBeenCalledWith('ivy', { target: ext.target, fleet: FLEET_WHERE }, expect.anything());

    fireEvent.click(document.getElementById('adk-agent-overview-more')!);
    const rows = () => [...document.querySelectorAll('#adk-agent-overview-more-menu [data-acc-menu-item]')].map((r) => r.textContent);
    // Each action row leads with a glyph.
    await waitFor(() => expect(rows()).toEqual(['Actions', 'open_in_newOpen', 'boltSuspend', 'boltLeave a note']));
    // The header holds them: the Status card doesn't point at them.
    expect(within(card('status')).queryByText('Actions')).toBeNull();
    expect(client.listAgentActions).toHaveBeenCalledWith('ivy', { target: ext.target, fleet: FLEET_WHERE }, expect.anything());
    expect(document.body.textContent).not.toMatch(/actor|From the .* extension/i);
  });

  it("sends its fleet's own row, opened by URL with no fleet named, to the Fleet page filtered to it, never an ADK Overview", async () => {
    serve(ext);
    const Where: React.FC = () => {
      const location = useLocation();
      return <output data-testid="where">{location.pathname + location.search}</output>;
    };
    render(
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[`/agents/fleet-ns`]}>
          <Routes>
            <Route path="/agents/:app" element={<AgentOverviewPage />} />
            <Route path="*" element={<Where />} />
          </Routes>
        </MemoryRouter>
      </PlatformQueryProvider>,
    );

    const at = await waitFor(() => new URL(`http://x${screen.getByTestId('where').textContent!}`));
    expect(at.pathname).toBe(fleetGroupPath({ fleet: FLEET_WHERE, target: ext.target }));
    expect(Object.fromEntries(at.searchParams)).toEqual({});
    expect(document.body.textContent).not.toMatch(/Powered by|No record/);
  });

  it('asks for its free-text param in a text field and sends what the person typed', async () => {
    const runAgentAction = vi.fn(async (agent: string, action: string) => ({
      schema: 'agent-action-result/v1' as const,
      agent,
      extension: ext.name,
      action,
      outcome: 'ok' as const,
      message: 'note saved',
    }));
    serve(ext, { runAgentAction });
    renderAt(`/agents/ivy`, <AgentOverviewPage />);
    await waitFor(() => expect(document.getElementById('adk-agent-overview-more')).toBeTruthy());
    fireEvent.click(document.getElementById('adk-agent-overview-more')!);
    const note = () => document.querySelector<HTMLElement>('#adk-agent-overview-more-menu [data-acc-menu-item="adk-agent-overview-action-note"]');
    await waitFor(() => expect(note()).toBeTruthy());
    fireEvent.click(note()!);
    const field = (await screen.findByLabelText('note')) as HTMLInputElement;
    expect([field.maxLength, field.placeholder]).toEqual([200, 'What the next person should know']);
    fireEvent.change(field, { target: { value: 'Back at 2, ask Ana' } });
    fireEvent.click(document.getElementById('adk-agent-overview-actions-dialog-confirm')!);

    await waitFor(() =>
      expect(runAgentAction).toHaveBeenCalledWith('ivy', 'note', { note: 'Back at 2, ask Ana' }, { target: ext.target, fleet: FLEET_WHERE }, undefined, { confirmed: false }),
    );
    expect(await screen.findByText('note saved')).toBeTruthy();
  });

  it('on the team instance offers its actions once the session names it, and only then', async () => {
    const base = await fixtureSession();
    const remote = (names: string[]): Partial<HubClient> => ({
      getSession: async () => ({ ...base, host: 'remote', credential_source: 'iap_user', capabilities: { cloud_writes: false, extension_actions: names } }),
    });
    for (const [names, offered] of [
      [[ext.name], true],
      [['some-other-extension'], false],
    ] as const) {
      const over = remote([...names]);
      testHubClient = createFakeHubClient({ transport: 'http', ...over });
      await refreshAccModeSession(testHubClient);
      const client = serve(ext, over);
      renderAt(`/agents/ivy`, <AgentOverviewPage />);
      await waitFor(() => expect(document.getElementById('adk-agent-overview-ext')).toBeTruthy());
      const status = document.getElementById('adk-agent-overview-ext-status')!;

      if (offered) {
        await waitFor(() => expect(client.listAgentActions).toHaveBeenCalledTimes(1));
        expect(within(status).queryByText('Open locally to run actions')).toBeNull();
      } else expect(within(status).getByText('Open locally to run actions')).toBeTruthy();
      expect(client.listAgentActions).toHaveBeenCalledTimes(offered ? 1 : 0);
      expect(getAccModeSnapshot().host).toBe('remote');
      cleanup();
    }
  });

  it('on the team instance says open locally when the session names it but its hook marks no action remote', async () => {
    const base = await fixtureSession();
    const over: Partial<HubClient> = {
      getSession: async () => ({ ...base, host: 'remote', credential_source: 'iap_user', capabilities: { cloud_writes: false, extension_actions: [ext.name] } }),
      // Core's own words for each action it dropped on the team instance (hub/actions.py `remote_only`).
      listAgentActions: vi.fn(async (agent: string) => ({
        ...servedActions(ext, agent),
        actions: [],
        notes: servedActions(ext, agent).actions.map((a) => `Skipped action ${a.id} of extension ${ext.name}: it does not run on the team instance.`),
      })),
    };
    testHubClient = createFakeHubClient({ transport: 'http', ...over });
    await refreshAccModeSession(testHubClient);
    serve(ext, over);
    renderAt(`/agents/ivy`, <AgentOverviewPage />);
    await waitFor(() => expect(document.getElementById('adk-agent-overview-ext')).toBeTruthy());

    const status = document.getElementById('adk-agent-overview-ext-status')!;
    expect(await within(status).findByText('Open locally to run actions')).toBeTruthy();
    expect(within(status).queryByText(/Skipped action/)).toBeNull();
  });

  it('reads only the panels it marks for the Overview, wherever they sit', async () => {
    const client = serve(ext, {
      listAgentPanels: vi.fn(async (agent: string) => ({
        ...servedPanels(ext, agent),
        panels: [
          { extension: ext.name, id: 'tasks', title: 'Tasks', placement: AGENT_PLACEMENT },
          { extension: ext.name, id: 'notes', title: 'Notes', placement: AGENT_PLACEMENT },
          { extension: ext.name, id: 'budget', title: 'Budget', placement: AGENT_PLACEMENT, overview: true as const },
          { extension: ext.name, id: 'activity', title: 'Activity', placement: AGENT_PLACEMENT, overview: true as const },
        ],
      })),
    });
    renderAt(`/agents/ivy`, <AgentOverviewPage />);

    expect(await screen.findByLabelText('Model spend: $4.20 of $5.00')).toBeTruthy();
    expect(await screen.findByRole('region', { name: 'Recent activity' })).toBeTruthy();
    await new Promise((r) => setTimeout(r, 20));
    expect(vi.mocked(client.getAgentPanel).mock.calls.map((c) => c[1]).sort()).toEqual(['activity', 'budget']);
  });

  it("lists its agents in the fleet table under its label and its own attention, with no lifecycle gate", async () => {
    const rows = servedRows(ext);
    serve(ext);
    render(
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter>
          <FleetMatrix agents={buildFleet([], [], {}, { samples: false, rows })} evals={{}} onNavigateTarget={() => {}} />
        </MemoryRouter>
      </PlatformQueryProvider>,
    );
    const row = (agent: string) => document.getElementById(`adk-fleet-matrix-row-${agent}`);
    // Stage and attention arrive with the hub's rows (route 1).
    await waitFor(() => expect(row('ivy')?.getAttribute('aria-label')).toBe(`ivy, ${ext.label} agent, stage Prod, awake, warning: 1 approval waiting`));
    expect(row('oak')!.getAttribute('aria-label')).toBe(`oak, ${ext.label} agent, stage Prod, asleep`);
    expect(row('oak')!.getAttribute('aria-label')).not.toMatch(/next step/);

    fireEvent.click(screen.getByRole('radio', { name: 'With issues' }));
    await waitFor(() => expect(row('oak')).toBeNull());
    expect(row('ivy')).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: 'Healthy' }));
    await waitFor(() => expect(row('ivy')).toBeNull());
    expect(row('oak')).toBeTruthy();
  });

  it('shows each agent row\'s details as a secondary line and a tooltip in Fleet, and names a team agent', async () => {
    const rows = [...servedRows(ext), servedTeamRow(ext)];
    serve(ext, { listAgents: async () => ({ schema: 'agents-list/v1', rows }) });
    render(
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter>
          <FleetMatrix agents={buildFleet([], [], {}, { samples: false, rows })} evals={{}} onNavigateTarget={() => {}} />
        </MemoryRouter>
      </PlatformQueryProvider>,
    );
    // The hub's rows arrive after the table: the details come with them.
    await waitFor(() => expect(document.getElementById('adk-fleet-matrix-row-ivy-details')).toBeTruthy());
    const matrixRow = document.getElementById('adk-fleet-matrix-row-ivy')!;
    const tooltip = 'Estimated spend: $4.20 of $5\nLast active: 2 min ago\nOwner: ivy@example.com';
    expect(document.getElementById('adk-fleet-matrix-row-ivy-details')?.textContent).toBe('$4.20 of $5, 2 min ago');
    expect(document.getElementById('adk-fleet-matrix-row-ivy-details')?.getAttribute('title')).toBe(tooltip);
    expect(within(matrixRow).queryByText('Team agent')).toBeNull();
    expect(document.getElementById('adk-fleet-matrix-row-oak-details')).toBeNull();

    expect(within(document.getElementById('adk-fleet-matrix-row-nightly')!).getByText('Team agent')).toBeTruthy();
    // Extension rows keep the fleet's own row; its agents are in the table above, so they don't show twice.
    await waitFor(() => expect(document.getElementById('adk-fleet-ext-fleet-fleet-ns')).toBeTruthy());
    expect(document.getElementById('adk-fleet-ext-fleet-fleet-ns-actor-ivy')).toBeNull();
    expect(document.getElementById('adk-fleet-ext-fleet-fleet-ns-actor-nightly')).toBeNull();
  });

  it('shows its metrics in Fleet: the spend total with its share, and Spend and Tokens columns on its own rows', async () => {
    const rows = [...servedRows(ext), servedTeamRow(ext)];
    const getMetrics = vi.fn(async () => servedMetrics(ext));
    serve(ext, { listAgents: async () => ({ schema: 'agents-list/v1', rows }), getMetrics });
    render(
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter>
          <FleetMatrix agents={buildFleet([], [], {}, { samples: false, rows })} evals={{}} onNavigateTarget={() => {}} />
        </MemoryRouter>
      </PlatformQueryProvider>,
    );

    await waitFor(() => expect(document.getElementById('adk-fleet-matrix-card-spend-total')?.textContent).toBe('$1.65'));
    expect(document.getElementById('adk-fleet-matrix-card-spend')?.textContent).toContain('Spend, 7 days');
    expect(document.getElementById('adk-fleet-matrix-card-spend-breakdown')?.textContent).toBe(`${ext.label} $1.65`);
    expect(getMetrics).toHaveBeenCalledWith('7d', undefined, expect.anything());
    const headers = [...document.querySelectorAll('#adk-fleet-matrix-table thead th')].map((th) => th.textContent);
    expect(headers).toContain('Spend, 7 days');
    expect(headers).toContain('Tokens, 7 days');
    expect(headers).not.toContain('Tokens & spend, 7 days');
    await waitFor(() => expect(document.getElementById('adk-fleet-matrix-row-ivy-metric-usd')?.textContent).toBe('$1.25'));
    expect(document.getElementById('adk-fleet-matrix-row-ivy-metric-tokens')?.textContent).toBe('4,200');
    expect(document.getElementById('adk-fleet-matrix-row-nightly-metric-usd')?.textContent).toBe('$0.40');
    // oak is not this person's: the extension sent no numbers for it.
    expect(document.getElementById('adk-fleet-matrix-row-oak-metric-usd')).toBeNull();
    expect(document.body.textContent).not.toMatch(/actor/i);
  });

  it("shows its agent's metrics on the agent's Overview", async () => {
    serve(ext, { getMetrics: vi.fn(async () => servedMetrics(ext)) });
    renderAt(`/agents/ivy`, <AgentOverviewPage />);
    const card = (id: string) => document.getElementById(`adk-agent-overview-ext-metric-${id}`);

    await waitFor(() => expect(card('spend')).toBeTruthy());
    expect(card('spend')!.textContent!.replace('drag_indicator', '')).toBe(`Spend, 7 days$1.25Over the last 7 days, from ${ext.label}`);
    expect(card('tokens')!.textContent).toContain('4,200');
    expect(card('wakes')!.textContent!.replace('drag_indicator', '')).toBe(`Wakes to date3Now, from ${ext.label}`);
    // A metric the agent has no value for gets no card.
    expect(card('runs')).toBeNull();
  });

  it('opens a team agent on an Overview that says the fleet shares it and shows its details', async () => {
    const team = servedTeamRow(ext);
    // A tone outside the four, even one every object inherits, colors nothing.
    const odd = { label: 'Odd', value: 'x', tone: 'toString' } as unknown as NonNullable<typeof team.details>[number];
    const rows = [...servedRows(ext), { ...team, details: [...(team.details ?? []), odd] }];
    const listAgentActions = vi.fn(async (agent: string) => ({ schema: 'agent-actions/v1' as const, agent, notes: [], actions: [] }));
    serve(ext, {
      listAgents: async () => ({ schema: 'agents-list/v1', rows }),
      listAgentActions,
      listAgentPanels: vi.fn(async (agent: string) => ({ schema: 'agent-panels/v1' as const, agent, extension: ext.name, panels: [], panel: null, notes: [] })),
    });
    renderAt(`/agents/nightly`, <AgentOverviewPage />);
    const status = await waitFor(() => {
      const el = document.getElementById('adk-agent-overview-ext-status');
      expect(el).toBeTruthy();
      return el!;
    });
    const value = (label: string) => within(status).getByText(label).nextElementSibling?.textContent;

    expect(value('Kind')).toBe('Team agent, shared by everyone in the fleet');
    expect(value('Schedule')).toBe('0 9 * * 1-5 (UTC)');
    expect(within(status).getByText('Odd').nextElementSibling?.className).toContain('text-ui-on-surface-variant');
    // No actions for anyone and nothing to explain: the card says nothing about them.
    await waitFor(() => expect(listAgentActions).toHaveBeenCalled());
    expect(within(status).queryByText('Actions')).toBeNull();
    expect(document.body.textContent).not.toMatch(/Only its owner/);
  });

  it('leaves an unknown stage and state out of its fleet table row name, with no dash', async () => {
    // The hub's rows are still loading, so no stage; the agent's own row says nothing of its state.
    const rows = servedRows(ext).map((r) => (r.agent === 'oak' ? { ...r, state: '' } : r));
    serve(ext, { listAgents: () => new Promise(() => undefined) });
    render(
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter>
          <FleetMatrix agents={buildFleet([], [], {}, { samples: false, rows })} evals={{}} onNavigateTarget={() => {}} />
        </MemoryRouter>
      </PlatformQueryProvider>,
    );
    const row = (agent: string) => document.getElementById(`adk-fleet-matrix-row-${agent}`);
    await waitFor(() => expect(row('ivy')).toBeTruthy());

    expect(row('ivy')!.getAttribute('aria-label')).toBe(`ivy, ${ext.label} agent, awake`);
    expect(row('oak')!.getAttribute('aria-label')).toBe(`oak, ${ext.label} agent`);
  });

  it('groups its fleet and agents, names the fleet by its label, and gives it a fleet map column', async () => {
    const rows = servedRows(ext);
    const [fleet] = groupExtensionFleets(rows);
    expect([fleet.fleetRow?.agent, fleet.label, fleet.actors.map((r) => r.agent)]).toEqual(['fleet-ns', ext.label, ['ivy', 'oak']]);

    const column = fleetMapColumns(rows, 'deployment').find((c) => c.key === ext.target);
    expect([column?.label, column?.squares.map((s) => s.agent).sort()]).toEqual([ext.label, ['ivy', 'oak']]);

    serve(ext);
    renderAt('/', <FleetExtensionRows rows={rows} tier="all" health="all" />);
    const fleetRow = await waitFor(() => {
      const el = document.getElementById('adk-fleet-ext-fleet-fleet-ns');
      expect(el).toBeTruthy();
      return el!;
    });
    expect(fleetRow.textContent).toContain(`${ext.label} fleet`);
    expect(fleetRow.textContent).toContain('2 agents (1 awake)');
    expect(document.body.textContent).not.toMatch(/actor/i);
  });

  it("draws its agent's pages in ACC from the blocks it sends, in the extension's entry, a sub-tab per page", async () => {
    const client = serve(ext);
    render(
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[`/agents/ivy${ROUTES.DEV_TOOLS_ADK_EXT}/${ext.name}/budget`]}>
          <Routes>
            <Route path="/agents/:app/ext/:extension/:page" element={<AgentPanelPage />} />
          </Routes>
        </MemoryRouter>
      </PlatformQueryProvider>,
    );

    expect(await screen.findByRole('heading', { name: ext.label, level: 1 })).toBeTruthy();
    await waitFor(() => expect(document.getElementById('adk-extension-entry-tag')?.textContent).toBe('Extension'));
    await waitFor(() => expect(client.getAgentPanel).toHaveBeenCalledWith('ivy', 'budget', { target: ext.target, fleet: FLEET_WHERE }, expect.anything()));
    await waitFor(() => expect(screen.getAllByRole('tab').map((t) => [t.textContent, t.getAttribute('aria-selected')])).toEqual([['Budget', 'true'], ['Activity', 'false']]));
    expect(screen.getByLabelText('Model spend: $4.20 of $5.00')).toBeTruthy();
    expect(screen.getByText('gemini-2.5-pro')).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/actor/i);
  });

  it("shows an agent's own primary action as a button in its header too, and leaves the rest in the menu", async () => {
    const listAgentActions = vi.fn(async (agent: string) => {
      const doc = servedActions(ext, agent);
      return { ...doc, actions: doc.actions.map((a) => (a.id === 'suspend' ? { ...a, primary: true as const } : a)) };
    });
    serve(ext, { listAgentActions });
    renderAt(`/agents/ivy`, <AgentOverviewPage />);

    await waitFor(() => expect(document.getElementById('adk-agent-overview-primary')?.textContent).toBe('Suspend'));
    await waitFor(() => expect(document.getElementById('adk-agent-overview-ext-status')).toBeTruthy());
    expect(within(document.getElementById('adk-agent-overview-ext-status')!).queryByText('Actions')).toBeNull();
    fireEvent.click(document.getElementById('adk-agent-overview-more')!);
    const rows = [...document.querySelectorAll('#adk-agent-overview-more-menu [data-acc-menu-item]')].map((r) => r.textContent);
    expect(rows).toEqual(['Actions', 'open_in_newOpen', 'boltLeave a note']);
  });

  it('lists its traces in ACC with its label as the source', async () => {
    serve(ext);
    renderAt(`/agents/ivy${ROUTES.DEV_TOOLS_ADK_TRACES}`, <TracesView />);
    await screen.findByText('ivy-run-1');
    expect(document.getElementById('adk-traces-source')?.textContent).toContain(`Source: ${ext.label} trajectories`);
  });
});
