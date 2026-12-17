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

// `[section rename]` (`rules/section-rename.md`) on the rendered Home. Page feedback 2026-12-07: editing a section
// switches the section into inline editing directly on the page (no section edit modal); the title becomes
// `SectionNameField` in place, the header run shows icon-only Cancel (`close`) and Save (`InlineConfirmAddGlyph`, tonal)
// through `SectionInlineEditBar` with no Reset to default, Edit YAML, or header `+` button, card sections expose
// card edit/delete/resize and a tail Ghost Card, and Agents keeps its columns dialog. The store's own rules are held by
// `platform/views/__tests__/sectionRename.test.ts`; the dialog's parts by `platform/shared/__tests__/pickOrderDialog.test.tsx`.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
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
import { SECTION_TITLES_STORAGE_KEY, resetCustomViews } from '../../platform/views/viewStore.ts';
import { setAccMode } from '../../platform/shared/mode.ts';
import { ACC_SECTION_NAME_FIELD, accEditSection, accHomeCollapse, accSectionDeleteLabel, accStatusMove } from '../../copy.ts';

vi.setConfig({ testTimeout: 30_000 });

const HOME = `${ROUTES.DEV_TOOLS_ADK_HOME}`;

function renderHome(at = HOME) {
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

const section = (id: string) => document.getElementById(`acc-home-group-${id}`)!;
const titleOf = (id: string) => document.getElementById(`acc-home-group-${id}-title`)!.textContent!.trim();
const runOf = (id: string) => [...section(id).querySelectorAll<HTMLButtonElement>('[data-home-group-end] button')];
const editOf = (id: string) => runOf(id).find((b) => b.getAttribute('aria-label') === accEditSection(titleOf(id)));
const nameField = () => screen.getByRole('textbox', { name: ACC_SECTION_NAME_FIELD }) as HTMLInputElement;
const inlineButton = (id: string, suffix: 'cancel' | 'save') => document.getElementById(`${id}-${suffix}`) as HTMLButtonElement;
const dialogButton = (name: string) => screen.getByRole('dialog').querySelector<HTMLButtonElement>(`[id$="-${name}"]`)!;

/** One Edit in the run, the pencil, right before Delete (or Move when Delete is omitted), named by the section's title; no Rename (rule 1). */
function expectOneEditInRun(id: string, deletable: boolean) {
  const run = runOf(id);
  const title = titleOf(id);
  const edits = run.filter((b) => b.getAttribute('aria-label') === accEditSection(title));
  expect(edits, `${id}: one Edit`).toHaveLength(1);
  expect(edits[0]!.textContent, `${id}: the pencil`).toContain('edit');
  if (deletable) {
    expect(run[run.indexOf(edits[0]!) + 1]?.getAttribute('aria-label'), `${id}: Edit right before Delete`).toBe(accSectionDeleteLabel(title));
  } else {
    expect(run.find((b) => b.getAttribute('aria-label') === accSectionDeleteLabel(title)), `${id}: no Delete when undeletable`).toBeUndefined();
    expect(run[run.indexOf(edits[0]!) + 1]?.getAttribute('aria-label'), `${id}: Edit right before Move`).toBe(accStatusMove(title));
  }
  expect(run.filter((b) => (b.getAttribute('aria-label') ?? '').startsWith('Rename ')), `${id}: no Rename`).toEqual([]);
  expect(section(id).querySelector('[data-home-group-title-field], input'), `${id}: no field on the page at rest`).toBeNull();
}

describe('inline section editing and naming (`[section rename]`)', () => {
  beforeEach(() => {
    clearAgentsListCache();
    resetAttentionDone();
    resetHomeGroupStores();
    window.localStorage.clear();
    resetCustomViews();
    setAccMode('builder');
  });
  afterEach(() => {
    cleanup();
    resetHomeGroupStores();
    resetCustomViews();
    clearViewLayout('agents');
    clearViewLayout('fleet');
  });

  it('gives every All agents and Fleet overview section one Edit in its run, Agents included, and no Rename (rule 1)', async () => {
    renderHome('/?view=agents');
    await waitFor(() => expect(document.getElementById('acc-home-all-table')).toBeTruthy(), { timeout: 15_000 });
    const builder = [...document.querySelectorAll<HTMLElement>('section[data-home-group]')].map((s) => s.dataset.homeGroup!);
    expect(builder).toEqual(['agents']);
    for (const id of builder) expectOneEditInRun(id, false);
    expect(section('agents').querySelector('[data-home-group-edit]')).toBeNull();

    fireEvent.click(await waitFor(() => screen.getByRole('tab', { name: 'Fleet overview' })));
    const manager = ['kpis', 'fleet', 'inventory', 'cost', 'issues', 'governance'];
    await waitFor(
      () => expect([...document.querySelectorAll('section[data-home-group]')].map((s) => s.getAttribute('data-home-group'))).toEqual(manager),
      { timeout: 15_000 },
    );
    for (const id of manager) expectOneEditInRun(id, true);
    expect(section('fleet').querySelector('[data-home-group-edit]')).toBeTruthy();
    for (const id of manager.filter((m) => m !== 'fleet')) expect(section(id).querySelector('[data-home-group-edit]'), id).toBeNull();
  });

  it('renames a card section inline with no modal: the title becomes SectionNameField, Ghost Card & Cancel/Save icon bar appear, Save stores it and the name follows (rules 2 and 4)', async () => {
    renderHome();
    fireEvent.click(await waitFor(() => screen.getByRole('tab', { name: 'Fleet overview' })));
    await waitFor(() => expect(editOf('inventory')).toBeTruthy(), { timeout: 15_000 });
    expect(document.getElementById('acc-manager-home-inventory-add-module')).toBeNull();
    fireEvent.click(editOf('inventory')!);
    const field = await waitFor(() => nameField());
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(section('inventory').hasAttribute('data-home-group-editing')).toBe(true);
    expect(field.value).toBe('Inventory & quality');
    expect(field.closest('h2')).toBeTruthy();
    // Inline edit bar (`Cancel` and `Save` icons only, no YAML/Reset/Done) and tail Ghost Card appear in place.
    expect(inlineButton('inventory', 'cancel')).toBeTruthy();
    expect(inlineButton('inventory', 'save')).toBeTruthy();
    expect(document.getElementById('inventory-yaml')).toBeNull();
    expect(document.getElementById('inventory-reset')).toBeNull();
    expect(document.getElementById('inventory-done')).toBeNull();
    expect(section('inventory').querySelector('[data-section-ghost-card]')).toBeTruthy();
    expect(section('inventory').querySelector('[data-card-resize-edge]')).toBeTruthy();

    fireEvent.change(field, { target: { value: '  Fleet health  ' } });
    fireEvent.click(inlineButton('inventory', 'save'));
    await waitFor(() => expect(section('inventory').hasAttribute('data-home-group-editing')).toBe(false));
    await waitFor(() => expect(titleOf('inventory')).toBe('Fleet health'));
    const names = runOf('inventory').map((b) => b.getAttribute('aria-label'));
    expect(names).toEqual(expect.arrayContaining([accEditSection('Fleet health'), accSectionDeleteLabel('Fleet health'), accStatusMove('Fleet health'), accHomeCollapse('Fleet health')]));
    expect(JSON.parse(window.localStorage.getItem(SECTION_TITLES_STORAGE_KEY) ?? '{}')).toEqual({ fleet: { inventory: 'Fleet health' } });

    // Re-entering inline edit shows the stored name, and clearing to empty then saving restores the default name.
    fireEvent.click(editOf('inventory')!);
    await waitFor(() => expect(nameField().value).toBe('Fleet health'));
    fireEvent.change(nameField(), { target: { value: '' } });
    expect(nameField().placeholder).toBe('Inventory & quality');
    fireEvent.click(inlineButton('inventory', 'save'));
    await waitFor(() => expect(titleOf('inventory')).toBe('Inventory & quality'));
    expect(window.localStorage.getItem(SECTION_TITLES_STORAGE_KEY)).toBeNull();
  });

  it('reverts unsaved inline edits on Cancel and Escape without writing to storage (rule 2)', async () => {
    renderHome();
    fireEvent.click(await waitFor(() => screen.getByRole('tab', { name: 'Fleet overview' })));
    await waitFor(() => expect(editOf('inventory')).toBeTruthy(), { timeout: 15_000 });
    fireEvent.click(editOf('inventory')!);
    const field = await waitFor(() => nameField());

    fireEvent.change(field, { target: { value: 'Numbers' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(window.localStorage.getItem(SECTION_TITLES_STORAGE_KEY)).toBeNull();
    // Escape cancels inline editing and reverts the unsaved name.
    fireEvent.keyDown(field, { key: 'Escape' });
    await waitFor(() => expect(section('inventory').hasAttribute('data-home-group-editing')).toBe(false));
    expect(titleOf('inventory')).toBe('Inventory & quality');
    expect(window.localStorage.getItem(SECTION_TITLES_STORAGE_KEY)).toBeNull();

    // Cancel icon also discards typed changes without saving.
    fireEvent.click(editOf('inventory')!);
    fireEvent.change(await waitFor(() => nameField()), { target: { value: 'Temporary' } });
    fireEvent.click(inlineButton('inventory', 'cancel'));
    await waitFor(() => expect(section('inventory').hasAttribute('data-home-group-editing')).toBe(false));
    expect(titleOf('inventory')).toBe('Inventory & quality');
    expect(window.localStorage.getItem(SECTION_TITLES_STORAGE_KEY)).toBeNull();
  });

  it('gives a non-card section inline header editing with no modal, and Agents keeps its columns dialog (rules 2 and 3)', async () => {
    renderHome('/?view=agents');
    await waitFor(() => expect(editOf('agents')).toBeTruthy(), { timeout: 15_000 });
    await waitFor(() => expect(editOf('agents')?.id).toBe('acc-home-all-edit'), { timeout: 15_000 });
    fireEvent.click(editOf('agents')!);
    await waitFor(() => expect(nameField().value).toBe('Agents'));
    expect(screen.getByRole('dialog').querySelector('[data-pick-option]')).toBeTruthy();
    fireEvent.change(nameField(), { target: { value: 'Our agents' } });
    fireEvent.click(dialogButton('save'));
    await waitFor(() => expect(titleOf('agents')).toBe('Our agents'));
    expect(runOf('agents').find((b) => b.getAttribute('aria-label') === accEditSection('Our agents'))).toBeTruthy();
    expect(runOf('agents').find((b) => b.getAttribute('aria-label') === accSectionDeleteLabel('Our agents'))).toBeUndefined();

    // A section with no card body editor (Fleet map on Fleet overview) edits its title inline with no modal.
    fireEvent.click(await waitFor(() => screen.getByRole('tab', { name: 'Fleet overview' })));
    await waitFor(() => expect(editOf('fleet')).toBeTruthy(), { timeout: 15_000 });
    fireEvent.click(editOf('fleet')!);
    const field = await waitFor(() => nameField());
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(field.value).toBe('Fleet map');
    expect(inlineButton('fleet', 'cancel')).toBeTruthy();
    expect(inlineButton('fleet', 'save')).toBeTruthy();
    expect(document.getElementById('fleet-reset')).toBeNull();
    expect(document.getElementById('fleet-yaml')).toBeNull();
    fireEvent.change(field, { target: { value: 'Agent map' } });
    fireEvent.click(inlineButton('fleet', 'save'));
    await waitFor(() => expect(titleOf('fleet')).toBe('Agent map'));
    expect(editOf('fleet')).toBeTruthy();
  });

  it('uses inline section editing in the frame with SectionInlineEditBar and no Rename action or SectionNameDialog modal (rules 1, 2, 3)', () => {
    const src = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
    expect(fs.existsSync(path.join(src, 'features/fleet/home/SectionRename.tsx'))).toBe(false);
    const frame = fs.readFileSync(path.join(src, 'features/fleet/HomeGroups.tsx'), 'utf8');
    expect(frame).not.toMatch(/SectionRename|text_fields|titleEditing|SectionTitleField/);
    expect(frame).toMatch(/<SectionEditAction\b/);
    expect(frame.indexOf('<SectionEditAction')).toBeLessThan(frame.indexOf('<SectionDeleteButton id='));
    expect(frame).toMatch(/<SectionEditClaimProvider\b/);
    expect(frame).toMatch(/<SectionInlineEditProvider\b/);
    expect(frame).toMatch(/<SectionNameField\b/);
    expect(frame).toMatch(/<SectionInlineEditBar\b/);
    expect(frame).toMatch(/data-home-group-edit-bar/);
    const action = fs.readFileSync(path.join(src, 'features/fleet/home/SectionEditAction.tsx'), 'utf8');
    expect(action).toMatch(/icon="edit"/);
    expect(action).toMatch(/useSectionInlineEdit\(/);
    expect(action).toMatch(/useSectionEditClaimed\(/);
    expect(action).not.toMatch(/<SectionNameDialog\b/);
    // The pattern keeps no editing slot of its own.
    const pattern = fs.readFileSync(path.join(src, 'sdk/patterns/section-header/SectionHeader.tsx'), 'utf8');
    expect(pattern).not.toMatch(/titleEditing/);
  });
});
