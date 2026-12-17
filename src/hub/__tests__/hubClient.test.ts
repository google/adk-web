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

// The hub transport seam: both transports return the contracts in schemas/ (agents-list-v1 and
// hub-session-v1), and config picks the transport from an override, Vite env, the hub's meta tag, or fixtures.
import { describe, expect, it, vi } from 'vitest';
import { onNotSignedIn } from '../signInEvents.ts';
import { readJson, validate, type Schema } from '../testing/jsonSchema.ts';
import {
  createFixtureHubClient,
  HttpHubClient,
  HubError,
  HUB_META_NAME,
  RUNTIME_USER_ID,
  checkRuntimePath,
  clearAgentsListCache,
  isDeployOrHubAddJob,
  readAgentsList,
  runtimeBase,
  createHubClient,
  resolveHubConfig,
  type AgentsList,
  type HubInfo,
  type HubSession,
  type JobEvent,
} from '../index.ts';

// The shared validator reads `type` as one name; this schema writes `attention` as `["boolean", "string"]`.
function withUnionTypes(schema: Schema): Schema {
  return JSON.parse(JSON.stringify(schema), (_key, value) => {
    if (value && Array.isArray(value.type)) {
      const { type, ...rest } = value;
      return { ...rest, anyOf: (type as string[]).map((t) => ({ type: t })) };
    }
    return value;
  });
}

const AGENTS_LIST_SCHEMA = withUnionTypes(readJson('schemas/agents-list-v1.schema.json') as Schema);

const SESSION_SCHEMA = readJson('schemas/hub-session-v1.schema.json') as Schema;
const INFO_SCHEMA = withUnionTypes(readJson('schemas/hub-info-v1.schema.json') as Schema);
const JOB_EVENT_SCHEMA = withUnionTypes(readJson('schemas/job-event-v1.schema.json') as Schema);
const DEPLOYMENT_METRICS_SCHEMA = withUnionTypes(
  readJson('schemas/deployment-metrics-v1.schema.json') as Schema,
);
const EVAL_LABELS_LIST_SCHEMA = withUnionTypes(
  readJson('schemas/commands/eval-labels-list.schema.json') as Schema,
);

const SESSION: HubSession = {
  schema: 'hub-session/v1',
  host: 'local',
  signed_in: false,
  credential_source: 'adc_not_user',
  catalog_projects: [],
  capabilities: { cloud_writes: true },
  notes: ['Run `gcloud auth application-default login`.'],
};

const SAMPLE: AgentsList = {
  schema: 'agents-list/v1',
  rows: [{ agent: 'support-bot', target: 'local', where: '~/code/support-bot', state: 'linked', you_can: ['build', 'eval', 'deploy'], stage: 'Build' }],
  notes: [],
};

const json = (status: number, body: unknown) =>
  Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));

/** A text/event-stream response that arrives in the given chunks, so parsing across chunk boundaries is covered. */
const sse = (...chunks: string[]) =>
  Promise.resolve(
    new Response(
      new ReadableStream({
        start(controller) {
          for (const chunk of chunks) controller.enqueue(new TextEncoder().encode(chunk));
          controller.close();
        },
      }),
      { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
    ),
  );

async function collect<T>(items: AsyncIterable<T>): Promise<T[]> {
  const out: T[] = [];
  for await (const item of items) out.push(item);
  return out;
}

type FetchArgs = [string, RequestInit];
const callOf = (fetchImpl: { mock: { calls: unknown[][] } }, index = 0) => fetchImpl.mock.calls[index] as FetchArgs;

describe('OfflineHubClient', () => {
  it('returns schema-valid agents-list/v1 rows from the fleet samples', async () => {
    const list = await createFixtureHubClient().listAgents();

    expect(validate(list, AGENTS_LIST_SCHEMA)).toEqual([]);
    expect(list.rows.length).toBeGreaterThan(0);
    expect(list.rows.some((r) => r.other_service)).toBe(false);
    expect(list.rows.some((r) => r.extension === 'substrate')).toBe(true);

    const coreOnly = await createFixtureHubClient().listAgents({ extensions: false });
    expect(coreOnly.rows.some((r) => r.extension === 'substrate')).toBe(false);

    const unlisted = await createFixtureHubClient().listAgents({ unlisted: true });
    expect(validate(unlisted, AGENTS_LIST_SCHEMA)).toEqual([]);
    expect(unlisted.rows.map((r) => r.agent).sort()).toEqual(['faq-responder', 'intake-router']);
  });

  it('returns schema-valid deployment-metrics/v1 from getAgentMetrics matching the requested range', async () => {
    const client = createFixtureHubClient();
    const doc = await client.getAgentMetrics('support_agent', { env: 'prod', range: '7d' });

    expect(validate(doc, DEPLOYMENT_METRICS_SCHEMA)).toEqual([]);
    expect(doc).toMatchObject({
      schema: 'deployment-metrics/v1',
      agent: 'support_agent',
      env: 'prod',
      range: '7d',
      bucket_seconds: 3600,
    });
    expect(doc.summaries.map((s) => s.id)).toEqual(['requests', 'errors', 'latency', 'tokens', 'spend']);
    expect(doc.charts.map((c) => c.id)).toEqual(['requests', 'token-volume']);
  });

  it('includes sample other services under fixture transport with all: true', async () => {
    const defaultList = await createFixtureHubClient().listAgents();
    const allList = await createFixtureHubClient().listAgents({ all: true });

    expect(validate(allList, AGENTS_LIST_SCHEMA)).toEqual([]);
    const otherServices = allList.rows.filter((r) => r.other_service);
    expect(otherServices.length).toBe(2);
    expect(otherServices.map((r) => r.agent).sort()).toEqual(['auth-gateway', 'billing-api']);
    expect(allList.rows.length).toBe(defaultList.rows.length + 2);
  });

  it('maps samples onto contract values', async () => {
    const { rows } = await createFixtureHubClient().listAgents();
    const support = rows.filter((r) => r.agent === 'support_agent');

    // agent_engine is agent_runtime on the wire; a failed staging deploy needs attention; stage is the furthest env.
    expect(support.map((r) => [r.target, r.env ?? null, r.state])).toEqual([
      ['agent_runtime', 'prod', 'deployed'],
      ['cloud_run', 'dev', 'serving'],
      ['cloud_run', 'staging', 'not ready'],
      ['local', null, 'linked'],
    ]);
    expect(support.find((r) => r.env === 'staging')?.attention).toBe(true);
    expect(new Set(support.map((r) => r.stage))).toEqual(new Set(['Prod']));
    // Cloud-only agents have no local row and offer no eval.
    expect(rows.filter((r) => r.agent === 'docs_qa_bot').every((r) => r.target !== 'local' && !r.you_can.includes('eval'))).toBe(true);
  });
});

describe('OfflineHubClient seams', () => {
  const fixture = createFixtureHubClient();

  it('answers getInfo with schema-valid hub-info/v1, runtimes included', async () => {
    const info = await fixture.getInfo();

    expect(validate(info, INFO_SCHEMA)).toEqual([]);
    const localRt = info.runtimes?.find((r) => r.agent === 'support_agent' && !r.env);
    expect(localRt).toMatchObject({ debug_trace: true });
    expect(localRt?.routes).toEqual(
      expect.arrayContaining(['GET /debug/trace/session/{session_id}', 'GET /debug/trace/{event_id}']),
    );
    expect(info.runtimes?.find((r) => r.env === 'prod')).toMatchObject({ debug_trace: false });
  });

  it('answers a deployed environment like the local runtime', async () => {
    expect(await fixture.listApps({ agent: 'support_agent', env: 'prod' })).toEqual(['support_agent']);
  });

  it("serves each agent's runtime as one app with a session", async () => {
    const [app] = await fixture.listApps('support_agent');
    const [session] = await fixture.listSessions('support_agent', app);

    expect(app).toBe('support_agent');
    expect(session).toMatchObject({ appName: app, userId: RUNTIME_USER_ID });
    await expect(fixture.getRuntimeSession('support_agent', app, session.id)).resolves.toEqual(session);
    await expect(fixture.getRuntimeSession('support_agent', app, 'nope')).rejects.toMatchObject({ status: 404, code: 'runtime_error' });
  });

  it('serves the extra routes, sessions and responses a module passes in', async () => {
    const captured = { id: 'sess-1', appName: 'custom_agent', userId: RUNTIME_USER_ID, state: {}, events: [], lastUpdateTime: 1 };
    const describePath = '/apps/custom_agent/ext/describe';
    const custom = createFixtureHubClient({
      custom_agent: {
        paths: {
          '/apps/{app_name}/ext/describe': { get: {} },
          '/apps/{app_name}/ext/action': { post: {} },
        },
        sessions: { custom_agent: [captured] },
        responses: { [`GET ${describePath}`]: { app: 'custom_agent', capabilities: [] } },
      },
    });

    const openapi = await custom.runtime('custom_agent').request<{ paths: Record<string, object> }>('/openapi.json');
    expect(Object.keys(openapi.paths)).toEqual(
      expect.arrayContaining(['/apps/{app_name}/ext/describe', '/apps/{app_name}/ext/action']),
    );
    expect(await custom.runtime('custom_agent').request(describePath)).toEqual({ app: 'custom_agent', capabilities: [] });
    expect(await custom.listSessions('custom_agent', 'custom_agent')).toEqual([captured]);
    const plainOpenApi = await custom.runtime('support_agent').request<{ paths: Record<string, object> }>('/openapi.json');
    expect(Object.keys(plainOpenApi.paths).some((p) => p.includes('/ext/'))).toBe(false);
  });

  it('streams a reply that echoes the turn, ending on a complete event', async () => {
    const events = await collect(
      fixture.runSse('support_agent', 'support_agent', { sessionId: 's1', newMessage: { role: 'user', parts: [{ text: 'hi' }] } }),
    );

    expect(events.at(-1)).toMatchObject({ turnComplete: true, content: { parts: [{ text: 'You said: hi' }] } });
    expect(events.slice(0, -1).every((e) => e.partial)).toBe(true);
  });

  it('samples version, session create and delete, and artifacts; anything else is not_available', async () => {
    const rt = fixture.runtime('support_agent');

    expect(await rt.request('/version')).toMatchObject({ language: 'python' });
    expect(await rt.request('/apps/support_agent/users/u1/sessions', { method: 'POST', body: {} })).toMatchObject({ appName: 'support_agent', userId: 'u1', events: [] });
    expect(await rt.request('/apps/support_agent/users/u1/sessions/s1', { method: 'DELETE' })).toBeUndefined();
    expect(await rt.request('/apps/support_agent/users/u1/sessions/s1/artifacts')).toEqual([]);
    await expect(rt.request('/apps/support_agent/custom/describe')).rejects.toMatchObject({ status: 503, code: 'not_available' });
  });

  it('answers the debug trace and refuses /dev paths', async () => {
    expect(await fixture.getDebugTrace('support_agent', 'e1')).toMatchObject({ 'gcp.vertex.agent.event_id': 'e1' });
    await expect(fixture.runtime('a').request('/dev/apps/a/build_graph')).rejects.toMatchObject({ code: 'bad_path' });
  });

  it('runs an eval job whose schema-valid events replay from an offset and end with job_end', async () => {
    const job_id = 'fixture-eval-1';
    const events = await collect(fixture.streamJobEvents(job_id));
    const resumed = await collect(fixture.streamJobEvents(job_id, 3));

    expect(events.flatMap(({ offset: _offset, ...line }) => validate(line, JOB_EVENT_SCHEMA))).toEqual([]);
    expect(events.map((e) => e.offset)).toEqual(events.map((_, i) => i));
    expect(events.at(-1)).toMatchObject({ type: 'job_end', state: 'succeeded' });
    expect(resumed).toEqual(events.slice(3));
    expect(await fixture.cancelJob(job_id)).toEqual({ job_id, state: 'cancelled' });
  });

  it('answers an empty eval-labels-list/v1 document matching its contract schema', async () => {
    const doc = await fixture.listEvalLabels('support_agent', 'run-1');
    expect(validate(doc, EVAL_LABELS_LIST_SCHEMA)).toEqual([]);
    expect(doc.run_id).toBe('run-1');
    expect(doc.labels).toEqual([]);
  });
});

describe('runtime paths', () => {
  it.each(['/list-apps', '/apps/a/custom/describe', '/run_sse', '/developer'])('accepts %s', (path) => {
    expect(checkRuntimePath(path)).toBe(path);
  });

  it.each(['list-apps', '//evil.example/x', '/dev', '/dev/apps/a/debug/trace/e', '/dev?x=1'])('refuses %s', (path) => {
    expect(() => checkRuntimePath(path)).toThrow(HubError);
  });
});

describe('HttpHubClient seams', () => {
  const INFO: HubInfo = {
    schema: 'hub-info/v1',
    api_version: 'v1',
    contract_version: '1.0',
    min_contract_version: '1.0',
    cli: { cli_version: '2.0.0', extensions: [] },
  };
  const RT = '/api/v1/agents/my-agent/runtime';

  it('sends no token header: a local hub takes none (#1280)', async () => {
    const fetchImpl = vi.fn(() => json(200, INFO));

    await new HttpHubClient('/api/v1', fetchImpl).getInfo();

    expect(callOf(fetchImpl, 0)[1].headers).not.toHaveProperty('X-ACC-Token');
    expect(callOf(fetchImpl, 0)[1].headers).toMatchObject({ 'X-ACC-Client': '1' });
  });

  it('tells the sign-in listeners when a read is refused as not signed in, and only then', async () => {
    const heard = vi.fn();
    const stop = onNotSignedIn(heard);
    const refused = { error: { code: 'not_signed_in', message: 'Sign in at /auth/login.' } };
    try {
      await expect(new HttpHubClient('/api/v1', vi.fn(() => json(401, refused))).getInfo()).rejects.toMatchObject({ status: 401, code: 'not_signed_in' });
      expect(heard).toHaveBeenCalledTimes(1);

      // A refused POST (chat, an action) is not a read; another code or status is not this refusal.
      await expect(new HttpHubClient('/api/v1', vi.fn(() => json(401, refused))).cancelJob('j1')).rejects.toBeInstanceOf(HubError);
      const iap = { error: { code: 'iap_required', message: 'Reach this service through IAP.' } };
      await expect(new HttpHubClient('/api/v1', vi.fn(() => json(401, iap))).getInfo()).rejects.toBeInstanceOf(HubError);
      await expect(new HttpHubClient('/api/v1', vi.fn(() => json(403, refused))).getInfo()).rejects.toBeInstanceOf(HubError);
      expect(heard).toHaveBeenCalledTimes(1);
    } finally {
      stop();
    }
  });

  it('GETs /api/v1/info and checks its schema', async () => {
    const fetchImpl = vi.fn(() => json(200, INFO));

    await expect(new HttpHubClient('/api/v1', fetchImpl).getInfo()).resolves.toEqual(INFO);
    expect(callOf(fetchImpl)[0]).toBe('/api/v1/info');
    await expect(new HttpHubClient('/api/v1', vi.fn(() => json(200, { schema: 'x' }))).getInfo()).rejects.toMatchObject({ code: 'bad_response' });
  });

  it("runtime(agent).request sends any method under the agent's runtime prefix", async () => {
    const fetchImpl = vi.fn(() => json(200, { ok: true }));
    const runtime = new HttpHubClient('/api/v1', fetchImpl).runtime('my-agent');

    await expect(runtime.request('/apps/a/custom/answer', { method: 'POST', body: { yes: true } })).resolves.toEqual({ ok: true });
    const [url, init] = callOf(fetchImpl);
    expect([url, init.method, JSON.parse(String(init.body))]).toEqual([`${RT}/apps/a/custom/answer`, 'POST', { yes: true }]);
  });

  it('the local runtime URL carries the page repo only when the page has one; a deployed env never does', async () => {
    const fetchImpl = vi.fn(() => json(200, []));
    const client = new HttpHubClient('/api/v1', fetchImpl);
    try {
      window.history.pushState({}, '', '/#/agents/my-agent');
      await client.runtime('my-agent').request('/list-apps');
      window.history.pushState({}, '', '/#/agents/my-agent?repo=%2Fcode%2Fwt');
      await client.runtime('my-agent').request('/list-apps');
      await client.runtime({ agent: 'my-agent', env: 'prod' }).request('/list-apps');
    } finally {
      window.history.pushState({}, '', '/');
    }
    expect(fetchImpl.mock.calls.map((_call, index) => callOf(fetchImpl, index)[0])).toEqual([
      `${RT}/list-apps`,
      `${RT}/list-apps?repo=%2Fcode%2Fwt`,
      '/api/v1/agents/my-agent/envs/prod/runtime/list-apps',
    ]);
  });

  it("a runtime target's own repo rides the local runtime call, not a deployed one", async () => {
    const fetchImpl = vi.fn(() => json(200, []));
    const client = new HttpHubClient('/api/v1', fetchImpl);
    await client.runtime({ agent: 'my-agent', repo: '/code/wt' }).request('/list-apps');
    await client.runtime({ agent: 'my-agent', env: 'prod', repo: '/code/wt' }).request('/list-apps');
    expect(fetchImpl.mock.calls.map((_call, index) => callOf(fetchImpl, index)[0])).toEqual([
      `${RT}/list-apps?repo=%2Fcode%2Fwt`,
      '/api/v1/agents/my-agent/envs/prod/runtime/list-apps',
    ]);
  });

  it("a runtime target's own repo rides runtime().sse on local targets, not deployed ones", async () => {
    const fetchImpl = vi.fn(() => sse('data: {"id":"e1"}\n\n'));
    const client = new HttpHubClient('/api/v1', fetchImpl);
    const turn = { sessionId: 's', newMessage: { role: 'user' as const, parts: [{ text: 'hi' }] } };
    await collect(client.runtime({ agent: 'my-agent', repo: '/code/wt' }).sse('/run_sse', turn));
    await collect(client.runtime({ agent: 'my-agent', env: 'prod', repo: '/code/wt' }).sse('/run_sse', turn));
    expect(fetchImpl.mock.calls.map((_call, index) => callOf(fetchImpl, index)[0])).toEqual([
      `${RT}/run_sse?repo=%2Fcode%2Fwt`,
      '/api/v1/agents/my-agent/envs/prod/runtime/run_sse',
    ]);
  });

  it('runtime(agent).request resolves an empty body to undefined and maps a runtime {detail}', async () => {
    const empty = new HttpHubClient('/api/v1', vi.fn(() => Promise.resolve(new Response(null, { status: 204 })))).runtime('a');
    const failing = new HttpHubClient('/api/v1', vi.fn(() => json(404, { detail: 'Session not found' }))).runtime('a');
    const refused = new HttpHubClient('/api/v1', vi.fn(() => json(503, { error: { code: 'runtime_not_running', message: 'start it' } }))).runtime('a');

    await expect(empty.request('/apps/a/users/user/sessions/s', { method: 'DELETE' })).resolves.toBeUndefined();
    await expect(failing.request('/x')).rejects.toMatchObject({ status: 404, code: 'runtime_error', message: 'Session not found' });
    await expect(refused.request('/x')).rejects.toMatchObject({ status: 503, code: 'runtime_not_running' });
  });

  it('addresses a deployed environment under envs/{env} with the same runtime paths', async () => {
    const fetchImpl = vi.fn(() => json(200, ['a']));
    const client = new HttpHubClient('/api/v1', fetchImpl);

    await client.listApps({ agent: 'my-agent', env: 'prod' });
    await client.listApps({ agent: 'my-agent' });

    expect(callOf(fetchImpl, 0)[0]).toBe('/api/v1/agents/my-agent/envs/prod/runtime/list-apps');
    expect(callOf(fetchImpl, 1)[0]).toBe(`${RT}/list-apps`);
    expect(client.runtime({ agent: 'my-agent', env: 'prod' })).toMatchObject({ agent: 'my-agent', env: 'prod' });
    expect(runtimeBase('a b')).toBe('/agents/a%20b/runtime');
  });

  it('runtime(agent).request takes a custom parser for bodies JSON.parse would round', async () => {
    const fetchImpl = vi.fn(() => Promise.resolve(new Response('[{"span_id": 12345678901234567890}]', { status: 200 })));
    const quote = (text: string) => JSON.parse(text.replace(/("span_id"\s*:\s*)(\d+)/g, '$1"$2"'));

    const spans = await new HttpHubClient('/api/v1', fetchImpl).runtime('a').request('/debug/trace/session/s', { parse: quote });

    expect(spans).toEqual([{ span_id: '12345678901234567890' }]);
  });

  it('runtime(agent) never sends a /dev path', async () => {
    const fetchImpl = vi.fn(() => json(200, {}));

    await expect(new HttpHubClient('/api/v1', fetchImpl).runtime('a').request('/dev/apps/a/eval-sets')).rejects.toMatchObject({ code: 'bad_path' });
    expect(() => new HttpHubClient('/api/v1', fetchImpl).runtime('a').sse('/dev/x', {})).not.toThrow();
    await expect(collect(new HttpHubClient('/api/v1', fetchImpl).runtime('a').sse('/dev/x', {}))).rejects.toMatchObject({ code: 'bad_path' });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it.each([
    ['listApps', (c: HttpHubClient) => c.listApps('my-agent'), `${RT}/list-apps`, ['a']],
    ['listSessions', (c: HttpHubClient) => c.listSessions('my-agent', 'my app'), `${RT}/apps/my%20app/users/${RUNTIME_USER_ID}/sessions`, []],
    ['getRuntimeSession', (c: HttpHubClient) => c.getRuntimeSession('my-agent', 'a', 's/1'), `${RT}/apps/a/users/${RUNTIME_USER_ID}/sessions/s%2F1`, { id: 's/1' }],
    ['getDebugTrace', (c: HttpHubClient) => c.getDebugTrace('my-agent', 'e1'), `${RT}/debug/trace/e1`, { name: 'x' }],
  ] as const)('%s GETs its runtime path', async (_label, call, url, body) => {
    const fetchImpl = vi.fn(() => json(200, body));

    await expect(call(new HttpHubClient('/api/v1', fetchImpl))).resolves.toEqual(body);
    expect(callOf(fetchImpl)).toEqual([url, expect.objectContaining({ method: 'GET' })]);
  });

  it.each([
    ['listApps', (c: HttpHubClient) => c.listApps('a'), {}],
    ['listSessions', (c: HttpHubClient) => c.listSessions('a', 'a'), {}],
    ['getRuntimeSession', (c: HttpHubClient) => c.getRuntimeSession('a', 'a', 's'), []],
    ['getDebugTrace', (c: HttpHubClient) => c.getDebugTrace('a', 'e'), []],
  ] as const)('%s throws bad_response for the wrong shape', async (_label, call, body) => {
    await expect(call(new HttpHubClient('/api/v1', vi.fn(() => json(200, body))))).rejects.toMatchObject({ code: 'bad_response' });
  });

  it('runtime().request("/openapi.json") fetches the runtime OpenAPI route list', async () => {
    const openapi = {
      paths: {
        '/list-apps': { get: {} },
        '/apps/{app_name}/custom/describe': { get: {}, parameters: [] },
      },
    };
    const fetchImpl = vi.fn(() => json(200, openapi));

    await expect(new HttpHubClient('/api/v1', fetchImpl).runtime('my-agent').request('/openapi.json')).resolves.toEqual(openapi);
    expect(callOf(fetchImpl)[0]).toBe(`${RT}/openapi.json`);
  });

  it('runSse POSTs the turn with the app and default user, and yields events split across chunks', async () => {
    const fetchImpl = vi.fn(() => sse('data: {"id":"e1","partial":true}\n\nda', 'ta: {"id":"e2"}\r\n\r\n', 'data: {"id":"e3"}'));
    const turn = { sessionId: 's1', newMessage: { role: 'user', parts: [{ text: 'hi' }] } };

    const events = await collect(new HttpHubClient('/api/v1', fetchImpl).runSse('my-agent', 'a', turn));

    expect(events.map((e) => e.id)).toEqual(['e1', 'e2', 'e3']);
    const [url, init] = callOf(fetchImpl);
    expect(url).toBe(`${RT}/run_sse`);
    expect(init).toMatchObject({ method: 'POST', headers: { Accept: 'text/event-stream', 'Content-Type': 'application/json' } });
    expect(JSON.parse(String(init.body))).toEqual({ ...turn, appName: 'a', userId: RUNTIME_USER_ID });
  });

  it('runSse throws the runtime error event and the route error body', async () => {
    const turn = { sessionId: 's1', newMessage: { role: 'user', parts: [] } };
    const failing = new HttpHubClient('/api/v1', vi.fn(() => sse('data: {"error":"model down"}\n\n')));
    const refused = new HttpHubClient('/api/v1', vi.fn(() => json(401, { error: { code: 'bad_token', message: 'no' } })));

    await expect(collect(failing.runSse('a', 'a', turn))).rejects.toMatchObject({ code: 'runtime_error', message: 'model down' });
    await expect(collect(refused.runSse('a', 'a', turn))).rejects.toMatchObject({ status: 401, code: 'bad_token' });
  });

  it('runSse surfaces hub JSON 500 errors with log_path and falls back to plain-text snippets (#2635)', async () => {
    const turn = { sessionId: 's1', newMessage: { role: 'user', parts: [] } };
    const logPath = '/tmp/agent/artifacts/logs/runtime-a.log';
    const message = `ModuleNotFoundError: Fail to load 'a' module.\nSee runtime log: ${logPath}`;
    const hubJson500 = new HttpHubClient(
      '/api/v1',
      vi.fn(() => json(500, { error: { code: 'runtime_error', message, log_path: logPath } })),
    );
    const plainText500 = new HttpHubClient(
      '/api/v1',
      vi.fn(() => Promise.resolve(new Response('Internal Server Error: missing helper', { status: 500, headers: { 'Content-Type': 'text/plain' } }))),
    );
    const html502 = new HttpHubClient(
      '/api/v1',
      vi.fn(() => Promise.resolve(new Response('<html><body>Bad Gateway</body></html>', { status: 502, headers: { 'Content-Type': 'text/html' } }))),
    );

    const structuredErr = await collect(hubJson500.runSse('a', 'a', turn)).catch((e: unknown) => e);
    expect(structuredErr).toBeInstanceOf(HubError);
    expect(structuredErr).toMatchObject({
      status: 500,
      code: 'runtime_error',
      message,
      details: { log_path: logPath },
    });

    const plainErr = await collect(plainText500.runSse('a', 'a', turn)).catch((e: unknown) => e);
    expect(plainErr).toBeInstanceOf(HubError);
    expect(plainErr).toMatchObject({
      status: 500,
      code: 'runtime_error',
      message: 'POST /agents/a/runtime/run_sse returned HTTP 500: Internal Server Error: missing helper',
    });

    const htmlErr = await collect(html502.runSse('a', 'a', turn)).catch((e: unknown) => e);
    expect(htmlErr).toBeInstanceOf(HubError);
    expect(htmlErr).toMatchObject({
      status: 502,
      code: 'bad_response',
      message: 'POST /agents/a/runtime/run_sse returned HTTP 502 without JSON',
    });
  });

  it('preserves Google API numeric-code error messages on runtime requests (e.g. Agent Runtime app-info 400)', async () => {
    const fetchImpl = vi.fn(() =>
      json(400, { error: { code: 400, message: 'Root agent is not an LlmAgent', status: 'INVALID_ARGUMENT' } }),
    );
    await expect(new HttpHubClient('/api/v1', fetchImpl).getAppInfo({ agent: 'wf', env: 'dev' }, 'app')).rejects.toMatchObject({
      status: 400,
      code: 'INVALID_ARGUMENT',
      message: 'Root agent is not an LlmAgent',
    });
  });

  it('closes the stream when the caller stops early', async () => {
    const cancel = vi.fn();
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('data: {"id":"e1"}\n\n'));
      },
      cancel,
    });
    const client = new HttpHubClient('/api/v1', vi.fn(() => Promise.resolve(new Response(stream, { status: 200 }))));

    for await (const _event of client.runSse('a', 'a', { sessionId: 's', newMessage: { role: 'user', parts: [] } })) break;

    expect(cancel).toHaveBeenCalled();
  });

  it('streamJobEvents reads from the offset and numbers lines by the SSE id', async () => {
    const fetchImpl = vi.fn(() => sse('id: 4\ndata: {"type":"result"}\n\n', 'id: 5\ndata: {"type":"job_end","state":"failed"}\n\n'));

    const events: JobEvent[] = await collect(new HttpHubClient('/api/v1', fetchImpl).streamJobEvents('j 1', 4));

    expect(callOf(fetchImpl)[0]).toBe('/api/v1/jobs/j%201/events?offset=4');
    expect(events).toEqual([
      { offset: 4, type: 'result' },
      { offset: 5, type: 'job_end', state: 'failed' },
    ]);
  });

  it('identifies deploy and hub-add job ids and events (#145)', () => {
    expect(isDeployOrHubAddJob('deploy-support-bot-123')).toBe(true);
    expect(isDeployOrHubAddJob('hub-add-agent-456')).toBe(true);
    expect(isDeployOrHubAddJob('add-agent-789')).toBe(true);
    expect(isDeployOrHubAddJob('hub_add_foo')).toBe(true);
    expect(isDeployOrHubAddJob('custom-job-id', { operation: 'deploy' })).toBe(true);
    expect(isDeployOrHubAddJob('custom-job-id', { operation: 'hub-add' })).toBe(true);
    expect(isDeployOrHubAddJob('custom-job-id', { operation: 'add' })).toBe(true);

    expect(isDeployOrHubAddJob('eval-run-support-bot-1')).toBe(false);
    expect(isDeployOrHubAddJob('eval-123')).toBe(false);
    expect(isDeployOrHubAddJob('custom-job-id', { operation: 'eval' })).toBe(false);
    expect(isDeployOrHubAddJob('some-other-job')).toBe(false);
  });

  it('clears agentsListCache when deploy or hub-add job reaches job_end (#145)', async () => {
    clearAgentsListCache();
    const listFetch = vi.fn(() => json(200, SAMPLE));
    const client = new HttpHubClient('/api/v1', listFetch);

    // Warm the cache
    await readAgentsList(client);
    expect(listFetch).toHaveBeenCalledTimes(1);
    await readAgentsList(client);
    expect(listFetch).toHaveBeenCalledTimes(1);

    // An eval job ends -> does NOT clear cache
    const evalFetch = vi.fn(() => sse('id: 1\ndata: {"type":"job_end","state":"succeeded"}\n\n'));
    await collect(new HttpHubClient('/api/v1', evalFetch).streamJobEvents('eval-run-123'));
    await readAgentsList(client);
    expect(listFetch).toHaveBeenCalledTimes(1);

    // A deploy job ends -> clears cache
    const deployFetch = vi.fn(() => sse('id: 1\ndata: {"type":"job_end","state":"succeeded"}\n\n'));
    await collect(new HttpHubClient('/api/v1', deployFetch).streamJobEvents('deploy-support-bot-456'));
    await readAgentsList(client);
    expect(listFetch).toHaveBeenCalledTimes(2);

    // A hub-add job ends -> clears cache
    const hubAddFetch = vi.fn(() => sse('id: 1\ndata: {"type":"job_end","state":"succeeded"}\n\n'));
    await collect(new HttpHubClient('/api/v1', hubAddFetch).streamJobEvents('hub-add-agent-789'));
    await readAgentsList(client);
    expect(listFetch).toHaveBeenCalledTimes(3);
  });

  it('cancelJob POSTs the cancel and checks the reply', async () => {
    const fetchImpl = vi.fn(() => json(200, { job_id: 'j1', state: 'cancelled' }));

    await expect(new HttpHubClient('/api/v1', fetchImpl).cancelJob('j1')).resolves.toEqual({ job_id: 'j1', state: 'cancelled' });
    expect(callOf(fetchImpl)).toEqual(['/api/v1/jobs/j1/cancel', expect.objectContaining({ method: 'POST' })]);
    await expect(new HttpHubClient('/api/v1', vi.fn(() => json(200, {}))).cancelJob('j1')).rejects.toMatchObject({ code: 'bad_response' });
  });
});

describe('OfflineHubClient.getSession', () => {
  it('returns a schema-valid signed-in local hub-session/v1', async () => {
    const session = await createFixtureHubClient().getSession();

    expect(validate(session, SESSION_SCHEMA)).toEqual([]);
    expect(session).toMatchObject({ host: 'local', signed_in: true, credential_source: 'adc_user', capabilities: { cloud_writes: true } });
    expect(session.catalog_projects.length).toBeGreaterThan(0);
  });

  it('is checked by the schema: no cloud writes on remote, and no ADC sources there', () => {
    const remote = { ...SESSION, host: 'remote', signed_in: true, credential_source: 'iap_user', capabilities: { cloud_writes: false } };

    expect(validate(SESSION, SESSION_SCHEMA)).toEqual([]);
    expect(validate(remote, SESSION_SCHEMA)).toEqual([]);
    expect(validate({ ...remote, mode: 'manager' }, SESSION_SCHEMA)).toEqual([]);
    expect(validate({ ...remote, mode: 'admin' }, SESSION_SCHEMA)).not.toEqual([]);
    expect(validate({ ...remote, capabilities: { cloud_writes: true } }, SESSION_SCHEMA)).not.toEqual([]);
    expect(validate({ ...remote, credential_source: 'adc_user' }, SESSION_SCHEMA)).not.toEqual([]);
  });
});

describe('HttpHubClient.getSession', () => {
  it('GETs /api/v1/session', async () => {
    const fetchImpl = vi.fn(() => json(200, SESSION));

    await expect(new HttpHubClient('/api/v1', fetchImpl).getSession()).resolves.toEqual(SESSION);
    expect(fetchImpl).toHaveBeenCalledWith('/api/v1/session', expect.objectContaining({ credentials: 'same-origin' }));
  });

  it('adds refresh=1 to skip the hub cache', async () => {
    const fetchImpl = vi.fn(() => json(200, SESSION));

    await new HttpHubClient('/api/v1', fetchImpl).getSession(undefined, { refresh: true });
    expect(fetchImpl).toHaveBeenCalledWith('/api/v1/session?refresh=1', expect.anything());
  });

  it.each([
    ['the wrong schema', { ...SESSION, schema: 'other' }],
    ['no capabilities', { ...SESSION, capabilities: undefined }],
  ])('throws bad_response for %s', async (_label, body) => {
    const error = await new HttpHubClient('/api/v1', vi.fn(() => json(200, body))).getSession().catch((e: unknown) => e);

    expect(error).toMatchObject({ status: 200, code: 'bad_response' });
  });
});

describe('HttpHubClient', () => {
  it('GETs /api/v1/agents', async () => {
    const fetchImpl = vi.fn(() => json(200, SAMPLE));

    await expect(new HttpHubClient('/api/v1/', fetchImpl).listAgents()).resolves.toEqual(SAMPLE);
    expect(fetchImpl).toHaveBeenCalledWith('/api/v1/agents', expect.objectContaining({ credentials: 'same-origin' }));
  });

  it('adds refresh=1 to /api/v1/agents when refresh is requested (#2171)', async () => {
    const fetchImpl = vi.fn(() => json(200, SAMPLE));

    await expect(new HttpHubClient('/api/v1/', fetchImpl).listAgents({ refresh: true })).resolves.toEqual(SAMPLE);
    expect(fetchImpl).toHaveBeenCalledWith('/api/v1/agents?refresh=1', expect.objectContaining({ credentials: 'same-origin' }));
  });

  describe('agents list stream (?stream=1, agents-list-events/v1)', () => {
    const ndjson = (...chunks: string[]) =>
      Promise.resolve(
        new Response(
          new ReadableStream<Uint8Array>({
            start(controller) {
              for (const c of chunks) controller.enqueue(new TextEncoder().encode(c));
              controller.close();
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/x-ndjson' } },
        ),
      );
    const local = SAMPLE.rows[0];
    const remote = { ...local, agent: 'billing', target: 'cloud_run', where: 'acme / us-central1' } as const;
    const final: AgentsList = { schema: 'agents-list/v1', rows: [remote, local], notes: ['n1'] };

    it('tells onRows each source as it arrives (a snapshot, split across chunks) and answers with the result', async () => {
      const lines = [
        { type: 'rows', source: 'local', status: 'ok', rows: [local], notes: [] },
        { type: 'future-kind', x: 1 },
        { type: 'rows', source: 'registry', status: 'ok', rows: [remote, local], notes: ['n1'] },
        { type: 'result', result: final },
      ].map((l) => `${JSON.stringify(l)}\n`);
      const body = lines.join('');
      const fetchImpl = vi.fn(() => ndjson(body.slice(0, 17), body.slice(17, 140), body.slice(140)));
      const seen: string[] = [];
      const result = await new HttpHubClient('/api/v1/', fetchImpl).listAgents({
        onRows: (rows, event) => seen.push(`${event.source}:${rows.map((r) => r.agent).join(',')}`),
      });
      expect(fetchImpl).toHaveBeenCalledWith('/api/v1/agents?stream=1', expect.objectContaining({ credentials: 'same-origin' }));
      expect(seen).toEqual(['local:support-bot', 'registry:billing,support-bot']);
      expect(result).toEqual(final);
    });

    it('reads a hub that answers with one JSON document (older hub, cache hit) as before', async () => {
      const onRows = vi.fn();
      const fetchImpl = vi.fn(() => json(200, SAMPLE));
      await expect(new HttpHubClient('/api/v1/', fetchImpl).listAgents({ onRows })).resolves.toEqual(SAMPLE);
      expect(onRows).not.toHaveBeenCalled();
    });

    it('throws the command error line as a HubError, after the rows that came', async () => {
      const onRows = vi.fn();
      const fetchImpl = vi.fn(() =>
        ndjson(`${JSON.stringify({ type: 'rows', source: 'local', status: 'ok', rows: [local], notes: [] })}\n${JSON.stringify({ type: 'error', message: 'no project' })}\n`),
      );
      await expect(new HttpHubClient('/api/v1/', fetchImpl).listAgents({ onRows })).rejects.toMatchObject({ code: 'command_failed' });
      expect(onRows).toHaveBeenCalledTimes(1);
    });

    it('throws when the stream ends without a result', async () => {
      const fetchImpl = vi.fn(() => ndjson(`${JSON.stringify({ type: 'rows', source: 'local', status: 'ok', rows: [], notes: [] })}\n`));
      await expect(new HttpHubClient('/api/v1/', fetchImpl).listAgents({ onRows: () => {} })).rejects.toMatchObject({ code: 'bad_response' });
    });

    it('maps an error status to its HubError', async () => {
      const fetchImpl = vi.fn(() => json(403, { error: { code: 'forbidden_origin', message: 'no' } }));
      await expect(new HttpHubClient('/api/v1/', fetchImpl).listAgents({ onRows: () => {} })).rejects.toMatchObject({ status: 403, code: 'forbidden_origin' });
    });
  });

  it('GETs /api/v1/agents?all=1 with all: true and does not inject sample rows', async () => {
    const fetchImpl = vi.fn(() => json(200, SAMPLE));

    const result = await new HttpHubClient('/api/v1/', fetchImpl).listAgents({ all: true });
    expect(result).toEqual(SAMPLE);
    expect(fetchImpl).toHaveBeenCalledWith('/api/v1/agents?all=1', expect.objectContaining({ credentials: 'same-origin' }));
    // HTTP mode never synthesizes sample rows
    expect(result.rows.some((r) => r.other_service)).toBe(false);
  });

  it('GETs /api/v1/agents?lifecycle=1 with lifecycle: true (and adds stream=1 with onRows)', async () => {
    const fetchImpl = vi.fn(() => json(200, SAMPLE));
    const client = new HttpHubClient('/api/v1/', fetchImpl);

    await expect(client.listAgents({ lifecycle: true })).resolves.toEqual(SAMPLE);
    expect(fetchImpl).toHaveBeenLastCalledWith('/api/v1/agents?lifecycle=1', expect.objectContaining({ credentials: 'same-origin' }));

    await expect(client.listAgents({ lifecycle: true, onRows: () => {} })).resolves.toEqual(SAMPLE);
    expect(fetchImpl).toHaveBeenLastCalledWith('/api/v1/agents?lifecycle=1&stream=1', expect.objectContaining({ credentials: 'same-origin' }));
  });

  it.each([
    ['the route error', () => json(403, { error: { code: 'forbidden_origin', message: 'no' } }), 403, 'forbidden_origin'],
    ['a non-error body', () => json(500, { detail: 'x' }), 500, 'bad_response'],
    ['a non-JSON body', () => Promise.resolve(new Response('oops', { status: 502 })), 502, 'bad_response'],
    ['the wrong schema', () => json(200, { schema: 'other', rows: [] }), 200, 'bad_response'],
    ['a network failure', () => Promise.reject(new TypeError('offline')), 0, 'network'],
  ])('throws HubError for %s', async (_label, respond, status, code) => {
    const error = await new HttpHubClient('/api/v1', vi.fn(respond)).listAgents().catch((e: unknown) => e);

    expect(error).toBeInstanceOf(HubError);
    expect(error).toMatchObject({ status, code });
  });

  it('rethrows an abort as is', async () => {
    const controller = new AbortController();
    controller.abort();
    const abort = new DOMException('aborted', 'AbortError');

    await expect(new HttpHubClient('/api/v1', vi.fn(() => Promise.reject(abort))).listAgents(controller.signal)).rejects.toBe(abort);
  });
});

describe('resolveHubConfig', () => {
  const page = (content?: string) => {
    const doc = document.implementation.createHTMLDocument();
    if (content !== undefined) {
      const meta = doc.createElement('meta');
      meta.name = HUB_META_NAME;
      meta.content = content;
      doc.head.append(meta);
    }
    return doc;
  };

  it.each([
    ['fixtures by default', {}, page(), { transport: 'fixture', baseUrl: '/api/v1' }],
    ['HTTP when the hub served the page', {}, page('/api/v1'), { transport: 'http', baseUrl: '/api/v1' }],
    ['the env transport over the meta tag', { VITE_HUB_TRANSPORT: 'fixture' }, page('/api/v1'), { transport: 'fixture', baseUrl: '/api/v1' }],
    ['the env base URL', { VITE_HUB_TRANSPORT: 'http', VITE_HUB_BASE_URL: 'http://localhost:8090/api/v1' }, page(), { transport: 'http', baseUrl: 'http://localhost:8090/api/v1' }],
    ['the meta tag over an unknown env transport', { VITE_HUB_TRANSPORT: 'carrier-pigeon' }, page('/api/v1'), { transport: 'http', baseUrl: '/api/v1' }],
  ])('picks %s', (_label, env, doc, expected) => {
    expect(resolveHubConfig({}, { env, document: doc })).toEqual(expected);
  });

  it('lets an explicit override win', () => {
    expect(resolveHubConfig({ transport: 'fixture' }, { env: {}, document: page('/api/v1') })).toEqual({ transport: 'fixture', baseUrl: '/api/v1' });
  });

  it('works without a document', () => {
    expect(resolveHubConfig({}, { env: {} })).toEqual({ transport: 'fixture', baseUrl: '/api/v1' });
  });
});

describe('createHubClient', () => {
  it('builds the http transport', () => {
    expect(createHubClient({ transport: 'http', baseUrl: '/api/v1' })).toBeInstanceOf(HttpHubClient);
  });

  it('sends no token header and lets the same-origin cookie ride', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(() => json(200, SAMPLE));
    try {
      await createHubClient({ transport: 'http', baseUrl: '/api/v1' }).listAgents();
      const init = (fetchSpy.mock.calls[0] as FetchArgs)[1];
      expect(init.headers).not.toHaveProperty('X-ACC-Token');
      expect(init.credentials).toBe('same-origin');
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('reads the config by default', () => {
    expect(createHubClient().transport).toBe('fixture');
  });
});

describe('HttpHubClient: search', () => {
  it('searches with the query in q', async () => {
    const calls: [string, RequestInit][] = [];
    const fetchImpl = vi.fn(async (url: string, init: RequestInit) => {
      calls.push([url, init]);
      return new Response(JSON.stringify(SAMPLE), { status: 200 });
    });
    const client = new HttpHubClient('http://hub/api/v1', fetchImpl as unknown as typeof fetch);

    expect((await client.searchAgents('voice & bot')).rows).toHaveLength(1);
    expect(calls.map(([url, init]) => `${init.method} ${url}`)).toEqual(['GET http://hub/api/v1/agents/search?q=voice%20%26%20bot']);
  });
});

describe('HttpHubClient.openLive', () => {
  it("opens the runtime's /run_live on the page's host, offering only acc.live", () => {
    const opened: Array<[string, string[]]> = [];
    vi.stubGlobal(
      'WebSocket',
      class {
        constructor(url: string, protocols: string[]) {
          opened.push([url, protocols]);
        }
      },
    );
    const query = { app_name: 'app', user_id: 'user', session_id: 's-1', modalities: ['AUDIO' as const] };
    new HttpHubClient('/api/v1', fetch).openLive({ agent: 'demo', env: 'prod', repo: '/code/wt' }, query);
    new HttpHubClient('/api/v1').openLive('demo', query);
    new HttpHubClient('/api/v1').openLive({ agent: 'demo', repo: '/code/wt' }, query);
    vi.unstubAllGlobals();

    const host = window.location.host;
    expect(opened).toEqual([
      [`ws://${host}/api/v1/agents/demo/envs/prod/runtime/run_live?app_name=app&user_id=user&session_id=s-1&modalities=AUDIO`, ['acc.live']],
      [`ws://${host}/api/v1/agents/demo/runtime/run_live?app_name=app&user_id=user&session_id=s-1&modalities=AUDIO`, ['acc.live']],
      [`ws://${host}/api/v1/agents/demo/runtime/run_live?app_name=app&user_id=user&session_id=s-1&modalities=AUDIO&repo=%2Fcode%2Fwt`, ['acc.live']],
    ]);
  });
});

describe('startDeploy (#32)', () => {
  it('POSTs deploy options and checks the job_id reply', async () => {
    const fetchImpl = vi.fn(() => json(202, { job_id: 'deploy-bot-1' }));
    const client = new HttpHubClient('/api/v1', fetchImpl);

    await expect(
      client.startDeploy('bot', {
        target: 'cloud_run',
        env: 'staging',
        project: 'p1',
        region: 'us-central1',
        service_name: 'bot-svc',
        iap: true,
        update_only: undefined,
      }),
    ).resolves.toEqual({ job_id: 'deploy-bot-1' });

    const [url, init] = callOf(fetchImpl);
    expect(url).toBe('/api/v1/agents/bot/deploy');
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({
      target: 'cloud_run',
      env: 'staging',
      project: 'p1',
      region: 'us-central1',
      service_name: 'bot-svc',
      iap: true,
    });
  });

  it('exposes the running job_id on 409 job_running and rejects malformed 202 replies', async () => {
    const busy = new HttpHubClient('/api/v1', vi.fn(() => json(409, { error: { code: 'job_running', message: 'busy', job_id: 'deploy-bot-0' } })));
    await expect(busy.startDeploy('bot', {})).rejects.toMatchObject({ status: 409, code: 'job_running', details: { job_id: 'deploy-bot-0' } });

    const bad = new HttpHubClient('/api/v1', vi.fn(() => json(202, {})));
    await expect(bad.startDeploy('bot', {})).rejects.toMatchObject({ code: 'bad_response' });
  });

  it('streams fixture deploy events for deploy job ids', async () => {
    const client = createFixtureHubClient();
    const { job_id } = await client.startDeploy('billing_assistant', { target: 'agent_runtime' });
    expect(job_id).toMatch(/^deploy-billing_assistant-/);

    const events: JobEvent[] = await collect(client.streamJobEvents(job_id));
    // `agents-cli deploy --events jsonl` (deploy/v1) lines, then the hub's job_end.
    expect(events.map((e) => e.type)).toEqual(['progress', 'progress', 'log', 'progress', 'result', 'job_end']);
    expect(events.at(-2)).toMatchObject({ type: 'result', data: { schema: 'deploy/v1', status: 'deployed' } });
    expect(events.at(-1)).toMatchObject({ type: 'job_end', state: 'succeeded', exit_code: 0 });
  });
});

describe('onboarding settings', () => {
  it('PUTs and DELETEs /settings/onboarding with X-ACC-Client', async () => {
    const fetchImpl = vi.fn((_input: RequestInfo | URL, init?: RequestInit) =>
      init?.method === 'DELETE' ? json(200, { onboarded: false }) : json(200, { onboarded: true }),
    );
    const client = new HttpHubClient('/api/v1', fetchImpl);

    await client.setOnboarding();
    const [putUrl, putInit] = callOf(fetchImpl, 0);
    expect(putUrl).toBe('/api/v1/settings/onboarding');
    expect(putInit.method).toBe('PUT');
    expect((putInit.headers as Record<string, string>)['X-ACC-Client']).toBe('1');
    expect(JSON.parse(String(putInit.body))).toEqual({ onboarded: true });

    await client.clearOnboarding();
    const [delUrl, delInit] = callOf(fetchImpl, 1);
    expect(delUrl).toBe('/api/v1/settings/onboarding');
    expect(delInit.method).toBe('DELETE');
    expect((delInit.headers as Record<string, string>)['X-ACC-Client']).toBe('1');
  });
});

describe('HttpHubClient runtime non-JSON errors', () => {
  it('omits HTML error page markup on runtime 502 while keeping plain-text diagnostics', async () => {
    const htmlFetch = vi.fn(async () =>
      new Response('<html><head><title>502 Bad Gateway</title></head><body><h1>502</h1></body></html>', {
        status: 502,
        headers: { 'Content-Type': 'text/html' },
      }),
    );
    const htmlErr = await new HttpHubClient('/api/v1', htmlFetch)
      .runtime({ agent: 'bot', env: 'dev' })
      .request('/list-apps')
      .catch((e: unknown) => e);
    expect(htmlErr).toMatchObject({ status: 502, code: 'bad_response' });
    expect((htmlErr as Error).message).not.toContain('<html');

    const textFetch = vi.fn(async () =>
      new Response('upstream runtime crashed', {
        status: 502,
        headers: { 'Content-Type': 'text/plain' },
      }),
    );
    const textErr = await new HttpHubClient('/api/v1', textFetch)
      .runtime({ agent: 'bot', env: 'dev' })
      .request('/list-apps')
      .catch((e: unknown) => e);
    expect(textErr).toMatchObject({ status: 502, code: 'runtime_error' });
    expect((textErr as Error).message).toContain('upstream runtime crashed');
  });
});
