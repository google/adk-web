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
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { PlatformQueryProvider } from '../../../platform/query/index.ts';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import {
  ACC_ADD_SECTION_LABEL,
  ACC_EXT_AGENTS_TITLE,
  ACC_GROUP_COST,
  ACC_GROUP_GOVERNANCE,
  ACC_GROUP_INVENTORY,
  ACC_GROUP_ISSUES,
  ACC_HOME_RAIL,
  ACC_HOME_SEARCH_PLACEHOLDER_BUILDER,
  ACC_KM_TITLE,
  ACC_ONB_PRODUCT,
  ACC_PICK_AGENTS,
  ACC_FLEET_ENV_CLEAR,
  ACC_VIEW_TAB_EDIT,
  ACC_VIEW_TAB_NEW,
  ACC_VIEW_TABS_LABEL,
  ADK_FLEET_MAP_TITLE,
} from '../../../copy.ts';
import { ROUTES } from '../../../routes.ts';
import { clearAgentsListCache } from '../../../hub/agentsList.ts';
import type { HubClient } from '../../../hub/HubClient.ts';
import { createFakeHubClient } from '../../../hub/testing/createFakeHubClient.ts';
import { createFakeFleetHubClient } from '../../../hub/testing/createFakeHubClient.ts';
import { ExtensionHostProvider, createExtensionHost } from '../../../platform/extensions/index.ts';
import type { ExtensionSpec } from '../../../platform/extensions/spec.ts';
import { resetExtensionLayoutForTests, setExtensionPinned } from '../../../platform/extensions/extensionLayout.ts';
import { setAccMode, resetAccModeForTests } from '../../../platform/shared/mode.ts';
import { resetAttentionDone } from '../../../platform/fleet/attentionDone.ts';
import {
  DEFAULT_VIEW_SCOPE,
  clearViewLayout,
  resetCustomViews,
  resetViewLayoutStoresForTests,
  resetViewEnvForTests,
  getViewEnv,
  setViewEnv,
  saveCustomView,
} from '../../../platform/views/index.ts';
import { homeScrollSlot, setHomeScrollSlot } from '../../../platform/fleet/homeScrollMemory.ts';
import { UnifiedHome } from '../UnifiedHome.tsx';

vi.setConfig({ testTimeout: 15_000 });

const observerCallbacks = new Set<IntersectionObserverCallback>();

class MockIntersectionObserver implements IntersectionObserver {
  readonly root: Element | Document | null = null;
  readonly rootMargin = '';
  readonly thresholds: readonly number[] = [];
  private readonly cb: IntersectionObserverCallback;

  constructor(cb: IntersectionObserverCallback) {
    this.cb = cb;
    observerCallbacks.add(cb);
  }
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {
    observerCallbacks.delete(this.cb);
  }
  takeRecords(): IntersectionObserverEntry[] {
    return [];
  }
}

function triggerAgentsIntersection(): void {
  act(() => {
    for (const cb of [...observerCallbacks]) {
      cb([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver);
    }
  });
}

/** The element with `id`, failing (so `waitFor` retries) until it exists. */
const byId = (id: string): HTMLElement => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`#${id} is not on the page yet`);
  return el;
};

const Where: React.FC = () => {
  const loc = useLocation();
  return <output data-testid="where">{`${loc.pathname}${loc.search}`}</output>;
};

const renderUnifiedHome = (client: ReturnType<typeof createFakeHubClient>, at: string = ROUTES.DEV_TOOLS_ADK_HOME) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <ThemeProvider>
      <PlatformQueryProvider client={client} queryClient={qc}>
        <MemoryRouter initialEntries={[at]}>
          <Routes>
            <Route path={ROUTES.DEV_TOOLS_ADK_HOME} element={<UnifiedHome />} />
            <Route path="*" element={<p>navigated</p>} />
          </Routes>
          <Where />
        </MemoryRouter>
      </PlatformQueryProvider>
    </ThemeProvider>,
  );
};

describe('UnifiedHome', () => {
  beforeEach(() => {
    clearAgentsListCache();
    resetAttentionDone();
    resetAccModeForTests();
    resetCustomViews();
    resetExtensionLayoutForTests();
    observerCallbacks.clear();
    vi.stubGlobal('IntersectionObserver', MockIntersectionObserver);
    window.localStorage.clear();
    resetViewLayoutStoresForTests();
    resetViewEnvForTests();
    setAccMode('builder');
  });

  afterEach(() => {
    cleanup();
    clearAgentsListCache();
    resetAccModeForTests();
    resetCustomViews();
    resetExtensionLayoutForTests();
    observerCallbacks.clear();
    vi.unstubAllGlobals();
    for (const id of ['builder', 'manager', 'latency-watch']) clearViewLayout(id);
    window.localStorage.clear();
    resetViewEnvForTests();
  });

  it('opens on Fleet overview (first default tab, with Key metrics) on the main canvas without a wave band, shifts All agents to second, and omits global modules and Needs attention', async () => {
    saveCustomView({
      id: 'latency-watch',
      name: 'Latency Watch',
      description: 'p95 spikes across gateways',
      category: 'custom',
      builtin: false,
      scope: DEFAULT_VIEW_SCOPE,
      sections: [{ id: 'sec-metrics', type: 'key_metrics' }],
    });
    const client = createFakeFleetHubClient({ scenario: 'small', now: Date.UTC(2026, 10, 8) });
    renderUnifiedHome(client);

    expect(screen.getByRole('heading', { level: 1, name: ACC_ONB_PRODUCT })).toBeTruthy();
    expect(document.querySelector('[data-adk-page-hero]')).toBeTruthy();

    const input = await waitFor(() => screen.getByPlaceholderText(ACC_HOME_SEARCH_PLACEHOLDER_BUILDER));
    expect(document.getElementById('acc-home-agent-search-quick-jump')).toBeNull();

    // No global modules or Needs attention above the wave band.
    expect(document.getElementById('adk-home-global-modules')).toBeNull();
    expect(document.getElementById('acc-home-attention')).toBeNull();
    expect(document.getElementById('acc-attention-table')).toBeNull();

    // One tab strip: Fleet overview (open, bare `/`), All agents (`/?view=agents`), then custom views.
    const tablist = screen.getByRole('tablist', { name: ACC_VIEW_TABS_LABEL });
    expect(input.compareDocumentPosition(tablist) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Fleet overview', 'All agents', 'Latency Watch']);
    expect(screen.getByRole('tab', { name: 'Fleet overview' }).getAttribute('aria-selected')).toBe('true');
    expect(document.getElementById('acc-home-views-strip')).toBeNull();
    expect(document.querySelector('[data-home-view-pill]')).toBeNull();
    // Analytical built-ins are templates on /views/new, never tabs.
    for (const name of ['Evaluations', 'Cost & cache', 'Errors', 'Agent quality']) {
      expect(screen.queryByRole('tab', { name })).toBeNull();
    }
    const plus = screen.getByRole('button', { name: ACC_VIEW_TAB_NEW });
    expect(tablist.contains(plus)).toBe(false);
    expect(tablist.querySelector('button:not([role="tab"])')).toBeNull();
    expect(screen.getByRole('button', { name: 'More for Fleet overview' })).toBeTruthy();

    // Fleet overview holds Key metrics first, then Fleet map, Inventory & quality, Cost & usage, Active issues, Governance.
    await waitFor(
      () =>
        expect(
          [...document.querySelectorAll('[data-home-group-stack] > section[data-home-group]')].map((el) => el.getAttribute('data-home-group')),
        ).toEqual(['kpis', 'fleet', 'inventory', 'cost', 'issues', 'governance']),
      { timeout: 10_000 },
    );
    expect(document.getElementById('acc-home-view-band')).toBeNull();
    expect(document.querySelector('[data-acc-wave-band], [data-acc-wave-ground]')).toBeNull();
    expect(byId('adk-home').className.split(/\s+/)).toContain('bg-ui-surface');
    expect(byId('adk-home').contains(byId('acc-home-group-kpis'))).toBe(true);

    // R3.1a: the view ends with the Add new section row.
    expect(screen.getByPlaceholderText(ACC_ADD_SECTION_LABEL)).toBeTruthy();

    // Browse all agents footer item was retired from the search dropdown on an empty query; a typed query shows the fleet-search footer row.
    fireEvent.focus(input);
    await waitFor(() => expect(document.getElementById('acc-home-agent-search-panel')).toBeTruthy());
    expect(document.querySelector('[data-home-search-footer]')).toBeNull();

    fireEvent.change(input, { target: { value: 'agent' } });
    const fleetFooter = await waitFor(() => {
      const btn = document.querySelector<HTMLElement>('[data-home-search-footer] [data-home-search-kind="fleet-search"]');
      expect(btn).toBeTruthy();
      return btn!;
    });
    fireEvent.click(fleetFooter);
    await waitFor(() => {
      expect(screen.getByTestId('where').textContent).toBe('/?view=agents&ask=%22agent%22');
    });
  });

  it('opens the All agents tab at /?view=agents with the lazy Agents table, keeps view folds separate, and opens + at /views/new', async () => {
    const client = createFakeFleetHubClient({ scenario: 'small', now: Date.UTC(2026, 10, 8) });
    const evalSummarySpy = vi.spyOn(client, 'summarizeEvalRuns');
    renderUnifiedHome(client, '/?view=agents');
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/?view=agents'));
    await waitFor(() => expect(screen.getByRole('tab', { name: 'All agents' }).getAttribute('aria-selected')).toBe('true'));

    const agentsGroup = await waitFor(() => byId('acc-home-group-agents'));
    expect(agentsGroup.querySelector('[data-home-agents-lazy="pending"]')).toBeTruthy();
    expect(document.getElementById('acc-home-all-table')).toBeNull();
    expect(evalSummarySpy).not.toHaveBeenCalled();

    triggerAgentsIntersection();
    const agentsTable = await waitFor(() => byId('acc-home-all-table'));
    const cols = Array.from(agentsTable.querySelectorAll('thead th'))
      .map((th) => th.getAttribute('data-col'))
      .filter((c): c is string => Boolean(c) && c !== 'register');
    expect(cols).toEqual(['agent', 'lifecycle', 'status', 'runtime', 'latency', 'spend']);
    expect(agentsTable.querySelectorAll('tbody tr').length).toBeLessThanOrEqual(10);

    // Folding a Fleet overview section leaves All agents' layout untouched.
    fireEvent.click(screen.getByRole('tab', { name: 'Fleet overview' }));
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/'));
    await waitFor(() => expect(document.getElementById('acc-home-group-fleet')).toBeTruthy(), { timeout: 10_000 });
    fireEvent.click(document.querySelector('#acc-home-group-fleet [data-home-group-toggle]')!);
    await waitFor(() => expect(JSON.parse(window.localStorage.getItem('acc.views.layout.fleet.folded') ?? '[]')).toEqual(['fleet']));
    expect(window.localStorage.getItem('acc.views.layout.agents.folded')).toBeNull();

    cleanup();
    renderUnifiedHome(client);
    fireEvent.click(await waitFor(() => screen.getByRole('button', { name: ACC_VIEW_TAB_NEW })));
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe(ROUTES.DEV_TOOLS_ADK_NEW_VIEW));
  });

  it('opens a custom view as its own tab, built from the same sections, and Edit from its menu', async () => {
    saveCustomView({
      id: 'latency-watch',
      name: 'Latency Watch',
      description: '',
      category: 'custom',
      builtin: false,
      scope: DEFAULT_VIEW_SCOPE,
      sections: [
        { id: 'sec-metrics', type: 'key_metrics' },
        { id: 'sec-cost', type: 'cost' },
      ],
    });
    const client = createFakeFleetHubClient({ scenario: 'small', now: Date.UTC(2026, 10, 8) });
    renderUnifiedHome(client, '/?view=latency-watch');
    await waitFor(() => expect(screen.getByRole('tab', { name: 'Latency Watch' }).getAttribute('aria-selected')).toBe('true'));
    await waitFor(() => expect(document.getElementById('acc-home-group-sec-cost')).toBeTruthy(), { timeout: 10_000 });
    const cost = document.getElementById('acc-home-group-sec-cost')!;
    expect(cost.querySelector('[data-home-group-toggle]')).toBeTruthy();
    expect(cost.querySelector('[data-home-group-grip]')).toBeTruthy();
    // The tab's menu opens Edit, the view's pick-and-order dialog over its sections.
    fireEvent.click(screen.getByRole('button', { name: 'More for Latency Watch' }));
    fireEvent.click(await waitFor(() => screen.getByRole('menuitem', { name: ACC_VIEW_TAB_EDIT })));
    const dialog = await waitFor(() => screen.getByRole('dialog'));
    expect(dialog.querySelectorAll('[role="checkbox"], input[type="checkbox"]').length).toBeGreaterThanOrEqual(1);
  });

  it('shows Fleet overview for an address that names no tab, and replaces the address', async () => {
    const client = createFakeFleetHubClient({ scenario: 'small', now: Date.UTC(2026, 10, 8) });
    renderUnifiedHome(client, '/?view=evaluations');
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/'));
    expect(screen.getByRole('tab', { name: 'Fleet overview' }).getAttribute('aria-selected')).toBe('true');
  });

  it('gives Fleet overview one address: `/?view=fleet` and legacy `/?view=manager` become bare `/` (code review #18)', async () => {
    const client = createFakeFleetHubClient({ scenario: 'small', now: Date.UTC(2026, 10, 8) });
    renderUnifiedHome(client, '/?view=fleet');
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/'));
    expect(screen.getByRole('tab', { name: 'Fleet overview' }).getAttribute('aria-selected')).toBe('true');

    cleanup();
    renderUnifiedHome(client, '/?view=manager');
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/'));
    expect(screen.getByRole('tab', { name: 'Fleet overview' }).getAttribute('aria-selected')).toBe('true');
  });

  it('redirects legacy `/?view=builder` to `/?view=agents` while preserving query params', async () => {
    const client = createFakeFleetHubClient({ scenario: 'small', now: Date.UTC(2026, 10, 8) });
    renderUnifiedHome(client, '/?view=builder&env=prod&ask=%22agent%22');
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/?view=agents&env=prod&ask=%22agent%22'));
    expect(screen.getByRole('tab', { name: 'All agents, Production' }).getAttribute('aria-selected')).toBe('true');
  });

  it('keeps the search and the tabs on a zero-agent workspace', async () => {
    const client = createFakeHubClient({
      transport: 'http',
      listAgents: async () => ({ schema: 'agents-list/v1', rows: [], notes: [] }),
      listSignals: async () => ({ schema: 'signals/v1', signals: [], sources: [], notes: [] }),
    });
    renderUnifiedHome(client);

    await waitFor(() => expect(document.getElementById('acc-fleet-empty')).toBeTruthy());
    // The search mounts on every Home state, so Cmd+K never opens the lightbox here.
    expect(document.getElementById('acc-home-agent-search')).toBeTruthy();
    expect(screen.getByRole('tablist', { name: ACC_VIEW_TABS_LABEL })).toBeTruthy();
    // Switching to All agents shows BuildHomeEmpty.
    fireEvent.click(screen.getByRole('tab', { name: 'All agents' }));
    await waitFor(() => expect(document.getElementById('acc-build-home-empty')).toBeTruthy());
  });

  it('heads every view with a vertical hero and underline view tabs directly on the main canvas without a wave band (2026-12-09)', async () => {
    const client = createFakeHubClient({ transport: 'http', listAgents: () => new Promise<never>(() => {}) });
    renderUnifiedHome(client);
    const home = await waitFor(() => byId('adk-home'));
    const hero = byId('adk-home-hero');
    const row = byId('adk-home-tab-row');
    const panel = screen.getByRole('tabpanel');
    const classes = (el: Element) => el.className.split(/\s+/);
    // Hero and tabs share Home's plain main canvas (`bg-ui-surface`) with no wave band or separate shaded background.
    expect(classes(home)).toContain('bg-ui-surface');
    expect(classes(hero)).toEqual(expect.arrayContaining(['pt-6']));
    expect(classes(hero).some((c) => /^pb-/.test(c))).toBe(false);
    expect(hero.contains(row)).toBe(false);
    expect(document.getElementById('acc-home-view-band')).toBeNull();
    expect(document.querySelector('[data-acc-wave-band], .acc-wave-band, .acc-wave-band-bg')).toBeNull();
    expect(hero.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(row.compareDocumentPosition(panel) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // Three tracks with a thin 1px hairline (`DIVIDER_BELOW`) directly under the underline tabs and symmetric 32px (`mt-8` / `pb-8`).
    expect(classes(row)).toEqual(expect.arrayContaining(['acc-line-below', 'grid-cols-[minmax(0,1fr)_minmax(0,auto)_1fr]']));
    expect(classes(row).some((c) => /^mt-/.test(c))).toBe(false);
    expect(classes(row.parentElement!)).toEqual(expect.arrayContaining(['mt-8', 'pb-8']));
    const strip = row.querySelector('[data-home-tab-strip]')!;
    const end = row.querySelector('[data-home-tab-row-end]')!;
    expect(classes(strip)).toEqual(expect.arrayContaining(['col-start-2', 'row-start-1', 'data-[strip-start]:-ms-2']));
    expect(classes(end)).toEqual(expect.arrayContaining(['col-start-3', 'row-start-1', 'justify-self-end']));
    expect(strip.contains(screen.getByRole('tablist', { name: ACC_VIEW_TABS_LABEL }))).toBe(true);

    // A tab switch keeps the hero and tab row steady: only the view under the tab divider changes.
    fireEvent.click(screen.getByRole('tab', { name: 'All agents' }));
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/?view=agents'));
    expect(document.getElementById('adk-home-tab-row')).toBe(row);
  });

  it('pins installed extensions declaring a Home entry as Home tabs while the agents list is pending, with no extension-entry chip', async () => {
    const base = createFakeHubClient();
    const neverAgents = () => new Promise<never>(() => {});
    const client = createFakeHubClient({
      transport: 'http',
      listAgents: neverAgents,
      getSession: async (signal, options) => ({
        ...(await base.getSession(signal, options)),
        extension_entries: [
          {
            extension: 'substrate',
            label: 'Substrate',
            mode: 'builder',
            placement: { group: 'home' },
          },
        ],
      }),
    });
    renderUnifiedHome(client);

    await waitFor(() => expect(document.getElementById('acc-fleet-loading')).toBeTruthy());
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    // An installed extension declaring a Home entry pins as a Home tab by default,
    // never as a separate top-bar chip.
    expect(document.querySelector('[data-home-view-pill="ext-substrate"]')).toBeNull();
    await waitFor(() => expect(screen.getByRole('tab', { name: 'Substrate' })).toBeTruthy());
  });

  it('shows the lazy Home Agents table at 10 rows first on the All agents tab', async () => {
    const client = createFakeFleetHubClient({ scenario: 'global', now: Date.UTC(2026, 10, 8) });
    renderUnifiedHome(client, '/?view=agents');

    await waitFor(
      () => {
        expect(document.querySelector('[data-home-agents-lazy="pending"]')).toBeTruthy();
        expect(observerCallbacks.size).toBeGreaterThan(0);
      },
      { timeout: 10_000 },
    );
    triggerAgentsIntersection();

    const table = await waitFor(() => byId('acc-home-all-table'), { timeout: 10_000 });
    expect(table.querySelectorAll('tbody tr')).toHaveLength(10);
  });

  it('draws the Agents table at once when its section comes back after it was drawn (an unfold), so nothing under it grows mid-movement (round 5)', async () => {
    const client = createFakeFleetHubClient({ scenario: 'global', now: Date.UTC(2026, 10, 8) });
    renderUnifiedHome(client, '/?view=agents');
    await waitFor(
      () => {
        expect(document.querySelector('[data-home-agents-lazy="pending"]')).toBeTruthy();
        expect(observerCallbacks.size).toBeGreaterThan(0);
      },
      { timeout: 10_000 },
    );
    triggerAgentsIntersection();
    await waitFor(() => byId('acc-home-all-table'), { timeout: 10_000 });
    fireEvent.click(byId('agents-fold'));
    await waitFor(() => expect(document.querySelector('[data-home-agents-lazy]')).toBeNull());
    observerCallbacks.clear();

    fireEvent.click(byId('agents-fold'));
    // The body mounts with its table, in the commit that starts the unfold: no skeleton first, no observer to wait for.
    await waitFor(() => expect(document.querySelector('[data-home-agents-lazy]')).toBeTruthy());
    expect(document.querySelector('[data-home-agents-lazy]')?.getAttribute('data-home-agents-lazy')).toBe('ready');
    expect(document.getElementById('acc-home-all-skeleton')).toBeNull();
  });

  describe('each view keeps its own environment, and `?env=` is the open view’s (Phil, 2026-12-05, word 2)', () => {
    const MANAGER = { id: 'fleet', scope: DEFAULT_VIEW_SCOPE };
    const BUILDER = { id: 'agents', scope: DEFAULT_VIEW_SCOPE };
    const scenario = () => createFakeFleetHubClient({ scenario: 'small', now: Date.UTC(2026, 10, 8) });

    it('takes a link’s ?env= as the open view’s, shows it on the tab, and writes each view’s own on a tab change', async () => {
      renderUnifiedHome(scenario(), '/?env=prod');
      await waitFor(() => expect(screen.getByRole('tab', { name: 'Fleet overview, Production' }).getAttribute('aria-selected')).toBe('true'));
      expect(getViewEnv(MANAGER)).toBe('prod');
      expect(getViewEnv(BUILDER)).toBe('all');
      // The Env picker left the tab row: the environment is in the tab's menu.
      expect(document.getElementById('acc-fleet-env')).toBeNull();
      expect(document.querySelector('[data-home-tab-row-end] button')).toBeNull();
      fireEvent.click(screen.getByRole('tab', { name: 'All agents' }));
      await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/?view=agents'));
      fireEvent.click(screen.getByRole('tab', { name: 'Fleet overview, Production' }));
      await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/?env=prod'));
    });

    it('writes the open view’s stored environment into an address that has none (a reload, a bare link)', async () => {
      setViewEnv(MANAGER, 'staging');
      renderUnifiedHome(scenario(), '/');
      await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/?env=staging'));
      expect(screen.getByRole('tab', { name: 'Fleet overview, Staging' })).toBeTruthy();
    });

    it('keeps the view’s environment when the Agents table’s Clear runs on a search with no match (round 3 code review H1)', async () => {
      const global = () => createFakeFleetHubClient({ scenario: 'global', now: Date.UTC(2026, 10, 8) });
      const openTable = async () => {
        await waitFor(() => expect(observerCallbacks.size).toBeGreaterThan(0), { timeout: 20_000 });
        triggerAgentsIntersection();
        return waitFor(() => byId('acc-home-all-table'), { timeout: 20_000 });
      };
      // The view narrowed to Production, no table filter: its rows show, and the table shows no filter state of its own.
      renderUnifiedHome(global(), '/?view=agents&env=prod');
      await waitFor(() => expect(getViewEnv(BUILDER)).toBe('prod'));
      expect((await openTable()).querySelectorAll('tbody tr').length).toBeGreaterThan(0);
      expect(document.getElementById('acc-home-all-no-match')).toBeNull();
      expect(document.body.textContent).not.toMatch(/matching agent/);
      cleanup();
      // A search with no match on that view, then the table's Clear: the search goes, the environment and `?env=` stay.
      renderUnifiedHome(global(), '/?view=agents&env=prod&find=zzzz-no-such-agent');
      await openTable();
      fireEvent.click(await waitFor(() => byId('acc-home-all-clear'), { timeout: 20_000 }));
      await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/?view=agents&env=prod'));
      expect(getViewEnv(BUILDER)).toBe('prod');
      expect(screen.getByRole('tab', { name: 'All agents, Production' })).toBeTruthy();
    }, 60_000);

    it('keeps a Fleet overview link’s ?env= when its address names fleet or manager by id (round 3 code review L7)', async () => {
      renderUnifiedHome(scenario(), '/?view=manager&env=prod');
      await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/?env=prod'));
      await waitFor(() => expect(getViewEnv(MANAGER)).toBe('prod'));
      expect(screen.getByRole('tab', { name: 'Fleet overview, Production' }).getAttribute('aria-selected')).toBe('true');
    });

    it('agrees with the address before the first paint: the stored environment never draws a frame (round 3 code review L8)', () => {
      setViewEnv(MANAGER, 'staging');
      // A layout effect after the page's in the same first commit: what it reads is what the first paint draws from.
      const seen: string[] = [];
      const FirstCommit: React.FC = () => {
        React.useLayoutEffect(() => {
          seen.push(getViewEnv(MANAGER));
        }, []);
        return null;
      };
      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      render(
        <ThemeProvider>
          <PlatformQueryProvider client={scenario()} queryClient={qc}>
            <MemoryRouter initialEntries={['/?env=prod']}>
              <Routes>
                <Route path={ROUTES.DEV_TOOLS_ADK_HOME} element={<UnifiedHome />} />
              </Routes>
              <FirstCommit />
            </MemoryRouter>
          </PlatformQueryProvider>
        </ThemeProvider>,
      );
      expect(seen).toEqual(['prod']);
    });

    it('shows a view narrowed to an environment with no agents as filtered and empty, with an action that clears it', async () => {
      renderUnifiedHome(scenario(), '/?view=agents&env=qa');
      const empty = await waitFor(() => byId('adk-home-env-empty'));
      fireEvent.click(within(empty).getByRole('button', { name: ACC_FLEET_ENV_CLEAR }));
      await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/?view=agents'));
      expect(getViewEnv(BUILDER)).toBe('all');
      await waitFor(() => expect(document.getElementById('adk-home-env-empty')).toBeNull());
    });
  });

  it('shows every section on the page in the magnetic tick rail across Fleet overview and All agents tabs', async () => {
    const originalWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, value: 1440 });
    const pinnedSpec: ExtensionSpec = {
      id: 'sample-channels',
      name: 'sample-channels',
      displayName: 'Sample Channels',
      version: '1.0.0',
      tier: 'partner',
      manifest: { schema: 'agents-cli-extension/v1alpha1', name: 'sample-channels' },
      packageSource: 'pypi:sample-channels',
      description: 'Sample Channels extension',
      icon: 'extension',
      installed: true,
      enabled: true,
      renderMode: 'a2ui',
      scope: 'user',
      extensionRoot: '~/.config/agents-cli/extensions/sample-channels',
      tabKind: 'bundle',
      readCommands: [],
      writeCommands: [],
      commands: {},
      tabs: [],
      cliCommands: [],
      overrides: {},
      installs: [{ name: 'sample-channels', source: 'pypi:sample-channels', ref: '1.0.0', sha: '0'.repeat(40), scope: 'user' }],
      manifestYaml: '',
    };
    try {
      act(() => setExtensionPinned(pinnedSpec.id, true, [pinnedSpec.id]));
      const base = createFakeFleetHubClient({ scenario: 'small', now: Date.UTC(2026, 10, 8) });
      const client = Object.assign(Object.create(base) as HubClient, {
        listExtensions: async () => {
          const real = await base.listExtensions();
          return {
            ...real,
            extensions: [
              ...real.extensions,
              { name: pinnedSpec.id, description: pinnedSpec.description, scope: 'user' as const, requires: '>=0.1', tier: 'unverified' as const, commands: [] },
            ],
          };
        },
      });
      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      const host = createExtensionHost({ initialExtensions: [pinnedSpec] });
      render(
        <ThemeProvider>
          <PlatformQueryProvider client={client} queryClient={qc}>
            <ExtensionHostProvider host={host}>
              <MemoryRouter initialEntries={[ROUTES.DEV_TOOLS_ADK_HOME]}>
                <Routes>
                  <Route path={ROUTES.DEV_TOOLS_ADK_HOME} element={<UnifiedHome />} />
                  <Route path="*" element={<p>navigated</p>} />
                </Routes>
                <Where />
              </MemoryRouter>
            </ExtensionHostProvider>
          </PlatformQueryProvider>
        </ThemeProvider>,
      );

      const railLabels = () => {
        const rail = document.querySelector(`nav[aria-label="${ACC_HOME_RAIL}"]`);
        return rail ? [...rail.querySelectorAll('[data-home-rail-tick]')].map((t) => t.getAttribute('aria-label')) : [];
      };

      await waitFor(
        () =>
          expect(railLabels()).toEqual([
            ACC_KM_TITLE,
            ADK_FLEET_MAP_TITLE,
            ACC_GROUP_INVENTORY,
            ACC_GROUP_COST,
            ACC_GROUP_ISSUES,
            ACC_GROUP_GOVERNANCE,
          ]),
        { timeout: 15_000 },
      );
      // One persistent rail DOM node stays mounted across every Home view switch (no unmount/remount flicker).
      const railNode = document.querySelector(`nav[aria-label="${ACC_HOME_RAIL}"]`);
      const firstTick = railNode?.querySelector('[data-home-rail-tick="0"]');
      expect(railNode).toBeTruthy();

      fireEvent.click(screen.getByRole('tab', { name: 'All agents' }));
      await waitFor(() => expect(railLabels()).toEqual([ACC_PICK_AGENTS]), {
        timeout: 15_000,
      });
      expect(document.querySelector(`nav[aria-label="${ACC_HOME_RAIL}"]`)).toBe(railNode);
      expect(document.querySelector('[data-home-rail-tick="0"]')).toBe(firstTick);

      const extTab = await waitFor(() => screen.getByRole('tab', { name: pinnedSpec.displayName }), { timeout: 15_000 });
      fireEvent.click(extTab);
      await waitFor(
        () => expect(railLabels()).toEqual([ACC_EXT_AGENTS_TITLE]),
        { timeout: 15_000 },
      );
      expect(document.querySelector(`nav[aria-label="${ACC_HOME_RAIL}"]`)).toBe(railNode);
      expect(document.querySelector('[data-home-rail-tick="0"]')).toBe(firstTick);
    } finally {
      if (originalWidth) Object.defineProperty(HTMLElement.prototype, 'clientWidth', originalWidth);
      else Reflect.deleteProperty(HTMLElement.prototype, 'clientWidth');
    }
  });

  it('starts at scrollTop 0 on explicit Home navigation (PUSH) and restores scroll only on Back (POP) to the same tab', async () => {
    setHomeScrollSlot(null);
    const client = createFakeFleetHubClient({ scenario: 'small', now: Date.UTC(2026, 10, 8) });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const NavControls: React.FC = () => {
      const navigate = useNavigate();
      return (
        <>
          <button type="button" data-testid="go-agent" onClick={() => navigate('/agents/returns_assistant')} />
          <button type="button" data-testid="go-home" onClick={() => navigate(ROUTES.DEV_TOOLS_ADK_HOME)} />
          <button type="button" data-testid="go-builder" onClick={() => navigate(`${ROUTES.DEV_TOOLS_ADK_HOME}?view=agents`)} />
          <button type="button" data-testid="go-back" onClick={() => navigate(-1)} />
        </>
      );
    };
    const bindScroller = (height = 3000, clientH = 800) => {
      const el = document.querySelector<HTMLElement>('[data-acc-zoom-scroller]')!;
      let top = 0;
      Object.defineProperty(el, 'scrollTop', {
        configurable: true,
        get: () => top,
        set: (v: number) => {
          top = Math.max(0, Math.min(v, height - clientH));
        },
      });
      Object.defineProperty(el, 'scrollHeight', { configurable: true, get: () => height });
      Object.defineProperty(el, 'clientHeight', { configurable: true, get: () => clientH });
      return el;
    };

    const RoutedShell: React.FC = () => {
      // Mirrors `AppRoutes` (`<Routes location={location}>`), where React Router overrides `useNavigationType()` to
      // `'POP'` inside child routes; scroll reset must therefore key off `location.key`, not `useNavigationType()`.
      const location = useLocation();
      return (
        <Routes location={location}>
          <Route path={ROUTES.DEV_TOOLS_ADK_HOME} element={<UnifiedHome />} />
          <Route path="/agents/:app" element={<p data-testid="agent-page">agent</p>} />
        </Routes>
      );
    };

    render(
      <ThemeProvider>
        <PlatformQueryProvider client={client} queryClient={qc}>
          <MemoryRouter initialEntries={[ROUTES.DEV_TOOLS_ADK_HOME]}>
            <RoutedShell />
            <NavControls />
            <Where />
          </MemoryRouter>
        </PlatformQueryProvider>
      </ThemeProvider>,
    );

    // Wait for Home to settle, scroll down, and navigate to an agent page.
    await waitFor(() => expect(document.querySelector('[data-acc-zoom-scroller]')).toBeTruthy());
    const firstScroller = bindScroller();
    firstScroller.scrollTop = 900;
    fireEvent.scroll(firstScroller);

    fireEvent.click(screen.getByTestId('go-agent'));
    await waitFor(() => expect(screen.getByTestId('agent-page')).toBeTruthy());
    expect(homeScrollSlot()).toEqual(expect.objectContaining({ path: ROUTES.DEV_TOOLS_ADK_HOME, top: 900 }));

    // Explicit navigation to Home (as clicking the Home breadcrumb link or top-bar logo performs PUSH):
    // must start at the initial scroll position (0) and clear the saved slot.
    fireEvent.click(screen.getByTestId('go-home'));
    await waitFor(() => expect(document.querySelector('[data-acc-zoom-scroller]')).toBeTruthy());
    const afterHomeClick = bindScroller();
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
    expect(afterHomeClick.scrollTop).toBe(0);
    expect(homeScrollSlot()).toBeNull();

    // Scroll again, open an agent, then step back via history POP: restores saved scroll on the same Home tab.
    afterHomeClick.scrollTop = 650;
    fireEvent.scroll(afterHomeClick);
    fireEvent.click(screen.getByTestId('go-agent'));
    await waitFor(() => expect(screen.getByTestId('agent-page')).toBeTruthy());
    expect(homeScrollSlot()).toEqual(expect.objectContaining({ path: ROUTES.DEV_TOOLS_ADK_HOME, top: 650 }));

    fireEvent.click(screen.getByTestId('go-back'));
    await waitFor(() => expect(document.querySelector('[data-acc-zoom-scroller]')).toBeTruthy());
    const afterBack = bindScroller();
    await waitFor(() => expect(afterBack.scrollTop).toBe(650));
    expect(homeScrollSlot()).toBeNull();

    // Switching Home tabs after a Back restore must not re-snap to the restored offset or populate the slot.
    afterBack.scrollTop = 0;
    fireEvent.scroll(afterBack);
    fireEvent.click(screen.getByTestId('go-builder'));
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe(`${ROUTES.DEV_TOOLS_ADK_HOME}?view=agents`));
    expect(afterBack.scrollTop).toBe(0);
    expect(homeScrollSlot()).toBeNull();
  });

  it('shares the summarizeEvalRuns cache when switching from Fleet overview to All agents', async () => {
    const client = createFakeFleetHubClient({ scenario: 'small', now: Date.UTC(2026, 10, 8) });
    const evalSummarySpy = vi.spyOn(client, 'summarizeEvalRuns');
    renderUnifiedHome(client);

    await waitFor(() => expect(document.getElementById('acc-home-group-kpis')).toBeTruthy(), { timeout: 10_000 });
    await waitFor(() => expect(evalSummarySpy).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByRole('tab', { name: 'All agents' }));
    await waitFor(() => expect(screen.getByRole('tab', { name: 'All agents' }).getAttribute('aria-selected')).toBe('true'));
    await waitFor(() => byId('acc-home-group-agents'));
    triggerAgentsIntersection();
    const agentsTable = await waitFor(() => byId('acc-home-all-table'));
    await waitFor(() => expect(agentsTable.querySelectorAll('tbody tr').length).toBeGreaterThan(0));

    expect(evalSummarySpy).toHaveBeenCalledTimes(1);
  });
});
