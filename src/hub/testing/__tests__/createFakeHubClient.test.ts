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

import { describe, expect, it } from 'vitest';
import { createFakeHubClient } from '../createFakeHubClient.ts';
import type { AgentsList, HubSession } from '../../types.ts';

describe('createFakeHubClient', () => {
  it('defaults to fixture transport and resolves listAgents and getSession', async () => {
    const client = createFakeHubClient();
    expect(client.transport).toBe('fixture');
    const agents = await client.listAgents();
    expect(agents.schema).toBe('agents-list/v1');
    expect(Array.isArray(agents.rows)).toBe(true);

    const session = await client.getSession();
    expect(session.schema).toBe('hub-session/v1');
    expect(session.signed_in).toBe(true);
  });

  it('allows overriding transport and individual methods', async () => {
    const customList: AgentsList = { schema: 'agents-list/v1', rows: [], notes: ['custom'] };
    const client = createFakeHubClient({
      transport: 'http',
      listAgents: async () => customList,
    });
    expect(client.transport).toBe('http');
    expect(await client.listAgents()).toBe(customList);
    const session = await client.getSession();
    expect(session.schema).toBe('hub-session/v1');
  });

  it('allows overriding getSession', async () => {
    const customSession: HubSession = {
      schema: 'hub-session/v1',
      host: 'remote',
      signed_in: false,
      credential_source: 'adc_missing',
      catalog_projects: [],
      capabilities: { cloud_writes: false },
    };
    const client = createFakeHubClient({
      getSession: async () => customSession,
    });
    expect(await client.getSession()).toBe(customSession);
  });

  it('answers every HubClient method from the fixtures', async () => {
    const client = createFakeHubClient();
    const [app] = await client.listApps('support_agent');

    expect((await client.getInfo()).schema).toBe('hub-info/v1');
    expect(await client.runtime('support_agent').request('/list-apps')).toEqual([app]);
    expect((await client.listSessions('support_agent', app))[0].appName).toBe(app);
    expect(await client.runtime('support_agent').request<{ paths: Record<string, unknown> }>('/openapi.json')).toMatchObject({ paths: expect.any(Object) });
    const job_id = 'job-1';
    const events = [];
    for await (const event of client.streamJobEvents(job_id)) events.push(event.type);
    expect(events.at(-1)).toBe('job_end');
    expect(await client.cancelJob(job_id)).toEqual({ job_id, state: 'cancelled' });
  });
});
