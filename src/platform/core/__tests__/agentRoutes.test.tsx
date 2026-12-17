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

// The agent routes: `/agents/:app/<stage>` for one agent, `/<stage>` for all, and the page key that keeps a page across agents.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { agentOfPath, appOfHash, stripAgent } from '../../../routes.ts';

const page = (name: string) => () => <div data-testid="page">{name}</div>;
vi.mock('../../../features/playground/PlaygroundView.tsx', () => ({ PlaygroundView: page('playground') }));
vi.mock('../../../features/inspector/InspectorView.tsx', () => ({ InspectorView: page('inspector') }));
vi.mock('../../../features/home/HomeView.tsx', () => ({ HomeView: page('home') }));
vi.mock('../../../features/agent/overview/AgentOverviewPage.tsx', () => ({ AgentOverviewPage: page('overview') }));
// The gate and the stage guard read the hub: here they only say which agent they were asked about.
vi.mock('../../../features/agent/AgentGate.tsx', () => ({ AgentGate: ({ app, children }: { app: string; children: React.ReactNode }) => <div data-testid="gate" data-app={app}>{children}</div> }));
vi.mock('../../../features/navigation/NotForAgent.tsx', () => ({ StageGuard: ({ children }: { children: React.ReactNode }) => <>{children}</> }));

const { AppRoutes, pageKeyOf } = await import('../../../app/Routes.tsx');

const renderAt = (entry: string) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[entry]}>
        <Routes>
          <Route path="/*" element={<AppRoutes />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );

afterEach(cleanup);

describe('the agent routes', () => {
  it('reads an agent named `new` as the agent, not as a page', async () => {
    renderAt('/agents/new/playground');
    expect((await screen.findByTestId('page')).textContent).toBe('playground');
    expect(screen.getByTestId('gate').getAttribute('data-app')).toBe('new');
  });

  it('opens a stage across all agents with no gate, and an agent Overview behind the gate', async () => {
    renderAt('/playground');
    expect((await screen.findByTestId('page')).textContent).toBe('playground');
    expect(screen.queryByTestId('gate')).toBeNull();
    cleanup();
    renderAt('/agents/ivy');
    expect((await screen.findByTestId('page')).textContent).toBe('overview');
    expect(screen.getByTestId('gate').getAttribute('data-app')).toBe('ivy');
  });

  it('opens the Inspector of an agent outside the gate', async () => {
    renderAt('/agents/ivy/inspector');
    expect((await screen.findByTestId('page')).textContent).toBe('inspector');
    expect(screen.queryByTestId('gate')).toBeNull();
  });

  it('sends an unknown page of an agent, and the old ?app= form, to Home', async () => {
    renderAt('/agents/ivy/no-such-page');
    expect((await screen.findByTestId('page')).textContent).toBe('home');
    cleanup();
    renderAt('/overview?app=ivy');
    expect((await screen.findByTestId('page')).textContent).toBe('home');
  });
});

describe('the page key', () => {
  const key = (pathname: string, search = '') => pageKeyOf({ pathname, search }, 'builder');
  it('keeps the page across agents on one stage, and across the tabs of a fleet', () => {
    expect(key('/agents/a/playground')).toBe(key('/agents/b/playground'));
    expect(key('/groups/t/f')).toBe(key('/groups/t/f/eval-runs'));
    expect(key('/agents/a/playground', '?session=1')).toBe(key('/agents/a/playground', '?session=2'));
  });
  it('changes with the stage, and between one agent and all', () => {
    expect(key('/agents/a/playground')).not.toBe(key('/agents/a/traces'));
    expect(key('/agents/a/playground')).not.toBe(key('/playground'));
    expect(key('/agents/a')).not.toBe(key('/'));
  });
});

describe('the agent in a path', () => {
  it('reads and strips the agent, decoded', () => {
    expect(agentOfPath('/agents/a%2Fb%20c/traces')).toBe('a/b c');
    expect(agentOfPath('/agents/new')).toBe('new');
    expect(agentOfPath('/traces')).toBe('');
    expect(agentOfPath('/agents')).toBe('');
    expect(stripAgent('/agents/ivy/ext/example-ext/insights')).toBe('/ext/example-ext/insights');
    expect(stripAgent('/agents/ivy')).toBe('/');
    expect(stripAgent('/traces')).toBe('/traces');
  });

  it('reads the agent from the hash outside React', () => {
    window.location.hash = '#/agents/ivy/playground?repo=%2Fr';
    expect(appOfHash()).toBe('ivy');
    window.location.hash = '#/traces';
    expect(appOfHash()).toBe('');
    window.location.hash = '';
  });
});
