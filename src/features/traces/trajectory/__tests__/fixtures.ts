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

/** Small ATIF documents for the trajectory view's tests: built here, read through `analyze()` like every source. */
import { analyze } from '../../atif/analyze.ts';
import type { AtifModel } from '../../../../platform/traces/atifModel.ts';

type Obj = Record<string, unknown>;
const T0 = Date.parse('2026-11-13T17:00:00Z');
const iso = (sec: number) => new Date(T0 + sec * 1000).toISOString();

export function model(doc: Obj): AtifModel {
  const r = analyze({ schema_version: 'ATIF-v1.8', session_id: 'sess', agent: { name: 'app', version: '1', model_name: 'gemini' }, ...doc });
  if (r.ok === false) throw new Error(r.error);
  return r.model;
}

const timing = (start: number, dur: number) => ({ started_at: iso(start), ended_at: iso(start + dur), duration_ms: dur * 1000 });

/** Two turns, two agents: support_router transfers to orders_agent, whose cancel_order fails in turn 2. */
export function coreRun(): AtifModel {
  return model({
    steps: [
      { step_id: 1, timestamp: iso(0), source: 'user', message: 'Where is order ORD-1001?' },
      { step_id: 2, timestamp: iso(4), source: 'agent', message: '', model_name: 'gemini', metrics: { prompt_tokens: 373, completion_tokens: 84 },
        extra: { span: { agent: 'support_router' }, ...timing(4, 1) },
        tool_calls: [{ tool_call_id: 'c1', function_name: 'transfer_to_agent', arguments: { agent_name: 'orders_agent' } }],
        observation: { results: [{ source_call_id: 'c1', content: 'ok', extra: timing(5.1, 0.1) }] } },
      { step_id: 3, timestamp: iso(6), source: 'agent', message: 'It ships Nov 14.', model_name: 'gemini', metrics: { prompt_tokens: 780, completion_tokens: 150 },
        extra: { span: { agent: 'orders_agent' }, ...timing(6, 2) } },
      { step_id: 4, timestamp: iso(10), source: 'user', message: 'Cancel order ORD-1002' },
      { step_id: 5, timestamp: iso(11), source: 'agent', message: '', model_name: 'gemini', metrics: { prompt_tokens: 1140, completion_tokens: 62 },
        extra: { span: { agent: 'orders_agent' }, ...timing(11, 1) },
        tool_calls: [{ tool_call_id: 'c2', function_name: 'cancel_order', arguments: { order_id: 'ORD-1002' } }],
        observation: { results: [{ source_call_id: 'c2', content: '{"error": "OrderNotCancellable"}', extra: { is_error: true, ...timing(12, 0.6) } }] } },
      { step_id: 6, timestamp: iso(13), source: 'agent', message: 'I could not cancel it.', model_name: 'gemini', metrics: { prompt_tokens: 1260, completion_tokens: 150 },
        extra: { span: { agent: 'orders_agent' }, ...timing(13, 1.4) } },
    ],
  });
}

/** One agent, one turn, run in order with one failing test step: the shape of a coding harness. */
export function harnessRun(): AtifModel {
  const step = (id: number, over: Obj) => ({ step_id: id, timestamp: iso(id * 2), source: 'agent', message: '', model_name: 'gemini', metrics: { prompt_tokens: 100 * id, completion_tokens: 10 }, ...over });
  const call = (id: string, name: string, args: Obj, content: string, isError = false) => ({
    tool_calls: [{ tool_call_id: id, function_name: name, arguments: args }],
    observation: { results: [{ source_call_id: id, content, ...(isError ? { extra: { is_error: true } } : {}) }] },
  });
  return model({
    steps: [
      { step_id: 1, timestamp: iso(2), source: 'user', message: 'Fix the parser and run the tests.' },
      step(2, { message: 'Let me read the parser.', ...call('a', 'read', { path: '/work/parse.py' }, 'def parse(): ...') }),
      step(3, { message: 'Now the fix.', ...call('b', 'edit', { path: '/work/parse.py' }, 'ok') }),
      step(4, { message: 'Run the tests.', ...call('c', 'bash', { command: 'cd /work && pytest -q' }, '1 failed, 12 passed in 2.41s', true) }),
      step(5, { message: 'The tests still fail.' }),
    ],
  });
}

/** A workflow: refund_workflow runs triage, then billing and notify in parallel. */
export function workflowRun(): AtifModel {
  const node = (path: string, name: string) => ({ node: name, node_path: path, node_run: 1 });
  return model({
    steps: [
      { step_id: 1, timestamp: iso(0), source: 'user', message: 'Refund ORD-2044' },
      { step_id: 2, timestamp: iso(1), source: 'agent', message: 'damaged', model_name: 'gemini', extra: { ...node('refund_workflow@1/triage@1', 'triage'), ...timing(1, 2) } },
      { step_id: 3, timestamp: iso(3), source: 'agent', message: 'route', extra: { ...node('refund_workflow@1/route@1', 'route'), route: { from: 'route', to: ['billing', 'notify'] }, ...timing(3, 0.25) } },
      { step_id: 4, timestamp: iso(4), source: 'agent', message: 'refunding', model_name: 'gemini', extra: { ...node('refund_workflow@1/billing@1', 'billing'), ...timing(4, 4) } },
      { step_id: 5, timestamp: iso(5), source: 'agent', message: 'emailing', model_name: 'gemini', extra: { ...node('refund_workflow@1/notify@1', 'notify'), ...timing(5, 4) } },
    ],
  });
}

/**
 * Two turns with every fact the restored features read: a reply cut at MAX_TOKENS (a warning) that wrote state and handed
 * over, a worker's lookup (denied by a gate, confirmed, long-running, with a declaration and effects, escalated), a
 * blocked call (an error), an untimed reply, and a second turn. `request_shared` holds the system text and the tool
 * declaration the calls point at.
 */
export function richRun(): AtifModel {
  const req = { system_ref: 's1', tools_ref: 't1', config: { temperature: 0.2, max_output_tokens: 256 } };
  return model({
    extra: {
      request_shared: {
        system: { s1: 'Be brief.' },
        tools: { t1: [{ name: 'lookup', description: 'Look a record up.', parameters: { type: 'object', properties: { q: { type: 'string' } } } }] },
      },
    },
    steps: [
      { step_id: 1, timestamp: iso(0), source: 'user', message: 'Find record 7' },
      { step_id: 2, timestamp: iso(1), source: 'agent', message: 'Let me look', model_name: 'gemini', reasoning_content: 'I should search first.', metrics: { prompt_tokens: 100, completion_tokens: 20, extra: { reasoning_tokens: 7 } },
        extra: { span: { agent: 'router' }, finish_reason: 'MAX_TOKENS', stop_reason: 'max_tokens', state_delta: { plan: 'search' }, transfer: { from: 'router', to: 'worker' }, request: req, ...timing(1, 1) } },
      { step_id: 3, timestamp: iso(3), source: 'agent', message: '', model_name: 'gemini', metrics: { prompt_tokens: 200, completion_tokens: 10 },
        extra: { span: { agent: 'worker', spanId: 'span-3' }, request: req, confirmation: { tool: 'lookup' }, long_running: ['lookup'], escalate: true, gate: { status: 'denied', tool: 'lookup', by: 'u1' }, ...timing(3, 1) },
        tool_calls: [{ tool_call_id: 'c1', function_name: 'lookup', arguments: { q: '7' } }],
        observation: { results: [{ source_call_id: 'c1', content: '{"id":7}', extra: { effects: { state_delta: { found: true }, transfer_to: 'router' }, span_id: 'tool-span-1', ...timing(4.1, 0.3) } }] } },
      { step_id: 4, timestamp: iso(5), source: 'agent', message: 'Blocked.', model_name: 'gemini', metrics: { prompt_tokens: 300, completion_tokens: 5 },
        extra: { span: { agent: 'worker' }, error: 'SAFETY: blocked by policy', finish_reason: 'SAFETY', stop_reason: 'safety', request: req, ...timing(5, 1) } },
      { step_id: 5, timestamp: iso(8), source: 'agent', message: 'Done.', model_name: 'gemini', extra: { span: { agent: 'worker' } } },
      { step_id: 6, timestamp: iso(12), source: 'user', message: 'Thanks' },
      { step_id: 7, timestamp: iso(13), source: 'agent', message: 'You are welcome.', model_name: 'gemini', metrics: { prompt_tokens: 400, completion_tokens: 6 }, extra: { span: { agent: 'worker' }, ...timing(13, 1) } },
    ],
  });
}

/** A long run: `n` user-and-model pairs, one turn each, for the performance guards. */
export function manyRun(n: number): AtifModel {
  const steps = Array.from({ length: n }, (_, k) => [
    { step_id: 2 * k + 1, timestamp: iso(k * 2), source: 'user', message: `Ask ${k}` },
    { step_id: 2 * k + 2, timestamp: iso(k * 2 + 1), source: 'agent', message: `Answer ${k}`, model_name: 'gemini', metrics: { prompt_tokens: 100 + k, completion_tokens: 10 }, extra: { span: { agent: 'a' }, ...timing(k * 2 + 1, 1) } },
  ]).flat();
  return model({ steps });
}
