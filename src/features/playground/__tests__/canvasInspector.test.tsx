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

// A click on a message opens its event, as the
// original adk web did, now on the event itself (Event), with Request and Response one click away; the
// Graph, Trace and Event icons under a
// reply mirror the strip and open their tab on its default view; Graph, Trace and Event
// always lead the canvas' strip and never close; the canvas' ✕ closes the whole right side. The harness wires the
// thread and the canvas the way AdkPlaygroundView does.
import React, { useRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import { QueryClient } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { createFakeHubClient, HAS_OPTIONAL_MODULES } from '../../../hub/testing/index.ts';
import type { AppInfo } from '../../../hub/index.ts';
import type { AdkEvent } from '../../../platform/core/adkTypes.ts';
import { BILLING_TRACE } from '../../inspector/graph/__tests__/graphTraceFixtures.ts';
import { buildTurns, canvasLinks, modelCallEvent } from '../../traces/thread.ts';
import {
  ADK_EVENT_TRACE_CLOUD,
  ADK_EVENT_TRACE_UNAVAILABLE,
  ADK_TRACE_CLOUD_TITLE,
  ADK_TRACE_UNAVAILABLE_TITLE,
} from '../../../copy.ts';
import { Thread } from '../Thread.tsx';
import { Canvas } from '../canvas/Canvas.tsx';
import { ADK_PINNED_TABS, tabGlyph } from '../canvas/canvasTabs.ts';
import { EventTab } from '../canvas/EventTab.tsx';
import { TraceTab } from '../canvas/TraceTab.tsx';
import { useCanvasTabs } from '../useCanvasTabs.ts';
import { useRuntimeCapabilities } from '../../../platform/shared/useRuntimeCapabilities.ts';

import { HubError, type HubClient, PlatformQueryProvider } from '../../../platform/query/index.ts';

let testHubClient: HubClient | undefined;
const INV = 'e-1';
const PROMPT = 'What’s the status of invoice INV-2042?';
const EVENTS: AdkEvent[] = [
  { id: 'user-1', author: 'user', invocationId: INV, timestamp: 1, content: { role: 'user', parts: [{ text: PROMPT }] } },
  {
    id: 'call-1',
    author: 'billing_assistant',
    invocationId: INV,
    timestamp: 2,
    content: { role: 'model', parts: [{ functionCall: { id: 'c1', name: 'lookup_invoice', args: { invoice_id: 'INV-2042' } } }] },
  },
  {
    id: 'tool-1',
    author: 'billing_assistant',
    invocationId: INV,
    timestamp: 3,
    content: { role: 'user', parts: [{ functionResponse: { id: 'c1', name: 'lookup_invoice', response: { status: 'pending' } } }] },
  },
  { id: 'reply-1', author: 'billing_assistant', invocationId: INV, timestamp: 4, content: { role: 'model', parts: [{ text: 'Invoice INV-2042 is pending.' }] } },
];

/** adk web's traces: a model call per model event; a tool's span writes '{}' for the model call it doesn't have. */
const TRACES: Record<string, Record<string, string>> = {
  'call-1': { 'gcp.vertex.agent.llm_request': '{"contents":[{"role":"user","parts":[{"text":"first-call-request"}]}]}', 'gcp.vertex.agent.llm_response': '{"text":"first-call-response"}' },
  'tool-1': { 'gcp.vertex.agent.llm_request': '{}', 'gcp.vertex.agent.llm_response': '{}', 'gcp.vertex.agent.tool_call_args': '{"invoice_id":"INV-2042"}', 'gcp.vertex.agent.tool_response': '{"status":"pending"}' },
  'reply-1': { 'gcp.vertex.agent.llm_request': '{"contents":[]}', 'gcp.vertex.agent.llm_response': '{"text":"reply-response"}' },
};

const byId = (id: string) => document.getElementById(id);
const pressed = (name: string) => screen.getByRole('radio', { name }).getAttribute('aria-checked');
const selectedTab = () => screen.getAllByRole('tab').find((t) => t.getAttribute('aria-selected') === 'true')?.id;

const Harness: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const turns = buildTurns(EVENTS, false);
  const links = useRef(canvasLinks(turns, EVENTS));
  const canvas = useCanvasTabs('local||billing_assistant|s1', links);
  return (
    <>
      <Thread
        turns={turns}
        selectedEventId={canvas.active ? canvas.eventId : null}
        onInspect={canvas.inspectEvent}
        onOpenMessage={canvas.inspectEvent}
        onViewGraph={(inv) => canvas.viewRun(inv, 'graph')}
        onViewTrace={canvas.viewRun}
      />
      {canvas.active && (
        <Canvas canvas={canvas} eventId={canvas.eventId} active={canvas.active} onCollapse={canvas.collapse} onClose={onClose} app="billing_assistant" sessionId="s1" events={EVENTS} local />
      )}
    </>
  );
};

const renderHarness = (onClose = vi.fn()) =>
  render(
    <MemoryRouter>
      <ThemeProvider>
        <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <Harness onClose={onClose} />
        </PlatformQueryProvider>
      </ThemeProvider>
    </MemoryRouter>,
  );

let requestedEventIds: string[] = [];
const baseHub = createFakeHubClient();
const emptyRuntime: HubClient['runtime'] = (target) => ({
  ...baseHub.runtime(target),
  request: (async () => []) as ReturnType<HubClient['runtime']>['request'],
});

beforeEach(() => {
  window.sessionStorage.clear();
  requestedEventIds = [];
  testHubClient = createFakeHubClient({
      runtime: emptyRuntime,
      getDebugTrace: async (_target, eventId) => {
        requestedEventIds.push(eventId);
        const body = TRACES[eventId];
        if (!body) throw new HubError('Trace not found', 404, 'runtime_error');
        return body;
      },
    });
});
afterEach(() => {
  cleanup();
  testHubClient = undefined;
  vi.unstubAllGlobals();
});

describe('modelCallEvent', () => {
  it('finds the call behind a model event, and the turn’s first call for the user’s message', () => {
    expect(modelCallEvent(EVENTS, EVENTS[3])?.id).toBe('reply-1');
    expect(modelCallEvent(EVENTS, EVENTS[0])?.id).toBe('call-1');
    // Before the model has answered there is no call yet.
    expect(modelCallEvent(EVENTS.slice(0, 1), EVENTS[0])).toBeUndefined();
  });
});

describe('Playground canvas as the run inspector', () => {
  it('opens the user’s message on Event, and its Request is the turn’s first model call', async () => {
    renderHarness();
    fireEvent.click(screen.getByText(PROMPT));
    expect(selectedTab()).toBe('adk-canvas-tab-event');
    expect(pressed('Event')).toBe('true');
    fireEvent.click(screen.getByRole('radio', { name: 'Request' }));
    expect(pressed('Request')).toBe('true');
    expect(await screen.findByText('This message went out in the turn’s first model call.')).toBeTruthy();
    await waitFor(() => expect(byId('adk-event-toolbar')?.parentElement?.textContent).toContain('first-call-request'));
    expect(requestedEventIds).toContain('call-1');
    // The bubble shows it's the one open.
    expect(byId('adk-user-user-1')?.dataset.selected).toBe('true');
  });

  it('opens the agent’s message on Event, and keeps Response while stepping', async () => {
    renderHarness();
    fireEvent.click(screen.getByText('Invoice INV-2042 is pending.'));
    expect(selectedTab()).toBe('adk-canvas-tab-event');
    expect(pressed('Event')).toBe('true');
    fireEvent.click(screen.getByRole('radio', { name: 'Response' }));
    expect(pressed('Response')).toBe('true');
    await waitFor(() => expect(byId('adk-event-toolbar')?.parentElement?.textContent).toContain('reply-response'));
    // Back one: the tool's event, still on Response, shows what the tool returned instead of an empty model call.
    fireEvent.click(byId('adk-event-prev')!);
    expect(pressed('Response')).toBe('true');
    await waitFor(() => expect(screen.getByText('tool_response.json')).toBeTruthy());
  });

  it('leaves a click that ends a text selection alone, and a reply still streaming', () => {
    renderHarness();
    const reply = screen.getByText('Invoice INV-2042 is pending.');
    const selection = vi.spyOn(window, 'getSelection').mockReturnValue({ isCollapsed: false, anchorNode: reply.firstChild } as unknown as Selection);
    fireEvent.click(reply);
    expect(byId('adk-canvas')).toBeNull();
    selection.mockRestore();
    cleanup();

    const onOpenMessage = vi.fn();
    const streaming: AdkEvent = { id: 'chunk-1', author: 'billing_assistant', invocationId: INV, partial: true, content: { parts: [{ text: 'Invoice INV-2042 is' }] } };
    render(
      <ThemeProvider>
        <Thread turns={buildTurns([EVENTS[0], streaming], true)} selectedEventId={null} onInspect={vi.fn()} onOpenMessage={onOpenMessage} onViewGraph={vi.fn()} onViewTrace={vi.fn()} />
      </ThemeProvider>,
    );
    fireEvent.click(screen.getByText(/Invoice INV-2042 is/));
    expect(onOpenMessage).not.toHaveBeenCalled();
  });

  it('opens the Trace and Event icons on their default views, with Event, Trace and Graph pinned', async () => {
    renderHarness();
    // A message first, switched to Request; then the Event icon goes back to the event itself.
    fireEvent.click(screen.getByText(PROMPT));
    fireEvent.click(screen.getByRole('radio', { name: 'Request' }));
    fireEvent.click(screen.getByRole('button', { name: 'Inspect event' }));
    expect(selectedTab()).toBe('adk-canvas-tab-event');
    expect(pressed('Event')).toBe('true');
    expect(byId('adk-text-reply-1')?.dataset.selected).toBe('true');

    fireEvent.click(screen.getByRole('button', { name: 'View trace' }));
    expect(selectedTab()).toBe('adk-canvas-tab-trace');
    // Event, Trace and Graph all show, fine to coarse, and none has a ✕, active or not.
    expect(screen.getAllByRole('tab').map((t) => t.id)).toEqual(['adk-canvas-tab-event', 'adk-canvas-tab-trace', 'adk-canvas-tab-graph']);
    expect(byId('adk-canvas-tab-trace-close')).toBeNull();
    expect(byId('adk-canvas-tab-graph-close')).toBeNull();
    fireEvent.click(byId('adk-canvas-tab-event')!);
    expect(byId('adk-canvas-tab-event-close')).toBeNull();
    // Delete on a pinned tab keeps it.
    act(() => {
      fireEvent.keyDown(byId('adk-canvas-tab-event')!, { key: 'Delete' });
    });
    expect(byId('adk-canvas-tab-event')).toBeTruthy();
  });

  it('mirrors the strip under a reply: Copy, then Event, Trace and Graph in its order with its glyphs', () => {
    renderHarness();
    const buttons = within(screen.getByRole('toolbar', { name: 'Response actions' })).getAllByRole('button');
    expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual(['Copy response', 'Inspect event', 'View trace', 'View graph']);
    expect(buttons.slice(1).map((b) => b.textContent?.trim())).toEqual(ADK_PINNED_TABS.map(tabGlyph));

    // View graph: the Graph tab on the turn's run, the Event tab following to the turn's reply.
    fireEvent.click(screen.getByRole('button', { name: 'View graph' }));
    expect(selectedTab()).toBe('adk-canvas-tab-graph');
    expect(byId('adk-text-reply-1')?.dataset.selected).toBe('true');
  });

  it('closes the whole right side from the canvas’ ✕', () => {
    const onClose = vi.fn();
    renderHarness(onClose);
    fireEvent.click(screen.getByText(PROMPT));
    fireEvent.click(byId('adk-canvas-close')!);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('marks a selected reply with a fill alone, never a shift', () => {
    renderHarness();
    const reply = byId('adk-text-reply-1')!;
    const before = reply.className.split(/\s+/);
    fireEvent.click(screen.getByText('Invoice INV-2042 is pending.'));
    const after = byId('adk-text-reply-1')!.className.split(/\s+/);
    expect(after.filter((c) => !before.includes(c))).toEqual(['bg-ui-surface-dim']);
    // Its hover fill gives way to the selected one; nothing that moves the text changes.
    expect(before.filter((c) => !after.includes(c))).toEqual(['hover:bg-ui-state-hover']);
  });
});

describe('Playground canvas while the session loads', () => {
  const Loading: React.FC = () => {
    const links = useRef(canvasLinks([], []));
    const canvas = useCanvasTabs('local||billing_assistant|s1', links);
    return <Canvas canvas={canvas} eventId={null} active="events" onClose={vi.fn()} app="billing_assistant" sessionId={null} events={[]} local loading />;
  };
  it('waits on the Events tab instead of showing its empty state', () => {
    render(
      <ThemeProvider>
        <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient()}>
          <Loading />
        </PlatformQueryProvider>
      </ThemeProvider>,
    );
    expect(screen.getByRole('status')).toBeTruthy();
    expect(document.querySelector('[data-async-surface="adk-canvas"][data-async-state="loading"]')).toBeTruthy();
    expect(byId('adk-canvas-loading')).toBeTruthy();
    expect(byId('adk-events-empty')).toBeNull();
    expect(byId('adk-canvas-empty')).toBeNull();
    expect(document.querySelector('[data-acc-empty]')).toBeNull();
  });

  it('shows loading and never empty states while EventTab trace or TraceTab trajectory reads are pending', () => {
    testHubClient = createFakeHubClient({
        runtime: (target) => ({
          ...baseHub.runtime(target),
          request: (() => new Promise(() => {})) as ReturnType<HubClient['runtime']>['request'],
        }),
        getDebugTrace: () => new Promise(() => {}),
      });
    const wrap = (node: React.ReactNode) =>
      render(
        <ThemeProvider>
          <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
            {node}
          </PlatformQueryProvider>
        </ThemeProvider>,
      );

    wrap(
      <EventTab
        app="billing_assistant"
        events={EVENTS}
        eventId="reply-1"
        onStep={vi.fn()}
        view="request"
        onViewChange={vi.fn()}
        local
        eventTrace
      />,
    );
    expect(document.querySelector('[data-async-surface="adk-event-trace"][data-async-state="loading"]')).toBeTruthy();
    expect(byId('adk-event-trace-loading')).toBeTruthy();
    expect(byId('adk-event-empty')).toBeNull();
    expect(document.querySelector('[data-acc-empty]')).toBeNull();
    cleanup();

    wrap(
      <TraceTab
        app="billing_assistant"
        sessionId="s1"
        events={EVENTS}
        invocationId={null}
        onInvocationChange={vi.fn()}
        local
        sessionTrace
      />,
    );
    expect(document.querySelector('[data-async-surface="adk-trace"][data-async-state="loading"]')).toBeTruthy();
    expect(byId('adk-trace-loading')).toBeTruthy();
    expect(byId('adk-trace-empty')).toBeNull();
    expect(document.querySelector('[data-acc-empty]')).toBeNull();
  });
});

describe('useRuntimeCapabilities', () => {
  it('gates sessionTrace and eventTrace on OpenAPI routes and fails closed when unreachable', async () => {
    testHubClient = createFakeHubClient({
        getInfo: async () => ({
          schema: 'hub-info/v1',
          api_version: 'v1',
          contract_version: '1.0',
          min_contract_version: '1.0',
          cli: { cli_version: '2.0.0', project_name: null, extensions: [] },
          runtimes: [
            {
              agent: 'session_only',
              reachable: true,
              routes: ['GET /list-apps', 'GET /debug/trace/session/{session_id}'],
              harness: false,
              debug_trace: false,
            },
            {
              agent: 'both_routes',
              reachable: true,
              routes: ['GET /debug/trace/session/{session_id}', 'GET /debug/trace/{event_id}'],
              harness: false,
              debug_trace: true,
            },
            {
              agent: 'no_routes',
              reachable: true,
              routes: ['GET /list-apps', 'POST /run_sse'],
              harness: false,
              debug_trace: false,
            },
            { agent: 'asleep_local', reachable: false, routes: [], harness: false, debug_trace: false },
            { agent: 'asleep_local', env: 'prod', reachable: false, routes: [], harness: false, debug_trace: false },
            { agent: 'legacy_stub', reachable: true, routes: [], harness: false, debug_trace: false },
            { agent: 'legacy_stub', env: 'prod', reachable: true, routes: [], harness: false, debug_trace: true },
          ],
        }),
      });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper: React.FC<{ children: React.ReactNode }> = ({ children }) => (
      <PlatformQueryProvider client={testHubClient} queryClient={client}>{children}</PlatformQueryProvider>
    );

    const sessionOnly = renderHook(() => useRuntimeCapabilities('session_only'), { wrapper });
    await waitFor(() => expect(sessionOnly.result.current.runtimeInfo).not.toBeNull());
    expect(sessionOnly.result.current.sessionTrace).toBe(true);
    expect(sessionOnly.result.current.eventTrace).toBe(false);

    const both = renderHook(() => useRuntimeCapabilities('both_routes'), { wrapper });
    await waitFor(() => expect(both.result.current.runtimeInfo).not.toBeNull());
    expect(both.result.current.sessionTrace).toBe(true);
    expect(both.result.current.eventTrace).toBe(true);

    const none = renderHook(() => useRuntimeCapabilities('no_routes'), { wrapper });
    await waitFor(() => expect(none.result.current.runtimeInfo).not.toBeNull());
    expect(none.result.current.sessionTrace).toBe(false);
    expect(none.result.current.eventTrace).toBe(false);

    const asleepLocal = renderHook(() => useRuntimeCapabilities('asleep_local'), { wrapper });
    await waitFor(() => expect(asleepLocal.result.current.runtimeInfo).not.toBeNull());
    expect(asleepLocal.result.current.sessionTrace).toBe(false);
    expect(asleepLocal.result.current.eventTrace).toBe(false);

    const asleepProd = renderHook(() => useRuntimeCapabilities('asleep_local', 'prod'), { wrapper });
    await waitFor(() => expect(asleepProd.result.current.runtimeInfo).not.toBeNull());
    expect(asleepProd.result.current.sessionTrace).toBe(false);
    expect(asleepProd.result.current.eventTrace).toBe(false);

    const legacyLocal = renderHook(() => useRuntimeCapabilities('legacy_stub'), { wrapper });
    await waitFor(() => expect(legacyLocal.result.current.runtimeInfo).not.toBeNull());
    expect(legacyLocal.result.current.sessionTrace).toBe(false);
    expect(legacyLocal.result.current.eventTrace).toBe(false);

    const legacyProd = renderHook(() => useRuntimeCapabilities('legacy_stub', 'prod'), { wrapper });
    await waitFor(() => expect(legacyProd.result.current.runtimeInfo).not.toBeNull());
    expect(legacyProd.result.current.sessionTrace).toBe(true);
    expect(legacyProd.result.current.eventTrace).toBe(true);
  });

  it('shows accurate local vs cloud trace unavailability messages in Trace and Event tabs', () => {
    const qc = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const renderTab = (node: React.ReactNode) =>
      render(
        <ThemeProvider>
          <PlatformQueryProvider client={testHubClient} queryClient={qc()}>{node}</PlatformQueryProvider>
        </ThemeProvider>,
      );

    renderTab(
      <TraceTab
        app="billing_assistant"
        sessionId="s1"
        events={EVENTS}
        invocationId={null}
        onInvocationChange={vi.fn()}
        local
        sessionTrace={false}
      />,
    );
    expect(screen.getByText(ADK_TRACE_UNAVAILABLE_TITLE)).toBeTruthy();
    cleanup();

    renderTab(
      <TraceTab
        app="billing_assistant"
        sessionId="s1"
        events={EVENTS}
        invocationId={null}
        onInvocationChange={vi.fn()}
        local={false}
        sessionTrace={false}
      />,
    );
    expect(screen.getByText(ADK_TRACE_CLOUD_TITLE)).toBeTruthy();
    cleanup();

    renderTab(
      <EventTab
        app="billing_assistant"
        events={EVENTS}
        eventId="reply-1"
        onStep={vi.fn()}
        view="response"
        onViewChange={vi.fn()}
        local
        eventTrace={false}
      />,
    );
    expect(screen.getByText(ADK_EVENT_TRACE_UNAVAILABLE)).toBeTruthy();
    expect(requestedEventIds).toEqual([]);
    cleanup();

    renderTab(
      <EventTab
        app="billing_assistant"
        events={EVENTS}
        eventId="reply-1"
        onStep={vi.fn()}
        view="request"
        onViewChange={vi.fn()}
        local={false}
        eventTrace={false}
      />,
    );
    expect(screen.getByText(ADK_EVENT_TRACE_CLOUD)).toBeTruthy();
    expect(requestedEventIds).toEqual([]);
  });

  it('Playground Graph tab fetches the session trace and lights the path through AgentGraph’s narrowed overlay (#1235)', async () => {
    const appInfo: AppInfo = {
      name: 'billing_assistant',
      rootAgentName: 'billing_assistant',
      description: 'Answers billing questions.',
      language: 'python',
      agents: {
        billing_assistant: {
          name: 'billing_assistant',
          description: 'Answers billing questions.',
          instruction: '',
          tools: [
            { functionDeclarations: [{ name: 'lookup_invoice', description: 'Look up one invoice.' }] },
            { functionDeclarations: [{ name: 'list_recent_charges', description: 'List recent charges.' }] },
          ],
          sub_agents: [],
        },
      },
    };
    const base = createFakeHubClient();
    testHubClient = createFakeHubClient({
        getAppInfo: async () => appInfo,
        runtime: (target) => ({
          ...base.runtime(target),
          request: (async (path: string) => {
            if (path === '/debug/trace/session/s1') return BILLING_TRACE;
            throw new HubError('not available', 503, 'not_available');
          }) as ReturnType<HubClient['runtime']>['request'],
        }),
      });

    const onClose = vi.fn();
    renderHarness(onClose);
    fireEvent.click(screen.getByText(PROMPT));
    fireEvent.click(byId('adk-canvas-tab-graph')!);
    await waitFor(() => expect(byId('adk-graph-node-tool-billing_assistant-list_recent_charges')?.dataset.tone).toBe('path'));
    expect(byId('adk-graph-node-agent-billing_assistant')?.dataset.tone).toBe('path');
    expect(byId('adk-graph-node-tool-billing_assistant-lookup_invoice')?.dataset.tone).toBe('quiet');
    expect(byId('adk-graph-toolbar')).toBeTruthy();
  });

  it('reopened local session with 0 spans highlights Graph path and shows Waterfall from session events (#1235)', async () => {
    const appInfo: AppInfo = {
      name: 'billing_assistant',
      rootAgentName: 'billing_assistant',
      description: 'Answers billing questions.',
      language: 'python',
      agents: {
        billing_assistant: {
          name: 'billing_assistant',
          description: 'Answers billing questions.',
          instruction: '',
          tools: [
            { functionDeclarations: [{ name: 'lookup_invoice', description: 'Look up one invoice.' }] },
            { functionDeclarations: [{ name: 'list_recent_charges', description: 'List recent charges.' }] },
          ],
          sub_agents: [],
        },
      },
    };
    const base = createFakeHubClient();
    testHubClient = createFakeHubClient({
        getAppInfo: async () => appInfo,
        getTrace: async () => {
          throw new HubError('not found', 404, 'not_found');
        },
        runtime: (target) => ({
          ...base.runtime(target),
          request: (async (path: string) => {
            if (path === '/debug/trace/session/s1') return [];
            throw new HubError('not available', 503, 'not_available');
          }) as ReturnType<HubClient['runtime']>['request'],
        }),
      });

    renderHarness(vi.fn());
    fireEvent.click(screen.getByText(PROMPT));
    fireEvent.click(byId('adk-canvas-tab-graph')!);
    // Even with 0 spans, EVENTS carries billing_assistant -> lookup_invoice.
    await waitFor(() => expect(byId('adk-graph-node-tool-billing_assistant-lookup_invoice')?.dataset.tone).toBe('path'));
    expect(byId('adk-graph-node-agent-billing_assistant')?.dataset.tone).toBe('path');
    expect(byId('adk-graph-node-tool-billing_assistant-list_recent_charges')?.dataset.tone).toBe('quiet');
    expect(byId('adk-graph-toolbar')).toBeTruthy();

    // Switching to Trace shows Waterfall/Context from the same shared ATIF trajectory (and hides OTel spans).
    fireEvent.click(byId('adk-canvas-tab-trace')!);
    await waitFor(() => expect(byId('adk-trace-view')).toBeTruthy());
    expect(screen.queryByRole('radio', { name: /OTel spans/i })).toBeNull();
  });

  it.skipIf(!HAS_OPTIONAL_MODULES)('EventTab hides internal archetype stateDelta keys and collapses long user stateDelta blocks', () => {
    const renderEventTab = (node: React.ReactElement) =>
      render(
        <PlatformQueryProvider
          client={testHubClient}
          queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
        >
          {node}
        </PlatformQueryProvider>,
      );

    const internalOnly: AdkEvent = {
      id: 'ev-internal',
      invocationId: 'inv-1',
      author: 'coding_assistant',
      timestamp: 1_700_000_000,
      actions: { stateDelta: { 'harness.step': 1, 'harness:usage': { prompt: 100 } } },
    };
    renderEventTab(
      <EventTab
        app="coding_assistant"
        events={[internalOnly]}
        eventId="ev-internal"
        onStep={vi.fn()}
        view="event"
        onViewChange={vi.fn()}
        local
      />,
    );
    expect(screen.queryByText('State delta')).toBeNull();
    // Raw event JSON stays available underneath for deep inspection.
    expect(screen.getByText(/"harness\.step"/)).toBeTruthy();
    cleanup();

    const longDelta: AdkEvent = {
      id: 'ev-long',
      invocationId: 'inv-1',
      author: 'billing_assistant',
      timestamp: 1_700_000_001,
      actions: {
        stateDelta: {
          'harness.step': 2,
          a: 1,
          b: 2,
          c: 3,
          d: 4,
        },
      },
    };
    renderEventTab(
      <EventTab
        app="billing_assistant"
        events={[longDelta]}
        eventId="ev-long"
        onStep={vi.fn()}
        view="event"
        onViewChange={vi.fn()}
        local
      />,
    );
    const toggle = byId('adk-event-state-delta-toggle')!;
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle.textContent).toContain('(4)');
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
  });
});
