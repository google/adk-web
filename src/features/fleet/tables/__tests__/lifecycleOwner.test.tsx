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

// One lifecycle owner (an agent once showed 1 dash in the agents table and 2 finished
// stages on its Overview): every surface that states an agent's lifecycle reads the Overview's own model. For every
// agent of the sample fleets, the fleet summary's document is the one the Overview reads, the agents table's cell draws
// the Overview's stages, and the Fleet map's line says the same; a tier never names a stage.
import React, { useMemo } from 'react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, render, waitFor } from '@testing-library/react';
import { QueryClient } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import fs from 'node:fs';
import path from 'node:path';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import { createFakeHubClient } from '../../../../hub/testing/createFakeHubClient.ts';
import { createFakeFleetHubClient } from '../../../../hub/testing/createFakeHubClient.ts';
import type { AgentRow, AgentRowLifecycle, EvalRunListDoc } from '../../../../hub/types.ts';
import {
  agentLifecycleOf,
  lifecycleTracked,
  overviewFactsOf,
  overviewStages,
  type AgentLifecycle,
} from '../../../../platform/fleet/agentOverviewModel.ts';
import { fleetMapOrder, mapStateWords } from '../../../../platform/fleet/fleetMapModel.ts';
import { isListedAgentRow } from '../../../../platform/core/extensionRowsModel.ts';
import { AllAgentsTable } from '../AllAgentsTable.tsx';
import { groupRowsByAgent } from '../../../../platform/fleet/allAgentsModel.ts';

import { PlatformQueryProvider, type HubClient } from '../../../../platform/query/index.ts';

let testHubClient: HubClient | undefined;
const NOW = Date.UTC(2026, 10, 17, 20);

interface Fleet {
  hub: ReturnType<typeof createFakeFleetHubClient>;
  byAgent: Map<string, AgentRow[]>;
  summary: Record<string, EvalRunListDoc>;
}

async function fleetOf(scenario: 'small' | 'growing' | 'enterprise'): Promise<Fleet> {
  const hub = createFakeFleetHubClient({ scenario, owned: '24', now: NOW });
  const byAgent = groupRowsByAgent((await hub.listAgents()).rows);
  const listed = [...byAgent].filter(([, rows]) => rows.some(isListedAgentRow)).map(([agent]) => agent);
  const summary: Record<string, EvalRunListDoc> = {};
  for (const doc of (await hub.summarizeEvalRuns(listed)).agents) summary[doc.agent as string] = doc;
  return { hub, byAgent, summary };
}

const fleets: Record<string, Fleet> = {};
beforeAll(async () => {
  for (const id of ['small', 'growing', 'enterprise'] as const) fleets[id] = await fleetOf(id);
});
afterEach(() => {
  cleanup();
  window.sessionStorage.clear();
  testHubClient = undefined;
});

describe('one lifecycle per agent', () => {
  it('reads the same eval document from the fleet summary as the Overview reads for the agent', async () => {
    for (const id of ['small', 'growing'] as const) {
      const { hub, byAgent, summary } = fleets[id];
      for (const [agent, rows] of byAgent) {
        if (!lifecycleTracked(rows) || !rows.some(isListedAgentRow)) continue;
        const own = await hub.listEvalRuns(agent);
        const fromSummary = agentLifecycleOf(overviewFactsOf(agent, rows, summary[agent]));
        const fromOverview = agentLifecycleOf(overviewFactsOf(agent, rows, own));
        expect(fromSummary, `${id}: ${agent}`).toEqual(fromOverview);
      }
    }
  });

  it('draws each Manager agents table cell in the Overview ring states', async () => {
    const { hub, byAgent, summary } = fleets.enterprise;
    testHubClient = hub;
    const mine = new Map([...byAgent].filter(([, rows]) => rows.some((r) => r.target === 'local' || r.extension)));
    const Host: React.FC = () => {
      const rows = useMemo(() => mine, []);
      return <AllAgentsTable id="acc-test-life" variant="manager" byAgent={rows} onOpen={() => {}} />;
    };
    render(
      <ThemeProvider>
        <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <MemoryRouter initialEntries={['/home']}>
            <Host />
          </MemoryRouter>
        </PlatformQueryProvider>
      </ThemeProvider>,
    );
    await waitFor(() => expect(document.querySelector('[data-lifecycle-mini="pending"]')).toBeNull());
    const checked: string[] = [];
    for (const tr of document.querySelectorAll<HTMLElement>('#acc-test-life-table tbody tr[data-agent]')) {
      const agent = tr.getAttribute('data-agent')!;
      const rows = mine.get(agent)!;
      const cell = tr.querySelector<HTMLElement>('[data-lifecycle-mini]')!;
      if (!lifecycleTracked(rows)) {
        expect(cell.getAttribute('data-lifecycle-mini'), agent).toBe('untracked');
        continue;
      }
      const ring = overviewStages(overviewFactsOf(agent, rows, rows.some(isListedAgentRow) ? summary[agent] : null));
      const segments = [...cell.querySelectorAll('[data-stage]')].map((d) => `${d.getAttribute('data-stage')}:${d.getAttribute('data-stage-state')}`);
      expect(segments, agent).toEqual(ring.map((s) => `${s.id}:${s.state === 'ahead' ? 'open' : s.state}`));
      expect(cell.querySelector('[data-lifecycle-mini-stage]')?.textContent, agent).toBe(ring.find((s) => s.state === 'current')?.id);
      checked.push(agent);
    }
    // support_agent: Build finished, Evaluate current; order_workflow: Ship; pr_reviewer: skipped Evaluate.
    expect(checked).toEqual(expect.arrayContaining(['support_agent', 'pr_reviewer', 'order_workflow']));
    const supportEl = document.querySelector('tr[data-agent="support_agent"] [data-lifecycle-mini]')!;
    expect(supportEl.getAttribute('aria-label')).toBe('Lifecycle: in the Evaluate stage, 1 of 4 finished');
  });

  // Next-step buttons were wordy and repeated the 'Needs attention' section, and ticks did not work
  // either: Builder's Stage cell is the stage
  // its Overview's ring is in, as a mini flywheel and the stage's name, and holds no action; the next best action stays
  // in the cell's hover card.
  it("names each Builder agent's stage in its Stage cell, as its Overview's ring says it, with no action", async () => {
    const { hub, byAgent, summary } = fleets.enterprise;
    testHubClient = hub;
    const mine = new Map([...byAgent].filter(([, rows]) => rows.some((r) => r.target === 'local' || r.extension)));
    const Host: React.FC = () => {
      const rows = useMemo(() => mine, []);
      return <AllAgentsTable id="acc-test-stage" byAgent={rows} onOpen={() => {}} />;
    };
    render(
      <ThemeProvider>
        <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <MemoryRouter initialEntries={['/home']}>
            <Host />
          </MemoryRouter>
        </PlatformQueryProvider>
      </ThemeProvider>,
    );
    await waitFor(() => expect(document.querySelector('#acc-test-stage-table [data-lifecycle-mini="pending"]')).toBeNull());
    const tracked = [...mine].filter(([, rows]) => lifecycleTracked(rows)).map(([agent]) => agent);
    expect(tracked.length).toBeGreaterThan(5);
    for (const agent of tracked) {
      const rows = mine.get(agent)!;
      const life = agentLifecycleOf(overviewFactsOf(agent, rows, rows.some(isListedAgentRow) ? summary[agent] : null))!;
      const cell = document.querySelector<HTMLElement>(`#acc-test-stage-table tr[data-agent="${agent}"] [data-col="lifecycle"]`)!;
      expect(cell.querySelector('[data-lifecycle-mini-stage]')?.textContent, agent).toBe(life.current);
      const segments = [...cell.querySelectorAll('[data-stage]')].map((d) => `${d.getAttribute('data-stage')}:${d.getAttribute('data-stage-state')}`);
      expect(segments, agent).toEqual(life.stages.map((s) => `${s.id}:${s.state === 'ahead' ? 'open' : s.state}`));
      expect(cell.querySelector('button, a'), agent).toBeNull();
    }
    expect(document.querySelector('#acc-test-stage-table [data-next-step]')).toBeNull();
  });

  it('puts the Fleet map line in the Overview ring words, and names no stage without a lifecycle', () => {
    const { byAgent, summary } = fleets.growing;
    const lifecycles = new Map<string, AgentLifecycle | null>();
    for (const [agent, rows] of byAgent) {
      lifecycles.set(agent, lifecycleTracked(rows) ? agentLifecycleOf(overviewFactsOf(agent, rows, summary[agent])) : null);
    }
    const rows = [...byAgent.values()].flat();
    const entries = fleetMapOrder(rows, { lifecycles });
    const supportEntry = entries.find((e) => e.agent === 'support_agent')!;
    expect(mapStateWords(supportEntry)).toBe('Evaluate: 1 of 4 finished');
    for (const e of entries) {
      if (e.kind !== 'agent' || e.health === 'error' || e.health === 'warning') continue;
      const life = lifecycles.get(e.agent);
      if (life) expect(mapStateWords(e), e.agent).toMatch(new RegExp(`^${life.current}: `));
    }
    // Before `?lifecycle=1` resolves (no `row.lifecycle` and no `context.lifecycles`), Fleet map names no stage.
    const pendingRows = rows.map(({ lifecycle: _lc, ...rest }) => rest);
    const bare = fleetMapOrder(pendingRows, {}).find((e) => e.agent === 'billing_assistant')!;
    expect(mapStateWords(bare)).toBe('');
  });

  it('holds Home table Stage cells in neutral pending state while ?lifecycle=1 is in flight (never guesses a stage)', async () => {
    let resolveLifecycle!: (rows: AgentRow[]) => void;
    const bare: AgentRow = {
      agent: 'pirate-r6',
      target: 'local',
      where: '~/code/pirate-r6',
      state: 'not deployed',
      you_can: ['build', 'eval', 'deploy'],
      stage: 'Build',
    };
    const lc: AgentRowLifecycle = {
      stage: 'Evaluate',
      gates: [
        { stage: 'Build', env: null, passed: true },
        { stage: 'Evaluate', env: null, passed: true },
        { stage: 'Ship', env: 'dev', passed: false, blocker: 'not-deployed' },
        { stage: 'Operate', env: 'prod', passed: false, blocker: 'not-deployed' },
      ],
      blockers: [],
      next_action: { label: 'Deploy the agent', route: 'deployments', env: 'dev' },
      loop: { closes: { done: false }, lap: 0 },
    };
    testHubClient = createFakeHubClient({
        transport: 'http',
        listAgents: async (opts) => {
          if (opts && !(opts instanceof AbortSignal) && opts.lifecycle) {
            return { schema: 'agents-list/v1', rows: await new Promise<AgentRow[]>((r) => { resolveLifecycle = r; }) };
          }
          return { schema: 'agents-list/v1', rows: [bare] };
        },
      });
    const byAgent = new Map<string, readonly AgentRow[]>([['pirate-r6', [bare]]]);
    render(
      <ThemeProvider>
        <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <MemoryRouter initialEntries={['/home']}>
            <AllAgentsTable id="acc-test-pending" byAgent={byAgent} onOpen={() => {}} />
          </MemoryRouter>
        </PlatformQueryProvider>
      </ThemeProvider>,
    );
    await waitFor(() => expect(resolveLifecycle).toBeTypeOf('function'));
    const pendingCell = document.querySelector<HTMLElement>('#acc-test-pending-table tr[data-agent="pirate-r6"] [data-lifecycle-mini]')!;
    expect(pendingCell.getAttribute('data-lifecycle-mini')).toBe('pending');
    expect(pendingCell.querySelector('[data-lifecycle-mini-stage]')).toBeNull();

    resolveLifecycle([{ ...bare, lifecycle: lc }]);
    await waitFor(() =>
      expect(document.querySelector('#acc-test-pending-table tr[data-agent="pirate-r6"] [data-lifecycle-mini-stage]')?.textContent).toBe('Evaluate'),
    );
  });

  it('settles Stage cells to dash (never stuck pending) for unlisted HTTP rows, per-agent eval read failures, and whole ?lifecycle=1 errors', async () => {
    const unlistedRow: AgentRow = {
      agent: 'shadow_svc',
      target: 'cloud_run',
      where: 'proj / us-central1',
      state: 'unlisted',
      state_kind: 'unlisted',
      you_can: ['view'],
      stage: 'Dev',
    };
    const okRow: AgentRow = {
      agent: 'good_bot',
      target: 'local',
      where: '~/code/good_bot',
      state: 'not deployed',
      you_can: ['build', 'eval', 'deploy'],
      stage: 'Build',
    };
    const failedEvalRow: AgentRow = {
      agent: 'broken_eval_bot',
      target: 'local',
      where: '~/code/broken_eval_bot',
      state: 'not deployed',
      you_can: ['build', 'eval', 'deploy'],
      stage: 'Build',
    };
    const okLc: AgentRowLifecycle = {
      stage: 'Evaluate',
      gates: [
        { stage: 'Build', env: null, passed: true },
        { stage: 'Evaluate', env: null, passed: true },
      ],
      blockers: [],
      next_action: { label: 'Deploy the agent', route: 'deployments', env: 'dev' },
      loop: { closes: { done: false }, lap: 0 },
    };
    const readFailedLc: AgentRowLifecycle = {
      stage: null,
      gates: [],
      blockers: [{ kind: 'eval.read_failed', signal_id: null, reason: 'Could not read eval runs.' }],
      next_action: null,
      loop: { closes: { done: false }, lap: 0 },
    };

    // Case 1 & 2: unlisted row (no lifecycle) + per-agent eval read failure (stage: null / omitted) alongside a healthy agent.
    testHubClient = createFakeHubClient({
        transport: 'http',
        listAgents: async (opts) => {
          if (opts && !(opts instanceof AbortSignal) && opts.lifecycle) {
            return {
              schema: 'agents-list/v1',
              rows: [
                { ...okRow, lifecycle: okLc },
                { ...failedEvalRow, lifecycle: readFailedLc },
              ],
            };
          }
          return { schema: 'agents-list/v1', rows: [unlistedRow, okRow, failedEvalRow] };
        },
      });
    const byAgent = new Map<string, readonly AgentRow[]>([
      ['shadow_svc', [unlistedRow]],
      ['good_bot', [okRow]],
      ['broken_eval_bot', [failedEvalRow]],
    ]);
    render(
      <ThemeProvider>
        <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <MemoryRouter initialEntries={['/home']}>
            <AllAgentsTable id="acc-test-settled" byAgent={byAgent} onOpen={() => {}} />
          </MemoryRouter>
        </PlatformQueryProvider>
      </ThemeProvider>,
    );
    await waitFor(() => expect(document.querySelector('#acc-test-settled-table [data-lifecycle-mini="pending"]')).toBeNull());
    expect(document.querySelector('#acc-test-settled-table tr[data-agent="shadow_svc"] [data-lifecycle-mini]')?.getAttribute('data-lifecycle-mini')).toBe('untracked');
    expect(document.querySelector('#acc-test-settled-table tr[data-agent="broken_eval_bot"] [data-lifecycle-mini]')?.getAttribute('data-lifecycle-mini')).toBe('untracked');
    expect(document.querySelector('#acc-test-settled-table tr[data-agent="good_bot"] [data-lifecycle-mini-stage]')?.textContent).toBe('Evaluate');

    cleanup();

    // Case 3: whole ?lifecycle=1 read errors -> fleet settles to untracked dash instead of spinning forever.
    testHubClient = createFakeHubClient({
        transport: 'http',
        listAgents: async (opts) => {
          if (opts && !(opts instanceof AbortSignal) && opts.lifecycle) {
            throw new Error('500 summarize_eval_runs failed');
          }
          return { schema: 'agents-list/v1', rows: [okRow] };
        },
      });
    const errByAgent = new Map<string, readonly AgentRow[]>([['good_bot', [okRow]]]);
    render(
      <ThemeProvider>
        <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <MemoryRouter initialEntries={['/home']}>
            <AllAgentsTable id="acc-test-lc-error" byAgent={errByAgent} onOpen={() => {}} />
          </MemoryRouter>
        </PlatformQueryProvider>
      </ThemeProvider>,
    );
    await waitFor(() => expect(document.querySelector('#acc-test-lc-error-table [data-lifecycle-mini="pending"]')).toBeNull());
    expect(document.querySelector('#acc-test-lc-error-table tr[data-agent="good_bot"] [data-lifecycle-mini]')?.getAttribute('data-lifecycle-mini')).toBe('untracked');
  });

  it('keeps the tier out of every lifecycle surface', () => {
    const root = path.resolve(__dirname, '../../../..');
    const mini = fs.readFileSync(path.join(root, 'features/agent/overview/lifecycle/LifecycleMini.tsx'), 'utf8');
    const model = fs.readFileSync(path.join(root, 'features/agent/overview/lifecycle/lifecycleMini.ts'), 'utf8');
    // The mini takes the Overview's lifecycle, never an `AgentStage` (Build, Dev, Staging, Prod).
    for (const src of [mini, model]) expect(src).not.toMatch(/\bAgentStage\b|'Dev'|'Prod'/);
    const table = fs.readFileSync(path.join(root, 'features/fleet/tables/AllAgentsTable.tsx'), 'utf8');
    expect(table).toMatch(/<LifecycleMini app=\{g\.agent\} lifecycle=\{g\.lifecycle\} \/>/);
    expect(table).not.toMatch(/stageRankOf/);
    // One Stage cell for Builder and Manager, never a next-step button.
    expect(table).not.toMatch(/NextStepCell|data-next-step|useAgentNextActions/);
  });
});
