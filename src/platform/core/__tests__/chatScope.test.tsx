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

// Chat on the team instance: a remote host has no local runtime and only serves `chat_user_id`.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  ADK_PLAYGROUND_NO_DEPLOYED_ENV,
  ADK_PLAYGROUND_VIEW_DEPLOYMENTS,
  adkPlaygroundLocalRuntimeUnsupported,
} from '../../../copy.ts';
import { PlaygroundComposer } from '../../../features/playground/PlaygroundComposer.tsx';
import { createFakeHubClient } from '../../../hub/testing/index.ts';
import { HubError, fixtureSession, type AgentRow, type HubSession, type RuntimeClient } from '../../../hub/index.ts';
import { createSession, getSession, isChatUnavailable, listSessions, runSse } from '../runtimeScope.ts';

const DEPLOYED: AgentRow = { agent: 'hr-agent', env: 'prod', target: 'agent_runtime', where: 'p / us-central1', state: 'serving', you_can: [], stage: 'Prod' };
const LOCAL: AgentRow = { agent: 'hr-agent', target: 'local', where: '~/hr-agent', state: 'linked', you_can: [], stage: 'Build' };

function setup(session: Partial<HubSession>, rows: AgentRow[]) {
  const request = vi.fn(async () => []);
  const runtimes: unknown[] = [];
  const bodies: unknown[] = [];
  const client = createFakeHubClient({
    getSession: async () => ({ ...(await fixtureSession()), ...session }),
    listAgents: async () => ({ schema: 'agents-list/v1', rows }),
    listRuntimeApps: async () => ['hr-agent'],
    runtime: (target) => (runtimes.push(target), { agent: 'hr-agent', request, sse: () => ({ [Symbol.asyncIterator]: async function* () {} }) } as unknown as RuntimeClient),
    runSse: (target, _app, body) => (
      runtimes.push(target),
      bodies.push(body),
      { [Symbol.asyncIterator]: async function* () {} }
    ),
  });
  return { client, request, runtimes, bodies };
}

afterEach(() => {
  cleanup();
});

describe('chat scope', () => {
  it('remote: targets the first deployed env as chat_user_id for chat, and refuses session-store reads (#476)', async () => {
    const { client, request, runtimes, bodies } = setup({ host: 'remote', chat_user_id: 'u-123' }, [LOCAL, DEPLOYED]);
    await expect(listSessions(client, 'hr-agent', 'user')).rejects.toThrow(/Traces/);
    expect(runtimes).toEqual([]);
    await createSession(client, 'hr-agent', 'user');
    await runSse(client, { appName: 'hr-agent', userId: 'user', sessionId: 's', newMessage: { role: 'user', parts: [] } }, { onEvent: () => {} });
    expect(runtimes).toEqual(Array(2).fill({ agent: 'hr-agent', env: 'prod' }));
    expect(request).toHaveBeenNthCalledWith(1, '/apps/hr-agent/users/u-123/sessions', { method: 'POST', body: {} });
    expect(bodies[0]).toMatchObject({ userId: 'u-123' });
  });

  it('remote: an env the caller names wins over the first one', async () => {
    const { client, runtimes } = setup({ host: 'remote', chat_user_id: 'u-123' }, [DEPLOYED, { ...DEPLOYED, env: 'staging' }]);
    await createSession(client, 'hr-agent', 'user', 'staging');
    expect(runtimes).toEqual([{ agent: 'hr-agent', env: 'staging' }]);
    await expect(listSessions(client, 'hr-agent', 'user', 'staging')).rejects.toThrow(/Traces/);
  });

  it('local: keeps the local runtime and the given user', async () => {
    const { client, request, runtimes } = setup({ host: 'local' }, [LOCAL, DEPLOYED]);
    await listSessions(client, 'hr-agent', 'user');
    expect(runtimes).toEqual(['hr-agent']);
    expect(request).toHaveBeenCalledWith('/apps/hr-agent/users/user/sessions', expect.anything());
    expect(await isChatUnavailable(client, 'hr-agent')).toBe(false);
  });

  it('forwards AbortSignal through listSessions/getSession and stops before runtime calls when aborted', async () => {
    let releaseApps!: (apps: string[]) => void;
    const listRuntimeApps = vi.fn(() => new Promise<string[]>((resolve) => { releaseApps = resolve; }));
    const clientListSessions = vi.fn(async () => []);
    const getRuntimeSession = vi.fn(async () => ({ id: 's1', appName: 'hr-agent', userId: 'user', state: {}, lastUpdateTime: 1, events: [] }));
    const client = createFakeHubClient({
      getSession: async () => ({ ...(await fixtureSession()), host: 'local' }),
      listAgents: async () => ({ schema: 'agents-list/v1', rows: [LOCAL] }),
      listRuntimeApps,
      listSessions: clientListSessions,
      getRuntimeSession,
    });

    const controller = new AbortController();
    const abortedWhileResolving = listSessions(client, 'hr-agent', 'user', undefined, undefined, controller.signal);
    await waitFor(() => expect(listRuntimeApps).toHaveBeenCalledOnce());
    controller.abort(new DOMException('Aborted', 'AbortError'));
    releaseApps(['hr-agent']);
    await expect(abortedWhileResolving).rejects.toThrow();
    expect(clientListSessions).not.toHaveBeenCalled();

    const active = new AbortController();
    await listSessions(client, 'hr-agent', 'user', undefined, undefined, active.signal);
    expect(clientListSessions).toHaveBeenCalledWith('hr-agent', 'hr-agent', active.signal);
    await getSession(client, 'hr-agent', 'user', 's1', undefined, undefined, active.signal);
    expect(getRuntimeSession).toHaveBeenCalledWith('hr-agent', 'hr-agent', 's1', active.signal);
  });

  it('remote without a deployed env: calls fail and chat is unavailable', async () => {
    const { client } = setup({ host: 'remote', chat_user_id: 'u-123' }, [LOCAL]);
    await expect(createSession(client, 'hr-agent', 'user')).rejects.toThrow('agents-cli hub serve');
    expect(await isChatUnavailable(client, 'hr-agent')).toBe(true);
  });

  it('does not treat an unrelated 409 HubError as chat unavailable', async () => {
    const client = createFakeHubClient({
      getSession: async () => ({ ...(await fixtureSession()), host: 'remote', chat_user_id: 'u-123' }),
      listAgents: async () => {
        throw new HubError('busy', 409, 'job_running');
      },
    });
    expect(await isChatUnavailable(client, 'hr-agent')).toBe(false);
  });
});

describe('composer', () => {
  it('shows the reason instead of the chat box when chat is unavailable', async () => {
    const client = new QueryClient();
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <PlaygroundComposer
            app="hr-agent"
            source={{ kind: 'local' }}
            draft=""
            onDraftChange={() => {}}
            onSend={() => {}}
            running={false}
            onStop={() => {}}
            starters={[]}
            showStarters={false}
            composerRef={{ current: null }}
            onLeaveTry={() => {}}
            unavailable
          />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await waitFor(() => expect(screen.getByText(ADK_PLAYGROUND_NO_DEPLOYED_ENV)).toBeTruthy());
    expect(screen.queryByPlaceholderText(/Message/)).toBeNull();
  });

  it('shows language guidance and action when local runtime execution is unsupported', async () => {
    const client = new QueryClient();
    const onAction = vi.fn();
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <PlaygroundComposer
            app="ts-agent"
            source={{ kind: 'local' }}
            draft=""
            onDraftChange={() => {}}
            onSend={() => {}}
            running={false}
            onStop={() => {}}
            starters={[]}
            showStarters={false}
            composerRef={{ current: null }}
            localUnsupported={{
              text: adkPlaygroundLocalRuntimeUnsupported('typescript'),
              action: ADK_PLAYGROUND_VIEW_DEPLOYMENTS,
              onAction,
            }}
          />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const expectedText = adkPlaygroundLocalRuntimeUnsupported('typescript');
    await waitFor(() => expect(screen.getByText(expectedText)).toBeTruthy());
    expect(screen.queryByPlaceholderText(/Message/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: ADK_PLAYGROUND_VIEW_DEPLOYMENTS }));
    expect(onAction).toHaveBeenCalledOnce();
  });
});
