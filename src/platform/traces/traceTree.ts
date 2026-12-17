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
 * The Traces detail page's model: one trace as a tree of turns, agents, model calls and tool calls,
 * built from what was recorded and nothing else.
 *
 * Three sources, best first:
 *   1. Spans (local `adk web` debug trace, or the hub's Cloud Trace spans under ATIF `extra.spans`):
 *      real parentage and real start/end times. Session events, when present, add what spans don't
 *      carry: the user's words, state changes, transfers, confirmations and long-running calls.
 *   2. Session events alone (spans gone after an `adk web` restart): turns, agents, calls and
 *      replies in order. Times come from event timestamps, so bars are marked estimated.
 *   3. ATIF steps alone (eval trajectories, older hubs): steps in order, estimated times.
 *
 * Never invented: no fallback durations, no finish reason that wasn't returned, no tool schema that
 * wasn't sent. A value that wasn't recorded is `undefined`, and the page says "Not recorded".
 */
import type { AdkEvent, AdkSpan } from '../core/adkTypes.ts';
import type { AtifModel, AtifRaw } from './atifModel.ts';
import { TRACE_TREE_ANSWERED, TRACE_TREE_CONFIRMED, TRACE_TREE_REJECTED } from '../../copy.ts';

// ── Inputs ───────────────────────────────────────────────────────────────────

/** A span in milliseconds, whatever exported it. */
export interface NormSpan {
  id: string;
  parentId: string | null;
  name: string;
  startMs: number;
  endMs: number;
  attrs: Record<string, unknown>;
}

export const normFromAdkSpans = (spans: readonly AdkSpan[]): NormSpan[] =>
  spans.map((s) => ({
    // ADK exports span ids as integers; ids are compared, never computed on, so text is safe.
    id: String(s.span_id),
    parentId: s.parent_span_id === null || s.parent_span_id === undefined || s.parent_span_id === '' ? null : String(s.parent_span_id),
    name: s.name,
    startMs: s.start_time / 1e6,
    endMs: s.end_time / 1e6,
    attrs: s.attributes ?? {},
  }));

/**
 * The spans the hub keeps beside a deployed trace's ATIF (`extra.spans`, written by agents-cli's
 * `cloud_trace_to_atif`): `{span_id, parent_span_id, name, start_time, end_time, attributes}` with
 * ISO times. Null when the document has none.
 */
export function normFromAtifExtra(raw: AtifRaw | null | undefined): NormSpan[] | null {
  const extra = raw && isObj(raw.extra) ? raw.extra : null;
  const list = extra && Array.isArray(extra.spans) ? extra.spans : null;
  if (!list?.length) return null;
  const out: NormSpan[] = [];
  for (const s of list) {
    if (!isObj(s)) continue;
    const start = Date.parse(str(s.start_time));
    const end = Date.parse(str(s.end_time));
    const id = s.span_id === null || s.span_id === undefined ? '' : String(s.span_id);
    if (!id || !Number.isFinite(start) || !Number.isFinite(end)) continue;
    out.push({
      id,
      parentId: s.parent_span_id === null || s.parent_span_id === undefined || s.parent_span_id === '' ? null : String(s.parent_span_id),
      name: str(s.name) || 'span',
      startMs: start,
      endMs: end,
      attrs: isObj(s.attributes) ? s.attributes : {},
    });
  }
  return out.length ? out : null;
}

// ── Output ───────────────────────────────────────────────────────────────────

type TraceNodeKind = 'turn' | 'agent' | 'llm' | 'tool';
/** measured: start and end were recorded. estimated: derived from event or step times. none: no time. */
type TraceTiming = 'measured' | 'estimated' | 'none';
export type TraceSource = 'spans' | 'events' | 'steps';

interface TokenUsage {
  prompt: number;
  completion: number;
  /** Null when the source didn't say; 0 when it said zero. */
  cached: number | null;
  thoughts: number | null;
}

type MsgPart =
  | { kind: 'text'; text: string; thought: boolean }
  | { kind: 'call'; name: string; args: unknown; id?: string }
  | { kind: 'response'; name: string; response: unknown; id?: string }
  | { kind: 'other'; label: string };

interface LlmMessage {
  role: string;
  parts: MsgPart[];
}

interface ToolDecl {
  name: string;
  description?: string;
  parameters?: unknown;
}

interface LlmRequest {
  model?: string;
  systemInstruction?: string;
  tools: ToolDecl[];
  /** Generation settings as sent (temperature, max tokens, ...), without tools or system text. */
  config: Record<string, unknown>;
  contents: LlmMessage[];
}

interface LlmResponse {
  parts: MsgPart[];
}

type TraceMarker =
  | { kind: 'transfer'; to: string }
  | { kind: 'state'; delta: Record<string, unknown> }
  | { kind: 'confirmation'; tool: string }
  | { kind: 'longRunning'; tool: string }
  | { kind: 'escalate' };

interface TraceError {
  code?: string;
  message: string;
}

export interface TraceNode {
  id: string;
  parentId: string | null;
  kind: TraceNodeKind;
  /** turn: the user's words (or "Turn n"); agent: its name; llm: the model; tool: the tool name. */
  name: string;
  depth: number;
  startMs: number | null;
  endMs: number | null;
  timing: TraceTiming;
  children: string[];
  markers: TraceMarker[];
  agent?: string;
  model?: string;
  finishReason?: string;
  usage?: TokenUsage;
  error?: TraceError;
  /** True for a problem that isn't a failure (e.g. a reply cut at MAX_TOKENS). */
  warning?: boolean;
  request?: LlmRequest;
  response?: LlmResponse;
  callId?: string;
  /** The ADK event this span wrote (`gcp.vertex.agent.event_id`). */
  eventId?: string;
  args?: unknown;
  result?: unknown;
  declaration?: ToolDecl;
  /** turn only */
  turnIndex?: number;
  userText?: string;
  invocationId?: string;
}

interface TraceTotals {
  prompt: number;
  completion: number;
  cached: number | null;
  thoughts: number | null;
  llmCalls: number;
  toolCalls: number;
  errors: number;
}

export interface TraceTree {
  source: TraceSource;
  /** Depth-first, children in start order: the order rows are drawn. */
  nodes: TraceNode[];
  byId: ReadonlyMap<string, TraceNode>;
  startMs: number | null;
  endMs: number | null;
  durationMs: number | null;
  totals: TraceTotals;
  agents: string[];
  models: string[];
  /** Nodes with an error or warning, in row order. */
  problemIds: string[];
  firstProblemId: string | null;
}

// ── Helpers ──────────────────────────────────────────────────────────────────

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown) => (typeof v === 'string' ? v : '');
const num = (v: unknown): number | null => {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) ? n : null;
};

/** A span attribute ADK writes as JSON text. `'{}'` and unparsable text read as absent. */
function jsonAttr(attrs: Obj, key: string): unknown {
  const v = attrs[key];
  if (typeof v !== 'string') return v;
  const t = v.trim();
  if (!t || t === '{}' || t === '<not specified>') return undefined;
  try {
    return JSON.parse(t);
  } catch {
    return v;
  }
}

/** Finish reasons that mean the reply is incomplete or was refused. */
const PROBLEM_FINISH = new Set([
  'MAX_TOKENS',
  'SAFETY',
  'RECITATION',
  'BLOCKLIST',
  'PROHIBITED_CONTENT',
  'SPII',
  'MALFORMED_FUNCTION_CALL',
  'OTHER',
  'LANGUAGE',
  'IMAGE_SAFETY',
  'UNEXPECTED_TOOL_CALL',
]);

const finishOf = (v: unknown): string | undefined => {
  const first = Array.isArray(v) ? v[0] : v;
  const s = str(first);
  return s ? s.toUpperCase() : undefined;
};

/** A tool result that reports failure: ADK tools return `{error: …}` or `{status: 'error'}`. */
const isErrorResult = (r: unknown): boolean => isObj(r) && ('error' in r || r.status === 'error');

const errorTextOf = (r: unknown): string => {
  if (!isObj(r)) return '';
  const e = r.error;
  if (typeof e === 'string') return e;
  if (isObj(e)) return str(e.message) || JSON.stringify(e);
  return str(r.message) || str(r.error_message);
};

function partsFrom(content: unknown): MsgPart[] {
  const raw = isObj(content) && Array.isArray(content.parts) ? content.parts : [];
  const out: MsgPart[] = [];
  for (const p of raw) {
    if (!isObj(p)) continue;
    const call = isObj(p.function_call) ? p.function_call : isObj(p.functionCall) ? p.functionCall : null;
    const resp = isObj(p.function_response) ? p.function_response : isObj(p.functionResponse) ? p.functionResponse : null;
    if (typeof p.text === 'string') out.push({ kind: 'text', text: p.text, thought: Boolean(p.thought) });
    else if (call) out.push({ kind: 'call', name: str(call.name), args: call.args ?? {}, ...(str(call.id) ? { id: str(call.id) } : {}) });
    else if (resp) out.push({ kind: 'response', name: str(resp.name), response: resp.response, ...(str(resp.id) ? { id: str(resp.id) } : {}) });
    else {
      const key = Object.keys(p).find((k) => k !== 'thought_signature' && k !== 'thoughtSignature');
      if (key) out.push({ kind: 'other', label: key });
    }
  }
  return out;
}

const textOfInstruction = (v: unknown): string | undefined => {
  if (typeof v === 'string') return v || undefined;
  if (isObj(v)) {
    const t = partsFrom(v)
      .filter((p): p is Extract<MsgPart, { kind: 'text' }> => p.kind === 'text')
      .map((p) => p.text)
      .join('\n');
    return t || undefined;
  }
  return undefined;
};

/** The model request ADK records on `call_llm` (`gcp.vertex.agent.llm_request`). */
function parseLlmRequest(raw: unknown): LlmRequest | undefined {
  if (!isObj(raw)) return undefined;
  const config = isObj(raw.config) ? raw.config : {};
  const tools: ToolDecl[] = [];
  for (const t of Array.isArray(config.tools) ? config.tools : []) {
    const decls = isObj(t) ? (t.function_declarations ?? t.functionDeclarations) : null;
    for (const d of Array.isArray(decls) ? decls : []) {
      if (!isObj(d) || !str(d.name)) continue;
      tools.push({
        name: str(d.name),
        ...(str(d.description) ? { description: str(d.description) } : {}),
        ...(d.parameters_json_schema ?? d.parameters ?? d.parametersJsonSchema
          ? { parameters: d.parameters_json_schema ?? d.parameters ?? d.parametersJsonSchema }
          : {}),
      });
    }
  }
  const rest: Obj = {};
  for (const [k, v] of Object.entries(config)) {
    if (['tools', 'system_instruction', 'systemInstruction', 'http_options', 'httpOptions', 'labels'].includes(k)) continue;
    if (v !== null && v !== undefined) rest[k] = v;
  }
  const contents: LlmMessage[] = (Array.isArray(raw.contents) ? raw.contents : [])
    .filter(isObj)
    .map((c) => ({ role: str(c.role) || 'user', parts: partsFrom(c) }));
  const sys = textOfInstruction(config.system_instruction ?? config.systemInstruction);
  return {
    ...(str(raw.model) ? { model: str(raw.model) } : {}),
    ...(sys ? { systemInstruction: sys } : {}),
    tools,
    config: rest,
    contents,
  };
}

interface ParsedResponse {
  parts: MsgPart[];
  finishReason?: string;
  usage?: TokenUsage;
  model?: string;
  error?: TraceError;
}

function usageFrom(u: unknown): TokenUsage | undefined {
  if (!isObj(u)) return undefined;
  const prompt = num(u.prompt_token_count ?? u.promptTokenCount);
  const cand = num(u.candidates_token_count ?? u.candidatesTokenCount);
  const thoughts = num(u.thoughts_token_count ?? u.thoughtsTokenCount);
  const cached = num(u.cached_content_token_count ?? u.cachedContentTokenCount);
  if (prompt === null && cand === null) return undefined;
  return { prompt: prompt ?? 0, completion: cand ?? 0, cached, thoughts };
}

function parseLlmResponse(raw: unknown): ParsedResponse | undefined {
  if (!isObj(raw)) return undefined;
  const errorCode = str(raw.error_code ?? raw.errorCode);
  const errorMessage = str(raw.error_message ?? raw.errorMessage);
  return {
    parts: partsFrom(raw.content),
    ...(finishOf(raw.finish_reason ?? raw.finishReason) ? { finishReason: finishOf(raw.finish_reason ?? raw.finishReason) } : {}),
    ...(usageFrom(raw.usage_metadata ?? raw.usageMetadata) ? { usage: usageFrom(raw.usage_metadata ?? raw.usageMetadata) } : {}),
    ...(str(raw.model_version ?? raw.modelVersion) ? { model: str(raw.model_version ?? raw.modelVersion) } : {}),
    ...(errorCode || errorMessage ? { error: { ...(errorCode ? { code: errorCode } : {}), message: errorMessage || errorCode } } : {}),
  };
}

const usageFromSpanAttrs = (a: Obj): TokenUsage | undefined => {
  const prompt = num(a['gen_ai.usage.input_tokens']);
  const out = num(a['gen_ai.usage.output_tokens']);
  if (prompt === null && out === null) return undefined;
  const thoughts = num(a['gen_ai.usage.reasoning.output_tokens']);
  const cached = num(a['gen_ai.usage.cache_read_input_tokens'] ?? a['gen_ai.usage.cached_input_tokens']);
  // gen_ai output tokens include reasoning tokens; keep the reply's own count separate.
  return { prompt: prompt ?? 0, completion: Math.max(0, (out ?? 0) - (thoughts ?? 0)), cached, thoughts };
};

const userTextOf = (e: AdkEvent): string => {
  const parts = e.content?.parts ?? [];
  const text = parts
    .filter((p) => typeof p.text === 'string' && !p.thought)
    .map((p) => p.text)
    .join('');
  if (text) return text;
  const resp = parts.find((p) => p.functionResponse)?.functionResponse;
  if (!resp) return '';
  if (resp.name === 'adk_request_confirmation') {
    const r = resp.response as Obj | undefined;
    return r?.confirmed === true ? TRACE_TREE_CONFIRMED : r?.confirmed === false ? TRACE_TREE_REJECTED : TRACE_TREE_ANSWERED(resp.name);
  }
  return TRACE_TREE_ANSWERED(resp.name ?? 'tool');
};

function finishProblem(node: TraceNode): void {
  if (node.finishReason && PROBLEM_FINISH.has(node.finishReason) && !node.error) {
    node.error = { code: node.finishReason, message: node.finishReason };
    node.warning = node.finishReason === 'MAX_TOKENS';
  }
}

// ── Events index (what spans don't carry) ──────────────────────────────────────

interface EventIndex {
  userByInvocation: Map<string, string>;
  byId: Map<string, AdkEvent>;
  /** functionCall id → the events that answered it, in order (a confirmed call is answered twice). */
  responseByCall: Map<string, AdkEvent[]>;
  /** User messages with their time, to name each run (a resumed run reuses its invocation id). */
  userEvents: { ms: number | null; text: string; invocationId: string }[];
  /** functionCall id → the event that made the call. */
  callEvent: Map<string, AdkEvent>;
  /** invocation id → error events (an exception the runner recorded). */
  errorsByInvocation: Map<string, AdkEvent[]>;
}

function indexEvents(events: readonly AdkEvent[]): EventIndex {
  const idx: EventIndex = {
    userByInvocation: new Map(),
    byId: new Map(),
    responseByCall: new Map(),
    userEvents: [],
    callEvent: new Map(),
    errorsByInvocation: new Map(),
  };
  for (const e of events) {
    if (e.partial) continue;
    idx.byId.set(e.id, e);
    const inv = e.invocationId ?? '';
    if (e.author === 'user') {
      const t = userTextOf(e);
      if (t) {
        if (inv && !idx.userByInvocation.has(inv)) idx.userByInvocation.set(inv, t);
        idx.userEvents.push({ ms: typeof e.timestamp === 'number' ? e.timestamp * 1000 : null, text: t, invocationId: inv });
      }
    }
    for (const p of e.content?.parts ?? []) {
      if (p.functionCall?.id) idx.callEvent.set(p.functionCall.id, e);
      if (p.functionResponse?.id) {
        const list = idx.responseByCall.get(p.functionResponse.id) ?? [];
        list.push(e);
        idx.responseByCall.set(p.functionResponse.id, list);
      }
    }
    if (e.errorCode || e.errorMessage) {
      const list = idx.errorsByInvocation.get(inv) ?? [];
      list.push(e);
      idx.errorsByInvocation.set(inv, list);
    }
  }
  return idx;
}

/**
 * What the user asked in a run with no session events (a deployed trace): the newest user text the
 * model was sent, skipping the "For context:" recaps ADK writes when an agent takes over.
 */
function askOf(req: LlmRequest | undefined): string | undefined {
  for (let i = (req?.contents.length ?? 0) - 1; i >= 0; i--) {
    const c = req!.contents[i];
    if (c.role !== 'user') continue;
    const texts = c.parts.filter((p): p is Extract<MsgPart, { kind: 'text' }> => p.kind === 'text' && !p.thought).map((p) => p.text.trim());
    const own = texts.filter((t) => t && !t.startsWith('For context:'));
    if (own.length) return own[own.length - 1];
  }
  return undefined;
}

/** State, transfer, escalation and confirmations an event's actions carry, as markers. */
function markersOfActions(e: AdkEvent | undefined): TraceMarker[] {
  const a = e?.actions as Obj | undefined;
  if (!a) return [];
  const out: TraceMarker[] = [];
  const delta = isObj(a.stateDelta) ? a.stateDelta : isObj(a.state_delta) ? a.state_delta : null;
  if (delta && Object.keys(delta).length) out.push({ kind: 'state', delta: { ...delta } });
  const to = str(a.transferToAgent ?? a.transfer_to_agent);
  if (to) out.push({ kind: 'transfer', to });
  if (a.escalate === true) out.push({ kind: 'escalate' });
  return out;
}

// ── Builder 1: spans ──────────────────────────────────────────────────────────

const spanKind = (name: string) =>
  name === 'invocation' || name.startsWith('invoke_workflow')
    ? 'invocation'
    : name.startsWith('invoke_agent') || name.startsWith('agent_run')
      ? 'agent'
      : name.startsWith('call_llm')
        ? 'llm'
        : name.startsWith('generate_content')
          ? 'generate'
          : name.startsWith('execute_tool')
            ? 'tool'
            : 'other';

export function treeFromSpans(spans: readonly NormSpan[], events: readonly AdkEvent[] = []): TraceTree {
  const ev = indexEvents(events);
  const ids = new Set(spans.map((s) => s.id));
  const nameById = new Map(spans.map((s) => [s.id, s.name]));
  const kids = new Map<string | null, NormSpan[]>();
  for (const s of spans) {
    const key = s.parentId && ids.has(s.parentId) ? s.parentId : null;
    const list = kids.get(key) ?? [];
    list.push(s);
    kids.set(key, list);
  }
  for (const list of kids.values()) list.sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs);

  const nodes: TraceNode[] = [];
  const byId = new Map<string, TraceNode>();
  const toolByCall = new Map<string, TraceNode>();
  const llmByEvent = new Map<string, TraceNode>();
  let turnCount = 0;

  const push = (n: TraceNode) => {
    nodes.push(n);
    byId.set(n.id, n);
    if (n.parentId) byId.get(n.parentId)?.children.push(n.id);
  };

  const invocationOf = (s: NormSpan): string => {
    const own = str(s.attrs['gcp.vertex.agent.invocation_id']);
    if (own) return own;
    for (const c of kids.get(s.id) ?? []) {
      const found = invocationOf(c);
      if (found) return found;
    }
    return '';
  };

  const walk = (s: NormSpan, parent: TraceNode | null, depth: number, agent: string | undefined) => {
    const kind = spanKind(s.name);
    const base = {
      id: s.id,
      parentId: parent?.id ?? null,
      depth,
      startMs: s.startMs,
      endMs: s.endMs,
      timing: 'measured' as const,
      children: [] as string[],
      markers: [] as TraceMarker[],
    };
    const descend = (into: TraceNode | null, d: number, ag: string | undefined) => {
      for (const c of kids.get(s.id) ?? []) walk(c, into, d, ag);
    };

    if (kind === 'invocation') {
      if (parent) return descend(parent, depth, agent); // an AgentTool's inner run: no row of its own
      turnCount += 1;
      const inv = invocationOf(s);
      // The newest user message sent before this run started (a resumed run reuses its invocation id).
      const sent = ev.userEvents.filter((u) => u.invocationId === inv && u.ms !== null && u.ms <= s.startMs + 250);
      const user = sent[sent.length - 1]?.text ?? ev.userByInvocation.get(inv);
      const node: TraceNode = { ...base, kind: 'turn', name: user ?? `Turn ${turnCount}`, turnIndex: turnCount, ...(user ? { userText: user } : {}), ...(inv ? { invocationId: inv } : {}) };
      push(node);
      return descend(node, depth + 1, agent);
    }
    if (kind === 'agent') {
      const name = str(s.attrs['gen_ai.agent.name']) || s.name.split(' ').slice(1).join(' ') || 'agent';
      const node: TraceNode = { ...base, kind: 'agent', name, agent: name };
      push(node);
      return descend(node, depth + 1, name);
    }
    if (kind === 'llm' || (kind === 'generate' && spanKind(nameById.get(s.parentId ?? '') ?? '') !== 'llm')) {
      const gen = kind === 'llm' ? (kids.get(s.id) ?? []).find((c) => spanKind(c.name) === 'generate') : s;
      const a = s.attrs;
      const g = gen?.attrs ?? {};
      const request = parseLlmRequest(jsonAttr(a, 'gcp.vertex.agent.llm_request'));
      const response = parseLlmResponse(jsonAttr(a, 'gcp.vertex.agent.llm_response'));
      const model = str(g['gen_ai.request.model']) || str(a['gen_ai.request.model']) || response?.model || request?.model;
      const finish = response?.finishReason ?? finishOf(g['gen_ai.response.finish_reasons'] ?? a['gen_ai.response.finish_reasons']);
      const usage = response?.usage ?? usageFromSpanAttrs(g) ?? usageFromSpanAttrs(a);
      const errType = str(a['error.type']) || str(g['error.type']);
      // ADK's `call_llm` span stays open while the tools it asked for run; the model's own time is
      // its `generate_content` child.
      const timed = gen && gen !== s ? { startMs: gen.startMs, endMs: gen.endMs } : {};
      const node: TraceNode = {
        ...base,
        ...timed,
        kind: 'llm',
        name: model || 'model call',
        ...(agent ? { agent } : {}),
        ...(model ? { model } : {}),
        ...(finish ? { finishReason: finish } : {}),
        ...(usage ? { usage } : {}),
        ...(request ? { request } : {}),
        ...(response ? { response: { parts: response.parts } } : {}),
        ...(response?.error ? { error: response.error } : errType ? { error: { code: errType, message: errType } } : {}),
      };
      finishProblem(node);
      push(node);
      const eventId = str(a['gcp.vertex.agent.event_id']);
      if (eventId) llmByEvent.set(eventId, node);
      for (const c of kids.get(s.id) ?? []) if (c !== gen) walk(c, node, depth + 1, agent);
      return;
    }
    if (kind === 'generate') return; // folded into its call_llm
    if (kind === 'tool') {
      const name = str(s.attrs['gen_ai.tool.name']) || s.name.split(' ').slice(1).join(' ') || 'tool';
      if (name.startsWith('(merged')) return descend(parent, depth, agent); // ADK's span over parallel calls
      const callIdRaw = str(s.attrs['gen_ai.tool.call.id']);
      const callId = callIdRaw && callIdRaw !== '<not specified>' ? callIdRaw : undefined;
      const args = jsonAttr(s.attrs, 'gcp.vertex.agent.tool_call_args');
      const result = jsonAttr(s.attrs, 'gcp.vertex.agent.tool_response');
      const errType = str(s.attrs['error.type']);
      const desc = str(s.attrs['gen_ai.tool.description']);
      const node: TraceNode = {
        ...base,
        kind: 'tool',
        name,
        ...(agent ? { agent } : {}),
        ...(callId ? { callId } : {}),
        ...(str(s.attrs['gcp.vertex.agent.event_id']) ? { eventId: str(s.attrs['gcp.vertex.agent.event_id']) } : {}),
        ...(args !== undefined ? { args } : {}),
        ...(result !== undefined ? { result } : {}),
        ...(desc ? { declaration: { name, description: desc } } : {}),
      };
      if (isErrorResult(result)) node.error = { ...(errType ? { code: errType } : {}), message: errorTextOf(result) || errType || 'Tool reported an error' };
      else if (errType) node.error = { code: errType, message: errType };
      push(node);
      if (callId) toolByCall.set(callId, node);
      return descend(node, depth + 1, agent);
    }
    descend(parent, depth, agent);
  };

  for (const root of kids.get(null) ?? []) walk(root, null, 0, undefined);

  attachEventFacts(nodes, byId, ev, toolByCall, llmByEvent);
  for (const n of nodes) {
    if (n.kind !== 'turn' || n.userText) continue;
    const ask = askOf(descendants(n, byId).find((d) => d.kind === 'llm' && d.request)?.request);
    if (ask) {
      n.userText = ask;
      n.name = ask;
    }
  }
  return finish(nodes, byId, 'spans');
}

/** What events know and spans don't: declarations, state, transfers, confirmations, raised errors. */
function attachEventFacts(
  nodes: TraceNode[],
  byId: Map<string, TraceNode>,
  ev: EventIndex,
  toolByCall: Map<string, TraceNode>,
  llmByEvent: Map<string, TraceNode>,
): void {
  // A tool's declaration as sent to the model that called it: the nearest earlier model call in
  // the same agent that offered a tool by that name.
  let lastLlm = new Map<string, TraceNode>();
  for (const n of nodes) {
    if (n.kind === 'turn') lastLlm = new Map();
    if (n.kind === 'llm' && n.request) lastLlm.set(n.agent ?? '', n);
    if (n.kind === 'tool') {
      const decl = lastLlm.get(n.agent ?? '')?.request?.tools.find((t) => t.name === n.name);
      if (decl) n.declaration = { ...decl, description: decl.description ?? n.declaration?.description };
    }
  }
  for (const tool of nodes) {
    if (tool.kind !== 'tool' || !tool.callId) continue;
    const callId = tool.callId;
    // The answer this span produced: the one its own event id names, else the first.
    const answers = ev.responseByCall.get(callId) ?? [];
    const resp = answers.find((a) => a.id === tool.eventId) ?? answers[0];
    for (const m of markersOfActions(resp)) tool.markers.push(m);
    if (asksConfirmation(resp, callId)) {
      // "This tool call requires confirmation" is a pause, not a failure.
      tool.markers.push({ kind: 'confirmation', tool: tool.name });
      delete tool.error;
    }
    // A long-running or confirmation call is answered later; the call event lists it.
    const callEv = ev.callEvent.get(callId);
    if (callEv?.longRunningToolIds?.includes(callId)) tool.markers.push({ kind: 'longRunning', tool: tool.name });
  }
  for (const [eventId, llm] of llmByEvent) {
    const e = ev.byId.get(eventId);
    if (!e) continue;
    if (!llm.finishReason && e.finishReason) {
      llm.finishReason = e.finishReason.toUpperCase();
      finishProblem(llm);
    }
    if (!llm.usage) {
      const u = usageFrom(e.usageMetadata);
      if (u) llm.usage = u;
    }
    for (const id of e.longRunningToolIds ?? []) {
      if (toolByCall.has(id)) continue;
      const call = (e.content?.parts ?? []).find((p) => p.functionCall?.id === id)?.functionCall;
      if (call) llm.markers.push(call.name === 'adk_request_confirmation' ? { kind: 'confirmation', tool: confirmedToolOf(call.args) } : { kind: 'longRunning', tool: call.name ?? 'tool' });
    }
  }
  // An exception the runner recorded as an event: put it on the tool span that failed, else the turn.
  for (const n of nodes) {
    if (n.kind !== 'turn' || !n.invocationId) continue;
    for (const e of ev.errorsByInvocation.get(n.invocationId) ?? []) {
      const message = e.errorMessage || e.errorCode || 'Error';
      const failedTool = descendants(n, byId).find((d) => d.kind === 'tool' && d.error && !d.error.message.includes(message) && d.error.message === d.error.code);
      if (failedTool) failedTool.error = { ...(e.errorCode ? { code: e.errorCode } : {}), message };
      else if (!descendants(n, byId).some((d) => d.error)) n.error = { ...(e.errorCode ? { code: e.errorCode } : {}), message };
    }
  }
}

/** The tool response event asked the user to confirm this call (ADK `requestedToolConfirmations`). */
function asksConfirmation(e: AdkEvent | undefined, callId: string): boolean {
  const a = e?.actions as Obj | undefined;
  const asks = a && (isObj(a.requestedToolConfirmations) ? a.requestedToolConfirmations : isObj(a.requested_tool_confirmations) ? a.requested_tool_confirmations : null);
  return Boolean(asks && callId in asks);
}

const confirmedToolOf = (args: unknown): string => {
  const orig = isObj(args) && isObj(args.originalFunctionCall) ? args.originalFunctionCall : isObj(args) && isObj(args.original_function_call) ? args.original_function_call : null;
  return str(orig?.name) || 'tool';
};

function descendants(n: TraceNode, byId: ReadonlyMap<string, TraceNode>): TraceNode[] {
  const out: TraceNode[] = [];
  const stack = [...n.children].reverse();
  while (stack.length) {
    const id = stack.pop()!;
    const d = byId.get(id);
    if (!d) continue;
    out.push(d);
    stack.push(...[...d.children].reverse());
  }
  return out;
}

// ── Builder 2: events alone ───────────────────────────────────────────────────

export function treeFromEvents(events: readonly AdkEvent[]): TraceTree {
  const settled = events.filter((e) => !e.partial);
  const nodes: TraceNode[] = [];
  const byId = new Map<string, TraceNode>();
  const toolByCall = new Map<string, TraceNode>();
  const push = (n: TraceNode) => {
    nodes.push(n);
    byId.set(n.id, n);
    if (n.parentId) byId.get(n.parentId)?.children.push(n.id);
  };
  const ms = (e: AdkEvent) => (typeof e.timestamp === 'number' ? e.timestamp * 1000 : null);

  let turn: TraceNode | null = null;
  let agentNode: TraceNode | null = null;
  let lastMs: number | null = null;
  let turnCount = 0;
  let seq = 0;

  for (const e of settled) {
    const t = ms(e);
    const inv = e.invocationId ?? '';
    if (!turn || (inv && turn.invocationId !== inv)) {
      turnCount += 1;
      turn = {
        id: `turn-${turnCount}`,
        parentId: null,
        kind: 'turn',
        name: `Turn ${turnCount}`,
        depth: 0,
        startMs: t,
        endMs: t,
        timing: t === null ? 'none' : 'estimated',
        children: [],
        markers: [],
        turnIndex: turnCount,
        ...(inv ? { invocationId: inv } : {}),
      };
      push(turn);
      agentNode = null;
      lastMs = t;
    }
    if (t !== null) turn.endMs = Math.max(turn.endMs ?? t, t);

    if (e.author === 'user') {
      const text = userTextOf(e);
      if (text && !turn.userText) {
        turn.userText = text;
        turn.name = text;
      }
      for (const p of e.content?.parts ?? []) {
        const tool = p.functionResponse?.id ? toolByCall.get(p.functionResponse.id) : undefined;
        if (tool) {
          tool.result = p.functionResponse?.response;
          tool.endMs = t;
        }
      }
      lastMs = t;
      continue;
    }
    const author = e.author ?? 'agent';
    if (!agentNode || agentNode.name !== author) {
      agentNode = {
        id: `agent-${++seq}`,
        parentId: turn.id,
        kind: 'agent',
        name: author,
        agent: author,
        depth: 1,
        startMs: lastMs,
        endMs: t,
        timing: lastMs === null ? 'none' : 'estimated',
        children: [],
        markers: [],
      };
      push(agentNode);
    }
    if (t !== null) agentNode.endMs = t;

    const parts = e.content?.parts ?? [];
    const responses = parts.filter((p) => p.functionResponse);
    for (const p of responses) {
      const r = p.functionResponse!;
      const tool = r.id ? toolByCall.get(r.id) : undefined;
      if (!tool) continue;
      tool.result = r.response;
      tool.endMs = t;
      if (asksConfirmation(e, r.id ?? '')) tool.markers.push({ kind: 'confirmation', tool: tool.name });
      else if (isErrorResult(r.response)) tool.error = { message: errorTextOf(r.response) || 'Tool reported an error' };
      for (const m of markersOfActions(e)) tool.markers.push(m);
    }
    const modelParts = parts.filter((p) => !p.functionResponse);
    const isModelEvent = modelParts.length > 0 || e.usageMetadata || e.finishReason || e.errorCode;
    if (isModelEvent && responses.length === 0) {
      const usage = usageFrom(e.usageMetadata);
      const finish = e.finishReason ? e.finishReason.toUpperCase() : undefined;
      const llm: TraceNode = {
        id: `llm-${e.id}`,
        parentId: agentNode.id,
        kind: 'llm',
        name: e.modelVersion || 'model call',
        agent: author,
        depth: 2,
        // ADK stamps a model event when the call starts; when it ended is not in the events.
        startMs: t,
        endMs: null,
        timing: 'none',
        children: [],
        markers: [],
        ...(e.modelVersion ? { model: e.modelVersion } : {}),
        ...(finish ? { finishReason: finish } : {}),
        ...(usage ? { usage } : {}),
        response: { parts: partsFrom(e.content) },
        ...(e.errorCode || e.errorMessage ? { error: { ...(e.errorCode ? { code: e.errorCode } : {}), message: e.errorMessage || e.errorCode || 'Error' } } : {}),
      };
      finishProblem(llm);
      push(llm);
      for (const p of modelParts) {
        const c = p.functionCall;
        if (!c) continue;
        const callId = c.id || `call-${e.id}-${seq++}`;
        if (c.name === 'adk_request_confirmation') {
          llm.markers.push({ kind: 'confirmation', tool: confirmedToolOf(c.args) });
          continue;
        }
        const tool: TraceNode = {
          id: `tool-${callId}`,
          parentId: agentNode.id,
          kind: 'tool',
          name: c.name ?? 'tool',
          agent: author,
          depth: 2,
          // The call event is the model's; when the tool started is not in the events, only when it answered.
          startMs: null,
          endMs: null,
          timing: 'none',
          children: [],
          markers: e.longRunningToolIds?.includes(callId) ? [{ kind: 'longRunning', tool: c.name ?? 'tool' }] : [],
          callId,
          args: c.args ?? {},
        };
        push(tool);
        toolByCall.set(callId, tool);
      }
    } else if (responses.length === 0) {
      for (const m of markersOfActions(e)) agentNode.markers.push(m);
    }
    lastMs = t;
  }
  return finish(nodes, byId, 'events');
}

// ── Builder 3: ATIF steps alone ──────────────────────────────────────────────

export function treeFromAtif(model: AtifModel): TraceTree {
  const nodes: TraceNode[] = [];
  const byId = new Map<string, TraceNode>();
  const push = (n: TraceNode) => {
    nodes.push(n);
    byId.set(n.id, n);
    if (n.parentId) byId.get(n.parentId)?.children.push(n.id);
  };
  let turn: TraceNode | null = null;
  let turnCount = 0;
  const steps = model.steps;
  for (let i = 0; i < steps.length; i++) {
    const s = steps[i];
    const next = steps[i + 1];
    if (s.source === 'user' || !turn) {
      turnCount += 1;
      turn = {
        id: `turn-${turnCount}`,
        parentId: null,
        kind: 'turn',
        name: s.source === 'user' && s.message ? s.message : `Turn ${turnCount}`,
        depth: 0,
        startMs: s.ts,
        endMs: s.ts,
        timing: s.ts === null ? 'none' : 'estimated',
        children: [],
        markers: [],
        turnIndex: turnCount,
        ...(s.source === 'user' && s.message ? { userText: s.message } : {}),
      };
      push(turn);
      if (s.source === 'user') continue;
    }
    const end = next?.ts ?? s.ts;
    if (end !== null) turn.endMs = Math.max(turn.endMs ?? end, end);
    const extra = (s.extra ?? {}) as Obj;
    const agent = str(extra.author) || (isObj(extra.span) ? str(extra.span.agent) : '') || model.summary.agentName || undefined;
    const usage: TokenUsage | undefined = s.metrics ? { prompt: s.metrics.prompt, completion: s.metrics.completion, cached: s.metrics.cached || null, thoughts: null } : undefined;
    const parts: MsgPart[] = [];
    if (s.reasoning) parts.push({ kind: 'text', text: s.reasoning, thought: true });
    if (s.message) parts.push({ kind: 'text', text: s.message, thought: false });
    for (const c of s.calls) parts.push({ kind: 'call', name: c.name, args: c.args, id: c.id });
    const llm: TraceNode = {
      id: `step-${s.id}`,
      parentId: turn.id,
      kind: 'llm',
      name: s.model || 'model call',
      depth: 1,
      startMs: s.ts,
      endMs: s.ts === null ? null : end,
      timing: s.ts === null ? 'none' : 'estimated',
      children: [],
      markers: [],
      ...(agent ? { agent } : {}),
      ...(s.model ? { model: s.model } : {}),
      ...(usage ? { usage } : {}),
      response: { parts },
      ...(s.error && !s.calls.length ? { error: { message: s.message || 'Error' } } : {}),
    };
    push(llm);
    for (const c of s.calls) {
      let result: unknown = c.result;
      if (typeof c.result === 'string') {
        try {
          result = JSON.parse(c.result);
        } catch {
          result = c.result;
        }
      }
      push({
        id: `step-${s.id}-${c.id}`,
        parentId: turn.id,
        kind: 'tool',
        name: c.name,
        depth: 1,
        startMs: null,
        endMs: null,
        timing: 'none',
        children: [],
        markers: [],
        callId: c.id,
        args: c.args,
        ...(c.result !== null ? { result } : {}),
        ...(agent ? { agent } : {}),
        ...(c.error ? { error: { message: errorTextOf(result) || (typeof c.result === 'string' ? c.result : 'Tool reported an error') } } : {}),
      });
    }
  }
  return finish(nodes, byId, 'steps');
}

// ── Shared finish: totals, problems, bounds ───────────────────────────────────

function finish(nodes: TraceNode[], byId: Map<string, TraceNode>, source: TraceSource): TraceTree {
  // Row order: depth-first with children by start time (events and steps are already in order).
  const roots = nodes.filter((n) => n.parentId === null);
  const ordered: TraceNode[] = [];
  const visit = (n: TraceNode) => {
    ordered.push(n);
    const kids = n.children.map((id) => byId.get(id)!).filter(Boolean);
    if (source === 'spans') kids.sort((a, b) => (a.startMs ?? 0) - (b.startMs ?? 0));
    n.children = kids.map((k) => k.id);
    kids.forEach(visit);
  };
  roots.forEach(visit);

  let start: number | null = null;
  let end: number | null = null;
  const totals: TraceTotals = { prompt: 0, completion: 0, cached: null, thoughts: null, llmCalls: 0, toolCalls: 0, errors: 0 };
  const agents: string[] = [];
  const models: string[] = [];
  const problemIds: string[] = [];
  for (const n of ordered) {
    if (n.startMs !== null) start = start === null ? n.startMs : Math.min(start, n.startMs);
    if (n.endMs !== null) end = end === null ? n.endMs : Math.max(end, n.endMs);
    if (n.kind === 'llm') {
      totals.llmCalls += 1;
      if (n.usage) {
        totals.prompt += n.usage.prompt;
        totals.completion += n.usage.completion;
        if (n.usage.cached !== null) totals.cached = (totals.cached ?? 0) + n.usage.cached;
        if (n.usage.thoughts !== null) totals.thoughts = (totals.thoughts ?? 0) + n.usage.thoughts;
      }
      if (n.model && !models.includes(n.model)) models.push(n.model);
    }
    if (n.kind === 'tool') totals.toolCalls += 1;
    if (n.agent && !agents.includes(n.agent)) agents.push(n.agent);
    if (n.error) {
      problemIds.push(n.id);
      if (!n.warning) totals.errors += 1;
    }
  }
  return {
    source,
    nodes: ordered,
    byId,
    startMs: start,
    endMs: end,
    durationMs: start !== null && end !== null ? end - start : null,
    totals,
    agents,
    models,
    problemIds,
    firstProblemId: problemIds[0] ?? null,
  };
}

/** The best tree the inputs allow: spans, else events, else ATIF steps. */
export function buildTraceTree(input: { spans?: readonly NormSpan[] | null; events?: readonly AdkEvent[] | null; atif?: AtifModel | null }): TraceTree | null {
  if (input.spans?.length) return treeFromSpans(input.spans, input.events ?? []);
  if (input.events?.length) return treeFromEvents(input.events);
  if (input.atif) return treeFromAtif(input.atif);
  return null;
}

/** The model call before this one in the same agent, for "new since the previous call". */
export function previousLlmOf(tree: TraceTree, id: string): TraceNode | null {
  const idx = tree.nodes.findIndex((n) => n.id === id);
  const self = tree.nodes[idx];
  if (!self) return null;
  for (let i = idx - 1; i >= 0; i--) {
    const n = tree.nodes[i];
    if (n.kind === 'llm' && n.agent === self.agent && n.request) return n;
  }
  return null;
}
