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

// Builder Home lists every agent the hub returns, whether or not a row carries an Owner or is a local repo.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { UnifiedHome } from '../UnifiedHome.tsx';
import { resetAccModeForTests, setAccHostOverride, setAccMode } from '../../../platform/shared/mode.ts';
import { createFakeHubClient } from '../../../hub/testing/createFakeHubClient.ts';
import { ACC_SCALE_DETAIL_OWNER } from '../../../copy.ts';
import { clearAgentsListCache, type AgentRow } from '../../../hub/index.ts';

import { PlatformQueryProvider, type HubClient } from '../../../platform/query/index.ts';

let testHubClient: HubClient | undefined;
const HOME = '/';
const ALL_AGENTS = '/?view=agents';
const base = (agent: string, over: Partial<AgentRow> = {}): AgentRow => ({
  agent,
  target: 'cloud_run',
  where: 'acme / us-central1',
  state: 'serving',
  you_can: ['view'],
  stage: 'Prod',
  env: 'prod',
  ...over,
});

const renderHome = () =>
  render(
    <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[ALL_AGENTS]}>
        <Routes>
          <Route path={HOME} element={<UnifiedHome />} />
        </Routes>
      </MemoryRouter>
    </PlatformQueryProvider>,
  );
const tableAgents = () =>
  [...document.querySelectorAll<HTMLElement>('#acc-home-all-table tbody tr')].map((r) => r.getAttribute('data-agent')).filter(Boolean).sort();

beforeEach(() => {
  // The team instance: deployed rows only, none local, none with an Owner.
  const rows: AgentRow[] = [
    base('deployed_a'),
    base('theirs', { details: [{ label: ACC_SCALE_DETAIL_OWNER, value: 'someone.else@example.com' }] }),
    base('deployed_b', { env: 'staging', stage: 'Staging' }),
    base('local_repo', { target: 'local', where: '~/code/local_repo', state: 'linked', stage: 'Build', env: undefined }),
  ];
  const client = createFakeHubClient({ transport: 'http', listAgents: async () => ({ schema: 'agents-list/v1', rows, notes: [] }) });
  clearAgentsListCache();
  resetAccModeForTests();
  testHubClient = client;
});

afterEach(() => {
  cleanup();
  clearAgentsListCache();
  testHubClient = undefined;
  resetAccModeForTests();
});

describe('Builder Home: every agent the hub returns', () => {
  it.each(['remote', 'local'] as const)('lists deployed rows with no Owner on a %s hub', async (host) => {
    act(() => {
      setAccMode('builder');
      setAccHostOverride(host);
    });
    renderHome();
    await waitFor(() => expect(tableAgents()).toEqual(['deployed_a', 'deployed_b', 'local_repo', 'theirs']));
  });
});
