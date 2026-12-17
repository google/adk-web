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

// The Graph tab's model: every tool its own node beside its agent, sub-agents in the row below, and the path a
// run took read from the trace.
import { describe, expect, it } from 'vitest';
import type { AdkEvent, AdkGraphAgent, AdkSpan } from '../../../../platform/core/adkTypes.ts';
import { buildTraceRuns } from '../../../traces/thread.ts';
import { archetypeById, archetypesFor, registerArchetype } from '../../../../archetypes/registry.ts';
import { analyze } from '../../../traces/atif/analyze.ts';
import { eventsToAtif } from '../../../../platform/traces/coreSources.ts';
import { spansToAtif } from '../../../../platform/traces/spansToAtif.ts';
import {
  AGENT_H,
  AGENT_W,
  agentNodeId,
  graphPath,
  graphPathFromAtif,
  isToolNode,
  layoutGraph,
  runPath,
  stepsByNode,
  toolNodeId,
  type GraphNode,
} from '../graphModel.ts';
import { BILLING_TRACE, SUPPORT_TRACE } from './graphTraceFixtures.ts';

/** Tool nodes carry no archetype badge; every other node kind may. */
const badgeOf = (n: GraphNode) => (isToolNode(n) ? undefined : n.archetypeBadge);
/** What module a node resolved to and the box it draws in; null for a tool. */
const drawnAs = (n: GraphNode) => (isToolNode(n) ? null : `${n.module.id}/${n.view.shape}`);

/** Lays out `root` for `app` (its name by default), with the app's facts and this graph. */
const layout = (root: AdkGraphAgent, app = root.name) => layoutGraph(root, archetypesFor(app, { name: app, root_agent: root }));

const BILLING: AdkGraphAgent = {
  name: 'billing_assistant',
  tools: [{ name: 'lookup_invoice' }, { name: 'list_recent_charges' }],
};
const SUPPORT: AdkGraphAgent = {
  name: 'support_agent',
  tools: [{ name: 'lookup_order' }, { name: 'create_ticket' }, { name: 'transfer_to_agent' }],
  sub_agents: [{ name: 'refunds_agent', tools: [{ name: 'lookup_order' }, { name: 'check_return_eligibility' }, { name: 'transfer_to_agent' }] }],
};

describe('layoutGraph', () => {
  it('draws billing_assistant as an agent and two tool nodes stacked to its right', () => {
    const { nodes, width, height } = layout(BILLING);
    expect(nodes.map((n) => [n.kind, n.id])).toEqual([
      ['llm-agent', agentNodeId('billing_assistant')],
      ['tool', toolNodeId('billing_assistant', 'lookup_invoice')],
      ['tool', toolNodeId('billing_assistant', 'list_recent_charges')],
    ]);
    const [agent, invoice, charges] = nodes;
    expect(agent).toMatchObject({ x: 0, y: 0, w: AGENT_W, h: AGENT_H });
    // One column right of the card, linked to it, the second under the first.
    expect(invoice.x).toBeGreaterThan(agent.x + agent.w);
    expect(charges.x).toBe(invoice.x);
    expect(charges.y).toBeGreaterThan(invoice.y + invoice.h - 1);
    expect(invoice.parentId).toBe(agent.id);
    // The column fits the longest name without truncating, and the cluster sets the stage.
    expect(charges.w).toBeGreaterThanOrEqual(19 * 8);
    expect(width).toBe(charges.x + charges.w);
    expect(height).toBe(AGENT_H);
  });

  it('puts sub-agents in the row under their agent, each with its own tools, and hides the transfer tool', () => {
    const { nodes } = layout(SUPPORT);
    const ids = nodes.map((n) => n.id);
    expect(ids).toContain(agentNodeId('refunds_agent'));
    // The same tool name under two agents is two nodes.
    expect(ids).toContain(toolNodeId('support_agent', 'lookup_order'));
    expect(ids).toContain(toolNodeId('refunds_agent', 'lookup_order'));
    expect(ids.some((id) => id.includes('transfer_to_agent'))).toBe(false);
    const root = nodes.find((n) => n.id === agentNodeId('support_agent'))!;
    const refunds = nodes.find((n) => n.id === agentNodeId('refunds_agent'))!;
    expect(refunds).toMatchObject({ kind: 'agent', depth: 1, parentId: root.id });
    expect(refunds.y).toBeGreaterThan(root.y + root.h);
    // Nothing overlaps.
    for (const a of nodes)
      for (const b of nodes)
        if (a !== b) expect(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y, `${a.id} × ${b.id}`).toBe(true);
  });
});

describe('the path a run took', () => {
  it('reads billing_assistant → list_recent_charges from "Show my charges from the last month"', () => {
    const path = graphPath(BILLING_TRACE, null)!;
    expect(path.steps.map((s) => [s.kind, s.name])).toEqual([
      ['agent', 'billing_assistant'],
      ['tool', 'list_recent_charges'],
    ]);
    const call = path.steps[1];
    expect(call).toMatchObject({ nodeId: toolNodeId('billing_assistant', 'list_recent_charges'), status: 'success', args: {} });
    expect((call as { result: { charges: unknown[] } }).result.charges).toHaveLength(4);
    // Each node's step numbers, for its marker; lookup_invoice was never called.
    const steps = stepsByNode(path);
    expect(steps.get(agentNodeId('billing_assistant'))).toEqual([1]);
    expect(steps.get(toolNodeId('billing_assistant', 'list_recent_charges'))).toEqual([2]);
    expect(steps.has(toolNodeId('billing_assistant', 'lookup_invoice'))).toBe(false);
  });

  it('follows support_agent’s transfer to refunds_agent and its two calls, in call order, without the merged span', () => {
    const path = graphPath(SUPPORT_TRACE, null)!;
    expect(path.steps.map((s) => s.nodeId)).toEqual([
      agentNodeId('support_agent'),
      agentNodeId('refunds_agent'),
      toolNodeId('refunds_agent', 'check_return_eligibility'),
      toolNodeId('refunds_agent', 'lookup_order'),
    ]);
    expect(path.steps[2]).toMatchObject({ args: { order_id: 'A1001' }, status: 'success' });
  });

  it('marks a failed call, finds the owner from the agent span above, and picks the run asked for', () => {
    const span = (id: string, name: string, parent: string | null, start: number, attributes: Record<string, unknown> = {}): AdkSpan => ({
      name,
      span_id: id,
      trace_id: 't2',
      parent_span_id: parent,
      start_time: start,
      end_time: start + 10,
      attributes,
    });
    const second = [
      span('a', 'invoke_agent billing_assistant', null, 1, { 'gcp.vertex.agent.invocation_id': 'e-2' }),
      span('b', 'execute_tool lookup_invoice', 'a', 2, { 'gcp.vertex.agent.tool_response': '{"error": "Invoice not found"}' }),
    ];
    const path = runPath(buildTraceRuns(second)[0]);
    expect(path.steps[1]).toMatchObject({ nodeId: toolNodeId('billing_assistant', 'lookup_invoice'), status: 'error' });

    const both = [...BILLING_TRACE, ...second.map((s) => ({ ...s, start_time: 9e18, end_time: 9e18 + 10 }))];
    expect(graphPath(both, null)!.invocationId).toBe('e-2');
    const first = graphPath(both, BILLING_TRACE.find((s) => s.attributes['gcp.vertex.agent.invocation_id'])!.attributes['gcp.vertex.agent.invocation_id'] as string)!;
    expect(first.steps).toHaveLength(2);
    expect(graphPath([], null)).toBeNull();
  });
});

describe('graphPathFromAtif', () => {
  const analyzeDoc = (doc: Record<string, unknown>) => {
    const res = analyze(doc);
    if (!res.ok) throw new Error('error' in res ? res.error : 'analyze failed');
    return res.model;
  };

  it('matches runPath on BILLING_TRACE and SUPPORT_TRACE converted through adkSpansToAtif', () => {
    const billingModel = analyzeDoc(spansToAtif(BILLING_TRACE, { app: 'billing_assistant', sessionId: 's1' }));
    const billingPath = graphPathFromAtif(billingModel, null)!;
    expect(billingPath.steps.map((s) => [s.kind, s.nodeId])).toEqual([
      ['agent', agentNodeId('billing_assistant')],
      ['tool', toolNodeId('billing_assistant', 'list_recent_charges')],
    ]);
    expect(billingPath.steps[1]).toMatchObject({ status: 'success', args: {} });
    expect((billingPath.steps[1] as { result: { charges: unknown[] } }).result.charges).toHaveLength(4);

    const supportModel = analyzeDoc(spansToAtif(SUPPORT_TRACE, { app: 'support_agent', sessionId: 's2' }));
    const supportPath = graphPathFromAtif(supportModel, null)!;
    expect(supportPath.steps.map((s) => s.nodeId)).toEqual([
      agentNodeId('support_agent'),
      agentNodeId('refunds_agent'),
      toolNodeId('refunds_agent', 'check_return_eligibility'),
      toolNodeId('refunds_agent', 'lookup_order'),
    ]);
    expect(supportPath.steps[2]).toMatchObject({ args: { order_id: 'A1001' }, status: 'success' });
  });

  it('derives paths from events-only ATIF across turns, transfers, re-entry, and tool errors', () => {
    const events: AdkEvent[] = [
      { id: 'u1', author: 'user', invocationId: 'inv-1', timestamp: 1, content: { role: 'user', parts: [{ text: 'Check order 1' }] } },
      {
        id: 'a1',
        author: 'support_router',
        invocationId: 'inv-1',
        timestamp: 2,
        content: { role: 'model', parts: [{ functionCall: { id: 'c1', name: 'transfer_to_agent', args: { agent_name: 'orders_agent' } } }] },
      },
      {
        id: 't1',
        author: 'support_router',
        invocationId: 'inv-1',
        timestamp: 2.5,
        actions: { transferToAgent: 'orders_agent' },
        content: { role: 'user', parts: [{ functionResponse: { id: 'c1', name: 'transfer_to_agent', response: {} } }] },
      },
      {
        id: 'a2',
        author: 'orders_agent',
        invocationId: 'inv-1',
        timestamp: 3,
        content: { role: 'model', parts: [{ functionCall: { id: 'c2', name: 'lookup_order', args: { order_id: '1' } } }] },
      },
      {
        id: 't2',
        author: 'orders_agent',
        invocationId: 'inv-1',
        timestamp: 3.5,
        content: { role: 'user', parts: [{ functionResponse: { id: 'c2', name: 'lookup_order', response: { error: 'not found' } } }] },
      },
      {
        id: 'a3',
        author: 'support_router',
        invocationId: 'inv-1',
        timestamp: 4,
        content: { role: 'model', parts: [{ text: 'Order 1 was not found.' }] },
      },
      // Second turn in the same session.
      { id: 'u2', author: 'user', invocationId: 'inv-2', timestamp: 10, content: { role: 'user', parts: [{ text: 'Policy?' }] } },
      {
        id: 'a4',
        author: 'support_router',
        invocationId: 'inv-2',
        timestamp: 11,
        content: { role: 'model', parts: [{ functionCall: { id: 'c3', name: 'policy_lookup', args: { topic: 'refunds' } } }] },
      },
      {
        id: 't3',
        author: 'support_router',
        invocationId: 'inv-2',
        timestamp: 11.5,
        content: { role: 'user', parts: [{ functionResponse: { id: 'c3', name: 'policy_lookup', response: { days: 30 } } }] },
      },
      { id: 'a5', author: 'support_router', invocationId: 'inv-2', timestamp: 12, content: { role: 'model', parts: [{ text: '30 days.' }] } },
    ];
    const model = analyzeDoc(eventsToAtif(events, { app: 'support_router', sessionId: 's-events' }));

    // Defaults to latest invocation.
    const latest = graphPathFromAtif(model, null)!;
    expect(latest.invocationId).toBe('inv-2');
    expect(latest.steps.map((s) => s.nodeId)).toEqual([
      agentNodeId('support_router'),
      toolNodeId('support_router', 'policy_lookup'),
    ]);
    expect(latest.steps[1]).toMatchObject({ status: 'success', args: { topic: 'refunds' }, result: { days: 30 } });

    // Picking an earlier invocation follows transfers, tool failure, and re-entry.
    const first = graphPathFromAtif(model, 'inv-1')!;
    expect(first.invocationId).toBe('inv-1');
    expect(first.steps.map((s) => s.nodeId)).toEqual([
      agentNodeId('support_router'),
      agentNodeId('orders_agent'),
      toolNodeId('orders_agent', 'lookup_order'),
      agentNodeId('support_router'),
    ]);
    expect(first.steps[2]).toMatchObject({ status: 'error', result: { error: 'not found' } });
    expect(stepsByNode(first).get(agentNodeId('support_router'))).toEqual([1, 4]);
  });

  it('skips AgentTool child steps so only the parent agent tool node appears on the path', () => {
    const model = analyzeDoc({
      schema_version: 'ATIF-v1.8',
      session_id: 's-agent-tool',
      agent: { name: 'support_router' },
      steps: [
        {
          step_id: 1,
          source: 'agent',
          message: '',
          tool_calls: [{ tool_call_id: 'call-policy', function_name: 'policy_lookup', arguments: { q: 'refunds' } }],
          observation: { results: [{ source_call_id: 'call-policy', content: '{"days":30}' }] },
          extra: { invocation_id: 'inv-1', span: { spanId: 'sp-1', agent: 'support_router' } },
        },
        {
          step_id: 2,
          source: 'agent',
          message: '30 days',
          extra: {
            invocation_id: 'inv-1',
            agent_tool: { parent_call_id: 'call-policy' },
            span: { spanId: 'sp-child', agent: 'policy_lookup' },
          },
        },
      ],
    });
    const path = graphPathFromAtif(model, 'inv-1')!;
    expect(path.steps.map((s) => s.nodeId)).toEqual([
      agentNodeId('support_router'),
      toolNodeId('support_router', 'policy_lookup'),
    ]);
  });

  it('reads ATIF 2.0 workflow nodes (node / node_path), errored actions, and single-agent fallbacks', () => {
    const atif2 = analyzeDoc({
      schema_version: 'ATIF-v2.0',
      session_id: 's-wf',
      agent: { name: 'order_workflow' },
      steps: [
        {
          step_id: 1,
          source: 'agent',
          content: [{ type: 'text', text: 'classified' }],
          extensions: { 'com.google.adk': { invocation_id: 'inv-wf', node: 'intake_classifier' } },
        },
        {
          step_id: 2,
          source: 'agent',
          content: [{ type: 'text', text: '' }],
          actions: [
            {
              action_id: 'act-1',
              name: 'fetch_order',
              arguments: { id: 'O-9' },
              output: [{ type: 'text', text: '{"error":"timeout"}' }],
              errored: true,
            },
          ],
          extensions: { 'com.google.adk': { invocation_id: 'inv-wf', node_path: 'order_workflow@1/order_lookup@1' } },
        },
      ],
    });
    const wfPath = graphPathFromAtif(atif2, null)!;
    expect(wfPath.steps.map((s) => s.nodeId)).toEqual([
      agentNodeId('intake_classifier'),
      agentNodeId('order_lookup'),
      toolNodeId('order_lookup', 'fetch_order'),
    ]);
    expect(wfPath.steps[2]).toMatchObject({ status: 'error', args: { id: 'O-9' } });

    // Single-agent ATIF without per-step span.agent falls back to summary.agentName.
    const generic = analyzeDoc({
      schema_version: 'ATIF-v1.8',
      session_id: 's-generic',
      agent: { name: 'solo_agent' },
      steps: [
        { step_id: 1, source: 'user', message: 'Hi' },
        {
          step_id: 2,
          source: 'agent',
          message: 'Done',
          tool_calls: [{ tool_call_id: 'c1', function_name: 'search', arguments: { q: 'x' } }],
          observation: { results: [{ source_call_id: 'c1', content: '{"ok":true}' }] },
        },
      ],
    });
    expect(graphPathFromAtif(generic, null)!.steps.map((s) => s.nodeId)).toEqual([
      agentNodeId('solo_agent'),
      toolNodeId('solo_agent', 'search'),
    ]);

    const userOnly = analyzeDoc({
      schema_version: 'ATIF-v1.8',
      session_id: 's-empty',
      agent: { name: 'solo_agent' },
      steps: [{ step_id: 1, source: 'user', message: 'Hi' }],
    });
    expect(graphPathFromAtif(userOnly, null)).toBeNull();
    expect(graphPathFromAtif(null, null)).toBeNull();
  });

  it('keeps sibling Cloud Trace tool steps that omit extra.invocation_id across all 4 runs of session 6895498765990363136', () => {
    // Minimized from live Cloud Trace session 6895498765990363136 on acc-trace-demo-agent (dev):
    // execute_tool steps carry extra.span.agent without extra.invocation_id, and step 1 is invoke_workflow.
    const model = analyzeDoc({
      schema_version: 'ATIF-v1.8',
      session_id: '6895498765990363136',
      agent: { name: 'acc-trace-demo-agent', model_name: 'gemini-2.5-flash' },
      steps: [
        { step_id: 1, source: 'agent', message: '[invoke_workflow support_router: message content not captured in Cloud Trace]' },
        // Run 1: "hi there"
        { step_id: 2, source: 'user', message: 'hi there', extra: { invocation_id: 'inv-1' } },
        { step_id: 3, source: 'agent', message: 'Hello! How can I help you today?', extra: { invocation_id: 'inv-1', span: { agent: 'support_router' } } },
        // Run 2: "can you check on order xyz"
        { step_id: 5, source: 'user', message: 'can you check on order xyz', extra: { invocation_id: 'inv-2' } },
        { step_id: 6, source: 'agent', message: '', extra: { invocation_id: 'inv-2', span: { agent: 'support_router' } } },
        {
          step_id: 8,
          source: 'agent',
          message: 'Tool call: transfer_to_agent',
          tool_calls: [{ tool_call_id: 'tc-tr1', function_name: 'transfer_to_agent', arguments: { agent_name: 'orders_agent' } }],
          observation: { results: [{ source_call_id: 'tc-tr1', content: '{"result": null}' }] },
          extra: { span: { agent: 'support_router' } },
        },
        { step_id: 10, source: 'agent', message: '', extra: { invocation_id: 'inv-2', span: { agent: 'orders_agent' } } },
        {
          step_id: 12,
          source: 'agent',
          message: 'Tool call: lookup_order',
          tool_calls: [{ tool_call_id: 'tc-lo', function_name: 'lookup_order', arguments: { order_id: 'xyz' } }],
          observation: { results: [{ source_call_id: 'tc-lo', content: '{"status": "error", "error": "order xyz not found"}', extra: { error: 'TOOL_ERROR' } }] },
          extra: { span: { agent: 'orders_agent' } },
        },
        {
          step_id: 13,
          source: 'agent',
          message: 'Tool call: get_shipment',
          tool_calls: [{ tool_call_id: 'tc-gs', function_name: 'get_shipment', arguments: { order_id: 'xyz' } }],
          observation: { results: [{ source_call_id: 'tc-gs', content: '{"order_id": "xyz", "carrier": "UPS"}' }] },
          extra: { span: { agent: 'orders_agent' } },
        },
        {
          step_id: 14,
          source: 'agent',
          message: 'Tool call: (merged tools)',
          tool_calls: [{ tool_call_id: 'tc-m', function_name: '(merged tools)', arguments: { raw: 'N/A' } }],
          observation: { results: [{ source_call_id: 'tc-m', content: '[]' }] },
          extra: { span: { agent: 'orders_agent' } },
        },
        { step_id: 16, source: 'agent', message: "The order 'xyz' could not be found.", extra: { invocation_id: 'inv-2', span: { agent: 'orders_agent' } } },
        // Run 3: "can you refund bill abc" (starts in orders_agent, peer-transfers to billing_agent)
        { step_id: 18, source: 'user', message: 'can you refund bill abc', extra: { invocation_id: 'inv-3' } },
        { step_id: 19, source: 'agent', message: '', extra: { invocation_id: 'inv-3', span: { agent: 'orders_agent' } } },
        {
          step_id: 21,
          source: 'agent',
          message: 'Tool call: transfer_to_agent',
          tool_calls: [{ tool_call_id: 'tc-tr2', function_name: 'transfer_to_agent', arguments: { agent_name: 'billing_agent' } }],
          observation: { results: [{ source_call_id: 'tc-tr2', content: '{"result": null}' }] },
          extra: { span: { agent: 'orders_agent' } },
        },
        { step_id: 23, source: 'agent', message: 'What is the amount?', extra: { invocation_id: 'inv-3', span: { agent: 'billing_agent' } } },
        // Run 4: "100"
        { step_id: 25, source: 'user', message: '100', extra: { invocation_id: 'inv-4' } },
        { step_id: 26, source: 'agent', message: '', extra: { invocation_id: 'inv-4', span: { agent: 'billing_agent' } } },
        {
          step_id: 28,
          source: 'agent',
          message: 'Tool call: refund_charge',
          tool_calls: [{ tool_call_id: 'tc-rc', function_name: 'refund_charge', arguments: { charge_id: 'abc', amount: 100 } }],
          observation: { results: [{ source_call_id: 'tc-rc', content: '{"status": "refunded", "charge_id": "abc", "amount": 100}' }] },
          extra: { span: { agent: 'billing_agent' } },
        },
        { step_id: 30, source: 'agent', message: 'I have refunded 100 USD to bill abc.', extra: { invocation_id: 'inv-4', span: { agent: 'billing_agent' } } },
      ],
    });

    const run2 = graphPathFromAtif(model, 'inv-2')!;
    expect(run2.steps.map((s) => s.nodeId)).toEqual([
      agentNodeId('support_router'),
      agentNodeId('orders_agent'),
      toolNodeId('orders_agent', 'lookup_order'),
      toolNodeId('orders_agent', 'get_shipment'),
    ]);
    expect(run2.steps[2]).toMatchObject({ status: 'error' });
    expect(run2.steps[3]).toMatchObject({ status: 'success' });

    const run3 = graphPathFromAtif(model, 'inv-3')!;
    expect(run3.steps.map((s) => s.nodeId)).toEqual([
      agentNodeId('orders_agent'),
      agentNodeId('billing_agent'),
    ]);

    const run4 = graphPathFromAtif(model, 'inv-4')!;
    expect(run4.steps.map((s) => s.nodeId)).toEqual([
      agentNodeId('billing_agent'),
      toolNodeId('billing_agent', 'refund_charge'),
    ]);
    expect(run4.steps[1]).toMatchObject({ status: 'success', args: { charge_id: 'abc', amount: 100 } });
  });

  it('highlights conditional ADK 2.x workflow branches from both Hub ATIF and raw AdkEvent streams', () => {
    // Case 1: Hub ATIF where span.agent on final AGENT_RESPONSE is the workflow root name,
    // alongside NODE_OUTPUT steps folded for function nodes.
    const hubAtif = analyzeDoc({
      schema_version: 'ATIF-v2.0',
      session_id: 's-branch',
      agent: { name: 'graph_workflow_demo' },
      steps: [
        {
          step_id: 1,
          source: 'user',
          content: [{ type: 'text', text: 'simple status ping' }],
          extensions: { 'com.google.adk': { invocation_id: 'inv-fast' } },
        },
        {
          step_id: 2,
          source: 'agent',
          content: [{ type: 'text', text: 'fast' }],
          extensions: {
            'com.google.adk': {
              invocation_id: 'inv-fast',
              span: { agent: 'classify_input' },
              node: 'classify_input',
              node_path: 'graph_workflow_demo@1/classify_input@1',
              node_run: 1,
              route: { from: 'classify_input', to: 'quick_formatter' },
            },
          },
        },
        {
          step_id: 3,
          source: 'agent',
          content: [{ type: 'text', text: 'formatted: ok' }],
          extensions: {
            'com.google.adk': {
              invocation_id: 'inv-fast',
              span: { agent: 'graph_workflow_demo' },
              node: 'quick_formatter',
              node_path: 'graph_workflow_demo@1/quick_formatter@1',
              node_run: 1,
            },
          },
        },
        {
          step_id: 4,
          source: 'agent',
          content: [{ type: 'text', text: 'Fast summary ready.' }],
          extensions: {
            'com.google.adk': {
              invocation_id: 'inv-fast',
              span: { agent: 'graph_workflow_demo' },
              node: 'finalize_output',
              node_path: 'graph_workflow_demo@1/finalize_output@1',
              node_run: 1,
            },
          },
        },
      ],
    });
    const fastPath = graphPathFromAtif(hubAtif, 'inv-fast')!;
    expect(fastPath.steps.map((s) => s.nodeId)).toEqual([
      agentNodeId('classify_input'),
      agentNodeId('quick_formatter'),
      agentNodeId('finalize_output'),
    ]);
    expect([...stepsByNode(fastPath).keys()]).toEqual([
      agentNodeId('classify_input'),
      agentNodeId('quick_formatter'),
      agentNodeId('finalize_output'),
    ]);

    // Native ATIF 2.0 eval trajectory using step.agent_name (without span.agent) resolves per-agent graph path.
    const nativeMultiAtif = analyzeDoc({
      schema_version: 'ATIF-v2.0',
      schema_kind: 'trajectory',
      session_id: 's-eval-path',
      trajectory_id: 't-eval-path',
      agent: { name: 'coordinator' },
      steps: [
        {
          step_id: 1,
          source: 'user',
          content: [{ type: 'text', text: 'Check and book' }],
          extensions: { 'com.google.agent-eval': { invocation_id: 'inv-eval' } },
        },
        {
          step_id: 2,
          source: 'agent',
          agent_name: 'weather_agent',
          content: [{ type: 'text', text: '18C' }],
          extensions: { 'com.google.agent-eval': { invocation_id: 'inv-eval' } },
        },
        {
          step_id: 3,
          source: 'agent',
          agent_name: 'booking_agent',
          content: [{ type: 'text', text: 'Booked' }],
          extensions: { 'com.google.agent-eval': { invocation_id: 'inv-eval' } },
        },
      ],
    });
    const evalPath = graphPathFromAtif(nativeMultiAtif, 'inv-eval')!;
    expect(evalPath.steps.map((s) => s.nodeId)).toEqual([
      agentNodeId('weather_agent'),
      agentNodeId('booking_agent'),
    ]);

    // Case 2: Raw AdkEvent[] from review branch with empty content on intermediate @node events.
    const reviewEvents: AdkEvent[] = [
      { id: 'u1', invocationId: 'inv-rev', author: 'user', content: { parts: [{ text: 'deep review' }] } },
      {
        id: 'e1',
        invocationId: 'inv-rev',
        author: 'graph_workflow_demo',
        output: 'review',
        nodeInfo: { path: 'graph_workflow_demo@1/classify_input@1' },
        actions: { route: 'review_agent' },
      },
      {
        id: 'e2',
        invocationId: 'inv-rev',
        author: 'review_agent',
        nodeInfo: { path: 'graph_workflow_demo@1/review_agent@1' },
        content: { parts: [{ text: 'Detailed analysis.' }] },
      },
      {
        id: 'e3',
        invocationId: 'inv-rev',
        author: 'graph_workflow_demo',
        output: 'Review complete.',
        nodeInfo: { path: 'graph_workflow_demo@1/finalize_output@1' },
        content: { parts: [{ text: 'Review complete.' }] },
      },
    ];
    const fromEvents = analyze(eventsToAtif(reviewEvents, { app: 'graph_workflow_demo', sessionId: 's-rev' }));
    if (fromEvents.ok === false) throw new Error(fromEvents.error);
    expect(fromEvents.model.steps[1].extra?.route).toEqual({ from: 'classify_input', to: 'review_agent' });
    const revPath = graphPathFromAtif(fromEvents.model, 'inv-rev')!;
    expect(revPath.steps.map((s) => s.nodeId)).toEqual([
      agentNodeId('classify_input'),
      agentNodeId('review_agent'),
      agentNodeId('finalize_output'),
    ]);
    expect([...stepsByNode(revPath).keys()]).toEqual([
      agentNodeId('classify_input'),
      agentNodeId('review_agent'),
      agentNodeId('finalize_output'),
    ]);
  });
});

describe('layoutWorkflowGraph', () => {
  const ORDER_WORKFLOW: AdkGraphAgent = {
    name: 'order_workflow',
    description: 'Autonomous refund orchestration workflow with parallel order lookup, fraud verification, and policy review.',
    graph: {
      nodes: [
        { name: '__START__', type: 'start' },
        { name: 'intake_classifier', type: 'function' },
        { name: 'order_lookup', type: 'agent', description: 'Looks up customer orders and transaction line items.' },
        { name: 'fraud_check', type: 'function' },
        { name: 'join_verification', type: 'join' },
        { name: 'refund_policy_critic', type: 'agent', description: 'Evaluates refund exceptions against merchant policy.' },
        { name: 'issue_refund', type: 'function' },
      ],
      edges: [
        { from_node: '__START__', to_node: 'intake_classifier' },
        { from_node: 'intake_classifier', to_node: 'order_lookup' },
        { from_node: 'intake_classifier', to_node: 'fraud_check' },
        { from_node: 'order_lookup', to_node: 'join_verification' },
        { from_node: 'fraud_check', to_node: 'join_verification' },
        { from_node: 'join_verification', to_node: 'refund_policy_critic' },
        { from_node: 'refund_policy_critic', to_node: 'issue_refund' },
      ],
    },
  };

  const INCIDENT_RESPONDER: AdkGraphAgent = {
    name: 'incident_responder',
    description: 'Hybrid multi-agent workflow combining SLO telemetry, triage analyst, coding harness, and canary verification.',
    graph: {
      nodes: [
        { name: '__START__', type: 'start' },
        { name: 'check_slo_metrics', type: 'function' },
        { name: 'triage_analyst', type: 'agent', description: 'Analyzes error logs.' },
        {
          name: 'coding_assistant',
          type: 'agent',
          description: 'Harness node.',
          tools: [
            { name: 'bash', description: 'Run bash' },
            { name: 'read_file', description: 'Read file' },
            { name: 'edit_file', description: 'Edit file' },
          ],
        },
        { name: 'verify_rollout', type: 'function' },
      ],
      edges: [
        { from_node: '__START__', to_node: 'check_slo_metrics' },
        { from_node: 'check_slo_metrics', to_node: 'triage_analyst' },
        { from_node: 'triage_analyst', to_node: 'coding_assistant' },
        { from_node: 'coding_assistant', to_node: 'verify_rollout' },
      ],
    },
  };

  it('lays out order_workflow with parallel branches and join node centered below', () => {
    const placed = layout(ORDER_WORKFLOW);
    expect(placed.directed).toBe(true);
    expect(placed.nodes).toHaveLength(7);
    expect(placed.edges).toHaveLength(7);

    const start = placed.nodes.find((n) => n.kind === 'start')!;
    const classifier = placed.nodes.find((n) => n.name === 'intake_classifier')!;
    const orderLookup = placed.nodes.find((n) => n.name === 'order_lookup')!;
    const fraudCheck = placed.nodes.find((n) => n.name === 'fraud_check')!;
    const joinNode = placed.nodes.find((n) => n.name === 'join_verification')!;
    const critic = placed.nodes.find((n) => n.name === 'refund_policy_critic')!;
    const refund = placed.nodes.find((n) => n.name === 'issue_refund')!;

    // Directed top-to-bottom ranking
    expect(start.y).toBeLessThan(classifier.y);
    expect(classifier.y).toBeLessThan(orderLookup.y);
    expect(orderLookup.y).toBe(fraudCheck.y); // Parallel branches at same Y layer
    expect(orderLookup.x).not.toBe(fraudCheck.x); // Side-by-side
    expect(orderLookup.y).toBeLessThan(joinNode.y);
    expect(joinNode.y).toBeLessThan(critic.y);
    expect(critic.y).toBeLessThan(refund.y);

    // Badges and boxes from the module each node resolves to
    expect(drawnAs(start)).toBe('workflow/marker');
    expect(drawnAs(classifier)).toBe('workflow/step');
    expect(drawnAs(joinNode)).toBe('workflow/step');
    expect(drawnAs(orderLookup)).toBe('llm-agent/card');
    expect(badgeOf(start)).toBe('Start');
    expect(badgeOf(classifier)).toBe('FunctionNode');
    expect(badgeOf(orderLookup)).toBe('LlmAgent');
    expect(badgeOf(joinNode)).toBe('JoinNode');
    expect(badgeOf(refund)).toBe('FunctionNode');

    // Directed edges
    expect(placed.edges.every((e) => e.directed)).toBe(true);
  });

  const withTestHarness = <T,>(fn: () => T): T => {
    if (archetypeById('harness')) return fn();
    const unregister = registerArchetype({
      id: 'harness',
      label: 'Harness',
      claims: (n) => (n.kind === 'harness' ? 2 : false),
      build: { badge: () => 'Harness' },
    });
    try {
      return fn();
    } finally {
      unregister();
    }
  };

  it('lays out incident_responder with harness tools in a column to the right', () =>
    withTestHarness(() => {
      const placed = layout(INCIDENT_RESPONDER);
      expect(placed.directed).toBe(true);
      const codingNode = placed.nodes.find((n) => n.name === 'coding_assistant')!;
      expect(codingNode.kind).toBe('harness');
      expect(badgeOf(codingNode)).toBe('Harness');
      expect(drawnAs(codingNode)).toBe('harness/card');
      expect(drawnAs(placed.nodes.find((n) => n.name === 'triage_analyst')!)).toBe('llm-agent/card');

      const bashTool = placed.nodes.find((n) => n.name === 'bash')!;
      expect(bashTool.kind).toBe('tool');
      expect(bashTool.x).toBeGreaterThan(codingNode.x + codingNode.w);
    }));

  it('reads harness nodes from the facts, never from tool or node names', () =>
    withTestHarness(() => {
      // llm_assistant's facts say llm-agent: a bash tool doesn't make it a harness.
      const withBash: AdkGraphAgent = { name: 'llm_assistant', tools: [{ name: 'bash' }, { name: 'edit_file' }] };
      const [agent] = layout(withBash).nodes;
      expect([agent.kind, drawnAs(agent), badgeOf(agent)]).toEqual(['llm-agent', 'llm-agent/card', 'LlmAgent']);
      // incident_hybrid's facts name its coding_assistant node a harness.
      const hybrid: AdkGraphAgent = {
        name: 'incident_hybrid',
        graph: { nodes: [{ name: '__START__', type: 'start' }, { name: 'coding_assistant', type: 'agent' }], edges: [{ from_node: '__START__', to_node: 'coding_assistant' }] },
      };
      const harness = layout(hybrid).nodes.find((n) => n.name === 'coding_assistant')!;
      expect([harness.kind, drawnAs(harness), badgeOf(harness)]).toEqual(['harness', 'harness/card', 'Harness']);
    }));

  it('draws a kind no module claims through generic: a plain card with no badge; an agent with no facts as an LlmAgent', () => {
    const voice: AdkGraphAgent = { name: 'voice_concierge', description: 'Talks.', tools: [{ name: 'book_table' }] };
    const [agent, tool] = layout(voice).nodes;
    expect([agent.kind, drawnAs(agent), badgeOf(agent)]).toEqual(['live', 'generic/card', undefined]);
    expect(tool.kind).toBe('tool');
    // An agent with no facts at all (any agent made in adk web) resolves as ADK reports it, an `agent`: an
    // LlmAgent card with its badge, whatever its tools are called.
    const [unknown] = layout({ name: 'no_facts_agent', tools: [{ name: 'bash' }] }).nodes;
    expect([unknown.kind, drawnAs(unknown), badgeOf(unknown)]).toEqual(['agent', 'llm-agent/card', 'LlmAgent']);
  });
});
