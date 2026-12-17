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

// Manager Home over the scenario client, at its old address: `/fleet` opens Home's Manager tab (`/?view=manager`)
// with `env`, `team` and `focus` kept. There: the Fleet map in one card,
// Inventory & quality, the agents-cli get-started state with no rows, the cloud-connect state, and the Env filter.
import React from 'react';
import { vi, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { clearAgentsListCache } from '../../../hub/agentsList.ts';
import type { AgentRow, EvalRunSummaryDoc, HubClient } from '../../../hub/index.ts';
import { createFakeHubClient } from '../../../hub/testing/createFakeHubClient.ts';
import { createFakeFleetHubClient } from '../../../hub/testing/createFakeHubClient.ts';
import {
  ACC_FLEET_CONNECT_CLOUD_ACTION,
  ACC_FLEET_VIEW_LOCAL_AGENTS,
  ACC_HV2_EMPTY_COMMAND,
  ACC_ONB_PRODUCT,
  accFleetConnectCloudLocalBody,
} from '../../../copy.ts';
import { FleetPage, managerTabSearch } from '../FleetPage.tsx';
import { UnifiedHome } from '../../home/UnifiedHome.tsx';

import { ManageProjectsHost } from '../../../platform/cloud/ManageProjectsDialog.tsx';
import { resetProjectPickerStore } from '../../../platform/cloud/projectPickerStore.ts';
import { PlatformQueryProvider } from '../../../platform/query/index.ts';

let testHubClient: HubClient | undefined;
const FLEET = '/fleet';

const Probe: React.FC = () => {
  const loc = useLocation();
  return <output data-testid="where">{`${loc.pathname}${loc.search}`}</output>;
};

function renderPage(client: HubClient, initialEntry = FLEET) {
  testHubClient = client;
  render(
    <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <Routes>
          <Route path={FLEET} element={<FleetPage />} />
          <Route path="/" element={<UnifiedHome />} />
          <Route path="*" element={<p>navigated</p>} />
        </Routes>
        <ManageProjectsHost />
        <Probe />
      </MemoryRouter>
    </PlatformQueryProvider>,
  );
}

const sample = () => createFakeFleetHubClient({ scenario: 'small', now: Date.UTC(2026, 10, 8) });

// A full Home, or 2,400 agents, renders slowly in jsdom under a parallel suite: room past the 5s default.
vi.setConfig({ testTimeout: 20_000 });

describe('Fleet page', () => {
  beforeEach(() => {
    clearAgentsListCache();
    resetProjectPickerStore();
    window.sessionStorage.clear();
  });
  afterEach(() => {
    cleanup();
    resetProjectPickerStore();
    testHubClient = undefined;
  });

  it('redirects /fleet to Fleet overview (bare /), keeping env, team and focus only', () => {
    expect(managerTabSearch('')).toBe('');
    expect(managerTabSearch('?env=prod&team=payments&focus=cost&tab=x')).toBe('?env=prod&team=payments&focus=cost');
  });

  it('shows Key metrics and the C4 ungrouped Fleet map, then Inventory & quality 3-col cards + deployed chart linking to All agents', async () => {
    renderPage(sample());
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/'));
    expect(screen.getByRole('heading', { level: 1, name: ACC_ONB_PRODUCT })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Fleet overview' }).getAttribute('aria-selected')).toBe('true');
    expect(document.querySelector('#acc-fleet [data-adk-page-scope]')).toBeNull();
    expect(document.getElementById('acc-fleet-register')).toBeNull();
    await waitFor(() => expect(document.querySelector('[data-fleet-map]')).toBeTruthy());
    expect(document.getElementById('adk-fleet-map-card')).toBeNull();
    expect(document.querySelectorAll('[data-fleet-map] [data-agent-id]').length).toBeGreaterThanOrEqual(24);
    expect(document.querySelectorAll('[data-fleet-map] [data-fleet-mark]').length).toBeGreaterThanOrEqual(24);
    expect(document.querySelectorAll('[data-unregistered-toggle]')).toHaveLength(0);
    await waitFor(() => expect(document.getElementById('acc-g1-deployed-chart-card')).toBeTruthy());
    expect(document.getElementById('acc-fleet-all-table')).toBeNull();
    expect(document.querySelector('#acc-g1-agents [data-acc-status-link]')?.getAttribute('href')).toContain(
      'focus=agents',
    );
    // No per-agent deployment reads: the legacy matrix isn't mounted.
    expect(document.getElementById('adk-fleet-matrix')).toBeNull();
  });

  it('excludes Substrate fleet summary rows from Agents count, map squares and summarizeEvalRuns while keeping actor rows', async () => {
    const summarizeEvalRuns = vi.fn(
      async (agents: readonly string[]): Promise<EvalRunSummaryDoc> => ({
        schema: 'eval-runs-summary/v1',
        agents: agents.map((agent) => ({ schema: 'eval-runs-list/v1', agent, runs: [], notes: [] })),
        errors: [],
      }),
    );
    const rows: AgentRow[] = [
      {
        agent: 'team-fleet',
        kind: 'group',
        target: 'substrate',
        extension: 'substrate',
        extension_label: 'Substrate',
        where: 'acme / us-central1-a / acli / team-fleet',
        fleet: 'acme/us-central1-a/acli/team-fleet',
        state: '2 agents (1 awake)',
        you_can: ['view'],
        stage: 'Prod',
      },
      {
        agent: 'task-d97',
        kind: 'actor',
        target: 'substrate',
        extension: 'substrate',
        extension_label: 'Substrate',
        where: 'acme / us-central1-a / acli / team-fleet',
        fleet: 'acme/us-central1-a/acli/team-fleet',
        state: 'awake',
        you_can: ['view'],
        stage: 'Prod',
      },
    ];
    renderPage(createFakeHubClient({ transport: 'http', listAgents: async () => ({ schema: 'agents-list/v1', rows, notes: [] }), summarizeEvalRuns }));
    await waitFor(() => expect(document.querySelector('#acc-g1-agents [data-acc-status-figure]')?.textContent).toBe('0'));
    expect(document.getElementById('acc-g1-agents')?.textContent).toContain('1 in extensions');
    const mapIds = [...document.querySelectorAll('[data-fleet-map] [data-agent-id]')].map((el) => el.getAttribute('data-agent-id'));
    expect(mapIds).toContain('task-d97');
    expect(mapIds).not.toContain('team-fleet');
    await waitFor(() => expect(summarizeEvalRuns).toHaveBeenCalled());
    expect(summarizeEvalRuns.mock.calls[0][0]).toEqual(['task-d97']);
  });

  it('shows the Home, not the empty state, when the hub lists only unlisted registry entries', async () => {
    const stray = { agent: 'stray', target: 'agent_runtime', where: 'acme / us-central1', project: 'acme', state: 'unlisted', you_can: ['view'], stage: 'Dev', url: 'projects/acme/locations/us-central1/reasoningEngines/1' } as AgentRow;
    renderPage(createFakeHubClient({ transport: 'http', listAgents: async () => ({ schema: 'agents-list/v1', rows: [stray], notes: [] }) }));
    await waitFor(() => expect(document.querySelector('[data-fleet-map]')).toBeTruthy());
    expect(document.getElementById('acc-fleet-empty-command')).toBeNull();
  });

  it('offers both Connect Google Cloud and create command when disconnected with zero agents', async () => {
    const base = createFakeHubClient({ transport: 'http', listAgents: async () => ({ schema: 'agents-list/v1', rows: [], notes: [] }) });
    const client = createFakeHubClient({
      transport: 'http',
      listAgents: base.listAgents,
      getSession: async (signal, options) => ({
        ...(await base.getSession(signal, options)),
        signed_in: false,
        catalog_projects: [],
        credential_source: 'adc_missing',
      }),
    });
    renderPage(client);
    await waitFor(() => expect(document.getElementById('acc-fleet-empty')).toBeTruthy());
    expect(document.getElementById('acc-fleet-empty-command')?.textContent).toContain(ACC_HV2_EMPTY_COMMAND);
    fireEvent.click(screen.getByRole('button', { name: ACC_FLEET_CONNECT_CLOUD_ACTION }));
    await waitFor(() => expect(screen.getByRole('dialog')).toBeInTheDocument());
    expect(screen.getByTestId('where').textContent).toBe('/');
  });

  it('starts from agents-cli create my_agent when connected with zero agents', async () => {
    const base = createFakeHubClient({ transport: 'http', listAgents: async () => ({ schema: 'agents-list/v1', rows: [], notes: [] }) });
    const client = createFakeHubClient({
      transport: 'http',
      listAgents: base.listAgents,
      getSession: async (signal, options) => ({
        ...(await base.getSession(signal, options)),
        signed_in: true,
        email: 'dev@example.com',
        catalog_projects: ['demo-proj'],
      }),
    });
    renderPage(client);
    await waitFor(() => expect(document.getElementById('acc-fleet-empty')).toBeTruthy());
    expect(document.getElementById('acc-fleet-empty-command')?.textContent).toContain(ACC_HV2_EMPTY_COMMAND);
    expect(document.getElementById('acc-fleet-empty-connect-cloud')).toBeNull();
  });

  it('guides local-only workspaces to connect Google Cloud or view local agents', async () => {
    const base = createFakeHubClient({
      transport: 'http',
      listAgents: async () => ({
        schema: 'agents-list/v1',
        rows: [
          {
            agent: 'local_agent',
            env: 'dev',
            target: 'local',
            where: 'local',
            state: 'serving',
            you_can: ['view', 'chat'],
            stage: 'Dev',
          },
        ],
        notes: [],
      }),
    });
    const client = createFakeHubClient({
      transport: 'http',
      listAgents: base.listAgents,
      getSession: async (signal, options) => ({
        ...(await base.getSession(signal, options)),
        signed_in: false,
        catalog_projects: [],
        credential_source: 'adc_missing',
      }),
    });
    renderPage(client);

    await waitFor(() => expect(document.getElementById('acc-fleet-connect-cloud')).toBeTruthy());
    expect(document.getElementById('acc-fleet-connect-cloud')?.textContent).toContain(accFleetConnectCloudLocalBody(1));
    fireEvent.click(screen.getByRole('button', { name: ACC_FLEET_CONNECT_CLOUD_ACTION }));
    await waitFor(() => expect(screen.getByRole('dialog')).toBeInTheDocument());
    expect(screen.getByTestId('where').textContent).toBe('/');
  });

  it('navigates from local-only cloud-connect state to All agents', async () => {
    const base = createFakeHubClient({
      transport: 'http',
      listAgents: async () => ({
        schema: 'agents-list/v1',
        rows: [
          {
            agent: 'local_agent',
            env: 'dev',
            target: 'local',
            where: 'local',
            state: 'serving',
            you_can: ['view', 'chat'],
            stage: 'Dev',
          },
        ],
        notes: [],
      }),
    });
    const client = createFakeHubClient({
      transport: 'http',
      listAgents: base.listAgents,
      getSession: async (signal, options) => ({
        ...(await base.getSession(signal, options)),
        signed_in: false,
        catalog_projects: [],
        credential_source: 'adc_missing',
      }),
    });
    renderPage(client);

    await waitFor(() => expect(document.getElementById('acc-fleet-view-local-agents')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: ACC_FLEET_VIEW_LOCAL_AGENTS }));
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/?view=agents'));
  });

  it('renders Fleet overview normally for connected local-only workspaces', async () => {
    const base = createFakeHubClient({
      transport: 'http',
      listAgents: async () => ({
        schema: 'agents-list/v1',
        rows: [
          {
            agent: 'local_agent',
            env: 'dev',
            target: 'local',
            where: 'local',
            state: 'serving',
            you_can: ['view', 'chat'],
            stage: 'Dev',
          },
        ],
        notes: [],
      }),
    });
    const client = createFakeHubClient({
      transport: 'http',
      listAgents: base.listAgents,
      getSession: async (signal, options) => ({
        ...(await base.getSession(signal, options)),
        signed_in: true,
        email: 'dev@example.com',
        catalog_projects: ['demo-proj'],
      }),
    });
    renderPage(client);

    await waitFor(() => expect(document.querySelector('[data-fleet-map] [data-agent-id="local_agent"]')).toBeTruthy());
    expect(document.getElementById('acc-fleet-connect-cloud')).toBeNull();
  });

  it('renders an environment filter across multi-env fleets and narrows agents to the selected environment', async () => {
    const rows: AgentRow[] = [
      {
        agent: 'prod_agent',
        env: 'prod',
        target: 'agent_runtime',
        where: 'acme / us-central1',
        project: 'acme',
        state: 'Serving',
        state_kind: 'serving',
        you_can: ['view', 'chat'],
        stage: 'Prod',
        tier: 'prod',
      },
      {
        agent: 'dev_agent',
        env: 'dev',
        target: 'agent_runtime',
        where: 'acme / us-central1',
        project: 'acme',
        state: 'Serving',
        state_kind: 'serving',
        you_can: ['view', 'chat'],
        stage: 'Dev',
        tier: 'dev',
      },
    ];
    renderPage(
      createFakeHubClient({
        transport: 'http',
        listAgents: async () => ({ schema: 'agents-list/v1', rows, notes: [] }),
      }),
      '/fleet?env=prod',
    );

    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/?env=prod'));
    // The environment is the Manager view's own, shown on its tab; no Env picker sits on the tab row
    // (the environment filter lives in the overflow menu).
    await waitFor(() => expect(screen.getByRole('tab', { name: 'Fleet overview, Production' })).toBeTruthy());
    expect(document.getElementById('acc-fleet-env')).toBeNull();
    await waitFor(() => expect(document.querySelector('[data-fleet-map] [data-agent-id="prod_agent"]')).toBeTruthy());
    expect(document.querySelector('[data-fleet-map] [data-agent-id="dev_agent"]')).toBeNull();
  });
});
