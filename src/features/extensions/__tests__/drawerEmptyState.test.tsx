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
import { MemoryRouter } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';

vi.mock('../../../platform/optionalAssets.ts', () => ({
  OPTIONAL_CATALOG_FILES: {},
  OPTIONAL_HERO_FILES: {},
  OPTIONAL_LOGO_FILES: {},
  OPTIONAL_EXTENSION_MANIFESTS: {},
  OPTIONAL_EXTENSION_PROJECT_RECORDS: {},
  OPTIONAL_COMMAND_FILES: {},
  OPTIONAL_TRACE_FILES: {},
  OPTIONAL_TRACE_EVAL: null,
}));

import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { ROUTES } from '../../../routes.ts';
import type { ExtensionListDoc } from '../../../hub/index.ts';
import { createFakeHubClient } from '../../../hub/testing/index.ts';
import { PlatformQueryProvider, type HubClient } from '../../../platform/query/index.ts';
import { setAgentsListForTests } from '../../../platform/fleet/useHubAgents.ts';
import { keys } from '../../../platform/core/state.ts';
import { resetAccModeForTests, setAccHostOverride, setAccMode } from '../../../platform/shared/mode.ts';
import { ExtensionHostProvider, createExtensionHost, type ExtensionHost } from '../../../platform/extensions/index.ts';
import type { ExtensionSpec } from '../../../platform/extensions/spec.ts';
import { emptyStateTreatment } from '../../../sdk/patterns/empty-state/treatment.ts';
import { checkTreatment } from '../../../sdk/testing/treatment.ts';
import { ExtensionsDrawer } from '../ExtensionsDrawer.tsx';
import {
  ACC_EMPTY_REFRESH,
  ACC_EXT_ADD,
  ACC_EXT_DRAWER_ADD_COMMAND,
  ACC_EXT_DRAWER_EMPTY_BODY_LOCAL,
  ACC_EXT_DRAWER_EMPTY_BODY_REMOTE,
  ACC_EXT_DRAWER_EMPTY_TITLE,
  ACC_PAGE_ABOUT_DONE,
  ADK_EXT_MARKET_NO_MATCH,
} from '../../../copy.ts';

const EMPTY_LIST_DOC: ExtensionListDoc = {
  schema: 'extension-list/v1',
  extensions: [],
  repos: [],
  conflicts: [],
  incompatible: [],
};

function makeSpec(id: string, displayName: string): ExtensionSpec {
  return {
    id,
    name: id,
    displayName,
    version: '1.0.0',
    tier: 'partner',
    manifest: { schema: 'agents-cli-extension/v1alpha1', name: id },
    packageSource: `pypi:${id}`,
    description: `${displayName} extension`,
    icon: 'extension',
    installed: true,
    enabled: true,
    renderMode: 'a2ui',
    scope: 'user',
    extensionRoot: `~/.config/agents-cli/extensions/${id}`,
    tabKind: 'bundle',
    readCommands: [],
    writeCommands: [],
    commands: {},
    tabs: [],
    cliCommands: [],
    overrides: {},
    installs: [{ name: id, source: `pypi:${id}`, ref: '1.0.0', sha: '0'.repeat(40), scope: 'user' }],
    manifestYaml: '',
  };
}

function renderDrawer(client: HubClient, host: ExtensionHost = createExtensionHost({ initialExtensions: [] })) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, enabled: false, staleTime: Infinity } },
  });
  queryClient.setQueryData(keys.apps, ['billing_assistant']);
  setAgentsListForTests({ schema: 'agents-list/v1', rows: [] }, { client, queryClient });
  return render(
    <PlatformQueryProvider client={client} queryClient={queryClient}>
      <ExtensionHostProvider host={host}>
        <ThemeProvider>
          <MemoryRouter initialEntries={[ROUTES.DEV_TOOLS_ADK_HOME]}>
            <ExtensionsDrawer open onClose={() => {}} />
          </MemoryRouter>
        </ThemeProvider>
      </ExtensionHostProvider>
    </PlatformQueryProvider>,
  );
}

beforeEach(() => {
  window.localStorage.clear();
  resetAccModeForTests();
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  resetAccModeForTests();
});

describe('ExtensionsDrawer zero state', () => {
  it('shows the local zero-state lockup, opens the Add extension CLI dialog, and refetches on Done', async () => {
    let installed = false;
    const listExtensions = vi.fn(async (): Promise<ExtensionListDoc> =>
      installed
        ? {
            schema: 'extension-list/v1',
            extensions: [
              {
                name: 'acme-tools',
                description: 'Custom tools extension',
                scope: 'user',
                requires: null,
                commands: [],
              },
            ],
            repos: [],
            conflicts: [],
            incompatible: [],
          }
        : EMPTY_LIST_DOC,
    );
    const client = createFakeHubClient({ transport: 'http', listExtensions });
    renderDrawer(client);

    await waitFor(() => expect(document.getElementById('adk-extensions-hub-empty')).toBeTruthy());
    expect(document.getElementById('adk-extensions-hub-search')).toBeNull();
    expect(document.getElementById('adk-extensions-hub-no-match')).toBeNull();

    const emptyEl = document.getElementById('adk-extensions-hub-empty')!;
    expect(emptyEl.getAttribute('data-acc-empty')).toBe('section');
    expect(emptyEl.querySelector('svg')?.getAttribute('data-acc-scene')).toBe('extensions');
    expect(emptyEl.textContent).toContain(ACC_EXT_DRAWER_EMPTY_TITLE);
    expect(emptyEl.textContent).toContain(ACC_EXT_DRAWER_EMPTY_BODY_LOCAL);
    expect(checkTreatment(emptyEl.parentElement!, emptyStateTreatment).failures).toEqual([]);

    const addBtn = screen.getByRole('button', { name: ACC_EXT_ADD });
    fireEvent.click(addBtn);

    await waitFor(() => expect(document.getElementById('adk-extensions-hub-add-cli')).toBeTruthy());
    expect(document.getElementById('adk-extensions-hub-add-cli-command')?.textContent).toBe(ACC_EXT_DRAWER_ADD_COMMAND);

    installed = true;
    fireEvent.click(screen.getByRole('button', { name: ACC_PAGE_ABOUT_DONE }));

    await waitFor(() => expect(document.getElementById('adk-extensions-hub-add-cli')).toBeNull());
    await waitFor(() => expect(document.getElementById('adk-extensions-hub-item-acme-tools')).toBeTruthy());
    expect(listExtensions).toHaveBeenCalledTimes(2);
    expect(document.getElementById('adk-extensions-hub-search')).toBeTruthy();
    expect(document.getElementById('adk-extensions-hub-empty')).toBeNull();
  });

  it('shows the remote zero-state lockup with Refresh and refetches on click', async () => {
    setAccMode('builder');
    setAccHostOverride('remote');
    const baseClient = createFakeHubClient();
    const listExtensions = vi.fn(async () => EMPTY_LIST_DOC);
    const client = createFakeHubClient({
      transport: 'http',
      getSession: async (signal) => ({
        ...(await baseClient.getSession(signal)),
        host: 'remote',
        signed_in: true,
        email: 'ana@example.com',
        capabilities: { cloud_writes: false, terminal: false },
      }),
      listExtensions,
    });
    renderDrawer(client);

    await waitFor(() => expect(document.getElementById('adk-extensions-hub-empty')).toBeTruthy());
    expect(document.getElementById('adk-extensions-hub-search')).toBeNull();
    const emptyEl = document.getElementById('adk-extensions-hub-empty')!;
    expect(emptyEl.textContent).toContain(ACC_EXT_DRAWER_EMPTY_BODY_REMOTE);
    expect(screen.queryByRole('button', { name: ACC_EXT_ADD })).toBeNull();

    const refreshBtn = screen.getByRole('button', { name: ACC_EMPTY_REFRESH });
    fireEvent.click(refreshBtn);

    await waitFor(() => expect(listExtensions).toHaveBeenCalledTimes(2));
  });

  it('renders loading while listExtensions is pending and avoids flashing the empty state', async () => {
    let resolveList!: (doc: ExtensionListDoc) => void;
    const pendingList = new Promise<ExtensionListDoc>((resolve) => {
      resolveList = resolve;
    });
    const client = createFakeHubClient({
      transport: 'http',
      listExtensions: () => pendingList,
    });
    renderDrawer(client);

    const loadingSurface = document.querySelector(
      '[data-async-surface="adk-extensions-hub-surface"][data-async-state="loading"]',
    );
    expect(loadingSurface).toBeTruthy();
    expect(document.getElementById('adk-extensions-hub-empty')).toBeNull();

    resolveList(EMPTY_LIST_DOC);
    await waitFor(() => expect(document.getElementById('adk-extensions-hub-empty')).toBeTruthy());
  });

  it('renders ErrorState when listExtensions rejects on an HTTP hub', async () => {
    const client = createFakeHubClient({
      transport: 'http',
      listExtensions: async () => {
        throw new Error('hub down');
      },
    });
    renderDrawer(client);

    await waitFor(() => expect(document.getElementById('adk-extensions-hub-surface-error')).toBeTruthy());
    expect(document.getElementById('adk-extensions-hub-empty')).toBeNull();
  });

  it('keeps search visible and renders No extensions match when entries exist', () => {
    const client = createFakeHubClient();
    const host = createExtensionHost({ initialExtensions: [makeSpec('acme-tools', 'Acme Tools')] });
    renderDrawer(client, host);

    const searchInput = document.getElementById('adk-extensions-hub-search') as HTMLInputElement;
    expect(searchInput).toBeTruthy();
    fireEvent.change(searchInput, { target: { value: 'zzz-does-not-match' } });

    expect(document.getElementById('adk-extensions-hub-no-match')?.textContent).toBe(ADK_EXT_MARKET_NO_MATCH);
    expect(document.getElementById('adk-extensions-hub-empty')).toBeNull();
  });
});
