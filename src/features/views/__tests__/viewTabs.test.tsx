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

// Home's view tabs: plain labels
// with the open tab underlined in ink, each tab's overflow menu right after its label (outside the tablist; the open
// tab's at rest, the others on the tab's hover and keyboard focus; opening under the tab, start-aligned), Edit first on
// every tab, then Environment, and a custom tab's Rename, Duplicate and Delete after it.
import React from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation, useSearchParams } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { MotionGlobalConfig } from 'framer-motion';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { createFakeFleetHubClient } from '../../../hub/testing/createFakeHubClient.ts';
import { PlatformQueryProvider } from '../../../platform/query/index.ts';
import { resetAccModeForTests } from '../../../platform/shared/mode.ts';
import { resetInputTracking } from '../../../sdk/core/kernel/inputSource.ts';
import { press } from '../../../sdk/testing/input.ts';
import {
  clearViewLayout,
  getViewHidden,
  getViewOrder,
  resetCustomViews,
  resetViewLayoutStoresForTests,
  resetViewEnvForTests,
  getViewEnv,
  saveCustomView,
  setViewHiddenAll,
  setViewOrder,
  useViews,
} from '../../../platform/views/index.ts';
import {
  ACC_VIEW_RENAME_FIELD,
  ACC_VIEW_DELETE_TITLE,
  ACC_VIEW_TAB_DELETE,
  ACC_VIEW_TAB_DUPLICATE,
  ACC_VIEW_TAB_EDIT,
  ACC_VIEW_TAB_ENV,
  ACC_VIEW_TAB_ENV_ALL,
  ACC_VIEW_TABS_LABEL,
  BUTTON_SAVE,
  accViewSectionsTitle,
  accViewTabMore,
} from '../../../copy.ts';
import { ViewTabs } from '../ViewTabs.tsx';
import { useViewTabs, viewTabOf } from '../useViewTabs.ts';

vi.setConfig({ testTimeout: 20_000 });

const run = (step: () => Promise<void>) => act(step);

/** Home's tab row as `UnifiedHome` draws it: the tabs from `useViewTabs`, the open one from the address. */
const Home: React.FC = () => {
  const [params] = useSearchParams();
  const tabs = useViewTabs();
  const current = viewTabOf(tabs, params.get('view'));
  const loc = useLocation();
  // Read the store so a rename or delete re-renders the harness too.
  useViews();
  return (
    <>
      <ViewTabs tabs={tabs} current={current} />
      <output data-testid="where">{`${loc.pathname}${loc.search}`}</output>
    </>
  );
};

const draw = (at = '/') => {
  const client = createFakeFleetHubClient({ scenario: 'small', now: Date.UTC(2026, 10, 8) });
  render(
    <ThemeProvider>
      <PlatformQueryProvider client={client} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[at]}>
          <Home />
        </MemoryRouter>
      </PlatformQueryProvider>
    </ThemeProvider>,
  );
};

const OPS = {
  id: 'ops',
  name: 'Ops',
  description: '',
  category: 'custom' as const,
  scope: { agents: [], env: 'all', range: '7d' as const },
  sections: [
    { id: 'sec-agents', type: 'agents_table' as const },
    { id: 'sec-issues', type: 'issues' as const },
    { id: 'sec-cost', type: 'cost' as const },
  ],
};

const where = () => screen.getByTestId('where').textContent;
const tab = (name: string) => screen.getByRole('tab', { name });
const more = (name: string) => screen.getByRole('button', { name: accViewTabMore(name) });
const slot = (name: string) => more(name).closest<HTMLElement>('[data-sdk-part="sub-tabs-trailing"]')!;
const classes = (el: Element) => el.className.split(/\s+/).filter(Boolean);
const MARK = 'after:bg-ui-on-surface';
const openMenu = async (name: string, tabName = name) => {
  act(() => {
    fireEvent.pointerEnter(tab(tabName));
    fireEvent.click(more(name), { detail: 1 });
  });
  return waitFor(() => screen.getByRole('menu'));
};
/** The menu's rows in order, by their label (the row's text after its leading glyph's ligature). */
const menuLabels = (menu: HTMLElement) =>
  within(menu)
    .getAllByRole('menuitem')
    .map(
      (m) =>
        [ACC_VIEW_TAB_EDIT, ACC_VIEW_TAB_DUPLICATE, ACC_VIEW_TAB_DELETE].find(
          (l) => m.textContent?.endsWith(l),
        ) ?? m.textContent,
    );
/**
 * The tab's own actions, without the Environment row: it joins once the fleet's environments are read (the sample hub
 * reads at once, with three), and its place has its own test (`a view’s environment`).
 */
const tabActions = (menu: HTMLElement) => menuLabels(menu).filter((l) => !l?.includes(ACC_VIEW_TAB_ENV));

beforeAll(() => {
  MotionGlobalConfig.skipAnimations = true;
});

beforeEach(() => {
  resetAccModeForTests();
  resetCustomViews();
  window.localStorage.clear();
  resetViewLayoutStoresForTests();
  resetViewEnvForTests();
  resetInputTracking();
});

afterEach(() => {
  cleanup();
  for (const id of ['agents', 'fleet', 'ops', 'ops-copy']) clearViewLayout(id);
  resetCustomViews();
  window.localStorage.clear();
  resetViewEnvForTests();
});

describe('the view tabs look (R2.2a; underline tabs connected to view content inside wave band)', () => {
  it('draws plain labels with no fill, Fleet overview underlined; All agents takes the underline and no label changes its type', async () => {
    draw();
    const list = screen.getByRole('tablist', { name: ACC_VIEW_TABS_LABEL });
    const all = within(list).getAllByRole('tab');
    expect(all.map((t) => t.textContent)).toEqual(['Fleet overview', 'All agents']);
    for (const t of all) {
      expect(t.getAttribute('data-look')).toBe('underline');
      expect(classes(t).some((c) => /^bg-/.test(c)), t.id).toBe(false);
    }
    expect(classes(tab('Fleet overview'))).toContain(MARK);
    expect(classes(tab('All agents'))).not.toContain(MARK);
    const typeOf = (el: Element) => classes(el).filter((c) => !/^text-ui-|^after:/.test(c));
    const managerType = typeOf(tab('Fleet overview'));
    fireEvent.click(tab('All agents'));
    await waitFor(() => expect(where()).toBe('/?view=agents'));
    expect(tab('All agents').getAttribute('aria-selected')).toBe('true');
    expect(classes(tab('All agents'))).toContain(MARK);
    expect(classes(tab('Fleet overview'))).not.toContain(MARK);
    // Ink and the mark are the only change, so the labels keep their widths.
    expect(typeOf(tab('Fleet overview'))).toEqual(managerType);
    expect(typeOf(tab('All agents'))).toEqual(managerType);
  });

  it('is one group with no offset of its own, so Home centers its box on the search field’s axis (Phil, 2026-12-05)', () => {
    draw();
    const strip = document.querySelector('[data-view-tabs]')!;
    // No margin or padding on the group: its box (first tab to the +) is what Home's tab row centers.
    expect(classes(strip).filter((c) => /^-?(m|p)[sexylrtb]?-/.test(c))).toEqual([]);
    expect(strip.querySelector('[data-sdk-part="sub-tabs-end"]')).not.toBeNull();
    expect(classes(tab('Fleet overview'))).toContain('px-3');
  });
});

describe('the overflow menu (R2.2b, R2.2c; Phil, 2026-12-05, word 1)', () => {
  it('puts each tab’s More right after its label, outside the tablist: the open tab’s at rest, the others on hover', () => {
    draw();
    const list = screen.getByRole('tablist', { name: ACC_VIEW_TABS_LABEL });
    expect(list.querySelector('button:not([role="tab"])')).toBeNull();
    for (const name of ['Fleet overview', 'All agents']) {
      expect(list.contains(more(name)), name).toBe(false);
      // After the text: over the tab's end padding, never out in the column gap.
      expect(classes(slot(name))).toEqual(expect.arrayContaining(['justify-self-end', '-me-1.5']));
      // The inline look: no circle of its own, muted ink at rest, a 36px reach from its start.
      expect(classes(more(name))).toEqual(expect.arrayContaining(['w-5', 'h-9', 'text-ui-on-surface-variant', 'hover:text-ui-on-surface', 'after:w-9']));
      expect(classes(more(name)).some((c) => /(^|:)bg-/.test(c)), name).toBe(false);
    }
    // Fleet overview is open: its More shows at rest and is live; All agents' rests hidden and inert.
    expect(slot('Fleet overview').hasAttribute('data-shown'), 'Fleet overview at rest').toBe(true);
    expect(slot('Fleet overview').hasAttribute('inert')).toBe(false);
    expect(slot('All agents').hasAttribute('data-shown'), 'All agents at rest').toBe(false);
    expect(classes(slot('All agents'))).toContain('opacity-0');
    // The hover pill of a tab reaches 12px past its More, so label and More read as one unit.
    expect(classes(tab('All agents'))).toContain('before:-end-2.5');
    fireEvent.pointerEnter(tab('All agents'));
    expect(slot('All agents').hasAttribute('data-shown')).toBe(true);
    expect(tab('All agents').hasAttribute('data-hot')).toBe(true);
    // Hovering another tab moves nothing and leaves the open tab's More where it is.
    expect(slot('Fleet overview').hasAttribute('data-shown')).toBe(true);
    expect(tab('Fleet overview').hasAttribute('data-hot')).toBe(false);
    // The open tab follows the address.
    fireEvent.click(tab('All agents'));
    expect(slot('All agents').hasAttribute('data-at-rest')).toBe(true);
    expect(slot('Fleet overview').hasAttribute('data-at-rest')).toBe(false);
  });

  it('opens the menu under its button, start-aligned, with Edit alone on a default tab', async () => {
    draw();
    const menu = await openMenu('All agents');
    expect(menu.getAttribute('aria-labelledby')).toBe(more('All agents').id);
    // Start-aligned: the menu grows from its top-left corner, under the button's start, into the page column.
    expect(classes(menu)).toContain('origin-top-left');
    expect(tabActions(menu)).toEqual([ACC_VIEW_TAB_EDIT]);
  });

  it('gives a custom tab Edit first, then Duplicate and Delete', async () => {
    saveCustomView(OPS);
    draw('/?view=ops');
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Fleet overview', 'All agents', 'Ops']);
    const menu = await openMenu('Ops');
    expect(tabActions(menu)).toEqual([
      ACC_VIEW_TAB_EDIT,
      ACC_VIEW_TAB_DUPLICATE,
      ACC_VIEW_TAB_DELETE,
    ]);
  });

  it('opens Edit as the view’s section dialog, in place', async () => {
    draw();
    const menu = await openMenu('Fleet overview');
    fireEvent.click(within(menu).getByRole('menuitem', { name: ACC_VIEW_TAB_EDIT }));
    expect(await screen.findByRole('dialog', { name: accViewSectionsTitle('Fleet overview') })).toBeTruthy();
    expect(where()).toBe('/');
  });
});

describe('the keyboard path', () => {
  it('Tab-focusing All agents lights it with its More; Tab reaches it, Enter opens the menu on Edit, Edit opens the dialog', async () => {
    draw('/?view=agents');
    act(() => tab('All agents').focus());
    // A pointer or script focus lights nothing; a key does. The open tab's More shows at rest either way.
    expect(tab('All agents').hasAttribute('data-hot')).toBe(false);
    expect(slot('All agents').hasAttribute('data-shown')).toBe(true);
    await press(document, 'ArrowLeft', run);
    expect(slot('Fleet overview').hasAttribute('data-shown'), 'Fleet overview opened').toBe(true);
    await press(document, 'ArrowRight', run);
    expect(document.activeElement).toBe(tab('All agents'));
    expect(tab('All agents').hasAttribute('data-hot')).toBe(true);
    expect(slot('All agents').hasAttribute('data-shown')).toBe(true);
    expect(slot('Fleet overview').hasAttribute('data-shown')).toBe(false);
    await press(document, 'Tab', run);
    expect(document.activeElement).toBe(more('All agents'));
    await press(document, 'Enter', run);
    await waitFor(() => screen.getByRole('menu'));
    await waitFor(() => expect(document.activeElement?.getAttribute('data-acc-menu-item')).toBe('edit'));
    // Focus in the menu keeps its More shown.
    expect(slot('All agents').hasAttribute('data-shown')).toBe(true);
    await press(document, 'Enter', run);
    const dialog = await screen.findByRole('dialog', { name: accViewSectionsTitle('All agents') });
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
    // Escape closes the dialog alone and hands focus back to the More, still shown.
    await press(document, 'Escape', run);
    await waitFor(() => expect(screen.queryByRole('dialog', { name: accViewSectionsTitle('All agents') })).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(more('All agents')));
    expect(slot('All agents').hasAttribute('data-shown')).toBe(true);
    expect(where()).toBe('/?view=agents');
  });
});

describe('a custom tab’s inline rename in Edit, Duplicate and Delete', () => {
  it('renames the view inside Edit; the tab takes the new name', async () => {
    saveCustomView(OPS);
    draw('/?view=ops');
    const menu = await openMenu('Ops');
    fireEvent.click(within(menu).getByRole('menuitem', { name: ACC_VIEW_TAB_EDIT }));
    const dialog = await screen.findByRole('dialog');
    const field = within(dialog).getByLabelText(ACC_VIEW_RENAME_FIELD) as HTMLInputElement;
    expect(field.value).toBe('Ops');
    const save = within(dialog).getByRole('button', { name: BUTTON_SAVE }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.change(field, { target: { value: 'Ops costs' } });
    expect(save.disabled).toBe(false);
    fireEvent.click(save);
    await waitFor(() => expect(screen.getByRole('tab', { name: 'Ops costs' })).toBeTruthy());
    expect(where()).toBe('/?view=ops');
  });

  it('duplicates the view with its layout and opens the copy as its own tab', async () => {
    saveCustomView(OPS);
    setViewOrder('ops', ['sec-cost', 'sec-agents', 'sec-issues'], ['sec-agents', 'sec-issues', 'sec-cost']);
    setViewHiddenAll('ops', ['sec-issues']);
    draw('/?view=ops');
    const menu = await openMenu('Ops');
    fireEvent.click(within(menu).getByRole('menuitem', { name: ACC_VIEW_TAB_DUPLICATE }));
    await waitFor(() => expect(where()).toBe('/?view=ops-copy'));
    expect(screen.getByRole('tab', { name: 'Ops copy' }).getAttribute('aria-selected')).toBe('true');
    expect(getViewOrder('ops-copy', ['sec-agents', 'sec-issues', 'sec-cost'])).toEqual(['sec-cost', 'sec-agents', 'sec-issues']);
    expect([...getViewHidden('ops-copy')]).toEqual(['sec-issues']);
  });

  it('deletes the view after the confirm; the open tab goes back to Builder and the layout is cleared', async () => {
    saveCustomView(OPS);
    setViewHiddenAll('ops', ['sec-issues']);
    draw('/?view=ops');
    const menu = await openMenu('Ops');
    fireEvent.click(within(menu).getByRole('menuitem', { name: ACC_VIEW_TAB_DELETE }));
    const confirm = await screen.findByRole('alertdialog', { name: ACC_VIEW_DELETE_TITLE });
    fireEvent.click(within(confirm).getByRole('button', { name: ACC_VIEW_TAB_DELETE }));
    await waitFor(() => expect(screen.queryByRole('tab', { name: 'Ops' })).toBeNull());
    expect(where()).toBe('/');
    expect(window.localStorage.getItem('acc.views.layout.ops.hidden')).toBeNull();
  });
});

/** The Environment row in an open tab menu, once the fleet's environments are read. */
const envRow = (menu: HTMLElement) => waitFor(() => within(menu).getByRole('menuitem', { name: new RegExp(`^${ACC_VIEW_TAB_ENV}`) }));
/** Opens a tab's Environment submenu and picks `label`. */
const pickEnv = async (name: string, label: string, tabName = name) => {
  const menu = await openMenu(name, tabName);
  const row = await envRow(menu);
  act(() => {
    fireEvent.click(row);
  });
  const choice = await waitFor(() => screen.getByRole('menuitemradio', { name: label }));
  act(() => {
    fireEvent.click(choice);
  });
  await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
};

describe('a view’s environment (Phil, 2026-12-05, word 2; `[view tabs underline]` rule 5)', () => {
  it('puts Environment after Edit on a default tab and before Duplicate on a custom tab, its pick muted at the row’s end', async () => {
    saveCustomView(OPS);
    draw('/?view=ops');
    let menu = await openMenu('Fleet overview');
    const row = await envRow(menu);
    expect(row.textContent).toContain('All');
    expect(row.getAttribute('aria-haspopup')).toBe('menu');
    const rows = within(menu).getAllByRole('menuitem').map((m) => m.getAttribute('id') ?? m.getAttribute('data-acc-menu-item'));
    expect(rows).toEqual(['edit', 'environment']);
    act(() => {
      fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    });
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    menu = await openMenu('Ops');
    await envRow(menu);
    const opsRows = within(menu).getAllByRole('menuitem').map((m) => m.getAttribute('id') ?? m.getAttribute('data-acc-menu-item'));
    expect(opsRows).toEqual(['edit', 'environment', 'duplicate', 'delete']);
  });

  it('lists All environments first, then each environment the fleet reports, the pick checked', async () => {
    draw('/?view=fleet');
    const menu = await openMenu('Fleet overview');
    const row = await envRow(menu);
    act(() => {
      fireEvent.click(row);
    });
    const choices = await waitFor(() => screen.getAllByRole('menuitemradio'));
    expect(choices[0].textContent).toContain(ACC_VIEW_TAB_ENV_ALL);
    expect(choices[0].getAttribute('aria-checked')).toBe('true');
    expect(choices.length).toBeGreaterThan(2);
    expect(choices.map((c) => c.textContent)).toContain('Production');
  });

  it('applies a pick on the open tab at once: the address, the store and the tab say so', async () => {
    draw('/');
    await pickEnv('Fleet overview', 'Production');
    await waitFor(() => expect(where()).toBe('/?env=prod'));
    expect(getViewEnv({ id: 'fleet', scope: { agents: [], env: 'all', range: '7d' } })).toBe('prod');
    // The name follows the label, muted, read as "Fleet overview, Production"; the More stays after it.
    expect(tab('Fleet overview, Production').getAttribute('aria-selected')).toBe('true');
    const detail = tab('Fleet overview, Production').querySelector('[data-sdk-part="sub-tabs-detail"]')!;
    expect(classes(detail)).toContain('text-ui-on-surface-variant');
    expect(classes(tab('All agents'))).not.toContain('font-medium');
    // All agents keeps its own: All.
    expect(screen.getByRole('tab', { name: 'All agents' })).toBeTruthy();
  });

  it('sets a closed tab’s environment without opening it, and a tab change writes the next view’s own', async () => {
    draw('/');
    await pickEnv('All agents', 'Staging');
    expect(where()).toBe('/');
    expect(tab('All agents, Staging').getAttribute('aria-selected')).toBe('false');
    fireEvent.click(tab('All agents, Staging'));
    await waitFor(() => expect(where()).toBe('/?view=agents&env=staging'));
    fireEvent.click(tab('Fleet overview'));
    await waitFor(() => expect(where()).toBe('/'));
  });

  it('All environments clears it; Duplicate copies it and Delete forgets it', async () => {
    saveCustomView(OPS);
    draw('/?view=ops');
    await pickEnv('Ops', 'Production');
    await waitFor(() => expect(where()).toBe('/?view=ops&env=prod'));
    let menu = await openMenu('Ops', 'Ops, Production');
    fireEvent.click(within(menu).getByRole('menuitem', { name: ACC_VIEW_TAB_DUPLICATE }));
    await waitFor(() => expect(where()).toBe('/?view=ops-copy&env=prod'));
    expect(screen.getByRole('tab', { name: 'Ops copy, Production' })).toBeTruthy();
    await pickEnv('Ops copy', ACC_VIEW_TAB_ENV_ALL, 'Ops copy, Production');
    await waitFor(() => expect(where()).toBe('/?view=ops-copy'));
    expect(screen.getByRole('tab', { name: 'Ops copy' })).toBeTruthy();
    menu = await openMenu('Ops', 'Ops, Production');
    fireEvent.click(within(menu).getByRole('menuitem', { name: ACC_VIEW_TAB_DELETE }));
    const confirm = await screen.findByRole('alertdialog', { name: ACC_VIEW_DELETE_TITLE });
    fireEvent.click(within(confirm).getByRole('button', { name: ACC_VIEW_TAB_DELETE }));
    await waitFor(() => expect(screen.queryByRole('tab', { name: /^Ops,/ })).toBeNull());
    expect(window.localStorage.getItem('acc.views.env.v1')).toBeNull();
  });
});
