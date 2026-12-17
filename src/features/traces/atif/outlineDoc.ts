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

// The outline of a run (route 8b, `trace-outline/v1`) and the steps read when a step opens (route 8c, `trace-steps/v1`) as
// one ATIF document, so `analyze()` stays the one way to a model.
//
//   lightDocument(outline)       every step with only what the outline carries: source, time, tool names, metrics, error,
//                                the message when the preview is one. Tool arguments and results are absent.
//   fillDocument(doc, steps)     the same document with the full steps of a range swapped in, and their shared request texts.
//
// A light document carries `acc_outline` (the step ids whose content is in); `analyze()` reads it into `model.partial`.
// Pure, safe on untrusted input. A bundle (an outline with `trajectories`) has no light form: its totals and links come
// from every trajectory's steps, so the caller reads route 8.
import type { TraceOutlineDoc, TraceStepsDoc } from '../../../hub/types.ts';
import type { AtifDocument } from '../../../platform/traces/atifModel.ts';

export type { TraceOutlineDoc, TraceStepsDoc };
import { ADK_EXTENSION } from './atif2.ts';

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');

/** The key a light document carries: `{ loaded: step ids with their full content }`. */
const OUTLINE_KEY = 'acc_outline';
/** The most steps one route 8c read returns. */
export const STEPS_PER_READ = 100;
/** `extra.acc_chars` of a light step: `{ chars, out }`, which `normalizeSteps` reads in place of the text the step lacks. */
export const CHARS_KEY = 'acc_chars';
/** Row fields the trajectory view groups and draws by; they sit in `extra` (1.x) or the ADK extension (2.0). */
const ROW_FIELDS = ['node', 'node_path', 'node_run', 'invocation_id', 'duration_ms', 'route'] as const;

/** The step ids whose content a document holds in full, or null for a document that is not a light one. */
export function loadedIds(doc: unknown): Set<number> | null {
  const held = isObj(doc) && isObj(doc[OUTLINE_KEY]) ? doc[OUTLINE_KEY].loaded : null;
  return Array.isArray(held) ? new Set(held.filter((n): n is number => Number.isInteger(n))) : null;
}

const is2 = (version: unknown): boolean => /^ATIF-v2\./.test(str(version));

/** The metrics as the outline wrote them; the version's own names, so the analyzer reads them as it reads a full step. */
const rowMetrics = (row: Obj): Obj | undefined => (isObj(row.metrics) ? row.metrics : undefined);

function rowFields(row: Obj): Obj {
  const out: Obj = {};
  for (const k of ROW_FIELDS) if (row[k] !== undefined) out[k] = row[k];
  const span: Obj = {};
  for (const [from, to] of [['span_agent', 'agent'], ['span_archetype', 'archetype'], ['span_driver', 'driver']] as const) if (str(row[from])) span[to] = row[from];
  if (Object.keys(span).length) out.span = span;
  // What the step weighs in the context window: the text it does not carry until its block is read.
  if (Number.isFinite(row.content_chars) && Number.isFinite(row.out_chars)) out[CHARS_KEY] = { chars: row.content_chars, out: row.out_chars };
  return out;
}

/** The call's own times from the row (`tool_times`, one entry per tool name). */
const timesOf = (row: Obj, k: number): Obj => {
  const t = Array.isArray(row.tool_times) ? row.tool_times[k] : undefined;
  return isObj(t) ? t : {};
};

const names = (row: Obj): string[] => (Array.isArray(row.tool_names) ? row.tool_names.map((n) => str(n)) : []);

function lightStep1(row: Obj): Obj {
  const calls = names(row).map((name, k) => ({ tool_call_id: `o${String(row.step_id)}-${k}`, function_name: name, arguments: {} }));
  const results = calls.flatMap((c, k) => {
    const extra: Obj = { ...timesOf(row, k), ...(k === 0 && row.error === true ? { is_error: true } : {}) };
    return Object.keys(extra).length ? [{ source_call_id: c.tool_call_id, content: '', extra }] : [];
  });
  const extra: Obj = { ...rowFields(row), ...(str(row.started_at) ? { started_at: row.started_at } : {}) };
  return {
    step_id: row.step_id,
    ...(row.timestamp ? { timestamp: row.timestamp } : {}),
    source: row.source,
    message: row.has_message === true ? str(row.preview) : '',
    ...(row.model_name ? { model_name: row.model_name } : {}),
    ...(calls.length ? { tool_calls: calls } : {}),
    // The row says a step or one of its results failed, not which: the first call carries it. A call's own times ride on its result.
    ...(results.length ? { observation: { results } } : {}),
    ...(rowMetrics(row) ? { metrics: rowMetrics(row) } : {}),
    extra,
  };
}

/** A 2.0 step's end: the row's own, else its model call's (`started_at` plus `duration_ms`). */
function endOf(row: Obj): string | undefined {
  if (str(row.ended_at)) return str(row.ended_at);
  const at = Date.parse(str(row.started_at) || str(row.timestamp));
  return Number.isFinite(at) && typeof row.duration_ms === 'number' ? new Date(at + row.duration_ms).toISOString() : undefined;
}

function lightStep2(row: Obj): Obj {
  const actions = names(row).map((name, k) => {
    const t = timesOf(row, k);
    const timed = str(t.started_at) || str(t.ended_at) || typeof t.duration_ms === 'number';
    return {
      action_id: `o${String(row.step_id)}-${k}`,
      type: 'tool',
      name,
      ...(str(t.started_at) ? { start_time: t.started_at } : {}),
      ...(str(t.ended_at) ? { end_time: t.ended_at } : {}),
      ...(typeof t.duration_ms === 'number' ? { extensions: { [ADK_EXTENSION]: { duration_ms: t.duration_ms } } } : {}),
      ...(timed || (k === 0 && row.error === true) ? { output: [] } : {}),
      ...(k === 0 && row.error === true ? { errored: true } : {}),
    };
  });
  const adk = { ...rowFields(row) };
  return {
    step_id: row.step_id,
    ...(row.timestamp ? { start_time: row.timestamp } : {}),
    ...(endOf(row) ? { end_time: endOf(row) } : {}),
    source: row.source,
    content: row.has_message === true ? [{ type: 'text', text: str(row.preview) }] : [],
    ...(row.model_name ? { model: { name: row.model_name } } : {}),
    ...(actions.length ? { actions } : {}),
    ...(rowMetrics(row) ? { metrics: rowMetrics(row) } : {}),
    ...(str(row.stop_reason) ? { stop_reason: row.stop_reason } : {}),
    ...(Object.keys(adk).length ? { extensions: { [ADK_EXTENSION]: adk } } : {}),
  };
}

/** The document an outline stands for, or null when it can't (a bundle, or no steps list). */
export function lightDocument(outline: TraceOutlineDoc): AtifDocument | null {
  if (!isObj(outline) || !Array.isArray(outline.steps) || Array.isArray(outline.trajectories)) return null;
  const { schema: _schema, steps, ...envelope } = outline;
  const light = is2(outline.schema_version) ? lightStep2 : lightStep1;
  return { ...envelope, steps: steps.filter(isObj).map(light), [OUTLINE_KEY]: { loaded: [] } };
}

/** `request_shared` of a document: `extra` for 1.x, the ADK extension for 2.0. */
function withShared(doc: Obj, shared: Obj): Obj {
  if (is2(doc.schema_version)) {
    const ext = isObj(doc.extensions) ? doc.extensions : {};
    const adk = isObj(ext[ADK_EXTENSION]) ? ext[ADK_EXTENSION] : {};
    return { ...doc, extensions: { ...ext, [ADK_EXTENSION]: { ...adk, request_shared: mergeShared(adk.request_shared, shared) } } };
  }
  const extra = isObj(doc.extra) ? doc.extra : {};
  return { ...doc, extra: { ...extra, request_shared: mergeShared(extra.request_shared, shared) } };
}

function mergeShared(held: unknown, more: Obj): Obj {
  const out: Obj = isObj(held) ? { ...held } : {};
  for (const [kind, table] of Object.entries(more)) out[kind] = { ...(isObj(out[kind]) ? out[kind] : {}), ...(isObj(table) ? table : {}) };
  return out;
}

/** `doc` with the steps of a route 8c answer swapped in by step id. A step the document does not hold is ignored. */
export function fillDocument(doc: AtifDocument, answer: TraceStepsDoc): AtifDocument {
  const held = loadedIds(doc);
  if (!held || !Array.isArray(doc.steps) || !Array.isArray(answer.steps)) return doc;
  const full = new Map<number, unknown>();
  for (const s of answer.steps) if (isObj(s) && Number.isInteger(s.step_id)) full.set(s.step_id as number, s);
  const loaded = new Set(held);
  const steps = doc.steps.map((s) => {
    const id = isObj(s) ? s.step_id : undefined;
    if (typeof id !== 'number' || !full.has(id)) return s;
    loaded.add(id);
    return full.get(id);
  });
  const next = { ...doc, steps, [OUTLINE_KEY]: { loaded: [...loaded] } };
  return isObj(answer.request_shared) ? withShared(next, answer.request_shared) : next;
}

/** The ranges (`first`, `last`, at most `STEPS_PER_READ` ids each) that cover `ids`, in order, one read per aligned block of 100 ids. */
export function blocksOf(ids: Iterable<number>): [number, number][] {
  const blocks = new Set<number>();
  for (const id of ids) if (Number.isInteger(id) && id >= 1) blocks.add(Math.floor((id - 1) / STEPS_PER_READ));
  return [...blocks].sort((a, b) => a - b).map((b) => [b * STEPS_PER_READ + 1, (b + 1) * STEPS_PER_READ]);
}

/** A light document with steps still to read: figures that need their content (a lens's tests, files, phases) wait for it. */
export const isIncomplete = (model: { partial?: { loaded: ReadonlySet<number> }; steps: readonly unknown[] }): boolean => !!model.partial && model.partial.loaded.size < model.steps.length;
