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

// The nav's off stages under the phone sheet, an agent switch and the probe: what a gate probe found.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { MemoryRouter, useNavigate } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { clearAgentsListCache, type AgentRow, type HubClient } from '../../../hub/index.ts';
import { createFakeHubClient } from '../../../hub/testing/createFakeHubClient.ts';
import { UiStateProvider } from '../../../contexts/UiStateContext.tsx';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { ModeNav } from '../../../app/ModeNav.tsx';
import { CompactNavSheet, type CompactSheet } from '../../../app/CompactShell.tsx';
import { resetAgentTabRulesForTests, setAgentEvalDataOverride } from '../../extensions/agentTabRules.ts';
import { resetArchetypeProbes, setAppHasLocalRepo } from '../../../archetypes/registry.ts';
import { resetAccModeForTests } from '../../shared/mode.ts';

import { PlatformQueryProvider } from '../../query/index.ts';

let testHubClient: HubClient | undefined;
const FLEET = 'trailhead / us-central1-a / acli / team';
const ROWS: AgentRow[] = [
  { agent: 'coder_agent', env: 'dev', target: 'none', where: 'acme-dev', state: 'Eval results only', you_can: ['view'], stage: 'Build', has_evals: true, has_traces: false },
  { agent: 'coder_agent2', env: 'dev', target: 'none', where: 'acme-dev', state: 'Eval results only', you_can: ['view'], stage: 'Build', has_evals: true, has_traces: false },
  { agent: 'elia', target: 'substrate', kind: 'actor', fleet: FLEET, where: FLEET, state: 'awake', you_can: ['view', 'chat'], stage: 'Prod', harness: 'claude-code', extension: 'substrate', extension_label: 'Substrate' },
  { agent: 'demo_tools', target: 'cloud_run', env: 'dev', where: 'p / us-central1', state: 'serving', you_can: ['view', 'chat'], stage: 'Dev' },
];

const ids = () => [...document.querySelectorAll<HTMLElement>('[data-nav-row]')].filter((el) => !el.closest('[data-nav-row-off]')).map((el) => el.getAttribute('data-nav-row')!).filter((id) => id === 'home' || FULL.includes(id));
const row = (id: string) => document.querySelector<HTMLElement>(`[data-nav-row="${id}"]`)!;
const FULL = ['inspector', 'playground', 'eval-runs', 'datasets', 'deployments', 'traces', 'monitoring'];
// The stage rows the nav draws off (every stage stays listed; an off row sits in a `[data-nav-row-off]` wrapper).
const hidden = () => FULL.filter((id) => !ids().includes(id)).sort();

let go: (to: string) => void = () => {};
const Go: React.FC = () => {
  const n = useNavigate();
  React.useEffect(() => {
    go = (to) => n(to);
  }, [n]);
  return null;
};

const calls: Record<string, number> = {};
const count = (k: string) => (calls[k] = (calls[k] ?? 0) + 1);
let hangProbe = false;

const renderNav = (entry: string, opts: { expanded?: boolean; sheet?: CompactSheet } = {}) => {
  const base = createFakeHubClient({ transport: 'http' });
  const client = createFakeHubClient({
    transport: 'http',
    listAgents: async () => (count('listAgents'), { schema: 'agents-list/v1', rows: ROWS, notes: [] }),
    runtime: (target) => ({
      ...base.runtime(target),
      request: (async (path: string) => {
        if (path === '/openapi.json') {
          count(`openapi:${typeof target === 'string' ? target : target.agent}`);
          return hangProbe ? new Promise(() => {}) : Promise.reject(Object.assign(new Error('nf'), { status: 404 }));
        }
        return base.runtime(target).request(path);
      }) as ReturnType<HubClient['runtime']>['request'],
    }),
    listEvalRuns: (agent: string) => (count(`listEvalRuns:${agent}`), Promise.resolve({ schema: 'eval-runs/v1', runs: [], notes: [] } as never)),
  });
  testHubClient = client;
  const nav = <ModeNav isNavExpanded={opts.expanded ?? true} />;
  return render(
    <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ThemeProvider><UiStateProvider>
        <MemoryRouter initialEntries={[entry]}>
          <Go />
          {opts.sheet ? <CompactNavSheet sheet={opts.sheet}>{nav}</CompactNavSheet> : nav}
        </MemoryRouter>
      </UiStateProvider></ThemeProvider>
    </PlatformQueryProvider>,
  );
};

beforeEach(() => {
  for (const k of Object.keys(calls)) delete calls[k];
  hangProbe = false;
  clearAgentsListCache();
  resetAgentTabRulesForTests();
  resetArchetypeProbes();
  resetAccModeForTests();
  for (const app of ['coder_agent', 'coder_agent2', 'elia']) setAgentEvalDataOverride(app, true);
  setAgentEvalDataOverride('demo_tools', false);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  testHubClient = undefined;
  resetAgentTabRulesForTests();
});


describe('off stages in the phone sheet', () => {
  it('draws off the stages the agent lacks, and a tap on one it has still closes the sheet and opens it', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('639'), media: q, addEventListener: () => {}, removeEventListener: () => {} }));
    setAppHasLocalRepo('coder_agent', false);
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const close = vi.fn();
    renderNav(`/agents/coder_agent`, { sheet: { open: true, show: () => {}, close } });
    await waitFor(() => expect(hidden()).toContain('monitoring'));
    expect(ids()).toContain('eval-runs');
    expect(document.body.textContent).not.toMatch(/not available/i);
    fireEvent.click(row('eval-runs'));
    await act(async () => { vi.advanceTimersByTime(400); });
    expect(close).toHaveBeenCalled();
    vi.useRealTimers();
  });
});

describe('the probe and the agent switch', () => {
  it('keeps the core rows off while the next agent has a pending probe', async () => {
    setAppHasLocalRepo('coder_agent', false);
    hangProbe = true;
    renderNav(`/agents/coder_agent`);
    await waitFor(() => expect(hidden()).toContain('inspector'));
    await act(async () => go(`/agents/coder_agent2`));
    await act(async () => {});
    expect(hidden()).toEqual(expect.arrayContaining(['inspector', 'playground', 'datasets', 'deployments', 'traces', 'monitoring']));
  });

  it('never starts a harness probe: not for an eval-results, extension or ADK agent', async () => {
    renderNav(`/agents/coder_agent`);
    await waitFor(() => expect(hidden()).toContain('inspector'));
    await act(async () => go(`/agents/elia`));
    await waitFor(() => expect(hidden()).toContain('datasets'));
    await act(async () => go(`/agents/demo_tools`));
    await act(async () => { await new Promise((r) => setTimeout(r, 200)); });
    expect(Object.keys(calls).filter((k) => k.startsWith('openapi:'))).toEqual([]);
  });
});
