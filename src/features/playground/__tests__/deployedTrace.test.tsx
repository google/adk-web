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

// A deployed chat's Trace tab: the turns from the chat's events at once, then the agent's telemetry
// read from the hub's trace route by session id, in Operate → Traces' viewer. No live `/debug/trace`.
import React from 'react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { QueryClient } from '@tanstack/react-query';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { ROUTES } from '../../../routes.ts';
import { createFakeHubClient } from '../../../hub/testing/index.ts';
import type { AgentRow } from '../../../hub/index.ts';
import type { AdkEvent, AdkSpan } from '../../../platform/core/adkTypes.ts';
import {
  ADK_PANEL_TRACE_STATUS_DELAYED,
  ADK_PANEL_TRACE_STATUS_PROCESSING,
  ADK_TRACE_DEPLOYED_PROCESSING,
  ADK_TRACE_OPEN_FULL_PAGE,
  adkTraceDeployedFrom,
} from '../../../copy.ts';
import { eventsToAtif } from '../../../platform/traces/coreSources.ts';
import { loadListRun } from '../../traces/run/TracesRoute.tsx';
import { TracesView } from '../../traces/TracesView.tsx';
import { resetLastPlaygroundEnvForTests, setLastPlaygroundEnv } from '../../../platform/playground/playgroundBusy.ts';
import { TraceTab } from '../canvas/TraceTab.tsx';
import { PlaygroundView, deployedPanelStatus } from '../PlaygroundView.tsx';
import {
  DEPLOYED_TRACE_BACKOFF_MS,
  DEPLOYED_TRACE_INITIAL_DELAY_MS,
  DEPLOYED_TRACE_MAX_READS,
  chatTurns,
  deployedTracePollDelayMs,
  useDeployedTrace,
  type DeployedTrace,
} from '../useDeployedTrace.ts';
import healthySession from '../../traces/detail/__tests__/fixtures/healthy_order_status/session.json';
import healthySpans from '../../traces/detail/__tests__/fixtures/healthy_order_status/trace.json';

import { HubError, type HubClient, PlatformQueryProvider } from '../../../platform/query/index.ts';

let testHubClient: HubClient | undefined;
const EVENTS = (healthySession as unknown as { events: AdkEvent[] }).events;
const SESSION = 'sess-deployed-1';

/** What route 8 returns for a Cloud Trace agent: ATIF with the spans kept under `extra.spans`. */
const cloudTraceDoc = () => ({
  schema_version: 'ATIF-v1.8',
  session_id: SESSION,
  agent: { name: 'support_router' },
  steps: [{ step_id: 1, source: 'agent', message: '[call_llm: message content not captured in Cloud Trace]' }],
  extra: {
    source: 'cloud_trace',
    spans: (healthySpans as unknown as AdkSpan[]).map((s) => ({
      span_id: s.span_id,
      parent_span_id: s.parent_span_id,
      name: s.name,
      start_time: new Date(s.start_time / 1e6).toISOString(),
      end_time: new Date(s.end_time / 1e6).toISOString(),
      attributes: s.attributes,
    })),
  },
});

const wrapper = (client: QueryClient): React.FC<{ children: React.ReactNode }> => {
  const Wrapper: React.FC<{ children: React.ReactNode }> = ({ children }) => (
    <ThemeProvider>
      <PlatformQueryProvider client={testHubClient} queryClient={client}><MemoryRouter>{children}</MemoryRouter></PlatformQueryProvider>
    </ThemeProvider>
  );
  return Wrapper;
};

const newClient = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });

const defaultTraceList = (agent: string, session = SESSION) => ({
  schema: 'trace-list/v1' as const,
  agent,
  source: 'cloud_trace' as const,
  content_captured: false,
  bigquery_provisioned: false,
  traces: [{ id: 'trace-1', session_id: session, start: '2026-11-01T00:00:00Z', status: 'ok' as const, source: 'deployed' as const }],
});

const hookWith = (
  getTrace: HubClient['getTrace'],
  over: Partial<Parameters<typeof useDeployedTrace>[0]> = {},
  listTraces?: HubClient['listTraces'],
) => {
  testHubClient = createFakeHubClient({
    getTrace,
    listTraces: listTraces ?? (async (agent) => defaultTraceList(agent)),
  });
  return renderHook(
    () =>
      useDeployedTrace({
        app: 'acc-trace-demo-agent',
        sessionId: SESSION,
        envId: 'dev',
        events: EVENTS,
        running: false,
        enabled: true,
        initialDelayMs: 0,
        ...over,
      }),
    { wrapper: wrapper(newClient()) },
  );
};

afterEach(() => {
  vi.useRealTimers();
  cleanup();
  testHubClient = undefined;
  resetLastPlaygroundEnvForTests();
});

describe('useDeployedTrace', () => {
  it('reads the session by id with refresh, and is ready once telemetry covers every turn', async () => {
    const getTrace = vi.fn<HubClient['getTrace']>(async () => cloudTraceDoc() as never);
    const { result } = hookWith(getTrace);
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(getTrace).toHaveBeenCalledWith('acc-trace-demo-agent', SESSION, { env: 'dev', refresh: true, atif: '2' }, expect.anything());
    expect(result.current.source).toBe('cloud_trace');
    expect(result.current.tree?.source).toBe('spans');
    expect(result.current.tree?.nodes.filter((n) => n.kind === 'turn')).toHaveLength(chatTurns(EVENTS));
  });

  it('is ready once a BigQuery document (steps, no spans) covers every turn', async () => {
    const base = eventsToAtif(EVENTS, { app: 'acc-trace-demo-agent', sessionId: SESSION });
    const doc = { ...base, extensions: { 'com.google.adk': { source: 'bigquery' } } };
    const getTrace = vi.fn<HubClient['getTrace']>(async () => doc as never);
    const { result } = hookWith(getTrace);
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.source).toBe('bigquery');
    expect(getTrace).toHaveBeenCalledTimes(1);
  });

  it('reads an ATIF 2.0 document the same way: its ADK extension is the source, and the turns count', async () => {
    const steps = Array.from({ length: chatTurns(EVENTS) }, (_, i) => [
      { step_id: i * 2 + 1, source: 'user', start_time: `2026-11-13T17:0${i}:00Z`, content: [{ type: 'text', text: `q${i}` }] },
      { step_id: i * 2 + 2, source: 'agent', start_time: `2026-11-13T17:0${i}:01Z`, content: [{ type: 'text', text: `a${i}` }], metrics: { input_tokens: 5, output_tokens: 2 } },
    ]).flat();
    const doc = { schema_version: 'ATIF-v2.0', schema_kind: 'trajectory', session_id: SESSION, trajectory_id: SESSION, agent: { name: 'acc-trace-demo-agent' }, steps, extensions: { 'com.google.adk': { source: 'bigquery' } } };
    const { result } = hookWith(vi.fn<HubClient['getTrace']>(async () => doc as never));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.source).toBe('bigquery');
    expect(result.current.atif?.format?.kind).toBe('atif2');
  });

  it('shows the chat’s own turns while the agent has not exported the session yet', async () => {
    const getTrace = vi.fn<HubClient['getTrace']>(async () => {
      throw new HubError(`Trace '${SESSION}' not found in project 'p'.`, 502, 'command_failed');
    });
    const { result } = hookWith(getTrace);
    await waitFor(() => expect(getTrace).toHaveBeenCalled());
    await waitFor(() => expect(result.current.status).toBe('processing'));
    expect(result.current.tree?.source).toBe('events');
    expect(result.current.atif).toBeNull();
    expect(result.current.error).toBeNull();
  });

  it('reads nothing while a turn runs, before any turn, or off a deployed chat', () => {
    const getTrace = vi.fn<HubClient['getTrace']>(async () => cloudTraceDoc() as never);
    hookWith(getTrace, { running: true });
    hookWith(getTrace, { events: [] });
    hookWith(getTrace, { enabled: false });
    expect(getTrace).not.toHaveBeenCalled();
  });

  it('clears pending Processing status when a send fails before session creation or before server events arrive', () => {
    const getTrace = vi.fn<HubClient['getTrace']>(async () => cloudTraceDoc() as never);
    const unsent: AdkEvent[] = [
      {
        id: 'local-1',
        invocationId: 'local-1',
        author: 'user',
        timestamp: 1_793_400_000,
        content: { role: 'user', parts: [{ text: 'hello from failed send' }] },
      },
    ];

    const noSession = hookWith(getTrace, { sessionId: null, events: unsent, running: false, sendFailed: true });
    expect(noSession.result.current.status).toBe('waiting');
    expect(deployedPanelStatus(noSession.result.current)).toBeUndefined();

    const failedSse = hookWith(getTrace, { sessionId: SESSION, events: unsent, running: false, runError: '502 Bad Gateway' });
    expect(failedSse.result.current.status).toBe('waiting');
    expect(deployedPanelStatus(failedSse.result.current)).toBeUndefined();
    expect(getTrace).not.toHaveBeenCalled();
  });

  it('keeps processing when BigQuery only ingested the user step so far and marks ready once assistant arrives', async () => {
    const partialDoc = {
      schema_version: 'ATIF-v2.0',
      schema_kind: 'trajectory',
      session_id: SESSION,
      trajectory_id: SESSION,
      agent: { name: 'acc-trace-demo-agent' },
      steps: [{ step_id: 1, source: 'user', start_time: '2026-11-13T17:00:00Z', content: [{ type: 'text', text: 'hello' }] }],
      extensions: { 'com.google.adk': { source: 'bigquery' } },
    };
    const singleTurnEvents = turn('inv-1', 1_793_400_000, 'hello', 'hi there');
    const getTrace = vi.fn<HubClient['getTrace']>(async () => partialDoc as never);
    const { result } = hookWith(getTrace, { events: singleTurnEvents });
    await waitFor(() => expect(getTrace).toHaveBeenCalledTimes(1));
    expect(result.current.status).toBe('processing');
  });

  it('probes Route 7 with session filter first and skips getTrace until telemetry lists a match', async () => {
    let ingested = false;
    const listTraces = vi.fn<HubClient['listTraces']>(async (agent) =>
      ingested
        ? defaultTraceList(agent)
        : {
            schema: 'trace-list/v1',
            agent,
            source: 'cloud_trace',
            content_captured: false,
            bigquery_provisioned: false,
            traces: [],
          },
    );
    const getTrace = vi.fn<HubClient['getTrace']>(async () => cloudTraceDoc() as never);
    const { result, rerender } = hookWith(getTrace, {}, listTraces);

    await waitFor(() => expect(listTraces).toHaveBeenCalledTimes(1));
    expect(listTraces).toHaveBeenCalledWith(
      'acc-trace-demo-agent',
      { env: 'dev', session: SESSION, limit: 1, refresh: true },
      expect.anything(),
    );
    expect(getTrace).not.toHaveBeenCalled();
    expect(result.current.status).toBe('processing');
    expect(result.current.error).toBeNull();

    ingested = true;
    rerender();
    await waitFor(() => expect(result.current.status).toBe('ready'), { timeout: 4000 });
    expect(getTrace).toHaveBeenCalledTimes(1);
  });

  it('waits the default initial settle delay before the first telemetry poll', async () => {
    vi.useFakeTimers();
    const listTraces = vi.fn<HubClient['listTraces']>(async (agent) => defaultTraceList(agent));
    const getTrace = vi.fn<HubClient['getTrace']>(async () => cloudTraceDoc() as never);
    hookWith(getTrace, { initialDelayMs: undefined }, listTraces);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(DEPLOYED_TRACE_INITIAL_DELAY_MS - 100);
    });
    expect(listTraces).not.toHaveBeenCalled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    expect(listTraces).toHaveBeenCalledTimes(1);
  });

  it('treats typed not_found HubError as not ingested yet without surfacing a failure', async () => {
    const getTrace = vi.fn<HubClient['getTrace']>(async () => {
      throw new HubError('missing trace', 404, 'not_found');
    });
    const { result } = hookWith(getTrace);
    await waitFor(() => expect(getTrace).toHaveBeenCalledTimes(1));
    expect(result.current.status).toBe('processing');
    expect(result.current.error).toBeNull();
  });
});

const turn = (inv: string, at: number, ask: string, reply: string): AdkEvent[] => [
  { id: `${inv}-u`, invocationId: inv, author: 'user', timestamp: at, content: { role: 'user', parts: [{ text: ask }] } },
  { id: `${inv}-a`, invocationId: inv, author: 'support_router', timestamp: at + 1, content: { role: 'model', parts: [{ text: reply }] } },
];
const MANY_TURNS: AdkEvent[] = [...turn('inv-1', 1_793_400_000, 'First question', 'First answer'), ...turn('inv-2', 1_793_400_060, 'Second question', 'Second answer')];

const deployed = (over: Partial<DeployedTrace>): DeployedTrace => ({ status: 'processing', tree: null, atif: null, source: null, error: null, ...over });

describe('Trace tab on a deployed chat', () => {
  const renderTab = (d: DeployedTrace, onOpenInTraces = vi.fn(), events: AdkEvent[] = EVENTS) =>
    render(
      <TraceTab
        app="acc-trace-demo-agent"
        sessionId={SESSION}
        events={events}
        invocationId={null}
        onInvocationChange={() => {}}
        local={false}
        envId="dev"
        deployed={d}
        onOpenInTraces={onOpenInTraces}
      />,
      { wrapper: wrapper(newClient()) },
    );

  it('draws the chat’s turns in Operate → Traces’ viewer while telemetry is processing, and opens Traces', () => {
    const { result } = renderHook(() => useDeployedTrace({ app: 'a', sessionId: null, events: EVENTS, running: false, enabled: false }), {
      wrapper: wrapper(newClient()),
    });
    const onOpen = vi.fn();
    renderTab(deployed({ status: 'processing', tree: result.current.tree }), onOpen);
    expect(document.getElementById('adk-trace-deployed-status')?.textContent).toBe(ADK_TRACE_DEPLOYED_PROCESSING);
    // The one trajectory view, compact, built from the chat's events until telemetry arrives, with Waterfall | Context in the toolbar.
    expect(document.getElementById('adk-trace-view')?.getAttribute('data-layout')).toBe('drill');
    expect(screen.getAllByRole('radio').map((r) => r.textContent)).toEqual(['Waterfall', 'Context']);
    expect(document.querySelectorAll('[role="row"][data-row]').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('radio', { name: 'Context' }));
    expect(document.getElementById('adk-trace-run-context-call')).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: 'Waterfall' }));
    expect(ADK_TRACE_OPEN_FULL_PAGE).toBe('Open full page');
    fireEvent.click(screen.getByRole('button', { name: ADK_TRACE_OPEN_FULL_PAGE }));
    expect(onOpen).toHaveBeenCalledOnce();
    expect(screen.queryByText('Traces are in Cloud Trace')).toBeNull();
  });

  it('keeps every turn, and narrows to the turn the chat just ran from the Name header’s Turn filter (`[turn filter]`)', async () => {
    const { result } = renderHook(() => useDeployedTrace({ app: 'a', sessionId: null, events: MANY_TURNS, running: false, enabled: false }), { wrapper: wrapper(newClient()) });
    renderTab(deployed({ status: 'processing', tree: result.current.tree }), vi.fn(), MANY_TURNS);
    // No toggle chip in the toolbar: the filter is the column's, as on every table.
    expect(screen.queryByRole('button', { name: 'All turns' })).toBeNull();
    const turnRows = () => document.querySelectorAll('[role="row"][data-kind="turn"]').length;
    expect(turnRows()).toBe(2);
    const funnel = screen.getByRole('button', { name: 'Filter by Turn' });
    fireEvent.click(funnel);
    fireEvent.click(await screen.findByRole('menuitemcheckbox', { name: /Second question/ }));
    expect(turnRows()).toBe(1);
    expect(document.querySelector('[role="row"][data-kind="turn"]')!.textContent).toContain('Second question');
    fireEvent.click(document.getElementById(`${funnel.id}-clear`)!);
    expect(turnRows()).toBe(2);
  });

  it('opens on the turn of the picked invocation, with the list in front', () => {
    const { result } = renderHook(() => useDeployedTrace({ app: 'a', sessionId: null, events: MANY_TURNS, running: false, enabled: false }), { wrapper: wrapper(newClient()) });
    render(
      <TraceTab app="acc-trace-demo-agent" sessionId={SESSION} events={MANY_TURNS} invocationId="inv-2" onInvocationChange={() => {}} local={false} envId="dev" deployed={deployed({ status: 'processing', tree: result.current.tree })} />,
      { wrapper: wrapper(newClient()) },
    );
    const sel = document.querySelector('[role="row"][aria-selected="true"]')!;
    expect(sel.getAttribute('data-kind')).toBe('turn');
    expect(sel.textContent).toContain('Second question');
    expect(screen.getByRole('treegrid', { name: 'Steps on a timeline' })).toBeTruthy();
  });

  it('names the telemetry source once ready', () => {
    const { result } = renderHook(() => useDeployedTrace({ app: 'a', sessionId: null, events: EVENTS, running: false, enabled: false }), {
      wrapper: wrapper(newClient()),
    });
    renderTab(deployed({ status: 'ready', source: 'bigquery', tree: result.current.tree }));
    expect(document.getElementById('adk-trace-deployed-status')?.textContent).toBe(adkTraceDeployedFrom('bigquery'));
  });
});

describe('deployedPanelStatus', () => {
  it('says where the read stands until telemetry arrives', () => {
    expect(deployedPanelStatus(deployed({ status: 'waiting' }))).toBeUndefined();
    expect(deployedPanelStatus(deployed({ status: 'processing' }))).toBe(ADK_PANEL_TRACE_STATUS_PROCESSING);
    expect(deployedPanelStatus(deployed({ status: 'delayed' }))).toBe(ADK_PANEL_TRACE_STATUS_DELAYED);
  });
});

describe('deployedTracePollDelayMs backoff (#259, #476)', () => {
  it('backs off over ~2 minutes and stops at DEPLOYED_TRACE_MAX_READS', () => {
    expect(DEPLOYED_TRACE_BACKOFF_MS).toEqual([2_000, 5_000, 10_000, 15_000, 30_000, 30_000, 30_000]);
    expect(DEPLOYED_TRACE_MAX_READS).toBe(8);
    expect(deployedTracePollDelayMs(0)).toBe(false);
    expect(DEPLOYED_TRACE_BACKOFF_MS.map((_, i) => deployedTracePollDelayMs(i + 1))).toEqual([
      2_000, 5_000, 10_000, 15_000, 30_000, 30_000, 30_000,
    ]);
    expect(deployedTracePollDelayMs(DEPLOYED_TRACE_MAX_READS)).toBe(false);
  });
});

describe('Option 2a deployed Playground session redirect and Trace run loader (#259, #476)', () => {
  const Where: React.FC = () => {
    const loc = useLocation();
    return <output data-testid="where">{`${loc.pathname}${loc.search}`}</output>;
  };

  it('redirects inbound deployed /playground?...&session=<id> links straight to /traces with zero session-store calls', async () => {
    const listSessions = vi.fn();
    const getRuntimeSession = vi.fn();
    const rows: AgentRow[] = [
      { agent: 'acc-trace-demo-agent', target: 'agent_runtime', env: 'dev', where: 'p/us-central1', state: 'serving', you_can: ['chat'], stage: 'Dev' },
    ];
    testHubClient = createFakeHubClient({
        listAgents: async () => ({ schema: 'agents-list/v1', rows }),
        listSessions,
        getRuntimeSession,
      });

    render(
      <ThemeProvider>
        <PlatformQueryProvider client={testHubClient} queryClient={newClient()}>
          <MemoryRouter initialEntries={[`/agents/acc-trace-demo-agent${ROUTES.DEV_TOOLS_ADK_PLAYGROUND}?try=acc-trace-demo-agent-dev&session=${SESSION}`]}>
            <Routes>
              <Route path={`/agents/:app${ROUTES.DEV_TOOLS_ADK_PLAYGROUND}`} element={<PlaygroundView />} />
              <Route path="*" element={null} />
            </Routes>
            <Where />
          </MemoryRouter>
        </PlatformQueryProvider>
      </ThemeProvider>,
    );

    await waitFor(() => {
      const url = screen.getByTestId('where').textContent ?? '';
      expect(url).toContain(ROUTES.DEV_TOOLS_ADK_TRACES);
      expect(url).toContain('/agents/acc-trace-demo-agent');
      expect(url).toContain(`session=${SESSION}`);
      expect(url).toContain('env=dev');
    });
    expect(listSessions).not.toHaveBeenCalled();
    expect(getRuntimeSession).not.toHaveBeenCalled();
  });

  it('routes deployed loadListRun strictly through Route 8 without calling listSessions or getRuntimeSession', async () => {
    const listSessions = vi.fn();
    const getRuntimeSession = vi.fn();
    const getTrace = vi.fn<HubClient['getTrace']>(async () => cloudTraceDoc() as never);
    const hub = createFakeHubClient({ transport: 'http', listSessions, getRuntimeSession, getTrace } as never);

    const loaded = await loadListRun(hub, 'acc-trace-demo-agent', SESSION, {}, 'dev');
    expect(loaded).not.toBeNull();
    expect(getTrace).toHaveBeenCalled();
    expect(listSessions).not.toHaveBeenCalled();
    expect(getRuntimeSession).not.toHaveBeenCalled();
  });

  it('keeps the last deployed Playground env when opening Operate -> Traces on a local+deployed agent', async () => {
    setLastPlaygroundEnv('acc-trace-demo-agent', 'dev');
    const listTraces = vi.fn<HubClient['listTraces']>(async (_agent, opts) => ({
      schema: 'trace-list/v1',
      agent: 'acc-trace-demo-agent',
      env: opts?.env ?? 'dev',
      source: 'bigquery',
      content_captured: true,
      bigquery_provisioned: true,
      traces: [],
    }));
    const rows: AgentRow[] = [
      { agent: 'acc-trace-demo-agent', target: 'local', where: '/tmp/acc-trace-demo-agent', state: 'linked', you_can: ['chat', 'build'], stage: 'Build' },
      { agent: 'acc-trace-demo-agent', target: 'cloud_run', env: 'dev', where: 'p/us-central1', state: 'serving', you_can: ['chat'], stage: 'Dev' },
    ];
    testHubClient = createFakeHubClient({
      transport: 'http',
      listAgents: async () => ({ schema: 'agents-list/v1', rows }),
      listTraces,
    } as never);

    render(
      <ThemeProvider>
        <PlatformQueryProvider client={testHubClient} queryClient={newClient()}>
          <MemoryRouter initialEntries={[`/agents/acc-trace-demo-agent${ROUTES.DEV_TOOLS_ADK_TRACES}`]}>
            <Routes>
              <Route path={`/agents/:app${ROUTES.DEV_TOOLS_ADK_TRACES}`} element={<TracesView />} />
            </Routes>
          </MemoryRouter>
        </PlatformQueryProvider>
      </ThemeProvider>,
    );

    await waitFor(() => expect(listTraces).toHaveBeenCalledWith('acc-trace-demo-agent', expect.objectContaining({ env: 'dev' }), undefined));
  });
});
