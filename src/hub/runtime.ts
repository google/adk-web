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

// The per-agent runtime passthrough. agents-cli starts each agent's runtime API server (`adk api_server`, the harness
// runtime, or an extension's runtime) and the hub forwards `/api/v1/agents/{agent}/runtime/<path>` to it
// unchanged. Bodies are the runtime's own, so these helpers reuse the playground's ADK types. They sit on
// `RuntimeClient`, so both transports share them and only differ in how `request` and `sse` answer.
import type { AdkEvent, AdkSession } from './adkTypes.ts';
import { HubError } from './HubClient.ts';
import type { A2aAgentCard, AppInfo, RuntimeRunRequest } from './types.ts';

/** The ADK user id runtime calls use: local ACC serves one person. */
export const RUNTIME_USER_ID = 'user';

const enc = encodeURIComponent;

export type RuntimeMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface RuntimeRequestInit {
  method?: RuntimeMethod;
  /** Sent as JSON. */
  body?: unknown;
  signal?: AbortSignal;
  /** Parses a non-empty body instead of `JSON.parse`, for example to keep 64-bit span ids as strings. */
  parse?: (text: string) => unknown;
}

/**
 * Which runtime: an agent name for its local runtime (`/api/v1/agents/{agent}/runtime`), or `{ agent, env }` for a
 * deployed environment's runtime (`/api/v1/agents/{agent}/envs/{env}/runtime`). Same runtime paths underneath.
 */
export type RuntimeTarget = string | { agent: string; env?: string; repo?: string; resource?: string };

export const targetOf = (target: RuntimeTarget): { agent: string; env?: string; repo?: string; resource?: string } =>
  typeof target === 'string' ? { agent: target } : target;

/** The hub path a target's runtime sits under, relative to /api/v1. */
export function runtimeBase(target: RuntimeTarget): string {
  const { agent, env } = targetOf(target);
  return env ? `/agents/${enc(agent)}/envs/${enc(env)}/runtime` : `/agents/${enc(agent)}/runtime`;
}

/** One agent's runtime, through the hub. `path` is the runtime's own path, such as `/list-apps`. */
export interface RuntimeClient {
  readonly agent: string;
  /** Set for a deployed environment's runtime; absent for the local one. */
  readonly env?: string;
  /** A JSON call. Resolves to the parsed body, or `undefined` for an empty one. */
  request<T = unknown>(path: string, init?: RuntimeRequestInit): Promise<T>;
  /** A POST whose answer is `text/event-stream`; yields each event's parsed `data:`. */
  sse<T = unknown>(path: string, body: unknown, signal?: AbortSignal): AsyncIterable<T>;
}

/** Refuses a path the hub would never forward: it must be absolute, and ADK Web's `/dev/*` routes are not used. */
export function checkRuntimePath(path: string): string {
  if (!path.startsWith('/') || path.startsWith('//')) throw new HubError(`Runtime path ${path} must start with one '/'.`, 0, 'bad_path');
  if (path === '/dev' || path.startsWith('/dev/') || path.startsWith('/dev?')) {
    throw new HubError(`Runtime path ${path} is a /dev route, which ACC never calls.`, 0, 'bad_path');
  }
  return path;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

const sessionsPath = (app: string) => `/apps/${enc(app)}/users/${RUNTIME_USER_ID}/sessions`;

export async function listRuntimeApps(runtime: RuntimeClient, signal?: AbortSignal): Promise<string[]> {
  const apps = await runtime.request('/list-apps', { signal });
  if (!Array.isArray(apps)) throw new HubError('/list-apps did not return a list', 200, 'bad_response');
  return apps as string[];
}

export async function listRuntimeSessions(runtime: RuntimeClient, app: string, signal?: AbortSignal): Promise<AdkSession[]> {
  const sessions = await runtime.request(sessionsPath(app), { signal });
  if (!Array.isArray(sessions)) throw new HubError(`${sessionsPath(app)} did not return a list`, 200, 'bad_response');
  return sessions as AdkSession[];
}

export async function getRuntimeSession(runtime: RuntimeClient, app: string, id: string, signal?: AbortSignal): Promise<AdkSession> {
  const path = `${sessionsPath(app)}/${enc(id)}`;
  const session = await runtime.request(path, { signal });
  if (!isRecord(session) || typeof session.id !== 'string') throw new HubError(`${path} did not return a session`, 200, 'bad_response');
  return session as unknown as AdkSession;
}

export async function* runRuntimeSse(runtime: RuntimeClient, app: string, body: RuntimeRunRequest, signal?: AbortSignal): AsyncIterable<AdkEvent> {
  const request = { ...body, appName: app, userId: body.userId ?? RUNTIME_USER_ID };
  for await (const event of runtime.sse<AdkEvent & { error?: string }>('/run_sse', request, signal)) {
    // The runtime reports a failed turn as one `{"error": ...}` event with no id.
    if (event.error && !event.id) throw new HubError(event.error, 500, 'runtime_error');
    yield event;
  }
}

export async function getRuntimeDebugTrace(runtime: RuntimeClient, eventId: string, signal?: AbortSignal): Promise<Record<string, unknown>> {
  const trace = await runtime.request(`/debug/trace/${enc(eventId)}`, { signal });
  if (!isRecord(trace)) throw new HubError('/debug/trace did not return an object', 200, 'bad_response');
  return trace;
}

/** The runtime path of an app's `app-info` route. */
const appInfoPath = (app: string): string => `/apps/${enc(app)}/app-info`;

/** The app's agent tree as the runtime describes it (`/apps/{app}/app-info`). Checks the shape it relies on. */
export async function getRuntimeAppInfo(runtime: RuntimeClient, app: string, signal?: AbortSignal): Promise<AppInfo> {
  const path = appInfoPath(app);
  const info = await runtime.request(path, { signal });
  if (!isRecord(info) || typeof info.rootAgentName !== 'string' || (info.agents !== undefined && !isRecord(info.agents))) {
    throw new HubError(`${path} did not return app info`, 200, 'bad_response');
  }
  return info as unknown as AppInfo;
}

/** The runtime path of an app's A2A agent card: where `adk api_server --a2a` and agents-cli's A2A deploys serve it. */
export const agentCardPath = (app: string): string => `/a2a/${enc(app)}/.well-known/agent-card.json`;

/**
 * The app's A2A agent card, or null when the runtime serves none (404: a runtime started without A2A, or an app with
 * no card). Any other failure throws.
 */
export async function getRuntimeAgentCard(runtime: RuntimeClient, app: string, signal?: AbortSignal): Promise<A2aAgentCard | null> {
  const path = agentCardPath(app);
  let card: unknown;
  try {
    card = await runtime.request(path, { signal });
  } catch (error) {
    if (error instanceof HubError && error.status === 404) return null;
    throw error;
  }
  if (!isRecord(card) || typeof card.name !== 'string') throw new HubError(`${path} did not return an agent card`, 200, 'bad_response');
  return card as A2aAgentCard;
}
