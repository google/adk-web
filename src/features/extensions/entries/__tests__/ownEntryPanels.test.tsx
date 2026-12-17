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
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import { createFakeHubClient } from '../../../../hub/testing/index.ts';
import { PlatformQueryProvider } from '../../../../platform/query/index.ts';
import { ExtensionEntryPage } from '../ExtensionEntryPage.tsx';

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

describe('ExtensionEntryPage extension-scoped panels fallback (routes 19x/20x)', () => {
  it('renders extension-scoped Manager tabs and blocks when no fleet rows exist', async () => {
    const getExtensionPanel = vi.fn(async (_ext: string, panelId: string) => ({
      schema: 'extension-panels/v1' as const,
      extension: 'runtime-ops',
      panels: [],
      panel: {
        extension: 'runtime-ops',
        id: panelId,
        title: 'Live status',
        updated: '2026-12-09T07:00:00Z',
        blocks: [
          {
            type: 'scorecards' as const,
            title: 'Active summary',
            items: [
              { label: 'Running', value: 4, tone: 'positive' as const },
              { label: 'Stuck', value: 0, tone: 'neutral' as const },
            ],
          },
        ],
      },
      notes: [],
    }));

    const hub = createFakeHubClient({
      getSession: async () => ({
        schema: 'hub-session/v1',
        host: 'local',
        signed_in: true,
        credential_source: 'adc_user',
        catalog_projects: [],
        capabilities: { cloud_writes: false },
        extension_entries: [
          {
            extension: 'runtime-ops',
            label: 'Runtime Manager',
            mode: 'manager',
            placement: { group: 'home' },
          },
        ],
        extension_hooks: { 'runtime-ops': ['panels', 'status'] },
        notes: [],
      }),
      listExtensionPanels: async () => ({
        schema: 'extension-panels/v1',
        extension: 'runtime-ops',
        panels: [
          { extension: 'runtime-ops', id: 'live', title: 'Live status', placement: { mode: 'manager' }, overview: true },
          { extension: 'runtime-ops', id: 'quota', title: 'Quota', placement: { mode: 'manager' } },
        ],
        panel: null,
        notes: [],
      }),
      getExtensionPanel,
    });

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <ThemeProvider>
        <PlatformQueryProvider client={hub} queryClient={queryClient}>
          <MemoryRouter initialEntries={['/entry/runtime-ops/manager']}>
            <Routes>
              <Route path="/entry/:extension/:mode" element={<ExtensionEntryPage />} />
              <Route path="/entry/:extension/:mode/:page" element={<ExtensionEntryPage />} />
            </Routes>
          </MemoryRouter>
        </PlatformQueryProvider>
      </ThemeProvider>,
    );

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Runtime Manager' })).toBeTruthy();
      expect(screen.getByRole('tab', { name: 'Live status' })).toBeTruthy();
      expect(screen.getByRole('tab', { name: 'Quota' })).toBeTruthy();
    });

    await waitFor(() => {
      expect(screen.getByText('Active summary')).toBeTruthy();
      expect(screen.getByText('Running')).toBeTruthy();
    });
    expect(getExtensionPanel).toHaveBeenCalledWith('runtime-ops', 'live', expect.any(AbortSignal), undefined);
  });

  it('confirms and runs local extension-scoped action from a panel notice and refreshes with the https link', async () => {
    let fixed = false;
    const getExtensionPanel = vi.fn(async (_ext: string, panelId: string) => ({
      schema: 'extension-panels/v1' as const,
      extension: 'runtime-ops',
      panels: [],
      panel: {
        extension: 'runtime-ops',
        id: panelId,
        title: 'Live status',
        updated: '2026-12-09T07:00:00Z',
        blocks: [
          {
            type: 'notice' as const,
            title: 'Jobs need attention',
            tone: 'warning' as const,
            text: '1 stuck job.',
            action: { id: 'fix-jobs' },
            ...(fixed ? { link: { label: 'View repair session', url: 'https://example.com/runs/fix-99' } } : {}),
          },
          {
            type: 'scorecards' as const,
            title: 'Active summary',
            items: [{ label: 'Stuck', value: 1, tone: 'warning' as const }],
          },
        ],
      },
      notes: [],
    }));
    const runExtensionAction = vi.fn(async () => {
      fixed = true;
      return {
        schema: 'agent-action-result/v1' as const,
        agent: '',
        extension: 'runtime-ops',
        action: 'fix-jobs',
        outcome: 'ok' as const,
        message: 'Fixing at https://example.com/runs/fix-99',
      };
    });

    const hub = createFakeHubClient({
      getSession: async () => ({
        schema: 'hub-session/v1',
        host: 'local',
        signed_in: true,
        credential_source: 'adc_user',
        catalog_projects: [],
        capabilities: { cloud_writes: false },
        extension_entries: [
          {
            extension: 'runtime-ops',
            label: 'Runtime Manager',
            mode: 'manager',
            placement: { group: 'home' },
          },
        ],
        extension_hooks: { 'runtime-ops': ['panels', 'actions', 'status'] },
        notes: [],
      }),
      listExtensionPanels: async () => ({
        schema: 'extension-panels/v1',
        extension: 'runtime-ops',
        panels: [{ extension: 'runtime-ops', id: 'live', title: 'Live status', placement: { mode: 'manager' }, overview: true }],
        panel: null,
        notes: [],
      }),
      getExtensionPanel,
      listExtensionActions: async () => ({
        schema: 'agent-actions/v1',
        agent: '',
        actions: [
          {
            extension: 'runtime-ops',
            id: 'fix-jobs',
            title: 'Fix',
            destructive: true,
            confirm: 'Start a local interactive conversation to diagnose and fix 1 stuck job?',
            result: 'state',
            params: [],
          },
        ],
        notes: [],
      }),
      runExtensionAction,
    });

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <ThemeProvider>
        <PlatformQueryProvider client={hub} queryClient={queryClient}>
          <MemoryRouter initialEntries={['/entry/runtime-ops/manager']}>
            <Routes>
              <Route path="/entry/:extension/:mode" element={<ExtensionEntryPage />} />
              <Route path="/entry/:extension/:mode/:page" element={<ExtensionEntryPage />} />
            </Routes>
          </MemoryRouter>
        </PlatformQueryProvider>
      </ThemeProvider>,
    );

    const fixBtn = await screen.findByRole('button', { name: 'Fix' });
    fireEvent.click(fixBtn);

    const dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).toContain('Start a local interactive conversation to diagnose and fix 1 stuck job?');

    // Cancelling must not execute the action.
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(runExtensionAction).not.toHaveBeenCalled();

    // Re-open and confirm.
    fireEvent.click(screen.getByRole('button', { name: 'Fix' }));
    const dialog2 = await screen.findByRole('dialog');
    fireEvent.click(within(dialog2).getByRole('button', { name: 'Fix' }));

    await waitFor(() => {
      expect(runExtensionAction).toHaveBeenCalledWith('runtime-ops', 'fix-jobs', {}, undefined, { confirmed: true });
    });
    await waitFor(() => {
      const link = screen.getByRole('link', { name: 'View repair session' });
      expect(link.getAttribute('href')).toBe('https://example.com/runs/fix-99');
    });
    expect(getExtensionPanel).toHaveBeenCalledWith('runtime-ops', 'live', expect.any(AbortSignal), { refresh: true });
  });
});
