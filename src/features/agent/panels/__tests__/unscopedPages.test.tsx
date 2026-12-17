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

// Scope rules for single-agent pages: a run page or an
// extension panel page with no `?app=` redirects (Traces list, or the owning extension tab / Home's All agents view),
// and clicking a row on an unscoped Traces list carries `?app=` so the run page opens without bouncing.
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import { ROUTES } from '../../../../routes.ts';
import type { HubClient } from '../../../../hub/index.ts';
import { createFakeHubClient } from '../../../../hub/testing/createFakeHubClient.ts';
import { TracesRoute, withoutRun } from '../../../traces/run/TracesRoute.tsx';
import { AgentPanelPage } from '../AgentPanelPage.tsx';

import { PlatformQueryProvider } from '../../../../platform/query/index.ts';

let testHubClient: HubClient | undefined;
const Where: React.FC = () => {
  const location = useLocation();
  return <output data-testid="where">{location.pathname + location.search}</output>;
};

function renderAt(
  path: string,
  client: HubClient | null = createFakeHubClient({ listAgents: async () => ({ schema: 'agents-list/v1', rows: [], notes: [] }) }),
) {
  testHubClient = client ?? undefined;
  return render(
    <ThemeProvider>
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path={ROUTES.DEV_TOOLS_ADK_TRACES} element={<TracesRoute />} />
            <Route path={`/agents/:app${ROUTES.DEV_TOOLS_ADK_TRACES}`} element={<TracesRoute />} />
            <Route path="/agents/:app/ext/:extension/:page" element={<AgentPanelPage />} />
            <Route path="*" element={null} />
          </Routes>
          <Where />
        </MemoryRouter>
      </PlatformQueryProvider>
    </ThemeProvider>,
  );
}

const where = () => screen.getByTestId('where').textContent ?? '';

afterEach(() => {
  cleanup();
  testHubClient = undefined;
});

describe('unscoped single-agent pages redirect (A33)', () => {
  it('drops a direct run URL with no agent and opens the Traces list, keeping the rest of the query', async () => {
    renderAt(`${ROUTES.DEV_TOOLS_ADK_TRACES}?trace=env:0:sample`);
    await waitFor(() => expect(where()).toBe(ROUTES.DEV_TOOLS_ADK_TRACES));
    cleanup();
    renderAt(`${ROUTES.DEV_TOOLS_ADK_TRACES}?trace=run-1&env=prod&range=7d`);
    await waitFor(() => expect(where()).toBe(`${ROUTES.DEV_TOOLS_ADK_TRACES}?range=7d`));
    expect(withoutRun('?trace=a&env=dev')).toBe('');
  });

  // Since NN20 an unscoped Traces list is the All agents view (`AccStageAll` in `AdkRoutes`), so the list always has an agent.
  it("keeps the agent when clicking a row on an agent's Traces list and opens the run page without bouncing", async () => {
    renderAt(
      `/agents/order_workflow${ROUTES.DEV_TOOLS_ADK_TRACES}`,
      createFakeHubClient({
        listAgents: async () => ({
          schema: 'agents-list/v1',
          rows: [{ agent: 'order_workflow', target: 'local', where: 'agents/order_workflow', state: 'ready', you_can: ['build'], stage: 'Build' }],
          notes: [],
        }),
      }),
    );
    await waitFor(() => expect(document.querySelector('#adk-traces-table tbody tr[role="link"]')).toBeTruthy());
    fireEvent.click(document.querySelector<HTMLElement>('#adk-traces-table tbody tr[role="link"]')!);
    await waitFor(() => expect(document.getElementById('adk-trace-run-view')).toBeTruthy());
    const params = new URLSearchParams(where().split('?')[1] ?? '');
    expect(where()).toMatch(/^\/agents\/order_workflow\/traces\?/);
    expect(params.get('trace')).toBeTruthy();
    expect(document.getElementById('adk-traces-table')).toBeNull();
  });

  it('says so for an extension page that no serving extension or binding panel covers', async () => {
    renderAt('/agents/ivy/ext/no-such-extension/budget');
    expect(await screen.findByText(/doesn’t serve ivy/)).toBeTruthy();
  });
});
