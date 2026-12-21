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
 * An ADK session's OpenTelemetry spans (`/debug/trace/session/{id}`) as one native ATIF 2.0
 * trajectory: what the Playground's Trace tab can export when the session has no events for the
 * picked run (rather than stamping `ATIF-v1.0` on a span list that is not ATIF).
 *
 * Model calls (`call_llm`, `generate_content`) become agent steps with their reply, thinking, tool
 * actions and token metrics; tool spans (`execute_tool`) fill the matching action's output (or add
 * an action on the agent's latest model step / a step of their own when no model span asked). Each
 * trace's first model request's last user turn becomes the user step. Each step keeps its span ids
 * under `extensions["com.google.adk"].span`, and no step names an archetype, so lens gating stays
 * the registry's.
 */
import type { AdkEvent, AdkSpan } from '../core/adkTypes.ts';
import { eventsToAtif } from './coreSources.ts';
import type { AtifRaw } from './atifModel.ts';

const SCHEMA_VERSION = 'ATIF-v2.0';
const ADK_EXT = 'com.google.adk';

type Obj = Record<string, unknown>;

interface Atif2Part extends Obj {
  type: 'text' | 'reasoning';
  text?: string;
  reasoning?: { text: string };
}

interface Atif2Action extends Obj {
  action_id: string;
  type: 'tool';
  name: string;
  arguments: Obj;
  output?: Atif2Part[];
  errored?: boolean;
  start_time?: string;
  end_time?: string;
  extensions?: Record<string, Obj>;
}

interface Atif2Metrics extends Obj {
  input_tokens: number;
  output_tokens: number;
  cache_read_tokens?: number;
  reasoning_tokens?: number;
}

interface Step extends Obj {
  step_id: number;
  source: 'user' | 'agent';
  start_time?: string;
  end_time?: string;
  model?: { name: string };
  content: Atif2Part[];
  actions?: Atif2Action[];
  stop_reason?: string;
  error?: { code?: string; message: string };
  metrics?: Atif2Metrics;
  extensions: Record<string, Obj>;
}

const isObj = (v: unknown): v is Obj => v !== null && typeof v === 'object' && !Array.isArray(v);
const objectArgs = (v: unknown): Obj => (isObj(v) ? v : v == null ? {} : { raw: v });
const str = (v: unknown) => (typeof v === 'string' ? v : '');
/** A token count; span attributes may carry numbers as strings. */
const count = (v: unknown) => {
  const n = typeof v === 'string' ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) && n >= 0 ? Math.round(n) : 0;
};

/** Allocate a trajectory-wide unique `action_id` (RFC 0004). */
function allocActionId(used: Set<string>, preferred: string, fallback: string): string {
  const base = preferred || fallback;
  if (!used.has(base)) {
    used.add(base);
    return base;
  }
  let n = 2;
  while (used.has(`${base}-${n}`)) n++;
  const unique = `${base}-${n}`;
  used.add(unique);
  return unique;
}

const adkRead = (container: { extensions?: Record<string, Obj> } | undefined): Obj => {
  const ext = container?.extensions?.[ADK_EXT];
  return isObj(ext) ? ext : {};
};

const adkEnsure = (container: { extensions?: Record<string, Obj> }): Obj => {
  const exts = (container.extensions ??= {});
  return (exts[ADK_EXT] ??= {});
};

/** A span attribute that ADK writes as a JSON string (or already parsed). */
function jsonAttr(attrs: Obj, key: string): unknown {
  const v = attrs[key];
  if (typeof v !== 'string') return v;
  try {
    return JSON.parse(v);
  } catch {
    return v;
  }
}

const kindOf = (name: string): 'llm' | 'tool' | 'agent' | 'other' =>
  name.startsWith('call_llm') || name.startsWith('generate_content')
    ? 'llm'
    : name.startsWith('execute_tool')
      ? 'tool'
      : name.startsWith('invoke_agent') || name.startsWith('agent_run')
        ? 'agent'
        : 'other';

const iso = (ns: number) => new Date(Math.round(ns / 1e6)).toISOString();

/** `started_at`, `ended_at` and `duration_ms` of a span. */
const timing = (span: AdkSpan) => ({
  started_at: iso(span.start_time),
  ended_at: iso(span.end_time),
  duration_ms: Math.max(0, Math.round((span.end_time - span.start_time) / 1e6)),
});

/** The system text and tool names a model request carried, by reference in `extensions["com.google.adk"].request_shared`. */
function requestRefs(request: unknown, shared: { system: Obj; tools: Obj }): Obj | null {
  const config = isObj(request) && isObj(request.config) ? request.config : {};
  const sysRaw = config.system_instruction ?? config.systemInstruction;
  const system = typeof sysRaw === 'string' ? sysRaw : partsOf(sysRaw).map((p) => str(p.text)).join('\n');
  const tools = (Array.isArray(config.tools) ? config.tools : []).flatMap((t) => {
    const decls = isObj(t) && (Array.isArray(t.function_declarations) ? t.function_declarations : Array.isArray(t.functionDeclarations) ? t.functionDeclarations : []);
    return (decls || []).filter(isObj).map((d) => {
      const params = d.parameters ?? d.parameters_json_schema ?? d.parametersJsonSchema;
      // The schema rides along when it is small enough to be worth the bytes.
      const schema = params !== undefined && JSON.stringify(params).length <= 4096 ? params : undefined;
      return { name: str(d.name), ...(str(d.description) ? { description: str(d.description).slice(0, 200) } : {}), ...(schema !== undefined ? { parameters: schema } : {}) };
    });
  });
  const hash = (text: string) => [...text].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 7).toString(16);
  const out: Obj = {};
  if (system) {
    const ref = `s${hash(system)}`;
    shared.system[ref] = system.slice(0, 32 * 1024);
    out.system_ref = ref;
  }
  if (tools.length) {
    const ref = `t${hash(JSON.stringify(tools))}`;
    shared.tools[ref] = tools.slice(0, 64);
    out.tools_ref = ref;
  }
  // Generation settings (temperature, max output tokens ...), without the system text and the tools.
  const { system_instruction: _s, systemInstruction: _s2, tools: _t, ...settings } = config;
  if (Object.keys(settings).length && JSON.stringify(settings).length <= 2048) out.config = settings;
  return Object.keys(out).length ? out : null;
}

const partsOf = (content: unknown): Obj[] => (isObj(content) && Array.isArray(content.parts) ? content.parts.filter(isObj) : []);

const textOf = (parts: readonly Obj[], thought: boolean) =>
  parts
    .filter((p) => Boolean(p.thought) === thought && typeof p.text === 'string')
    .map((p) => str(p.text))
    .join('');

/** The text of the last `user` turn in a model request. */
function lastUserText(request: unknown): string {
  const contents = isObj(request) && Array.isArray(request.contents) ? request.contents.filter(isObj) : [];
  for (let i = contents.length - 1; i >= 0; i--) {
    if (contents[i].role === 'user') {
      const text = textOf(partsOf(contents[i]), false);
      if (text) return text;
    }
  }
  return '';
}

/** ATIF 2.0 `stop_reason` codes for the finish reasons that end a reply early. */
const STOP_OF_FINISH: Record<string, string> = {
  MAX_TOKENS: 'max_tokens',
  SAFETY: 'refused',
  RECITATION: 'refused',
  BLOCKLIST: 'refused',
  PROHIBITED_CONTENT: 'refused',
  SPII: 'refused',
  IMAGE_SAFETY: 'refused',
};

const isErrorResponse = (r: unknown) => isObj(r) && ('error' in r || r.status === 'error');

/** The agent that ran a span: its nearest `invoke_agent` ancestor's name. */
function agentNames(spans: readonly AdkSpan[]): (span: AdkSpan) => string | undefined {
  const byId = new Map(spans.map((s) => [s.span_id, s]));
  return (span) => {
    for (let at: AdkSpan | undefined = span; at; at = at.parent_span_id ? byId.get(at.parent_span_id) : undefined) {
      const name = str(at.attributes['gen_ai.agent.name']) || (kindOf(at.name) === 'agent' ? at.name.split(' ').slice(1).join(' ') : '');
      if (name) return name;
    }
    return undefined;
  };
}

/** One ADK run's spans as an ATIF 2.0 trajectory (no steps when the spans hold no model or tool call). */
export function spansToAtif(spans: readonly AdkSpan[], opts: { app: string; sessionId: string; invocationId?: string | null }): AtifRaw {
  const ordered = [...spans].sort((a, b) => a.start_time - b.start_time);
  const agentOf = agentNames(ordered);
  // The invocation a span belongs to: ADK writes it on the span, else the caller knows it for the whole run.
  const byId = new Map(ordered.map((sp) => [sp.span_id, sp]));
  const invocationOf = (span: AdkSpan): string | undefined => {
    for (let at: AdkSpan | undefined = span; at; at = at.parent_span_id ? byId.get(at.parent_span_id) : undefined) {
      const id = str(at.attributes['gcp.vertex.agent.invocation_id']);
      if (id) return id;
    }
    return opts.invocationId || undefined;
  };
  const steps: Step[] = [];
  const add = (source: Step['source'], span: AdkSpan, message: string): Step => {
    const agent = agentOf(span);
    const inv = invocationOf(span);
    const step: Step = {
      step_id: steps.length + 1,
      source,
      start_time: iso(span.start_time),
      content: message ? [{ type: 'text', text: message }] : [],
      extensions: {
        [ADK_EXT]: {
          span: { spanId: span.span_id, ...(span.parent_span_id ? { parentSpanId: span.parent_span_id } : {}), ...(agent ? { agent } : {}) },
          ...(inv ? { invocation_id: inv } : {}),
        },
      },
    };
    steps.push(step);
    return step;
  };
  const usedActionIds = new Set<string>();
  const pending = new Map<string, { step: Step; action: Atif2Action }>();
  const asked = new Set<string>();
  const shared = { system: {} as Obj, tools: {} as Obj };
  let model = '';

  for (const span of ordered) {
    const attrs = span.attributes;
    const kind = kindOf(span.name);
    if (kind === 'llm') {
      // ADK writes a `call_llm` span with a `generate_content <model>` child for one model call: the child is folded
      // into its parent's step. Its time is the model's own (the parent stays open while the tools run).
      if (span.name.startsWith('generate_content') && byId.get(span.parent_span_id ?? '')?.name.startsWith('call_llm')) continue;
      const gen = span.name.startsWith('call_llm') ? ordered.find((c) => c.parent_span_id === span.span_id && c.name.startsWith('generate_content')) : undefined;
      const request = jsonAttr(attrs, 'gcp.vertex.agent.llm_request');
      const response = jsonAttr(attrs, 'gcp.vertex.agent.llm_response');
      // Each trace (one run of the agent) opens with the ask its first model call saw.
      if (!asked.has(span.trace_id)) {
        asked.add(span.trace_id);
        const ask = lastUserText(request);
        if (ask) add('user', span, ask);
      }
      const content = isObj(response) ? response.content : undefined;
      const parts = partsOf(content);
      const replyText = textOf(parts, false);
      const thinking = textOf(parts, true);
      const step = add('agent', span, '');
      const stepContent: Atif2Part[] = [];
      if (thinking) stepContent.push({ type: 'reasoning', reasoning: { text: thinking } });
      if (replyText) stepContent.push({ type: 'text', text: replyText });
      step.content = stepContent;
      const adk = adkEnsure(step);
      // A model call inside a tool span is an AgentTool's child agent: it has its own context, not the parent's.
      for (let at = byId.get(span.parent_span_id ?? ''); at; at = byId.get(at.parent_span_id ?? '')) {
        if (kindOf(at.name) === 'tool') {
          adk.agent_tool = { parent_call_id: str(at.attributes['gen_ai.tool.call.id']) || at.span_id };
          break;
        }
      }
      const t = timing(gen ?? span);
      step.start_time = t.started_at;
      step.end_time = t.ended_at;
      adk.duration_ms = t.duration_ms;
      const refs = requestRefs(request, shared);
      if (refs) adk.request = refs;
      const spanModel = str(gen?.attributes['gen_ai.request.model']) || str(attrs['gen_ai.request.model']) || (isObj(request) ? str(request.model) : '');
      if (spanModel) {
        step.model = { name: spanModel };
        model ||= spanModel;
      }
      const usage = isObj(response) && isObj(response.usage_metadata) ? response.usage_metadata : {};
      // One span's counts, never both spans': the parent's, else its child's.
      const rawPrompt =
        attrs['gen_ai.usage.input_tokens'] ??
        gen?.attributes['gen_ai.usage.input_tokens'] ??
        usage.prompt_token_count ??
        usage.promptTokenCount;
      const otelOutput = attrs['gen_ai.usage.output_tokens'] ?? gen?.attributes['gen_ai.usage.output_tokens'];
      const rawCompletion = otelOutput ?? usage.candidates_token_count ?? usage.candidatesTokenCount;
      const cached = count(
        attrs['gen_ai.usage.cache_read_input_tokens'] ??
          gen?.attributes['gen_ai.usage.cache_read_input_tokens'] ??
          usage.cached_content_token_count ??
          usage.cachedContentTokenCount,
      );
      const thoughts = count(
        attrs['gen_ai.usage.reasoning.output_tokens'] ??
          gen?.attributes['gen_ai.usage.reasoning.output_tokens'] ??
          attrs['gcp.vertex.agent.thoughts_token_count'] ??
          gen?.attributes['gcp.vertex.agent.thoughts_token_count'] ??
          usage.thoughts_token_count ??
          usage.thoughtsTokenCount,
      );
      // Gemini `usage_metadata.candidates_token_count` excludes `thoughts_token_count`; RFC 0004 §7.2 requires
      // inclusive `output_tokens >= reasoning_tokens` and `input_tokens >= cache_read_tokens`.
      const baseCompletion = count(rawCompletion);
      const completion = otelOutput !== undefined ? Math.max(baseCompletion, thoughts) : baseCompletion + thoughts;
      const prompt = Math.max(count(rawPrompt), cached);
      if (prompt || completion || thoughts || cached) {
        step.metrics = {
          input_tokens: prompt,
          output_tokens: completion,
          ...(cached ? { cache_read_tokens: cached } : {}),
          ...(thoughts ? { reasoning_tokens: thoughts } : {}),
        };
      }
      // Ingest OTEL prompt-cache break events (`adk.experimental.prompt_cache.break`) emitted on the LLM span.
      const cacheBreakEvent = [...(span.events ?? []), ...(gen?.events ?? [])].find(
        (ev) => ev?.name === 'adk.experimental.prompt_cache.break',
      );
      if (cacheBreakEvent) {
        const bAttrs = isObj(cacheBreakEvent.attributes) ? cacheBreakEvent.attributes : {};
        const changedBy = str(bAttrs['adk.experimental.prompt_cache.changed_by']);
        const change = str(bAttrs['adk.experimental.prompt_cache.change']);
        const keptRaw = bAttrs['adk.experimental.prompt_cache.kept_messages'];
        const keptMessages = typeof keptRaw === 'number' && Number.isFinite(keptRaw) ? keptRaw : undefined;
        adk.cache_break = {
          reason: changedBy || change || 'prefix changed',
          ...(change ? { change } : {}),
          ...(keptMessages !== undefined ? { kept_messages: keptMessages } : {}),
        };
      }
      // A reply that was cut or blocked, and a call that failed: ADK writes both on the response (and `error.type` on the span).
      const finish = isObj(response) ? str(response.finish_reason ?? response.finishReason).toUpperCase().replace(/^FINISHREASON\./, '') : '';
      if (finish) {
        adk.finish_reason = finish;
        const stop = STOP_OF_FINISH[finish];
        if (stop) step.stop_reason = stop;
      }
      const errorCode = isObj(response) ? str(response.error_code ?? response.errorCode) : '';
      const errorMessage = isObj(response) ? str(response.error_message ?? response.errorMessage) : '';
      const errorType = str(attrs['error.type']) || str(gen?.attributes['error.type']);
      const code = errorCode || errorType;
      if (code || errorMessage) {
        step.error = {
          ...(code ? { code } : {}),
          message: errorMessage || code,
        };
      }
      const calls: Atif2Action[] = parts.flatMap((p, k) => {
        const call = isObj(p.function_call) ? p.function_call : null;
        if (!call) return [];
        const rawId = str(call.id);
        const actionId = allocActionId(usedActionIds, rawId, `${span.span_id}-${k}`);
        const action: Atif2Action = {
          action_id: actionId,
          type: 'tool',
          name: str(call.name) || 'tool',
          arguments: objectArgs(call.args),
        };
        const key = rawId && !pending.has(rawId) ? rawId : actionId;
        pending.set(key, { step, action });
        return [action];
      });
      if (calls.length) {
        step.actions = calls;
      }
    } else if (kind === 'tool') {
      const name = str(attrs['gen_ai.tool.name']) || span.name.split(' ').slice(1).join(' ') || 'tool';
      const id = str(attrs['gen_ai.tool.call.id']);
      const args = objectArgs(jsonAttr(attrs, 'gcp.vertex.agent.tool_call_args'));
      const response = jsonAttr(attrs, 'gcp.vertex.agent.tool_response');
      // The call this tool span answers: by id, else the newest unanswered call of the same name.
      let matched = id ? pending.get(id) : undefined;
      let pendingKey = matched ? id : '';
      if (!matched) {
        for (const [cid, entry] of [...pending].reverse()) {
          if (entry.action.name === name) {
            matched = entry;
            pendingKey = cid;
            break;
          }
        }
      }
      let ownerStep = matched?.step;
      let action = matched?.action;
      if (!action) {
        // With message capture off a model span names no call: the tool belongs to the same agent's latest model step.
        const agent = agentOf(span);
        const owner = [...steps].reverse().find((st) => st.source === 'agent' && adkRead(st).duration_ms !== undefined && (adkRead(st).span as { agent?: unknown } | undefined)?.agent === agent);
        const actionId = allocActionId(usedActionIds, id, span.span_id);
        action = { action_id: actionId, type: 'tool', name, arguments: args };
        if (owner) {
          owner.actions = [...(owner.actions ?? []), action];
          ownerStep = owner;
        } else {
          const fallback = add('agent', span, '');
          fallback.actions = [action];
          ownerStep = fallback;
        }
      }
      if (pendingKey) pending.delete(pendingKey);
      const t = timing(span);
      action.start_time = t.started_at;
      action.end_time = t.ended_at;
      action.output = [{ type: 'text', text: typeof response === 'string' ? response : JSON.stringify(response ?? null) }];
      if (isErrorResponse(response) || str(attrs['error.type'])) action.errored = true;
      adkEnsure(action).duration_ms = t.duration_ms;
      // RFC 0004 R2: a step ends when its last action does (adk.duration_ms keeps the model call's own time).
      if (ownerStep && (!ownerStep.end_time || t.ended_at > ownerStep.end_time)) {
        ownerStep.end_time = t.ended_at;
      }
    }
  }

  const root = ordered.find((s) => kindOf(s.name) === 'agent');
  const agentName = (root && agentOf(root)) || opts.app || 'agent';
  const sid = opts.sessionId || opts.invocationId || 'session';
  const docAdk: Obj = {
    ...(opts.invocationId ? { invocation_id: opts.invocationId } : {}),
    ...(Object.keys(shared.system).length || Object.keys(shared.tools).length ? { request_shared: shared } : {}),
  };
  return {
    schema_version: SCHEMA_VERSION,
    schema_kind: 'trajectory',
    trajectory_id: sid,
    session_id: sid,
    agent: { name: agentName, ...(model ? { model: { name: model } } : {}) },
    steps,
    ...(Object.keys(docAdk).length ? { extensions: { [ADK_EXT]: docAdk } } : {}),
  };
}

type RawStep = {
  source?: unknown;
  start_time?: unknown;
  end_time?: unknown;
  agent_name?: unknown;
  content?: unknown;
  actions?: Atif2Action[];
  extensions?: Record<string, Obj>;
};

/**
 * One run of a Playground session as ATIF 2.0: the session's events, which carry the conversation,
 * with the model calls' times from the run's spans (events only know when a reply landed). With no
 * events for the run, the spans alone. The times are copied only when both sides count the same
 * model calls, else the events stand as they are.
 */
export function runToAtif(
  events: readonly AdkEvent[],
  spans: readonly AdkSpan[],
  opts: { app: string; sessionId: string; invocationId?: string | null; invocationIds?: readonly string[] | null },
): AtifRaw {
  const fromEvents = eventsToAtif(events, opts);
  if (!spans.length) return fromEvents;
  const fromSpans = spansToAtif(spans, opts);
  if (!fromEvents.steps.length) return fromSpans;
  const models = (raw: AtifRaw, timed: boolean) =>
    (raw.steps as RawStep[]).filter((s) => s.source === 'agent' && (!timed || typeof adkRead(s).duration_ms === 'number'));
  const mine = models(fromEvents, false);
  const theirs = models(fromSpans, true);
  if (mine.length !== theirs.length) return fromEvents;
  const agentAt = (st: RawStep) => (adkRead(st).span as { agent?: unknown } | undefined)?.agent;
  // Parallel sub-agents append events in completion order and spans sort by start: only the same agent at each index pairs.
  if (mine.some((st, i) => agentAt(st) !== agentAt(theirs[i]))) return fromEvents;
  mine.forEach((s, i) => {
    const src = theirs[i];
    if (typeof src.start_time === 'string') s.start_time = src.start_time;
    if (typeof src.end_time === 'string') {
      const maxActEnd = (s.actions ?? [])
        .map((a) => a.end_time)
        .filter((x): x is string => typeof x === 'string')
        .sort()
        .at(-1);
      s.end_time = maxActEnd && maxActEnd > src.end_time ? maxActEnd : src.end_time;
    }
    const dur = adkRead(src).duration_ms;
    if (typeof dur === 'number') adkEnsure(s).duration_ms = dur;
  });
  return fromEvents;
}

/** What only session events know (state writes, transfers, escalation, confirmations, long-running calls, what a tool changed), under `extensions["com.google.adk"]`. */
const EVENT_FACTS = ['state_delta', 'transfer', 'escalate', 'confirmation', 'long_running'] as const;

function withEventFacts(spanDoc: AtifRaw, events: readonly AdkEvent[], opts: { app: string; sessionId: string }): AtifRaw {
  if (!events.some((e) => e.actions || e.longRunningToolIds?.length)) return spanDoc;
  const fromEvents = eventsToAtif(events, opts);
  const mine = spanDoc.steps as Step[];
  for (const ev of fromEvents.steps as RawStep[]) {
    if (ev.source !== 'agent') continue;
    const evAdk = adkRead(ev);
    const facts = EVENT_FACTS.filter((k) => k in evAdk);
    const effectActions = (ev.actions ?? []).filter((a) => 'effects' in adkRead(a));
    if (!facts.length && !effectActions.length) continue;
    const agent = (evAdk.span as { agent?: string } | undefined)?.agent;
    const inv = evAdk.invocation_id;
    // Prefer `start_time` (the model event's own timestamp) over `end_time`, which RFC 0004 R2 may advance to a later tool response.
    const evTs = typeof ev.start_time === 'string' ? ev.start_time : typeof ev.end_time === 'string' ? ev.end_time : '';
    const at = evTs ? Date.parse(evTs) : Infinity;
    // The model step of the same agent and run that began last before the event.
    const same = mine.filter(
      (st) => st.source === 'agent' && (adkRead(st).span as { agent?: string } | undefined)?.agent === agent && (!inv || adkRead(st).invocation_id === inv),
    );
    const target = [...same].reverse().find((st) => !Number.isFinite(at) || !st.start_time || Date.parse(st.start_time) <= at) ?? same[0];
    if (!target) continue;
    const targetAdk = adkEnsure(target);
    for (const k of facts) targetAdk[k] = evAdk[k];
    for (const srcAct of effectActions) {
      const mineAct = target.actions?.find((x) => x.action_id === srcAct.action_id);
      if (mineAct) adkEnsure(mineAct).effects = adkRead(srcAct).effects;
    }
  }
  return spanDoc;
}

const hasTextContent = (st: RawStep): boolean =>
  Array.isArray(st.content) && st.content.some((p) => isObj(p) && p.type === 'text' && typeof p.text === 'string' && p.text.length > 0);

/**
 * A session's run for Traces (core paths): the spans when they carry the messages (model names, requests, every ask of a
 * multi-run session), else the events with the spans' times, as the Playground reads a run. Spans written with message
 * capture off have no text to show, and the events do.
 */
export function sessionToAtif(events: readonly AdkEvent[], spans: readonly AdkSpan[], opts: { app: string; sessionId: string; invocationId?: string | null }): AtifRaw {
  if (spans.length) {
    const fromSpans = spansToAtif(spans, opts);
    if ((fromSpans.steps as RawStep[]).some(hasTextContent)) return withEventFacts(fromSpans, events, opts);
  }
  return runToAtif(events, spans, opts);
}
