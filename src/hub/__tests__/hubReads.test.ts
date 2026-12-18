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

// The read methods over agents-cli commands (route table rows 6 to 11): fixtures validate against the command schemas
// in schemas/commands/, and the HTTP transport calls each route and checks the document it gets.
import { describe, expect, it, vi } from 'vitest';
import { readJson, validate, type Schema } from '../testing/jsonSchema.ts';
import bundle2 from '../../features/traces/atif/__tests__/atif2/agent_tool_otel.atif2.json';
import trajectory2 from '../../features/traces/atif/__tests__/atif2/full_session.atif2.json';
import rfcBundle from '../../features/traces/atif/__tests__/atif2/rfc_bundle.atif2.json';
import rfcSession from '../../features/traces/atif/__tests__/atif2/rfc_session.atif2.json';
import { createFixtureHubClient, HttpHubClient, fixtureAppInfo, fixtureExtensions, fixtureReads } from '../index.ts';

// The shared validator reads `type` as one name; these schemas write some as `["string", "null"]`.
function withUnionTypes(schema: Schema): Schema {
  return JSON.parse(JSON.stringify(schema), (_key, value) => {
    if (value && Array.isArray(value.type)) {
      const { type, ...rest } = value;
      return { ...rest, anyOf: (type as string[]).map((t) => ({ type: t })) };
    }
    return value;
  });
}

const schema = (name: string) => withUnionTypes(readJson(`schemas/commands/${name}.schema.json`) as Schema);

const json = (body: unknown) =>
  Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } }));

describe('fixture reads', () => {
  const reads = fixtureReads('support_agent', 'prod');

  it.each([
    ['deployments-revisions', reads.revisions],
    ['deployments-traces', reads.traces],
    ['deployments-trace', reads.trajectory],
    ['deployments-logs', reads.logs],
    ['eval-dataset-list', reads.datasets],
    ['eval-dataset-show', reads.dataset],
    ['eval-runs-list', reads.runs],
    ['eval-runs-show', reads.run],
  ] as const)('%s is valid against its command schema', (name, doc) => {
    expect(validate(doc, schema(name))).toEqual([]);
  });

  it('eval-runs-summary is valid against its command schema', async () => {
    const doc = await createFixtureHubClient().summarizeEvalRuns(['support_agent', 'billing_assistant']);
    expect(doc.agents.map((d) => d.agent)).toEqual(['support_agent', 'billing_assistant']);
    expect(validate(doc, schema('eval-runs-summary'))).toEqual([]);
  });

  it('answers every read method, and refuses unknown detail ids like the command would', async () => {
    const fixture = createFixtureHubClient();

    expect((await fixture.listRevisions('a', { env: 'prod' })).env).toBe('prod');
    expect((await fixture.getTrace('a', 'a-session-1')).schema_version).toMatch(/^ATIF-v2\./);
    await expect(fixture.getTrace('a', 'nope')).rejects.toMatchObject({ code: 'command_failed' });
    expect((await fixture.getEvalRun('a', 'run-1')).run.run_id).toBe('run-1');
    await expect(fixture.getEvalRun('a', 'nope')).rejects.toMatchObject({ code: 'command_failed' });
    await expect(fixture.getEvalDataset('a', 'nope')).rejects.toMatchObject({ code: 'command_failed' });
  });
});

describe('HttpHubClient reads', () => {
  const reads = fixtureReads('bot');

  it.each([
    ['listRevisions', (c: HttpHubClient) => c.listRevisions('bot', { env: 'prod', region: 'us-central1' }), '/api/v1/agents/bot/revisions?env=prod&region=us-central1', reads.revisions],
    ['listTraces', (c: HttpHubClient) => c.listTraces('bot', { env: 'prod', limit: 50, since: '2026-11-01T00:00:00Z', until: '2026-11-02T00:00:00Z', search: 'refund', page_token: 'a=b' }), '/api/v1/agents/bot/traces?env=prod&limit=50&since=2026-11-01T00%3A00%3A00Z&until=2026-11-02T00%3A00%3A00Z&search=refund&page_token=a%3Db', reads.traces],
    ['getTraceSeries', (c: HttpHubClient) => c.getTraceSeries('bot', { env: 'prod', bucket: '5m', since: '2026-11-02T00:00:00Z' }), '/api/v1/agents/bot/traces/series?env=prod&bucket=5m&since=2026-11-02T00%3A00%3A00Z', reads.series],
    ['getTrace', (c: HttpHubClient) => c.getTrace('bot', 'traces~1', { env: 'prod' }), '/api/v1/agents/bot/traces/traces~1?env=prod', reads.trajectory],
    ['listLogs', (c: HttpHubClient) => c.listLogs('bot', { severity: 'ERROR' }), '/api/v1/agents/bot/logs?severity=ERROR', reads.logs],
    ['getAgentMetrics', (c: HttpHubClient) => c.getAgentMetrics('bot', { env: 'prod', range: '7d', revision: 'bot-00003' }), '/api/v1/agents/bot/metrics?env=prod&range=7d&revision=bot-00003', reads.agentMetrics],
    ['listEvalDatasets', (c: HttpHubClient) => c.listEvalDatasets('bot'), '/api/v1/agents/bot/evals/datasets', reads.datasets],
    ['getEvalDataset', (c: HttpHubClient) => c.getEvalDataset('bot', 'basic'), '/api/v1/agents/bot/evals/datasets/basic', reads.dataset],
    ['listEvalRuns', (c: HttpHubClient) => c.listEvalRuns('bot', { catalog_project: 'home-p' }), '/api/v1/agents/bot/evals/runs?catalog_project=home-p', reads.runs],
    ['getEvalRun', (c: HttpHubClient) => c.getEvalRun('bot', 'run-1'), '/api/v1/agents/bot/evals/runs/run-1', reads.run],
    [
      'summarizeEvalRuns',
      (c: HttpHubClient) => c.summarizeEvalRuns(['bot', 'a b']),
      '/api/v1/evals/summary?agent=bot&agent=a+b',
      { schema: 'eval-runs-summary/v1', agents: [reads.runs], errors: [] },
    ],
  ] as const)('%s GETs its route', async (_label, call, url, body) => {
    const fetchImpl = vi.fn(() => json(body));

    await expect(call(new HttpHubClient('/api/v1', fetchImpl))).resolves.toEqual(body);
    expect((fetchImpl.mock.calls[0] as unknown[])[0]).toBe(url);
  });

  it('listEvalRuns asks for a read past the hub cache with refresh=1, beside the other keys', async () => {
    const fetchImpl = vi.fn(() => json(reads.runs));
    const client = new HttpHubClient('/api/v1', fetchImpl);

    await client.listEvalRuns('bot', { refresh: true });
    await client.listEvalRuns('bot', { catalog_project: 'home-p', refresh: true });
    await client.listEvalRuns('bot', { refresh: false });

    expect(fetchImpl.mock.calls.map((c) => (c as unknown[])[0])).toEqual([
      '/api/v1/agents/bot/evals/runs?refresh=1',
      '/api/v1/agents/bot/evals/runs?catalog_project=home-p&refresh=1',
      '/api/v1/agents/bot/evals/runs',
    ]);
  });

  it('leaves out undefined, null and empty query values', async () => {
    const fetchImpl = vi.fn(() => json(reads.revisions));
    const query = { env: undefined, project: '', region: null } as unknown as Record<string, string>;

    await new HttpHubClient('/api/v1', fetchImpl).listRevisions('bot', query);

    expect((fetchImpl.mock.calls[0] as unknown[])[0]).toBe('/api/v1/agents/bot/revisions');
  });

  it.each([
    ['a document with another schema', (c: HttpHubClient) => c.listRevisions('bot'), reads.traces],
    ['a trace that is not ATIF v1', (c: HttpHubClient) => c.getTrace('bot', 't'), { schema_version: 'v2', steps: [] }],
  ] as const)('throws bad_response for %s', async (_label, call, body) => {
    await expect(call(new HttpHubClient('/api/v1', vi.fn(() => json(body))))).rejects.toMatchObject({ code: 'bad_response' });
  });
});

describe('routes 8b and 8c (#672)', () => {
  const outline = { schema: 'trace-outline/v1', schema_version: 'ATIF-v2.0', session_id: 's', steps: [] };
  const steps = { schema: 'trace-steps/v1', total_steps: 0, steps: [] };

  it('GETs the outline and a range of steps with route 8’s query and the bundle’s trajectory', async () => {
    const o = vi.fn(() => json(outline));
    expect(await new HttpHubClient('/api/v1', o).getTraceOutline('bot', 'a b', { env: 'prod', atif: '2', trajectory: 'kid' })).toEqual(outline);
    expect((o.mock.calls[0] as unknown[])[0]).toBe('/api/v1/agents/bot/traces/a%20b/outline?env=prod&atif=2&trajectory=kid');
    const r = vi.fn(() => json(steps));
    expect(await new HttpHubClient('/api/v1', r).getTraceSteps('bot', 't', 101, 200, { env: 'prod' })).toEqual(steps);
    expect((r.mock.calls[0] as unknown[])[0]).toBe('/api/v1/agents/bot/traces/t/steps/101-200?env=prod');
  });

  it('throws bad_response for another document, and the sample hub has no such routes', async () => {
    await expect(new HttpHubClient('/api/v1', vi.fn(() => json({ steps: [] }))).getTraceOutline('bot', 't')).rejects.toMatchObject({ code: 'bad_response' });
    await expect(new HttpHubClient('/api/v1', vi.fn(() => json({ steps: [] }))).getTraceSteps('bot', 't', 1, 2)).rejects.toMatchObject({ code: 'bad_response' });
    await expect(createFixtureHubClient().getTraceOutline('bot', 't')).rejects.toMatchObject({ status: 404 });
  });
});

describe('ATIF 2.0 on route 8 (#742)', () => {
  const trace = schema('deployments-trace');

  it.each([
    ['a Trajectory from the CLI', trajectory2],
    ['a TrajectoryBundle from the CLI', bundle2],
    ['the RFC trajectory example', rfcSession],
    ['the RFC bundle example', rfcBundle],
  ])('%s is valid against the deployments-trace schema', (_label, doc) => {
    expect(validate(doc, trace)).toEqual([]);
  });

  it('asks for ATIF 2.0 with `atif=2`, and takes a Trajectory or a bundle back', async () => {
    for (const doc of [trajectory2, bundle2]) {
      const fetchImpl = vi.fn(() => json(doc));
      const got = await new HttpHubClient('/api/v1', fetchImpl).getTrace('bot', 'sess', { env: 'local', atif: '2' });
      expect(got.schema_version).toBe('ATIF-v2.0');
      expect((fetchImpl.mock.calls[0] as unknown[])[0]).toBe('/api/v1/agents/bot/traces/sess?env=local&atif=2');
    }
  });

  it.each([
    ['a 1.x document upgraded from GCS', { ...trajectory2, extensions: { ...trajectory2.extensions, 'com.google.agents-cli': { source: 'gcs', source_version: 'ATIF-v1.8' } } }],
    ['a newer 2.x minor with the hub\'s note', { ...trajectory2, schema_version: 'ATIF-v2.1', extensions: { 'com.google.agents-cli': { reader_notes: ['best effort'] } } }],
  ])('takes %s from GCS or a hook, and the contract allows it', async (_label, doc) => {
    expect(validate(doc, trace)).toEqual([]);
    const got = await new HttpHubClient('/api/v1', vi.fn(() => json(doc))).getTrace('bot', 'sess', { atif: '2' });
    expect(got.schema_version).toBe(doc.schema_version);
  });

  it.each([
    ['a 2.0 document with neither steps nor trajectories', { schema_version: 'ATIF-v2.0', schema_kind: 'bundle', session_id: 's' }],
    ['another major', { schema_version: 'ATIF-v3.0', session_id: 's', steps: [] }],
  ])('throws bad_response for %s', async (_label, body) => {
    await expect(new HttpHubClient('/api/v1', vi.fn(() => json(body))).getTrace('bot', 't')).rejects.toMatchObject({ code: 'bad_response' });
  });
});

describe('trace series (#155)', () => {
  const seriesSchema = withUnionTypes(readJson('schemas/trace-series-v1.schema.json') as Schema);
  const sample = {
    schema: 'trace-series/v1',
    agent: 'bot',
    env: 'prod',
    source: 'cloud_trace',
    since: '2026-11-02T12:30:00Z',
    until: '2026-11-02T14:00:00Z',
    bucket_seconds: 3600,
    tokens: true,
    complete: false,
    location: { kind: 'cloud_trace', uri: 'https://console.cloud.google.com/traces/list?project=p' },
    buckets: [
      { start: '2026-11-02T12:00:00Z', turns: 2, errors: 1, p50_ms: 800, p95_ms: 2100, input_tokens: 150, output_tokens: 20 },
      { start: '2026-11-02T13:00:00Z', turns: 0, errors: 0, p50_ms: null, p95_ms: null, input_tokens: 0, output_tokens: 0 },
    ],
    notes: ['Stopped after 1000 Cloud Trace traces, newest first; earlier buckets undercount.'],
  };

  it('the fixture and a sample are valid trace-series/v1', async () => {
    const fixture = await createFixtureHubClient().getTraceSeries('bot', { env: 'prod' });

    expect(validate(fixture, seriesSchema)).toEqual([]);
    expect([fixture.env, fixture.buckets]).toEqual(['prod', []]);
    expect(validate(sample, seriesSchema)).toEqual([]);
  });

  it.each([
    ['another schema', { ...sample, schema: 'trace-list/v1' }],
    ['no bucket list', { ...sample, buckets: undefined }],
  ])('getTraceSeries throws bad_response for %s', async (_label, body) => {
    await expect(new HttpHubClient('/api/v1', vi.fn(() => json(body))).getTraceSeries('bot')).rejects.toMatchObject({ code: 'bad_response' });
  });
});

describe('deployment metrics (#142)', () => {
  const metricsSchema = withUnionTypes(readJson('schemas/deployment-metrics-v1.schema.json') as Schema);
  const sample = {
    schema: 'deployment-metrics/v1',
    agent: 'bot',
    env: 'prod',
    project: 'acme-prod',
    region: 'us-central1',
    target: 'cloud_run',
    resource: 'projects/acme-prod/locations/us-central1/services/bot',
    range: '1d',
    start: '2026-11-16T16:00:00Z',
    end: '2026-11-17T16:00:00Z',
    bucket_seconds: 900,
    console_url: 'https://console.cloud.google.com/run/detail/us-central1/bot/metrics?project=acme-prod',
    summaries: [
      { id: 'requests', label: 'Requests', value: 120, unit: 'requests' },
      { id: 'errors', label: 'Server errors', value: 3, unit: 'requests', rate: 0.025, previous_rate: 0.01, detail: '2.5% of requests, last 24 hours' },
      { id: 'latency', label: 'p95 latency', value: 840, unit: 'ms', detail: 'median of buckets, last 24 hours' },
      { id: 'instances', label: 'Peak instances', value: 2, unit: 'instances' },
    ],
    charts: [
      {
        id: 'requests',
        title: 'Requests',
        unit: 'requests',
        kind: 'bars',
        series: [
          { name: '2xx', color: 'success', points: [{ time: '2026-11-17T16:00:00Z', value: 117 }] },
          { name: '4xx', color: 'warning', points: [{ time: '2026-11-17T16:00:00Z', value: 0 }] },
          { name: '5xx', color: 'error', points: [{ time: '2026-11-17T16:00:00Z', value: 3 }] },
        ],
      },
      {
        id: 'cpu',
        title: 'CPU',
        unit: '%',
        kind: 'lines',
        series: [{ name: 'Used', color: 'primary', points: [{ time: '2026-11-17T16:00:00Z', value: null }] }],
        error: 'cpu metric timeout',
      },
    ],
    notes: ['Could not read CPU metrics: cpu metric timeout'],
  };

  it('the fixture and a Cloud Monitoring sample are valid deployment-metrics/v1', async () => {
    const fixture = await createFixtureHubClient().getAgentMetrics('bot', { env: 'prod', range: '1h' });

    expect(validate(fixture, metricsSchema)).toEqual([]);
    expect([fixture.env, fixture.range, fixture.bucket_seconds]).toEqual(['prod', '1h', 60]);
    expect(fixture.charts.map((c) => c.id)).toEqual(['requests', 'token-volume']);
    expect(validate(sample, metricsSchema)).toEqual([]);
  });

  it.each([
    ['another schema', { ...sample, schema: 'trace-series/v1' }],
    ['missing charts array', { ...sample, charts: undefined }],
    ['missing summaries array', { ...sample, summaries: undefined }],
  ])('getAgentMetrics throws bad_response for %s', async (_label, body) => {
    await expect(new HttpHubClient('/api/v1', vi.fn(() => json(body))).getAgentMetrics('bot')).rejects.toMatchObject({ code: 'bad_response' });
  });
});

describe('rows 12 and 15', () => {
  const extensionsSchema = withUnionTypes(readJson('schemas/extension-list-v1.schema.json') as Schema);

  it('the fixtures are valid against their schemas', async () => {
    const fixture = createFixtureHubClient();

    expect(validate(await fixture.listExtensions(), extensionsSchema)).toEqual([]);
  });

  it.each([
    ['listExtensions', (c: HttpHubClient) => c.listExtensions(), '/api/v1/extensions', fixtureExtensions()],
  ] as const)('%s GETs its route and checks the schema', async (_label, call, url, body) => {
    const fetchImpl = vi.fn(() => json(body));

    await expect(call(new HttpHubClient('/api/v1', fetchImpl))).resolves.toEqual(body);
    expect((fetchImpl.mock.calls[0] as unknown[])[0]).toBe(url);
    await expect(call(new HttpHubClient('/api/v1', vi.fn(() => json({ schema: 'other' }))))).rejects.toMatchObject({ code: 'bad_response' });
  });
});

describe('rows 13 and 14', () => {
  const tabsSchema = withUnionTypes(readJson('schemas/agent-tabs-v1.schema.json') as Schema);
  const startSchema = withUnionTypes(readJson('schemas/tab-start-v1.schema.json') as Schema);
  const doc = {
    schema: 'agent-tabs/v1',
    agent: 'bot',
    serving: 'studio',
    replaced: ['playground'],
    tabs: [
      { extension: 'studio', scope: 'project', id: 'studio', title: 'Studio', group: 'build', url: 'http://localhost:2024', embed: true, startable: true, replaces: 'playground' },
    ],
    notes: [],
  };

  it('the fixture and the sample are valid agent-tabs/v1', async () => {
    expect(validate(await createFixtureHubClient().listAgentTabs('bot'), tabsSchema)).toEqual([]);
    expect(validate(doc, tabsSchema)).toEqual([]);
  });

  it('listAgentTabs GETs the route with the row target', async () => {
    const fetchImpl = vi.fn(() => json(doc));

    await expect(new HttpHubClient('/api/v1', fetchImpl).listAgentTabs('bot', { target: 'substrate' })).resolves.toEqual(doc);
    expect((fetchImpl.mock.calls[0] as unknown[])[0]).toBe('/api/v1/agents/bot/tabs?target=substrate');
  });

  it('startAgentTab POSTs the start route and checks the reply', async () => {
    const started = { tab: 'studio/studio', url: 'http://localhost:2024', started: true };
    const fetchImpl = vi.fn(() => json(started));

    await expect(new HttpHubClient('/api/v1', fetchImpl).startAgentTab('bot', 'studio', 'studio')).resolves.toEqual(started);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect([url, init.method]).toEqual(['/api/v1/agents/bot/tabs/studio/studio/start', 'POST']);
    expect(validate(started, startSchema)).toEqual([]);
    await expect(new HttpHubClient('/api/v1', vi.fn(() => json({}))).startAgentTab('bot', 'a', 'b')).rejects.toMatchObject({ code: 'bad_response' });
    await expect(createFixtureHubClient().startAgentTab('bot', 'a', 'b')).rejects.toMatchObject({ code: 'command_failed' });
  });
});

describe('agent actions (rows 17 and 18)', () => {
  const actionsSchema = withUnionTypes(readJson('schemas/agent-actions-v1.schema.json') as Schema);
  const resultSchema = withUnionTypes(readJson('schemas/agent-action-result-v1.schema.json') as Schema);
  const fleet = 'p/z/c/ns';
  const actions = {
    schema: 'agent-actions/v1',
    agent: 'bot',
    actions: [
      { extension: 'substrate', id: 'open', title: 'Open', destructive: false, result: 'url', params: [] },
      { extension: 'substrate', id: 'approve', title: 'Approve', destructive: false, result: 'state', params: [{ name: 'approval', required: true, choices: ['a1', 'a2'] }] },
      {
        extension: 'substrate',
        id: 'connect-acp',
        title: 'Connect over ACP',
        destructive: false,
        result: 'info',
        params: [],
        info: { title: 'Connect over ACP', body: 'Drive bot from an editor.', blocks: [{ label: 'Command', text: 'agents-cli substrate open bot --acp', note: 'Run it in a clone.' }], notes: ['One line.'] },
      },
    ],
    notes: [],
  };
  const result = { schema: 'agent-action-result/v1', agent: 'bot', extension: 'substrate', action: 'open', outcome: 'ok', message: 'Opening bot', url: 'https://x.test/s', one_time: true };

  it('the fixture and a sample list are valid agent-actions/v1', async () => {
    expect(validate(await createFixtureHubClient().listAgentActions('bot'), actionsSchema)).toEqual([]);
    expect(validate(actions, actionsSchema)).toEqual([]);
    expect(validate(result, resultSchema)).toEqual([]);
  });

  it('listAgentActions GETs route 17 with the fleet key and checks the schema', async () => {
    const fetchImpl = vi.fn(() => json(actions));

    await expect(new HttpHubClient('/api/v1', fetchImpl).listAgentActions('bot', { fleet })).resolves.toEqual(actions);
    expect((fetchImpl.mock.calls[0] as unknown[])[0]).toBe('/api/v1/agents/bot/actions?fleet=p%2Fz%2Fc%2Fns');
    await expect(new HttpHubClient('/api/v1', vi.fn(() => json({}))).listAgentActions('bot')).rejects.toMatchObject({ code: 'bad_response' });
  });

  it('runAgentAction POSTs route 18 with params and confirmed in the body, and sends no body without either', async () => {
    const fetchImpl = vi.fn(() => json(result));
    const client = new HttpHubClient('/api/v1', fetchImpl);

    await expect(client.runAgentAction('bot', 'approve', { approval: 'a1' }, { fleet })).resolves.toEqual(result);
    await client.runAgentAction('bot', 'open', undefined, { fleet });
    await client.runAgentAction('bot', 'end', undefined, { fleet }, undefined, { confirmed: true });
    await client.runAgentAction('bot', 'open', undefined, { fleet }, undefined, { confirmed: false });
    const [first, second, confirmed, unconfirmed] = fetchImpl.mock.calls as unknown as [string, RequestInit][];
    expect([first[0], first[1].method, first[1].body]).toEqual(['/api/v1/agents/bot/actions/approve?fleet=p%2Fz%2Fc%2Fns', 'POST', '{"params":{"approval":"a1"}}']);
    expect(second[1].body).toBeUndefined();
    expect(confirmed[1].body).toBe('{"confirmed":true}');
    expect(unconfirmed[1].body).toBeUndefined();
    await expect(new HttpHubClient('/api/v1', vi.fn(() => json({}))).runAgentAction('bot', 'open')).rejects.toMatchObject({ code: 'bad_response' });
    await expect(createFixtureHubClient().runAgentAction('bot', 'open')).rejects.toMatchObject({ status: 400, code: 'unknown_action' });
  });

  it('a refused action is a HubError with the status, the code and the extension result', async () => {
    const refused = { error: { code: 'conflict', message: 'bot is not asleep' }, result: { ...result, outcome: 'conflict', message: 'bot is not asleep' } };
    const fetchImpl = vi.fn(() => Promise.resolve(new Response(JSON.stringify(refused), { status: 409, headers: { 'Content-Type': 'application/json' } })));

    await expect(new HttpHubClient('/api/v1', fetchImpl).runAgentAction('bot', 'resume')).rejects.toMatchObject({
      status: 409,
      code: 'conflict',
      message: 'bot is not asleep',
      details: { result: { outcome: 'conflict' } },
    });
  });
});

describe('runtime app-info (#107)', () => {
  const info = {
    name: 'bot',
    rootAgentName: 'bot',
    description: 'Answers questions.',
    language: 'python',
    agents: { bot: { name: 'bot', description: '', instruction: 'Be brief.', tools: [], sub_agents: [] } },
  };

  it.each([
    ['the local runtime', 'bot' as const, '/api/v1/agents/bot/runtime/apps/bot/app-info'],
    ['a deployed runtime', { agent: 'bot', env: 'prod' }, '/api/v1/agents/bot/envs/prod/runtime/apps/bot/app-info'],
  ])('getAppInfo GETs app-info on %s', async (_label, target, url) => {
    const fetchImpl = vi.fn(() => json(info));

    await expect(new HttpHubClient('/api/v1', fetchImpl).getAppInfo(target, 'bot')).resolves.toEqual(info);
    expect((fetchImpl.mock.calls[0] as unknown[])[0]).toBe(url);
  });

  it.each([
    ['a list', []],
    ['no rootAgentName', { name: 'bot', agents: {} }],
    ['agents that are not a map', { name: 'bot', rootAgentName: 'bot', agents: [] }],
  ])('throws bad_response for %s', async (_label, body) => {
    await expect(new HttpHubClient('/api/v1', vi.fn(() => json(body))).getAppInfo('bot', 'bot')).rejects.toMatchObject({ code: 'bad_response' });
  });

  it('the fixture runtime lists the route and answers a single LlmAgent', async () => {
    const fixture = createFixtureHubClient();
    const openapi = await fixture.runtime('bot').request<{ paths: Record<string, unknown> }>('/openapi.json');

    expect(openapi.paths).toHaveProperty(['/apps/{app_name}/app-info']);
    await expect(fixture.getAppInfo({ agent: 'bot', env: 'prod' }, 'bot')).resolves.toEqual(fixtureAppInfo('bot'));
    expect(fixtureAppInfo('bot').agents?.bot.sub_agents).toEqual([]);
  });
});

describe('A2A card (#154)', () => {
  const card = {
    name: 'bot',
    description: 'Answers questions.',
    url: 'http://localhost:8000/a2a/bot',
    defaultInputModes: ['text/plain'],
    defaultOutputModes: ['text/plain'],
    skills: [{ id: 'answer', name: 'Answer', description: 'Answers a question.', tags: ['qa'] }],
  };
  const notFound = () =>
    Promise.resolve(new Response(JSON.stringify({ detail: 'Not Found' }), { status: 404, headers: { 'Content-Type': 'application/json' } }));

  it.each([
    ['the local runtime', 'bot' as const, '/api/v1/agents/bot/runtime/a2a/bot/.well-known/agent-card.json'],
    ['a deployed runtime', { agent: 'bot', env: 'prod' }, '/api/v1/agents/bot/envs/prod/runtime/a2a/bot/.well-known/agent-card.json'],
  ])('getAgentCard GETs the A2A card on %s', async (_label, target, url) => {
    const fetchImpl = vi.fn(() => json(card));

    await expect(new HttpHubClient('/api/v1', fetchImpl).getAgentCard(target, 'bot')).resolves.toEqual(card);
    expect((fetchImpl.mock.calls[0] as unknown[])[0]).toBe(url);
  });

  it('getAgentCard is null when the runtime serves no card, and throws on other failures', async () => {
    await expect(new HttpHubClient('/api/v1', vi.fn(notFound)).getAgentCard('bot', 'bot')).resolves.toBeNull();
    await expect(new HttpHubClient('/api/v1', vi.fn(() => json({ skills: [] }))).getAgentCard('bot', 'bot')).rejects.toMatchObject({
      code: 'bad_response',
    });
    const down = vi.fn(() =>
      Promise.resolve(
        new Response(JSON.stringify({ error: { code: 'runtime_not_running', message: 'No runtime.' } }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    );
    await expect(new HttpHubClient('/api/v1', down).getAgentCard('bot', 'bot')).rejects.toMatchObject({ code: 'runtime_not_running' });
  });

  it('the fixture runtime serves no card unless a sample adds one', async () => {
    await expect(createFixtureHubClient().getAgentCard('bot', 'bot')).resolves.toBeNull();
    const sampled = createFixtureHubClient({ bot: { responses: { 'GET /a2a/bot/.well-known/agent-card.json': card } } });
    await expect(sampled.getAgentCard('bot', 'bot')).resolves.toEqual(card);
  });
});

describe('agent panels (rows 19 and 20)', () => {
  const panelsSchema = withUnionTypes(readJson('schemas/agent-panels-v1.schema.json') as Schema);
  const hookSchema = withUnionTypes(readJson('schemas/panels-hook.schema.json') as Schema);
  const query = { target: 'substrate', fleet: 'p/z/c/ns' };
  const listed = {
    schema: 'agent-panels/v1',
    agent: 'bot',
    extension: 'substrate',
    panels: [{ extension: 'substrate', id: 'budget', title: 'Budget', placement: { mode: 'agent', group: 'operate' }, overview: true }],
    panel: null,
    notes: [],
  };
  const body = { id: 'budget', title: 'Budget', blocks: [{ type: 'meter', label: 'Spend', value: 1, max: 5, unit: 'USD' }] };
  const read = { ...listed, panels: [], panel: { extension: 'substrate', ...body } };

  it('the fixture and samples are valid agent-panels/v1, and a hook body is valid panels-hook', async () => {
    expect(validate(await createFixtureHubClient().listAgentPanels('bot'), panelsSchema)).toEqual([]);
    expect(validate(await createFixtureHubClient().getAgentPanel('bot', 'budget'), panelsSchema)).toEqual([]);
    expect(validate(listed, panelsSchema)).toEqual([]);
    expect(validate(read, panelsSchema)).toEqual([]);
    expect(validate(body, hookSchema)).toEqual([]);
  });

  it('listAgentPanels and getAgentPanel GET their routes with the row keys and check the schema', async () => {
    const fetchImpl = vi.fn((url: RequestInfo | URL) => json(String(url).includes('/panels/') ? read : listed));
    const client = new HttpHubClient('/api/v1', fetchImpl);

    await expect(client.listAgentPanels('bot', query)).resolves.toEqual(listed);
    await expect(client.getAgentPanel('bot', 'budget', query)).resolves.toEqual(read);
    await client.getAgentPanel('bot', 'budget', { ...query, refresh: true });
    expect(fetchImpl.mock.calls.map((c) => c[0])).toEqual([
      '/api/v1/agents/bot/panels?target=substrate&fleet=p%2Fz%2Fc%2Fns',
      '/api/v1/agents/bot/panels/budget?target=substrate&fleet=p%2Fz%2Fc%2Fns',
      '/api/v1/agents/bot/panels/budget?target=substrate&fleet=p%2Fz%2Fc%2Fns&refresh=true',
    ]);
    await expect(new HttpHubClient('/api/v1', vi.fn(() => json({ schema: 'agent-panels/v1' }))).listAgentPanels('bot')).rejects.toMatchObject({ code: 'bad_response' });
    await expect(
      new HttpHubClient('/api/v1', vi.fn(() => json({ ...read, panel: { id: 'budget' } }))).getAgentPanel('bot', 'budget'),
    ).rejects.toMatchObject({ code: 'bad_response' });
  });
});

describe('extension status, bindings and settings (Wave 0 #780)', () => {
  const statusSchema = withUnionTypes(readJson('schemas/extension-status-v1.schema.json') as Schema);
  const bindingsSchema = withUnionTypes(readJson('schemas/extension-bindings-v1.schema.json') as Schema);
  const settingsSchema = withUnionTypes(readJson('schemas/extension-settings-v1.schema.json') as Schema);
  const writeSchema: Schema = {
    $defs: settingsSchema.$defs,
    $ref: '#/$defs/settingWrite',
  };

  const statusSample = {
    schema: 'extension-status/v1',
    extension: 'agent-channels',
    items: [
      {
        id: 'gw-prod',
        label: 'Prod Gateway',
        fleet: 'p/z/c/ns',
        level: 'warn',
        headline: '2 channels connected, 1 approval waiting',
        badge: '1',
        panel: 'channels',
      },
    ],
    notes: [],
  };
  const bindingsSample = {
    schema: 'extension-bindings/v1',
    extension: 'agent-channels',
    applies_to: 'binds',
    bindings: [
      {
        agent: 'support-bot',
        target: 'cloud_run',
        fleet: 'p/z/c/ns',
        summary: 'Slack #support, Google Chat',
        status: 'ok',
      },
    ],
    notes: [],
  };
  const settingsSample = {
    schema: 'extension-settings/v1',
    extension: 'agent-channels',
    settings: [
      {
        id: 'default_channel',
        label: 'Default channel',
        description: 'Preferred platform when publishing an agent.',
        type: 'enum',
        options: [
          { value: 'slack', label: 'Slack' },
          { value: 'google_chat', label: 'Google Chat' },
        ],
        default: 'slack',
        scope: 'user',
        quick: true,
        value: 'google_chat',
        effective_from: 'project',
      },
    ],
    notes: [],
  };
  const writeSample = {
    key: 'default_channel',
    value: 'slack',
    scope: 'agent' as const,
    agent: 'support-bot',
  };

  it('fixtures and rich samples validate against the Wave 0 schemas', async () => {
    const fixture = createFixtureHubClient();

    expect(validate(await fixture.getExtensionStatus('agent-channels'), statusSchema)).toEqual([]);
    expect(validate(await fixture.listExtensionBindings('agent-channels'), bindingsSchema)).toEqual([]);
    expect(validate(await fixture.getExtensionSettings('agent-channels'), settingsSchema)).toEqual([]);
    expect(validate(await fixture.putExtensionSetting('agent-channels', writeSample), settingsSchema)).toEqual([]);

    expect(validate(statusSample, statusSchema)).toEqual([]);
    expect(validate(bindingsSample, bindingsSchema)).toEqual([]);
    expect(validate(settingsSample, settingsSchema)).toEqual([]);
    expect(validate(writeSample, writeSchema)).toEqual([]);
  });

  it('HttpHubClient calls the extension routes and validates responses', async () => {
    const fetchImpl = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/status')) return json(statusSample);
      if (url.includes('/bindings')) return json(bindingsSample);
      if (url.includes('/settings')) return json(settingsSample);
      throw new Error(`unexpected ${init?.method ?? 'GET'} ${url}`);
    });
    const client = new HttpHubClient('/api/v1', fetchImpl);

    await expect(client.getExtensionStatus('agent-channels', { fleet: 'p/z/c/ns', refresh: true })).resolves.toEqual(statusSample);
    await expect(client.listExtensionBindings('agent-channels', { agent: 'support-bot' })).resolves.toEqual(bindingsSample);
    await expect(client.getExtensionSettings('agent-channels', { agent: 'support-bot' })).resolves.toEqual(settingsSample);
    await expect(client.putExtensionSetting('agent-channels', writeSample)).resolves.toEqual(settingsSample);

    expect(fetchImpl.mock.calls.map(([url, init]) => [init?.method ?? 'GET', url])).toEqual([
      ['GET', '/api/v1/extensions/agent-channels/status?fleet=p%2Fz%2Fc%2Fns&refresh=true'],
      ['GET', '/api/v1/extensions/agent-channels/bindings?agent=support-bot'],
      ['GET', '/api/v1/extensions/agent-channels/settings?agent=support-bot'],
      ['PUT', '/api/v1/extensions/agent-channels/settings'],
    ]);
    expect(JSON.parse(String(fetchImpl.mock.calls[3][1]?.body))).toEqual(writeSample);

    await expect(
      new HttpHubClient('/api/v1', vi.fn(() => json({ schema: 'extension-status/v1' }))).getExtensionStatus('agent-channels'),
    ).rejects.toMatchObject({ code: 'bad_response' });
    await expect(
      new HttpHubClient('/api/v1', vi.fn(() => json({ schema: 'extension-bindings/v1' }))).listExtensionBindings('agent-channels'),
    ).rejects.toMatchObject({ code: 'bad_response' });
    await expect(
      new HttpHubClient('/api/v1', vi.fn(() => json({ schema: 'extension-settings/v1' }))).getExtensionSettings('agent-channels'),
    ).rejects.toMatchObject({ code: 'bad_response' });
    await expect(
      new HttpHubClient('/api/v1', vi.fn(() => json({ schema: 'extension-settings/v1' }))).putExtensionSetting('agent-channels', writeSample),
    ).rejects.toMatchObject({ code: 'bad_response' });
  });

  it('bounds concurrent listTraces calls through a small read gate', async () => {
    let active = 0;
    let peak = 0;
    let completed = 0;
    const resolvers: (() => void)[] = [];
    const fetchImpl = vi.fn(async () => {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise<void>((resolve) => {
        resolvers.push(() => {
          active -= 1;
          completed += 1;
          resolve();
        });
      });
      return json({
        schema: 'trace-list/v1',
        agent: 'a',
        env: 'dev',
        source: 'cloud_trace',
        content_captured: false,
        bigquery_provisioned: false,
        traces: [],
      });
    });
    const client = new HttpHubClient('/api/v1', fetchImpl);
    const pending = Array.from({ length: 8 }, (_, i) => client.listTraces(`agent-${i}`, { env: 'dev', limit: 20 }));
    await new Promise((r) => setTimeout(r, 0));
    expect(peak).toBe(3);
    while (completed < 8) {
      while (resolvers.length > 0) resolvers.shift()!();
      await new Promise((r) => setTimeout(r, 0));
    }
    await Promise.all(pending);
    expect(fetchImpl).toHaveBeenCalledTimes(8);
    expect(peak).toBe(3);
  });

  it('propagates JSON retry_after_ms on 429 from listTraces when no Retry-After header is set', async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(
        JSON.stringify({
          error: { code: 'rate_limited', message: 'Cloud Trace read quota is used up.', retry_after_ms: 15000 },
        }),
        { status: 429, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    const client = new HttpHubClient('/api/v1', fetchImpl);
    await expect(client.listTraces('demo-adk-tools', { env: 'dev', limit: 20 })).rejects.toMatchObject({
      status: 429,
      code: 'rate_limited',
      details: { retry_after_ms: 15000 },
    });
  });

  it('runs priority listTraces ahead of queued background reads without sending priority on the wire', async () => {
    const order: string[] = [];
    const urls: string[] = [];
    const release: (() => void)[] = [];
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      urls.push(url);
      const match = url.match(/\/agents\/([^/]+)\/traces/);
      const agent = match?.[1] ?? '';
      order.push(agent);
      await new Promise<void>((resolve) => release.push(resolve));
      return new Response(
        JSON.stringify({
          schema: 'trace-list/v1',
          agent,
          env: 'dev',
          source: 'cloud_trace',
          content_captured: false,
          bigquery_provisioned: false,
          traces: [],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });
    const client = new HttpHubClient('/api/v1', fetchImpl);
    // Fill all 3 ReadGate slots, then queue 2 background reads followed by 1 priority visible read.
    const calls = [
      client.listTraces('a1', { env: 'dev', limit: 20, priority: false }),
      client.listTraces('a2', { env: 'dev', limit: 20, priority: false }),
      client.listTraces('a3', { env: 'dev', limit: 20, priority: false }),
      client.listTraces('bg1', { env: 'dev', limit: 20, priority: false }),
      client.listTraces('bg2', { env: 'dev', limit: 20, priority: false }),
      client.listTraces('vis1', { env: 'dev', limit: 20, priority: true }),
    ];
    while (release.length < 3) await new Promise((r) => setTimeout(r, 0));
    // Release one slot: vis1 (priority) must jump ahead of bg1 and bg2.
    release.shift()!();
    while (order.length < 4) await new Promise((r) => setTimeout(r, 0));
    expect(order[3]).toBe('vis1');
    while (release.length > 0 || order.length < 6) {
      if (release.length) release.shift()!();
      else await new Promise((r) => setTimeout(r, 0));
    }
    await Promise.all(calls);
    expect(urls.every((u) => !u.includes('priority='))).toBe(true);
  });

  it('defaults unflagged listTraces calls to priority true so interactive views jump ahead of background reads', async () => {
    const order: string[] = [];
    const urls: string[] = [];
    const release: (() => void)[] = [];
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      urls.push(url);
      const agent = url.match(/\/agents\/([^/]+)\/traces/)?.[1] ?? '';
      order.push(agent);
      await new Promise<void>((resolve) => release.push(resolve));
      return new Response(
        JSON.stringify({
          schema: 'trace-list/v1',
          agent,
          env: 'dev',
          source: 'cloud_trace',
          content_captured: false,
          bigquery_provisioned: false,
          traces: [],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });
    const client = new HttpHubClient('/api/v1', fetchImpl);
    const calls = [
      client.listTraces('a1', { env: 'dev', limit: 20, priority: false }),
      client.listTraces('a2', { env: 'dev', limit: 20, priority: false }),
      client.listTraces('a3', { env: 'dev', limit: 20, priority: false }),
      client.listTraces('bg1', { env: 'dev', limit: 20, priority: false }),
      client.listTraces('interactive', { env: 'dev', limit: 20 }),
    ];
    while (release.length < 3) await new Promise((r) => setTimeout(r, 0));
    release.shift()!();
    while (order.length < 4) await new Promise((r) => setTimeout(r, 0));
    expect(order[3]).toBe('interactive');
    while (release.length > 0 || order.length < 5) {
      if (release.length) release.shift()!();
      else await new Promise((r) => setTimeout(r, 0));
    }
    await Promise.all(calls);
    expect(urls.every((u) => !u.includes('priority='))).toBe(true);
  });

  it('preserves body retry_after_ms on 429 in streamed listAgents when no Retry-After header is present', async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(
        JSON.stringify({ error: { code: 'rate_limited', message: 'slow down', retry_after_ms: 12000 } }),
        { status: 429, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    const client = new HttpHubClient('/api/v1', fetchImpl);
    await expect(client.listAgents({ onRows: vi.fn() })).rejects.toMatchObject({
      status: 429,
      code: 'rate_limited',
      details: { retry_after_ms: 12000 },
    });
  });
});
