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
  HubError,
  RUNTIME_USER_ID,
  hubClientId,
  hubKeys,
  hubQueryClient,
  hubQueryClientFor,
  isDeployTarget,
  mergeUnlistedRows,
  peekAgentsList,
  peekUnlistedAgents,
  readAgentsList,
  readHubInfo,
  readHubSession,
  readUnlistedAgents,
  runtimeReachabilityQuery,
  toAdkAppGraph,
  type AgentRow,
  type AgentsList,
  type HubClient,
  type LiveQuery,
  type LiveSocket,
  type RuntimeTarget,
} from '../../hub/index.ts';
import { agentOfPath } from '../../routes.ts';
import { compareEnvServing } from '../../lib/environment.ts';
import { ADK_LIVE_NOT_AVAILABLE, ADK_PLAYGROUND_NO_DEPLOYED_ENV } from '../../copy.ts';
import { classifyRowState } from '../fleet/rowState.ts';
import type {
  AdkAppGraph,
  AdkEvent,
  AdkPart,
  AdkRunRequest,
  AdkSession,
  AdkSpan,
  Deployment,
  GraphNoteCause,
} from './adkTypes.ts';
import { rootOnlyGraph } from './appInfo.ts';
import { isEndpointRow } from './extensionRowsModel.ts';

const enc = encodeURIComponent;
const RESOURCE_PATH = /^projects\/([^/]+)\/locations\/([^/]+)\/(?:services|reasoningEngines)\/([^/]+)$/;

export const agentId = (app: string): string => app.split('__variant_')[0];

/** Reads `?repo=` from the active browser URL when the page is currently viewing `app` (for same-name local repos). */
export function pageRepoFor(app: string): string | undefined {
  if (!app || typeof window === 'undefined') return undefined;
  const raw = window.location.hash ? window.location.hash.replace(/^#/, '') : `${window.location.pathname}${window.location.search}`;
  const [route = '', search = ''] = raw.split('?');
  if (!search) return undefined;
  const repo = new URLSearchParams(search).get('repo')?.trim();
  if (!repo) return undefined;
  return agentOfPath(route) === agentId(app) ? repo : undefined;
}

export const rowDeploymentId = (row: AgentRow): string | undefined => {
  const raw = (row as AgentRow & Record<string, unknown>).deployment_id;
  return typeof raw === 'string' && raw.trim() ? raw.trim() : undefined;
};

export const rowResourcePath = (row: AgentRow): string | undefined => {
  const raw = (row as AgentRow & Record<string, unknown>).resource;
  if (typeof raw === 'string' && raw.trim()) return raw.trim();
  return [row.url, row.where].map((s) => s?.trim() ?? '').find((s) => RESOURCE_PATH.test(s));
};

const rowEnvName = (row: AgentRow): string | undefined =>
  row.env || (row.stage && row.stage !== 'Build' ? row.stage.toLowerCase() : undefined);

/** Base deployment card/row id before collision disambiguation. */
export const deploymentRowId = (row: AgentRow): string => {
  const extra = row as AgentRow & Record<string, unknown>;
  if (typeof extra.id === 'string' && extra.id) return extra.id;
  const suffixBase = rowEnvName(row) || row.target;
  const depId = rowDeploymentId(row);
  return depId ? `${row.agent}-${suffixBase}-${depId}` : `${row.agent}-${suffixBase}`;
};

/** Resolves a deployment's environment from its metadata before falling back to id parsing. */
export const deploymentEnvOf = (
  app: string,
  d: Pick<Deployment, 'id' | 'env' | 'labels' | 'stage'>,
): string => d.env || d.labels?.env || (d.stage && d.stage !== 'Build' ? d.stage.toLowerCase() : undefined) || envFromDeploymentId(app, d.id);

/** Returns canonical resource path for unlisted or multi-deployment rows so operate calls disambiguate cleanly. */
export const deploymentScopeResource = (
  d: Pick<Deployment, 'agent' | 'env' | 'labels' | 'stateKind' | 'resourceName' | 'deploymentId'>,
  deployments?: readonly Deployment[],
): string | undefined => {
  if (!d.resourceName) return undefined;
  if (d.stateKind === 'unlisted' || Boolean(d.deploymentId)) return d.resourceName;
  const env = d.env ?? d.labels?.env;
  if (deployments && env) {
    const siblings = deployments.filter((x) => x.agent === d.agent && (x.env ?? x.labels?.env) === env).length;
    if (siblings > 1) return d.resourceName;
  }
  return undefined;
};

/** Resolves `{ env, resource? }` for any `deploymentId` (including `<agent>-<env>-<deployment_id>`) from cached agent rows. */
export const resolveDeploymentScope = (
  client: HubClient,
  app: string,
  deploymentId: string,
  explicitResource?: string,
): { env: string; resource?: string } => {
  const agent = agentId(app);
  const merged = mergeUnlistedRows(peekAgentsList(client) ?? undefined, peekUnlistedAgents(client) ?? undefined)?.rows ?? [];
  const rows = merged.filter((r) => (r.agent === agent || r.agent === app) && isDeployTarget(r.target));
  let matched = rows.find((r) => deploymentRowId(r) === deploymentId);
  if (!matched && deploymentId.includes('~')) {
    const baseId = deploymentId.slice(0, deploymentId.lastIndexOf('~'));
    matched = rows.find((r) => deploymentRowId(r) === baseId && rowResourcePath(r));
  }
  if (!matched) {
    const fallbackEnv = envFromDeploymentId(app, deploymentId);
    const byEnv = rows.filter((r) => rowEnvName(r) === fallbackEnv);
    if (byEnv.length === 1) matched = byEnv[0];
  }
  const resolvedEnv = (matched ? rowEnvName(matched) || matched.target : undefined) || envFromDeploymentId(app, deploymentId);
  if (explicitResource?.trim()) return { env: resolvedEnv, resource: explicitResource.trim() };
  if (matched) {
    const sameEnvCount = rows.filter((r) => rowEnvName(r) === resolvedEnv).length;
    if (classifyRowState(matched) === 'unlisted' || Boolean(rowDeploymentId(matched)) || sameEnvCount > 1) {
      const resource = rowResourcePath(matched);
      if (resource) return { env: resolvedEnv, resource };
    }
    return { env: resolvedEnv };
  }
  const unlistedRes = unlistedResourceFor(client, app, deploymentId);
  return unlistedRes ? { env: resolvedEnv, resource: unlistedRes } : { env: resolvedEnv };
};

/** Resolves a deployment row id (`<agent>-<env>`) to the environment name `HubClient` expects. */
export const envFromDeploymentId = (app: string, deploymentId: string): string => {
  const prefix = `${agentId(app)}-`;
  return deploymentId.startsWith(prefix) ? deploymentId.slice(prefix.length) : deploymentId;
};

/** Canonical resource path of an unlisted row matching `app` + `envOrDeploymentId` when no registered row owns that env. */
export const unlistedResourceFor = (client: HubClient, app: string, envOrDeploymentId?: string): string | undefined => {
  if (!envOrDeploymentId) return undefined;
  const agent = agentId(app);
  const env = envFromDeploymentId(app, envOrDeploymentId);
  const rows = (peekAgentsList(client)?.rows ?? []).filter(
    (r) => (r.agent === agent || r.agent === app) && isDeployTarget(r.target),
  );
  // Registered rows resolve through the catalog without an explicit resource.
  if (rows.some((r) => classifyRowState(r) !== 'unlisted' && r.env === env)) return undefined;
  // Unlisted rows have no env; their deployment's env is the lowercased stage, as `mapAgentRowToDeployment` names it.
  const unlisted = rows.filter((r) => classifyRowState(r) === 'unlisted' && (r.env || r.stage?.toLowerCase()) === env);
  for (const row of unlisted) {
    const resource = [row.url, row.where].map((s) => s?.trim() ?? '').find((s) => RESOURCE_PATH.test(s));
    if (resource) return resource;
  }
  return undefined;
};

/** Read `agents-list/v1` including cached `?unlisted=1` rows, fetching `?unlisted=1` if `app` was not in the main list. */
export async function readAgentsRowsFor(
  client: HubClient,
  app: string,
  options?: { partial?: boolean },
): Promise<AgentsList> {
  const agent = agentId(app);
  const base = await readAgentsList(client, options);
  const cached = peekUnlistedAgents(client);
  const merged = mergeUnlistedRows(base, cached ?? undefined) ?? base;
  const found = merged.rows.some((r) => r.agent === agent || r.agent === app);
  if (found || options?.partial || cached !== null) return merged;
  const extra = await readUnlistedAgents(client).catch(() => null);
  return mergeUnlistedRows(merged, extra ?? undefined) ?? merged;
}

/**
 * Single runtime target builder: local agent runtime when `env` is omitted (carrying `repo` when two local
 * repos share the agent's name), or deployed environment runtime `{ agent, env }` when `env` is given.
 */
export const runtimeTarget = (
  client: HubClient,
  app: string,
  env?: string,
  resource?: string,
  repo?: string | null,
): RuntimeTarget => {
  const agent = agentId(app);
  if (!env) {
    const resolvedRepo = repo?.trim() || pageRepoFor(app);
    return resolvedRepo ? { agent, repo: resolvedRepo } : agent;
  }
  const resolvedResource = resource ?? unlistedResourceFor(client, app, env);
  return resolvedResource ? { agent, env, resource: resolvedResource } : { agent, env };
};

/** The first deployed env of an agent: the agents list's rows that have an env (or stage for unlisted rows) and run somewhere other than locally, preferring the highest serving tier (`compareEnvServing`). */
export const firstDeployedEnv = async (client: HubClient, app: string): Promise<string | undefined> => {
  const agent = agentId(app);
  const { rows } = await readAgentsRowsFor(client, app);
  const deployed = rows.filter(
    (r) => (r.agent === agent || r.agent === app) && isEndpointRow(r) && (r.env || r.stage) && classifyRowState(r) !== 'missing',
  );
  if (deployed.length === 0) return undefined;
  deployed.sort(compareEnvServing);
  const best = deployed[0];
  return best.env || (best.stage ? best.stage.toLowerCase() : undefined);
};

const hasLocalTarget = async (client: HubClient, app: string): Promise<boolean> => {
  const agent = agentId(app);
  const { rows } = await readAgentsList(client);
  return rows.some((r) => (r.agent === agent || r.agent === app) && r.target === 'local');
};

export function clearRuntimeAppNameCache(client?: HubClient): void {
  const shared = hubQueryClient();
  if (client) {
    const key = hubKeys.runtimeReachabilityForClient(hubClientId(client));
    shared.removeQueries({ queryKey: key });
    const bound = hubQueryClientFor(client);
    if (bound !== shared) bound.removeQueries({ queryKey: key });
  } else {
    shared.removeQueries({ queryKey: hubKeys.runtimeReachabilityAll });
  }
}

const isRuntimeUnreachableStatus = (err: unknown): boolean =>
  err instanceof HubError && (err.status === 502 || err.status === 503 || err.status === 504);

async function resolveRuntimeAppName(
  client: HubClient,
  app: string,
  envOrTarget?: string | RuntimeTarget,
  repo?: string | null,
  options?: { rethrowUnreachable?: boolean },
): Promise<string> {
  const base = agentId(app);
  let target: RuntimeTarget;
  if (typeof envOrTarget === 'object' && envOrTarget !== null) {
    target = envOrTarget;
  } else if (typeof envOrTarget === 'string') {
    target =
      envOrTarget === base || envOrTarget === app
        ? runtimeTarget(client, app, undefined, undefined, repo)
        : runtimeTarget(client, app, envOrTarget);
  } else {
    target = runtimeTarget(client, app, undefined, undefined, repo);
  }

  const query = runtimeReachabilityQuery(client, target);
  const qc = hubQueryClientFor(client);
  try {
    const apps = await qc.fetchQuery(query);
    if (apps.includes(base)) return base;
    if (apps.includes(app)) return app;
    if (apps.length > 0) return apps[0];
    // Do not pin an empty list forever: a cold runtime may still be registering its apps.
    qc.removeQueries({ queryKey: query.queryKey, exact: true, type: 'inactive' });
    return base;
  } catch (err) {
    // Evict failed probes so transient cold-start 5xx/network errors retry on the next switch or request.
    qc.removeQueries({ queryKey: query.queryKey, exact: true, type: 'inactive' });
    if (options?.rethrowUnreachable && isRuntimeUnreachableStatus(err)) {
      throw err;
    }
    return base;
  }
}

/**
 * Resolves the app name served by the runtime: the agent id if listed,
 * else the only app, else the first. Cached in `hubQueryClientFor(client)` via `runtimeReachabilityQuery`.
 */
export function runtimeAppName(
  client: HubClient,
  app: string,
  envOrTarget?: string | RuntimeTarget,
  repo?: string | null,
): Promise<string> {
  return resolveRuntimeAppName(client, app, envOrTarget, repo);
}

export interface ChatScope {
  target: RuntimeTarget;
  userId: string;
  app: string;
}

const chatTarget = async (
  client: HubClient,
  app: string,
  env: string | undefined,
  userId: string,
  repo?: string | null,
  resource?: string,
): Promise<Pick<ChatScope, 'target' | 'userId'>> => {
  // An unreadable session means no remote host to honor: keep the local behavior rather than block chat.
  const session = await readHubSession(client).catch(() => null);
  let targetEnv = env;
  let targetUserId = userId;
  if (session?.host === 'remote') {
    targetEnv = env ?? (await firstDeployedEnv(client, app));
    if (!targetEnv) throw new HubError(ADK_PLAYGROUND_NO_DEPLOYED_ENV, 409, 'no_deployment');
    targetUserId = session.chat_user_id ?? userId;
  } else if (!env && !(await hasLocalTarget(client, app))) {
    // For catalog-only agents (no local target row), target the deployed environment.
    targetEnv = await firstDeployedEnv(client, app);
  }
  return {
    target: runtimeTarget(client, app, targetEnv, targetEnv ? resource : undefined, targetEnv ? undefined : repo),
    userId: targetUserId,
  };
};

/**
 * Where a runtime call goes and who it runs as. Locally that is the agent's own runtime and the caller's user id.
 * On a remote host (the team instance) there is no local runtime and the proxy only serves `chat_user_id`, so the call
 * targets a deployed env (the one asked for, else the agent's first) and runs as `chat_user_id`.
 * Also resolves the runtime's served app name (`app`) so chat and graph share one resolution path.
 */
export const chatScope = async (
  client: HubClient,
  app: string,
  env: string | undefined,
  userId: string,
  repo?: string | null,
  resource?: string,
): Promise<ChatScope> => {
  const { target, userId: targetUserId } = await chatTarget(client, app, env, userId, repo, resource);
  const resolvedApp = await resolveRuntimeAppName(client, app, target, undefined, { rethrowUnreachable: true });
  return { target, userId: targetUserId, app: resolvedApp };
};

/**
 * For catalog-only agents (no local row), picks the deployed environment
 * from the agents-list row, preferring the furthest stage.
 */
export async function resolveGraphEnv(client: HubClient, app: string): Promise<string | undefined> {
  try {
    if (await hasLocalTarget(client, app)) return undefined;
    return await firstDeployedEnv(client, app);
  } catch {
    return undefined;
  }
}

export function graphNoteFromError(err: unknown): GraphNoteCause | null {
  if (err instanceof HubError) {
    const status = err.status;
    const msg = err.message || '';
    const code = err.code ?? '';

    if (status === 400 && /not an llm\s*agent|non-llm/i.test(msg)) {
      return 'non-llm-root';
    }

    if (status === 501) {
      if (
        msg.includes('team instance cannot chat to Cloud Run') ||
        msg.includes('team instance cannot chat to this older') ||
        (msg.includes('Cloud Run') && msg.includes('Open locally'))
      ) {
        return 'team-cloud-run';
      }
      if (msg.includes('Identity-Aware Proxy') || msg.includes('(IAP)') || msg.includes('IAP')) {
        return 'iap';
      }
      if (msg.includes('Legacy :streamQuery') || msg.includes(':streamQuery')) {
        return 'legacy-engine';
      }
      return 'unavailable';
    }

    // A sample-fleet agent (research build) has no runtime: say so, not "not an ADK runtime".
    if (code === 'sample_agent') return 'sample-agent';

    if (status === 404) {
      if (msg.includes('Reasoning Engine Execution failed')) {
        return 'not-adk-server';
      }
      return 'not-adk-runtime';
    }

    if (status === 500) {
      return 'server-error';
    }

    if (code === 'instance_not_authorized') {
      return 'instance-not-authorized';
    }

    if (status === 502 || status === 503) {
      return 'runtime-unreachable';
    }

    if (status === 401 || code === 'not_signed_in') {
      return 'not-signed-in';
    }

    if (status === 403) {
      if (code === 'cloud_run_refused' || code === 'cloud_run_audience_missing') {
        return 'team-cloud-run';
      }
      return 'permission-denied';
    }

    if (status === 409) {
      return 'no-deployment';
    }
  }
  if (err instanceof TypeError || (err instanceof Error && /network|fetch|connection/i.test(err.message))) {
    return 'runtime-unreachable';
  }
  return null;
}

/** True when chat has nowhere to go: a remote host and an agent with no deployed env. */
export const isChatUnavailable = async (client: HubClient, app: string, repo?: string | null): Promise<boolean> =>
  chatScope(client, app, undefined, RUNTIME_USER_ID, repo).then(
    () => false,
    (err) => err instanceof HubError && err.code === 'no_deployment',
  );

/** The local agents: the rows without extension rows hold every local row, so this skips waiting on the extensions. */
export const listApps = async (client: HubClient): Promise<string[]> => {
  const { rows } = await readAgentsList(client, { partial: true });
  return [...new Set(rows.filter((r) => r.target === 'local').map((r) => r.agent))];
};

export const getVersion = async (client: HubClient): Promise<{ version: string; language?: string }> => {
  const info = await readHubInfo(client);
  const adkVersion = info.runtimes?.find((r) => r.adk_version)?.adk_version;
  return { version: adkVersion ?? info.cli.cli_version };
};

const sessionsBase = (app: string, userId: string) => `/apps/${enc(app)}/users/${enc(userId)}/sessions`;

const deployedSessionStoreRefusal = () =>
  new HubError('Deployed agent sessions are not read or modified from ACC; use Traces instead.', 404, 'not_found');

const throwIfAborted = (signal?: AbortSignal) => {
  if (signal?.aborted) {
    throw signal.reason ?? new DOMException('Aborted', 'AbortError');
  }
};

/**
 * Scope for runtime session-store and artifact operations.
 * Refuses deployed targets (`env` set, `host: 'remote'`, or catalog-only agents with a deployed env) before any network call.
 */
const localSessionScope = async (
  client: HubClient,
  app: string,
  env: string | undefined,
  userId: string,
  repo?: string | null,
  signal?: AbortSignal,
): Promise<ChatScope> => {
  throwIfAborted(signal);
  if (env && env !== 'local') throw deployedSessionStoreRefusal();
  const session = await readHubSession(client).catch(() => null);
  throwIfAborted(signal);
  if (session?.host === 'remote') throw deployedSessionStoreRefusal();
  const agent = agentId(app);
  const { rows } = await readAgentsList(client);
  throwIfAborted(signal);
  const hasLocal = rows.some((r) => (r.agent === agent || r.agent === app) && r.target === 'local');
  const hasDeployed = rows.some(
    (r) => (r.agent === agent || r.agent === app) && r.target !== 'local' && (r.env || r.stage) && classifyRowState(r) !== 'missing',
  );
  if (!hasLocal && hasDeployed) {
    throw deployedSessionStoreRefusal();
  }
  const target = runtimeTarget(client, app, undefined, undefined, repo);
  const resolvedApp = await resolveRuntimeAppName(client, app, target, undefined, { rethrowUnreachable: true });
  throwIfAborted(signal);
  return { target, userId, app: resolvedApp };
};

export const listSessions = async (
  client: HubClient,
  app: string,
  userId: string,
  env?: string,
  repo?: string | null,
  signal?: AbortSignal,
): Promise<AdkSession[]> => {
  const scope = await localSessionScope(client, app, env, userId, repo, signal);
  if (scope.userId === RUNTIME_USER_ID) {
    return signal ? client.listSessions(scope.target, scope.app, signal) : client.listSessions(scope.target, scope.app);
  }
  const path = sessionsBase(scope.app, scope.userId);
  return signal ? client.runtime(scope.target).request<AdkSession[]>(path, { signal }) : client.runtime(scope.target).request<AdkSession[]>(path);
};

export const getSession = async (
  client: HubClient,
  app: string,
  userId: string,
  sessionId: string,
  env?: string,
  repo?: string | null,
  signal?: AbortSignal,
): Promise<AdkSession> => {
  const scope = await localSessionScope(client, app, env, userId, repo, signal);
  if (scope.userId === RUNTIME_USER_ID) {
    return signal
      ? client.getRuntimeSession(scope.target, scope.app, sessionId, signal)
      : client.getRuntimeSession(scope.target, scope.app, sessionId);
  }
  const path = `${sessionsBase(scope.app, scope.userId)}/${enc(sessionId)}`;
  return signal ? client.runtime(scope.target).request<AdkSession>(path, { signal }) : client.runtime(scope.target).request<AdkSession>(path);
};

/** A new session's starting point: earlier events and the state they left (`CreateSessionRequest`, ADK 2.7.1+ validates them). */
export interface SessionSeed {
  events: AdkEvent[];
  state: Record<string, unknown>;
}

export const createSession = async (
  client: HubClient,
  app: string,
  userId: string,
  env?: string,
  seed?: SessionSeed,
  repo?: string | null,
  resource?: string,
): Promise<AdkSession> => {
  const scope = await chatScope(client, app, env, userId, repo, resource);
  if (seed && typeof scope.target !== 'string' && scope.target.env) throw deployedSessionStoreRefusal();
  return client
    .runtime(scope.target)
    .request<AdkSession>(sessionsBase(scope.app, scope.userId), { method: 'POST', body: seed ?? {} });
};

/**
 * Agent Identity's last sign-in step (adk web's `finalizeAgentIdentityCredential`): the runtime's
 * `POST /agent-identity/finalize` stores the person's token in the credential vault, for the tool to fetch on its re-run.
 */
export const finalizeAgentIdentity = async (
  client: HubClient,
  app: string,
  userId: string,
  body: { connectorName: string; userIdValidationState: string; consentNonce: string },
  env?: string,
  repo?: string | null,
): Promise<void> => {
  const scope = await chatScope(client, app, env, userId, repo);
  await client
    .runtime(scope.target)
    .request<unknown>('/agent-identity/finalize', { method: 'POST', body: { ...body, userId: scope.userId } });
};

export const deleteSession = async (
  client: HubClient,
  app: string,
  userId: string,
  sessionId: string,
  env?: string,
  repo?: string | null,
): Promise<void> => {
  const scope = await localSessionScope(client, app, env, userId, repo);
  await client
    .runtime(scope.target)
    .request<void>(`${sessionsBase(scope.app, scope.userId)}/${enc(sessionId)}`, { method: 'DELETE' });
};

/** The state key `adk web` keeps a session's own details under; `displayName` is the name it was given. */
export const SESSION_METADATA_KEY = '__session_metadata__';

/** The name a session was given (`adk web`'s rename), or undefined when it has none. */
export const sessionDisplayName = (session: Pick<AdkSession, 'state'> | null | undefined): string | undefined => {
  const metadata = session?.state?.[SESSION_METADATA_KEY];
  const name = metadata && typeof metadata === 'object' ? (metadata as Record<string, unknown>).displayName : undefined;
  return typeof name === 'string' && name.trim() ? name.trim() : undefined;
};

/**
 * Names a session as `adk web` does: a PATCH whose state delta sets `__session_metadata__.displayName`, keeping the
 * key's other fields (`session.state`, as last read). The runtime adds a state-only event and answers the session.
 */
export const renameSession = async (
  client: HubClient,
  app: string,
  userId: string,
  session: Pick<AdkSession, 'id' | 'state'>,
  displayName: string,
  env?: string,
  repo?: string | null,
): Promise<AdkSession> => {
  const scope = await localSessionScope(client, app, env, userId, repo);
  const metadata = session.state?.[SESSION_METADATA_KEY];
  const kept = metadata && typeof metadata === 'object' ? (metadata as Record<string, unknown>) : {};
  return client
    .runtime(scope.target)
    .request<AdkSession>(`${sessionsBase(scope.app, scope.userId)}/${enc(session.id)}`, {
      method: 'PATCH',
      body: { stateDelta: { [SESSION_METADATA_KEY]: { ...kept, displayName } } },
    });
};

const isAdkFramework = (framework?: string): boolean => {
  const norm = (framework ?? '').trim().toLowerCase();
  return norm === 'google-adk' || norm === 'adk' || norm.startsWith('adk-') || norm.startsWith('adk_') || norm.startsWith('google-adk');
};

/**
 * True unless an agent's rows explicitly identify a non-ADK runtime.
 * Unknown metadata (e.g. an agent added via `hub add <resource>` without `--framework`, or older
 * records lacking `framework` and `protocols`) returns true so ADK agents keep their graph, while
 * explicit non-ADK rows (e.g. LangGraph/custom A2A containers) skip probing and avoid cold-starting
 * Cloud Run just to receive a 404.
 */
export function rowsAdvertiseAdkAppInfo(rows: readonly AgentRow[], targetEnv?: string): boolean {
  const env = targetEnv?.trim();
  const scoped = env ? rows.filter((r) => r.env?.toLowerCase() === env.toLowerCase()) : rows;
  const localRows = env ? [] : scoped.filter((r) => r.target === 'local');
  const checkRows = localRows.length > 0 ? localRows : scoped;
  if (checkRows.length === 0) return true;

  return checkRows.some((r) => {
    if (Array.isArray(r.protocols) && r.protocols.length > 0) {
      return r.protocols.includes('adk');
    }
    if (r.framework && r.framework.trim()) {
      return isAdkFramework(r.framework);
    }
    return true;
  });
}

/**
 * The agent's topology from the canonical Hub `GET /api/v1/agents/{agent}/graph` route (`agent-graph/v1`), mapped
 * through `toAdkAppGraph`. Explicit non-ADK rows short-circuit to `rootOnlyGraph(app, 'unavailable')`, and mapped
 * runtime/proxy errors fall back to `rootOnlyGraph` with a note.
 */
export const buildGraph = async (
  client: HubClient,
  app: string,
  env?: string,
  repo?: string | null,
  explicitResource?: string,
): Promise<AdkAppGraph> => {
  const cached = peekAgentsList(client);
  const base = agentId(app);
  const mine = cached?.rows.filter((r) => r.agent === base || r.agent === app) ?? [];
  if (mine.length > 0 && !rowsAdvertiseAdkAppInfo(mine, env)) {
    return rootOnlyGraph(app, 'unavailable');
  }
  try {
    const session = await readHubSession(client).catch(() => null);
    let targetEnv = env && env.toLowerCase() !== 'local' ? env : undefined;
    if (session?.host === 'remote') {
      targetEnv = targetEnv ?? (await firstDeployedEnv(client, app));
      if (!targetEnv) throw new HubError(ADK_PLAYGROUND_NO_DEPLOYED_ENV, 409, 'no_deployment');
    } else if (!targetEnv && !(await hasLocalTarget(client, app))) {
      targetEnv = await firstDeployedEnv(client, app);
    }
    const resolvedRepo = targetEnv ? undefined : (repo?.trim() || pageRepoFor(app));
    const resource = targetEnv ? (explicitResource ?? unlistedResourceFor(client, app, targetEnv)) : undefined;
    const doc = await client.getAgentGraph(base, {
      ...(targetEnv ? { env: targetEnv } : {}),
      ...(resolvedRepo ? { repo: resolvedRepo } : {}),
      ...(resource ? { resource } : {}),
    });
    return toAdkAppGraph(doc);
  } catch (err) {
    const note = graphNoteFromError(err);
    if (note) return rootOnlyGraph(app, note);
    throw err;
  }
};

export const listArtifacts = async (
  client: HubClient,
  app: string,
  userId: string,
  sessionId: string,
  env?: string,
  repo?: string | null,
): Promise<string[]> => {
  const scope = await localSessionScope(client, app, env, userId, repo);
  return client.runtime(scope.target).request<string[]>(`${sessionsBase(scope.app, scope.userId)}/${enc(sessionId)}/artifacts`);
};

/** An artifact's latest version, or `version` when given (ADK keeps every save of a name as a new version). */
export const getArtifact = async (
  client: HubClient,
  app: string,
  userId: string,
  sessionId: string,
  name: string,
  env?: string,
  version?: number,
  repo?: string | null,
): Promise<AdkPart> => {
  const scope = await localSessionScope(client, app, env, userId, repo);
  const path = `${sessionsBase(scope.app, scope.userId)}/${enc(sessionId)}/artifacts/${enc(name)}`;
  return client.runtime(scope.target).request<AdkPart>(version === undefined ? path : `${path}/versions/${version}`);
};

/** Span and trace ids are 64- and 128-bit integers: quote them before JSON.parse rounds them. */
const quoteIds = (text: string) => text.replace(/("(?:span_id|trace_id|parent_span_id)"\s*:\s*)(\d+)/g, '$1"$2"');

export async function getSessionTrace(
  client: HubClient,
  app: string,
  sessionId: string,
  env?: string,
  repo?: string | null,
): Promise<AdkSpan[]> {
  if (env && env !== 'local') return [];
  try {
    const { target } = await chatTarget(client, app, undefined, RUNTIME_USER_ID, repo);
    if (typeof target !== 'string' && target.env) return [];
    const spans = await client
      .runtime(target)
      .request<AdkSpan[]>(`/debug/trace/session/${enc(sessionId)}`, {
        parse: (text) => JSON.parse(quoteIds(text)),
      });
    return (Array.isArray(spans) ? spans : []).map((s) => ({ ...s, parent_span_id: s.parent_span_id ?? null }));
  } catch (err) {
    if (err instanceof HubError && (err.code === 'not_available' || err.status === 404 || err.status === 501)) return [];
    throw err;
  }
}

/** Attributes of the call_llm span behind an event: the LLM request and response it carried. */
export const getEventTrace = async (
  client: HubClient,
  app: string,
  eventId: string,
  env?: string,
  repo?: string | null,
): Promise<Record<string, unknown>> =>
  client.getDebugTrace((await chatTarget(client, app, env, RUNTIME_USER_ID, repo)).target, eventId);

export interface RunHandlers {
  onEvent: (event: AdkEvent) => void;
  signal?: AbortSignal;
}

const ENV_RUN_PATH = /^\/agents\/[^/]+\/envs\/([^/]+)\/runtime\/run_sse$/;

function envFromTargetOrPath(envOrPath?: string): string | undefined {
  if (!envOrPath) return undefined;
  const matched = ENV_RUN_PATH.exec(envOrPath);
  if (matched) return decodeURIComponent(matched[1]);
  return envOrPath.startsWith('/') ? undefined : envOrPath;
}

/**
 * POST a turn to `run_sse` on the local or deployed runtime via `HubClient`
 * and hand each event to `onEvent` as it arrives. Resolves when the stream ends.
 */
export async function runSse(
  client: HubClient,
  body: AdkRunRequest,
  { onEvent, signal }: RunHandlers,
  envOrPath?: string,
  repo?: string | null,
  resource?: string,
): Promise<void> {
  const env = envFromTargetOrPath(envOrPath);
  const scope = await chatScope(client, body.appName, env, body.userId, repo, resource);
  const runBody =
    scope.app === body.appName
      ? { ...body, userId: scope.userId }
      : { ...body, appName: scope.app, userId: scope.userId };
  for await (const event of client.runSse(scope.target, scope.app, runBody, signal)) {
    onEvent(event);
  }
}

/**
 * Opens ADK's `/run_live` socket for a session on the local or deployed runtime, through the hub. Resolves where and
 * as whom the same way `runSse` does (`chatScope`), so on the team instance it runs as `chat_user_id`.
 */
export async function openLiveSocket(
  client: HubClient,
  app: string,
  env: string | undefined,
  userId: string,
  sessionId: string,
  modalities: LiveQuery['modalities'] = ['AUDIO'],
  repo?: string | null,
  resource?: string,
): Promise<LiveSocket> {
  const scope = await chatScope(client, app, env, userId, repo, resource);
  if (!client.openLive) throw new HubError(ADK_LIVE_NOT_AVAILABLE, 501, 'not_implemented');
  return client.openLive(scope.target, {
    app_name: scope.app,
    user_id: scope.userId,
    session_id: sessionId,
    modalities,
  });
}
