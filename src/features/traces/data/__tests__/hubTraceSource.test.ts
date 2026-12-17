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

// The hub's trace source: routes 7 and 8 through HubClient for every transport that is not the fixtures. The wire
// list (`traces`, ok | error | unknown) becomes the rows the list draws; the notes the hub returns are kept.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HubError, type TraceListDoc } from '../../../../hub/index.ts';
import { createFakeHubClient } from '../../../../hub/testing/createFakeHubClient.ts';
import {
  clearRememberedPlaygroundRuns,
  loadListRun,
  rememberPlaygroundRun,
} from '../../run/TracesRoute.tsx';
import bundleText from '../../atif/__tests__/atif2/agent_tool_otel.atif2.json?raw';
import { defaultTraceSourceContext, traceSourceFor } from '../traceSource.ts';

const wireList = (over: Partial<TraceListDoc> = {}): TraceListDoc => ({
  schema: 'trace-list/v1',
  agent: 'bot',
  env: 'dev',
  source: 'cloud_trace',
  content_captured: false,
  bigquery_provisioned: false,
  traces: [
    { id: 't-ok', start: '2026-11-04T01:08:05Z', status: 'ok', source: 'deployed', steps: 3, duration_ms: 99, title: '/scheduler/routine-tick', schema_version: 'ATIF-v1.8' },
    { id: 't-bad', start: '2026-11-04T01:07:05Z', status: 'error', source: 'deployed' },
    { id: 't-unknown', start: '2026-11-04T01:06:05Z', status: 'unknown', source: 'deployed', steps: 2 },
    { id: 'no-start', start: '', status: 'ok', source: 'deployed' },
  ],
  notes: ['Cloud Trace spans do not capture message text.'],
  ...over,
});

const atif = { schema_version: 'ATIF-v1.8', session_id: 't-ok', agent: { name: 'bot' }, steps: [{ step_id: 1, source: 'user' as const, message: 'hi' }] };

const ctx = () => defaultTraceSourceContext('bot', {});

afterEach(() => {
  clearRememberedPlaygroundRuns();
  window.sessionStorage.clear();
});

describe('hub trace source', () => {
  it('lists through route 7 with the environment and maps the wire rows', async () => {
    const listTraces = vi.fn(async () => wireList());
    const hub = createFakeHubClient({ transport: 'http', listTraces });

    const list = await traceSourceFor(hub, ctx()).listTraces('bot', { env: 'dev' });

    expect(listTraces).toHaveBeenCalledWith('bot', { env: 'dev', limit: 100, atif: '2' }, undefined);
    expect(list).toMatchObject({ agent: 'bot', env: 'dev', source: 'cloud_trace', content_captured: false, bigquery_provisioned: false });
    // A row with no start is dropped, a non-string note is dropped, the string note stays.
    expect(list.rows.map((r) => [r.id, r.status, r.source])).toEqual([
      ['t-ok', 'succeeded', 'cloud_trace'],
      ['t-bad', 'failed', 'cloud_trace'],
      ['t-unknown', 'unknown', 'cloud_trace'],
    ]);
    expect(list.rows[0]).toMatchObject({ ask: '/scheduler/routine-tick', total_steps: 3, duration_ms: 99, schema_version: 'ATIF-v1.8' });
    // The hub did not send cost, tokens or a duration for the others: they stay absent, never zero.
    expect(list.rows[1]).not.toHaveProperty('duration_ms');
    expect(list.rows[1]).not.toHaveProperty('total_cost_usd');
    expect(list.notes).toEqual(['Cloud Trace spans do not capture message text.']);
  });

  it('says so when the hub holds older runs than the list (a page token)', async () => {
    const hub = createFakeHubClient({ transport: 'http', listTraces: async () => ({ ...wireList(), next_page_token: 'more' }) });

    const list = await traceSourceFor(hub, ctx()).listTraces('bot', { env: 'dev' });

    expect(list.notes.at(-1)).toBe('Showing the newest 3 runs. Older runs are not listed, so the totals cover only these.');
    expect(list.next_page_token).toBe('more');
  });

  it('forwards since, until, search and page_token to HubClient.listTraces and skips search the hub refuses', async () => {
    const listTraces = vi.fn(async () => wireList({ next_page_token: 'tok-2' }));
    const hub = createFakeHubClient({ transport: 'http', listTraces });

    const list = await traceSourceFor(hub, ctx()).listTraces('bot', {
      env: 'dev',
      since: '2026-10-01T00:00:00.000Z',
      until: '2026-10-15T00:00:00.000Z',
      search: 'refund order',
      page_token: 'tok-1',
    });

    expect(listTraces).toHaveBeenCalledWith(
      'bot',
      {
        env: 'dev',
        limit: 100,
        atif: '2',
        since: '2026-10-01T00:00:00.000Z',
        until: '2026-10-15T00:00:00.000Z',
        search: 'refund order',
        page_token: 'tok-1',
      },
      undefined,
    );
    expect(list.next_page_token).toBe('tok-2');

    // Text the hub's `text_param` answers 400 for stays client-side; an emoji (a surrogate pair) goes.
    for (const search of ['-flag', 'refund\torder', 'refund\u200border', 'x'.repeat(1025)]) {
      listTraces.mockClear();
      await traceSourceFor(hub, ctx()).listTraces('bot', { env: 'dev', search });
      expect(listTraces).toHaveBeenCalledWith('bot', { env: 'dev', limit: 100, atif: '2' }, undefined);
    }
    listTraces.mockClear();
    await traceSourceFor(hub, ctx()).listTraces('bot', { env: 'dev', search: 'refund 🙂' });
    expect(listTraces).toHaveBeenCalledWith('bot', { env: 'dev', limit: 100, atif: '2', search: 'refund 🙂' }, undefined);
  });

  it.each([
    [403, 'forbidden', 'forbidden'],
    [404, 'not_found', 'not_found'],
  ])('answers a %i from the hub as a source error with code %s', async (status, hubCode, code) => {
    const hub = createFakeHubClient({ transport: 'http', listTraces: () => Promise.reject(new HubError('no access', status, hubCode)) });

    await expect(traceSourceFor(hub, ctx()).listTraces('bot', { env: 'dev' })).rejects.toMatchObject({ code, message: 'no access' });
  });

  it('lets any other hub failure through as it is', async () => {
    const hub = createFakeHubClient({ transport: 'http', listTraces: () => Promise.reject(new HubError('boom', 500, 'command_failed')) });

    await expect(traceSourceFor(hub, ctx()).listTraces('bot', { env: 'dev' })).rejects.toMatchObject({ status: 500, code: 'command_failed' });
  });

  it('opens a trajectory through route 8 in the environment the list read it from', async () => {
    const getTrace = vi.fn(async () => atif);
    const hub = createFakeHubClient({ transport: 'http', listTraces: async () => wireList({ env: 'staging' }), getTrace });
    const source = traceSourceFor(hub, ctx());
    await source.listTraces('bot', { env: 'staging' });

    await expect(source.getTrace('bot', 't-ok')).resolves.toEqual(atif);
    await source.getTrace('bot', 't-ok', { env: 'prod' });

    expect(getTrace.mock.calls.map((c) => (c as unknown[])[2])).toEqual([{ env: 'staging', atif: '2' }, { env: 'prod', atif: '2' }]);
  });

  it('opens a 2.0 bundle: the root first, and a child by `trajectory` from the same document', async () => {
    const bundle = JSON.parse(bundleText) as Record<string, unknown>;
    const getTrace = vi.fn(async () => bundle as never);
    const hub = createFakeHubClient({ transport: 'http', getTrace });

    const root = await loadListRun(hub, 'bot', 'sess-agent_tool', {}, 'local');
    expect(root?.model.summary.agentName).toBe('coordinator');
    expect(root?.model.format?.kind).toBe('atif2');
    expect(root?.model.bundle?.children.has('497b4f5b22cd4a9c')).toBe(true);

    const child = await loadListRun(hub, 'bot', 'sess-agent_tool', {}, 'local', undefined, '710bbd53-330b-4f3a-9da3-efe250437907');
    expect(child?.model.summary.agentName).toBe('researcher');
    expect(child?.model.bundle?.parent?.actionId).toBe('497b4f5b22cd4a9c');
    expect(getTrace.mock.calls.map((c) => (c as unknown[])[2])).toEqual([{ env: 'local', atif: '2' }, { env: 'local', atif: '2' }]);
  });

  it('says so when the child is not in the bundle', async () => {
    const hub = createFakeHubClient({ transport: 'http', getTrace: async () => JSON.parse(bundleText) as never });

    await expect(loadListRun(hub, 'bot', 'sess-agent_tool', {}, 'local', undefined, 'nope')).rejects.toThrow('nope');
  });

  it('answers null for a trace the hub does not have, and the hub failure otherwise', async () => {
    const hub404 = createFakeHubClient({ transport: 'http', getTrace: () => Promise.reject(new HubError('gone', 404, 'not_found')) });
    await expect(traceSourceFor(hub404, ctx()).getTrace('bot', 'x')).resolves.toBeNull();

    const hub502 = createFakeHubClient({
      transport: 'http',
      getTrace: () => Promise.reject(new HubError("Trace 'x' not found in project 'p'.", 502, 'command_failed')),
    });
    await expect(traceSourceFor(hub502, ctx()).getTrace('bot', 'x')).rejects.toMatchObject({ status: 502, code: 'command_failed' });

    const hub504 = createFakeHubClient({ transport: 'http', getTrace: () => Promise.reject(new HubError('timed out', 504, 'command_timeout')) });
    await expect(traceSourceFor(hub504, ctx()).getTrace('bot', 'x')).rejects.toMatchObject({ code: 'command_timeout' });
  });

  it('keeps the sample runs for the fixture transport, with no call to the hub routes', async () => {
    const listTraces = vi.fn();
    const hub = createFakeHubClient({ listTraces });

    const list = await traceSourceFor(hub, defaultTraceSourceContext('order_workflow', {})).listTraces('order_workflow', { env: 'prod' });

    expect(list.rows.length).toBeGreaterThan(0);
    expect(listTraces).not.toHaveBeenCalled();
  });

  it('shows the hub message when a run cannot be opened', async () => {
    const hub = createFakeHubClient({ transport: 'http', getTrace: () => Promise.reject(new HubError('The console refused this trajectory.', 502, 'command_failed')) });

    await expect(loadListRun(hub, 'bot', 'x', {}, 'dev')).rejects.toThrow('The console refused this trajectory.');
  });

  it('opens a Playground turn run (`e-<uuid>`) from remembered or runtime session events without hitting Cloud Trace', async () => {
    const invId = 'e-dcf20db5-fc2f-4809-b55c-cdf4efd42cb1';
    const getTrace = vi.fn(() =>
      Promise.reject(new HubError('Invalid trace name: Trace ID must be a hexadecimal number with size = 32.', 502, 'command_failed')),
    );
    const hub = createFakeHubClient({ transport: 'http', getTrace });

    rememberPlaygroundRun({
      app: 'demo-support-bot-agent',
      runId: invId,
      sessionId: 'sess-demo-1',
      invocationId: invId,
      env: 'dev',
      events: [
        {
          id: 'u-1',
          invocationId: invId,
          author: 'user',
          timestamp: 1730000000,
          content: { role: 'user', parts: [{ text: 'Check order A-40192' }] },
        },
        {
          id: 'm-1',
          invocationId: invId,
          author: 'demo-support-bot-agent',
          timestamp: 1730000001,
          content: { role: 'model', parts: [{ text: 'Order A-40192 shipped yesterday.' }] },
        },
      ],
    });

    const loaded = await loadListRun(hub, 'demo-support-bot-agent', invId, {}, 'dev');

    expect(loaded).not.toBeNull();
    expect(loaded?.ref).toMatchObject({
      app: 'demo-support-bot-agent',
      runId: invId,
      source: 'deployed',
      env: 'dev',
    });
    expect(loaded?.model.steps.map((s) => s.message)).toEqual([
      'Check order A-40192',
      'Order A-40192 shipped yesterday.',
    ]);
    expect(getTrace).not.toHaveBeenCalled();
  });
});
