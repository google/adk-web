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

// Guards the compact Home search in the top bar:
// hidden while the hero search is in view, shown once the hero search's bottom edge passes the inner scroller's top,
// gone again when it comes back; one query and one dropdown shared with the hero field; ⌘K focuses whichever field is
// visible.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { PlatformQueryProvider } from '../../../platform/query/index.ts';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { clearAgentsListCache } from '../../../hub/agentsList.ts';
import { createFakeFleetHubClient } from '../../../hub/testing/createFakeHubClient.ts';
import { closeAccCommandBar } from '../../../platform/ask/askBarStore.ts';
import { ACC_HOME_SEARCH_FOLD_SCROLL_PX, resetHomeSearch } from '../../../platform/ask/homeSearchStore.ts';
import { resetAccModeForTests, setAccMode } from '../../../platform/shared/mode.ts';
import { AskHost } from '../AskHost.tsx';
import { HomeAgentSearch } from '../HomeAgentSearch.tsx';
import { ACC_BAR_SEARCH_ID, HomeBarSearch } from '../HomeBarSearch.tsx';
import { clearAskRecents } from '../askHistory.ts';

vi.setConfig({ testTimeout: 15_000 });

const HERO = 'acc-home-agent-search';

function renderHome(home = true) {
  const client = createFakeFleetHubClient({ scenario: 'small', now: Date.UTC(2026, 10, 8) });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <ThemeProvider>
      <PlatformQueryProvider client={client} queryClient={qc}>
        <MemoryRouter initialEntries={['/']}>
          <AskHost />
          <div data-acc-top-bar="">
            <HomeBarSearch home={home} />
          </div>
          <div data-acc-zoom-scroller="">
            <h1 data-adk-page-hero="">
              <span data-acc-hero-mark="" />
            </h1>
            <HomeAgentSearch id={HERO} />
          </div>
        </MemoryRouter>
      </PlatformQueryProvider>
    </ThemeProvider>,
  );
}

const bar = () => document.querySelector<HTMLElement>('[data-acc-bar-search]');
const barInput = () => document.getElementById(`${ACC_BAR_SEARCH_ID}-input`) as HTMLInputElement;
const heroInput = () => document.getElementById(`${HERO}-input`) as HTMLInputElement;
const scroller = () => document.querySelector<HTMLElement>('[data-acc-zoom-scroller]')!;
const panelOwner = () => document.querySelector('[data-home-search-panel]')?.getAttribute('data-home-search-panel') ?? null;
const scrollTo = (top: number) =>
  act(() => {
    scroller().scrollTop = top;
    fireEvent.scroll(scroller());
  });

describe('HomeBarSearch', () => {
  beforeEach(() => {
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

  it('shows beside the lockup only while the hero search is above the fold, and shares one query with the hero field (C2)', async () => {
    renderHome();
    expect(bar()!.getAttribute('data-acc-bar-search-shown')).toBe('false');
    expect(bar()!.getAttribute('aria-hidden')).toBe('true');
    expect(bar()!.hasAttribute('inert')).toBe(true);
    // The bar field is the compact 32px inline pill with tighter icon-to-placeholder spacing; the hero stays 48px.
    const barField = document.querySelector('[data-acc-home-search="bar"]')!;
    expect(barField.className).toContain('h-8');
    expect(barField.className).toContain('gap-2');
    expect(barField.className).toContain('pl-3');
    expect(document.querySelector('[data-acc-home-search="hero"]')!.className).toContain('h-12');

    scrollTo(ACC_HOME_SEARCH_FOLD_SCROLL_PX - 1);
    expect(bar()!.getAttribute('data-acc-bar-search-shown')).toBe('false');
    scrollTo(ACC_HOME_SEARCH_FOLD_SCROLL_PX);
    expect(bar()!.getAttribute('data-acc-bar-search-shown')).toBe('true');
    expect(bar()!.hasAttribute('aria-hidden')).toBe(false);
    expect(bar()!.hasAttribute('inert')).toBe(false);
    // It fades in place like the lockup with no vertical or horizontal sliding.
    expect(bar()!.className).toContain('transition-opacity');
    expect(bar()!.className).not.toContain('translate-y-');
    expect(bar()!.className).toContain('opacity-100');
    // The compact bar state omits the shortcut ghost text (the hero field keeps it).
    expect(bar()!.querySelector('[data-home-search-ghost]')).toBeNull();
    expect(document.querySelector(`#${HERO} [data-home-search-ghost]`)).not.toBeNull();

    fireEvent.focus(barInput());
    fireEvent.change(barInput(), { target: { value: 'order_work' } });
    await waitFor(() => expect(panelOwner()).toBe('bar'));
    expect(heroInput().value).toBe('order_work');
    expect(document.getElementById(`${ACC_BAR_SEARCH_ID}-clear`)).not.toBeNull();

    scrollTo(0);
    expect(bar()!.getAttribute('data-acc-bar-search-shown')).toBe('false');
    expect(bar()!.className).toContain('opacity-0');
    expect(heroInput().value).toBe('order_work');
    // One dropdown: it moves to the visible field.
    await waitFor(() => expect(panelOwner()).toBe('hero'));
    expect(document.querySelectorAll('[data-home-search-panel]')).toHaveLength(1);
  });

  it('reads the fold from the hero field\'s box: shown once its bottom edge reaches the scroller\'s top', () => {
    renderHome();
    const field = document.querySelector<HTMLElement>('[data-acc-home-search="hero"]')!;
    let bottom = 301;
    vi.spyOn(scroller(), 'getBoundingClientRect').mockImplementation(
      () => ({ top: 53, bottom: 900, left: 0, right: 1440, width: 1440, height: 847, x: 0, y: 53, toJSON: () => ({}) }) as DOMRect,
    );
    vi.spyOn(field, 'getBoundingClientRect').mockImplementation(
      () => ({ top: bottom - 48, bottom, left: 380, right: 1060, width: 680, height: 48, x: 380, y: bottom - 48, toJSON: () => ({}) }) as DOMRect,
    );
    scrollTo(10);
    expect(bar()!.getAttribute('data-acc-bar-search-shown')).toBe('false');
    bottom = 54;
    scrollTo(247);
    expect(bar()!.getAttribute('data-acc-bar-search-shown')).toBe('false');
    bottom = 53;
    scrollTo(248);
    expect(bar()!.getAttribute('data-acc-bar-search-shown')).toBe('true');
  });

  it('⌘K focuses the visible field: the hero at the top, the bar past the fold; the open dropdown follows a scroll', async () => {
    renderHome();
    fireEvent.keyDown(window, { key: 'k', metaKey: true });
    expect(document.activeElement).toBe(heroInput());
    await waitFor(() => expect(panelOwner()).toBe('hero'));
    expect(document.querySelector('[data-acc-command-bar]')).toBeNull();

    // Scrolled away with the dropdown open: the bar field takes the dropdown and the focus.
    scrollTo(ACC_HOME_SEARCH_FOLD_SCROLL_PX + 40);
    await waitFor(() => expect(panelOwner()).toBe('bar'));
    await waitFor(() => expect(document.activeElement).toBe(barInput()));

    fireEvent.keyDown(barInput(), { key: 'Escape' });
    await waitFor(() => expect(panelOwner()).toBeNull());
    barInput().blur();
    fireEvent.keyDown(window, { key: 'k', metaKey: true });
    expect(document.activeElement).toBe(barInput());
    expect(document.querySelector('[data-acc-command-bar]')).toBeNull();
  });

  it('renders nothing off Home', () => {
    renderHome(false);
    expect(bar()).toBeNull();
    expect(barInput()).toBeNull();
  });
});
