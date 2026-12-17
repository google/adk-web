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

// The local activity feed (L2, `cli-activity/v1`): SSE parsing and the rows built from `activity` and `ended` events.
// Every field comes from a file any local process can append to: check types here and render all of them as text.

export interface SseMessage {
  id?: string;
  event: string;
  data: string;
}

/** Feeds text chunks in; calls `onMessage` for each complete event. Handles `\n`, `\r\n` and `\r`, and comment lines. */
export function createSseParser(onMessage: (message: SseMessage) => void): (chunk: string) => void {
  let buffer = '';
  let id: string | undefined;
  let event = '';
  let data: string[] = [];
  const line = (text: string): void => {
    if (text === '') {
      if (data.length > 0) onMessage({ ...(id !== undefined ? { id } : {}), event: event || 'message', data: data.join('\n') });
      id = undefined;
      event = '';
      data = [];
      return;
    }
    if (text.startsWith(':')) return;
    const colon = text.indexOf(':');
    const field = colon < 0 ? text : text.slice(0, colon);
    let value = colon < 0 ? '' : text.slice(colon + 1);
    if (value.startsWith(' ')) value = value.slice(1);
    if (field === 'event') event = value;
    else if (field === 'data') data.push(value);
    else if (field === 'id' && !value.includes('\0')) id = value;
  };
  return (chunk) => {
    buffer += chunk;
    // A trailing `\r` may be half of a `\r\n`: keep it until the next chunk.
    const parts = buffer.split(/\r\n|\n|\r(?!$)/);
    buffer = parts.pop() ?? '';
    parts.forEach(line);
  };
}

type FeedStatus = 'running' | 'passed' | 'cancelled' | 'failed' | 'ended';

/** Stable cache domains the hub invalidated when a command ended (`cli-activity/v1` `affects`). */
export type ActivityAffect = 'fleet' | 'lifecycle' | 'evals' | 'signals' | 'fleet_metrics' | 'session' | 'traces' | 'info';

/** Every activity-affected cache domain, used to catch up after a reconnect, leader handoff, or resync. */
export const ALL_ACTIVITY_AFFECTS: readonly ActivityAffect[] = [
  'fleet',
  'lifecycle',
  'evals',
  'signals',
  'fleet_metrics',
  'session',
  'traces',
  'info',
];

const AFFECT_DOMAINS = new Set<string>(ALL_ACTIVITY_AFFECTS);

/** Query key prefixes for one agent's local traces and agent metrics (shared by `useFollow` and ACC eval settlement). */
export const AGENT_TRACES_KEY_PREFIXES: readonly (readonly unknown[])[] = [
  ['adk', 'traces'],
  ['adk', 'traces', 'wire-list'],
  ['adk', 'traces', 'local-tier'],
  ['adk', 'traces', 'wire-detail'],
  ['adk', 'traces', 'session-spans'],
  ['adk', 'inspector-traces'],
  ['traces', 'run'],
  ['adk', 'metrics'],
];

/** Query key prefixes for an agent's user-facing runtime chat session store. */
export const AGENT_RUNTIME_SESSION_KEY_PREFIXES: readonly (readonly unknown[])[] = [
  ['adk', 'sessions'],
  ['adk', 'session-title'],
  ['adk', 'inspector', 'session'],
];

// Short one-shot dedupe window for ACC-initiated writes where this tab invalidates locally and the hub also broadcasts
// an immediate SSE `invalidated` (in either order relative to the HTTP response / `job_end`).
export const LOCAL_INVALIDATION_DEDUPE_MS = 1500;
const recentLocalInvalidations = new Map<string, number>();
const recentSseInvalidations = new Map<string, number>();

interface PendingLocalWrite {
  keys: Set<string>;
  consumed: Set<string>;
}

const activeLocalWrites = new Set<PendingLocalWrite>();

export interface LocalInvalidationHandle {
  /** Move any unconsumed keys into the short trailing-SSE dedupe window once the local write succeeds. */
  commit: () => void;
  /** Release the in-flight suppression without adding trailing dedupe (idempotent after `commit`). */
  cancel: () => void;
}

/**
 * Suppress at most one matching SSE `invalidated` echo per `(domain, agent)` in this tab while a local HTTP write is
 * in flight (preventing a Hub SSE broadcast that beats the HTTP response from firing a broad `evalScope: 'all'`
 * refetch before the caller runs its narrow invalidation). Call `commit()` on success (transferring unconsumed keys
 * into the short trailing-SSE window) and `cancel()` in `finally`.
 */
export function beginLocalInvalidation(
  affects: readonly ActivityAffect[],
  agents?: readonly string[],
): LocalInvalidationHandle {
  const scopeAgents = agents && agents.length > 0 ? agents : ['*'];
  const keys = new Set<string>();
  for (const domain of affects) {
    for (const agent of scopeAgents) {
      keys.add(`${domain}:${agent}`);
    }
  }
  const entry: PendingLocalWrite = { keys, consumed: new Set<string>() };
  activeLocalWrites.add(entry);
  let settled = false;
  return {
    commit() {
      if (settled) return;
      settled = true;
      activeLocalWrites.delete(entry);
      const now = Date.now();
      for (const key of entry.keys) {
        if (!entry.consumed.has(key)) {
          recentLocalInvalidations.set(key, now);
        }
      }
    },
    cancel() {
      if (settled) return;
      settled = true;
      activeLocalWrites.delete(entry);
    },
  };
}

/**
 * Record that this tab just invalidated `affects` (for `agents`) after an ACC-initiated write, so at most one matching
 * SSE `invalidated` does not double-refetch here while other open tabs still refresh. Returns `${domain}:${agent}` keys
 * whose matching SSE `invalidated` already arrived moments earlier (hub broadcast before the route response) and was
 * consumed, so callers can avoid scheduling a duplicate local refetch.
 */
export function markLocalInvalidation(affects: readonly ActivityAffect[], agents?: readonly string[]): ReadonlySet<string> {
  const now = Date.now();
  const scopeAgents = agents && agents.length > 0 ? agents : ['*'];
  const alreadyInvalidated = new Set<string>();
  for (const domain of affects) {
    for (const agent of scopeAgents) {
      const sseKeys = agent !== '*' ? [`${domain}:${agent}`, `${domain}:*`] : [`${domain}:*`];
      let alreadyArrived = false;
      for (const sk of sseKeys) {
        const sseAt = recentSseInvalidations.get(sk);
        if (sseAt === undefined) continue;
        recentSseInvalidations.delete(sk);
        if (now - sseAt <= LOCAL_INVALIDATION_DEDUPE_MS) {
          alreadyArrived = true;
          break;
        }
      }
      if (alreadyArrived) {
        alreadyInvalidated.add(`${domain}:${agent}`);
      } else {
        recentLocalInvalidations.set(`${domain}:${agent}`, now);
      }
    }
  }
  return alreadyInvalidated;
}

/**
 * One-shot check: consumes and returns true for at most one matching pending local mark within
 * `LOCAL_INVALIDATION_DEDUPE_MS`. When no mark matched, records the SSE arrival so a trailing `markLocalInvalidation`
 * from the same write does not swallow the next real event.
 */
export function consumeLocalInvalidation(domain: ActivityAffect, agent: string | undefined, now = Date.now()): boolean {
  const keys = agent ? [`${domain}:${agent}`, `${domain}:*`] : [`${domain}:*`];
  for (const pending of activeLocalWrites) {
    for (const k of keys) {
      if (pending.keys.has(k) && !pending.consumed.has(k)) {
        pending.consumed.add(k);
        return true;
      }
    }
  }
  for (const k of keys) {
    const at = recentLocalInvalidations.get(k);
    if (at === undefined) continue;
    recentLocalInvalidations.delete(k);
    if (now - at <= LOCAL_INVALIDATION_DEDUPE_MS) return true;
  }
  recentSseInvalidations.set(`${domain}:${agent ?? '*'}`, now);
  return false;
}

export function resetLocalInvalidationsForTest(): void {
  activeLocalWrites.clear();
  recentLocalInvalidations.clear();
  recentSseInvalidations.clear();
}

export interface ActivityRow {
  /** The command's `invocation_id`. */
  id: string;
  /** Hub job id when the command ran as a background job (e.g. `agents-cli deploy` via hub). */
  jobId?: string;
  command: string;
  commandPath: string | null;
  repo: string | null;
  agent: string | null;
  extension: string | null;
  caller: string;
  /** Epoch ms of the start record. */
  startedAt: number;
  status: FeedStatus;
  exitCode: number | null;
  errorClass: string | null;
  durationMs: number | null;
  /** Cache domains the hub invalidated on command end; absent when nothing was invalidated. */
  affects?: readonly ActivityAffect[];
}

export interface FeedFocus {
  repo: string | null;
  agent: string | null;
  commandPath: string | null;
  /** True on the baseline the hub sends after the replay. */
  current: boolean;
}

export interface FeedInvalidation {
  /** Monotonically increasing counter inside `activityStore`, so repeated events with identical domains still trigger. */
  seq: number;
  affects: readonly ActivityAffect[];
  agents?: readonly string[];
  /** True when synthesized by `activityStore` on reconnect, resync, or leader handoff (never suppressed by local dedupe). */
  catchUp?: true;
}

export type FeedEvent =
  | { kind: 'start'; row: ActivityRow }
  | { kind: 'end'; id: string; exitCode: number; errorClass: string | null; durationMs: number; affects?: readonly ActivityAffect[] }
  | { kind: 'ended'; id: string }
  | { kind: 'invalidated'; affects: readonly ActivityAffect[]; agents?: readonly string[] }
  | ({ kind: 'focus' } & FeedFocus);

const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);

const parseAffects = (v: unknown): readonly ActivityAffect[] | undefined => {
  if (!Array.isArray(v)) return undefined;
  const out = v.filter((item): item is ActivityAffect => typeof item === 'string' && AFFECT_DOMAINS.has(item));
  return out.length > 0 ? out : undefined;
};

/** One SSE message as a feed event; null for anything malformed or unknown. */
export function parseFeedEvent(message: SseMessage): FeedEvent | null {
  let body: unknown;
  try {
    body = JSON.parse(message.data);
  } catch {
    return null;
  }
  if (typeof body !== 'object' || body === null) return null;
  const r = body as Record<string, unknown>;
  if (message.event === 'ended') {
    const id = str(r.invocation_id);
    return id ? { kind: 'ended', id } : null;
  }
  if (message.event === 'invalidated') {
    const affects = parseAffects(r.affects);
    if (!affects) return null;
    const agents = Array.isArray(r.agents)
      ? r.agents.filter((a): a is string => typeof a === 'string' && a !== '')
      : undefined;
    return { kind: 'invalidated', affects, ...(agents && agents.length > 0 ? { agents } : {}) };
  }
  if (message.event === 'focus')
    return { kind: 'focus', repo: str(r.repo), agent: str(r.agent), commandPath: str(r.command_path), current: r.current === true };
  if (message.event !== 'activity') return null;
  const id = str(r.invocation_id);
  if (!id) return null;
  if (r.type === 'end') {
    if (typeof r.exit_code !== 'number' || !Number.isInteger(r.exit_code)) return null;
    const duration = typeof r.duration_ms === 'number' && r.duration_ms >= 0 ? r.duration_ms : 0;
    const affects = parseAffects(r.affects);
    return {
      kind: 'end',
      id,
      exitCode: r.exit_code,
      errorClass: str(r.error_class),
      durationMs: duration,
      ...(affects ? { affects } : {}),
    };
  }
  const command = str(r.command);
  const startedAt = typeof r.ts === 'string' ? Date.parse(r.ts) : NaN;
  if (r.type !== 'start' || !command || Number.isNaN(startedAt)) return null;
  const jobId = str(r.job_id);
  return {
    kind: 'start',
    row: {
      id,
      ...(jobId ? { jobId } : {}),
      command,
      commandPath: str(r.command_path),
      repo: str(r.repo),
      agent: str(r.agent),
      extension: str(r.extension),
      caller: str(r.caller) ?? 'unknown-agent',
      startedAt,
      status: 'running',
      exitCode: null,
      errorClass: null,
      durationMs: null,
    },
  };
}

/** The hub's buffer holds 500 records; the view keeps as many rows. */
export const MAX_ROWS = 500;

const statusOfExit = (code: number): FeedStatus => (code === 0 ? 'passed' : code === 130 ? 'cancelled' : 'failed');

/** Rows newest first. A reconnect may resend: a start for a known id and an end for a settled row change nothing. */
export function applyFeedEvent(rows: readonly ActivityRow[], event: FeedEvent): readonly ActivityRow[] {
  if (event.kind === 'focus' || event.kind === 'invalidated') return rows;
  if (event.kind === 'start') {
    if (rows.some((r) => r.id === event.row.id)) return rows;
    const at = rows.findIndex((r) => r.startedAt < event.row.startedAt);
    const next = at < 0 ? [...rows, event.row] : [...rows.slice(0, at), event.row, ...rows.slice(at)];
    return next.slice(0, MAX_ROWS);
  }
  const at = rows.findIndex((r) => r.id === event.id);
  if (at < 0) return rows;
  const row = rows[at]!;
  // `ended` never overwrites a result, and a late `end` still does: the CLI may have outlived its pid check.
  if (event.kind === 'ended' && row.status !== 'running') return rows;
  const updated: ActivityRow =
    event.kind === 'ended'
      ? { ...row, status: 'ended' }
      : {
          ...row,
          status: statusOfExit(event.exitCode),
          exitCode: event.exitCode,
          errorClass: event.errorClass,
          durationMs: event.durationMs,
          ...(event.affects ? { affects: event.affects } : {}),
        };
  return rows.map((r, i) => (i === at ? updated : r));
}

const rank = (r: ActivityRow): number => (r.status === 'running' ? 0 : r.status === 'ended' ? 1 : 2);

/** Merges rows from another tab: a row with a result beats one without, and a row that ended without one. */
export function mergeRows(rows: readonly ActivityRow[], incoming: readonly ActivityRow[]): readonly ActivityRow[] {
  let out = rows;
  for (const row of incoming) {
    const known = out.find((r) => r.id === row.id);
    if (!known) out = applyFeedEvent(out, { kind: 'start', row });
    else if (rank(row) > rank(known)) out = out.map((r) => (r.id === row.id ? row : r));
  }
  return out;
}
