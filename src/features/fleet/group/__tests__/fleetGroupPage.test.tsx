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

// ACC's Fleet page filtered to one fleet, with a tab strip: Agents (the filtered Fleet list, the default) and Eval runs
// when the fleet has some. With Agents alone the page draws no strip, only the Agents body. The fleet's own pages are its extension's entries, not tabs here, and its header holds only
// the actions that name no entry. Core renders the test-only Fake Fleet and Substrate as the hub serves each and
// expects the same page but for the names.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { HubError } from '../../../../hub/HubClient.ts';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { clearAgentsListCache, type AgentRow, type HubClient } from '../../../../hub/index.ts';
import { createFakeHubClient } from '../../../../hub/testing/createFakeHubClient.ts';
import { ACC_FLEET_GROUP_NOT_FOUND_TITLE, ADK_FLEET_VIEW_LOADING } from '../../../../copy.ts';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import { UiStateProvider } from '../../../../contexts/UiStateContext.tsx';
import { HomeView } from '../../../home/HomeView.tsx';
import { resetAccModeForTests } from '../../../../platform/shared/mode.ts';
import { mockViewport, restoreViewport } from '../../../../ui/shared/testing/viewport.ts';
import { fleetGroupFromPath, fleetGroupPath } from '../../../../platform/fleet/fleetGroupModel.ts';
import {
  FAKE_FLEET,
  FLEET_WHERE,
  SUBSTRATE_AS_SERVED,
  servedActions,
  servedRows,
  servedTabs,
  type ServedExtension,
} from '../../../../platform/core/__tests__/fixtures/fakeFleetExtension.ts';

import { PlatformQueryProvider } from '../../../../platform/query/index.ts';

let testHubClient: HubClient | undefined;
const OTHER_WHERE = 'acme-prod/europe-west1-b/fleet-cluster/elm';

/** A second fleet of the same extension, and a native agent: neither belongs on the filtered page. */
const otherRows = (ext: ServedExtension): AgentRow[] => [
  ...servedRows(ext).map((r) => ({ ...r, where: OTHER_WHERE, fleet: OTHER_WHERE, agent: r.kind === ext.kinds.group ? 'elm' : `elm-${r.agent}` })),
  { agent: 'billing_assistant', target: 'local', where: 'agents/billing_assistant', state: 'linked', you_can: ['build'], stage: 'Dev' },
];

function serve(ext: ServedExtension, over: Partial<HubClient> = {}) {
  const client = createFakeHubClient({
    transport: 'http',
    listAgents: async () => ({ schema: 'agents-list/v1', rows: [...servedRows(ext), ...otherRows(ext)] }),
    listAgentTabs: vi.fn(async (agent: string) => servedTabs(ext, agent)),
    listAgentActions: vi.fn(async (agent: string) => servedActions(ext, agent)),
    listAgentPanels: vi.fn(async () => {
      throw new Error("the fleet's page never reads panels");
    }),
    listEvalRuns: vi.fn(async (agent: string) => ({ schema: 'eval-runs-list/v1' as const, agent, runs: [], notes: [] })),
    summarizeEvalRuns: vi.fn(async () => ({ schema: 'eval-runs-summary/v1' as const, agents: [], errors: [] })),
    ...over,
  });
  testHubClient = client;
  return client;
}

const Where: React.FC = () => {
  const location = useLocation();
  return <output data-testid="where">{location.pathname + location.search}</output>;
};
const where = () => new URL(`http://x${(screen.getByTestId('where').textContent ?? '')}`);
// Home without a fleet is the generative Home, which these tests don't need.
const FleetPage: React.FC = () => {
  const location = useLocation();
  return fleetGroupFromPath(location.pathname) ? <HomeView /> : null;
};

const pageUrl = (ext: ServedExtension, page?: string) => fleetGroupPath({ fleet: FLEET_WHERE, target: ext.target }, page);


function renderAt(entry: string) {
  const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const tree = (key: number) => (
    <PlatformQueryProvider client={testHubClient} queryClient={queries}>
      <ThemeProvider>
        <UiStateProvider>
          <MemoryRouter initialEntries={[entry]}>
            <FleetPage key={key} />
            <Where />
          </MemoryRouter>
        </UiStateProvider>
      </ThemeProvider>
    </PlatformQueryProvider>
  );
  const view = render(tree(0));
  return { queries, remount: () => view.rerender(tree(1)) };
}

const tabs = () => screen.getAllByRole('tab');
const tabNames = () => tabs().map((t) => t.textContent);
const menuRows = () => [...document.querySelectorAll('#adk-fleet-group-more-menu [data-acc-menu-item]')].map((r) => r.textContent);
const selectedTab = () => tabs().find((t) => t.getAttribute('aria-selected') === 'true')?.textContent;
const matrixRow = (agent: string) => document.getElementById(`adk-fleet-matrix-row-${agent}`);

beforeEach(() => {
  localStorage.clear();
});
afterEach(() => {
  cleanup();
  restoreViewport();
  testHubClient = undefined;
  resetAccModeForTests();
  vi.unstubAllGlobals();
});

describe.each([FAKE_FLEET, SUBSTRATE_AS_SERVED])('a fleet core has no code for, on the Fleet page: $label', (ext) => {
  /** The fleet's actions plus one that names no entry, which the fleet's own header keeps. */
  const withReset = (agent: string, { admin = false } = {}) => {
    const doc = servedActions(ext, agent, { admin });
    const reset = { extension: ext.name, id: 'reset', title: 'Reset', destructive: true, confirm: 'Reset every agent in fleet-ns?', result: 'state' as const, params: [] };
    return { ...doc, actions: [...doc.actions, reset] };
  };

  it("keeps in its header only the actions that name no entry: Add an agent and Pause fleet are its entries", async () => {
    serve(ext, { listAgentActions: vi.fn(async (agent: string) => withReset(agent, { admin: true })) });
    renderAt(pageUrl(ext));

    expect(await screen.findByRole('heading', { level: 1, name: 'fleet-ns' })).toBeTruthy();
    await waitFor(() => expect(document.getElementById('adk-fleet-group-tag')?.textContent).toBe(ext.label));
    await waitFor(() => expect(document.getElementById('adk-fleet-group-more')).toBeTruthy());
    fireEvent.click(document.getElementById('adk-fleet-group-more')!);
    await waitFor(() => expect(menuRows()).toContain('stop_circleReset'));
    expect(menuRows().filter((r) => /Pause fleet|Add an agent/.test(r ?? ''))).toEqual([]);
    expect(document.getElementById('adk-fleet-group-primary')).toBeNull();
  });

  it("lists only the fleet's agents on Agents, the tab it opens on, and reads no panels", async () => {
    serve(ext);
    renderAt(pageUrl(ext));

    await waitFor(() => expect(matrixRow('ivy')).toBeTruthy());
    // Agents is the only tab here, so no strip: the page shows its body alone.
    expect(screen.queryByRole('tablist')).toBeNull();
    expect(matrixRow('oak')).toBeTruthy();
    expect(matrixRow('elm-ivy')).toBeNull();
    expect(matrixRow('billing_assistant')).toBeNull();
    // One fleet's page draws no map across fleets.
    expect(document.querySelector('[id^="adk-fleet-map"]')).toBeNull();
    // The fleet's own row heads its agents in the extension table; the other fleet is not there.
    await waitFor(() => expect(document.getElementById('adk-fleet-ext-fleet-fleet-ns')).toBeTruthy());
    expect(document.getElementById('adk-fleet-ext-fleet-elm')).toBeNull();
    expect(document.body.textContent).not.toMatch(/actor/i);
  });

  it('opens the right fleet when two share a name, by the fleet key the URL carries', async () => {
    const other = 'acme-prod/europe-west1-b/fleet-cluster/fleet-ns';
    const twin = servedRows(ext).map((r) => ({ ...r, where: other, fleet: other, ...(r.kind === ext.kinds.group ? { state: '5 agents (2 awake)' } : { agent: `${r.agent}-eu` }) }));
    const client = serve(ext, { listAgents: async () => ({ schema: 'agents-list/v1', rows: [...servedRows(ext), ...twin] }) });
    renderAt(fleetGroupPath({ fleet: other, target: ext.target }));

    await waitFor(() => expect(matrixRow('ivy-eu')).toBeTruthy());
    expect(matrixRow('ivy')).toBeNull();
    await waitFor(() => expect(client.listAgentActions).toHaveBeenCalledWith('fleet-ns', { target: ext.target, fleet: other }, expect.anything()));
    expect(client.listAgentActions).not.toHaveBeenCalledWith('fleet-ns', { target: ext.target, fleet: FLEET_WHERE }, expect.anything());
  });

  it("leaves out an agent of the fleet's name that ACC itself serves (a catalog record)", async () => {
    const record: AgentRow = { agent: 'ivy', target: 'cloud_run', where: 'projects/acme/locations/us-central1/services/ivy', state: 'deployed', you_can: ['view'], stage: 'Prod' };
    serve(ext, { listAgents: async () => ({ schema: 'agents-list/v1', rows: [...servedRows(ext), record] }) });
    renderAt(pageUrl(ext));

    await waitFor(() => expect(matrixRow('oak')).toBeTruthy());
    expect(matrixRow('ivy')).toBeNull();
  });

  it("shows the eval facts of the fleet's agents, read for them only", async () => {
    const summarizeEvalRuns = vi.fn(async () =>
      ({
        schema: 'eval-runs-summary/v1' as const,
        agents: [{ schema: 'eval-runs-list/v1' as const, agent: 'ivy', runs: [{ run_id: 'r1', engine: 'agents-cli', counts: { passed: 9, total: 10 }, finished_at: '2026-11-05T10:00:00Z' }], notes: [] }],
        errors: [],
      }) as never,
    );
    serve(ext, { summarizeEvalRuns });
    renderAt(pageUrl(ext));

    await waitFor(() => expect(matrixRow('ivy')?.textContent).toContain('90%'));
    expect(summarizeEvalRuns).toHaveBeenCalledWith(['ivy', 'oak'], expect.anything());
  });

  it('adds Eval runs after Agents when the fleet has eval runs, and opens the eval runs page for the fleet there', async () => {
    const listEvalRuns = vi.fn(async (agent: string) =>
      ({
        schema: 'eval-runs-list/v1' as const,
        agent,
        runs: agent === 'fleet-ns' ? [{ run_id: 'run_1', engine: 'harbor', state: 'COMPLETED' }] : [],
        notes: [],
      }) as never,
    );
    serve(ext, { listEvalRuns });
    renderAt(pageUrl(ext));

    await waitFor(() => expect(tabNames()).toEqual(['Agents', 'Evaluations']));
    expect(listEvalRuns).toHaveBeenCalledWith('fleet-ns', undefined, expect.anything());
    fireEvent.click(screen.getByRole('tab', { name: 'Evaluations' }));
    expect(where().pathname).toBe(pageUrl(ext, 'eval-runs'));
    await waitFor(() => expect(document.getElementById('adk-eval-runs')).toBeTruthy());
    expect(selectedTab()).toBe('Evaluations');
    // The page is the fleet's: nothing in the URL names an agent.
    expect(where().pathname).not.toContain('/agents/');
  });

  it('has no Eval runs tab when the fleet has none', async () => {
    const client = serve(ext);
    renderAt(pageUrl(ext, 'eval-runs'));

    await waitFor(() => expect(client.listEvalRuns).toHaveBeenCalledWith('fleet-ns', undefined, expect.anything()));
    // Agents alone: no strip and no tab panel, and the Agents body shows.
    await waitFor(() => expect(matrixRow('ivy')).toBeTruthy());
    expect(screen.queryByRole('tablist')).toBeNull();
    expect(screen.queryByRole('tabpanel')).toBeNull();
    expect(document.getElementById('adk-eval-runs')).toBeNull();
  });

  it("says so when the fleet's actions can't be read, with Try again", async () => {
    let fail = true;
    const listAgentActions = vi.fn(async (agent: string) => {
      if (fail) throw new HubError('actions hook failed', 502, 'hook_failed');
      return withReset(agent);
    });
    serve(ext, { listAgentActions });
    renderAt(pageUrl(ext));

    const error = await waitFor(() => {
      const el = document.getElementById('adk-fleet-group-actions-error');
      expect(el).toBeTruthy();
      return el!;
    });
    fail = false;
    fireEvent.click(within(error).getByRole('button'));
    await waitFor(() => expect(document.getElementById('adk-fleet-group-actions-error')).toBeNull());
    fireEvent.click(document.getElementById('adk-fleet-group-more')!);
    await waitFor(() => expect(menuRows()).toContain('stop_circleReset'));
  });

  it('says so when the hub lists no such fleet', async () => {
    const client = serve(ext);
    renderAt(fleetGroupPath({ fleet: 'gone', target: ext.target }));

    expect(await screen.findByText(/No fleet gone/)).toBeTruthy();
    expect(client.listAgentActions).not.toHaveBeenCalledWith('gone', expect.anything(), expect.anything());
  });

  it('shows loading and never shows not-found while the fleet list or eval-runs tab read is pending', async () => {
    clearAgentsListCache();
    serve(ext, { listAgents: () => new Promise(() => {}) });
    renderAt(pageUrl(ext));
    await waitFor(() => expect(document.getElementById('adk-fleet-group-loading')).toBeTruthy());
    expect(screen.getByRole('status', { name: ADK_FLEET_VIEW_LOADING })).toBeTruthy();
    expect(document.getElementById('adk-fleet-group-not-found')).toBeNull();
    expect(screen.queryByText(ACC_FLEET_GROUP_NOT_FOUND_TITLE)).toBeNull();

    cleanup();
    clearAgentsListCache();
    serve(ext, { listEvalRuns: () => new Promise(() => {}) });
    renderAt(pageUrl(ext, 'eval-runs'));
    await waitFor(() => expect(document.getElementById('adk-fleet-group-loading-runs')).toBeTruthy());
    expect(document.getElementById('adk-fleet-group-not-found')).toBeNull();
  });

  it('on a phone, keeps every tab in one row that scrolls sideways', async () => {
    mockViewport(390);
    // Two tabs, so the strip shows (one tab draws none).
    const listEvalRuns = vi.fn(async (agent: string) =>
      ({
        schema: 'eval-runs-list/v1' as const,
        agent,
        runs: agent === 'fleet-ns' ? [{ run_id: 'run_1', engine: 'harbor', state: 'COMPLETED' }] : [],
        notes: [],
      }) as never,
    );
    serve(ext, { listEvalRuns });
    renderAt(pageUrl(ext));

    const list = await screen.findByRole('tablist');
    await waitFor(() => expect(within(list).getAllByRole('tab')).toHaveLength(2));
    expect(list.closest('.overflow-x-auto')).toBeTruthy();
    expect(list.className).not.toMatch(/flex-wrap/);
  });
});

describe('fleetGroupPath', () => {
  it('round-trips a fleet key holding slashes and spaces, and a page', () => {
    const group = { fleet: 'acme prod/us central/fleet-cluster/fleet ns', target: 'sub strate' };
    const path = fleetGroupPath(group, 'eval-runs');
    expect(path).toBe('/groups/sub%20strate/acme%20prod%2Fus%20central%2Ffleet-cluster%2Ffleet%20ns/eval-runs');
    expect(fleetGroupFromPath(path)).toEqual({ group, page: 'eval-runs' });
    expect(fleetGroupFromPath(fleetGroupPath(group))).toEqual({ group, page: null });
  });

  it('names no group for another path, and reads a malformed key as written', () => {
    expect(fleetGroupFromPath('/fleet')).toBeNull();
    expect(fleetGroupFromPath('/groups/only-target')).toBeNull();
    expect(fleetGroupFromPath('/groups/t/%E0%A4%A')?.group.fleet).toBe('%E0%A4%A');
  });
});
