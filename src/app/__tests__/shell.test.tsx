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

// Guards the unified chrome `AccShell`:
// a) Global 52px top bar (`AccBreadcrumbBand` + `AccBarLockup` + `#acc-nav-toggle` at agent level + `AccTopBarEnd`)
// b) `AccAgentBreadcrumb` inside the top bar (`Home / <agent> / <page>` + `[<-]` back stack) + ⌘K / `#acc-nav-search` `AccCommandBar`
// c) `AccModeCornerSwitch` (`Builder <-> Manager` switch + `host === 'remote'` read-only lock) + Extensions in both modes
// d) `<640px` responsive top bar + `AccCompactNavSheet` via `#acc-nav-toggle` on agent pages
// Also preserves onboarding full-window gating, Playground/Inspector pick-agent flow, and 2,400-agent zero-waterfall reads.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { UiStateProvider, NAV_EXPANDED_STORAGE_KEY } from '../../contexts/UiStateContext.tsx';
import { ThemeProvider } from '../../contexts/ThemeContext.tsx';
import { Shell } from '../Shell.tsx';
import { ROUTES } from '../../routes.ts';
import type { AgentRow } from '../../hub/index.ts';
import { withHubOverrides } from '../../hub/index.ts';
import { createFakeHubClient } from '../../hub/testing/index.ts';
import { createFakeFleetHubClient } from '../../hub/testing/createFakeHubClient.ts';
import {
  ACC_BAR_LOCKUP_ID,
  ACC_HOME_HERO_FOLD_SCROLL_PX,
} from '../shell/BarStart.tsx';
import { ACC_HOME_SEARCH_ATTR, ACC_HOME_SEARCH_FOLD_SCROLL_PX } from '../../platform/ask/homeSearchStore.ts';
import { ACC_NAV_TOGGLE_ID } from '../CompactShell.tsx';
import {
  NAV_RAIL_WIDTH_STORAGE_KEY,
  resetNavRailWidth,
  setNavRailWidth,
  syncNavRailWidthFromStorage,
} from '../../ui/navigation-rail/navRailWidth.ts';
import {
  ACC_NAV_EXTENSIONS_ID,
  ACC_NAV_SETTINGS_ID,
  ACC_NAV_ACCOUNT_ID,
} from '../TopBarEnd.tsx';
import { ACC_NAV_SEARCH_ID } from '../shell/TopBarSearch.tsx';
import { ACC_EXTENSIONS_DRAWER_ID } from '../../platform/extensions/drawerStore.ts';
import { keys } from '../../platform/core/state.ts';
import * as hubMappers from '../../platform/core/hubMappers.ts';
import { PlatformQueryProvider, type HubClient } from '../../platform/query/index.ts';
import { setAgentsListForTests } from '../../platform/fleet/useHubAgents.ts';
import {
  getAccModeSnapshot,
  getCapabilities,
  resetAccModeForTests,
  setAccHostOverride,
  setAccMode,
} from '../../platform/shared/mode.ts';
import { CLI_ONBOARD_DEFER_KEY, completeOnboarding, getOnboardMode, resetOnboarding } from '../../platform/onboarding/onboardingSession.ts';
import { reloadAccNavLists } from '../../platform/navigation/pins.ts';
import { resetAccCameFrom } from '../../platform/navigation/cameFrom.ts';
import { PlaygroundView } from '../../features/playground/PlaygroundView.tsx';
import { InspectorView } from '../../features/inspector/InspectorView.tsx';
import { EnvFilter, ADK_ENV_ALL } from '../../platform/shared/EnvPicker.tsx';
import { mockViewport, restoreViewport } from '../../ui/shared/testing/viewport.ts';
import { resetHoverQuietForTests } from '../../ui/tooltip/hoverQuiet.ts';
import { setActivityFeed } from '../../hub/activityStore.ts';
import {
  ACC_ASK_BAR_LABEL,
  ACC_COMPACT_NAV_ARIA,
  ACC_ENV_ALL,
  ACC_NAV_EXTENSIONS_TOOLTIP,
  ACC_CRUMB_HOME,
  ACC_CRUMB_NAV,
  ACC_ONB_PRODUCT,
  ACC_SCALE_DETAIL_OWNER,
  ACC_SCALE_OWNER_YOU,
  ADK_NAV_DEPLOYMENTS,
  ADK_RAIL_DESC_DEPLOYMENTS,
  ARIA_COLLAPSE_SIDEBAR,
  ARIA_EXPAND_SIDEBAR,
  accModeNavCollapsedTooltip,
  accCrumbBack,
} from '../../copy.ts';

const APPS = ['billing_assistant', 'gear_advisor', 'support_agent'];
const row = (agent: string): AgentRow => ({
  agent,
  env: 'dev',
  target: 'cloud_run',
  where: 'p / r',
  state: 'serving',
  you_can: ['view', 'chat'],
  stage: 'Dev',
  details: [{ label: ACC_SCALE_DETAIL_OWNER, value: ACC_SCALE_OWNER_YOU }],
});

const Where: React.FC = () => {
  const l = useLocation();
  return <output data-testid="where">{`${l.pathname}${l.search}`}</output>;
};

let testHubClient: HubClient = createFakeHubClient({ transport: 'http' });

const mount = (entry: string, page: React.ReactNode = <button type="button">page</button>) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, enabled: false, staleTime: Infinity } } });
  const rows = APPS.map(row);
  client.setQueryData(keys.apps, APPS);
  setAgentsListForTests({ schema: 'agents-list/v1', rows }, { client: testHubClient, queryClient: client });
  for (const app of APPS) client.setQueryData(keys.deployments(app), { deployments: [] });
  return render(
    <PlatformQueryProvider client={testHubClient} queryClient={client}>
      <ThemeProvider>
        <UiStateProvider>
          <MemoryRouter initialEntries={[entry]}>
            <Shell>{page}</Shell>
            <Where />
          </MemoryRouter>
        </UiStateProvider>
      </ThemeProvider>
    </PlatformQueryProvider>,
  );
};

beforeEach(() => {
  window.localStorage.removeItem(NAV_EXPANDED_STORAGE_KEY);
  window.localStorage.removeItem('acc.topNav.open');
  resetNavRailWidth();
  resetAccModeForTests();
  resetAccCameFrom();
  completeOnboarding('builder', { allModes: true, client: createFakeHubClient() });
  reloadAccNavLists();
  testHubClient = createFakeHubClient({ transport: 'http' });
});

afterEach(() => {
  cleanup();
  window.localStorage.removeItem(NAV_EXPANDED_STORAGE_KEY);
  window.localStorage.removeItem('acc.topNav.open');
  resetNavRailWidth();
  vi.restoreAllMocks();
  restoreViewport();
  setActivityFeed(undefined);
  document.head.querySelectorAll('meta[name="agents-cli-hub"], meta[name="agents-cli-hub-host"]').forEach((m) => m.remove());
  vi.unstubAllGlobals();
  resetAccModeForTests();
});

const layout = () => document.querySelector<HTMLElement>('[data-acc-layout="sidebar"]')!;
const panelWidth = () => layout().style.getPropertyValue('--nav-rail-width') || null;

describe('desktop global top bar + agent-first panel', () => {
  it('hides the left panel on Homes with scroll-reveal lockup, keeps lockup as Home link on agent pages, and places #acc-nav-toggle in the side panel bottom-left corner (`240 <-> 52`)', () => {
    mount(
      ROUTES.DEV_TOOLS_ADK_HOME,
      <div data-acc-zoom-scroller="">
        <h1 data-adk-page-hero="">
          <span data-acc-hero-mark="" />
        </h1>
        <div {...{ [ACC_HOME_SEARCH_ATTR]: 'hero' }} />
      </div>,
    );
    expect(document.querySelector('[data-acc-top-bar]')).toBeTruthy();
    expect(document.querySelector('[data-acc-working-set]')).toBeNull();
    expect(document.querySelector('[data-acc-layout="modes"]')).toBeTruthy();
    expect(document.querySelector('[data-acc-sidebar]')).toBeNull();
    expect(document.getElementById(ACC_NAV_TOGGLE_ID)).toBeNull();
    const homeLockup = document.getElementById(ACC_BAR_LOCKUP_ID)!;
    expect(homeLockup.tagName).toBe('BUTTON');
    expect(homeLockup.tabIndex).toBe(-1);
    expect(homeLockup.querySelector('svg[data-acc-brand-mascot]')).toBeTruthy();
    expect(homeLockup.getAttribute('data-acc-bar-lockup-shown')).toBe('false');
    expect(homeLockup.textContent).toBe(ACC_ONB_PRODUCT);
    const scroller = document.querySelector<HTMLElement>('[data-acc-zoom-scroller]')!;
    scroller.scrollTop = ACC_HOME_HERO_FOLD_SCROLL_PX;
    fireEvent.scroll(scroller);
    expect(homeLockup.getAttribute('data-acc-bar-lockup-shown')).toBe('true');
    expect(homeLockup.tabIndex).toBe(0);
    // C2: the compact search sits right after the lockup, hidden until the hero search (not the mark) passes the fold.
    const barSearch = document.querySelector<HTMLElement>('[data-acc-bar-search]')!;
    expect(barSearch).toBeTruthy();
    // The lockup sits in its reveal slot (`data-acc-home-lockup-slot`); the bar search is the slot's next sibling.
    expect((homeLockup.closest('[data-acc-home-lockup-slot]') ?? homeLockup).nextElementSibling).toBe(barSearch);
    expect(barSearch.getAttribute('data-acc-bar-search-shown')).toBe('false');
    scroller.scrollTop = ACC_HOME_SEARCH_FOLD_SCROLL_PX;
    fireEvent.scroll(scroller);
    expect(barSearch.getAttribute('data-acc-bar-search-shown')).toBe('true');
    expect(within(barSearch).getByRole('combobox').getAttribute('type')).toBe('search');
    scroller.scrollTop = ACC_HOME_HERO_FOLD_SCROLL_PX;
    fireEvent.scroll(scroller);
    expect(barSearch.getAttribute('data-acc-bar-search-shown')).toBe('false');
    const homeMascot = homeLockup.querySelector<SVGSVGElement>('svg[data-acc-brand-mascot]')!;
    fireEvent.pointerEnter(homeLockup, { pointerType: 'mouse' });
    expect(homeMascot.getAttribute('data-mascot-state')).toBe('hover');
    // A page anchor: a click takes Home back to its top and puts focus on its h1 even when h1 had no tabindex.
    const scrollTo = vi.fn();
    scroller.scrollTo = scrollTo as unknown as HTMLElement['scrollTo'];
    const h1 = scroller.querySelector('h1')!;
    fireEvent.click(homeLockup);
    expect(scrollTo).toHaveBeenCalledWith(expect.objectContaining({ top: 0 }));
    expect(document.activeElement).toBe(h1);
    cleanup();

    mount(`/agents/gear_advisor${ROUTES.DEV_TOOLS_ADK_EVAL_RUNS}`);
    expect(document.querySelector('[data-acc-bar-search]')).toBeNull();
    const sidebar = document.querySelector('[data-acc-sidebar]')!;
    expect(sidebar).toBeTruthy();
    expect(panelWidth()).toBe('240px');
    const lockup = document.getElementById(ACC_BAR_LOCKUP_ID)!;
    expect(lockup.tagName).toBe('A');
    expect(lockup.getAttribute('data-acc-bar-lockup')).toBe('link');
    expect(lockup.getAttribute('href')).toBe(ROUTES.DEV_TOOLS_ADK_HOME);
    expect(lockup.querySelector('svg[data-acc-brand-mascot]')).toBeTruthy();
    fireEvent.pointerEnter(lockup, { pointerType: 'mouse' });
    expect(lockup.querySelector('[class*="symbols"]')).toBeNull();

    const toggle = document.getElementById(ACC_NAV_TOGGLE_ID)!;
    expect(sidebar.contains(toggle)).toBe(true);
    expect(toggle.closest('[data-acc-panel-toggle-slot]')?.classList.contains('justify-start')).toBe(true);
    expect(toggle.closest('[data-acc-panel-toggle-slot]')?.classList.contains('justify-end')).toBe(false);
    expect(toggle.getAttribute('aria-label')).toBe(ARIA_COLLAPSE_SIDEBAR);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    const glyph = () => toggle.querySelector('[class*="symbols"]')?.textContent ?? null;
    expect(glyph()).toBe('left_panel_close');

    fireEvent.click(toggle);
    expect(panelWidth()).toBe('52px');
    expect(document.getElementById(ACC_NAV_TOGGLE_ID)!.getAttribute('aria-label')).toBe(ARIA_EXPAND_SIDEBAR);
    expect(document.getElementById(ACC_NAV_TOGGLE_ID)!.getAttribute('aria-expanded')).toBe('false');
    expect(glyph()).toBe('left_panel_open');

    fireEvent.click(document.getElementById(ACC_NAV_TOGGLE_ID)!);
    expect(panelWidth()).toBe('240px');
    expect(document.getElementById(ACC_NAV_TOGGLE_ID)!.getAttribute('aria-label')).toBe(ARIA_COLLAPSE_SIDEBAR);

    // Clicking the logo from an agent page always returns to Home.
    fireEvent.click(lockup);
    expect(screen.getByTestId('where').textContent).toBe(`${ROUTES.DEV_TOOLS_ADK_HOME}`);
  });

  it('persists panel width and collapsed state across different agents and across fresh sessions (`[panel width 240]`)', () => {
    const NavHelper: React.FC = () => {
      const navigate = useNavigate();
      return (
        <>
          <button type="button" data-testid="to-support" onClick={() => navigate(`/agents/support_agent`)} />
          <button type="button" data-testid="to-home" onClick={() => navigate(ROUTES.DEV_TOOLS_ADK_HOME)} />
        </>
      );
    };
    mount(`/agents/gear_advisor${ROUTES.DEV_TOOLS_ADK_EVAL_RUNS}`, <NavHelper />);
    expect(panelWidth()).toBe('240px');
    act(() => setNavRailWidth(320));
    expect(panelWidth()).toBe('320px');
    expect(window.localStorage.getItem(NAV_RAIL_WIDTH_STORAGE_KEY)).toBe('320');

    fireEvent.click(screen.getByTestId('to-support'));
    expect(panelWidth()).toBe('320px');
    fireEvent.click(document.getElementById(ACC_NAV_TOGGLE_ID)!);
    expect(panelWidth()).toBe('52px');
    expect(window.localStorage.getItem(NAV_EXPANDED_STORAGE_KEY)).toBe('false');

    fireEvent.click(screen.getByTestId('to-home'));
    expect(document.querySelector('[data-acc-sidebar]')).toBeNull();

    cleanup();
    syncNavRailWidthFromStorage();
    mount(`/agents/billing_assistant`);
    expect(panelWidth()).toBe('52px');
    fireEvent.click(document.getElementById(ACC_NAV_TOGGLE_ID)!);
    expect(panelWidth()).toBe('320px');
    expect(window.localStorage.getItem(NAV_EXPANDED_STORAGE_KEY)).toBe('true');
  });

  it('keeps drag-to-collapse, drag-to-expand, #acc-nav-toggle, live preview, and localStorage persistence in sync', async () => {
    const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    mount(`/agents/gear_advisor${ROUTES.DEV_TOOLS_ADK_EVAL_RUNS}`);
    act(() => setNavRailWidth(320));
    expect(panelWidth()).toBe('320px');

    const edge = () => screen.getByRole('separator');
    const toggle = () => document.getElementById(ACC_NAV_TOGGLE_ID)!;
    expect(edge().getAttribute('aria-controls')).toBe('acc-nav-panel');
    expect(toggle().getAttribute('aria-expanded')).toBe('true');

    // Drag left below min (128) into live preview (110px): --nav-rail-width follows pointer, still expanded.
    await act(async () => {
      fireEvent.pointerDown(edge(), { button: 0, clientX: 320, pointerId: 1 });
      fireEvent.pointerMove(window, { clientX: 110, pointerId: 1 });
      await nextFrame();
    });
    expect(panelWidth()).toBe('110px');
    expect(toggle().getAttribute('aria-expanded')).toBe('true');

    // Continue past collapse threshold (<= 90): live preview shows 52px collapsed state and toggle glyph flips.
    await act(async () => {
      fireEvent.pointerMove(window, { clientX: 80, pointerId: 1 });
      await nextFrame();
    });
    expect(panelWidth()).toBe('52px');
    expect(toggle().getAttribute('aria-expanded')).toBe('false');

    // Release: commits collapsed state through the same owner as #acc-nav-toggle and preserves 320px width.
    await act(async () => {
      fireEvent.pointerUp(window, { clientX: 80, pointerId: 1 });
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(panelWidth()).toBe('52px');
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
    expect(window.localStorage.getItem(NAV_EXPANDED_STORAGE_KEY)).toBe('false');
    expect(window.localStorage.getItem(NAV_RAIL_WIDTH_STORAGE_KEY)).toBe('320');

    // Clicking #acc-nav-toggle expands back to 320px; dragging to collapse then reloading restores collapsed.
    fireEvent.click(toggle());
    expect(panelWidth()).toBe('320px');
    expect(window.localStorage.getItem(NAV_EXPANDED_STORAGE_KEY)).toBe('true');

    // Collapse via toggle, then drag the collapsed rail's edge outward past threshold into snap zone (110px) to expand back to 320px.
    fireEvent.click(toggle());
    expect(panelWidth()).toBe('52px');
    await act(async () => {
      fireEvent.pointerDown(edge(), { button: 0, clientX: 52, pointerId: 2 });
      fireEvent.pointerMove(window, { clientX: 110, pointerId: 2 });
      await nextFrame();
    });
    expect(panelWidth()).toBe('110px');
    expect(toggle().getAttribute('aria-expanded')).toBe('true');
    await act(async () => {
      fireEvent.pointerUp(window, { clientX: 110, pointerId: 2 });
    });
    expect(panelWidth()).toBe('320px');
    expect(toggle().getAttribute('aria-expanded')).toBe('true');
    expect(window.localStorage.getItem(NAV_EXPANDED_STORAGE_KEY)).toBe('true');
    expect(window.localStorage.getItem(NAV_RAIL_WIDTH_STORAGE_KEY)).toBe('320');

    // Drag to collapse again and remount: collapsed state and saved width persist into a fresh session.
    await act(async () => {
      fireEvent.pointerDown(edge(), { button: 0, clientX: 320, pointerId: 3 });
      fireEvent.pointerMove(window, { clientX: 80, pointerId: 3 });
      await nextFrame();
      fireEvent.pointerUp(window, { clientX: 80, pointerId: 3 });
      await new Promise((r) => setTimeout(r, 0));
    });
    cleanup();
    syncNavRailWidthFromStorage();
    mount(`/agents/billing_assistant`);
    expect(panelWidth()).toBe('52px');
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
  });

  it('mounts the left panel when entering an agent from Home and returns via either logo or Home crumb', () => {
    const AgentTrigger: React.FC = () => {
      const navigate = useNavigate();
      return (
        <button
          type="button"
          data-testid="enter-agent"
          onClick={() => navigate(`/agents/gear_advisor`)}
        />
      );
    };
    mount(ROUTES.DEV_TOOLS_ADK_HOME, <AgentTrigger />);
    expect(document.querySelector('[data-acc-sidebar]')).toBeNull();
    expect(document.getElementById(ACC_BAR_LOCKUP_ID)!.getAttribute('data-acc-bar-lockup')).toBe('static');

    fireEvent.click(screen.getByTestId('enter-agent'));
    expect(screen.getByTestId('where').textContent).toBe(`/agents/gear_advisor`);
    expect(document.querySelector('[data-acc-sidebar]')).toBeTruthy();
    expect(document.getElementById(ACC_BAR_LOCKUP_ID)!.getAttribute('data-acc-bar-lockup')).toBe('link');

    fireEvent.click(document.getElementById('acc-crumb-home')!);
    expect(screen.getByTestId('where').textContent).toBe(`${ROUTES.DEV_TOOLS_ADK_HOME}`);
    expect(document.querySelector('[data-acc-sidebar]')).toBeNull();
    expect(document.getElementById(ACC_BAR_LOCKUP_ID)!.getAttribute('data-acc-bar-lockup')).toBe('static');
  });

  it('draws 2-level AccAgentBreadcrumb (`Home / <agent>`) across panel clicks, climbs to Home on Back, and expands top-bar inline search via #acc-nav-search or ⌘K', async () => {
    mount(`/agents/gear_advisor${ROUTES.DEV_TOOLS_ADK_EVAL_RUNS}`);
    const nav = screen.getByRole('navigation', { name: ACC_CRUMB_NAV });
    const labels = within(nav)
      .getAllByRole('listitem')
      .map((li) => li.textContent?.replace(/^\//, ''));
    expect(labels).toEqual([ACC_CRUMB_HOME, 'gear_advisor']);
    const search = document.getElementById(ACC_NAV_SEARCH_ID)!;
    expect(document.querySelector('[data-acc-tab-strip-tabs]')!.contains(search)).toBe(true);
    expect(document.querySelector('[data-acc-top-bar-end]')!.contains(search)).toBe(false);
    const divider = document.querySelector('[data-acc-search-divider]')!;
    expect(nav.compareDocumentPosition(divider) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(divider.compareDocumentPosition(search) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    fireEvent.click(document.querySelector('[data-nav-row="deployments"]')!);
    expect(screen.getByTestId('where').textContent).toBe(`/agents/gear_advisor${ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS}`);
    const nextLabels = within(screen.getByRole('navigation', { name: ACC_CRUMB_NAV }))
      .getAllByRole('listitem')
      .map((li) => li.textContent?.replace(/^\//, ''));
    expect(nextLabels).toEqual([ACC_CRUMB_HOME, 'gear_advisor']);

    // Top-bar Search icon expands inline with the Home bar dropdown (no modal lightbox or current-agent scope pill).
    expect(document.querySelector('[data-acc-command-bar]')).toBeNull();
    expect(document.querySelector('[data-home-search-panel="bar"]')).toBeNull();
    fireEvent.click(document.getElementById(ACC_NAV_SEARCH_ID)!);
    expect(document.querySelector('[data-acc-command-bar]')).toBeNull();
    expect(document.querySelector('[data-o22-mark="ask-a-2"]')).toBeNull();
    expect(document.querySelector('[data-home-search-panel="bar"]')).toBeTruthy();
    expect(screen.getByRole('combobox')).toBeTruthy();
    expect(screen.getByTestId('where').textContent).toBe(`/agents/gear_advisor${ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS}`);

    // ⌘K closes the inline top-bar search and opens it again.
    fireEvent.keyDown(window, { key: 'k', metaKey: true });
    await waitFor(() => expect(document.querySelector('[data-home-search-panel="bar"]')).toBeNull());
    fireEvent.keyDown(window, { key: 'k', metaKey: true });
    expect(document.querySelector('[data-home-search-panel="bar"]')).toBeTruthy();
    expect(document.querySelector('[data-acc-command-bar]')).toBeNull();
    fireEvent.keyDown(window, { key: 'k', metaKey: true });
    await waitFor(() => expect(document.querySelector('[data-home-search-panel="bar"]')).toBeNull());

    const back = screen.getByRole('button', { name: accCrumbBack(ACC_CRUMB_HOME) });
    fireEvent.click(back);
    expect(screen.getByTestId('where').textContent).toBe(`${ROUTES.DEV_TOOLS_ADK_HOME}`);
    expect(document.getElementById(ACC_NAV_SEARCH_ID)).toBeNull();
    // On Home, ⌘K never opens the lightbox: it belongs to the inline Home search.
    fireEvent.keyDown(window, { key: 'k', metaKey: true });
    expect(document.querySelector('[data-acc-command-bar]')).toBeNull();
    expect(screen.queryByRole('dialog', { name: ACC_ASK_BAR_LABEL })).toBeNull();
  });

  it('omits left ViewsNav sidebar on Home and Fleet while keeping host === remote read-only lock', () => {
    act(() => setAccHostOverride('remote'));
    mount(ROUTES.DEV_TOOLS_ADK_HOME);
    expect(getAccModeSnapshot()).toMatchObject({ host: 'remote' });
    expect(getCapabilities()).toMatchObject({ isRemote: true, canWrite: false, canWriteCloud: false });
    expect(document.querySelector('[data-acc-sidebar]')).toBeNull();
    expect(document.querySelector('[data-acc-mode-corner]')).toBeNull();
    cleanup();

    act(() => setAccMode('manager'));
    mount(ROUTES.DEV_TOOLS_ADK_FLEET);
    expect(getAccModeSnapshot()).toMatchObject({ mode: 'manager', host: 'remote' });
    expect(getCapabilities()).toMatchObject({ isRemote: true, canWrite: false, canWriteCloud: false });
    expect(document.querySelector('[data-acc-sidebar]')).toBeNull();
    expect(document.querySelector('[data-acc-mode-corner]')).toBeNull();
  });

  it('leaves the shell interactive with no onboarding portal on a deep link before onboarding, then opens onboarding on Home', async () => {
    resetOnboarding(createFakeHubClient());
    const ToHome: React.FC = () => {
      const navigate = useNavigate();
      return (
        <button type="button" data-testid="go-home" onClick={() => navigate(ROUTES.DEV_TOOLS_ADK_HOME)}>
          home
        </button>
      );
    };
    mount('/agents/gear_advisor/eval-runs?run=run-123', <ToHome />);
    expect(document.getElementById('acc-mode-onboarding')).toBeNull();
    expect(document.querySelector('[data-acc-frame]')?.hasAttribute('inert')).toBe(false);
    expect(document.documentElement.dataset.accOnboarding).toBeUndefined();
    expect(getAccModeSnapshot().mode).toBe('builder');
    expect(getOnboardMode()).toBe('');

    fireEvent.click(screen.getByTestId('go-home'));
    await waitFor(() => expect(document.getElementById('acc-mode-onboarding')).not.toBeNull());
    expect(document.querySelector('[data-acc-frame]')?.hasAttribute('inert')).toBe(true);
    expect(document.documentElement.dataset.accOnboarding).toBe('open');
  });

  it('keeps initial onboarding closed across Home filter/sort after ?cmd=scaffold.create, clears on completion, and opens in a fresh plain tab (#1918)', async () => {
    resetOnboarding(createFakeHubClient());
    const HomeTableControls: React.FC = () => {
      const [, setParams] = useSearchParams();
      return (
        <button
          type="button"
          data-testid="filter-and-sort"
          onClick={() =>
            setParams(
              (prev) => {
                const next = new URLSearchParams(prev);
                next.set('q', 'pirate');
                next.set('sort', 'latency:desc');
                return next;
              },
              { replace: true },
            )
          }
        >
          filter
        </button>
      );
    };
    mount('/?cmd=scaffold.create', <HomeTableControls />);
    // useFollow consumes ?cmd=scaffold.create, records per-tab sessionStorage deferral, and replaces URL to Home.
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe(ROUTES.DEV_TOOLS_ADK_HOME));
    expect(sessionStorage.getItem(CLI_ONBOARD_DEFER_KEY)).toBe('1');
    expect(document.getElementById('acc-mode-onboarding')).toBeNull();
    expect(document.querySelector('[data-acc-frame]')?.hasAttribute('inert')).toBe(false);
    expect(document.documentElement.dataset.accOnboarding).toBeUndefined();
    expect(getOnboardMode()).toBe('');

    // Home's Agents table updates filters/sort via setSearchParams(..., { replace: true }), which drops history state.
    fireEvent.click(screen.getByTestId('filter-and-sort'));
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/?q=pirate&sort=latency%3Adesc'));
    expect(document.getElementById('acc-mode-onboarding')).toBeNull();
    expect(document.querySelector('[data-acc-frame]')?.hasAttribute('inert')).toBe(false);
    expect(document.documentElement.dataset.accOnboarding).toBeUndefined();

    // A fresh plain Home visit (new tab with empty sessionStorage) opens the onboarding wizard.
    cleanup();
    sessionStorage.clear();
    mount(ROUTES.DEV_TOOLS_ADK_HOME);
    await waitFor(() => expect(document.getElementById('acc-mode-onboarding')).not.toBeNull());
    expect(document.querySelector('[data-acc-frame]')?.hasAttribute('inert')).toBe(true);
    expect(document.documentElement.dataset.accOnboarding).toBe('open');

    // Completing onboarding clears any CLI deferral flag too.
    sessionStorage.setItem(CLI_ONBOARD_DEFER_KEY, '1');
    act(() => completeOnboarding('builder', { allModes: true, client: createFakeHubClient() }));
    expect(sessionStorage.getItem(CLI_ONBOARD_DEFER_KEY)).toBeNull();
  });

  it('shows the full-page 2-step onboarding portal on a first visit, marks the shell inert, and closes cleanly on start', async () => {
    resetOnboarding(createFakeHubClient());
    mount(ROUTES.DEV_TOOLS_ADK_HOME);
    const onboarding = await waitFor(() => {
      const el = document.getElementById('acc-mode-onboarding');
      expect(el).not.toBeNull();
      return el!;
    });
    expect(document.querySelector('[data-acc-welcome]')).toBeTruthy();
    expect(onboarding.tagName).toBe('SECTION');
    expect(onboarding.hasAttribute('aria-modal')).toBe(false);
    expect(document.documentElement.dataset.accOnboarding).toBe('open');
    expect(document.querySelector('[data-acc-frame]')?.hasAttribute('inert')).toBe(true);
    expect(document.querySelector('[data-acc-tab-strip]')).toBeTruthy();
    fireEvent.click(document.getElementById('acc-mode-onboarding-start')!);
    await screen.findByRole('button', { name: 'Get started' });
    fireEvent.click(document.getElementById('acc-mode-onboarding-start')!);
    expect(document.querySelector('[data-acc-frame]')?.hasAttribute('inert')).toBe(false);
    expect(screen.getByTestId('where').textContent).toBe(ROUTES.DEV_TOOLS_ADK_HOME);
    await waitFor(() => expect(document.querySelector('[data-acc-welcome]')).toBeNull());
  });

  it('omits left-nav hint icons/dots and places Search, Extensions (widgets puzzle menu -> right-hand Sheet drawer in both modes per B5), Settings, and Account in AccTopBarEnd', async () => {
    mount(`/agents/gear_advisor`);
    expect(document.querySelector('[data-nav-row="playground"][data-nav-hint]')).toBeNull();
    expect(document.querySelector('[data-nav-row="inspector"][data-nav-hint]')).toBeNull();
    expect(document.querySelector('[data-acc-nav-dot]')).toBeNull();
    // With no installed extension panels, the Extensions group and placeholder Insights row stay absent.
    expect(document.querySelector('[data-acc-mode-group="extensions"]')).toBeNull();
    expect(document.querySelector('[data-nav-row="insights"]')).toBeNull();
    expect(document.querySelector('[data-nav-source]')).toBeNull();
    expect(document.querySelector('[data-acc-panel-foot]')).toBeNull();

    const ext = document.getElementById(ACC_NAV_EXTENSIONS_ID)!;
    expect(ext).toBeTruthy();
    expect(ext.textContent).toContain('widgets');
    expect(ext.getAttribute('aria-haspopup')).toBe('dialog');
    expect(ext.getAttribute('aria-expanded')).toBe('false');
    expect(document.getElementById(ACC_NAV_SEARCH_ID)).toBeTruthy();
    expect(document.getElementById(ACC_NAV_SETTINGS_ID)).toBeTruthy();
    expect(document.getElementById(ACC_NAV_ACCOUNT_ID)).toBeTruthy();
    fireEvent.click(ext);
    // Opens the right-hand Sheet drawer directly without changing the URL or breadcrumb.
    expect(screen.getByTestId('where').textContent).toBe(`/agents/gear_advisor`);
    const drawer = await screen.findByRole('dialog');
    expect(drawer.id).toBe(ACC_EXTENSIONS_DRAWER_ID);
    expect(drawer.getAttribute('data-ui-sheet')).toBe('right');
    expect(ext.getAttribute('aria-expanded')).toBe('true');
    expect(ext.getAttribute('aria-controls')).toBe(ACC_EXTENSIONS_DRAWER_ID);
    expect(
      within(screen.getByRole('navigation', { name: ACC_CRUMB_NAV }))
        .getAllByRole('listitem')
        .map((li) => li.textContent?.replace(/^\//, '')),
    ).toEqual([ACC_CRUMB_HOME, 'gear_advisor']);
    fireEvent.keyDown(drawer, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    cleanup();
    act(() => setAccMode('manager'));
    mount(ROUTES.DEV_TOOLS_ADK_FLEET);
    expect(document.querySelector('[data-acc-mode-group="extensions"]')).toBeNull();
    // B5: Extensions icon remains visible in Manager top bar.
    expect(document.getElementById(ACC_NAV_EXTENSIONS_ID)).toBeTruthy();
    expect(document.getElementById(ACC_NAV_SETTINGS_ID)).toBeTruthy();
    expect(document.getElementById(ACC_NAV_ACCOUNT_ID)).toBeTruthy();
    expect(document.querySelector('[data-nav-row="search"]')).toBeNull();
  });

  it('reads listAgents via AccCommandBar with zero listDeployments or getTraceSeries waterfall at 2,400 agents', async () => {
    const scenario = createFakeFleetHubClient({ scenario: 'global', now: Date.UTC(2026, 10, 8) });
    const listAgents = vi.fn((...args: Parameters<typeof scenario.listAgents>) => scenario.listAgents(...args));
    const getTraceSeries = vi.fn((...args: Parameters<typeof scenario.getTraceSeries>) => scenario.getTraceSeries(...args));
    const listDeployments = vi.spyOn(hubMappers, 'listDeployments');
    const clientOverride = withHubOverrides(scenario, { listAgents, getTraceSeries });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <PlatformQueryProvider client={clientOverride} queryClient={client}>
        <ThemeProvider>
          <UiStateProvider>
            <MemoryRouter initialEntries={['/agents/gear_advisor']}>
              <Shell>
                <button type="button">page</button>
              </Shell>
            </MemoryRouter>
          </UiStateProvider>
        </ThemeProvider>
      </PlatformQueryProvider>,
    );
    await waitFor(() => expect(listAgents).toHaveBeenCalled());
    fireEvent.click(document.getElementById(ACC_NAV_SEARCH_ID)!);
    const input = screen.getByRole('combobox');
    fireEvent.change(input, { target: { value: 'agents in production' } });
    await waitFor(() => expect(screen.getAllByRole('option')[0].textContent).toMatch(/agents/));
    expect(listDeployments).not.toHaveBeenCalled();
    expect(getTraceSeries).not.toHaveBeenCalled();
    expect(client.getQueryCache().findAll({ queryKey: ['adk', 'deployments'] })).toHaveLength(0);
    expect(client.getQueryCache().findAll({ queryKey: ['adk', 'metrics'] })).toHaveLength(0);
  });
});

describe('<640px responsive phone layout', () => {
  it('renders global top bar on phone width, opens AccCommandBar via #acc-nav-search, opens AccCompactNavSheet via upper-left #acc-nav-toggle before the logo, and keeps logo linking to Home', () => {
    mockViewport(390);
    mount(`/agents/gear_advisor`);
    const topBar = document.querySelector('[data-acc-top-bar]')!;
    expect(topBar).toBeTruthy();
    expect(document.querySelector('[data-acc-compact-bar]')).toBeNull();
    const lockup = document.getElementById(ACC_BAR_LOCKUP_ID)!;
    expect(lockup.getAttribute('data-acc-bar-lockup')).toBe('link');
    const toggle = document.getElementById(ACC_NAV_TOGGLE_ID)!;
    const trigger = toggle.closest('[data-acc-compact-toggle]')!;
    expect(topBar.contains(trigger)).toBe(true);
    expect(trigger.classList.contains('fixed')).toBe(false);
    expect(toggle.compareDocumentPosition(lockup) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    fireEvent.click(toggle);
    const navSheet = screen.getByRole('dialog', { name: ACC_COMPACT_NAV_ARIA });
    const sheetToggle = navSheet.querySelector(`#${ACC_NAV_TOGGLE_ID}`)!;
    const deploymentsRow = navSheet.querySelector('[data-nav-row="deployments"]')!;
    expect(sheetToggle).toBeTruthy();
    expect(deploymentsRow).toBeTruthy();
    expect(sheetToggle.compareDocumentPosition(deploymentsRow) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.keyDown(document, { key: 'Escape' });

    fireEvent.click(document.getElementById(ACC_NAV_SEARCH_ID)!);
    expect(document.querySelector('[data-home-search-panel="bar"]')).toBeTruthy();
    expect(screen.getByRole('combobox')).toBeTruthy();
  });

  it('keeps the bar one row with no mode corner, left top-nav toggle, or Settings mode options at phone width (`[phone top bar]`)', () => {
    mockViewport(390);
    mount(ROUTES.DEV_TOOLS_ADK_HOME);
    const row = document.querySelector('[data-acc-top-bar] > div')!;
    expect(row.className).not.toContain('flex-wrap');
    expect(document.querySelector('[data-acc-mode-corner]')).toBeNull();
    expect(document.getElementById('acc-top-nav-toggle')).toBeNull();
    expect(document.querySelector('[data-acc-sidebar]')).toBeNull();
    fireEvent.click(document.getElementById(ACC_NAV_SETTINGS_ID)!);
    expect(document.querySelector('[data-acc-mode-option]')).toBeNull();
    fireEvent.keyDown(document, { key: 'Escape' });
  });

  it('keeps mode dropdown and left top-level ViewsNav out of top bar and Settings on desktop', () => {
    mount(ROUTES.DEV_TOOLS_ADK_HOME);
    expect(document.getElementById('acc-top-nav-toggle')).toBeNull();
    expect(document.querySelector('[data-acc-mode-corner]')).toBeNull();
    cleanup();

    mount(`/agents/gear_advisor${ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS}`);
    expect(document.querySelector('[data-acc-mode-corner]')).toBeNull();
    expect(document.getElementById('acc-top-nav-toggle')).toBeNull();
    fireEvent.click(document.getElementById(ACC_NAV_SETTINGS_ID)!);
    expect(document.querySelector('[data-acc-mode-option]')).toBeNull();
  });

  it('clicking the top-bar lockup in Manager clears ?scope=group:<id> and lands on unified Home', () => {
    mockViewport(390);
    act(() => setAccMode('manager'));
    mount(`${ROUTES.DEV_TOOLS_ADK_MONITORING}?scope=group%3Acommerce`);
    fireEvent.click(document.getElementById(ACC_BAR_LOCKUP_ID)!);
    expect(screen.getByTestId('where').textContent).toBe(`${ROUTES.DEV_TOOLS_ADK_HOME}`);
  });
});

describe('single-agent pick pages & AdkEnvFilter', () => {
  it('Playground and Inspector render Pick tables when unscoped and route on row click', () => {
    mount(ROUTES.DEV_TOOLS_ADK_PLAYGROUND, <PlaygroundView />);
    expect(document.querySelector('[data-agent-pick="adk-playground-pick"]')).toBeTruthy();
    fireEvent.click(document.querySelector('[data-agent-pick="adk-playground-pick"] [data-agent="support_agent"]')!);
    expect(screen.getByTestId('where').textContent).toBe(`/agents/support_agent${ROUTES.DEV_TOOLS_ADK_PLAYGROUND}`);

    cleanup();
    mount(`${ROUTES.DEV_TOOLS_ADK}/inspector`, <InspectorView />);
    expect(document.querySelector('[data-agent-pick="adk-inspector-pick"]')).toBeTruthy();
  });

  it('leads AdkEnvFilter with Env: all, formats canonical environment labels, and deduplicates environments', () => {
    let picked = '';
    render(<EnvFilter id="env" envs={['dev', 'prd', 'dev']} value={ADK_ENV_ALL} onChange={(v) => (picked = v)} />);
    const trigger = document.getElementById('env')!;
    expect(trigger.textContent).toContain(ACC_ENV_ALL);
    fireEvent.click(trigger);
    expect(screen.getAllByText('Env: Development')).toHaveLength(1);
    fireEvent.click(screen.getByText('Env: Production'));
    expect(picked).toBe('prd');
  });

  it('shows quiet hover tooltips on compact top-bar controls and collapsed agent-rail rows only', () => {
    resetHoverQuietForTests();
    window.localStorage.setItem(NAV_EXPANDED_STORAGE_KEY, 'false');
    mount(`/agents/gear_advisor${ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS}`);

    // Desktop top-bar search is an inline search box (no hover tooltip); compact icon buttons keep tooltips.
    fireEvent.mouseEnter(document.getElementById(ACC_NAV_SEARCH_ID)!);
    expect(screen.queryByRole('tooltip')).toBeNull();
    fireEvent.mouseLeave(document.getElementById(ACC_NAV_SEARCH_ID)!);

    fireEvent.mouseEnter(document.getElementById(ACC_NAV_EXTENSIONS_ID)!);
    expect(screen.getByRole('tooltip').textContent).toBe(ACC_NAV_EXTENSIONS_TOOLTIP);
    fireEvent.mouseLeave(document.getElementById(ACC_NAV_EXTENSIONS_ID)!);

    const collapsedRow = document.querySelector<HTMLElement>('[data-acc-mode-nav] [data-nav-row="deployments"]')!;
    fireEvent.mouseEnter(collapsedRow);
    expect(screen.getByRole('tooltip').textContent).toBe(
      accModeNavCollapsedTooltip(ADK_NAV_DEPLOYMENTS, ADK_RAIL_DESC_DEPLOYMENTS),
    );
    fireEvent.mouseLeave(collapsedRow);

    cleanup();
    window.localStorage.setItem(NAV_EXPANDED_STORAGE_KEY, 'true');
    mount(`/agents/gear_advisor${ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS}`);
    const expandedRow = document.querySelector<HTMLElement>('[data-acc-mode-nav] [data-nav-row="deployments"]')!;
    fireEvent.mouseEnter(expandedRow);
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('keeps the activity stream open on Home via FollowProvider without mounting #acc-activity-strip', () => {
    const fetchSpy = vi.fn(() => new Promise<Response>(() => undefined));
    vi.stubGlobal('fetch', fetchSpy);
    const meta = document.createElement('meta');
    meta.name = 'agents-cli-hub';
    meta.content = '/api/v1';
    document.head.append(meta);
    mount(ROUTES.DEV_TOOLS_ADK_HOME);
    expect(document.getElementById('acc-activity-strip')).toBeNull();
    expect(document.querySelector('[data-acc-follow-controls]')).toBeNull();
    expect(fetchSpy).toHaveBeenCalledWith('/api/v1/stream?offset=0', expect.anything());
  });
});
