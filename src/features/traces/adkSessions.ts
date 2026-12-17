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

// The Playground's and Eval's view of runtime sessions: `runtimeScope.ts`'s, plus each archetype module's sample
// sessions (`playground.samples`, through the registry). A sample answers its reserved id here, so it needs no
// backend; every other session goes to the runtime through `HubClient`.
//
// It sits in `features/traces/` rather than inside `platform/core/runtimeScope.ts` because module code imports the
// data layer (`state.ts`, `runtimeScope.ts`): if the data layer loaded the registry, which loads the modules, that
// would be an import cycle (archetypes/README.md, "Boundaries"). Surfaces import this file; modules never do.
import * as api from '../../platform/core/runtimeScope.ts';
import type { HubClient } from '../../platform/query/index.ts';
import type { RunHandlers, SessionSeed } from '../../platform/core/runtimeScope.ts';
import type { AdkAppGraph, AdkRunRequest, AdkSession, AdkSpan } from '../../platform/core/adkTypes.ts';
import {
  playgroundBackendFor,
  resolvePlaygroundBackend,
  sampleSessionById,
  sampleSessions,
} from '../../archetypes/registry.ts';
import { isEvalEventId, isEvalSessionId, loadEvalSession } from '../../platform/evals/evalSession.ts';

/** An eval trial's session is read only: it lives in the run bundle, not in the agent's runtime. */
const EVAL_SESSION_READ_ONLY = 'An eval session is read only. Start a new session to chat.';

export const listSessions = async (
  client: HubClient,
  app: string,
  userId: string,
  env?: string,
  repo?: string | null,
  signal?: AbortSignal,
): Promise<AdkSession[]> => {
  if (signal?.aborted) throw signal.reason ?? new DOMException('Aborted', 'AbortError');
  const backend = env ? undefined : playgroundBackendFor(app);
  const sessions = backend
    ? await backend.listSessions(client, app, userId)
    : await api.listSessions(client, app, userId, env, repo, signal);
  const samples = env ? [] : sampleSessions().filter((s) => s.listedFor(app));
  return [...samples.map((s) => s.summary(app, userId)), ...sessions];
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
  if (signal?.aborted) throw signal.reason ?? new DOMException('Aborted', 'AbortError');
  return (
    (!env && isEvalSessionId(sessionId) ? await loadEvalSession(client, app, userId, sessionId) : undefined) ??
    (!env ? sampleSessionById(sessionId)?.session(app, userId) : undefined) ??
    ((!env ? playgroundBackendFor(app)?.getSession(client, app, userId, sessionId) : undefined) ??
      api.getSession(client, app, userId, sessionId, env, repo, signal))
  );
};

/** The agent keeps its sessions in a module's own store, so a seeded create cannot reach them. */
export const ownsSessions = (app: string): boolean => !!playgroundBackendFor(app);

export const createSession = async (client: HubClient, app: string, userId: string, env?: string, seed?: SessionSeed, repo?: string | null, resource?: string): Promise<AdkSession> => {
  const backend = env ? undefined : playgroundBackendFor(app);
  // A module's own session store has no seeded create: the caller falls back to re-running the prompts.
  if (seed && backend) throw new Error('This agent keeps its own sessions, which cannot start from earlier events.');
  return backend?.createSession(client, app, userId) ?? api.createSession(client, app, userId, env, seed, repo, resource);
};

export const deleteSession = async (client: HubClient, app: string, userId: string, sessionId: string, env?: string, repo?: string | null): Promise<void> => {
  if (!env && isEvalSessionId(sessionId)) throw new Error(EVAL_SESSION_READ_ONLY);
  const sample = !env ? sampleSessionById(sessionId) : undefined;
  if (sample) {
    sample.remove();
    return;
  }
  const backend = env ? undefined : playgroundBackendFor(app);
  return backend ? backend.deleteSession(client, app, userId, sessionId) : api.deleteSession(client, app, userId, sessionId, env, repo);
};

/** A runtime session can be renamed; a sample, or a module's own session store, has no rename. */
export const canRenameSession = (app: string, sessionId: string, env?: string): boolean =>
  !!sessionId && (env ? true : !sampleSessionById(sessionId) && !isEvalSessionId(sessionId) && !playgroundBackendFor(app));

export const renameSession = async (
  client: HubClient,
  app: string,
  userId: string,
  session: Pick<AdkSession, 'id' | 'state'>,
  displayName: string,
  env?: string,
  repo?: string | null,
): Promise<AdkSession> => {
  if (!canRenameSession(app, session.id, env)) throw new Error('This session cannot be renamed.');
  return api.renameSession(client, app, userId, session, displayName, env, repo);
};

export const sessionDisplayName = api.sessionDisplayName;

export const buildGraph = async (client: HubClient, app: string, env?: string, repo?: string | null, resource?: string): Promise<AdkAppGraph> => {
  const backend = (!env || env === 'local') ? await resolvePlaygroundBackend(client, app) : undefined;
  return backend ? backend.buildGraph(client, app) : api.buildGraph(client, app, env, repo, resource);
};

export const listArtifacts = async (client: HubClient, app: string, userId: string, sessionId: string, env?: string, repo?: string | null): Promise<string[]> =>
  sampleSessionById(sessionId) || isEvalSessionId(sessionId)
    ? []
    : ((!env ? playgroundBackendFor(app)?.listArtifacts(client, app, userId, sessionId) : undefined) ?? api.listArtifacts(client, app, userId, sessionId, env, repo));

export const getSessionTrace = async (client: HubClient, app: string, sessionId: string, env?: string, repo?: string | null): Promise<AdkSpan[]> =>
  sampleSessionById(sessionId) || isEvalSessionId(sessionId)
    ? []
    : ((!env ? playgroundBackendFor(app)?.getSessionTrace(client, app, sessionId) : undefined) ?? api.getSessionTrace(client, app, sessionId, env, repo));

/** Attributes of the call_llm span behind an event: the LLM request and response it carried. */
export const getEventTrace = async (client: HubClient, app: string, eventId: string, env?: string, repo?: string | null): Promise<Record<string, unknown>> =>
  (isEvalEventId(eventId) ? {} : undefined) ??
  sampleSessions()
    .find((s) => s.ownsEvent(eventId))
    ?.eventTrace(app, eventId) ?? ((!env ? playgroundBackendFor(app)?.getEventTrace(client, app, eventId) : undefined) ?? api.getEventTrace(client, app, eventId, env, repo));

/** `runtimeScope.runSse`, or the sample session's / module backend's own run when the turn is in one. */
export async function runSse(client: HubClient, body: AdkRunRequest, handlers: RunHandlers, envOrPath?: string, repo?: string | null, resource?: string): Promise<void> {
  if (!envOrPath && isEvalSessionId(body.sessionId)) throw new Error(EVAL_SESSION_READ_ONLY);
  const sample = !envOrPath ? sampleSessionById(body.sessionId) : undefined;
  if (sample) return sample.run(body, handlers.onEvent, handlers.signal);
  const backend = !envOrPath ? playgroundBackendFor(body.appName) : undefined;
  if (backend) return backend.runSse(client, body, handlers);
  return api.runSse(client, body, handlers, envOrPath, repo, resource);
}

export const resolveGraphEnv = api.resolveGraphEnv;
