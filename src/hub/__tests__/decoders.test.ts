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
import {
  decodeEvalDatasetListDoc,
  decodeLogsDoc,
  decodeRevisionsDoc,
  decodeTraceListDoc,
} from '../decoders.ts';
import { HttpHubClient } from '../HttpHubClient.ts';
import { HubError } from '../HubClient.ts';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('hub command decoders', () => {
  describe('decodeTraceListDoc', () => {
    it('normalizes status aliases, title/ask fallbacks, and drops malformed trace entries', () => {
      const doc = decodeTraceListDoc(
        {
          schema: 'trace-list/v1',
          agent: 'billing_assistant',
          env: 'prod',
          source: 'bigquery',
          content_captured: true,
          bigquery_provisioned: true,
          location: { kind: 'bigquery', uri: 'bq://proj.ds' },
          next_page_token: 'tok-2',
          notes: ['note-1', 42],
          traces: [
            { id: 't1', start: '2026-11-11T10:00:00Z', status: 'succeeded', source: 'deployed', title: '  Refund order  ', duration_ms: 120, steps: 4, turns: 1, input_tokens: 50, output_tokens: 20 },
            { id: 't2', start: '2026-11-11T10:05:00Z', status: 'failed', ask: 'Fallback prompt', duration_ms: 900, session_id: 'sess-2' },
            { id: 't3', start: '2026-11-11T10:10:00Z', status: 'weird' },
            { id: 't-no-start', status: 'ok' },
            { id: '', start: '2026-11-11T10:15:00Z', status: 'ok' },
            null,
            'bad',
          ],
        },
        '/agents/billing_assistant/traces',
      );

      expect(doc).toEqual({
        schema: 'trace-list/v1',
        agent: 'billing_assistant',
        env: 'prod',
        source: 'bigquery',
        content_captured: true,
        bigquery_provisioned: true,
        location: { kind: 'bigquery', uri: 'bq://proj.ds' },
        next_page_token: 'tok-2',
        notes: ['note-1'],
        traces: [
          { id: 't1', start: '2026-11-11T10:00:00Z', status: 'ok', source: 'deployed', title: 'Refund order', duration_ms: 120, steps: 4, turns: 1, input_tokens: 50, output_tokens: 20 },
          { id: 't2', start: '2026-11-11T10:05:00Z', status: 'error', source: 'deployed', title: 'Fallback prompt', duration_ms: 900, session_id: 'sess-2' },
          { id: 't3', start: '2026-11-11T10:10:00Z', status: 'unknown', source: 'deployed' },
          { id: 't-no-start', start: '', status: 'ok', source: 'deployed' },
        ],
      });
    });

    it('rejects wrong schema with HubError bad_response', () => {
      expect(() => decodeTraceListDoc({ schema: 'other/v1' }, '/agents/a/traces')).toThrowError(HubError);
    });
  });

  describe('decodeEvalDatasetListDoc', () => {
    it('normalizes id/name fallbacks, case_count/cases aliases, and drops invalid rows', () => {
      const doc = decodeEvalDatasetListDoc(
        {
          schema: 'eval-dataset-list/v1',
          agent: 'pirate_agent',
          notes: ['ok', 99],
          datasets: [
            { id: 'smoke', name: 'Smoke Suite', format: 'eval-rfc', path: 'evals/smoke.json', version: 'a'.repeat(12), case_count: 12, tags: ['ci'], aliases: ['smoke.json', ''], description: 'Core checks', updated_at: '2026-11-10T00:00:00Z' },
            { name: 'legacy', cases: [{}, {}, {}] },
            { id: 'numeric-cases', cases: 7 },
            { path: 'no-id-or-name.json' },
            null,
          ],
        },
        '/agents/pirate_agent/evals/datasets',
      );

      expect(doc).toEqual({
        schema: 'eval-dataset-list/v1',
        agent: 'pirate_agent',
        notes: ['ok'],
        datasets: [
          {
            id: 'smoke',
            name: 'Smoke Suite',
            format: 'eval-rfc',
            path: 'evals/smoke.json',
            version: 'a'.repeat(12),
            case_count: 12,
            tags: ['ci'],
            aliases: ['smoke.json'],
            description: 'Core checks',
            updated_at: '2026-11-10T00:00:00Z',
          },
          {
            id: 'legacy',
            name: 'legacy',
            format: 'agents-cli',
            path: '',
            version: '',
            case_count: 3,
            tags: [],
          },
          {
            id: 'numeric-cases',
            name: 'numeric-cases',
            format: 'agents-cli',
            path: '',
            version: '',
            case_count: 7,
            tags: [],
          },
        ],
      });
    });
  });

  describe('decodeRevisionsDoc', () => {
    it('normalizes revision states, traffic entries, and optional fields', () => {
      const doc = decodeRevisionsDoc(
        {
          schema: 'revisions/v1',
          agent: 'billing',
          env: 'prod',
          target: 'cloud_run',
          resource: 'projects/p/locations/us-central1/services/billing',
          endpoint: 'https://billing.run.app',
          current: 'billing-00002',
          traffic: [{ revision: 'billing-00002', percent: 100 }, { revision: '', percent: 10 }],
          revisions: [
            { id: 'billing-00002', created: '2026-11-11T10:00:00Z', state: 'serving', image: 'gcr.io/p/billing:2' },
            { id: 'billing-00001', created: '2026-11-10T10:00:00Z', state: 'not_ready' },
          ],
        },
        '/agents/billing/revisions',
      );

      expect(doc.traffic).toEqual([{ revision: 'billing-00002', percent: 100 }]);
      expect(doc.revisions).toEqual([
        { id: 'billing-00002', created: '2026-11-11T10:00:00Z', state: 'serving', image: 'gcr.io/p/billing:2' },
        { id: 'billing-00001', created: '2026-11-10T10:00:00Z', state: 'failed' },
      ]);
      expect(doc.current).toBe('billing-00002');
      expect(doc.endpoint).toBe('https://billing.run.app');
    });

    it('preserves enriched revision metadata fields and filters invalid values', () => {
      const doc = decodeRevisionsDoc(
        {
          schema: 'revisions/v1',
          agent: 'billing',
          env: 'prod',
          revisions: [
            {
              id: 'billing-00003',
              created: '2026-12-11T10:00:00Z',
              state: 'serving',
              deployed_by: 'alice@example.com',
              cpu: '2',
              memory: '2GiB',
              min_instances: 1,
              max_instances: 20,
              concurrency: 15,
              timeout: '300s',
              port: 8080,
              service_account: 'agent-sa@p.iam.gserviceaccount.com',
              identity_type: 'agent_identity',
              ingress: 'all',
              framework: 'google-adk',
              env_keys: ['LOG_LEVEL', '', 42, 'MODEL_NAME'],
              secret_keys: ['API_TOKEN'],
            },
            {
              id: 'billing-00002',
              created: '2026-12-10T10:00:00Z',
              state: 'ready',
              deployed_by: '',
              min_instances: Number.NaN,
            },
          ],
        },
        '/agents/billing/revisions',
      );
      expect(doc.revisions).toEqual([
        {
          id: 'billing-00003',
          created: '2026-12-11T10:00:00Z',
          state: 'serving',
          deployed_by: 'alice@example.com',
          cpu: '2',
          memory: '2GiB',
          min_instances: 1,
          max_instances: 20,
          concurrency: 15,
          timeout: '300s',
          port: 8080,
          service_account: 'agent-sa@p.iam.gserviceaccount.com',
          identity_type: 'agent_identity',
          ingress: 'all',
          framework: 'google-adk',
          env_keys: ['LOG_LEVEL', 'MODEL_NAME'],
          secret_keys: ['API_TOKEN'],
        },
        {
          id: 'billing-00002',
          created: '2026-12-10T10:00:00Z',
          state: 'ready',
        },
      ]);
    });
  });

  describe('decodeLogsDoc', () => {
    it('normalizes snake_case aliases (http_request, latency_ms, textPayload, next_page_token, console_url)', () => {
      const doc = decodeLogsDoc(
        {
          schema: 'deployments-logs/v1',
          next_page_token: 'page-2',
          console_url: 'https://console.cloud.google.com/logs',
          filter: 'severity>=ERROR',
          entries: [
            {
              id: 'e1',
              timestamp: '2026-11-11T10:00:00Z',
              severity: 'ERROR',
              log: 'stderr',
              textPayload: 'boom',
              http_request: { method: 'POST', path: '/run', status: 500, latency_ms: 42 },
              labels: { env: 'prod', count: 3 },
            },
          ],
        },
        '/agents/billing/logs',
      );

      expect(doc.nextPageToken).toBe('page-2');
      expect(doc.consoleUrl).toBe('https://console.cloud.google.com/logs');
      expect(doc.entries).toEqual([
        {
          id: 'e1',
          timestamp: '2026-11-11T10:00:00Z',
          severity: 'ERROR',
          log: 'stderr',
          message: 'boom',
          httpRequest: { method: 'POST', path: '/run', status: 500, latencyMs: 42 },
          labels: { env: 'prod' },
        },
      ]);
    });
  });

  describe('HttpHubClient decodes at the seam', () => {
    it('decodes trace-list/v1 and eval-dataset-list/v1 through HTTP reads', async () => {
      const client = new HttpHubClient('/api/v1', async (input) => {
        const url = String(input);
        if (url.includes('/traces')) {
          return jsonResponse({
            schema: 'trace-list/v1',
            agent: 'bot',
            traces: [{ id: 't1', start: '2026-11-11T10:00:00Z', status: 'failed', ask: 'Hi' }],
          });
        }
        return jsonResponse({
          schema: 'eval-dataset-list/v1',
          agent: 'bot',
          datasets: [{ name: 'smoke', cases: [1, 2] }],
          notes: [],
        });
      });

      const traces = await client.listTraces('bot', { env: 'prod' });
      expect(traces.traces).toEqual([
        { id: 't1', start: '2026-11-11T10:00:00Z', status: 'error', source: 'deployed', title: 'Hi' },
      ]);

      const datasets = await client.listEvalDatasets('bot');
      expect(datasets.datasets).toEqual([
        { id: 'smoke', name: 'smoke', format: 'agents-cli', path: '', version: '', case_count: 2, tags: [] },
      ]);
    });
  });
});
