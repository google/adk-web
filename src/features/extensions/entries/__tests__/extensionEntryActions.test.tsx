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

import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import { UiStateProvider } from '../../../../contexts/UiStateContext.tsx';
import { ACC_EXT_AGENTS_TITLE } from '../../../../copy.ts';
import { clearAgentsListCache, type AgentRow } from '../../../../hub/index.ts';
import { createFakeHubClient } from '../../../../hub/testing/index.ts';
import { ExtensionHostProvider } from '../../../../platform/extensions/index.ts';
import { PlatformQueryProvider, type HubClient } from '../../../../platform/query/index.ts';
import { AllAgentsTable } from '../../../fleet/index.ts';
import { ExtensionEntryPage, ExtensionEntrySurface } from '../ExtensionEntryPage.tsx';

let testHubClient: HubClient | undefined;

const GROUP_ROW: AgentRow = {
  agent: 'team-fleet',
  target: 'substrate',
  kind: 'group',
  where: 'proj / us-central1 / cl / team-fleet',
  fleet: 'proj/us-central1/cl/team-fleet',
  state: '1 actor',
  state_kind: 'serving',
  you_can: ['view'],
  stage: 'Dev',
  extension: 'substrate',
  extension_label: 'Substrate',
};

afterEach(() => {
  cleanup();
  testHubClient = undefined;
  clearAgentsListCache();
});

describe('ExtensionEntryPage parallel reads', () => {
  it('starts listAgentActions immediately alongside listAgentPanels instead of waiting sequentially', async () => {
    let resolvePanels!: () => void;
    const panelsGate = new Promise<void>((r) => {
      resolvePanels = r;
    });
    const listAgentPanels = vi.fn<NonNullable<HubClient['listAgentPanels']>>(async () => {
      await panelsGate;
      return {
        schema: 'agent-panels/v1' as const,
        agent: GROUP_ROW.agent,
        extension: 'substrate',
        panels: [{ extension: 'substrate', id: 'overview', title: 'Overview', placement: { mode: 'builder' } }],
        panel: null,
        notes: [],
      };
    });
    const listAgentActions = vi.fn<NonNullable<HubClient['listAgentActions']>>(async () => ({
      schema: 'agent-actions/v1' as const,
      agent: GROUP_ROW.agent,
      actions: [],
      notes: [],
    }));
    const listAgents = vi.fn<HubClient['listAgents']>(async () => ({
      schema: 'agents-list/v1' as const,
      rows: [GROUP_ROW],
      notes: [],
    }));
    testHubClient = createFakeHubClient({
      transport: 'http',
      listAgents,
      listAgentPanels,
      listAgentActions,
      getAgentPanel: async () => ({
        schema: 'agent-panels/v1',
        agent: GROUP_ROW.agent,
        extension: 'substrate',
        panels: [],
        panel: { extension: 'substrate', id: 'overview', title: 'Overview', blocks: [] },
        notes: [],
      }),
    });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    render(
      <ThemeProvider>
        <PlatformQueryProvider client={testHubClient} queryClient={qc}>
          <UiStateProvider>
            <ExtensionHostProvider>
              <MemoryRouter initialEntries={['/entry/substrate/builder']}>
                <Routes>
                  <Route path="/entry/:extension/:mode" element={<ExtensionEntryPage />} />
                </Routes>
              </MemoryRouter>
            </ExtensionHostProvider>
          </UiStateProvider>
        </PlatformQueryProvider>
      </ThemeProvider>,
    );

    await waitFor(() => expect(listAgentPanels).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(listAgentActions).toHaveBeenCalledTimes(1));
    const unlistedCalls = listAgents.mock.calls.filter(([opts]) => opts && !(opts instanceof AbortSignal) && opts.unlisted);
    expect(unlistedCalls).toHaveLength(0);
    resolvePanels();
  });

  it('disables block and table row action buttons while an action request runs and enables them after', async () => {
    let finishAction: (() => void) | undefined;
    const runAgentAction = vi.fn<NonNullable<HubClient['runAgentAction']>>(
      (_agent, action) =>
        new Promise((resolve) => {
          finishAction = () =>
            resolve({
              schema: 'agent-action-result/v1' as const,
              agent: GROUP_ROW.agent,
              extension: 'substrate',
              action,
              outcome: 'ok' as const,
              message: `Ran ${action}`,
            });
        }),
    );
    testHubClient = createFakeHubClient({
      transport: 'http',
      listAgents: async () => ({ schema: 'agents-list/v1', rows: [GROUP_ROW], notes: [] }),
      listAgentPanels: async () => ({
        schema: 'agent-panels/v1',
        agent: GROUP_ROW.agent,
        extension: 'substrate',
        panels: [{ extension: 'substrate', id: 'overview', title: 'Overview', placement: { mode: 'builder' } }],
        panel: null,
        notes: [],
      }),
      listAgentActions: async () => ({
        schema: 'agent-actions/v1',
        agent: GROUP_ROW.agent,
        actions: [
          {
            extension: 'substrate',
            id: 'sync-fleet',
            title: 'Sync fleet',
            entry: 'builder',
            destructive: false,
            result: 'state',
            params: [],
          },
          {
            extension: 'substrate',
            id: 'add-agent',
            title: 'Add agent',
            destructive: false,
            result: 'state',
            params: [{ name: 'template', label: 'Template', text: true, required: true }],
          },
        ],
        notes: [],
      }),
      getAgentPanel: async () => ({
        schema: 'agent-panels/v1',
        agent: GROUP_ROW.agent,
        extension: 'substrate',
        panels: [],
        panel: {
          extension: 'substrate',
          id: 'overview',
          title: 'Overview',
          blocks: [
            { type: 'notice', tone: 'neutral', text: 'Fleet ready.', action: { id: 'sync-fleet' } },
            {
              type: 'table',
              title: 'Templates',
              columns: ['Template'],
              rows: [['basic']],
              action: { id: 'add-agent', param: 'template' },
            },
          ],
        },
        notes: [],
      }),
      runAgentAction,
    });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    render(
      <ThemeProvider>
        <PlatformQueryProvider client={testHubClient} queryClient={qc}>
          <UiStateProvider>
            <ExtensionHostProvider>
              <MemoryRouter initialEntries={['/entry/substrate/builder']}>
                <Routes>
                  <Route path="/entry/:extension/:mode" element={<ExtensionEntryPage />} />
                </Routes>
              </MemoryRouter>
            </ExtensionHostProvider>
          </UiStateProvider>
        </PlatformQueryProvider>
      </ThemeProvider>,
    );

    const blockBtn = await screen.findByRole('button', { name: 'Sync fleet' });
    const rowBtn = await screen.findByRole('button', { name: /Add agent/ });
    expect(blockBtn).not.toBeDisabled();
    expect(rowBtn).not.toBeDisabled();

    fireEvent.click(blockBtn);
    await waitFor(() => {
      expect(blockBtn).toBeDisabled();
      expect(rowBtn).toBeDisabled();
    });
    fireEvent.click(blockBtn);
    fireEvent.click(rowBtn);
    expect(runAgentAction).toHaveBeenCalledTimes(1);

    finishAction?.();
    await waitFor(() => {
      expect(blockBtn).not.toBeDisabled();
      expect(rowBtn).not.toBeDisabled();
    });
  });

  it('disables the embedded Agents table header add button while an action request runs and enables it after', async () => {
    let finishAction: (() => void) | undefined;
    const runAgentAction = vi.fn<NonNullable<HubClient['runAgentAction']>>(
      (_agent, action) =>
        new Promise((resolve) => {
          finishAction = () =>
            resolve({
              schema: 'agent-action-result/v1' as const,
              agent: GROUP_ROW.agent,
              extension: 'substrate',
              action,
              outcome: 'ok' as const,
              message: `Ran ${action}`,
            });
        }),
    );
    const AGENT_ROW: AgentRow = {
      agent: 'ivy',
      target: 'substrate',
      kind: 'agent',
      where: 'proj / us-central1 / cl / team-fleet',
      fleet: 'proj/us-central1/cl/team-fleet',
      state: 'running',
      state_kind: 'serving',
      you_can: ['view'],
      stage: 'Dev',
      extension: 'substrate',
      extension_label: 'Substrate',
    };
    testHubClient = createFakeHubClient({
      transport: 'http',
      listAgents: async () => ({ schema: 'agents-list/v1', rows: [GROUP_ROW, AGENT_ROW], notes: [] }),
      listAgentPanels: async () => ({
        schema: 'agent-panels/v1',
        agent: GROUP_ROW.agent,
        extension: 'substrate',
        panels: [{ extension: 'substrate', id: 'overview', title: 'Overview', placement: { mode: 'builder' } }],
        panel: null,
        notes: [],
      }),
      listAgentActions: async () => ({
        schema: 'agent-actions/v1',
        agent: GROUP_ROW.agent,
        actions: [
          {
            extension: 'substrate',
            id: 'new-agent',
            title: 'New agent',
            entry: 'builder',
            primary: true,
            destructive: false,
            result: 'state',
            presentation: { kind: 'route', route: 'new-agent' },
            params: [],
          },
          {
            extension: 'substrate',
            id: 'sync-fleet',
            title: 'Sync fleet',
            entry: 'builder',
            destructive: false,
            result: 'state',
            params: [],
          },
        ],
        notes: [],
      }),
      getAgentPanel: async () => ({
        schema: 'agent-panels/v1',
        agent: GROUP_ROW.agent,
        extension: 'substrate',
        panels: [],
        panel: { extension: 'substrate', id: 'overview', title: 'Overview', blocks: [] },
        notes: [],
      }),
      runAgentAction,
    });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const byAgent = new Map<string, readonly AgentRow[]>([[AGENT_ROW.agent, [AGENT_ROW]]]);

    render(
      <ThemeProvider>
        <PlatformQueryProvider client={testHubClient} queryClient={qc}>
          <UiStateProvider>
            <ExtensionHostProvider>
              <MemoryRouter initialEntries={['/extensions/substrate']}>
                <ExtensionEntrySurface
                  extension="substrate"
                  mode="builder"
                  embed={{
                    page: 'agents',
                    onPage: () => {},
                    extraTabs: [
                      {
                        key: 'agents',
                        title: 'Agents',
                        render: (scope) => (
                          <AllAgentsTable id="acc-test-ext-agents" title={ACC_EXT_AGENTS_TITLE} byAgent={byAgent} allowRegister={false} addAction={scope.add} onOpen={() => {}} />
                        ),
                      },
                    ],
                    frame: (parts) => (
                      <div>
                        {parts.more?.map((item) =>
                          'onSelect' in item ? (
                            <button key={item.id} type="button" disabled={item.disabled} onClick={item.onSelect}>
                              {item.label}
                            </button>
                          ) : null,
                        )}
                        {parts.children}
                      </div>
                    ),
                    empty: () => null,
                  }}
                />
              </MemoryRouter>
            </ExtensionHostProvider>
          </UiStateProvider>
        </PlatformQueryProvider>
      </ThemeProvider>,
    );

    const addBtn = await screen.findByRole('button', { name: 'New agent' });
    const syncBtn = await screen.findByRole('button', { name: 'Sync fleet' });
    expect(addBtn).not.toBeDisabled();

    fireEvent.click(syncBtn);
    await waitFor(() => {
      expect(addBtn).toBeDisabled();
    });
    fireEvent.click(addBtn);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(runAgentAction).toHaveBeenCalledTimes(1);

    finishAction?.();
    await waitFor(() => {
      expect(addBtn).not.toBeDisabled();
    });
  });
});
