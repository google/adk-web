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

// One agents-list read: Home, the nav and the fleet matrix mount together and every agents-list/v1
// reader (apps, each agent's deployments, the hub rows, the agent-tab rules) shares one `listAgents` call.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { UiStateProvider } from '../../../contexts/UiStateContext.tsx';
import { ModeNav } from '../../../app/ModeNav.tsx';
import { UnifiedHome } from '../../home/UnifiedHome.tsx';
import { PlatformQueryProvider } from '../../../platform/query/index.ts';
import { metricsResponseToDoc } from '../../../platform/shared/__tests__/operateFixture.tsx';
import { resetAgentTabRulesForTests } from '../../../platform/extensions/agentTabRules.ts';
import { FleetMatrix } from '../FleetMatrix.tsx';
import { useFleet } from '../../../platform/fleet/fleetModel.ts';
import { createFakeHubClient } from '../../../hub/testing/index.ts';
import { fixtureAgentsList } from '../../../hub/index.ts';
import { metricsResponse } from './fleetFixture.tsx';

const Matrix: React.FC = () => {
  const { agents } = useFleet();
  return <FleetMatrix agents={agents} evals={{}} onNavigateTarget={() => {}} />;
};

afterEach(() => {
  cleanup();
  resetAgentTabRulesForTests();
});

describe('agents-list reads', () => {
  it('mounting Home, the nav and the fleet calls listAgents once for each kind of list', async () => {
    const listAgents = vi.fn(async (_options?: { extensions?: boolean; unlisted?: boolean }) => {
      await new Promise((r) => setTimeout(r, 20));
      return fixtureAgentsList();
    });
    const hub = createFakeHubClient({
      listAgents,
      getAgentMetrics: async (agent, opts) =>
        metricsResponseToDoc(
          metricsResponse({ requests: 100, errorRate: 0.01, previousRate: 0.01, p95Ms: 1000 }),
          agent,
          (opts?.range ?? '1d') as '1d',
        ),
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <ThemeProvider>
        <PlatformQueryProvider client={hub} queryClient={client}>
          <UiStateProvider>
            <MemoryRouter initialEntries={['/']}>
              <ModeNav isNavExpanded />
              <UnifiedHome />
              <Matrix />
            </MemoryRouter>
          </UiStateProvider>
        </PlatformQueryProvider>
      </ThemeProvider>,
    );
    await waitFor(() => expect(client.isFetching()).toBe(0));
    await waitFor(() => expect(client.getQueryCache().findAll({ queryKey: ['adk', 'deployments'] }).length).toBeGreaterThan(0));
    await waitFor(() => expect(client.isFetching()).toBe(0));
    // One read of each kind: the list (a streaming hub sends the first rows on it, so no separate call for the rows
    // without extension rows), then the unregistered agents (every table shows all agents).
    const kinds = listAgents.mock.calls.map(([options]) => (options?.unlisted ? 'unregistered' : options?.extensions === false ? 'core' : 'list'));
    expect(kinds).toEqual(['list', 'unregistered']);
  }, 20_000);
});
