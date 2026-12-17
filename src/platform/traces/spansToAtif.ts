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
 * An ADK session's OpenTelemetry spans (`/debug/trace/session/{id}`) as one real ATIF
 * run: what the Playground's Trace tab can export when the session has no events for the picked
 * run (rather than stamping `ATIF-v1.0` on a span list that is not ATIF).
 *
 * Model calls (`call_llm`, `generate_content`) become agent steps with their reply, thinking, tool
 * calls and token metrics; tool spans (`execute_tool`) become the observation results of the call
 * that asked for them (or an agent step of their own when no model span asked). Each trace's first model
 * request's last user turn becomes the user step. Each step keeps its span ids at `extra.span`, and
 * no step names an archetype, so lens gating stays the registry's.
 */
import type { AdkEvent, AdkSpan } from '../core/adkTypes.ts';
import { eventsToAtif } from './coreSources.ts';
import type { AtifRaw } from './atifModel.ts';

const SCHEMA_VERSION = 'ATIF-v1.8';

type Obj = Record<string, unknown>;

interface ToolCall {
  tool_call_id: string;
  function_name: string;
  arguments: unknown;
}

interface Step extends Obj {
  step_id: number;
  source: 'user' | 'agent';
  message: string;
  timestamp: string;
  tool_calls?: ToolCall[];
  observation?: { results: Obj[] };
  metrics?: { prompt_tokens: number; completion_tokens: number; cached_tokens?: number; extra?: Obj };
  extra: Obj & { span: { spanId: string; parentSpanId?: string; agent?: string } };
}

const isObj = (v: unknown): v is Obj => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown) => (typeof v === 'string' ? v : '');
/** A token count; span attributes may carry numbers as strings. */
const count = (v: unknown) => {
  const n = typeof v === 'string' ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : 0;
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

/** `started_at`, `ended_at` and `duration_ms` of a span, as the converters write them (`extra`). */
const timing = (span: AdkSpan) => ({ started_at: iso(span.start_time), ended_at: iso(span.end_time), duration_ms: Math.max(0, Math.round((span.end_time - span.start_time) / 1e6)) });

/** The system text and tool names a model request carried, by reference in `extra.request_shared` (the Python converter's shape). */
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

/** ATIF `stop_reason` codes for the finish reasons that end a reply early. */
const STOP_OF_FINISH: Record<string, string> = { MAX_TOKENS: 'max_tokens', SAFETY: 'safety', RECITATION: 'safety', BLOCKLIST: 'safety', PROHIBITED_CONTENT: 'safety', SPII: 'safety', IMAGE_SAFETY: 'safety' };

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

/** One ADK run's spans as an ATIF document (no steps when the spans hold no model or tool call). */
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
    const step: Step = {
      step_id: steps.length + 1,
      source,
      message,
      timestamp: iso(span.start_time),
      extra: { span: { spanId: span.span_id, ...(span.parent_span_id ? { parentSpanId: span.parent_span_id } : {}), ...(agent ? { agent } : {}) }, ...(invocationOf(span) ? { invocation_id: invocationOf(span) } : {}) },
    };
    steps.push(step);
    return step;
  };
  const pending = new Map<string, Step>();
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
      const step = add('agent', span, textOf(parts, false));
      // A model call inside a tool span is an AgentTool's child agent: it has its own context, not the parent's.
      for (let at = byId.get(span.parent_span_id ?? ''); at; at = byId.get(at.parent_span_id ?? '')) {
        if (kindOf(at.name) === 'tool') {
          step.extra.agent_tool = { parent_call_id: str(at.attributes['gen_ai.tool.call.id']) || at.span_id };
          break;
        }
      }
      Object.assign(step.extra, timing(gen ?? span));
      const refs = requestRefs(request, shared);
      if (refs) step.extra.request = refs;
      const thinking = textOf(parts, true);
      if (thinking) step.reasoning_content = thinking;
      const spanModel = str(gen?.attributes['gen_ai.request.model']) || str(attrs['gen_ai.request.model']) || (isObj(request) ? str(request.model) : '');
      if (spanModel) {
        step.model_name = spanModel;
        model ||= spanModel;
      }
      const usage = isObj(response) && isObj(response.usage_metadata) ? response.usage_metadata : {};
      // One span's counts, never both spans': the parent's, else its child's.
      const prompt = count(attrs['gen_ai.usage.input_tokens'] ?? gen?.attributes['gen_ai.usage.input_tokens'] ?? usage.prompt_token_count);
      const completion = count(attrs['gen_ai.usage.output_tokens'] ?? gen?.attributes['gen_ai.usage.output_tokens'] ?? usage.candidates_token_count);
      const cached = count(
        attrs['gen_ai.usage.cache_read_input_tokens'] ??
          gen?.attributes['gen_ai.usage.cache_read_input_tokens'] ??
          usage.cached_content_token_count ??
          usage.cachedContentTokenCount,
      );
      if (prompt || completion) step.metrics = { prompt_tokens: prompt, completion_tokens: completion, ...(cached ? { cached_tokens: cached } : {}) } as Step['metrics'];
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
        step.extra.cache_break = {
          reason: changedBy || change || 'prefix changed',
          ...(change ? { change } : {}),
          ...(keptMessages !== undefined ? { kept_messages: keptMessages } : {}),
        };
      }
      // A reply that was cut or blocked, and a call that failed: ADK writes both on the response (and `error.type` on the span).
      const finish = isObj(response) ? str(response.finish_reason ?? response.finishReason).toUpperCase().replace(/^FINISHREASON\./, '') : '';
      if (finish) {
        step.extra.finish_reason = finish;
        const stop = STOP_OF_FINISH[finish];
        if (stop) step.extra.stop_reason = stop;
      }
      const errorCode = isObj(response) ? str(response.error_code ?? response.errorCode) : '';
      const errorMessage = isObj(response) ? str(response.error_message ?? response.errorMessage) : '';
      const errorType = str(attrs['error.type']) || str(gen?.attributes['error.type']);
      if (errorCode || errorMessage || errorType) step.extra.error = `${errorCode || errorType ? `${errorCode || errorType}: ` : ''}${errorMessage || errorCode || errorType}`;
      const thoughts = isObj(response) && isObj(response.usage_metadata) ? count(response.usage_metadata.thoughts_token_count) : 0;
      if (thoughts && step.metrics) step.metrics.extra = { reasoning_tokens: thoughts };
      const calls = parts.flatMap((p, k) => {
        const call = isObj(p.function_call) ? p.function_call : null;
        return call ? [{ tool_call_id: str(call.id) || `${span.span_id}-${k}`, function_name: str(call.name) || 'tool', arguments: call.args ?? {} }] : [];
      });
      if (calls.length) {
        step.tool_calls = calls;
        for (const c of calls) pending.set(c.tool_call_id, step);
      }
    } else if (kind === 'tool') {
      const name = str(attrs['gen_ai.tool.name']) || span.name.split(' ').slice(1).join(' ') || 'tool';
      const id = str(attrs['gen_ai.tool.call.id']);
      const args = jsonAttr(attrs, 'gcp.vertex.agent.tool_call_args') ?? {};
      const response = jsonAttr(attrs, 'gcp.vertex.agent.tool_response');
      // The call this tool span answers: by id, else the newest unanswered call of the same name.
      let owner = id ? pending.get(id) : undefined;
      let callId = id;
      if (!owner) {
        for (const [cid, s] of [...pending].reverse()) {
          if (s.tool_calls?.some((c) => c.tool_call_id === cid && c.function_name === name)) {
            owner = s;
            callId = cid;
            break;
          }
        }
      }
      if (!owner) {
        // With message capture off a model span names no call: the tool belongs to the same agent's latest model step.
        const agent = agentOf(span);
        owner = [...steps].reverse().find((st) => st.source === 'agent' && st.extra.started_at !== undefined && st.extra.span.agent === agent);
        if (owner) {
          callId = id || span.span_id;
          owner.tool_calls = [...(owner.tool_calls ?? []), { tool_call_id: callId, function_name: name, arguments: args }];
        }
      }
      if (!owner) {
        owner = add('agent', span, '');
        callId = id || span.span_id;
        owner.tool_calls = [{ tool_call_id: callId, function_name: name, arguments: args }];
      }
      pending.delete(callId);
      const result: Obj = { source_call_id: callId, content: typeof response === 'string' ? response : JSON.stringify(response ?? null), extra: timing(span) };
      if (isErrorResponse(response) || str(attrs['error.type'])) result.extra = { ...(result.extra as Obj), is_error: true };
      owner.observation = { results: [...(owner.observation?.results ?? []), result] };
    }
  }

  const root = ordered.find((s) => kindOf(s.name) === 'agent');
  const agentName = (root && agentOf(root)) || opts.app;
  return {
    schema_version: SCHEMA_VERSION,
    session_id: opts.sessionId,
    agent: { name: agentName, ...(model ? { model_name: model } : {}) },
    steps,
    extra: {
      ...(opts.invocationId ? { invocation_id: opts.invocationId } : {}),
      ...(Object.keys(shared.system).length || Object.keys(shared.tools).length ? { request_shared: shared } : {}),
    },
  };
}

type RawStep = { source?: unknown; extra?: Obj };

/**
 * One run of a Playground session as ATIF: the session's events, which carry the conversation, with the model
 * calls' times from the run's spans (events only know when a reply landed). With no events for the run, the spans
 * alone. The times are copied only when both sides count the same model calls, else the events stand as they are.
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
  const models = (raw: AtifRaw, timed: boolean) => (raw.steps as RawStep[]).filter((s) => s.source === 'agent' && (!timed || (s.extra && 'started_at' in s.extra)));
  const mine = models(fromEvents, false);
  const theirs = models(fromSpans, true);
  if (mine.length !== theirs.length) return fromEvents;
  const agentAt = (st: RawStep) => (st.extra?.span as { agent?: unknown } | undefined)?.agent;
  // Parallel sub-agents append events in completion order and spans sort by start: only the same agent at each index pairs.
  if (mine.some((st, i) => agentAt(st) !== agentAt(theirs[i]))) return fromEvents;
  mine.forEach((s, i) => {
    const { started_at, ended_at, duration_ms } = theirs[i].extra ?? {};
    s.extra = { ...s.extra, started_at, ended_at, duration_ms };
  });
  return fromEvents;
}

/** What only session events know (state writes, transfers, escalation, confirmations, long-running calls, what a tool changed), as the span steps' `extra`. */
const EVENT_FACTS = ['state_delta', 'transfer', 'escalate', 'confirmation', 'long_running'] as const;

function withEventFacts(spanDoc: AtifRaw, events: readonly AdkEvent[], opts: { app: string; sessionId: string }): AtifRaw {
  if (!events.some((e) => e.actions || e.longRunningToolIds?.length)) return spanDoc;
  const fromEvents = eventsToAtif(events, opts);
  const mine = spanDoc.steps as Step[];
  for (const ev of fromEvents.steps as { source?: string; timestamp?: string; extra?: Obj; observation?: { results: Obj[] } }[]) {
    if (ev.source !== 'agent' || !ev.extra) continue;
    const facts = EVENT_FACTS.filter((k) => ev.extra && k in ev.extra);
    const effects = (ev.observation?.results ?? []).filter((r) => isObj(r.extra) && 'effects' in r.extra);
    if (!facts.length && !effects.length) continue;
    const agent = (ev.extra.span as { agent?: string } | undefined)?.agent;
    const inv = ev.extra.invocation_id;
    const at = ev.timestamp ? Date.parse(ev.timestamp) : Infinity;
    // The model step of the same agent and run that began last before the event.
    const same = mine.filter((st) => st.source === 'agent' && st.extra.span.agent === agent && (!inv || st.extra.invocation_id === inv));
    const target = [...same].reverse().find((st) => !Number.isFinite(at) || Date.parse(st.timestamp) <= at) ?? same[0];
    if (!target) continue;
    for (const k of facts) target.extra[k] = (ev.extra as Obj)[k];
    for (const r of effects) {
      const mineResult = target.observation?.results.find((x) => x.source_call_id === r.source_call_id);
      if (mineResult) mineResult.extra = { ...(mineResult.extra as Obj), effects: (r.extra as Obj).effects };
    }
  }
  return spanDoc;
}

/**
 * A session's run for Traces (core paths): the spans when they carry the messages (model names, requests, every ask of a
 * multi-run session), else the events with the spans' times, as the Playground reads a run. Spans written with message
 * capture off have no text to show, and the events do.
 */
export function sessionToAtif(events: readonly AdkEvent[], spans: readonly AdkSpan[], opts: { app: string; sessionId: string; invocationId?: string | null }): AtifRaw {
  if (spans.length) {
    const fromSpans = spansToAtif(spans, opts);
    if ((fromSpans.steps as { message?: unknown }[]).some((st) => typeof st.message === 'string' && st.message)) return withEventFacts(fromSpans, events, opts);
  }
  return runToAtif(events, spans, opts);
}
