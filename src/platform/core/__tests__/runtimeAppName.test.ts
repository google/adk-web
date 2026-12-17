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

import { describe, expect, it, vi } from 'vitest';
import {
  clearRuntimeAppNameCache,
  createSession,
  deleteSession,
  getArtifact,
  getEventTrace,
  getSession,
  getSessionTrace,
  isChatUnavailable,
  listArtifacts,
  listSessions,
  renameSession,
  resolveGraphEnv,
  runSse,
  runtimeAppName,
} from '../runtimeScope.ts';
import { createFakeHubClient } from '../../../hub/testing/index.ts';
import { HubError, type AgentRow, type HubClient, type RuntimeClient } from '../../../hub/index.ts';

describe('runtimeAppName', () => {
  it('picks the agent id if listed in runtime apps', async () => {
    const listApps = vi.fn(async () => ['helper', 'my_agent', 'other']);
    const client = createFakeHubClient({ listApps });

    const resolved = await runtimeAppName(client, 'my_agent');
    expect(resolved).toBe('my_agent');
    expect(listApps).toHaveBeenCalledTimes(1);
  });

  it('picks the only app if agent id is not in the list (deployed ADK app)', async () => {
    const listApps = vi.fn(async () => ['app']);
    const client = createFakeHubClient({ listApps });

    const resolved = await runtimeAppName(client, 'live-helpdesk-ar', 'dev');
    expect(resolved).toBe('app');
    expect(listApps).toHaveBeenCalledWith({ agent: 'live-helpdesk-ar', env: 'dev' }, expect.any(AbortSignal));
  });

  it('picks the first app if multiple apps exist and agent id is not listed', async () => {
    const listApps = vi.fn(async () => ['first_app', 'second_app']);
    const client = createFakeHubClient({ listApps });

    const resolved = await runtimeAppName(client, 'unknown_agent');
    expect(resolved).toBe('first_app');
  });

  it('falls back to agent id if list is empty', async () => {
    const listApps = vi.fn(async () => []);
    const client = createFakeHubClient({ listApps });

    const resolved = await runtimeAppName(client, 'fallback_agent');
    expect(resolved).toBe('fallback_agent');
  });

  it('caches the resolved name per client and target and re-queries after cache clear', async () => {
    const listAppsA = vi.fn(async () => ['app_a']);
    const listAppsB = vi.fn(async () => ['app_b']);
    const clientA = createFakeHubClient({ listApps: listAppsA });
    const clientB = createFakeHubClient({ listApps: listAppsB });

    expect(await runtimeAppName(clientA, 'agent_x', 'dev')).toBe('app_a');
    expect(await runtimeAppName(clientA, 'agent_x', 'dev')).toBe('app_a');
    expect(await runtimeAppName(clientB, 'agent_x', 'dev')).toBe('app_b');
    expect(listAppsA).toHaveBeenCalledTimes(1);
    expect(listAppsB).toHaveBeenCalledTimes(1);

    clearRuntimeAppNameCache(clientA);
    await runtimeAppName(clientA, 'agent_x', 'dev');
    await runtimeAppName(clientB, 'agent_x', 'dev');
    expect(listAppsA).toHaveBeenCalledTimes(2);
    expect(listAppsB).toHaveBeenCalledTimes(1);
  });

  it('evicts transient errors and empty lists so a subsequent call resolves without a page reload', async () => {
    let calls = 0;
    const listApps = vi.fn(async () => {
      calls += 1;
      if (calls === 1) throw new Error('502 Bad Gateway');
      if (calls === 2) return [];
      return ['resolved_app'];
    });
    const client = createFakeHubClient({ listApps });

    expect(await runtimeAppName(client, 'cold_agent')).toBe('cold_agent');
    expect(await runtimeAppName(client, 'cold_agent')).toBe('cold_agent');
    expect(await runtimeAppName(client, 'cold_agent')).toBe('resolved_app');
    expect(await runtimeAppName(client, 'cold_agent')).toBe('resolved_app');
    expect(listApps).toHaveBeenCalledTimes(3);
  });

  it('caches same-name local repos separately by repo path', async () => {
    const listApps = vi.fn(async (target) => {
      const repo = typeof target === 'object' ? target.repo : undefined;
      return [repo === '/code/repo-b' ? 'app_b' : 'app_a'];
    });
    const client = createFakeHubClient({ listApps });

    expect(await runtimeAppName(client, 'dup_agent', undefined, '/code/repo-a')).toBe('app_a');
    expect(await runtimeAppName(client, 'dup_agent', undefined, '/code/repo-b')).toBe('app_b');
    expect(listApps).toHaveBeenCalledTimes(2);
    expect(listApps).toHaveBeenNthCalledWith(1, { agent: 'dup_agent', repo: '/code/repo-a' }, expect.any(AbortSignal));
    expect(listApps).toHaveBeenNthCalledWith(2, { agent: 'dup_agent', repo: '/code/repo-b' }, expect.any(AbortSignal));
  });
});

describe('resolveGraphEnv', () => {
  it('returns undefined when agent has a local row', async () => {
    const rows: AgentRow[] = [
      { agent: 'my_agent', target: 'local', where: '~/code/my_agent', state: 'linked', you_can: ['view'], stage: 'Build' },
      { agent: 'my_agent', target: 'agent_runtime', env: 'prod', where: 'p/r', state: 'deployed', you_can: ['view'], stage: 'Prod' },
    ];
    const client = createFakeHubClient({ listAgents: async () => ({ schema: 'agents-list/v1', rows }) });

    expect(await resolveGraphEnv(client, 'my_agent')).toBeUndefined();
  });

  it('picks deployed env preferring the furthest stage for catalog-only agents', async () => {
    const rows: AgentRow[] = [
      { agent: 'catalog_agent', target: 'agent_runtime', env: 'dev', where: 'p/r', state: 'deployed', you_can: ['view'], stage: 'Dev' },
      { agent: 'catalog_agent', target: 'cloud_run', env: 'prod', where: 'p/r', state: 'deployed', you_can: ['view'], stage: 'Prod' },
      { agent: 'catalog_agent', target: 'gke', env: 'staging', where: 'p/r', state: 'deployed', you_can: ['view'], stage: 'Staging' },
    ];
    const client = createFakeHubClient({ listAgents: async () => ({ schema: 'agents-list/v1', rows }) });

    expect(await resolveGraphEnv(client, 'catalog_agent')).toBe('prod');
  });

  it('returns undefined when catalog agent has no deployed rows', async () => {
    const rows: AgentRow[] = [];
    const client = createFakeHubClient({ listAgents: async () => ({ schema: 'agents-list/v1', rows }) });

    expect(await resolveGraphEnv(client, 'missing_agent')).toBeUndefined();
  });
});

describe('sessions and runSse use runtimeAppName', () => {
  it('routes createSession on deployed targets and local session/artifact helpers to resolved app name', async () => {
    const request = vi.fn(async (path: string) => {
      if (path.endsWith('/sessions')) return { id: 's1', appName: 'app', userId: 'custom_user', state: {}, events: [], lastUpdateTime: 0 };
      if (path.includes('/sessions/s1/artifacts/art1.txt')) return { text: 'content' };
      if (path.endsWith('/sessions/s1/artifacts')) return ['art1.txt'];
      if (path.includes('/sessions/s1')) return { id: 's1', appName: 'app', userId: 'custom_user', state: {}, events: [], lastUpdateTime: 0 };
      return undefined;
    });
    const client = createFakeHubClient({
      listApps: async () => ['app'],
      runtime: (target) => ({
        agent: typeof target === 'string' ? target : target.agent,
        env: typeof target === 'string' ? undefined : target.env,
        request: request as unknown as RuntimeClient['request'],
        sse: vi.fn() as unknown as RuntimeClient['sse'],
      }),
    });

    await createSession(client, 'bot', 'custom_user', 'dev');
    expect(request).toHaveBeenCalledWith('/apps/app/users/custom_user/sessions', { method: 'POST', body: {} });

    await listSessions(client, 'bot', 'custom_user');
    expect(request).toHaveBeenCalledWith('/apps/app/users/custom_user/sessions');

    await getSession(client, 'bot', 'custom_user', 's1');
    expect(request).toHaveBeenCalledWith('/apps/app/users/custom_user/sessions/s1');

    await deleteSession(client, 'bot', 'custom_user', 's1');
    expect(request).toHaveBeenCalledWith('/apps/app/users/custom_user/sessions/s1', { method: 'DELETE' });

    const list = await listArtifacts(client, 'bot', 'user', 's1');
    expect(list).toEqual(['art1.txt']);
    expect(request).toHaveBeenCalledWith('/apps/app/users/user/sessions/s1/artifacts');

    const art = await getArtifact(client, 'bot', 'user', 's1', 'art1.txt');
    expect(art).toEqual({ text: 'content' });
    expect(request).toHaveBeenCalledWith('/apps/app/users/user/sessions/s1/artifacts/art1.txt');

    // A given version goes to ADK's versions route on local runtimes.
    await getArtifact(client, 'bot', 'user', 's1', 'art1.txt', undefined, 0);
    expect(request).toHaveBeenCalledWith('/apps/app/users/user/sessions/s1/artifacts/art1.txt/versions/0');
  });

  it('refuses session-store reads, mutations, artifacts, and seeded creates for deployed targets before network dispatch (#476)', async () => {
    const request = vi.fn();
    const listApps = vi.fn(async () => ['app']);
    const catalogOnlyRows: AgentRow[] = [
      { agent: 'catalog_bot', target: 'cloud_run', env: 'prod', where: 'p/r', state: 'deployed', you_can: ['chat'], stage: 'Prod' },
    ];
    const client = createFakeHubClient({
      listAgents: async () => ({ schema: 'agents-list/v1', rows: catalogOnlyRows }),
      listApps,
      runtime: () => ({ agent: 'catalog_bot', request: request as unknown as RuntimeClient['request'], sse: vi.fn() as unknown as RuntimeClient['sse'] }),
    });

    await expect(listSessions(client, 'bot', 'user', 'dev')).rejects.toThrow(/Traces/);
    await expect(getSession(client, 'bot', 'user', 's1', 'dev')).rejects.toThrow(/Traces/);
    await expect(deleteSession(client, 'bot', 'user', 's1', 'dev')).rejects.toThrow(/Traces/);
    await expect(renameSession(client, 'bot', 'user', { id: 's1', state: {} }, 'Title', 'dev')).rejects.toThrow(/Traces/);
    await expect(listArtifacts(client, 'bot', 'user', 's1', 'dev')).rejects.toThrow(/Traces/);
    await expect(getArtifact(client, 'bot', 'user', 's1', 'a.txt', 'dev')).rejects.toThrow(/Traces/);
    await expect(listSessions(client, 'catalog_bot', 'user')).rejects.toThrow(/Traces/);
    await expect(getSession(client, 'catalog_bot', 'user', 's1')).rejects.toThrow(/Traces/);
    expect(request).not.toHaveBeenCalled();
    expect(listApps).not.toHaveBeenCalled();

    await expect(createSession(client, 'bot', 'user', 'dev', { events: [], state: {} })).rejects.toThrow(/Traces/);
    expect(request).not.toHaveBeenCalled();
  });

  it('runSse sets body.appName and calls hub.runSse with resolved app name', async () => {
    const runSseMock = vi.fn(async function* () {
      yield { id: 'e1', author: 'root', content: { role: 'model', parts: [{ text: 'hi' }] } };
    });
    const client = createFakeHubClient({
      listApps: async () => ['app'],
      runSse: runSseMock as unknown as HubClient['runSse'],
    });

    const events: unknown[] = [];
    await runSse(
      client,
      { appName: 'live-helpdesk-ar', userId: 'user', sessionId: 's1', newMessage: { role: 'user', parts: [{ text: 'hello' }] } },
      { onEvent: (e) => events.push(e) },
      '/agents/live-helpdesk-ar/envs/dev/runtime/run_sse',
    );

    expect(events.length).toBe(1);
    expect(runSseMock).toHaveBeenCalledWith(
      { agent: 'live-helpdesk-ar', env: 'dev' },
      'app',
      expect.objectContaining({ appName: 'app' }),
      undefined,
    );
  });

  it('short-circuits session and chat calls when /list-apps returns 503 and recovers once the runtime starts', async () => {
    let broken = true;
    const listRuntimeApps = vi.fn(async () => {
      if (broken) throw new HubError('runtime failed to start', 503, 'runtime_not_running');
      return ['app'];
    });
    const session = { id: 's1', appName: 'app', userId: 'user', state: {}, lastUpdateTime: 1, events: [] };
    const clientListSessions = vi.fn(async () => []);
    const getRuntimeSession = vi.fn(async () => session);
    const request = vi.fn(async () => session);
    const runSseMock = vi.fn(async function* () {});
    const client = createFakeHubClient({
      listAgents: async () => ({
        schema: 'agents-list/v1',
        rows: [{ agent: 'resil-demo', target: 'local', where: '~/resil-demo', state: 'linked', you_can: ['chat'], stage: 'Build' }],
      }),
      listRuntimeApps,
      listSessions: clientListSessions,
      getRuntimeSession,
      runtime: () => ({
        agent: 'resil-demo',
        request: request as unknown as RuntimeClient['request'],
        sse: vi.fn() as unknown as RuntimeClient['sse'],
      }),
      runSse: runSseMock as unknown as HubClient['runSse'],
    });
    const runBody = {
      appName: 'resil-demo',
      userId: 'user',
      sessionId: 's1',
      newMessage: { role: 'user' as const, parts: [{ text: 'hi' }] },
    };

    await expect(listSessions(client, 'resil-demo', 'user')).rejects.toMatchObject({ status: 503, code: 'runtime_not_running' });
    await expect(getSession(client, 'resil-demo', 'user', 's1')).rejects.toMatchObject({ status: 503, code: 'runtime_not_running' });
    await expect(createSession(client, 'resil-demo', 'user')).rejects.toMatchObject({ status: 503, code: 'runtime_not_running' });
    await expect(runSse(client, runBody, { onEvent: () => {} })).rejects.toMatchObject({ status: 503, code: 'runtime_not_running' });
    expect(await isChatUnavailable(client, 'resil-demo')).toBe(false);
    expect(clientListSessions).not.toHaveBeenCalled();
    expect(getRuntimeSession).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
    expect(runSseMock).not.toHaveBeenCalled();

    // Failed probe was evicted so recovery works without a page reload.
    broken = false;
    await expect(listSessions(client, 'resil-demo', 'user')).resolves.toEqual([]);
    await expect(getSession(client, 'resil-demo', 'user', 's1')).resolves.toMatchObject({ id: 's1', appName: 'app' });
    await expect(createSession(client, 'resil-demo', 'user')).resolves.toMatchObject({ id: 's1', appName: 'app' });
    await runSse(client, runBody, { onEvent: () => {} });
    expect(clientListSessions).toHaveBeenCalledWith('resil-demo', 'app');
    expect(getRuntimeSession).toHaveBeenCalledWith('resil-demo', 'app', 's1');
    expect(request).toHaveBeenCalledWith('/apps/app/users/user/sessions', { method: 'POST', body: {} });
    expect(runSseMock).toHaveBeenCalledWith('resil-demo', 'app', expect.objectContaining({ appName: 'app' }), undefined);
  });

  it('still falls back to the agent name in listSessions and createSession when /list-apps returns 404', async () => {
    const listRuntimeApps = vi.fn(async () => {
      throw new HubError('not found', 404, 'not_found');
    });
    const clientListSessions = vi.fn(async () => []);
    const request = vi.fn(async () => ({ id: 's1' }));
    const client = createFakeHubClient({
      listAgents: async () => ({
        schema: 'agents-list/v1',
        rows: [{ agent: 'custom-bot', target: 'local', where: '~/custom-bot', state: 'linked', you_can: ['chat'], stage: 'Build' }],
      }),
      listRuntimeApps,
      listSessions: clientListSessions,
      runtime: () => ({
        agent: 'custom-bot',
        request: request as unknown as RuntimeClient['request'],
        sse: vi.fn() as unknown as RuntimeClient['sse'],
      }),
    });

    await expect(listSessions(client, 'custom-bot', 'user')).resolves.toEqual([]);
    await createSession(client, 'custom-bot', 'user');
    expect(clientListSessions).toHaveBeenCalledWith('custom-bot', 'custom-bot');
    expect(request).toHaveBeenCalledWith('/apps/custom-bot/users/user/sessions', { method: 'POST', body: {} });
  });

  it('fetches session and event traces without probing /list-apps', async () => {
    const listRuntimeApps = vi.fn(async () => {
      throw new HubError('not available', 503, 'not_available');
    });
    const request = vi.fn(async () => [{ name: 'call_llm', span_id: '1', trace_id: '2', start_time: 0, end_time: 1 }]);
    const getDebugTrace = vi.fn(async () => ({ event_id: 'e1' }));
    const client = createFakeHubClient({
      listAgents: async () => ({
        schema: 'agents-list/v1',
        rows: [{ agent: 'trace-bot', target: 'local', where: '~/trace-bot', state: 'linked', you_can: ['chat'], stage: 'Build' }],
      }),
      listRuntimeApps,
      getDebugTrace,
      runtime: () => ({
        agent: 'trace-bot',
        request: request as unknown as RuntimeClient['request'],
        sse: vi.fn() as unknown as RuntimeClient['sse'],
      }),
    });

    await expect(getSessionTrace(client, 'trace-bot', 's1')).resolves.toHaveLength(1);
    await expect(getEventTrace(client, 'trace-bot', 'e1')).resolves.toEqual({ event_id: 'e1' });
    expect(listRuntimeApps).not.toHaveBeenCalled();
    expect(getDebugTrace).toHaveBeenCalledWith('trace-bot', 'e1');
  });
});
