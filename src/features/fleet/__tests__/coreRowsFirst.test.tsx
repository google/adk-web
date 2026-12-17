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

// The fleet paints rows as each source arrives (`GET /api/v1/agents?stream=1`: the hub's first `rows` line, fast on the
// team instance), says the rest are pending, and swaps in the final list when it lands.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { QueryClient } from '@tanstack/react-query';
import { useHubAgents } from '../../../platform/fleet/useHubAgents.ts';
import { useFleet } from '../../../platform/fleet/fleetModel.ts';
import { createFakeHubClient } from '../../../hub/testing/index.ts';
import { clearAgentsListCache, type AgentRow, type AgentsList, type ListAgentsOptions } from '../../../hub/index.ts';

import { PlatformQueryProvider, type HubClient } from '../../../platform/query/index.ts';

let testHubClient: HubClient | undefined;
const row = (agent: string, target: AgentRow['target']): AgentRow => ({
  agent,
  env: 'prod',
  target,
  where: `acme-prod / ${agent}`,
  state: 'serving',
  you_can: ['view'],
  stage: 'Prod',
});

const CORE: AgentsList = { schema: 'agents-list/v1', rows: [row('billing_bot', 'cloud_run')] };
const FULL: AgentsList = { schema: 'agents-list/v1', rows: [...CORE.rows, row('coder', 'substrate'), row('triage', 'agent_runtime')] };

/** Every `isLoading` the fleet reported, in render order. */
let loadingSeen: boolean[] = [];

const Probe: React.FC = () => {
  const fleet = useFleet();
  const hub = useHubAgents();
  loadingSeen.push(fleet.isLoading);
  return (
    <>
      <p data-testid="fleet">{fleet.isLoading ? 'loading' : fleet.agents.map((a) => a.app).join(',')}</p>
      <p data-testid="fleet-pending">{String(fleet.extensionsPending)}</p>
      <p data-testid="hub">{(hub.data?.rows ?? []).map((r) => r.agent).join(',')}</p>
      <p data-testid="hub-pending">{String(hub.extensionsPending)}</p>
      <p data-testid="hub-error">{hub.error ? String(hub.error) : ''}</p>
      <p data-testid="hub-ext-error">{hub.extensionsError ? String(hub.extensionsError) : ''}</p>
      <p data-testid="fleet-ext-error">{String(fleet.extensionsFailed)}</p>
    </>
  );
};

afterEach(() => {
  loadingSeen = [];
  cleanup();
  testHubClient = undefined;
  clearAgentsListCache();
});

describe('rows as each source arrives', () => {
  it('shows the first rows while the rest are pending, then the final list, from one listAgents call', async () => {
    let release: () => void = () => {};
    const arrived = new Promise<void>((r) => {
      release = r;
    });
    const listAgents = vi.fn(async (options?: ListAgentsOptions) => {
      options?.onRows?.(CORE.rows, { source: 'local', status: 'ok', notes: [] });
      await arrived;
      return FULL;
    });
    const client = createFakeHubClient({ transport: 'http', listAgents });
    testHubClient = client;
    render(
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <Probe />
      </PlatformQueryProvider>,
    );

    await waitFor(() => expect(screen.getByTestId('fleet').textContent).toBe('billing_bot'));
    expect(screen.getByTestId('hub').textContent).toBe('billing_bot');
    expect(screen.getByTestId('fleet-pending').textContent).toBe('true');
    expect(screen.getByTestId('hub-pending').textContent).toBe('true');

    release();
    await waitFor(() => expect(screen.getByTestId('fleet-pending').textContent).toBe('false'));
    await waitFor(() => expect(screen.getByTestId('fleet').textContent).toBe('billing_bot,triage'));
    expect(screen.getByTestId('hub').textContent).toContain('coder');
    expect(screen.getByTestId('hub-pending').textContent).toBe('false');
    // One read of the list: no separate call for the rows without extension rows. The only other read is the
    // unregistered agents' (`?unlisted=1`).
    expect(listAgents.mock.calls.filter(([options]) => !options?.unlisted)).toHaveLength(1);
    expect(listAgents.mock.calls[0][0]?.extensions).toBeUndefined();
    // Once painted, the fleet never goes back to loading, not even for the apps the full list adds.
    const firstPaint = loadingSeen.indexOf(false);
    expect(firstPaint).toBeGreaterThanOrEqual(0);
    expect(loadingSeen.slice(firstPaint)).not.toContain(true);
  });

  it('keeps the rows that arrived and notes the failure when the read fails part way', async () => {
    const listAgents = vi.fn(async (options?: ListAgentsOptions) => {
      options?.onRows?.(CORE.rows, { source: 'local', status: 'ok', notes: [] });
      await Promise.resolve();
      throw new Error('hook timed out');
    });
    const client = createFakeHubClient({ transport: 'http', listAgents });
    testHubClient = client;
    render(
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <Probe />
      </PlatformQueryProvider>,
    );

    await waitFor(() => expect(screen.getByTestId('hub-ext-error').textContent).toContain('hook timed out'));
    expect(screen.getByTestId('hub').textContent).toBe('billing_bot');
    expect(screen.getByTestId('hub-error').textContent).toBe('');
    expect(screen.getByTestId('hub-pending').textContent).toBe('false');
    await waitFor(() => expect(screen.getByTestId('fleet-ext-error').textContent).toBe('true'));
    expect(screen.getByTestId('fleet').textContent).toBe('billing_bot');
  });
});
