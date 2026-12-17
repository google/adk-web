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

// Pinned extensions: a pinned extension is its own Home tab, after All agents, Fleet overview and custom views, in the same strip with
// About and Unpin in its menu (no Edit sections), rendered directly as the extension's details view content
// (`ExtensionDetailsView` over `ExtensionDetailsContent`) with no homepage module, no HomeGroupStack, and no Add new
// section. Nothing is pinned by default; All agents and Fleet overview hold no pinned module; unpinning removes the
// tab, and an open one falls back to All agents.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import { ROUTES } from '../../../../routes.ts';
import { clearAgentsListCache } from '../../../../hub/agentsList.ts';
import { createFakeFleetHubClient } from '../../../../hub/testing/createFakeHubClient.ts';
import type { HubClient } from '../../../../hub/HubClient.ts';
import type { ExtensionListDoc } from '../../../../hub/types.ts';
import { PlatformQueryProvider } from '../../../../platform/query/index.ts';
import { resetAccModeForTests } from '../../../../platform/shared/mode.ts';
import { resetAttentionDone } from '../../../../platform/fleet/attentionDone.ts';
import { ExtensionHostProvider, createExtensionHost } from '../../../../platform/extensions/index.ts';
import type { ExtensionSpec } from '../../../../platform/extensions/spec.ts';
import {
  getExtensionLayout,
  resetExtensionLayoutForTests,
  setExtensionOrder,
  setExtensionPinned,
} from '../../../../platform/extensions/extensionLayout.ts';
import {
  DEFAULT_VIEW_SCOPE,
  clearViewLayout,
  resetCustomViews,
  resetViewLayoutStoresForTests,
  saveCustomView,
  type ViewSpec,
} from '../../../../platform/views/index.ts';
import { toast } from '../../../../sdk/patterns/toast/toastStore.ts';
import { UnifiedHome } from '../../../home/UnifiedHome.tsx';
import { ExtensionsDrawer } from '../../ExtensionsDrawer.tsx';
import { pinnedViewOf, usePinnedViews } from '../pinnedViews.ts';
import {
  ACC_ADD_SECTION_LABEL,
  ACC_EXT_AGENTS_TITLE,
  ACC_EXT_PIN_TAB_TIP,
  ACC_EXT_PINNED_TAB_OPEN,
  ACC_EXT_PINNED_TAB_LOADING,
  ACC_EXT_UNPIN_TAB_TIP,
  ACC_PAGE_ABOUT_ITEM,
  ACC_VIEW_TAB_UNPIN,
  ADK_PAGE_REFRESH,
  TOOLTIP_MORE,
  accExtPinTabLabel,
  accExtPinnedTabToast,
  accExtUnpinTabLabel,
  accViewTabMore,
} from '../../../../copy.ts';

vi.setConfig({ testTimeout: 30_000 });

class NoIntersection implements IntersectionObserver {
  readonly root: Element | Document | null = null;
  readonly rootMargin = '';
  readonly thresholds: readonly number[] = [];
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
  takeRecords(): IntersectionObserverEntry[] {
    return [];
  }
}

const Where: React.FC = () => {
  const loc = useLocation();
  return <output data-testid="where">{`${loc.pathname}${loc.search}`}</output>;
};

const Probe: React.FC<{ onViews: (views: readonly ViewSpec[]) => void }> = ({ onViews }) => {
  onViews(usePinnedViews());
  return null;
};

const onClose = vi.fn();

function makeSpec(id: string, displayName: string): ExtensionSpec {
  return {
    id,
    name: id,
    displayName,
    version: '1.0.0',
    tier: 'partner',
    manifest: { schema: 'agents-cli-extension/v1alpha1', name: id },
    packageSource: `pypi:${id}`,
    description: `${displayName} extension`,
    icon: 'extension',
    installed: true,
    enabled: true,
    renderMode: 'a2ui',
    scope: 'user',
    extensionRoot: `~/.config/agents-cli/extensions/${id}`,
    tabKind: 'bundle',
    readCommands: [],
    writeCommands: [],
    commands: {},
    tabs: [],
    cliCommands: [],
    overrides: {},
    installs: [{ name: id, source: `pypi:${id}`, ref: '1.0.0', sha: '0'.repeat(40), scope: 'user' }],
    manifestYaml: '',
  };
}

// Synthetic installed extensions (the sample store's own catalog differs between builds).
const SYNTHETIC_SPECS: readonly ExtensionSpec[] = [
  makeSpec('example-channels', 'Example Channels'),
  makeSpec('example-extra', 'Example Extra'),
  makeSpec('example-runtime', 'Example Runtime'),
];

/** The sample fleet whose extension list also lists the synthetic extensions, so the hub counts them as installed. */
function syntheticHub(): HubClient {
  const base = createFakeFleetHubClient({ scenario: 'small', now: Date.UTC(2026, 10, 8) });
  const rows = SYNTHETIC_SPECS.map((spec) => ({ name: spec.id, description: spec.description, scope: 'user' as const, requires: '>=0.1', tier: 'unverified' as const, commands: [] }));
  return Object.assign(Object.create(base) as HubClient, {
    listExtensions: async () => {
      const real = await base.listExtensions();
      return { ...real, extensions: [...real.extensions, ...rows] };
    },
  });
}

function renderHome(at: string = ROUTES.DEV_TOOLS_ADK_HOME, extra?: React.ReactNode, hub?: HubClient, drawer = true) {
  const client = hub ?? syntheticHub();
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const host = createExtensionHost({ initialExtensions: SYNTHETIC_SPECS });
  render(
    <ThemeProvider>
      <PlatformQueryProvider client={client} queryClient={qc}>
        <ExtensionHostProvider host={host}>
          <MemoryRouter initialEntries={[at]}>
            <Routes>
              <Route path={ROUTES.DEV_TOOLS_ADK_HOME} element={<UnifiedHome />} />
              <Route path="*" element={null} />
            </Routes>
            {drawer && <ExtensionsDrawer open onClose={onClose} />}
            {extra}
            <Where />
          </MemoryRouter>
        </ExtensionHostProvider>
      </PlatformQueryProvider>
    </ThemeProvider>,
  );
}

const tabNames = () => screen.getAllByRole('tab').map((t) => t.textContent);
const pinnedModules = () => document.querySelectorAll('[id^="acc-home-group-ext-"]');
const drawerPin = (id: string) => document.getElementById(`adk-extensions-hub-pin-${id}`) as HTMLButtonElement;

beforeEach(() => {
  clearAgentsListCache();
  resetAttentionDone();
  resetAccModeForTests();
  resetCustomViews();
  window.localStorage.clear();
  resetExtensionLayoutForTests();
  resetViewLayoutStoresForTests();
  vi.stubGlobal('IntersectionObserver', NoIntersection);
  onClose.mockClear();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  for (const id of ['builder', 'manager', 'ops', 'ext-example-channels']) clearViewLayout(id);
  resetCustomViews();
  resetExtensionLayoutForTests();
  window.localStorage.clear();
});

describe('pinnedViewOf and usePinnedViews: one derived view per pin', () => {
  it('builds the tab spec: id ext-<id>, the name, category extension, canonical extensionId, and no homepage module section', () => {
    expect(pinnedViewOf({ id: 'example-channels', name: 'Example Channels' })).toEqual({
      id: 'ext-example-channels',
      name: 'Example Channels',
      description: '',
      category: 'extension',
      extensionId: 'example-channels',
      scope: DEFAULT_VIEW_SCOPE,
      sections: [],
    });
  });

  it('lists none by default, then one per pin in the extension order, never stored as a view', async () => {
    let views: readonly ViewSpec[] = [];
    renderHome(ROUTES.DEV_TOOLS_ADK_EXTENSIONS, <Probe onViews={(v) => (views = v)} />);
    await waitFor(() => expect(drawerPin('example-channels')).toBeTruthy());
    expect(views).toEqual([]);
    const installed = ['example-channels', 'example-extra', 'example-runtime'];
    act(() => {
      setExtensionPinned('example-runtime', true, installed);
      setExtensionPinned('example-channels', true, installed);
    });
    // The extension order, not the order of pinning.
    await waitFor(() => expect(views.map((v) => v.id)).toEqual(['ext-example-channels', 'ext-example-runtime']));
    act(() => setExtensionOrder(['example-runtime', 'example-channels', 'example-extra']));
    await waitFor(() => expect(views.map((v) => v.id)).toEqual(['ext-example-runtime', 'ext-example-channels']));
    expect(window.localStorage.getItem('acc.views.v1') ?? '').not.toContain('ext-');
  });

  it('words the pin and its toast for the tab, never for Home', () => {
    for (const text of [accExtPinTabLabel('X'), accExtUnpinTabLabel('X'), ACC_EXT_PIN_TAB_TIP, ACC_EXT_UNPIN_TAB_TIP, accExtPinnedTabToast('X'), ACC_EXT_PINNED_TAB_OPEN]) {
      expect(text).toMatch(/\btab\b/);
      expect(text).not.toMatch(/\bHome\b/);
    }
  });
});

describe('Home with pinned extension tabs', () => {
  it('with nothing pinned, shows Fleet overview and All agents only, and neither holds a pinned module', async () => {
    renderHome();
    await waitFor(() => expect(tabNames()).toEqual(['Fleet overview', 'All agents']));
    await waitFor(() => expect(document.getElementById('acc-home-group-kpis')).toBeTruthy());
    expect(pinnedModules()).toHaveLength(0);
  });

  it('pins Example Channels from the drawer: the toast names the tab and opens it, after Fleet overview, All agents and a custom tab', async () => {
    saveCustomView({
      id: 'ops',
      name: 'Ops',
      description: '',
      category: 'custom',
      scope: DEFAULT_VIEW_SCOPE,
      sections: [{ id: 'sec-metrics', type: 'key_metrics' }],
    });
    const shown = vi.spyOn(toast, 'show');
    renderHome();
    await waitFor(() => expect(tabNames()).toEqual(['Fleet overview', 'All agents', 'Ops']));
    fireEvent.click(drawerPin('example-channels'));
    expect(getExtensionLayout().pinned).toEqual(['example-channels']);

    // R4c: the tab joins the same strip, last, with its own overflow menu.
    await waitFor(() => expect(tabNames()).toEqual(['Fleet overview', 'All agents', 'Ops', 'Example Channels']));
    expect(shown).toHaveBeenLastCalledWith(accExtPinnedTabToast('Example Channels'), expect.anything());

    // R4b: Open tab lands on `/?view=ext-example-channels`, the tab selected.
    const [, options] = shown.mock.calls[shown.mock.calls.length - 1] as [string, { action: { label: string; onClick: () => void } }];
    expect(options.action.label).toBe(ACC_EXT_PINNED_TAB_OPEN);
    act(() => options.action.onClick());
    expect(onClose).toHaveBeenCalled();
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/?view=ext-example-channels'));
    expect(screen.getByRole('tab', { name: 'Example Channels' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('tab', { name: 'Fleet overview' }).getAttribute('aria-selected')).toBe('false');

    // A pinned extension renders the extension's details content directly, with no homepage module,
    // no HomeGroupStack, and no Add new section footer.
    const details = await waitFor(() => {
      const el = document.querySelector<HTMLElement>('[data-ext-details-content="example-channels"]');
      if (!el) throw new Error('no pinned extension details content yet');
      return el;
    });
    expect(document.querySelector('[data-pinned-extension-view="example-channels"]')).toBeTruthy();
    await waitFor(() => expect(details.textContent).toContain(ACC_EXT_AGENTS_TITLE));
    expect(document.querySelector('[data-ext-home]')).toBeNull();
    expect(document.querySelector('[data-home-group-stack]')).toBeNull();
    expect(screen.queryByPlaceholderText(ACC_ADD_SECTION_LABEL)).toBeNull();

    // The tab's menu holds About, then Unpin (no Edit sections dialog on a pinned extension details view).
    fireEvent.click(screen.getByRole('button', { name: accViewTabMore('Example Channels') }));
    const items = within(screen.getByRole('menu')).getAllByRole('menuitem');
    expect(items.map((i) => i.textContent?.replace(/^(info|push_pin)/, ''))).toEqual([ACC_PAGE_ABOUT_ITEM, ACC_VIEW_TAB_UNPIN]);
    shown.mockRestore();
  });

  it('opens the extension About tab from the pinned tab menu', async () => {
    act(() => setExtensionPinned('example-channels', true, ['example-channels']));
    renderHome('/?view=ext-example-channels', undefined, undefined, false);
    await waitFor(() => expect(document.querySelector('[data-ext-details-content="example-channels"]')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: accViewTabMore('Example Channels') }));
    const about = within(screen.getByRole('menu'))
      .getAllByRole('menuitem')
      .find((i) => i.textContent?.includes(ACC_PAGE_ABOUT_ITEM))!;
    fireEvent.click(about);
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/extensions/example-channels?tab=about'));
  });

  it('unpins from the open tab\'s menu: the pin goes, the tab leaves, Home shows Builder, other pins stay (UI 18)', async () => {
    const installed = ['example-channels', 'example-extra', 'example-runtime'];
    act(() => {
      setExtensionPinned('example-channels', true, installed);
      setExtensionPinned('example-runtime', true, installed);
    });
    renderHome('/?view=ext-example-channels');
    await waitFor(() => expect(screen.getByRole('tab', { name: 'Example Channels' }).getAttribute('aria-selected')).toBe('true'));
    fireEvent.click(screen.getByRole('button', { name: accViewTabMore('Example Channels') }));
    const unpin = within(screen.getByRole('menu'))
      .getAllByRole('menuitem')
      .find((i) => i.textContent?.includes(ACC_VIEW_TAB_UNPIN))!;
    fireEvent.click(unpin);
    expect(getExtensionLayout().pinned).toEqual(['example-runtime']);
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/'));
    await waitFor(() => expect(tabNames()).not.toContain('Example Channels'));
    expect(screen.getByRole('tab', { name: 'Fleet overview' }).getAttribute('aria-selected')).toBe('true');
  });

  it('keeps a pinned tab\'s address while the extension list loads late, then opens the tab (code review #2)', async () => {
    const base = createFakeFleetHubClient({ scenario: 'small', now: Date.UTC(2026, 10, 8) });
    const real = await base.listExtensions();
    const lateOnly = { name: 'ops-gate', description: 'Gate a deploy on a check.', scope: 'user' as const, requires: '>=0.1', tier: 'unverified' as const, commands: [] };
    let release: (doc: ExtensionListDoc) => void = () => undefined;
    const late = new Promise<ExtensionListDoc>((resolve) => {
      release = resolve;
    });
    const client = Object.assign(Object.create(base) as HubClient, { listExtensions: () => late });
    act(() => setExtensionPinned('ops-gate', true, ['ops-gate']));
    renderHome('/?view=ext-ops-gate', undefined, client, false);

    // Pending: the address stays, no tab is open, and the panel shows the tab's pending state.
    const pending = await waitFor(() => {
      const el = document.getElementById('adk-home-tab-pending');
      if (!el) throw new Error('no pending state yet');
      return el;
    });
    expect(pending.getAttribute('aria-label')).toBe(ACC_EXT_PINNED_TAB_LOADING);
    expect(screen.getByTestId('where').textContent).toBe('/?view=ext-ops-gate');
    expect(screen.getAllByRole('tab').some((t) => t.getAttribute('aria-selected') === 'true')).toBe(false);

    await act(async () => {
      release({ ...real, extensions: [...real.extensions, lateOnly] });
      await late;
    });
    await waitFor(() => expect(document.querySelector('[data-ext-details-content="ops-gate"]')).toBeTruthy());
    expect(screen.getByTestId('where').textContent).toBe('/?view=ext-ops-gate');
    expect(document.getElementById('adk-home-tab-pending')).toBeNull();
  });

  it('falls back to Fleet overview once a late extension list settles without the pin (code review #2)', async () => {
    const base = createFakeFleetHubClient({ scenario: 'small', now: Date.UTC(2026, 10, 8) });
    const real = await base.listExtensions();
    let release: (doc: ExtensionListDoc) => void = () => undefined;
    const late = new Promise<ExtensionListDoc>((resolve) => {
      release = resolve;
    });
    const client = Object.assign(Object.create(base) as HubClient, { listExtensions: () => late });
    act(() => setExtensionPinned('ops-gate', true, ['ops-gate']));
    renderHome('/?view=ext-ops-gate', undefined, client, false);
    await waitFor(() => expect(document.getElementById('adk-home-tab-pending')).toBeTruthy());
    expect(screen.getByTestId('where').textContent).toBe('/?view=ext-ops-gate');

    await act(async () => {
      release(real);
      await late;
    });
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/'));
    expect(screen.getByRole('tab', { name: 'Fleet overview' }).getAttribute('aria-selected')).toBe('true');
    expect(document.getElementById('adk-home-tab-pending')).toBeNull();
  });

  it('keeps pinned modules out of Fleet overview and All agents while an extension is pinned', async () => {
    act(() => setExtensionPinned('example-channels', true, ['example-channels', 'example-extra', 'example-runtime']));
    renderHome();
    await waitFor(() => expect(tabNames()).toEqual(['Fleet overview', 'All agents', 'Example Channels']));
    await waitFor(() => expect(document.getElementById('acc-home-group-fleet')).toBeTruthy(), { timeout: 20_000 });
    expect(pinnedModules()).toHaveLength(0);
    fireEvent.click(screen.getByRole('tab', { name: 'All agents' }));
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/?view=agents'));
    await waitFor(() => expect(document.getElementById('acc-home-group-agents')).toBeTruthy());
    expect(pinnedModules()).toHaveLength(0);
  });

  it('unpinning in the drawer removes the tab, and an open one falls back to Fleet overview', async () => {
    act(() => setExtensionPinned('example-channels', true, ['example-channels', 'example-extra', 'example-runtime']));
    renderHome('/?view=ext-example-channels');
    await waitFor(() => expect(screen.getByRole('tab', { name: 'Example Channels' }).getAttribute('aria-selected')).toBe('true'));
    expect(drawerPin('example-channels').getAttribute('aria-label')).toBe(accExtUnpinTabLabel('Example Channels'));
    fireEvent.click(drawerPin('example-channels'));
    expect(getExtensionLayout().pinned).toEqual([]);
    await waitFor(() => expect(tabNames()).toEqual(['Fleet overview', 'All agents']));
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/'));
    expect(screen.getByRole('tab', { name: 'Fleet overview' }).getAttribute('aria-selected')).toBe('true');
    // The old view fades out where it stands, then leaves (the view switch motion).
    await waitFor(() => expect(pinnedModules()).toHaveLength(0));
    await waitFor(() => expect(document.getElementById('acc-home-group-kpis')).toBeTruthy());
  });

  it('pins an installed extension that declares a Home entry by default until unpinned', async () => {
    const base = syntheticHub();
    const baseSession = await base.getSession();
    const client = Object.assign(Object.create(base) as HubClient, {
      getSession: async () => ({
        ...baseSession,
        extension_entries: [
          { extension: 'example-channels', label: 'Example Channels', mode: 'builder', placement: { group: 'home', after: 'home' } },
        ],
      }),
    });
    renderHome('/', undefined, client);
    await waitFor(() => expect(tabNames()).toEqual(['Fleet overview', 'All agents', 'Example Channels']));
    expect(drawerPin('example-channels').getAttribute('aria-label')).toBe(accExtUnpinTabLabel('Example Channels'));

    // Unpinning removes the default-pinned tab and persists the unpin in layout.unpinned.
    fireEvent.click(drawerPin('example-channels'));
    expect(getExtensionLayout().unpinned).toEqual(['example-channels']);
    await waitFor(() => expect(tabNames()).toEqual(['Fleet overview', 'All agents']));

    // Re-pinning clears unpinned and restores the tab.
    fireEvent.click(drawerPin('example-channels'));
    expect(getExtensionLayout().unpinned).toEqual([]);
    await waitFor(() => expect(tabNames()).toEqual(['Fleet overview', 'All agents', 'Example Channels']));
  });

  it('places Refresh and More (keeping New agent inside the view) at the end of the sub-tabs row on a pinned Home fleet-entry tab', async () => {
    const base = syntheticHub();
    const baseSession = await base.getSession();
    const baseAgents = await base.listAgents();
    const fleetRow = {
      agent: 'example-fleet',
      kind: 'group' as const,
      target: 'example-runtime',
      extension: 'example-runtime',
      extension_label: 'Example Runtime',
      fleet: 'p/z/c/example-fleet',
      where: 'p / z',
      state: 'serving',
      env: 'prod',
      ref: 'a1',
      you_can: ['view'],
    };
    const client = Object.assign(Object.create(base) as HubClient, {
      transport: 'http' as const,
      getSession: async () => ({
        ...baseSession,
        host: 'local' as const,
        capabilities: { ...baseSession.capabilities, cloud_writes: true },
        extension_entries: [
          { extension: 'example-runtime', label: 'Example Runtime', mode: 'builder' as const, placement: { group: 'home', after: 'home' } },
        ],
        extension_hooks: {
          ...(baseSession.extension_hooks ?? {}),
          'example-runtime': ['panels', 'actions'],
        },
      }),
      listAgents: async () => ({ ...baseAgents, rows: [...baseAgents.rows, fleetRow] }),
      listAgentPanels: async () => ({
        schema: 'agent-panels/v1' as const,
        agent: 'example-fleet',
        extension: 'example-runtime',
        panels: [
          { extension: 'example-runtime', id: 'runs', title: 'Runs', placement: { mode: 'builder' as const } },
          { extension: 'example-runtime', id: 'usage', title: 'Usage', placement: { mode: 'builder' as const }, overview: true as const },
        ],
        notes: [],
      }),
      getAgentPanel: async (_agent: string, panel: string) => ({
        schema: 'agent-panel/v1' as const,
        agent: 'example-fleet',
        panel: { id: panel, title: panel === 'runs' ? 'Runs' : 'Usage', blocks: [{ type: 'notice' as const, tone: 'neutral' as const, text: 'Ready.' }] },
        notes: [],
      }),
      listAgentActions: async () => ({
        schema: 'agent-actions/v1' as const,
        agent: 'example-fleet',
        actions: [
          { id: 'new-agent', extension: 'example-runtime', title: 'New agent', primary: true, entry: 'builder' as const, icon: 'add' as const, presentation: { kind: 'route' as const, route: 'new-agent' as const } },
          { id: 'start-run', extension: 'example-runtime', title: 'Start run', entry: 'builder' as const, icon: 'start' as const },
          { id: 'pause', extension: 'example-runtime', title: 'Pause', entry: 'builder' as const, icon: 'pause' as const },
          { id: 'unpause', extension: 'example-runtime', title: 'Unpause', entry: 'builder' as const, icon: 'start' as const },
        ],
        notes: [],
      }),
    });

    renderHome('/?view=ext-example-runtime', undefined, client, false);

    // Agents leads by default: Refresh and More sit at the end of the sub-tabs row, without duplicating New agent.
    const agentsRow = await waitFor(() => {
      const el = document.querySelector<HTMLElement>('[data-ext-tabs-row]');
      if (!el || !within(el).queryByRole('button', { name: TOOLTIP_MORE })) throw new Error('waiting for fleet tab actions');
      return el;
    });
    const subTabs = within(agentsRow)
      .getAllByRole('tab')
      .map((t) => t.textContent);
    expect(subTabs).toEqual(['Agents', 'Runs', 'Usage']);
    expect(within(agentsRow).getByRole('tab', { name: 'Agents' }).getAttribute('aria-selected')).toBe('true');
    expect(within(agentsRow).queryByRole('button', { name: 'New agent' })).toBeNull();
    expect(within(agentsRow).getByRole('button', { name: ADK_PAGE_REFRESH })).toBeTruthy();
    expect(within(agentsRow).getByRole('button', { name: TOOLTIP_MORE }).id).toBe('adk-extension-entry-more');

    // Switching to a non-Agents sub-tab keeps Refresh and More at the end of the sub-tabs row, with New agent kept out of the tab bar.
    fireEvent.click(within(agentsRow).getByRole('tab', { name: 'Runs' }));
    const tabRow = await waitFor(() => {
      const el = document.querySelector<HTMLElement>('[data-ext-tabs-row]');
      if (!el || within(el).getByRole('tab', { name: 'Runs' }).getAttribute('aria-selected') !== 'true') {
        throw new Error('waiting for Runs sub-tab');
      }
      return el;
    });
    expect(within(tabRow).queryByRole('button', { name: 'New agent' })).toBeNull();
    expect(within(tabRow).getByRole('button', { name: ADK_PAGE_REFRESH })).toBeTruthy();
    const moreBtn = within(tabRow).getByRole('button', { name: TOOLTIP_MORE });
    expect(moreBtn.id).toBe('adk-extension-entry-more');
    fireEvent.click(moreBtn);
    const items = within(document.getElementById('adk-extension-entry-more-menu')!)
      .getAllByRole('menuitem')
      .map((el) => el.textContent ?? '');
    expect(items.some((t) => t.includes('Start run'))).toBe(true);
    expect(items.some((t) => t.includes('Pause'))).toBe(true);
    expect(items.some((t) => t.includes('Unpause'))).toBe(true);
  });
});
