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

// A view's stored environment leaves with the view: Unpin forgets a pinned extension's tab's
// environment, so a new pin brings the tab's layout back at all environments, and a store-level delete forgets a custom
// view's, whichever caller deleted it.
import React from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { MotionGlobalConfig } from 'framer-motion';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { createFakeFleetHubClient } from '../../../hub/testing/createFakeHubClient.ts';
import { PlatformQueryProvider } from '../../../platform/query/index.ts';
import { resetExtensionLayoutForTests, setExtensionPinned } from '../../../platform/extensions/extensionLayout.ts';
import {
  DEFAULT_VIEW_SCOPE,
  VIEW_ENV_STORAGE_KEY,
  deleteCustomView,
  getViewEnv,
  resetCustomViews,
  resetViewEnvForTests,
  saveCustomView,
  setViewEnv,
  type ViewSpec,
} from '../../../platform/views/index.ts';
import { ACC_VIEW_TAB_UNPIN, accViewTabMore } from '../../../copy.ts';
import { ViewTabMenu } from '../ViewTabMenu.tsx';

vi.setConfig({ testTimeout: 20_000 });

const PINNED: ViewSpec = {
  id: 'ext-agent-channels',
  name: 'Agent Channels',
  description: '',
  category: 'extension',
  extensionId: 'agent-channels',
  scope: DEFAULT_VIEW_SCOPE,
  sections: [],
};

beforeAll(() => {
  MotionGlobalConfig.skipAnimations = true;
});
beforeEach(() => {
  window.localStorage.clear();
  resetCustomViews();
  resetExtensionLayoutForTests();
  resetViewEnvForTests();
});
afterEach(() => {
  cleanup();
  window.localStorage.clear();
  resetCustomViews();
  resetExtensionLayoutForTests();
  resetViewEnvForTests();
});

describe('a view’s environment leaves with the view (round 3 code review L6)', () => {
  it('Unpin forgets a pinned tab’s environment, and the tab goes back to Builder when open', async () => {
    act(() => setExtensionPinned('agent-channels', true, ['agent-channels']));
    setViewEnv(PINNED, 'prod');
    const onOpenView = vi.fn();
    render(
      <ThemeProvider>
        <PlatformQueryProvider
          client={createFakeFleetHubClient({ scenario: 'small', now: Date.UTC(2026, 10, 8) })}
          queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
        >
          <MemoryRouter initialEntries={['/?view=ext-agent-channels&env=prod']}>
            <span id="tab" />
            <ViewTabMenu view={PINNED} open onOpenView={onOpenView} tabId="tab" />
          </MemoryRouter>
        </PlatformQueryProvider>
      </ThemeProvider>,
    );
    act(() => {
      fireEvent.click(screen.getByRole('button', { name: accViewTabMore('Agent Channels') }), { detail: 1 });
    });
    const menu = await waitFor(() => screen.getByRole('menu'));
    fireEvent.click(within(menu).getByRole('menuitem', { name: new RegExp(`${ACC_VIEW_TAB_UNPIN}$`) }));
    expect(getViewEnv(PINNED)).toBe('all');
    expect(window.localStorage.getItem(VIEW_ENV_STORAGE_KEY)).toBeNull();
    expect(onOpenView).toHaveBeenCalledWith(null);
  });

  it('a store-level delete forgets a custom view’s environment, with no caller doing it', () => {
    const ops = saveCustomView({ id: 'ops', name: 'Ops', description: '', category: 'custom', scope: DEFAULT_VIEW_SCOPE, sections: [{ id: 'sec-agents', type: 'agents_table' }] });
    setViewEnv(ops, 'staging');
    setViewEnv({ id: 'fleet', scope: DEFAULT_VIEW_SCOPE }, 'prod');
    deleteCustomView('ops');
    expect(getViewEnv(ops)).toBe('all');
    expect(JSON.parse(window.localStorage.getItem(VIEW_ENV_STORAGE_KEY)!)).toEqual({ fleet: 'prod' });
  });
});
