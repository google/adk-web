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

// Guards the Home agent search (a connected expanding box, as
// on Chrome NTP / Google Search, with an empty-query Views group):
// a press anywhere on the field expands the single connected box downward at once (again after Escape, and on an arrow
// key) from a fixed-height overlay slot so nothing under it shifts; an empty query shows "Recent searches" (last 5
// agent/view picks and agent-matching typed searches), "Suggestions" (agent-only), and "Views" (up to 3 Home tabs,
// excluding active analytical starters and recents); a pick goes to its page and is remembered; leaving or returning
// to Home resets the field to empty (and structured `?ask=env:prod` never fills "In production");
// ⌘K on Home focuses the field and never opens the lightbox, off Home it opens the lightbox;
// the field is `type="search"` with the shortcut as ghost text at its end (muted, no keycap,
// hidden from assistive tech, gone on focus or text, no tooltip), and the listbox reads the result count out politely.
// C1 (UI review finding 1): every row is one line (glyph, name, one muted fact at the end), the footer is a row of the
// same anatomy (the fleet search for the query with its count), no match is one muted line outside any group with "No
// results" read out, and the list ends on a row boundary. UI 6: the fleet search's text stays in the field while `?ask=`
// filters Home, and clearing the field drops the filter. UI 19: focus wins over hover on the collapsed box's edge.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { PlatformQueryProvider } from '../../../platform/query/index.ts';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import {
  ACC_ASK_GROUP_VIEWS,
  ACC_HOME_SEARCH_CLEAR,
  ACC_HOME_SEARCH_GROUP_AGENTS,
  ACC_HOME_SEARCH_GROUP_RECENT_SEARCHES,
  ACC_HOME_SEARCH_GROUP_SUGGESTIONS,
  ACC_HOME_SEARCH_GROUP_DESTINATIONS,
  ACC_HOME_SEARCH_PLACEHOLDER_BUILDER,
  ACC_VIEW_BUILTIN_MANAGER_NAME,
  LABEL_VIEW,
  accAskSearchFleet,
  accHomeSearchNoMatch,
  accHomeSearchShortcutHint,
} from '../../../copy.ts';
import { ROUTES } from '../../../routes.ts';
import { clearAgentsListCache } from '../../../hub/agentsList.ts';
import { createFakeFleetHubClient } from '../../../hub/testing/createFakeHubClient.ts';
import { closeAccCommandBar } from '../../../platform/ask/askBarStore.ts';
import { resetHomeSearch } from '../../../platform/ask/homeSearchStore.ts';
import { clearAccRecentVisits, clearAccViewPins } from '../../../platform/navigation/pins.ts';
import { setAccMode, resetAccModeForTests } from '../../../platform/shared/mode.ts';
import { DEFAULT_VIEW_SCOPE, resetCustomViews, saveCustomView } from '../../../platform/views/index.ts';
import { setShortcutPlatform } from '../../../sdk/core/platform/shortcuts.ts';
import { AskHost } from '../AskHost.tsx';
import { HomeAgentSearch, fitListToRows } from '../HomeAgentSearch.tsx';
import { HomeBarSearch } from '../HomeBarSearch.tsx';
import { clearAskRecents, rememberAskPlace, rememberTypedSearch } from '../askHistory.ts';

vi.setConfig({ testTimeout: 15_000 });

const Where: React.FC = () => {
  const loc = useLocation();
  return <output data-testid="where">{`${loc.pathname}${loc.search}`}</output>;
};

const ID = 'test-search';

interface RenderOptions {
  readonly entry?: string;
  /** Mount the bar seam the way the shell does on Home (it marks the page as Home for ⌘K). */
  readonly home?: boolean;
}

function renderSearch({ entry = ROUTES.DEV_TOOLS_ADK_HOME, home = true }: RenderOptions = {}) {
  const client = createFakeFleetHubClient({ scenario: 'small', now: Date.UTC(2026, 10, 8) });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <ThemeProvider>
      <PlatformQueryProvider client={client} queryClient={qc}>
        <MemoryRouter initialEntries={[entry]}>
          <AskHost />
          {home && <HomeBarSearch home />}
          <Routes>
            <Route
              path="*"
              element={<HomeAgentSearch id={ID} />}
            />
          </Routes>
          <Where />
        </MemoryRouter>
      </PlatformQueryProvider>
    </ThemeProvider>,
  );
}

const input = () => document.getElementById(`${ID}-input`) as HTMLInputElement;
const shell = () => document.querySelector<HTMLElement>(`#${ID} [data-home-search-shell="hero"]`)!;
const trigger = () => document.querySelector<HTMLElement>(`#${ID} [data-acc-home-search="hero"]`)!;
const glyph = () => trigger().querySelector<HTMLElement>('[aria-hidden]')!;
const panel = () => document.getElementById(`${ID}-panel`);
const groupNamed = (label: string) =>
  [...(panel()?.querySelectorAll<HTMLElement>('[role="group"]') ?? [])].find((g) => g.textContent?.startsWith(label)) ?? null;
const footerRow = (kind: 'fleet-search') => document.querySelector<HTMLElement>(`[data-home-search-footer] [data-home-search-kind="${kind}"]`);
const highlighted = () => document.getElementById(input().getAttribute('aria-activedescendant') ?? '');
const optionTexts = (root: ParentNode | null) => [...(root?.querySelectorAll('[role="option"]') ?? [])].map((o) => o.textContent ?? '');

describe('HomeAgentSearch', () => {
  beforeEach(() => {
    clearAgentsListCache();
    clearAccViewPins();
    clearAccRecentVisits();
    clearAskRecents();
    resetHomeSearch();
    closeAccCommandBar();
    resetAccModeForTests();
    resetCustomViews();
    window.localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    setShortcutPlatform();
    clearAgentsListCache();
    resetHomeSearch();
    closeAccCommandBar();
    resetAccModeForTests();
    resetCustomViews();
  });

  it('expands as one connected box on a press on the glyph, closes on Escape, reopens on the next press, a click on the input and ArrowDown, and overlays the page without shifting layout (R6.1b, R6.1c)', async () => {
    setAccMode('builder');
    renderSearch();

    expect(panel()).toBeNull();
    expect(shell().getAttribute('data-home-search-expanded')).toBe('false');
    // Fixed-height layout slot with an absolute overlay wrapper keeps expanding inside one box without pushing content down.
    expect(document.getElementById(ID)!.className).toContain('h-12');
    expect(shell().parentElement!.className).toContain('absolute');

    fireEvent.mouseDown(glyph());
    const open = await waitFor(() => panel()!);
    expect(document.activeElement).toBe(input());
    // Connected inside the same single shell box as the input row, elevated above the page.
    expect(shell().getAttribute('data-home-search-expanded')).toBe('true');
    expect(shell().contains(trigger())).toBe(true);
    expect(shell().contains(open)).toBe(true);
    expect(shell().parentElement!.className).toContain('z-[1000]');
    expect(shell().className).toContain('shadow-ui-1');

    fireEvent.keyDown(input(), { key: 'Escape' });
    await waitFor(() => expect(panel()).toBeNull());
    expect(shell().getAttribute('data-home-search-expanded')).toBe('false');
    expect(shell().className).not.toContain('shadow-ui-1');
    fireEvent.mouseDown(glyph());
    await waitFor(() => expect(panel()).not.toBeNull());

    fireEvent.keyDown(input(), { key: 'Escape' });
    await waitFor(() => expect(panel()).toBeNull());
    expect(document.activeElement).toBe(input());
    fireEvent.click(input());
    await waitFor(() => expect(panel()).not.toBeNull());

    fireEvent.keyDown(input(), { key: 'Escape' });
    await waitFor(() => expect(panel()).toBeNull());
    await waitFor(() => expect(trigger()).toBeTruthy());
    fireEvent.keyDown(input(), { key: 'ArrowDown' });
    await waitFor(() => expect(panel()).not.toBeNull());

    // A press on the field padding focuses the input too.
    fireEvent.keyDown(input(), { key: 'Escape' });
    input().blur();
    fireEvent.mouseDown(trigger());
    await waitFor(() => expect(panel()).not.toBeNull());
    expect(document.activeElement).toBe(input());
  });

  it('is a type="search" field with the shortcut as ghost text at its end; ⌘K is named on the input, and the count is read out politely (C1)', async () => {
    setAccMode('builder');
    setShortcutPlatform('apple');
    renderSearch();
    expect(input().type).toBe('search');
    expect(input().placeholder).toBe('Search');
    expect(input().placeholder).toBe(ACC_HOME_SEARCH_PLACEHOLDER_BUILDER);
    // Plain muted text, no keycap; hidden from assistive tech, which reads `aria-keyshortcuts`.
    expect(document.querySelector(`#${ID} kbd`)).toBeNull();
    const ghost = document.querySelector<HTMLElement>(`#${ID} [data-home-search-ghost]`)!;
    expect(ghost.textContent).toBe(accHomeSearchShortcutHint(true));
    expect(ghost.textContent).toBe('⌘K');
    expect(ghost.getAttribute('aria-hidden')).toBe('true');
    const ghostClasses = ghost.className.split(/\s+/);
    // It takes no press, sits at the field's end, shows only beside the placeholder and fades out on focus (150ms,
    // opacity only); no border or fill.
    expect(ghostClasses).toEqual(
      expect.arrayContaining([
        'body-small',
        'pointer-events-none',
        'absolute',
        'end-4',
        'text-ui-on-surface-variant',
        'opacity-0',
        'peer-placeholder-shown:opacity-100',
        'peer-focus:opacity-0',
        'transition-opacity',
        'duration-short3',
      ]),
    );
    expect(ghostClasses.filter((c) => /^(border|bg-|rounded|ring)/.test(c))).toEqual([]);
    expect(input().className.split(/\s+/)).toContain('peer');
    expect(input().getAttribute('aria-keyshortcuts')).toMatch(/K/);
    // Named once: the field has no tooltip that repeats the shortcut.
    fireEvent.pointerEnter(document.querySelector(`#${ID} [data-acc-home-search]`)!);
    fireEvent.mouseEnter(document.querySelector(`#${ID} [data-acc-home-search]`)!);
    expect(document.querySelector('[role="tooltip"]')).toBeNull();
    cleanup();
    setShortcutPlatform('other');
    renderSearch();
    expect(document.querySelector(`#${ID} [data-home-search-ghost]`)?.textContent).toBe('Ctrl K');
    setShortcutPlatform();
    // The field and its group labels sit on the spacing scale: no 6px (`pt-1.5`) step.
    fireEvent.focus(input());
    const open = await waitFor(() => panel()!);
    expect(open.innerHTML).not.toContain('pt-1.5');

    fireEvent.change(input(), { target: { value: 'order_work' } });
    await waitFor(() => {
      const said = [...document.querySelectorAll('[data-sdk-announcer]')].map((el) => el.textContent ?? '').join(' ');
      expect(said).toMatch(/\d+ results?/);
    });
  });

  it('shows agent-only Suggestions and discoverable Views on an empty query, lists picked agents and views under Recent searches, and navigates on pick (R6.1d, R6.1e)', async () => {
    setAccMode('builder');
    saveCustomView({
      id: 'checkout-ops',
      name: 'Checkout Ops',
      description: '',
      category: 'custom',
      builtin: false,
      scope: DEFAULT_VIEW_SCOPE,
      sections: [{ id: 'sec-1', type: 'key_metrics' }],
    });
    renderSearch();

    fireEvent.focus(input());
    await waitFor(() => expect(groupNamed(ACC_HOME_SEARCH_GROUP_SUGGESTIONS)).not.toBeNull());
    expect(groupNamed(ACC_HOME_SEARCH_GROUP_RECENT_SEARCHES)).toBeNull();
    const suggested = groupNamed(ACC_HOME_SEARCH_GROUP_SUGGESTIONS)!;
    await waitFor(() => expect(suggested.querySelector('[data-home-search-kind="agent"]')).not.toBeNull());
    const kinds = [...suggested.querySelectorAll('[role="option"]')].map((o) => o.getAttribute('data-home-search-kind'));
    expect(kinds.every((k) => k === 'agent')).toBe(true);
    expect(optionTexts(suggested).some((t) => /All agents|Fleet overview|Checkout Ops/.test(t))).toBe(false);
    expect(screen.getAllByRole('option')[0].getAttribute('data-home-search-kind')).toBe('agent');

    const viewsGroup = groupNamed(ACC_ASK_GROUP_VIEWS)!;
    expect(viewsGroup).not.toBeNull();
    const viewKinds = [...viewsGroup.querySelectorAll('[role="option"]')].map((o) =>
      o.getAttribute('data-home-search-kind'),
    );
    expect(viewKinds.every((k) => k === 'view')).toBe(true);
    expect(optionTexts(viewsGroup)).toContain(`hub${ACC_VIEW_BUILTIN_MANAGER_NAME}${LABEL_VIEW}`);
    expect(optionTexts(viewsGroup)).toContain(`space_dashboardCheckout Ops${LABEL_VIEW}`);
    expect(optionTexts(viewsGroup).some((t) => /All agents|Builder|Cost & Cache/.test(t))).toBe(false);

    fireEvent.change(input(), { target: { value: 'order_work' } });
    await waitFor(() => expect(screen.getAllByRole('option')[0].textContent).toContain('order_workflow'));
    fireEvent.keyDown(input(), { key: 'Enter' });
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/agents/order_workflow'));
    expect(panel()).toBeNull();
    expect(input().value).toBe('');

    fireEvent.mouseDown(glyph());
    const recent = await waitFor(() => groupNamed(ACC_HOME_SEARCH_GROUP_RECENT_SEARCHES)!);
    expect(optionTexts(recent)).toEqual([expect.stringContaining('order_workflow')]);
    // A recent agent is not suggested a second time.
    expect(optionTexts(groupNamed(ACC_HOME_SEARCH_GROUP_SUGGESTIONS)).some((t) => t.includes('order_workflow'))).toBe(false);

    // Picking a View navigates to its Home tab, promotes it to Recent searches, and dedupes it out of Views.
    const checkoutOption = within(groupNamed(ACC_ASK_GROUP_VIEWS)!).getByRole('option', { name: /Checkout Ops/ });
    fireEvent.click(checkoutOption);
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/?view=checkout-ops'));
    fireEvent.mouseDown(glyph());
    const recentWithView = await waitFor(() => groupNamed(ACC_HOME_SEARCH_GROUP_RECENT_SEARCHES)!);
    expect(optionTexts(recentWithView)).toEqual([
      expect.stringContaining('Checkout Ops'),
      expect.stringContaining('order_workflow'),
    ]);
    expect(optionTexts(groupNamed(ACC_ASK_GROUP_VIEWS)).some((t) => t.includes('Checkout Ops'))).toBe(false);
  });

  it('keeps Recent searches restricted to agent Overviews, views, and agent-matching typed searches, dropping filter labels and subpages', async () => {
    setAccMode('builder');
    rememberAskPlace({
      title: 'Home · In production',
      path: '/?ask=env%3Aprod',
      route: ROUTES.DEV_TOOLS_ADK_HOME,
      query: { app: '', ask: 'env:prod' },
      icon: 'home',
    });
    rememberAskPlace({
      title: 'Fleet overview',
      path: '/?view=fleet',
      route: ROUTES.DEV_TOOLS_ADK_HOME,
      query: { app: '', scope: '', view: 'fleet' },
      icon: 'hub',
    });
    rememberAskPlace({
      title: 'billing_assistant · Traces · Failed',
      path: '/agents/billing_assistant/traces?ask=outcome%3Aerror',
      route: ROUTES.DEV_TOOLS_ADK_TRACES,
      query: { app: 'billing_assistant', ask: 'outcome:error' },
      icon: 'timeline',
      agent: 'billing_assistant',
    });
    rememberTypedSearch('In production');
    rememberAskPlace({
      title: 'order_workflow',
      path: '/agents/order_workflow',
      route: ROUTES.DEV_TOOLS_ADK_HOME,
      query: { app: 'order_workflow', repo: '' },
      icon: 'robot_2',
      agent: 'order_workflow',
    });
    renderSearch();

    fireEvent.focus(input());
    const recent = await waitFor(() => groupNamed(ACC_HOME_SEARCH_GROUP_RECENT_SEARCHES)!);
    await waitFor(() =>
      expect(optionTexts(recent)).toEqual([
        expect.stringContaining('order_workflow'),
        expect.stringContaining(ACC_VIEW_BUILTIN_MANAGER_NAME),
      ]),
    );
    expect(optionTexts(recent).some((t) => /In production|Traces/.test(t))).toBe(false);
    expect(groupNamed(ACC_ASK_GROUP_VIEWS)).toBeNull();

    // An agent-matching typed search left with an outside press is kept and replays its text; non-agent text is ignored.
    fireEvent.change(input(), { target: { value: 'zzqqxx' } });
    fireEvent.pointerDown(document.body);
    fireEvent.mouseDown(document.body);
    await waitFor(() => expect(panel()).toBeNull());

    fireEvent.focus(input());
    fireEvent.change(input(), { target: { value: 'billing' } });
    await waitFor(() => expect(panel()).not.toBeNull());
    fireEvent.pointerDown(document.body);
    fireEvent.mouseDown(document.body);
    await waitFor(() => expect(panel()).toBeNull());
    fireEvent.change(input(), { target: { value: '' } });
    const updatedRecent = await waitFor(() => groupNamed(ACC_HOME_SEARCH_GROUP_RECENT_SEARCHES)!);
    expect(optionTexts(updatedRecent).some((t) => t.includes('zzqqxx'))).toBe(false);
    const typed = within(updatedRecent).getAllByRole('option').find((o) => o.textContent?.includes('billing'))!;
    expect(typed).toBeTruthy();
    fireEvent.click(typed);
    await waitFor(() => expect(input().value).toBe('billing'));
    expect(panel()).not.toBeNull();
  });

  it('deduplicates Recent searches and Suggestions across typed agent searches, case variants, and agent Overview picks', async () => {
    setAccMode('builder');
    // Seed a typed search whose text matches a suggested agent (in mixed case), plus duplicate Overview picks.
    rememberTypedSearch('Order_Workflow');
    rememberAskPlace({
      title: 'billing_assistant',
      path: '/agents/billing_assistant/overview',
      route: ROUTES.DEV_TOOLS_ADK_AGENT_OVERVIEW,
      query: { app: 'billing_assistant' },
      icon: 'robot_2',
      agent: 'billing_assistant',
    });
    rememberAskPlace({
      title: 'billing_assistant',
      path: '/agents/billing_assistant',
      route: ROUTES.DEV_TOOLS_ADK_HOME,
      query: { app: 'billing_assistant', repo: '' },
      icon: 'robot_2',
      agent: 'billing_assistant',
    });
    rememberTypedSearch('billing_assistant');
    renderSearch();

    fireEvent.focus(input());
    const recent = await waitFor(() => groupNamed(ACC_HOME_SEARCH_GROUP_RECENT_SEARCHES)!);
    const suggested = await waitFor(() => groupNamed(ACC_HOME_SEARCH_GROUP_SUGGESTIONS)!);
    const recentTexts = optionTexts(recent);
    const suggestedTexts = optionTexts(suggested);

    // billing_assistant appears only once in Recent searches (Overview pick preferred over typed search / duplicate route).
    expect(recentTexts.filter((t) => t.toLowerCase().includes('billing_assistant'))).toHaveLength(1);
    expect(recentTexts.filter((t) => t.toLowerCase().includes('order_workflow'))).toHaveLength(1);
    // Neither billing_assistant nor order_workflow repeats under Suggestions.
    expect(suggestedTexts.some((t) => t.toLowerCase().includes('billing_assistant'))).toBe(false);
    expect(suggestedTexts.some((t) => t.toLowerCase().includes('order_workflow'))).toBe(false);
    // Picking order_workflow replaces its typed search with a single Overview pick rather than stacking two rows.
    fireEvent.change(input(), { target: { value: 'order_workflow' } });
    await waitFor(() => expect(screen.getAllByRole('option')[0].textContent).toContain('order_workflow'));
    fireEvent.keyDown(input(), { key: 'Enter' });
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/agents/order_workflow'));

    fireEvent.mouseDown(glyph());
    const recentAfterPick = await waitFor(() => groupNamed(ACC_HOME_SEARCH_GROUP_RECENT_SEARCHES)!);
    expect(optionTexts(recentAfterPick).filter((t) => t.toLowerCase().includes('order_workflow'))).toHaveLength(1);
    expect(
      optionTexts(groupNamed(ACC_HOME_SEARCH_GROUP_SUGGESTIONS)).some((t) => t.toLowerCase().includes('order_workflow')),
    ).toBe(false);
  });

  it('⌘K on Home focuses the field and opens no lightbox; off Home it opens the lightbox (R6.2a, R6.2b)', async () => {
    setAccMode('manager');
    renderSearch({ entry: '/?view=fleet' });
    const field = input();
    expect(field.placeholder).toBe(ACC_HOME_SEARCH_PLACEHOLDER_BUILDER);
    fireEvent.keyDown(window, { key: 'k', metaKey: true });
    expect(document.activeElement).toBe(field);
    expect(document.querySelector('[data-acc-command-bar]')).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => expect(panel()).not.toBeNull());
    // Pressed again, it stays on the field.
    fireEvent.keyDown(window, { key: 'k', metaKey: true });
    expect(document.querySelector('[data-acc-command-bar]')).toBeNull();

    fireEvent.change(field, { target: { value: 'cost' } });
    await waitFor(() => expect(groupNamed(ACC_HOME_SEARCH_GROUP_DESTINATIONS)).not.toBeNull());
    // An analytical starter ("Cost & Cache") is a `/views/new` template, never a tab, so search offers no row that would
    // land on Builder; the pages the resolver finds stay.
    expect(screen.getAllByRole('option').some((o) => o.textContent?.includes('Cost & Cache'))).toBe(false);
    cleanup();
    resetHomeSearch();

    // A page that is not Home (the shell mounts no bar seam there): ⌘K opens the lightbox.
    renderSearch({ entry: '/agents/billing_assistant', home: false });
    fireEvent.keyDown(window, { key: 'k', metaKey: true });
    await waitFor(() => expect(document.querySelector('[data-acc-command-bar]')).not.toBeNull());
  });

  it('omits any footer row on an empty query (Browse all agents retired)', async () => {
    setAccMode('builder');
    renderSearch();
    expect(document.getElementById(`${ID}-quick-jump`)).toBeNull();

    fireEvent.focus(input());
    await waitFor(() => expect(groupNamed(ACC_HOME_SEARCH_GROUP_SUGGESTIONS)).not.toBeNull());
    expect(document.querySelector('[data-home-search-footer]')).toBeNull();
    expect(screen.queryByRole('option', { name: /Browse all agents/i })).toBeNull();
    expect(screen.getAllByRole('option')[0].className).toContain('body-small');
  });

  it('draws every row as one line: glyph, name, then one muted fact at the end, with no second line (C1)', async () => {
    setAccMode('builder');
    renderSearch();
    fireEvent.focus(input());
    fireEvent.change(input(), { target: { value: 'order' } });
    const agents = await waitFor(() => {
      const group = groupNamed(ACC_HOME_SEARCH_GROUP_AGENTS);
      expect(group).not.toBeNull();
      return group!;
    });
    const rows = [...agents.querySelectorAll<HTMLElement>('[role="option"]')];
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.length).toBeLessThanOrEqual(5);
    for (const row of rows) {
      // No supporting line under the name: the row's text column holds the name alone.
      expect(row.querySelectorAll('.truncate')).toHaveLength(1);
      // One muted fact at the line's end: the agent's status word.
      const facts = row.querySelectorAll('span.body-small.text-ui-on-surface-variant');
      expect(facts).toHaveLength(1);
      expect(facts[0].textContent).toMatch(/\S/);
    }
    // The fleet search is the footer's action, never a row among the pages.
    expect(optionTexts(agents).some((t) => t.includes('Search the fleet'))).toBe(false);
    expect(optionTexts(groupNamed(ACC_HOME_SEARCH_GROUP_DESTINATIONS)).some((t) => t.includes('Search the fleet'))).toBe(false);
    const footer = footerRow('fleet-search')!;
    expect(footer.textContent).toContain(accAskSearchFleet('order'));
    expect(footer.textContent).toMatch(/\d+ agents?/);
  });

  it('says no match in one muted line outside any group, reads out "No results", and Enter runs the fleet search (C1, UI 6)', async () => {
    setAccMode('builder');
    renderSearch();
    fireEvent.focus(input());
    fireEvent.change(input(), { target: { value: 'zzqqxx' } });
    const line = await waitFor(() => {
      const el = document.getElementById(`${ID}-empty`);
      expect(el).toBeTruthy();
      return el!;
    });
    expect(line.textContent).toBe(accHomeSearchNoMatch('zzqqxx'));
    expect(line.closest('[role="group"]')).toBeNull();
    expect(line.className).toContain('text-ui-on-surface-variant');
    // The one option left is the footer's fleet search.
    expect(screen.queryAllByRole('option').map((o) => o.getAttribute('data-home-search-kind'))).toEqual(['fleet-search']);
    expect(groupNamed(ACC_HOME_SEARCH_GROUP_DESTINATIONS)).toBeNull();
    await waitFor(() => {
      const said = [...document.querySelectorAll('[data-sdk-announcer]')].map((el) => el.textContent ?? '').join(' ');
      expect(said).toContain('No results');
    });
    const footer = footerRow('fleet-search')!;
    expect(footer.textContent).toContain(accAskSearchFleet('zzqqxx'));
    // Nothing found: no "0 agents" beside it, the line above says so.
    expect(footer.textContent).not.toMatch(/0 agents/);

    fireEvent.keyDown(input(), { key: 'Enter' });
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/?view=agents&ask=%22zzqqxx%22'));
    // UI 6: the field keeps the text that filters Home's agents.
    await waitFor(() => expect(input().value).toBe('zzqqxx'));

    // Clearing the field drops the filter.
    fireEvent.focus(input());
    fireEvent.click(await waitFor(() => screen.getByRole('button', { name: ACC_HOME_SEARCH_CLEAR })));
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/?view=agents'));
    expect(input().value).toBe('');
  });

  it('shows the fleet search of a free-text `?ask=` address in the field, ignores structured `?ask=env:prod`, and resets to empty when returning to Home (UI 6)', async () => {
    setAccMode('builder');
    renderSearch({ entry: '/?ask=%22billing%22' });
    await waitFor(() => expect(input().value).toBe('billing'));

    // Leaving Home (unmount) and returning to bare `/` resets the search field to empty.
    cleanup();
    renderSearch({ entry: '/' });
    expect(input().value).toBe('');
    expect(panel()).toBeNull();

    // Structured filter chips like `?ask=env:prod` never populate `"In production"` into the search input.
    cleanup();
    renderSearch({ entry: '/?ask=env%3Aprod' });
    expect(input().value).toBe('');

    // Clicking a recent agent search navigates away; returning to Home keeps the field reset to empty.
    rememberAskPlace({
      title: 'order_workflow',
      path: '/agents/order_workflow',
      route: ROUTES.DEV_TOOLS_ADK_HOME,
      query: { app: 'order_workflow', repo: '' },
      icon: 'robot_2',
      agent: 'order_workflow',
    });
    fireEvent.focus(input());
    const recent = await waitFor(() => groupNamed(ACC_HOME_SEARCH_GROUP_RECENT_SEARCHES)!);
    fireEvent.click(within(recent).getAllByRole('option')[0]);
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/agents/order_workflow'));

    cleanup();
    renderSearch({ entry: '/' });
    expect(input().value).toBe('');
    expect(panel()).toBeNull();
  });

  it('lets focus win over hover on the field\'s edge while collapsed (UI 19)', () => {
    setAccMode('builder');
    renderSearch();
    const cls = shell().className;
    expect(cls).toContain('focus-within:after:border-ui-on-surface');
    expect(cls).toContain('[&:hover:not(:focus-within)]:after:border-ui-on-surface-variant');
    expect(cls.split(/\s+/)).not.toContain('hover:after:border-ui-on-surface-variant');
  });

  it('puts the footer on the arrow path: ArrowDown past the last row and ArrowUp from the first reach it, and Enter runs it (verify N1)', async () => {
    setAccMode('builder');
    renderSearch();
    fireEvent.focus(input());
    // The agents have loaded (a suggested agent shows) before the query, so the count read out sees the rows.
    await waitFor(() => expect(panel()?.querySelector('[data-home-search-kind="agent"]')).toBeTruthy());
    // No match: the footer is the only option and takes the highlight, so Enter runs the fleet search.
    fireEvent.change(input(), { target: { value: 'zzqqxx' } });
    await waitFor(() => expect(highlighted()).toBe(footerRow('fleet-search')));
    // A query with rows starts on its first row again, never on the footer.
    fireEvent.change(input(), { target: { value: 'order' } });
    await waitFor(() => expect(groupNamed(ACC_HOME_SEARCH_GROUP_AGENTS)).not.toBeNull());
    const rows = screen.getAllByRole('option').filter((o) => !o.closest('[data-home-search-footer]'));
    expect(rows.length).toBeGreaterThan(1);
    const footer = footerRow('fleet-search')!;
    // A query highlights the first row; ArrowUp from it wraps to the footer, ArrowDown from the footer back to the row.
    await waitFor(() => expect(highlighted()).toBe(rows[0]));
    fireEvent.keyDown(input(), { key: 'ArrowUp' });
    await waitFor(() => expect(highlighted()).toBe(footer));
    fireEvent.keyDown(input(), { key: 'ArrowDown' });
    await waitFor(() => expect(highlighted()).toBe(rows[0]));
    // ArrowDown walks every row, then lands on the footer.
    for (let i = 1; i < rows.length; i++) fireEvent.keyDown(input(), { key: 'ArrowDown' });
    await waitFor(() => expect(highlighted()).toBe(rows.at(-1)));
    fireEvent.keyDown(input(), { key: 'ArrowDown' });
    await waitFor(() => expect(highlighted()).toBe(footer));
    expect(footer.className).toContain('!bg-ui-state-hover');

    // The count read out names the rows, not the footer.
    const said = [...document.querySelectorAll('[data-sdk-announcer]')].map((el) => el.textContent ?? '').join(' ');
    expect(said).toContain(`${rows.length} results`);

    fireEvent.keyDown(input(), { key: 'Enter' });
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/?view=agents&ask=%22order%22'));
    expect(panel()).toBeNull();
  });

  it('moves the highlight from a row to the fleet-search footer when the pointer moves onto it', async () => {
    setAccMode('builder');
    renderSearch();

    fireEvent.focus(input());
    fireEvent.change(input(), { target: { value: 'order' } });
    const agentOptions = await waitFor(() => {
      const options = screen.getAllByRole('option').filter((o) => o.getAttribute('data-home-search-kind') === 'agent');
      expect(options.length).toBeGreaterThan(0);
      return options;
    });
    const lastAgentOption = agentOptions[agentOptions.length - 1];
    fireEvent.pointerMove(lastAgentOption);
    await waitFor(() => expect(lastAgentOption.className).toContain('!bg-ui-state-hover'));

    const fleetFooter = footerRow('fleet-search')!;
    fireEvent.pointerMove(fleetFooter);
    await waitFor(() => expect(lastAgentOption.className).not.toContain('!bg-ui-state-hover'));
    expect(fleetFooter.className).toContain('!bg-ui-state-hover');
    // Leaving the list clears the highlight.
    fireEvent.pointerLeave(screen.getByRole('listbox'));
    await waitFor(() => expect(fleetFooter.className).not.toContain('!bg-ui-state-hover'));
  });
});

describe('fitListToRows: the list ends on a row boundary (C1)', () => {
  const box = (el: HTMLElement, props: Record<string, number>) => {
    for (const [name, value] of Object.entries(props)) Object.defineProperty(el, name, { configurable: true, value });
  };

  it('stops the list under the last whole row, plus its padding, when the rows overflow', () => {
    const list = document.createElement('div');
    for (let i = 0; i < 6; i++) {
      const option = document.createElement('div');
      option.setAttribute('role', 'option');
      box(option, { offsetTop: 8 + i * 38, offsetHeight: 36 });
      list.appendChild(option);
    }
    // 6 rows of 38px from 8px: 236px of rows; the room is 150px, so 3 whole rows (bottom 120) fit above the padding.
    box(list, { scrollHeight: 244, clientHeight: 150 });
    fitListToRows(list);
    expect(list.style.maxHeight).toBe('128px');
  });

  it('leaves a list that fits as it is', () => {
    const list = document.createElement('div');
    list.style.maxHeight = '90px';
    box(list, { scrollHeight: 120, clientHeight: 120 });
    fitListToRows(list);
    expect(list.style.maxHeight).toBe('');
  });
});
