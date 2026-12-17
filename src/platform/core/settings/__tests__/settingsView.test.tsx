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

// Extensions (`/extensions`) opens the right-hand Extensions drawer and redirects to landing; Theme lives in `AccSettingsMenu`.
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ROUTES } from '../../../../routes.ts';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import { SettingsMenu } from '../../../../app/SettingsMenu.tsx';
import { ExtensionHostProvider } from '../../../extensions/index.ts';
import { ExtensionsPage } from '../../../../features/extensions/ExtensionsHubView.tsx';
import {
  getAccExtensionsDrawerState,
  resetAccExtensionsDrawerStore,
} from '../../../extensions/drawerStore.ts';
import { ACC_MODULE_RAIL_THEME, ACC_SETTINGS_APPEARANCE, ACC_SETTINGS_TITLE } from '../../../../copy.ts';

const Where: React.FC = () => <output data-testid="where">{useLocation().pathname}</output>;

const renderAt = (ui: React.ReactNode, entry: string = ROUTES.DEV_TOOLS_ADK_EXTENSIONS) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, enabled: false } } })}>
      <ExtensionHostProvider>
        <ThemeProvider>
          <MemoryRouter initialEntries={[entry]}>
            {ui}
            <Where />
          </MemoryRouter>
        </ThemeProvider>
      </ExtensionHostProvider>
    </QueryClientProvider>,
  );

afterEach(() => {
  cleanup();
  resetAccExtensionsDrawerStore();
});

describe('Extensions fallback route & Settings menu separation', () => {
  it('redirects /extensions to Home while opening the Extensions drawer (no Appearance lead)', () => {
    renderAt(<ExtensionsPage />);
    expect(screen.getByTestId('where').textContent).toBe(ROUTES.DEV_TOOLS_ADK_HOME);
    expect(getAccExtensionsDrawerState().open).toBe(true);
    expect(screen.queryByRole('region', { name: ACC_SETTINGS_APPEARANCE })).toBeNull();
  });

  it('keeps Theme inside AccSettingsMenu without a redundant Settings page row', () => {
    const anchor = document.createElement('button');
    document.body.appendChild(anchor);
    renderAt(<SettingsMenu anchorEl={anchor} onClose={() => {}} />, ROUTES.DEV_TOOLS_ADK_HOME);
    expect(screen.getByText(ACC_MODULE_RAIL_THEME)).toBeTruthy();
    expect(screen.queryByText(ACC_SETTINGS_TITLE)).toBeNull();
    anchor.remove();
  });
});
