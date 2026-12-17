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

// At phone width the shell swaps the nav for a top bar with a menu button; the menu opens the nav as a sheet,
// and picking a page, Escape or the scrim closes it. Wider windows keep the nav beside the page. The page stays
// mounted across the swap.
import React, { useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { UiStateProvider } from '../../../contexts/UiStateContext.tsx';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { Shell } from '../../../app/Shell.tsx';
import { keys } from '../../../platform/core/state.ts';
import { setAgentsListForTests } from '../../../platform/fleet/useHubAgents.ts';
import { PlatformQueryProvider, type HubClient } from '../../../platform/query/index.ts';
import { createFakeHubClient } from '../../../hub/testing/index.ts';
import { resetAccModeForTests } from '../../../platform/shared/mode.ts';
import { completeOnboarding } from '../../../platform/onboarding/onboardingSession.ts';
import { ACC_COMPACT_QUERY } from '../../shared/viewport.ts';
import { mockViewport, restoreViewport } from '../../shared/testing/viewport.ts';
import type { AgentRow } from '../../../hub/index.ts';
import { ACC_BAR_LOCKUP_ID } from '../../../app/shell/BarStart.tsx';
import { ACC_NAV_TOGGLE_ID } from '../../../app/CompactShell.tsx';
import { ACC_NAV_SETTINGS_ID } from '../../../app/TopBarEnd.tsx';
import { ACC_NAV_SEARCH_ID } from '../../../app/shell/TopBarSearch.tsx';
import {
  ACC_COMPACT_NAV_ARIA,
  ACC_OVERVIEW_NAV,
  ACC_SCALE_DETAIL_OWNER,
  ACC_SCALE_OWNER_YOU,
  ADK_NAV_PLAYGROUND,
} from '../../../copy.ts';

const APPS = ['billing_assistant', 'gear_advisor', 'support_agent'];
const row = (agent: string): AgentRow => ({
  agent,
  target: 'cloud_run',
  where: 'p / r',
  state: 'deployed',
  you_can: ['view', 'chat'],
  stage: 'Dev',
  details: [{ label: ACC_SCALE_DETAIL_OWNER, value: ACC_SCALE_OWNER_YOU }],
});

let pageMounts = 0;
const Page: React.FC = () => {
  useEffect(() => {
    pageMounts += 1;
  }, []);
  return <button type="button">page</button>;
};

const Where: React.FC = () => {
  const navigate = useNavigate();
  const loc = useLocation();
  return (
    <>
      <output data-testid="where">{`${loc.pathname}${loc.search}`}</output>
      <button type="button" data-testid="back" onClick={() => navigate(-1)} />
    </>
  );
};

let testHubClient: HubClient = createFakeHubClient({ transport: 'http' });

const renderShell = (entry: string) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, enabled: false, staleTime: Infinity } } });
  client.setQueryData(keys.apps, APPS);
  setAgentsListForTests({ schema: 'agents-list/v1', rows: APPS.map(row), notes: [] }, { client: testHubClient, queryClient: client });
  for (const app of APPS) client.setQueryData(keys.deployments(app), { deployments: [] });
  return render(
    <PlatformQueryProvider client={testHubClient} queryClient={client}>
      <ThemeProvider>
        <UiStateProvider>
          <MemoryRouter initialEntries={[entry]}>
            <Shell>
              <Page />
            </Shell>
            <Where />
          </MemoryRouter>
        </UiStateProvider>
      </ThemeProvider>
    </PlatformQueryProvider>,
  );
};

const sheet = () => screen.queryByRole('dialog', { name: ACC_COMPACT_NAV_ARIA });
const menuButton = () => document.getElementById(ACC_NAV_TOGGLE_ID)!;
const frame = () => document.querySelector<HTMLElement>('[data-acc-layout]')!;

beforeEach(() => {
  pageMounts = 0;
  resetAccModeForTests();
  completeOnboarding('builder', { allModes: true, client: createFakeHubClient() });
  testHubClient = createFakeHubClient({ transport: 'http' });
});
afterEach(() => {
  cleanup();
  restoreViewport();
  resetAccModeForTests();
});

describe('AccShell at phone width', () => {
  it('matches the query Tailwind calls sm', () => {
    expect(ACC_COMPACT_QUERY).toBe('(max-width: 639px)');
  });

  it('draws the global top bar with a nav toggle on agent pages instead of the persistent nav', () => {
    mockViewport(390);
    renderShell('/agents/billing_assistant');
    expect(frame().hasAttribute('data-acc-compact')).toBe(true);
    expect(frame().getAttribute('data-acc-layout')).toBe('modes');
    expect(document.querySelector('nav[aria-label="Command Center"]')).toBeNull();
    expect(screen.getByText('page')).toBeTruthy();
    expect(menuButton().getAttribute('aria-expanded')).toBe('false');
    expect(sheet()).toBeNull();
  });

  it('the menu opens the nav as a sheet; Escape and the scrim close it', () => {
    mockViewport(390);
    renderShell('/agents/billing_assistant');
    fireEvent.click(menuButton());
    expect(menuButton().getAttribute('aria-expanded')).toBe('true');
    expect(within(sheet()!).getAllByRole('navigation', { hidden: true }).length).toBeGreaterThan(0);
    // Phone sheet has no drag-resize edge.
    expect(within(sheet()!).queryByRole('separator')).toBeNull();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(sheet()).toBeNull();
    fireEvent.click(menuButton());
    fireEvent.click(document.querySelector('[data-acc-compact-scrim]')!);
    expect(sheet()).toBeNull();
  });

  it('keeps focus in the sheet: the page and top bar are inert while it is open, and focus returns to the menu', () => {
    mockViewport(390);
    renderShell('/agents/billing_assistant');
    fireEvent.click(menuButton());
    expect(sheet()!.contains(document.activeElement)).toBe(true);
    expect(frame().hasAttribute('inert')).toBe(true);
    expect(frame().contains(screen.getByText('page'))).toBe(true);
    expect(sheet()!.closest('[inert]')).toBeNull();
    // Tab wraps from the sheet's last control to its first, and Shift+Tab back.
    const focusable = [...sheet()!.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], input:not([disabled])')];
    focusable[focusable.length - 1].focus();
    fireEvent.keyDown(document.activeElement!, { key: 'Tab' });
    expect(document.activeElement).toBe(focusable[0]);
    fireEvent.keyDown(document.activeElement!, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(focusable[focusable.length - 1]);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(frame().hasAttribute('inert')).toBe(false);
    expect(document.activeElement).toBe(menuButton());
  });

  it('picking a page closes the sheet, and Back does not reopen it', () => {
    mockViewport(390);
    renderShell('/agents/billing_assistant');
    fireEvent.click(menuButton());
    fireEvent.click(within(sheet()!).getByText(ADK_NAV_PLAYGROUND));
    expect(screen.getByTestId('where').textContent).toMatch(/\/playground(\?|$)/);
    expect(sheet()).toBeNull();
    fireEvent.click(screen.getByTestId('back'));
    expect(screen.getByTestId('where').textContent).toMatch(/^\/agents\/billing_assistant(\?|$)/);
    expect(sheet()).toBeNull();
  });

  it('picking the page already shown closes the sheet', async () => {
    mockViewport(390);
    renderShell('/agents/billing_assistant');
    fireEvent.click(menuButton());
    fireEvent.click(within(sheet()!).getByText(ACC_OVERVIEW_NAV));
    await waitFor(() => expect(sheet()).toBeNull());
  });

  it('Escape with the top-bar settings menu open closes only the menu', () => {
    mockViewport(390);
    renderShell('/agents/billing_assistant');
    fireEvent.click(document.getElementById(ACC_NAV_SETTINGS_ID)!);
    expect(screen.getByRole('menu')).toBeTruthy();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(sheet()).toBeNull();
  });

  it('crossing 640px keeps the page mounted', () => {
    const viewport = mockViewport(390);
    renderShell('/agents/billing_assistant');
    const page = screen.getByText('page');
    act(() => viewport.resize(768));
    expect(frame().hasAttribute('data-acc-compact')).toBe(false);
    act(() => viewport.resize(390));
    expect(frame().hasAttribute('data-acc-compact')).toBe(true);
    expect(screen.getByText('page')).toBe(page);
    expect(pageMounts).toBe(1);
  });

  it.each([768, 1440])('keeps the nav beside agent pages and hidden on Home at %dpx', (width) => {
    mockViewport(width);
    renderShell('/');
    expect(document.querySelector('[data-acc-compact]')).toBeNull();
    expect(document.querySelector('[data-acc-sidebar]')).toBeNull();
    expect(document.getElementById(ACC_BAR_LOCKUP_ID)!.getAttribute('data-acc-bar-lockup')).toBe('static');
    cleanup();

    renderShell('/agents/billing_assistant');
    expect(document.querySelector('[data-acc-sidebar]')).not.toBeNull();
    expect(document.getElementById(ACC_BAR_LOCKUP_ID)!.getAttribute('data-acc-bar-lockup')).toBe('link');
    expect(document.getElementById(ACC_NAV_TOGGLE_ID)).not.toBeNull();
  });
});

describe('the global top bar at phone width', () => {
  const modeTrigger = (root: ParentNode) => root.querySelector<HTMLElement>('[data-acc-mode-trigger]');
  const topBar = () => document.querySelector<HTMLElement>('[data-acc-top-bar]')!;

  const settings = () => document.getElementById('acc-nav-settings')!;

  it('omits top-right Search on Home and places modes in Settings, neither inside the sheet (`[phone top bar]`)', () => {
    mockViewport(390);
    renderShell('/');
    // On a phone, the compact search lives in the one 52px row after the lockup, and shrinks before anything wraps.
    const barSearch = topBar().querySelector<HTMLElement>('[data-acc-bar-search]')!;
    expect(barSearch).not.toBeNull();
    expect(barSearch.closest('[data-acc-tab-strip-tabs]')).not.toBeNull();
    const lockup = document.getElementById(ACC_BAR_LOCKUP_ID)!;
    expect((lockup.closest('[data-acc-home-lockup-slot]') ?? lockup).nextElementSibling).toBe(barSearch);
    expect(barSearch.className).toContain('min-w-0');
    expect(barSearch.className).toContain('flex-1');
    expect(barSearch.querySelector('[data-acc-home-search="bar"]')!.className).toContain('h-8');
    expect(topBar().querySelector(':scope > div')!.className).not.toContain('flex-wrap');
    expect(modeTrigger(topBar())).toBeNull();
    expect(document.getElementById(ACC_NAV_SEARCH_ID)).toBeNull();
    expect(document.getElementById(ACC_BAR_LOCKUP_ID)!.getAttribute('data-acc-bar-lockup')).toBe('static');
    expect(document.getElementById(ACC_NAV_TOGGLE_ID)).toBeNull();
    cleanup();

    renderShell('/agents/billing_assistant');
    expect(document.getElementById(ACC_NAV_SEARCH_ID)).not.toBeNull();
    expect(topBar().querySelector('[data-acc-bar-search]')).toBeNull();
    fireEvent.click(menuButton());
    expect(modeTrigger(sheet()!)).toBeNull();
    expect(sheet()!.querySelector('[data-nav-row="search"]')).toBeNull();
    expect(document.querySelectorAll('[data-acc-mode-trigger]').length).toBe(0);
  });

  it('picking an agent from Search navigates to agent view, mounts upper-left #acc-nav-toggle before the logo, and keeps logo linking to Home', async () => {
    mockViewport(390);
    renderShell('/extensions');
    fireEvent.click(document.getElementById(ACC_NAV_SEARCH_ID)!);
    const bar = await waitFor(() => {
      const el = document.querySelector<HTMLElement>('[data-home-search-shell="bar"]');
      expect(el).not.toBeNull();
      return el!;
    });
    const input = within(bar).getByRole('combobox');
    fireEvent.change(input, { target: { value: 'gear_advisor' } });
    const match = await waitFor(() => {
      const found = within(bar).getAllByRole('option').find((o) => o.textContent?.includes('gear_advisor'));
      expect(found).toBeTruthy();
      return found!;
    });
    fireEvent.click(match);
    await waitFor(() => expect(document.querySelector('[data-home-search-panel="bar"]')).toBeNull());
    expect(screen.getByTestId('where').textContent).toMatch(/\/agents\/gear_advisor/);
    const lockup = document.getElementById(ACC_BAR_LOCKUP_ID)!;
    expect(lockup.getAttribute('data-acc-bar-lockup')).toBe('link');
    const toggle = document.getElementById(ACC_NAV_TOGGLE_ID)!;
    expect(toggle).not.toBeNull();
    expect(topBar().contains(toggle)).toBe(true);
    expect(toggle.compareDocumentPosition(lockup) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('keeps top-level views out of any left hamburger sheet on Home and Fleet at 390px', () => {
    mockViewport(390);
    renderShell('/');
    expect(document.getElementById('acc-top-nav-toggle')).toBeNull();
    expect(document.getElementById(ACC_NAV_TOGGLE_ID)).toBeNull();
    cleanup();

    renderShell('/fleet');
    expect(document.getElementById('acc-top-nav-toggle')).toBeNull();
    expect(document.getElementById(ACC_NAV_TOGGLE_ID)).toBeNull();
  });

  it('Escape closes the Settings menu, modes and all, at 390px', () => {
    mockViewport(390);
    renderShell('/');
    fireEvent.click(settings());
    expect(screen.getByRole('menu')).toBeTruthy();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
  });
});
