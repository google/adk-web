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

// Session-scoped store for in-flight persisted `run_sse` streams, scoped per `QueryClient`
// so active runs survive route/session switches and component unmounts in the app while
// remaining automatically isolated across tests.
import { useSyncExternalStore } from 'react';
import type { QueryClient } from '@tanstack/react-query';
import type { AdkEvent, AdkRunRequest, AdkSession } from '../../platform/core/adkTypes.ts';
import { keys } from '../../platform/core/state.ts';
import { HubError } from '../../platform/query/index.ts';
import { adkPlaygroundRuntimeLogPath } from '../../copy.ts';

/** Formats a run or session error, appending `details.log_path` on a second line if omitted from `message`. */
export function formatRunError(error: unknown): string {
  const message =
    typeof error === 'object' && error !== null && 'message' in error && typeof error.message === 'string'
      ? error.message
      : String(error);
  if (error instanceof HubError) {
    const logPath = typeof error.details.log_path === 'string' ? error.details.log_path.trim() : '';
    if (logPath && !message.includes(logPath)) {
      return `${message}\n${adkPlaygroundRuntimeLogPath(logPath)}`;
    }
  }
  return message;
}

export interface ActiveSessionRun {
  readonly key: string;
  readonly session: AdkSession;
  readonly events: AdkEvent[];
  readonly state: Record<string, unknown>;
  readonly error: string | null;
  readonly running: boolean;
}

export interface SessionRunCompletion {
  readonly session: AdkSession;
  readonly settled: AdkSession | null;
  readonly fallbackEvents: AdkEvent[];
  readonly fallbackState: Record<string, unknown>;
  readonly error: string | null;
}

export interface SessionRunResult {
  readonly completion: SessionRunCompletion;
  readonly delivered: boolean;
}

type RunSseTransport = (
  body: AdkRunRequest,
  handlers: { onEvent: (event: AdkEvent) => void; signal?: AbortSignal },
  envOrPath?: string,
) => Promise<void>;

export interface StartSessionRunOptions {
  key: string;
  app: string;
  runUser: string;
  tryEnv?: string;
  repo?: string | null;
  session: AdkSession;
  initialEvents: AdkEvent[];
  initialState: Record<string, unknown>;
  localId: string;
  request: AdkRunRequest;
  client: QueryClient;
  runSse: RunSseTransport;
  fetchSession: (id: string) => Promise<AdkSession>;
  /** Always re-fetch the stored session on settle even on large sessions (e.g. approval pause resumes). */
  alwaysSettle?: boolean;
  appendEvent: (events: AdkEvent[], event: AdkEvent) => AdkEvent[];
  isReplacementUserEvent: (event: AdkEvent) => boolean;
}

interface InternalRun {
  snapshot: ActiveSessionRun;
  controller: AbortController;
  abandoned: boolean;
}

type Listener = () => void;
type CompletionListener = (completion: SessionRunCompletion) => void;

interface RunStore {
  runs: Map<string, InternalRun>;
  listeners: Map<string, Set<Listener>>;
  completionListeners: Map<string, Set<CompletionListener>>;
}

const stores = new WeakMap<QueryClient, RunStore>();

function storeFor(client: QueryClient): RunStore {
  let store = stores.get(client);
  if (!store) {
    store = { runs: new Map(), listeners: new Map(), completionListeners: new Map() };
    stores.set(client, store);
  }
  return store;
}

export function sessionRunKey(sourceKey: string, app: string, userId: string, sessionId: string): string {
  return `${sourceKey}|${app}|${userId}|${sessionId}`;
}

function emit(store: RunStore, key: string): void {
  const set = store.listeners.get(key);
  if (!set) return;
  for (const fn of set) fn();
}

function emitCompletion(store: RunStore, key: string, completion: SessionRunCompletion): boolean {
  const set = store.completionListeners.get(key);
  if (!set || set.size === 0) return false;
  for (const fn of set) fn(completion);
  return true;
}

export function getSessionRun(client: QueryClient, key: string | null): ActiveSessionRun | null {
  if (!key) return null;
  return storeFor(client).runs.get(key)?.snapshot ?? null;
}

function subscribeSessionRun(client: QueryClient, key: string | null, listener: Listener): () => void {
  if (!key) return () => {};
  const store = storeFor(client);
  let set = store.listeners.get(key);
  if (!set) {
    set = new Set();
    store.listeners.set(key, set);
  }
  set.add(listener);
  return () => {
    set.delete(listener);
    if (set.size === 0) store.listeners.delete(key);
  };
}

export function subscribeSessionRunCompletion(
  client: QueryClient,
  key: string | null,
  listener: CompletionListener,
): () => void {
  if (!key) return () => {};
  const store = storeFor(client);
  let set = store.completionListeners.get(key);
  if (!set) {
    set = new Set();
    store.completionListeners.set(key, set);
  }
  set.add(listener);
  return () => {
    set.delete(listener);
    if (set.size === 0) store.completionListeners.delete(key);
  };
}

export function useSessionRun(client: QueryClient, key: string | null): ActiveSessionRun | null {
  return useSyncExternalStore(
    (onStoreChange) => subscribeSessionRun(client, key, onStoreChange),
    () => getSessionRun(client, key),
    () => null,
  );
}

/** Explicitly cancels an active run (Stop button); ADK seals the invocation as aborted. */
export function stopSessionRun(client: QueryClient, key: string | null): void {
  if (!key) return;
  const entry = storeFor(client).runs.get(key);
  if (!entry) return;
  entry.controller.abort();
}

/** Cancels and detaches a run completely without settling into the view (reset / delete). */
export function abandonSessionRun(client: QueryClient, key: string | null): void {
  if (!key) return;
  const store = storeFor(client);
  const entry = store.runs.get(key);
  if (!entry) return;
  entry.abandoned = true;
  entry.controller.abort();
  store.runs.delete(key);
  emit(store, key);
}

/** Above this event count, a clean non-aborted SSE turn settles from streamed events instead of re-fetching the entire session. */
export const LARGE_SESSION_SETTLE_EVENTS = 500;

/** Starts a persisted SSE run that survives view switches and unmounts until it settles or is stopped. */
export async function startSessionRun(opts: StartSessionRunOptions): Promise<SessionRunResult | null> {
  const {
    key,
    app,
    runUser,
    tryEnv,
    repo,
    session,
    initialEvents,
    initialState,
    localId,
    request,
    client,
    runSse,
    fetchSession,
    alwaysSettle = false,
    appendEvent,
    isReplacementUserEvent,
  } = opts;

  const store = storeFor(client);
  const controller = new AbortController();
  const entry: InternalRun = {
    controller,
    abandoned: false,
    snapshot: {
      key,
      session,
      events: initialEvents,
      state: initialState,
      error: null,
      running: true,
    },
  };
  store.runs.set(key, entry);
  emit(store, key);

  let invocationId: string | undefined;
  let runError: string | null = null;
  let sawFinalEvent = false;
  try {
    await runSse(
      request,
      {
        signal: controller.signal,
        onEvent: (event) => {
          if (entry.abandoned) return;
          if (!event.partial) sawFinalEvent = true;
          let nextEvents = entry.snapshot.events;
          if (!invocationId && event.invocationId) {
            invocationId = event.invocationId;
            const id = invocationId;
            nextEvents = nextEvents.map((e) => (e.id === localId ? { ...e, invocationId: id } : e));
          }
          if (isReplacementUserEvent(event)) {
            nextEvents = nextEvents.some((e) => e.id === localId)
              ? nextEvents.map((e) => (e.id === localId ? event : e))
              : appendEvent(nextEvents, event);
          } else {
            nextEvents = appendEvent(nextEvents, event);
          }
          const delta = event.actions?.stateDelta;
          const nextState =
            delta && Object.keys(delta).length ? { ...entry.snapshot.state, ...delta } : entry.snapshot.state;
          entry.snapshot = { ...entry.snapshot, events: nextEvents, state: nextState };
          emit(store, key);
        },
      },
      tryEnv,
    );
  } catch (e) {
    if (!controller.signal.aborted) {
      runError = formatRunError(e);
      entry.snapshot = { ...entry.snapshot, error: runError };
      emit(store, key);
    }
  }

  if (entry.abandoned) return null;

  // Settle on the server's copy: real ids for the user's event, the final state, and any abort seals.
  // Skip the whole-session re-fetch on huge sessions when the stream completed cleanly so each turn doesn't re-download tens of megabytes.
  const skipLargeSettle =
    !alwaysSettle &&
    !controller.signal.aborted &&
    !runError &&
    sawFinalEvent &&
    initialEvents.length >= LARGE_SESSION_SETTLE_EVENTS;
  let settled: AdkSession | null = null;
  if (!skipLargeSettle) {
    try {
      settled = await fetchSession(session.id);
    } catch {
      /* keep what streamed */
    }
  }

  if (entry.abandoned) return null;

  void client.invalidateQueries({ queryKey: keys.sessions(app, runUser, repo) });
  void client.invalidateQueries({
    queryKey: tryEnv
      ? ['adk', 'trace', app, session.id, tryEnv]
      : repo
        ? ['adk', 'trace', app, session.id, repo]
        : ['adk', 'trace', app, session.id],
  });

  const fallbackEvents =
    skipLargeSettle ? entry.snapshot.events.filter((e) => !e.partial) : entry.snapshot.events;
  const completion: SessionRunCompletion = {
    session,
    settled,
    fallbackEvents,
    fallbackState: entry.snapshot.state,
    error: runError,
  };
  if (store.runs.get(key) === entry) {
    store.runs.delete(key);
  }
  const delivered = emitCompletion(store, key, completion);
  emit(store, key);
  return { completion, delivered };
}
