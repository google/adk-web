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

/**
 * Transport and wire types for `GET /api/v1/sources` (route 29) and
 * `POST /api/v1/sources/{source}/setup` (job route J6), matching
 * `schemas/source-status-v1.schema.json`.
 */
import { HubError, type JobEvent } from '../../hub/index.ts';
import { resolveHubConfig } from '../../hub/config.ts';
import { getDefaultHubClient } from '../../platform/query/index.ts';

export type SourceStatusValue = 'ready' | 'needs_setup' | 'no_access' | 'unavailable' | 'off';
export type RequirementKind = 'api' | 'iam_role' | 'tier' | 'billing' | 'allowlist' | 'config';
export type RequirementWho = 'self' | 'project_admin' | 'org_admin' | 'billing_admin';
export type SourceCategory = 'reliability' | 'quality' | 'cost' | 'security' | 'governance' | 'deploy' | 'state';

export interface RequirementHow {
  command?: string;
  console_url?: string;
  docs_url?: string;
}

export interface SourceRequirement {
  kind: RequirementKind;
  id: string;
  label: string;
  satisfied: boolean;
  who: RequirementWho;
  self_serve?: boolean;
  cost_note?: string;
  how: RequirementHow;
}

export interface SourceStatusEntry {
  id: string;
  label: string;
  category: SourceCategory;
  status: SourceStatusValue;
  feeds: string[];
  requirements: SourceRequirement[];
  note?: string;
}

export interface SourceStatusDoc {
  schema: 'source-status/v1';
  project?: string | null;
  sources: SourceStatusEntry[];
  notes: string[];
}

export interface SourcesTransport {
  getSources(options?: { project?: string; refresh?: boolean; signal?: AbortSignal }): Promise<SourceStatusDoc>;
  startSourceSetup(source: string, options?: { project?: string; signal?: AbortSignal }): Promise<{ job_id: string }>;
  streamJobEvents(jobId: string, offset?: number, signal?: AbortSignal): AsyncIterable<JobEvent>;
  cancelJob(jobId: string, signal?: AbortSignal): Promise<void>;
}

const ACC_CLIENT_HEADER = 'X-ACC-Client';

/** Only allow `https://` URLs from server payloads when rendering deep links. */
export function isSafeHttpsUrl(url: string | undefined): url is string {
  return typeof url === 'string' && url.startsWith('https://');
}

/** True only for free, reversible API enablement steps (`self_serve: true` and `kind === 'api'`). */
export function isSelfServeRequirement(req: SourceRequirement): boolean {
  return req.self_serve === true && req.kind === 'api';
}

export function createFixtureSourcesDoc(): SourceStatusDoc {
  return {
    schema: 'source-status/v1',
    project: 'agents-cli-demo',
    notes: [],
    sources: [
      {
        id: 'cloud_monitoring',
        label: 'Cloud Monitoring',
        category: 'reliability',
        status: 'ready',
        feeds: ['request_rate', 'error_rate', 'latency_p95', 'alerts'],
        requirements: [
          {
            kind: 'api',
            id: 'monitoring.googleapis.com',
            label: 'Cloud Monitoring API',
            satisfied: true,
            who: 'self',
            self_serve: true,
            cost_note: 'Free to enable; standard Cloud Monitoring quotas apply.',
            how: {
              command: 'gcloud services enable monitoring.googleapis.com --project=agents-cli-demo',
              console_url: 'https://console.cloud.google.com/apis/library/monitoring.googleapis.com?project=agents-cli-demo',
              docs_url: 'https://cloud.google.com/monitoring/api/v3',
            },
          },
          {
            kind: 'iam_role',
            id: 'roles/monitoring.viewer',
            label: 'Monitoring Viewer role',
            satisfied: true,
            who: 'project_admin',
            how: {
              console_url: 'https://console.cloud.google.com/iam-admin/iam?project=agents-cli-demo',
              docs_url: 'https://cloud.google.com/monitoring/access-control',
            },
          },
        ],
      },
      {
        id: 'cloud_trace',
        label: 'Cloud Trace & BigQuery',
        category: 'reliability',
        status: 'needs_setup',
        feeds: ['traces', 'turn_latency_p95', 'turn_error_rate'],
        requirements: [
          {
            kind: 'api',
            id: 'cloudtrace.googleapis.com',
            label: 'Cloud Trace API',
            satisfied: false,
            who: 'self',
            self_serve: true,
            cost_note: 'Free to enable; includes a monthly free ingestion allotment.',
            how: {
              command: 'gcloud services enable cloudtrace.googleapis.com --project=agents-cli-demo',
              console_url: 'https://console.cloud.google.com/apis/library/cloudtrace.googleapis.com?project=agents-cli-demo',
              docs_url: 'https://cloud.google.com/trace/docs',
            },
          },
        ],
      },
      {
        id: 'scc',
        label: 'Security Command Center',
        category: 'security',
        status: 'needs_setup',
        feeds: ['security_incidents', 'threat_findings'],
        requirements: [
          {
            kind: 'tier',
            id: 'scc_premium',
            label: 'Security Command Center Premium tier',
            satisfied: false,
            who: 'project_admin',
            self_serve: false,
            cost_note: 'Standard tier is free; Premium tier bills pay-as-you-go or subscription.',
            how: {
              console_url: 'https://console.cloud.google.com/security/command-center/overview?project=agents-cli-demo',
              docs_url: 'https://cloud.google.com/security-command-center/pricing',
            },
          },
        ],
      },
      {
        id: 'osv',
        label: 'OSV',
        category: 'security',
        status: 'ready',
        feeds: ['vulnerable_agents', 'lockfile_cves'],
        requirements: [
          {
            kind: 'config',
            id: 'osv.dev',
            label: 'Public OSV API (api.osv.dev) reachable',
            satisfied: true,
            who: 'self',
            cost_note: 'Free public service; no GCP billing required.',
            how: {
              docs_url: 'https://google.github.io/osv.dev/api/',
            },
          },
        ],
      },
    ],
  };
}

function createFixtureTransport(): SourcesTransport {
  let doc = createFixtureSourcesDoc();
  return {
    async getSources() {
      return structuredClone(doc);
    },
    async startSourceSetup(source) {
      doc = {
        ...doc,
        sources: doc.sources.map((entry) =>
          entry.id === source
            ? {
                ...entry,
                status: 'ready',
                requirements: entry.requirements.map((req) => (isSelfServeRequirement(req) ? { ...req, satisfied: true } : req)),
              }
            : entry,
        ),
      };
      return { job_id: `source-setup-fixture-${source}` };
    },
    async *streamJobEvents(jobId) {
      yield { offset: 0, type: 'progress', step: 'enable_api', message: `Running ${jobId}` };
      yield { offset: 1, type: 'job_end', state: 'succeeded', exit_code: 0 };
    },
    async cancelJob() {
      return undefined;
    },
  };
}

function createHttpTransport(baseUrl: string): SourcesTransport {
  const root = baseUrl.replace(/\/$/, '');
  return {
    async getSources(options = {}) {
      const params = new URLSearchParams();
      if (options.project) params.set('project', options.project);
      if (options.refresh) params.set('refresh', '1');
      const qs = params.toString();
      const path = `/sources${qs ? `?${qs}` : ''}`;
      const resp = await fetch(`${root}${path}`, {
        method: 'GET',
        headers: { Accept: 'application/json', [ACC_CLIENT_HEADER]: '1' },
        credentials: 'same-origin',
        signal: options.signal,
      });
      const body = (await resp.json().catch(() => null)) as Record<string, unknown> | null;
      if (!resp.ok) {
        const err = (body?.error ?? {}) as Record<string, unknown>;
        throw new HubError(
          typeof err.message === 'string' ? err.message : `GET ${path} failed (${resp.status})`,
          resp.status,
          typeof err.code === 'string' ? err.code : 'http_error',
        );
      }
      if (!body || body.schema !== 'source-status/v1' || !Array.isArray(body.sources)) {
        throw new HubError('GET /sources did not return source-status/v1', 200, 'bad_response');
      }
      return body as unknown as SourceStatusDoc;
    },
    async startSourceSetup(source, options = {}) {
      const path = `/sources/${encodeURIComponent(source)}/setup`;
      const payload = options.project ? { project: options.project } : {};
      const resp = await fetch(`${root}${path}`, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          [ACC_CLIENT_HEADER]: '1',
        },
        credentials: 'same-origin',
        body: JSON.stringify(payload),
        signal: options.signal,
      });
      const body = (await resp.json().catch(() => null)) as Record<string, unknown> | null;
      if (!resp.ok) {
        const err = (body?.error ?? {}) as Record<string, unknown>;
        throw new HubError(
          typeof err.message === 'string' ? err.message : `POST ${path} failed (${resp.status})`,
          resp.status,
          typeof err.code === 'string' ? err.code : 'http_error',
        );
      }
      if (typeof body?.job_id !== 'string' || !body.job_id) {
        throw new HubError(`POST ${path} did not return a job_id`, 200, 'bad_response');
      }
      return { job_id: body.job_id };
    },
    streamJobEvents(jobId, offset = 0, signal) {
      return getDefaultHubClient().streamJobEvents(jobId, offset, signal);
    },
    async cancelJob(jobId, signal) {
      await getDefaultHubClient().cancelJob(jobId, signal);
    },
  };
}

let transportOverride: SourcesTransport | null = null;
let defaultFixtureTransport: SourcesTransport | null = null;

export function setSourcesTransport(transport: SourcesTransport | null): void {
  transportOverride = transport;
}

export function getSourcesTransport(): SourcesTransport {
  if (transportOverride) return transportOverride;
  const cfg = resolveHubConfig();
  if (cfg.transport === 'http') {
    return createHttpTransport(cfg.baseUrl);
  }
  if (!defaultFixtureTransport) {
    defaultFixtureTransport = createFixtureTransport();
  }
  return defaultFixtureTransport;
}
