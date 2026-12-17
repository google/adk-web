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
import { afterEach, describe, expect, it } from 'vitest';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { ROUTES } from '../../../routes.ts';
import { extensionTabRoute } from '../../../platform/extensions/routes.ts';
import { navModelFor, navItems } from '../../navigation/navModel.ts';
import { extensionModulesFor } from '../testing/nav.ts';
import {
  getAccExtensionsDrawerState,
  resetAccExtensionsDrawerStore,
} from '../../../platform/extensions/drawerStore.ts';
import {
  ExtensionHostProvider,
  createExtensionHost,
  type ExtensionHost,
} from '../../../platform/extensions/index.ts';
import { ExtensionsPage } from '../ExtensionsHubView.tsx';

import { PlatformQueryProvider, type HubClient } from '../../../platform/query/index.ts';
import { HAS_OPTIONAL_MODULES } from '../../../hub/testing/index.ts';

let testHubClient: HubClient | undefined;
const Where: React.FC = () => {
  const l = useLocation();
  return <output data-testid="where">{l.pathname + l.search}</output>;
};

function renderWithProviders(
  ui: React.ReactElement,
  initialEntry = '/agents/billing_assistant/extensions',
  host: ExtensionHost = createExtensionHost(),
) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, enabled: false, staleTime: Infinity } },
  });
  return {
    host,
    ...render(
      <PlatformQueryProvider client={testHubClient} queryClient={client}>
        <ExtensionHostProvider host={host}>
          <ThemeProvider>
            <MemoryRouter initialEntries={[initialEntry]}>
              {ui}
              <Where />
            </MemoryRouter>
          </ThemeProvider>
        </ExtensionHostProvider>
      </PlatformQueryProvider>,
    ),
  };
}

afterEach(() => {
  cleanup();
  resetAccExtensionsDrawerStore();
  testHubClient = undefined;
});

describe('ACC Extensions architecture & navigation slots', () => {
  it.skipIf(!HAS_OPTIONAL_MODULES)('contributes agent-level 1P Channels and AX Substrate slots when enabled, and no top-level row (Extensions live in Settings)', () => {
    const extModules = extensionModulesFor();
    expect(extModules.map((m) => m.id)).toEqual(['channels', 'substrate']);

    const topNav = navModelFor({
      path: ROUTES.DEV_TOOLS_ADK_HOME,
      app: '',
      localApps: ['billing_assistant'],
      extensionModules: extModules,
    });
    expect(navItems(topNav).map((i) => i.id)).toEqual(['home', 'agent:billing_assistant']);

    // An agent's extension tabs sit in the lifecycle group each names; there is no Extensions group or Hub row.
    const agentNav = navModelFor({
      path: extensionTabRoute('agent-channels', 'channels'),
      app: 'billing_assistant',
      localApps: ['billing_assistant'],
      extensionModules: extModules,
    });
    expect(agentNav.level).toBe('agent');
    expect(navItems(agentNav).map((i) => i.id)).toEqual([
      'overview',
      'playground',
      'eval-runs',
      'datasets',
      'deployments',
      'channels',
      'traces',
      'monitoring',
      'substrate',
    ]);
    expect(agentNav.blocks.map((b) => (b.kind === 'group' ? b.label : b.kind))).toEqual([
      'header',
      null,
      'Build',
      'Evaluate',
      'Ship',
      'Operate',
    ]);
    expect(navItems(agentNav).find((i) => i.id === 'channels')?.selected).toBe(true);
    // Each extension row names the extension that added it; ACC's own rows name none.
    const items = navItems(agentNav);
    expect(items.find((i) => i.id === 'substrate')?.source).toBe('AX Substrate');
    expect(items.find((i) => i.id === 'playground')?.source).toBeUndefined();
  });

  it.skipIf(!HAS_OPTIONAL_MODULES)('removes an extension slot from the ADLC nav when disabled', () => {
    const host = createExtensionHost();
    host.toggleExtension('agent-channels', false);
    const extModules = extensionModulesFor(host.getState().extensions);
    expect(extModules.map((m) => m.id)).toEqual(['substrate']);
  });
});

describe('/extensions fallback redirect', () => {
  const routes = (
    <Routes>
      <Route path={ROUTES.DEV_TOOLS_ADK_EXTENSIONS} element={<ExtensionsPage />} />
      <Route path="*" element={null} />
    </Routes>
  );

  it('opens the Extensions drawer and navigates to Home for /extensions', () => {
    renderWithProviders(routes, ROUTES.DEV_TOOLS_ADK_EXTENSIONS);
    expect(screen.getByTestId('where').textContent).toBe(ROUTES.DEV_TOOLS_ADK_HOME);
    expect(getAccExtensionsDrawerState().open).toBe(true);
  });

  it('deep-links ?ext=<id> directly to the extension details page without opening the drawer', () => {
    renderWithProviders(routes, `${ROUTES.DEV_TOOLS_ADK_EXTENSIONS}?ext=harbor`);
    expect(screen.getByTestId('where').textContent).toBe(`${ROUTES.DEV_TOOLS_ADK_EXTENSIONS}/harbor`);
    expect(getAccExtensionsDrawerState().open).toBe(false);
  });
});
