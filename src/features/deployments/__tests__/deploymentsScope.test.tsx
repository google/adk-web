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

// Deployments lists only the agent in ?app=: its own deployments as table rows, no
// "Rest of project" with other agents and services, one accent action (Deploy, gated by Manager / read-only), light
// playground Try navigation, failed deploy reason in Overview, and AccSpot landings on a row.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { createFakeHubClient } from '../../../hub/testing/index.ts';
import type { AgentRow } from '../../../hub/index.ts';
import { DeploymentsView } from '../DeploymentsView.tsx';
import { AGENTS, deploymentsFor, renderOperate, resetOperateBackend, withOperateClient, stubOperateBackend } from '../../../platform/shared/__tests__/operateFixture.tsx';
import { resetAccModeForTests, setAccMode } from '../../../platform/shared/mode.ts';
import { setSessionReadOnly } from '../../../platform/shared/readOnlyStore.ts';
import { ADK_DEPLOY_STATE_FAILED, ADK_DEPLOY_STATUS_FAILED, ADK_DEPLOY_STATUS_SUCCEEDED } from '../../../copy.ts';

const byId = (id: string) => document.getElementById(id);
const ROWS = '#adk-deployments-list-table [data-deployment-row]';
const LIST = 'adk-deployments-list-card';
const headText = (th: Element) => {
  const copy = th.cloneNode(true) as Element;
  copy.querySelectorAll('[aria-hidden="true"]').forEach((n) => n.remove());
  return copy.textContent?.trim() ?? '';
};

describe('Deployments is one agent only', () => {
  beforeEach(() => {
    stubOperateBackend();
    resetAccModeForTests();
  });
  afterEach(() => {
    cleanup();
    resetOperateBackend();
    resetAccModeForTests();
  });

  for (const app of AGENTS)
    it(`lists only ${app}'s deployments`, async () => {
      renderOperate(`/agents/${app}/deployments`, <DeploymentsView />);
      await waitFor(() => expect(byId(LIST)).toBeTruthy());
      const rows = [...document.querySelectorAll(ROWS)].map((r) => r.id);
      const mine = deploymentsFor(app).filter((d) => d.matchesApp);
      expect(rows.sort()).toEqual(mine.map((d) => `adk-deployment-${d.id}`).sort());
      expect(byId('adk-deployments-rest')).toBeNull();
      expect(document.body.textContent).not.toMatch(new RegExp(AGENTS.filter((a) => a !== app).join('|')));
    });

  it('has one accent action, Deploy, words only (UI kit D-69)', async () => {
    renderOperate('/agents/billing_assistant/deployments', <DeploymentsView />);
    await waitFor(() => expect(byId(LIST)).toBeTruthy());
    expect(byId('adk-deployments-new')!.querySelector('svg, [aria-hidden="true"]')).toBeNull();
    expect(byId('adk-deployments-new')!.textContent).toBe('Deploy');
  });

  it('puts Deploy in the labeled actions and says a deploy in flight over the table, not under the title (#161)', async () => {
    renderOperate('/agents/billing_assistant/deployments', <DeploymentsView />);
    await waitFor(() => expect(byId(LIST)).toBeTruthy());
    expect(byId('adk-deployments-new')!.parentElement!.getAttribute('data-adk-header-slot')).toBe('primary');
    const line = byId('adk-deployments-in-progress')!;
    expect(line.getAttribute('role')).toBe('status');
    expect(document.querySelector('[data-adk-header-controls]')!.contains(line)).toBe(false);
    expect(line.compareDocumentPosition(byId(LIST)!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('hides Deploy button in Manager mode via ?mode=manager and legacy ?mode=admin query parameters (#186)', async () => {
    for (const q of ['mode=manager', 'mode=admin']) {
      renderOperate(`/agents/billing_assistant/deployments?${q}`, <DeploymentsView />);
      await waitFor(() => expect(byId(LIST)).toBeTruthy());
      expect(byId('adk-deployments-new')).toBeNull();
      cleanup();
    }
  });

  it('hides Deploy button in Manager mode when Read-only is enabled (#186)', async () => {
    setAccMode('manager');
    setSessionReadOnly(true);
    renderOperate('/agents/billing_assistant/deployments', <DeploymentsView />);
    await waitFor(() => expect(byId(LIST)).toBeTruthy());
    expect(byId('adk-deployments-new')).toBeNull();
  });

  it('hides Deploy action in empty state in Manager mode and offers Clear filter (#186, `[empty states]`)', async () => {
    renderOperate('/agents/customer_service/deployments?mode=manager', <DeploymentsView />);
    await waitFor(() => expect(byId('adk-deployments-mine-empty')).toBeTruthy());
    expect(screen.queryByRole('button', { name: 'Deploy' })).toBeNull();
    expect(byId('adk-deployments-mine-empty-action')?.textContent).toBe('Clear filter');
  });

  it('opens Talk to a deployed agent from a row’s Try it, as on the prototype', async () => {
    renderOperate('/agents/billing_assistant/deployments', <DeploymentsView />);
    await waitFor(() => expect(byId('adk-deployment-billing_assistant-run-try')).toBeTruthy());
    fireEvent.click(byId('adk-deployment-billing_assistant-run-try')!);
    await waitFor(() => expect(byId('adk-try')).toBeTruthy());
  });

  it('a deployments:prod link lands on the Production row: the fill alone, no callout', async () => {
    renderOperate('/agents/billing_assistant/deployments?spot=deployments:prod', <DeploymentsView />);
    await waitFor(() => expect(document.querySelector('[data-acc-spot~="deployments:prod"][data-acc-spot-landed]')).toBeTruthy());
    const spot = document.querySelector('[data-acc-spot~="deployments:prod"]')!;
    expect(spot.tagName).toBe('TBODY');
    expect(spot.querySelectorAll('[data-deployment-row]')).toHaveLength(1);
    expect(document.querySelector('[data-acc-spot-callout]')).toBeNull();
    cleanup();
  });
});

describe('a failed deploy’s reason lives in the opened Overview details', () => {
  const MESSAGE = "Revision 'sa-run-00001' is not ready and cannot serve traffic.";
  const OLDER_MESSAGE = 'Build failed: pip could not resolve google-adk==2.11.0.';
  const entry = (deploymentId: string, status: 'failed' | 'succeeded', startedAt: string, message: string | null, commit = '70c4d2b') => ({
    target: 'cloud_run' as const,
    region: 'us-central1',
    status,
    startedAt,
    finishedAt: new Date(Date.parse(startedAt) + 180_000).toISOString(),
    message,
    source: { commit, uncommitted: 0 },
    deploymentId,
  });

  beforeEach(() => {
    const history = [
      entry('sa-run', 'failed', '2026-11-09T19:29:19.000Z', MESSAGE),
      entry('sa-run', 'failed', '2026-11-08T09:10:00.000Z', OLDER_MESSAGE, '3f2a1b0'),
      entry('sa-engine', 'succeeded', '2026-11-07T20:27:19.000Z', null),
    ];
    const rows = [
      {
        agent: 'support_agent',
        env: 'dev',
        target: 'cloud_run',
        where: 'p / us-central1',
        state: 'failed',
        state_kind: 'failed',
        you_can: ['view'],
        stage: 'Dev',
        id: 'sa-run',
        project: 'p',
        region: 'us-central1',
        resource: 'support-agent',
        display_name: 'support_agent',
        url: 'https://support-agent.run.app',
        last_deploy_status: 'failed',
        labels: { env: 'dev' },
        history,
      },
      {
        agent: 'support_agent',
        env: 'prod',
        target: 'agent_runtime',
        where: 'p / us-central1',
        state: 'ready',
        state_kind: 'serving',
        you_can: ['view', 'chat'],
        stage: 'Prod',
        id: 'sa-engine',
        project: 'p',
        region: 'us-central1',
        resource: 'projects/p/locations/us-central1/reasoningEngines/1',
        display_name: 'support_agent',
        last_deploy_status: 'succeeded',
        labels: { env: 'prod', revision: 'rev-prod-1' },
      },
      {
        agent: 'support_agent',
        target: 'gke',
        where: 'p / us-central1',
        state: 'ready',
        state_kind: 'serving',
        you_can: ['view'],
        stage: 'Build',
        id: 'sa-gke',
        project: 'p',
        region: 'us-central1',
        resource: 'support-agent-gke',
        display_name: 'support_agent',
        labels: {},
      },
    ] as unknown as AgentRow[];
    withOperateClient(
      createFakeHubClient({
        listAgents: async () => ({ schema: 'agents-list/v1', rows, notes: [] }),
        listRevisions: async (agent, opts) => {
          if (opts?.env === 'dev') throw new Error(MESSAGE);
          return { schema: 'revisions/v1', agent, env: opts?.env ?? 'prod', traffic: [], revisions: [] };
        },
      }),
    );
  });

  afterEach(() => {
    cleanup();
    resetOperateBackend();
  });

  it('the row marks the failed deploy; Overview says the reason once with no duplicate live-state row, then the deploys with no Message column', async () => {
    renderOperate('/agents/support_agent/deployments', <DeploymentsView />);
    await waitFor(() => expect(byId('adk-deployment-sa-run')).toBeTruthy());
    const row = byId('adk-deployment-sa-run')!;
    expect(row.querySelector('[data-col="status"]')!.textContent).toBe(ADK_DEPLOY_STATE_FAILED);
    expect(row.querySelector('[data-last-deploy]')!.textContent).toContain(ADK_DEPLOY_STATUS_FAILED);
    expect(row.textContent).not.toContain(MESSAGE);
    fireEvent.click(row);
    await waitFor(() => expect(document.querySelector('[data-deploy-reason]')).toBeTruthy());
    const facts = document.querySelector('[data-deployment-facts]')!;
    expect(document.querySelector('[data-deploy-reason]')!.textContent).toBe(MESSAGE);
    expect(facts.querySelector('[data-deploy-last]')!.textContent).toContain('70c4d2b');
    await act(async () => {});
    expect(facts.querySelector('[data-deploy-live-error]')).toBeNull();
    expect(byId('adk-deployment-canvas')!.textContent!.split(MESSAGE).length - 1).toBe(1);
    const labels = [...facts.querySelectorAll('dt')].map((d) => d.textContent);
    expect(labels).toEqual(expect.arrayContaining(['Status', 'Endpoint', 'Last deployment', 'Region']));
    // Two canvas tabs exist (Overview and Logs); Deploys sits on Overview under the facts.
    expect(screen.queryByRole('tab', { name: 'Revisions' })).toBeNull();
    expect(screen.getByRole('tab', { name: 'Overview' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Logs' })).toBeTruthy();
    const deploys = byId('adk-deployment-sa-run-deploys')!;
    expect(deploys.tagName).toBe('TABLE');
    expect([...deploys.querySelectorAll('thead th')].map(headText)).toEqual(['Status', 'Started', 'Took', 'Commit']);
    const tableRows = [...deploys.querySelectorAll('tbody > tr')];
    expect(tableRows.map((r) => r.querySelector('[data-deploy-source]')!.textContent)).toEqual(['70c4d2b', '3f2a1b0']);
    // The older failure's reason is the kit tooltip on its status, never a native `title`.
    expect(deploys.querySelector('[title]')).toBeNull();
    expect(tableRows[0].querySelector('[data-deploy-reason-tip]')).toBeNull();
    fireEvent.mouseEnter(tableRows[1].querySelector('[data-deploy-reason-tip]')!);
    expect(screen.getByRole('tooltip').textContent).toBe(OLDER_MESSAGE);
  });

  it('with one deploy Overview’s Last deploy carries it and no Deploys table shows; with none, no Deploys section either', async () => {
    renderOperate('/agents/support_agent/deployments?deployment=sa-engine', <DeploymentsView />);
    await waitFor(() => expect(document.querySelector('[data-deploy-last]')).toBeTruthy());
    expect(document.querySelector('[data-deploy-last]')!.textContent).toContain(ADK_DEPLOY_STATUS_SUCCEEDED);
    expect(document.querySelector('[data-deploy-reason]')).toBeNull();
    expect(byId('adk-deployment-sa-engine-deploys-section')).toBeNull();
    cleanup();
    // Overview shows no Deploys table when there are fewer than 2 deploys; view=revisions opens Revisions.
    renderOperate('/agents/support_agent/deployments?deployment=sa-gke', <DeploymentsView />);
    await waitFor(() => expect(document.querySelector('[data-deployment-facts]')).toBeTruthy());
    expect(document.querySelector('[data-deployment-tab]')!.getAttribute('data-deployment-tab')).toBe('overview');
    expect(byId('adk-deployment-sa-gke-deploys-section')).toBeNull();
    expect(byId('adk-deployment-canvas')!.textContent).not.toContain('Deploys from adk web');
  });

  it('a deployments:failed landing lands on the failed row, which marks its failed deploy', async () => {
    renderOperate('/agents/support_agent/deployments?spot=deployments:failed', <DeploymentsView />);
    await waitFor(() => expect(document.querySelector('[data-acc-spot~="deployments:failed"][data-acc-spot-landed]')).toBeTruthy());
    const spot = document.querySelector('[data-acc-spot~="deployments:failed"]')!;
    expect(spot.tagName).toBe('TBODY');
    expect(spot.querySelector('#adk-deployment-sa-run')).toBeTruthy();
    expect(spot.querySelector('[data-last-deploy]')!.textContent).toContain(ADK_DEPLOY_STATUS_FAILED);
    // The fill alone: no callout, and a row group carries no description.
    expect(document.querySelector('[data-acc-spot-callout]')).toBeNull();
    expect(spot.getAttribute('aria-describedby')).toBeNull();
  });
});
