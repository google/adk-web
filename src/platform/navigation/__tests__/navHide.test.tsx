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

// The mode nav lists every Builder stage, and draws off the ones the agent in scope doesn't have (the stage rule,
// `accStageVerdict`, with the hooks an extension declares in the session), each with its reason. No agent, or facts not
// ready: every stage on.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { clearAgentsListCache, type AgentRow, type HubSession } from '../../../hub/index.ts';
import { createFakeHubClient } from '../../../hub/testing/createFakeHubClient.ts';
import { ROUTES } from '../../../routes.ts';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { UiStateProvider } from '../../../contexts/UiStateContext.tsx';
import { ModeNav } from '../../../app/ModeNav.tsx';
import { resetAgentTabRulesForTests, setAgentEvalDataOverride } from '../../extensions/agentTabRules.ts';
import { resetArchetypeProbes, setAppHasLocalRepo } from '../../../archetypes/registry.ts';
import { resetAccModeForTests } from '../../shared/mode.ts';

import { PlatformQueryProvider, type HubClient } from '../../query/index.ts';

let testHubClient: HubClient | undefined;
const FLEET = 'trailhead / us-central1-a / acli / team';
const ROWS: AgentRow[] = [
  { agent: 'coder_agent', target: 'harbor', kind: 'agent', where: 'gs://lab/jobs', state: 'Eval results only', you_can: ['view'], stage: 'Build', extension: 'harbor', extension_label: 'Harbor' },
  { agent: 'elia', target: 'substrate', kind: 'actor', fleet: FLEET, where: FLEET, state: 'awake', you_can: ['view', 'chat'], stage: 'Prod', harness: 'claude-code', extension: 'substrate', extension_label: 'Substrate' },
  { agent: 'demo_tools', target: 'cloud_run', env: 'dev', where: 'p / us-central1', state: 'serving', you_can: ['view', 'chat'], stage: 'Dev' },
  { agent: 'billing', target: 'local', where: 'agents/billing', state: 'linked', you_can: ['build', 'eval', 'deploy'], stage: 'Build' },
];

const Where: React.FC = () => {
  const l = useLocation();
  return <output data-testid="where">{l.pathname + l.search}</output>;
};
const ALL = ['home', 'inspector', 'playground', 'eval-runs', 'datasets', 'deployments', 'traces', 'monitoring'];
// The Builder agent-level rows that open (`accModeNavFor` draws an unusable stage off, in a `[data-nav-row-off]` wrapper).
const rows = () => [...document.querySelectorAll<HTMLElement>('[data-nav-row]')].filter((el) => ALL.includes(el.getAttribute('data-nav-row')!));
const shown = () => rows().filter((el) => !el.closest('[data-nav-row-off]')).map((el) => el.getAttribute('data-nav-row')!);
const listed = () => rows().map((el) => el.getAttribute('data-nav-row')!);
const groups = () => [...document.querySelectorAll<HTMLElement>('[data-acc-mode-group]')].map((el) => el.getAttribute('data-acc-mode-group')!);
const where = () => screen.getByTestId('where').textContent;

const session = (patch: Partial<HubSession> = {}): HubSession => ({
  schema: 'hub-session/v1',
  host: 'local',
  signed_in: true,
  credential_source: 'adc_user',
  catalog_projects: [],
  capabilities: { cloud_writes: true },
  extension_entries: [
    { extension: 'substrate', label: 'Substrate', mode: 'builder', placement: { group: 'home', after: 'home' } },
    { extension: 'harbor', label: 'Harbor', mode: 'builder', placement: { group: 'home' } },
  ],
  extension_hooks: { substrate: ['agents.list', 'tabs', 'traces', 'panels', 'evals', 'metrics', 'actions'], harbor: ['evals'] },
  ...patch,
});

let listAgents: () => Promise<{ schema: 'agents-list/v1'; rows: AgentRow[]; notes: [] }>;
let getSession: () => Promise<HubSession>;
const renderNav = (entry: string, expanded = true) => {
  const client = createFakeHubClient({ transport: 'http', listAgents: () => listAgents(), getSession: () => getSession() });
  testHubClient = client;
  return render(
    <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ThemeProvider><UiStateProvider>
        <MemoryRouter initialEntries={[entry]}>
          <ModeNav isNavExpanded={expanded} />
          <Where />
        </MemoryRouter>
      </UiStateProvider></ThemeProvider>
    </PlatformQueryProvider>,
  );
};

beforeEach(() => {
  window.localStorage.clear();
  clearAgentsListCache();
  resetAgentTabRulesForTests();
  resetArchetypeProbes();
  resetAccModeForTests();
  listAgents = async () => ({ schema: 'agents-list/v1', rows: ROWS, notes: [] });
  getSession = async () => session();
  // The eval read only matters to a hub that reports no hooks.
  for (const app of ['demo_tools', 'billing', 'coder_agent', 'elia']) setAgentEvalDataOverride(app, app === 'coder_agent' || app === 'elia');
  for (const app of ['coder_agent', 'elia', 'demo_tools', 'billing']) setAppHasLocalRepo(app, false);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  testHubClient = undefined;
  resetAgentTabRulesForTests();
});

const settle = () => waitFor(() => expect(shown().length).not.toBe(ALL.length));

describe('the mode nav lists what the agent in scope has', () => {
  it('coder_agent (Harbor, eval results only): Overview and Eval runs in the core groups', async () => {
    renderNav(`/agents/coder_agent`);
    await settle();
    expect(shown()).toEqual(['home', 'eval-runs']);
    expect(listed()).toEqual(ALL);
    expect(groups()).toEqual(['home', 'build', 'evaluate', 'ship', 'operate']);
  });

  it('elia (Substrate, hooks traces and evals): Overview, Eval runs, Traces, and no stage Substrate lacks', async () => {
    renderNav(`/agents/elia`);
    await settle();
    expect(shown()).toEqual(['home', 'eval-runs', 'traces']);
    expect(listed()).toEqual(ALL);
  });

  it('follows the hooks, not eval data: an extension that declares no traces or evals hook has neither stage', async () => {
    getSession = async () => session({ extension_hooks: { substrate: ['agents.list', 'tabs', 'panels'], harbor: ['evals'] } });
    renderNav(`/agents/elia`);
    await waitFor(() => expect(shown()).not.toContain('traces'));
    expect(shown()).not.toContain('eval-runs');
    expect(shown()).toContain('home');
  });

  it('a deployed ADK agent keeps every core stage', async () => {
    renderNav(`/agents/demo_tools`);
    await act(async () => {});
    expect(shown()).toEqual(ALL);
  });

  it('a local agent gets every core stage and omits the Extensions group when no extension panels exist', async () => {
    renderNav(`/agents/billing`);
    await act(async () => {});
    expect(shown()).toEqual(ALL);
    expect(groups()).toEqual(['home', 'build', 'evaluate', 'ship', 'operate']);
  });

  it('draws a stage the agent lacks off, with no info mark, and names why under the pointer', async () => {
    renderNav(`/agents/coder_agent`);
    await settle();
    const off = document.querySelector<HTMLElement>('[data-nav-row-off="playground"]')!;
    expect(off).toBeTruthy();
    expect(off.querySelector('[disabled], [aria-disabled="true"]')).toBeTruthy();
    expect(document.querySelector('[aria-description]')).toBeNull();
  });

  it('keeps the full nav until the agents list is read, then narrows once', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    listAgents = async () => (await gate, { schema: 'agents-list/v1', rows: ROWS, notes: [] });
    renderNav(`/agents/coder_agent`);
    await waitFor(() => expect(shown()).toEqual(ALL));
    release();
    await waitFor(() => expect(shown()).toEqual(['home', 'eval-runs']));
  });

  it("keeps the full nav for an extension agent until the session has listed the extension's hooks", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    getSession = async () => (await gate, session());
    renderNav(`/agents/elia`);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 100));
    });
    expect(shown()).toEqual(ALL);
    release();
    await waitFor(() => expect(shown()).toEqual(['home', 'eval-runs', 'traces']));
  });

  it("keeps the full nav of a core agent without waiting on the session's hooks", async () => {
    getSession = () => new Promise(() => {});
    renderNav(`/agents/demo_tools`);
    await act(async () => {});
    expect(shown()).toEqual(ALL);
  });

  it('a hub that lists no hooks falls back to eval data: Traces for any extension agent, Eval runs with data', async () => {
    getSession = async () => session({ extension_hooks: undefined });
    renderNav(`/agents/elia`);
    await waitFor(() => expect(shown()).toEqual(['home', 'eval-runs', 'traces']));
  });

  it('draws the same in the collapsed rail', async () => {
    renderNav(`/agents/coder_agent`, false);
    await waitFor(() => expect(shown()).toEqual(['home', 'eval-runs']));
  });

  it('a row that is off cannot be opened: Eval runs still navigates', async () => {
    renderNav(`/agents/coder_agent`);
    await waitFor(() => expect(shown()).toContain('eval-runs'));
    await settle();
    fireEvent.click(document.querySelector<HTMLElement>('[data-nav-row="eval-runs"]')!);
    expect(where()).toContain(ROUTES.DEV_TOOLS_ADK_EVAL_RUNS);
  });

  it('places bound extension panels in the Extensions group as plain rows, with no source pill (R4.1 to R4.3)', async () => {
    const channelsRow: AgentRow = {
      agent: 'demo-langgraph',
      target: 'cloud_run',
      env: 'dev',
      where: 'p / us-central1',
      state: 'serving',
      you_can: ['view', 'chat'],
      stage: 'Dev',
    };
    listAgents = async () => ({ schema: 'agents-list/v1', rows: [channelsRow], notes: [] });
    getSession = async () =>
      session({
        extension_hooks: { 'agent-channels': ['bindings', 'panels'] },
        extension_entries: [{ extension: 'agent-channels', label: 'Channels', mode: 'builder', placement: { group: 'home' } }],
      });
    const listExtensionBindings = vi.fn(async () => ({
      schema: 'extension-bindings/v1' as const,
      extension: 'agent-channels',
      applies_to: 'binds' as const,
      bindings: [{ agent: 'demo-langgraph', summary: 'Slack ready', status: 'ok' }],
      notes: [],
    }));
    const listAgentPanels = vi.fn(async () => ({
      schema: 'agent-panels/v1' as const,
      agent: 'demo-langgraph',
      extension: 'agent-channels',
      panels: [{ id: 'channels', title: 'Channels', extension: 'agent-channels', placement: { mode: 'agent' as const, group: 'operate' as const } }],
      panel: null,
      notes: [],
    }));
    const client = createFakeHubClient({
      transport: 'http',
      listAgents: () => listAgents(),
      getSession: () => getSession(),
      listExtensionBindings,
      listAgentPanels,
    });
    testHubClient = client;
    render(
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ThemeProvider>
          <UiStateProvider>
            <MemoryRouter initialEntries={[`/agents/demo-langgraph`]}>
              <ModeNav isNavExpanded />
              <Where />
            </MemoryRouter>
          </UiStateProvider>
        </ThemeProvider>
      </PlatformQueryProvider>,
    );

    const rowEl = await waitFor(() => {
      const el = document.querySelector<HTMLElement>('[data-nav-row="panel:channels"]');
      expect(el).toBeTruthy();
      return el!;
    });
    expect(rowEl.closest('[data-acc-mode-group="extensions"]')).toBeTruthy();
    expect(rowEl.querySelector('[data-nav-source]')).toBeNull();
    fireEvent.click(rowEl);
    expect(where()).toContain(`${ROUTES.DEV_TOOLS_ADK_EXT}/agent-channels/channels`);

    cleanup();
    render(
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ThemeProvider>
          <UiStateProvider>
            <MemoryRouter initialEntries={[`/agents/demo-langgraph`]}>
              <ModeNav isNavExpanded={false} />
              <Where />
            </MemoryRouter>
          </UiStateProvider>
        </ThemeProvider>
      </PlatformQueryProvider>,
    );
    const collapsedRow = await waitFor(() => {
      const el = document.querySelector<HTMLElement>('[data-nav-row="panel:channels"]');
      expect(el).toBeTruthy();
      return el!;
    });
    expect(collapsedRow.querySelector('[data-nav-source]')).toBeNull();
  });

  it.each([
    {
      name: 'evals only',
      row: { agent: 'bench_evals', env: 'prod', target: 'none' as const, where: 'acme', state: 'Eval results only', you_can: ['view' as const], stage: 'Build' as const, has_evals: true, has_traces: false },
      expected: ['home', 'eval-runs'],
    },
    {
      name: 'traces only',
      row: { agent: 'bench_traces', env: 'dev', target: 'none' as const, where: 'acme', state: 'added by hand', you_can: ['view' as const], stage: 'Build' as const, has_evals: false, has_traces: true },
      expected: ['home', 'traces'],
    },
    {
      name: 'evals and traces',
      row: { agent: 'bench_both', env: 'prod', target: 'none' as const, where: 'acme', state: 'added by hand', you_can: ['view' as const], stage: 'Build' as const, has_evals: true, has_traces: true },
      expected: ['home', 'eval-runs', 'traces'],
    },
    {
      name: 'metadata only',
      row: { agent: 'bench_meta', env: 'dev', target: 'none' as const, where: 'acme', state: 'added by hand', you_can: ['view' as const], stage: 'Build' as const, has_evals: false, has_traces: false },
      expected: ['home'],
    },
  ])('a none-target agent ($name) shows only the stages with data and never Playground, Deployments or Monitoring', async ({ row, expected }) => {
    listAgents = async () => ({ schema: 'agents-list/v1', rows: [row], notes: [] });
    renderNav(`/agents/${row.agent}`);
    await waitFor(() => expect(shown()).toEqual(expected));
  });
});
