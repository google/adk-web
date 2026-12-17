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

// A spent Cloud Trace read quota shows the hub's sentence and retries once after a minute, not on every click.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { HubError, clearAgentsListCache, type AgentRow } from '../../../hub/index.ts';
import { createFakeHubClient } from '../../../hub/testing/createFakeHubClient.ts';

import { PlatformQueryProvider, type HubClient } from '../../../platform/query/index.ts';

let testHubClient: HubClient | undefined;
vi.mock('../../../platform/fleet/fleetModel.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../platform/fleet/fleetModel.ts')>();
  const agents = [{ app: 'demo_tools', local: false, deployments: [{ id: 'd1', variant: 'main', project: 'p', region: 'us-central1', target: 'cloud_run', env: 'dev', state: 'ready' }] }];
  return { ...real, useFleet: () => ({ agents: agents as never, isLoading: false }) };
});

const { TracesRoute } = await import('../run/TracesRoute.tsx');

const QUOTA = "Project 'p''s Cloud Trace read quota is used up (300 units a minute, 25 per list, shared by everyone on the project and by Home's charts); retry in a minute.";
const ROWS: AgentRow[] = [{ agent: 'demo_tools', target: 'cloud_run', env: 'dev', where: 'p / us-central1', state: 'serving', you_can: ['view', 'chat'], stage: 'Dev' }];

afterEach(() => {
  vi.useRealTimers();
  cleanup();
  clearAgentsListCache();
  testHubClient = undefined;
});

describe('the Traces list when the project quota is spent', () => {
  it('says why, keeps Refresh off, and reads again once after a minute', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    clearAgentsListCache();
    let calls = 0;
    const listTraces = vi.fn(async () => {
      calls += 1;
      if (calls === 1) throw new HubError(QUOTA, 502, 'bad_gateway');
      return { schema: 'trace-list/v1' as const, agent: 'demo_tools', source: 'cloud_trace', content_captured: false, bigquery_provisioned: false, traces: [], notes: [] };
    });
    testHubClient = createFakeHubClient({ transport: 'http', listAgents: async () => ({ schema: 'agents-list/v1', rows: ROWS, notes: [] }), listTraces });
    render(
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={['/agents/demo_tools/traces']}>
          <TracesRoute />
        </MemoryRouter>
      </PlatformQueryProvider>,
    );
    await waitFor(() => expect(document.getElementById('adk-traces-error')).toBeTruthy());
    const box = document.getElementById('adk-traces-error')!;
    expect(box.textContent).toContain('read quota is used up');
    expect(box.textContent).toContain('Trying again in a minute');
    expect((document.getElementById('adk-traces-error-retry') as HTMLButtonElement).disabled).toBe(true);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });
    expect(calls).toBe(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_001);
    });
    await waitFor(() => expect(calls).toBe(2), { timeout: 5000 });
    await waitFor(() => expect(document.getElementById('adk-traces-error')).toBeNull(), { timeout: 5000 });
  });

  it('keeps Refresh on for other failures', async () => {
    clearAgentsListCache();
    testHubClient = createFakeHubClient({
        transport: 'http',
        listAgents: async () => ({ schema: 'agents-list/v1', rows: ROWS, notes: [] }),
        listTraces: async () => {
          throw new HubError('Backend unavailable', 502, 'bad_gateway');
        },
      });
    render(
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={['/agents/demo_tools/traces']}>
          <TracesRoute />
        </MemoryRouter>
      </PlatformQueryProvider>,
    );
    await waitFor(() => expect(document.getElementById('adk-traces-error')).toBeTruthy());
    expect((document.getElementById('adk-traces-error-retry') as HTMLButtonElement).disabled).toBe(false);
  });
});
