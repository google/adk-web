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
import { QueryClient } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { UiStateProvider } from '../../../contexts/UiStateContext.tsx';
import { PlatformQueryProvider, type HubClient } from '../../query/index.ts';
import { createFakeHubClient } from '../../../hub/testing/index.ts';
import { fixtureSession } from '../../../hub/fixtureSeed.ts';
import { HubError } from '../../../hub/index.ts';
import { toast } from '../../../sdk/patterns/toast/toastStore.ts';
import { clearCloudSelection } from '../cloudStatus.ts';
import { ManageProjectsHost } from '../ManageProjectsDialog.tsx';
import { resetRemotePinnedProjects, usePinnedProjects } from '../pinnedProjects.ts';
import { openProjectPicker, resetProjectPickerStore } from '../projectPickerStore.ts';
import {
  ACC_PROJECTS_SECTION_ALL,
  ACC_PROJECTS_SECTION_PINNED,
  ACC_PROJECTS_SECTION_RECENT,
  ACC_PROJECTS_SECTION_SUGGESTED,
  ACC_PROJECTS_TRUNCATED,
  ADK_CLOUD_CHECK_AGAIN,
  ADK_CLOUD_PROJECT_USE,
  accProjectSwitched,
  accProjectsPinAria,
  accProjectsUnpinAria,
} from '../../../copy.ts';

const PinnedProbe: React.FC = () => {
  const { pinnedProjects } = usePinnedProjects();
  return <output data-testid="pinned-probe">{pinnedProjects.join(',')}</output>;
};

const renderDialog = (client: HubClient) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <PlatformQueryProvider client={client} queryClient={qc}>
      <ThemeProvider>
        <UiStateProvider>
          <MemoryRouter initialEntries={['/']}>
            <ManageProjectsHost />
            <PinnedProbe />
          </MemoryRouter>
        </UiStateProvider>
      </ThemeProvider>
    </PlatformQueryProvider>,
  );
};

describe('ManageProjectsDialog', () => {
  afterEach(() => {
    cleanup();
    clearCloudSelection();
    resetRemotePinnedProjects();
    resetProjectPickerStore();
    vi.restoreAllMocks();
  });

  it('groups Pinned, Suggested, Recent, and All projects without duplicates, filters as you type, and shows custom typed ID', async () => {
    const base = await fixtureSession();
    const listProjects = vi.fn(async (query = '') => ({
      schema: 'hub-projects/v1' as const,
      query,
      truncated: query === '',
      projects: [
        { project_id: 'proj-pinned', name: 'Pinned App', saved: true, pinned: true },
        { project_id: 'proj-suggested', name: 'Suggested Workspace', saved: false, suggested: true },
        { project_id: 'proj-recent', name: 'Recent App', saved: false, recent: true },
        { project_id: 'proj-other', name: 'Other Cloud', saved: false },
      ].filter((p) => !query || p.project_id.includes(query) || p.name.toLowerCase().includes(query.toLowerCase())),
      notes: [],
    }));
    const client = createFakeHubClient({
      getSession: async () => ({
        ...base,
        host: 'local',
        signed_in: true,
        credential_source: 'adc_user',
        email: 'dev@example.com',
        catalog_projects: ['proj-pinned'],
        pinned_projects: ['proj-pinned'],
        recent_projects: ['proj-recent'],
      }),
      listProjects,
    });

    openProjectPicker();
    renderDialog(client);

    expect(await screen.findByText(ACC_PROJECTS_SECTION_SUGGESTED)).toBeInTheDocument();
    expect(screen.getByText(ACC_PROJECTS_SECTION_PINNED)).toBeInTheDocument();
    expect(screen.getByText(ACC_PROJECTS_SECTION_RECENT)).toBeInTheDocument();
    expect(screen.getByText(ACC_PROJECTS_SECTION_ALL)).toBeInTheDocument();
    expect(screen.getByText(ACC_PROJECTS_TRUNCATED)).toBeInTheDocument();

    // Active project appears once under Pinned (deduplicated out of All projects).
    expect(within(screen.getByRole('dialog')).getAllByText('proj-pinned')).toHaveLength(1);

    // Rows follow 56px min-h-14 list-item geometry with hover-revealed unpinned keep actions.
    const pinnedRow = document.getElementById('acc-manage-projects-row-proj-pinned')!;
    expect(pinnedRow).toHaveClass('min-h-14');
    const pinnedPinWrapper = document.getElementById('acc-manage-projects-pin-proj-pinned')!.parentElement!;
    expect(pinnedPinWrapper.className).not.toContain('opacity-0');
    const suggestedPinWrapper = document.getElementById('acc-manage-projects-pin-proj-suggested')!.parentElement!;
    expect(suggestedPinWrapper.className).toContain('opacity-0');

    // Instant client-side filtering and Use {project} offer when valid project ID is typed.
    const search = document.getElementById('acc-manage-projects-search') as HTMLInputElement;
    fireEvent.change(search, { target: { value: 'custom-team-99' } });
    expect(screen.getByText(ADK_CLOUD_PROJECT_USE.replace('{project}', 'custom-team-99'))).toBeInTheDocument();
    expect(screen.queryByText('Other Cloud')).toBeNull();

    // Debounced hub search fires after 250ms.
    await waitFor(() => expect(listProjects).toHaveBeenCalledWith('custom-team-99'), { timeout: 1500 });
  });

  it('pins and unpins without closing, then switches project, closes dialog, and shows toast', async () => {
    const base = await fixtureSession();
    const toastSpy = vi.spyOn(toast, 'show').mockImplementation(() => 1);
    let activeProjects = ['proj-alpha'];
    let pinnedProjects: string[] = [];
    const makeSession = () => ({
      ...base,
      host: 'local' as const,
      signed_in: true,
      credential_source: 'adc_user' as const,
      email: 'dev@example.com',
      catalog_projects: activeProjects,
      pinned_projects: pinnedProjects,
    });
    const setProjects = vi.fn(async (input: { projects?: string[]; pinnedProjects?: string[] }) => {
      if (input.projects !== undefined) activeProjects = input.projects;
      if (input.pinnedProjects !== undefined) pinnedProjects = input.pinnedProjects;
      return makeSession();
    });
    const client = createFakeHubClient({
      getSession: async () => makeSession(),
      listProjects: async (query = '') => ({
        schema: 'hub-projects/v1',
        query,
        truncated: false,
        projects: [
          { project_id: 'proj-alpha', name: 'Alpha', saved: activeProjects.includes('proj-alpha') },
          { project_id: 'proj-beta', name: 'Beta', saved: activeProjects.includes('proj-beta') },
        ],
        notes: [],
      }),
      setProjects,
    });

    openProjectPicker();
    renderDialog(client);

    const pinBtn = await screen.findByRole('button', { name: accProjectsPinAria('proj-beta') });
    expect(document.getElementById('acc-manage-projects-row-proj-alpha')!.closest('li')).toHaveClass('acc-line-below');
    expect(document.getElementById('acc-manage-projects-row-proj-beta')!.closest('li')).not.toHaveClass('acc-line-below');
    fireEvent.click(pinBtn);
    await waitFor(() => expect(setProjects).toHaveBeenCalledWith({ pinnedProjects: ['proj-beta'] }));
    await waitFor(() => expect(screen.getByTestId('pinned-probe').textContent).toBe('proj-beta'));
    expect(screen.getByRole('button', { name: accProjectsUnpinAria('proj-beta') })).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    fireEvent.click(document.getElementById('acc-manage-projects-row-proj-beta')!);
    await waitFor(() => expect(setProjects).toHaveBeenCalledWith({ projects: ['proj-beta'] }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(toastSpy).toHaveBeenCalledWith(accProjectSwitched('proj-beta'));
  });

  it('persists remote pins via webStorage when remote hub refuses writes (403)', async () => {
    const base = await fixtureSession();
    const toastSpy = vi.spyOn(toast, 'show').mockImplementation(() => 1);
    const setProjects = vi.fn(async () => {
      throw new HubError('read only', 403, 'forbidden');
    });
    const client = createFakeHubClient({
      getSession: async () => ({
        ...base,
        host: 'remote',
        signed_in: true,
        credential_source: 'iap_user',
        email: 'dev@example.com',
        catalog_projects: ['corp-alpha'],
      }),
      listProjects: async (query = '') => ({
        schema: 'hub-projects/v1',
        query,
        truncated: false,
        projects: [
          { project_id: 'corp-alpha', name: 'Corp Alpha', saved: true },
          { project_id: 'corp-beta', name: 'Corp Beta', saved: false },
        ],
        notes: [],
      }),
      setProjects,
    });

    openProjectPicker();
    renderDialog(client);

    fireEvent.click(await screen.findByRole('button', { name: accProjectsPinAria('corp-beta') }));
    await waitFor(() => expect(screen.getByTestId('pinned-probe').textContent).toBe('corp-beta'));

    fireEvent.click(document.getElementById('acc-manage-projects-row-corp-beta')!);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(toastSpy).toHaveBeenCalledWith(accProjectSwitched('corp-beta'));
  });

  it('shows local ADC login instructions and recovers on Check again', async () => {
    const base = await fixtureSession();
    let authed = false;
    const getSession = vi.fn(async () => ({
      ...base,
      host: 'local' as const,
      signed_in: authed,
      credential_source: authed ? ('adc_user' as const) : ('adc_missing' as const),
      email: authed ? 'dev@example.com' : undefined,
      catalog_projects: [],
    }));
    const client = createFakeHubClient({
      getSession,
      listProjects: async () => ({
        schema: 'hub-projects/v1',
        query: '',
        truncated: false,
        projects: [{ project_id: 'proj-ready', name: 'Ready', saved: false }],
        notes: [],
      }),
    });

    openProjectPicker();
    renderDialog(client);

    await waitFor(() => expect(document.getElementById('acc-manage-projects-auth-error')).not.toBeNull());
    expect(document.getElementById('acc-manage-projects-login')?.textContent).toContain('gcloud auth application-default login');

    authed = true;
    fireEvent.click(screen.getByRole('button', { name: ADK_CLOUD_CHECK_AGAIN }));
    await waitFor(() => expect(getSession).toHaveBeenCalledWith(undefined, { refresh: true }));
    expect(await screen.findByText('Ready')).toBeInTheDocument();
  });
});
