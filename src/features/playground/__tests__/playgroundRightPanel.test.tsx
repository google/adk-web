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
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ADK_PANEL_ID } from '../PlaygroundPanel.tsx';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { registerArchetype } from '../../../archetypes/registry.ts';
import { createFakeHubClient } from '../../../hub/testing/index.ts';
import type { AdkEvent } from '../../../platform/core/adkTypes.ts';
import { buildTurns } from '../../traces/thread.ts';
import { Thread } from '../Thread.tsx';
import {
  ADK_PANEL_TRACE_STATUS_CLOUD,
  ADK_PANEL_TRACE_STATUS_UNAVAILABLE,
} from '../../../copy.ts';
import {
  PlaygroundView,
  playgroundOpenSource,
  setPlaygroundTrackListener,
  type PlaygroundTrackEvent,
} from '../PlaygroundView.tsx';

import { type HubClient, PlatformQueryProvider } from '../../../platform/query/index.ts';

let testHubClient: HubClient | undefined;
const INV = 'inv-1';
const TURN_EVENTS: AdkEvent[] = [
  { id: 'u1', author: 'user', invocationId: INV, timestamp: 1, content: { role: 'user', parts: [{ text: 'Check order A1001' }] } },
  {
    id: 'c1',
    author: 'support_agent',
    invocationId: INV,
    timestamp: 2,
    usageMetadata: { totalTokenCount: 180 },
    content: { role: 'model', parts: [{ functionCall: { id: 'call-1', name: 'lookup_order', args: { order_id: 'A1001' } } }] },
  },
  {
    id: 'r1',
    author: 'support_agent',
    invocationId: INV,
    timestamp: 3,
    content: { role: 'user', parts: [{ functionResponse: { id: 'call-1', name: 'lookup_order', response: { status: 'shipped' } } }] },
  },
  {
    id: 'm1',
    author: 'shipping_specialist',
    invocationId: INV,
    timestamp: 4,
    usageMetadata: { totalTokenCount: 300 },
    content: { role: 'model', parts: [{ text: 'Order A1001 has shipped.' }] },
  },
];

const renderView = (initialEntry: string) =>
  render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <ThemeProvider>
        <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <PlaygroundView />
        </PlatformQueryProvider>
      </ThemeProvider>
    </MemoryRouter>,
  );

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  testHubClient = undefined;
});

afterEach(() => {
  cleanup();
  setPlaygroundTrackListener(null);
  testHubClient = undefined;
});

// The Playground always draws the right-hand Session panel and its Graph / Trace / Events canvas: the
// `light` layout that hid them is retired.
describe('Playground right-hand panel and canvas', () => {
  it('opens a message in the canvas and keeps the turn actions (no Open run chips)', () => {
    const turns = buildTurns(TURN_EVENTS, false);
    const onOpenMessage = vi.fn();
    render(
      <ThemeProvider>
        <Thread
          turns={turns}
          rootAgent="support_agent"
          selectedEventId={null}
          onInspect={vi.fn()}
          onOpenMessage={onOpenMessage}
          onViewGraph={vi.fn()}
          onViewTrace={vi.fn()}
          runMs={new Map([[INV, 420]])}
        />
      </ThemeProvider>,
    );
    expect(screen.getByRole('button', { name: 'View graph' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'View trace' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Inspect event' })).toBeTruthy();
    expect(document.getElementById(`adk-turn-open-run-${INV}`)).toBeNull();
    expect(document.getElementById(`adk-turn-chip-${INV}-tools`)).toBeNull();
    fireEvent.click(screen.getByText('Check order A1001'));
    expect(onOpenMessage).toHaveBeenCalledWith('u1', 'event');
    fireEvent.click(screen.getByText('Order A1001 has shipped.'));
    expect(onOpenMessage).toHaveBeenCalledWith('m1', 'event');
  });

  it('shows the Session panel and the header panel toggle, even with a retired light layout stored', async () => {
    window.localStorage.setItem('adk.playgroundLayout', 'light');
    const tracked: PlaygroundTrackEvent[] = [];
    setPlaygroundTrackListener((e) => tracked.push(e));
    renderView('/agents/support_agent/playground');
    expect(tracked).toContainEqual({ type: 'playground_open', source: 'nav' });
    await waitFor(() => expect(document.getElementById(ADK_PANEL_ID)).toBeTruthy());
    expect(document.getElementById(`${ADK_PANEL_ID}-graph`)).toBeTruthy();
    expect(document.getElementById(`${ADK_PANEL_ID}-trace`)).toBeTruthy();
    expect(document.getElementById(`${ADK_PANEL_ID}-events`)).toBeTruthy();
    // The panel's ✕ closes the right side; the header's toggle brings it back.
    expect(document.getElementById('adk-playground-header-panel')).toBeNull();
    fireEvent.click(document.getElementById(`${ADK_PANEL_ID}-close`)!);
    fireEvent.click((await waitFor(() => document.getElementById('adk-playground-header-panel')!))!);
    await waitFor(() => expect(document.getElementById(ADK_PANEL_ID)).toBeTruthy());
    expect(document.getElementById('adk-playground-try')).toBeNull();
    expect(document.getElementById('adk-playground-source-switch')).toBeNull();
    await waitFor(() => expect(document.getElementById('adk-playground-splash')).toBeTruthy());
  });

  it('opens a ?tab= deep link in the canvas, with a module sample session banner in the thread', async () => {
    const SampleBanner: React.FC = () => <div id="fake-sample-banner" />;
    const unregister = registerArchetype({
      id: 'fake-sample-module',
      label: 'Fake Sample',
      claims: (n) => (n.kind === 'fake-sample' ? 2 : false),
      playground: {
        samples: [
          {
            id: 'fake-sample-session',
            title: 'Fake sample session',
            listedFor: (app) => app === 'support_agent',
            opensFor: (app) => app === 'support_agent',
            ownsEvent: (id) => id === 'fs-1',
            session: (app, userId) => ({
              id: 'fake-sample-session',
              appName: app,
              userId,
              state: {},
              lastUpdateTime: 1,
              events: [{ id: 'fs-1', author: 'user', invocationId: 'inv-fs', timestamp: 1, content: { role: 'user', parts: [{ text: 'Hello sample' }] } }],
            }),
            summary: (app, userId) => ({ id: 'fake-sample-session', appName: app, userId, state: {}, events: [], lastUpdateTime: 1 }),
            run: async () => {},
            eventTrace: () => ({}),
            remove: () => {},
            Banner: SampleBanner,
          },
        ],
      },
    });
    try {
      renderView('/agents/support_agent/playground?tab=trace');
      await waitFor(() => expect(document.getElementById('adk-canvas')).toBeTruthy());
      await waitFor(() => expect(document.getElementById('fake-sample-banner')).toBeTruthy());
    } finally {
      unregister();
    }
  });

  it('keeps Compact in More for a local session when a module supports compaction, without Talk to a deployed agent or header archetype badge', async () => {
    const unregister = registerArchetype({
      id: 'fake-compact-module',
      label: 'Fake Compact',
      claims: (n) => (n.name === 'support_agent' ? 10 : false),
      playground: {
        canCompactSession: (app) => app === 'support_agent',
        compactSession: async () => ({}),
      },
    });
    try {
      renderView('/agents/support_agent/playground?session=support_agent-session-1');
      await waitFor(() => expect(document.getElementById('adk-playground-header-more')).toBeTruthy());
      expect(document.getElementById('adk-header-agent-kind')).toBeNull();
      fireEvent.click(document.getElementById('adk-playground-header-more')!);
      expect(await screen.findByText('Compact context now')).toBeTruthy();
      expect(document.getElementById('adk-menu-try')).toBeNull();
    } finally {
      unregister();
    }
  });

  it('classifies how the Playground was opened', () => {
    expect(playgroundOpenSource(new URLSearchParams('app=support_agent'))).toBe('nav');
    expect(playgroundOpenSource(new URLSearchParams('app=support_agent&session=s1'))).toBe('link');
    expect(playgroundOpenSource(new URLSearchParams('app=support_agent&entry=adk-web'))).toBe('handoff');
  });

  it('shows Not available (not In Cloud Trace) when a reachable local runtime has no session trace route', async () => {
    const base = createFakeHubClient();
    const traceRequests: string[] = [];
    testHubClient = createFakeHubClient({
        getInfo: async () => ({
          ...(await base.getInfo()),
          runtimes: [
            {
              agent: 'support_agent',
              reachable: true,
              routes: ['GET /list-apps', 'POST /run_sse', 'GET /apps/{app_name}/app-info'],
              harness: false,
              debug_trace: false,
            },
          ],
        }),
        runtime: (target) => ({
          ...base.runtime(target),
          request: (async (path: string, opts?: unknown) => {
            if (path.startsWith('/debug/trace/session/')) traceRequests.push(path);
            return base.runtime(target).request(path, opts as never);
          }) as ReturnType<HubClient['runtime']>['request'],
        }),
      });

    renderView('/agents/support_agent/playground?session=support_agent-session-1');
    const traceRow = await waitFor(() => document.getElementById(`${ADK_PANEL_ID}-trace`)!);
    await waitFor(() => expect(traceRow.textContent).toContain(ADK_PANEL_TRACE_STATUS_UNAVAILABLE));
    expect(traceRow.textContent).not.toContain(ADK_PANEL_TRACE_STATUS_CLOUD);
    expect(traceRequests).toEqual([]);
  });

  it('refreshes hub info once a cold local runtime answers and fetches session traces', async () => {
    const base = createFakeHubClient();
    let infoCalls = 0;
    let traceCalls = 0;
    testHubClient = createFakeHubClient({
        getInfo: async () => {
          infoCalls += 1;
          return {
            ...(await base.getInfo()),
            runtimes: [
              infoCalls === 1
                ? { agent: 'support_agent', reachable: false, routes: [], harness: false, debug_trace: false }
                : {
                    agent: 'support_agent',
                    reachable: true,
                    routes: [
                      'GET /list-apps',
                      'GET /apps/{app_name}/app-info',
                      'GET /debug/trace/session/{session_id}',
                      'GET /debug/trace/{event_id}',
                    ],
                    harness: false,
                    debug_trace: true,
                  },
            ],
          };
        },
        runtime: (target) => ({
          ...base.runtime(target),
          request: (async (path: string, opts?: unknown) => {
            if (path === '/debug/trace/session/support_agent-session-1') {
              traceCalls += 1;
              return [
                {
                  name: 'invocation',
                  span_id: '10',
                  trace_id: '20',
                  parent_span_id: null,
                  start_time: 1_000_000_000,
                  end_time: 1_500_000_000,
                  attributes: { 'gcp.vertex.agent.invocation_id': 'inv-1' },
                },
              ];
            }
            return base.runtime(target).request(path, opts as never);
          }) as ReturnType<HubClient['runtime']>['request'],
        }),
      });

    renderView('/agents/support_agent/playground?session=support_agent-session-1');
    await waitFor(() => expect(infoCalls).toBeGreaterThanOrEqual(2));
    await waitFor(() => expect(traceCalls).toBeGreaterThanOrEqual(1));
    await waitFor(() =>
      expect(document.getElementById(`${ADK_PANEL_ID}-trace`)?.textContent).toContain('1 run'),
    );
  });

  it('defaults Stream responses to on and lets the user toggle it off', async () => {
    renderView('/agents/support_agent/playground');
    const toggle = await waitFor(() => {
      const el = document.getElementById(`${ADK_PANEL_ID}-streaming`);
      expect(el).toBeTruthy();
      return el!;
    });
    expect(toggle).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-checked', 'false');
  });
});
