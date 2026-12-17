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
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import { UiStateProvider } from '../../../../contexts/UiStateContext.tsx';
import { ROUTES } from '../../../../routes.ts';
import {
  clearAgentsListCache,
  type AgentActionSpec,
  type AgentPanelsDoc,
  type AgentRow,
  type ExtensionBindingsDoc,
  type ExtensionListDoc,
  type ExtensionSettingsDoc,
  type ExtensionStatusDoc,
} from '../../../../hub/index.ts';
import { fixtureSession } from '../../../../hub/fixtureSeed.ts';
import { createFakeHubClient } from '../../../../hub/testing/createFakeHubClient.ts';
import {
  ACC_NAV_EXTENSIONS_ID,
  TopBarEnd,
} from '../../../../app/TopBarEnd.tsx';
import { resetHoverQuietForTests } from '../../../../ui/tooltip/hoverQuiet.ts';
import { ACC_NAV_EXTENSIONS_TOOLTIP } from '../../../../copy.ts';
import { resetAccModeForTests } from '../../../../platform/shared/mode.ts';
import {
  resetAccExtensionsDrawerStore,
  useExtensionsOpen,
} from '../../../../platform/extensions/drawerStore.ts';
import { ExtensionsHost } from '../../ExtensionsHost.tsx';
import { ExtensionHostProvider } from '../../../../platform/extensions/index.ts';
import {
  buildToolbarExtensions,
  summarizeExtensionsAttention,
} from '../extToolbarModel.ts';

import { PlatformQueryProvider, type HubClient } from '../../../../platform/query/index.ts';

let testHubClient: HubClient | undefined;
const Where: React.FC = () => {
  const loc = useLocation();
  const drawer = useExtensionsOpen();
  return (
    <>
      <output data-testid="where">{`${loc.pathname}${loc.search}`}</output>
      <output data-testid="drawer-open">{String(drawer)}</output>
    </>
  );
};

const SUBSTRATE_GROUP_ROW: AgentRow = {
  agent: 'team-fleet',
  target: 'substrate',
  kind: 'group',
  where: 'proj / us-central1 / cl / team-fleet',
  fleet: 'proj/us-central1/cl/team-fleet',
  state: '3 actors (1 awake)',
  state_kind: 'serving',
  attention: '2 approvals waiting',
  approvals_waiting: 2,
  you_can: ['view'],
  stage: 'Dev',
  extension: 'substrate',
  extension_label: 'Substrate',
};

const SUBSTRATE_ACTOR_ROW: AgentRow = {
  agent: 'alice-bot',
  target: 'substrate',
  kind: 'actor',
  where: 'proj / us-central1 / cl / team-fleet',
  fleet: 'proj/us-central1/cl/team-fleet',
  state: 'awake',
  state_kind: 'serving',
  approvals_waiting: 1,
  you_can: ['view'],
  stage: 'Dev',
  extension: 'substrate',
  extension_label: 'Substrate',
};

const DEFAULT_EXTENSIONS_LIST: ExtensionListDoc = {
  schema: 'extension-list/v1',
  extensions: [
    {
      name: 'agent-channels',
      scope: 'user',
      requires: null,
      description: 'Publish agents to Slack and Google Chat',
      commands: [{ name: 'hub.agent-channels.bindings', kind: 'add', description: 'Bindings' }],
    },
    {
      name: 'substrate',
      scope: 'user',
      requires: null,
      description: 'Sandboxed actor pools',
      commands: [
        { name: 'hub.substrate.actions', kind: 'add', description: 'Actions' },
        { name: 'hub.substrate.panels', kind: 'add', description: 'Panels' },
      ],
    },
    {
      name: 'claude',
      scope: 'user',
      requires: null,
      description: 'Claude framework integration',
      commands: [],
    },
  ],
  repos: [],
  conflicts: [],
  incompatible: [],
  notes: [],
};

function setupMockHub(overrides: {
  sessionHooks?: Record<string, string[]>;
  sessionEntries?: Array<{ extension: string; label: string; mode: 'builder' | 'manager'; placement: { group: string } }>;
  rows?: AgentRow[];
  extensionsList?: ExtensionListDoc;
  getStatus?: (ext: string) => Promise<ExtensionStatusDoc>;
  listPanels?: (agent: string) => Promise<AgentPanelsDoc>;
  listBindings?: (ext: string) => Promise<ExtensionBindingsDoc>;
  listActions?: (agent: string) => Promise<{ schema: 'agent-actions/v1'; agent: string; actions: AgentActionSpec[]; notes: string[] }>;
  runAction?: (agent: string, action: string) => Promise<{ schema: 'agent-action-result/v1'; agent: string; extension: string | null; action: string; outcome: 'ok' | 'failed'; message: string }>;
} = {}) {
  const spies = {
    getExtensionStatus: vi.fn(
      overrides.getStatus ??
        (async (ext: string): Promise<ExtensionStatusDoc> => ({
          schema: 'extension-status/v1',
          extension: ext,
          items: [],
          notes: [],
        })),
    ),
    getExtensionSettings: vi.fn(
      async (ext: string): Promise<ExtensionSettingsDoc> => ({
        schema: 'extension-settings/v1',
        extension: ext,
        settings: [],
        notes: [],
      }),
    ),
    listExtensionBindings: vi.fn(
      overrides.listBindings ??
        (async (ext: string): Promise<ExtensionBindingsDoc> => ({
          schema: 'extension-bindings/v1',
          extension: ext,
          applies_to: ext === 'agent-channels' ? 'binds' : ext === 'substrate' ? 'owns' : 'all',
          bindings: [],
          notes: [],
        })),
    ),
    listAgentPanels: vi.fn(
      overrides.listPanels ??
        (async (agent: string): Promise<AgentPanelsDoc> => ({
          schema: 'agent-panels/v1',
          agent,
          extension: null,
          panels: [],
          panel: null,
          notes: [],
        })),
    ),
    listAgentActions: vi.fn(
      overrides.listActions ??
        (async (agent: string) => ({
          schema: 'agent-actions/v1' as const,
          agent,
          actions: [],
          notes: [],
        })),
    ),
    runAgentAction: vi.fn(
      overrides.runAction ??
        (async (agent: string, action: string) => ({
          schema: 'agent-action-result/v1' as const,
          agent,
          extension: 'substrate',
          action,
          outcome: 'ok' as const,
          message: `Ran ${action}`,
        })),
    ),
  };

  const sessionHooks = overrides.sessionHooks ?? {
    'agent-channels': ['bindings'],
    substrate: ['agents.list', 'panels', 'actions'],
    claude: ['agents.list'],
  };
  const sessionEntries = overrides.sessionEntries ?? [
    { extension: 'substrate', label: 'Substrate', mode: 'builder', placement: { group: 'home' } },
    { extension: 'substrate', label: 'Substrate', mode: 'manager', placement: { group: 'home' } },
  ];

  const client = createFakeHubClient({
    transport: 'http',
    getSession: async () => ({
      ...(await fixtureSession()),
      extension_hooks: sessionHooks,
      extension_entries: sessionEntries,
    }),
    listAgents: async () => ({
      schema: 'agents-list/v1',
      rows: overrides.rows ?? [SUBSTRATE_GROUP_ROW, SUBSTRATE_ACTOR_ROW],
      notes: [],
    }),
    listExtensions: async () => overrides.extensionsList ?? DEFAULT_EXTENSIONS_LIST,
    getExtensionStatus: (ext) => spies.getExtensionStatus(ext),
    getExtensionSettings: (ext) => spies.getExtensionSettings(ext),
    listExtensionBindings: (ext) => spies.listExtensionBindings(ext),
    listAgentPanels: (agent) => spies.listAgentPanels(agent),
    listAgentActions: (agent) => spies.listAgentActions(agent),
    runAgentAction: (agent, action) => spies.runAgentAction(agent, action),
  });
  testHubClient = client;
  return spies;
}

function renderTopBar(route: string = ROUTES.DEV_TOOLS_ADK_HOME) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <PlatformQueryProvider client={testHubClient} queryClient={queryClient}>
      <ExtensionHostProvider>
        <ThemeProvider>
          <UiStateProvider>
            <MemoryRouter initialEntries={[route]}>
              <Where />
              <TopBarEnd />
              <ExtensionsHost />
            </MemoryRouter>
          </UiStateProvider>
        </ThemeProvider>
      </ExtensionHostProvider>
    </PlatformQueryProvider>,
  );
}

beforeEach(() => {
  window.localStorage.clear();
  clearAgentsListCache();
  resetAccExtensionsDrawerStore();
  resetAccModeForTests();
  resetHoverQuietForTests();
});

afterEach(() => {
  cleanup();
  testHubClient = undefined;
});

describe('Drawer-first top-bar extension trigger and Across your fleet section', () => {
  it('keeps #acc-nav-extensions as the sole extension button in the top bar with attention badge and tooltip, zero mount-time hook calls', async () => {
    const spies = setupMockHub();
    renderTopBar();

    // The one alert badge (`AlertBadge`) on the drawer entry point: Substrate is not pinned, so its count shows here (R3.4).
    await waitFor(() => {
      expect(document.getElementById(ACC_NAV_EXTENSIONS_ID)?.closest('span')?.querySelector('[data-acc-alert-badge]')?.textContent).toBe('2');
    });

    // No separate per-extension toolbar pill buttons in the top bar.
    expect(document.getElementById('acc-ext-toolbar-substrate')).toBeNull();
    expect(document.getElementById('acc-ext-toolbar-agent-channels')).toBeNull();

    const widgetsBtn = document.getElementById(ACC_NAV_EXTENSIONS_ID)!;
    fireEvent.mouseEnter(widgetsBtn);
    expect(screen.getByRole('tooltip').textContent).toBe('Extensions: 2 waiting on Substrate');
    fireEvent.mouseLeave(widgetsBtn);

    expect(spies.getExtensionStatus).not.toHaveBeenCalled();
    expect(spies.getExtensionSettings).not.toHaveBeenCalled();
    expect(spies.listAgentActions).not.toHaveBeenCalled();
    expect(spies.listAgentPanels).not.toHaveBeenCalled();
    expect(spies.listExtensionBindings).not.toHaveBeenCalled();
  });

  it('counts a flag with no waiting number as one alert, and shows the default tooltip when idle', async () => {
    setupMockHub({
      rows: [{ ...SUBSTRATE_GROUP_ROW, approvals_waiting: 0, attention: '1 actor stuck' }],
    });
    renderTopBar();

    // One badge everywhere (R3.2): a flag with no number counts one, never a separate dot.
    await waitFor(() =>
      expect(document.getElementById(ACC_NAV_EXTENSIONS_ID)?.closest('span')?.querySelector('[data-acc-alert-badge]')?.textContent).toBe('1'),
    );
    expect(document.querySelector('[data-acc-ext-dot]')).toBeNull();
    const widgetsBtn = document.getElementById(ACC_NAV_EXTENSIONS_ID)!;
    fireEvent.mouseEnter(widgetsBtn);
    expect(screen.getByRole('tooltip').textContent).toBe('Extensions: Substrate (1 actor stuck)');
    fireEvent.mouseLeave(widgetsBtn);

    cleanup();
    setupMockHub({
      rows: [{ ...SUBSTRATE_GROUP_ROW, approvals_waiting: 0, attention: undefined }],
    });
    renderTopBar();
    await waitFor(() => expect(document.getElementById(ACC_NAV_EXTENSIONS_ID)).toBeTruthy());
    await waitFor(() => {
      fireEvent.mouseEnter(document.getElementById(ACC_NAV_EXTENSIONS_ID)!);
      expect(screen.getByRole('tooltip').textContent).toBe(ACC_NAV_EXTENSIONS_TOOLTIP);
    });
  });

  it('pure helpers summarize attention, group status items, prioritize actions up to 5, and resolve menu reach', () => {
    expect(
      summarizeExtensionsAttention([
        { displayName: 'Agent Channels', badgeCount: 0, attentionLevel: 'ok', attentionReason: null },
        { displayName: 'Substrate', badgeCount: 2, attentionLevel: 'warn', attentionReason: '2 approvals waiting' },
      ]),
    ).toEqual({
      badgeCount: 2,
      attentionLevel: 'warn',
      sources: ['Substrate'],
      attentionReason: '2 approvals waiting',
    });

    const [subItem] = buildToolbarExtensions({
      declaredHooks: null,
      entries: [],
      unread: [],
      hubExtensions: [],
      storeExtensions: [],
      mode: 'builder',
      agentRows: [
        SUBSTRATE_GROUP_ROW,
        { ...SUBSTRATE_ACTOR_ROW, agent: 'z-idle', state: 'idle', state_kind: 'inactive', approvals_waiting: 0 },
        { ...SUBSTRATE_ACTOR_ROW, agent: 'b-awake', state: 'awake', state_kind: 'serving', approvals_waiting: 0 },
        { ...SUBSTRATE_ACTOR_ROW, agent: 'a-idle', state: 'idle', state_kind: 'inactive', approvals_waiting: 0 },
        { ...SUBSTRATE_ACTOR_ROW, agent: 'c-attn', state: 'idle', state_kind: 'inactive', attention: 'stuck', approvals_waiting: 0 },
        { ...SUBSTRATE_ACTOR_ROW, agent: 'd-err', state: 'error', state_kind: 'failed', attention: 'crashed', approvals_waiting: 0 },
      ],
    });
    expect(subItem.knownAgentDetails.map((a) => a.agent)).toEqual([
      'd-err',
      'c-attn',
      'b-awake',
      'a-idle',
      'z-idle',
    ]);
  });
});
