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

// Normalizes ATIF 2.0 (RFC 0004) into the shape the analyzer reads: one trajectory of a
// Trajectory or TrajectoryBundle becomes a 1.8-shaped document, so the viewer has one model for every version.
//
//   content[] text / reasoning / media   -> message / reasoning_content
//   actions[] + output                   -> tool_calls[] + observation.results[] (one action is call and result)
//   metrics input/output/cache_read      -> prompt/completion/cached tokens, reasoning in metrics.extra
//   start_time, end_time, stop_reason    -> extra.started_at, ended_at, stop_reason (1.x name), finish_reason (as written)
//   step.agent_name                      -> extra.author (when not already set by extension)
//   extensions["com.google.agent-eval"]  -> extra (eval metadata: turn_index, invocation_id, author, eval, losses, agents ...)
//   extensions["com.google.adk"]         -> extra, flat (takes precedence over agent-eval on overlap): node, route, request, span ...
//
// A nested action (`Action.parent_action_id`, code mode) is read as a flat call: its nesting is not drawn.
// Pure, safe on untrusted input: a field of the wrong type reads as absent.
import type { AtifBundle, AtifBundleEntry, AtifChildRef, AtifRaw } from '../../../platform/traces/atifModel.ts';
import { TRACES_ATIF_V2_NOT_TRAJECTORY, tracesAtifV2NoTrajectory } from '../../../copy.ts';

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const list = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);

export const ADK_EXTENSION = 'com.google.adk';
/** Shared eval scorer namespace (`google-agent-eval`): eval metadata (`eval`, `turn_index`, `invocation_id`, `author`, `losses`, `agents`). */
const EVAL_EXTENSION = 'com.google.agent-eval';
/** The hub's own namespace: where a 1.x document it upgraded came from (`source`, `source_version`), and its reader notes. */
const HUB_EXTENSION = 'com.google.agents-cli';
const V1_EXTENSION = 'com.harborframework.v1';
export const isAtif2Version = (v: unknown): boolean => /^ATIF-v2\./.test(str(v));

const adk = (container: unknown): Obj => {
  const ext = isObj(container) && isObj(container.extensions) ? container.extensions[ADK_EXTENSION] : null;
  return isObj(ext) ? ext : {};
};

const evalExt = (container: unknown): Obj => {
  const ext = isObj(container) && isObj(container.extensions) ? container.extensions[EVAL_EXTENSION] : null;
  return isObj(ext) ? ext : {};
};

const v1Ext = (container: unknown): Obj => {
  const ext = isObj(container) && isObj(container.extensions) ? container.extensions[V1_EXTENSION] : null;
  return isObj(ext) ? ext : {};
};

/** Extension metadata projected onto 1.x `extra`: `com.google.agent-eval` first, `com.google.adk` overrides on overlap. */
const metaExt = (container: unknown): Obj => ({ ...evalExt(container), ...adk(container) });

const hubExt = (container: unknown): Obj => {
  const ext = isObj(container) && isObj(container.extensions) ? container.extensions[HUB_EXTENSION] : null;
  return isObj(ext) ? ext : {};
};

/** The 2.0 stop reason in the 1.x codes the viewer and atif-scan know. */
const STOP_V1: Readonly<Record<string, string>> = { completed: 'end_turn', tools: 'tool_use', max_tokens: 'max_tokens', refused: 'safety', errored: 'error' };

/** Content parts as a 1.x message: a string when all are text, else the parts the analyzer already reads. */
function parts(content: unknown, only?: 'text'): string | Obj[] {
  const out: Obj[] = [];
  for (const p of list(content)) {
    const type = str(p.type) || (typeof p.text === 'string' ? 'text' : 'data' in p ? 'data' : isObj(p.source) ? 'media' : '');
    if (type === 'text' && typeof p.text === 'string') out.push({ type: 'text', text: p.text });
    else if (type === 'data' && 'data' in p) out.push({ type: 'text', text: typeof p.data === 'string' ? p.data : JSON.stringify(p.data, null, 2) });
    else if (!only && isObj(p.source)) {
      const src = p.source;
      out.push({ type: type === 'media' ? 'unknown' : type, source: { media_type: str(src.media_type), path: str(src.uri) || str(src.filename), ...(typeof src.duration_sec === 'number' ? { duration_sec: src.duration_sec } : {}) } });
    }
  }
  return out.every((p) => p.type === 'text') ? out.map((p) => str(p.text)).join('\n\n') : out;
}

const reasoningText = (content: unknown): string =>
  list(content)
    .map((p) => (isObj(p.reasoning) ? str(p.reasoning.text) : ''))
    .filter(Boolean)
    .join('\n\n');

const firstAsk = (t: Obj): string => {
  for (const s of list(t.steps)) {
    const who = str(s.source) || str(s.role);
    if (who !== 'user') continue;
    const p = parts(s.content, 'text');
    const raw = typeof p === 'string' ? p : p.map((x) => str(x.text)).join('\n');
    const line = raw.split(/\r?\n/).map((l) => l.trim()).find(Boolean) ?? '';
    if (line) return line;
  }
  return '';
};

const metricsOf = (m: unknown): Obj | undefined => {
  if (!isObj(m)) return undefined;
  const out: Obj = {};
  for (const [to, from] of [['prompt_tokens', 'input_tokens'], ['completion_tokens', 'output_tokens'], ['cached_tokens', 'cache_read_tokens'], ['cost_usd', 'cost_usd']] as const) if (typeof m[from] === 'number') out[to] = m[from];
  const extra: Obj = { ...metaExt(m) };
  for (const k of ['reasoning_tokens', 'cost_source', 'cache_write_tokens', 'time_to_first_token_ms']) if (m[k] !== undefined) extra[k] = m[k];
  if (Object.keys(extra).length) out.extra = extra;
  return out;
};

const errorText = (v: unknown): string => {
  if (typeof v === 'string') return v;
  if (!isObj(v)) return '';
  const code = str(v.code);
  const message = str(v.message);
  if (code && message && code !== message) return `${code}: ${message}`;
  return message || code;
};

function stepOf(s: Obj): Obj {
  const actions = list(s.actions);
  // A result with no call (RFC 0004-C row 17) or a synthetic eval/v1 observation is not a tool call.
  const isCall = (a: Obj) =>
    !(a.type === 'internal' && a.name === 'observation') &&
    evalExt(a).synthetic_observation !== true &&
    v1Ext(a).synthetic_observation !== true;
  const calls: Obj[] = [];
  const results: Obj[] = [];
  for (const a of actions) {
    const id = str(a.action_id);
    const out = a.output === undefined ? undefined : parts(a.output);
    const actErr = errorText(a.error);
    const hasErrObj = isObj(a.error);
    const isErr = a.errored === true || Boolean(actErr) || hasErrObj;
    if (isCall(a)) calls.push({ tool_call_id: id, function_name: str(a.name) || 'tool', arguments: isObj(a.arguments) ? a.arguments : (a.arguments ?? {}) });
    if (out !== undefined || isErr) {
      const extra: Obj = { ...metaExt(a) };
      if (!isCall(a)) extra.synthetic_observation = true;
      if (isErr) extra.is_error = true;
      if (actErr) extra.error = actErr;
      if (str(a.start_time)) extra.started_at = a.start_time;
      if (str(a.end_time)) extra.ended_at = a.end_time;
      const hasOut = out !== undefined && (typeof out === 'string' ? out !== '' : out.length > 0);
      results.push({ ...(isCall(a) ? { source_call_id: id } : {}), content: hasOut ? out : (actErr || out || ''), extra });
    }
  }
  const stop = str(s.stop_reason);
  const extra: Obj = { ...metaExt(s) };
  if (str(s.agent_name) && !str(extra.author)) extra.author = str(s.agent_name);
  if (str(s.start_time)) extra.started_at = s.start_time;
  if (str(s.end_time)) extra.ended_at = s.end_time;
  if (stop) {
    extra.stop_reason = STOP_V1[stop] ?? stop;
    if (!str(extra.finish_reason)) extra.finish_reason = stop;
  }
  const stepErr = errorText(s.error);
  if (stepErr) extra.error = stepErr;
  const reasoning = reasoningText(s.content);
  const metrics = metricsOf(s.metrics);
  return {
    step_id: s.step_id,
    // 1.x stamps a step when it finished; a 2.0 step ends with its last action (RFC R2).
    timestamp: s.end_time ?? s.start_time,
    source: s.source,
    message: parts(s.content),
    ...(reasoning ? { reasoning_content: reasoning } : {}),
    ...(isObj(s.model) && str(s.model.name) ? { model_name: s.model.name } : {}),
    ...(calls.length ? { tool_calls: calls } : {}),
    ...(results.length ? { observation: { results } } : {}),
    ...(metrics ? { metrics } : {}),
    extra,
  };
}

function finalMetrics(fm: unknown): Obj | undefined {
  if (!isObj(fm)) return undefined;
  const out: Obj = {};
  for (const [to, from] of [['total_prompt_tokens', 'total_input_tokens'], ['total_completion_tokens', 'total_output_tokens'], ['total_cached_tokens', 'total_cache_read_tokens'], ['total_cost_usd', 'total_cost_usd'], ['total_steps', 'total_steps']] as const) if (typeof fm[from] === 'number') out[to] = fm[from];
  const extra: Obj = { ...metaExt(fm) };
  for (const k of ['total_reasoning_tokens', 'cost_source']) if (fm[k] !== undefined) extra[k] = fm[k];
  if (Object.keys(extra).length) out.extra = extra;
  return out;
}

/**
 * `extra` of the open trajectory plus what the hub says about the read: the version an upgraded 1.x document came from
 * (`source_schema_version`, with `source`) and its notes, so the version marker and the note read the same keys for every version.
 */
function provenance(doc: Obj, open: Obj, extra: Obj): Obj {
  const hub = { ...hubExt(doc), ...hubExt(open) };
  const out = { ...extra };
  if (str(hub.source_version)) out.source_schema_version = str(hub.source_version).slice(0, 40);
  if (str(hub.source) && typeof out.source !== 'string') out.source = str(hub.source);
  const notes = [...new Set([...(Array.isArray(out.reader_notes) ? out.reader_notes : []), ...(Array.isArray(hub.reader_notes) ? hub.reader_notes : [])].filter((n): n is string => typeof n === 'string' && n !== ''))];
  if (notes.length) out.reader_notes = notes;
  return out;
}

export type Atif2Result = { ok: true; raw: AtifRaw; bundle?: AtifBundle; native: { document: Obj; steps: unknown[] } } | { ok: false; error: string };

/**
 * One trajectory of a 2.0 document as an AtifRaw. A bundle opens `trajectoryId`, else its root (the first);
 * a lone Trajectory has no bundle. The parent action's `canonical.subagent` and the child's `parent_action_id` both
 * link a child to the call that spawned it.
 */
export function atif2ToRaw(doc: Obj, trajectoryId?: string): Atif2Result {
  const isBundle = doc.schema_kind === 'bundle' || (!Array.isArray(doc.steps) && Array.isArray(doc.trajectories));
  const all = isBundle ? list(doc.trajectories).filter((t) => Array.isArray(t.steps)) : Array.isArray(doc.steps) ? [doc] : [];
  if (!all.length) return { ok: false, error: TRACES_ATIF_V2_NOT_TRAJECTORY };
  const idOf = (t: Obj) => str(t.trajectory_id) || str(t.session_id);
  const open = trajectoryId === undefined ? all[0] : all.find((t) => idOf(t) === trajectoryId);
  if (!open) return { ok: false, error: tracesAtifV2NoTrajectory(trajectoryId ?? '') };
  const agent = isObj(open.agent) ? open.agent : {};
  const model = isObj(agent.model) ? str(agent.model.name) : '';
  const fm = finalMetrics(open.final_metrics);
  const agentExtra = metaExt(agent);
  const raw: AtifRaw = {
    schema_version: str(open.schema_version) || str(doc.schema_version),
    session_id: str(open.session_id) || str(doc.session_id),
    agent: { name: str(agent.name), ...(str(agent.version) ? { version: agent.version } : {}), ...(model ? { model_name: model } : {}), ...(Object.keys(agentExtra).length ? { extra: agentExtra } : {}) },
    steps: list(open.steps).map(stepOf),
    ...(fm ? { final_metrics: fm } : {}),
    extra: provenance(doc, open, { ...(doc !== open ? metaExt(doc) : {}), ...metaExt(open), trajectory_id: idOf(open) }),
  };
  const native = { document: doc, steps: list(open.steps) };
  if (!isBundle) return { ok: true, raw, native };

  const me = idOf(open);
  const named = new Map(all.map((t) => [idOf(t), t]));
  const agentName = (t: Obj | undefined) => (t && isObj(t.agent) ? str(t.agent.name) : '');
  const children = new Map<string, AtifChildRef>();
  for (const a of list(open.steps).flatMap((s) => list(s.actions))) {
    const canon = isObj(a.canonical) && isObj(a.canonical.subagent) ? a.canonical.subagent : null;
    const target = canon ? str(canon.trajectory_id) : '';
    if (target && named.has(target)) children.set(str(a.action_id), { trajectoryId: target, agentName: agentName(named.get(target)) || str(canon?.agent_name) });
  }
  for (const t of all) {
    const at = str(t.parent_action_id);
    if (str(t.parent_trajectory_id) === me && at && !children.has(at)) children.set(at, { trajectoryId: idOf(t), agentName: agentName(t) });
  }
  const totals = { tokens: 0, cost: 0 };
  for (const t of all)
    for (const s of list(t.steps)) {
      if (s.original_trajectory_id) continue;
      const m = isObj(s.metrics) ? s.metrics : {};
      totals.tokens += (typeof m.input_tokens === 'number' ? m.input_tokens : 0) + (typeof m.output_tokens === 'number' ? m.output_tokens : 0);
      totals.cost += typeof m.cost_usd === 'number' ? m.cost_usd : 0;
    }
  const parentId = str(open.parent_trajectory_id);
  const parentEntry = parentId ? named.get(parentId) : undefined;
  const parentAsk = parentEntry ? firstAsk(parentEntry) : '';
  const trajectories: AtifBundleEntry[] = all.map((t) => {
    const ask = firstAsk(t);
    return {
      id: idOf(t),
      agentName: agentName(t),
      ...(ask ? { ask } : {}),
      parent: str(t.parent_trajectory_id) || null,
      reason: str(t.parent_reason),
      steps: list(t.steps).length,
    };
  });
  return {
    ok: true,
    raw,
    native,
    bundle: {
      current: me,
      trajectories,
      children,
      totals,
      parent: parentId && parentEntry && str(open.parent_action_id)
        ? { trajectoryId: parentId, actionId: str(open.parent_action_id), agentName: agentName(parentEntry), ...(parentAsk ? { ask: parentAsk } : {}) }
        : null,
    },
  };
}
