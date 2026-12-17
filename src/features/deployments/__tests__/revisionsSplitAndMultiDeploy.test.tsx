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

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { createFakeHubClient } from '../../../hub/testing/index.ts';
import { clearAgentsListCache, fixtureSession, type AgentRow, type HubClient, type JobEvent } from '../../../hub/index.ts';
import { parseFeedEvent } from '../../../hub/activityFeed.ts';
import { setActivityFeed, type FeedSnapshot } from '../../../hub/activityStore.ts';
import { PlatformQueryProvider } from '../../../platform/query/index.ts';
import { listDeployments, getDeploymentLive, listLogs } from '../../../platform/core/hubMappers.ts';
import { ROUTES } from '../../../routes.ts';
import { DeploymentsView } from '../DeploymentsView.tsx';
import { resetDeployJobsForTests } from '../deployJobStore.ts';
import { ACC_DEP_COPY_IMAGE, ACC_DEP_COPY_SA, ACC_DEP_IMAGE_COPIED, ACC_DEP_REVISIONS_BACK, ACC_DEP_REVISIONS_FILTER_PLACEHOLDER, ACC_DEP_REVISIONS_LOADING, ACC_DEP_REVISIONS_VIEW_LOGS, ACC_DEP_REVISION_NOT_READY, ACC_DEP_REV_IDENTITY_AGENT, ACC_DEP_REV_PENDING, ACC_DEP_REV_RETIRED, ACC_DEP_REV_SORT_DEPLOYED, ACC_DEP_SA_COPIED, ADK_DEPLOY_DIALOG_INGRESS_ALL, ADK_OPERATE_DEPLOY_RUNNING } from '../../../copy.ts';

const SVC_A = 'projects/acme-prod/locations/us-central1/services/my-agent-alpha';
const SVC_B = 'projects/acme-prod/locations/us-central1/services/my-agent-beta';

const MULTI_DEPLOY_ROWS = [
  {
    agent: 'my_agent',
    env: 'dev',
    deployment_id: 'alpha',
    display_name: 'my-agent-alpha',
    target: 'cloud_run',
    where: 'acme-prod / us-central1',
    project: 'acme-prod',
    region: 'us-central1',
    resource: SVC_A,
    state: 'serving',
    state_kind: 'serving',
    you_can: ['view', 'chat'],
    stage: 'Dev',
    tier: 'dev',
    active_revision: 'alpha-00002',
  },
  {
    agent: 'my_agent',
    env: 'dev',
    deployment_id: 'beta',
    display_name: 'my-agent-beta',
    target: 'cloud_run',
    where: 'acme-prod / us-central1',
    project: 'acme-prod',
    region: 'us-central1',
    resource: SVC_B,
    state: 'serving',
    state_kind: 'serving',
    you_can: ['view', 'chat'],
    stage: 'Dev',
    tier: 'dev',
    active_revision: 'beta-00001',
  },
] as unknown as AgentRow[];

const renderAt = (path: string, client = createFakeHubClient()) =>
  render(
    <ThemeProvider>
      <PlatformQueryProvider client={client} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path={`/agents/:app${ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS}`} element={<DeploymentsView />} />
          </Routes>
        </MemoryRouter>
      </PlatformQueryProvider>
    </ThemeProvider>,
  );

describe('Phase 2B: multi-deployment disambiguation, Option A Revisions Split, and reload reattach', () => {
  beforeEach(() => {
    clearAgentsListCache();
    resetDeployJobsForTests();
  });

  afterEach(() => {
    cleanup();
    clearAgentsListCache();
    resetDeployJobsForTests();
    setActivityFeed(undefined);
    vi.restoreAllMocks();
  });

  it('keeps both same-env deployments distinct in the table and forwards resource to operates', async () => {
    const session = await fixtureSession();
    const listRevisions = vi.fn(async (agent: string, opts?: { env?: string; resource?: string }) => ({
      schema: 'revisions/v1' as const,
      agent,
      env: opts?.env ?? 'dev',
      current: opts?.resource === SVC_B ? 'beta-00001' : 'alpha-00002',
      revisions: [
        {
          id: opts?.resource === SVC_B ? 'beta-00001' : 'alpha-00002',
          created: '2026-12-10T10:00:00Z',
          state: 'serving' as const,
        },
      ],
      traffic: [{ revision: opts?.resource === SVC_B ? 'beta-00001' : 'alpha-00002', percent: 100 }],
    }));
    const listLogsSpy = vi.fn(async (agent: string) => ({
      schema: 'deployments-logs/v1' as const,
      agent,
      filter: '',
      consoleUrl: '',
      entries: [],
    }));
    const client = createFakeHubClient({
      getSession: async () => ({ ...session, signed_in: true, catalog_projects: ['acme-prod'] }),
      listAgents: async () => ({ schema: 'agents-list/v1', rows: MULTI_DEPLOY_ROWS, notes: [] }),
      listRevisions,
      listLogs: listLogsSpy,
    });

    const listed = await listDeployments(client, 'my_agent');
    expect(listed.deployments.map((d) => d.id)).toEqual(['my_agent-dev-alpha', 'my_agent-dev-beta']);

    await getDeploymentLive(client, 'my_agent', 'my_agent-dev-beta');
    expect(listRevisions).toHaveBeenCalledWith('my_agent', { env: 'dev', resource: SVC_B });

    await listLogs(client, 'my_agent', 'my_agent-dev-beta', {});
    expect(listLogsSpy).toHaveBeenCalledWith('my_agent', expect.objectContaining({ env: 'dev', resource: SVC_B }));

    renderAt('/agents/my_agent/deployments', client);
    await waitFor(() => expect(document.getElementById('adk-deployment-my_agent-dev-beta')).toBeTruthy());
    expect(document.getElementById('adk-deployment-my_agent-dev-alpha')?.textContent).toContain('my-agent-alpha');
    expect(document.getElementById('adk-deployment-my_agent-dev-beta')?.textContent).toContain('my-agent-beta');
  });

  it('renders Revisions Split master-detail with enriched facts, filter, View logs deep link, and narrow drill-in', async () => {
    const session = await fixtureSession();
    const client = createFakeHubClient({
      getSession: async () => ({ ...session, signed_in: true, catalog_projects: ['acme-prod'] }),
      listAgents: async () => ({ schema: 'agents-list/v1', rows: [MULTI_DEPLOY_ROWS[0]], notes: [] }),
      listRevisions: async () => ({
        schema: 'revisions/v1',
        agent: 'my_agent',
        env: 'dev',
        current: 'alpha-00002',
        revisions: [
          {
            id: 'alpha-00002',
            created: '2026-12-10T10:00:00Z',
            state: 'serving',
            deployed_by: 'alice@example.com',
            cpu: '2',
            memory: '2GiB',
            min_instances: 1,
            max_instances: 20,
            concurrency: 15,
            timeout: '300s',
            port: 8080,
            service_account: 'agent-sa@acme-prod.iam.gserviceaccount.com',
            identity_type: 'agent_identity',
            ingress: 'all',
            framework: 'google-adk',
            image: 'us-central1-docker.pkg.dev/acme-prod/adk/my-agent:v2',
            env_keys: ['LOG_LEVEL', 'MODEL_NAME'],
            secret_keys: ['API_TOKEN'],
          },
          {
            id: 'alpha-00001',
            created: '2026-12-09T10:00:00Z',
            state: 'ready',
            deployed_by: 'bob@example.com',
            cpu: '1',
            memory: '1GiB',
          },
        ],
        traffic: [
          { revision: 'alpha-00002', percent: 80 },
          { revision: 'alpha-00001', percent: 20 },
        ],
      }),
      listLogs: async () => ({
        schema: 'deployments-logs/v1',
        agent: 'my_agent',
        filter: '',
        consoleUrl: '',
        entries: [
          { id: 'l2', timestamp: '2026-12-10T10:01:00Z', severity: 'INFO', log: 'stdout', message: 'rev 2 line', revision: 'alpha-00002' },
          { id: 'l1', timestamp: '2026-12-09T10:01:00Z', severity: 'INFO', log: 'stdout', message: 'rev 1 line', revision: 'alpha-00001' },
        ],
      }),
    });

    renderAt('/agents/my_agent/deployments?deployment=my_agent-dev-alpha', client);
    await waitFor(() => expect(document.getElementById('adk-deployment-my_agent-dev-alpha-revisions-split')).toBeTruthy());

    // Page heading names the service, with literal env in the header tag, and Runtime in the top facts strip.
    expect(document.querySelector('h1')?.textContent).toBe('my-agent-alpha');
    expect(document.getElementById('adk-deployments-tag')?.textContent).toBe('dev');
    expect(document.querySelector('[data-deployment-facts] [data-fact="runtime"]')?.textContent).toBe('Cloud Run');

    const detail = document.querySelector('[data-revision-detail="alpha-00002"]')!;
    expect(detail.querySelector('[data-fact="deployed-by"]')?.textContent).toBe('alice@example.com');
    expect(detail.textContent).toContain('2GiB');
    expect(detail.textContent).toContain('agent-sa@acme-prod.iam.gserviceaccount.com');
    expect(detail.textContent).toContain('LOG_LEVEL');
    expect(detail.textContent).toContain('API_TOKEN');
    expect(detail.textContent).toContain(ACC_DEP_REV_IDENTITY_AGENT);
    expect(detail.textContent).toContain(ADK_DEPLOY_DIALOG_INGRESS_ALL);
    expect(detail.querySelector('[data-revision-detail-title]')).toBeNull();
    expect(detail.querySelector('[data-revision-status]')).toBeNull();
    expect(detail.querySelector('[data-revision-status-pill]')).toBeNull();

    // Detail View logs CTA is text-only, and column headers form a 3-column grid (Revision, Traffic, Deployed).
    const viewLogsBtn = screen.getByRole('button', { name: ACC_DEP_REVISIONS_VIEW_LOGS });
    expect(viewLogsBtn.querySelector('svg, [aria-hidden="true"]')).toBeNull();
    const colsHeader = document.querySelector('[data-revisions-columns]')!;
    expect(colsHeader.children).toHaveLength(3);

    // FactList in the detail pane defaults to vertical hairline-divided rows, while Overview uses inline layout.
    expect(detail.querySelector('dl[data-fact-layout="vertical"]')?.className).toContain('divide-y');
    expect(document.querySelector('[data-deployment-facts]')?.getAttribute('data-fact-layout')).toBe('inline');

    // CopyableValue renders copy buttons for Container image and Service account.
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    fireEvent.click(screen.getByRole('button', { name: ACC_DEP_COPY_IMAGE }));
    expect(writeText).toHaveBeenCalledWith('us-central1-docker.pkg.dev/acme-prod/adk/my-agent:v2');
    expect(screen.getByRole('button', { name: ACC_DEP_IMAGE_COPIED })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: ACC_DEP_COPY_SA }));
    expect(writeText).toHaveBeenCalledWith('agent-sa@acme-prod.iam.gserviceaccount.com');
    expect(screen.getByRole('button', { name: ACC_DEP_SA_COPIED })).toBeTruthy();

    // Filter the list and select older revision alpha-00001
    fireEvent.change(screen.getByPlaceholderText(ACC_DEP_REVISIONS_FILTER_PLACEHOLDER), { target: { value: '00001' } });
    expect(document.getElementById('adk-deployment-my_agent-dev-alpha-revision-alpha-00002')).toBeNull();
    fireEvent.click(document.getElementById('adk-deployment-my_agent-dev-alpha-revision-alpha-00001')!);
    await waitFor(() => expect(document.querySelector('[data-revision-detail="alpha-00001"]')).toBeTruthy());

    // View logs navigates to Logs tab pre-filtered to the chosen revision
    fireEvent.click(screen.getByRole('button', { name: ACC_DEP_REVISIONS_VIEW_LOGS }));
    await waitFor(() => expect(document.querySelector('[data-deployment-tab="logs"]')).toBeTruthy());
    await waitFor(() => {
      const logRows = [...document.querySelectorAll('tr[data-log-row]')].map((el) => el.getAttribute('data-log-row'));
      expect(logRows).toEqual(['l1']);
    });

    // Narrow viewport (< 960px) uses in-place drill-in with Back button
    cleanup();
    const widthSpy = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(640);
    renderAt('/agents/my_agent/deployments?deployment=my_agent-dev-alpha', client);
    await waitFor(() => expect(document.getElementById('adk-deployment-my_agent-dev-alpha-revisions-mobile')).toBeTruthy());
    fireEvent.click(document.getElementById('adk-deployment-my_agent-dev-alpha-revision-alpha-00002')!);
    await waitFor(() => expect(screen.getByRole('button', { name: ACC_DEP_REVISIONS_BACK })).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: ACC_DEP_REVISIONS_BACK }));
    await waitFor(() => expect(document.getElementById('adk-deployment-my_agent-dev-alpha-revisions-filter')).toBeTruthy());
    widthSpy.mockRestore();
  });

  it('parses job_id from activity feed and reattaches deploy job stream across reload even with zero deployments', async () => {
    const parsed = parseFeedEvent({
      id: '1',
      event: 'activity',
      data: JSON.stringify({
        type: 'start',
        invocation_id: 'inv-9',
        job_id: 'deploy-12345',
        command: 'deploy',
        agent: 'fresh_agent',
        ts: '2026-12-11T10:00:00Z',
      }),
    });
    expect(parsed).toMatchObject({ kind: 'start', row: { jobId: 'deploy-12345', agent: 'fresh_agent' } });

    const session = await fixtureSession();
    let releaseStream!: () => void;
    const waitGate = new Promise<void>((r) => {
      releaseStream = r;
    });
    const streamJobEvents = vi.fn(async function* (): AsyncIterable<JobEvent> {
      yield { offset: 0, type: 'log', message: 'Building image...' };
      await waitGate;
      yield { offset: 1, type: 'job_end', state: 'succeeded' };
    });
    const client = createFakeHubClient({
      getSession: async () => ({ ...session, signed_in: true, catalog_projects: ['acme-prod'] }),
      listAgents: async () => ({ schema: 'agents-list/v1', rows: [], notes: [] }),
      streamJobEvents,
    });

    const snapshot: FeedSnapshot = {
      state: 'live',
      rows: [
        {
          id: 'inv-9',
          jobId: 'deploy-12345',
          command: 'deploy',
          commandPath: null,
          repo: null,
          agent: 'fresh_agent',
          extension: null,
          caller: 'hub-ui',
          startedAt: Date.now(),
          status: 'running',
          exitCode: null,
          errorClass: null,
          durationMs: null,
        },
      ],
      focus: null,
      frozen: new Map(),
    };
    setActivityFeed({
      subscribe: () => () => {},
      getSnapshot: () => snapshot,
      start: () => () => {},
    });

    renderAt('/agents/fresh_agent/deployments', client);
    await waitFor(() => expect(document.getElementById('adk-deployments-in-progress')).toBeTruthy());
    expect(document.getElementById('adk-deployments-in-progress')?.textContent).toContain(ADK_OPERATE_DEPLOY_RUNNING);
    expect(streamJobEvents).toHaveBeenCalledTimes(1);
    releaseStream();
  });

  it('shows plain traffic percentages for healthy revisions and inline exception cues for Not ready, Pending, and Retired', async () => {
    const session = await fixtureSession();
    const client = createFakeHubClient({
      getSession: async () => ({ ...session, signed_in: true, catalog_projects: ['acme-prod'] }),
      listAgents: async () => ({ schema: 'agents-list/v1', rows: [MULTI_DEPLOY_ROWS[0]], notes: [] }),
      listRevisions: async () => ({
        schema: 'revisions/v1',
        agent: 'my_agent',
        env: 'dev',
        current: 'alpha-00005',
        revisions: [
          { id: 'alpha-00005', created: '2026-12-13T10:00:00Z', state: 'serving' },
          { id: 'alpha-00004', created: '2026-12-12T10:00:00Z', state: 'pending' },
          { id: 'alpha-00003', created: '2026-12-11T10:00:00Z', state: 'failed' },
          { id: 'alpha-00002', created: '2026-12-10T10:00:00Z', state: 'ready' },
          { id: 'alpha-00001', created: '2026-12-09T10:00:00Z', state: 'retired' },
        ],
        traffic: [{ revision: 'alpha-00005', percent: 100 }],
      }),
    });

    renderAt('/agents/my_agent/deployments?deployment=my_agent-dev-alpha', client);
    await waitFor(() => expect(document.getElementById('adk-deployment-my_agent-dev-alpha-revisions-split')).toBeTruthy());

    const revRows = () =>
      [...document.querySelectorAll<HTMLElement>('[data-revision]')].map((el) => ({
        name: el.getAttribute('data-revision'),
        state: el.getAttribute('data-revision-state'),
        text: el.textContent,
      }));

    expect(revRows().map((r) => [r.name, r.state])).toEqual([
      ['alpha-00005', 'serving'],
      ['alpha-00004', 'pending'],
      ['alpha-00003', 'failed'],
      ['alpha-00002', 'ready'],
      ['alpha-00001', 'retired'],
    ]);
    expect(revRows()[0]?.text).toContain('100%');
    expect(revRows()[1]?.text).toContain(ACC_DEP_REV_PENDING);
    expect(revRows()[2]?.text).toContain(ACC_DEP_REVISION_NOT_READY);
    expect(revRows()[3]?.text).toContain('0%');
    expect(revRows()[4]?.text).toContain(ACC_DEP_REV_RETIRED);

    // Toggle Deployed sort to ascending (oldest first)
    fireEvent.click(screen.getByRole('button', { name: ACC_DEP_REV_SORT_DEPLOYED }));
    expect(revRows().map((r) => r.name)).toEqual(['alpha-00001', 'alpha-00002', 'alpha-00003', 'alpha-00004', 'alpha-00005']);
  });

  it('renders a Revisions loading skeleton while listRevisions is pending and swaps in data when resolved', async () => {
    const session = await fixtureSession();
    type RevisionsPayload = Awaited<ReturnType<HubClient['listRevisions']>>;
    let resolveRevisions!: (value: RevisionsPayload) => void;
    const pendingRevisions = new Promise<RevisionsPayload>((resolve) => {
      resolveRevisions = resolve;
    });
    const client = createFakeHubClient({
      getSession: async () => ({ ...session, signed_in: true, catalog_projects: ['acme-prod'] }),
      listAgents: async () => ({ schema: 'agents-list/v1', rows: [MULTI_DEPLOY_ROWS[0]], notes: [] }),
      listRevisions: () => pendingRevisions,
    });

    renderAt('/agents/my_agent/deployments?deployment=my_agent-dev-alpha', client);
    await waitFor(() => expect(screen.getByRole('status', { name: ACC_DEP_REVISIONS_LOADING })).toBeTruthy());

    resolveRevisions({
      schema: 'revisions/v1',
      agent: 'my_agent',
      env: 'dev',
      current: 'alpha-00002',
      revisions: [{ id: 'alpha-00002', created: '2026-12-10T10:00:00Z', state: 'serving' }],
      traffic: [{ revision: 'alpha-00002', percent: 100 }],
    });
    await waitFor(() => expect(document.getElementById('adk-deployment-my_agent-dev-alpha-revisions-split')).toBeTruthy());
    expect(screen.queryByRole('status', { name: ACC_DEP_REVISIONS_LOADING })).toBeNull();
  });

  it('skips eager /revisions fan-out on DeploymentsTable when list row already carries active_revision and update_time, and prefetches on hover/focus', async () => {
    const session = await fixtureSession();
    const listRevisions = vi.fn(async (agent: string) => ({
      schema: 'revisions/v1' as const,
      agent,
      env: 'dev',
      current: 'alpha-00002',
      revisions: [{ id: 'alpha-00002', created: '2026-12-10T10:00:00Z', state: 'serving' as const }],
      traffic: [{ revision: 'alpha-00002', percent: 100 }],
    }));
    const rowWithMeta = {
      ...MULTI_DEPLOY_ROWS[0],
      update_time: '2026-12-10T10:00:00Z',
    } as unknown as AgentRow;
    const client = createFakeHubClient({
      getSession: async () => ({ ...session, signed_in: true, catalog_projects: ['acme-prod'] }),
      listAgents: async () => ({ schema: 'agents-list/v1', rows: [rowWithMeta], notes: [] }),
      listRevisions,
    });

    renderAt('/agents/my_agent/deployments', client);
    const row = await waitFor(() => {
      const el = document.getElementById('adk-deployment-my_agent-dev-alpha');
      expect(el).toBeTruthy();
      return el!;
    });
    expect(listRevisions).not.toHaveBeenCalled();

    fireEvent.pointerEnter(row);
    await waitFor(() => expect(listRevisions).toHaveBeenCalledTimes(1));
  });
});
