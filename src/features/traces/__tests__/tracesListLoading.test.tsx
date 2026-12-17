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

// While the fleet resolves the environment no list read is enabled: the list shows loading, not "No traces yet".
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { clearAgentsListCache, type AgentRow } from '../../../hub/index.ts';
import { createFakeHubClient } from '../../../hub/testing/createFakeHubClient.ts';

import { PlatformQueryProvider, type HubClient } from '../../../platform/query/index.ts';

let testHubClient: HubClient | undefined;
const fleet = vi.hoisted(() => ({ loading: true }));
vi.mock('../../../platform/fleet/fleetModel.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../platform/fleet/fleetModel.ts')>();
  const dep = { id: 'd1', variant: 'main', project: 'p', region: 'us-central1', target: 'cloud_run', env: 'dev', state: 'ready' };
  const agents = [{ app: 'demo_tools', local: false, deployments: [dep] }];
  return {
    ...real,
    useFleet: () => (fleet.loading ? { agents: [], isLoading: true } : { agents: agents as never, isLoading: false }),
  };
});

const { TracesRoute } = await import('../run/TracesRoute.tsx');

const ROWS: AgentRow[] = [
  { agent: 'demo_tools', target: 'cloud_run', env: 'dev', where: 'p / us-central1', state: 'serving', you_can: ['view', 'chat'], stage: 'Dev' },
];

afterEach(() => {
  cleanup();
  clearAgentsListCache();
  testHubClient = undefined;
});

let listed = false;
const open = () => {
  clearAgentsListCache();
  listed = false;
  testHubClient = createFakeHubClient({
      transport: 'http',
      listAgents: async () => {
        listed = true;
        return { schema: 'agents-list/v1', rows: ROWS, notes: [] };
      },
      listTraces: async (agent) => ({ schema: 'trace-list/v1', agent, source: 'cloud_trace', content_captured: false, bigquery_provisioned: false, traces: [], notes: [] }),
    });
  render(
    <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/agents/demo_tools/traces']}>
        <TracesRoute />
      </MemoryRouter>
    </PlatformQueryProvider>,
  );
};

describe('the Traces list while the fleet resolves', () => {
  it('shows loading, not the empty state', async () => {
    fleet.loading = true;
    open();
    // Past the agent rows read (its own loading), only the fleet is out.
    await waitFor(() => expect(listed).toBe(true));
    await new Promise((r) => setTimeout(r, 100));
    await waitFor(() => expect(document.getElementById('adk-traces-loading')).toBeTruthy());
    expect(document.getElementById('adk-traces-empty')).toBeNull();
  });

  it('shows the empty state once the list answered with nothing', async () => {
    fleet.loading = false;
    open();
    await waitFor(() => expect(document.getElementById('adk-traces-empty')).toBeTruthy());
  });

  it('shows loading and never the empty state while agent rows are pending in TracesView', async () => {
    fleet.loading = false;
    clearAgentsListCache();
    testHubClient = createFakeHubClient({
        transport: 'http',
        listAgents: () => new Promise(() => {}),
        listTraces: async (agent) => ({ schema: 'trace-list/v1', agent, source: 'cloud_trace', content_captured: false, bigquery_provisioned: false, traces: [], notes: [] }),
      });
    render(
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={['/agents/demo_tools/traces']}>
          <TracesRoute />
        </MemoryRouter>
      </PlatformQueryProvider>,
    );
    await waitFor(() => expect(document.getElementById('adk-traces-loading')).toBeTruthy());
    expect(document.querySelector('[data-async-surface="adk-traces"][data-async-state="loading"]')).toBeTruthy();
    expect(document.getElementById('adk-traces-empty')).toBeNull();
    expect(document.getElementById('adk-traces-no-env')).toBeNull();
    expect(document.querySelector('[data-acc-empty]')).toBeNull();
  });

  it('shows loading and never the empty state while listTraces is pending', async () => {
    fleet.loading = false;
    clearAgentsListCache();
    const listTraces = vi.fn(() => new Promise<never>(() => {}));
    testHubClient = createFakeHubClient({
        transport: 'http',
        listAgents: async () => ({ schema: 'agents-list/v1', rows: ROWS, notes: [] }),
        listTraces,
      });
    render(
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={['/agents/demo_tools/traces']}>
          <TracesRoute />
        </MemoryRouter>
      </PlatformQueryProvider>,
    );
    await waitFor(() => expect(listTraces).toHaveBeenCalled());
    await waitFor(() => expect(document.querySelector('[data-async-surface="adk-traces"][data-async-state="loading"]')).toBeTruthy());
    expect(document.getElementById('adk-traces-loading')).toBeTruthy();
    expect(document.getElementById('adk-traces-empty')).toBeNull();
    expect(document.getElementById('adk-traces-no-env')).toBeNull();
    expect(document.querySelector('[data-acc-empty]')).toBeNull();
  });
});
