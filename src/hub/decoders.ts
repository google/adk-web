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

// Single-seam decoders for Hub command documents. Wire normalization and legacy alias handling
// happen once here before HttpHubClient returns typed contract shapes to features.
import { HubError } from './HubClient.ts';
import type {
  AgentGraphDoc,
  AgentProtocol,
  EvalDatasetDoc,
  EvalDatasetListDoc,
  EvalDatasetSummary,
  EvalRunDoc,
  EvalRunListDoc,
  EvalRunSummaryDoc,
  EvalTrajectoryDoc,
  LogsDoc,
  ObservabilityStatus,
  RevisionEntry,
  RevisionsDoc,
  RevisionTraffic,
  TelemetryStatus,
  TraceListDoc,
  TraceListEntry,
  TraceOutlineDoc,
  TraceStepsDoc,
  TrajectoryDoc,
  WireLogEntry,
} from './types.ts';

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const finiteNumber = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) ? v : undefined;

const nonEmptyString = (v: unknown): string | undefined =>
  typeof v === 'string' && v.length > 0 ? v : undefined;

const trimmedString = (v: unknown): string | undefined => {
  if (typeof v !== 'string') return undefined;
  const trimmed = v.trim();
  return trimmed.length > 0 ? trimmed : undefined;
};

const stringArray = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((item): item is string => typeof item === 'string') : [];

const badResponse = (path: string, expected: string): never => {
  throw new HubError(`GET ${path} did not return ${expected}`, 200, 'bad_response');
};

const TELEMETRY_STATES = new Set<TelemetryStatus['state']>(['enabled', 'off', 'unknown']);
const TELEMETRY_REASONS = new Set<NonNullable<TelemetryStatus['reason']>>([
  'none',
  'api_disabled',
  'agent_telemetry_disabled',
  'otel_sdk_disabled',
  'unknown',
]);

function decodeTelemetryStatus(raw: unknown): TelemetryStatus | undefined {
  if (!isRecord(raw) || typeof raw.state !== 'string' || !TELEMETRY_STATES.has(raw.state as TelemetryStatus['state'])) {
    return undefined;
  }
  const reason =
    typeof raw.reason === 'string' && TELEMETRY_REASONS.has(raw.reason as NonNullable<TelemetryStatus['reason']>)
      ? (raw.reason as NonNullable<TelemetryStatus['reason']>)
      : undefined;
  const api = nonEmptyString(raw.api);
  const project = nonEmptyString(raw.project);
  const enableCommand = nonEmptyString(raw.enable_command);
  return {
    state: raw.state as TelemetryStatus['state'],
    ...(reason !== undefined ? { reason } : {}),
    ...(api !== undefined ? { api } : {}),
    ...(project !== undefined ? { project } : {}),
    ...(enableCommand !== undefined ? { enable_command: enableCommand } : {}),
  };
}

const OBSERVABILITY_STATES = new Set<ObservabilityStatus['state']>(['off', 'waiting', 'on']);

function decodeObservabilityStatus(raw: unknown): ObservabilityStatus | undefined {
  if (
    !isRecord(raw) ||
    typeof raw.state !== 'string' ||
    !OBSERVABILITY_STATES.has(raw.state as ObservabilityStatus['state'])
  ) {
    return undefined;
  }
  const backend = nonEmptyString(raw.backend);
  const dataset = nonEmptyString(raw.dataset);
  const reason = nonEmptyString(raw.reason);
  const actionCommand = nonEmptyString(raw.action_command);
  return {
    state: raw.state as ObservabilityStatus['state'],
    ...(backend !== undefined ? { backend } : {}),
    ...(dataset !== undefined ? { dataset } : {}),
    ...(reason !== undefined ? { reason } : {}),
    ...(actionCommand !== undefined ? { action_command: actionCommand } : {}),
  };
}

const TRACE_LOCATION_KINDS = new Set(['cloud_trace', 'bigquery', 'gcs', 'local']);
const TRACE_SOURCES = new Set<TraceListEntry['source']>(['deployed', 'eval', 'local']);

function normalizeTraceStatus(raw: unknown): TraceListEntry['status'] {
  if (raw === 'error' || raw === 'failed') return 'error';
  if (raw === 'ok' || raw === 'succeeded') return 'ok';
  return 'unknown';
}

function decodeTraceListEntry(raw: unknown): TraceListEntry | null {
  if (!isRecord(raw)) return null;
  const id = nonEmptyString(raw.id);
  if (!id) return null;
  const start = typeof raw.start === 'string' ? raw.start : '';
  const source: TraceListEntry['source'] =
    typeof raw.source === 'string' && TRACE_SOURCES.has(raw.source as TraceListEntry['source'])
      ? (raw.source as TraceListEntry['source'])
      : 'deployed';
  const title = trimmedString(raw.title) ?? trimmedString(raw.ask);
  const duration = finiteNumber(raw.duration_ms);
  const steps = finiteNumber(raw.steps);
  const turns = finiteNumber(raw.turns);
  const errors = finiteNumber(raw.errors);
  const inputTokens = finiteNumber(raw.input_tokens);
  const outputTokens = finiteNumber(raw.output_tokens);
  const costUsd = finiteNumber(raw.cost_usd);
  const sessionId = nonEmptyString(raw.session_id);
  const model = nonEmptyString(raw.model);
  const schemaVersion = nonEmptyString(raw.schema_version);
  return {
    id,
    start,
    status: normalizeTraceStatus(raw.status),
    source,
    ...(duration !== undefined && duration >= 0 ? { duration_ms: duration } : {}),
    ...(title !== undefined ? { title } : {}),
    ...(sessionId !== undefined ? { session_id: sessionId } : {}),
    ...(steps !== undefined ? { steps } : {}),
    ...(turns !== undefined ? { turns } : {}),
    ...(errors !== undefined ? { errors } : {}),
    ...(inputTokens !== undefined ? { input_tokens: inputTokens } : {}),
    ...(outputTokens !== undefined ? { output_tokens: outputTokens } : {}),
    ...(costUsd !== undefined ? { cost_usd: costUsd } : {}),
    ...(model !== undefined ? { model } : {}),
    ...(schemaVersion !== undefined ? { schema_version: schemaVersion } : {}),
  };
}

/** Decodes `trace-list/v1` (`GET /api/v1/agents/{agent}/traces`) into a typed `TraceListDoc`. */
export function decodeTraceListDoc(raw: unknown, path: string): TraceListDoc {
  if (!isRecord(raw) || raw.schema !== 'trace-list/v1' || typeof raw.agent !== 'string') {
    badResponse(path, 'trace-list/v1');
  }
  const doc = raw as Record<string, unknown>;
  const traces = (Array.isArray(doc.traces) ? doc.traces : [])
    .map(decodeTraceListEntry)
    .filter((entry): entry is TraceListEntry => entry !== null);
  const rawLocation = isRecord(doc.location) ? doc.location : null;
  const location =
    rawLocation &&
    typeof rawLocation.kind === 'string' &&
    TRACE_LOCATION_KINDS.has(rawLocation.kind) &&
    nonEmptyString(rawLocation.uri)
      ? { kind: rawLocation.kind as NonNullable<TraceListDoc['location']>['kind'], uri: rawLocation.uri as string }
      : undefined;
  const env = typeof doc.env === 'string' ? doc.env : undefined;
  const nextPageToken = nonEmptyString(doc.next_page_token);
  const telemetry = decodeTelemetryStatus(doc.telemetry);
  const observability = decodeObservabilityStatus(doc.observability);
  const notes = Array.isArray(doc.notes) ? stringArray(doc.notes) : undefined;
  return {
    schema: 'trace-list/v1',
    agent: doc.agent as string,
    ...(env !== undefined ? { env } : {}),
    source: nonEmptyString(doc.source) ?? 'cloud_trace',
    content_captured: doc.content_captured === true,
    bigquery_provisioned: doc.bigquery_provisioned === true,
    ...(location ? { location } : {}),
    traces,
    ...(nextPageToken !== undefined ? { next_page_token: nextPageToken } : {}),
    ...(telemetry !== undefined ? { telemetry } : {}),
    ...(observability !== undefined ? { observability } : {}),
    ...(notes !== undefined ? { notes } : {}),
  };
}

const DATASET_FORMATS = new Set<EvalDatasetSummary['format']>(['adk-evalset', 'agents-cli', 'eval-rfc']);

function decodeEvalDatasetSummary(raw: unknown): EvalDatasetSummary | null {
  if (!isRecord(raw)) return null;
  const id = nonEmptyString(raw.id) ?? nonEmptyString(raw.name);
  if (!id) return null;
  const name = nonEmptyString(raw.name) ?? id;
  const format: EvalDatasetSummary['format'] =
    typeof raw.format === 'string' && DATASET_FORMATS.has(raw.format as EvalDatasetSummary['format'])
      ? (raw.format as EvalDatasetSummary['format'])
      : 'agents-cli';
  const caseCount =
    finiteNumber(raw.case_count) ??
    finiteNumber(raw.cases) ??
    (Array.isArray(raw.cases) ? raw.cases.length : 0);
  const aliases = stringArray(raw.aliases).filter(Boolean);
  return {
    id,
    name,
    format,
    path: typeof raw.path === 'string' ? raw.path : '',
    version: typeof raw.version === 'string' ? raw.version : '',
    case_count: caseCount,
    ...(raw.description !== undefined ? { description: typeof raw.description === 'string' ? raw.description : null } : {}),
    tags: stringArray(raw.tags),
    ...(aliases.length ? { aliases } : {}),
    ...(raw.updated_at !== undefined ? { updated_at: typeof raw.updated_at === 'string' ? raw.updated_at : null } : {}),
  };
}

/** Decodes `eval-dataset-list/v1` (`GET /api/v1/agents/{agent}/evals/datasets`). */
export function decodeEvalDatasetListDoc(raw: unknown, path: string): EvalDatasetListDoc {
  if (!isRecord(raw) || raw.schema !== 'eval-dataset-list/v1') {
    badResponse(path, 'eval-dataset-list/v1');
  }
  const doc = raw as Record<string, unknown>;
  const datasets = (Array.isArray(doc.datasets) ? doc.datasets : [])
    .map(decodeEvalDatasetSummary)
    .filter((entry): entry is EvalDatasetSummary => entry !== null);
  return {
    schema: 'eval-dataset-list/v1',
    agent: typeof doc.agent === 'string' ? doc.agent : null,
    datasets,
    notes: stringArray(doc.notes),
  };
}

const REVISION_TARGETS = new Set<NonNullable<RevisionsDoc['target']>>(['agent_runtime', 'cloud_run', 'gke', 'other']);
const REVISION_STATES = new Set<RevisionEntry['state']>(['serving', 'ready', 'pending', 'failed', 'retired', 'unknown']);

function decodeRevisionState(raw: unknown): RevisionEntry['state'] {
  if (typeof raw !== 'string') return 'unknown';
  const lower = raw.toLowerCase();
  if (REVISION_STATES.has(lower as RevisionEntry['state'])) return lower as RevisionEntry['state'];
  if (lower === 'error' || lower === 'not_ready') return 'failed';
  return 'unknown';
}

/** Decodes `revisions/v1` (`GET /api/v1/agents/{agent}/revisions`). */
export function decodeRevisionsDoc(raw: unknown, path: string): RevisionsDoc {
  if (!isRecord(raw) || raw.schema !== 'revisions/v1' || typeof raw.agent !== 'string' || typeof raw.env !== 'string') {
    badResponse(path, 'revisions/v1');
  }
  const doc = raw as Record<string, unknown>;
  const traffic: RevisionTraffic[] = (Array.isArray(doc.traffic) ? doc.traffic : []).flatMap((item): RevisionTraffic[] => {
    if (!isRecord(item)) return [];
    const revision = nonEmptyString(item.revision);
    const percent = finiteNumber(item.percent);
    if (!revision || percent === undefined) return [];
    const tag = nonEmptyString(item.tag);
    return [{ revision, percent, ...(tag !== undefined ? { tag } : {}) }];
  });
  const revisions: RevisionEntry[] = (Array.isArray(doc.revisions) ? doc.revisions : []).flatMap((item): RevisionEntry[] => {
    if (!isRecord(item)) return [];
    const id = nonEmptyString(item.id);
    if (!id) return [];
    const ref = nonEmptyString(item.ref);
    const image = nonEmptyString(item.image);
    const deployedBy = nonEmptyString(item.deployed_by);
    const cpu = nonEmptyString(item.cpu);
    const memory = nonEmptyString(item.memory);
    const minInstances = finiteNumber(item.min_instances);
    const maxInstances = finiteNumber(item.max_instances);
    const concurrency = finiteNumber(item.concurrency);
    const timeout = nonEmptyString(item.timeout);
    const port = finiteNumber(item.port);
    const serviceAccount = nonEmptyString(item.service_account);
    const identityType = nonEmptyString(item.identity_type);
    const ingress = nonEmptyString(item.ingress);
    const framework = nonEmptyString(item.framework);
    const envKeys = Array.isArray(item.env_keys) ? stringArray(item.env_keys).filter(Boolean) : undefined;
    const secretKeys = Array.isArray(item.secret_keys) ? stringArray(item.secret_keys).filter(Boolean) : undefined;
    return [
      {
        id,
        created: typeof item.created === 'string' ? item.created : '',
        state: decodeRevisionState(item.state),
        ...(ref !== undefined ? { ref } : {}),
        ...(image !== undefined ? { image } : {}),
        ...(deployedBy !== undefined ? { deployed_by: deployedBy } : {}),
        ...(cpu !== undefined ? { cpu } : {}),
        ...(memory !== undefined ? { memory } : {}),
        ...(minInstances !== undefined ? { min_instances: minInstances } : {}),
        ...(maxInstances !== undefined ? { max_instances: maxInstances } : {}),
        ...(concurrency !== undefined ? { concurrency } : {}),
        ...(timeout !== undefined ? { timeout } : {}),
        ...(port !== undefined ? { port } : {}),
        ...(serviceAccount !== undefined ? { service_account: serviceAccount } : {}),
        ...(identityType !== undefined ? { identity_type: identityType } : {}),
        ...(ingress !== undefined ? { ingress } : {}),
        ...(framework !== undefined ? { framework } : {}),
        ...(envKeys !== undefined ? { env_keys: envKeys } : {}),
        ...(secretKeys !== undefined ? { secret_keys: secretKeys } : {}),
      },
    ];
  });
  const target =
    typeof doc.target === 'string' && REVISION_TARGETS.has(doc.target as NonNullable<RevisionsDoc['target']>)
      ? (doc.target as NonNullable<RevisionsDoc['target']>)
      : undefined;
  const endpointSource =
    doc.endpoint_source === 'service_uri' || doc.endpoint_source === 'record' ? doc.endpoint_source : undefined;
  const protocols = Array.isArray(doc.protocols)
    ? doc.protocols.filter((p): p is AgentProtocol => p === 'adk' || p === 'a2a')
    : undefined;
  const notes = Array.isArray(doc.notes) ? stringArray(doc.notes) : undefined;
  return {
    schema: 'revisions/v1',
    agent: doc.agent as string,
    env: doc.env as string,
    ...(target !== undefined ? { target } : {}),
    ...(nonEmptyString(doc.resource) !== undefined ? { resource: doc.resource as string } : {}),
    ...(nonEmptyString(doc.endpoint) !== undefined ? { endpoint: doc.endpoint as string } : {}),
    ...(endpointSource !== undefined ? { endpoint_source: endpointSource } : {}),
    ...(protocols !== undefined ? { protocols } : {}),
    ...(nonEmptyString(doc.app_name) !== undefined ? { app_name: doc.app_name as string } : {}),
    ...(nonEmptyString(doc.current) !== undefined ? { current: doc.current as string } : {}),
    traffic,
    revisions,
    ...(notes !== undefined ? { notes } : {}),
  };
}

function decodeLogEntry(raw: unknown, index: number): WireLogEntry {
  if (!isRecord(raw)) {
    return {
      id: `log-${index}`,
      timestamp: new Date(0).toISOString(),
      severity: 'DEFAULT',
      log: 'stdout',
      message: JSON.stringify(raw),
    };
  }
  const rawHttp = isRecord(raw.httpRequest) ? raw.httpRequest : isRecord(raw.http_request) ? raw.http_request : null;
  const latencyMs = rawHttp ? (finiteNumber(rawHttp.latencyMs) ?? finiteNumber(rawHttp.latency_ms)) : undefined;
  const status = rawHttp ? finiteNumber(rawHttp.status) : undefined;
  const method = rawHttp ? nonEmptyString(rawHttp.method) : undefined;
  const reqPath = rawHttp ? nonEmptyString(rawHttp.path) : undefined;
  const httpRequest =
    rawHttp && (method !== undefined || reqPath !== undefined || status !== undefined || latencyMs !== undefined)
      ? {
          ...(method !== undefined ? { method } : {}),
          ...(reqPath !== undefined ? { path: reqPath } : {}),
          ...(status !== undefined ? { status } : {}),
          ...(latencyMs !== undefined ? { latencyMs } : {}),
        }
      : undefined;
  const labels = isRecord(raw.labels)
    ? Object.fromEntries(
        Object.entries(raw.labels).filter((pair): pair is [string, string] => typeof pair[1] === 'string'),
      )
    : undefined;
  const message =
    typeof raw.message === 'string'
      ? raw.message
      : typeof raw.textPayload === 'string'
        ? raw.textPayload
        : JSON.stringify(raw);
  return {
    id: nonEmptyString(raw.id) ?? `log-${index}`,
    timestamp: typeof raw.timestamp === 'string' ? raw.timestamp : new Date(0).toISOString(),
    severity: nonEmptyString(raw.severity) ?? 'DEFAULT',
    log: typeof raw.log === 'string' ? raw.log : 'stdout',
    message,
    ...(typeof raw.revision === 'string' ? { revision: raw.revision } : {}),
    ...(typeof raw.instance === 'string' ? { instance: raw.instance } : {}),
    ...(typeof raw.trace === 'string' ? { trace: raw.trace } : {}),
    ...(httpRequest ? { httpRequest } : {}),
    ...(isRecord(raw.payload) ? { payload: raw.payload } : {}),
    ...(labels && Object.keys(labels).length > 0 ? { labels } : {}),
  };
}

/** Decodes `deployments-logs/v1` (`GET /api/v1/agents/{agent}/logs`), normalizing snake_case/camelCase aliases once. */
export function decodeLogsDoc(raw: unknown, path: string): LogsDoc {
  if (!isRecord(raw) || raw.schema !== 'deployments-logs/v1') {
    badResponse(path, 'deployments-logs/v1');
  }
  const doc = raw as Record<string, unknown>;
  const entries = (Array.isArray(doc.entries) ? doc.entries : []).map(decodeLogEntry);
  const nextPageToken = nonEmptyString(doc.nextPageToken) ?? nonEmptyString(doc.next_page_token);
  const consoleUrl = typeof doc.consoleUrl === 'string' ? doc.consoleUrl : typeof doc.console_url === 'string' ? doc.console_url : undefined;
  const target = doc.target === 'agent_runtime' || doc.target === 'cloud_run' ? doc.target : undefined;
  const telemetry = decodeTelemetryStatus(doc.telemetry);
  const notes = Array.isArray(doc.notes) ? stringArray(doc.notes) : undefined;
  return {
    schema: 'deployments-logs/v1',
    ...(nonEmptyString(doc.project) !== undefined ? { project: doc.project as string } : {}),
    ...(doc.agent !== undefined ? { agent: typeof doc.agent === 'string' ? doc.agent : null } : {}),
    ...(doc.env !== undefined ? { env: typeof doc.env === 'string' ? doc.env : null } : {}),
    ...(target !== undefined ? { target } : {}),
    ...(nonEmptyString(doc.resource) !== undefined ? { resource: doc.resource as string } : {}),
    entries,
    ...(nextPageToken !== undefined ? { nextPageToken } : {}),
    ...(typeof doc.filter === 'string' ? { filter: doc.filter } : {}),
    ...(consoleUrl !== undefined ? { consoleUrl } : {}),
    ...(telemetry !== undefined ? { telemetry } : {}),
    ...(notes !== undefined ? { notes } : {}),
  };
}

/** Decodes an ATIF v1.x or ATIF v2.x trajectory or bundle (`GET /api/v1/agents/{agent}/traces/{id}`). */
export function decodeTrajectoryDoc(raw: unknown, path: string): TrajectoryDoc {
  if (!isRecord(raw) || typeof raw.schema_version !== 'string') {
    badResponse(path, 'an ATIF trajectory');
  }
  const doc = raw as Record<string, unknown>;
  const ver = doc.schema_version as string;
  const v1 = ver.startsWith('ATIF-v1.') && Array.isArray(doc.steps);
  const v2 = ver.startsWith('ATIF-v2.') && (Array.isArray(doc.steps) || Array.isArray(doc.trajectories));
  if (!v1 && !v2) {
    badResponse(path, 'an ATIF trajectory');
  }
  return doc as unknown as TrajectoryDoc;
}

/** Decodes `trace-outline/v1` (`GET /api/v1/agents/{agent}/traces/{id}/outline`). */
export function decodeTraceOutlineDoc(raw: unknown, path: string): TraceOutlineDoc {
  if (!isRecord(raw) || raw.schema !== 'trace-outline/v1' || !Array.isArray(raw.steps)) {
    badResponse(path, 'trace-outline/v1');
  }
  return raw as unknown as TraceOutlineDoc;
}

/** Decodes `trace-steps/v1` (`GET /api/v1/agents/{agent}/traces/{id}/steps/{first}-{last}`). */
export function decodeTraceStepsDoc(raw: unknown, path: string): TraceStepsDoc {
  if (!isRecord(raw) || raw.schema !== 'trace-steps/v1' || !Array.isArray(raw.steps)) {
    badResponse(path, 'trace-steps/v1');
  }
  return raw as unknown as TraceStepsDoc;
}

/** Decodes `eval-dataset-show/v1` (`GET /api/v1/agents/{agent}/evals/datasets/{id}`). */
export function decodeEvalDatasetDoc(raw: unknown, path: string): EvalDatasetDoc {
  if (!isRecord(raw) || raw.schema !== 'eval-dataset-show/v1' || !isRecord(raw.dataset)) {
    badResponse(path, 'eval-dataset-show/v1');
  }
  return raw as unknown as EvalDatasetDoc;
}

/** Decodes `eval-runs-list/v1` (`GET /api/v1/agents/{agent}/evals/runs`). */
export function decodeEvalRunListDoc(raw: unknown, path: string): EvalRunListDoc {
  if (!isRecord(raw) || raw.schema !== 'eval-runs-list/v1' || !Array.isArray(raw.runs)) {
    badResponse(path, 'eval-runs-list/v1');
  }
  return raw as unknown as EvalRunListDoc;
}

/** Decodes `eval-runs-summary/v1` (`GET /api/v1/evals/summary`). */
export function decodeEvalRunSummaryDoc(raw: unknown, path: string): EvalRunSummaryDoc {
  if (!isRecord(raw) || raw.schema !== 'eval-runs-summary/v1' || !Array.isArray(raw.agents)) {
    badResponse(path, 'eval-runs-summary/v1');
  }
  return raw as unknown as EvalRunSummaryDoc;
}

/** Decodes `eval-runs-show/v1` (`GET /api/v1/agents/{agent}/evals/runs/{id}`). */
export function decodeEvalRunDoc(raw: unknown, path: string): EvalRunDoc {
  if (!isRecord(raw) || raw.schema !== 'eval-runs-show/v1' || !isRecord(raw.run) || !Array.isArray(raw.cases)) {
    badResponse(path, 'eval-runs-show/v1');
  }
  return raw as unknown as EvalRunDoc;
}

/** Decodes `eval-trajectory/v1` (`GET /api/v1/agents/{agent}/evals/runs/{id}/trajectories/{trajectory_id}`). */
export function decodeEvalTrajectoryDoc(raw: unknown, path: string): EvalTrajectoryDoc {
  if (!isRecord(raw) || raw.schema !== 'eval-trajectory/v1') {
    badResponse(path, 'eval-trajectory/v1');
  }
  return raw as unknown as EvalTrajectoryDoc;
}

/** Decodes `agent-graph/v1` (`GET /api/v1/agents/{agent}/graph`). */
export function decodeAgentGraphDoc(raw: unknown, path: string): AgentGraphDoc {
  if (
    !isRecord(raw) ||
    raw.schema_version !== 'agent-graph/v1' ||
    typeof raw.app !== 'string' ||
    typeof raw.root_name !== 'string' ||
    (raw.layout !== 'dag' && raw.layout !== 'tree') ||
    typeof raw.entry !== 'string' ||
    !Array.isArray(raw.nodes) ||
    !Array.isArray(raw.edges) ||
    !isRecord(raw.provenance)
  ) {
    badResponse(path, 'agent-graph/v1');
  }
  return raw as unknown as AgentGraphDoc;
}
