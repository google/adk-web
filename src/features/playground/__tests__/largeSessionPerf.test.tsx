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
import { cleanup, fireEvent, render, renderHook, waitFor } from '@testing-library/react';
import { QueryClient } from '@tanstack/react-query';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { PlatformQueryProvider } from '../../../platform/query/index.ts';
import { createFakeHubClient } from '../../../hub/testing/index.ts';
import type { AdkEvent, AdkSession } from '../../../platform/core/adkTypes.ts';
import { buildTurns, type ThreadUnit } from '../../traces/thread.ts';
import { useSessionList } from '../../traces/useSessionLists.ts';
import { Thread, THREAD_INITIAL_TURNS, THREAD_PAGE_TURNS } from '../Thread.tsx';
import { ToolMarker, argsSummary } from '../Markers.tsx';
import { EventsTab } from '../canvas/EventsTab.tsx';
import { LARGE_SESSION_SETTLE_EVENTS, startSessionRun, stopSessionRun } from '../sessionRuns.ts';
import { adkPanelEventsStatus, adkThreadShowEarlier } from '../../../copy.ts';

afterEach(cleanup);

function makeTurnEvents(turnCount: number, prefix = 't'): AdkEvent[] {
  const out: AdkEvent[] = [];
  for (let i = 0; i < turnCount; i++) {
    const inv = `${prefix}-inv-${i}`;
    out.push({
      id: `${prefix}-u-${i}`,
      invocationId: inv,
      author: 'user',
      timestamp: 1_700_000_000 + i * 2,
      content: { role: 'user', parts: [{ text: `${prefix}-prompt-${i}` }] },
    });
    out.push({
      id: `${prefix}-m-${i}`,
      invocationId: inv,
      author: 'bench_agent',
      timestamp: 1_700_000_001 + i * 2,
      content: { role: 'model', parts: [{ text: `${prefix}-reply-${i}` }] },
    });
  }
  return out;
}

describe('Thread windowing on large sessions', () => {
  it('mounts only the newest window initially, loads older pages on click, expands for selectedEventId, and resets on session switch', () => {
    const total = THREAD_INITIAL_TURNS + THREAD_PAGE_TURNS + 15;
    const eventsA = makeTurnEvents(total, 'a');
    const turnsA = buildTurns(eventsA, false);
    const noop = () => {};

    const { rerender } = render(
      <ThemeProvider>
        <Thread
          events={eventsA}
          turns={turnsA}
          selectedEventId={null}
          onInspect={noop}
          onOpenMessage={noop}
          onViewGraph={noop}
          onViewTrace={noop}
        />
      </ThemeProvider>,
    );

    const log = document.querySelector('[role="log"]')!;
    expect(log.querySelectorAll('section').length).toBe(THREAD_INITIAL_TURNS);
    const loadBtn = document.getElementById('adk-thread-load-earlier')!;
    expect(loadBtn.textContent).toContain(adkThreadShowEarlier(total - THREAD_INITIAL_TURNS));

    fireEvent.click(loadBtn);
    expect(log.querySelectorAll('section').length).toBe(THREAD_INITIAL_TURNS + THREAD_PAGE_TURNS);
    expect(document.getElementById('adk-thread-load-earlier')!.textContent).toContain(adkThreadShowEarlier(15));

    // Selecting an event from turn 0 expands the window to include it.
    rerender(
      <ThemeProvider>
        <Thread
          events={eventsA}
          turns={turnsA}
          selectedEventId="a-m-0"
          onInspect={noop}
          onOpenMessage={noop}
          onViewGraph={noop}
          onViewTrace={noop}
        />
      </ThemeProvider>,
    );
    expect(log.querySelectorAll('section').length).toBe(total);
    expect(document.getElementById('adk-thread-load-earlier')).toBeNull();

    // Switching to another large session resets the window back to THREAD_INITIAL_TURNS.
    const eventsB = makeTurnEvents(total, 'b');
    const turnsB = buildTurns(eventsB, false);
    rerender(
      <ThemeProvider>
        <Thread
          events={eventsB}
          turns={turnsB}
          selectedEventId={null}
          onInspect={noop}
          onOpenMessage={noop}
          onViewGraph={noop}
          onViewTrace={noop}
        />
      </ThemeProvider>,
    );
    expect(log.querySelectorAll('section').length).toBe(THREAD_INITIAL_TURNS);
  });
});

describe('Lazy collapsed tool markers and bounded args summary', () => {
  it('does not mount response details until the tool marker is expanded', () => {
    const unit: Extract<ThreadUnit, { kind: 'tool' }> = {
      kind: 'tool',
      id: 'tool-1',
      eventId: 'e-call',
      responseEventId: 'e-resp',
      invocationId: 'inv-1',
      author: 'bench_agent',
      callId: 'c1',
      name: 'read_file',
      args: { path: 'src/app.ts' },
      response: { body: 'SENSITIVE_LARGE_PAYLOAD_MARKER' },
      status: 'done',
    };
    const { container } = render(
      <ThemeProvider>
        <ToolMarker unit={unit} selected={false} onInspect={() => {}} />
      </ThemeProvider>,
    );

    expect(container.querySelectorAll('pre').length).toBe(0);
    expect(container.textContent).not.toContain('SENSITIVE_LARGE_PAYLOAD_MARKER');

    fireEvent.click(document.getElementById('adk-tool-1')!);
    expect(container.querySelectorAll('pre').length).toBe(2);
    expect(container.textContent).toContain('SENSITIVE_LARGE_PAYLOAD_MARKER');
  });

  it('caps argsSummary length for huge tool arguments including multi-key boundary cases', () => {
    const summary = argsSummary({ payload: 'x'.repeat(5_000) });
    expect(summary.length).toBeLessThanOrEqual(240);
    expect(summary.endsWith('…')).toBe(true);

    const multi = argsSummary({ a: 'y'.repeat(235), b: 'overflow' });
    expect(multi.length).toBeLessThanOrEqual(240);
    expect(multi.endsWith('…')).toBe(true);
  });
});

describe('EventsTab row virtualization', () => {
  it('mounts only a bounded slice of rows while preserving total count and aria-rowcount', () => {
    const events = makeTurnEvents(500, 'ev');
    const { container } = render(
      <ThemeProvider>
        <EventsTab events={events} selectedId={null} onSelect={() => {}} />
      </ThemeProvider>,
    );

    const table = container.querySelector('[role="table"]')!;
    expect(table.getAttribute('aria-rowcount')).toBe(String(events.length + 1));
    expect(document.getElementById('adk-events-toolbar')!.textContent).toContain(adkPanelEventsStatus(events.length));
    const mountedRows = container.querySelectorAll('button[role="row"]').length;
    expect(mountedRows).toBeGreaterThan(0);
    expect(mountedRows).toBeLessThan(80);
  });

  it('clamps stale scrollTop when the event list shrinks or resets to empty then regrows', () => {
    const bigEvents = makeTurnEvents(500, 'big');
    const smallEvents = makeTurnEvents(3, 'small');
    const { container, rerender } = render(
      <ThemeProvider>
        <EventsTab events={bigEvents} selectedId={null} onSelect={() => {}} />
      </ThemeProvider>,
    );

    // Simulate deep scroll in the big session's scroller.
    const scroller = container.querySelector('.custom-scrollbar-content') as HTMLElement;
    expect(scroller).toBeTruthy();
    Object.defineProperty(scroller, 'scrollTop', { value: 40_000, configurable: true, writable: true });
    fireEvent.scroll(scroller);

    // Transition through empty (New session) then small list: must render all 6 small rows, never blank.
    rerender(
      <ThemeProvider>
        <EventsTab events={[]} selectedId={null} onSelect={() => {}} />
      </ThemeProvider>,
    );
    rerender(
      <ThemeProvider>
        <EventsTab events={smallEvents} selectedId={null} onSelect={() => {}} />
      </ThemeProvider>,
    );
    expect(container.querySelectorAll('button[role="row"]').length).toBe(smallEvents.length);
  });
});

describe('useSessionList deferred title resolution', () => {
  it('skips full-session getSession calls while resolveTitles is false, uses knownTitles, and resolves prioritySessionIds', async () => {
    const fetchedIds: string[] = [];
    const client = createFakeHubClient({
      transport: 'http',
      listAgents: async () => ({
        schema: 'agents-list/v1',
        rows: [{ agent: 'bench', target: 'local', where: '/tmp/bench', state: 'ready', stage: 'Build', you_can: ['chat'] }],
        notes: [],
      }),
      listSessions: async () => [
        { id: 's-active', appName: 'bench', userId: 'user', state: {}, lastUpdateTime: 30, events: [] },
        { id: 's-other', appName: 'bench', userId: 'user', state: {}, lastUpdateTime: 20, events: [] },
        { id: 's-parent', appName: 'bench', userId: 'user', state: {}, lastUpdateTime: 10, events: [] },
      ],
      getRuntimeSession: async (_target, _app, id) => {
        fetchedIds.push(id);
        return {
          id,
          appName: 'bench',
          userId: 'user',
          state: {},
          lastUpdateTime: 10,
          events: [{ id: `u-${id}`, author: 'user', content: { role: 'user', parts: [{ text: `Title ${id}` }] } }],
        };
      },
    });

    const Wrapper: React.FC<{ children: React.ReactNode }> = ({ children }) => (
      <PlatformQueryProvider client={client}>{children}</PlatformQueryProvider>
    );

    const knownTitles = new Map([['s-active', 'Active title']]);
    const skipSessionIds = new Set(['s-active']);
    const { result, rerender } = renderHook(
      ({ resolveTitles }: { resolveTitles: boolean }) =>
        useSessionList('bench', 'user', {
          resolveTitles,
          knownTitles,
          skipSessionIds,
          prioritySessionIds: ['s-parent'],
        }),
      { initialProps: { resolveTitles: false }, wrapper: Wrapper },
    );

    await waitFor(() => expect(result.current?.length).toBe(3));
    await waitFor(() => expect(result.current?.find((s) => s.id === 's-parent')?.title).toBe('Title s-parent'));
    expect(result.current?.find((s) => s.id === 's-active')?.title).toBe('Active title');
    expect(fetchedIds).toEqual(['s-parent']);

    rerender({ resolveTitles: true });
    await waitFor(() => expect(result.current?.find((s) => s.id === 's-other')?.title).toBe('Title s-other'));
    expect(fetchedIds).toEqual(['s-parent', 's-other']);
  });
});

describe('startSessionRun large-session settle skip', () => {
  const session: AdkSession = { id: 's-big', appName: 'bench', userId: 'user', state: {}, events: [], lastUpdateTime: 0 };

  it('skips full-session fetchSession on clean completion for large sessions and strips partial chunks', async () => {
    const client = new QueryClient();
    const initialEvents = makeTurnEvents(LARGE_SESSION_SETTLE_EVENTS / 2, 'h');
    const fetchSession = vi.fn<(_: string) => Promise<AdkSession>>();

    const result = await startSessionRun({
      key: 'local|bench|user|s-big',
      app: 'bench',
      runUser: 'user',
      session,
      initialEvents,
      initialState: { k: 1 },
      localId: 'local-1',
      request: { appName: 'bench', userId: 'user', sessionId: 's-big', newMessage: { role: 'user', parts: [{ text: 'hi' }] }, streaming: true },
      client,
      runSse: async (_body, handlers) => {
        handlers.onEvent({ id: 'p1', invocationId: 'inv-new', author: 'bench', partial: true, content: { role: 'model', parts: [{ text: 'hel' }] } });
        handlers.onEvent({
          id: 'f1',
          invocationId: 'inv-new',
          author: 'bench',
          partial: false,
          content: { role: 'model', parts: [{ text: 'hello' }] },
          actions: { stateDelta: { k: 2 } },
        });
      },
      fetchSession,
      appendEvent: (prev, ev) => [...prev, ev],
      isReplacementUserEvent: () => false,
    });

    expect(fetchSession).not.toHaveBeenCalled();
    expect(result?.completion.settled).toBeNull();
    expect(result?.completion.fallbackState).toEqual({ k: 2 });
    expect(result?.completion.fallbackEvents.some((e) => e.partial)).toBe(false);
    expect(result?.completion.fallbackEvents.at(-1)?.id).toBe('f1');
  });

  it('still calls fetchSession when aborted on a large session', async () => {
    const client = new QueryClient();
    const key = 'local|bench|user|s-big-abort';
    const initialEvents = makeTurnEvents(LARGE_SESSION_SETTLE_EVENTS / 2, 'h');
    const settledSession: AdkSession = { ...session, events: initialEvents };
    const fetchSession = vi.fn<(_: string) => Promise<AdkSession>>().mockResolvedValue(settledSession);

    const result = await startSessionRun({
      key,
      app: 'bench',
      runUser: 'user',
      session,
      initialEvents,
      initialState: {},
      localId: 'local-1',
      request: { appName: 'bench', userId: 'user', sessionId: 's-big', newMessage: { role: 'user', parts: [{ text: 'hi' }] }, streaming: true },
      client,
      runSse: async (_body, handlers) => {
        stopSessionRun(client, key);
        expect(handlers.signal?.aborted).toBe(true);
      },
      fetchSession,
      appendEvent: (prev, ev) => [...prev, ev],
      isReplacementUserEvent: () => false,
    });

    expect(fetchSession).toHaveBeenCalledWith('s-big');
    expect(result?.completion.settled).toBe(settledSession);
    expect(result?.completion.error).toBeNull();
  });
});
