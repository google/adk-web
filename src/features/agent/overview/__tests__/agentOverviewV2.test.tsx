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

// The ux-v2 Agent Overview: the shared Key metrics
// section by default with ACC's tiles and the pillars behind the gear, the lifecycle ring in one card, the Deployments
// table with Not deployed rows, the Owner section on someone else's agent, Runtime in About, and sample agents at the
// growing and global scenarios rendering without a crash.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import {
  hubClientId,
  hubKeys,
  type AgentRow,
  type AgentRowLifecycle,
  type HubClient,
  type HubSession,
} from '../../../../hub/index.ts';
import { createFakeHubClient } from '../../../../hub/testing/createFakeHubClient.ts';
import { createFakeFleetHubClient } from '../../../../hub/testing/createFakeHubClient.ts';
import { AgentOverviewPage } from '../AgentOverviewPage.tsx';
import { deploymentEnvRows, envKeyOf } from '../../../../platform/fleet/agentDeploymentsModel.ts';
import { isSomeoneElse, ownerOf } from '../AgentOwnerSection.tsx';
import {
  accAgentOwnerRole,
  ACC_O28P_CHAT_COPIED,
  ACC_OVERVIEW_STAGE_DONE,
  ACC_SCALE_DETAIL_OWNER,
  ACC_SCALE_DETAIL_TEAM,
  ACC_SCALE_OWNER_YOU,
} from '../../../../copy.ts';

import { PlatformQueryProvider } from '../../../../platform/query/index.ts';

let testHubClient: HubClient | undefined;
const local = (agent: string, over: Partial<AgentRow> = {}): AgentRow => ({
  agent,
  target: 'local',
  where: `agents/${agent}`,
  state: 'not deployed',
  state_kind: 'local',
  you_can: ['build', 'eval', 'deploy'],
  stage: 'Build',
  ...over,
});
const env = (agent: string, name: string, over: Partial<AgentRow> = {}): AgentRow => ({
  agent,
  env: name,
  target: 'cloud_run',
  where: 'acme-prod / us-central1',
  state: 'serving',
  state_kind: 'serving',
  you_can: ['view', 'chat', 'eval', 'deploy'],
  stage: 'Dev',
  ref: 'abc1234',
  ...over,
});
const session = (email?: string): HubSession =>
  ({ schema: 'hub-session/v1', host: 'local', signed_in: true, credential_source: 'adc_user', catalog_projects: [], capabilities: { cloud_writes: true }, ...(email ? { email } : {}) }) as HubSession;

const Where: React.FC = () => {
  const location = useLocation();
  return <output data-testid="where">{location.pathname + location.search}</output>;
};

function renderWith(app: string, client: HubClient) {
  testHubClient = client;
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(
    <PlatformQueryProvider client={testHubClient} queryClient={queryClient}>
      <ThemeProvider>
        <MemoryRouter initialEntries={[`/agents/${app}`]}>
          <Routes>
            <Route path="*" element={<AgentOverviewPage />} />
          </Routes>
          <Where />
        </MemoryRouter>
      </ThemeProvider>
    </PlatformQueryProvider>,
  );
  return { ...view, queryClient };
}

const OPERATE_LIFECYCLE: AgentRowLifecycle = {
  stage: 'Operate',
  gates: [
    { stage: 'Build', env: null, passed: true },
    { stage: 'Evaluate', env: null, passed: true },
    { stage: 'Ship', env: 'staging', passed: true },
    { stage: 'Operate', env: 'prod', passed: false, blocker: 'not-deployed' },
  ],
  blockers: [],
  next_action: { label: 'Deploy to Production', route: 'deployments', env: 'prod' },
  loop: { closes: { done: false }, lap: 0 },
};

const renderRows = (app: string, rows: AgentRow[], extra: Partial<HubClient> = {}) => {
  const withLc = rows.map((r) => (r.lifecycle ? r : { ...r, lifecycle: OPERATE_LIFECYCLE }));
  return renderWith(
    app,
    createFakeHubClient({
      transport: 'http',
      listAgents: async () => ({ schema: 'agents-list/v1', rows: withLc }),
      listEvalRuns: async (agent: string) => ({ schema: 'eval-runs-list/v1', agent, runs: [], notes: [] }),
      listRevisions: async (agent: string, query?: { env?: string }) => ({ schema: 'revisions/v1', agent, env: query?.env ?? '', traffic: [], revisions: [], notes: [] }),
      ...extra,
    } as Partial<HubClient>),
  );
};

const byId = (id: string) => document.getElementById(id);

afterEach(() => {
  cleanup();
  testHubClient = undefined;
});

describe('Overview sections (ux-v2)', () => {
  it('opens on the shared Key metrics section, then Lifecycle, omitting Deployments (B4) and Powered by (C3)', async () => {
    renderRows('billing', [local('billing'), env('billing', 'dev')]);
    await waitFor(() => expect(byId('agent-kpis-title')).toBeTruthy());
    expect(byId('adk-agent-overview-metrics-grid')).toBeNull();
    expect(byId('adk-agent-overview-pillars-title')).toBeNull();
    const titles = [...document.querySelectorAll('h2')].map((h) => h.id);
    expect(titles).toContain('adk-agent-overview-lifecycle-title');
    expect(byId('adk-agent-overview-deployments-title')).toBeNull();
    expect(byId('adk-agent-overview-powered-by-list')).toBeNull();
  });

  it('draws Phil’s lifecycle cards in two connected cards with saved values: Stages on the left, Progress on the right', async () => {
    renderRows('billing', [local('billing', { stage: 'Staging' }), env('billing', 'dev', { stage: 'Staging' }), env('billing', 'staging', { stage: 'Staging' })], {
      listEvalRuns: async (agent: string) => ({
        schema: 'eval-runs-list/v1',
        agent,
        env: null,
        gates: [
          { env: 'dev', passed: true },
          { env: 'staging', passed: true },
        ],
        runs: [],
        notes: [],
      }),
    } as Partial<HubClient>);
    const list = await screen.findByRole('list', { name: 'Lifecycle stages' });
    // One AccSectionCard wrapping the two side-by-side sections (Stages + Progress) with a thin vertical divider.
    const card = byId('agent-life-cycle-card')!;
    expect(card).toBeTruthy();
    expect(card.hasAttribute('data-section-card')).toBe(true);
    expect(byId('agent-life-cycle-cards')).toBeNull();
    const body = byId('agent-life-cycle-body')!;
    expect(card.contains(body)).toBe(true);
    expect(body.dataset.ringColumns).toBe('2');
    expect(document.querySelector('[data-lifecycle-knob]')).toBeNull();
    expect(document.querySelector('[data-lifecycle-dash]')).toBeNull();
    // Saved picks: Progress on the right of Stages, centred, 352px.
    expect(body.dataset.ringSide).toBe('right');
    expect(body.dataset.ringAlign).toBe('center');
    const sections = [...body.querySelectorAll<HTMLElement>('[data-ring-section]')];
    expect(sections.map((el) => el.dataset.ringSection)).toEqual(['stages', 'progress']);
    expect(sections[0]!.className).toContain('pe-6');
    expect(sections[1]!.className).toContain('before:w-px');
    expect(sections[1]!.className).toContain('ps-6');
    expect(sections[0]!.contains(list)).toBe(true);
    expect(body.querySelector('[data-life-card], [data-life-card-head]')).toBeNull();
    const ring = body.querySelector<HTMLElement>('[data-lifecycle-ring]')!;
    expect(ring.style.width).toBe('352px');
    expect(ring.dataset.ringHub).toBe('stage');
    expect(ring.dataset.ringFocus).toBe('highlight');
    // Stage items inline between hairlines: 4 stages (`Build`, `Evaluate`, `Ship`, `Operate`) + Continuous improvement loop below.
    const items = [...list.querySelectorAll<HTMLElement>(':scope > li[data-ring-item]')];
    expect(items.map((li) => li.dataset.ringItem)).toEqual(['Build', 'Evaluate', 'Ship', 'Operate']);
    const loop = body.querySelector<HTMLElement>('[data-ring-improve-loop]');
    expect(loop).not.toBeNull();
    // The loop glyph takes its label's ink, as the stage glyphs do.
    const loopGlyph = [...loop!.querySelectorAll('span')].filter((s) => s.textContent?.trim() === 'autorenew').pop()!;
    expect(loopGlyph.className).toContain('text-ui-on-surface');
    expect(loop!.innerHTML).not.toContain('accent-fixed');
    expect(items[0]!.className).not.toMatch(/before:h-px/);
    for (const li of items.slice(1)) expect(li.className).toMatch(/before:h-px/);
    const current = items.find((li) => li.getAttribute('aria-current') === 'step')!;
    expect(current.dataset.ringItem).toBe('Operate');
    expect(current.querySelector('[data-ring-head] [data-ring-status]')).toBeTruthy();
    // A finished stage's status is a 20px check mark on its title line, its word for screen readers only; the current
    // stage keeps its word.
    const finished = items.filter((li) => li.dataset.ringFinished === 'true');
    expect(finished.map((li) => li.dataset.ringItem)).toEqual(['Build', 'Evaluate', 'Ship']);
    for (const li of finished) {
      const mark = li.querySelector<HTMLElement>('[data-ring-head] [data-ring-status-mark]')!;
      expect(mark.getAttribute('aria-hidden')).toBe('true');
      expect(mark.className).toContain('h-6');
      expect(mark.textContent).toBe('check');
      expect(mark.querySelector('.text-ui-on-surface')).toBeTruthy();
      const word = li.querySelector<HTMLElement>('[data-ring-head] [data-ring-status]')!;
      expect(word.className).toContain('sr-only');
      expect(word.textContent).toBe(ACC_OVERVIEW_STAGE_DONE);
    }
    expect(current.querySelector('[data-ring-status-mark]')).toBeNull();
    expect(current.querySelector('[data-ring-status]')!.className).not.toContain('sr-only');
    // The hub names the current stage alone and links it to its segment.
    expect(ring.querySelector('[data-hub-main]')!.textContent).toBe('Operate');
    expect(ring.querySelector('[data-hub-sub]')).toBeNull();
    expect(ring.querySelector('[data-ring-hub-link]')!.getAttribute('data-ring-hub-link')).toBe('Operate');
    // The next best action is a real UI kit button in the current stage's item, tonal.
    const nba = byId('agent-overview-nba')!;
    expect(current.contains(nba)).toBe(true);
    expect(nba.tagName).toBe('BUTTON');
    expect(nba.closest('[data-nba-action]')!.getAttribute('data-nba-action')).toBe('tonal');
    // Pointing at a stage item outlines its ring segment; pointing at a segment lights its item.
    fireEvent.pointerEnter(items[3]!);
    expect(ring.querySelector<SVGGElement>('[data-ring-segment="Operate"]')!.dataset.segHighlighted).toBe('true');
    fireEvent.pointerLeave(items[3]!);
    fireEvent.pointerEnter(ring.querySelector('[data-ring-segment="Build"]')!);
    expect(items[0]!.querySelector('[data-ring-item-body]')!.hasAttribute('data-ring-lit')).toBe(true);
  });

  it('draws no About action in the Overview header', async () => {
    renderRows('docs_qa', [local('docs_qa'), env('docs_qa', 'prod', { stage: 'Prod' })]);
    await screen.findByRole('list', { name: 'Lifecycle stages' });
    expect(byId('adk-agent-overview-more')).toBeNull();
  });

  it('ignores synthetic mount-under-pointer hover on the Lifecycle ring until the pointer moves (P13)', async () => {
    const origMatches = Element.prototype.matches;
    const matchesSpy = vi.spyOn(Element.prototype, 'matches').mockImplementation(function (this: Element, selector: string) {
      if (selector === ':hover' && this.id === 'agent-life-cycle-body') return true;
      return origMatches.call(this, selector);
    });
    try {
      renderRows('pirate_bot', [
        local('pirate_bot', {
          lifecycle: {
            stage: 'Evaluate',
            gates: [
              { stage: 'Build', env: null, passed: true },
              { stage: 'Evaluate', env: 'dev', passed: true },
              { stage: 'Ship', env: 'dev', passed: false, blocker: 'not-deployed' },
              { stage: 'Operate', env: 'prod', passed: false, blocker: 'not-deployed' },
            ],
            blockers: [],
            next_action: { label: 'Deploy the agent', route: 'deployments' },
            loop: { closes: { done: false }, lap: 0 },
          },
        }),
      ]);
      const list = await screen.findByRole('list', { name: 'Lifecycle stages' });
      const body = byId('agent-life-cycle-body')!;
      const ring = body.querySelector('[data-lifecycle-ring]')!;
      const operateItem = list.querySelector<HTMLElement>(':scope > li[data-ring-item="Operate"]')!;
      expect(ring.querySelector('[data-hub-main]')!.textContent).toBe('Evaluate');

      // Browser-synthesized pointerenter while resting over Operate on arrival does not steal the hub from Evaluate.
      fireEvent.pointerEnter(operateItem);
      expect(ring.querySelector('[data-hub-main]')!.textContent).toBe('Evaluate');

      // Once the pointer genuinely moves to a new coordinate over Operate, hover activates normally.
      fireEvent.pointerMove(operateItem, { clientX: 400, clientY: 750 });
      expect(ring.querySelector('[data-hub-main]')!.textContent).toBe('Evaluate');
      fireEvent.pointerMove(operateItem, { clientX: 412, clientY: 754 });
      expect(ring.querySelector('[data-hub-main]')!.textContent).toBe('Operate');
    } finally {
      matchesSpy.mockRestore();
    }
  });
});

describe('Owner section (A15)', () => {
  const owned = (owner: string) => [
    { label: ACC_SCALE_DETAIL_OWNER, value: owner },
    { label: ACC_SCALE_DETAIL_TEAM, value: 'Retail / Returns' },
  ];

  it('reads the owner from a row’s Owner detail and knows someone else from you', () => {
    expect(ownerOf([env('a', 'dev')])).toBeNull();
    expect(ownerOf([env('a', 'dev', { details: owned('vera@example.com') })])).toEqual({ owner: 'vera@example.com', team: 'Retail / Returns' });
    expect(isSomeoneElse('vera@example.com', 'me@example.com')).toBe(true);
    expect(isSomeoneElse('Me@Example.com', 'me@example.com')).toBe(false);
    expect(isSomeoneElse(ACC_SCALE_OWNER_YOU, undefined)).toBe(false);
  });

  it('shows on someone else’s agent with Email for an address, and caches session under hubKeys.session', async () => {
    const { queryClient } = renderRows(
      'returns_bot',
      [env('returns_bot', 'prod', { stage: 'Prod', details: owned('vera@example.com') })],
      { getSession: async () => session('me@example.com') },
    );
    await waitFor(() => expect(byId('agent-owner-card')).toBeTruthy());
    const card = byId('agent-owner-card')!;
    expect(within(card).getByText('vera@example.com')).toBeTruthy();
    expect(within(card).getByText(accAgentOwnerRole('Retail / Returns'))).toBeTruthy();
    expect(card.querySelector('[data-agent-owner-avatar] [aria-hidden="true"]')).toBeTruthy();
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const chatBtn = byId('agent-owner-chat')!;
    expect(chatBtn).toBeTruthy();
    expect(chatBtn.tagName).toBe('A');
    expect(chatBtn.getAttribute('href')).toBe('https://chat.google.com/');
    expect(chatBtn.getAttribute('target')).toBe('_blank');
    expect(chatBtn.getAttribute('rel')).toBe('noopener noreferrer');
    fireEvent.click(chatBtn);
    expect(writeText).toHaveBeenCalledWith('vera@example.com');
    expect(within(card).getByRole('status').textContent).toBe(ACC_O28P_CHAT_COPIED);
    const emailBtn = byId('agent-owner-email')!;
    expect(emailBtn).toBeTruthy();
    expect(emailBtn.tagName).toBe('A');
    expect(emailBtn.getAttribute('href')).toContain('mailto:vera@example.com');
    expect(emailBtn.getAttribute('target')).toBe('_blank');
    expect(emailBtn.getAttribute('rel')).toBe('noopener noreferrer');
    Reflect.deleteProperty(navigator, 'clipboard');
    expect(queryClient.getQueryData(hubKeys.session(hubClientId(testHubClient!)))).toMatchObject({ email: 'me@example.com' });
    expect(queryClient.getQueryData(['adk', 'overview', 'session'])).toBeUndefined();
  });

  it('omits the Email mailto button when the owner string is not an email address', async () => {
    renderRows('ops_bot', [env('ops_bot', 'prod', { stage: 'Prod', details: owned('Platform SRE') })], {
      getSession: async () => session('me@example.com'),
    });
    await waitFor(() => expect(byId('agent-owner-card')).toBeTruthy());
    const card = byId('agent-owner-card')!;
    expect(within(card).getByText('Platform SRE')).toBeTruthy();
    expect(within(card).getByText(accAgentOwnerRole('Retail / Returns'))).toBeTruthy();
    expect(byId('agent-owner-chat')).toBeNull();
    expect(byId('agent-owner-email')).toBeNull();
  });

  it('draws nothing on your own agent or when no row names an owner', async () => {
    renderRows('mine', [env('mine', 'prod', { stage: 'Prod', details: owned('me@example.com') })], { getSession: async () => session('me@example.com') });
    await screen.findByRole('list', { name: 'Lifecycle stages' });
    expect(byId('agent-owner-card')).toBeNull();
    cleanup();
    renderRows('plain', [env('plain', 'prod', { stage: 'Prod' })], { getSession: async () => session('me@example.com') });
    await screen.findByRole('list', { name: 'Lifecycle stages' });
    expect(byId('agent-owner-card')).toBeNull();
  });
});

describe('deploymentEnvRows', () => {
  it('maps every spelling to Dev, Staging and Production, keeps a missing one, and puts others last', () => {
    expect(envKeyOf('stg')).toBe('staging');
    expect(envKeyOf('PRD')).toBe('prod');
    const rows = deploymentEnvRows([env('a', 'prd'), env('a', 'qa'), env('a', 'dev', { state: 'not deployed', state_kind: 'not-deployed' })]);
    expect(rows.map((r) => `${r.key}:${r.status}:${r.env ?? ''}`)).toEqual(['dev:none:dev', 'staging:none:', 'prod:live:prd', 'qa:live:qa']);
  });

  it('prefers a serving row over a failing one in the same environment', () => {
    const rows = deploymentEnvRows([env('a', 'prod', { state: 'failed', state_kind: 'failed', target: 'gke' }), env('a', 'prod')]);
    expect(rows.find((r) => r.key === 'prod')).toMatchObject({ status: 'live', row: { target: 'cloud_run' } });
  });
});

describe('sample agents (scenario client)', () => {
  for (const scenario of ['growing', 'global'] as const)
    it(`renders a sample agent's Overview at ${scenario} without a crash`, async () => {
      const client = createFakeFleetHubClient({ scenario, owned: '12', now: Date.UTC(2026, 10, 8, 12), overrides: { getSession: async () => session('me@example.com') } });
      const someone = client.fleet.agents.find((a) => !a.mine && a.envs.length === 3)!;
      renderWith(someone.name, client);
      await screen.findByRole('list', { name: 'Lifecycle stages' });
      // Someone else's sample agent names its owner (a GAP field in its rows' details).
      await waitFor(() => expect(byId('agent-owner-card')).toBeTruthy());
      expect(byId('agent-owner-card')!.textContent).toContain(someone.owner.email);
    });
});
