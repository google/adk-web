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
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { PlatformQueryProvider } from '../../../platform/query/index.ts';
import { createFakeHubClient } from '../../../hub/testing/index.ts';
import type { AdkSession } from '../../../platform/core/adkTypes.ts';
import { PlaygroundView } from '../PlaygroundView.tsx';
import { ADK_SESSION_LOADING } from '../../../copy.ts';

afterEach(() => {
  cleanup();
});

describe('Playground session loading state', () => {
  it('shows the thread skeleton while a previous session loads and clears it once loaded', async () => {
    let resolveSession!: (session: AdkSession) => void;
    const pendingSession = new Promise<AdkSession>((resolve) => {
      resolveSession = resolve;
    });

    const client = createFakeHubClient({
      transport: 'http',
      listAgents: async () => ({
        schema: 'agents-list/v1',
        rows: [
          {
            agent: 'file-creator-agent',
            target: 'local',
            where: '/tmp/file-creator-agent',
            state: 'ready',
            stage: 'Build',
            you_can: ['chat'],
          },
        ],
        notes: [],
      }),
      listApps: async () => ['file-creator-agent'],
      listSessions: async () => [{ id: 's-prev', appName: 'file-creator-agent', userId: 'user', state: {}, lastUpdateTime: 1, events: [] }],
      getRuntimeSession: async () => pendingSession,
    });

    render(
      <PlatformQueryProvider client={client}>
        <ThemeProvider>
          <MemoryRouter initialEntries={['/agents/file-creator-agent/playground?session=s-prev']}>
            <Routes>
              <Route path="/agents/:app/playground" element={<PlaygroundView />} />
            </Routes>
          </MemoryRouter>
        </ThemeProvider>
      </PlatformQueryProvider>,
    );

    const status = await screen.findByRole('status', { name: ADK_SESSION_LOADING });
    expect(status.id).toBe('adk-session-loading');
    expect(status.querySelectorAll('[data-skeleton-bone]').length).toBeGreaterThan(0);

    await act(async () => {
      resolveSession({
        id: 's-prev',
        appName: 'file-creator-agent',
        userId: 'user',
        state: {},
        lastUpdateTime: 1,
        events: [
          { id: 'e1', author: 'user', content: { role: 'user', parts: [{ text: 'Hello from earlier' }] } },
          { id: 'e2', author: 'root_agent', content: { role: 'model', parts: [{ text: 'Welcome back!' }] } },
        ],
      });
    });

    await waitFor(() => expect(document.getElementById('adk-session-loading')).toBeNull());
    const log = screen.getByRole('log');
    expect(await within(log).findByText('Hello from earlier')).toBeTruthy();
    expect(within(log).getByText('Welcome back!')).toBeTruthy();
  });

  it('does not show the session loading skeleton on a new empty session', async () => {
    const client = createFakeHubClient({
      transport: 'http',
      listAgents: async () => ({
        schema: 'agents-list/v1',
        rows: [
          {
            agent: 'file-creator-agent',
            target: 'local',
            where: '/tmp/file-creator-agent',
            state: 'ready',
            stage: 'Build',
            you_can: ['chat'],
          },
        ],
        notes: [],
      }),
      listApps: async () => ['file-creator-agent'],
      listSessions: async () => [],
    });

    render(
      <PlatformQueryProvider client={client}>
        <ThemeProvider>
          <MemoryRouter initialEntries={['/agents/file-creator-agent/playground']}>
            <Routes>
              <Route path="/agents/:app/playground" element={<PlaygroundView />} />
            </Routes>
          </MemoryRouter>
        </ThemeProvider>
      </PlatformQueryProvider>,
    );

    await waitFor(() => expect(screen.getByRole('log')).toBeTruthy());
    expect(document.getElementById('adk-session-loading')).toBeNull();
  });
});
