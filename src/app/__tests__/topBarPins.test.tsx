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


// The top bar and pinned extensions (a pin makes a module on the homepage, not a top bar icon): no extension sits in the bar, pinned or not; Extensions is the
// bar's one way to them, so its badge counts every installed extension that needs the person.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '../../contexts/ThemeContext.tsx';
import { UiStateProvider } from '../../contexts/UiStateContext.tsx';
import { ExtensionHostProvider } from '../../platform/extensions/index.ts';
import { resetHoverQuietForTests } from '../../ui/tooltip/hoverQuiet.ts';
import type { MarketEntry } from '../../platform/extensions/marketplace.ts';
import type { ExtensionNotice } from '../../features/extensions/catalog/extensionNotices.ts';
import type { ExtensionCatalog } from '../../features/extensions/catalog/useExtensionCatalog.ts';
import { ACC_NAV_ACCOUNT_ID, ACC_NAV_EXTENSIONS_ID, ACC_NAV_SETTINGS_ID, TopBarEnd } from '../TopBarEnd.tsx';
import { ACC_NAV_SEARCH_ID } from '../shell/TopBarSearch.tsx';
import { BreadcrumbBand } from '../shell/BreadcrumbBand.tsx';

const entry = (id: string, name: string, icon: string): MarketEntry =>
  ({ id, name, icon, installed: true, enabled: true, slots: [], agents: [] }) as unknown as MarketEntry;

const SUBSTRATE = entry('ax-substrate', 'Substrate', 'memory');
const EXAMPLE_EXT = entry('example-ext', 'Example Insights', 'insights');
const CHANNELS = entry('agent-channels', 'Agent Channels', 'forum');

const notice = (count: number, reason: string | null, level: 'warn' | 'error' = 'warn'): ExtensionNotice => ({
  count,
  level,
  reason,
  issueAgents: 0,
  waiting: count,
});

let catalog: Pick<ExtensionCatalog, 'pinned' | 'installed' | 'installedIds' | 'notices'>;

vi.mock('../../features/extensions/catalog/useExtensionCatalog.ts', () => ({
  useExtensionCatalog: () => catalog,
}));

const setCatalog = (installed: MarketEntry[], pinned: MarketEntry[], notices: Record<string, ExtensionNotice>) => {
  catalog = { installed, pinned, installedIds: installed.map((e) => e.id), notices: new Map(Object.entries(notices)) };
};

const Where: React.FC = () => {
  const loc = useLocation();
  return <output data-testid="where">{`${loc.pathname}${loc.search}`}</output>;
};

const renderBar = (route = '/') =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ExtensionHostProvider>
        <ThemeProvider>
          <UiStateProvider>
            <MemoryRouter initialEntries={[route]}>
              <Where />
              <TopBarEnd />
            </MemoryRouter>
          </UiStateProvider>
        </ThemeProvider>
      </ExtensionHostProvider>
    </QueryClientProvider>,
  );

/** The ids of the top bar's icon buttons, in DOM order. */
const barIds = () => [...document.querySelectorAll('[data-acc-top-bar-icons] button')].map((b) => b.id);
const badgeOn = (id: string) =>
  document.getElementById(id)?.closest('span.relative')?.querySelector(':scope > [data-acc-alert-badge]')?.textContent ?? null;

beforeEach(() => {
  window.localStorage.clear();
  resetHoverQuietForTests();
});
afterEach(cleanup);

describe('Pinned extensions and the top bar', () => {
  it('draws no extension in the bar, pinned or not: Extensions, Settings, Account in a row (Search lives beside the breadcrumb)', () => {
    setCatalog([EXAMPLE_EXT, SUBSTRATE, CHANNELS], [EXAMPLE_EXT, SUBSTRATE], {});
    renderBar();
    expect(barIds()).toEqual([ACC_NAV_EXTENSIONS_ID, ACC_NAV_SETTINGS_ID, ACC_NAV_ACCOUNT_ID]);
    expect(document.querySelector('[data-acc-pinned-ext]')).toBeNull();
    expect(document.getElementById('acc-nav-ext-example-ext')).toBeNull();
  });

  it('hides the top-bar Search button on every Home tab, where the hero search sits, and shows it off Home', () => {
    setCatalog([EXAMPLE_EXT], [], {});
    const renderBand = (route: string) =>
      render(
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <ExtensionHostProvider>
            <ThemeProvider>
              <UiStateProvider>
                <MemoryRouter initialEntries={[route]}>
                  <BreadcrumbBand end={<TopBarEnd />} />
                </MemoryRouter>
              </UiStateProvider>
            </ThemeProvider>
          </ExtensionHostProvider>
        </QueryClientProvider>,
      );
    for (const route of ['/', '/?view=agents', '/?view=fleet', '/?view=latency-watch']) {
      renderBand(route);
      expect(document.getElementById(ACC_NAV_SEARCH_ID), route).toBeNull();
      expect(document.getElementById(ACC_NAV_EXTENSIONS_ID), route).toBeTruthy();
      cleanup();
    }
    for (const route of ['/fleet-detail/inventory/evals', '/agents/billing_assistant']) {
      renderBand(route);
      expect(document.getElementById(ACC_NAV_SEARCH_ID), route).toBeTruthy();
      cleanup();
    }
  });

  it("badges Extensions with every installed extension's notices, pinned ones included, in the one paint", () => {
    setCatalog([EXAMPLE_EXT, SUBSTRATE, CHANNELS], [SUBSTRATE], {
      'ax-substrate': notice(2, '2 approvals waiting'),
      'agent-channels': notice(1, '1 agent with issues', 'error'),
    });
    renderBar();
    expect(badgeOn(ACC_NAV_EXTENSIONS_ID)).toBe('3');
    expect(document.querySelectorAll('[data-acc-alert-badge]')).toHaveLength(1);
    const badge = document.getElementById(ACC_NAV_EXTENSIONS_ID)?.closest('span.relative')?.querySelector('[data-acc-alert-badge]');
    expect(badge?.getAttribute('data-acc-alert-badge')).toBe('error');
    // One paint for every level, the error role (the red error
    // color): its count in surface-bright, a 2px ring in the bar's surface, flush in the 36px button's top-end corner.
    expect(badge?.className).toContain('bg-ui-error');
    expect(badge?.className).not.toContain('accent-fixed');
    expect(badge?.className).toContain('!text-ui-surface-bright');
    expect(badge?.className).toContain('ring-offset-2');
    expect(badge?.className).toMatch(/\bright-0\.5 top-0\.5\b/);
    expect(badge?.className).not.toMatch(/warning-container|error-container/);
    // The accessible name carries the count the badge shows; the tooltip names the extensions and the reason.
    expect(document.getElementById(ACC_NAV_EXTENSIONS_ID)?.getAttribute('aria-label')).toBe('Extensions, 3 alerts');
    fireEvent.mouseEnter(document.getElementById(ACC_NAV_EXTENSIONS_ID)!);
    expect(screen.getByRole('tooltip').textContent).toContain('Substrate');
    fireEvent.mouseLeave(document.getElementById(ACC_NAV_EXTENSIONS_ID)!);
    cleanup();

    // Nothing needs the person: no badge at all.
    setCatalog([EXAMPLE_EXT, SUBSTRATE], [SUBSTRATE], {});
    renderBar();
    expect(document.querySelectorAll('[data-acc-alert-badge]')).toHaveLength(0);
  });

  it("lights Extensions on an extension's details page", () => {
    setCatalog([EXAMPLE_EXT, SUBSTRATE], [EXAMPLE_EXT, SUBSTRATE], {});
    renderBar('/extensions/example-ext');
    expect(screen.getByTestId('where').textContent).toBe('/extensions/example-ext');
    expect(document.getElementById(ACC_NAV_EXTENSIONS_ID)?.textContent).toContain('widgets');
  });
});
