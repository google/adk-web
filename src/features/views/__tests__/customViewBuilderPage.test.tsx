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
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { MotionGlobalConfig } from 'framer-motion';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { UiStateProvider } from '../../../contexts/UiStateContext.tsx';
import { createFakeFleetHubClient } from '../../../hub/testing/createFakeHubClient.ts';
import { PlatformQueryProvider } from '../../../platform/query/index.ts';
import {
  DEFAULT_VIEW_SCOPE,
  addViewSection,
  createDraftFromView,
  createDraftView,
  getAllViews,
  getViewById,
  getViewEnv,
  isDraftView,
  resetCustomViews,
  resetViewEnvForTests,
  resetViewLayoutStoresForTests,
  saveCustomView,
  setViewEnv,
} from '../../../platform/views/index.ts';
import {
  ACC_VIEW_ACTION_BACK_TO_VIEW,
  ACC_VIEW_ACTION_EDIT_YAML,
  ACC_VIEW_ACTION_RENAME,
  ACC_VIEW_DIALOG_CANCEL,
  ACC_VIEW_DIALOG_NEW_CREATE,
  ACC_VIEW_DIALOG_YAML_APPLY,
  ACC_VIEW_DIALOG_YAML_TITLE,
  ACC_VIEW_DRAFT_MIN_SECTIONS,
  ACC_VIEW_NOT_FOUND_TITLE,
  ACC_VIEW_RENAME_FIELD,
  ACC_VIEW_RENAME_TITLE,
  BUTTON_SAVE,
} from '../../../copy.ts';
import { CustomViewBuilderPage } from '../CustomViewBuilderPage.tsx';

vi.setConfig({ testTimeout: 20_000 });

const Where: React.FC = () => {
  const loc = useLocation();
  return <output data-testid="where">{`${loc.pathname}${loc.search}`}</output>;
};

const renderBuilder = (entry: string) => {
  const client = createFakeFleetHubClient({ scenario: 'small', now: Date.UTC(2026, 10, 8) });
  return render(
    <PlatformQueryProvider client={client} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ThemeProvider>
        <UiStateProvider>
          <MemoryRouter initialEntries={[entry]}>
            <Routes>
              <Route path="/views/:id/edit" element={<CustomViewBuilderPage />} />
              <Route path="*" element={<div />} />
            </Routes>
            <Where />
          </MemoryRouter>
        </UiStateProvider>
      </ThemeProvider>
    </PlatformQueryProvider>,
  );
};

beforeAll(() => {
  MotionGlobalConfig.skipAnimations = true;
});

beforeEach(() => {
  window.localStorage.clear();
  resetCustomViews();
  resetViewLayoutStoresForTests();
  resetViewEnvForTests();
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  resetCustomViews();
  resetViewLayoutStoresForTests();
  resetViewEnvForTests();
});

describe('CustomViewBuilderPage (/views/:id/edit)', () => {
  it('renders custom view scope controls, shared ViewCanvas sections, YAML PanelHost, Rename+icon dialog, and Back to view', async () => {
    saveCustomView({
      id: 'ops',
      name: 'Ops view',
      description: '',
      category: 'custom',
      scope: DEFAULT_VIEW_SCOPE,
      sections: [
        {
          id: 'board-1',
          type: 'board',
          title: 'Spend overview',
          cards: [{ id: 'c1', kind: 'kpi', metric: 'spend', width: 'third' }],
        },
      ],
    });

    renderBuilder('/views/ops/edit');
    expect(await screen.findByRole('heading', { level: 1, name: 'Ops view' })).toBeTruthy();
    expect(document.getElementById('acc-view-ops-canvas')).toBeTruthy();
    expect(document.getElementById('ops-agents-filter')).toBeTruthy();
    expect(document.getElementById('ops-range-filter')).toBeTruthy();
    expect(document.getElementById('ops-env-filter')).toBeTruthy();

    // Open YAML side panel and apply an updated view title.
    fireEvent.click(screen.getByRole('button', { name: ACC_VIEW_ACTION_EDIT_YAML }));
    expect(await screen.findByRole('heading', { name: ACC_VIEW_DIALOG_YAML_TITLE })).toBeTruthy();
    const yamlInput = await waitFor(() => {
      const el = document.querySelector('#ops-yaml-panel textarea');
      if (!el) throw new Error('waiting for yaml textarea');
      return el as HTMLTextAreaElement;
    });
    fireEvent.change(yamlInput, {
      target: {
        value: yamlInput.value.replace('name: Ops view', 'name: Ops updated').replace('env: all', 'env: prod'),
      },
    });
    const applyBtn = screen.getByRole('button', { name: ACC_VIEW_DIALOG_YAML_APPLY });
    fireEvent.click(applyBtn);
    await waitFor(() => expect(getViewById('ops')?.name).toBe('Ops updated'));
    expect(getViewEnv(getViewById('ops')!)).toBe('prod');

    // Open Rename dialog via More menu and change icon + name.
    await act(async () => {
      fireEvent.click(document.getElementById('acc-view-builder-ops-more')!, { detail: 1 });
    });
    const menu = await screen.findByRole('menu');
    fireEvent.click(within(menu).getByRole('menuitem', { name: new RegExp(`${ACC_VIEW_ACTION_RENAME}$`) }));
    const dialog = await screen.findByRole('dialog', { name: ACC_VIEW_RENAME_TITLE });
    fireEvent.change(within(dialog).getByLabelText(ACC_VIEW_RENAME_FIELD), { target: { value: 'Ops final' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Security' }));
    fireEvent.click(within(dialog).getByRole('button', { name: BUTTON_SAVE }));
    await waitFor(() => {
      const updated = getViewById('ops');
      expect(updated?.name).toBe('Ops final');
      expect(updated?.icon).toBe('security');
    });

    // Back to view opens Home on that view tab and its environment.
    fireEvent.click(screen.getByRole('button', { name: ACC_VIEW_ACTION_BACK_TO_VIEW }));
    expect(screen.getByTestId('where').textContent).toBe('/?view=ops&env=prod');
  });

  it('shows not-found state for missing or built-in view ids', () => {
    renderBuilder('/views/missing/edit');
    expect(screen.getByRole('heading', { level: 1, name: ACC_VIEW_NOT_FOUND_TITLE })).toBeTruthy();
  });

  it('requires at least one section to create a blank draft, and discards the draft on Cancel', async () => {
    const draft = createDraftView({
      id: '',
      name: 'Untitled view',
      description: '',
      category: 'custom',
      scope: DEFAULT_VIEW_SCOPE,
      sections: [],
    });
    expect(getAllViews().some((v) => v.id === draft.id)).toBe(false);

    renderBuilder(`/views/${draft.id}/edit`);
    expect(await screen.findByRole('heading', { level: 1, name: 'Untitled view' })).toBeTruthy();

    const createBtn = document.getElementById(`${draft.id}-create-view`) as HTMLButtonElement;
    expect(createBtn.disabled).toBe(true);
    expect(createBtn.getAttribute('title')).toBe(ACC_VIEW_DRAFT_MIN_SECTIONS);
    expect(screen.getAllByRole('button', { name: ACC_VIEW_DIALOG_NEW_CREATE })).toHaveLength(1);

    const cancelBtn = document.getElementById(`${draft.id}-cancel-draft`)!;
    expect(cancelBtn.textContent).toBe(ACC_VIEW_DIALOG_CANCEL);
    fireEvent.click(cancelBtn);
    expect(screen.getByTestId('where').textContent).toBe('/views/new');
    expect(isDraftView(draft.id)).toBe(false);
    expect(getAllViews().some((v) => v.name === 'Untitled view')).toBe(false);
    expect(window.localStorage.getItem('acc.views.v1')).toBeNull();
  });

  it('commits a draft with sections on Create view, persists it, and navigates to the new Home tab with its env', async () => {
    const draft = createDraftFromView('manager', 'Latency watch');
    act(() => {
      addViewSection(draft.id, { id: 'sec-cost', type: 'cost' });
      setViewEnv(draft, 'prod');
    });

    renderBuilder(`/views/${draft.id}/edit`);
    const createBtn = (await waitFor(() => document.getElementById(`${draft.id}-create-view`))) as HTMLButtonElement;
    expect(createBtn.disabled).toBe(false);

    fireEvent.click(createBtn);
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/?view=latency-watch&env=prod'));
    expect(isDraftView(draft.id)).toBe(false);
    const saved = getAllViews().find((v) => v.id === 'latency-watch');
    expect(saved).toBeTruthy();
    expect(getViewEnv(saved!)).toBe('prod');
    expect(JSON.parse(window.localStorage.getItem('acc.views.v1') ?? '[]').map((v: { id: string }) => v.id)).toContain('latency-watch');
  });
});
