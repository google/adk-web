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

// Section rename with the Agents table: the table's columns dialog is the Agents
// section's Edit dialog only while the table draws its own Edit, so a visible title line never has no Edit or two. A view
// whose agent scope matches no agent shows the table's empty-state lockup ("No agents yet"), which
// hides the section's title line over it, its Edit and Delete with it: the
// section draws no Edit at all, keeps its heading for `aria-labelledby`, and the view's Edit dialog (the tab's menu) still
// lists it, with the Delete of a section the person added.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import { ROUTES } from '../../../../routes.ts';
import { clearAgentsListCache } from '../../../../hub/agentsList.ts';
import { createFakeFleetHubClient } from '../../../../hub/testing/createFakeHubClient.ts';
import { PlatformQueryProvider } from '../../../../platform/query/index.ts';
import { resetHomeGroupStores } from '../../../../platform/fleet/homeGroupStores.ts';
import { resetAttentionDone } from '../../../../platform/fleet/attentionDone.ts';
import { UnifiedHome } from '../../../home/UnifiedHome.tsx';
import { clearViewLayout } from '../../../../platform/views/viewLayoutStore.ts';
import { DEFAULT_VIEW_SCOPE } from '../../../../platform/views/builtinViews.ts';
import { resetCustomViews, saveCustomView } from '../../../../platform/views/viewStore.ts';
import { setAccMode } from '../../../../platform/shared/mode.ts';
import { ACC_VIEW_TAB_EDIT, BUTTON_SAVE, accSectionDeleteLabel, accViewTabMore } from '../../../../copy.ts';

vi.setConfig({ testTimeout: 30_000 });

const HOME = `${ROUTES.DEV_TOOLS_ADK_HOME}`;

function renderHome() {
  const client = createFakeFleetHubClient({ scenario: 'small', now: Date.UTC(2026, 10, 8) });
  render(
    <ThemeProvider>
      <PlatformQueryProvider client={client} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[HOME]}>
          <Routes>
            <Route path={HOME} element={<UnifiedHome />} />
          </Routes>
        </MemoryRouter>
      </PlatformQueryProvider>
    </ThemeProvider>,
  );
}

const section = (id: string) => document.getElementById(`acc-home-group-${id}`);

describe('the Agents section with no rows: no title line over its lockup, and the view’s Edit dialog still holds it', () => {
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
    clearViewLayout('builder');
  });

  it('a view whose agent scope matches no agent: the lockup stands with no title line and no Edit, and the view’s Edit dialog deletes the section', async () => {
    const view = saveCustomView({
      id: '',
      name: 'Nobody',
      description: '',
      category: 'custom',
      builtin: false,
      scope: { ...DEFAULT_VIEW_SCOPE, agents: ['no-such-agent'] },
      sections: [
        { id: 'cost', type: 'cost' },
        { id: 'agents', type: 'agents_table' },
      ],
    });
    renderHome();
    fireEvent.click(await waitFor(() => screen.getByRole('tab', { name: view.name })));
    // The view shows (Builder has no Cost & usage), with its own Agents section.
    await waitFor(() => expect(section('cost') && section('agents')).toBeTruthy(), { timeout: 15_000 });
    // The table has mounted and lists nothing: its empty-state lockup stands in the section.
    await waitFor(() => expect(section('agents')!.querySelector('[data-sdk-pattern="empty-state"]')).toBeTruthy(), { timeout: 15_000 });
    // No visible title line, so no Edit (neither the table's nor the frame's) and no Delete;
    // the heading stays for `aria-labelledby`, hidden.
    expect(section('agents')!.querySelector('[data-home-group-title-row]')).toBeNull();
    expect(section('agents')!.hasAttribute('data-home-group-empty')).toBe(true);
    const heading = document.getElementById('acc-home-group-agents-title')!;
    expect(heading.classList.contains('sr-only')).toBe(true);
    expect(section('agents')!.getAttribute('aria-labelledby')).toBe(heading.id);
    expect(section('agents')!.querySelectorAll('[data-home-group-edit], [id$="-edit"]')).toHaveLength(0);
    expect(section('agents')!.querySelector('[data-home-group-delete]')).toBeNull();
    // The view's Edit dialog, from the tab's menu, still lists the section with its Delete; Save deletes it.
    fireEvent.click(screen.getByRole('button', { name: accViewTabMore(view.name) }), { detail: 1 });
    const menu = await waitFor(() => screen.getByRole('menu'));
    fireEvent.click(within(menu).getByRole('menuitem', { name: new RegExp(`${ACC_VIEW_TAB_EDIT}$`) }));
    const dialog = await waitFor(() => screen.getByRole('dialog', { name: view.name }));
    fireEvent.click(within(dialog).getByRole('button', { name: accSectionDeleteLabel(heading.textContent!.trim()) }));
    fireEvent.click(within(dialog).getByRole('button', { name: BUTTON_SAVE }));
    await waitFor(() => expect(section('agents')).toBeNull(), { timeout: 15_000 });
    expect(section('cost')).toBeTruthy();
  });
});
