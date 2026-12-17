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
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, useQuery } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { UiStateProvider } from '../../../contexts/UiStateContext.tsx';
import { createFakeHubClient } from '../../../hub/testing/index.ts';
import { fixtureSession } from '../../../hub/fixtureSeed.ts';
import {
  HubError,
  clearHubSessionCache,
  hubClientId,
  hubKeys,
  type HubClient,
  type HubSession,
} from '../../../hub/index.ts';
import { clearCloudSelection } from '../cloudStatus.ts';
import { ManageProjectsHost } from '../ManageProjectsDialog.tsx';
import { openProjectPicker, resetProjectPickerStore } from '../projectPickerStore.ts';
import { useCloudAccount } from '../useCloudAccount.tsx';
import { useCloudStatus } from '../../core/state.ts';
import { invalidateDomains } from '../../query/domainInvalidation.ts';
import { PlatformQueryProvider } from '../../query/index.ts';
import { persistenceStorageKey } from '../../query/queryPersistence.ts';
import { resetCapabilitiesForTests, useCapabilities } from '../../shared/capabilitiesStore.ts';
import { ADK_CLOUD_CHECK_AGAIN } from '../../../copy.ts';

const Probe: React.FC<{ hub: HubClient }> = ({ hub }) => {
  const status = useCloudStatus();
  const account = useCloudAccount();
  const caps = useCapabilities();
  const metrics = useQuery({
    queryKey: hubKeys.fleetMetrics(hubClientId(hub), { range: '7d' }),
    queryFn: () => hub.getFleetMetrics({ range: '7d' }),
  });
  const signals = useQuery({
    queryKey: hubKeys.signals(hubClientId(hub), { view: 'all' }),
    queryFn: () => hub.listSignals({ view: 'all' }),
  });
  const sources = useQuery({
    queryKey: hubKeys.sources(hubClientId(hub), {}),
    queryFn: () => hub.listSources({}),
  });

  return (
    <div>
      <output data-testid="signed-in">{String(Boolean(status.data?.credentialsFound))}</output>
      <output data-testid="connected">{String(Boolean(status.data?.connected))}</output>
      <output data-testid="project">{status.data?.project ?? ''}</output>
      <output data-testid="headline">{account.headline}</output>
      <output data-testid="can-write-cloud">{String(caps.canWriteCloud)}</output>
      <output data-testid="metrics-count">{String(metrics.data?.agents.length ?? 0)}</output>
      <output data-testid="signals-count">{String(signals.data?.signals.length ?? 0)}</output>
      <output data-testid="sources-count">{String(sources.data?.sources.length ?? 0)}</output>
      <button type="button" data-testid="refetch-status" onClick={() => void status.refetch()} />
    </div>
  );
};

function renderHarness(hub: HubClient, queryClient: QueryClient) {
  return render(
    <PlatformQueryProvider client={hub} queryClient={queryClient}>
      <ThemeProvider>
        <UiStateProvider>
          <MemoryRouter initialEntries={['/']}>
            <Probe hub={hub} />
            <ManageProjectsHost />
          </MemoryRouter>
        </UiStateProvider>
      </ThemeProvider>
    </PlatformQueryProvider>,
  );
}

describe('cloudConnectionSync', () => {
  afterEach(() => {
    cleanup();
    clearCloudSelection();
    clearHubSessionCache();
    resetProjectPickerStore();
    resetCapabilitiesForTests();
    window.sessionStorage.clear();
    vi.restoreAllMocks();
  });

  it('recovers auth, picks a project, invalidates cloud domains, and clears persisted snapshots without reload', async () => {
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

    const getSession = vi.fn(async () => makeSession());
    const setProjects = vi.fn(async ({ projects }: { projects?: string[] }) => {
      activeProjects = projects ?? [];
      return makeSession();
    });
    const getFleetMetrics = vi.fn(async () => ({
      schema: 'fleet-metrics/v1' as const,
      range: '7d' as const,
      start: '2026-12-01T00:00:00Z',
      end: '2026-12-08T00:00:00Z',
      agents:
        activeProjects.length > 0
          ? [{ agent: 'bot', values: {} }]
          : [],
      metrics: [],
      notes: [],
    }));
    const listSignals = vi.fn(async () => ({
      schema: 'signals/v1' as const,
      signals:
        activeProjects.length > 0
          ? [
              {
                id: 'sig-1',
                agent: 'bot',
                title: 'Signal',
                reason: 'Check',
                category: 'reliability' as const,
                kind: 'error_rate',
                severity: 'high' as const,
                links: {},
                state: 'open' as const,
                source: 'cloud_monitoring',
                first_seen: '2026-12-01T00:00:00Z',
                last_seen: '2026-12-01T00:00:00Z',
                admitted_to_attention: true,
              },
            ]
          : [],
      sources: [],
      notes: [],
    }));
    const listSources = vi.fn(async () => ({
      schema: 'source-status/v1' as const,
      sources:
        activeProjects.length > 0
          ? [
              {
                id: 'cloud_trace',
                label: 'Cloud Trace',
                kind: 'builtin' as const,
                category: 'reliability' as const,
                status: 'ready' as const,
                feeds: ['traces'],
                requirements: [],
              },
            ]
          : [],
      notes: [],
    }));

    const hub = createFakeHubClient({
      getSession,
      setProjects,
      listProjects: async () => ({
        schema: 'hub-projects/v1',
        query: '',
        truncated: false,
        projects: [{ project_id: 'prod-proj', name: 'Prod Project', saved: false }],
        notes: [],
      }),
      getFleetMetrics,
      listSignals,
      listSources,
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const persistKey = persistenceStorageKey(`http://localhost:${hubClientId(hub)}`);
    window.sessionStorage.setItem(persistKey, JSON.stringify({ savedAt: Date.now(), state: { queries: [] } }));

    openProjectPicker();
    renderHarness(hub, qc);

    await waitFor(() => expect(document.getElementById('acc-manage-projects-auth-error')).not.toBeNull());
    expect(screen.getByTestId('signed-in').textContent).toBe('false');
    expect(screen.getByTestId('connected').textContent).toBe('false');

    const metricsBefore = getFleetMetrics.mock.calls.length;
    const signalsBefore = listSignals.mock.calls.length;
    const sourcesBefore = listSources.mock.calls.length;

    // Simulate user logging in via CLI and clicking Check again.
    authed = true;
    fireEvent.click(screen.getByRole('button', { name: ADK_CLOUD_CHECK_AGAIN }));
    await waitFor(() => expect(getSession).toHaveBeenCalledWith(undefined, { refresh: true }));
    await waitFor(() => expect(screen.getByTestId('signed-in').textContent).toBe('true'));
    expect(screen.getByTestId('headline').textContent).toBe('dev@example.com');
    expect(window.sessionStorage.getItem(persistKey)).toBeNull();

    // Select a project inside the dialog; modal closes and all dependent queries refresh immediately.
    fireEvent.click(await screen.findByText('Prod Project'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    expect(screen.getByTestId('connected').textContent).toBe('true');
    expect(screen.getByTestId('project').textContent).toBe('prod-proj');
    await waitFor(() => expect(screen.getByTestId('metrics-count').textContent).toBe('1'));
    await waitFor(() => expect(screen.getByTestId('signals-count').textContent).toBe('1'));
    await waitFor(() => expect(screen.getByTestId('sources-count').textContent).toBe('1'));
    expect(getFleetMetrics.mock.calls.length).toBeGreaterThan(metricsBefore);
    expect(listSignals.mock.calls.length).toBeGreaterThan(signalsBefore);
    expect(listSources.mock.calls.length).toBeGreaterThan(sourcesBefore);
  });

  it('bypasses the 30s hubKeys.session cache when status.refetch() is called', async () => {
    const base = await fixtureSession();
    let authed = false;
    const getSession = vi.fn(async () => ({
      ...base,
      host: 'local' as const,
      signed_in: authed,
      credential_source: authed ? ('adc_user' as const) : ('adc_missing' as const),
      email: authed ? 'dev@example.com' : undefined,
      catalog_projects: authed ? ['prod-proj'] : [],
    }));
    const hub = createFakeHubClient({ getSession });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    renderHarness(hub, qc);
    await waitFor(() => expect(screen.getByTestId('signed-in').textContent).toBe('false'));
    expect(getSession).toHaveBeenCalledTimes(1);

    authed = true;
    fireEvent.click(screen.getByTestId('refetch-status'));
    await waitFor(() => expect(screen.getByTestId('signed-in').textContent).toBe('true'));
    expect(getSession).toHaveBeenCalledTimes(2);
    expect(getSession).toHaveBeenLastCalledWith(undefined, { refresh: true });
  });

  it('invalidates hubKeys.session so useCloudStatus and useCapabilities update when SSE session domain is invalidated', async () => {
    const base = await fixtureSession();
    let authed = false;
    const getSession = vi.fn(async () => ({
      ...base,
      host: 'local' as const,
      signed_in: authed,
      credential_source: authed ? ('adc_user' as const) : ('adc_missing' as const),
      email: authed ? 'dev@example.com' : undefined,
      catalog_projects: authed ? ['prod-proj'] : [],
      capabilities: { ...base.capabilities, cloud_writes: authed },
    }));
    const hub = createFakeHubClient({ getSession });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    renderHarness(hub, qc);
    await waitFor(() => expect(screen.getByTestId('signed-in').textContent).toBe('false'));
    expect(screen.getByTestId('can-write-cloud').textContent).toBe('false');

    authed = true;
    await act(async () => {
      await invalidateDomains(qc, hub, ['session']);
    });

    await waitFor(() => expect(screen.getByTestId('signed-in').textContent).toBe('true'));
    expect(screen.getByTestId('connected').textContent).toBe('true');
    expect(screen.getByTestId('project').textContent).toBe('prod-proj');
    expect(screen.getByTestId('can-write-cloud').textContent).toBe('true');
  });

  it('updates useCloudStatus reactively via useCloudOverride on HTTP 403 remote project switches', async () => {
    const base = await fixtureSession();
    const hub = createFakeHubClient({
      transport: 'http',
      getSession: async () => ({
        ...base,
        host: 'remote',
        signed_in: true,
        credential_source: 'iap_user',
        email: 'dev@example.com',
        catalog_projects: ['initial-proj'],
        recent_projects: [],
        capabilities: { ...base.capabilities, cloud_writes: false },
      }),
      listProjects: async () => ({
        schema: 'hub-projects/v1',
        query: '',
        truncated: false,
        projects: [
          { project_id: 'initial-proj', name: 'Initial Project', saved: true },
          { project_id: 'remote-proj', name: 'Remote Project', saved: false },
        ],
        notes: [],
      }),
      setProjects: async () => {
        throw new HubError('Read-only remote hub', 403, 'read_only');
      },
    });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    openProjectPicker();
    renderHarness(hub, qc);

    await waitFor(() => expect(screen.getByTestId('project').textContent).toBe('initial-proj'));
    expect(screen.getByTestId('can-write-cloud').textContent).toBe('false');

    fireEvent.click(await screen.findByText('Remote Project'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    await waitFor(() => expect(screen.getByTestId('project').textContent).toBe('remote-proj'));
    expect(screen.getByTestId('connected').textContent).toBe('true');
    expect(screen.getByTestId('can-write-cloud').textContent).toBe('false');
  });
});
