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

// Turns a session's ADK events into what the UI kit thread draws: the
// user's prompt bubbles, the agent's markers (tool calls, transfers, state
// changes, thoughts, errors) and its replies. Pure, so the thread, the panel
// and the canvas all read the same model.
import type { AdkEvent, AdkSpan } from '../../platform/core/adkTypes.ts';
import { stripAnsi } from '../../platform/core/format.ts';
import { ADK_AGENT_GLYPH } from '../../platform/core/glyphs.ts';
import type { PlaygroundEventRecord, ThreadAction, ThreadToolCall } from '../../archetypes/contract.ts';
import {
  ARCHETYPES,
  archetypesFor,
  isSyntheticUserEvent,
  playgroundRecordSlots,
  threadActionSets,
} from '../../archetypes/registry.ts';

export { isSyntheticUserEvent };

export type ToolStatus = 'running' | 'done' | 'error';

export type ThreadUnit =
  | { kind: 'user'; id: string; eventId: string; invocationId: string; text: string; files: string[] }
  | {
      kind: 'tool';
      id: string;
      eventId: string;
      responseEventId?: string;
      invocationId: string;
      /** The call's id: an answer to it (a confirmation) is a function response with this id. */
      callId?: string;
      author: string;
      name: string;
      args: Record<string, unknown>;
      response?: unknown;
      status: ToolStatus;
    }
  | { kind: 'transfer'; id: string; eventId: string; invocationId: string; from: string; to: string }
  | { kind: 'thought'; id: string; eventId: string; invocationId: string; author: string; text: string; done: boolean }
  | { kind: 'text'; id: string; eventId: string; invocationId: string; author: string; text: string; streaming: boolean }
  | { kind: 'state'; id: string; eventId: string; invocationId: string; keys: string[] }
  | { kind: 'artifact'; id: string; eventId: string; invocationId: string; names: string[] }
  | {
      kind: 'code';
      id: string;
      eventId: string;
      invocationId: string;
      code: string;
      /** The language ADK names (`PYTHON`); built-in execution runs Python. */
      language?: string;
      output?: string;
      /** ADK's outcome (`OUTCOME_OK`, `OUTCOME_FAILED`, `OUTCOME_DEADLINE_EXCEEDED`); unset until the result arrives. */
      outcome?: string;
      settled?: boolean;
    }
  | { kind: 'custom-record'; id: string; eventId: string; invocationId: string; moduleId?: string; record: PlaygroundEventRecord }
  | { kind: 'error'; id: string; eventId: string; invocationId: string; message: string };

/** One user turn and everything the agent did for it. */
export interface ThreadTurn {
  invocationId: string;
  /** Tells turns apart when several share one invocation (a live session); the invocation id otherwise. */
  key?: string;
  user?: Extract<ThreadUnit, { kind: 'user' }>;
  units: ThreadUnit[];
  /** The last text reply, for the action row's Copy. */
  replyText: string;
  /** Who gave the last reply. */
  answeredBy?: string;
  /** The reply's event: Inspect opens it. */
  replyEventId?: string;
  tokens: number;
  running: boolean;
}

const TRANSFER = 'transfer_to_agent';

const isUser = (e: AdkEvent) => e.author === 'user';

/** The event `adk web`'s rename leaves (a PATCH of `__session_metadata__`): a user event with state and no content. */
const isRenameEvent = (e: AdkEvent) => {
  const keys = Object.keys(e.actions?.stateDelta ?? {});
  return isUser(e) && !e.content?.parts?.length && keys.length > 0 && keys.every((k) => k === '__session_metadata__');
};

/** The text an event carries, thoughts left out. */
export const eventText = (e: AdkEvent) =>
  (e.content?.parts ?? [])
    .filter((p) => p.text && !p.thought)
    .map((p) => p.text)
    .join('');

/**
 * How an archetype module draws a tool call (`playground.actions`, by tool name, in any agent's thread): the
 * first registered module that knows the tool; null for core's tool marker.
 */
export function toolAction(call: ThreadToolCall): ThreadAction | null {
  for (const actions of threadActionSets()) {
    const action = actions.tool(call);
    if (action) return action;
  }
  return null;
}

const hasError = (response: unknown) =>
  !!response &&
  typeof response === 'object' &&
  ('error' in (response as object) || 'error_message' in (response as object)) &&
  // A call waiting on the user's confirmation hasn't failed: its real result follows the answer.
  !threadActionSets().some((actions) => actions.waitsOnUser?.(response));

const hasInlineFiles = (e: AdkEvent) => (e.content?.parts ?? []).some((p) => Boolean(p.inlineData));

const isContinuationUserEvent = (e: AdkEvent) => {
  if (!isUser(e)) return false;
  if (!isSyntheticUserEvent(e) && (eventText(e).trim().length > 0 || hasInlineFiles(e))) return false;
  if ((e.content?.parts ?? []).some((p) => Boolean(p.functionResponse))) return true;
  return playgroundRecordSlots().some((slot) => Boolean(slot.isContinuationEvent?.(e)));
};

const continuationCallIdsOf = (e: AdkEvent): string[] => {
  const ids: string[] = [];
  for (const part of e.content?.parts ?? []) {
    if (part.functionResponse?.id) ids.push(part.functionResponse.id);
  }
  for (const slot of playgroundRecordSlots()) {
    for (const id of slot.continuationCallIds?.(e) ?? []) {
      if (id) ids.push(id);
    }
  }
  return ids;
};

const emittedCallIdsOf = (e: AdkEvent): string[] => {
  const ids: string[] = [];
  for (const part of e.content?.parts ?? []) {
    if (part.functionCall?.id) ids.push(part.functionCall.id);
  }
  for (const slot of playgroundRecordSlots()) {
    for (const rec of slot.parseRecords(e)) {
      if (rec.callId) ids.push(rec.callId);
    }
  }
  return ids;
};

/**
 * Maps raw per-invocation turn keys to logical conversation turn keys, stitching
 * pause/approval continuation invocations (`Answer` or `functionResponse` with no
 * typed user prompt) back onto the invocation that emitted the paused call (or the
 * preceding user turn when no call id is available).
 */
export function resolveTurnKeyMap(events: readonly AdkEvent[]): Map<string, string> {
  const byRawKey = new Map<string, AdkEvent[]>();
  const order: string[] = [];
  for (const event of events) {
    if (isRenameEvent(event)) continue;
    const rawKey = event.turnKey ?? event.invocationId ?? event.id;
    let bucket = byRawKey.get(rawKey);
    if (!bucket) {
      bucket = [];
      byRawKey.set(rawKey, bucket);
      order.push(rawKey);
    }
    bucket.push(event);
  }

  const resolved = new Map<string, string>();
  const callOwner = new Map<string, string>();
  let lastTurnKey: string | null = null;
  for (const rawKey of order) {
    const bucket = byRawKey.get(rawKey) ?? [];
    const hasHumanPrompt = bucket.some(
      (ev) => isUser(ev) && !isSyntheticUserEvent(ev) && (eventText(ev).trim().length > 0 || hasInlineFiles(ev)),
    );
    const isContinuation = !hasHumanPrompt && bucket.some(isContinuationUserEvent);
    let targetKey: string | null = null;
    if (!hasHumanPrompt) {
      for (const ev of bucket) {
        for (const callId of continuationCallIdsOf(ev)) {
          const owner = callOwner.get(callId);
          if (owner) {
            targetKey = owner;
            break;
          }
        }
        if (targetKey) break;
      }
    }
    if (!targetKey && isContinuation && lastTurnKey !== null) {
      targetKey = lastTurnKey;
    }
    const finalKey: string = targetKey ?? rawKey;
    resolved.set(rawKey, finalKey);
    if (!targetKey) {
      lastTurnKey = finalKey;
    }
    for (const ev of bucket) {
      for (const callId of emittedCallIdsOf(ev)) {
        if (!callOwner.has(callId)) callOwner.set(callId, finalKey);
      }
    }
  }
  return resolved;
}

export interface InvocationGroups {
  /** Maps every backend `invocationId` to the canonical (root) `invocationId` of its logical turn. */
  canonicalOf: Map<string, string>;
  /** Maps each canonical `invocationId` to the ordered list of all backend `invocationId`s in that turn. */
  membersOf: Map<string, string[]>;
}

/**
 * Groups backend `invocationId`s into logical user turns using `resolveTurnKeyMap`, preserving
 * each event's real `invocationId` while linking pause/approval continuations to their root run.
 */
export function resolveInvocationGroups(events: readonly AdkEvent[]): InvocationGroups {
  const turnKeyMap = resolveTurnKeyMap(events);
  const turnRootInv = new Map<string, string>();
  const canonicalOf = new Map<string, string>();
  const membersOf = new Map<string, string[]>();

  for (const event of events) {
    if (event.partial || isRenameEvent(event) || !event.invocationId) continue;
    const rawKey = event.turnKey ?? event.invocationId;
    const turnKey = turnKeyMap.get(rawKey) ?? rawKey;
    let canonical = turnRootInv.get(turnKey);
    if (!canonical) {
      canonical = event.invocationId;
      turnRootInv.set(turnKey, canonical);
    }
    canonicalOf.set(event.invocationId, canonical);
    let members = membersOf.get(canonical);
    if (!members) {
      members = [];
      membersOf.set(canonical, members);
    }
    if (!members.includes(event.invocationId)) {
      members.push(event.invocationId);
    }
  }
  return { canonicalOf, membersOf };
}

/**
 * Folds the events into turns. Streamed chunks (`partial`) grow one reply in
 * place; the complete event that follows replaces it. A function response
 * settles the call with the same id.
 */
export function buildTurns(events: AdkEvent[], running: boolean, app?: string, envId?: string): ThreadTurn[] {
  const turns: ThreadTurn[] = [];
  const byInvocation = new Map<string, ThreadTurn>();
  const turnKeyMap = resolveTurnKeyMap(events);
  const tools = new Map<string, Extract<ThreadUnit, { kind: 'tool' }>>();
  /** Calls the agent left for the user to answer (a confirmation): they wait, they don't fail. */
  const longRunning = new Set<string>();
  const recordSlots = playgroundRecordSlots();
  const appModules = app ? new Set(archetypesFor(app, undefined, envId).modules) : null;
  const activeStateFilterSlots = recordSlots.filter(
    (slot) =>
      Boolean(slot.isInternalStateKey) &&
      (events.some((ev) => slot.parseRecords(ev).length > 0) ||
        (appModules !== null && ARCHETYPES.some((m) => appModules.has(m) && m.playground?.records === slot))),
  );

  /** Turns named after an event id because their first event had no invocation yet (a typed live turn). */
  const provisional = new Set<ThreadTurn>();
  const turnFor = (key: string, event: AdkEvent) => {
    let turn = byInvocation.get(key);
    if (turn && provisional.has(turn) && event.invocationId) {
      turn.invocationId = event.invocationId;
      provisional.delete(turn);
    }
    if (!turn) {
      turn = { invocationId: event.invocationId ?? event.id, key, units: [], replyText: '', tokens: 0, running: false };
      if (!event.invocationId) provisional.add(turn);
      byInvocation.set(key, turn);
      turns.push(turn);
    }
    return turn;
  };

  const emitModuleRecords = (event: AdkEvent, turn: ThreadTurn, invocationId: string) => {
    for (const module of ARCHETYPES) {
      const slot = module.playground?.records;
      if (!slot) continue;
      const records = slot.parseRecords(event);
      records.forEach((record, rIndex) => {
        if (record.callId) {
          longRunning.add(record.callId);
          if (record.resolved) {
            const pausedTool = tools.get(record.callId);
            if (pausedTool && pausedTool.status === 'running') {
              pausedTool.status = record.resolved === 'approve' ? 'done' : 'error';
            }
          }
        }
        turn.units.push({
          kind: 'custom-record',
          id: `record-${event.id}-${record.type}-${rIndex}`,
          eventId: event.id,
          invocationId,
          moduleId: module.id,
          record,
        });
      });
    }
  };

  for (const event of events) {
    // A rename draws nothing and opens no turn.
    if (isRenameEvent(event)) continue;
    const invocationId = event.invocationId ?? event.id;
    const rawKey = event.turnKey ?? invocationId;
    const turn = turnFor(turnKeyMap.get(rawKey) ?? rawKey, event);
    if (!event.partial) turn.tokens += event.usageMetadata?.totalTokenCount ?? 0;

    if (isUser(event)) {
      // The user's answer to a confirmation (or any tool the client answered) settles that call.
      for (const part of event.content?.parts ?? []) {
        const response = part.functionResponse;
        const unit = response?.id ? tools.get(response.id) : undefined;
        if (response && unit && unit.name !== TRANSFER) {
          unit.response = response.response;
          unit.responseEventId = event.id;
          unit.status = 'done';
        }
      }
      const text = eventText(event);
      const files = (event.content?.parts ?? []).filter((p) => p.inlineData).map((p) => p.inlineData!.displayName || p.inlineData!.mimeType || '');
      // A function response is authored by the agent; a user event with no text (a resumed tool)
      // or a synthetic non-human wake-up draws no prompt bubble.
      if (!isSyntheticUserEvent(event) && (text || files.length)) {
        const unit = { kind: 'user' as const, id: `user-${event.id}`, eventId: event.id, invocationId, text, files };
        turn.user = unit;
        turn.units.push(unit);
      }
      emitModuleRecords(event, turn, invocationId);
      continue;
    }

    const author = event.author ?? '';
    const parts = event.content?.parts ?? [];
    for (const id of event.longRunningToolIds ?? []) longRunning.add(id);

    // A streamed chunk: grow the turn's open reply from this author.
    if (event.partial) {
      const chunk = eventText(event);
      const thought = parts.filter((p) => p.thought && p.text).map((p) => p.text).join('');
      if (thought) {
        const open = [...turn.units].reverse().find((u) => u.kind === 'thought' && !u.done);
        if (open && open.kind === 'thought') open.text += thought;
        else turn.units.push({ kind: 'thought', id: `thought-${event.id}`, eventId: event.id, invocationId, author, text: thought, done: false });
      }
      if (chunk) {
        const open = [...turn.units].reverse().find((u) => u.kind === 'text' && u.streaming && u.author === author);
        if (open && open.kind === 'text') open.text += chunk;
        else turn.units.push({ kind: 'text', id: `text-${event.id}`, eventId: event.id, invocationId, author, text: chunk, streaming: true });
      }
      continue;
    }

    for (const [index, part] of parts.entries()) {
      if (part.thought && part.text) {
        const open = [...turn.units].reverse().find((u) => u.kind === 'thought' && !u.done);
        if (open && open.kind === 'thought') {
          open.text = part.text;
          open.done = true;
          open.eventId = event.id;
        } else {
          turn.units.push({ kind: 'thought', id: `thought-${event.id}`, eventId: event.id, invocationId, author, text: part.text, done: true });
        }
      } else if (part.functionCall) {
        const call = part.functionCall;
        if (call.name === TRANSFER) {
          const to = String((call.args as { agent_name?: string } | undefined)?.agent_name ?? '');
          turn.units.push({ kind: 'transfer', id: `transfer-${event.id}-${call.id ?? to}`, eventId: event.id, invocationId, from: author, to });
          if (call.id) tools.set(call.id, { kind: 'tool', id: '', eventId: '', invocationId, author, name: call.name, args: {}, status: 'done' });
          continue;
        }
        const unit = {
          kind: 'tool' as const,
          id: `tool-${call.id ?? `${event.id}-${call.name}`}`,
          eventId: event.id,
          invocationId,
          callId: call.id,
          author,
          name: call.name,
          args: call.args ?? {},
          status: 'running' as ToolStatus,
        };
        if (call.id) tools.set(call.id, unit);
        turn.units.push(unit);
      } else if (part.functionResponse) {
        const response = part.functionResponse;
        const unit = response.id ? tools.get(response.id) : undefined;
        if (unit && unit.name !== TRANSFER) {
          unit.response = response.response;
          unit.responseEventId = event.id;
          unit.status = hasError(response.response) ? 'error' : 'done';
        }
      } else if (part.executableCode?.code) {
        // One event can run several snippets: each keeps its own unit, in order.
        turn.units.push({
          kind: 'code',
          id: `code-${event.id}-${index}`,
          eventId: event.id,
          invocationId,
          code: part.executableCode.code,
          language: part.executableCode.language,
        });
      } else if (part.codeExecutionResult) {
        // A result settles the earliest run still waiting, so two runs' outputs never land on one.
        const open = turn.units.find((u) => u.kind === 'code' && !u.settled);
        if (open && open.kind === 'code') {
          open.output = part.codeExecutionResult.output;
          open.outcome = part.codeExecutionResult.outcome ?? 'OUTCOME_OK';
          open.settled = true;
        }
      }
    }

    emitModuleRecords(event, turn, invocationId);

    const text = eventText(event);
    if (text) {
      // The complete event replaces the streamed reply it finishes.
      const open = [...turn.units].reverse().find((u) => u.kind === 'text' && u.streaming && u.author === author);
      if (open && open.kind === 'text') {
        open.text = text;
        open.streaming = false;
        open.eventId = event.id;
      } else {
        turn.units.push({ kind: 'text', id: `text-${event.id}`, eventId: event.id, invocationId, author, text, streaming: false });
      }
      turn.replyText = text;
      turn.answeredBy = author;
      turn.replyEventId = event.id;
    }

    const stateKeys = Object.keys(event.actions?.stateDelta ?? {}).filter(
      (key) => !activeStateFilterSlots.some((slot) => slot.isInternalStateKey?.(key)),
    );
    if (stateKeys.length) turn.units.push({ kind: 'state', id: `state-${event.id}`, eventId: event.id, invocationId, keys: stateKeys });
    const artifacts = Object.keys(event.actions?.artifactDelta ?? {});
    if (artifacts.length) turn.units.push({ kind: 'artifact', id: `artifact-${event.id}`, eventId: event.id, invocationId, names: artifacts });
    if (event.errorCode || event.errorMessage) {
      turn.units.push({
        kind: 'error',
        id: `error-${event.id}`,
        eventId: event.id,
        invocationId,
        message: event.errorMessage || event.errorCode || '',
      });
    }
  }

  const last = turns[turns.length - 1];
  if (last && running) last.running = true;
  // Calls left open by a stopped or failed run aren't running any more.
  if (!running) for (const [id, unit] of tools) if (unit.status === 'running' && !longRunning.has(id)) unit.status = 'error';
  return turns;
}

/** Events that stand in the event list: streamed chunks are folded into the complete event. */
export const settledEvents = (events: AdkEvent[]) => events.filter((e) => !e.partial);

/**
 * The event whose model call an event's Request and Response show. A model event has its own; the user's
 * message has none (adk web traces no call for it), so it shows the turn's first model call, the one that
 * carried it. Undefined while that call hasn't answered yet.
 */
export function modelCallEvent(events: AdkEvent[], event: AdkEvent): AdkEvent | undefined {
  if (event.author !== 'user') return event;
  const after = events.slice(events.indexOf(event) + 1);
  return after.find(
    (e) =>
      e.author !== 'user' &&
      e.invocationId === event.invocationId &&
      (e.content?.parts ?? []).some((p) => p.functionCall || p.executableCode || (p.text && !p.thought)),
  );
}

/**
 * How the canvas' Trace and Event tabs stay on one turn: an event's run, and the event a run's turn ends on
 * (its reply, or its last event when it has none).
 */
export function canvasLinks(turns: ThreadTurn[], events: AdkEvent[]) {
  return {
    runOf: (eventId: string) => events.find((e) => e.id === eventId)?.invocationId,
    eventOf: (invocationId: string) =>
      turns.find((t) => t.invocationId === invocationId)?.replyEventId ?? events.filter((e) => e.invocationId === invocationId).at(-1)?.id,
  };
}
export type CanvasLinks = ReturnType<typeof canvasLinks>;

/**
 * A drawn action's one line: "execute_bash: pytest -q" for a call, "execute_bash: Command failed" for its
 * result, instead of raw JSON with terminal escapes in it. Undefined for a tool no module draws.
 */
function actionSummary(name: string, args: Record<string, unknown> | undefined, response: unknown): string | undefined {
  const m = toolAction({ name, args: args ?? {}, response, running: response === undefined })?.marker;
  if (!m) return undefined;
  // The call names what it acts on; the result says how it went.
  if (response === undefined) return m.subject ? `${name}: ${m.subject}` : name;
  return `${name}: ${m.text}`;
}

/** A one-line summary of an event, for the Events tab and the canvas toolbar. */
export function eventSummary(event: AdkEvent): string {
  const parts = event.content?.parts ?? [];
  // A model can call several tools at once: every call (or result) in the event shows, in order.
  const calls = parts.flatMap((p) => (p.functionCall ? [p.functionCall] : []));
  if (calls.length) return calls.map((call) => actionSummary(call.name, call.args, undefined) ?? `${call.name}(${Object.values(call.args ?? {}).map((v) => JSON.stringify(v)).join(', ')})`).join(', ');
  const responses = parts.flatMap((p) => (p.functionResponse ? [p.functionResponse] : []));
  if (responses.length) return responses.map((r) => actionSummary(r.name, undefined, r.response ?? {}) ?? `${r.name} → ${JSON.stringify(r.response ?? {})}`).join(', ');
  const code = parts.find((p) => p.executableCode?.code)?.executableCode?.code;
  if (code) return code.split('\n')[0];
  const result = parts.find((p) => p.codeExecutionResult)?.codeExecutionResult;
  if (result) return stripAnsi(result.output ?? '').trim().split('\n').at(-1) ?? '';
  const text = eventText(event);
  if (text) return text.replace(/\*\*|__|`/g, '').replace(/\s+/g, ' ').trim();
  if (event.errorMessage) return event.errorMessage;
  const keys = Object.keys(event.actions?.stateDelta ?? {});
  if (keys.length) return `state: ${keys.join(', ')}`;
  for (const slot of playgroundRecordSlots()) {
    const summary = slot.eventSummary?.(event);
    if (summary) return summary;
  }
  return '';
}

/** The glyph an event wears in the Events tab. */
export function eventGlyph(event: AdkEvent): string {
  const parts = event.content?.parts ?? [];
  if (event.author === 'user') return 'person';
  if (event.errorCode || event.errorMessage) return 'error';
  const call = parts.find((p) => p.functionCall)?.functionCall;
  if (call) return call.name === TRANSFER ? 'arrow_split' : 'bolt';
  if (parts.some((p) => p.functionResponse)) return 'check_circle';
  for (const slot of playgroundRecordSlots()) {
    const glyph = slot.eventGlyph?.(event);
    if (glyph) return glyph;
  }
  return ADK_AGENT_GLYPH;
}

// ─── Traces ──────────────────────────────────────────────────────────────────

interface SpanRow {
  span: AdkSpan;
  depth: number;
  startMs: number;
  durationMs: number;
}

export interface TraceRun {
  traceId: string;
  /** The invocation id the run's spans carry. */
  invocationId?: string;
  rows: SpanRow[];
  startNs: number;
  totalMs: number;
}

/** The invocation id an attribute set names, under either of ADK's keys. */
const invocationOf = (attrs: Record<string, unknown>) =>
  (attrs['gcp.vertex.agent.invocation_id'] as string | undefined) ?? undefined;

/** Groups a session's spans into one run per trace, each a depth-first tree ordered by start time. */
export function buildTraceRuns(spans: AdkSpan[]): TraceRun[] {
  const byTrace = new Map<string, AdkSpan[]>();
  for (const span of spans) {
    const list = byTrace.get(span.trace_id) ?? [];
    list.push(span);
    byTrace.set(span.trace_id, list);
  }
  const runs: TraceRun[] = [];
  for (const [traceId, list] of byTrace) {
    const ids = new Set(list.map((s) => s.span_id));
    const children = new Map<string, AdkSpan[]>();
    const roots: AdkSpan[] = [];
    for (const span of list) {
      if (span.parent_span_id && ids.has(span.parent_span_id)) {
        const siblings = children.get(span.parent_span_id) ?? [];
        siblings.push(span);
        children.set(span.parent_span_id, siblings);
      } else roots.push(span);
    }
    const startNs = Math.min(...list.map((s) => s.start_time));
    const endNs = Math.max(...list.map((s) => s.end_time));
    const rows: SpanRow[] = [];
    const walk = (span: AdkSpan, depth: number) => {
      rows.push({ span, depth, startMs: (span.start_time - startNs) / 1e6, durationMs: (span.end_time - span.start_time) / 1e6 });
      for (const child of (children.get(span.span_id) ?? []).sort((a, b) => a.start_time - b.start_time)) walk(child, depth + 1);
    };
    for (const root of roots.sort((a, b) => a.start_time - b.start_time)) walk(root, 0);
    // The bare `invocation` root adds a level with nothing to read; start at the agent.
    const trimmed = rows.length > 1 && rows[0].span.name === 'invocation' ? rows.slice(1).map((r) => ({ ...r, depth: r.depth - 1 })) : rows;
    const invocationId = list.map((s) => invocationOf(s.attributes)).find(Boolean);
    runs.push({ traceId, invocationId, rows: trimmed, startNs, totalMs: (endNs - startNs) / 1e6 });
  }
  return runs.sort((a, b) => a.startNs - b.startNs);
}

/** What a span is, for its glyph: the agent, a model call or a tool. */
export function spanKind(name: string): 'agent' | 'llm' | 'tool' | 'other' {
  if (name.startsWith('invoke_agent') || name.startsWith('agent_run')) return 'agent';
  if (name.startsWith('call_llm') || name.startsWith('generate_content')) return 'llm';
  if (name.startsWith('execute_tool')) return 'tool';
  return 'other';
}

/** The span's readable name: "lookup_order" for "execute_tool lookup_order". */
export function spanLabel(name: string): string {
  const [verb, ...rest] = name.split(' ');
  if (verb === 'execute_tool' || verb === 'invoke_agent') return rest.join(' ') || name;
  return name;
}
