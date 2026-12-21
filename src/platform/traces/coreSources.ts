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
 * Core's trace source that is not a file: a Playground session's events, written as native ATIF 2.0
 * so the canvas Trace tab draws the same trajectory view as Operate → Traces (plan 2b: "Playground
 * session" is a Core source).
 *
 * It names no lens or runtime: the run carries no span archetype, so `spanMetaAt` falls
 * back to the agent's own archetype and strict gating stays the registry's job.
 */
import type { AdkEvent, AdkPart } from '../core/adkTypes.ts';
import type { AtifRaw } from './atifModel.ts';
import { isAtifRouteTo, parseNodePathLeaf } from './contract.ts';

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
  extensions?: Record<string, Obj>;
}

const isObj = (v: unknown): v is Obj => v !== null && typeof v === 'object' && !Array.isArray(v);
const objectArgs = (v: unknown): Obj => (isObj(v) ? v : v == null ? {} : { raw: v });
const nonNegInt = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v) : 0);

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

const isoSeconds = (s: number | undefined) => (typeof s === 'number' && Number.isFinite(s) ? new Date(s * 1000).toISOString() : undefined);

const textOf = (parts: readonly AdkPart[], thought: boolean) =>
  parts
    .filter((p) => Boolean(p.thought) === thought && typeof p.text === 'string')
    .map((p) => p.text)
    .join('');

const json = (v: unknown) => (typeof v === 'string' ? v : JSON.stringify(v ?? null));

/** Finish reasons that represent normal completion (empty-text events with any other reason are kept). */
const NORMAL_FINISH = new Set(['STOP', 'FINISH_REASON_UNSPECIFIED']);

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

/** A tool response that reports a failure: ADK tools return `{error: …}` or `{status: 'error'}`. */
const isErrorResponse = (r: unknown) => !!r && typeof r === 'object' && ('error' in r || (r as Obj).status === 'error');

const adkOf = (container: { extensions?: Record<string, Obj> }): Obj => {
  const exts = (container.extensions ??= {});
  return (exts[ADK_EXT] ??= {});
};

/**
 * A Playground session's events as one ATIF 2.0 trajectory. With `invocationId` or `invocationIds`,
 * only that logical run of the session (including stitched pause/approval continuations, Playground
 * rule "A run shown in one tab is the run in the others"). Streamed chunks are skipped; their
 * complete event follows.
 */
export function eventsToAtif(
  events: readonly AdkEvent[],
  opts: { app: string; sessionId: string; invocationId?: string | null; invocationIds?: readonly string[] | null; model?: string },
): AtifRaw {
  const allowedInvs =
    opts.invocationIds && opts.invocationIds.length > 0
      ? new Set(opts.invocationId ? [opts.invocationId, ...opts.invocationIds] : opts.invocationIds)
      : opts.invocationId
        ? new Set([opts.invocationId])
        : null;
  const steps: Step[] = [];
  const usedActionIds = new Set<string>();
  const byCall = new Map<string, { step: Step; action: Atif2Action }>();
  const lastAgent = new Map<string, Step>();
  const add = (source: Step['source'], e: AdkEvent): Step => {
    const step: Step = { step_id: steps.length + 1, source, content: [] };
    // Who acted and in which invocation: the one view groups by agent and turn.
    if (source === 'agent' && e.author) {
      adkOf(step).span = { agent: e.author };
    }
    if (e.invocationId) adkOf(step).invocation_id = e.invocationId;
    if (e.nodeInfo?.path) adkOf(step).node_path = e.nodeInfo.path;
    const ts = isoSeconds(e.timestamp);
    if (ts) step.end_time = ts;
    steps.push(step);
    return step;
  };
  let model = opts.model ?? '';
  for (const e of events) {
    if (e.partial) continue;
    if (allowedInvs && (!e.invocationId || !allowedInvs.has(e.invocationId))) continue;
    const parts = e.content?.parts ?? [];
    const inv = e.invocationId ?? '';
    const actions = e.actions;
    const stateDelta = actions?.stateDelta && Object.keys(actions.stateDelta).length ? actions.stateDelta : null;
    for (const p of parts) {
      const r = p.functionResponse;
      if (!r) continue;
      const entry = r.id ? byCall.get(r.id) : undefined;
      if (!entry) continue;
      const { step: owner, action } = entry;
      const part: Atif2Part = { type: 'text', text: json(r.response) };
      action.output = action.output ? [...action.output, part] : [part];
      if (isErrorResponse(r.response)) action.errored = true;
      // RFC 0004 R2: record action completion time and advance the owning step's end_time past it.
      const respTs = isoSeconds(e.timestamp);
      if (respTs) {
        action.end_time = respTs;
        if (!owner.end_time || respTs > owner.end_time) {
          if (owner.end_time && !owner.start_time) owner.start_time = owner.end_time;
          owner.end_time = respTs;
        }
      }
      // What the tool changed: the response event's state delta and transfer.
      if (stateDelta || actions?.transferToAgent) {
        const prevEffects = (adkOf(action).effects as Obj | undefined) ?? {};
        adkOf(action).effects = {
          ...prevEffects,
          ...(stateDelta ? { state_delta: { ...((prevEffects.state_delta as Obj | undefined) ?? {}), ...stateDelta } } : {}),
          ...(actions?.transferToAgent ? { transfer_to: actions.transferToAgent } : {}),
        };
      }
      // ADK asks to confirm a call with a request-confirmation call: the response event lists what it asked about.
      if (actions?.requestedToolConfirmations && Object.keys(actions.requestedToolConfirmations).length) {
        adkOf(owner).confirmation = { tool: action.name };
      }
    }
    let step: Step | undefined;
    if (e.author === 'user') {
      const message = textOf(parts, false);
      if (message) {
        step = add('user', e);
        step.content = [{ type: 'text', text: message }];
      }
    } else {
      const nodePath = typeof e.nodeInfo?.path === 'string' ? e.nodeInfo.path.trim() : '';
      const parsedNode = parseNodePathLeaf(nodePath);
      const route = e.actions?.route;
      const hasRoute = parsedNode !== null && isAtifRouteTo(route);
      const hasOutput = e.output !== undefined && e.output !== null;
      const outputText = !hasOutput
        ? ''
        : typeof e.output === 'string'
          ? e.output
          : JSON.stringify(e.output);
      const message =
        textOf(parts, false) ||
        outputText ||
        (e.errorMessage ? `${e.errorCode ? `${e.errorCode}: ` : ''}${e.errorMessage}` : '');
      const reasoning = textOf(parts, true);
      const calls = parts.map((p) => p.functionCall).filter((c): c is NonNullable<AdkPart['functionCall']> => !!c);
      const finish = e.finishReason ? e.finishReason.toUpperCase().replace(/^FINISHREASON\./, '') : '';
      const hasStopProblem = Boolean(finish && !NORMAL_FINISH.has(finish));
      if (message || reasoning || calls.length || Boolean(e.errorCode) || hasStopProblem || (parsedNode && (hasOutput || hasRoute))) {
        step = add('agent', e);
        const content: Atif2Part[] = [];
        if (reasoning) content.push({ type: 'reasoning', reasoning: { text: reasoning } });
        if (message) content.push({ type: 'text', text: message });
        step.content = content;
        if (parsedNode) {
          Object.assign(adkOf(step), {
            node: parsedNode.node,
            node_path: nodePath,
            ...(parsedNode.run !== undefined ? { node_run: parsedNode.run } : {}),
            ...(hasRoute ? { route: { from: parsedNode.node, to: route } } : {}),
          });
        }
        if (e.modelVersion) model ||= e.modelVersion;
        const stepModel = e.modelVersion || model;
        if (stepModel) step.model = { name: stepModel };
        if (e.errorMessage || e.errorCode) {
          step.error = {
            ...(e.errorCode ? { code: e.errorCode } : {}),
            message: e.errorMessage || e.errorCode || '',
          };
        }
        if (finish) {
          adkOf(step).finish_reason = finish;
          if (STOP_OF_FINISH[finish]) step.stop_reason = STOP_OF_FINISH[finish];
        }
        if (e.longRunningToolIds?.length) {
          const names = e.longRunningToolIds.map((id) => calls.find((c) => c.id === id)?.name).filter((n): n is string => !!n);
          if (names.length) adkOf(step).long_running = names;
        }
        if (calls.length) {
          const owner = step;
          step.actions = calls.map((c, k) => {
            const rawId = typeof c.id === 'string' ? c.id : '';
            const actionId = allocActionId(usedActionIds, rawId, `call-${owner.step_id}-${k + 1}`);
            const action: Atif2Action = {
              action_id: actionId,
              type: 'tool',
              name: c.name || 'tool',
              arguments: objectArgs(c.args),
            };
            byCall.set(rawId || actionId, { step: owner, action });
            return action;
          });
          const ask = step.actions.find((a) => a.name === 'adk_request_confirmation');
          const original = ask && ask.arguments && typeof ask.arguments === 'object' ? (ask.arguments as Obj).originalFunctionCall : null;
          if (ask) {
            adkOf(step).confirmation = {
              tool: original && typeof original === 'object' && typeof (original as Obj).name === 'string' ? ((original as Obj).name as string) : '',
            };
          }
        }
        lastAgent.set(inv, step);
      }
    }
    if (e.author !== 'user' && actions) {
      const target = step ?? lastAgent.get(inv);
      if (target) {
        if (stateDelta) {
          adkOf(target).state_delta = { ...((adkOf(target).state_delta as Obj | undefined) ?? {}), ...stateDelta };
        }
        if (actions.transferToAgent && e.author) adkOf(target).transfer = { from: e.author, to: actions.transferToAgent };
        if (actions.escalate) adkOf(target).escalate = true;
      }
    }
    const usage = e.usageMetadata as (AdkEvent['usageMetadata'] & { cachedContentTokenCount?: number }) | undefined;
    if (usage && e.author !== 'user') {
      const target = step ?? lastAgent.get(inv);
      if (target) {
        const m = (target.metrics ??= { input_tokens: 0, output_tokens: 0 });
        const addPrompt = nonNegInt(usage.promptTokenCount);
        const addCand = nonNegInt(usage.candidatesTokenCount);
        const addThoughts = typeof usage.thoughtsTokenCount === 'number' ? nonNegInt(usage.thoughtsTokenCount) : undefined;
        const addCached = typeof usage.cachedContentTokenCount === 'number' ? nonNegInt(usage.cachedContentTokenCount) : undefined;
        m.input_tokens += addPrompt;
        m.output_tokens += addCand + (addThoughts ?? 0);
        if (addThoughts !== undefined) m.reasoning_tokens = (m.reasoning_tokens ?? 0) + addThoughts;
        if (addCached !== undefined) m.cache_read_tokens = (m.cache_read_tokens ?? 0) + addCached;
        // RFC 0004 §7.2 inclusive token invariants.
        if (m.cache_read_tokens !== undefined && m.input_tokens < m.cache_read_tokens) m.input_tokens = m.cache_read_tokens;
        if (m.reasoning_tokens !== undefined && m.output_tokens < m.reasoning_tokens) m.output_tokens = m.reasoning_tokens;
      }
    }
  }
  const baseSid = opts.sessionId || 'session';
  const sid = opts.invocationId ? `${baseSid}:${opts.invocationId}` : baseSid;
  return {
    schema_version: SCHEMA_VERSION,
    schema_kind: 'trajectory',
    trajectory_id: sid,
    session_id: sid,
    agent: { name: opts.app || 'agent', ...(model ? { model: { name: model } } : {}) },
    steps,
  };
}
