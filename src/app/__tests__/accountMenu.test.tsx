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
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { ThemeProvider } from '../../contexts/ThemeContext.tsx';
import { UiStateProvider } from '../../contexts/UiStateContext.tsx';
import { PlatformQueryProvider, type HubClient } from '../../platform/query/index.ts';
import { clearCloudSelection } from '../../platform/cloud/cloudStatus.ts';
import { ManageProjectsHost } from '../../platform/cloud/ManageProjectsDialog.tsx';
import { resetRemotePinnedProjects } from '../../platform/cloud/pinnedProjects.ts';
import { resetProjectPickerStore } from '../../platform/cloud/projectPickerStore.ts';
import { createFakeHubClient } from '../../hub/testing/index.ts';
import { fixtureSession } from '../../hub/fixtureSeed.ts';
import { createFixtureSourcesDoc, setSourcesTransport, type SourceStatusDoc } from '../../features/sources/index.ts';
import { toast } from '../../sdk/patterns/toast/toastStore.ts';
import { ACC_NAV_ACCOUNT_ID, TopBarEnd } from '../TopBarEnd.tsx';
import {
  ACC_MANAGE_PROJECTS,
  ACC_SOURCES_ACCOUNT_MENU_ALL_READY,
  ACC_SOURCES_ACCOUNT_MENU_NOT_CONNECTED,
  ACC_SOURCES_PAGE_TITLE,
  ADK_CLOUD_CONNECT,
  ADK_CLOUD_NOT_CONNECTED,
  accProjectSwitched,
  accSourcesAccountMenuNeedsSetup,
} from '../../copy.ts';

const LocationProbe: React.FC = () => {
  const loc = useLocation();
  return <output data-testid="loc">{loc.pathname}</output>;
};

const renderTopBar = (client: HubClient) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <PlatformQueryProvider client={client} queryClient={qc}>
      <ThemeProvider>
        <UiStateProvider>
          <MemoryRouter initialEntries={['/']}>
            <TopBarEnd />
            <ManageProjectsHost />
            <LocationProbe />
          </MemoryRouter>
        </UiStateProvider>
      </ThemeProvider>
    </PlatformQueryProvider>,
  );
};

describe('AccountMenu in TopBarEnd', () => {
  afterEach(() => {
    cleanup();
    setSourcesTransport(null);
    clearCloudSelection();
    resetRemotePinnedProjects();
    resetProjectPickerStore();
    vi.restoreAllMocks();
  });

  it('shows 32px header avatar, pinned quick-switch rows, Manage projects, and Data sources without Disconnect', async () => {
    const base = await fixtureSession();
    const doc = createFixtureSourcesDoc();
    const toastSpy = vi.spyOn(toast, 'show').mockImplementation(() => 1);
    let activeProjects = ['agents-cli-demo'];
    const setProjects = vi.fn(async ({ projects }: { projects?: string[] }) => {
      activeProjects = projects ?? [];
      return {
        ...base,
        host: 'local' as const,
        signed_in: true,
        credential_source: 'adc_user' as const,
        email: 'dev@example.com',
        catalog_projects: activeProjects,
        pinned_projects: ['agents-cli-demo', 'proj-beta', 'proj-gamma', 'proj-delta'],
      };
    });
    setSourcesTransport({
      getSources: vi.fn(async () => doc),
      startSourceSetup: vi.fn(async () => ({ job_id: 'j1' })),
      async *streamJobEvents() {},
      cancelJob: vi.fn(async () => undefined),
    });

    const client = createFakeHubClient({
      getSession: async () => ({
        ...base,
        host: 'local',
        signed_in: true,
        credential_source: 'adc_user',
        email: 'dev@example.com',
        catalog_projects: activeProjects,
        pinned_projects: ['agents-cli-demo', 'proj-beta', 'proj-gamma', 'proj-delta'],
      }),
      setProjects,
    });

    renderTopBar(client);
    const trigger = document.getElementById(ACC_NAV_ACCOUNT_ID)!;
    expect(trigger.getAttribute('aria-haspopup')).toBe('menu');

    await waitFor(() => expect(trigger.querySelector('[data-acc-account-avatar]')).toBeTruthy());
    fireEvent.click(trigger);

    const header = document.getElementById('acc-account-menu-header')!;
    expect(header).toBeTruthy();
    expect(header.querySelector('[style*="width: 32px"]')).toBeTruthy();
    expect(await screen.findByText('dev@example.com')).toBeInTheDocument();
    expect(header.textContent).toContain('agents-cli-demo');
    expect(header.textContent).not.toContain('us-east1');
    expect(await screen.findByText(accSourcesAccountMenuNeedsSetup(2))).toBeInTheDocument();
    expect(document.getElementById('acc-account-menu-disconnect')).toBeNull();

    // Up to 3 pinned projects appear for quick-switch; 4th stays inside Manage projects.
    expect(document.getElementById('acc-account-menu-pin-agents-cli-demo')).toBeTruthy();
    expect(document.getElementById('acc-account-menu-pin-proj-beta')).toBeTruthy();
    expect(document.getElementById('acc-account-menu-pin-proj-gamma')).toBeTruthy();
    expect(document.getElementById('acc-account-menu-pin-proj-delta')).toBeNull();

    // Quick-switch via pinned row updates the active project and notifies via toast.
    fireEvent.click(document.getElementById('acc-account-menu-pin-proj-beta')!);
    await waitFor(() => expect(setProjects).toHaveBeenCalledWith({ projects: ['proj-beta'] }));
    await waitFor(() => expect(toastSpy).toHaveBeenCalledWith(accProjectSwitched('proj-beta')));

    // Manage projects opens the in-place dialog without leaving the current page.
    fireEvent.click(trigger);
    const manageProjectsItem = document.getElementById('acc-account-menu-projects')!;
    expect(manageProjectsItem.textContent).toContain(ACC_MANAGE_PROJECTS);
    expect(manageProjectsItem.textContent).not.toContain('agents-cli-demo');
    expect(manageProjectsItem.textContent).not.toContain('proj-beta');
    fireEvent.click(manageProjectsItem);
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    fireEvent.click(document.getElementById('acc-manage-projects-done')!);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByTestId('loc').textContent).toBe('/');

    // Data sources still navigates to /sources.
    fireEvent.click(trigger);
    fireEvent.click(document.getElementById('acc-account-menu-sources')!);
    await waitFor(() => expect(screen.getByTestId('loc').textContent).toBe('/sources'));
  });

  it('shows All ready when every data source is ready', async () => {
    const base = await fixtureSession();
    const allReady: SourceStatusDoc = {
      ...createFixtureSourcesDoc(),
      sources: createFixtureSourcesDoc().sources.map((s) => ({ ...s, status: 'ready' })),
    };
    setSourcesTransport({
      getSources: vi.fn(async () => allReady),
      startSourceSetup: vi.fn(async () => ({ job_id: 'j1' })),
      async *streamJobEvents() {},
      cancelJob: vi.fn(async () => undefined),
    });
    const client = createFakeHubClient({
      getSession: async () => ({
        ...base,
        host: 'local',
        signed_in: true,
        credential_source: 'adc_user',
        email: 'dev@example.com',
        catalog_projects: ['agents-cli-demo'],
      }),
    });

    renderTopBar(client);
    const trigger = document.getElementById(ACC_NAV_ACCOUNT_ID)!;
    await waitFor(() => expect(trigger.querySelector('[data-acc-account-avatar]')).toBeTruthy());
    fireEvent.click(trigger);

    expect(await screen.findByText(ACC_SOURCES_ACCOUNT_MENU_ALL_READY)).toBeInTheDocument();
  });

  it('shows Not connected status when local ADC is missing', async () => {
    const base = await fixtureSession();
    const client = createFakeHubClient({
      getSession: async () => ({
        ...base,
        host: 'local',
        signed_in: false,
        credential_source: 'adc_missing',
        email: undefined,
        catalog_projects: [],
      }),
    });

    renderTopBar(client);
    const trigger = document.getElementById(ACC_NAV_ACCOUNT_ID)!;
    await waitFor(() => expect(trigger.querySelector('[data-cloud-mark="not-connected"]')).toBeTruthy());
    fireEvent.click(trigger);

    expect(await screen.findByText(ADK_CLOUD_CONNECT)).toBeInTheDocument();
    expect(document.getElementById('acc-account-menu-header')?.textContent).toContain(ADK_CLOUD_NOT_CONNECTED);
    expect(screen.getByText(ACC_MANAGE_PROJECTS)).toBeInTheDocument();
    expect(document.getElementById('acc-account-menu-projects')?.textContent).toContain(ACC_SOURCES_ACCOUNT_MENU_NOT_CONNECTED);
    expect(screen.getByText(ACC_SOURCES_PAGE_TITLE)).toBeInTheDocument();
    expect(screen.getAllByText(ACC_SOURCES_ACCOUNT_MENU_NOT_CONNECTED).length).toBeGreaterThanOrEqual(2);
    expect(document.getElementById('acc-account-menu-disconnect')).toBeNull();
  });
});
