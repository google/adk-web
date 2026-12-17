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

// The settings gear menu. The retired prototype options stay removed: no Evaluate pages, Navigation model, Rail width
// or Logo option.
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { SettingsMenu } from '../../../app/SettingsMenu.tsx';
import { createFakeHubClient, HAS_OPTIONAL_MODULES } from '../../../hub/testing/index.ts';
import {
  ACC_GEAR_SHOW_ONBOARDING,
  ACC_MODULE_RAIL_THEME,
  ACC_OPTIONS_ARIA,
  ACC_OPTION_LAYOUT,
  ACC_SETTINGS_TITLE,
} from '../../../copy.ts';

import { PlatformQueryProvider, type HubClient } from '../../../platform/query/index.ts';

let testHubClient: HubClient | undefined;
afterEach(cleanup);

describe('AccSettingsMenu', () => {
  it('renders core review controls and no prototype switches group or trimmed toggles', () => {
    testHubClient = createFakeHubClient({ transport: 'http' });
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, enabled: false } } });
    const anchor = document.createElement('button');
    document.body.appendChild(anchor);
    render(
      <PlatformQueryProvider client={testHubClient} queryClient={queryClient}>
        <ThemeProvider>
          <MemoryRouter>
            <SettingsMenu anchorEl={anchor} onClose={() => {}} />
          </MemoryRouter>
        </ThemeProvider>
      </PlatformQueryProvider>,
    );
    expect(screen.queryByText(ACC_SETTINGS_TITLE)).toBeNull();
    expect(screen.getByText(ACC_MODULE_RAIL_THEME)).toBeTruthy();
    if (HAS_OPTIONAL_MODULES) {
      expect(screen.getByText(ACC_GEAR_SHOW_ONBOARDING)).toBeTruthy();
    } else {
      expect(screen.queryByText(ACC_GEAR_SHOW_ONBOARDING)).toBeNull();
    }
    expect(screen.queryByRole('group', { name: ACC_OPTIONS_ARIA })).toBeNull();
    expect(screen.queryByText(ACC_OPTION_LAYOUT)).toBeNull();
    // The retired options' copy is gone with them, so they are checked by their words.
    for (const gone of [
      'Eval runs and Datasets',
      'Navigation model',
      'Rail width',
      'Logo',
      'Playground layout',
      'Palette',
      'Map square corner radius',
      'Show Inspect',
    ]) {
      expect(screen.queryByText(gone)).toBeNull();
    }
    testHubClient = undefined;
  });
});
