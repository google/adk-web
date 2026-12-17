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

// Deployments: one table of the agent's deployments in promotion order; a row opens that
// deployment's page, titled by the deployment, with Open in Monitoring, Try it and Deploy in its header and Overview ·
// Logs under it (no picker, stepper or second title); `/logs` redirect `?view=logs` opens Logs; an old `view=revisions`
// opens Overview, where Revisions renders inline without opening any side panel; Back returns to the table.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { withHubOverrides } from '../../../hub/index.ts';
import { DeploymentsView } from '../DeploymentsView.tsx';
import { CrumbBack } from '../../../ui/shared/testing/crumbBack.tsx';
import { ACC_BREADCRUMB_BACK_ID } from '../../../ui/shared/tabs/breadcrumbSubview.ts';
import { cardTitleOf, toDeploymentCardRow } from '../deploymentCardsModel.ts';
import {
  deploymentsFor,
  getOperateHubClient,
  renderOperate,
  resetOperateBackend,
  withOperateClient,
  stubOperateBackend,
} from '../../../platform/shared/__tests__/operateFixture.tsx';
import {
  ACC_DEP_OPEN_MONITORING,
  ACC_DEP_TAB_LOGS,
  ACC_DEP_TAB_OVERVIEW,
  ADK_DEP_OPEN_IN_CONSOLE,
  ADK_DEPLOY_TRY,
} from '../../../copy.ts';

const byId = (id: string) => document.getElementById(id);
const rows = () => [...document.querySelectorAll<HTMLElement>('#adk-deployments-list-table [data-deployment-row]')];
const tabs = () => screen.getByRole('tablist', { name: 'Deployment details' });
const checkedTab = () => tabs().querySelector('[aria-selected="true"]')?.textContent;
const title = () => document.querySelector('h1')?.textContent ?? '';
const mine = () => deploymentsFor('billing_assistant').filter((d) => d.matchesApp);
// The hub's rows name each deployment's environment by its id's suffix (`operateFixture`'s agents list).
const titleOf = (id: string) => cardTitleOf(toDeploymentCardRow({ ...mine().find((d) => d.id === id)!, env: id.slice('billing_assistant-'.length) }));

function stubNoDeployments() {
  stubOperateBackend();
  const base = getOperateHubClient();
  withOperateClient(
    withHubOverrides(base, {
      listAgents: async () => ({ schema: 'agents-list/v1', rows: [], notes: [] }),
    }),
  );
}

function stubRevisions() {
  stubOperateBackend();
  const base = getOperateHubClient();
  withOperateClient(
    withHubOverrides(base, {
      listRevisions: async (agent, opts) => ({
        schema: 'revisions/v1',
        agent,
        env: opts?.env ?? 'run',
        current: 'run-00002',
        revisions:
          opts?.env === 'run'
            ? [
                { id: 'run-00002', created: new Date().toISOString(), image: 'us-docker.pkg.dev/p/adk/billing:2', state: 'ready' },
                { id: 'run-00001', created: new Date().toISOString(), image: 'us-docker.pkg.dev/p/adk/billing:1', state: 'ready' },
              ]
            : [],
        traffic:
          opts?.env === 'run'
            ? [
                { revision: 'run-00002', percent: 90 },
                { revision: 'run-00001', percent: 10 },
              ]
            : [],
      }),
    }),
  );
}

afterEach(() => {
  cleanup();
  resetOperateBackend();
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
  window.localStorage.clear();
});

describe('Deployments: the table', () => {
  beforeEach(stubOperateBackend);

  it('draws one row per deployment on one section card, each with its state and a Try it action, and no cards', async () => {
    renderOperate('/agents/billing_assistant/deployments', <DeploymentsView />);
    await waitFor(() => expect(rows().length).toBeGreaterThan(0));
    expect(document.querySelector('[data-deployment-card]')).toBeNull();
    expect(byId('adk-deployments-list-card')!.hasAttribute('data-section-card')).toBe(true);
    expect(rows().map((r) => r.getAttribute('data-deployment-row')).sort()).toEqual(mine().map((d) => d.id).sort());
    for (const row of rows()) {
      expect(byId(`${row.id}-logs`)!.getAttribute('aria-label')).toBe(ACC_DEP_TAB_LOGS);
      expect(byId(`${row.id}-try`)!.getAttribute('aria-label')).toBe(ADK_DEPLOY_TRY);
      // Each row is its own row group, so a spot link lands its fill on the row.
      expect(row.parentElement!.tagName).toBe('TBODY');
    }
    const heads = [...document.querySelectorAll('#adk-deployments-list-table thead th')].map((th) => th.getAttribute('data-col'));
    expect(heads).toEqual(['deployment', 'status', 'runtime', 'region', 'revision', 'last', 'actions']);
    expect(byId('adk-deployments-new')!.textContent).toBe('Deploy');
  });

  it('a click on a row opens the deployment on Overview, titled by it; Back returns to the table', async () => {
    renderOperate(
      '/agents/billing_assistant/deployments',
      <>
        <DeploymentsView />
        <CrumbBack />
      </>,
    );
    await waitFor(() => expect(byId('adk-deployment-billing_assistant-run')).toBeTruthy());
    fireEvent.click(byId('adk-deployment-billing_assistant-run')!.querySelector('td')!);
    await waitFor(() => expect(byId('adk-deployment-canvas')).toBeTruthy());
    expect(byId('adk-deployments-list-card')).toBeNull();
    expect(title()).toBe(titleOf('billing_assistant-run'));
    expect(checkedTab()).toBe(ACC_DEP_TAB_OVERVIEW);
    expect(document.querySelector('[data-deployment-facts]')).toBeTruthy();
    fireEvent.click(byId(ACC_BREADCRUMB_BACK_ID)!);
    await waitFor(() => expect(byId('adk-deployments-list-card')).toBeTruthy());
    expect(byId('adk-deployment-canvas')).toBeNull();
  });

  it('Enter on a focused row opens it; a click on Try it stays on the table', async () => {
    renderOperate('/agents/billing_assistant/deployments', <DeploymentsView />);
    await waitFor(() => expect(byId('adk-deployment-billing_assistant-engine-try')).toBeTruthy());
    fireEvent.click(byId('adk-deployment-billing_assistant-engine-try')!);
    expect(byId('adk-deployment-canvas')).toBeNull();
    const row = byId('adk-deployment-billing_assistant-engine')!;
    fireEvent.keyDown(row, { key: 'Enter' });
    await waitFor(() => expect(byId('adk-deployment-canvas')).toBeTruthy());
    expect(title()).toBe(titleOf('billing_assistant-engine'));
  });

  it('1-click Logs action on a row opens that deployment directly on the Logs tab, even when failed', async () => {
    const base = getOperateHubClient();
    withOperateClient(
      withHubOverrides(base, {
        listAgents: async () => ({
          schema: 'agents-list/v1',
          rows: [
            {
              agent: 'billing_assistant',
              env: 'prod',
              target: 'cloud_run',
              where: 'projects/acme/locations/us-central1/services/billing-prod',
              project: 'acme',
              state: 'failed',
              state_kind: 'failed',
              you_can: ['view'],
              stage: 'Prod',
            },
          ],
          notes: [],
        }),
      }),
    );
    renderOperate('/agents/billing_assistant/deployments', <DeploymentsView />);
    const logsBtn = await waitFor(() => {
      const btn = byId('adk-deployment-billing_assistant-prod-logs') as HTMLButtonElement | null;
      expect(btn).toBeTruthy();
      return btn!;
    });
    expect(logsBtn.disabled).toBe(false);
    expect((byId('adk-deployment-billing_assistant-prod-try') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(logsBtn);
    await waitFor(() => expect(document.querySelector('[data-deployment-tab="logs"]')).toBeTruthy());
    expect(checkedTab()).toBe(ACC_DEP_TAB_LOGS);
  });
});

describe('Deployments: a deployment’s page', () => {
  beforeEach(stubRevisions);

  it('holds Open in Monitoring, Try it and Deploy in the header, Overview and Logs under the title, and no picker or stepper', async () => {
    renderOperate('/agents/billing_assistant/deployments?deployment=billing_assistant-run', <DeploymentsView />);
    await waitFor(() => expect(byId('adk-deployment-canvas')).toBeTruthy());
    expect(byId('adk-deployments-monitoring')!.getAttribute('aria-label')).toBe(ACC_DEP_OPEN_MONITORING);
    expect(byId('adk-deployments-try')!.textContent).toBe(ADK_DEPLOY_TRY);
    expect(byId('adk-deployments-new')!.textContent).toBe('Deploy');
    expect([...tabs().querySelectorAll('[role="tab"]')].map((t) => t.textContent)).toEqual([
      ACC_DEP_TAB_OVERVIEW,
      ACC_DEP_TAB_LOGS,
    ]);
    for (const gone of ['adk-deployment-canvas-picker', 'adk-deployment-canvas-next', 'adk-deployment-canvas-prev', 'adk-deployment-canvas-position']) expect(byId(gone)).toBeNull();
  });

  it('deep links open a tab: plain and legacy view=revisions on Overview, view=logs on Logs (even without deployment)', async () => {
    renderOperate('/agents/billing_assistant/deployments?deployment=billing_assistant-run', <DeploymentsView />);
    await waitFor(() => expect(byId('adk-deployment-canvas')).toBeTruthy());
    expect(checkedTab()).toBe(ACC_DEP_TAB_OVERVIEW);
    cleanup();
    renderOperate('/agents/billing_assistant/deployments?view=logs', <DeploymentsView />);
    await waitFor(() => expect(document.querySelector('[data-deployment-tab="logs"]')).toBeTruthy());
    expect(checkedTab()).toBe(ACC_DEP_TAB_LOGS);
    cleanup();
    renderOperate('/agents/billing_assistant/deployments?deployment=billing_assistant-run&view=revisions', <DeploymentsView />);
    await waitFor(() => expect(byId('adk-deployment-billing_assistant-run-revisions')).toBeTruthy());
    expect(checkedTab()).toBe(ACC_DEP_TAB_OVERVIEW);
  });

  it('renders Revisions Split inline on Overview without repeating the active revision fact or opening side overlays', async () => {
    renderOperate('/agents/billing_assistant/deployments?deployment=billing_assistant-run', <DeploymentsView />);
    await waitFor(() => expect(byId('adk-deployment-billing_assistant-run-revisions-split')).toBeTruthy());
    expect(document.querySelector('[data-fact="revision"]')).toBeNull();
    const item = byId('adk-deployment-billing_assistant-run-revision-run-00001')!;
    expect(item.textContent).toContain('10%');
    fireEvent.click(item);
    await waitFor(() => expect(document.querySelector('[data-revision-detail="run-00001"]')).toBeTruthy());
    expect(document.querySelector('aside, [data-acc-panel-body]')).toBeNull();
    expect(document.querySelector('[id$="-revision-panel"]')).toBeNull();
    expect(byId('adk-deployment-canvas')).toBeTruthy();
  });
});

describe('Deployments without deployments', () => {
  beforeEach(stubNoDeployments);

  it('shows the empty state alone, with no table', async () => {
    renderOperate('/agents/gear_advisor/deployments', <DeploymentsView />);
    await waitFor(() => expect(byId('adk-deployments-mine-empty')).toBeTruthy());
    expect(byId('adk-deployments-list-card')).toBeNull();
    expect(document.querySelector('[data-section-card]')).toBeNull();
  });
});

describe('Deployments: live Hub row metadata (#483)', () => {
  it('surfaces active_revision, update_time Last deploy, the live endpoint, and Open in Console on the table and the page', async () => {
    stubOperateBackend();
    const base = getOperateHubClient();
    const runConsole = 'https://console.cloud.google.com/run/detail/us-central1/billing-svc/metrics?project=acme-prod';
    const engineConsole =
      'https://console.cloud.google.com/vertex-ai/agents/agent-engines/locations/us-central1/agent-engines/77?project=acme-prod';
    withOperateClient(
      withHubOverrides(base, {
        listAgents: async () => ({
          schema: 'agents-list/v1',
          rows: [
            {
              agent: 'billing_assistant',
              env: 'prod',
              target: 'cloud_run',
              where: 'projects/acme-prod/locations/us-central1/services/billing-svc',
              project: 'acme-prod',
              state: 'deployed',
              you_can: ['view', 'chat'],
              stage: 'Prod',
              url: 'https://billing-svc.a.run.app',
              console_url: runConsole,
              create_time: '2026-10-01T00:00:00Z',
              update_time: new Date(Date.now() - 15 * 60_000).toISOString(),
              active_revision: 'billing-svc-00007',
            },
            {
              agent: 'billing_assistant',
              env: 'staging',
              target: 'agent_runtime',
              where: 'projects/111/locations/us-central1/reasoningEngines/77',
              project: 'acme-prod',
              state: 'deployed',
              you_can: ['view', 'chat'],
              stage: 'Staging',
              console_url: engineConsole,
              create_time: new Date(Date.now() - 2 * 3600_000).toISOString(),
              active_revision: '3',
            },
          ],
          notes: [],
        }),
        listRevisions: async (agent, opts) => ({
          schema: 'revisions/v1',
          agent,
          env: opts?.env ?? 'prod',
          ...(opts?.env === 'staging' ? { endpoint: 'https://staging-a2a.example.com' } : { endpoint: 'https://billing-svc.a.run.app' }),
          revisions: [],
          traffic: [],
        }),
      }),
    );

    renderOperate('/agents/billing_assistant/deployments', <DeploymentsView />);
    await waitFor(() => expect(byId('adk-deployment-billing_assistant-prod')).toBeTruthy());

    // The table row carries the revision and the last deploy.
    const prodRow = byId('adk-deployment-billing_assistant-prod')!;
    expect(prodRow.querySelector('[data-col="revision"]')?.textContent).toContain('billing-svc-00007');
    expect(prodRow.querySelector('[data-last-deploy]')?.textContent).toContain('15 minutes ago');
    const stagingRow = byId('adk-deployment-billing_assistant-staging')!;
    expect(stagingRow.querySelector('[data-col="revision"]')?.textContent).toContain('3');
    expect(stagingRow.querySelector('[data-last-deploy]')?.textContent).toContain('2 hours ago');

    // The deployment's page: Open in Console is a native link opening the runtime's console in a new tab.
    fireEvent.click(stagingRow.querySelector('td')!);
    await waitFor(() => expect(byId('adk-deployment-canvas')).toBeTruthy());
    const consoleLink = screen.getByRole('link', { name: ADK_DEP_OPEN_IN_CONSOLE });
    expect(consoleLink.getAttribute('href')).toBe(engineConsole);
    expect(consoleLink.getAttribute('target')).toBe('_blank');
    expect(consoleLink.getAttribute('rel')).toBe('noopener noreferrer');
    expect(document.querySelector('[data-deploy-last]')?.textContent).toBe('2 hours ago');
    await waitFor(() =>
      expect(byId('adk-deployment-billing_assistant-staging-overview-facts')?.textContent).toContain('https://staging-a2a.example.com'),
    );
    expect(document.querySelector('[data-fact="revision"]')?.textContent).toBe('3');
    expect(byId('adk-deployment-billing_assistant-staging-revisions-section')).toBeNull();
  });
});
