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

// "Replay from here" in the full Playground: the Trace tab's user step starts a new chat. A fork seeds the new
// session with the turns before the step and sends only its message; when the server cannot take the events, the
// earlier messages are re-sent one run at a time, and that queue ends with Stop, a failed send, an approval or a switch.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { HubError } from '../../../hub/index.ts';
import { listApps, type SessionSeed } from '../../../platform/core/runtimeScope.ts';
import { createSession, deleteSession, getSession, getSessionTrace, listSessions, ownsSessions, runSse } from '../../traces/adkSessions.ts';
import type { AdkEvent, AdkSession, AdkSpan } from '../../../platform/core/adkTypes.ts';
import { mockViewport, restoreViewport } from '../../../ui/shared/testing/viewport.ts';
import { PlaygroundView } from '../PlaygroundView.tsx';

import { PlatformQueryProvider, type HubClient } from '../../../platform/query/index.ts';

let testHubClient: HubClient | undefined;
vi.mock('../../traces/adkSessions.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../traces/adkSessions.ts')>()),
  listSessions: vi.fn(),
  getSession: vi.fn(),
  createSession: vi.fn(),
  deleteSession: vi.fn(),
  getSessionTrace: vi.fn(),
  runSse: vi.fn(),
  ownsSessions: vi.fn(() => false),
}));
vi.mock('../../../platform/core/runtimeScope.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../platform/core/runtimeScope.ts')>()),
  listApps: vi.fn(async () => ['support_agent']),
}));
vi.setConfig({ testTimeout: 30_000 });

const ev = (id: string, inv: string, author: string, role: 'user' | 'model', text: string, t: number, extra: Partial<AdkEvent> = {}): AdkEvent => ({
  id,
  invocationId: inv,
  author,
  timestamp: t,
  content: { role, parts: [{ text }] },
  ...extra,
});
const session = (events: AdkEvent[]): AdkSession => ({ id: 's1', appName: 'support_agent', userId: 'user', state: {}, lastUpdateTime: 4, events });
const history = (extra: Partial<AdkEvent> = {}) => [
  ev('u1', 'inv-1', 'user', 'user', 'First question', 1),
  ev('m1', 'inv-1', 'support_agent', 'model', 'First answer', 2, { actions: { stateDelta: { topic: 'billing' } }, ...extra }),
  ev('u2', 'inv-2', 'user', 'user', 'Second question', 3),
  ev('m2', 'inv-2', 'support_agent', 'model', 'Second answer', 4),
];
const span = (id: string, trace: string, inv: string, t: number): AdkSpan => ({ name: 'invoke_agent support_agent', span_id: id, trace_id: trace, parent_span_id: null, start_time: t * 1e9, end_time: (t + 1) * 1e9, attributes: { 'gcp.vertex.agent.invocation_id': inv } });
const SPANS = [span('a', 't1', 'inv-1', 1), span('b', 't2', 'inv-2', 3)];

const renderView = (tab = '&tab=trace') =>
  render(
    <MemoryRouter initialEntries={[`/agents/support_agent/playground?session=s1${tab}`]}>
      <ThemeProvider>
        <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <PlaygroundView />
        </PlatformQueryProvider>
      </ThemeProvider>
    </MemoryRouter>,
  );

const sent = () => vi.mocked(runSse).mock.calls.map(([, body]) => (body.newMessage.parts?.[0] as { text?: string } | undefined)?.text);
const seededCalls = () => vi.mocked(createSession).mock.calls.filter((c) => c[4]);
/** A run that stays open until its signal aborts, or `finish()` is called. */
const openRun = () => {
  let finish!: () => void;
  const run = (_hub: unknown, _body: unknown, handlers: { signal?: AbortSignal }) =>
    new Promise<void>((resolve) => {
      finish = resolve;
      handlers.signal?.addEventListener('abort', () => resolve());
    });
  return { run, finish: () => finish() };
};

let created = 0;
const useServer = (events: AdkEvent[], opts: { seedOk?: boolean; echoEvents?: boolean; failWith?: HubError; state?: Record<string, unknown> } = {}) => {
  const { seedOk = true, echoEvents = true, failWith, state = {} } = opts;
  // The server keeps what each session was created with; a new chat starts empty.
  vi.mocked(getSession).mockImplementation(async (_hub, _a, _u, id) => (id === 's1' ? { ...session(events), state } : { ...session([]), id }));
  vi.mocked(listSessions).mockResolvedValue([session(events)]);
  vi.mocked(createSession).mockImplementation(async (_hub, _app, _user, _env, seed?: SessionSeed) => {
    if (seed && failWith) throw failWith;
    if (seed && !seedOk) throw new HubError('Session initialization event 1 cannot include event actions.', 400, 'INVALID_ARGUMENT');
    return { ...session(echoEvents ? (seed?.events ?? []) : []), id: `s${2 + created++}`, state: seed?.state ?? {} };
  });
};

beforeEach(() => {
  created = 0;
  vi.mocked(listApps).mockResolvedValue(['support_agent']);
  vi.mocked(ownsSessions).mockReturnValue(false);
  window.localStorage.clear();
  window.sessionStorage.clear();
  testHubClient = undefined;
  vi.mocked(getSessionTrace).mockResolvedValue(SPANS);
  vi.mocked(runSse).mockResolvedValue();
  vi.mocked(deleteSession).mockResolvedValue();
  useServer(history());
});
afterEach(() => {
  cleanup();
  restoreViewport();
  vi.resetAllMocks();
  testHubClient = undefined;
});

const openStep = async (message = 'Second question') => {
  const row = await waitFor(() => {
    const rows = [...document.querySelectorAll<HTMLElement>('#adk-trace-view [role="row"][data-row^="s"]')].filter((r) => r.textContent?.includes(message));
    expect(rows.length).toBeGreaterThan(0);
    return rows[0];
  }, { timeout: 5000 });
  fireEvent.click(row);
};
const replayButton = () => screen.findByRole('button', { name: 'Replay from here' });
const replay = async () => {
  renderView();
  await openStep();
  fireEvent.click(await replayButton());
};

describe('Replay from here: a fork', () => {
  it('seeds the new session with the turns before the step and sends only the step’s message', async () => {
    await replay();
    await waitFor(() => expect(sent()).toEqual(['Second question']), { timeout: 5000 });
    expect(createSession).toHaveBeenCalledTimes(1);
    const seed = seededCalls()[0][4]!;
    expect(seed.events.map((e) => e.id)).toEqual(['u1', 'm1']);
    expect(seed.events.every((e) => !('actions' in e))).toBe(true);
    expect(seed.state).toEqual({ topic: 'billing' });
    expect(vi.mocked(runSse).mock.calls[0][1].sessionId).toBe('s2');
  });

  it('keeps the state it can: the session’s own, minus app-wide keys and what the step’s run changed', async () => {
    const events = history();
    events[3] = { ...events[3], actions: { stateDelta: { later: 'y' } } };
    useServer(events, { state: { topic: 'billing', kept: 1, later: 'y', 'app:global': 1, 'user:name': 'x', 'temp:t': 1 } });
    await replay();
    await waitFor(() => expect(sent()).toEqual(['Second question']), { timeout: 5000 });
    expect(seededCalls()[0][4]!.state).toEqual({ topic: 'billing', kept: 1 });
  });

  it('focuses the new chat’s box after the click', async () => {
    await replay();
    await waitFor(() => expect(sent()).toEqual(['Second question']), { timeout: 5000 });
    await waitFor(() => expect(document.activeElement).toBe(screen.getByPlaceholderText('Message support_agent')), { timeout: 3000 });
  });

  it('deletes the fork when a message is sent by hand while it is being created (and never creates it if sent before)', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    vi.mocked(createSession).mockImplementationOnce(async (_hub, _a, _u, _e, seed) => {
      await gate;
      return { ...session(seed?.events ?? []), id: 's9' };
    });
    renderView();
    await openStep();
    fireEvent.click(await replayButton());
    await waitFor(() => expect(seededCalls()).toHaveLength(1), { timeout: 5000 });
    fireEvent.input(await screen.findByPlaceholderText('Message support_agent'), { target: { value: 'By hand' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send prompt' }));
    release();
    await waitFor(() => expect(deleteSession).toHaveBeenCalledWith(expect.anything(), 'support_agent', expect.any(String), 's9'), { timeout: 5000 });
    expect(sent()).toEqual(['By hand']);
  });

  it('on a phone, closes the side so the new chat shows', async () => {
    mockViewport(390);
    renderView('');
    fireEvent.click((await screen.findAllByRole('button', { name: 'View trace' })).at(-1)!);
    await openStep();
    fireEvent.click(await replayButton());
    await waitFor(() => expect(sent()).toEqual(['Second question']), { timeout: 5000 });
    await waitFor(() => expect(document.getElementById('adk-canvas')).toBeNull());
    expect(document.querySelector('[data-acc-settings-panel-slot]')).toBeNull();
  });
});

describe('Replay from here: the fallback re-run', () => {
  it('re-sends the earlier messages, then the step’s, when the server answers 400', async () => {
    useServer(history(), { seedOk: false });
    await replay();
    await waitFor(() => expect(sent()).toEqual(['First question', 'Second question']), { timeout: 5000 });
    expect(seededCalls()).toHaveLength(1);
  });

  it('falls back, and removes the empty session, when the server ignores the events', async () => {
    useServer(history(), { echoEvents: false });
    await replay();
    await waitFor(() => expect(sent()).toEqual(['First question', 'Second question']), { timeout: 5000 });
    expect(deleteSession).toHaveBeenCalledWith(expect.anything(), 'support_agent', expect.any(String), 's2');
  });

  it('falls back without asking the server when an earlier event is ADK’s own approval call', async () => {
    // (An answered call: the mock server returns this history for every session, and an open call would end the queue.)
    useServer(history({ content: { role: 'model', parts: [{ functionCall: { id: 'c', name: 'adk_request_confirmation' } }, { functionResponse: { id: 'c', name: 'adk_request_confirmation', response: {} } }] } }));
    await replay();
    await waitFor(() => expect(sent()).toEqual(['First question', 'Second question']), { timeout: 5000 });
    expect(seededCalls()).toHaveLength(0);
  });

  it.each([
    ['a 503', new HubError('upstream down', 503, 'unavailable')],
    ['a 413', new HubError('too large', 413, 'payload_too_large')],
    ['a network error', new Error('Failed to fetch')],
  ])('shows an error, and re-runs nothing, on %s', async (_name, failWith) => {
    useServer(history(), { failWith: failWith as HubError });
    await replay();
    expect((await screen.findByRole('alert', {}, { timeout: 5000 })).textContent).toContain('Couldn’t start the replay: ');
    expect(sent()).toEqual([]);
  });

  it('asks before re-running when the agent keeps its own sessions, and re-runs only on a yes', async () => {
    vi.mocked(ownsSessions).mockReturnValue(true);
    await replay();
    expect(await screen.findByText('Re-run earlier prompts?')).toBeTruthy();
    expect(document.activeElement?.id).toBe('adk-replay-rerun-cancel');
    fireEvent.click(document.getElementById('adk-replay-rerun-cancel')!);
    await new Promise((r) => setTimeout(r, 300));
    expect(sent()).toEqual([]);
    expect(seededCalls()).toHaveLength(0);

    fireEvent.click(await replayButton());
    fireEvent.click(await screen.findByRole('button', { name: 'Re-run prompts' }));
    await waitFor(() => expect(sent()).toEqual(['First question', 'Second question']), { timeout: 5000 });
    expect(seededCalls()).toHaveLength(0);
  });

  it('Stop ends the queue', async () => {
    useServer(history(), { seedOk: false });
    const first = openRun();
    vi.mocked(runSse).mockImplementationOnce(first.run as never);
    await replay();
    await waitFor(() => expect(sent()).toEqual(['First question']), { timeout: 5000 });
    fireEvent.click(await screen.findByRole('button', { name: 'Stop generation' }));
    await new Promise((r) => setTimeout(r, 300));
    expect(sent()).toEqual(['First question']);
    expect(await screen.findByText('Replay stopped. Not sent: “Second question”')).toBeTruthy();
  });

  it('a failed send ends the queue', async () => {
    useServer(history(), { seedOk: false });
    vi.mocked(runSse).mockRejectedValueOnce(new Error('boom'));
    await replay();
    await waitFor(() => expect(sent()).toEqual(['First question']), { timeout: 5000 });
    await new Promise((r) => setTimeout(r, 300));
    expect(sent()).toEqual(['First question']);
    expect(await screen.findByText('Replay stopped. Not sent: “Second question”')).toBeTruthy();
  });

  it('opening a new session mid-queue drops the rest', async () => {
    useServer(history(), { seedOk: false });
    const first = openRun();
    vi.mocked(runSse).mockImplementationOnce(first.run as never);
    await replay();
    await waitFor(() => expect(sent()).toEqual(['First question']), { timeout: 5000 });
    fireEvent.click(document.getElementById('adk-playground-new-session')!);
    first.finish();
    await new Promise((r) => setTimeout(r, 500));
    expect(sent()).toEqual(['First question']);
    expect(createSession).toHaveBeenCalledTimes(2);
  });

  it('a run that ends on an approval waits for the person', async () => {
    useServer(history(), { seedOk: false });
    const open: AdkEvent = { id: 'c1', invocationId: 'inv-n', author: 'support_agent', content: { role: 'model', parts: [{ functionCall: { id: 'call-1', name: 'refund', args: {} } }] }, longRunningToolIds: ['call-1'] };
    // The server's copy of the new chat ends on the unanswered call.
    vi.mocked(getSession).mockImplementation(async (_hub, _a, _u, id) => (id === 's1' ? session(history()) : { ...session([ev('n1', 'inv-n', 'user', 'user', 'First question', 5), open]), id }));
    await replay();
    await waitFor(() => expect(sent()).toEqual(['First question']), { timeout: 5000 });
    await new Promise((r) => setTimeout(r, 400));
    expect(sent()).toEqual(['First question']);
    expect(await screen.findByText('Replay stopped. Not sent: “Second question”')).toBeTruthy();
  });
});

describe('Replay from here: where it is offered', () => {
  it('is gone while a turn runs', async () => {
    renderView();
    await openStep();
    await replayButton();
    vi.mocked(runSse).mockImplementationOnce(openRun().run as never);
    fireEvent.input(await screen.findByPlaceholderText('Message support_agent'), { target: { value: 'Another' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send prompt' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Replay from here' })).toBeNull());
  });

  it('is not offered for a run whose invocation is unknown or not in the events', async () => {
    vi.mocked(getSessionTrace).mockResolvedValue([span('a', 't1', 'inv-1', 1), { ...span('b', 't2', 'inv-2', 3), attributes: {} }]);
    renderView();
    await openStep();
    await new Promise((r) => setTimeout(r, 300));
    expect(screen.queryByRole('button', { name: 'Replay from here' })).toBeNull();
  });

  it('keeps its status region mounted while the notice changes', async () => {
    useServer(history(), { seedOk: false });
    vi.mocked(runSse).mockRejectedValueOnce(new Error('boom'));
    await replay();
    const region = await waitFor(() => document.getElementById('adk-replay-notice')!);
    await screen.findByText(/Replay stopped/);
    expect(document.getElementById('adk-replay-notice')).toBe(region);
    expect(region.getAttribute('role')).toBe('status');
  });

  it('is not offered for a cloud-only agent (nor does it read the runtime session store, #476)', async () => {
    vi.mocked(listApps).mockResolvedValue(['other_agent']);
    vi.mocked(runSse).mockImplementation(async (_hub, _req, opts) => {
      for (const e of history()) opts.onEvent(e);
    });
    render(
      <MemoryRouter initialEntries={['/agents/support_agent/playground?try=support_agent-dev&tab=trace']}>
        <ThemeProvider>
          <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
            <PlaygroundView />
          </PlatformQueryProvider>
        </ThemeProvider>
      </MemoryRouter>,
    );
    fireEvent.input(await screen.findByPlaceholderText('Message support_agent'), { target: { value: 'Second question' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send prompt' }));
    await openStep();
    await new Promise((r) => setTimeout(r, 300));
    expect(getSession).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Replay from here' })).toBeNull();
  });
});
