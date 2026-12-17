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
 * Regression tests for switching agents, same-name local repos (`?repo=`), and local/deployed targets
 * (`?env=` / `?try=`) inside the Playground without reloading the page.
 */
import React, { useEffect } from 'react';
import { MemoryRouter, Route, Routes, useLocation, useNavigate, type NavigateFunction } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { ROUTES } from '../../../routes.ts';
import {
  clearHubClientCaches,
  withHubOverrides,
  type AgentRow,
  type HubClient,
  type RuntimeTarget,
} from '../../../hub/index.ts';
import { createFakeHubClient } from '../../../hub/testing/index.ts';
import { HubError, PlatformQueryProvider } from '../../../platform/query/index.ts';
import { clearRuntimeAppNameCache } from '../../../platform/core/runtimeScope.ts';
import { resetArchetypeProbes } from '../../../archetypes/registry.ts';
import { isPlaygroundBusy, setPlaygroundBusy } from '../../../platform/playground/playgroundBusy.ts';
import {
  ACC_ENV_DEV,
  ACC_ENV_LOCAL,
  ADK_PLAYGROUND_VIEW_DEPLOYMENTS,
  adkPlaygroundLocalRuntimeUnsupported,
} from '../../../copy.ts';
import { PlaygroundView } from '../PlaygroundView.tsx';

interface RecordedCall {
  kind: 'request' | 'sse';
  target: RuntimeTarget;
  path: string;
  method?: string;
}

const targetKey = (t: RuntimeTarget) =>
  typeof t === 'string' ? t : `${t.agent}|${t.env ?? ''}|${t.repo ?? ''}`;

const makeSession = (id: string, appName: string, userText: string, replyText: string) => ({
  id,
  appName,
  userId: 'user',
  state: {},
  lastUpdateTime: 10,
  events: [
    {
      id: `${id}-u1`,
      invocationId: `${id}-inv`,
      author: 'user',
      timestamp: 1,
      content: { role: 'user', parts: [{ text: userText }] },
    },
    {
      id: `${id}-m1`,
      invocationId: `${id}-inv`,
      author: appName,
      timestamp: 2,
      content: { role: 'model', parts: [{ text: replyText }] },
    },
  ],
});

let activeQc: QueryClient | null = null;
let goTo: NavigateFunction | null = null;

const NavCapture: React.FC = () => {
  const navigate = useNavigate();
  const loc = useLocation();
  useEffect(() => {
    goTo = navigate;
  }, [navigate]);
  return <span data-testid="where">{`${loc.pathname}${loc.search}`}</span>;
};

function renderPlayground(client: HubClient, entry: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  activeQc = qc;
  return render(
    <ThemeProvider>
      <PlatformQueryProvider client={client} queryClient={qc}>
        <MemoryRouter initialEntries={[entry]}>
          <Routes>
            <Route path={`/agents/:app${ROUTES.DEV_TOOLS_ADK_PLAYGROUND}`} element={<PlaygroundView />} />
          </Routes>
          <NavCapture />
        </MemoryRouter>
      </PlatformQueryProvider>
    </ThemeProvider>,
  );
}

afterEach(async () => {
  cleanup();
  goTo = null;
  setPlaygroundBusy(false);
  if (activeQc) {
    await activeQc.cancelQueries();
    activeQc.clear();
    activeQc = null;
  }
  clearRuntimeAppNameCache();
  clearHubClientCaches();
  resetArchetypeProbes();
  window.localStorage.clear();
  window.sessionStorage.clear();
});

describe('Playground in-place switching without page reload', () => {
  it('switches from agent A to agent B cleanly, resets conversation/sessions, targets B, and stays non-busy at idle', async () => {
    const calls: RecordedCall[] = [];
    const rows: AgentRow[] = [
      { agent: 'alpha_agent', target: 'local', where: '/code/alpha_agent', state: 'linked', you_can: ['build', 'chat'], stage: 'Build' },
      { agent: 'beta_agent', target: 'local', where: '/code/beta_agent', state: 'linked', you_can: ['build', 'chat'], stage: 'Build' },
    ];
    const sessionsByAgent: Record<string, ReturnType<typeof makeSession>[]> = {
      alpha_agent: [makeSession('s-alpha', 'alpha_agent', 'Hello alpha', 'Reply from alpha')],
      beta_agent: [makeSession('s-beta', 'beta_agent', 'Hello beta', 'Reply from beta')],
    };

    const base = createFakeHubClient({
      transport: 'http',
      listAgents: async () => ({ schema: 'agents-list/v1', rows, notes: [] }),
      listApps: async (target) => [typeof target === 'string' ? target : target.agent],
      listRuntimeApps: async (target) => [typeof target === 'string' ? target : target.agent],
    });
    const client = withHubOverrides(base, {
      runtime: (target) => {
        const agent = typeof target === 'string' ? target : target.agent;
        return {
          agent,
          env: typeof target === 'string' ? undefined : target.env,
          request: (async <T,>(path: string, init?: { method?: string }) => {
            calls.push({ kind: 'request', target, path, method: init?.method });
            if (path.endsWith('/sessions') && init?.method === 'POST') {
              const created = { id: `new-${agent}`, appName: agent, userId: 'user', state: {}, events: [], lastUpdateTime: 20 };
              sessionsByAgent[agent] = [...(sessionsByAgent[agent] ?? []), created];
              return created as T;
            }
            if (path.endsWith('/sessions')) {
              return (sessionsByAgent[agent] ?? []) as T;
            }
            const m = /\/sessions\/([^/]+)$/.exec(path);
            if (m) {
              const found = (sessionsByAgent[agent] ?? []).find((s) => s.id === m[1]);
              return (found ?? { id: m[1], appName: agent, userId: 'user', state: {}, events: [], lastUpdateTime: 20 }) as T;
            }
            if (path.endsWith('/artifacts') || path.includes('/trace/')) return [] as T;
            if (path === '/openapi.json') throw new HubError('Not Found', 404, 'not_found');
            return undefined as T;
          }) as ReturnType<HubClient['runtime']>['request'],
          sse: (async function* <T,>(path: string, rawBody?: unknown) {
            calls.push({ kind: 'sse', target, path });
            const body = rawBody as { sessionId?: string; newMessage?: { parts?: { text?: string }[] } } | undefined;
            const reply = {
              id: `reply-${agent}`,
              invocationId: `inv-${agent}`,
              author: agent,
              timestamp: 21,
              content: { role: 'model' as const, parts: [{ text: `Fresh reply from ${agent}` }] },
            };
            const sess = (sessionsByAgent[agent] ?? []).find((s) => s.id === body?.sessionId);
            if (sess) {
              sess.events = [
                ...sess.events,
                {
                  id: `u-${agent}`,
                  invocationId: `inv-${agent}`,
                  author: 'user',
                  timestamp: 20,
                  content: { role: 'user' as const, parts: [{ text: body?.newMessage?.parts?.[0]?.text ?? '' }] },
                },
                reply,
              ];
            }
            yield reply as T;
          }) as ReturnType<HubClient['runtime']>['sse'],
        };
      },
    });

    renderPlayground(client, `/agents/alpha_agent${ROUTES.DEV_TOOLS_ADK_PLAYGROUND}?session=s-alpha`);

    await waitFor(() => expect(screen.getByText('Reply from alpha')).toBeTruthy());
    // Streaming defaults on, yet idle Playground must never report busy (otherwise CLI follow switches block).
    expect(isPlaygroundBusy()).toBe(false);

    // Switch to beta_agent without reloading the page.
    await act(async () => {
      goTo!(`/agents/beta_agent${ROUTES.DEV_TOOLS_ADK_PLAYGROUND}`);
    });

    await waitFor(() => expect(screen.queryByText('Reply from alpha')).toBeNull());
    await waitFor(() => expect(screen.getByPlaceholderText('Message beta_agent')).toBeTruthy());
    await waitFor(() =>
      expect(calls.some((c) => c.kind === 'request' && targetKey(c.target) === 'beta_agent' && c.path.endsWith('/sessions'))).toBe(true),
    );

    const beforeSend = calls.length;
    const textarea = screen.getByPlaceholderText('Message beta_agent') as HTMLTextAreaElement;
    fireEvent.input(textarea, { target: { value: 'Ping beta' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send prompt' }));

    await waitFor(() => expect(screen.getByText('Fresh reply from beta_agent')).toBeTruthy());
    const afterSend = calls.slice(beforeSend);
    expect(afterSend.some((c) => c.kind === 'sse' && targetKey(c.target) === 'beta_agent')).toBe(true);
    expect(afterSend.some((c) => targetKey(c.target) === 'alpha_agent')).toBe(false);
  });

  it('switches between two same-name local repos (?repo=/code/repo-a -> ?repo=/code/repo-b) without reloading', async () => {
    const calls: RecordedCall[] = [];
    const rows: AgentRow[] = [
      { agent: 'shared_bot', target: 'local', where: '/code/repo-a', state: 'linked', you_can: ['build', 'chat'], stage: 'Build' },
      { agent: 'shared_bot', target: 'local', where: '/code/repo-b', state: 'linked', you_can: ['build', 'chat'], stage: 'Build' },
    ];
    const repoASession = makeSession('s-repo-a', 'shared_bot', 'Hi repo A', 'From repo A');
    const repoBSession = makeSession('s-repo-b', 'shared_bot', 'Hi repo B', 'From repo B');

    const sessionsByRepo: Record<string, ReturnType<typeof makeSession>[]> = {
      '/code/repo-a': [repoASession],
      '/code/repo-b': [repoBSession],
    };

    const base = createFakeHubClient({
      transport: 'http',
      listAgents: async () => ({ schema: 'agents-list/v1', rows, notes: [] }),
      listApps: async () => ['shared_bot'],
      listRuntimeApps: async () => ['shared_bot'],
    });
    const client = withHubOverrides(base, {
      runtime: (target) => {
        const repo = (typeof target === 'string' ? undefined : target.repo) ?? '/code/repo-a';
        return {
          agent: 'shared_bot',
          env: typeof target === 'string' ? undefined : target.env,
          request: (async <T,>(path: string, init?: { method?: string }) => {
            calls.push({ kind: 'request', target, path, method: init?.method });
            if (path.endsWith('/sessions') && init?.method === 'POST') {
              const id = repo === '/code/repo-b' ? 'new-b' : 'new-a';
              const created = { id, appName: 'shared_bot', userId: 'user', state: {}, events: [], lastUpdateTime: 30 };
              sessionsByRepo[repo] = [...(sessionsByRepo[repo] ?? []), created];
              return created as T;
            }
            if (path.endsWith('/sessions')) {
              return (sessionsByRepo[repo] ?? []) as T;
            }
            const m = /\/sessions\/([^/]+)$/.exec(path);
            if (m) {
              const found = (sessionsByRepo[repo] ?? []).find((s) => s.id === m[1]);
              return (found ?? { id: m[1], appName: 'shared_bot', userId: 'user', state: {}, events: [], lastUpdateTime: 30 }) as T;
            }
            if (path.endsWith('/artifacts') || path.includes('/trace/')) return [] as T;
            if (path === '/openapi.json') throw new HubError('Not Found', 404, 'not_found');
            return undefined as T;
          }) as ReturnType<HubClient['runtime']>['request'],
          sse: (async function* <T,>(path: string, rawBody?: unknown) {
            calls.push({ kind: 'sse', target, path });
            const body = rawBody as { sessionId?: string; newMessage?: { parts?: { text?: string }[] } } | undefined;
            const tag = repo === '/code/repo-b' ? 'repo B' : 'repo A';
            const reply = {
              id: `reply-${tag}`,
              invocationId: `inv-${tag}`,
              author: 'shared_bot',
              timestamp: 31,
              content: { role: 'model' as const, parts: [{ text: `Live reply from ${tag}` }] },
            };
            const sess = (sessionsByRepo[repo] ?? []).find((s) => s.id === body?.sessionId);
            if (sess) {
              sess.events = [
                ...sess.events,
                {
                  id: `u-${tag}`,
                  invocationId: `inv-${tag}`,
                  author: 'user',
                  timestamp: 30,
                  content: { role: 'user' as const, parts: [{ text: body?.newMessage?.parts?.[0]?.text ?? '' }] },
                },
                reply,
              ];
            }
            yield reply as T;
          }) as ReturnType<HubClient['runtime']>['sse'],
        };
      },
    });

    renderPlayground(client, `/agents/shared_bot${ROUTES.DEV_TOOLS_ADK_PLAYGROUND}?repo=%2Fcode%2Frepo-a&session=s-repo-a`);

    await waitFor(() => expect(screen.getByText('From repo A')).toBeTruthy());
    expect(
      calls.some(
        (c) =>
          c.kind === 'request' &&
          typeof c.target === 'object' &&
          c.target.repo === '/code/repo-a' &&
          c.path.endsWith('/sessions/s-repo-a'),
      ),
    ).toBe(true);

    // Switch to the second repo with the same agent name without reloading.
    await act(async () => {
      goTo!(`/agents/shared_bot${ROUTES.DEV_TOOLS_ADK_PLAYGROUND}?repo=%2Fcode%2Frepo-b`);
    });

    await waitFor(() => expect(screen.queryByText('From repo A')).toBeNull());
    await waitFor(() =>
      expect(
        calls.some(
          (c) =>
            c.kind === 'request' &&
            typeof c.target === 'object' &&
            c.target.repo === '/code/repo-b' &&
            c.path.endsWith('/sessions'),
        ),
      ).toBe(true),
    );

    const beforeSend = calls.length;
    const textarea = screen.getByPlaceholderText('Message shared_bot') as HTMLTextAreaElement;
    fireEvent.input(textarea, { target: { value: 'Ping repo B' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send prompt' }));

    await waitFor(() => expect(screen.getByText('Live reply from repo B')).toBeTruthy());
    const afterSend = calls.slice(beforeSend);
    expect(
      afterSend.some(
        (c) => c.kind === 'sse' && typeof c.target === 'object' && c.target.repo === '/code/repo-b',
      ),
    ).toBe(true);
    expect(
      afterSend.some((c) => typeof c.target === 'object' && c.target.repo === '/code/repo-a'),
    ).toBe(false);
  });

  it('switches between local and deployed (?env=dev) and back to local without reloading', async () => {
    const calls: RecordedCall[] = [];
    const rows: AgentRow[] = [
      { agent: 'alpha_agent', target: 'local', where: '/code/alpha_agent', state: 'linked', you_can: ['build', 'chat'], stage: 'Build' },
      {
        agent: 'alpha_agent',
        env: 'dev',
        target: 'cloud_run',
        where: 'projects/p/locations/us-central1/services/alpha-dev',
        state: 'deployed',
        you_can: ['view', 'chat'],
        stage: 'Dev',
        url: 'https://alpha-dev.run.app',
      },
    ];
    const localSession = makeSession('s-local', 'alpha_agent', 'Local hi', 'Local reply');

    const localSessions: ReturnType<typeof makeSession>[] = [localSession];

    const base = createFakeHubClient({
      transport: 'http',
      listAgents: async () => ({ schema: 'agents-list/v1', rows, notes: [] }),
      listApps: async () => ['alpha_agent'],
      listRuntimeApps: async () => ['alpha_agent'],
    });
    const client = withHubOverrides(base, {
      runtime: (target) => {
        const env = typeof target === 'string' ? undefined : target.env;
        return {
          agent: 'alpha_agent',
          env,
          request: (async <T,>(path: string, init?: { method?: string }) => {
            calls.push({ kind: 'request', target, path, method: init?.method });
            if (path.endsWith('/sessions') && init?.method === 'POST') {
              const created = { id: env ? `dep-${env}` : 'local-new', appName: 'alpha_agent', userId: 'user', state: {}, events: [], lastUpdateTime: 40 };
              if (!env) localSessions.push(created);
              return created as T;
            }
            if (path.endsWith('/sessions')) return localSessions as T;
            const m = /\/sessions\/([^/]+)$/.exec(path);
            if (m) {
              const found = localSessions.find((s) => s.id === m[1]);
              return (found ?? { id: m[1], appName: 'alpha_agent', userId: 'user', state: {}, events: [], lastUpdateTime: 40 }) as T;
            }
            if (path.endsWith('/artifacts') || path.includes('/trace/')) return [] as T;
            if (path === '/openapi.json') throw new HubError('Not Found', 404, 'not_found');
            return undefined as T;
          }) as ReturnType<HubClient['runtime']>['request'],
          sse: (async function* <T,>(path: string, rawBody?: unknown) {
            calls.push({ kind: 'sse', target, path });
            const body = rawBody as { sessionId?: string; newMessage?: { parts?: { text?: string }[] } } | undefined;
            const reply = {
              id: `reply-${env ?? 'local'}`,
              invocationId: `inv-${env ?? 'local'}`,
              author: 'alpha_agent',
              timestamp: 41,
              content: { role: 'model' as const, parts: [{ text: env ? `Deployed ${env} reply` : 'Local fresh reply' }] },
            };
            if (!env) {
              const sess = localSessions.find((s) => s.id === body?.sessionId);
              if (sess) {
                sess.events = [
                  ...sess.events,
                  {
                    id: 'u-local-new',
                    invocationId: 'inv-local',
                    author: 'user',
                    timestamp: 40,
                    content: { role: 'user' as const, parts: [{ text: body?.newMessage?.parts?.[0]?.text ?? '' }] },
                  },
                  reply,
                ];
              }
            }
            yield reply as T;
          }) as ReturnType<HubClient['runtime']>['sse'],
        };
      },
    });

    renderPlayground(client, `/agents/alpha_agent${ROUTES.DEV_TOOLS_ADK_PLAYGROUND}?session=s-local`);
    await waitFor(() => expect(screen.getByText('Local reply')).toBeTruthy());
    expect(document.getElementById('adk-try-switcher')?.textContent).toContain(ACC_ENV_LOCAL);

    // Switch Local -> Deployed (?env=dev) in place.
    await act(async () => {
      goTo!(`/agents/alpha_agent${ROUTES.DEV_TOOLS_ADK_PLAYGROUND}?env=dev`);
    });
    await waitFor(() => expect(screen.queryByText('Local reply')).toBeNull());
    await waitFor(() => expect(document.getElementById('adk-try-switcher')?.textContent).toContain(ACC_ENV_DEV));

    const beforeDepSend = calls.length;
    fireEvent.input(screen.getByPlaceholderText('Message alpha_agent'), { target: { value: 'Ping dev' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send prompt' }));
    await waitFor(() => expect(screen.getByText('Deployed dev reply')).toBeTruthy());
    const depCalls = calls.slice(beforeDepSend);
    expect(depCalls.some((c) => c.kind === 'sse' && typeof c.target === 'object' && c.target.env === 'dev')).toBe(true);

    // Switch Deployed -> Local in place.
    await act(async () => {
      goTo!(`/agents/alpha_agent${ROUTES.DEV_TOOLS_ADK_PLAYGROUND}`);
    });
    await waitFor(() => expect(screen.queryByText('Deployed dev reply')).toBeNull());
    await waitFor(() => expect(document.getElementById('adk-try-switcher')?.textContent).toContain(ACC_ENV_LOCAL));

    const beforeLocalSend = calls.length;
    fireEvent.input(screen.getByPlaceholderText('Message alpha_agent'), { target: { value: 'Back local' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send prompt' }));
    await waitFor(() => expect(screen.getByText('Local fresh reply')).toBeTruthy());
    const localCalls = calls.slice(beforeLocalSend);
    expect(localCalls.some((c) => c.kind === 'sse' && (typeof c.target === 'string' || !c.target.env))).toBe(true);
  });

  it('skips local runtime listApps and listSessions calls when local_runtime_supported is false', async () => {
    const listRuntimeApps = vi.fn(async () => ['ts_agent']);
    const listSessions = vi.fn(async () => []);
    const client = createFakeHubClient({
      listAgents: async () => ({
        schema: 'agents-list/v1',
        rows: [
          {
            agent: 'ts_agent',
            target: 'local',
            where: '~/ts_agent',
            repo: '/ws/ts_agent',
            state: 'not deployed',
            you_can: [],
            stage: 'Build',
          },
        ],
      }),
      getInfo: async () => ({
        schema: 'hub-info/v1',
        api_version: 'v1',
        contract_version: '1.0',
        min_contract_version: '1.0',
        cli: { cli_version: '2.0.0a1', extensions: [] },
        runtimes: [
          {
            agent: 'ts_agent',
            repo: '/ws/ts_agent',
            reachable: false,
            routes: [],
            harness: false,
            debug_trace: false,
            language: 'typescript',
            local_runtime_supported: false,
          },
        ],
      }),
      getAgentGraph: async () => ({
        schema_version: 'agent-graph/v1',
        app: 'ts_agent',
        root_name: 'ts_agent',
        framework: 'adk',
        layout: 'tree',
        entry: 'ts_agent',
        nodes: [{ id: 'ts_agent', kind: 'agent', tools: [] }],
        edges: [],
        provenance: { source: 'manifest_only', completeness: 'partial' },
      }),
      listRuntimeApps,
      listSessions,
    });

    renderPlayground(client, `/agents/ts_agent${ROUTES.DEV_TOOLS_ADK_PLAYGROUND}`);
    const message = adkPlaygroundLocalRuntimeUnsupported('typescript');
    await waitFor(() => expect(screen.getByText(message)).toBeTruthy());
    expect(screen.getByRole('button', { name: ADK_PLAYGROUND_VIEW_DEPLOYMENTS })).toBeTruthy();
    expect(listRuntimeApps).not.toHaveBeenCalled();
    expect(listSessions).not.toHaveBeenCalled();
  });
});
