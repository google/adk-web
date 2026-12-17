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
import { ThemeProvider } from '../../contexts/ThemeContext.tsx';
import { UiStateProvider } from '../../contexts/UiStateContext.tsx';
import { DeploymentsView } from '../../features/deployments/DeploymentsView.tsx';
import { fixtureSession } from '../../hub/fixtureSeed.ts';
import { clearAgentsListCache, clearHubSessionCache, type HubSession } from '../../hub/index.ts';
import { createFakeHubClient } from '../../hub/testing/index.ts';
import { clearCloudSelection } from '../../platform/cloud/cloudStatus.ts';
import { ManageProjectsHost } from '../../platform/cloud/ManageProjectsDialog.tsx';
import { resetProjectPickerStore } from '../../platform/cloud/projectPickerStore.ts';
import { PlatformQueryProvider } from '../../platform/query/index.ts';
import { resetCapabilitiesForTests } from '../../platform/shared/capabilitiesStore.ts';
import { ACC_NAV_ACCOUNT_ID, TopBarEnd } from '../TopBarEnd.tsx';
import { ADK_CLOUD_CHECK_AGAIN, ADK_PAGE_DISCONNECTED_TITLE } from '../../copy.ts';

describe('DeploymentsView + TopBarEnd cloud login sync', () => {
  afterEach(() => {
    cleanup();
    clearAgentsListCache();
    clearCloudSelection();
    clearHubSessionCache();
    resetProjectPickerStore();
    resetCapabilitiesForTests();
    vi.restoreAllMocks();
  });

  it('updates both TopBarEnd and DeploymentsView in place after auth recovery and project selection', async () => {
    const base = await fixtureSession();
    let authed = false;
    let activeProjects: string[] = [];

    const makeSession = (): HubSession => ({
      ...base,
      host: 'local',
      signed_in: authed,
      credential_source: authed ? 'adc_user' : 'adc_missing',
      email: authed ? 'dev@example.com' : undefined,
      catalog_projects: activeProjects,
    });

    const hub = createFakeHubClient({
      getSession: async () => makeSession(),
      listProjects: async () => ({
        schema: 'hub-projects/v1',
        query: '',
        truncated: false,
        projects: [{ project_id: 'prod-proj', name: 'Prod Project', saved: activeProjects.includes('prod-proj') }],
        notes: [],
      }),
      setProjects: async ({ projects }) => {
        activeProjects = projects ?? [];
        return makeSession();
      },
      listAgents: async () => ({
        schema: 'agents-list/v1',
        rows:
          activeProjects.length > 0
            ? [
                {
                  agent: 'billing_assistant',
                  target: 'cloud_run',
                  where: 'projects/prod-proj/locations/us-central1/services/billing-assistant',
                  state: 'ready',
                  you_can: ['view'],
                  stage: 'Prod',
                  env: 'prod',
                  project: 'prod-proj',
                  region: 'us-central1',
                },
              ]
            : [],
      }),
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <PlatformQueryProvider client={hub} queryClient={qc}>
        <ThemeProvider>
          <UiStateProvider>
            <MemoryRouter initialEntries={['/agents/billing_assistant/deployments']}>
              <TopBarEnd />
              <DeploymentsView />
              <ManageProjectsHost />
            </MemoryRouter>
          </UiStateProvider>
        </ThemeProvider>
      </PlatformQueryProvider>,
    );

    await waitFor(() => expect(document.getElementById('adk-deployments-disconnected')).toBeTruthy());
    const accountBtn = document.getElementById(ACC_NAV_ACCOUNT_ID)!;
    expect(accountBtn.querySelector('[data-cloud-mark="not-connected"]')).toBeTruthy();

    const disconnected = document.getElementById('adk-deployments-disconnected')!;
    fireEvent.click(within(disconnected).getByRole('button', { name: ADK_PAGE_DISCONNECTED_TITLE }));
    await waitFor(() => expect(document.getElementById('acc-manage-projects-auth-error')).toBeTruthy());

    authed = true;
    fireEvent.click(screen.getByRole('button', { name: ADK_CLOUD_CHECK_AGAIN }));
    fireEvent.click(await screen.findByText('Prod Project'));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(document.getElementById('adk-deployments-list-table')).toBeTruthy());
    expect(document.getElementById('adk-deployments-disconnected')).toBeNull();
    expect(accountBtn.querySelector('[data-acc-account-avatar]')).toBeTruthy();
  });
});
