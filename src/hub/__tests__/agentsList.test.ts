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

import { describe, expect, it, vi, beforeEach } from 'vitest';
import { agentsLifecycleQuery, agentsListQuery, clearAgentsListCache, isPartialAgentsList, peekAgentsList, readAgentsList } from '../agentsList.ts';
import type { ListAgentsOptions } from '../HubClient.ts';
import { hubQueryClient } from '../hubQueryClient.ts';
import { staleFor } from '../readPolicy.ts';
import { createFakeHubClient } from '../testing/index.ts';
import { fixtureSession } from '../fixtureSeed.ts';
import { KEPT_ROWS_KEY } from '../lastGoodRows.ts';
import type { AgentRow, AgentsList } from '../types.ts';

const LIST_DEFAULT: AgentsList = {
  schema: 'agents-list/v1',
  rows: [
    { agent: 'agent-1', target: 'cloud_run', where: 'proj / reg', state: 'unlisted', you_can: ['view'], stage: 'Dev' },
  ],
  notes: [],
};

const LIST_ALL: AgentsList = {
  schema: 'agents-list/v1',
  rows: [
    { agent: 'agent-1', target: 'cloud_run', where: 'proj / reg', state: 'unlisted', you_can: ['view'], stage: 'Dev' },
    { agent: 'other-1', target: 'cloud_run', where: 'proj / reg', state: 'unlisted', you_can: ['view'], stage: 'Dev', other_service: true },
  ],
  notes: [],
};

describe('agentsList', () => {
  beforeEach(() => {
    clearAgentsListCache();
  });

  const FLEET = 'p/z/c/n';
  const fleetRow: AgentRow = { agent: 'fleet', target: 'fleetx', extension: 'fleetx', where: FLEET, fleet: FLEET, kind: 'group', state: '2 agents', you_can: ['view'], stage: 'Dev' };
  const ivy: AgentRow = { ...fleetRow, agent: 'ivy', kind: 'agent', state: 'awake' };
  const notChecked: AgentRow = { ...fleetRow, state: 'not checked' };
  const failed: AgentsList = {
    schema: 'agents-list/v1',
    rows: [notChecked, LIST_DEFAULT.rows[0]],
    notes: ['Skipped the agents of extension fleetx: its hook took longer than 20s.'],
    unread: [{ source: 'fleetx', label: 'Fleet X', fleet: FLEET, reason: 'its hook took longer than 20s.' }],
  };

  it("never keeps a list missing a hook's rows, so the next read asks again", async () => {
    sessionStorage.clear();
    const listAgents = vi.fn(async () => failed);
    const client = createFakeHubClient({ listAgents });

    await readAgentsList(client);
    await readAgentsList(client);

    expect(listAgents).toHaveBeenCalledTimes(2);
  });

  it("gives an extension fleet whose hook failed the rows it last sent in this tab, and no other fleet's", async () => {
    sessionStorage.clear();
    const answers = [{ schema: 'agents-list/v1' as const, rows: [fleetRow, ivy], notes: [] }, failed];
    const client = createFakeHubClient({ listAgents: vi.fn(async () => answers.shift()!) });
    await readAgentsList(client);
    // The rows are kept once the hub says who is signed in.
    await vi.waitFor(() => expect(sessionStorage.getItem(KEPT_ROWS_KEY)).toContain('ivy'));
    clearAgentsListCache();

    const list = await readAgentsList(client);

    expect(list.rows.map((r) => `${r.agent}:${r.state}`).sort()).toEqual(['agent-1:unlisted', 'fleet:2 agents', 'ivy:awake']);
    expect(list.unread).toEqual(failed.unread);
  });

  it('never gives one person the rows kept for another who used the tab before', async () => {
    sessionStorage.clear();
    const admin = { schema: 'agents-list/v1' as const, rows: [fleetRow, { ...ivy, agent: 'bob-agent', owner: 'bob@example.com' }], notes: [] };
    const session = await fixtureSession();
    let email = 'ann@example.com';
    const answers = [admin, failed];
    const client = createFakeHubClient({
      listAgents: vi.fn(async () => answers.shift()!),
      getSession: vi.fn(() => Promise.resolve({ ...session, email })),
    });
    await readAgentsList(client);
    await vi.waitFor(() => expect(sessionStorage.getItem(KEPT_ROWS_KEY)).toContain('bob-agent'));
    clearAgentsListCache();
    email = 'dee@example.com';

    const list = await readAgentsList(client);

    expect(list.rows).toEqual(failed.rows);
    expect(sessionStorage.getItem(KEPT_ROWS_KEY)).not.toContain('bob-agent');
  });

  it('keeps nothing when it cannot tell who is signed in', async () => {
    sessionStorage.clear();
    const client = createFakeHubClient({
      listAgents: vi.fn(async () => ({ schema: 'agents-list/v1' as const, rows: [fleetRow, ivy], notes: [] })),
      getSession: vi.fn(async () => Promise.reject(new Error('offline'))),
    });

    await readAgentsList(client);
    await Promise.resolve();

    expect(sessionStorage.getItem(KEPT_ROWS_KEY)).toBeNull();
  });

  it('leaves the hub\'s own row for a failed fleet when nothing was kept', async () => {
    sessionStorage.clear();
    const client = createFakeHubClient({ listAgents: vi.fn(async () => failed) });

    expect((await readAgentsList(client)).rows).toEqual(failed.rows);
  });

  it('reuses an answer within its freshness, and asks again after it', async () => {
    const listAgents = vi.fn(async () => LIST_DEFAULT);
    const client = createFakeHubClient({ listAgents });

    const first = await readAgentsList(client);
    expect(first).toEqual(LIST_DEFAULT);
    expect(listAgents).toHaveBeenLastCalledWith(expect.objectContaining({ all: false }));
    expect(listAgents).not.toHaveBeenCalledWith(expect.objectContaining({ lifecycle: true }));
    expect(await readAgentsList(client)).toBe(first);
    expect(listAgents).toHaveBeenCalledTimes(1);

    vi.useFakeTimers({ now: Date.now() + staleFor('activity') + 1 });
    try {
      await readAgentsList(client);
    } finally {
      vi.useRealTimers();
    }
    expect(listAgents).toHaveBeenCalledTimes(2);
  });

  it('gives each client its own answer', async () => {
    const a = createFakeHubClient({ listAgents: vi.fn(async () => LIST_DEFAULT) });
    const b = createFakeHubClient({ listAgents: vi.fn(async () => LIST_ALL) });

    expect(await readAgentsList(a)).toEqual(LIST_DEFAULT);
    expect(await readAgentsList(b)).toEqual(LIST_ALL);
    expect(peekAgentsList(a)).toEqual(LIST_DEFAULT);
  });

  it('is the entry a page reads: a page that reads the list after it asks nothing', async () => {
    const listAgents = vi.fn(async () => LIST_DEFAULT);
    const client = createFakeHubClient({ listAgents });
    await readAgentsList(client);

    expect(hubQueryClient().getQueryData(agentsListQuery(client).queryKey)).toEqual(LIST_DEFAULT);
    await hubQueryClient().fetchQuery(agentsListQuery(client));
    expect(listAgents).toHaveBeenCalledTimes(1);
  });

  it('puts each streamed snapshot in the entry, and a partial read answers with the first rows', async () => {
    let finish: (list: AgentsList) => void = () => {};
    const listAgents = vi.fn((options?: ListAgentsOptions | AbortSignal) => {
      if (options && !(options instanceof AbortSignal)) options.onRows?.(LIST_DEFAULT.rows, { source: 'local', status: 'ok', notes: ['local note'] });
      return new Promise<AgentsList>((r) => (finish = r));
    });
    const client = createFakeHubClient({ listAgents });

    const first = await readAgentsList(client, { partial: true });
    expect(first.rows).toEqual(LIST_DEFAULT.rows);
    expect(first.notes).toEqual(['local note']);
    expect(isPartialAgentsList(peekAgentsList(client)!)).toBe(true);
    // A full read waits for the final list, sharing the call in flight.
    const full = readAgentsList(client);
    finish(LIST_ALL);
    expect(await full).toEqual(LIST_ALL);
    expect(isPartialAgentsList(peekAgentsList(client)!)).toBe(false);
    expect(listAgents).toHaveBeenCalledTimes(1);
  });

  it('shares in-flight requests', async () => {
    let resolveCall: ((value: AgentsList) => void) | null = null;
    const listAgents = vi.fn(() => new Promise<AgentsList>((r) => { resolveCall = r; }));
    const client = createFakeHubClient({ listAgents });

    const p1 = readAgentsList(client);
    const p2 = readAgentsList(client);
    expect(listAgents).toHaveBeenCalledTimes(1);

    resolveCall!(LIST_ALL);
    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1).toBe(r2);
  });

  it('does not keep failed calls in cache', async () => {
    let shouldFail = true;
    const listAgents = vi.fn(async () => {
      if (shouldFail) throw new Error('network down');
      return LIST_DEFAULT;
    });
    const client = createFakeHubClient({ listAgents });

    await expect(readAgentsList(client)).rejects.toThrow('network down');
    expect(listAgents).toHaveBeenCalledTimes(1);

    shouldFail = false;
    const retry = await readAgentsList(client);
    expect(retry).toEqual(LIST_DEFAULT);
    expect(listAgents).toHaveBeenCalledTimes(2);
  });

  it('fetches canonical lifecycle blocks in a separate query invalidated by clearAgentsListCache', async () => {
    const lifecycle = {
      stage: 'Evaluate' as const,
      gates: [{ stage: 'Evaluate' as const, passed: true }],
      blockers: [],
      next_action: null,
      loop: { closes: { done: false }, lap: 0 },
    };
    const listAgents = vi.fn(async () => ({
      schema: 'agents-list/v1' as const,
      rows: [{ ...LIST_DEFAULT.rows[0], lifecycle }],
      notes: [],
    }));
    const client = createFakeHubClient({ listAgents });

    const map = await hubQueryClient().fetchQuery(agentsLifecycleQuery(client));
    expect(listAgents).toHaveBeenCalledWith(expect.objectContaining({ all: false, lifecycle: true }));
    expect(map.get(LIST_DEFAULT.rows[0].agent)).toEqual(lifecycle);

    clearAgentsListCache();
    expect(hubQueryClient().getQueryData(agentsLifecycleQuery(client).queryKey)).toBeUndefined();
  });

  it('reads legacy `{extension, label, fleet, reason}` unread entries from older hubs across unreadOf, lastGoodRows and isUnreadRow', async () => {
    const { isUnreadRow, withLastGoodRows } = await import('../lastGoodRows.ts');
    const { readUnread } = await import('../unread.ts');
    const legacyUnread = [{ extension: 'fleetx', label: 'Fleet X', fleet: FLEET, reason: 'timed out' }];
    const normalized = readUnread({ unread: legacyUnread });
    expect(normalized).toEqual([{ source: 'fleetx', label: 'Fleet X', fleet: FLEET, reason: 'timed out' }]);
    expect(isUnreadRow(ivy, legacyUnread as unknown as readonly import('../types.ts').HubUnread[])).toBe(true);
    const { list } = withLastGoodRows(
      { schema: 'agents-list/v1', rows: [notChecked], unread: legacyUnread as unknown as import('../types.ts').HubUnread[] },
      { [`fleetx\u0000${FLEET}`]: [fleetRow, ivy] },
    );
    expect(list.rows.map((r) => r.agent).sort()).toEqual(['fleet', 'ivy']);
  });

  it('writes streamed partial rows into the executing QueryClient rather than global hubQueryClient', async () => {
    const { QueryClient } = await import('@tanstack/react-query');
    const isolated = new QueryClient();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const client = createFakeHubClient({
      listAgents: async (opts) => {
        if (opts && 'onRows' in opts) {
          opts.onRows?.(LIST_DEFAULT.rows, { source: 'local', status: 'ok', notes: [] });
        }
        await gate;
        return LIST_ALL;
      },
    });

    const query = agentsListQuery(client);
    const pending = isolated.fetchQuery(query);
    await Promise.resolve();

    expect(isolated.getQueryData(query.queryKey)).toEqual({
      schema: 'agents-list/v1',
      rows: LIST_DEFAULT.rows,
      notes: [],
    });
    expect(hubQueryClient().getQueryData(query.queryKey)).toBeUndefined();

    release();
    expect(await pending).toEqual(LIST_ALL);
  });
});
