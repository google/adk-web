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

// Extensions UX alignment tests (the extension grid and modal, the remove toast, agent availability,
// sample_agent and scale).
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { ROUTES } from '../../../routes.ts';
import { type ExtensionSummary } from '../../../hub/index.ts';
import { createFakeHubClient, HAS_OPTIONAL_MODULES } from '../../../hub/testing/index.ts';
import { PlatformQueryProvider, type HubClient } from '../../../platform/query/index.ts';
import { setAgentsListForTests } from '../../../platform/fleet/useHubAgents.ts';
import { keys } from '../../../platform/core/state.ts';
import { resetAccModeForTests, setAccHostOverride, setAccMode } from '../../../platform/shared/mode.ts';
import { ExtensionsDrawer } from '../ExtensionsDrawer.tsx';
import { installedCardSubtext } from '../ExtensionCards.tsx';
import { marketEntries, stageOf } from '../../../platform/extensions/marketplace.ts';
import {
  ExtensionHostProvider,
  createExtensionHost,
  type ExtensionHost,
} from '../../../platform/extensions/index.ts';
import { sourceFromCommand, tierForSource } from '../../../platform/extensions/trust.ts';
import { ACC_EXT_DRAWER_INSTALLED, ACC_NAV_EXTENSIONS_FOOT } from '../../../copy.ts';

let testHubClient: HubClient = createFakeHubClient();

function renderAt(
  ui: React.ReactElement,
  initialEntry: string = ROUTES.DEV_TOOLS_ADK_HOME,
  apps: string[] = ['billing_assistant', 'incident_responder', 'support_agent'],
  host: ExtensionHost = createExtensionHost(),
) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, enabled: false, staleTime: Infinity } },
  });
  client.setQueryData(keys.apps, apps);
  // The client never fetches, so the shared agents list holds no rows either.
  setAgentsListForTests({ schema: 'agents-list/v1', rows: [] }, { client: testHubClient, queryClient: client });
  return render(
    <PlatformQueryProvider client={testHubClient} queryClient={client}>
      <ExtensionHostProvider host={host}>
        <ThemeProvider>
          <MemoryRouter initialEntries={[initialEntry]}>{ui}</MemoryRouter>
        </ThemeProvider>
      </ExtensionHostProvider>
    </PlatformQueryProvider>,
  );
}

beforeEach(() => {
  testHubClient = createFakeHubClient();
  resetAccModeForTests();
});

afterEach(() => {
  cleanup();
  testHubClient = createFakeHubClient();
  resetAccModeForTests();
});

describe('Extension agent scoping', () => {
  it('keeps a user-scoped extension when a remove names one project', () => {
    const spec = {
      id: 'partner-ext',
      name: 'partner-ext',
      displayName: 'Partner Ext',
      version: '1.0.0',
      tier: 'partner' as const,
      manifest: { schema: 'agents-cli-extension/v1alpha1' as const, name: 'partner-ext' },
      packageSource: 'pypi:partner-ext',
      description: 'Partner ext',
      icon: 'extension',
      installed: true,
      enabled: true,
      renderMode: 'a2ui' as const,
      scope: 'user' as const,
      extensionRoot: '~/.config/agents-cli/extensions/partner-ext',
      tabKind: 'bundle' as const,
      readCommands: [],
      writeCommands: [],
      commands: {},
      tabs: [],
      cliCommands: [],
      overrides: {},
      installs: [{ name: 'partner-ext', source: 'pypi:partner-ext', ref: '1.0.0', sha: '0'.repeat(40), scope: 'user' as const }],
      manifestYaml: '',
    };
    const host = createExtensionHost({ initialExtensions: [spec] });
    expect(host.removeExtension('partner-ext', 'billing_assistant')).toBeNull();
    expect(host.getState().extensions.find((e) => e.id === 'partner-ext')?.installed).toBe(true);
  });
});

describe('Marketplace trust verification and drawer behavior', () => {
  it('includes public ADK catalog entry and allows trust verification without fake 3P catalogs', () => {
    const entries = marketEntries({
      specs: [],
      hub: [],
      apps: ['billing_assistant'],
      adkAgents: ['billing_assistant'],
    });
    expect(entries.find((e) => e.id === 'adk')).toBeTruthy();
    expect(tierForSource('google/adk-recipes#sample')).toBe('1p');
    expect(sourceFromCommand('agents-cli extension add harbor --global')).toBe('harbor');
    expect(stageOf(entries.find((e) => e.id === 'adk')!)).toBe('build');
  });

  it('filters the drawer catalog with its fluid search ([extensions drawer])', () => {
    const telemetrySpec = {
      id: 'acme-telemetry',
      name: 'acme-telemetry',
      displayName: 'Acme Telemetry',
      version: '1.0.0',
      tier: 'partner' as const,
      manifest: { schema: 'agents-cli-extension/v1alpha1' as const, name: 'acme-telemetry' },
      packageSource: 'pypi:acme-telemetry',
      description: 'Send traces to Acme Telemetry',
      icon: 'extension',
      installed: true,
      enabled: true,
      renderMode: 'a2ui' as const,
      scope: 'user' as const,
      extensionRoot: '~/.config/agents-cli/extensions/acme-telemetry',
      tabKind: 'bundle' as const,
      readCommands: [],
      writeCommands: [],
      commands: {},
      tabs: [],
      cliCommands: [],
      overrides: {},
      installs: [{ name: 'acme-telemetry', source: 'pypi:acme-telemetry', ref: '1.0.0', sha: '0'.repeat(40), scope: 'user' as const }],
      manifestYaml: '',
    };
    const linterSpec = {
      ...telemetrySpec,
      id: 'example-linter',
      name: 'example-linter',
      displayName: 'Example Linter',
      packageSource: 'pypi:example-linter',
      description: 'Check prompts with Example Linter',
      installs: [{ name: 'example-linter', source: 'pypi:example-linter', ref: '1.0.0', sha: '1'.repeat(40), scope: 'user' as const }],
    };
    const host = createExtensionHost({ initialExtensions: [telemetrySpec, linterSpec] });
    renderAt(<ExtensionsDrawer open onClose={() => {}} />, ROUTES.DEV_TOOLS_ADK_HOME, ['billing_assistant'], host);

    const drawer = screen.getByRole('dialog', { name: ACC_NAV_EXTENSIONS_FOOT });
    expect(drawer.id).toBe('acc-extensions-drawer');
    expect(drawer.getAttribute('data-ui-sheet')).toBe('right');
    // One level: no Back, no footer, no details view.
    expect(document.getElementById('acc-extensions-drawer-back')).toBeNull();
    expect(document.getElementById('adk-extensions-hub-dialog')).toBeNull();

    const searchInput = document.getElementById('adk-extensions-hub-search') as HTMLInputElement;
    expect(searchInput.closest('label')?.className).toContain('w-full');
    fireEvent.change(searchInput, { target: { value: 'Telemetry' } });
    const cardIds = [...drawer.querySelectorAll('[data-ext-card]')].map((el) => el.getAttribute('data-ext-card'));
    expect(cardIds).toContain('acme-telemetry');
    expect(cardIds).not.toContain('example-linter');
  });

  it('hides the + install control and pins nothing it cannot change on a remote host (#789)', async () => {
    window.localStorage.clear();
    setAccMode('builder');
    setAccHostOverride('remote');
    const baseClient = createFakeHubClient();
    testHubClient = createFakeHubClient({
      transport: 'http',
      getSession: async (signal) => ({
        ...(await baseClient.getSession(signal)),
        host: 'remote',
        signed_in: true,
        email: 'ana@example.com',
        capabilities: { cloud_writes: false, terminal: false, extension_actions: ['agent-channels'] },
      }),
      listExtensions: async () => ({
        schema: 'extension-list/v1',
        extensions: [
          {
            name: 'agent-channels',
            description: 'Publish agents to Slack and Google Chat',
            scope: 'user',
            requires: null,
            commands: [],
          } as ExtensionSummary,
        ],
        repos: [],
        conflicts: [],
        incompatible: [],
      }),
    });
    try {
      renderAt(<ExtensionsDrawer open onClose={() => {}} />, ROUTES.DEV_TOOLS_ADK_HOME);
      await waitFor(() => expect(document.getElementById('adk-extensions-hub-item-agent-channels')).toBeTruthy());
      expect(document.querySelector('[id^="adk-extensions-hub-install-"]')).toBeNull();
      expect(document.getElementById('adk-extensions-hub-item-agent-channels-more')).toBeNull();
    } finally {
      window.localStorage.clear();
    }
  });

  it.skipIf(!HAS_OPTIONAL_MODULES)('draws every installed extension as one ExtensionCard in Installed, Substrate and bound extensions included (decision 1), without unhooked status errors', async () => {
    const getStatus = vi.fn(async (extension: string) => ({
      schema: 'extension-status/v1' as const,
      extension,
      items: [],
      notes: [],
    }));
    const baseClient = createFakeHubClient();
    const drawerHub = createFakeHubClient({
      transport: 'http',
      getSession: async (signal) => ({
        ...(await baseClient.getSession(signal)),
        extension_entries: [
          { extension: 'substrate', label: 'Substrate', mode: 'builder', placement: { group: 'home' } },
        ],
        // No `status` hook declared on substrate, matching cli/extensions/substrate/agents-cli-extension.yaml.
        extension_hooks: { substrate: ['agents.list', 'actions', 'panels'], 'agent-channels': ['bindings'] },
      }),
      listExtensions: async () => ({
        schema: 'extension-list/v1',
        extensions: [
          {
            name: 'substrate',
            description: 'Sandboxed actor pools',
            scope: 'user',
            requires: null,
            commands: [{ name: 'hub.substrate.actions', kind: 'add', description: 'Actions' }],
          },
          {
            name: 'agent-channels',
            description: 'Channels',
            scope: 'user',
            requires: null,
            commands: [{ name: 'hub.agent-channels.bindings', kind: 'add', description: 'Bindings' }],
          },
        ],
        repos: [],
        conflicts: [],
        incompatible: [],
        notes: [],
      }),
      getExtensionStatus: getStatus,
    });

    try {
      render(
        <PlatformQueryProvider client={drawerHub} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <ExtensionHostProvider>
            <ThemeProvider>
              <MemoryRouter initialEntries={[ROUTES.DEV_TOOLS_ADK_HOME]}>
                <ExtensionsDrawer open onClose={() => {}} />
              </MemoryRouter>
            </ThemeProvider>
          </ExtensionHostProvider>
        </PlatformQueryProvider>,
      );
      await waitFor(() => expect(document.getElementById('adk-extensions-hub-item-ax-substrate')).toBeTruthy());
      const installed = document.getElementById('adk-extensions-hub-installed-board')!;
      expect(installed.querySelector('[data-ext-card="ax-substrate"] [data-ext-item]')).toBeTruthy();
      expect(installed.querySelector('[data-ext-card="agent-channels"] [data-ext-item]')).toBeTruthy();
      expect(screen.getByRole('heading', { name: ACC_EXT_DRAWER_INSTALLED })).toBeTruthy();
      // The rich fleet and bound cards left the drawer.
      expect(document.getElementById('adk-extensions-hub-fleet')).toBeNull();
      expect(document.querySelector('[id^="adk-extensions-hub-fleet-card-"]')).toBeNull();
      expect(getStatus).not.toHaveBeenCalled();
      expect(screen.queryByText(/Could not read extension status/)).toBeNull();
      // A binds extension card subtext never claims "On every agent".
      const bindsEntry = marketEntries({
        specs: [],
        hub: [
          {
            name: 'agent-channels',
            description: 'Channels',
            scope: 'user',
            requires: null,
            commands: [{ name: 'hub.agent-channels.bindings', kind: 'add', description: 'Bindings' }],
          },
        ],
        apps: ['github'],
        adkAgents: ['github'],
        boundExtensions: new Set(['agent-channels']),
      }).find((e) => e.id === 'agent-channels')!;
      expect(installedCardSubtext(bindsEntry)).toBe('Per agent, Channels');
    } finally {
      window.localStorage.clear();
    }
  });
});
