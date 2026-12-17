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

// Every agents table shows all agents by default (no Show unregistered
// toggle): once the list is in, one `?unlisted=1` read adds the unregistered agents with no press. Filtering
// unregistered rows in or out uses the Status column header filter. Registrable unregistered rows and FleetMap shadow
// tiles offer a Register CTA copying `hubAddCommandOrNull`, and section header counts are the bare number of listed
// rows/tiles (including unregistered).
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { useHubAgents } from '../../../platform/fleet/useHubAgents.ts';
import { clearAgentsListCache } from '../../../hub/agentsList.ts';
import { createFakeHubClient } from '../../../hub/testing/index.ts';
import type { AgentRow, AgentsList, ListAgentsOptions } from '../../../hub/index.ts';
import { groupRowsByAgent } from '../../../platform/fleet/allAgentsModel.ts';
import { hubAddCommandOrNull } from '../../../platform/fleet/hubAddModel.ts';
import { ACC_HV2_STATUS_UNLISTED } from '../../../copy.ts';
import { resetAllStoredStates } from '../../../platform/storage/index.ts';
import { setAccMode } from '../../../platform/shared/mode.ts';
import { resetHomeGroupStores } from '../../../platform/fleet/homeGroupStores.ts';
import { resetAttentionDone } from '../../../platform/fleet/attentionDone.ts';
import { ROUTES } from '../../../routes.ts';
import { AllAgentsTable } from '../tables/AllAgentsTable.tsx';
import { FleetMap } from '../map/FleetMap.tsx';
import { fleetMapGroupCount, fleetMapGroupSummary } from '../home/groups/FleetMapGroup.tsx';
import type { ManagerHomeData } from '../home/managerHomeContext.tsx';
import { UnifiedHome } from '../../home/UnifiedHome.tsx';

import { PlatformQueryProvider, type HubClient } from '../../../platform/query/index.ts';

let testHubClient: HubClient | undefined;
const row = (agent: string, extra: Partial<AgentRow> = {}): AgentRow =>
  ({ agent, target: 'cloud_run', env: 'prod', where: 'acme / us-central1', state: 'serving', state_kind: 'serving', you_can: ['view'], stage: 'Prod', ...extra }) as AgentRow;
const STRAY_1 = row('stray-cr', {
  env: undefined,
  state: 'unlisted',
  state_kind: 'unlisted',
  where: 'acme / us-central1',
  url: 'projects/acme/locations/us-central1/services/stray-cr',
});
const STRAY_2 = row('stray-ae', {
  env: undefined,
  target: 'agent_runtime',
  state: 'unlisted',
  state_kind: 'unlisted',
  where: 'acme / us-central1',
  url: 'projects/acme/locations/us-central1/reasoningEngines/42',
});
const LISTED: AgentsList = { schema: 'agents-list/v1', rows: [row('billing')] };
const UNLISTED: AgentsList = { schema: 'agents-list/v1', rows: [row('billing'), STRAY_1] };
const MIXED_ROWS: AgentRow[] = [row('billing'), row('support'), STRAY_1, STRAY_2];

const Probe: React.FC = () => {
  const hub = useHubAgents();
  return (
    <>
      <p data-testid="rows">{(hub.data?.rows ?? []).map((r) => r.agent).join(',')}</p>
      <p data-testid="pending">{String(hub.unlistedPending)}</p>
    </>
  );
};

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  resetAllStoredStates();
  clearAgentsListCache();
  resetHomeGroupStores();
  resetAttentionDone();
  setAccMode('builder');
});

afterEach(() => {
  cleanup();
  testHubClient = undefined;
});

describe('unregistered agents', () => {
  it('reads ?unlisted=1 once after the list, with no press, and adds the rows the list does not hold', async () => {
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    const isUnlistedRead = (o: ListAgentsOptions | AbortSignal | undefined) => !!o && !(o instanceof AbortSignal) && !!o.unlisted;
    const listAgents = vi.fn(async (options?: ListAgentsOptions | AbortSignal) => {
      if (!isUnlistedRead(options)) return LISTED;
      await held;
      return UNLISTED;
    });
    const client = createFakeHubClient({ transport: 'http', listAgents });
    testHubClient = client;
    render(
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient()}>
        <Probe />
      </PlatformQueryProvider>,
    );

    // The list paints first; the slower read of the unregistered agents is out and says so.
    await waitFor(() => expect(screen.getByTestId('rows').textContent).toBe('billing'));
    expect(isUnlistedRead(listAgents.mock.calls[0]?.[0])).toBe(false);
    await waitFor(() => expect(screen.getByTestId('pending').textContent).toBe('true'));

    release();
    await waitFor(() => expect(screen.getByTestId('rows').textContent).toBe('billing,stray-cr'));
    expect(screen.getByTestId('pending').textContent).toBe('false');
    expect(listAgents.mock.calls.filter(([o]) => isUnlistedRead(o)).length).toBe(1);
  });

  it('shows all agents by default in AllAgentsTable with no toggle, filters unregistered via the Status column filter, and copies the real CLI command on Register', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    const onOpen = vi.fn();
    const byAgent = groupRowsByAgent(MIXED_ROWS);
    render(
      <ThemeProvider>
        <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <MemoryRouter initialEntries={['/home']}>
            <AllAgentsTable id="acc-unreg-test" byAgent={byAgent} onOpen={onOpen} />
          </MemoryRouter>
        </PlatformQueryProvider>
      </ThemeProvider>,
    );

    const visibleAgents = () =>
      [...document.querySelectorAll('#acc-unreg-test-table tbody tr')].map((r) => r.getAttribute('data-agent'));

    // All rows (registered + unregistered) show by default, with no Show unregistered toggle.
    expect(document.querySelectorAll('[data-unregistered-toggle]')).toHaveLength(0);
    expect(screen.queryByRole('button', { name: /show unregistered/i })).toBeNull();
    expect(visibleAgents()).toEqual(['billing', 'support', 'stray-ae', 'stray-cr']);
    expect(document.getElementById('acc-unreg-test-table')?.getAttribute('data-agent-count')).toBe('4');

    // Unregistered rows show Unregistered in the Status column and offer a Register action copying the CLI command.
    const strayStatus = document.querySelector('#acc-unreg-test-table tr[data-agent="stray-cr"] [data-col="status"] [data-health-words]');
    expect(strayStatus?.textContent).toBe(ACC_HV2_STATUS_UNLISTED);
    const regBtn = document.querySelector<HTMLButtonElement>('[data-register-row-action="stray-cr"]')!;
    expect(regBtn).toBeTruthy();
    expect(regBtn.id).toBe('acc-unreg-test-register-row-stray-cr');
    fireEvent.click(regBtn);
    expect(writeText).toHaveBeenCalledWith(hubAddCommandOrNull(STRAY_1));
    expect(onOpen).not.toHaveBeenCalled();

    // Filtering unregistered rows in or out uses the Status column header filter.
    const funnel = document.getElementById('acc-unreg-test-table-filter-status')!;
    fireEvent.click(funnel);
    const unregOption = screen.getByRole('menuitemcheckbox', { name: new RegExp(`^${ACC_HV2_STATUS_UNLISTED}`) });
    expect(unregOption).toBeTruthy();
    fireEvent.click(unregOption);
    expect(visibleAgents()).toEqual(['stray-ae', 'stray-cr']);
    expect(document.getElementById('acc-unreg-test-table')?.getAttribute('data-agent-count')).toBe('2');

    // Switching Status filter to Healthy hides unregistered rows.
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: /^Healthy/ }));
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: new RegExp(`^${ACC_HV2_STATUS_UNLISTED}`) }));
    expect(visibleAgents()).toEqual(['billing', 'support']);
    expect(document.getElementById('acc-unreg-test-table')?.getAttribute('data-agent-count')).toBe('2');

    // Unchecking Healthy restores all rows.
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: /^Healthy/ }));
    expect(visibleAgents()).toEqual(['billing', 'support', 'stray-ae', 'stray-cr']);
    expect(document.getElementById('acc-unreg-test-table')?.getAttribute('data-agent-count')).toBe('4');
  });

  it('keeps Builder Home header count equal to all listed rows by default (including unregistered) with no toggle', async () => {
    const client = createFakeHubClient({
      transport: 'http',
      listAgents: async () => ({ schema: 'agents-list/v1', rows: MIXED_ROWS }),
    });
    testHubClient = client;
    render(
      <ThemeProvider>
        <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <MemoryRouter initialEntries={[`${ROUTES.DEV_TOOLS_ADK_HOME}?view=agents`]}>
            <Routes>
              <Route path={ROUTES.DEV_TOOLS_ADK_HOME} element={<UnifiedHome />} />
            </Routes>
          </MemoryRouter>
        </PlatformQueryProvider>
      </ThemeProvider>,
    );

    await waitFor(() => expect(document.getElementById('acc-home-all-table')).toBeTruthy());
    const countText = () => document.querySelector('#acc-home-group-agents-count [aria-hidden="true"]')?.textContent;
    const rowCount = () => document.querySelectorAll('#acc-home-all-table tbody tr').length;

    expect(document.querySelectorAll('[data-unregistered-toggle]')).toHaveLength(0);
    expect(rowCount()).toBe(4);
    expect(countText()).toBe('4');
  });

  it('shows gray shadow tiles by default on FleetMap with no toggle and offers Register CTA in hover card', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    render(
      <ThemeProvider>
        <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <MemoryRouter initialEntries={['/fleet']}>
            <FleetMap rows={MIXED_ROWS} />
          </MemoryRouter>
        </PlatformQueryProvider>
      </ThemeProvider>,
    );

    const listedTiles = () => document.querySelectorAll('#acc-home-fleet-body [data-fleet-item]');
    const shadowTiles = () => document.querySelectorAll('#acc-home-fleet-body [data-shadow-item]');

    expect(document.querySelectorAll('[data-unregistered-toggle]')).toHaveLength(0);
    expect(listedTiles()).toHaveLength(2);
    expect(shadowTiles()).toHaveLength(2);

    // Clicking a shadow tile opens its hover card with a Register CTA that copies the CLI command.
    fireEvent.click(shadowTiles()[0]!);
    const card = await waitFor(() => {
      const el = document.querySelector<HTMLElement>('[data-fleet-hovercard]');
      expect(el).toBeTruthy();
      return el!;
    });
    const cta = card.querySelector<HTMLButtonElement>('[data-fleet-cta="register"]')!;
    expect(cta).toBeTruthy();
    fireEvent.click(cta);
    expect(writeText).toHaveBeenCalledWith(hubAddCommandOrNull(STRAY_2));
  });

  it('keeps FleetMapGroup count equal to all shown tiles while folded attention summary still ignores unregistered entries', () => {
    const data = { scope: { scopedRows: MIXED_ROWS }, evals: {} } as unknown as ManagerHomeData;
    const listedOnlyData = { scope: { scopedRows: [row('billing'), row('support')] }, evals: {} } as unknown as ManagerHomeData;
    expect(fleetMapGroupCount(data)).toBe(4);
    expect(fleetMapGroupCount(listedOnlyData)).toBe(2);
    expect(fleetMapGroupSummary(data)).toBe(fleetMapGroupSummary(listedOnlyData));
  });

  it('hubAddCommandOrNull accepts full Cloud Run/Agent Runtime resources and https URLs, slugifies display names, shell-quotes args, and rejects unregistrable rows', () => {
    expect(hubAddCommandOrNull(STRAY_1)).toBe(
      'agents-cli hub add projects/acme/locations/us-central1/services/stray-cr --agent stray-cr --catalog-project acme',
    );
    expect(hubAddCommandOrNull(STRAY_2)).toBe(
      'agents-cli hub add projects/acme/locations/us-central1/reasoningEngines/42 --agent stray-ae --catalog-project acme',
    );
    expect(
      hubAddCommandOrNull(
        row("weird'agent name", {
          state: 'unlisted',
          env: 'my env',
          where: 'acme / us-central1',
          url: 'https://bot.example.com/run?a=1&b=2',
        }),
      ),
    ).toBe(
      "agents-cli hub add 'https://bot.example.com/run?a=1&b=2' --agent weird-agent-name --environment my-env --catalog-project acme",
    );
    // Missing url, Agent Registry path, plain http:// URL, missing project, or empty/unsalvageable agent cannot be registered by hub add.
    expect(hubAddCommandOrNull(row('no-url', { state: 'unlisted', url: undefined }))).toBeNull();
    expect(
      hubAddCommandOrNull(
        row('Deep Research', {
          state: 'unlisted',
          url: 'projects/acme/locations/global/agents/agentregistry-00000000-0000-0000-5c90-6b8127f3751b',
        }),
      ),
    ).toBeNull();
    expect(
      hubAddCommandOrNull(
        row('plain-http', {
          state: 'unlisted',
          url: 'http://bot.example.com/a2a',
        }),
      ),
    ).toBeNull();
    expect(
      hubAddCommandOrNull(
        row('num-proj', {
          state: 'unlisted',
          where: 'projects/123456/locations/us-central1/reasoningEngines/9',
          url: 'projects/123456/locations/us-central1/reasoningEngines/9',
        }),
      ),
    ).toBeNull();
    expect(hubAddCommandOrNull(row('   ', { state: 'unlisted', url: STRAY_1.url }))).toBeNull();
  });

  it('omits Register CTA in AllAgentsTable and FleetMap for unregistrable rows while still rendering them by default', async () => {
    const noUrl = row('no-url-svc', { state: 'unlisted', state_kind: 'unlisted', where: 'acme / us-central1', url: undefined });
    const registryPath = row('registry-svc', {
      state: 'unlisted',
      state_kind: 'unlisted',
      where: 'acme / us-central1',
      url: 'projects/acme/locations/us-central1/agents/registry-svc',
    });
    const unregistrableOnly = [noUrl, registryPath];
    render(
      <ThemeProvider>
        <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <MemoryRouter initialEntries={['/home']}>
            <AllAgentsTable id="acc-unreg-neg" byAgent={groupRowsByAgent(unregistrableOnly)} onOpen={vi.fn()} />
            <FleetMap rows={unregistrableOnly} />
          </MemoryRouter>
        </PlatformQueryProvider>
      </ThemeProvider>,
    );

    // Both rows and tiles show by default with no toggle, and neither renders a Register CTA.
    expect(document.querySelectorAll('[data-unregistered-toggle]')).toHaveLength(0);
    expect(document.querySelectorAll('#acc-unreg-neg-table tbody tr')).toHaveLength(2);
    expect(document.querySelectorAll('[data-register-row-action]')).toHaveLength(0);

    const shadowTiles = document.querySelectorAll('#acc-home-fleet-body [data-shadow-item]');
    expect(shadowTiles).toHaveLength(2);
    fireEvent.click(shadowTiles[0]!);
    const card = await waitFor(() => {
      const el = document.querySelector<HTMLElement>('[data-fleet-hovercard]');
      expect(el).toBeTruthy();
      return el!;
    });
    expect(card.querySelector('[data-fleet-cta="register"]')).toBeNull();
  });

  it('renders a calm discovered-agents banner outside SectionCard, supports dismissal when tracked agents exist, and displays display_name while routing on agent slug', async () => {
    const onOpen = vi.fn();
    const messyRow: AgentRow = {
      agent: 'northstar-intake-agent',
      display_name: 'Northstar Intake Agent',
      target: 'agent_runtime',
      where: 'northstar-prod / us-central1',
      project: 'northstar-prod',
      url: 'projects/northstar-prod/locations/us-central1/reasoningEngines/9876',
      state: 'unlisted',
      state_kind: 'unlisted',
      stage: 'Dev',
      you_can: ['view', 'chat'],
    };

    const { unmount } = render(
      <ThemeProvider>
        <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <MemoryRouter initialEntries={['/home']}>
            <AllAgentsTable id="acc-disc-banner" byAgent={groupRowsByAgent([row('billing'), messyRow])} onOpen={onOpen} />
          </MemoryRouter>
        </PlatformQueryProvider>
      </ThemeProvider>,
    );

    const banner = document.getElementById('acc-disc-banner-discovered-banner')!;
    expect(banner).toBeTruthy();
    expect(banner.closest('[data-fleet-agents]')).toBeNull();
    expect(banner.textContent).toContain('1 deployment discovered in northstar-prod');

    const messyCell = document.querySelector('#acc-disc-banner-table tr[data-agent="northstar-intake-agent"] [data-col="agent"]');
    expect(messyCell?.textContent).toContain('Northstar Intake Agent');
    fireEvent.click(document.querySelector('#acc-disc-banner-table tr[data-agent="northstar-intake-agent"]')!);
    expect(onOpen).toHaveBeenCalledWith('northstar-intake-agent');

    fireEvent.click(document.getElementById('acc-disc-banner-discovered-add')!);
    await waitFor(() => expect(document.getElementById('acc-fleet-register-dialog')).toBeTruthy());
    expect(document.getElementById('acc-fleet-register-hub-add')?.textContent).toContain('--catalog-project northstar-prod');

    // Search matches display_name as well as canonical slug.
    fireEvent.click(document.getElementById('acc-fleet-register-done')!);
    fireEvent.click(document.getElementById('acc-disc-banner-search-toggle')!);
    fireEvent.change(document.getElementById('acc-disc-banner-search')!, { target: { value: 'Northstar Intake' } });
    expect(document.querySelectorAll('#acc-disc-banner-table tbody tr')).toHaveLength(1);

    // Dismiss button hides the banner when tracked agents exist and persists across remount in the session.
    fireEvent.click(document.getElementById('acc-disc-banner-discovered-dismiss')!);
    expect(document.getElementById('acc-disc-banner-discovered-banner')).toBeNull();
    unmount();

    const remount = render(
      <ThemeProvider>
        <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <MemoryRouter initialEntries={['/home']}>
            <AllAgentsTable id="acc-disc-banner" byAgent={groupRowsByAgent([row('billing'), messyRow])} onOpen={onOpen} />
          </MemoryRouter>
        </PlatformQueryProvider>
      </ThemeProvider>,
    );
    expect(document.getElementById('acc-disc-banner-discovered-banner')).toBeNull();
    remount.unmount();

    // Numeric project numbers or full resource paths in where do not leak into discoveredProjects.
    const numericProjectRow: AgentRow = {
      agent: 'numeric-bot',
      target: 'agent_runtime',
      where: 'projects/123456/locations/us-central1/reasoningEngines/999',
      url: 'projects/123456/locations/us-central1/reasoningEngines/999',
      state: 'unlisted',
      state_kind: 'unlisted',
      stage: 'Dev',
      you_can: ['view', 'chat'],
    };
    const numericView = render(
      <ThemeProvider>
        <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <MemoryRouter initialEntries={['/home']}>
            <AllAgentsTable id="acc-disc-num" byAgent={groupRowsByAgent([numericProjectRow])} onOpen={onOpen} />
          </MemoryRouter>
        </PlatformQueryProvider>
      </ThemeProvider>,
    );
    fireEvent.click(document.getElementById('acc-disc-num-discovered-add')!);
    await waitFor(() => expect(document.getElementById('acc-fleet-register-dialog')).toBeTruthy());
    expect(document.getElementById('acc-fleet-register-hub-add')?.textContent).not.toContain('projects/123456');
    expect(document.getElementById('acc-fleet-register-hub-add')?.textContent).not.toContain('123456');
    numericView.unmount();

    // When zero tracked agents exist, banner stays visible with no dismiss button.
    render(
      <ThemeProvider>
        <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <MemoryRouter initialEntries={['/home']}>
            <AllAgentsTable id="acc-disc-only" byAgent={groupRowsByAgent([messyRow])} onOpen={onOpen} />
          </MemoryRouter>
        </PlatformQueryProvider>
      </ThemeProvider>,
    );
    expect(document.getElementById('acc-disc-only-discovered-banner')).toBeTruthy();
    expect(document.getElementById('acc-disc-only-discovered-dismiss')).toBeNull();
  });
});
