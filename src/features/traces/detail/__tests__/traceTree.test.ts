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

// The Traces detail tree, from real ADK 2.11 captures (`acc-trace-demo-agent`, gemini-2.5-flash):
// session events from `GET /apps/{app}/users/{user}/sessions/{id}` and spans from
// `/dev/apps/{app}/debug/trace/session/{id}`. Nothing in a tree is invented.
import { describe, expect, it } from 'vitest';
import type { AdkEvent, AdkSpan } from '../../../../platform/core/adkTypes.ts';
import { analyze } from '../../atif/analyze.ts';
import { eventsToAtif } from '../../../../platform/traces/coreSources.ts';
import { buildTraceTree, normFromAdkSpans, normFromAtifExtra, previousLlmOf, treeFromEvents, type TraceNode, type TraceTree } from '../../../../platform/traces/traceTree.ts';
import healthySession from './fixtures/healthy_order_status/session.json';
import healthySpans from './fixtures/healthy_order_status/trace.json';
import policySession from './fixtures/policy_agent_tool/session.json';
import policySpans from './fixtures/policy_agent_tool/trace.json';
import refundSession from './fixtures/refund_tool_error/session.json';
import refundSpans from './fixtures/refund_tool_error/trace.json';
import creditSession from './fixtures/store_credit_confirmation/session.json';
import creditSpans from './fixtures/store_credit_confirmation/trace.json';
import escalateSession from './fixtures/escalation_long_running/session.json';
import escalateSpans from './fixtures/escalation_long_running/trace.json';
import maxSession from './fixtures/complaint_max_tokens/session.json';
import maxSpans from './fixtures/complaint_max_tokens/trace.json';

const events = (s: unknown) => (s as { events: AdkEvent[] }).events;
const spans = (t: unknown) => normFromAdkSpans(t as AdkSpan[]);
const fromFixture = (s: unknown, t: unknown) => buildTraceTree({ spans: spans(t), events: events(s) })!;

/** `depth kind name` per row, the way the tree layout draws it. */
const rows = (tree: TraceTree) => tree.nodes.map((n) => `${'  '.repeat(n.depth)}${n.kind} ${n.kind === 'turn' ? n.turnIndex : n.name}`);
const tools = (tree: TraceTree, name: string) => tree.nodes.filter((n) => n.kind === 'tool' && n.name === name);

describe('treeFromSpans (real captures)', () => {
  it('nests a transfer under turns and agents, with parallel tool calls overlapping in real time', () => {
    const tree = fromFixture(healthySession, healthySpans);
    expect(tree.source).toBe('spans');
    expect(rows(tree)).toEqual([
      'turn 1',
      '  agent support_router',
      '    llm gemini-2.5-flash',
      '    tool transfer_to_agent',
      '  agent orders_agent',
      '    llm gemini-2.5-flash',
      '    tool lookup_order',
      '    tool get_shipment',
      '    llm gemini-2.5-flash',
      'turn 2',
      '  agent orders_agent',
      '    llm gemini-2.5-flash',
      '    tool lookup_order',
      '    tool get_shipment',
      '    llm gemini-2.5-flash',
    ]);
    const turn1 = tree.nodes[0];
    expect(turn1.userText).toBe('Hi, where is my order ORD-1001?');
    expect(tree.nodes.every((n) => n.timing === 'measured')).toBe(true);
    // Real durations: lookup_order slept ~0.9s, get_shipment ~0.35s.
    const [lookup] = tools(tree, 'lookup_order');
    expect(lookup.endMs! - lookup.startMs!).toBeGreaterThan(850);
    // The transfer and the state write are on the tool calls that made them.
    expect(tools(tree, 'transfer_to_agent')[0].markers).toContainEqual({ kind: 'transfer', to: 'orders_agent' });
    expect(lookup.markers.some((m) => m.kind === 'state') || tools(tree, 'get_shipment')[0].markers.some((m) => m.kind === 'state')).toBe(true);
    expect(tree.problemIds).toEqual([]);
    expect(tree.agents).toEqual(['support_router', 'orders_agent']);
  });

  it('reads what the model saw: system instruction, tools offered, history, finish reason and token split', () => {
    const tree = fromFixture(healthySession, healthySpans);
    const call = tree.nodes.find((n) => n.kind === 'llm' && n.agent === 'orders_agent')!;
    expect(call.request?.systemInstruction).toContain('call BOTH lookup_order and get_shipment');
    expect(call.request?.tools.map((t) => t.name)).toEqual(expect.arrayContaining(['transfer_to_agent', 'lookup_order', 'get_shipment']));
    expect(call.request?.contents.length).toBeGreaterThan(0);
    expect(call.finishReason).toBe('STOP');
    expect(call.usage).toMatchObject({ prompt: 710, completion: 44, thoughts: 78 });
    expect(call.response?.parts.filter((p) => p.kind === 'call').map((p) => (p as { name: string }).name)).toEqual(['lookup_order', 'get_shipment']);
    // The declaration the model was given, not a guessed schema.
    expect(tools(tree, 'lookup_order')[0].declaration?.parameters).toBeTruthy();
    // The next call in the same agent sees what changed since this one.
    const next = tree.nodes.filter((n) => n.kind === 'llm' && n.agent === 'orders_agent')[1];
    expect(previousLlmOf(tree, next.id)?.id).toBe(call.id);
  });

  it('nests an AgentTool run under the tool call that started it', () => {
    const tree = fromFixture(policySession, policySpans);
    const tool = tools(tree, 'policy_lookup')[0];
    const inner = tree.nodes.filter((n) => n.parentId === tool.id);
    expect(inner.map((n) => `${n.kind} ${n.name}`)).toEqual(['agent policy_lookup']);
    expect(tools(tree, 'get_policy')[0].depth).toBe(tool.depth + 2);
  });

  it('flags a tool that reported an error and one that raised, and opens on the first', () => {
    const tree = fromFixture(refundSession, refundSpans);
    const problems = tree.problemIds.map((id) => tree.byId.get(id)!) as TraceNode[];
    expect(problems.length).toBeGreaterThanOrEqual(2);
    expect(problems.every((n) => n.kind === 'tool' || n.kind === 'turn')).toBe(true);
    expect(problems.some((n) => n.error?.code === 'RuntimeError')).toBe(true);
    expect(tree.firstProblemId).toBe(problems[0].id);
  });

  it('marks a confirmation request and a long-running call', () => {
    const credit = fromFixture(creditSession, creditSpans);
    expect(credit.nodes.some((n) => n.markers.some((m) => m.kind === 'confirmation'))).toBe(true);
    const escalate = fromFixture(escalateSession, escalateSpans);
    expect(escalate.nodes.some((n) => n.markers.some((m) => m.kind === 'longRunning'))).toBe(true);
  });

  it('marks a reply cut at MAX_TOKENS as a warning, not a failure', () => {
    const tree = fromFixture(maxSession, maxSpans);
    const cut = tree.nodes.find((n) => n.finishReason === 'MAX_TOKENS')!;
    expect(cut.warning).toBe(true);
    expect(tree.firstProblemId).toBe(cut.id);
    expect(tree.totals.errors).toBe(0);
  });
});

describe('treeFromEvents (spans gone)', () => {
  it('keeps turns, agents, parallel calls and state from events alone, with times marked estimated', () => {
    const tree = treeFromEvents(events(healthySession));
    expect(tree.source).toBe('events');
    expect(rows(tree).slice(0, 8)).toEqual([
      'turn 1',
      '  agent support_router',
      '    llm gemini-2.5-flash',
      '    tool transfer_to_agent',
      '  agent orders_agent',
      '    llm gemini-2.5-flash',
      '    tool lookup_order',
      '    tool get_shipment',
    ]);
    expect(tree.nodes.filter((n) => n.kind !== 'turn').every((n) => n.timing !== 'measured')).toBe(true);
    const call = tree.nodes.find((n) => n.kind === 'llm' && n.agent === 'orders_agent')!;
    expect(call.request).toBeUndefined(); // events don't carry the request: "Not recorded", never rebuilt
    expect(call.finishReason).toBe('STOP');
  });
});

describe('treeFromAtif and hub spans', () => {
  it('falls back to ATIF steps with no times invented', () => {
    const res = analyze(eventsToAtif(events(healthySession), { app: 'acc_trace_demo', sessionId: 's' }));
    if (!res.ok) throw new Error('unreadable ATIF');
    const tree = buildTraceTree({ atif: res.model })!;
    expect(tree.source).toBe('steps');
    expect(tree.nodes.filter((n) => n.kind === 'tool').every((n) => n.timing === 'none' && n.startMs === null)).toBe(true);
  });

  it('reads the spans a hub keeps beside a deployed trace', () => {
    const extra = (healthySpans as unknown as AdkSpan[]).map((s) => ({
      span_id: s.span_id,
      parent_span_id: s.parent_span_id,
      name: s.name,
      start_time: new Date(s.start_time / 1e6).toISOString(),
      end_time: new Date(s.end_time / 1e6).toISOString(),
      attributes: s.attributes,
    }));
    const norm = normFromAtifExtra({ steps: [], extra: { spans: extra } })!;
    expect(norm).toHaveLength(extra.length);
    expect(rows(buildTraceTree({ spans: norm })!)[1]).toBe('  agent support_router');
  });
});
