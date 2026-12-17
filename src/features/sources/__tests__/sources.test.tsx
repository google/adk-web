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
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import type { JobEvent } from '../../../hub/index.ts';
import { createFakeHubClient } from '../../../hub/testing/index.ts';
import { fixtureSession } from '../../../hub/fixtureSeed.ts';
import { clearCloudSelection } from '../../../platform/cloud/cloudStatus.ts';
import { ManageProjectsHost } from '../../../platform/cloud/ManageProjectsDialog.tsx';
import { resetRemotePinnedProjects } from '../../../platform/cloud/pinnedProjects.ts';
import { resetProjectPickerStore } from '../../../platform/cloud/projectPickerStore.ts';
import { useHubAgents } from '../../../platform/fleet/useHubAgents.ts';
import { renderOperate, resetOperateBackend } from '../../../platform/shared/__tests__/operateFixture.tsx';
import { resetAccModeForTests, setAccMode } from '../../../platform/shared/mode.ts';
import { setSessionReadOnly } from '../../../platform/shared/readOnlyStore.ts';
import {
  DataSourcesPage,
  SourceSetupDialog,
  createFixtureSourcesDoc,
  setSourcesTransport,
  type SourceStatusDoc,
  type SourceStatusEntry,
  type SourcesTransport,
} from '../index.ts';
import {
  ACC_CLOUD_UNREACHABLE,
  ACC_MANAGE_PROJECTS,
  ACC_PROJECTS_NONE_SELECTED,
  ADK_CLOUD_CHECK_AGAIN,
  BUTTON_TRY_AGAIN,
} from '../../../copy.ts';
import {
  ACC_SOURCES_CHECK_AGAIN,
  ACC_SOURCES_HOW_TO_SET_UP,
  ACC_SOURCES_JOB_SUCCEEDED,
  ACC_SOURCES_MISSING,
  ACC_SOURCES_OPEN_CONSOLE,
  ACC_SOURCES_PAGE_LEAD,
  ACC_SOURCES_PAGE_TITLE,
  ACC_SOURCES_READ_DOCS,
  ACC_SOURCES_RUN_SETUP,
  ACC_SOURCES_SET_UP,
  ACC_SOURCES_STATUS_LABELS,
  ACC_SOURCES_VIEW_SETUP,
  ACC_SOURCES_WHO_LABELS,
  accSourcesFeeds,
} from '../../../copy/sources.ts';
import { resetAccHoverForTests } from '../../../ui/shared/calm/hover.ts';

function makeTransport(doc: SourceStatusDoc, overrides: Partial<SourcesTransport> = {}): SourcesTransport {
  return {
    getSources: vi.fn(async () => doc),
    startSourceSetup: vi.fn(async () => ({ job_id: 'source-setup-1' })),
    async *streamJobEvents(): AsyncIterable<JobEvent> {
      yield { offset: 0, type: 'progress', step: 'enable_api', message: 'Enabling API' };
      yield { offset: 1, type: 'job_end', state: 'succeeded', exit_code: 0 };
    },
    cancelJob: vi.fn(async () => undefined),
    ...overrides,
  };
}

const SELF_SERVE_ENTRY: SourceStatusEntry = {
  id: 'cloud_monitoring',
  label: 'Cloud Monitoring',
  category: 'reliability',
  status: 'needs_setup',
  feeds: ['request_rate', 'error_rate', 'alerts'],
  requirements: [
    {
      kind: 'api',
      id: 'monitoring.googleapis.com',
      label: 'Cloud Monitoring API',
      satisfied: false,
      who: 'self',
      self_serve: true,
      cost_note: 'Free to enable; standard quotas apply.',
      how: {
        command: 'gcloud services enable monitoring.googleapis.com --project=p1',
        console_url: 'https://console.cloud.google.com/apis/library/monitoring.googleapis.com?project=p1',
        docs_url: 'https://cloud.google.com/monitoring/api/v3',
      },
    },
  ],
};

const PAID_ADMIN_ENTRY: SourceStatusEntry = {
  id: 'scc',
  label: 'Security Command Center',
  category: 'security',
  status: 'needs_setup',
  feeds: ['security_incidents'],
  requirements: [
    {
      kind: 'tier',
      id: 'scc_premium',
      label: 'Security Command Center Premium tier',
      satisfied: false,
      who: 'project_admin',
      self_serve: false,
      cost_note: 'Premium tier bills pay-as-you-go.',
      how: {
        console_url: 'https://console.cloud.google.com/security/command-center/overview?project=p1',
        docs_url: 'https://cloud.google.com/security-command-center/pricing',
      },
    },
  ],
};

describe('DataSourcesPage and SourceSetupDialog', { timeout: 20_000 }, () => {
  afterEach(() => {
    cleanup();
    setSourcesTransport(null);
    clearCloudSelection();
    resetRemotePinnedProjects();
    resetProjectPickerStore();
    resetOperateBackend();
    resetAccModeForTests();
    resetAccHoverForTests();
    vi.restoreAllMocks();
  });

  it('lists every source as an object card: its name, its readiness dot, its requirements, one CTA', async () => {
    setAccMode('builder');
    const doc = createFixtureSourcesDoc();
    const transport = makeTransport(doc);
    renderOperate('/sources', <DataSourcesPage project="agents-cli-demo" transport={transport} />);

    await waitFor(() => expect(screen.getByText('Cloud Monitoring')).toBeInTheDocument());
    expect(screen.getByText('Security Command Center')).toBeInTheDocument();
    expect(screen.getByText('Cloud Trace API')).toBeInTheDocument();
    expect(transport.getSources).toHaveBeenCalledWith({
      project: 'agents-cli-demo',
      refresh: false,
      signal: expect.any(AbortSignal),
    });
    // The title reads cleanly in Headline L and shows the active project in the header badge; no lead line sits under it.
    expect(document.querySelector('#acc-sources h1')?.textContent).toBe(ACC_SOURCES_PAGE_TITLE);
    expect(document.querySelector('#acc-sources [data-adk-page-scope]')?.textContent).toBe('agents-cli-demo');
    expect(screen.queryByText(ACC_SOURCES_PAGE_LEAD)).toBeNull();
    // Readiness is the corner dot, named in words; the category and the feeds open from the title, never a subtitle.
    const scc = document.getElementById('acc-source-card-scc')!;
    expect(scc.querySelector('[data-object-card-status]')?.getAttribute('aria-label')).toBe(ACC_SOURCES_STATUS_LABELS.needs_setup);
    expect(screen.queryByText('Security')).toBeNull();
    expect(screen.queryByText(/security_incidents/)).toBeNull();
    fireEvent.pointerEnter(scc.querySelector('[data-object-card-summary-trigger]')!, { pointerType: 'mouse' });
    expect(screen.getByText(accSourcesFeeds(['security_incidents', 'threat_findings']))).toBeInTheDocument();
    // One CTA per card: Set up where a free step can run, View setup once ready.
    expect(document.getElementById('acc-source-setup-cloud_trace')?.textContent).toBe(ACC_SOURCES_SET_UP);
    expect(document.getElementById('acc-source-setup-cloud_monitoring')?.textContent).toBe(ACC_SOURCES_VIEW_SETUP);
    expect(document.getElementById('acc-source-setup-scc')?.textContent).toBe(ACC_SOURCES_HOW_TO_SET_UP);
    // Every other button on a card is one of its requirement lines, which open hover cards.
    expect(scc.querySelectorAll('[data-object-card-footer] button')).toHaveLength(1);
    expect(scc.querySelectorAll('button')).toHaveLength(1 + scc.querySelectorAll('[data-object-card-item]').length);
  });

  it('joins the cards as one connected group whose last card fills a short last row', async () => {
    const transport = makeTransport(createFixtureSourcesDoc());
    renderOperate('/sources', <DataSourcesPage project="agents-cli-demo" transport={transport} />);
    await waitFor(() => expect(document.getElementById('acc-sources-list')).not.toBeNull());
    const list = document.getElementById('acc-sources-list')!;
    expect(list.className).toContain('gap-[4px]');
    const cards = [...list.children] as HTMLElement[];
    expect(cards).toHaveLength(4);
    // jsdom measures no width, so all four sit on one row: the outline's corners on its ends, small inside.
    expect(cards[0].className).toContain('rounded-ss-card');
    expect(cards[0].className).toContain('rounded-se-small');
    expect(cards[3].className).toContain('rounded-ee-card');
  });

  it('opens a requirement’s hover card with who acts, its cost and its links', async () => {
    const transport = makeTransport(createFixtureSourcesDoc());
    renderOperate('/sources', <DataSourcesPage project="agents-cli-demo" transport={transport} />);
    await waitFor(() => expect(screen.getByText('Security Command Center Premium tier')).toBeInTheDocument());
    fireEvent.pointerEnter(document.getElementById('acc-source-card-scc-item-tier-scc_premium')!, { pointerType: 'mouse' });
    const card = document.querySelector<HTMLElement>('[data-hovercard="object-item"]')!;
    expect(card.textContent).toContain(ACC_SOURCES_MISSING);
    expect(card.textContent).toContain(ACC_SOURCES_WHO_LABELS.project_admin);
    expect(card.textContent).toContain('Cost: Standard tier is free; Premium tier bills pay-as-you-go or subscription.');
    expect(screen.getByRole('link', { name: ACC_SOURCES_OPEN_CONSOLE })).toHaveAttribute(
      'href',
      'https://console.cloud.google.com/security/command-center/overview?project=agents-cli-demo',
    );
    expect(screen.getByRole('link', { name: ACC_SOURCES_READ_DOCS })).toBeInTheDocument();
  });

  it('shows one-click confirmation and runs setup job for self_serve: true steps', async () => {
    setAccMode('builder');
    const onCheckAgain = vi.fn(async () => undefined);
    const transport = makeTransport(createFixtureSourcesDoc());

    renderOperate(
      '/sources',
      <SourceSetupDialog
        open
        onClose={vi.fn()}
        entry={SELF_SERVE_ENTRY}
        project="p1"
        transport={transport}
        onCheckAgain={onCheckAgain}
      />,
    );

    expect(screen.getByText('Cloud Monitoring API')).toBeInTheDocument();
    expect(screen.getByText('Cost: Free to enable; standard quotas apply.')).toBeInTheDocument();
    const confirmBtn = screen.getByRole('button', { name: ACC_SOURCES_RUN_SETUP });
    fireEvent.click(confirmBtn);

    await waitFor(() => expect(transport.startSourceSetup).toHaveBeenCalledWith('cloud_monitoring', expect.objectContaining({ project: 'p1' })));
    await waitFor(() => expect(screen.getByText(ACC_SOURCES_JOB_SUCCEEDED)).toBeInTheDocument());
    expect(onCheckAgain).toHaveBeenCalledTimes(1);
  });

  it('shows console links, docs links, and Check again without Run setup for paid/admin steps', async () => {
    setAccMode('builder');
    const onCheckAgain = vi.fn(async () => undefined);
    const transport = makeTransport(createFixtureSourcesDoc());

    renderOperate(
      '/monitoring',
      <SourceSetupDialog
        open
        onClose={() => {}}
        entry={PAID_ADMIN_ENTRY}
        project="p1"
        transport={transport}
        onCheckAgain={onCheckAgain}
      />,
    );

    expect(screen.getAllByText(ACC_SOURCES_WHO_LABELS.project_admin).length).toBeGreaterThan(0);
    expect(screen.getByRole('link', { name: ACC_SOURCES_OPEN_CONSOLE })).toHaveAttribute(
      'href',
      'https://console.cloud.google.com/security/command-center/overview?project=p1',
    );
    expect(screen.getByRole('link', { name: ACC_SOURCES_READ_DOCS })).toHaveAttribute(
      'href',
      'https://cloud.google.com/security-command-center/pricing',
    );

    fireEvent.click(screen.getByRole('button', { name: ACC_SOURCES_CHECK_AGAIN }));
    await waitFor(() => expect(onCheckAgain).toHaveBeenCalledTimes(1));

    // Paid/admin steps offer no Confirm & run setup button.
    expect(screen.queryByRole('button', { name: ACC_SOURCES_RUN_SETUP })).not.toBeInTheDocument();
    expect(transport.startSourceSetup).not.toHaveBeenCalled();
  });

  it('offers Run setup for self_serve sources when writable and hides it when Read-only is enabled', () => {
    setAccMode('builder');
    renderOperate('/monitoring', <SourceSetupDialog open onClose={() => {}} entry={SELF_SERVE_ENTRY} project="p1" />);
    expect(screen.getByRole('button', { name: ACC_SOURCES_RUN_SETUP })).toBeInTheDocument();
    cleanup();

    setSessionReadOnly(true);
    renderOperate('/monitoring', <SourceSetupDialog open onClose={() => {}} entry={SELF_SERVE_ENTRY} project="p1" />);
    expect(screen.queryByRole('button', { name: ACC_SOURCES_RUN_SETUP })).not.toBeInTheDocument();
  });

  it('opens Manage projects from CloudConnectionCard, connects cleanly, and loads Data sources', async () => {
    setAccMode('builder');
    const session = await fixtureSession();
    let activeProjects: string[] = [];
    const setProjects = vi.fn(async ({ projects }: { projects?: string[] }) => {
      activeProjects = projects ?? [];
      return {
        ...session,
        host: 'local' as const,
        signed_in: true,
        credential_source: 'adc_user' as const,
        email: 'dev@example.com',
        catalog_projects: activeProjects,
      };
    });
    const client = createFakeHubClient({
      getSession: async () => ({
        ...session,
        host: 'local',
        signed_in: true,
        credential_source: 'adc_user',
        email: 'dev@example.com',
        catalog_projects: activeProjects,
      }),
      listProjects: async (query = '') => ({
        schema: 'hub-projects/v1',
        query,
        truncated: false,
        projects: [{ project_id: 'agents-cli-demo', name: 'Demo', saved: false }],
        notes: [],
      }),
      setProjects,
    });
    const transport = makeTransport(createFixtureSourcesDoc());

    renderOperate(
      '/sources',
      <>
        <DataSourcesPage transport={transport} />
        <ManageProjectsHost />
      </>,
      client,
    );

    await waitFor(() => expect(document.getElementById('acc-sources-cloud-manage')).not.toBeNull());
    // Disconnected: gallery and filter are omitted so there is no competing empty state.
    expect(document.getElementById('acc-sources-list')).toBeNull();
    expect(document.getElementById('acc-sources-filter')).toBeNull();
    expect(transport.getSources).not.toHaveBeenCalled();
    expect(document.getElementById('acc-sources-cloud-project-value')?.textContent).toBe(ACC_PROJECTS_NONE_SELECTED);
    expect(document.getElementById('acc-sources-cloud-disconnect')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: ACC_MANAGE_PROJECTS }));
    const projectOption = await screen.findByText('Demo');
    fireEvent.click(projectOption);

    await waitFor(() => expect(setProjects).toHaveBeenCalledWith({ projects: ['agents-cli-demo'] }));
    await waitFor(() => expect(transport.getSources).toHaveBeenCalled());
    await waitFor(() => expect(document.getElementById('acc-sources-list')).not.toBeNull());
    expect(document.getElementById('acc-sources-cloud-project-value')?.textContent).toBe('agents-cli-demo');
  });

  it('triggers at most one listAgents and one getSession refetch after ManageProjectsDialog connect', async () => {
    setAccMode('builder');
    const session = await fixtureSession();
    let activeProjects: string[] = [];
    const makeSession = () => ({
      ...session,
      host: 'local' as const,
      signed_in: true,
      credential_source: 'adc_user' as const,
      email: 'dev@example.com',
      catalog_projects: activeProjects,
    });
    const getSession = vi.fn(async () => makeSession());
    const listAgents = vi.fn(async () => ({ schema: 'agents-list/v1' as const, rows: [] }));
    const setProjects = vi.fn(async ({ projects }: { projects?: string[] }) => {
      activeProjects = projects ?? [];
      return makeSession();
    });
    const client = createFakeHubClient({
      getSession,
      listAgents,
      listProjects: async (query = '') => ({
        schema: 'hub-projects/v1',
        query,
        truncated: false,
        projects: [{ project_id: 'agents-cli-demo', name: 'Demo', saved: false }],
        notes: [],
      }),
      setProjects,
    });
    const transport = makeTransport(createFixtureSourcesDoc());
    const WithAgents: React.FC = () => {
      useHubAgents({ includeUnlisted: false });
      return (
        <>
          <DataSourcesPage transport={transport} />
          <ManageProjectsHost />
        </>
      );
    };

    renderOperate('/sources', <WithAgents />, client);
    await waitFor(() => expect(document.getElementById('acc-sources-cloud-manage')).not.toBeNull());
    await waitFor(() => expect(listAgents).toHaveBeenCalledTimes(1));
    const sessionsBeforeConnect = getSession.mock.calls.length;
    const agentsBeforeConnect = listAgents.mock.calls.length;

    fireEvent.click(document.getElementById('acc-sources-cloud-manage')!);
    fireEvent.click(await screen.findByText('Demo'));

    await waitFor(() => expect(setProjects).toHaveBeenCalledWith({ projects: ['agents-cli-demo'] }));
    await waitFor(() => expect(transport.getSources).toHaveBeenCalled());
    await waitFor(() => expect(listAgents.mock.calls.length).toBeGreaterThan(agentsBeforeConnect));
    expect(listAgents.mock.calls.length - agentsBeforeConnect).toBe(1);
    // `setProjects` returns the updated HubSession and seeds the session cache directly, avoiding a redundant GET /session.
    expect(getSession.mock.calls.length - sessionsBeforeConnect).toBe(0);
  });

  it('shows local ADC login command and Check again on auth failure', async () => {
    const base = await fixtureSession();
    let authed = false;
    const getSession = vi.fn(async () => ({
      ...base,
      host: 'local' as const,
      signed_in: authed,
      credential_source: authed ? ('adc_user' as const) : ('adc_missing' as const),
      email: authed ? 'dev@example.com' : undefined,
      catalog_projects: authed ? ['agents-cli-demo'] : [],
      notes: authed ? [] : ['No Google Cloud sign-in found. Run gcloud auth application-default login.'],
    }));
    const client = createFakeHubClient({
      getSession,
      listProjects: async (query = '') => ({ schema: 'hub-projects/v1', query, truncated: false, projects: [], notes: [] }),
    });
    const transport = makeTransport(createFixtureSourcesDoc());

    renderOperate('/sources', <DataSourcesPage transport={transport} />, client);

    await waitFor(() => expect(document.getElementById('acc-sources-cloud-auth-error')).not.toBeNull());
    expect(document.getElementById('acc-sources-cloud-login')?.textContent).toContain('gcloud auth application-default login');
    expect(document.getElementById('acc-sources-cloud-manage')).toBeNull();

    authed = true;
    fireEvent.click(screen.getByRole('button', { name: ADK_CLOUD_CHECK_AGAIN }));
    await waitFor(() => expect(getSession).toHaveBeenCalledWith(undefined, { refresh: true }));
    await waitFor(() => expect(document.getElementById('acc-sources-cloud-manage')).not.toBeNull());
  });

  it('shows unreachable error and Try again when hub session fails', async () => {
    const base = await fixtureSession();
    let fail = true;
    const getSession = vi.fn(async () => {
      if (fail) throw new Error('network down');
      return { ...base, host: 'local' as const, signed_in: true, catalog_projects: [] };
    });
    const client = createFakeHubClient({ getSession });

    renderOperate('/sources', <DataSourcesPage transport={makeTransport(createFixtureSourcesDoc())} />, client);

    await waitFor(() => expect(document.getElementById('acc-sources-cloud-error')?.textContent).toContain(ACC_CLOUD_UNREACHABLE));
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: BUTTON_TRY_AGAIN }));
    await waitFor(() => expect(document.getElementById('acc-sources-cloud-manage')).not.toBeNull());
  });
});
