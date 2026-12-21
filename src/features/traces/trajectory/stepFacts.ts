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

/**
 * What the trajectory view reads from a step's `extra` beyond timing and gating, all from ATIF (the converters and the
 * 2.0 reader write it; a document that has none shows nothing, never an invented fact):
 *
 *   `error` (string)                    a failed model call (`CODE: message`)
 *   `finish_reason`, `stop_reason`      `MAX_TOKENS` is a warning; a safety block or other early stop is an error
 *   `state_delta` {key: value}          session state the step wrote
 *   `transfer` {from, to}               a hand-off to another agent
 *   `escalate` true                     the agent escalated
 *   `confirmation` {tool}               the step asked the person to confirm a tool call
 *   `long_running` [tool name]          calls answered later
 *   `request.config`                    the generation settings the call was sent with
 *   a result's `extra.effects`          {state_delta, transfer_to} the tool changed
 *   `metrics.extra.reasoning_tokens`    the thinking part of the completion tokens
 */
import { isObj } from '../atif/analyze.ts';
import type { AtifModel, AtifStep, AtifToolCall } from '../../../platform/traces/atifModel.ts';
import { stepExtra } from '../../../platform/traces/contract.ts';

export interface Problem {
  severity: 'error' | 'warning';
  /** `MAX_TOKENS`, `SAFETY`, an exception head; empty when the document gave only a message. */
  code: string;
  message: string;
}

/** The finish reasons that mean the reply is incomplete (a warning) or was refused (an error). */
const WARN_FINISH = new Set(['MAX_TOKENS']);
const FAIL_FINISH = new Set(['SAFETY', 'REFUSED', 'RECITATION', 'BLOCKLIST', 'PROHIBITED_CONTENT', 'SPII', 'MALFORMED_FUNCTION_CALL', 'OTHER', 'LANGUAGE', 'IMAGE_SAFETY', 'UNEXPECTED_TOOL_CALL']);
/** ATIF 1.x `stop_reason` and 2.0 `stop_reason` codes, as finish reasons. */
const STOP_AS_FINISH: Readonly<Record<string, string>> = { max_tokens: 'MAX_TOKENS', safety: 'SAFETY', refused: 'SAFETY' };

const str = (v: unknown): string => (typeof v === 'string' ? v : '');

/** The finish reason a step names, upper-cased, from `finish_reason` else `stop_reason`. */
export function finishOf(step: Pick<AtifStep, 'extra'>): string {
  const x = step.extra;
  if (!x) return '';
  const own = str(x.finish_reason);
  if (own) return own.toUpperCase().replace(/^FINISHREASON\./, '');
  const stop = str(x.stop_reason);
  return STOP_AS_FINISH[stop] ?? '';
}

/** The code at the head of `CODE: message` (or a bare upper-case `CODE`), else none. */
const codeOf = (text: string): { code: string; message: string } => {
  const trimmed = text.trim();
  const m = /^([A-Z0-9][A-Z0-9_.]{2,})(?:\s*:\s*([\s\S]*))?$/.exec(trimmed);
  return m ? { code: m[1], message: m[2] || m[1] } : { code: '', message: trimmed };
};

/** Prompt-cache invalidation reason recorded on a step (`extra.cache_break` or `extra.prefix_moved_by`), else null. */
export function cacheBreakReasonOf(step: Pick<AtifStep, 'extra'>): string | null {
  const x = step.extra;
  if (!x) return null;
  const raw = x.cache_break;
  if (typeof raw === 'string' && raw.trim()) return raw.trim();
  if (isObj(raw)) {
    const reason = str(raw.reason) || str(raw.changed_by) || str(raw.change);
    if (reason.trim()) return reason.trim();
  }
  if (Array.isArray(x.prefix_moved_by)) {
    const parts = x.prefix_moved_by.filter((v): v is string => typeof v === 'string' && v.trim().length > 0);
    if (parts.length) return parts.join(', ');
  }
  return null;
}

/** A model call's own problem: it failed (`extra.error`), was cut at `MAX_TOKENS` (a warning), broke prompt cache, or was blocked. Tool failures are not here. */
export function problemOf(step: AtifStep): Problem | null {
  if (step.source !== 'agent') {
    const e = str(step.extra?.error);
    return e && step.source === 'system' ? { severity: 'error', ...codeOf(e) } : null;
  }
  const err = str(step.extra?.error);
  if (err) return { severity: 'error', ...codeOf(err) };
  const finish = finishOf(step);
  if (WARN_FINISH.has(finish)) return { severity: 'warning', code: finish, message: finish };
  if (FAIL_FINISH.has(finish)) return { severity: 'error', code: finish, message: finish };
  const cacheBreak = cacheBreakReasonOf(step);
  if (cacheBreak) return { severity: 'warning', code: 'CACHE_BREAK', message: cacheBreak };
  return null;
}

type MarkerKind = 'transfer' | 'state' | 'confirmation' | 'longRunning' | 'escalate';
export interface Marker {
  kind: MarkerKind;
  /** The agent transferred to, the state keys, the tool asked about. */
  text: string;
}

const objOf = (v: unknown): Record<string, unknown> | null => (isObj(v) ? v : null);

/** The state a step wrote, if any. */
export const stateDeltaOf = (step: Pick<AtifStep, 'extra'>): Record<string, unknown> | null => {
  const d = objOf(step.extra?.state_delta);
  return d && Object.keys(d).length ? d : null;
};

/** Row markers of a step: transfer, state change, confirmation, long-running call, escalation. */
export function markersOf(step: AtifStep): Marker[] {
  const x = step.extra;
  if (!x) return [];
  const out: Marker[] = [];
  const transfer = stepExtra(step).transfer;
  if (transfer) out.push({ kind: 'transfer', text: transfer.to });
  const delta = stateDeltaOf(step);
  if (delta) out.push({ kind: 'state', text: Object.keys(delta).join(', ') });
  const confirm = objOf(x.confirmation);
  if (confirm) out.push({ kind: 'confirmation', text: str(confirm.tool) });
  if (Array.isArray(x.long_running)) for (const tool of x.long_running) if (typeof tool === 'string') out.push({ kind: 'longRunning', text: tool });
  if (x.escalate === true) out.push({ kind: 'escalate', text: '' });
  return out;
}

/** The thinking tokens of a step (the part of `completion_tokens` the model spent thinking), or null when the source does not split them. */
export function reasoningTokens(model: AtifModel, step: AtifStep): number | null {
  const raw = model.raw.steps[step.i];
  const metrics = isObj(raw) && isObj(raw.metrics) ? raw.metrics : null;
  const v = metrics && isObj(metrics.extra) ? metrics.extra.reasoning_tokens : undefined;
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

/** The generation settings a model call was sent with (`extra.request.config`: temperature, max output tokens). */
export function generationConfig(step: AtifStep): Record<string, unknown> | null {
  const req = objOf(step.extra?.request);
  const c = req ? objOf(req.config) : null;
  return c && Object.keys(c).length ? c : null;
}

export interface Declaration {
  description: string;
  /** The parameter schema, as JSON text. */
  parameters: string | null;
}

/** The declaration the model was given for tool `name`, from the document's shared tool tables. */
export function declarationOf(model: AtifModel, step: AtifStep, name: string): Declaration | null {
  const req = objOf(step.extra?.request);
  const ref = req ? str(req.tools_ref) : '';
  const shared = isObj(model.raw.extra) && isObj(model.raw.extra.request_shared) ? model.raw.extra.request_shared : null;
  const table = shared && isObj(shared.tools) ? shared.tools : null;
  const list = table && ref ? table[ref] : null;
  if (!Array.isArray(list)) return null;
  const hit = list.find((t) => isObj(t) && t.name === name);
  if (!isObj(hit)) return null;
  const p = hit.parameters;
  return { description: str(hit.description), parameters: p === undefined || p === null ? null : typeof p === 'string' ? p : JSON.stringify(p, null, 2) };
}

export interface Effects {
  state: Record<string, unknown> | null;
  transfer: string | null;
}

/** What a tool call changed: session state and a transfer, from its result's `extra.effects`. */
export function effectsOf(model: AtifModel, step: AtifStep, call: AtifToolCall): Effects | null {
  const raw = model.raw.steps[step.i];
  const results = isObj(raw) && isObj(raw.observation) && Array.isArray(raw.observation.results) ? raw.observation.results : [];
  const hit = results.find((r) => isObj(r) && r.source_call_id === call.id);
  const fx = isObj(hit) && isObj(hit.extra) ? objOf(hit.extra.effects) : null;
  if (!fx) return null;
  const state = objOf(fx.state_delta);
  const transfer = str(fx.transfer_to) || null;
  return (state && Object.keys(state).length) || transfer ? { state: state && Object.keys(state).length ? state : null, transfer } : null;
}

export interface StateChange {
  key: string;
  value: unknown;
  /** The agent that wrote it. */
  by: string;
  turn: number;
  step: number;
}

/** Every session-state change in order, and the state after the run (later writes win). */
export function stateChangesOf(model: AtifModel, agentOf: (step: AtifStep) => string | undefined): { changes: StateChange[]; final: Record<string, unknown> } {
  const changes: StateChange[] = [];
  const final: Record<string, unknown> = {};
  for (const step of model.steps) {
    const delta = stateDeltaOf(step);
    if (!delta) continue;
    for (const [key, value] of Object.entries(delta)) {
      changes.push({ key, value, by: agentOf(step) ?? '', turn: (model.turnOf[step.i] ?? 0) + 1, step: step.id });
      final[key] = value;
    }
  }
  return { changes, final };
}

export interface TranscriptLine {
  kind: 'user' | 'model' | 'tool';
  /** The step index. */
  step: number;
  /** model and user: the words; tool: the call's name. */
  text: string;
  thinking?: string;
  call?: AtifToolCall;
  who?: string;
}

/** The conversation in order: what was asked, what the model said (thinking kept apart), each tool call. `turn` limits it to one turn (0-based). */
export function transcriptOf(model: AtifModel, turn?: number): TranscriptLine[] {
  const out: TranscriptLine[] = [];
  for (const s of model.steps) {
    if (turn !== undefined && model.turnOf[s.i] !== turn) continue;
    if (s.source !== 'agent') {
      if (s.message.trim()) out.push({ kind: 'user', step: s.i, text: s.message, who: s.source });
      continue;
    }
    if (s.message.trim() || s.reasoning.trim()) out.push({ kind: 'model', step: s.i, text: s.message, thinking: s.reasoning.trim() || undefined });
    for (const call of s.calls) out.push({ kind: 'tool', step: s.i, text: call.name, call });
  }
  return out;
}
