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

// The Extensions drawer's cards: one card for every extension, pin as its own Home tab with no limit,
// reorder by grip keys, badge on tile, and card press opens the details page.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { ROUTES } from '../../../routes.ts';
import { createFakeHubClient } from '../../../hub/testing/createFakeHubClient.ts';
import { PlatformQueryProvider } from '../../../platform/query/index.ts';
import { keys } from '../../../platform/core/state.ts';
import { setAgentsListForTests } from '../../../platform/fleet/useHubAgents.ts';
import { resetAccModeForTests } from '../../../platform/shared/mode.ts';
import { ExtensionHostProvider, createExtensionHost } from '../../../platform/extensions/index.ts';
import type { ExtensionSpec } from '../../../platform/extensions/spec.ts';
import { getExtensionLayout, resetExtensionLayoutForTests } from '../../../platform/extensions/extensionLayout.ts';
import type { ExtensionNotice } from '../catalog/extensionNotices.ts';
import { ExtensionsDrawer } from '../ExtensionsDrawer.tsx';
import { ACC_EXT_PIN_TAB_TIP, ACC_EXT_PINNED_TAB_OPEN, ACC_EXT_UNPIN_TAB_TIP, accExtPinTabLabel, accExtPinnedTabToast } from '../../../copy.ts';
import { toast } from '../../../sdk/patterns/toast/toastStore.ts';

const notices = new Map<string, ExtensionNotice>();
vi.mock('../catalog/extensionNotices.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../catalog/extensionNotices.ts')>();
  return { ...actual, useExtensionNotices: () => notices };
});

function makeSpec(id: string, displayName: string, installed = true): ExtensionSpec {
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
    installed,
    enabled: installed,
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
    installs: installed ? [{ name: id, source: `pypi:${id}`, ref: '1.0.0', sha: '0'.repeat(40), scope: 'user' }] : [],
    manifestYaml: '',
  };
}

const SYNTHETIC_SPECS: readonly ExtensionSpec[] = [
  makeSpec('ext-alpha', 'Ext Alpha', true),
  makeSpec('ext-beta', 'Ext Beta', true),
  makeSpec('ext-gamma', 'Ext Gamma', true),
  makeSpec('ext-delta', 'Ext Delta', false),
];

const Where: React.FC = () => {
  const location = useLocation();
  return <output data-testid="where">{`${location.pathname}${location.search}`}</output>;
};

const onClose = vi.fn();

function renderDrawer(route: string = ROUTES.DEV_TOOLS_ADK_HOME) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, enabled: false, staleTime: Infinity } } });
  const hub = createFakeHubClient();
  client.setQueryData(keys.apps, ['billing_assistant', 'support_agent']);
  setAgentsListForTests({ schema: 'agents-list/v1', rows: [] }, { client: hub, queryClient: client });
  const host = createExtensionHost({ initialExtensions: SYNTHETIC_SPECS });
  return render(
    <PlatformQueryProvider client={hub} queryClient={client}>
      <ExtensionHostProvider host={host}>
        <ThemeProvider>
          <MemoryRouter initialEntries={[route]}>
            <ExtensionsDrawer open onClose={onClose} />
            <Routes>
              <Route path="*" element={<Where />} />
            </Routes>
          </MemoryRouter>
        </ThemeProvider>
      </ExtensionHostProvider>
    </PlatformQueryProvider>,
  );
}

const installedOrder = () =>
  [...document.querySelectorAll('#adk-extensions-hub-installed-board [data-ext-card]')].map((el) => el.getAttribute('data-ext-card'));
const pin = (id: string) => document.getElementById(`adk-extensions-hub-pin-${id}`) as HTMLButtonElement;

beforeEach(() => {
  window.localStorage.clear();
  resetExtensionLayoutForTests();
  resetAccModeForTests();
  notices.clear();
  onClose.mockClear();
});

afterEach(() => {
  cleanup();
  resetExtensionLayoutForTests();
  window.localStorage.clear();
});

describe('Extensions drawer: one card, pins, order, badge and the details page', () => {
  it('draws every installed extension as a uniform ExtensionCard with the check at rest and no More menu', () => {
    renderDrawer();
    const ids = installedOrder();
    expect(ids).toEqual(['ext-alpha', 'ext-beta', 'ext-gamma']);
    const alpha = document.querySelector('#adk-extensions-hub-installed-board [data-ext-card="ext-alpha"]')!;
    expect(alpha.querySelector('[data-ext-item][data-installed]')).toBeTruthy();
    expect(alpha.querySelector('[data-ext-tile]')).toBeTruthy();
    expect(alpha.querySelector('[data-ext-check]')).toBeTruthy();
    expect(alpha.querySelector('[data-ext-pin="ext-alpha"]')).toBeTruthy();
    expect(alpha.querySelector('[data-ext-grip="ext-alpha"]')).toBeTruthy();
    expect(document.getElementById('adk-extensions-hub-item-ext-alpha-more')).toBeNull();
    expect(document.getElementById('adk-extensions-hub-fleet')).toBeNull();
    expect(document.getElementById('adk-extensions-hub-dialog')).toBeNull();
    const shapes = [...document.querySelectorAll('#adk-extensions-hub-installed-board [data-ext-card]')].map((li) =>
      [...li.querySelectorAll('[data-ext-tile], [data-ext-subtext], [data-ext-pin-slot], [data-ext-end-slot]')].map((el) => el.tagName).join(','),
    );
    expect(new Set(shapes).size).toBe(1);
  });

  it('pins as a tab and unpins with aria-pressed, and a pin names its tab and opens it', () => {
    const shown = vi.spyOn(toast, 'show');
    const view = renderDrawer(ROUTES.DEV_TOOLS_ADK_EXTENSIONS);
    const [a, b, c] = installedOrder() as string[];
    const nameOf = (id: string) => document.querySelector(`[data-ext-card="${id}"] [data-ext-item]`)?.getAttribute('aria-label')?.split(',')[0] ?? '';
    expect(pin(a).getAttribute('aria-label')).toBe(accExtPinTabLabel(nameOf(a)));
    fireEvent.click(pin(a));
    expect(pin(a).getAttribute('aria-pressed')).toBe('true');
    expect(getExtensionLayout().pinned).toEqual([a]);
    // The toast names the tab (the extension's name), never Home, and offers the way to it.
    expect(shown).toHaveBeenLastCalledWith(
      accExtPinnedTabToast(nameOf(a)),
      expect.objectContaining({ action: expect.objectContaining({ label: ACC_EXT_PINNED_TAB_OPEN }) }),
    );
    expect(shown.mock.calls[0][0]).not.toMatch(/\bHome\b/);
    fireEvent.click(pin(a));
    expect(pin(a).getAttribute('aria-pressed')).toBe('false');
    expect(getExtensionLayout().pinned).toEqual([]);
    // An unpin raises nothing: the pin and the tab strip show it.
    expect(shown).toHaveBeenCalledTimes(1);
    // Open tab closes the drawer and lands on the extension's tab (`/?view=ext-<id>`).
    const action = (shown.mock.calls[0][1] as { action: { onClick: () => void } }).action;
    act(() => action.onClick());
    expect(onClose).toHaveBeenCalled();
    expect(view.getByTestId('where').textContent).toBe(`${ROUTES.DEV_TOOLS_ADK_HOME}?view=ext-${a}`);

    // Every pin lands and every card's pin stays live: as many tabs as the person pins.
    for (const id of [a, b, c]) fireEvent.click(pin(id));
    expect(getExtensionLayout().pinned).toEqual([a, b, c]);
    for (const id of [a, b, c]) {
      expect(pin(id).getAttribute('aria-pressed')).toBe('true');
      expect(pin(id).getAttribute('aria-disabled')).toBeNull();
    }
    // The tooltip says what a press does, by state.
    fireEvent.mouseEnter(pin(c));
    expect(document.body.textContent).toContain(ACC_EXT_UNPIN_TAB_TIP);
    fireEvent.mouseLeave(pin(c));
    fireEvent.click(pin(c));
    fireEvent.mouseEnter(pin(c));
    expect(document.body.textContent).toContain(ACC_EXT_PIN_TAB_TIP);
    shown.mockRestore();
  });

  it('moves a card with the keys on its grip, announces it and saves the order', () => {
    renderDrawer();
    const before = installedOrder() as string[];
    const first = before[0];
    const grip = document.getElementById(`adk-extensions-hub-move-${first}`)!;
    grip.focus();
    act(() => {
      fireEvent.keyDown(grip, { key: 'End' });
    });
    const after = [...before.slice(1), first];
    expect(installedOrder()).toEqual(after);
    expect(getExtensionLayout().order.slice(0, after.length)).toEqual(after);
    expect(document.querySelector('[data-ext-order-live]')?.textContent).toMatch(new RegExp(`moved to ${after.length} of ${after.length}`));

    const moved = document.getElementById(`adk-extensions-hub-move-${first}`)!;
    act(() => {
      fireEvent.keyDown(moved, { key: 'ArrowUp' });
    });
    const back = [...before.slice(1, -1), first, before[before.length - 1]];
    expect(installedOrder()).toEqual(back);
    expect(getExtensionLayout().order.slice(0, back.length)).toEqual(back);
  });

  it('has no grip while the search has text', () => {
    renderDrawer();
    fireEvent.change(document.getElementById('adk-extensions-hub-search')!, { target: { value: 'a' } });
    expect(document.querySelector('[data-ext-grip]')).toBeNull();
    expect(document.querySelector('[data-ext-pin]')).toBeTruthy();
  });

  it('puts the count badge on the tile of an extension that needs attention, and says it in the card name', () => {
    notices.set('ext-beta', { count: 2, level: 'warn', reason: '2 agents with issues', issueAgents: 2, waiting: 0 });
    renderDrawer();
    const card = document.getElementById('adk-extensions-hub-item-ext-beta')!;
    const badge = card.querySelector('[data-ext-tile-box] [data-acc-alert-badge]')!;
    expect(badge.textContent).toBe('2');
    expect(badge.getAttribute('aria-hidden')).toBe('true');
    expect(card.getAttribute('aria-label')).toContain('2 alerts: 2 agents with issues');
    expect(document.querySelectorAll('[data-acc-alert-badge]')).toHaveLength(1);
  });

  it('opens the details page on a card press, with the attention landing when the extension needs it, and closes', () => {
    notices.set('ext-beta', { count: 1, level: 'error', reason: '1 agent with issues', issueAgents: 1, waiting: 0 });
    renderDrawer();
    fireEvent.click(document.getElementById('adk-extensions-hub-item-ext-alpha')!);
    expect(document.querySelector('[data-testid="where"]')?.textContent).toBe(`${ROUTES.DEV_TOOLS_ADK_EXTENSIONS}/ext-alpha`);
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.click(document.getElementById('adk-extensions-hub-item-ext-beta')!);
    expect(document.querySelector('[data-testid="where"]')?.textContent).toBe(
      `${ROUTES.DEV_TOOLS_ADK_EXTENSIONS}/ext-beta?tab=agents&spot=extension%3Aattention`,
    );

    const install = document.getElementById('adk-extensions-hub-install-ext-delta') as HTMLButtonElement;
    fireEvent.click(install);
    expect(document.querySelector('[data-testid="where"]')?.textContent).toBe(`${ROUTES.DEV_TOOLS_ADK_EXTENSIONS}/ext-delta`);
  });
});
