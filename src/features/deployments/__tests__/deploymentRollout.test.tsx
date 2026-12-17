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
import { cleanup, fireEvent, waitFor } from '@testing-library/react';
import { useLocation } from 'react-router-dom';
import { clearAgentsListCache, fixtureSession, type AgentRow, type JobEvent } from '../../../hub/index.ts';
import { createFakeHubClient } from '../../../hub/testing/index.ts';
import { DeploymentsView } from '../DeploymentsView.tsx';
import { resetDeployJobsForTests } from '../deployJobStore.ts';
import { renderOperate, resetOperateBackend, withOperateClient } from '../../../platform/shared/__tests__/operateFixture.tsx';
import { ADK_DEPLOY_STATE_DEPLOYING } from '../../../copy.ts';

const byId = (id: string) => document.getElementById(id);
const SLOW = { timeout: 5000 };

const LocationProbe: React.FC = () => {
  const { search } = useLocation();
  return <span id="test-location-search">{search}</span>;
};

function row(overrides: Partial<AgentRow>): AgentRow {
  return {
    agent: 'billing_assistant',
    env: 'dev',
    target: 'cloud_run',
    deployment_id: 'ba-dev',
    where: 'projects/p/locations/us-central1/services/billing-assistant',
    state: 'deployed',
    state_kind: 'serving',
    you_can: ['view', 'chat'],
    stage: 'Dev',
    ...overrides,
  };
}

describe('Deployments rollout UX', { timeout: 20_000 }, () => {
  afterEach(() => {
    cleanup();
    clearAgentsListCache();
    resetDeployJobsForTests();
    resetOperateBackend();
  });

  it('renders Deploying state mark on table and Overview and remote rollout banner when deploy_state is deploying', async () => {
    const session = await fixtureSession();
    withOperateClient(
      createFakeHubClient({
        getSession: async () => ({ ...session, signed_in: true, catalog_projects: ['p'] }),
        listAgents: async () => ({
          schema: 'agents-list/v1',
          rows: [
            row({
              state: 'deploying',
              state_kind: 'updating',
              deploy_state: 'deploying',
              deploy_started_at: '2026-12-12T00:00:00Z',
            }),
          ],
        }),
      }),
    );

    const rowId = 'billing_assistant-dev-ba-dev';
    renderOperate('/agents/billing_assistant/deployments', <DeploymentsView />);
    await waitFor(() => expect(byId(`adk-deployment-${rowId}`)).toBeTruthy(), SLOW);
    expect(byId(`adk-deployment-${rowId}`)?.textContent).toContain(ADK_DEPLOY_STATE_DEPLOYING);
    expect((byId(`adk-deployment-${rowId}-try`) as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(byId(`adk-deployment-${rowId}`)!.querySelector('td')!);
    await waitFor(() => expect(byId('adk-deploy-rollout-status')).toBeTruthy(), SLOW);
    expect(byId('adk-deploy-rollout-status')?.textContent).toContain('A deployment is in progress');
    expect(byId(`adk-deployment-${rowId}-overview-facts`)?.textContent).toContain(ADK_DEPLOY_STATE_DEPLOYING);
    expect((byId('adk-deployments-try') as HTMLButtonElement).disabled).toBe(true);
  });

  it('transitions ordered steps, invalidates fleet on register_start, redirects to canonical deployment ID, and toggles log', async () => {
    const session = await fixtureSession();
    let registered = false;
    let pushStep: ((ev: JobEvent) => void) | null = null;
    const stepQueue: JobEvent[] = [];
    const waitNext = () =>
      stepQueue.length > 0
        ? Promise.resolve(stepQueue.shift()!)
        : new Promise<JobEvent>((resolve) => {
            pushStep = resolve;
          });
    const emit = (ev: JobEvent) => {
      if (pushStep) {
        const fn = pushStep;
        pushStep = null;
        fn(ev);
      } else {
        stepQueue.push(ev);
      }
    };

    withOperateClient(
      createFakeHubClient({
        getSession: async () => ({ ...session, signed_in: true, catalog_projects: ['p'] }),
        listAgents: async () => ({
          schema: 'agents-list/v1',
          rows: registered
            ? [
                row({
                  deployment_id: 'canonical-run-id',
                  state: 'deployed',
                  state_kind: 'serving',
                  deploy_state: 'ready',
                }),
              ]
            : [],
        }),
        startDeploy: vi.fn(async () => ({ job_id: 'deploy-job-steps-1' })),
        async *streamJobEvents(): AsyncIterable<JobEvent> {
          yield { offset: 0, type: 'progress', step: 'validate', message: 'Checking manifest' };
          yield await waitNext();
          yield await waitNext();
          yield await waitNext();
        },
      }),
    );

    renderOperate(
      '/agents/billing_assistant/deployments',
      <>
        <LocationProbe />
        <DeploymentsView />
      </>,
    );
    await waitFor(() => expect(byId('adk-deployments-new')).toBeTruthy(), SLOW);

    fireEvent.click(byId('adk-deployments-new')!);
    await waitFor(() => expect((byId('adk-new-deploy-start') as HTMLButtonElement | null)?.disabled).toBe(false), SLOW);
    fireEvent.click(byId('adk-new-deploy-start')!);

    await waitFor(() => expect(byId('adk-deploy-rollout-status')).toBeTruthy(), SLOW);
    expect(byId('adk-deploy-rollout-steps')?.textContent).toContain('Validate configuration');
    // Log starts collapsed while running.
    expect(byId('adk-deploy-rollout-log')).toBeNull();

    // Register_start flips server row presence and updates URL to canonical deployment ID.
    registered = true;
    emit({
      offset: 1,
      type: 'progress',
      step: 'register_start',
      message: 'Registered billing_assistant',
      data: {
        resource: 'projects/p/locations/us-central1/services/billing-assistant',
        deployment_id: 'canonical-run-id',
        env: 'dev',
      },
    });

    const canonicalId = 'billing_assistant-dev-canonical-run-id';
    await waitFor(
      () => expect(byId('adk-deployment-canvas')?.getAttribute('data-deployment-canvas')).toBe(canonicalId),
      SLOW,
    );
    expect(byId('test-location-search')?.textContent).toContain(`deployment=${canonicalId}`);

    emit({ offset: 2, type: 'progress', step: 'deploy', message: 'Pushing revision' });
    await waitFor(() => expect(byId('adk-deploy-rollout-steps')?.textContent).toContain('Build and deploy'), SLOW);

    fireEvent.click(byId('adk-deploy-rollout-log-toggle')!);
    await waitFor(() => expect(byId('adk-deploy-rollout-log')?.textContent).toContain('Pushing revision'), SLOW);

    emit({ offset: 3, type: 'job_end', state: 'succeeded', exit_code: 0 });
    await waitFor(() => expect(byId('adk-deploy-rollout-status')?.dataset.phase).toBe('succeeded'), SLOW);
    expect(byId('adk-deploy-rollout-status')?.textContent).toContain('Deploy succeeded');
  });

  it('auto-expands log and renders failure once on failed rollout, and supports dismiss back to table', async () => {
    const session = await fixtureSession();
    const ERROR_MSG = 'Cloud Build quota exceeded in us-central1';
    withOperateClient(
      createFakeHubClient({
        getSession: async () => ({ ...session, signed_in: true, catalog_projects: ['p'] }),
        listAgents: async () => ({ schema: 'agents-list/v1', rows: [] }),
        startDeploy: vi.fn(async () => ({ job_id: 'deploy-fail-1' })),
        async *streamJobEvents(): AsyncIterable<JobEvent> {
          yield { offset: 0, type: 'progress', step: 'deploy', message: 'Building image' };
          yield {
            offset: 1,
            type: 'error',
            error: { code: 'failed', message: ERROR_MSG, step: 'deploy' },
          };
          yield { offset: 2, type: 'job_end', state: 'failed', exit_code: 1 };
        },
      }),
    );

    renderOperate('/agents/billing_assistant/deployments', <DeploymentsView />);
    await waitFor(() => expect(byId('adk-deployments-new')).toBeTruthy(), SLOW);
    fireEvent.click(byId('adk-deployments-new')!);
    await waitFor(() => expect((byId('adk-new-deploy-start') as HTMLButtonElement | null)?.disabled).toBe(false), SLOW);
    fireEvent.click(byId('adk-new-deploy-start')!);

    await waitFor(() => expect(byId('adk-deploy-rollout-status')?.dataset.phase).toBe('failed'), SLOW);
    // Log auto-expands on failure, and error appears once above the facts card (not duplicated in FactList).
    expect(byId('adk-deploy-rollout-log')).toBeTruthy();
    expect(byId('adk-deploy-rollout-error')?.textContent).toBe(ERROR_MSG);
    expect(document.querySelector('[data-deployment-facts]')?.textContent).not.toContain(ERROR_MSG);

    fireEvent.click(byId('adk-deploy-rollout-dismiss')!);
    await waitFor(() => expect(byId('adk-deploy-rollout-status')).toBeNull(), SLOW);
    await waitFor(() => expect(byId('adk-deployments-mine-empty')).toBeTruthy(), SLOW);
  });

  it('cancels an active deploy via Cancel deploy button', async () => {
    const session = await fixtureSession();
    let resolveEnd!: (ev: JobEvent) => void;
    const cancelJob = vi.fn(async (id: string) => {
      resolveEnd({ offset: 1, type: 'job_end', state: 'cancelled', exit_code: 130 });
      return { job_id: id, state: 'cancelled' as const };
    });

    withOperateClient(
      createFakeHubClient({
        getSession: async () => ({ ...session, signed_in: true, catalog_projects: ['p'] }),
        listAgents: async () => ({ schema: 'agents-list/v1', rows: [row({})] }),
        startDeploy: vi.fn(async () => ({ job_id: 'deploy-cancel-1' })),
        async *streamJobEvents(): AsyncIterable<JobEvent> {
          yield { offset: 0, type: 'progress', step: 'deploy', message: 'Deploying' };
          yield await new Promise<JobEvent>((resolve) => {
            resolveEnd = resolve;
          });
        },
        cancelJob,
      }),
    );

    renderOperate('/agents/billing_assistant/deployments?deployment=billing_assistant-dev-ba-dev', <DeploymentsView />);
    await waitFor(() => expect(byId('adk-deployments-new')).toBeTruthy(), SLOW);
    fireEvent.click(byId('adk-deployments-new')!);
    await waitFor(() => expect((byId('adk-new-deploy-start') as HTMLButtonElement | null)?.disabled).toBe(false), SLOW);
    fireEvent.click(byId('adk-new-deploy-start')!);

    await waitFor(() => expect(byId('adk-deploy-rollout-cancel')).toBeTruthy(), SLOW);
    fireEvent.click(byId('adk-deploy-rollout-cancel')!);
    await waitFor(() => expect(cancelJob).toHaveBeenCalledWith('deploy-cancel-1'), SLOW);
    await waitFor(() => expect(byId('adk-deploy-rollout-status')?.dataset.phase).toBe('cancelled'), SLOW);
  });
});
