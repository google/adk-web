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
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, waitFor } from '@testing-library/react';
import type { AgentRow, RevisionsDoc } from '../../../hub/index.ts';
import { createFakeHubClient } from '../../../hub/testing/index.ts';
import { revisionsDocToDeploymentLive } from '../../../platform/core/hubMappers.ts';
import { renderOperate, resetOperateBackend, withOperateClient } from '../../../platform/shared/__tests__/operateFixture.tsx';
import { DeploymentsView } from '../DeploymentsView.tsx';

const CLOUD_RUN_NOTE = 'Could not list Cloud Run revisions: HTTP 403: Permission denied';
const AGENT_RUNTIME_NOTE = 'Could not read v1beta1 runtimeRevisions: HTTP 403: Permission denied';

const DEPLOYED_ROWS: AgentRow[] = [
  {
    agent: 'support_agent',
    env: 'prod',
    target: 'cloud_run',
    where: 'projects/acme-prod/locations/us-central1/services/support-agent',
    project: 'acme-prod',
    state: 'deployed',
    state_kind: 'serving',
    you_can: ['view', 'chat'],
    stage: 'Prod',
    url: 'https://support-agent.a.run.app',
  },
  {
    agent: 'support_agent',
    env: 'staging',
    target: 'agent_runtime',
    where: 'projects/acme-prod/locations/us-central1/reasoningEngines/777',
    project: 'acme-prod',
    state: 'deployed',
    state_kind: 'serving',
    you_can: ['view', 'chat'],
    stage: 'Staging',
  },
  {
    agent: 'support_agent',
    env: 'gke',
    target: 'gke',
    where: 'projects/acme-prod/locations/us-central1/clusters/adk-cluster',
    project: 'acme-prod',
    state: 'deployed',
    state_kind: 'serving',
    you_can: ['view'],
    stage: 'Dev',
  },
];

afterEach(() => {
  cleanup();
  resetOperateBackend();
});

describe('revisionsDocToDeploymentLive notes handling', () => {
  it('surfaces GCP error notes when Cloud Run or Agent Runtime returns empty revisions', () => {
    const crDoc: RevisionsDoc = {
      schema: 'revisions/v1',
      agent: 'support_agent',
      env: 'prod',
      target: 'cloud_run',
      resource: 'projects/acme-prod/locations/us-central1/services/support-agent',
      endpoint: 'https://support-agent.a.run.app',
      current: 'support-agent-00002',
      traffic: [{ revision: 'support-agent-00002', percent: 100 }],
      revisions: [],
      notes: [CLOUD_RUN_NOTE],
    };
    const crLive = revisionsDocToDeploymentLive(crDoc);
    expect(crLive.error).toBe(CLOUD_RUN_NOTE);
    expect(crLive.state).toBeNull();
    expect(crLive.url).toBe('https://support-agent.a.run.app');
    expect(crLive.latestRevision).toBe('support-agent-00002');

    const arDoc: RevisionsDoc = {
      schema: 'revisions/v1',
      agent: 'support_agent',
      env: 'staging',
      target: 'agent_runtime',
      resource: 'projects/acme-prod/locations/us-central1/reasoningEngines/777',
      traffic: [],
      revisions: [],
      notes: [AGENT_RUNTIME_NOTE],
    };
    const arLive = revisionsDocToDeploymentLive(arDoc);
    expect(arLive.error).toBe(AGENT_RUNTIME_NOTE);
    expect(arLive.state).toBeNull();
  });

  it('does not turn informational notes into live errors', () => {
    const gkeDoc: RevisionsDoc = {
      schema: 'revisions/v1',
      agent: 'support_agent',
      env: 'gke',
      target: 'gke',
      resource: 'projects/acme-prod/locations/us-central1/clusters/adk-cluster',
      traffic: [],
      revisions: [],
      notes: ["Live revision listing is not supported for target 'gke'."],
    };
    const gkeLive = revisionsDocToDeploymentLive(gkeDoc);
    expect(gkeLive.error ?? null).toBeNull();

    // An engine with no runtimeRevisions is healthy; a stale hub.yaml key is not a live error.
    const configNote = 'Ignored regions: in /home/me/.config/agents-cli/hub.yaml: ACC reads every region your repos and records name.';
    const quietDoc: RevisionsDoc = {
      schema: 'revisions/v1',
      agent: 'support_agent',
      env: 'staging',
      target: 'agent_runtime',
      resource: 'projects/acme-prod/locations/us-central1/reasoningEngines/777',
      traffic: [],
      revisions: [],
      notes: [configNote],
    };
    const quietLive = revisionsDocToDeploymentLive(quietDoc);
    expect(quietLive.error ?? null).toBeNull();
    expect(quietLive.state).toBe('ready');

    const mixedLive = revisionsDocToDeploymentLive({ ...quietDoc, notes: [configNote, AGENT_RUNTIME_NOTE] });
    expect(mixedLive.error).toBe(AGENT_RUNTIME_NOTE);

    const populatedDoc: RevisionsDoc = {
      schema: 'revisions/v1',
      agent: 'support_agent',
      env: 'prod',
      target: 'cloud_run',
      resource: 'projects/acme-prod/locations/us-central1/services/support-agent',
      current: 'support-agent-00002',
      traffic: [{ revision: 'support-agent-00002', percent: 100 }],
      revisions: [{ id: 'support-agent-00002', created: '2026-11-02T10:00:00Z', state: 'serving' }],
      notes: ['Ignored unreadable secondary catalog project.'],
    };
    const populatedLive = revisionsDocToDeploymentLive(populatedDoc);
    expect(populatedLive.error ?? null).toBeNull();
    expect(populatedLive.state).toBe('ready');
  });
});

describe('DeploymentOverview revisions partial-error surfacing', () => {
  it('renders the GCP error note from revisions/v1 in Live state when revisions are empty', async () => {
    withOperateClient(
      createFakeHubClient({
        listAgents: async () => ({ schema: 'agents-list/v1', rows: DEPLOYED_ROWS, notes: [] }),
        listRevisions: async (agent, opts) => ({
          schema: 'revisions/v1',
          agent,
          env: opts?.env ?? 'prod',
          target: opts?.env === 'staging' ? 'agent_runtime' : 'cloud_run',
          resource:
            opts?.env === 'staging'
              ? 'projects/acme-prod/locations/us-central1/reasoningEngines/777'
              : 'projects/acme-prod/locations/us-central1/services/support-agent',
          ...(opts?.env === 'staging' ? {} : { endpoint: 'https://support-agent.a.run.app' }),
          traffic: [],
          revisions: [],
          notes: [opts?.env === 'staging' ? AGENT_RUNTIME_NOTE : CLOUD_RUN_NOTE],
        }),
      }),
    );

    renderOperate('/agents/support_agent/deployments?deployment=support_agent-prod', <DeploymentsView />);
    await waitFor(() => expect(document.querySelector('[data-deploy-live-error]')?.textContent).toBe(CLOUD_RUN_NOTE));
    expect(document.getElementById('adk-deployment-support_agent-prod-revisions-section')).toBeNull();

    cleanup();
    renderOperate('/agents/support_agent/deployments?deployment=support_agent-staging', <DeploymentsView />);
    await waitFor(() => expect(document.querySelector('[data-deploy-live-error]')?.textContent).toBe(AGENT_RUNTIME_NOTE));
  });

  it('does not show a Live state error on GKE deployments whose note only explains listing is unsupported', async () => {
    withOperateClient(
      createFakeHubClient({
        listAgents: async () => ({ schema: 'agents-list/v1', rows: DEPLOYED_ROWS, notes: [] }),
        listRevisions: async (agent, opts) => ({
          schema: 'revisions/v1',
          agent,
          env: opts?.env ?? 'gke',
          target: 'gke',
          resource: 'projects/acme-prod/locations/us-central1/clusters/adk-cluster',
          traffic: [],
          revisions: [],
          notes: ["Live revision listing is not supported for target 'gke'."],
        }),
      }),
    );

    renderOperate('/agents/support_agent/deployments?deployment=support_agent-gke', <DeploymentsView />);
    await waitFor(() => expect(document.querySelector('[data-deployment-facts]')).toBeTruthy());
    expect(document.querySelector('[data-deploy-live-error]')).toBeNull();
  });
});
