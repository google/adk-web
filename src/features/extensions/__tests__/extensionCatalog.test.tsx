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

// The Extensions catalog's two sections, Installed and Others, and its cards (`ExtensionsDrawer.tsx`).
import React from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { ROUTES } from '../../../routes.ts';
import { keys } from '../../../platform/core/state.ts';
import { resetAccModeForTests } from '../../../platform/shared/mode.ts';
import { ExtensionHostProvider } from '../../../platform/extensions/index.ts';
import type { TopEntry } from '../../../platform/extensions/extensionEntries.ts';
import { ExtensionsDrawer } from '../ExtensionsDrawer.tsx';
import { HAS_OPTIONAL_MODULES } from '../../../hub/testing/index.ts';
import { ACC_EXT_DRAWER_CATALOG, ACC_EXT_DRAWER_INSTALLED } from '../../../copy.ts';

/** Substrate's entries as the session lists them: the hub's name for it is `substrate`, the catalog's `ax-substrate`. */
const SUBSTRATE: TopEntry[] = [
  { extension: 'substrate', label: 'Substrate', mode: 'manager', group: 'home' },
  { extension: 'substrate', label: 'Substrate', mode: 'builder', group: 'home', after: 'home' },
];

beforeEach(() => {
  resetAccModeForTests();
});

afterEach(() => {
  cleanup();
  resetAccModeForTests();
});

describe('The Extensions drawer keeps the two sections', () => {
  it.skipIf(!HAS_OPTIONAL_MODULES)('shows Installed then Others, every extension one card, Substrate included (`[extension details]` R1.3), and no pill row', () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, enabled: false, staleTime: Infinity } } });
    client.setQueryData(keys.apps, ['billing_assistant', 'support_agent']);
    client.setQueryData(['adk', 'nav', 'extension-entries'], SUBSTRATE);
    render(
      <QueryClientProvider client={client}>
        <ExtensionHostProvider>
          <ThemeProvider>
            <MemoryRouter initialEntries={[ROUTES.DEV_TOOLS_ADK_HOME]}>
              <ExtensionsDrawer open onClose={() => {}} />
            </MemoryRouter>
          </ThemeProvider>
        </ExtensionHostProvider>
      </QueryClientProvider>,
    );

    // The old Builder and Manager pill row and the fleet card stay gone: an extension's pages open from its page.
    expect(document.getElementById('adk-extensions-hub-fleet-entries')).toBeNull();
    expect(document.querySelector('[id^="adk-extensions-hub-fleet-card-"]')).toBeNull();
    const installed = screen.getByRole('region', { name: ACC_EXT_DRAWER_INSTALLED });
    expect(installed.querySelector('h3')?.textContent).toBe(ACC_EXT_DRAWER_INSTALLED);
    expect(installed.querySelector('[data-ext-card="ax-substrate"]')).toBeTruthy();
    const others = screen.getByRole('heading', { level: 3, name: ACC_EXT_DRAWER_CATALOG });
    expect(installed.compareDocumentPosition(others) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const otherCards = [...document.querySelectorAll('#adk-extensions-hub-board [data-ext-item]')];
    expect(otherCards.length).toBeGreaterThan(0);
    expect(otherCards.some((b) => b.hasAttribute('data-installed'))).toBe(false);
  });
});
