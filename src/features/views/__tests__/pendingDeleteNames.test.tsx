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

// A deleted section's name counts as used
// while its Undo can run. When the Undo window ends, its name is free again at once: a copy's default name (its Edit
// dialog's placeholder and Reset) is read again with no other change, on a custom view (whose sections stay the same
// objects) as on a default view.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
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
import { DEFAULT_VIEW_SCOPE } from '../../../platform/views/builtinViews.ts';
import {
  addViewSection,
  deleteViewSection,
  forgetDeletedViewSection,
  resetCustomViews,
  saveCustomView,
} from '../../../platform/views/viewStore.ts';
import { setAccMode } from '../../../platform/shared/mode.ts';
import { ACC_SECTION_NAME_FIELD, accEditSection } from '../../../copy.ts';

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

const section = (id: string) => document.getElementById(`acc-home-group-${id}`);
const titleOf = (id: string) => document.getElementById(`acc-home-group-${id}-title`)!.textContent!.trim();
const editOf = (id: string) =>
  [...section(id)!.querySelectorAll<HTMLButtonElement>('[data-home-group-end] button')].find((b) => b.getAttribute('aria-label') === accEditSection(titleOf(id)));
const nameField = () => screen.getByRole('textbox', { name: ACC_SECTION_NAME_FIELD }) as HTMLInputElement;

/** The name the add control's preview gives a new Cost & usage now: the list opens, "cost" lights it; the list closes. */
async function freeCostName(viewId: string): Promise<string | null> {
  const slot = await waitFor(() => {
    const el = document.getElementById(`acc-view-${viewId}-add-section`);
    expect(el).toBeTruthy();
    return el!;
  });
  fireEvent.mouseDown(slot);
  const input = await waitFor(() => {
    expect(screen.queryByRole('listbox')).toBeTruthy();
    return document.getElementById(`acc-view-${viewId}-add-section-input`) as HTMLInputElement;
  });
  fireEvent.change(input, { target: { value: 'cost' } });
  const title = await waitFor(() => {
    const h = slot.closest('[data-add-section-host]')!.querySelector('[data-add-section-preview="cost"] [data-view-section-preview] h2');
    expect(h).toBeTruthy();
    return h!;
  });
  const name = title.textContent;
  fireEvent.keyDown(input, { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
  fireEvent.change(input, { target: { value: '' } });
  return name;
}

/** The copy's default name, as its inline Edit header shows it (the empty field's placeholder); Save exits inline edit. */
async function defaultNameOf(id: string): Promise<string> {
  fireEvent.click(editOf(id)!);
  const placeholder = (await waitFor(() => nameField())).placeholder;
  fireEvent.click(document.getElementById(`${id}-save`)!);
  await waitFor(() => expect(section(id)?.hasAttribute('data-home-group-editing')).toBe(false));
  return placeholder;
}

describe('a deleted section’s name is free again once its Undo window ends', () => {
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

  it('on a custom view: the copy’s default name reads the freed name with no other change', async () => {
    // "Cost & usage" and a copy the person renamed "Spend": the copy's default is "Cost & usage 2" while the plain name
    // is used.
    const view = saveCustomView({
      id: '',
      name: 'Spend view',
      description: '',
      category: 'custom',
      builtin: false,
      scope: DEFAULT_VIEW_SCOPE,
      sections: [
        { id: 'cost', type: 'cost' },
        { id: 'spend', type: 'cost', title: 'Spend' },
      ],
    });
    renderHome();
    fireEvent.click(await waitFor(() => screen.getByRole('tab', { name: view.name })));
    await waitFor(() => expect(section('spend') && editOf('spend')).toBeTruthy(), { timeout: 15_000 });
    expect(await defaultNameOf('spend')).toBe('Cost & usage 2');
    // The plain one is deleted: its name stays used while its Undo can run.
    act(() => void deleteViewSection(view.id, 'cost'));
    await waitFor(() => expect(section('cost')).toBeNull());
    expect(await defaultNameOf('spend')).toBe('Cost & usage 2');
    // So does a new section's name in the add control.
    expect(await freeCostName(view.id)).toBe('Cost & usage 2');
    // Its Undo window ends: the copy's default is the plain name at once, and so is a new section's name.
    act(() => forgetDeletedViewSection(view.id, 'cost'));
    expect(await defaultNameOf('spend')).toBe('Cost & usage');
    expect(await freeCostName(view.id)).toBe('Cost & usage');
  });

  it('on a default view: the same for a copy the person added', async () => {
    const plain = addViewSection('agents', { id: 'cost', type: 'cost', title: 'Cost & usage' });
    const copy = addViewSection('agents', { id: 'cost', type: 'cost', title: 'Spend' });
    renderHome('/?view=agents');
    await waitFor(() => expect(section(copy.id) && editOf(copy.id)).toBeTruthy(), { timeout: 15_000 });
    expect(await defaultNameOf(copy.id)).toBe('Cost & usage 2');
    act(() => void deleteViewSection('agents', plain.id));
    await waitFor(() => expect(section(plain.id)).toBeNull());
    expect(await defaultNameOf(copy.id)).toBe('Cost & usage 2');
    act(() => forgetDeletedViewSection('agents', plain.id));
    expect(await defaultNameOf(copy.id)).toBe('Cost & usage');
  });
});
