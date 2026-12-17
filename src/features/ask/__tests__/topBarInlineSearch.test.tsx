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
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { PlatformQueryProvider } from '../../../platform/query/index.ts';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { clearAgentsListCache } from '../../../hub/agentsList.ts';
import { createFakeFleetHubClient } from '../../../hub/testing/createFakeHubClient.ts';
import { closeAccCommandBar, openAccCommandBar } from '../../../platform/ask/askBarStore.ts';
import { resetHomeSearch } from '../../../platform/ask/homeSearchStore.ts';
import { resetAccModeForTests, setAccMode } from '../../../platform/shared/mode.ts';
import { resetCustomViews } from '../../../platform/views/index.ts';
import { AskHost } from '../AskHost.tsx';
import { TopBarInlineSearch } from '../TopBarInlineSearch.tsx';
import { clearAskRecents } from '../askHistory.ts';

vi.setConfig({ testTimeout: 15_000 });

const ID = 'acc-nav-search';

const Where: React.FC = () => {
  const loc = useLocation();
  return <output data-testid="where">{`${loc.pathname}${loc.search}`}</output>;
};

function renderLeaf(entry = '/agents/billing_assistant') {
  const client = createFakeFleetHubClient({ scenario: 'small', now: Date.UTC(2026, 10, 8) });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <ThemeProvider>
      <PlatformQueryProvider client={client} queryClient={qc}>
        <MemoryRouter initialEntries={[entry]}>
          <AskHost />
          <div data-acc-top-bar="">
            <TopBarInlineSearch id={ID} />
          </div>
          <div data-testid="outside" />
          <Where />
        </MemoryRouter>
      </PlatformQueryProvider>
    </ThemeProvider>,
  );
}

describe('TopBarInlineSearch', () => {
  beforeEach(() => {
    window.localStorage.clear();
    clearAgentsListCache();
    clearAskRecents();
    resetHomeSearch();
    closeAccCommandBar();
    resetAccModeForTests();
    resetCustomViews();
    setAccMode('builder');
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    resetHomeSearch();
    closeAccCommandBar();
    resetAccModeForTests();
    resetCustomViews();
  });

  it('expands inline with the Home bar dropdown, omits any current-agent scope pill, and switches agents on pick', async () => {
    renderLeaf('/agents/billing_assistant');

    const toggle = document.getElementById(ID)!;
    // Desktop rests as a compact 32px docked search box matching HomeBarSearch.
    const shell = document.querySelector<HTMLElement>('[data-home-search-shell="bar"]')!;
    const input = document.getElementById(`${ID}-input`) as HTMLInputElement;
    expect(shell.getAttribute('data-home-search-expanded')).toBe('false');
    expect(input.placeholder).toBe('Search');
    expect(document.querySelector('[data-home-search-panel="bar"]')).toBeNull();
    expect(document.querySelector('[data-acc-command-bar]')).toBeNull();

    fireEvent.click(toggle);

    const panel = await waitFor(() => document.querySelector<HTMLElement>('[data-home-search-panel="bar"]')!);
    expect(shell.getAttribute('data-home-search-expanded')).toBe('true');
    expect(document.activeElement).toBe(input);
    expect(document.querySelector('[data-acc-command-bar]')).toBeNull();
    // No pre-selected current-agent pill (`In billing_assistant`).
    expect(shell.textContent).not.toContain('In billing_assistant');
    expect(document.querySelector('[data-o22-mark="ask-a-2"]')).toBeNull();

    // Empty-query dropdown matches Home header search: Suggestions (agents) and Views.
    await waitFor(() => expect(panel.querySelector('[data-home-search-kind="agent"]')).not.toBeNull());
    expect(within(panel).getByRole('group', { name: 'Suggestions' })).toBeTruthy();
    expect(within(panel).getByRole('group', { name: 'Views' })).toBeTruthy();

    // Type to switch to a different agent and pick it.
    fireEvent.change(input, { target: { value: 'order' } });
    const match = await waitFor(() => {
      const found = within(panel)
        .getAllByRole('option')
        .find((o) => o.getAttribute('data-home-search-kind') === 'agent' && o.textContent?.includes('order'));
      expect(found).toBeTruthy();
      return found!;
    });
    fireEvent.click(match);

    await waitFor(() => expect(screen.getByTestId('where').textContent).toMatch(/^\/agents\/order/));
    expect(document.querySelector('[data-home-search-panel="bar"]')).toBeNull();
  });

  it('clears on Clear/Escape, collapses on empty Escape with focus restored, collapses on outside press, and toggles on ⌘K', async () => {
    renderLeaf('/agents/billing_assistant');

    // ⌘K opens the inline search instead of the CommandBar dialog.
    fireEvent.keyDown(window, { key: 'k', metaKey: true });
    const input = document.getElementById(`${ID}-input`) as HTMLInputElement;
    expect(input).toBeTruthy();
    expect(document.activeElement).toBe(input);
    expect(document.querySelector('[data-acc-command-bar]')).toBeNull();

    // Typing shows Clear button; clicking Clear clears query while staying open and focused.
    fireEvent.change(input, { target: { value: 'order' } });
    const clearBtn = document.getElementById(`${ID}-clear`)!;
    expect(clearBtn).toBeTruthy();
    fireEvent.click(clearBtn);
    expect(input.value).toBe('');
    expect(document.querySelector('[data-home-search-panel="bar"]')).toBeTruthy();
    expect(document.activeElement).toBe(input);

    // Escape clears text first, then collapses back to #acc-nav-search with focus restored.
    fireEvent.change(input, { target: { value: 'order' } });
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(input.value).toBe('');
    expect(document.querySelector('[data-home-search-panel="bar"]')).toBeTruthy();

    fireEvent.keyDown(input, { key: 'Escape' });
    await waitFor(() => expect(document.querySelector('[data-home-search-panel="bar"]')).toBeNull());
    expect(document.activeElement).not.toBe(input);

    // Reopen and dismiss via outside press without stealing focus.
    fireEvent.click(document.getElementById(ID)!);
    expect(document.querySelector('[data-home-search-panel="bar"]')).toBeTruthy();
    fireEvent.pointerDown(screen.getByTestId('outside'));
    await waitFor(() => expect(document.querySelector('[data-home-search-panel="bar"]')).toBeNull());

    // ⌘K toggles open and closed cleanly.
    fireEvent.keyDown(window, { key: 'k', metaKey: true });
    expect(document.querySelector('[data-home-search-panel="bar"]')).toBeTruthy();
    fireEvent.keyDown(window, { key: 'k', metaKey: true });
    await waitFor(() => expect(document.querySelector('[data-home-search-panel="bar"]')).toBeNull());
  });

  it.each([
    ['/playground', '/playground'],
    ['/playground?session=s1', '/playground'],
    ['/eval-runs', '/eval-runs'],
    ['/datasets', '/datasets'],
    ['/traces', '/traces'],
    ['/deployments', '/deployments'],
    ['/monitoring', '/monitoring'],
    ['/inspector', '/inspector'],
  ])('preserves current agent leaf page %s -> %s when switching to another agent', async (fromSubpath, expectedSubpath) => {
    renderLeaf(`/agents/billing_assistant${fromSubpath}`);
    fireEvent.click(document.getElementById(ID)!);
    const input = document.getElementById(`${ID}-input`) as HTMLInputElement;
    const panel = await waitFor(() => document.querySelector<HTMLElement>('[data-home-search-panel="bar"]')!);

    fireEvent.change(input, { target: { value: 'order' } });
    const match = await waitFor(() => {
      const found = within(panel)
        .getAllByRole('option')
        .find((o) => o.getAttribute('data-home-search-kind') === 'agent' && o.textContent?.includes('order'));
      expect(found).toBeTruthy();
      return found!;
    });
    fireEvent.click(match);

    await waitFor(() => expect(screen.getByTestId('where').textContent).toMatch(new RegExp(`^/agents/order[^/]+${expectedSubpath}$`)));
    expect(document.querySelector('[data-home-search-panel="bar"]')).toBeNull();
  });

  it('⌘K closes an open CommandBar without opening inline search, and does not open when top bar is inert', async () => {
    renderLeaf('/agents/billing_assistant');

    act(() => openAccCommandBar());
    await waitFor(() => expect(document.querySelector('[data-acc-command-bar]')).not.toBeNull());
    fireEvent.keyDown(window, { key: 'k', metaKey: true });
    await waitFor(() => expect(document.querySelector('[data-acc-command-bar]')).toBeNull());
    expect(document.querySelector('[data-home-search-panel="bar"]')).toBeNull();

    const topBar = document.querySelector<HTMLElement>('[data-acc-top-bar]')!;
    topBar.setAttribute('inert', '');
    fireEvent.keyDown(window, { key: 'k', metaKey: true });
    expect(document.querySelector('[data-home-search-panel="bar"]')).toBeNull();
    topBar.removeAttribute('inert');
  });
});
