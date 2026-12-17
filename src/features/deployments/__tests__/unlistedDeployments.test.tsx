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

// Unlisted Cloud Run and Agent Runtime agents: listed from ?unlisted=1, mapped with serviceUrl,
// open in Playground with ?resource=, and pass resource on revisions and logs reads.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { ROUTES } from '../../../routes.ts';
import { HttpHubClient, clearAgentsListCache, type AgentRow, type ListAgentsOptions } from '../../../hub/index.ts';
import { createFakeHubClient } from '../../../hub/testing/createFakeHubClient.ts';
import { firstDeployedEnv, runtimeTarget } from '../../../platform/core/runtimeScope.ts';
import { getDeploymentLive, listDeployments, listLogs } from '../../../platform/core/hubMappers.ts';
import { PlatformQueryProvider } from '../../../platform/query/index.ts';
import { resetAgentTabRulesForTests } from '../../../platform/extensions/agentTabRules.ts';
import { resetArchetypeProbes, setAppHasLocalRepo } from '../../../archetypes/registry.ts';
import { StageGuard } from '../../navigation/NotForAgent.tsx';

const CR_RESOURCE = 'projects/acme-prod/locations/us-central1/services/adk-bot';
const AR_RESOURCE = 'projects/acme-prod/locations/us-central1/reasoningEngines/9876543210';
const CR_SERVICE_URL = 'https://adk-bot-xyz.run.app';

const UNLISTED_CR: AgentRow = {
  agent: 'adk-bot',
  target: 'cloud_run',
  where: 'acme-prod / us-central1',
  project: 'acme-prod',
  state: 'unlisted',
  state_kind: 'unlisted',
  you_can: ['view', 'chat'],
  stage: 'Dev',
  url: CR_RESOURCE,
  service_url: CR_SERVICE_URL,
} as AgentRow;

const UNLISTED_AR: AgentRow = {
  agent: 'ar-bot',
  target: 'agent_runtime',
  where: 'acme-prod / us-central1',
  project: 'acme-prod',
  state: 'unlisted',
  state_kind: 'unlisted',
  you_can: ['view', 'chat'],
  stage: 'Dev',
  url: AR_RESOURCE,
};

afterEach(() => {
  cleanup();
  clearAgentsListCache();
  resetAgentTabRulesForTests();
  resetArchetypeProbes();
});

describe('unlisted Cloud Run and Agent Runtime deployments (#472)', () => {
  it('listDeployments and firstDeployedEnv read unlisted agents from ?unlisted=1 and preserve serviceUrl', async () => {
    const client = createFakeHubClient({
      transport: 'http',
      listAgents: async (opts?: ListAgentsOptions) => ({
        schema: 'agents-list/v1',
        rows: opts?.unlisted ? [UNLISTED_CR, UNLISTED_AR] : [],
        notes: [],
      }),
    });

    const crRes = await listDeployments(client, 'adk-bot');
    const crMine = crRes.deployments.filter((d) => d.matchesApp);
    expect(crMine).toHaveLength(1);
    expect(crMine[0]).toMatchObject({
      target: 'cloud_run',
      project: 'acme-prod',
      region: 'us-central1',
      resourceName: CR_RESOURCE,
      serviceUrl: CR_SERVICE_URL,
      stateKind: 'unlisted',
    });

    const arRes = await listDeployments(client, 'ar-bot');
    const arMine = arRes.deployments.filter((d) => d.matchesApp);
    expect(arMine).toHaveLength(1);
    expect(arMine[0]).toMatchObject({
      target: 'agent_runtime',
      project: 'acme-prod',
      region: 'us-central1',
      resourceName: AR_RESOURCE,
      stateKind: 'unlisted',
    });
    expect(await firstDeployedEnv(client, 'ar-bot')).toBe('dev');
  });

  it('getDeploymentLive and listLogs forward resource for unlisted deployments', async () => {
    const listRevisions = vi.fn(async (agent: string, q?: Record<string, unknown>) => ({
      schema: 'revisions/v1' as const,
      agent,
      env: String(q?.env ?? 'dev'),
      endpoint: CR_SERVICE_URL,
      revisions: [{ id: 'adk-bot-00001', created: '2026-11-01T00:00:00Z', state: 'serving' as const }],
      traffic: [{ revision: 'adk-bot-00001', percent: 100 }],
    }));
    const listLogsSpy = vi.fn(async () => ({
      schema: 'deployments-logs/v1' as const,
      entries: [],
      filter: '',
      consoleUrl: '',
    }));
    const client = createFakeHubClient({
      transport: 'http',
      listAgents: async (opts?: ListAgentsOptions) => ({
        schema: 'agents-list/v1',
        rows: opts?.unlisted ? [UNLISTED_CR, UNLISTED_AR] : [],
        notes: [],
      }),
      listRevisions,
      listLogs: listLogsSpy,
    });
    const crMine = (await listDeployments(client, 'adk-bot')).deployments.filter((d) => d.matchesApp);
    const live = await getDeploymentLive(client, 'adk-bot', crMine[0].id);
    expect(live.url).toBe(CR_SERVICE_URL);
    expect(live.revisions).toHaveLength(1);
    expect(listRevisions).toHaveBeenCalledWith('adk-bot', { env: 'dev', resource: CR_RESOURCE });

    await listLogs(client, 'adk-bot', crMine[0].id, { severity: 'ERROR' });
    expect(listLogsSpy).toHaveBeenCalledWith(
      'adk-bot',
      expect.objectContaining({ env: 'dev', resource: CR_RESOURCE, severity: 'ERROR' }),
    );
  });

  it('runtimeTarget and HttpHubClient attach ?resource= for unlisted Agent Runtime and Cloud Run runtimes', async () => {
    const fetchedUrls: string[] = [];
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      fetchedUrls.push(url);
      if (url.includes('/agents?unlisted=1')) {
        return new Response(
          JSON.stringify({ schema: 'agents-list/v1', rows: [UNLISTED_CR, UNLISTED_AR], notes: [] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.endsWith('/agents') || url.includes('/agents?')) {
        return new Response(JSON.stringify({ schema: 'agents-list/v1', rows: [], notes: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/session')) {
        return new Response(
          JSON.stringify({
            schema: 'hub-session/v1',
            host: 'local',
            signed_in: true,
            catalog_projects: ['acme-prod'],
            capabilities: { cloud_writes: true },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify(['app']), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    const http = new HttpHubClient('/api/v1', fetchImpl as unknown as typeof fetch);

    await listDeployments(http, 'ar-bot');
    const target = runtimeTarget(http, 'ar-bot', 'dev');
    expect(target).toEqual({ agent: 'ar-bot', env: 'dev', resource: AR_RESOURCE });
    // An env no row names never borrows the unlisted deployment.
    expect(runtimeTarget(http, 'ar-bot', 'staging')).toEqual({ agent: 'ar-bot', env: 'staging' });

    const apps = await http.listRuntimeApps(target);
    expect(apps).toEqual(['app']);
    expect(fetchedUrls).toContain(
      `/api/v1/agents/ar-bot/envs/dev/runtime/list-apps?resource=${encodeURIComponent(AR_RESOURCE)}`,
    );
  });

  it('StageGuard allows Playground and Deployments for unlisted Cloud Run and Agent Runtime agents', async () => {
    const client = createFakeHubClient({
      transport: 'http',
      listAgents: async (opts?: ListAgentsOptions) => ({
        schema: 'agents-list/v1',
        rows: opts?.unlisted ? [UNLISTED_CR, UNLISTED_AR] : [],
        notes: [],
      }),
    });
    setAppHasLocalRepo('ar-bot', false);

    for (const stage of ['playground', 'deployments'] as const) {
      const route = stage === 'playground' ? ROUTES.DEV_TOOLS_ADK_PLAYGROUND : ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS;
      render(
        <PlatformQueryProvider client={client} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <MemoryRouter initialEntries={[`/agents/ar-bot${route}`]}>
            <Routes>
              <Route
                path={`/agents/:app${route}`}
                element={
                  <StageGuard stage={stage}>
                    <div data-testid="page">{stage}</div>
                  </StageGuard>
                }
              />
            </Routes>
          </MemoryRouter>
        </PlatformQueryProvider>,
      );
      expect((await screen.findByTestId('page')).textContent).toBe(stage);
      cleanup();
    }
  });
});
