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

// The agent click waterfall: what an agent's Overview reads when it opens, in what order, and that
// one route is read once however many parts of the page ask for it.
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import type { AgentRow, HubClient } from '../../../hub/index.ts';
import { createFakeHubClient } from '../../../hub/testing/createFakeHubClient.ts';
import { resetAgentTabRulesForTests } from '../../../platform/extensions/agentTabRules.ts';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { UiStateProvider } from '../../../contexts/UiStateContext.tsx';
import { resetAccModeForTests, setAccMode } from '../../../platform/shared/mode.ts';

import { PlatformQueryProvider } from '../../../platform/query/index.ts';

let testHubClient: HubClient | undefined;
const { AppRoutes } = await import('../../../app/Routes.tsx');

const row = (agent: string, extra: Partial<AgentRow> = {}): AgentRow =>
  ({ agent, target: 'cloud_run', where: 'acme-prod / us-central1', env: 'prod', you_can: ['view'], state: 'serving', state_kind: 'serving', stage: 'Prod', ...extra }) as AgentRow;

/** Every hub call, by method, with the agent it names, whether it reads the unregistered agents, and when it started (ms since mount). */
function recording(base: HubClient) {
  const calls: { method: string; agent: string | null; unlisted: boolean; lifecycle: boolean; at: number }[] = [];
  const t0 = performance.now();
  const client = new Proxy(base, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver) as unknown;
      if (typeof value !== 'function' || typeof prop !== 'string') return value;
      return (...args: unknown[]) => {
        const opts = args[0] && typeof args[0] === 'object' ? (args[0] as { unlisted?: boolean; lifecycle?: boolean }) : undefined;
        const unlisted = Boolean(opts?.unlisted);
        const lifecycle = Boolean(opts?.lifecycle);
        calls.push({ method: prop, agent: typeof args[0] === 'string' ? args[0] : null, unlisted, lifecycle, at: Math.round(performance.now() - t0) });
        return (value as (...a: unknown[]) => unknown).apply(target, args);
      };
    },
  });
  return { client, calls };
}

afterEach(() => {
  cleanup();
  testHubClient = undefined;
  resetAgentTabRulesForTests();
  resetAccModeForTests();
});

describe('opening an agent', () => {
  it('reads each route the Overview needs once', async () => {
    const delay = <T,>(v: T, ms = 15) => new Promise<T>((r) => setTimeout(() => r(v), ms));
    const { client, calls } = recording(
      createFakeHubClient({
        transport: 'http',
        listAgents: async () => delay({ schema: 'agents-list/v1', rows: [row('elia'), row('other')] }),
        listEvalRuns: async (agent: string) => delay({ schema: 'eval-runs-list/v1', agent, runs: [], notes: [] }) as never,
        listRevisions: async (agent: string) => delay({ schema: 'revisions/v1', agent, current: 'r1', revisions: [], traffic: [], notes: [] }) as never,
      }),
    );
    testHubClient = client;
    setAccMode('builder');
    render(
      <ThemeProvider>
        <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <UiStateProvider>
            <MemoryRouter initialEntries={["/agents/elia"]}>
              <Routes>
                <Route path="/*" element={<AppRoutes />} />
              </Routes>
            </MemoryRouter>
          </UiStateProvider>
        </PlatformQueryProvider>
      </ThemeProvider>,
    );
    await new Promise((r) => setTimeout(r, 1500));
    if (process.env.H1_PROFILE) console.log('H1 body', document.body.textContent?.slice(0, 400));
    // The waterfall, for the notes (`H1_PROFILE=1`).
    if (process.env.H1_PROFILE) console.log('H1 calls', JSON.stringify(calls));
    const count = (method: string, agent?: string) => calls.filter((c) => c.method === method && (agent === undefined || c.agent === agent)).length;
    // The agents list once and the separate canonical lifecycle read once (elia is listed, so ?unlisted=1 is skipped).
    const listKinds = calls
      .filter((c) => c.method === 'listAgents')
      .map((c) => (c.unlisted ? 'unregistered' : c.lifecycle ? 'lifecycle' : 'list'));
    expect(listKinds[0]).toBe('list');
    expect([...listKinds].sort()).toEqual(['lifecycle', 'list']);
    expect(count('listEvalRuns', 'elia')).toBe(1);
    expect(count('listRevisions', 'elia')).toBe(1);
    expect(screen.queryByText(/not found/i)).toBeNull();
  }, 20_000);

  it('reads ?unlisted=1 once when opening an unregistered agent missing from the main list', async () => {
    const delay = <T,>(v: T, ms = 15) => new Promise<T>((r) => setTimeout(() => r(v), ms));
    const { client, calls } = recording(
      createFakeHubClient({
        transport: 'http',
        listAgents: async (opts) =>
          delay({
            schema: 'agents-list/v1',
            rows:
              opts && !(opts instanceof AbortSignal) && opts.unlisted
                ? [row('ghost', { state: 'unlisted', state_kind: 'unlisted' })]
                : [row('elia'), row('other')],
          }),
        listEvalRuns: async (agent: string) => delay({ schema: 'eval-runs-list/v1', agent, runs: [], notes: [] }) as never,
        listRevisions: async (agent: string) => delay({ schema: 'revisions/v1', agent, current: 'r1', revisions: [], traffic: [], notes: [] }) as never,
      }),
    );
    testHubClient = client;
    setAccMode('builder');
    render(
      <ThemeProvider>
        <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <UiStateProvider>
            <MemoryRouter initialEntries={["/agents/ghost"]}>
              <Routes>
                <Route path="/*" element={<AppRoutes />} />
              </Routes>
            </MemoryRouter>
          </UiStateProvider>
        </PlatformQueryProvider>
      </ThemeProvider>,
    );
    await new Promise((r) => setTimeout(r, 1500));
    const listKinds = calls
      .filter((c) => c.method === 'listAgents')
      .map((c) => (c.unlisted ? 'unregistered' : c.lifecycle ? 'lifecycle' : 'list'));
    expect([...listKinds].sort()).toEqual(['list', 'unregistered']);
    expect(screen.queryByText(/not found/i)).toBeNull();
  }, 20_000);
});
