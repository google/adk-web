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

// Which trace page a `?trace=` link opens. Core ADK agents open the Traces detail page
// (`AdkTracesView`); extension and fixture agents, ATIF files keep the run
// page (`AdkTraceRunPage`), which also serves the Evaluations case page.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { clearAgentsListCache, type AgentRow } from '../../../../hub/index.ts';
import { createFakeHubClient } from '../../../../hub/testing/createFakeHubClient.ts';
import { agentUrl } from '../../../../platform/core/__tests__/agentUrl.ts';

import { PlatformQueryProvider, type HubClient } from '../../../../platform/query/index.ts';

let testHubClient: HubClient | undefined;
vi.mock('../../TracesView.tsx', () => ({ TracesView: () => <div data-testid="traces-detail-page" /> }));
vi.mock('../TraceRunPage.tsx', async (importActual) => ({
  ...(await importActual<typeof import('../TraceRunPage.tsx')>()),
  TraceRunPage: () => <div data-testid="trace-run-page" />,
}));

const { TracesRoute } = await import('../TracesRoute.tsx');

const CORE_ROW = { agent: 'support_router', target: 'cloud_run', kind: 'agent', state: 'live', stage: 'Dev' } as unknown as AgentRow;
const EXT_ROW = {
  agent: 'harbor_task',
  target: 'fleetext',
  extension: 'fleetext',
  kind: 'agent',
  fleet: 'p/z/c/n',
  where: 'p/z/c/n',
  state: 'live',
  stage: 'Dev',
} as unknown as AgentRow;

function renderRoute(search: string, rows: AgentRow[] = [CORE_ROW, EXT_ROW]) {
  testHubClient = createFakeHubClient({ transport: 'http', listAgents: async () => ({ schema: 'agents-list/v1', rows }) as never });
  render(
    <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[agentUrl('/traces', search)]}>
        <TracesRoute />
      </MemoryRouter>
    </PlatformQueryProvider>,
  );
}

afterEach(() => {
  cleanup();
  clearAgentsListCache();
  testHubClient = undefined;
});

describe('AdkTracesRoute: which page a trace opens', () => {
  it('opens the list on the Traces page when there is no trace', async () => {
    renderRoute('?app=support_router');
    expect(await screen.findByTestId('traces-detail-page')).toBeTruthy();
  });

  it('opens a core agent’s invocation (the Playground link) on the Traces detail page', async () => {
    renderRoute('?app=support_router&trace=e-1c2d3e4f-0000-4000-8000-000000000001');
    expect(await screen.findByTestId('traces-detail-page')).toBeTruthy();
    expect(screen.queryByTestId('trace-run-page')).toBeNull();
  });

  it('keeps the run page for an extension-owned agent', async () => {
    renderRoute('?app=harbor_task&trace=ses_1');
    expect(await screen.findByTestId('trace-run-page')).toBeTruthy();
  });

  it('keeps the run page for ATIF files', async () => {
    renderRoute('?app=support_router&trace=run-7.atif.json');
    expect(await screen.findByTestId('trace-run-page')).toBeTruthy();
  });

  it('ignores a leftover ?view=context: a core agent still opens the Traces detail page', async () => {
    renderRoute('?app=support_router&trace=e-abc&view=graph');
    expect(await screen.findByTestId('traces-detail-page')).toBeTruthy();
    cleanup();
    renderRoute('?app=support_router&trace=e-abc&view=context');
    expect(await screen.findByTestId('traces-detail-page')).toBeTruthy();
  });

  it('shows loading and never the empty state while agent rows are pending for a trace route', () => {
    testHubClient = createFakeHubClient({ transport: 'http', listAgents: () => new Promise(() => {}) });
    render(
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[agentUrl('/traces', '?app=harbor_task&trace=ses_1')]}>
          <TracesRoute />
        </MemoryRouter>
      </PlatformQueryProvider>,
    );
    expect(document.querySelector('[data-async-surface="adk-traces"][data-async-state="loading"]')).toBeTruthy();
    expect(document.getElementById('adk-traces-loading')).toBeTruthy();
    expect(document.getElementById('adk-traces-empty')).toBeNull();
    expect(document.querySelector('[data-acc-empty]')).toBeNull();
    expect(screen.queryByTestId('trace-run-page')).toBeNull();
    expect(screen.queryByTestId('traces-detail-page')).toBeNull();
  });
});
