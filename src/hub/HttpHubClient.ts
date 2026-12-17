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

// HubClient over HTTP: the agents-cli hub's /api/v1 (`agents-cli hub serve`). A local hub takes no token: the
// browser's own same-origin `Origin` is the check, plus `X-ACC-Client` on reads that start a runtime or run hooks. The
// team instance sits behind IAP.
import { agentOfPath } from '../routes.ts';
import type { AdkEvent, AdkSession } from './adkTypes.ts';
import { clearAgentsListCache } from './agentsList.ts';
import {
  decodeAgentGraphDoc,
  decodeEvalDatasetDoc,
  decodeEvalDatasetListDoc,
  decodeEvalRunDoc,
  decodeEvalRunListDoc,
  decodeEvalRunSummaryDoc,
  decodeEvalTrajectoryDoc,
  decodeLogsDoc,
  decodeRevisionsDoc,
  decodeTraceListDoc,
  decodeTraceOutlineDoc,
  decodeTraceStepsDoc,
  decodeTrajectoryDoc,
} from './decoders.ts';
import {
  HubError,
  type HubClient,
  type ListAgentsOptions,
  type ListSignalsOptions,
  type SetProjectsInput,
} from './HubClient.ts';
import { ReadGate } from './readGate.ts';
import { reportNotSignedIn } from './signInEvents.ts';
import { applyHubCapabilities } from './targets.ts';
import {
  checkRuntimePath,
  getRuntimeDebugTrace,
  getRuntimeAgentCard,
  getRuntimeAppInfo,
  getRuntimeSession,
  listRuntimeApps,
  listRuntimeSessions,
  runRuntimeSse,
  runtimeBase,
  targetOf,
  type RuntimeClient,
  type RuntimeTarget,
  type RuntimeMethod,
  type RuntimeRequestInit,
} from './runtime.ts';
import type {
  A2aAgentCard,
  AgentActionQuery,
  AgentActionResult,
  AgentActionsDoc,
  AgentGraphDoc,
  AgentGraphQuery,
  AgentPanelQuery,
  AgentPanelsDoc,
  ExtensionPanelsDoc,
  StartActionJobBody,
  MetricsDoc,
  MetricsWindow,
  AppInfo,
  AgentRow,
  AgentTabsDoc,
  AgentsList,
  CommandDoc,
  DeploymentMetricsDoc,
  EvalDatasetDoc,
  EvalDatasetListDoc,
  EvalMetricListDoc,
  EvalRunDoc,
  EvalTrajectoryDoc,
  EvalAnnotateDoc,
  EvalLabelInput,
  EvalLabelsListDoc,
  EvalLabelsQuery,
  EvalRunListDoc,
  EvalExperimentInput,
  EvalExperimentListDoc,
  EvalExperimentDeleteDoc,
  EvalExperimentRecord,
  EvalExperimentUpdateInput,
  CreateEvalDatasetInput,
  EvalDatasetCreateDoc,
  AddEvalDatasetCaseInput,
  EvalDatasetAddCaseDoc,
  EvalDatasetRemoveCaseDoc,
  EvalRunSummaryDoc,
  ExtensionBindingsDoc,
  ExtensionBindingsQuery,
  ExtensionListDoc,
  ExtensionSettingsDoc,
  ExtensionSettingsQuery,
  ExtensionSettingWrite,
  ExtensionStatusDoc,
  ExtensionStatusQuery,
  FleetMetricsDoc,
  FleetMetricsQuery,
  HubErrorBody,
  HubInfo,
  HubProjects,
  HubSession,
  JobCancelled,
  JobEvent,
  JobStarted,
  LiveQuery,
  LiveSocket,
  LogsDoc,
  LogsListQuery,
  ReadQuery,
  SecurityIncident,
  SecurityIncidentsDoc,
  SignalDetailDoc,
  SignalDetailQuery,
  SignalRecord,
  SignalsDoc,
  SignalsQuery,
  SignalStateUpdate,
  SourceCatalogDoc,
  SourceCatalogQuery,
  SourceQueryDoc,
  SourceQueryParams,
  SourcesQuery,
  SourceStatusDoc,
  StarterPromptsDoc,
  StartDeployOptions,
  StartEvalRunOptions,
  TabQuery,
  TabStartDoc,
  RevisionsDoc,
  RuntimeRunRequest,
  TraceListDoc,
  TraceSeriesDoc,
  TraceOutlineDoc,
  TraceStepsDoc,
  TracesListQuery,
  TrajectoryDoc,
} from './types.ts';

/** True for a deploy or hub add job (whose completion changes the agents list). */
export function isDeployOrHubAddJob(id: string, event?: Record<string, unknown>): boolean {
  if (event && (event.operation === 'deploy' || event.operation === 'hub-add' || event.operation === 'add')) {
    return true;
  }
  return /^(deploy|hub[-_]?add|add)(?:[-_]|$)/i.test(id);
}

export const DEFAULT_HUB_BASE_URL = '/api/v1';
export const ACC_CLIENT_HEADER = 'X-ACC-Client';
/** What the hub answers on a live socket (`hub/runtime/live.py`). */
const LIVE_SUBPROTOCOL = 'acc.live';

/** Trace series reads in flight at once: a page asks for one per agent and window, and each starts a command on the hub. */
export const TRACE_SERIES_MAX_IN_FLIGHT = 4;
/** Per-agent trace-list reads in flight at once on Fleet Traces so a burst never stampedes Cloud Trace quota. */
const TRACE_LIST_MAX_IN_FLIGHT = 3;
/** How long trace series reads pause after a 429 that names no time. */
export const RATE_LIMIT_BACKOFF_MS = 5000;
/** The longest they pause, whatever a 429's `Retry-After` asks: a page's Key metrics wait on them. */
export const RETRY_AFTER_MAX_MS = 60_000;

type Fetch = typeof fetch;

interface RequestOptions {
  method?: RuntimeMethod;
  body?: unknown;
  signal?: AbortSignal;
  parse?: (text: string) => unknown;
  /** A runtime call: a FastAPI `{"detail"}` error body is the runtime's own error. */
  runtime?: boolean;
}

/** One server-sent event: its `id:` (when sent) and its `data:` lines joined. */
interface SseMessage {
  id?: string;
  data: string;
}

const enc = encodeURIComponent;

/** How long a 429 asks the caller to wait: its `Retry-After` header (seconds), else the body's `retry_after_ms`, capped at `RETRY_AFTER_MAX_MS`, else `RATE_LIMIT_BACKOFF_MS`. */
function retryAfterMs(response: Response, bodyRetryMs?: unknown): number {
  const seconds = Number(response.headers.get('Retry-After'));
  if (Number.isFinite(seconds) && seconds > 0) return Math.min(seconds * 1000, RETRY_AFTER_MAX_MS);
  const bodyMs = Number(bodyRetryMs);
  if (Number.isFinite(bodyMs) && bodyMs > 0) return Math.min(bodyMs, RETRY_AFTER_MAX_MS);
  return RATE_LIMIT_BACKOFF_MS;
}

const isErrorBody = (body: unknown): body is HubErrorBody =>
  typeof (body as HubErrorBody | null)?.error?.code === 'string' && typeof (body as HubErrorBody).error.message === 'string';

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

const VALID_METRIC_BASIS_KINDS = new Set(['measured', 'estimated', 'reported', 'unmeasured']);

function isValidMetricBasis(basis: unknown): boolean {
  if (!isRecord(basis)) return false;
  return (
    typeof basis.kind === 'string' &&
    VALID_METRIC_BASIS_KINDS.has(basis.kind) &&
    typeof basis.source === 'string' &&
    basis.source.trim().length > 0
  );
}

/** Plain-text / non-JSON error body fallback shared by JSON and SSE requests. */
function nonJsonError(response: Response, text: string, label: string, runtime = false): HubError {
  // The front end's own 429 is plain text; runtime errors may also carry plain-text diagnostics (skip HTML error pages).
  const details = response.status === 429 ? { retry_after_ms: retryAfterMs(response) } : undefined;
  const trimmed = text.trim();
  const snippet = !response.ok && runtime && trimmed && !trimmed.startsWith('<') ? `: ${trimmed.slice(0, 240)}` : '';
  return new HubError(
    `${label} returned HTTP ${response.status}${snippet || ' without JSON'}`,
    response.status,
    snippet ? 'runtime_error' : 'bad_response',
    details,
  );
}

/** The hub's own error shape, else (on runtime calls) the runtime's FastAPI `{"detail": ...}`, else a bare status. */
function errorFrom(body: unknown, status: number, label: string, runtime = false): HubError {
  if (isErrorBody(body)) {
    const { code, message, ...details } = body.error;
    // An action's refusal carries the extension's own result beside `error`.
    const result = (body as unknown as Record<string, unknown>).result;
    return new HubError(message, status, code, result === undefined ? details : { ...details, result });
  }
  // Google API / Agent Runtime error shape: `{"error": {"code": 400, "message": "...", "status": "INVALID_ARGUMENT"}}`.
  if (runtime && isRecord(body) && isRecord(body.error) && typeof body.error.message === 'string') {
    const code = typeof body.error.status === 'string' && body.error.status ? body.error.status : 'runtime_error';
    return new HubError(body.error.message, status, code);
  }
  if (runtime && isRecord(body) && body.detail !== undefined) {
    const detail = typeof body.detail === 'string' ? body.detail : JSON.stringify(body.detail);
    return new HubError(detail, status, 'runtime_error');
  }
  return new HubError(`${label} returned HTTP ${status}`, status, 'bad_response');
}

/** `?key=value&...` for the defined entries of `query`, or an empty string. */
function queryString(
  query:
    | ReadQuery
    | AgentGraphQuery
    | TabQuery
    | AgentActionQuery
    | AgentPanelQuery
    | ExtensionStatusQuery
    | ExtensionBindingsQuery
    | ExtensionSettingsQuery
    | FleetMetricsQuery
    | SignalsQuery
    | SourcesQuery = {},
): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value == null || value === '') continue;
    if (Array.isArray(value)) {
      for (const item of value) {
        if (item != null && item !== '') params.append(key, String(item));
      }
    } else {
      params.set(key, String(value));
    }
  }
  const text = params.toString();
  return text ? `?${text}` : '';
}

/**
 * `path` with the page's `?repo=` added on a local agent route (the local runtime proxy too, not a deployed env's) of the
 * page's own agent (`#/agents/<app>`): the URL holds `repo` only when two local repos share the agent's name, and the hub
 * then picks that repo. `hash` is the page's `location.hash`: a hash route's path and query sit after the `#`.
 */
export function withPageRepo(path: string, hash: string): string {
  const match = /^\/agents\/([^/?]+)\/(?!envs\/)/.exec(path);
  const [route = '', search = ''] = hash.replace(/^#/, '').split('?');
  const repo = new URLSearchParams(search).get('repo');
  if (!match || !repo || agentOfPath(route) !== decodeURIComponent(match[1]) || /[?&]repo=/.test(path)) return path;
  return withRepo(path, repo);
}

const withQueryParam = (path: string, key: string, value: string): string =>
  `${path}${path.includes('?') ? '&' : '?'}${key}=${enc(value)}`;

const withRepo = (path: string, repo: string): string => withQueryParam(path, 'repo', repo);

/** Attach a local runtime target's `?repo=` or a deployed unlisted target's `?resource=`. */
const withTargetRepo = (target: RuntimeTarget, path: string): string => {
  const { env, repo, resource } = targetOf(target);
  if (repo && !env) return withRepo(path, repo);
  if (resource && env) return withQueryParam(path, 'resource', resource);
  return path;
};

function parseSse(chunk: string): SseMessage | null {
  let id: string | undefined;
  const data: string[] = [];
  for (const line of chunk.split('\n')) {
    if (line.startsWith('data:')) data.push(line.slice(5).trimStart());
    else if (line.startsWith('id:')) id = line.slice(3).trim();
  }
  return data.length ? { id, data: data.join('\n') } : null;
}

const queryOf = (query: string[]): string => (query.length ? `?${query.join('&')}` : '');

export class HttpHubClient implements HubClient {
  readonly transport = 'http' as const;
  readonly supportsSignalsStream = true;
  private readonly seriesGate = new ReadGate(TRACE_SERIES_MAX_IN_FLIGHT);
  private readonly traceListGate = new ReadGate(TRACE_LIST_MAX_IN_FLIGHT);
  private readonly agentMetricsGate = new ReadGate(TRACE_SERIES_MAX_IN_FLIGHT);
  private readonly inFlightGets = new Map<string, { promise: Promise<unknown>; callers: number; abort: () => void }>();

  constructor(
    private readonly baseUrl: string = DEFAULT_HUB_BASE_URL,
    private readonly fetchImpl: Fetch = (input: RequestInfo | URL, init?: RequestInit) => fetch(input, init),
  ) {}

  /** The origin this client talks to, for keying what the browser keeps per hub. */
  get origin(): string {
    return new URL(this.baseUrl, window.location.href).origin;
  }

  async getInfo(signal?: AbortSignal): Promise<HubInfo> {
    const info = (await this.json('/info', { signal })) as HubInfo | null;
    if (info?.schema !== 'hub-info/v1' || typeof info.contract_version !== 'string' || !isRecord(info.cli)) {
      throw new HubError('GET /info did not return hub-info/v1', 200, 'bad_response');
    }
    applyHubCapabilities(info);
    return info;
  }

  async listAgents(options?: ListAgentsOptions | AbortSignal, signal?: AbortSignal): Promise<AgentsList> {
    const opts: ListAgentsOptions = options instanceof AbortSignal ? { signal: options } : (options ?? {});
    const sig = signal ?? opts.signal;
    const streamed = !!opts.onRows && opts.extensions !== false && !opts.unlisted;
    const query = [
      ...(opts.all ? ['all=1'] : []),
      ...(opts.extensions === false ? ['extensions=0'] : []),
      ...(opts.unlisted ? ['unlisted=1'] : []),
      ...(opts.lifecycle ? ['lifecycle=1'] : []),
      ...(opts.refresh ? ['refresh=1'] : []),
      ...(streamed ? ['stream=1'] : []),
    ];
    const path = `/agents${queryOf(query)}`;
    const body = streamed ? await this.agentsStream(path, opts.onRows!, sig) : await this.json(path, { signal: sig });
    if ((body as AgentsList | null)?.schema !== 'agents-list/v1' || !Array.isArray((body as AgentsList).rows)) {
      throw new HubError(`GET ${path} did not return agents-list/v1`, 200, 'bad_response');
    }
    return body as AgentsList;
  }

  /**
   * `GET /agents?stream=1` (agents-list-events/v1): `onRows` gets each `rows` line's rows (every row so far, a snapshot,
   * never a delta), and the `result` line's document is the answer. A hub that answers with one JSON document (an older
   * hub, a cached answer) is read as before.
   */
  private async agentsStream(path: string, onRows: NonNullable<ListAgentsOptions['onRows']>, signal?: AbortSignal): Promise<unknown> {
    const label = `GET ${path}`;
    const response = await this.send(path, 'application/x-ndjson, application/json', { signal });
    if (!response.ok || !/ndjson/i.test(response.headers.get('content-type') ?? '')) {
      const text = await response.text().catch(() => '');
      let body: unknown;
      try {
        body = text ? JSON.parse(text) : undefined;
      } catch {
        throw new HubError(`${label} returned HTTP ${response.status} without JSON`, response.status, 'bad_response');
      }
      if (!response.ok) {
        const error = errorFrom(body, response.status, label);
        if (response.status === 429) error.details.retry_after_ms = retryAfterMs(response, error.details.retry_after_ms);
        if (error.status === 401 && error.code === 'not_signed_in') reportNotSignedIn();
        throw error;
      }
      return body;
    }
    let result: unknown;
    for await (const line of ndjsonLines(response)) {
      let event: Record<string, unknown>;
      try {
        event = JSON.parse(line) as Record<string, unknown>;
      } catch {
        throw new HubError(`${label} sent a line that is not JSON`, response.status, 'bad_response');
      }
      if (event.type === 'rows' && Array.isArray(event.rows)) {
        onRows(event.rows as AgentRow[], {
          source: String(event.source ?? ''),
          status: event.status === 'error' ? 'error' : 'ok',
          notes: Array.isArray(event.notes) ? (event.notes as string[]) : [],
        });
      } else if (event.type === 'result') {
        result = event.result;
      } else if (event.type === 'error') {
        throw new HubError(`${label} failed: ${String(event.message ?? '')}`, 502, 'command_failed');
      }
      // Any other type is a later version's: skipped.
    }
    if (result === undefined) throw new HubError(`${label} ended without a result`, response.status, 'bad_response');
    return result;
  }

  async listProjects(query: string, signal?: AbortSignal): Promise<HubProjects> {
    const q = query.trim();
    const body = await this.json(`/projects?limit=20${q ? `&query=${enc(q)}` : ''}`, { signal });
    const doc = body as HubProjects | null;
    if (doc?.schema !== 'hub-projects/v1' || !Array.isArray(doc.projects)) {
      throw new HubError('GET /projects did not return hub-projects/v1', 200, 'bad_response');
    }
    return doc;
  }
  async setProject(project: string, signal?: AbortSignal): Promise<HubSession> {
    const body = await this.json('/settings/project', { method: 'PUT', body: { project }, signal });
    const session = body as HubSession | null;
    if (session?.schema !== 'hub-session/v1') throw new HubError('PUT /settings/project did not return hub-session/v1', 200, 'bad_response');
    return session;
  }
  async setProjects(input: SetProjectsInput, signal?: AbortSignal): Promise<HubSession> {
    const bodyPayload: Record<string, string[]> = {};
    if (input.projects !== undefined) bodyPayload.projects = input.projects;
    if (input.pinnedProjects !== undefined) bodyPayload.pinned_projects = input.pinnedProjects;
    const body = await this.json('/settings/projects', { method: 'PUT', body: bodyPayload, signal });
    const session = body as HubSession | null;
    if (session?.schema !== 'hub-session/v1') throw new HubError('PUT /settings/projects did not return hub-session/v1', 200, 'bad_response');
    return session;
  }
  async setOnboarding(signal?: AbortSignal): Promise<void> {
    await this.json('/settings/onboarding', { method: 'PUT', body: { onboarded: true }, signal });
  }
  async clearOnboarding(signal?: AbortSignal): Promise<void> {
    await this.json('/settings/onboarding', { method: 'DELETE', signal });
  }
  async getSession(signal?: AbortSignal, options?: { refresh?: boolean }): Promise<HubSession> {
    const body = await this.json(options?.refresh ? '/session?refresh=1' : '/session', { signal });
    const session = body as HubSession | null;
    if (session?.schema !== 'hub-session/v1' || typeof session.signed_in !== 'boolean' || typeof session.capabilities?.cloud_writes !== 'boolean') {
      throw new HubError('GET /session did not return hub-session/v1', 200, 'bad_response');
    }
    return session;
  }

  async searchAgents(query: string, signal?: AbortSignal): Promise<AgentsList> {
    const path = `/agents/search${queryOf([`q=${enc(query)}`])}`;
    const body = (await this.json(path, { signal })) as AgentsList | null;
    if (body?.schema !== 'agents-list/v1' || !Array.isArray(body.rows)) {
      throw new HubError('GET /agents/search did not return agents-list/v1', 200, 'bad_response');
    }
    return body;
  }

  async listRevisions(agent: string, query?: ReadQuery, signal?: AbortSignal): Promise<RevisionsDoc> {
    const path = `/agents/${enc(agent)}/revisions${queryString(query)}`;
    return decodeRevisionsDoc(await this.json(path, { signal }), path);
  }

  async getAgentGraph(agent: string, query?: AgentGraphQuery, signal?: AbortSignal): Promise<AgentGraphDoc> {
    const path = `/agents/${enc(agent)}/graph${queryString(query)}`;
    return decodeAgentGraphDoc(await this.json(path, { signal }), path);
  }

  listTraces(agent: string, query?: TracesListQuery, signal?: AbortSignal): Promise<TraceListDoc> {
    const { priority, ...wireQuery } = query ?? {};
    const path = `/agents/${enc(agent)}/traces${queryString(wireQuery)}`;
    return this.traceListGate.run(
      async () => {
        try {
          return decodeTraceListDoc(await this.json(path, { signal }), path);
        } catch (err) {
          if (err instanceof HubError && err.status === 429) {
            this.traceListGate.pauseFor(Number(err.details.retry_after_ms) || RATE_LIMIT_BACKOFF_MS);
          }
          throw err;
        }
      },
      signal,
      // Unflagged interactive callers jump ahead of Fleet Traces background rows (`priority: false`).
      { priority: priority ?? true },
    );
  }

  async getTraceSeries(agent: string, query?: ReadQuery, signal?: AbortSignal): Promise<TraceSeriesDoc> {
    const path = `/agents/${enc(agent)}/traces/series${queryString(query)}`;
    const doc = await this.seriesGate.run(async () => {
      try {
        return await this.read<TraceSeriesDoc>(path, 'trace-series/v1', signal);
      } catch (err) {
        // The front end has no room: the reads still waiting hold off as long as it asks, and this one is not retried.
        if (err instanceof HubError && err.status === 429) this.seriesGate.pauseFor(Number(err.details.retry_after_ms) || RATE_LIMIT_BACKOFF_MS);
        throw err;
      }
    }, signal);
    if (!Array.isArray(doc.buckets)) throw new HubError(`GET ${path} did not return trace-series/v1`, 200, 'bad_response');
    return doc;
  }

  async getTrace(agent: string, id: string, query?: ReadQuery, signal?: AbortSignal): Promise<TrajectoryDoc> {
    const path = `/agents/${enc(agent)}/traces/${enc(id)}${queryString(query)}`;
    return decodeTrajectoryDoc(await this.json(path, { signal }), path);
  }

  async getTraceOutline(agent: string, id: string, query?: ReadQuery, signal?: AbortSignal): Promise<TraceOutlineDoc> {
    const path = `/agents/${enc(agent)}/traces/${enc(id)}/outline${queryString(query)}`;
    return decodeTraceOutlineDoc(await this.json(path, { signal }), path);
  }

  async getTraceSteps(agent: string, id: string, first: number, last: number, query?: ReadQuery, signal?: AbortSignal): Promise<TraceStepsDoc> {
    const path = `/agents/${enc(agent)}/traces/${enc(id)}/steps/${first}-${last}${queryString(query)}`;
    return decodeTraceStepsDoc(await this.json(path, { signal }), path);
  }

  async listLogs(agent: string, query?: LogsListQuery, signal?: AbortSignal): Promise<LogsDoc> {
    const path = `/agents/${enc(agent)}/logs${queryString(query)}`;
    return decodeLogsDoc(await this.json(path, { signal }), path);
  }

  /**
   * Maps active `class: 'threat'` security incidents for the agent from `/api/v1/signals?view=all`
   * (sharing the 30 s fleet-wide cache with Key metrics and Manager Home).
   */
  async listSecurityIncidents(agent: string, query?: ReadQuery, signal?: AbortSignal): Promise<SecurityIncidentsDoc> {
    const signalsDoc = await this.listSignals(
      {
        view: 'all',
        ...(query?.project ? { project: query.project } : {}),
        ...(query?.catalog_project ? { catalog_project: query.catalog_project } : {}),
      },
      signal,
    );
    const targetEnv = query?.env ?? null;
    const incidents = signalsDoc.signals
      .filter(
        (s) =>
          s.agent === agent &&
          s.category === 'security' &&
          s.class === 'threat' &&
          (s.state === 'open' || s.state === 'acknowledged') &&
          (!targetEnv || !s.env || s.env === targetEnv),
      )
      .map((s) => signalToSecurityIncident(s, targetEnv));
    const hasReadyIncidentSource = signalsDoc.sources.some(
      (s) => SECURITY_INCIDENT_SOURCES.has(s.source) && s.status === 'ready',
    );
    return {
      schema: 'security-incidents/v1',
      agent,
      env: targetEnv,
      reported: hasReadyIncidentSource || incidents.length > 0,
      incidents,
    };
  }

  async getAgentMetrics(agent: string, query?: ReadQuery, signal?: AbortSignal): Promise<DeploymentMetricsDoc> {
    const path = `/agents/${enc(agent)}/metrics${queryString(query)}`;
    const doc = await this.agentMetricsGate.run(async () => {
      try {
        return await this.read<DeploymentMetricsDoc>(path, 'deployment-metrics/v1', signal);
      } catch (err) {
        if (err instanceof HubError && err.status === 429) {
          this.agentMetricsGate.pauseFor(Number(err.details.retry_after_ms) || RATE_LIMIT_BACKOFF_MS);
        }
        throw err;
      }
    }, signal);
    if (!Array.isArray(doc.summaries) || !Array.isArray(doc.charts)) {
      throw new HubError(`GET ${path} did not return deployment-metrics/v1`, 200, 'bad_response');
    }
    return doc;
  }

  /** No hub route reads example prompts yet, so nothing is called. */
  async listStarterPrompts(agent: string): Promise<StarterPromptsDoc> {
    return { schema: 'starter-prompts/v1', agent, reported: false, prompts: [] };
  }

  async listEvalDatasets(agent: string, signal?: AbortSignal): Promise<EvalDatasetListDoc> {
    const path = `/agents/${enc(agent)}/evals/datasets`;
    return decodeEvalDatasetListDoc(await this.json(path, { signal }), path);
  }

  async getEvalDataset(agent: string, id: string, signal?: AbortSignal): Promise<EvalDatasetDoc> {
    const path = `/agents/${enc(agent)}/evals/datasets/${enc(id)}`;
    return decodeEvalDatasetDoc(await this.json(path, { signal }), path);
  }

  async listEvalRuns(agent: string, query?: ReadQuery, signal?: AbortSignal): Promise<EvalRunListDoc> {
    const { refresh, ...rest } = query ?? {};
    const text = queryString(rest);
    // `refresh=1` reads past the hub's cache, as `getMetrics` asks.
    const suffix = refresh ? `${text}${text ? '&' : '?'}refresh=1` : text;
    const path = `/agents/${enc(agent)}/evals/runs${suffix}`;
    return decodeEvalRunListDoc(await this.json(path, { signal }), path);
  }

  // ─── Saved experiments ───
  listEvalExperiments(agent: string, signal?: AbortSignal): Promise<EvalExperimentListDoc> {
    return this.read(`/agents/${enc(agent)}/evals/experiments`, 'eval-experiments-list/v1', signal);
  }

  async getEvalExperiment(agent: string, experimentId: string, signal?: AbortSignal): Promise<EvalExperimentRecord> {
    const path = `/agents/${enc(agent)}/evals/experiments/${enc(experimentId)}`;
    const doc = (await this.json(path, { signal })) as (EvalExperimentRecord & { schema?: string }) | null;
    if (doc?.schema !== 'eval-experiment/v1' || typeof doc.experiment_id !== 'string' || !Array.isArray(doc.run_ids)) {
      throw new HubError(`GET ${path} did not return eval-experiment/v1`, 200, 'bad_response');
    }
    return doc;
  }

  canSaveEvalExperiment(): boolean {
    return true;
  }

  async createEvalDataset(agent: string, input: CreateEvalDatasetInput, signal?: AbortSignal): Promise<EvalDatasetCreateDoc> {
    const path = `/agents/${enc(agent)}/evals/datasets`;
    const body: Record<string, unknown> = { dataset_id: input.dataset_id };
    if (input.format !== undefined) body.format = input.format;
    if (input.name !== undefined) body.name = input.name;
    if (input.description !== undefined) body.description = input.description;
    if (input.overwrite !== undefined) body.overwrite = input.overwrite;
    const doc = (await this.json(path, { method: 'POST', body, signal })) as (EvalDatasetCreateDoc & { schema?: string }) | null;
    if (doc?.schema !== 'eval-dataset-create/v1' || !doc.dataset?.id) {
      throw new HubError(`POST ${path} did not return eval-dataset-create/v1`, 201, 'bad_response');
    }
    return doc;
  }

  async addEvalDatasetCase(
    agent: string,
    datasetId: string,
    input: AddEvalDatasetCaseInput,
    signal?: AbortSignal,
  ): Promise<EvalDatasetAddCaseDoc> {
    const path = `/agents/${enc(agent)}/evals/datasets/${enc(datasetId)}/cases`;
    const body: Record<string, unknown> = {};
    if (input.session_id !== undefined) body.session_id = input.session_id;
    if (input.session_data !== undefined) body.session_data = input.session_data;
    if (input.prompt !== undefined) body.prompt = input.prompt;
    if (input.expected_response !== undefined) body.expected_response = input.expected_response;
    if (input.user_id !== undefined) body.user_id = input.user_id;
    if (input.app_name !== undefined) body.app_name = input.app_name;
    if (input.case_id !== undefined) body.case_id = input.case_id;
    if (input.turns !== undefined) body.turns = input.turns;
    if (input.tags !== undefined) body.tags = input.tags;
    if (input.create !== undefined) body.create = input.create;
    if (input.format !== undefined) body.format = input.format;
    if (input.overwrite !== undefined) body.overwrite = input.overwrite;
    const doc = (await this.json(path, { method: 'POST', body, signal })) as (EvalDatasetAddCaseDoc & { schema?: string }) | null;
    if (doc?.schema !== 'eval-dataset-add-case/v1' || !doc.dataset?.id || !doc.case?.eval_case_id) {
      throw new HubError(`POST ${path} did not return eval-dataset-add-case/v1`, 201, 'bad_response');
    }
    return doc;
  }

  async removeEvalDatasetCase(
    agent: string,
    datasetId: string,
    caseId: string,
    signal?: AbortSignal,
  ): Promise<EvalDatasetRemoveCaseDoc> {
    const path = `/agents/${enc(agent)}/evals/datasets/${enc(datasetId)}/cases/${enc(caseId)}`;
    const doc = (await this.json(path, { method: 'DELETE', signal })) as (EvalDatasetRemoveCaseDoc & { schema?: string }) | null;
    if (doc?.schema !== 'eval-dataset-remove-case/v1' || typeof doc.removed_case_id !== 'string') {
      throw new HubError(`DELETE ${path} did not return eval-dataset-remove-case/v1`, 200, 'bad_response');
    }
    return doc;
  }

  async saveEvalExperiment(agent: string, input: EvalExperimentInput, signal?: AbortSignal): Promise<EvalExperimentRecord> {
    const path = `/agents/${enc(agent)}/evals/experiments`;
    const body: Record<string, unknown> = {
      display_name: input.display_name,
      run_ids: input.run_ids,
    };
    if (input.baseline_run_id !== undefined) body.baseline_run_id = input.baseline_run_id;
    if (input.force !== undefined) body.force = input.force;
    const doc = (await this.json(path, { method: 'POST', body, signal })) as (EvalExperimentRecord & { schema?: string }) | null;
    if (doc?.schema !== 'eval-experiment/v1' || typeof doc.experiment_id !== 'string' || !Array.isArray(doc.run_ids)) {
      throw new HubError(`POST ${path} did not return eval-experiment/v1`, 201, 'bad_response');
    }
    return doc;
  }

  async updateEvalExperiment(agent: string, experimentId: string, input: EvalExperimentUpdateInput, signal?: AbortSignal): Promise<EvalExperimentRecord> {
    const path = `/agents/${enc(agent)}/evals/experiments/${enc(experimentId)}`;
    const body: Record<string, unknown> = {};
    if (input.display_name !== undefined) body.display_name = input.display_name;
    if (input.description !== undefined) body.description = input.description;
    if (input.run_ids !== undefined) body.run_ids = input.run_ids;
    if (input.baseline_run_id !== undefined) body.baseline_run_id = input.baseline_run_id;
    const doc = (await this.json(path, { method: 'PATCH', body, signal })) as (EvalExperimentRecord & { schema?: string }) | null;
    if (doc?.schema !== 'eval-experiment/v1' || typeof doc.experiment_id !== 'string' || !Array.isArray(doc.run_ids)) {
      throw new HubError(`PATCH ${path} did not return eval-experiment/v1`, 200, 'bad_response');
    }
    return doc;
  }

  async deleteEvalExperiment(agent: string, experimentId: string, signal?: AbortSignal): Promise<EvalExperimentDeleteDoc> {
    const path = `/agents/${enc(agent)}/evals/experiments/${enc(experimentId)}`;
    const doc = (await this.json(path, { method: 'DELETE', signal })) as (EvalExperimentDeleteDoc & { schema?: string }) | null;
    if (doc?.schema !== 'eval-experiment-delete/v1' || typeof doc.experiment_id !== 'string' || doc.deleted !== true) {
      throw new HubError(`DELETE ${path} did not return eval-experiment-delete/v1`, 200, 'bad_response');
    }
    return doc;
  }
  // ─── end saved experiments ───

  async summarizeEvalRuns(agents: readonly string[], signal?: AbortSignal): Promise<EvalRunSummaryDoc> {
    const params = new URLSearchParams();
    for (const agent of agents) params.append('agent', agent);
    const path = `/evals/summary?${params.toString()}`;
    return decodeEvalRunSummaryDoc(await this.json(path, { signal }), path);
  }

  async getEvalRun(agent: string, runId: string, query?: ReadQuery, signal?: AbortSignal): Promise<EvalRunDoc> {
    const path = `/agents/${enc(agent)}/evals/runs/${enc(runId)}${queryString(query)}`;
    return decodeEvalRunDoc(await this.json(path, { signal }), path);
  }

  async getEvalTrajectory(agent: string, runId: string, trajectoryId: string, query?: ReadQuery, signal?: AbortSignal): Promise<EvalTrajectoryDoc> {
    const path = `/agents/${enc(agent)}/evals/runs/${enc(runId)}/trajectories/${enc(trajectoryId)}${queryString(query)}`;
    return decodeEvalTrajectoryDoc(await this.json(path, { signal }), path);
  }

  async listEvalLabels(agent: string, runId: string, query?: EvalLabelsQuery, signal?: AbortSignal): Promise<EvalLabelsListDoc> {
    const params = new URLSearchParams();
    if (query?.case) params.set('case', query.case);
    if (query?.trial !== undefined) params.set('trial', String(query.trial));
    if (query?.include_superseded) params.set('include_superseded', '1');
    if (query?.project) params.set('project', query.project);
    if (query?.catalog_project) params.set('catalog_project', query.catalog_project);
    if (query?.refresh) params.set('refresh', '1');
    const qs = params.toString();
    const path = `/agents/${enc(agent)}/evals/runs/${enc(runId)}/labels${qs ? `?${qs}` : ''}`;
    const doc = await this.read<EvalLabelsListDoc>(path, 'eval-labels-list/v1', signal);
    if (!Array.isArray(doc.labels)) {
      throw new HubError(`GET ${path} did not return eval-labels-list/v1`, 200, 'bad_response');
    }
    return doc;
  }

  canCreateEvalLabel(): boolean {
    return true;
  }

  async createEvalLabel(agent: string, runId: string, input: EvalLabelInput, signal?: AbortSignal): Promise<EvalAnnotateDoc> {
    const path = `/agents/${enc(agent)}/evals/runs/${enc(runId)}/labels`;
    const body: Record<string, unknown> = { case_id: input.case_id };
    if (input.trial_index !== undefined) body.trial_index = input.trial_index;
    if (input.metric !== undefined) body.metric = input.metric;
    if (input.key !== undefined) body.key = input.key;
    if (input.score !== undefined) body.score = input.score;
    if (input.verdict !== undefined) body.verdict = input.verdict;
    if (input.reason !== undefined) body.reason = input.reason;
    if (input.tags !== undefined && input.tags.length > 0) body.tags = input.tags;
    if (input.step_number !== undefined) body.step_number = input.step_number;
    if (input.step_number_end !== undefined) body.step_number_end = input.step_number_end;
    if (input.action_id !== undefined) body.action_id = input.action_id;
    if (input.child_trajectory_id !== undefined) body.child_trajectory_id = input.child_trajectory_id;
    if (input.supersedes !== undefined) body.supersedes = input.supersedes;
    if (input.reviewer !== undefined) body.reviewer = input.reviewer;
    if (input.role !== undefined) body.role = input.role;
    if (input.blind !== undefined) body.blind = input.blind;
    if (input.project !== undefined) body.project = input.project;
    if (input.catalog_project !== undefined) body.catalog_project = input.catalog_project;
    if (input.no_publish !== undefined) body.no_publish = input.no_publish;
    const doc = (await this.json(path, { method: 'POST', body, signal })) as EvalAnnotateDoc | null;
    if (doc?.schema !== 'eval-annotate/v1' || !doc.label || typeof doc.label.annotation_id !== 'string') {
      throw new HubError(`POST ${path} did not return eval-annotate/v1`, 201, 'bad_response');
    }
    return doc;
  }

  listExtensions(signal?: AbortSignal): Promise<ExtensionListDoc> {
    return this.read('/extensions', 'extension-list/v1', signal);
  }

  async getExtensionStatus(extension: string, query?: ExtensionStatusQuery, signal?: AbortSignal): Promise<ExtensionStatusDoc> {
    const path = `/extensions/${enc(extension)}/status${queryString(query)}`;
    const doc = await this.read<ExtensionStatusDoc>(path, 'extension-status/v1', signal);
    if (!Array.isArray(doc.items)) throw new HubError(`GET ${path} did not return extension-status/v1`, 200, 'bad_response');
    return doc;
  }

  async listExtensionBindings(extension: string, query?: ExtensionBindingsQuery, signal?: AbortSignal): Promise<ExtensionBindingsDoc> {
    const path = `/extensions/${enc(extension)}/bindings${queryString(query)}`;
    const doc = await this.read<ExtensionBindingsDoc>(path, 'extension-bindings/v1', signal);
    if (!Array.isArray(doc.bindings)) throw new HubError(`GET ${path} did not return extension-bindings/v1`, 200, 'bad_response');
    return doc;
  }

  async getExtensionSettings(extension: string, query?: ExtensionSettingsQuery, signal?: AbortSignal): Promise<ExtensionSettingsDoc> {
    const path = `/extensions/${enc(extension)}/settings${queryString(query)}`;
    const doc = await this.read<ExtensionSettingsDoc>(path, 'extension-settings/v1', signal);
    if (!Array.isArray(doc.settings)) throw new HubError(`GET ${path} did not return extension-settings/v1`, 200, 'bad_response');
    return doc;
  }

  async putExtensionSetting(extension: string, write: ExtensionSettingWrite, signal?: AbortSignal): Promise<ExtensionSettingsDoc> {
    const path = `/extensions/${enc(extension)}/settings`;
    const doc = (await this.json(path, { method: 'PUT', body: write, signal })) as ExtensionSettingsDoc | null;
    if (doc?.schema !== 'extension-settings/v1' || !Array.isArray(doc.settings)) {
      throw new HubError(`PUT ${path} did not return extension-settings/v1`, 200, 'bad_response');
    }
    return doc;
  }

  listAgentTabs(agent: string, query?: TabQuery, signal?: AbortSignal): Promise<AgentTabsDoc> {
    return this.read(`/agents/${enc(agent)}/tabs${queryString(query)}`, 'agent-tabs/v1', signal);
  }

  async startAgentTab(agent: string, extension: string, tab: string, query?: TabQuery, signal?: AbortSignal): Promise<TabStartDoc> {
    const path = `/agents/${enc(agent)}/tabs/${enc(extension)}/${enc(tab)}/start${queryString(query)}`;
    const started = (await this.json(path, { method: 'POST', signal })) as TabStartDoc | null;
    if (typeof started?.url !== 'string' || typeof started.started !== 'boolean') {
      throw new HubError(`POST ${path} did not return a tab URL`, 200, 'bad_response');
    }
    return started;
  }

  async listAgentActions(agent: string, query?: AgentActionQuery, signal?: AbortSignal): Promise<AgentActionsDoc> {
    const path = `/agents/${enc(agent)}/actions${queryString(query)}`;
    const doc = await this.read<AgentActionsDoc>(path, 'agent-actions/v1', signal);
    if (!Array.isArray(doc.actions)) throw new HubError(`GET ${path} did not return agent-actions/v1`, 200, 'bad_response');
    return doc;
  }

  async runAgentAction(
    agent: string,
    action: string,
    params?: Record<string, string>,
    query?: AgentActionQuery,
    signal?: AbortSignal,
    options?: { confirmed?: boolean },
  ): Promise<AgentActionResult> {
    const path = `/agents/${enc(agent)}/actions/${enc(action)}${queryString(query)}`;
    const fields = {
      ...(params && Object.keys(params).length ? { params } : {}),
      ...(options?.confirmed ? { confirmed: true } : {}),
    };
    const body = Object.keys(fields).length ? fields : undefined;
    // `body: undefined` sends no payload and no Content-Type; the route reads that as empty params.
    const doc = (await this.json(path, { method: 'POST', body, signal })) as AgentActionResult | null;
    if (doc?.schema !== 'agent-action-result/v1' || typeof doc.message !== 'string') {
      throw new HubError(`POST ${path} did not return agent-action-result/v1`, 200, 'bad_response');
    }
    return doc;
  }

  async listExtensionActions(extension: string, signal?: AbortSignal): Promise<AgentActionsDoc> {
    const path = `/extensions/${enc(extension)}/actions`;
    const doc = await this.read<AgentActionsDoc>(path, 'agent-actions/v1', signal);
    if (!Array.isArray(doc.actions)) throw new HubError(`GET ${path} did not return agent-actions/v1`, 200, 'bad_response');
    return doc;
  }

  async runExtensionAction(
    extension: string,
    action: string,
    params?: Record<string, string>,
    signal?: AbortSignal,
    options?: { confirmed?: boolean },
  ): Promise<AgentActionResult> {
    const path = `/extensions/${enc(extension)}/actions/${enc(action)}`;
    const fields = {
      ...(params && Object.keys(params).length ? { params } : {}),
      ...(options?.confirmed ? { confirmed: true } : {}),
    };
    const body = Object.keys(fields).length ? fields : undefined;
    const doc = (await this.json(path, { method: 'POST', body, signal })) as AgentActionResult | null;
    if (doc?.schema !== 'agent-action-result/v1' || typeof doc.message !== 'string') {
      throw new HubError(`POST ${path} did not return agent-action-result/v1`, 200, 'bad_response');
    }
    return doc;
  }

  async listAgentPanels(agent: string, query?: AgentPanelQuery, signal?: AbortSignal): Promise<AgentPanelsDoc> {
    const path = `/agents/${enc(agent)}/panels${queryString(query)}`;
    const doc = await this.read<AgentPanelsDoc>(path, 'agent-panels/v1', signal);
    if (!Array.isArray(doc.panels)) throw new HubError(`GET ${path} did not return agent-panels/v1`, 200, 'bad_response');
    return doc;
  }

  async getMetrics(window: MetricsWindow, options?: { refresh?: boolean }, signal?: AbortSignal): Promise<MetricsDoc> {
    const path = `/metrics?window=${enc(window)}${options?.refresh ? '&refresh=1' : ''}`;
    const doc = await this.read<MetricsDoc>(path, 'metrics/v1', signal);
    if (!Array.isArray(doc.metrics) || !Array.isArray(doc.rows)) throw new HubError(`GET ${path} did not return metrics/v1`, 200, 'bad_response');
    return doc;
  }

  async getFleetMetrics(query?: FleetMetricsQuery, signal?: AbortSignal): Promise<FleetMetricsDoc> {
    const path = `/fleet/metrics${queryString(query)}`;
    const doc = await this.read<FleetMetricsDoc>(path, 'fleet-metrics/v1', signal);
    if (!Array.isArray(doc.metrics) || !Array.isArray(doc.agents) || !Array.isArray(doc.notes)) {
      throw new HubError(`GET ${path} did not return fleet-metrics/v1`, 200, 'bad_response');
    }
    for (const metric of doc.metrics) {
      if (!isRecord(metric) || !isValidMetricBasis(metric.basis)) {
        throw new HubError(`GET ${path} returned metric without valid basis`, 200, 'bad_response');
      }
    }
    for (const agent of doc.agents) {
      if (!isRecord(agent) || !isRecord(agent.values)) {
        throw new HubError(`GET ${path} returned malformed agent metrics`, 200, 'bad_response');
      }
      for (const entry of Object.values(agent.values)) {
        if (!isRecord(entry) || !isValidMetricBasis(entry.basis)) {
          throw new HubError(`GET ${path} returned agent metric without valid basis`, 200, 'bad_response');
        }
      }
    }
    return doc;
  }

  async listSignals(query?: SignalsQuery, signal?: AbortSignal, options?: ListSignalsOptions): Promise<SignalsDoc> {
    if (options?.onSignals) {
      const qs = queryString(query);
      const path = `/signals${qs ? `${qs}&stream=1` : '?stream=1'}`;
      const body = await this.signalsStream(path, options.onSignals, signal);
      const doc = body as SignalsDoc | null;
      if (doc?.schema !== 'signals/v1' || !Array.isArray(doc.signals) || !Array.isArray(doc.sources) || !Array.isArray(doc.notes)) {
        throw new HubError(`GET ${path} did not return signals/v1`, 200, 'bad_response');
      }
      return doc;
    }
    const path = `/signals${queryString(query)}`;
    const doc = await this.read<SignalsDoc>(path, 'signals/v1', signal);
    if (!Array.isArray(doc.signals) || !Array.isArray(doc.sources) || !Array.isArray(doc.notes)) {
      throw new HubError(`GET ${path} did not return signals/v1`, 200, 'bad_response');
    }
    return doc;
  }

  async getSignalDetail(query: SignalDetailQuery, signal?: AbortSignal): Promise<SignalDetailDoc> {
    const params = new URLSearchParams({ id: query.id });
    if (query.agent) params.set('agent', query.agent);
    if (query.project) params.set('project', query.project);
    if (query.catalog_project) params.set('catalog_project', query.catalog_project);
    const path = `/signals/detail?${params.toString()}`;
    const doc = await this.read<SignalDetailDoc>(path, 'signal-detail/v1', signal);
    if (typeof doc.signal_id !== 'string' || !Array.isArray(doc.vulnerabilities) || !Array.isArray(doc.notes)) {
      throw new HubError(`GET ${path} did not return signal-detail/v1`, 200, 'bad_response');
    }
    return doc;
  }

  /**
   * `GET /signals?stream=1`: `onSignals` gets each `signals` line's cumulative `signals/v1` snapshot as each
   * producer finishes, and the `result` line's document is the final answer. A hub that answers with one JSON
   * document (a warm cache hit or older hub) is read as before.
   */
  private async signalsStream(
    path: string,
    onSignals: NonNullable<ListSignalsOptions['onSignals']>,
    signal?: AbortSignal,
  ): Promise<unknown> {
    const label = `GET ${path}`;
    const response = await this.send(path, 'application/x-ndjson, application/json', { signal });
    if (!response.ok || !/ndjson/i.test(response.headers.get('content-type') ?? '')) {
      const text = await response.text().catch(() => '');
      let body: unknown;
      try {
        body = text ? JSON.parse(text) : undefined;
      } catch {
        throw new HubError(`${label} returned HTTP ${response.status} without JSON`, response.status, 'bad_response');
      }
      if (!response.ok) {
        const error = errorFrom(body, response.status, label);
        if (response.status === 429) error.details.retry_after_ms = retryAfterMs(response, error.details.retry_after_ms);
        if (error.status === 401 && error.code === 'not_signed_in') reportNotSignedIn();
        throw error;
      }
      return body;
    }
    let result: unknown;
    for await (const line of ndjsonLines(response)) {
      let event: Record<string, unknown>;
      try {
        event = JSON.parse(line) as Record<string, unknown>;
      } catch {
        throw new HubError(`${label} sent a line that is not JSON`, response.status, 'bad_response');
      }
      if (event.type === 'signals' && isRecord(event.document)) {
        const doc = event.document as unknown as SignalsDoc;
        if (doc.schema === 'signals/v1' && Array.isArray(doc.signals) && Array.isArray(doc.sources) && Array.isArray(doc.notes)) {
          onSignals(doc, {
            source: String(event.source ?? ''),
            pending: typeof event.pending === 'number' && Number.isFinite(event.pending) ? event.pending : 0,
            attentionPending:
              typeof event.attention_pending === 'number' && Number.isFinite(event.attention_pending)
                ? event.attention_pending
                : 0,
          });
        }
      } else if (event.type === 'result') {
        result = event.result;
      } else if (event.type === 'error') {
        throw new HubError(`${label} failed: ${String(event.message ?? '')}`, 502, 'command_failed');
      }
    }
    if (result === undefined) throw new HubError(`${label} ended without a result`, response.status, 'bad_response');
    return result;
  }

  async setSignalState(signalId: string, body: SignalStateUpdate, signal?: AbortSignal): Promise<SignalsDoc> {
    const path = `/signals/${enc(signalId)}/state`;
    const doc = (await this.json(path, { method: 'POST', body, signal })) as SignalsDoc | null;
    if (doc?.schema !== 'signals/v1' || !Array.isArray(doc.signals) || !Array.isArray(doc.sources) || !Array.isArray(doc.notes)) {
      throw new HubError(`POST ${path} did not return signals/v1`, 200, 'bad_response');
    }
    return doc;
  }

  async listSources(query?: SourcesQuery, signal?: AbortSignal): Promise<SourceStatusDoc> {
    const path = `/sources${queryString(query)}`;
    const doc = await this.read<SourceStatusDoc>(path, 'source-status/v1', signal);
    if (!Array.isArray(doc.sources) || !Array.isArray(doc.notes)) {
      throw new HubError(`GET ${path} did not return source-status/v1`, 200, 'bad_response');
    }
    return doc;
  }

  async getSourceCatalog(source: string, query?: SourceCatalogQuery, signal?: AbortSignal): Promise<SourceCatalogDoc> {
    const params = new URLSearchParams();
    if (query?.project) params.set('project', query.project);
    if (query?.catalog_project) params.set('catalog_project', query.catalog_project);
    if (query?.refresh) params.set('refresh', '1');
    const qs = params.toString();
    const path = `/sources/${enc(source)}/catalog${qs ? `?${qs}` : ''}`;
    const doc = await this.read<SourceCatalogDoc>(path, 'source-catalog/v1', signal);
    if (typeof doc.source !== 'string' || !Array.isArray(doc.measures) || !Array.isArray(doc.notes)) {
      throw new HubError(`GET ${path} did not return source-catalog/v1`, 200, 'bad_response');
    }
    return doc;
  }

  async querySource(source: string, query?: SourceQueryParams, signal?: AbortSignal): Promise<SourceQueryDoc> {
    const params = new URLSearchParams();
    if (query?.measure !== undefined) {
      const measures = Array.isArray(query.measure) ? query.measure : [query.measure];
      for (const m of measures) {
        if (m) params.append('measure', m);
      }
    }
    if (query?.group_by && query.group_by !== 'none') params.set('group_by', query.group_by);
    if (query?.range) params.set('range', query.range);
    if (query?.agent !== undefined) {
      const agents = Array.isArray(query.agent) ? query.agent : [query.agent];
      for (const agent of agents) {
        if (agent) params.append('agent', agent);
      }
    }
    if (query?.env && query.env !== 'all') params.set('env', query.env);
    if (query?.project) params.set('project', query.project);
    if (query?.catalog_project) params.set('catalog_project', query.catalog_project);
    if (query?.refresh) params.set('refresh', '1');
    const qs = params.toString();
    const path = `/sources/${enc(source)}/query${qs ? `?${qs}` : ''}`;
    const doc = await this.read<SourceQueryDoc>(path, 'source-query/v1', signal);
    if (
      typeof doc.source !== 'string' ||
      typeof doc.range !== 'string' ||
      !Array.isArray(doc.measures) ||
      !Array.isArray(doc.notes)
    ) {
      throw new HubError(`GET ${path} did not return source-query/v1`, 200, 'bad_response');
    }
    for (const measure of doc.measures) {
      if (!isRecord(measure) || !isValidMetricBasis(measure.basis)) {
        throw new HubError(`GET ${path} returned measure without valid basis`, 200, 'bad_response');
      }
    }
    return doc;
  }

  async getAgentPanel(agent: string, panelId: string, query?: AgentPanelQuery, signal?: AbortSignal): Promise<AgentPanelsDoc> {
    const path = `/agents/${enc(agent)}/panels/${enc(panelId)}${queryString(query)}`;
    const doc = await this.read<AgentPanelsDoc>(path, 'agent-panels/v1', signal);
    if (doc.panel !== null && (typeof doc.panel !== 'object' || !Array.isArray(doc.panel.blocks))) {
      throw new HubError(`GET ${path} did not return agent-panels/v1`, 200, 'bad_response');
    }
    return doc;
  }

  async listExtensionPanels(extension: string, signal?: AbortSignal): Promise<ExtensionPanelsDoc> {
    const path = `/extensions/${enc(extension)}/panels`;
    const doc = await this.read<ExtensionPanelsDoc>(path, 'extension-panels/v1', signal);
    if (!Array.isArray(doc.panels)) throw new HubError(`GET ${path} did not return extension-panels/v1`, 200, 'bad_response');
    return doc;
  }

  async getExtensionPanel(
    extension: string,
    panelId: string,
    signal?: AbortSignal,
    options?: { refresh?: boolean },
  ): Promise<ExtensionPanelsDoc> {
    const path = `/extensions/${enc(extension)}/panels/${enc(panelId)}${options?.refresh ? '?refresh=1' : ''}`;
    const doc = await this.read<ExtensionPanelsDoc>(path, 'extension-panels/v1', signal);
    if (doc.panel !== null && (typeof doc.panel !== 'object' || !Array.isArray(doc.panel.blocks))) {
      throw new HubError(`GET ${path} did not return extension-panels/v1`, 200, 'bad_response');
    }
    return doc;
  }

  runtime(target: RuntimeTarget): RuntimeClient {
    const base = runtimeBase(target);
    return {
      ...targetOf(target),
      request: async <T>(path: string, init: RuntimeRequestInit = {}) =>
        (await this.json(withTargetRepo(target, `${base}${checkRuntimePath(path)}`), { ...init, runtime: true })) as T,
      sse: <T>(path: string, body: unknown, signal?: AbortSignal) => this.sseJson<T>(target, path, body, signal),
    };
  }

  listApps(target: RuntimeTarget, signal?: AbortSignal): Promise<string[]> {
    return listRuntimeApps(this.runtime(target), signal);
  }

  openLive(target: RuntimeTarget, query: LiveQuery): LiveSocket {
    const params = new URLSearchParams([
      ['app_name', query.app_name],
      ['user_id', query.user_id],
      ['session_id', query.session_id],
      ...query.modalities.map((m): [string, string] => ['modalities', m]),
    ]);
    const pageLocation = window.location.hash || `${window.location.pathname}${window.location.search}`;
    const live = withPageRepo(withTargetRepo(target, `${runtimeBase(target)}/run_live?${params}`), pageLocation);
    const url = new URL(`${this.baseUrl.replace(/\/$/, '')}${live}`, window.location.href);
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    return new WebSocket(url.toString(), [LIVE_SUBPROTOCOL]);
  }

  listRuntimeApps(target: RuntimeTarget, signal?: AbortSignal): Promise<string[]> {
    return this.listApps(target, signal);
  }

  listSessions(target: RuntimeTarget, app: string, signal?: AbortSignal): Promise<AdkSession[]> {
    return listRuntimeSessions(this.runtime(target), app, signal);
  }

  getRuntimeSession(target: RuntimeTarget, app: string, id: string, signal?: AbortSignal): Promise<AdkSession> {
    return getRuntimeSession(this.runtime(target), app, id, signal);
  }

  runSse(target: RuntimeTarget, app: string, body: RuntimeRunRequest, signal?: AbortSignal): AsyncIterable<AdkEvent> {
    return runRuntimeSse(this.runtime(target), app, body, signal);
  }

  getDebugTrace(target: RuntimeTarget, eventId: string, signal?: AbortSignal): Promise<Record<string, unknown>> {
    return getRuntimeDebugTrace(this.runtime(target), eventId, signal);
  }

  getAppInfo(target: RuntimeTarget, app: string, signal?: AbortSignal): Promise<AppInfo> {
    return getRuntimeAppInfo(this.runtime(target), app, signal);
  }

  getAgentCard(target: RuntimeTarget, app: string, signal?: AbortSignal): Promise<A2aAgentCard | null> {
    return getRuntimeAgentCard(this.runtime(target), app, signal);
  }

  async startDeploy(agent: string, options: StartDeployOptions = {}, signal?: AbortSignal): Promise<JobStarted> {
    const path = `/agents/${enc(agent)}/deploy`;
    const body = Object.fromEntries(Object.entries(options).filter(([, value]) => value !== undefined));
    const doc = (await this.json(path, { method: 'POST', body, signal })) as JobStarted | null;
    if (typeof doc?.job_id !== 'string' || !doc.job_id) {
      throw new HubError(`POST ${path} did not return a job_id`, 200, 'bad_response');
    }
    return doc;
  }

  async startActionJob(
    agent: string,
    action: string,
    body: StartActionJobBody = {},
    query?: AgentActionQuery,
    signal?: AbortSignal,
  ): Promise<JobStarted> {
    const path = `/agents/${enc(agent)}/actions/${enc(action)}/jobs${queryString(query)}`;
    const fields = {
      ...(body.params && Object.keys(body.params).length ? { params: body.params } : {}),
      ...(body.inputs && Object.keys(body.inputs).length ? { inputs: body.inputs } : {}),
    };
    const doc = (await this.json(path, { method: 'POST', body: fields, signal })) as JobStarted | null;
    if (typeof doc?.job_id !== 'string' || !doc.job_id) {
      throw new HubError(`POST ${path} did not return a job_id`, 200, 'bad_response');
    }
    return doc;
  }

  async startEvalRun(agent: string, options: StartEvalRunOptions = {}, signal?: AbortSignal): Promise<JobStarted> {
    const path = `/agents/${enc(agent)}/evals/run`;
    const body = Object.fromEntries(Object.entries(options).filter(([, value]) => value !== undefined));
    const doc = (await this.json(path, { method: 'POST', body, signal })) as JobStarted | null;
    if (typeof doc?.job_id !== 'string' || !doc.job_id) {
      throw new HubError(`POST ${path} did not return a job_id`, 200, 'bad_response');
    }
    return doc;
  }

  async listEvalMetrics(signal?: AbortSignal, agent?: string): Promise<EvalMetricListDoc> {
    const path = agent ? `/eval/metrics?agent=${enc(agent)}` : '/eval/metrics';
    const doc = (await this.json(path, { signal })) as EvalMetricListDoc | null;
    if (doc?.schema !== 'eval-metric-list/v1' || !Array.isArray(doc.metrics)) {
      throw new HubError('GET /eval/metrics did not return eval-metric-list/v1', 200, 'bad_response');
    }
    return doc;
  }

  async *streamJobEvents(id: string, offset = 0, signal?: AbortSignal): AsyncIterable<JobEvent> {
    for await (const message of this.sse(`/jobs/${enc(id)}/events?offset=${offset}`, { signal })) {
      const line = JSON.parse(message.data) as Record<string, unknown>;
      const event: JobEvent = { ...line, offset: Number(message.id), type: String(line.type) };
      if (event.type === 'job_end' && isDeployOrHubAddJob(id, event)) {
        clearAgentsListCache(this);
      }
      yield event;
    }
  }

  async cancelJob(id: string, signal?: AbortSignal): Promise<JobCancelled> {
    const body = (await this.json(`/jobs/${enc(id)}/cancel`, { method: 'POST', signal })) as JobCancelled | null;
    if (typeof body?.job_id !== 'string' || typeof body.state !== 'string') {
      throw new HubError('POST /jobs/{id}/cancel did not return a job state', 200, 'bad_response');
    }
    return body;
  }

  /** GET a command document and check it names `schema`. */
  private async read<T extends CommandDoc<string>>(path: string, schema: T['schema'], signal?: AbortSignal): Promise<T> {
    const doc = (await this.json(path, { signal })) as T | null;
    if (doc?.schema !== schema) throw new HubError(`GET ${path} did not return ${schema}`, 200, 'bad_response');
    return doc;
  }

  private resolvedUrl(path: string): string {
    const pageLocation = typeof window === 'undefined' ? '' : (window.location.hash || `${window.location.pathname}${window.location.search}`);
    return `${this.baseUrl.replace(/\/$/, '')}${typeof window === 'undefined' ? path : withPageRepo(path, pageLocation)}`;
  }

  private async send(path: string, accept: string, { method = 'GET', body, signal }: RequestOptions): Promise<Response> {
    const url = this.resolvedUrl(path);
    // A custom header the hub requires on reads that start a runtime or run hooks: a cross-site <img> can't send it.
    const headers: Record<string, string> = { Accept: accept, [ACC_CLIENT_HEADER]: '1' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    try {
      const response = await this.fetchImpl(url, {
        method,
        headers,
        credentials: 'same-origin',
        signal,
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });
      return response;
    } catch (err) {
      if (signal?.aborted) throw err;
      throw new HubError(`${method} ${path} failed: ${String(err)}`, 0, 'network');
    }
  }

  private json(path: string, options: RequestOptions = {}): Promise<unknown> {
    const method = options.method ?? 'GET';
    if (method !== 'GET' || options.body !== undefined || options.parse || /[?&]refresh=1(?:&|$)/.test(path)) {
      return this.fetchJson(path, options);
    }
    const signal = options.signal;
    const key = this.resolvedUrl(path);
    if (signal?.aborted) {
      return this.inFlightGets.has(key)
        ? Promise.reject(signal.reason ?? new DOMException('Aborted', 'AbortError'))
        : this.fetchJson(path, options);
    }
    let flight = this.inFlightGets.get(key);
    if (!flight) {
      const controller = new AbortController();
      const created: { promise: Promise<unknown>; callers: number; abort: () => void } = {
        promise: Promise.resolve(),
        callers: 0,
        abort: () => controller.abort(),
      };
      created.promise = this.fetchJson(path, { ...options, signal: controller.signal }).finally(() => {
        if (this.inFlightGets.get(key) === created) this.inFlightGets.delete(key);
      });
      flight = created;
      this.inFlightGets.set(key, flight);
    }
    const shared = flight;
    shared.callers += 1;
    if (!signal) {
      return shared.promise.finally(() => {
        shared.callers -= 1;
      });
    }
    return new Promise<unknown>((resolve, reject) => {
      const leave = () => {
        shared.callers -= 1;
        if (shared.callers === 0) {
          if (this.inFlightGets.get(key) === shared) this.inFlightGets.delete(key);
          shared.promise.catch(() => undefined);
          shared.abort();
        }
        reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
      };
      signal.addEventListener('abort', leave, { once: true });
      shared.promise.then(
        (body) => {
          signal.removeEventListener('abort', leave);
          shared.callers -= 1;
          resolve(body);
        },
        (err) => {
          signal.removeEventListener('abort', leave);
          shared.callers -= 1;
          reject(err);
        },
      );
    });
  }

  private async fetchJson(path: string, options: RequestOptions = {}): Promise<unknown> {
    const label = `${options.method ?? 'GET'} ${path}`;
    const response = await this.send(path, 'application/json', options);
    const text = await response.text().catch(() => '');
    let body: unknown;
    try {
      body = text ? (response.ok && options.parse ? options.parse(text) : JSON.parse(text)) : undefined;
    } catch {
      throw nonJsonError(response, text, label, options.runtime);
    }
    if (!response.ok) {
      const error = errorFrom(body, response.status, label, options.runtime);
      if (response.status === 429) error.details.retry_after_ms = retryAfterMs(response, error.details.retry_after_ms);
      if ((options.method ?? 'GET') === 'GET' && error.status === 401 && error.code === 'not_signed_in') reportNotSignedIn();
      throw error;
    }
    return body;
  }

  private async *sseJson<T>(target: RuntimeTarget, path: string, body: unknown, signal?: AbortSignal): AsyncGenerator<T> {
    const url = withTargetRepo(target, `${runtimeBase(target)}${checkRuntimePath(path)}`);
    for await (const message of this.sse(url, { method: 'POST', body, signal, runtime: true })) yield JSON.parse(message.data) as T;
  }

  private async *sse(path: string, options: RequestOptions): AsyncGenerator<SseMessage> {
    const label = `${options.method ?? 'GET'} ${path}`;
    const response = await this.send(path, 'text/event-stream', options);
    if (!response.ok) {
      const text = await response.text().catch(() => '');
      let body: unknown;
      try {
        body = text ? JSON.parse(text) : undefined;
      } catch {
        throw nonJsonError(response, text, label, options.runtime);
      }
      const error = errorFrom(body, response.status, label, options.runtime);
      if (response.status === 429) error.details.retry_after_ms = retryAfterMs(response, error.details.retry_after_ms);
      throw error;
    }
    if (!response.body) throw new HubError(`${label} returned no stream`, response.status, 'bad_response');
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let finished = false;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');
        let at = buffer.indexOf('\n\n');
        while (at >= 0) {
          const message = parseSse(buffer.slice(0, at));
          buffer = buffer.slice(at + 2);
          if (message) yield message;
          at = buffer.indexOf('\n\n');
        }
      }
      finished = true;
      const last = parseSse(buffer);
      if (last) yield last;
    } finally {
      // A caller that stops early (break, throw) closes the stream so the hub stops sending.
      if (!finished) await reader.cancel().catch(() => undefined);
      reader.releaseLock();
    }
  }
}

/** The non-empty lines of an NDJSON body, as they arrive. */
async function* ndjsonLines(response: Response): AsyncGenerator<string> {
  if (!response.body) {
    for (const line of (await response.text()).split('\n')) if (line.trim()) yield line;
    return;
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let finished = false;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let at = buffer.indexOf('\n');
      while (at >= 0) {
        const line = buffer.slice(0, at).trim();
        buffer = buffer.slice(at + 1);
        if (line) yield line;
        at = buffer.indexOf('\n');
      }
    }
    finished = true;
    const last = (buffer + decoder.decode()).trim();
    if (last) yield last;
  } finally {
    // A caller that stops early closes the stream so the hub stops sending.
    if (!finished) await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

// Only threat-producing incident sources mark Security incidents reported (never vulnerability scanners).
const SECURITY_INCIDENT_SOURCES = new Set([
  'scc',
  'security_command_center',
  'agent_anomaly_detection',
]);

function signalSourceToIncident(source: string): SecurityIncident['source'] {
  switch (source) {
    case 'model_armor':
      return 'model_armor';
    case 'sensitive_data_protection':
      return 'sensitive_data_protection';
    default:
      return 'security_command_center';
  }
}

function signalToSecurityIncident(sig: SignalRecord, targetEnv: string | null): SecurityIncident {
  return {
    id: sig.id,
    title: sig.title,
    category: 'threat',
    source: signalSourceToIncident(sig.source),
    severity: sig.severity === 'info' ? 'low' : sig.severity,
    env: sig.env ?? targetEnv ?? '',
    detected_at: sig.first_seen || sig.last_seen,
  };
}
