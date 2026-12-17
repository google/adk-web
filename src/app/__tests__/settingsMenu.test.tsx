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

// Guards the gear menu, which uses nested submenus rather than sections: the settings gear is a short list of rows
// with no section labels (the Design options submenu retired with its options and tuners);
// every picker row shows its current pick and opens its choices beside its parent (`NavRailPopoutRow`), one level
// deeper inside a submenu; each option keeps its own Save as default and the menu-level one is gone.
import React from 'react';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { ThemeProvider } from '../../contexts/ThemeContext.tsx';
import { SettingsMenu } from '../SettingsMenu.tsx';
import {
  ACC_MODULE_RAIL_THEME,
  ACC_MODULE_RAIL_THEME_SYSTEM,
} from '../../copy.ts';
import { ACC_SCALE_DATA_LABEL, ACC_SCALE_LIVE_HUB, ACC_SCALE_SCENARIO_LABEL } from '../../copy/scale.ts';
import { createFakeHubClient } from '../../hub/testing/index.ts';

const HAS_INTERNAL_GEAR = fs.existsSync(path.resolve(__dirname, '../../_internal/gear.ts'));
import { openGearSubmenu } from '../../../test/gearMenu.ts';

import { PlatformQueryProvider, type HubClient } from '../../platform/query/index.ts';

let testHubClient: HubClient | undefined;
const renderGear = (onClose: () => void = () => {}) => {
  testHubClient = createFakeHubClient({ transport: 'http' });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, enabled: false } } });
  const anchor = document.createElement('button');
  document.body.appendChild(anchor);
  render(
    <PlatformQueryProvider client={testHubClient} queryClient={queryClient}>
      <ThemeProvider>
        <MemoryRouter>
          <SettingsMenu anchorEl={anchor} onClose={onClose} />
        </MemoryRouter>
      </ThemeProvider>
    </PlatformQueryProvider>,
  );
  return screen.getAllByRole('menu')[0];
};

/** The menu's own rows: its buttons, not the ones inside an open popout. */
const topRows = (menu: HTMLElement) =>
  [...menu.querySelectorAll<HTMLElement>('[role="menuitem"], [role="menuitemcheckbox"]')].map((r) => r.id);

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  testHubClient = undefined;
  localStorage.clear();
});

describe('AccSettingsMenu nesting (`[gear menu]`)', () => {
  it('lists expected rows with no section labels and no Design options submenu', () => {
    const menu = renderGear();
    expect(topRows(menu)).toEqual([
      ...(HAS_INTERNAL_GEAR ? ['acc-gear-sample-fleet', 'acc-gear-show-onboarding'] : []),
      'acc-gear-theme',
      'acc-gear-create-view',
      ...(HAS_INTERNAL_GEAR ? ['acc-gear-read-only'] : []),
    ]);
    expect(document.getElementById('acc-gear-design')).toBeNull();
    expect(screen.queryByText('Design options')).toBeNull();
    expect(within(menu).queryAllByRole('group')).toEqual([]);
    expect(menu.querySelector('.body-small.text-ui-on-surface-variant:not(button *)')).toBeNull();
  });

  it('opens a row\'s choices beside the menu and a nested row one level deeper, with its pick on its row', () => {
    renderGear();
    const theme = screen.getByText(ACC_MODULE_RAIL_THEME).closest('button')!;
    expect(theme).toHaveAttribute('aria-haspopup', 'menu');
    expect(theme).toHaveTextContent(ACC_MODULE_RAIL_THEME_SYSTEM);

    if (HAS_INTERNAL_GEAR) {
      const data = openGearSubmenu(ACC_SCALE_DATA_LABEL);
      expect(data).toHaveAccessibleName(ACC_SCALE_DATA_LABEL);
      expect(within(data).getByText(ACC_SCALE_LIVE_HUB).closest('[role="menuitemradio"]')).toHaveAttribute('aria-checked', 'true');
      const fleets = openGearSubmenu(ACC_SCALE_SCENARIO_LABEL);
      expect(within(fleets).getAllByRole('menuitemradio').length).toBeGreaterThanOrEqual(2);
      // The parent submenu stays open under its child.
      expect(document.getElementById('acc-gear-sample-fleet-menu')).toBe(data);
      expect(document.getElementById('acc-gear-scenario')).toHaveAttribute('aria-expanded', 'true');
    } else {
      const themeMenu = openGearSubmenu(ACC_MODULE_RAIL_THEME);
      expect(within(themeMenu).getAllByRole('menuitemradio').length).toBeGreaterThanOrEqual(2);
    }
  });

  it('keeps one popout per level: opening a sibling closes the open one', () => {
    if (!HAS_INTERNAL_GEAR) return;
    renderGear();
    openGearSubmenu(ACC_SCALE_DATA_LABEL);
    expect(document.getElementById('acc-gear-sample-fleet-menu')).toBeTruthy();
    act(() => {
      fireEvent.mouseEnter(document.getElementById('acc-gear-theme')!);
    });
    expect(document.getElementById('acc-gear-theme-menu')).toBeTruthy();
    expect(document.getElementById('acc-gear-sample-fleet')).toHaveAttribute('aria-expanded', 'false');
  });
});
