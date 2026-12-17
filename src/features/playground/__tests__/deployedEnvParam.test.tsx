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

/**
 * Guards Playground `?env=<env>` handling and unreachable deployed runtimes:
 * - `?env=dev` targets the deployed `dev` runtime instead of silently staying on Local.
 * - When `/envs/dev/runtime/list-apps` returns 502, the deployed banner surfaces the hub error
 *   and offers a way back to Local, while blocking sends so it never silently chats with Local.
 */
import React from 'react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { ROUTES } from '../../../routes.ts';
import { withHubOverrides, type AgentRow, type RuntimeTarget } from '../../../hub/index.ts';
import { createFakeHubClient } from '../../../hub/testing/index.ts';
import {
  ACC_ENV_DEV,
  ADK_PANEL_TRACE_STATUS_PROCESSING,
  ADK_TRY_SWITCH_TO_LOCAL,
  BUTTON_TRY_AGAIN,
} from '../../../copy.ts';
import { resetArchetypeProbes } from '../../../archetypes/registry.ts';
import { PlaygroundView } from '../PlaygroundView.tsx';
import { clearHubClientCaches, isRuntimeUnreachable } from '../../../hub/index.ts';

import { HubError, PlatformQueryProvider, type HubClient } from '../../../platform/query/index.ts';
import { clearRuntimeAppNameCache } from '../../../platform/core/runtimeScope.ts';

let testHubClient: HubClient | undefined;
const PIRATE_ROWS: AgentRow[] = [
  {
    agent: 'pirate-agent',
    target: 'local',
    where: '/tmp/work/pirate-agent',
    state: 'linked',
    you_can: ['build', 'eval', 'deploy'],
    stage: 'Build',
  },
  {
    agent: 'pirate-agent',
    env: 'dev',
    target: 'cloud_run',
    where: 'projects/my-gcp-project/locations/us-central1/services/pirate-dogfood-4180',
    state: 'missing',
    you_can: ['view'],
    stage: 'Dev',
    url: 'https://pirate-dogfood-4180-123456789012.us-central1.run.app',
    attention: 'Deployment missing in Cloud Run',
  },
];

const Where: React.FC = () => {
  const loc = useLocation();
  return <span data-testid="where">{`${loc.pathname}${loc.search}`}</span>;
};

let activeQc: QueryClient | null = null;

function renderPlayground(entry: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  activeQc = qc;
  return render(
    <ThemeProvider>
      <PlatformQueryProvider client={testHubClient} queryClient={qc}>
        <MemoryRouter initialEntries={[entry]}>
          <Routes>
            <Route path={`/agents/:app${ROUTES.DEV_TOOLS_ADK_PLAYGROUND}`} element={<PlaygroundView />} />
          </Routes>
          <Where />
        </MemoryRouter>
      </PlatformQueryProvider>
    </ThemeProvider>,
  );
}

afterEach(async () => {
  cleanup();
  if (activeQc) {
    await activeQc.cancelQueries();
    activeQc.clear();
    activeQc = null;
  }
  clearRuntimeAppNameCache();
  clearHubClientCaches();
  resetArchetypeProbes();
  testHubClient = undefined;
});

describe('Playground ?env=<env> deployed target and unreachable runtime (#1919)', () => {
  it('honors ?env=dev, surfaces a 502 list-apps error in the deployed banner, never chats with local, and switches back to local', async () => {
    const raw502 =
      "agents-cli deployments revisions --agent pirate-agent --environment dev --json: ❌ Error: Cloud Run service 'projects/my-gcp-project/locations/us-central1/services/pirate-dogfood-4180' was not found.";
    const runtimeRequests: { target: RuntimeTarget; path: string }[] = [];
    const listApps = vi.fn(async (target: RuntimeTarget) => {
      if (typeof target === 'object' && target.env === 'dev') {
        throw new HubError(raw502, 502, 'command_failed');
      }
      return ['pirate-agent'];
    });
    const base = createFakeHubClient({
      listAgents: async () => ({ schema: 'agents-list/v1', rows: PIRATE_ROWS, notes: [] }),
      listApps,
      listRuntimeApps: listApps,
    });
    testHubClient = withHubOverrides(base, {
        runtime: (target) => {
          const inner = base.runtime(target);
          return {
            ...inner,
            request: async <T,>(path: string, init?: Parameters<typeof inner.request>[1]) => {
              runtimeRequests.push({ target, path });
              return inner.request<T>(path, init);
            },
            sse: (path, init) => {
              runtimeRequests.push({ target, path });
              return inner.sse(path, init);
            },
          };
        },
      });

    renderPlayground(`/agents/pirate-agent${ROUTES.DEV_TOOLS_ADK_PLAYGROUND}?env=dev`);

    const errBanner = await waitFor(() => {
      const el = document.querySelector<HTMLElement>('[data-composer-banner-error]');
      expect(el).toBeTruthy();
      return el!;
    });
    expect(errBanner.getAttribute('role')).toBe('alert');
    expect(errBanner.textContent).toContain('pirate-dogfood-4180');
    expect(errBanner.textContent).toContain("Cloud Run service 'projects/my-gcp-project/locations/us-central1/services/pirate-dogfood-4180' was not found.");
    expect(document.getElementById('adk-try-switcher')?.textContent).toContain(ACC_ENV_DEV);

    // Composer is disabled so the user cannot silently chat with local.
    const textarea = screen.getByPlaceholderText('Message pirate-agent') as HTMLTextAreaElement;
    expect(textarea.disabled).toBe(true);
    expect(runtimeRequests.filter((r) => typeof r.target === 'string' && r.path.includes('run_sse'))).toEqual([]);

    // Direct Switch to Local action clears ?env=dev and returns to Local.
    const backBtn = screen.getByRole('button', { name: ADK_TRY_SWITCH_TO_LOCAL });
    fireEvent.click(backBtn);
    await waitFor(() => {
      expect(screen.getByTestId('where').textContent).toBe(`/agents/pirate-agent${ROUTES.DEV_TOOLS_ADK_PLAYGROUND}`);
    });
    expect(document.querySelector('[data-composer-banner-error]')).toBeNull();
    expect((screen.getByPlaceholderText('Message pirate-agent') as HTMLTextAreaElement).disabled).toBe(false);
  });

  it('honors ?env=dev when the deployed runtime is reachable and sends to envs/dev, never local', async () => {
    const deployedTargets: RuntimeTarget[] = [];
    const listApps = vi.fn(async () => ['pirate-agent']);
    const liveRows: AgentRow[] = [
      PIRATE_ROWS[0],
      { ...PIRATE_ROWS[1], state: 'deployed', you_can: ['view', 'chat'], attention: undefined },
    ];
    const base = createFakeHubClient({
      listAgents: async () => ({ schema: 'agents-list/v1', rows: liveRows, notes: [] }),
      listApps,
      listRuntimeApps: listApps,
    });
    testHubClient = withHubOverrides(base, {
        runtime: (target) => {
          const inner = base.runtime(target);
          return {
            ...inner,
            request: async <T,>(path: string, init?: Parameters<typeof inner.request>[1]) => {
              if (path.includes('/sessions')) deployedTargets.push(target);
              return inner.request<T>(path, init);
            },
            sse: (path, init) => {
              if (path.includes('run_sse')) deployedTargets.push(target);
              return inner.sse(path, init);
            },
          };
        },
      });

    renderPlayground(`/agents/pirate-agent${ROUTES.DEV_TOOLS_ADK_PLAYGROUND}?env=dev`);

    await waitFor(() => {
      expect(document.getElementById('adk-try-switcher')?.textContent).toContain(ACC_ENV_DEV);
    });
    expect(document.querySelector('[data-composer-banner-error]')).toBeNull();
    const textarea = screen.getByPlaceholderText('Message pirate-agent') as HTMLTextAreaElement;
    expect(textarea.disabled).toBe(false);
    fireEvent.input(textarea, { target: { value: 'ahoy' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send prompt' }));
    await waitFor(() => expect(deployedTargets.length).toBeGreaterThan(0));
    expect(deployedTargets.every((t) => typeof t === 'object' && t.agent === 'pirate-agent' && t.env === 'dev')).toBe(true);
  });

  it('recovers via Try again in the deployed error banner after a transient 502', async () => {
    let calls = 0;
    const listApps = vi.fn(async (target: RuntimeTarget) => {
      if (typeof target === 'object' && target.env === 'dev') {
        calls += 1;
        if (calls === 1) throw new HubError('Bad Gateway', 502, 'command_failed');
      }
      return ['pirate-agent'];
    });
    testHubClient = createFakeHubClient({
        listAgents: async () => ({ schema: 'agents-list/v1', rows: PIRATE_ROWS, notes: [] }),
        listApps,
        listRuntimeApps: listApps,
      });

    renderPlayground(`/agents/pirate-agent${ROUTES.DEV_TOOLS_ADK_PLAYGROUND}?env=dev`);

    await waitFor(() => expect(document.querySelector('[data-composer-banner-error]')).toBeTruthy());
    expect((screen.getByPlaceholderText('Message pirate-agent') as HTMLTextAreaElement).disabled).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: BUTTON_TRY_AGAIN }));
    await waitFor(() => expect(document.querySelector('[data-composer-banner-error]')).toBeNull());
    expect((screen.getByPlaceholderText('Message pirate-agent') as HTMLTextAreaElement).disabled).toBe(false);
    expect(calls).toBeGreaterThanOrEqual(2);
  });

  it('does not gate the deployed composer on a 404 from a runtime without /list-apps', async () => {
    expect(isRuntimeUnreachable(new HubError('Not Found', 404, 'not_found'))).toBe(false);
    expect(isRuntimeUnreachable(new HubError('Bad Gateway', 502, 'command_failed'))).toBe(true);
    expect(isRuntimeUnreachable(new TypeError('Failed to fetch'))).toBe(true);

    const listApps = vi.fn(async (target: RuntimeTarget) => {
      if (typeof target === 'object' && target.env === 'dev') {
        throw new HubError('Not Found', 404, 'not_found');
      }
      return ['pirate-agent'];
    });
    const liveRows: AgentRow[] = [
      PIRATE_ROWS[0],
      { ...PIRATE_ROWS[1], state: 'deployed', you_can: ['view', 'chat'], attention: undefined },
    ];
    testHubClient = createFakeHubClient({
        listAgents: async () => ({ schema: 'agents-list/v1', rows: liveRows, notes: [] }),
        listApps,
        listRuntimeApps: listApps,
      });

    renderPlayground(`/agents/pirate-agent${ROUTES.DEV_TOOLS_ADK_PLAYGROUND}?env=dev`);

    await waitFor(() => expect(listApps).toHaveBeenCalled());
    await waitFor(() => expect(document.getElementById('adk-try-switcher')?.textContent).toContain(ACC_ENV_DEV));
    expect(document.querySelector('[data-composer-banner-error]')).toBeNull();
    expect((screen.getByPlaceholderText('Message pirate-agent') as HTMLTextAreaElement).disabled).toBe(false);
  });

  it('shows the error banner immediately on ?env=nonexistent-env (404 not_deployed) and never calls local runtime', async () => {
    const localCalls: string[] = [];
    const deployedCalls: string[] = [];

    const listApps = vi.fn(async (target: RuntimeTarget) => {
      if (typeof target === 'string') {
        localCalls.push('list-apps');
        return ['pirate-agent'];
      }
      deployedCalls.push(`${target.env}:list-apps`);
      throw new HubError('pirate-agent (nonexistent-env) has no deployment.', 404, 'not_deployed');
    });
    const base = createFakeHubClient({
      listAgents: async () => ({ schema: 'agents-list/v1', rows: [PIRATE_ROWS[0]], notes: [] }),
      listApps,
      listRuntimeApps: listApps,
    });
    testHubClient = withHubOverrides(base, {
        runtime: (target) => {
          const inner = base.runtime(target);
          return {
            ...inner,
            request: async (path: string) => {
              if (typeof target === 'string') localCalls.push(path);
              else deployedCalls.push(`${target.env}:${path}`);
              throw new HubError('pirate-agent (nonexistent-env) has no deployment.', 404, 'not_deployed');
            },
          };
        },
      });

    renderPlayground(`/agents/pirate-agent${ROUTES.DEV_TOOLS_ADK_PLAYGROUND}?env=nonexistent-env`);

    const errBanner = await waitFor(() => {
      const el = document.querySelector<HTMLElement>('[data-composer-banner-error]');
      expect(el).toBeTruthy();
      return el!;
    });
    expect(errBanner.getAttribute('role')).toBe('alert');
    expect(errBanner.textContent).toContain('pirate-agent (nonexistent-env) has no deployment.');
    expect((screen.getByPlaceholderText('Message pirate-agent') as HTMLTextAreaElement).disabled).toBe(true);

    // Never leaks local Harness card, Workspace, Composition, or Permissions shield.
    expect(document.getElementById('adk-playground-panel-harness')).toBeNull();
    expect(document.getElementById('adk-playground-panel-workspace')).toBeNull();
    expect(document.getElementById('adk-playground-panel-composition')).toBeNull();
    expect(localCalls).toEqual([]);
    expect(deployedCalls).toContain('nonexistent-env:list-apps');
  });

  it('routes every runtime read to envs/dev, loads deployed agent graph, and shows signed-in email in banner', async () => {
    const localCalls: string[] = [];
    const graphQueries: Array<{ agent: string; env?: string }> = [];

    const liveRows: AgentRow[] = [
      PIRATE_ROWS[0],
      { ...PIRATE_ROWS[1], state: 'deployed', you_can: ['view', 'chat'], attention: undefined },
    ];
    const listApps = vi.fn(async (target: RuntimeTarget) => {
      if (typeof target === 'string') {
        localCalls.push('list-apps');
        return ['pirate-agent'];
      }
      return ['app'];
    });
    const base = createFakeHubClient({
      getSession: async () => ({
        schema: 'hub-session/v1',
        host: 'local',
        signed_in: true,
        email: 'dev@example.com',
        credential_source: 'adc_user',
        catalog_projects: ['my-gcp-project'],
        capabilities: { cloud_writes: true },
        notes: [],
      }),
      listAgents: async () => ({ schema: 'agents-list/v1', rows: liveRows, notes: [] }),
      listApps,
      listRuntimeApps: listApps,
    });
    testHubClient = withHubOverrides(base, {
        getAgentGraph: async (agent, query) => {
          graphQueries.push({ agent, env: query?.env });
          return {
            schema_version: 'agent-graph/v1',
            app: 'app',
            root_name: 'pirate_agent',
            framework: 'adk',
            layout: 'tree',
            entry: 'pirate_agent',
            nodes: [
              {
                id: 'pirate_agent',
                kind: 'agent',
                description: 'Pirate translator',
                tools: [{ name: 'translate_to_pirate_slang', description: 'Translates text' }],
              },
            ],
            edges: [],
            provenance: { source: 'runtime_api', completeness: 'full' },
          };
        },
        runtime: (target) => {
          const inner = base.runtime(target);
          return {
            ...inner,
            request: async <T,>(path: string, init?: Parameters<typeof inner.request>[1]) => {
              if (typeof target === 'string') {
                localCalls.push(path);
                return inner.request<T>(path, init);
              }
              if (path === '/openapi.json') {
                return { paths: {} } as T;
              }
              return inner.request<T>(path, init);
            },
          };
        },
      });

    renderPlayground(`/agents/pirate-agent${ROUTES.DEV_TOOLS_ADK_PLAYGROUND}?env=dev`);

    await waitFor(() => {
      expect(document.getElementById('adk-try-switcher')?.textContent).toContain(ACC_ENV_DEV);
      expect(document.getElementById('adk-try-edit-user')?.textContent).toBe('dev@example.com');
    });
    expect(document.querySelector('[data-composer-banner]')?.textContent).not.toContain('as user');

    await waitFor(() => {
      expect(graphQueries).toContainEqual({ agent: 'pirate-agent', env: 'dev' });
    });

    // Zero requests sent to the local runtime.
    expect(localCalls).toEqual([]);
    // Deployed graph counts come from /api/v1/agents/{agent}/graph?env=dev.
    await waitFor(() => {
      expect(document.getElementById('adk-playground-panel-graph')?.textContent).toContain('1 agent, 1 tool');
    });
  });

  it('drops "as ..." from the deployed banner when session email is unknown and clears Trace Processing on send failure', async () => {
    const liveRows: AgentRow[] = [
      PIRATE_ROWS[0],
      { ...PIRATE_ROWS[1], state: 'deployed', you_can: ['view', 'chat'], attention: undefined },
    ];
    const base = createFakeHubClient({
      getSession: async () => ({
        schema: 'hub-session/v1',
        host: 'local',
        signed_in: false,
        credential_source: 'adc_missing',
        catalog_projects: [],
        capabilities: { cloud_writes: false },
        notes: [],
      }),
      listAgents: async () => ({ schema: 'agents-list/v1', rows: liveRows, notes: [] }),
      listApps: async () => ['app'],
      listRuntimeApps: async () => ['app'],
    });
    testHubClient = withHubOverrides(base, {
        runtime: (target) => {
          const inner = base.runtime(target);
          return {
            ...inner,
            request: async <T,>(path: string, init?: Parameters<typeof inner.request>[1]) => {
              if (path === '/openapi.json') return { paths: {} } as T;
              if (init?.method === 'POST' && path.includes('/sessions')) {
                throw new HubError('Cloud Run returned 500', 500, 'runtime_error');
              }
              return inner.request<T>(path, init);
            },
          };
        },
      });

    renderPlayground(`/agents/pirate-agent${ROUTES.DEV_TOOLS_ADK_PLAYGROUND}?env=dev`);

    await waitFor(() => {
      expect(document.getElementById('adk-try-switcher')?.textContent).toContain(ACC_ENV_DEV);
    });
    expect(document.getElementById('adk-try-edit-user')).toBeNull();
    expect(document.querySelector('[data-composer-banner-user]')).toBeNull();
    expect(document.querySelector('[data-composer-banner]')?.textContent).not.toContain('as user');

    // Sending a message whose session creation fails surfaces the error and never sticks Trace on Processing.
    const textarea = screen.getByPlaceholderText('Message pirate-agent') as HTMLTextAreaElement;
    fireEvent.input(textarea, { target: { value: 'hello deployed' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send prompt' }));

    await waitFor(() => {
      expect(screen.getByText(/Cloud Run returned 500/)).toBeTruthy();
    });
    expect(document.getElementById('adk-playground-panel-trace')?.textContent).not.toContain(
      ADK_PANEL_TRACE_STATUS_PROCESSING,
    );
  });
});
