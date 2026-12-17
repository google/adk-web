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

// Guards `[pinned extension details]` (`rules/extension-experience.md` rule 4; designer feedback 2026-12-07, 2026-12-08,
// and 2026-12-09): When an extension is pinned as a Home view tab (`/?view=ext-<id>`), its content is the extension's
// details view content directly through the one shared owner (`ExtensionDetailsContent` / `ExtensionDetailsView`) also
// rendered by `/extensions/<id>`. There is no separate homepage summary module (`ExtensionHomeModule` is retired), no
// `HomeGroupStack`, no `AddSectionSlot`, and the tab's overflow menu holds About and Unpin only. Home's right-edge
// magnetic tick rail (`HomeTickRail`) tracks the sections within the active extension view/sub-tab inside
// `[data-home-rail-section]`. Pinned extension views keep the same page bottom padding (`ADD_SLOT_PAGE_FOOT`, `pb-28`)
// as every other Home view.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { ThemeProvider } from '../../contexts/ThemeContext.tsx';
import { ROUTES } from '../../routes.ts';
import { clearAgentsListCache } from '../../hub/agentsList.ts';
import { createFakeFleetHubClient } from '../../hub/testing/createFakeHubClient.ts';
import type { HubClient } from '../../hub/HubClient.ts';
import { PlatformQueryProvider } from '../../platform/query/index.ts';
import { resetAccModeForTests } from '../../platform/shared/mode.ts';
import { resetAttentionDone } from '../../platform/fleet/attentionDone.ts';
import { ExtensionHostProvider, createExtensionHost } from '../../platform/extensions/index.ts';
import type { ExtensionSpec } from '../../platform/extensions/spec.ts';
import { resetExtensionLayoutForTests, setExtensionPinned } from '../../platform/extensions/extensionLayout.ts';
import { resetCustomViews, resetViewLayoutStoresForTests } from '../../platform/views/index.ts';
import { UnifiedHome } from '../../features/home/UnifiedHome.tsx';
import { ExtensionDetailsPage } from '../../features/extensions/details/ExtensionDetailsPage.tsx';
import { pinnedViewOf } from '../../features/extensions/home/pinnedViews.ts';
import { AllAgentsTable } from '../../features/fleet/index.ts';
import { ADD_SLOT_PAGE_FOOT } from '../../ui/shared/addSlot.ts';
import {
  ACC_ADD_SECTION_LABEL,
  ACC_EXT_AGENTS_TITLE,
  ACC_EXT_TAB_AGENTS,
  ACC_HOME_RAIL,
  ACC_PAGE_ABOUT_ITEM,
  ACC_VIEW_TAB_EDIT,
  ACC_VIEW_TAB_UNPIN,
  accViewTabMore,
} from '../../copy.ts';

vi.setConfig({ testTimeout: 30_000 });

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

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

const MULTI_TAB_SPEC = makeSpec('sample-multi', 'Sample Multi');
const SINGLE_TAB_SPEC = makeSpec('sample-single', 'Sample Single');

function makeGuardHub(): HubClient {
  const base = createFakeFleetHubClient({ scenario: 'small', now: Date.UTC(2026, 10, 8) });
  const extraRows = [MULTI_TAB_SPEC, SINGLE_TAB_SPEC].map((spec) => ({
    name: spec.id,
    description: spec.description,
    scope: 'user' as const,
    requires: '>=0.1',
    tier: 'unverified' as const,
    commands: [],
  }));
  return Object.assign(Object.create(base) as HubClient, {
    listExtensions: async () => {
      const real = await base.listExtensions();
      return { ...real, extensions: [...real.extensions, ...extraRows] };
    },
    listExtensionPanels: async (extension: string) => {
      if (extension === MULTI_TAB_SPEC.id) {
        return {
          schema: 'extension-panels/v1' as const,
          panels: [{ id: 'overview', title: 'Overview', order: 1 }],
        };
      }
      return { schema: 'extension-panels/v1' as const, panels: [] };
    },
    getExtensionPanel: async (extension: string, panel: string) => {
      if (extension === MULTI_TAB_SPEC.id && panel === 'overview') {
        return {
          schema: 'extension-panel/v1' as const,
          panel: {
            id: 'overview',
            title: 'Overview',
            blocks: [
              {
                type: 'scorecards' as const,
                title: 'Key metrics',
                items: [{ label: 'Published agents', value: 3, tab: 'agents' }],
              },
            ],
          },
          notes: [],
        };
      }
      return { schema: 'extension-panel/v1' as const, panel: { id: panel, title: panel, blocks: [] }, notes: [] };
    },
  });
}

function renderApp(at: string) {
  const client = makeGuardHub();
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const host = createExtensionHost({ initialExtensions: [MULTI_TAB_SPEC, SINGLE_TAB_SPEC] });
  return render(
    <ThemeProvider>
      <PlatformQueryProvider client={client} queryClient={qc}>
        <ExtensionHostProvider host={host}>
          <MemoryRouter initialEntries={[at]}>
            <Routes>
              <Route path={ROUTES.DEV_TOOLS_ADK_HOME} element={<UnifiedHome />} />
              <Route path={`${ROUTES.DEV_TOOLS_ADK_EXTENSIONS}/:extension`} element={<ExtensionDetailsPage agentsTable={AllAgentsTable} />} />
              <Route path="*" element={null} />
            </Routes>
            <Where />
          </MemoryRouter>
        </ExtensionHostProvider>
      </PlatformQueryProvider>
    </ThemeProvider>,
  );
}

/** Product files under `ui/src` (tests, test kits and dev-only tune routes excluded), by path from `src/`. */
function productFiles(): Map<string, string> {
  const out = new Map<string, string>();
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (['__tests__', 'testing', 'gallery', 'tune', 'node_modules'].includes(entry.name)) continue;
        walk(full);
      } else if (/\.(ts|tsx)$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) {
        out.set(path.relative(SRC, full).split(path.sep).join('/'), fs.readFileSync(full, 'utf8'));
      }
    }
  };
  walk(SRC);
  return out;
}

const RETIRED_HOME_MODULE_RE = /\b(?:ExtensionHomeModule|extensionHomeModel|extensionFigures|extensionFoldedLine|homeCells)\b|data-ext-home/;

function retiredModuleOffenders(files: ReadonlyMap<string, string>): string[] {
  return [...files]
    .filter(([, text]) => RETIRED_HOME_MODULE_RE.test(text))
    .map(([file]) => file)
    .sort();
}

function detailsContentOwners(files: ReadonlyMap<string, string>): string[] {
  return [...files]
    .filter(([, text]) => /data-ext-details-content=/.test(text))
    .map(([file]) => file)
    .sort();
}

beforeEach(() => {
  clearAgentsListCache();
  resetAttentionDone();
  resetAccModeForTests();
  resetCustomViews();
  window.localStorage.clear();
  resetExtensionLayoutForTests();
  resetViewLayoutStoresForTests();
  vi.stubGlobal('IntersectionObserver', NoIntersection);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  resetCustomViews();
  resetExtensionLayoutForTests();
  window.localStorage.clear();
});

const withRoom = (run: () => Promise<void>) => async () => {
  const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, value: 1440 });
  try {
    await run();
  } finally {
    if (original) Object.defineProperty(HTMLElement.prototype, 'clientWidth', original);
    else Reflect.deleteProperty(HTMLElement.prototype, 'clientWidth');
  }
};

const railLabels = () => {
  const rail = document.querySelector(`nav[aria-label="${ACC_HOME_RAIL}"]`);
  return rail ? [...rail.querySelectorAll('[data-home-rail-tick]')].map((t) => t.getAttribute('aria-label')) : [];
};

describe('[pinned extension details] pinned extension tabs render the shared extension details view directly', () => {
  it(
    'renders a multi-tab pinned extension via ExtensionDetailsContent with in-place sub-tab switching, magnetic tick rail ending with the extension, and zero homepage-module chrome',
    withRoom(async () => {
      act(() => setExtensionPinned(MULTI_TAB_SPEC.id, true, [MULTI_TAB_SPEC.id, SINGLE_TAB_SPEC.id]));
      renderApp(`/?view=ext-${MULTI_TAB_SPEC.id}`);

      const details = await waitFor(() => {
        const el = document.querySelector<HTMLElement>(`[data-ext-details-content="${MULTI_TAB_SPEC.id}"]`);
        if (!el) throw new Error('expected ExtensionDetailsContent');
        return el;
      });
      expect(document.querySelector(`[data-pinned-extension-view="${MULTI_TAB_SPEC.id}"]`)).toBeTruthy();

      // Exact details view content: Overview + Agents sub-tabs and Overview scorecard block.
      const overviewTab = await waitFor(() => within(details).getByRole('tab', { name: 'Overview' }));
      const agentsTab = within(details).getByRole('tab', { name: ACC_EXT_TAB_AGENTS });
      expect(overviewTab.getAttribute('aria-selected')).toBe('true');
      expect(agentsTab.getAttribute('aria-selected')).toBe('false');
      await waitFor(() => expect(details.textContent).toContain('Published agents'));

      // Zero homepage module, zero HomeGroupStack, zero Add new section footer; keeps consistent page bottom padding.
      expect(document.querySelector('[data-ext-home]')).toBeNull();
      expect(document.querySelector('[data-home-group-stack]')).toBeNull();
      expect(screen.queryByPlaceholderText(ACC_ADD_SECTION_LABEL)).toBeNull();
      const viewColumn = document.querySelector<HTMLElement>('[data-home-layout="view"]');
      expect(viewColumn?.className.split(/\s+/)).toContain(ADD_SLOT_PAGE_FOOT);

      // Magnetic tick rail tracks the sections inside the open sub-tab (Overview -> Key metrics).
      await waitFor(() => expect(railLabels()).toEqual(['Key metrics']));
      const extTick = document.querySelector<HTMLButtonElement>('[data-home-rail-tick="0"]')!;
      fireEvent.click(extTick);
      expect(document.activeElement?.textContent).toBe('Key metrics');

      // Switching sub-tabs stays on the pinned Home view tab (`?view=ext-...&tab=agents`) and morphs the rail to the new sub-tab's sections.
      fireEvent.click(agentsTab);
      await waitFor(() => expect(screen.getByTestId('where').textContent).toBe(`/?view=ext-${MULTI_TAB_SPEC.id}&tab=agents`));
      await waitFor(() => expect(details.textContent).toContain(ACC_EXT_AGENTS_TITLE));
      await waitFor(() => expect(railLabels()).toEqual([ACC_EXT_AGENTS_TITLE]));

      // Switching back to a Home view tab clears `?tab=`.
      fireEvent.click(screen.getByRole('tab', { name: 'Fleet overview' }));
      await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/'));

      // Tab menu holds About and Unpin only (never Edit sections).
      fireEvent.click(screen.getByRole('button', { name: accViewTabMore(MULTI_TAB_SPEC.displayName) }));
      const labels = within(screen.getByRole('menu'))
        .getAllByRole('menuitem')
        .map((item) => item.textContent?.replace(/^(info|push_pin)/, ''));
      expect(labels).toEqual([ACC_PAGE_ABOUT_ITEM, ACC_VIEW_TAB_UNPIN]);
      expect(labels).not.toContain(ACC_VIEW_TAB_EDIT);
    }),
  );

  it(
    'renders a single-tab pinned extension directly without an inner tab strip ([one tab no strip]) while keeping the magnetic rail',
    withRoom(async () => {
      act(() => setExtensionPinned(SINGLE_TAB_SPEC.id, true, [MULTI_TAB_SPEC.id, SINGLE_TAB_SPEC.id]));
      renderApp(`/?view=ext-${SINGLE_TAB_SPEC.id}`);

      const details = await waitFor(() => {
        const el = document.querySelector<HTMLElement>(`[data-ext-details-content="${SINGLE_TAB_SPEC.id}"]`);
        if (!el) throw new Error('expected single-tab ExtensionDetailsContent');
        return el;
      });
      expect(within(details).queryByRole('tablist')).toBeNull();
      await waitFor(() => expect(details.textContent).toContain(ACC_EXT_AGENTS_TITLE));
      expect(document.querySelector('[data-home-group-stack]')).toBeNull();
      expect(screen.queryByPlaceholderText(ACC_ADD_SECTION_LABEL)).toBeNull();
      await waitFor(() => expect(railLabels()).toEqual([ACC_EXT_AGENTS_TITLE]));
    }),
  );

  it('uses the same ExtensionDetailsContent owner on /extensions/<id> as on /?view=ext-<id>', async () => {
    renderApp(`${ROUTES.DEV_TOOLS_ADK_EXTENSIONS}/${MULTI_TAB_SPEC.id}`);
    const details = await waitFor(() => {
      const el = document.querySelector<HTMLElement>(`[data-ext-details-content="${MULTI_TAB_SPEC.id}"]`);
      if (!el) throw new Error('expected ExtensionDetailsContent on details route');
      return el;
    });
    await waitFor(() => expect(within(details).getByRole('tab', { name: 'Overview' })).toBeTruthy());
    await waitFor(() => expect(details.textContent).toContain('Published agents'));
  });
});

describe('[pinned extension details] source guard: one owner, retired homepage module stays gone', () => {
  const files = productFiles();

  it('reads the product tree (non-empty population)', () => {
    expect(files.size).toBeGreaterThan(500);
  });

  it('keeps ExtensionDetailsContent as the sole details content owner used by both ExtensionDetailsPage and ViewCanvas', () => {
    expect(detailsContentOwners(files)).toEqual(['features/extensions/details/ExtensionDetailsContent.tsx']);
    expect(files.get('features/extensions/details/ExtensionDetailsPage.tsx') ?? '').toMatch(/<ExtensionDetailsContent\b/);
    expect(files.get('features/views/ViewCanvas.tsx') ?? '').toMatch(/<ExtensionDetailsView\b/);
    expect(files.get('features/views/ViewCanvas.tsx') ?? '').toMatch(/pinnedExtensionIdOf\(/);
    expect(files.get('features/views/ViewCanvas.tsx') ?? '').toMatch(/<Column\s+id=\{`acc-view-\$\{view\.id\}-details`\}\s+slot\s*>/);
    expect(files.get('features/views/ViewCanvas.tsx') ?? '').toMatch(/data-home-rail-section=\{view\.name\}/);
    expect(files.get('features/views/ViewCanvas.tsx') ?? '').toMatch(/<HomeTickRail\b/);
  });

  it('forbids any retired ExtensionHomeModule reference or data-ext-home marker in product code', () => {
    expect(retiredModuleOffenders(files)).toEqual([]);
  });

  it('derives pinned extension views with canonical extensionId and empty sections (never extension_module)', () => {
    const view = pinnedViewOf({ id: 'demo-ext', name: 'Demo Ext' });
    expect(view.category).toBe('extension');
    expect(view.extensionId).toBe('demo-ext');
    expect(view.sections).toEqual([]);
  });

  it.each([
    ['a reintroduced homepage module', 'features/extensions/home/ExtensionHomeModule.tsx', 'export const ExtensionHomeModule = () => <div data-ext-home="x" />;'],
    ['a stale consumer importing ExtensionHomeModule', 'features/views/ViewCanvas.tsx', 'import { ExtensionHomeModule } from "../extensions/index.ts";'],
  ])('flags %s', (_label, file, content) => {
    const planted = new Map(files);
    planted.set(file, content);
    expect(retiredModuleOffenders(planted)).toContain(file);
  });

  it('flags a duplicate details-content host outside ExtensionDetailsContent.tsx', () => {
    const planted = new Map(files);
    planted.set('features/views/DuplicateDetails.tsx', '<div data-ext-details-content="demo" />');
    expect(detailsContentOwners(planted)).toContain('features/views/DuplicateDetails.tsx');
    expect(detailsContentOwners(planted)).not.toEqual(['features/extensions/details/ExtensionDetailsContent.tsx']);
  });
});
