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

// The Deployments table sits on one section card (`ACC_CARD` on `ACC_CARD_SURFACE`), the
// deploy-in-flight status stays outside it on the text axis, a deployment's facts sit on a section card too, and the empty
// state stands alone with no section card around it (the command omitted in read-only mode).
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { clearAgentsListCache, fixtureSession } from '../../../hub/index.ts';
import { createFakeHubClient } from '../../../hub/testing/index.ts';
import { DeploymentsView } from '../DeploymentsView.tsx';
import { renderOperate, resetOperateBackend, withOperateClient, stubOperateBackend } from '../../../platform/shared/__tests__/operateFixture.tsx';
import { resetAccModeForTests } from '../../../platform/shared/mode.ts';
import {
  ADK_DEPLOYMENTS_V2_EMPTY_COMMAND,
  ADK_PAGE_DISCONNECTED_TITLE,
  ADK_PAGE_LOADING,
  ADK_PAGE_NO_DEPLOYMENTS_TITLE,
} from '../../../copy.ts';

const byId = (id: string) => document.getElementById(id);
const classes = (el: Element) => el.className.split(/\s+/);

describe('Deployments: the table and page frames', () => {
  beforeEach(() => {
    stubOperateBackend();
    resetAccModeForTests();
  });
  afterEach(() => {
    cleanup();
    clearAgentsListCache();
    resetOperateBackend();
    resetAccModeForTests();
  });

  it('draws the table on one section card and keeps the deploy-in-flight status outside it on the text axis', async () => {
    renderOperate('/agents/billing_assistant/deployments', <DeploymentsView />);
    await waitFor(() => expect(byId('adk-deployments-list-card')).toBeTruthy());
    const card = byId('adk-deployments-list-card')!;
    expect(card.hasAttribute('data-section-card')).toBe(true);
    for (const c of ['rounded-card', 'p-4', 'bg-ui-surface-bright']) expect(classes(card)).toContain(c);
    expect(card.querySelector('table#adk-deployments-list-table')).toBeTruthy();
    const line = byId('adk-deployments-in-progress')!;
    expect(card.contains(line)).toBe(false);
    expect(classes(line)).toContain('px-1');
  });

  it('opens a deployment with its Overview facts in an inline metadata strip (no separate top SectionCard)', async () => {
    renderOperate('/agents/billing_assistant/deployments', <DeploymentsView />);
    await waitFor(() => expect(byId('adk-deployment-billing_assistant-run')).toBeTruthy());
    fireEvent.click(byId('adk-deployment-billing_assistant-run')!.querySelector('td')!);
    await waitFor(() => expect(byId('adk-deployment-billing_assistant-run-overview-facts-strip')).toBeTruthy());
    const strip = byId('adk-deployment-billing_assistant-run-overview-facts-strip')!;
    expect(strip.hasAttribute('data-deployment-facts-strip')).toBe(true);
    expect(strip.closest('[data-section-card]')).toBeNull();
    expect(byId('adk-deployment-billing_assistant-run-overview-facts')?.getAttribute('data-fact-layout')).toBe('inline');
  });

  it('shows the empty state alone, with no section card around it, concise body, and one Deploy CTA', async () => {
    renderOperate('/agents/customer_service/deployments', <DeploymentsView />);
    await waitFor(() => expect(byId('adk-deployments-mine-empty')).toBeTruthy());
    const empty = byId('adk-deployments-mine-empty')!;
    expect(empty.closest('[data-section-card]')).toBeNull();
    expect(byId('adk-deployments-list-card')).toBeNull();
    expect(empty.textContent).toContain('customer_service');
    expect(byId('adk-deployments-mine-empty-action')?.textContent).toBe('Deploy');
    expect(byId('adk-deployments-mine-empty-command')).toBeNull();
  });

  it('swaps Deploy for Clear filter in the empty state when the page is read-only (#186)', async () => {
    renderOperate('/agents/customer_service/deployments?mode=manager', <DeploymentsView />);
    await waitFor(() => expect(byId('adk-deployments-mine-empty')).toBeTruthy());
    expect(byId('adk-deployments-mine-empty')!.textContent).not.toContain(ADK_DEPLOYMENTS_V2_EMPTY_COMMAND);
    expect(byId('adk-deployments-mine-empty-action')?.textContent).toBe('Clear filter');
  });

  it('shows loading and never shows disconnected or empty state while cloud status or deployments are pending', async () => {
    clearAgentsListCache();
    withOperateClient(
      createFakeHubClient({
        getSession: () => new Promise(() => {}),
        listAgents: async () => ({ schema: 'agents-list/v1', rows: [], notes: [] }),
      }),
    );
    renderOperate('/agents/customer_service/deployments', <DeploymentsView />);
    await waitFor(() => expect(byId('adk-deployments-loading')).toBeTruthy());
    expect(screen.getByRole('status', { name: ADK_PAGE_LOADING })).toBeTruthy();
    expect(byId('adk-deployments-disconnected')).toBeNull();
    expect(byId('adk-deployments-mine-empty')).toBeNull();
    expect(screen.queryByText(ADK_PAGE_DISCONNECTED_TITLE)).toBeNull();
    expect(screen.queryByText(ADK_PAGE_NO_DEPLOYMENTS_TITLE)).toBeNull();

    cleanup();
    clearAgentsListCache();
    const session = await fixtureSession();
    withOperateClient(
      createFakeHubClient({
        getSession: async () => ({ ...session, signed_in: true, catalog_projects: ['p'] }),
        listAgents: () => new Promise(() => {}),
      }),
    );
    renderOperate('/agents/customer_service/deployments', <DeploymentsView />);
    await waitFor(() => expect(byId('adk-deployments-loading')).toBeTruthy());
    expect(byId('adk-deployments-mine-empty')).toBeNull();
    expect(screen.queryByText(ADK_PAGE_NO_DEPLOYMENTS_TITLE)).toBeNull();
  });

  it('shows service name and literal env pill in Deployment cell, and surfaces Tier not set on Overview when tier is null', async () => {
    const session = await fixtureSession();
    withOperateClient(
      createFakeHubClient({
        getSession: async () => ({ ...session, signed_in: true, catalog_projects: ['p'] }),
        listAgents: async () => ({
          schema: 'agents-list/v1',
          rows: [
            {
              agent: 'customer_service',
              env: 'legacy-qa',
              tier: null,
              tier_guessed: false,
              target: 'cloud_run',
              where: 'projects/p/locations/us-central1/services/cs-legacy-qa',
              state: 'deployed',
              state_kind: 'serving',
              you_can: ['view', 'chat'],
              stage: 'Dev',
            },
          ],
        }),
      }),
    );
    renderOperate('/agents/customer_service/deployments', <DeploymentsView />);
    await waitFor(() => expect(byId('adk-deployment-customer_service-legacy-qa')).toBeTruthy());
    const row = byId('adk-deployment-customer_service-legacy-qa')!;
    const depCell = row.querySelector('[data-col="deployment"]')!;
    expect(depCell.textContent).toContain('cs-legacy-qa');
    expect(depCell.textContent).toContain('legacy-qa');

    fireEvent.click(row.querySelector('td')!);
    await waitFor(() => expect(document.querySelector('[data-tier-unset]')).toBeTruthy());
    expect(document.querySelector('[data-tier-unset]')?.textContent).toContain('Tier not set');
  });

  it('shows Deployment service + literal env pill across multi-region rows, Region column, and conditional Project fact', async () => {
    const session = await fixtureSession();
    withOperateClient(
      createFakeHubClient({
        getSession: async () => ({ ...session, signed_in: true, catalog_projects: ['p-stg', 'p-prd'] }),
        listAgents: async () => ({
          schema: 'agents-list/v1',
          rows: [
            {
              agent: 'customer_service',
              env: 'prod',
              tier: 'prod',
              target: 'cloud_run',
              project: 'p-prd',
              region: 'us-central1',
              where: 'projects/p-prd/locations/us-central1/services/cs',
              state: 'deployed',
              state_kind: 'serving',
              you_can: ['view', 'chat'],
              stage: 'Prod',
            },
            {
              agent: 'customer_service',
              env: 'prod-eu',
              tier: 'prod',
              target: 'cloud_run',
              project: 'p-prd',
              region: 'europe-west1',
              where: 'projects/p-prd/locations/europe-west1/services/cs-eu',
              display_name: 'cs-eu',
              state: 'deployed',
              state_kind: 'serving',
              you_can: ['view', 'chat'],
              stage: 'Prod',
            },
            {
              agent: 'customer_service',
              env: 'staging',
              tier: 'staging',
              target: 'cloud_run',
              project: 'p-stg',
              region: 'us-central1',
              where: 'projects/p-stg/locations/us-central1/services/cs',
              state: 'deployed',
              state_kind: 'serving',
              you_can: ['view', 'chat'],
              stage: 'Staging',
            },
            {
              agent: 'customer_service',
              env: 'staging',
              tier: 'staging',
              target: 'cloud_run',
              project: 'p-stg',
              region: 'europe-west1',
              where: 'projects/p-stg/locations/europe-west1/services/cs',
              state: 'deployed',
              state_kind: 'serving',
              you_can: ['view', 'chat'],
              stage: 'Staging',
            },
          ],
        }),
      }),
    );
    renderOperate('/agents/customer_service/deployments', <DeploymentsView />);
    await waitFor(() => expect(byId('adk-deployments-list-table')).toBeTruthy());

    const headers = [...document.querySelectorAll('#adk-deployments-list-table thead th[data-col]')].map((th) => th.getAttribute('data-col'));
    expect(headers).toContain('deployment');
    expect(headers).toContain('region');

    const prodRow = byId('adk-deployment-customer_service-prod')!;
    const prodCell = prodRow.querySelector('[data-col="deployment"]')!;
    expect(prodCell.textContent).toContain('cs');
    expect(prodCell.textContent).toContain('prod');
    expect(prodCell.textContent).not.toContain('Production');

    const prodEuRow = byId('adk-deployment-customer_service-prod-eu')!;
    expect(prodEuRow.textContent).toContain('cs-eu');
    expect(prodEuRow.textContent).toContain('prod-eu');
    expect(prodEuRow.textContent).toContain('europe-west1');

    // Multiple regions sharing `staging` render uniformly without comma-concatenated service hints.
    const stgCells = [...document.querySelectorAll('#adk-deployments-list-table tbody [data-col="deployment"]')]
      .map((el) => el.textContent ?? '')
      .filter((t) => t.includes('staging'));
    expect(stgCells).toHaveLength(2);
    for (const text of stgCells) {
      expect(text).toContain('cs');
      expect(text).not.toContain(',');
    }

    // Drilling into prod-eu renders service name title + literal env tag in header and shows Project fact alongside Region.
    fireEvent.click(prodEuRow.querySelector('td')!);
    await waitFor(() => expect(byId('adk-deployment-customer_service-prod-eu-overview-facts-strip')).toBeTruthy());
    expect(screen.getByRole('heading', { level: 1, name: 'cs-eu' })).toBeTruthy();
    expect(byId('adk-deployments-tag')?.textContent).toBe('prod-eu');
    const strip = byId('adk-deployment-customer_service-prod-eu-overview-facts-strip')!;
    expect(strip.textContent).toContain('europe-west1');
    expect(strip.textContent).toContain('p-prd');
  });
});
