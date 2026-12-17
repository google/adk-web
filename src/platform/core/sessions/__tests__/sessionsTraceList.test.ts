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

// Trace-list-to-session helpers in hubMappers read trace-list/v1 (`id`, `start`, `steps`, `duration_ms`, `session_id`)
// and open a session's messages by trace id, never by session id (a session id 502s: "Trace not found").
import { afterEach, describe, expect, it } from 'vitest';
import { getOperateHubClient, resetOperateBackend, withOperateClient, stubOperateBackend } from '../../../shared/__tests__/operateFixture.tsx';
import { getCloudSession, listCloudSessions } from '../../hubMappers.ts';
import { withHubOverrides } from '../../../../hub/index.ts';
import { REAL_TRACE_LIST } from './traceListFixture.ts';

const DEPLOYMENT = 'billing_assistant-engine';

const trajectory = (over: Record<string, unknown> = {}) => ({
  schema_version: 'ATIF-v1.8',
  session_id: '2496491831479500800',
  agent: { name: 'demo-adk-tools', model_name: 'gemini-2.5-flash' },
  steps: [
    { step_id: 1, timestamp: '2026-11-09T16:26:05Z', source: 'user', message: 'What is the weather in Paris?' },
    { step_id: 2, timestamp: '2026-11-09T16:26:08Z', source: 'agent', message: 'Sunny, 21 C.' },
  ],
  ...over,
});

const useHub = (over: Parameters<typeof withHubOverrides>[1]) => {
  stubOperateBackend();
  const client = withHubOverrides(getOperateHubClient(), over);
  withOperateClient(client);
  return client;
};
const listed = (traces: unknown[] = REAL_TRACE_LIST.traces as unknown as unknown[]) => async (agent: string) =>
  ({ ...REAL_TRACE_LIST, agent, traces }) as never;

afterEach(() => {
  resetOperateBackend();
});

describe('listCloudSessions maps the trace list', () => {
  it('takes time, steps and duration from the real fields, and keeps trace ids apart from session ids', async () => {
    const client = useHub({ listTraces: listed() });
    const { sessions, truncated } = await listCloudSessions(client, 'billing_assistant', DEPLOYMENT);
    expect(sessions.map((s) => s.id)).toEqual(['2496491831479500800', '2204415363653828608', '22dc258afa5e0ce24d100316c3c7b761']);
    expect(sessions[0]).toMatchObject({
      traceIds: ['0a71d39d7d6487ce4da8193d735d3fa0'],
      startedAt: Date.parse('2026-11-09T16:26:05.155700Z') / 1000,
      eventCount: 4,
      durationMs: 8257,
      status: 'ok',
    });
    // A trace with no session_id is its own session, keyed by its trace id.
    expect(sessions[2].traceIds).toEqual(['22dc258afa5e0ce24d100316c3c7b761']);
    expect(truncated).toBe(true);
  });

  it('groups the traces of one session: ids newest first, steps and durations summed, the newest start', async () => {
    const client = useHub({
      listTraces: listed([
        { id: 'b', session_id: 'S', start: '2026-11-09T10:05:00Z', status: 'ok', source: 'deployed', steps: 3, duration_ms: 500 },
        { id: 'a', session_id: 'S', start: '2026-11-09T10:00:00Z', status: 'error', source: 'deployed', steps: 2, duration_ms: 700, title: 'Hello' },
      ]),
    });
    const { sessions } = await listCloudSessions(client, 'billing_assistant', DEPLOYMENT);
    expect(sessions).toHaveLength(1);
    expect(sessions[0]).toMatchObject({ id: 'S', traceIds: ['b', 'a'], eventCount: 5, durationMs: 1200, title: 'Hello', status: 'error', startedAt: Date.parse('2026-11-09T10:05:00Z') / 1000 });
  });

  it('leaves a missing start, steps or duration unset: no 1970', async () => {
    const client = useHub({ listTraces: listed([{ id: 'x', status: 'unknown', source: 'deployed' }]) });
    const [s] = (await listCloudSessions(client, 'billing_assistant', DEPLOYMENT)).sessions;
    expect(s.startedAt).toBeUndefined();
    expect(s.eventCount).toBeUndefined();
    expect(s.durationMs).toBeUndefined();
  });
});

describe('getCloudSession reads by trace id', () => {
  it('asks getTrace for the id it was given and carries only the trajectory final_metrics', async () => {
    const asked: string[] = [];
    const client = useHub({
      getTrace: async (_agent, id) => {
        asked.push(id);
        return trajectory({ final_metrics: { total_prompt_tokens: 120, total_completion_tokens: 30, total_cost_usd: 0.0021 } }) as never;
      },
    });
    const session = await getCloudSession(client, 'billing_assistant', DEPLOYMENT, '0a71d39d7d6487ce4da8193d735d3fa0', '');
    expect(asked).toEqual(['0a71d39d7d6487ce4da8193d735d3fa0']);
    expect(session.finalMetrics).toEqual({ tokens: 150, costUsd: 0.0021 });
    expect(session.events.map((e) => e.author)).toEqual(['user', 'demo-adk-tools']);
  });

  it('has no metrics when final_metrics is missing', async () => {
    const client = useHub({ getTrace: async () => trajectory() as never });
    expect((await getCloudSession(client, 'billing_assistant', DEPLOYMENT, 't', '')).finalMetrics).toBeUndefined();
  });
});

describe('the quota: few reads', () => {
  it('asks the list for 25 traces', async () => {
    let limit: number | undefined;
    const client = useHub({
      listTraces: async (agent, opts) => {
        limit = opts?.limit;
        return { ...REAL_TRACE_LIST, agent, traces: [] } as never;
      },
    });
    await listCloudSessions(client, 'billing_assistant', DEPLOYMENT);
    expect(limit).toBe(25);
  });
});

describe('fallback timestamps', () => {
  it('treats the hub\'s 1970 fallback start as no time', async () => {
    const client = useHub({ listTraces: listed([{ id: 'x', start: '1970-01-01T00:00:00Z', status: 'ok', source: 'deployed' }]) });
    const [s] = (await listCloudSessions(client, 'billing_assistant', DEPLOYMENT)).sessions;
    expect(s.startedAt).toBeUndefined();
  });
});

describe('getCloudSession', () => {
  it('getCloudSession answers with the trace id it was asked for', async () => {
    const client = useHub({ getTrace: async () => trajectory({ session_id: 'OTHER' }) as never });
    expect((await getCloudSession(client, 'billing_assistant', DEPLOYMENT, 'tid', '')).id).toBe('tid');
  });
});
