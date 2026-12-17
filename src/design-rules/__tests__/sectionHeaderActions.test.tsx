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

// `[section header actions]` (`rules/section-header-actions.md`): a section header's icon-only actions rest
// hidden and show on section hover and keyboard focus, on every section, the Builder tab's Agents included. Since
// 2026-12-04 every view's sections fold and move (`[home fold and reorder]`), so the chevron and the grip join the
// hidden run. Builder's own Agents stands on the wave band with no grip (designer call 2026-12-05, item 5). Since
// 2026-12-05 every section's run holds Delete, after the section's own actions and before Move (rule 7, item 9), and
// Delete is the inline delete confirmation (`[inline delete]`, word 7): a press arms it, the run stays shown while armed.
// Since 2026-12-06 (words 6 and 7, `[section rename]`) every section's run holds one Edit, "Edit <section>", right before
// Delete, and no Rename: the name is edited in the section's Edit dialog.
// Manager's groups are held by `adk/fleet/__tests__/homeGroups.test.tsx`.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { ThemeProvider } from '../../contexts/ThemeContext.tsx';
import { ROUTES } from '../../routes.ts';
import { clearAgentsListCache } from '../../hub/agentsList.ts';
import { createFakeFleetHubClient } from '../../hub/testing/createFakeHubClient.ts';
import { PlatformQueryProvider } from '../../platform/query/index.ts';
import { resetHomeGroupStores } from '../../platform/fleet/homeGroupStores.ts';
import { resetAttentionDone } from '../../platform/fleet/attentionDone.ts';
import { UnifiedHome } from '../../features/home/UnifiedHome.tsx';
import { clearViewLayout } from '../../platform/views/viewLayoutStore.ts';
import { setAccMode } from '../../platform/shared/mode.ts';
import { HeaderControl } from '../../platform/shared/HeaderControl.tsx';
import { ExpandableSearch } from '../../platform/shared/HeaderSearch.tsx';
import { HomeGroup } from '../../features/fleet/HomeGroups.tsx';
import { ACC_NAV_SEARCH, accEditSection, accInlineDeleteConfirmLabel, accSectionDeleteLabel } from '../../copy.ts';

vi.setConfig({ testTimeout: 20_000 });

const HOME = `${ROUTES.DEV_TOOLS_ADK_HOME}`;
const REVEAL = ['opacity-0', 'group-hover/sdk-fold:opacity-100', 'group-has-[:focus-visible]/sdk-fold:opacity-100'];
/** The one state that keeps the run shown at rest: a search holding a query stays open. */
const QUERY_HOLDS = 'has-[[data-adk-header-search-field=open]]:opacity-100';

function renderHome(at = `${HOME}?view=agents`) {
  const client = createFakeFleetHubClient({ scenario: 'small', now: Date.UTC(2026, 10, 8) });
  render(
    <ThemeProvider>
      <PlatformQueryProvider client={client} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[at]}>
          <Routes>
            <Route path={HOME} element={<UnifiedHome />} />
          </Routes>
        </MemoryRouter>
      </PlatformQueryProvider>
    </ThemeProvider>,
  );
}

const endOf = (group: string) => document.querySelector<HTMLElement>(`#acc-home-group-${group} [data-home-group-end]`);

describe('section header actions rest hidden (`[section header actions]`)', () => {
  beforeEach(() => {
    clearAgentsListCache();
    resetAttentionDone();
    resetHomeGroupStores();
    window.localStorage.clear();
    setAccMode('builder');
  });
  afterEach(() => {
    cleanup();
    resetHomeGroupStores();
    clearViewLayout('agents');
  });

  it('hides every All agents tab section header run at rest, Agents included, and shows it on hover and focus', async () => {
    renderHome();
    await waitFor(() => expect(document.getElementById('acc-home-all-table')).toBeTruthy(), { timeout: 15_000 });
    const groups = Array.from(document.querySelectorAll<HTMLElement>('section[data-home-group]')).map((s) => s.dataset.homeGroup);
    expect(groups).toEqual(['agents']);
    for (const group of groups) {
      const end = endOf(group!)!;
      expect(end, group).toBeTruthy();
      for (const cls of REVEAL) expect(end.classList.contains(cls), `${group}: ${cls}`).toBe(true);
      expect(end.classList.contains('opacity-100'), `${group} pins its actions visible at rest`).toBe(false);
    }
    // The population the feedback named: Agents' run holds its icon-only actions (Register, Edit Agents), and
    // since 2026-12-04 its grip and fold chevron too: every section folds and moves (`[home fold and reorder]`), and
    // they rest hidden with the rest of the run. When Agents is the view's only shown section (cannot be deleted),
    // Delete is omitted (page feedback, 2026-12-07).
    const agentActions = Array.from(endOf('agents')!.querySelectorAll('button[aria-label]'));
    expect(agentActions.length).toBeGreaterThanOrEqual(4);
    for (const group of groups) {
      const end = endOf(group!)!;
      expect(end.querySelector('[data-home-group-toggle]'), `${group}: fold`).toBeTruthy();
      // Every section of the view (including Agents) stands in the one reorderable stack inside Home's wave band.
      const grip = end.querySelector('[data-home-group-grip]');
      expect(grip, `${group}: grip`).toBeTruthy();
      // Sole shown section cannot be deleted: omit the Delete action (page feedback, 2026-12-07).
      expect(end.querySelector('[data-home-group-delete]'), `${group}: no delete when sole section`).toBeNull();
      const title = document.getElementById(`acc-home-group-${group}-title`)?.textContent?.trim() ?? '';
      expect(title, `${group}: title`).toBeTruthy();
      // One Edit per section, the pencil, named by the section, right before Move when Delete is omitted; no Rename.
      const buttons = [...end.querySelectorAll('button')];
      const edits = buttons.filter((b) => b.getAttribute('aria-label') === accEditSection(title));
      expect(edits, `${group}: one Edit`).toHaveLength(1);
      expect(edits[0]!.textContent, `${group}: the pencil`).toContain('edit');
      const next = grip ?? end.querySelector('[data-home-group-toggle]')!;
      expect(buttons[buttons.indexOf(edits[0]!) + 1], `${group}: Edit right before Move`).toBe(next);
      expect(buttons.filter((b) => (b.getAttribute('aria-label') ?? '').startsWith('Rename ')), `${group}: no Rename`).toEqual([]);
      expect(end.querySelector('[data-home-group-rename]'), `${group}: no Rename`).toBeNull();
    }
  });

  it('draws Delete only inside the section frame (`HomeGroup`), through the canvas’s delete hook, and omits it when undeletable', () => {
    const src = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
    const frame = fs.readFileSync(path.join(src, 'features/fleet/HomeGroups.tsx'), 'utf8');
    expect(frame).toMatch(/useSectionDelete\(\)/);
    // `[inline delete]`: the section's Delete is the inline delete confirmation, never a one-press icon button.
    expect(frame).toMatch(/<InlineDeleteButton\b/);
    expect(frame).not.toMatch(/icon="delete"/);
    expect(frame).toMatch(/subject=\{label\}/);
    // Omit Delete whenever `del.disabled` is true (never render a disabled section delete button; page feedback, 2026-12-07).
    expect(frame).toMatch(/if\s*\(\s*!del\s*\|\|\s*del\.disabled\s*\)\s*return null/);
    expect(frame).not.toMatch(/aria-disabled:text-ui-state-disabled-label/);
  });

  it('arms Delete on a press, keeps the run shown while armed, and a second press on the trash deletes nothing (`[inline delete]`)', async () => {
    const client = createFakeFleetHubClient({ scenario: 'small', now: Date.UTC(2026, 10, 8) });
    render(
      <ThemeProvider>
        <PlatformQueryProvider client={client} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <MemoryRouter initialEntries={['/?view=fleet']}>
            <Routes>
              <Route path={HOME} element={<UnifiedHome />} />
            </Routes>
          </MemoryRouter>
        </PlatformQueryProvider>
      </ThemeProvider>,
    );
    await waitFor(() => expect(endOf('fleet')?.querySelector('[data-home-group-delete]')).toBeTruthy(), { timeout: 15_000 });
    const end = endOf('fleet')!;
    const del = end.querySelector<HTMLButtonElement>('[data-home-group-delete]')!;
    const title = document.getElementById('acc-home-group-fleet-title')!.textContent!.trim();
    expect(del.getAttribute('aria-expanded')).toBe('false');
    expect(end.classList.contains('opacity-100')).toBe(false);
    fireEvent.click(del);
    // Armed: the trash names "Cancel delete", Confirm then Back out follow it, and the run is pinned shown.
    const control = del.closest('[data-inline-delete]')!;
    expect(control.hasAttribute('data-armed')).toBe(true);
    expect(del.getAttribute('aria-expanded')).toBe('true');
    expect(end.classList.contains('opacity-100')).toBe(true);
    const confirm = control.querySelector('[data-inline-delete-confirm]')!;
    expect(confirm.getAttribute('aria-label')).toBe(accInlineDeleteConfirmLabel(title));
    expect(del.compareDocumentPosition(confirm) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(confirm.compareDocumentPosition(control.querySelector('[data-inline-delete-back-out]')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // A second press on the trash backs out: the section stays, the run rests by the normal rule again.
    fireEvent.click(del);
    expect(control.hasAttribute('data-armed')).toBe(false);
    expect(document.getElementById('acc-home-group-fleet')).toBeTruthy();
    expect(end.classList.contains('opacity-100')).toBe(false);
    expect(del.getAttribute('aria-label')).toBe(accSectionDeleteLabel(title));
  });

  it('keeps every section Delete inside the inline delete owner (`[inline delete]`) and staged Add inside `InlineConfirmAddButton`', () => {
    const src = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
    const self = fileURLToPath(import.meta.url);
    // Every file that reads `useSectionDelete()` or accesses a section's `.del` hands it to `InlineDeleteButton` or `PickOrderDialog`.
    const hosts: string[] = [];
    const stray: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (entry.name !== '__tests__' && entry.name !== 'node_modules') walk(full);
          continue;
        }
        if (!/\.tsx?$/.test(entry.name) || full === self) continue;
        const code = fs.readFileSync(full, 'utf8');
        const rel = path.relative(src, full);
        if (/export function useSectionDelete\b/.test(code)) continue;
        const readsDelete = /useSectionDelete\(\)/.test(code) || (/\buseSectionEdit\(/.test(code) && (/\.del\b/.test(code) || /section=\{section\}/.test(code)));
        if (!readsDelete) continue;
        hosts.push(rel);
        if (!/<InlineDeleteButton\b/.test(code) && !/section=\{section\}/.test(code)) stray.push(rel);
      }
    };
    walk(src);
    expect(hosts.length).toBeGreaterThanOrEqual(3);
    expect(stray).toEqual([]);
    // The pick-and-order dialog draws the owner (at its footer's start), never a one-press `delete`.
    const dialog = fs.readFileSync(path.join(src, 'platform/shared/PickOrderDialog.tsx'), 'utf8');
    expect(dialog).toMatch(/<InlineDeleteButton\b/);
    expect(dialog).not.toMatch(/icon="delete"/);
    // The owner keeps its armed state and backs out on a second press of its trigger.
    const owner = fs.readFileSync(path.join(src, 'ui/shared/InlineDeleteButton.tsx'), 'utf8');
    expect(owner).toMatch(/data-armed=/);
    expect(owner).toMatch(/onClick=\{\(\) => \(armed \? disarm\(\) : arm\(\)\)\}/);
    // Staged new sections use the twin inline confirmation owner (`InlineConfirmAddButton`).
    const addSlot = fs.readFileSync(path.join(src, 'features/views/AddSectionSlot.tsx'), 'utf8');
    expect(addSlot).toMatch(/<InlineConfirmAddButton\b/);
    const addConfirm = fs.readFileSync(path.join(src, 'ui/shared/InlineConfirmAddButton.tsx'), 'utf8');
    expect(addConfirm).toMatch(/data-armed=/);
    expect(addConfirm).toMatch(/onClick=\{\(\) => \(armed \? disarm\(\) : arm\(\)\)\}/);
  });

  it('omits the duplicate inline search icon on Home Agents and keeps any section run shown while a search holds a query', async () => {
    renderHome();
    await waitFor(() => expect(document.getElementById('acc-home-all-table')).toBeTruthy(), { timeout: 15_000 });
    expect(document.getElementById('acc-home-all-search-toggle')).toBeNull();
    expect(endOf('agents')!.classList.contains(QUERY_HOLDS)).toBe(true);
    cleanup();

    // A HomeGroup section whose body mounts an ExpandableSearch still holds its run open while a query is active.
    const SearchBody: React.FC = () => {
      const [q, setQ] = React.useState('');
      return (
        <HeaderControl>
          <ExpandableSearch id="acc-guard-search" value={q} onChange={setQ} placeholder={ACC_NAV_SEARCH} />
        </HeaderControl>
      );
    };
    render(
      <ThemeProvider>
        <HomeGroup
          spec={{ id: 'agents', label: 'Agents', Body: SearchBody }}
          delay={0}
          onToggleFold={() => {}}
        />
      </ThemeProvider>,
    );
    const end = endOf('agents')!;
    expect(end.classList.contains(QUERY_HOLDS)).toBe(true);
    expect(end.querySelector('[data-adk-header-search-field="open"]')).toBeNull();
    fireEvent.click(document.getElementById('acc-guard-search-toggle')!);
    const input = await waitFor(() => {
      const el = document.getElementById('acc-guard-search') as HTMLInputElement | null;
      expect(el).toBeTruthy();
      return el!;
    });
    fireEvent.change(input, { target: { value: 'pay' } });
    fireEvent.blur(input);
    await waitFor(() => expect(end.querySelector('[data-adk-header-search-field="open"]')).toBeTruthy());
  });

  it('retires the opt-out that pinned a section run visible at rest', () => {
    const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
    const self = fileURLToPath(import.meta.url);
    const hits: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (/\.tsx?$/.test(entry.name) && full !== self && /endVisibleWhenOpen/.test(fs.readFileSync(full, 'utf8'))) hits.push(path.relative(root, full));
      }
    };
    walk(root);
    expect(hits).toEqual([]);
  });
});
