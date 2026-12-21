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

import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, renderHook, waitFor } from '@testing-library/react';
import { QueryClient } from '@tanstack/react-query';
import { createFakeHubClient } from '../../../../hub/testing/index.ts';
import type { AdkEvent } from '../../../../platform/core/adkTypes.ts';
import { agentNodeId, toolNodeId } from '../../../inspector/graph/graphModel.ts';
import { BILLING_TRACE } from '../../../inspector/graph/__tests__/graphTraceFixtures.ts';
import { analyze } from '../../../traces/atif/analyze.ts';
import healthyOrderSession from '../../../traces/detail/__tests__/fixtures/healthy_order_status/session.json';
import policyToolSession from '../../../traces/detail/__tests__/fixtures/policy_agent_tool/session.json';
import type { DeployedTrace } from '../../useDeployedTrace.ts';
import { useCanvasTrajectory } from '../useCanvasTrajectory.ts';

import { HubError, type HubClient, PlatformQueryProvider } from '../../../../platform/query/index.ts';

let testHubClient: HubClient | undefined;
const wrapper = ({ children }: { children: React.ReactNode }) => (
  <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</PlatformQueryProvider>
);

const runtimeWith = (loadSpans: () => Promise<unknown>): HubClient['runtime'] => {
  const base = createFakeHubClient();
  return (target) => ({
    ...base.runtime(target),
    request: (async (path: string) => {
      if (path.startsWith('/debug/trace/session/')) return loadSpans();
      throw new HubError('not available', 503, 'not_available');
    }) as ReturnType<HubClient['runtime']>['request'],
  });
};

afterEach(() => {
  cleanup();
  testHubClient = undefined;
});

describe('useCanvasTrajectory (#1235)', () => {
  it('uses hub env=local ATIF 2.0 when available and derives the graph path without OTel spans', async () => {
    const getTrace = vi.fn(async () => ({
      schema_version: 'ATIF-v2.0',
      session_id: 's-local',
      agent: { name: 'support_router' },
      steps: [
        {
          step_id: 1,
          source: 'user',
          content: [{ type: 'text', text: 'Where is order 42?' }],
          extensions: { 'com.google.adk': { invocation_id: 'inv-1' } },
        },
        {
          step_id: 2,
          source: 'agent',
          content: [{ type: 'text', text: '' }],
          actions: [{ action_id: 'a1', name: 'lookup_order', arguments: { id: '42' }, output: [{ type: 'text', text: '{"status":"shipped"}' }] }],
          extensions: { 'com.google.adk': { invocation_id: 'inv-1', span: { agent: 'orders_agent' } } },
        },
      ],
    }));
    testHubClient = createFakeHubClient({
        getTrace: getTrace as never,
        runtime: runtimeWith(async () => []),
      });

    const { result } = renderHook(
      () =>
        useCanvasTrajectory({
          app: 'support_router',
          sessionId: 's-local',
          events: [],
          invocationId: null,
          local: true,
        }),
      { wrapper },
    );

    await waitFor(() => expect(result.current.fromHubLocal).toBe(true));
    expect(getTrace).toHaveBeenCalledWith('support_router', 's-local', { env: 'local', atif: '2' }, expect.anything());
    expect(result.current.path?.steps.map((s) => s.nodeId)).toEqual([
      agentNodeId('orders_agent'),
      toolNodeId('orders_agent', 'lookup_order'),
    ]);
    expect(result.current.spanRun).toBeNull();
  });

  it('falls back to live OTel spans + adkRunToAtif when hub env=local has no file', async () => {
    testHubClient = createFakeHubClient({
        getTrace: async () => {
          throw new HubError('not found', 404, 'not_found');
        },
        runtime: runtimeWith(async () => BILLING_TRACE),
      });

    const { result } = renderHook(
      () =>
        useCanvasTrajectory({
          app: 'billing_assistant',
          sessionId: 's1',
          events: [],
          invocationId: null,
          local: true,
        }),
      { wrapper },
    );

    await waitFor(() => expect(result.current.path).not.toBeNull());
    expect(result.current.fromHubLocal).toBe(false);
    expect(result.current.spanRun).not.toBeNull();
    expect(result.current.path?.steps.map((s) => s.nodeId)).toEqual([
      agentNodeId('billing_assistant'),
      toolNodeId('billing_assistant', 'list_recent_charges'),
    ]);
  });

  it('derives the graph path from real acc-trace-demo-agent session events when 0 spans exist (seeded / post-restart)', async () => {
    testHubClient = createFakeHubClient({
        getTrace: async () => {
          throw new HubError('not found', 404, 'not_found');
        },
        runtime: runtimeWith(async () => []),
      });

    const healthyEvents = healthyOrderSession.events as unknown as AdkEvent[];
    const healthy = renderHook(
      ({ invocationId }: { invocationId: string | null }) =>
        useCanvasTrajectory({
          app: 'acc-trace-demo-agent',
          sessionId: healthyOrderSession.id,
          events: healthyEvents,
          invocationId,
          local: true,
        }),
      { wrapper, initialProps: { invocationId: null as string | null } },
    );

    await waitFor(() => expect(healthy.result.current.path).not.toBeNull());
    expect(healthy.result.current.runs.length).toBeGreaterThanOrEqual(2);
    expect(healthy.result.current.path?.steps.map((s) => s.nodeId)).toContain(agentNodeId('orders_agent'));
    expect(healthy.result.current.path?.steps.map((s) => s.nodeId)).toContain(toolNodeId('orders_agent', 'lookup_order'));

    // Switching to the first turn shows support_router -> orders_agent -> lookup_order / get_shipment.
    const firstInv = healthy.result.current.runs[0].invocationId!;
    healthy.rerender({ invocationId: firstInv });
    expect(healthy.result.current.path?.invocationId).toBe(firstInv);
    expect(healthy.result.current.path?.steps.map((s) => s.nodeId)).toEqual([
      agentNodeId('support_router'),
      agentNodeId('orders_agent'),
      toolNodeId('orders_agent', 'lookup_order'),
      toolNodeId('orders_agent', 'get_shipment'),
    ]);

    // AgentTool call (policy_lookup on support_router) appears cleanly on support_router's tool node.
    const policyEvents = policyToolSession.events as unknown as AdkEvent[];
    const policy = renderHook(
      () =>
        useCanvasTrajectory({
          app: 'acc-trace-demo-agent',
          sessionId: policyToolSession.id,
          events: policyEvents,
          invocationId: null,
          local: true,
        }),
      { wrapper },
    );
    await waitFor(() => expect(policy.result.current.path).not.toBeNull());
    expect(policy.result.current.path?.steps.map((s) => s.nodeId)).toEqual([
      agentNodeId('support_router'),
      toolNodeId('support_router', 'policy_lookup'),
    ]);
  });

  it('uses deployed trace ATIF (or streamed chat events while processing) without calling local endpoints', () => {
    const getTrace = vi.fn();
    const request = vi.fn();
    const base = createFakeHubClient();
    testHubClient = createFakeHubClient({
        getTrace,
        runtime: (target) => ({ ...base.runtime(target), request: request as ReturnType<HubClient['runtime']>['request'] }),
      });

    const events: AdkEvent[] = [
      { id: 'u1', author: 'user', invocationId: 'inv-d1', timestamp: 1, content: { role: 'user', parts: [{ text: 'Check invoice' }] } },
      {
        id: 'a1',
        author: 'billing_assistant',
        invocationId: 'inv-d1',
        timestamp: 2,
        content: { role: 'model', parts: [{ functionCall: { id: 'c1', name: 'lookup_invoice', args: { id: 'INV-1' } } }] },
      },
      {
        id: 't1',
        author: 'billing_assistant',
        invocationId: 'inv-d1',
        timestamp: 3,
        content: { role: 'user', parts: [{ functionResponse: { id: 'c1', name: 'lookup_invoice', response: { status: 'paid' } } }] },
      },
    ];

    // While deployed telemetry is still processing, path comes from streamed chat events.
    const processing: DeployedTrace = { status: 'processing', tree: null, atif: null, source: null, error: null };
    const { result, rerender } = renderHook(
      ({ deployed }: { deployed: DeployedTrace }) =>
        useCanvasTrajectory({
          app: 'billing_assistant',
          sessionId: 'dep-1',
          events,
          invocationId: null,
          local: false,
          envId: 'dev',
          deployed,
        }),
      { wrapper, initialProps: { deployed: processing } },
    );

    expect(result.current.path?.steps.map((s) => s.nodeId)).toEqual([
      agentNodeId('billing_assistant'),
      toolNodeId('billing_assistant', 'lookup_invoice'),
    ]);
    expect(getTrace).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();

    // Once deployed telemetry ATIF lands, Graph path upgrades to it.
    const analyzed = analyze({
      schema_version: 'ATIF-v1.8',
      session_id: 'dep-1',
      agent: { name: 'billing_assistant' },
      steps: [
        {
          step_id: 1,
          source: 'agent',
          message: '',
          tool_calls: [{ tool_call_id: 'c2', function_name: 'list_recent_charges', arguments: {} }],
          observation: { results: [{ source_call_id: 'c2', content: '{"charges":[]}' }] },
          extra: { invocation_id: 'inv-d1', span: { agent: 'billing_assistant' } },
        },
      ],
    });
    if (!analyzed.ok) throw new Error('analyze failed');
    rerender({ deployed: { status: 'ready', tree: null, atif: analyzed.model, source: 'cloud_trace', error: null } });

    expect(result.current.path?.steps.map((s) => s.nodeId)).toEqual([
      agentNodeId('billing_assistant'),
      toolNodeId('billing_assistant', 'list_recent_charges'),
    ]);
    expect(getTrace).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();

    // When a subsequent turn streams into `events` while `deployed.atif` still holds only Turn 1 (status: 'processing'),
    // the new run appears immediately in `runs` and becomes the active path without waiting for Cloud Trace.
    const twoTurns: AdkEvent[] = [
      ...events,
      { id: 'u2', author: 'user', invocationId: 'inv-d2', timestamp: 10, content: { role: 'user', parts: [{ text: '100' }] } },
      {
        id: 'a2',
        author: 'billing_assistant',
        invocationId: 'inv-d2',
        timestamp: 11,
        content: { role: 'model', parts: [{ functionCall: { id: 'c3', name: 'lookup_invoice', args: { id: 'INV-2' } } }] },
      },
      {
        id: 't2',
        author: 'billing_assistant',
        invocationId: 'inv-d2',
        timestamp: 12,
        content: { role: 'user', parts: [{ functionResponse: { id: 'c3', name: 'lookup_invoice', response: { status: 'paid' } } }] },
      },
    ];
    const staleTurn1Atif: DeployedTrace = { status: 'processing', tree: null, atif: analyzed.model, source: 'cloud_trace', error: null };
    const liveUpdate = renderHook(
      () =>
        useCanvasTrajectory({
          app: 'billing_assistant',
          sessionId: 'dep-1',
          events: twoTurns,
          invocationId: null,
          local: false,
          envId: 'dev',
          deployed: staleTurn1Atif,
        }),
      { wrapper },
    );
    expect(liveUpdate.result.current.runs.map((r) => r.invocationId)).toEqual(['inv-d1', 'inv-d2']);
    expect(liveUpdate.result.current.activeInvocationId).toBe('inv-d2');
    expect(liveUpdate.result.current.path?.steps.map((s) => s.nodeId)).toEqual([
      agentNodeId('billing_assistant'),
      toolNodeId('billing_assistant', 'lookup_invoice'),
    ]);
  });

  it('stitches multi-approval pause continuations into one logical Run without losing tool results or counting human wait time', async () => {
    testHubClient = createFakeHubClient({
      getTrace: async () => {
        throw new HubError('not found', 404, 'not_found');
      },
      runtime: runtimeWith(async () => []),
    });

    const events: AdkEvent[] = [
      // Inv 1: prompt + Step 1 calls two gated bash commands (t=100..102.8)
      {
        id: 'e1',
        author: 'user',
        invocationId: 'inv-1',
        timestamp: 100,
        content: { role: 'user', parts: [{ text: 'which invoices are due this week?' }] },
      },
      {
        id: 'e2',
        author: 'first_agent',
        invocationId: 'inv-1',
        timestamp: 102.5,
        content: {
          role: 'model',
          parts: [
            { functionCall: { id: 'call_0', name: 'bash', args: { command: 'ls -R' } } },
            { functionCall: { id: 'call_1', name: 'bash', args: { command: 'python pay.py --status' } } },
          ],
        },
      },
      {
        id: 'e3',
        author: 'first_agent',
        invocationId: 'inv-1',
        timestamp: 102.8,
        customMetadata: {
          harness: [
            { record: 'Paused', call_id: 'call_0', tool: 'bash', payload: 'Approve bash: ls -R' },
            { record: 'Paused', call_id: 'call_1', tool: 'bash', payload: 'Approve bash: python pay.py --status' },
          ],
        },
      },
      // 30s human pause before approving card 1
      // Inv 2: Answer(call_0) + functionResponse(call_0) only, still paused on card 2 (t=132.8..132.9)
      {
        id: 'e4',
        author: 'user',
        invocationId: 'inv-2',
        timestamp: 132.8,
        customMetadata: { harness: { record: 'Answer', call_id: 'call_0', value: 'approve' } },
      },
      {
        id: 'e5',
        author: 'first_agent',
        invocationId: 'inv-2',
        timestamp: 132.9,
        content: { role: 'user', parts: [{ functionResponse: { id: 'call_0', name: 'bash', response: { stdout: 'INV-101.txt' } } }] },
      },
      // 10s human pause before approving card 2
      // Inv 3: Answer(call_1) + functionResponse(call_1) + Step 2 read + final reply (t=142.9..150.0)
      {
        id: 'e6',
        author: 'user',
        invocationId: 'inv-3',
        timestamp: 142.9,
        customMetadata: { harness: { record: 'Answer', call_id: 'call_1', value: 'approve' } },
      },
      {
        id: 'e7',
        author: 'first_agent',
        invocationId: 'inv-3',
        timestamp: 143.0,
        content: { role: 'user', parts: [{ functionResponse: { id: 'call_1', name: 'bash', response: { stdout: '4 paid' } } }] },
      },
      {
        id: 'e8',
        author: 'first_agent',
        invocationId: 'inv-3',
        timestamp: 145.0,
        content: { role: 'model', parts: [{ functionCall: { id: 'call_2', name: 'read', args: { path: 'INV-101.txt' } } }] },
      },
      {
        id: 'e9',
        author: 'first_agent',
        invocationId: 'inv-3',
        timestamp: 145.1,
        content: { role: 'user', parts: [{ functionResponse: { id: 'call_2', name: 'read', response: { text: 'paid' } } }] },
      },
      {
        id: 'e10',
        author: 'first_agent',
        invocationId: 'inv-3',
        timestamp: 150.0,
        content: { role: 'model', parts: [{ text: 'All eligible invoices are already paid.' }] },
      },
    ];

    const { result, rerender } = renderHook(
      ({ invocationId }: { invocationId: string | null }) =>
        useCanvasTrajectory({
          app: 'first_agent',
          sessionId: 'sess-pause',
          events,
          invocationId,
          local: true,
        }),
      { wrapper, initialProps: { invocationId: null as string | null } },
    );

    await waitFor(() => expect(result.current.model).not.toBeNull());

    // 1 stitched Run instead of 3 (no empty Run 2)
    expect(result.current.runs).toHaveLength(1);
    expect(result.current.runs[0].invocationId).toBe('inv-1');
    expect(result.current.runs[0].invocationIds).toEqual(['inv-1', 'inv-2', 'inv-3']);
    expect(result.current.runs[0].prompt).toBe('which invoices are due this week?');
    // Sum of active durations: 2800ms + 100ms + 7100ms = 10000ms (excludes 40s human wait time)
    expect(result.current.runs[0].durationMs).toBe(10_000);

    // Both cross-invocation bash responses attached onto Step 1's function calls
    const step1 = result.current.model!.steps.find((s) => s.calls.some((c) => c.id === 'call_0'));
    expect(step1).toBeDefined();
    expect(step1!.extra?.invocation_id).toBe('inv-1');
    expect(step1!.calls.find((c) => c.id === 'call_0')?.result).toContain('INV-101.txt');
    expect(step1!.calls.find((c) => c.id === 'call_1')?.result).toContain('4 paid');

    // Step 2 preserves its real invocation_id ('inv-3') while belonging to the same ATIF turn
    const step2 = result.current.model!.steps.find((s) => s.calls.some((c) => c.id === 'call_2'));
    expect(step2?.extra?.invocation_id).toBe('inv-3');
    expect(result.current.model!.turns).toHaveLength(1);

    // Graph path spans tools across all stitched invocations
    expect(result.current.path?.steps.map((s) => s.nodeId)).toEqual([
      agentNodeId('first_agent'),
      toolNodeId('first_agent', 'bash'),
      toolNodeId('first_agent', 'bash'),
      toolNodeId('first_agent', 'read'),
    ]);

    // Selecting any continuation invocation resolves to the same stitched Run 1
    rerender({ invocationId: 'inv-2' });
    expect(result.current.activeIndex).toBe(0);
    expect(result.current.activeInvocationId).toBe('inv-1');
    expect(result.current.model).not.toBeNull();
  });

  it('skips hub env=local ATIF trace fetches when localTraces capability is false', async () => {
    const getTrace = vi.fn();
    testHubClient = createFakeHubClient({
      getTrace: getTrace as never,
      runtime: runtimeWith(async () => []),
    });

    const events: AdkEvent[] = [
      { id: 'u1', author: 'user', invocationId: 'inv-1', timestamp: 1, content: { role: 'user', parts: [{ text: 'hi' }] } },
      { id: 'a1', author: 'go_agent', invocationId: 'inv-1', timestamp: 2, content: { role: 'model', parts: [{ text: 'hello' }] } },
    ];

    const { result } = renderHook(
      () =>
        useCanvasTrajectory({
          app: 'go_agent',
          sessionId: 's-go',
          events,
          invocationId: null,
          local: true,
          sessionTrace: false,
          localTraces: false,
        }),
      { wrapper },
    );

    await waitFor(() => expect(result.current.model).not.toBeNull());
    expect(getTrace).not.toHaveBeenCalled();
  });

  it('handles an ATIF 2.0 TrajectoryBundle from hub env=local without crashing on missing top-level steps', async () => {
    const getTrace = vi.fn(async () => ({
      schema_version: 'ATIF-v2.0',
      schema_kind: 'bundle',
      session_id: 's-bundle',
      trajectories: [
        {
          schema_version: 'ATIF-v2.0',
          schema_kind: 'trajectory',
          session_id: 's-bundle',
          trajectory_id: 's-bundle',
          agent: { name: 'support_router' },
          steps: [
            { step_id: 1, source: 'user', content: [{ type: 'text', text: 'Check policy' }], extensions: { 'com.google.adk': { invocation_id: 'inv-b1' } } },
            {
              step_id: 2,
              source: 'agent',
              content: [{ type: 'text', text: '' }],
              actions: [{ action_id: 'a1', type: 'tool', name: 'policy_lookup', arguments: {}, output: [{ type: 'text', text: 'ok' }] }],
              extensions: { 'com.google.adk': { invocation_id: 'inv-b1', span: { agent: 'support_router' } } },
            },
          ],
        },
        {
          schema_version: 'ATIF-v2.0',
          schema_kind: 'trajectory',
          session_id: 's-bundle',
          trajectory_id: 's-bundle-child',
          parent_trajectory_id: 's-bundle',
          parent_action_id: 'a1',
          parent_reason: 'subagent',
          agent: { name: 'policy_agent' },
          steps: [{ step_id: 1, source: 'agent', content: [{ type: 'text', text: 'policy details' }] }],
        },
      ],
    }));
    testHubClient = createFakeHubClient({
      getTrace: getTrace as never,
      runtime: runtimeWith(async () => []),
    });

    const { result } = renderHook(
      () =>
        useCanvasTrajectory({
          app: 'support_router',
          sessionId: 's-bundle',
          events: [],
          invocationId: null,
          local: true,
        }),
      { wrapper },
    );

    await waitFor(() => expect(result.current.fromHubLocal).toBe(true));
    expect(result.current.model?.bundle?.trajectories).toHaveLength(2);
    // `raw` preserves the native ATIF 2.0 TrajectoryBundle (not the 1.8 internal projection) for Export ATIF.
    expect(result.current.raw).toMatchObject({ schema_version: 'ATIF-v2.0', schema_kind: 'bundle' });
    expect((result.current.raw as { trajectories?: unknown[] }).trajectories).toHaveLength(2);
    expect(result.current.path?.steps.map((s) => s.nodeId)).toEqual([
      agentNodeId('support_router'),
      toolNodeId('support_router', 'policy_lookup'),
    ]);
  });

  it('keeps model and raw aligned with deployed.atif when chat events yield an empty trajectory', () => {
    const depDoc = {
      schema_version: 'ATIF-v2.0',
      schema_kind: 'trajectory',
      session_id: 'dep-empty-chat',
      trajectory_id: 'dep-empty-chat',
      agent: { name: 'billing_assistant' },
      steps: [
        { step_id: 1, source: 'user', content: [{ type: 'text', text: 'hello' }], extensions: { 'com.google.adk': { invocation_id: 'inv-dep' } } },
        { step_id: 2, source: 'agent', content: [{ type: 'text', text: 'hi' }], extensions: { 'com.google.adk': { invocation_id: 'inv-dep', span: { agent: 'billing_assistant' } } } },
      ],
    };
    const analyzed = analyze(depDoc);
    if (!analyzed.ok) throw new Error(analyzed.error);
    const deployed: DeployedTrace = { status: 'ready', tree: null, atif: analyzed.model, source: 'bigquery', error: null };
    // Partial-only event yields `chatRaw` with `steps: []` (so `chatModel === null`); `raw` must still fall back to `deployed.atif`.
    const emptyEvents: AdkEvent[] = [{ id: 'p1', author: 'billing_assistant', invocationId: 'inv-other', partial: true, timestamp: 1, content: { role: 'model', parts: [{ text: 'partial' }] } }];
    const { result } = renderHook(
      () =>
        useCanvasTrajectory({
          app: 'billing_assistant',
          sessionId: 'dep-empty-chat',
          events: emptyEvents,
          invocationId: 'inv-other',
          local: false,
          envId: 'dev',
          deployed,
        }),
      { wrapper },
    );
    expect(result.current.model).toBe(analyzed.model);
    expect(result.current.raw).toBe(depDoc);
  });
});
