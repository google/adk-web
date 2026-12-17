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

// Hardened design guards for the Home search box redesign and unified "Search" placeholder:
// - Standardized "Search" placeholder across Home, CommandBar, Menu, HeaderSearch, ExpandableSearch, and InlineSearch.
// - Home search scale, opacity-only bar reveal, single connected shell, deduped empty-query recents/suggestions, and askTextOf.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { ThemeProvider } from '../../contexts/ThemeContext.tsx';
import { clearAgentsListCache } from '../../hub/agentsList.ts';
import { createFakeFleetHubClient } from '../../hub/testing/createFakeHubClient.ts';
import { PlatformQueryProvider } from '../../platform/query/index.ts';
import { closeAccCommandBar } from '../../platform/ask/askBarStore.ts';
import { resetHomeSearch } from '../../platform/ask/homeSearchStore.ts';
import { resetAccModeForTests, setAccMode } from '../../platform/shared/mode.ts';
import { ExpandableSearch, HeaderSearch } from '../../platform/shared/HeaderSearch.tsx';
import { InlineSearch } from '../../platform/shared/InlineSearch.tsx';
import { Menu } from '../../ui/menu/Menu.tsx';
import { MenuItem } from '../../ui/menu/MenuItem.tsx';
import { CommandBar } from '../../features/ask/CommandBar.tsx';
import { HomeAgentSearch } from '../../features/ask/HomeAgentSearch.tsx';
import { ACC_BAR_SEARCH_ID, HomeBarSearch } from '../../features/ask/HomeBarSearch.tsx';
import { clearAskRecents, rememberAskPlace, rememberTypedSearch } from '../../features/ask/askHistory.ts';
import {
  ACC_ASK_BAR_PLACEHOLDER,
  ACC_DEP_LOGS_SEARCH,
  ACC_TRACES_SWIM_SEARCH_CONV,
  TRACES_LIST_SEARCH,
  ACC_HOME_SEARCH_PLACEHOLDER_BUILDER,
  ACC_NAV_SEARCH,
  PLACEHOLDER_SEARCH,
} from '../../copy.ts';
import { ROUTES } from '../../routes.ts';
import { readSource, SRC } from '../../../test/sourceIndex.ts';
import path from 'node:path';

vi.setConfig({ testTimeout: 30_000 });

const srcText = (rel: string) => readSource(path.join(SRC, rel));

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  clearAgentsListCache();
  clearAskRecents();
  resetHomeSearch();
  closeAccCommandBar();
  resetAccModeForTests();
  setAccMode('builder');
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  resetHomeSearch();
  closeAccCommandBar();
  resetAccModeForTests();
});

describe('[home search rules] Standardized "Search" placeholder across search surfaces', () => {
  it('keeps all shared search placeholder copy constants equal to "Search"', () => {
    expect(ACC_HOME_SEARCH_PLACEHOLDER_BUILDER).toBe('Search');
    expect(ACC_ASK_BAR_PLACEHOLDER).toBe('Search');
    expect(PLACEHOLDER_SEARCH).toBe('Search');
    expect(ACC_NAV_SEARCH).toBe('Search');
    expect(ACC_DEP_LOGS_SEARCH).toBe('Search');
    expect(ACC_TRACES_SWIM_SEARCH_CONV).toBe('Search');
    expect(TRACES_LIST_SEARCH).toBe('Search');
  });

  it('renders placeholder="Search" across HomeAgentSearch, HomeBarSearch, CommandBar, Menu, HeaderSearch, ExpandableSearch, and InlineSearch', async () => {
    const client = createFakeFleetHubClient({ scenario: 'small', now: Date.UTC(2026, 10, 8) });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    render(
      <ThemeProvider>
        <PlatformQueryProvider client={client} queryClient={qc}>
          <MemoryRouter initialEntries={['/']}>
            <HomeAgentSearch id="guard-hero-search" />
            <HomeBarSearch home />
            <CommandBar open onClose={vi.fn()} />
            <HeaderSearch id="guard-header-search" value="" onChange={vi.fn()} placeholder={ACC_NAV_SEARCH} />
            <ExpandableSearch id="guard-expandable-search" value="" onChange={vi.fn()} placeholder={ACC_NAV_SEARCH} />
            <InlineSearch id="guard-inline-search" value="" onChange={vi.fn()} placeholder={PLACEHOLDER_SEARCH} />
          </MemoryRouter>
        </PlatformQueryProvider>
      </ThemeProvider>,
    );

    const heroInput = document.getElementById('guard-hero-search-input') as HTMLInputElement;
    const barInput = document.getElementById(`${ACC_BAR_SEARCH_ID}-input`) as HTMLInputElement;
    const headerInput = document.getElementById('guard-header-search') as HTMLInputElement;
    const inlineInput = document.getElementById('guard-inline-search') as HTMLInputElement;
    expect(heroInput.placeholder).toBe('Search');
    expect(barInput.placeholder).toBe('Search');
    expect(headerInput.placeholder).toBe('Search');
    expect(inlineInput.placeholder).toBe('Search');

    const cmdInput = await waitFor(() => document.querySelector<HTMLInputElement>('[id^="acc-ask-bar-"][id$="-input"]')!);
    expect(cmdInput.placeholder).toBe('Search');

    fireEvent.click(document.getElementById('guard-expandable-search-toggle')!);
    const expandableInput = await waitFor(() => document.getElementById('guard-expandable-search') as HTMLInputElement);
    expect(expandableInput.placeholder).toBe('Search');

    cleanup();
    const anchor = document.createElement('button');
    document.body.appendChild(anchor);
    render(
      <ThemeProvider>
        <Menu open anchorEl={anchor} onClose={vi.fn()} searchable>
          <MenuItem headline="Item 1" />
        </Menu>
      </ThemeProvider>,
    );
    const menuSearchInput = screen.getByRole('combobox') as HTMLInputElement;
    expect(menuSearchInput.placeholder).toBe('Search');
    anchor.remove();
  });
});

describe('[home search rules] [home search] bar scale, opacity reveal, connected box, dedupe, and askTextOf', () => {
  it('uses h-8, gap-2, no shortcut hint, and opacity-only fade on HomeBarSearch and #acc-bar-lockup while hero hint uses body-small', () => {
    const client = createFakeFleetHubClient({ scenario: 'small', now: Date.UTC(2026, 10, 8) });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <ThemeProvider>
        <PlatformQueryProvider client={client} queryClient={qc}>
          <MemoryRouter initialEntries={['/']}>
            <HomeAgentSearch id="guard-hero" />
            <HomeBarSearch home />
          </MemoryRouter>
        </PlatformQueryProvider>
      </ThemeProvider>,
    );

    const barShell = document.querySelector('[data-home-search-shell="bar"]')!;
    const barTrigger = barShell.querySelector('[data-acc-home-search="bar"]')!;
    expect(barTrigger.className).toContain('h-8');
    expect(barTrigger.className).toContain('gap-2');
    expect(barShell.querySelector('[data-home-search-ghost]')).toBeNull();

    const barHost = document.querySelector('[data-acc-bar-search]')!;
    expect(barHost.className).toContain('transition-opacity');
    expect(barHost.className).not.toMatch(/translate-/);

    const heroGhost = document.querySelector('[data-home-search-shell="hero"] [data-home-search-ghost]')!;
    expect(heroGhost.className).toContain('body-small');

    const barStartSrc = srcText('app/shell/BarStart.tsx');
    expect(barStartSrc).toContain('transition-opacity duration-short4 ease-standard');
    expect(barStartSrc).not.toMatch(/ACC_BAR_LOCKUP_ID[\s\S]{0,400}translate-/);
  });

  it('expands data-home-search-shell as one connected box housing both input and panel', async () => {
    const client = createFakeFleetHubClient({ scenario: 'small', now: Date.UTC(2026, 10, 8) });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <ThemeProvider>
        <PlatformQueryProvider client={client} queryClient={qc}>
          <MemoryRouter initialEntries={['/']}>
            <HomeAgentSearch id="guard-connected-search" />
          </MemoryRouter>
        </PlatformQueryProvider>
      </ThemeProvider>,
    );

    const shell = document.querySelector<HTMLElement>('[data-home-search-shell="hero"]')!;
    expect(shell.getAttribute('data-home-search-expanded')).toBe('false');
    expect(shell.querySelector('[data-home-search-panel="hero"]')).toBeNull();

    fireEvent.focus(document.getElementById('guard-connected-search-input')!);
    await waitFor(() => expect(shell.getAttribute('data-home-search-expanded')).toBe('true'));
    const panel = shell.querySelector('[data-home-search-panel="hero"]');
    expect(panel).toBeTruthy();
    expect(shell.contains(document.getElementById('guard-connected-search-input'))).toBe(true);
    expect(shell.contains(panel)).toBe(true);
  });

  it('dedupes empty-query Recent searches, Suggestions, and Views, and ignores structured ?ask=env:... tokens', async () => {
    const client = createFakeFleetHubClient({ scenario: 'small', now: Date.UTC(2026, 10, 8) });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    const agentsResp = await client.listAgents();
    const firstAgent = agentsResp.rows[0]?.agent ?? 'billing-agent';
    rememberTypedSearch(firstAgent.toUpperCase());
    rememberAskPlace({
      title: firstAgent,
      path: `/agents/${encodeURIComponent(firstAgent)}`,
      route: ROUTES.DEV_TOOLS_ADK_HOME,
      query: { app: firstAgent },
      icon: 'robot_2',
      agent: firstAgent,
    });
    rememberAskPlace({
      title: 'Fleet overview',
      path: '/?view=fleet',
      route: ROUTES.DEV_TOOLS_ADK_HOME,
      query: { view: 'fleet' },
      icon: 'hub',
    });
    // Structured ?ask= filter must never appear in Home search empty-query recents.
    rememberAskPlace({
      title: 'Prod filter',
      path: '/?ask=env:prod',
      route: ROUTES.DEV_TOOLS_ADK_HOME,
      query: { ask: 'env:prod' },
      icon: 'filter_alt',
      agent: firstAgent,
    });

    render(
      <ThemeProvider>
        <PlatformQueryProvider client={client} queryClient={qc}>
          <MemoryRouter initialEntries={['/?ask=env%3Aprod']}>
            <HomeAgentSearch id="guard-dedupe-search" />
          </MemoryRouter>
        </PlatformQueryProvider>
      </ThemeProvider>,
    );

    const input = document.getElementById('guard-dedupe-search-input') as HTMLInputElement;
    // Structured ?ask=env:prod never fills the search input.
    expect(input.value).toBe('');

    fireEvent.focus(input);
    const panel = await waitFor(() => document.querySelector<HTMLElement>('[data-home-search-panel="hero"]')!);
    await waitFor(() => expect(within(panel).queryByText(firstAgent)).toBeTruthy());

    const recentGroup = document.getElementById('guard-dedupe-search-group-recent')?.closest('[role="group"]') as HTMLElement | null;
    const suggestedGroup = document.getElementById('guard-dedupe-search-group-suggested')?.closest('[role="group"]') as HTMLElement | null;
    const viewsGroup = document.getElementById('guard-dedupe-search-group-views')?.closest('[role="group"]') as HTMLElement | null;
    expect(recentGroup).toBeTruthy();
    const recentTitles = [...recentGroup!.querySelectorAll('[role="option"]')].map((el) => el.textContent);
    expect(recentTitles.filter((t) => t?.includes(firstAgent))).toHaveLength(1);
    expect(recentTitles.filter((t) => t?.includes('Fleet overview'))).toHaveLength(1);
    expect(recentTitles.some((t) => t?.includes('Prod filter'))).toBe(false);

    if (suggestedGroup) {
      const suggestedTitles = [...suggestedGroup.querySelectorAll('[role="option"]')].map((el) => el.textContent);
      expect(suggestedTitles.some((t) => t?.includes(firstAgent))).toBe(false);
      expect(suggestedTitles.some((t) => t?.includes('Fleet overview'))).toBe(false);
    }
    if (viewsGroup) {
      const viewTitles = [...viewsGroup.querySelectorAll('[role="option"]')].map((el) => el.textContent);
      expect(viewTitles.some((t) => t?.includes('Fleet overview'))).toBe(false);
    }

    cleanup();
    render(
      <ThemeProvider>
        <PlatformQueryProvider client={client} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <MemoryRouter initialEntries={[`/?ask=%22${encodeURIComponent(firstAgent)}%22`]}>
            <HomeAgentSearch id="guard-text-ask-search" />
          </MemoryRouter>
        </PlatformQueryProvider>
      </ThemeProvider>,
    );
    expect((document.getElementById('guard-text-ask-search-input') as HTMLInputElement).value).toBe(firstAgent);
  });
});
