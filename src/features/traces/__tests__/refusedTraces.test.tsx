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

// A refusal from an extension's traces hook shows the hook's words as a state, never an error state with Refresh.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { HubError, clearAgentsListCache } from '../../../hub/index.ts';
import { createFakeHubClient } from '../../../hub/testing/createFakeHubClient.ts';
import { ADK_PAGE_RETRY } from '../../../copy.ts';
import { TraceRefusedError } from '../run/loadRun.ts';

import { PlatformQueryProvider, type HubClient } from '../../../platform/query/index.ts';

let testHubClient: HubClient | undefined;
const { TraceRunPage } = await import('../run/TraceRunPage.tsx');
const { loadListRun } = await import('../run/TracesRoute.tsx');

const PRIVATE = 'This agent’s runs are private to its owner.';

afterEach(() => {
  cleanup();
  clearAgentsListCache();
  testHubClient = undefined;
});

describe('a refused run', () => {
  it('opens as the hook’s plain message, with no Try again and no command line', async () => {
    const load = async () => {
      throw new TraceRefusedError(PRIVATE);
    };
    render(
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter>
          <TraceRunPage app="elia" runId="ses_1" onBack={() => {}} load={load} />
        </MemoryRouter>
      </PlatformQueryProvider>,
    );
    expect(await screen.findByText(PRIVATE)).toBeTruthy();
    expect(screen.queryByRole('button', { name: ADK_PAGE_RETRY })).toBeNull();
    expect(document.body.textContent).not.toContain('agents-cli');
  });

  it('shows loading and never the empty or not-found state while the run read is pending', () => {
    render(
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter>
          <TraceRunPage app="elia" runId="ses_1" onBack={() => {}} load={() => new Promise(() => {})} />
        </MemoryRouter>
      </PlatformQueryProvider>,
    );
    expect(document.querySelector('[data-async-surface="adk-trace-run"][data-async-state="loading"]')).toBeTruthy();
    expect(document.getElementById('adk-trace-run-loading')).toBeTruthy();
    expect(document.getElementById('adk-trace-run-not-found')).toBeNull();
    expect(document.getElementById('adk-trace-run-refused')).toBeNull();
    expect(document.getElementById('adk-trace-run-error')).toBeNull();
    expect(document.querySelector('[data-acc-empty]')).toBeNull();
  });

  it('is what the loader throws when the hub answers forbidden', async () => {
    clearAgentsListCache();
    const hub = createFakeHubClient({
      transport: 'http',
      listAgents: async () => ({ schema: 'agents-list/v1', rows: [{ agent: 'elia', target: 'fleetext', extension: 'fleetext', kind: 'agent', fleet: 'p/z/c/n', where: 'p/z/c/n', state: 'live', stage: 'Dev' }] }) as never,
      getTrace: async () => {
        throw new HubError(PRIVATE, 403, 'forbidden');
      },
    });
    await expect(loadListRun(hub, 'elia', 'ses_1', {}, 'dev')).rejects.toBeInstanceOf(TraceRefusedError);
  });

  it('goes to the URL’s fleet for a finished run with no row', async () => {
    clearAgentsListCache();
    const getTrace = vi.fn(async () => {
      throw new HubError(PRIVATE, 403, 'forbidden');
    });
    const hub = createFakeHubClient({ transport: 'http', listAgents: async () => ({ schema: 'agents-list/v1', rows: [] }) as never, getTrace });
    await expect(loadListRun(hub, 'task-ab12', 'ses_1', {}, 'dev', { target: 'fleetext', fleet: 'p/z/c/n' })).rejects.toBeInstanceOf(TraceRefusedError);
    expect(getTrace).toHaveBeenCalledWith('task-ab12', 'ses_1', expect.objectContaining({ target: 'fleetext', fleet: 'p/z/c/n' }), undefined);
  });
});
