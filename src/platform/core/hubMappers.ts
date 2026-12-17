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

import {
  hubDefaultRegion,
  isDeployTarget,
  isUserTarget,
  peekAgentsList,
  readAgentsList,
  targetResourceCollection,
  type AgentRow,
  type DeploymentMetricsDoc,
  type EvalDatasetListDoc,
  type HubClient,
  type RevisionsDoc,
} from '../../hub/index.ts';
import { getCloudStatus } from '../cloud/cloudStatus.ts';
import { classifyRowState, deploymentStateOf } from '../fleet/rowState.ts';
import type {
  AdkEvent,
  AdkPart,
  AdkSession,
  CloudSessionSummary,
  CloudSessionsResponse,
  DeployDefaults,
  DeployHistoryEntry,
  Deployment,
  DeploymentLive,
  DeploymentsResponse,
  LogEntry,
  LogsQuery,
  LogsResponse,
  MetricChart,
  MetricSummary,
  MetricsRange,
  MetricsResponse,
} from './adkTypes.ts';
import {
  agentId,
  deploymentRowId,
  readAgentsRowsFor,
  resolveDeploymentScope,
  rowDeploymentId,
  rowResourcePath,
} from './runtimeScope.ts';

/** Strips CLI subprocess framing (`agents-cli ... --json: ❌ Error: `) from hub `command_failed` messages. */
export function cleanHubErrorMessage(message: string): string {
  return message
    .trim()
    .replace(/^agents-cli\s+[^:]+:\s*/i, '')
    .replace(/^(?:❌\s*)?Error:\s*/i, '')
    .trim();
}

/** One eval dataset an agent has, as `agents-cli eval dataset list` names it (read only here). */
export interface AdkDatasetEntry {
  id: string;
  name: string;
  format: string;
  path?: string;
  aliases?: string[];
  caseCount: number | null;
  description: string;
  tags: string[];
  updatedAt: number | null;
}

export const mapEvalDatasets = (doc: EvalDatasetListDoc): AdkDatasetEntry[] =>
  doc.datasets.map((d): AdkDatasetEntry => {
    const updated = d.updated_at ? Date.parse(d.updated_at) : NaN;
    return {
      id: d.id,
      name: d.name,
      format: d.format,
      path: d.path,
      ...(d.aliases?.length ? { aliases: d.aliases } : {}),
      caseCount: d.case_count,
      description: d.description ?? '',
      tags: d.tags,
      updatedAt: Number.isFinite(updated) ? updated : null,
    };
  });

/** `projects/<project>/locations/<region>/(services|reasoningEngines)/<name>`, as agents-cli's `_RESOURCE_KEY` reads it. */
const RESOURCE_PATH = /^projects\/([^/]+)\/locations\/([^/]+)\/(?:services|reasoningEngines)\/([^/]+)$/;

function mapAgentRowToDeployment(
  row: AgentRow,
  targetAgent: string,
  fallbackProject: string,
  fallbackRegion: string,
  defaultRegion: string,
): Deployment | null {
  if (!isDeployTarget(row.target)) return null;
  const extra = row as AgentRow & Record<string, unknown>;
  const target = row.target;
  const resolvedEnv = row.env || (row.stage && row.stage !== 'Build' ? row.stage.toLowerCase() : undefined);
  const deploymentId = rowDeploymentId(row);
  const id = deploymentRowId(row);
  // Unlisted rows carry the resource in `url` and `proj / region` in `where`; record rows put it in `where`.
  const resource = [row.url, row.where].map((s) => s?.trim() ?? '').find((s) => RESOURCE_PATH.test(s));
  const [, resourceProject, resourceRegion] = resource?.match(RESOURCE_PATH) ?? [];
  const [whereProject, whereRegion] = resource
    ? [resourceProject, resourceRegion]
    : (row.where ?? '').split('/').map((s) => s.trim());
  const project = (typeof extra.project === 'string' && extra.project) || whereProject || fallbackProject || 'default';
  const region =
    (typeof extra.region === 'string' && extra.region) || whereRegion || fallbackRegion || defaultRegion;
  const rawState = (row.state ?? '').toLowerCase();
  const stateKind = classifyRowState(row);
  const state: Deployment['state'] = deploymentStateOf(row);
  const explicitResource =
    (typeof extra.resource === 'string' && extra.resource.trim()) || resource || undefined;
  const resourceName =
    explicitResource ||
    `projects/${project}/locations/${region}/${targetResourceCollection(target) ?? 'services'}/${id}`;
  // Prefer the real Cloud Run service name from the resource path over a synthetic `<agent>_<env>` label.
  const serviceName = target === 'cloud_run' ? explicitResource?.match(RESOURCE_PATH)?.[3] : undefined;
  const fallbackName = serviceName || (row.env ? `${row.agent} (${row.env})` : row.agent);
  const displayName =
    extra.display_name === null
      ? null
      : (typeof extra.display_name === 'string' && extra.display_name) || fallbackName;
  const deployState =
    row.deploy_state === 'deploying' || row.deploy_state === 'ready' || row.deploy_state === 'failed'
      ? row.deploy_state
      : undefined;
  return {
    id,
    ...(deploymentId ? { deploymentId } : {}),
    target,
    region,
    project,
    resourceName,
    displayName,
    state,
    stateKind,
    ...(rawState ? { rawState } : {}),
    ...(typeof row.attention === 'string' && row.attention.trim() ? { attention: row.attention.trim() } : {}),
    labels: {
      ...(resolvedEnv ? { env: resolvedEnv } : {}),
      ...(typeof row.active_revision === 'string' && row.active_revision ? { revision: row.active_revision } : {}),
      ...(typeof extra.labels === 'object' && extra.labels !== null ? (extra.labels as Record<string, string>) : {}),
    },
    matchesApp: row.agent === targetAgent,
    matchReason: 'label',
    agent: row.agent,
    ...(row.env ? { env: row.env } : {}),
    stage: row.stage,
    ...('tier' in row ? { tier: row.tier } : {}),
    ...(typeof row.order === 'number' ? { order: row.order } : {}),
    ...((typeof row.service_url === 'string' && row.service_url) || (row.url && row.url !== resource)
      ? { serviceUrl: (typeof row.service_url === 'string' && row.service_url) || row.url }
      : {}),
    ...(typeof row.console_url === 'string' && row.console_url ? { consoleUrl: row.console_url } : {}),
    ...(typeof row.create_time === 'string' && row.create_time ? { createTime: row.create_time } : {}),
    ...(typeof row.update_time === 'string' && row.update_time ? { updateTime: row.update_time } : {}),
    ...(typeof extra.last_deploy_status === 'string'
      ? { lastDeployStatus: extra.last_deploy_status as Deployment['lastDeployStatus'] }
      : {}),
    ...(deployState ? { deployState } : {}),
    ...(typeof row.deploy_started_at === 'string' && row.deploy_started_at ? { deployStartedAt: row.deploy_started_at } : {}),
    ...(typeof row.deploy_error === 'string' && row.deploy_error ? { deployError: row.deploy_error } : {}),
  };
}

/** Deployments for `app` from `HubClient.listAgents()` (`target !== 'local'`); `partial` reads the rows that have arrived. */
export const listDeployments = async (
  client: HubClient,
  app: string,
  options?: { partial?: boolean },
): Promise<DeploymentsResponse> => {
  const targetAgent = agentId(app);
  const [list, status] = await Promise.all([readAgentsRowsFor(client, app, options), getCloudStatus(client)]);
  const project = status.project ?? '';
  const defaultRegion = hubDefaultRegion(client);
  const region = status.region || defaultRegion;
  const seenResources = new Map<string, string>();
  const deployments: Deployment[] = [];
  const history: DeployHistoryEntry[] = [];
  for (const row of list.rows ?? []) {
    const mapped = mapAgentRowToDeployment(row, targetAgent, project, region, defaultRegion);
    if (mapped) {
      const existingResource = seenResources.get(mapped.id);
      if (existingResource === undefined) {
        seenResources.set(mapped.id, mapped.resourceName);
        deployments.push(mapped);
      } else if (existingResource !== mapped.resourceName) {
        const tail = mapped.resourceName.split('/').filter(Boolean).pop() ?? String(deployments.length);
        let candidate = `${mapped.id}~${tail}`;
        while (seenResources.has(candidate)) candidate = `${candidate}_${deployments.length}`;
        seenResources.set(candidate, mapped.resourceName);
        deployments.push({ ...mapped, id: candidate });
      }
    }
    if (row.agent === targetAgent) {
      const extra = row as AgentRow & Record<string, unknown>;
      if (Array.isArray(extra.history)) {
        history.push(...(extra.history as DeployHistoryEntry[]));
      }
    }
  }
  return {
    project,
    region,
    deployments,
    history,
    deployInProgress: deployments.some((d) => d.matchesApp && d.state === 'updating'),
    errors: [],
  };
};

// cmd_revisions.py's notes when the revision list read failed; its other notes (hub.yaml, registry, target) are informational.
const REVISIONS_READ_FAILED = /^Could not (?:list Cloud Run revisions|read v1beta1 runtimeRevisions):/;

export function revisionsDocToDeploymentLive(doc: RevisionsDoc): DeploymentLive {
  const trafficByRev = new Map<string, number>();
  for (const t of doc.traffic) {
    trafficByRev.set(t.revision, (trafficByRev.get(t.revision) ?? 0) + t.percent);
  }
  const current = doc.current;
  const revisions = doc.revisions.map((r, index) => ({
    name: r.id,
    createTime: r.created || null,
    image: r.image ?? null,
    ready: r.state !== 'failed',
    state: r.state,
    trafficPercent: trafficByRev.get(r.id) ?? (current ? (r.id === current ? 100 : 0) : index === 0 ? 100 : 0),
    deployedBy: r.deployed_by ?? null,
    cpu: r.cpu ?? null,
    memory: r.memory ?? null,
    minInstances: typeof r.min_instances === 'number' ? r.min_instances : null,
    maxInstances: typeof r.max_instances === 'number' ? r.max_instances : null,
    concurrency: typeof r.concurrency === 'number' ? r.concurrency : null,
    timeout: r.timeout ?? null,
    port: typeof r.port === 'number' ? r.port : null,
    serviceAccount: r.service_account ?? null,
    identityType: r.identity_type ?? null,
    ingress: r.ingress ?? null,
    framework: r.framework ?? null,
    ...(Array.isArray(r.env_keys) ? { envKeys: r.env_keys } : {}),
    ...(Array.isArray(r.secret_keys) ? { secretKeys: r.secret_keys } : {}),
  }));
  const error = (doc.notes ?? []).filter((n) => REVISIONS_READ_FAILED.test(n)).join(' ') || null;
  const hasPending = doc.revisions.some((r) => r.state === 'pending');
  const anyReady = revisions.some((r) => r.ready !== false);
  const liveState: DeploymentLive['state'] =
    error ? null : doc.revisions.length === 0 || anyReady ? 'ready' : hasPending ? 'updating' : 'failed';
  return {
    supported: true,
    state: liveState,
    url: doc.endpoint || null,
    latestRevision: current ?? revisions[0]?.name ?? null,
    revisions,
    ...(error ? { error } : {}),
  };
}

export const getDeploymentLive = async (
  client: HubClient,
  app: string,
  deploymentId: string,
  resource?: string,
): Promise<DeploymentLive> => {
  const scope = resolveDeploymentScope(client, app, deploymentId, resource);
  const doc = await client.listRevisions(agentId(app), scope.resource ? { env: scope.env, resource: scope.resource } : { env: scope.env });
  return revisionsDocToDeploymentLive(doc);
};

/**
 * Plain deploy defaults named after the agent, plus `framework`, `ref` and `harness` from its agents-list row (the
 * local row first). No facts read: the hub's facts route is gone.
 */
export const getDeployDefaults = async (client: HubClient, app: string): Promise<DeployDefaults> => {
  const targetAgent = agentId(app);
  const [rows, status] = await Promise.all([
    readAgentsList(client)
      .then((list) => list.rows.filter((r) => r.agent === targetAgent))
      .catch(() => [] as AgentRow[]),
    getCloudStatus(client),
  ]);
  const row = rows.find((r) => r.target === 'local') ?? rows[0];
  const dashed = targetAgent.replace(/_/g, '-');
  return {
    project: status.project ?? '',
    region: status.region || hubDefaultRegion(client),
    displayName: targetAgent,
    description: '',
    serviceName: dashed,
    source: null,
    identity: dashed,
    gatewayPolicy: 'default',
    ...(row?.framework ? { framework: row.framework } : {}),
    ...(row?.ref ? { ref: row.ref } : {}),
    ...(row?.harness ? { harness: row.harness } : {}),
    ...(row?.region ? { manifestRegion: row.region } : {}),
  };
};

/** Traces per list read: each row costs Cloud Trace reads, so the page asks for few. */
const SESSIONS_LIST_LIMIT = 25;

/** Deployed conversation list backed by `HubClient.listTraces` (production session DBs are never read). */
export const listCloudSessions = async (
  client: HubClient,
  app: string,
  deploymentId: string,
  window: { since?: string; until?: string } = {},
): Promise<CloudSessionsResponse> => {
  const scope = resolveDeploymentScope(client, app, deploymentId);
  const doc = await client.listTraces(agentId(app), {
    env: scope.env,
    ...(scope.resource ? { resource: scope.resource } : {}),
    limit: SESSIONS_LIST_LIMIT,
    ...(window.since ? { since: window.since } : {}),
    ...(window.until ? { until: window.until } : {}),
  });
  // One row per session: the list has one entry per trace, so group by `session_id` (a trace with none is its own session).
  const bySession = new Map<string, CloudSessionSummary>();
  for (const t of doc.traces) {
    const key = t.session_id || t.id;
    // The hub fills a missing start with 1970-01-01: that, and anything before it, is "no time".
    const startMs = t.start ? Date.parse(t.start) : NaN;
    const row = bySession.get(key) ?? { id: key, traceIds: [], status: 'unknown' as const };
    row.traceIds.push(t.id);
    if (Number.isFinite(startMs) && startMs > 0 && (row.startedAt === undefined || startMs / 1000 > row.startedAt)) {
      row.startedAt = startMs / 1000;
    }
    if (t.steps !== undefined) row.eventCount = (row.eventCount ?? 0) + t.steps;
    if (t.duration_ms !== undefined) row.durationMs = (row.durationMs ?? 0) + t.duration_ms;
    if (t.title) row.title = t.title;
    if (t.status === 'error' || (t.status === 'ok' && row.status === 'unknown')) row.status = t.status;
    bySession.set(key, row);
  }
  const sessions = [...bySession.values()];
  return { sessions, truncated: Boolean(doc.next_page_token) };
};

/** Only what the trajectory's `final_metrics` carries: tokens are prompt plus completion, and none is made up. */
function finalMetricsOf(raw: unknown): { finalMetrics?: AdkSession['finalMetrics'] } {
  const m = (raw ?? {}) as Record<string, unknown>;
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
  const prompt = num(m.total_prompt_tokens);
  const completion = num(m.total_completion_tokens);
  const tokens = prompt === undefined && completion === undefined ? undefined : (prompt ?? 0) + (completion ?? 0);
  const costUsd = num(m.total_cost_usd);
  return tokens === undefined && costUsd === undefined
    ? {}
    : { finalMetrics: { ...(tokens !== undefined ? { tokens } : {}), ...(costUsd !== undefined ? { costUsd } : {}) } };
}

/** Reconstructs an `AdkSession` from an ATIF trajectory via `HubClient.getTrace`; `traceId` is a trace's id from the list, not a session id. */
export const getCloudSession = async (
  client: HubClient,
  app: string,
  deploymentId: string,
  traceId: string,
  userId: string,
): Promise<AdkSession> => {
  const scope = resolveDeploymentScope(client, app, deploymentId);
  const doc = await client.getTrace(agentId(app), traceId, scope.resource ? { env: scope.env, resource: scope.resource } : { env: scope.env });
  const rawSteps: readonly unknown[] = 'steps' in doc && Array.isArray(doc.steps) ? doc.steps : [];
  const agentMeta =
    'agent' in doc && doc.agent && typeof doc.agent === 'object' ? (doc.agent as Record<string, unknown>) : undefined;
  const agentAuthor = (typeof agentMeta?.name === 'string' && agentMeta.name) || agentId(app);
  const modelVersion = typeof agentMeta?.model_name === 'string' ? agentMeta.model_name : undefined;
  const events: AdkEvent[] = [];
  let lastTs = 0;
  for (const rawStep of rawSteps) {
    const step = rawStep as Record<string, unknown>;
    const stepId = String(step.step_id ?? events.length + 1);
    const ts = typeof step.timestamp === 'string' ? Date.parse(step.timestamp) / 1000 : undefined;
    if (ts && Number.isFinite(ts)) lastTs = Math.max(lastTs, ts);
    const source = String(step.source ?? 'agent');
    const message = typeof step.message === 'string' ? step.message : '';
    if (source === 'user') {
      events.push({
        id: `step-${stepId}`,
        author: 'user',
        ...(ts && Number.isFinite(ts) ? { timestamp: ts } : {}),
        content: { role: 'user', parts: [{ text: message }] },
      });
      continue;
    }
    const parts: AdkPart[] = [];
    const calls = Array.isArray(step.tool_calls) ? (step.tool_calls as Record<string, unknown>[]) : [];
    for (const c of calls) {
      parts.push({
        functionCall: {
          id: typeof c.tool_call_id === 'string' ? c.tool_call_id : undefined,
          name: String(c.function_name ?? c.name ?? 'tool'),
          args: typeof c.arguments === 'object' && c.arguments !== null ? (c.arguments as Record<string, unknown>) : {},
        },
      });
    }
    if (message) parts.push({ text: message });
    const metrics = (step.metrics ?? {}) as { prompt_tokens?: number; completion_tokens?: number };
    const promptTokens = typeof metrics.prompt_tokens === 'number' ? metrics.prompt_tokens : undefined;
    const completionTokens = typeof metrics.completion_tokens === 'number' ? metrics.completion_tokens : undefined;
    events.push({
      id: `step-${stepId}`,
      author: agentAuthor,
      ...(ts && Number.isFinite(ts) ? { timestamp: ts } : {}),
      ...(modelVersion !== undefined ? { modelVersion } : {}),
      ...(promptTokens !== undefined || completionTokens !== undefined
        ? {
            usageMetadata: {
              promptTokenCount: promptTokens,
              candidatesTokenCount: completionTokens,
              totalTokenCount: (promptTokens ?? 0) + (completionTokens ?? 0),
            },
          }
        : {}),
      content: { role: 'model', parts },
    });
    const results = (step.observation as { results?: Record<string, unknown>[] } | undefined)?.results ?? [];
    if (results.length > 0) {
      events.push({
        id: `step-${stepId}-obs`,
        author: agentAuthor,
        ...(ts && Number.isFinite(ts) ? { timestamp: ts } : {}),
        content: {
          role: 'user',
          parts: results.map((r, idx) => ({
            functionResponse: {
              id: typeof r.source_call_id === 'string' ? r.source_call_id : undefined,
              name: String(calls[idx]?.function_name ?? 'tool'),
              response: typeof r.content === 'string' ? { result: r.content } : (r.content ?? r),
            },
          })),
        },
      });
    }
  }
  return {
    // The id asked for, so a caller that opened this trace sees the session it named.
    id: traceId,
    appName: agentId(app),
    userId,
    state: {},
    events,
    lastUpdateTime: lastTs,
    ...finalMetricsOf('final_metrics' in doc ? doc.final_metrics : undefined),
  };
};

export const listLogs = async (
  client: HubClient,
  app: string,
  deploymentId: string,
  q: LogsQuery = {},
): Promise<LogsResponse> => {
  const scope = resolveDeploymentScope(client, app, deploymentId, q.resource);
  const doc = await client.listLogs(agentId(app), {
    env: scope.env,
    ...(scope.resource ? { resource: scope.resource } : {}),
    since: q.after ?? q.start,
    ...(q.end ? { until: q.end } : {}),
    severity: q.severity,
    query: q.query,
    page_token: q.pageToken,
  });
  const entries: LogEntry[] = doc.entries.map((e, i) => ({
    id: e.id || `${deploymentId}-log-${i}`,
    timestamp: e.timestamp,
    severity: e.severity,
    log: e.log,
    message: e.message,
    ...(e.revision !== undefined ? { revision: e.revision } : {}),
    ...(e.instance !== undefined ? { instance: e.instance } : {}),
    ...(e.trace !== undefined ? { trace: e.trace } : {}),
    ...(e.httpRequest ? { httpRequest: e.httpRequest } : {}),
    ...(e.payload ? { payload: e.payload } : {}),
    ...(e.labels ? { labels: e.labels } : {}),
  }));
  return {
    entries,
    nextPageToken: doc.nextPageToken ?? doc.next_page_token,
    filter: doc.filter ?? '',
    consoleUrl: doc.consoleUrl ?? '',
    ...(doc.telemetry ? { telemetry: doc.telemetry } : {}),
  };
};

function mapDeploymentMetricsDoc(doc: DeploymentMetricsDoc): MetricsResponse {
  const summaries: MetricSummary[] = (doc.summaries ?? []).map((s) => ({
    id: s.id,
    label: s.label,
    unit: s.unit,
    ...(typeof s.value === 'number' && Number.isFinite(s.value) ? { value: s.value } : {}),
    ...(typeof s.detail === 'string' && s.detail ? { detail: s.detail } : {}),
    ...(typeof s.rate === 'number' && Number.isFinite(s.rate) ? { rate: s.rate } : {}),
    ...(typeof s.previous_rate === 'number' && Number.isFinite(s.previous_rate) ? { previousRate: s.previous_rate } : {}),
  }));
  const charts: MetricChart[] = (doc.charts ?? []).map((c) => ({
    id: c.id,
    title: c.title,
    unit: c.unit,
    kind: c.kind,
    series: (c.series ?? []).map((ser) => ({
      name: ser.name,
      color: ser.color,
      points: (ser.points ?? []).map((p) =>
        typeof p.value === 'number' && Number.isFinite(p.value) ? { time: p.time, value: p.value } : { time: p.time },
      ),
    })),
    ...(typeof c.error === 'string' && c.error ? { error: c.error } : {}),
  }));
  return {
    start: doc.start,
    end: doc.end,
    bucketSeconds: doc.bucket_seconds,
    summaries,
    charts,
    ...(typeof doc.console_url === 'string' && doc.console_url ? { consoleUrl: doc.console_url } : {}),
  };
}

/**
 * Reads Cloud Monitoring deployment metrics via `HubClient.getAgentMetrics` (`GET /api/v1/agents/{agent}/metrics`).
 * Offline sample metrics come from `OfflineHubClient.getAgentMetrics`.
 */
export const getMetrics = async (
  client: HubClient,
  app: string,
  deploymentId: string,
  range: MetricsRange,
  signal?: AbortSignal,
): Promise<MetricsResponse> => {
  const agent = agentId(app);
  const scope = resolveDeploymentScope(client, app, deploymentId);
  const env = scope.env;
  const list = peekAgentsList(client);
  const rows = (list?.rows ?? []).filter((r) => (r.agent === agent || r.agent === app) && r.target !== 'local');
  const matched =
    rows.find((r) => deploymentRowId(r) === deploymentId) ??
    (scope.resource ? rows.find((r) => rowResourcePath(r) === scope.resource) : undefined) ??
    rows.find((r) => r.env === env) ??
    (rows.length === 1 ? rows[0] : undefined);
  const isExt = matched !== undefined && (matched.extension !== undefined || !isUserTarget(matched.target));
  const [whereProject, whereRegion] =
    matched && !matched.env && matched.where.includes(' / ') ? matched.where.split(' / ').map((s) => s.trim()) : [];
  const query = {
    ...(matched?.env ? { env: matched.env } : env ? { env } : {}),
    ...(scope.resource ? { resource: scope.resource } : {}),
    ...(isExt ? { target: matched.target, ...(matched.fleet ? { fleet: matched.fleet } : {}) } : {}),
    ...(whereProject ? { project: whereProject } : {}),
    ...(whereRegion ? { region: whereRegion } : {}),
    range,
  };
  const doc = signal
    ? await client.getAgentMetrics(agent, query, signal)
    : await client.getAgentMetrics(agent, query);
  return mapDeploymentMetricsDoc(doc);
};
