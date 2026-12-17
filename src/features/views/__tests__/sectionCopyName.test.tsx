// @vitest-environment jsdom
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

// A numbered copy's
// default name is its numbered name. Its Edit dialog opens with nothing to reset, and Reset to default or an empty name
// gives it "Cost & usage 2" back, never the name of the view's own Cost & usage.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { ROUTES } from '../../../routes.ts';
import { clearAgentsListCache } from '../../../hub/agentsList.ts';
import { createFakeFleetHubClient } from '../../../hub/testing/createFakeHubClient.ts';
import { PlatformQueryProvider } from '../../../platform/query/index.ts';
import { resetHomeGroupStores } from '../../../platform/fleet/homeGroupStores.ts';
import { resetAttentionDone } from '../../../platform/fleet/attentionDone.ts';
import { UnifiedHome } from '../../home/UnifiedHome.tsx';
import { clearViewLayout } from '../../../platform/views/viewLayoutStore.ts';
import { addViewSection, resetCustomViews } from '../../../platform/views/viewStore.ts';
import { setAccMode } from '../../../platform/shared/mode.ts';
import { ACC_SECTION_NAME_FIELD, accEditSection } from '../../../copy.ts';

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

const section = (id: string) => document.getElementById(`acc-home-group-${id}`)!;
const titleOf = (id: string) => document.getElementById(`acc-home-group-${id}-title`)!.textContent!.trim();
const editOf = (id: string) =>
  [...section(id).querySelectorAll<HTMLButtonElement>('[data-home-group-end] button')].find((b) => b.getAttribute('aria-label') === accEditSection(titleOf(id)));
const nameField = () => screen.getByRole('textbox', { name: ACC_SECTION_NAME_FIELD }) as HTMLInputElement;
const inlineButton = (id: string, name: 'cancel' | 'save') => document.getElementById(`${id}-${name}`) as HTMLButtonElement;

describe('a numbered copy keeps its numbered name as its default name', () => {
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

  it('keeps "Cost & usage 2" as its placeholder/default: Cancel reverts edits, and saving an empty name restores "Cost & usage 2"', async () => {
    // Manager's own Cost & usage stays; a copy added as "Cost & usage 2".
    const copy = addViewSection('fleet', { id: 'cost', type: 'cost', title: 'Cost & usage 2' });
    renderHome();
    fireEvent.click(await waitFor(() => screen.getByRole('tab', { name: 'Fleet overview' })));
    await waitFor(() => expect(editOf(copy.id)).toBeTruthy(), { timeout: 15_000 });
    fireEvent.click(editOf(copy.id)!);
    await waitFor(() => expect(nameField().value).toBe('Cost & usage 2'));
    expect(nameField().placeholder).toBe('Cost & usage 2');
    expect(document.getElementById(`${copy.id}-reset`)).toBeNull();
    fireEvent.change(nameField(), { target: { value: 'Temporary bill' } });
    fireEvent.click(inlineButton(copy.id, 'cancel'));
    await waitFor(() => expect(titleOf(copy.id)).toBe('Cost & usage 2'));

    fireEvent.click(editOf(copy.id)!);
    fireEvent.change(await waitFor(() => nameField()), { target: { value: 'Cloud bill' } });
    fireEvent.click(inlineButton(copy.id, 'save'));
    await waitFor(() => expect(titleOf(copy.id)).toBe('Cloud bill'));
    expect(titleOf('cost')).toBe('Cost & usage');
    // Clearing to an empty name and saving gives the copy its numbered name back, never the own section's "Cost & usage".
    fireEvent.click(editOf(copy.id)!);
    fireEvent.change(await waitFor(() => nameField()), { target: { value: '' } });
    fireEvent.click(inlineButton(copy.id, 'save'));
    await waitFor(() => expect(titleOf(copy.id)).toBe('Cost & usage 2'));
  });
});
