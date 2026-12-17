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
 * Core's trace source that is not a file: a Playground session's events, written as ATIF so the
 * canvas Trace tab draws the same trajectory view as Operate → Traces (plan 2b: "Playground session"
 * is a Core source).
 *
 * It names no lens or runtime: the run carries no span archetype, so `spanMetaAt` falls
 * back to the agent's own archetype and strict gating stays the registry's job.
 */
import type { AdkEvent, AdkPart } from '../core/adkTypes.ts';
import type { AtifRaw } from './atifModel.ts';
import { isAtifRouteTo, parseNodePathLeaf } from './contract.ts';

const SCHEMA_VERSION = 'ATIF-v1.8';

type Obj = Record<string, unknown>;

interface Step extends Obj {
  step_id: number;
  source: 'user' | 'agent';
  message: string;
  timestamp?: string;
  model_name?: string;
  reasoning_content?: string;
  tool_calls?: { tool_call_id: string; function_name: string; arguments: unknown }[];
  observation?: { results: Obj[] };
  metrics?: { prompt_tokens: number; completion_tokens: number; cached_tokens?: number; extra?: Obj };
  extra?: Obj;
}

const isoSeconds = (s: number | undefined) => (typeof s === 'number' && Number.isFinite(s) ? new Date(s * 1000).toISOString() : undefined);

const textOf = (parts: readonly AdkPart[], thought: boolean) =>
  parts
    .filter((p) => Boolean(p.thought) === thought && typeof p.text === 'string')
    .map((p) => p.text)
    .join('');

const json = (v: unknown) => (typeof v === 'string' ? v : JSON.stringify(v ?? null));

/** ATIF `stop_reason` codes for the finish reasons that end a reply early. */
const STOP_OF_FINISH: Record<string, string> = { MAX_TOKENS: 'max_tokens', SAFETY: 'safety', RECITATION: 'safety', BLOCKLIST: 'safety', PROHIBITED_CONTENT: 'safety', SPII: 'safety', IMAGE_SAFETY: 'safety' };

/** A tool response that reports a failure: ADK tools return `{error: …}` or `{status: 'error'}`. */
const isErrorResponse = (r: unknown) => !!r && typeof r === 'object' && ('error' in r || (r as Obj).status === 'error');

/**
 * A Playground session's events as one ATIF run. With `invocationId` or `invocationIds`, only that
 * logical run of the session (including stitched pause/approval continuations, Playground rule
 * "A run shown in one tab is the run in the others"). Streamed chunks are skipped; their complete
 * event follows.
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
  const byCall = new Map<string, Step>();
  const lastAgent = new Map<string, Step>();
  const add = (source: Step['source'], e: AdkEvent): Step => {
    const step: Step = { step_id: steps.length + 1, source, message: '' };
    // Who acted and in which invocation: the one view groups by agent and turn.
    if (source === 'agent' && e.author) step.extra = { span: { agent: e.author } };
    if (e.invocationId) step.extra = { ...step.extra, invocation_id: e.invocationId };
    if (e.nodeInfo?.path) step.extra = { ...step.extra, node_path: e.nodeInfo.path };
    const ts = isoSeconds(e.timestamp);
    if (ts) step.timestamp = ts;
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
      const owner = r.id ? byCall.get(r.id) : undefined;
      if (!owner) continue;
      const result: Obj = { source_call_id: r.id, content: json(r.response) };
      if (isErrorResponse(r.response)) result.extra = { is_error: true };
      // What the tool changed: the response event's state delta and transfer.
      if (stateDelta || actions?.transferToAgent) result.extra = { ...(result.extra as Obj), effects: { ...(stateDelta ? { state_delta: stateDelta } : {}), ...(actions?.transferToAgent ? { transfer_to: actions.transferToAgent } : {}) } };
      (owner.observation ??= { results: [] }).results.push(result);
      // ADK asks to confirm a call with a request-confirmation call: the response event lists what it asked about.
      if (actions?.requestedToolConfirmations && Object.keys(actions.requestedToolConfirmations).length) {
        const tool = owner.tool_calls?.find((c) => c.tool_call_id === r.id)?.function_name ?? '';
        owner.extra = { ...owner.extra, confirmation: { tool } };
      }
    }
    let step: Step | undefined;
    if (e.author === 'user') {
      const message = textOf(parts, false);
      if (message) {
        step = add('user', e);
        step.message = message;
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
      if (message || reasoning || calls.length || (parsedNode && (hasOutput || hasRoute))) {
        step = add('agent', e);
        step.message = message;
        if (parsedNode) {
          step.extra = {
            ...step.extra,
            node: parsedNode.node,
            node_path: nodePath,
            ...(parsedNode.run !== undefined ? { node_run: parsedNode.run } : {}),
            ...(hasRoute ? { route: { from: parsedNode.node, to: route } } : {}),
          };
        }
        if (e.modelVersion) model ||= e.modelVersion;
        step.model_name = e.modelVersion || model;
        if (reasoning) step.reasoning_content = reasoning;
        if (e.errorMessage || e.errorCode) step.extra = { ...step.extra, error: `${e.errorCode ? `${e.errorCode}: ` : ''}${e.errorMessage || e.errorCode}` };
        if (e.finishReason) {
          const finish = e.finishReason.toUpperCase().replace(/^FINISHREASON\./, '');
          step.extra = { ...step.extra, finish_reason: finish, ...(STOP_OF_FINISH[finish] ? { stop_reason: STOP_OF_FINISH[finish] } : {}) };
        }
        if (e.longRunningToolIds?.length) {
          const names = e.longRunningToolIds.map((id) => calls.find((c) => c.id === id)?.name).filter((n): n is string => !!n);
          if (names.length) step.extra = { ...step.extra, long_running: names };
        }
        if (calls.length) {
          const owner = step;
          step.tool_calls = calls.map((c, k) => ({ tool_call_id: c.id || `call-${owner.step_id}-${k + 1}`, function_name: c.name ?? '', arguments: c.args ?? {} }));
          for (const c of step.tool_calls) byCall.set(c.tool_call_id, step);
          const ask = step.tool_calls.find((c) => c.function_name === 'adk_request_confirmation');
          const original = ask && ask.arguments && typeof ask.arguments === 'object' ? (ask.arguments as Obj).originalFunctionCall : null;
          if (ask) step.extra = { ...step.extra, confirmation: { tool: original && typeof original === 'object' && typeof (original as Obj).name === 'string' ? ((original as Obj).name as string) : '' } };
        }
        lastAgent.set(inv, step);
      }
    }
    if (e.author !== 'user' && actions) {
      const target = step ?? lastAgent.get(inv);
      if (target) {
        if (stateDelta) target.extra = { ...target.extra, state_delta: { ...((target.extra?.state_delta as Obj | undefined) ?? {}), ...stateDelta } };
        if (actions.transferToAgent && e.author) target.extra = { ...target.extra, transfer: { from: e.author, to: actions.transferToAgent } };
        if (actions.escalate) target.extra = { ...target.extra, escalate: true };
      }
    }
    const usage = e.usageMetadata as (AdkEvent['usageMetadata'] & { cachedContentTokenCount?: number }) | undefined;
    if (usage && e.author !== 'user') {
      const target = step ?? lastAgent.get(inv);
      if (target) {
        const m = (target.metrics ??= { prompt_tokens: 0, completion_tokens: 0 });
        m.prompt_tokens += usage.promptTokenCount ?? 0;
        m.completion_tokens += (usage.candidatesTokenCount ?? 0) + (usage.thoughtsTokenCount ?? 0);
        if (typeof usage.thoughtsTokenCount === 'number') m.extra = { reasoning_tokens: (((m.extra as { reasoning_tokens?: number } | undefined)?.reasoning_tokens) ?? 0) + usage.thoughtsTokenCount };
        if (typeof usage.cachedContentTokenCount === 'number') m.cached_tokens = (m.cached_tokens ?? 0) + usage.cachedContentTokenCount;
      }
    }
  }
  return {
    schema_version: SCHEMA_VERSION,
    session_id: opts.invocationId ? `${opts.sessionId}:${opts.invocationId}` : opts.sessionId,
    agent: { name: opts.app, version: '', model_name: model },
    steps,
  };
}
