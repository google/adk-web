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

// A deployed Playground session's trace, read from the hub's trace route by session id.
// Deployed runtimes serve no live `/debug/trace`, so the canvas shows the turns from the chat's
// own events at once and swaps in the agent's telemetry (BigQuery, else Cloud Trace) once it is ingested.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient, type Query } from '@tanstack/react-query';
import { agentId } from '../../platform/core/runtimeScope.ts';
import { HubError, useHubClient } from '../../platform/query/index.ts';
import type { AdkEvent } from '../../platform/core/adkTypes.ts';
import { analyze } from '../traces/atif/analyze.ts';
import type { AtifModel, AtifRaw } from '../../platform/traces/atifModel.ts';
import { buildTraceTree, normFromAtifExtra, type TraceTree } from '../../platform/traces/traceTree.ts';

/** Initial settle delay before the first telemetry poll so exporters can flush without wasting quota. */
export const DEPLOYED_TRACE_INITIAL_DELAY_MS = 2_000;
/** Backoff intervals between trace route polls (~122 s total, protecting Cloud Trace `ListTraces` quota). */
export const DEPLOYED_TRACE_BACKOFF_MS = [2_000, 5_000, 10_000, 15_000, 30_000, 30_000, 30_000] as const;
/** Total reads before the canvas says the trace may be delayed: 1 initial read + 7 backoff retries. */
export const DEPLOYED_TRACE_MAX_READS = DEPLOYED_TRACE_BACKOFF_MS.length + 1;

/** Next poll delay in ms after `reads` completed reads, or `false` once the backoff schedule finishes. */
export const deployedTracePollDelayMs = (reads: number): number | false =>
  reads < 1 || reads >= DEPLOYED_TRACE_MAX_READS
    ? false
    : (DEPLOYED_TRACE_BACKOFF_MS[reads - 1] ?? DEPLOYED_TRACE_BACKOFF_MS[DEPLOYED_TRACE_BACKOFF_MS.length - 1]);

/**
 * - `waiting`: no finished turn yet.
 * - `processing`: telemetry has not caught up with the chat; the tree comes from the chat's events.
 * - `ready`: telemetry covers every turn the chat has (or the last read before giving up found some).
 * - `delayed`: the reads ran out and the hub never found the session.
 */
type DeployedTraceStatus = 'waiting' | 'processing' | 'ready' | 'delayed';

export interface DeployedTrace {
  status: DeployedTraceStatus;
  /** Telemetry spans plus the chat's events once read, else the chat's events alone. */
  tree: TraceTree | null;
  /** The telemetry document as ATIF (the viewer's Raw and Path tabs); null until read. */
  atif: AtifModel | null;
  /** Where the telemetry came from (`cloud_trace`, `bigquery`), as the hub names it. */
  source: string | null;
  /** The hub's reason when the last read failed for anything but "not ingested yet". */
  error: string | null;
}

/** True when an optimistic local user turn never got a server invocation or reply (failed before reaching the agent). */
const isUnsentUserTurn = (event: AdkEvent, events: readonly AdkEvent[]): boolean => {
  if (event.author !== 'user' || !event.id.startsWith('local-')) return false;
  const inv = event.invocationId ?? event.id;
  if (inv !== event.id) return false;
  return !events.some((other) => other.id !== event.id && (other.invocationId ?? other.id) === inv);
};

/** The chat's turns: one per invocation a user message started. */
export const chatTurns = (events: readonly AdkEvent[], excludeUnsent = false): number =>
  new Set(
    events
      .filter((e) => e.author === 'user' && !e.partial && !(excludeUnsent && isUnsentUserTurn(e, events)))
      .map((e) => e.invocationId ?? e.id),
  ).size;

/** The 1.8-shaped reading of a 2.0 document (its ADK `extra` is flat there); a 1.x document as it is. */
const readable = (raw: AtifRaw, res: ReturnType<typeof analyze>): AtifRaw => (res.ok ? res.model.raw : raw);

/** The turns the telemetry document holds, without the chat's events (they would always cover the chat). */
const telemetryTurns = (raw: AtifRaw | null | undefined): number => {
  if (!raw) return 0;
  const res = analyze(raw);
  const tree = buildTraceTree({ spans: normFromAtifExtra(readable(raw, res)), atif: res.ok ? res.model : null });
  if (!tree) return 0;
  const turnNodes = tree.nodes.filter((n) => n.kind === 'turn');
  if (tree.source === 'spans') return turnNodes.length;
  // Step-backed telemetry (BigQuery) flushes user and model rows asynchronously; do not mark a turn complete
  // from a lone USER_MESSAGE_RECEIVED row before an assistant/tool step or error arrives.
  return turnNodes.filter((n) => n.children.length > 0 || Boolean(n.error)).length;
};

/** The trace route answers 404 (`not_found`) when telemetry is absent; older hubs may still surface "not found". */
const notIngested = (err: unknown): boolean =>
  (err instanceof HubError && err.code === 'not_found') || (err instanceof Error && /not found/i.test(err.message));

const readsOf = (state: { dataUpdateCount: number; errorUpdateCount: number } | undefined): number =>
  (state?.dataUpdateCount ?? 0) + (state?.errorUpdateCount ?? 0);

export function useDeployedTrace(o: {
  app: string;
  sessionId: string | null;
  envId?: string;
  events: readonly AdkEvent[];
  running: boolean;
  sendFailed?: boolean;
  runError?: string | null;
  enabled: boolean;
  initialDelayMs?: number;
}): DeployedTrace {
  const hub = useHubClient();
  const client = useQueryClient();
  const failedTurn = !o.running && (Boolean(o.sendFailed) || Boolean(o.runError));
  const turns = chatTurns(o.events, failedTurn);
  const hasSession = Boolean(o.sessionId);
  const initialDelayMs = o.initialDelayMs ?? DEPLOYED_TRACE_INITIAL_DELAY_MS;
  const sessionTargetKey = hasSession ? `${o.app}\0${o.envId ?? ''}\0${o.sessionId}` : null;
  const loadedSessionRef = useRef<string | null>(null);
  const pollKey = o.enabled && hasSession && turns > 0 && !o.running ? `${sessionTargetKey}:${turns}` : null;
  const [settledKey, setSettledKey] = useState<string | null>(null);
  const needsInitialDelay = pollKey !== null && initialDelayMs > 0;
  useEffect(() => {
    if (!needsInitialDelay || pollKey === null) return;
    const timer = setTimeout(() => setSettledKey(pollKey), initialDelayMs);
    return () => clearTimeout(timer);
  }, [needsInitialDelay, pollKey, initialDelayMs]);
  const readyToPoll = pollKey !== null && (!needsInitialDelay || settledKey === pollKey);

  // A new turn is a new read: polling starts over and the last document stays on screen meanwhile.
  const queryKey = ['adk', 'deployed-trace', o.app, o.envId ?? '', o.sessionId ?? '', turns] as const;
  const done = (q: Query<AtifRaw | null>) => telemetryTurns(q.state.data) >= turns || readsOf(q.state) >= DEPLOYED_TRACE_MAX_READS;
  const query = useQuery<AtifRaw | null>({
    queryKey,
    queryFn: async ({ signal }) => {
      // Turn 1 probes the session's trace list (200 `traces: []` until exported) so point-GET polling never emits 404s.
      if (loadedSessionRef.current !== sessionTargetKey) {
        const listed = await hub.listTraces(
          agentId(o.app),
          { env: o.envId, session: o.sessionId!, limit: 1, refresh: true },
          signal,
        );
        if (listed.traces.length === 0) return null;
        loadedSessionRef.current = sessionTargetKey;
      }
      try {
        const doc = await hub.getTrace(agentId(o.app), o.sessionId!, { env: o.envId, refresh: true, atif: '2' }, signal);
        return doc as unknown as AtifRaw;
      } catch (err) {
        if (notIngested(err)) return null;
        throw err;
      }
    },
    enabled: readyToPoll,
    placeholderData: (prev, prevQuery) =>
      prevQuery?.queryKey[2] === o.app &&
      prevQuery?.queryKey[3] === (o.envId ?? '') &&
      prevQuery?.queryKey[4] === (o.sessionId ?? '')
        ? prev
        : undefined,
    retry: false,
    refetchOnWindowFocus: false,
    refetchInterval: (q) => (done(q) ? false : deployedTracePollDelayMs(readsOf(q.state))),
  });

  const raw = query.data ?? null;
  const reads = readsOf(client.getQueryState(queryKey));
  const { error } = query;
  const { events, running } = o;
  return useMemo<DeployedTrace>(() => {
    const analyzed = raw ? analyze(raw) : null;
    const atif = analyzed?.ok ? analyzed.model : null;
    const tree = raw ? buildTraceTree({ spans: normFromAtifExtra(analyzed?.ok ? analyzed.model.raw : raw), events, atif }) : buildTraceTree({ events });
    const read = analyzed?.ok ? analyzed.model.raw : raw;
    const extra = read?.extra && typeof read.extra === 'object' ? (read.extra as Record<string, unknown>) : null;
    const source = typeof extra?.source === 'string' ? extra.source : null;
    const covered = telemetryTurns(raw) >= turns;
    let status: DeployedTraceStatus = 'processing';
    if (!hasSession || turns === 0) status = 'waiting';
    else if (raw && covered) status = 'ready';
    else if (!running && reads >= DEPLOYED_TRACE_MAX_READS) status = raw ? 'ready' : 'delayed';
    return { status, tree, atif, source, error: error && !notIngested(error) ? error.message : null };
  }, [raw, events, hasSession, turns, reads, running, error]);
}
