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
import { readJson, validate, type Schema } from '../testing/jsonSchema.ts';
import {
  createFixtureHubClient,
  HttpHubClient,
  type AgentRow,
  type AgentsList,
  type FleetMetricsDoc,
  type SignalDetailDoc,
  type SignalsDoc,
  type SourceCatalogDoc,
  type SourceQueryDoc,
  type SourceStatusDoc,
} from '../index.ts';

function withUnionTypes(schema: Schema): Schema {
  return JSON.parse(JSON.stringify(schema), (_key, value) => {
    if (value && Array.isArray(value.type)) {
      const { type, ...rest } = value;
      return { ...rest, anyOf: (type as string[]).map((t) => ({ type: t })) };
    }
    return value;
  });
}

const FLEET_METRICS_SCHEMA = withUnionTypes(readJson('schemas/fleet-metrics-v1.schema.json') as Schema);
const SIGNALS_SCHEMA = withUnionTypes(readJson('schemas/signals-v1.schema.json') as Schema);
const SOURCE_STATUS_SCHEMA = withUnionTypes(readJson('schemas/source-status-v1.schema.json') as Schema);
const SOURCE_CATALOG_SCHEMA = withUnionTypes(readJson('schemas/source-catalog-v1.schema.json') as Schema);
const SOURCE_QUERY_SCHEMA = withUnionTypes(readJson('schemas/source-query-v1.schema.json') as Schema);
const AGENTS_LIST_SCHEMA = withUnionTypes(readJson('schemas/agents-list-v1.schema.json') as Schema);

const json = (status: number, body: unknown) =>
  Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));

describe('OfflineHubClient fleet metrics and lifecycle routes', () => {
  const client = createFixtureHubClient();

  it('returns schema-valid fleet-metrics/v1 from getFleetMetrics', async () => {
    const doc = await client.getFleetMetrics({ range: '30d' });
    expect(validate(doc, FLEET_METRICS_SCHEMA)).toEqual([]);
    expect(doc).toMatchObject({ schema: 'fleet-metrics/v1', range: '30d', metrics: [], agents: [], notes: [] });
  });

  it('returns schema-valid signals/v1 from listSignals and setSignalState', async () => {
    const fresh = createFixtureHubClient();
    const attention = await fresh.listSignals({ view: 'attention' });
    expect(validate(attention, SIGNALS_SCHEMA)).toEqual([]);
    expect(attention.signals).toEqual([]);

    const alerts = await fresh.listSignals({ view: 'alerts' });
    expect(validate(alerts, SIGNALS_SCHEMA)).toEqual([]);
    const invAlert = alerts.signals.find((s) => s.agent === 'inventory_agent' && s.kind === 'cloud-monitoring.alert');
    expect(invAlert).toMatchObject({ state: 'open', evidence: { metric: 'error_rate', threshold: 0.05 } });
    expect(alerts.signals.find((s) => s.agent === 'docs_qa_bot')?.evidence?.threshold).toBe(0.05);

    const updated = await fresh.setSignalState(invAlert!.id, { state: 'acknowledged' });
    expect(validate(updated, SIGNALS_SCHEMA)).toEqual([]);
    expect(updated.signals.find((s) => s.id === invAlert!.id)?.state).toBe('acknowledged');
  });

  it('returns schema-valid source-status/v1 from listSources', async () => {
    const doc = await client.listSources({ project: 'acme-prod' });
    expect(validate(doc, SOURCE_STATUS_SCHEMA)).toEqual([]);
    expect(doc).toMatchObject({ schema: 'source-status/v1', project: 'acme-prod', sources: [], notes: [] });
  });

  it('returns schema-valid source-catalog/v1 and source-query/v1 defaults from OfflineHubClient', async () => {
    const catalog = await client.getSourceCatalog('ext.datadog', { project: 'acme-prod' });
    expect(validate(catalog, SOURCE_CATALOG_SCHEMA)).toEqual([]);
    expect(catalog).toMatchObject({ schema: 'source-catalog/v1', source: 'ext.datadog', measures: [], notes: [] });

    const queried = await client.querySource('ext.datadog', { measure: ['req_rate'], group_by: 'service', range: '1d' });
    expect(validate(queried, SOURCE_QUERY_SCHEMA)).toEqual([]);
    expect(queried).toMatchObject({
      schema: 'source-query/v1',
      source: 'ext.datadog',
      range: '1d',
      group_by: 'service',
      measures: [],
      notes: [],
    });
  });
});

describe('HttpHubClient fleet metrics and lifecycle routes', () => {
  const FLEET_METRICS: FleetMetricsDoc = {
    schema: 'fleet-metrics/v1',
    range: '7d',
    start: '2026-11-16T00:00:00Z',
    end: '2026-11-23T00:00:00Z',
    metrics: [
      {
        id: 'requests',
        label: 'Requests',
        unit: 'count',
        kind: 'count',
        value: 4200,
        previous_value: 3800,
        delta: 400,
        basis: { kind: 'measured', source: 'cloud_monitoring', label: 'Requests · Cloud Monitoring' },
        coverage: { measured: 31, in_scope: 40 },
      },
    ],
    agents: [
      {
        agent: 'billing_assistant',
        env: 'prod',
        target: 'cloud_run',
        values: {
          requests: {
            value: 4200,
            previous_value: 3800,
            basis: { kind: 'measured', source: 'cloud_monitoring' },
          },
        },
      },
    ],
    notes: [],
  };

  const SIGNALS: SignalsDoc = {
    schema: 'signals/v1',
    signals: [
      {
        id: 'cm-1',
        agent: 'billing_assistant',
        env: 'prod',
        category: 'reliability',
        kind: 'cloud-monitoring.alert',
        severity: 'high',
        title: '5xx error rate above 5%',
        reason: 'Error rate reached 8.2% over 15 minutes',
        links: { fix_route: '/agents/billing_assistant/monitoring', console_url: 'https://console.cloud.google.com/monitoring' },
        source: 'cloud_monitoring',
        first_seen: '2026-11-23T00:00:00Z',
        last_seen: '2026-11-23T01:00:00Z',
        state: 'open',
        admitted_to_attention: true,
      },
    ],
    sources: [{ source: 'cloud_monitoring', category: 'reliability', status: 'ready', count: 1 }],
    notes: [],
  };

  const SOURCES: SourceStatusDoc = {
    schema: 'source-status/v1',
    project: 'acme-prod',
    sources: [
      {
        id: 'cloud_monitoring',
        label: 'Cloud Monitoring',
        category: 'reliability',
        status: 'ready',
        feeds: ['requests', 'error_rate'],
        requirements: [],
      },
    ],
    notes: [],
  };

  it('GETs /api/v1/fleet/metrics with repeatable agent params and validates shape', async () => {
    const fetchImpl = vi.fn(() => json(200, FLEET_METRICS));
    const client = new HttpHubClient('/api/v1', fetchImpl);

    const doc = await client.getFleetMetrics({ range: '7d', agent: ['a', 'b'], project: 'acme-prod' });
    expect(validate(doc, FLEET_METRICS_SCHEMA)).toEqual([]);
    expect(doc).toEqual(FLEET_METRICS);
    expect(fetchImpl).toHaveBeenCalledWith(
      '/api/v1/fleet/metrics?range=7d&agent=a&agent=b&project=acme-prod',
      expect.objectContaining({ method: 'GET' }),
    );
  });

  it('rejects malformed fleet-metrics/v1 replies', async () => {
    const bad = new HttpHubClient('/api/v1', vi.fn(() => json(200, { schema: 'fleet-metrics/v1', metrics: null, agents: [], notes: [] })));
    await expect(bad.getFleetMetrics()).rejects.toMatchObject({ code: 'bad_response' });

    const missingMetricBasis = new HttpHubClient(
      '/api/v1',
      vi.fn(() =>
        json(200, {
          schema: 'fleet-metrics/v1',
          range: '7d',
          start: '2026-11-16T00:00:00Z',
          end: '2026-11-23T00:00:00Z',
          metrics: [{ id: 'requests', label: 'Requests', unit: 'count', kind: 'count', value: 12 }],
          agents: [],
          notes: [],
        }),
      ),
    );
    await expect(missingMetricBasis.getFleetMetrics()).rejects.toMatchObject({ code: 'bad_response' });

    const badBasisKind = new HttpHubClient(
      '/api/v1',
      vi.fn(() =>
        json(200, {
          schema: 'fleet-metrics/v1',
          range: '7d',
          start: '2026-11-16T00:00:00Z',
          end: '2026-11-23T00:00:00Z',
          metrics: [{ id: 'requests', label: 'Requests', unit: 'count', kind: 'count', value: 12, basis: { kind: 'guessed', source: 'x' } }],
          agents: [],
          notes: [],
        }),
      ),
    );
    await expect(badBasisKind.getFleetMetrics()).rejects.toMatchObject({ code: 'bad_response' });

    const missingAgentBasis = new HttpHubClient(
      '/api/v1',
      vi.fn(() =>
        json(200, {
          schema: 'fleet-metrics/v1',
          range: '7d',
          start: '2026-11-16T00:00:00Z',
          end: '2026-11-23T00:00:00Z',
          metrics: [],
          agents: [{ agent: 'a', env: 'prod', target: 'cloud_run', values: { requests: { value: 5 } } }],
          notes: [],
        }),
      ),
    );
    await expect(missingAgentBasis.getFleetMetrics()).rejects.toMatchObject({ code: 'bad_response' });
  });

  it('GETs /api/v1/signals and POSTs /api/v1/signals/{id}/state', async () => {
    const fetchImpl = vi.fn(() => json(200, SIGNALS));
    const client = new HttpHubClient('/api/v1', fetchImpl);

    const listed = await client.listSignals({ view: 'attention', agent: 'billing_assistant' });
    expect(validate(listed, SIGNALS_SCHEMA)).toEqual([]);
    expect(fetchImpl).toHaveBeenCalledWith(
      '/api/v1/signals?view=attention&agent=billing_assistant',
      expect.objectContaining({ method: 'GET' }),
    );

    const updated = await client.setSignalState('cm/1', { state: 'snoozed', snooze_until: '2026-11-24T00:00:00Z' });
    expect(validate(updated, SIGNALS_SCHEMA)).toEqual([]);
    const [url, init] = fetchImpl.mock.calls[1] as unknown as [string, RequestInit];
    expect(url).toBe('/api/v1/signals/cm%2F1/state');
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({ state: 'snoozed', snooze_until: '2026-11-24T00:00:00Z' });
  });

  it('streams GET /api/v1/signals?stream=1 NDJSON frames and falls back cleanly on plain JSON', async () => {
    const partialDoc = { ...SIGNALS, signals: [] };
    const ndjsonBody = [
      JSON.stringify({ type: 'signals', source: 'deploy', pending: 1, attention_pending: 0, document: partialDoc }),
      JSON.stringify({ type: 'result', result: SIGNALS }),
    ].join('\n') + '\n';
    const fetchNdjson = vi.fn(async () =>
      new Response(ndjsonBody, { status: 200, headers: { 'content-type': 'application/x-ndjson' } }),
    );
    const client = new HttpHubClient('/api/v1', fetchNdjson);
    const seen: Array<{ source: string; pending: number; attentionPending: number; count: number }> = [];

    const doc = await client.listSignals({ view: 'all' }, undefined, {
      onSignals: (partial, progress) => {
        seen.push({ ...progress, count: partial.signals.length });
      },
    });
    expect(doc).toEqual(SIGNALS);
    expect(seen).toEqual([{ source: 'deploy', pending: 1, attentionPending: 0, count: 0 }]);
    expect(fetchNdjson).toHaveBeenCalledWith(
      '/api/v1/signals?view=all&stream=1',
      expect.objectContaining({
        method: 'GET',
        headers: expect.objectContaining({ Accept: 'application/x-ndjson, application/json' }),
      }),
    );

    const fetchJsonFallback = vi.fn(() => json(200, SIGNALS));
    const fallbackClient = new HttpHubClient('/api/v1', fetchJsonFallback);
    const onSignalsFallback = vi.fn();
    const fallbackDoc = await fallbackClient.listSignals({ view: 'all' }, undefined, { onSignals: onSignalsFallback });
    expect(fallbackDoc).toEqual(SIGNALS);
    expect(onSignalsFallback).not.toHaveBeenCalled();

    const fetchErr = vi.fn(async () =>
      new Response(`${JSON.stringify({ type: 'error', message: 'boom' })}\n`, {
        status: 200,
        headers: { 'content-type': 'application/x-ndjson' },
      }),
    );
    const errClient = new HttpHubClient('/api/v1', fetchErr);
    await expect(errClient.listSignals({ view: 'all' }, undefined, { onSignals: vi.fn() })).rejects.toMatchObject({
      code: 'command_failed',
    });
  });

  it('GETs /api/v1/sources and rejects malformed replies', async () => {
    const fetchImpl = vi.fn(() => json(200, SOURCES));
    const client = new HttpHubClient('/api/v1', fetchImpl);

    const doc = await client.listSources({ project: 'acme-prod' });
    expect(validate(doc, SOURCE_STATUS_SCHEMA)).toEqual([]);
    expect(fetchImpl).toHaveBeenCalledWith('/api/v1/sources?project=acme-prod', expect.objectContaining({ method: 'GET' }));

    const bad = new HttpHubClient('/api/v1', vi.fn(() => json(200, { schema: 'source-status/v1', sources: 'nope' })));
    await expect(bad.listSources()).rejects.toMatchObject({ code: 'bad_response' });
  });

  it('accepts AgentRow optional tier, tier_guessed, identity, registered, model, and lifecycle fields', () => {
    const row: AgentRow = {
      agent: 'billing_assistant',
      env: 'prod',
      target: 'cloud_run',
      where: 'projects/acme-prod/locations/us-central1/services/billing-assistant',
      state: 'serving',
      you_can: ['view', 'chat'],
      stage: 'Prod',
      tier: 'prod',
      tier_guessed: false,
      identity: 'billing-sa@acme-prod.iam.gserviceaccount.com',
      registered: true,
      model: 'gemini-3.8-flash',
      lifecycle: {
        stage: 'Operate',
        entered_at: '2026-11-20T12:00:00Z',
        gates: [
          { stage: 'Build', passed: true },
          { stage: 'Evaluate', passed: true },
          { stage: 'Ship', env: 'staging', passed: true },
          { stage: 'Operate', env: 'prod', passed: true },
        ],
        blockers: [],
        next_action: null,
        loop: { closes: { done: true }, lap: 2 },
      },
    };
    const list: AgentsList = { schema: 'agents-list/v1', rows: [row], notes: [] };
    expect(validate(list, AGENTS_LIST_SCHEMA)).toEqual([]);
  });

  it('maps only active class=threat signals via view=all in listSecurityIncidents and filters by agent and env', async () => {
    const allSignals: SignalsDoc = {
      schema: 'signals/v1',
      signals: [
        {
          id: 'scc:finding-1',
          agent: 'billing_assistant',
          env: 'prod',
          category: 'security',
          kind: 'scc.crypto_mining',
          class: 'threat',
          severity: 'critical',
          title: 'Cryptomining activity detected',
          reason: 'SCC detected suspicious outbound traffic',
          links: { fix_route: '/agents/billing_assistant/monitoring' },
          source: 'scc',
          first_seen: '2026-11-22T10:00:00Z',
          last_seen: '2026-11-23T00:00:00Z',
          state: 'open',
          admitted_to_attention: true,
        },
        {
          id: 'aad:anomaly-1',
          agent: 'billing_assistant',
          env: null,
          category: 'security',
          kind: 'agent_anomaly.tool_misuse',
          class: 'threat',
          severity: 'high',
          title: 'Anomalous tool invocation',
          reason: 'Agent Anomaly Detection flagged unexpected tool call',
          links: { fix_route: '/agents/billing_assistant/monitoring' },
          source: 'agent_anomaly_detection',
          first_seen: '2026-11-21T08:00:00Z',
          last_seen: '2026-11-23T00:00:00Z',
          state: 'acknowledged',
          admitted_to_attention: true,
        },
        {
          id: 'osv:lock-1',
          agent: 'billing_assistant',
          env: null,
          category: 'security',
          kind: 'osv.lockfile_cves',
          class: 'vulnerability',
          severity: 'high',
          title: '2 high fixable CVEs in uv.lock',
          reason: 'Lockfile has 2 fixable vulnerabilities',
          links: { fix_route: '/agents/billing_assistant' },
          source: 'osv',
          first_seen: '2026-11-21T08:00:00Z',
          last_seen: '2026-11-23T00:00:00Z',
          state: 'open',
          admitted_to_attention: false,
        },
        {
          id: 'aa:digest-1',
          agent: 'billing_assistant',
          env: 'prod',
          category: 'security',
          kind: 'artifact-analysis.cve',
          class: 'vulnerability',
          severity: 'medium',
          title: '1 medium CVE in container image',
          reason: 'Artifact Analysis found 1 fixable CVE',
          links: { fix_route: '/agents/billing_assistant/deployments' },
          source: 'artifact_analysis',
          first_seen: '2026-11-20T06:00:00Z',
          last_seen: '2026-11-23T00:00:00Z',
          state: 'open',
          admitted_to_attention: false,
        },
        {
          id: 'scc:misconfig-1',
          agent: 'billing_assistant',
          env: 'prod',
          category: 'security',
          kind: 'scc.misconfig',
          class: 'misconfiguration',
          severity: 'low',
          title: 'Public ingress enabled',
          reason: 'Not a threat',
          links: {},
          source: 'scc',
          first_seen: '2026-11-22T00:00:00Z',
          last_seen: '2026-11-22T00:00:00Z',
          state: 'open',
          admitted_to_attention: false,
        },
        {
          id: 'scc:dev-only',
          agent: 'billing_assistant',
          env: 'dev',
          category: 'security',
          kind: 'scc.reverse_shell',
          class: 'threat',
          severity: 'high',
          title: 'Dev-only threat',
          reason: 'Different environment',
          links: {},
          source: 'scc',
          first_seen: '2026-11-22T00:00:00Z',
          last_seen: '2026-11-22T00:00:00Z',
          state: 'open',
          admitted_to_attention: true,
        },
        {
          id: 'scc:other-agent',
          agent: 'other_agent',
          env: 'prod',
          category: 'security',
          kind: 'scc.reverse_shell',
          class: 'threat',
          severity: 'high',
          title: 'Other agent threat',
          reason: 'Different agent',
          links: {},
          source: 'scc',
          first_seen: '2026-11-22T00:00:00Z',
          last_seen: '2026-11-22T00:00:00Z',
          state: 'open',
          admitted_to_attention: true,
        },
        {
          id: 'scc:resolved-1',
          agent: 'billing_assistant',
          env: 'prod',
          category: 'security',
          kind: 'scc.old',
          class: 'threat',
          severity: 'high',
          title: 'Resolved threat',
          reason: 'Already resolved',
          links: {},
          source: 'scc',
          first_seen: '2026-11-19T00:00:00Z',
          last_seen: '2026-11-20T00:00:00Z',
          state: 'resolved',
          admitted_to_attention: false,
        },
      ],
      sources: [
        { source: 'scc', category: 'security', status: 'ready', count: 2 },
        { source: 'osv', category: 'security', status: 'ready', count: 1 },
        { source: 'artifact_analysis', category: 'security', status: 'ready', count: 1 },
      ],
      notes: [],
    };
    const fetchImpl = vi.fn(() => json(200, allSignals));
    const client = new HttpHubClient('/api/v1', fetchImpl);

    const doc = await client.listSecurityIncidents('billing_assistant', { env: 'prod', project: 'acme-prod' });
    // Shares the fleet-wide `view=all` server cache instead of adding a per-agent signals poll.
    expect(fetchImpl).toHaveBeenCalledWith(
      '/api/v1/signals?view=all&project=acme-prod',
      expect.objectContaining({ method: 'GET' }),
    );
    expect(doc).toEqual({
      schema: 'security-incidents/v1',
      agent: 'billing_assistant',
      env: 'prod',
      reported: true,
      incidents: [
        {
          id: 'scc:finding-1',
          title: 'Cryptomining activity detected',
          category: 'threat',
          source: 'security_command_center',
          severity: 'critical',
          env: 'prod',
          detected_at: '2026-11-22T10:00:00Z',
        },
        {
          id: 'aad:anomaly-1',
          title: 'Anomalous tool invocation',
          category: 'threat',
          source: 'security_command_center',
          severity: 'high',
          env: 'prod',
          detected_at: '2026-11-21T08:00:00Z',
        },
      ],
    });
  });

  it('reports false when only vulnerability scanners are ready and true when SCC or Agent Anomaly Detection is ready', async () => {
    const osvAndAaOnly = new HttpHubClient(
      '/api/v1',
      vi.fn(() =>
        json(200, {
          schema: 'signals/v1',
          signals: [
            {
              id: 'osv:lock-1',
              agent: 'billing_assistant',
              env: 'prod',
              category: 'security',
              kind: 'osv.lockfile_cves',
              class: 'vulnerability',
              severity: 'high',
              title: '2 high fixable CVEs in uv.lock',
              reason: 'Lockfile CVEs',
              links: {},
              source: 'osv',
              first_seen: '2026-11-21T08:00:00Z',
              last_seen: '2026-11-23T00:00:00Z',
              state: 'open',
              admitted_to_attention: false,
            },
          ],
          sources: [
            { source: 'osv', category: 'security', status: 'ready', count: 1 },
            { source: 'artifact_analysis', category: 'security', status: 'ready', count: 0 },
            { source: 'scc', category: 'security', status: 'needs_setup', count: 0 },
          ],
          notes: [],
        }),
      ),
    );
    expect(await osvAndAaOnly.listSecurityIncidents('billing_assistant', { env: 'prod' })).toEqual({
      schema: 'security-incidents/v1',
      agent: 'billing_assistant',
      env: 'prod',
      reported: false,
      incidents: [],
    });

    for (const source of ['scc', 'agent_anomaly_detection'] as const) {
      const readyEmpty = new HttpHubClient(
        '/api/v1',
        vi.fn(() =>
          json(200, {
            schema: 'signals/v1',
            signals: [],
            sources: [{ source, category: 'security', status: 'ready', count: 0 }],
            notes: [],
          }),
        ),
      );
      expect(await readyEmpty.listSecurityIncidents('billing_assistant', { env: 'prod' })).toEqual({
        schema: 'security-incidents/v1',
        agent: 'billing_assistant',
        env: 'prod',
        reported: true,
        incidents: [],
      });
    }
  });

  it('GETs /api/v1/sources/{source}/catalog and /api/v1/sources/{source}/query with query encoding and validates shapes', async () => {
    const catalogDoc: SourceCatalogDoc = {
      schema: 'source-catalog/v1',
      source: 'ext.datadog',
      measures: [
        {
          id: 'request_rate',
          label: 'Request rate',
          unit: 'custom',
          unit_label: 'req/s',
          kind: 'flow',
          dimensions: ['service', 'region'],
          caveats: ['Sampled at 1m'],
        },
      ],
      cached_at: '2026-12-07T00:00:00Z',
      notes: [],
    };
    const catFetch = vi.fn(() => json(200, catalogDoc));
    const catClient = new HttpHubClient('/api/v1', catFetch);
    const catRes = await catClient.getSourceCatalog('ext.datadog', { project: 'acme-prod', refresh: true });
    expect(validate(catRes, SOURCE_CATALOG_SCHEMA)).toEqual([]);
    expect(catFetch).toHaveBeenCalledWith(
      '/api/v1/sources/ext.datadog/catalog?project=acme-prod&refresh=1',
      expect.objectContaining({ method: 'GET' }),
    );

    const badCat = new HttpHubClient(
      '/api/v1',
      vi.fn(() => json(200, { schema: 'source-catalog/v1', source: 'ext.datadog', measures: 'nope' })),
    );
    await expect(badCat.getSourceCatalog('ext.datadog')).rejects.toMatchObject({ code: 'bad_response' });

    const queryDoc: SourceQueryDoc = {
      schema: 'source-query/v1',
      source: 'ext.datadog',
      range: '7d',
      start: '2026-11-30T00:00:00Z',
      end: '2026-12-07T00:00:00Z',
      group_by: 'service',
      measures: [
        {
          id: 'request_rate',
          label: 'Request rate',
          unit: 'custom',
          unit_label: 'req/s',
          kind: 'flow',
          value: 142,
          basis: { kind: 'reported', source: 'ext.datadog', label: 'Datadog APM' },
          buckets: [
            { key: 'checkout-api', label: 'checkout-api', value: 98, share: 0.69 },
            { key: 'search-api', label: 'search-api', value: 44, share: 0.31 },
          ],
        },
      ],
      notes: [],
    };
    const queryFetch = vi.fn(() => json(200, queryDoc));
    const queryClient = new HttpHubClient('/api/v1', queryFetch);
    const queryRes = await queryClient.querySource('ext.datadog', {
      measure: ['request_rate', 'error_count'],
      group_by: 'service',
      range: '7d',
      agent: ['alpha', 'beta'],
      env: 'prod',
      refresh: true,
    });
    expect(validate(queryRes, SOURCE_QUERY_SCHEMA)).toEqual([]);
    expect(queryFetch).toHaveBeenCalledWith(
      '/api/v1/sources/ext.datadog/query?measure=request_rate&measure=error_count&group_by=service&range=7d&agent=alpha&agent=beta&env=prod&refresh=1',
      expect.objectContaining({ method: 'GET' }),
    );

    const missingBasis = new HttpHubClient(
      '/api/v1',
      vi.fn(() =>
        json(200, {
          schema: 'source-query/v1',
          source: 'ext.datadog',
          range: '7d',
          start: '2026-11-30T00:00:00Z',
          end: '2026-12-07T00:00:00Z',
          measures: [{ id: 'request_rate', label: 'Request rate', unit: 'custom', kind: 'flow', value: 1 }],
          notes: [],
        }),
      ),
    );
    await expect(missingBasis.querySource('ext.datadog', { measure: 'request_rate' })).rejects.toMatchObject({
      code: 'bad_response',
    });
  });

  it('encodes aa: signal ids in getSignalDetail query params and decodes signal-detail/v1', async () => {
    const sigId = 'aa:https://us-central1-docker.pkg.dev/acme-prod/agents/ic@sha256:586f6315';
    const detailDoc: SignalDetailDoc = {
      schema: 'signal-detail/v1',
      signal_id: sigId,
      vulnerabilities: [
        {
          id: 'CVE-2026-114612',
          severity: 'high',
          cvss: 9.9,
          package: 'litellm',
          installed_version: '1.96.2',
          fixed_version: '1.100.4',
          package_type: 'PYPI',
          advisory_url: 'https://nvd.nist.gov/vuln/detail/CVE-2026-114612',
        },
      ],
      notes: [],
    };
    const fetchSpy = vi.fn(() => json(200, detailDoc));
    const client = new HttpHubClient('/api/v1', fetchSpy);
    const res = await client.getSignalDetail({
      id: sigId,
      agent: 'incident-commander',
      project: 'acme-prod',
    });
    expect(res).toEqual(detailDoc);
    expect(fetchSpy).toHaveBeenCalledWith(
      `/api/v1/signals/detail?id=${encodeURIComponent(sigId)}&agent=incident-commander&project=acme-prod`,
      expect.objectContaining({ method: 'GET' }),
    );
  });
});
