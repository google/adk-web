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

// The Playground's conversation: loads the session the URL names, sends turns
// through `run_sse` on the local or deployed runtime via `HubClient`,
// and keeps the events as they stream, then settles on the server's copy of the session.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  createSession,
  deleteSession,
  getSession,
  runSse,
} from '../traces/adkSessions.ts';
import { useHubClient } from '../../platform/query/index.ts';
import type { AdkEvent, AdkPart, AdkSession } from '../../platform/core/adkTypes.ts';
import { replacesUserEvent } from '../../archetypes/registry.ts';
import { threadEvents } from './live/liveThread.ts';
import {
  abandonSessionRun,
  formatRunError,
  getSessionRun,
  sessionRunKey,
  startSessionRun,
  stopSessionRun,
  subscribeSessionRunCompletion,
  useSessionRun,
  type SessionRunCompletion,
} from './sessionRuns.ts';

/** Where the conversation runs: the local agent, or a deployment ("Try it"). */
export type ConversationSource =
  | { kind: 'local' }
  | { kind: 'try'; deploymentId: string; deploymentName: string; userId: string; displayUser?: string | null };

export interface Conversation {
  session: AdkSession | null;
  events: AdkEvent[];
  state: Record<string, unknown>;
  loading: boolean;
  /** The last run failed. */
  error: string | null;
  /** The session the URL names couldn't be opened (deleted, or the server restarted). */
  loadError: string | null;
  running: boolean;
  /** The last message never reached the agent (a file couldn't be read, the session couldn't be created, or it was stopped first). */
  sendFailed: boolean;
  /** Sends that message again while it is still in the thread; null otherwise. */
  retry: (() => void) | null;
  send: (text: string, files?: File[]) => Promise<void>;
  /** Sends parts the user didn't type: an answer to a call the agent left open (an approval). */
  respond: (parts: AdkPart[]) => Promise<void>;
  /**
   * Streams a continuation (e.g. resolving a Harness approval pause) live into the active session,
   * keeping `running` active, supporting Stop, and settling from the server once the stream closes.
   */
  streamResume: (
    stream: (handlers: { onEvent: (event: AdkEvent) => void; signal: AbortSignal; streaming: boolean }) => Promise<void>,
  ) => Promise<void>;
  stop: () => void;
  /** Forget the session (a new one starts with the next message). */
  reset: () => void;
  refresh: () => Promise<void>;
  /** The session's id, creating the session first for a new chat; null without an app. A live session opens on it. */
  ensureSession: () => Promise<string | null>;
  /** Shows a session made elsewhere (a replay's seeded one) as this chat's own. */
  adopt: (session: AdkSession) => void;
  /** Adds an event that arrived another way (a live session's socket). */
  ingest: (event: AdkEvent) => void;
}

interface Options {
  app: string;
  userId: string;
  sessionId: string;
  source: ConversationSource;
  /** Deployed environment id when `source.kind === 'try'`; falls back to `source.deploymentId`. */
  envId?: string;
  /** Canonical GCP resource path when disambiguating multiple deployments in the same env. */
  resource?: string;
  /** Local repo path when two local repos share the agent's name (`?repo=`). */
  repo?: string | null;
  streaming: boolean;
  /** Whether the runtime owns a readable session store (local runtimes only; false for deployed/remote chats). */
  persistSessions?: boolean;
  /** A new session was created for the first message: put it in the URL on local runtimes. */
  onSessionCreated: (id: string) => void;
}

let localSeq = 0;

/**
 * Adds a streamed event. ADK can send a complete event twice under one id (a tool turn's
 * responses, then the artifact a tool saved); the stored session holds them as one, so they merge
 * here: the parts that arrived, and both sets of state and artifact changes.
 */
function appendEvent(events: AdkEvent[], event: AdkEvent): AdkEvent[] {
  let at = -1;
  if (!event.partial) {
    for (let i = events.length - 1; i >= 0; i--) {
      if (events[i].id === event.id && !events[i].partial) {
        at = i;
        break;
      }
    }
  }
  if (at < 0) return [...events, event];
  const prev = events[at];
  const merged: AdkEvent = {
    ...prev,
    ...event,
    content: event.content?.parts?.length ? event.content : prev.content,
    actions: {
      ...prev.actions,
      ...event.actions,
      stateDelta: { ...prev.actions?.stateDelta, ...event.actions?.stateDelta },
      artifactDelta: { ...prev.actions?.artifactDelta, ...event.actions?.artifactDelta },
    },
  };
  const next = events.slice();
  next[at] = merged;
  return next;
}

/** A stored session's events without plain user events superseded by a module's structured user record. */
function withoutReplacedUserEvents(events: AdkEvent[]): AdkEvent[] {
  const replaced = new Set<string>();
  for (const event of events) {
    const id = replacesUserEvent(event)?.replaces;
    if (id) replaced.add(id);
  }
  return replaced.size ? events.filter((e) => !replaced.has(e.id)) : events;
}

/** A file as an inline-data part: base64 bytes, its type and name. */
const inlinePart = (file: File): Promise<AdkPart> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const url = String(reader.result);
      resolve({ inlineData: { mimeType: file.type || 'application/octet-stream', data: url.slice(url.indexOf(',') + 1), displayName: file.name } });
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });

export function useConversation({
  app,
  userId,
  sessionId,
  source,
  envId,
  resource,
  repo,
  streaming,
  persistSessions = source.kind === 'local',
  onSessionCreated,
}: Options): Conversation {
  const hub = useHubClient();
  const client = useQueryClient();
  const [session, setSession] = useState<AdkSession | null>(null);
  const [events, setEvents] = useState<AdkEvent[]>([]);
  const [state, setState] = useState<Record<string, unknown>>({});
  const [error, setError] = useState<string | null>(null);
  /** Keyed by session, so naming another session (or none) clears it without a reset. */
  const [loadFailure, setLoadFailure] = useState<{ sessionId: string; message: string } | null>(null);
  const [running, setRunning] = useState(false);
  /** Newly created session id paired with the URL `sessionId` it was created from, until the URL catches up. */
  const [pendingCreated, setPendingCreated] = useState<{ id: string; fromSessionId: string } | null>(null);
  /** The message that never reached the agent, kept so it can be sent again. */
  const [failedSend, setFailedSend] = useState<{ localId: string; parts: AdkPart[] } | null>(null);
  /**
   * The run under way, by its controller: ending it (a reset, another session or source, an unmount) clears it, and
   * the old run then leaves the state alone.
   */
  const abortRef = useRef<AbortController | null>(null);
  /** The session id this hook created itself, so the URL change it causes doesn't reload over the stream. */
  const createdRef = useRef<string | null>(null);

  const tryEnv = source.kind === 'try' ? (envId || source.deploymentId) : undefined;
  const localRepo = source.kind === 'local' ? (repo?.trim() || undefined) : undefined;
  const sourceKey =
    source.kind === 'local'
      ? (localRepo ? `local:${localRepo}` : 'local')
      : `${source.kind}:${tryEnv ?? source.deploymentId}:${resource ?? ''}:${source.userId}`;
  const runUser = source.kind === 'local' ? userId : source.userId;
  const scopeKey = `${app}\0${runUser}\0${sourceKey}`;

  const effectiveSessionId =
    pendingCreated && sessionId === pendingCreated.fromSessionId
      ? pendingCreated.id
      : sessionId || session?.id || '';
  const activeRunKey =
    persistSessions && app && effectiveSessionId
      ? sessionRunKey(sourceKey, app, runUser, effectiveSessionId)
      : null;
  const activeRun = useSessionRun(client, activeRunKey);

  const shownSession = activeRun ? activeRun.session : session;
  const shownEvents = activeRun ? activeRun.events : events;
  const shownState = activeRun ? activeRun.state : state;
  const shownRunning = activeRun ? activeRun.running : running;
  const shownError = activeRun ? activeRun.error : error;
  const loadError = loadFailure?.sessionId === sessionId ? loadFailure.message : null;
  const shownLoading = Boolean(
    app &&
      persistSessions &&
      sessionId &&
      !activeRun &&
      !loadError &&
      shownSession?.id !== sessionId,
  );

  const fetchSession = useCallback(
    (id: string) =>
      localRepo
        ? getSession(hub, app, runUser, id, tryEnv, localRepo)
        : getSession(hub, app, runUser, id, tryEnv),
    [hub, app, runUser, tryEnv, localRepo],
  );

  const apply = useCallback((next: AdkSession) => {
    setSession(next);
    setEvents(threadEvents(withoutReplacedUserEvents(next.events ?? [])));
    setState(next.state ?? {});
  }, []);

  const applyCompletion = useCallback(
    (completion: SessionRunCompletion) => {
      if (completion.settled) {
        apply(completion.settled);
      } else {
        setSession(completion.session);
        setEvents(completion.fallbackEvents);
        setState(completion.fallbackState);
      }
      setError(completion.error);
    },
    [apply],
  );

  const endRun = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setRunning(false);
  }, []);

  // Clear stale run errors when navigating to a different persisted session.
  const [lastSessionId, setLastSessionId] = useState(sessionId);
  if (lastSessionId !== sessionId) {
    setLastSessionId(sessionId);
    if (sessionId && pendingCreated?.id !== sessionId) {
      setError(null);
      setFailedSend(null);
    }
  }

  // Load whatever local session the URL names (deployed chats are ephemeral scratchpads and never read the session store).
  useEffect(() => {
    if (!app) return;
    if (!sessionId || !persistSessions) {
      if (!createdRef.current) {
        setSession(null);
        setEvents([]);
        setState({});
      }
      return;
    }
    if (createdRef.current === sessionId) return;
    // Another session opened: forget any session this hook created earlier so navigating back to it reloads cleanly.
    createdRef.current = null;
    // Only abort a pre-creation or ephemeral run still owned by this hook; an active persisted stream in `sessionRuns`
    // stays alive in the background so switching sessions (e.g. viewing a subagent) never cancels the parent turn.
    endRun();
    if (getSessionRun(client, sessionRunKey(sourceKey, app, runUser, sessionId))) {
      return;
    }
    let cancelled = false;
    fetchSession(sessionId)
      .then((s) => !cancelled && apply(s))
      .catch((e: unknown) => !cancelled && setLoadFailure({ sessionId, message: formatRunError(e) }));
    return () => {
      cancelled = true;
    };
  }, [app, sessionId, persistSessions, sourceKey, runUser, client, fetchSession, apply, endRun]);

  /** The session the thread shows now, so a late answer for another one is dropped. */
  const shownRef = useRef<string | null>(null);
  const activeKeyRef = useRef<string | null>(null);
  const mountedRef = useRef(true);
  useLayoutEffect(() => {
    shownRef.current = shownSession?.id ?? null;
    activeKeyRef.current = activeRunKey;
  }, [shownSession?.id, activeRunKey]);

  useLayoutEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useLayoutEffect(() => {
    if (!activeRunKey) return;
    return subscribeSessionRunCompletion(client, activeRunKey, applyCompletion);
  }, [client, activeRunKey, applyCompletion]);

  const refresh = useCallback(async () => {
    const id = shownSession?.id;
    if (!id || !persistSessions) return;
    try {
      const next = await fetchSession(id);
      if (shownRef.current === id) apply(next);
    } catch {
      /* keep what streamed */
    }
  }, [shownSession?.id, persistSessions, fetchSession, apply]);

  const run = useCallback(
    async (makeParts: () => Promise<AdkPart[]>) => {
      // A ref, not `running`: two sends in one tick both see the state from before the first.
      if (!app || abortRef.current || activeRun) return;
      const controller = new AbortController();
      abortRef.current = controller;
      /** A reset, another source or an unmount took over: this run leaves the state alone. */
      const replaced = () => abortRef.current !== controller;
      const unlock = () => {
        abortRef.current = null;
        setRunning(false);
      };
      // The turn shows as running from the click: a cold deployment can take seconds to create the session.
      setRunning(true);
      setError(null);
      setLoadFailure(null);
      // A message that failed before gives way to this one.
      const baseEvents = failedSend ? events.filter((e) => e.id !== failedSend.localId) : events;
      if (failedSend) setEvents(baseEvents);
      setFailedSend(null);
      // Stop works while the session is being created: a cold deployment can take seconds to answer.
      const stopped = new Promise<null>((resolve) => controller.signal.addEventListener('abort', () => resolve(null)));
      const localId = `local-${++localSeq}`;
      let parts: AdkPart[] = [];
      let current = session;
      let userEvent: AdkEvent | null = null;
      try {
        parts = await makeParts();
        if (replaced()) return;
        userEvent = {
          id: localId,
          invocationId: localId,
          author: 'user',
          timestamp: Date.now() / 1000,
          content: { role: 'user', parts },
        };
        setEvents((prev) => [...prev, userEvent!]);
        if (!current && !controller.signal.aborted) {
          const creating = resource
            ? createSession(hub, app, runUser, tryEnv, undefined, localRepo, resource)
            : localRepo
              ? createSession(hub, app, runUser, tryEnv, undefined, localRepo)
              : createSession(hub, app, runUser, tryEnv);
          const created = await Promise.race([creating, stopped]);
          if (replaced() || !created) {
            // Stop, a reset, another session or source, or an unmount took over while a cold start was creating the
            // session: the server still makes it, so delete it once it lands rather than leave an empty
            // session in the list. The source is the one it was made on; a failed create or delete changes nothing.
            const orphanApp = app;
            void creating
              .then((orphan) =>
                localRepo
                  ? deleteSession(hub, orphanApp, runUser, orphan.id, tryEnv, localRepo)
                  : deleteSession(hub, orphanApp, runUser, orphan.id, tryEnv),
              )
              .catch(() => {});
          }
          if (replaced()) return;
          if (created) {
            current = created;
            createdRef.current = created.id;
            setPendingCreated({ id: created.id, fromSessionId: sessionId });
            setSession(created);
            onSessionCreated(created.id);
          }
        }
      } catch (e) {
        if (replaced()) return;
        // The message stays in the thread, failed, with a way to send it again.
        setError(formatRunError(e));
        setFailedSend({ localId, parts });
        unlock();
        return;
      }
      // Stopped before it reached the agent: the message stays, to be sent again.
      if (controller.signal.aborted || !current || !userEvent) {
        setFailedSend({ localId, parts });
        unlock();
        return;
      }

      if (persistSessions) {
        const runKey = sessionRunKey(sourceKey, app, runUser, current.id);
        activeKeyRef.current = runKey;
        const initialEvents = [...baseEvents, userEvent];
        const initialState = session ? state : (current.state ?? {});
        // Hand ownership of the in-flight stream to `sessionRuns` so switching sessions never aborts it.
        const runPromise = startSessionRun({
          key: runKey,
          app,
          runUser,
          tryEnv,
          repo: localRepo,
          session: current,
          initialEvents,
          initialState,
          localId,
          request: { appName: app, userId: runUser, sessionId: current.id, newMessage: { role: 'user', parts }, streaming },
          client,
          runSse: (body, handlers, envOrPath) =>
            resource
              ? runSse(hub, body, handlers, envOrPath, localRepo, resource)
              : localRepo
                ? runSse(hub, body, handlers, envOrPath, localRepo)
                : runSse(hub, body, handlers, envOrPath),
          fetchSession,
          appendEvent,
          isReplacementUserEvent: (event) => replacesUserEvent(event) !== null,
        });
        unlock();
        const result = await runPromise;
        if (result && !result.delivered && mountedRef.current && activeKeyRef.current === runKey) {
          applyCompletion(result.completion);
        }
        return;
      }

      let invocationId: string | undefined;
      try {
        const sseBody = {
          appName: app,
          userId: runUser,
          sessionId: current.id,
          newMessage: { role: 'user', parts },
          streaming,
        };
        const sseHandlers = {
          signal: controller.signal,
          onEvent: (event: AdkEvent) => {
            if (!invocationId && event.invocationId) {
              invocationId = event.invocationId;
              const id = invocationId;
              // The user's turn joins the invocation the server opened for it.
              setEvents((prev) => prev.map((e) => (e.id === localId ? { ...e, invocationId: id } : e)));
            }
            // A module's structured user record stands in for the message as typed: it takes the place of this page's copy.
            if (replacesUserEvent(event)) setEvents((prev) => (prev.some((e) => e.id === localId) ? prev.map((e) => (e.id === localId ? event : e)) : appendEvent(prev, event)));
            else setEvents((prev) => appendEvent(prev, event));
            const delta = event.actions?.stateDelta;
            if (delta && Object.keys(delta).length) setState((prev) => ({ ...prev, ...delta }));
          },
        };
        await (resource
          ? runSse(hub, sseBody, sseHandlers, tryEnv, localRepo, resource)
          : localRepo
            ? runSse(hub, sseBody, sseHandlers, tryEnv, localRepo)
            : runSse(hub, sseBody, sseHandlers, tryEnv));
      } catch (e) {
        if (!controller.signal.aborted) setError(formatRunError(e));
      }
      if (replaced()) return;
      unlock();
      void client.invalidateQueries({
        queryKey: tryEnv
          ? ['adk', 'trace', app, current.id, tryEnv]
          : localRepo
            ? ['adk', 'trace', app, current.id, localRepo]
            : ['adk', 'trace', app, current.id],
      });
    },
    [
      app,
      sessionId,
      sourceKey,
      tryEnv,
      resource,
      localRepo,
      persistSessions,
      activeRun,
      session,
      events,
      state,
      failedSend,
      runUser,
      streaming,
      onSessionCreated,
      fetchSession,
      applyCompletion,
      client,
      hub,
    ],
  );

  // Only while the failed message is still in the thread.
  const retry = useMemo(() => {
    if (!failedSend || !shownEvents.some((e) => e.id === failedSend.localId)) return null;
    return () => void run(async () => failedSend.parts);
  }, [failedSend, shownEvents, run]);

  const send = useCallback(
    (text: string, files: File[] = []) => run(async () => [...(text ? [{ text }] : []), ...(await Promise.all(files.map(inlinePart)))]),
    [run],
  );
  const respond = useCallback((parts: AdkPart[]) => run(async () => parts), [run]);

  const streamResume = useCallback(
    async (
      stream: (handlers: { onEvent: (event: AdkEvent) => void; signal: AbortSignal; streaming: boolean }) => Promise<void>,
    ) => {
      const current = shownSession;
      if (!app || !current) return;
      // If a stream is already live on this session (e.g. quickly approving a second pause card),
      // deliver the answer immediately without clobbering the active run handle.
      if (activeRun || abortRef.current) {
        const controller = new AbortController();
        await stream({
          onEvent: (event) => {
            if (!activeRun) setEvents((prev) => appendEvent(prev, event));
          },
          signal: controller.signal,
          streaming,
        });
        return;
      }

      setError(null);
      setLoadFailure(null);

      if (persistSessions) {
        const runKey = sessionRunKey(sourceKey, app, runUser, current.id);
        activeKeyRef.current = runKey;
        let streamFailure: Error | null = null;
        const result = await startSessionRun({
          key: runKey,
          app,
          runUser,
          tryEnv,
          repo: localRepo,
          session: current,
          initialEvents: shownEvents,
          initialState: shownState,
          localId: '',
          request: {
            appName: app,
            userId: runUser,
            sessionId: current.id,
            newMessage: { role: 'user', parts: [] },
            streaming,
          },
          client,
          runSse: async (_body, handlers) => {
            try {
              await stream({
                onEvent: handlers.onEvent,
                signal: handlers.signal ?? new AbortController().signal,
                streaming,
              });
            } catch (err) {
              if (!handlers.signal?.aborted) {
                streamFailure = err instanceof Error ? err : new Error(String(err));
              }
              throw err;
            }
          },
          fetchSession,
          alwaysSettle: true,
          appendEvent,
          isReplacementUserEvent: () => false,
        });
        if (result && !result.delivered && mountedRef.current && activeKeyRef.current === runKey) {
          applyCompletion(streamFailure ? { ...result.completion, error: null } : result.completion);
        }
        if (streamFailure) {
          setError(null);
          throw streamFailure;
        }
        return;
      }

      const controller = new AbortController();
      abortRef.current = controller;
      setRunning(true);
      try {
        await stream({
          signal: controller.signal,
          streaming,
          onEvent: (event) => {
            setEvents((prev) => appendEvent(prev, event));
            const delta = event.actions?.stateDelta;
            if (delta && Object.keys(delta).length) setState((prev) => ({ ...prev, ...delta }));
          },
        });
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
          setRunning(false);
        }
      }
      void client.invalidateQueries({
        queryKey: tryEnv
          ? ['adk', 'trace', app, current.id, tryEnv]
          : localRepo
            ? ['adk', 'trace', app, current.id, localRepo]
            : ['adk', 'trace', app, current.id],
      });
    },
    [
      app,
      shownSession,
      activeRun,
      persistSessions,
      sourceKey,
      runUser,
      tryEnv,
      localRepo,
      shownEvents,
      shownState,
      streaming,
      client,
      fetchSession,
      applyCompletion,
    ],
  );

  const stop = useCallback(() => {
    abortRef.current?.abort();
    if (activeRunKey) stopSessionRun(client, activeRunKey);
  }, [client, activeRunKey]);

  const reset = useCallback(() => {
    endRun();
    if (activeRunKey) abandonSessionRun(client, activeRunKey);
    setFailedSend(null);
    setPendingCreated(null);
    createdRef.current = null;
    shownRef.current = null;
    setSession(null);
    setEvents([]);
    setState({});
    setError(null);
    setLoadFailure(null);
  }, [endRun, client, activeRunKey]);

  // A different agent, user, repo, or source (local ↔ deployed) starts over: state resets as it renders, the stream stops after.
  const [lastScope, setLastScope] = useState(scopeKey);
  if (lastScope !== scopeKey) {
    setLastScope(scopeKey);
    setRunning(false);
    setFailedSend(null);
    setPendingCreated(null);
    setSession(null);
    setEvents([]);
    setState({});
    setError(null);
    setLoadFailure(null);
  }
  // A layout effect, so the run ends in the commit that changes the scope: a result landing before passive effects
  // run can't name a session for the old agent or source.
  useLayoutEffect(() => {
    createdRef.current = null;
    shownRef.current = null;
    // Another scope or an unmount ends the run under way, so it leaves the state alone.
    return () => {
      abortRef.current?.abort();
      abortRef.current = null;
    };
  }, [scopeKey]);

  const ensureSession = useCallback(async () => {
    if (!app) return null;
    setError(null);
    // The message the runtime refused gives way to the live session.
    if (failedSend) setEvents((prev) => prev.filter((e) => e.id !== failedSend.localId));
    setFailedSend(null);
    if (session) return session.id;
    const created = await (resource
      ? createSession(hub, app, runUser, tryEnv, undefined, localRepo, resource)
      : localRepo
        ? createSession(hub, app, runUser, tryEnv, undefined, localRepo)
        : createSession(hub, app, runUser, tryEnv));
    createdRef.current = created.id;
    setSession(created);
    onSessionCreated(created.id);
    return created.id;
  }, [hub, app, session, failedSend, runUser, tryEnv, resource, localRepo, onSessionCreated]);

  const adopt = useCallback(
    (next: AdkSession) => {
      createdRef.current = next.id;
      apply(next);
      onSessionCreated(next.id);
    },
    [apply, onSessionCreated],
  );

  const ingest = useCallback((event: AdkEvent) => setEvents((prev) => appendEvent(prev, event)), []);

  return {
    session: shownSession,
    events: shownEvents,
    state: shownState,
    loading: shownLoading,
    error: shownError,
    loadError,
    running: shownRunning,
    sendFailed: failedSend !== null,
    retry,
    send,
    respond,
    streamResume,
    stop,
    reset,
    refresh,
    ensureSession,
    adopt,
    ingest,
  };
}
