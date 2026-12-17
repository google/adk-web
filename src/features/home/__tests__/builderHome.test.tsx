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

// Home's Builder tab over the scenario client: the shared Key metrics
// section, Needs attention as a table (no approval waiting in the sample), Agents, no Builder | Admin switch, an agent row
// that opens the Overview, every section folding and reordering through the one stack, and Agents standing on the wave
// band's ground in it, with no grip.
import React from 'react';
import { vi, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { PlatformQueryProvider } from '../../../platform/query/index.ts';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { ACC_ONB_PRODUCT, ACC_PICK_AGENTS } from '../../../copy.ts';
import { ROUTES } from '../../../routes.ts';
import { clearAgentsListCache } from '../../../hub/agentsList.ts';
import { createFakeFleetHubClient } from '../../../hub/testing/createFakeHubClient.ts';
import { homeGroupBodyId, homeGroupTitleId } from '../../fleet/HomeGroups.tsx';
import { resetHomeGroupStores } from '../../../platform/fleet/homeGroupStores.ts';
import { addViewSection, clearViewLayout, resetCustomViews, resetViewLayoutStoresForTests } from '../../../platform/views/index.ts';
import { setAccMode } from '../../../platform/shared/mode.ts';
import { resetAttentionDone } from '../../../platform/fleet/attentionDone.ts';
import { UnifiedHome } from '../UnifiedHome.tsx';
import { ADD_SLOT_PAGE_FOOT } from '../../../ui/shared/addSlot.ts';

const HOME = `${ROUTES.DEV_TOOLS_ADK_HOME}`;
const ALL_AGENTS = `${HOME}?view=agents`;

const Where: React.FC = () => {
  const loc = useLocation();
  return <output id="where">{`${loc.pathname}${loc.search}`}</output>;
};

function renderHome(at = ALL_AGENTS) {
  const client = createFakeFleetHubClient({ scenario: 'small', now: Date.UTC(2026, 10, 8) });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <ThemeProvider>
      <PlatformQueryProvider client={client} queryClient={qc}>
        <MemoryRouter initialEntries={[at]}>
          <Routes>
            <Route path={HOME} element={<UnifiedHome />} />
            <Route path="*" element={<p>navigated</p>} />
          </Routes>
          <Where />
        </MemoryRouter>
      </PlatformQueryProvider>
    </ThemeProvider>,
  );
}

const ready = () => waitFor(() => expect(document.getElementById('acc-home-all-table')).toBeTruthy(), { timeout: 15_000 });

// A full Home, or 2,400 agents, renders slowly in jsdom under a parallel suite: room past the 5s default.
vi.setConfig({ testTimeout: 20_000 });

describe('Builder Home (ux-v2)', () => {
  beforeEach(() => {
    clearAgentsListCache();
    resetAttentionDone();
    resetHomeGroupStores();
    window.localStorage.clear();
    window.sessionStorage.clear();
    resetCustomViews();
    resetViewLayoutStoresForTests();
    setAccMode('builder');
  });
  afterEach(() => {
    cleanup();
    resetHomeGroupStores();
    resetCustomViews();
    clearViewLayout('agents');
  });

  it('opens the All agents tab on Home’s main canvas with no wave band, global modules, or Needs attention above the tabs', async () => {
    renderHome();
    expect(screen.getByRole('heading', { level: 1, name: ACC_ONB_PRODUCT })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'All agents' }).getAttribute('aria-selected')).toBe('true');
    await ready();
    expect(document.querySelector('[data-home-layout]')?.getAttribute('data-home-layout')).toBe('view');
    // Global modules and Needs attention are gone from Home; Key metrics lives inside Fleet overview.
    expect(document.getElementById('adk-home-global-modules')).toBeNull();
    expect(document.getElementById('acc-home-attention')).toBeNull();
    expect(document.getElementById('acc-attention-table')).toBeNull();
    expect(document.querySelector('[data-acc-signal-row]')).toBeNull();
    expect(document.getElementById('acc-home-attention-list')).toBeNull();
    expect(document.getElementById('acc-home-readiness')).toBeNull();
    // No map on All agents tab: the Fleet map is on Fleet overview.
    expect(document.querySelector('[data-fleet-map]')).toBeNull();
    // The old Builder | Manager switch is ACC classic's (the mode menu owns the mode).
    expect(document.getElementById('adk-home-persona-mode')).toBeNull();
    // C1 removed the Home floating compose dock and composed feed view.
    expect(document.getElementById('adk-home-prompt')).toBeNull();
    expect(document.getElementById('adk-home-view')).toBeNull();
    // All sample agents (including unregistered services, plus the base client's own), one row each, 10 at first, with
    // no Show unregistered toggle. Every view's sections (including Agents) sit directly on Home's
    // plain main canvas (`bg-ui-surface`), with no wave band or nested per-section ground.
    const agentsSection = document.getElementById('acc-home-group-agents');
    expect(document.getElementById('acc-home-view-band')).toBeNull();
    expect(document.querySelectorAll('.acc-wave-ground, .acc-wave-band')).toHaveLength(0);
    expect(document.getElementById('adk-home')?.contains(agentsSection)).toBe(true);
    expect(agentsSection?.parentElement?.hasAttribute('data-home-group-stack')).toBe(true);
    expect(document.getElementById('acc-home-group-agents')?.contains(document.getElementById('acc-home-all-table'))).toBe(true);
    expect(document.getElementById('adk-home-unlisted')).toBeNull();
    expect(document.querySelectorAll('[data-unregistered-toggle]')).toHaveLength(0);
    expect(document.querySelectorAll('#acc-home-all-table tbody tr')).toHaveLength(10);
  });

  it('an agent row opens its Overview on Home (A29: the agent path)', async () => {
    renderHome();
    await ready();
    const first = document.querySelector<HTMLElement>('#acc-home-all-table tbody tr')!;
    fireEvent.click(first);
    const at = new URL(`http://x${document.getElementById('where')?.textContent}`);
    expect(at.pathname).toBe(`/agents/${first.getAttribute('data-agent')}`);
  });

  it('renders the global 2,400-agent scenario in overview layout with queries enabled and zero getMetrics or listRevisions calls', async () => {
    const client = createFakeFleetHubClient({ scenario: 'global', now: Date.UTC(2026, 10, 8) });
    const getAgentMetrics = vi.spyOn(client, 'getAgentMetrics');
    const listRevisions = vi.spyOn(client, 'listRevisions');
    const listApps = vi.spyOn(client, 'listApps');
    const listSessions = vi.spyOn(client, 'listSessions');
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <PlatformQueryProvider client={client} queryClient={qc}>
        <MemoryRouter initialEntries={[ALL_AGENTS]}>
          <Routes>
            <Route path={HOME} element={<UnifiedHome />} />
          </Routes>
        </MemoryRouter>
      </PlatformQueryProvider>,
    );
    await ready();
    // 10 rows first on a view (`initialPageSize`); the paging itself is the agents table's (`allAgentsScale.test.tsx`).
    expect(document.querySelectorAll('#acc-home-all-table tbody tr')).toHaveLength(10);
    // The 2,400 scenario agents, its sample Substrate fleet's agents and unlisted services included (the fleet's own row is
    // not an agent); the sample client reads no fixture supplement. No header count text.
    expect(document.getElementById('acc-home-all-count')).toBeNull();
    expect(document.getElementById('acc-home-all-table')?.getAttribute('data-agent-count')).toBe('2400');
    expect(getAgentMetrics).not.toHaveBeenCalled();
    expect(listRevisions).not.toHaveBeenCalled();
    expect(listApps).not.toHaveBeenCalled();
    expect(listSessions).not.toHaveBeenCalled();
  });

  it('folds and reorders every All agents section (Agents and added sections) in the one stack on Home’s main canvas (`[home fold and reorder]`)', async () => {
    // Fold and order state that an earlier build stored for Builder Home: retired, nothing reads it.
    window.localStorage.setItem('acc.builderHome.folded', JSON.stringify(['agents']));
    window.localStorage.setItem('acc.builderHome.order', JSON.stringify(['cost', 'agents']));
    addViewSection('agents', { id: 'cost', type: 'cost' });
    renderHome();
    await ready();

    const stack = document.querySelector<HTMLElement>('[data-home-group-stack]')!;
    expect(stack).toBeTruthy();
    const order = () => [...stack.querySelectorAll<HTMLElement>(':scope > section[data-home-group]')].map((el) => el.getAttribute('data-home-group'));
    await waitFor(() => expect(order()).toEqual(['agents', 'cost']));
    for (const id of ['agents', 'cost']) {
      const section = document.getElementById(`acc-home-group-${id}`)!;
      expect(section.hasAttribute('data-home-group-folded'), id).toBe(false);
      expect(section.querySelector('[data-home-group-toggle]'), id).toBeTruthy();
      expect(section.querySelector('[data-home-group-grip]'), id).toBeTruthy();
    }
    // Agents is a uniform section of the stack on Home's main canvas (no wave band or nested ground, keeps its grip).
    const agents = document.getElementById('acc-home-group-agents')!;
    expect(stack.contains(agents)).toBe(true);
    expect(document.querySelector('[data-acc-wave-ground], [data-acc-wave-band]')).toBeNull();
    expect(agents.classList.contains('acc-wave-ground-section')).toBe(false);
    expect(document.getElementById('adk-home')?.contains(stack)).toBe(true);
    const footer = await waitFor(() => document.querySelector('[data-view-add-section]')!);
    expect(stack.contains(footer)).toBe(false);
    expect(footer.closest('[data-home-group]')).toBeNull();
    expect(stack.compareDocumentPosition(footer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // One stack on the page: the magnetic rail reads its sections in the page's order.
    expect(document.querySelectorAll('[data-home-group-stack]')).toHaveLength(1);

    // Fold Cost & usage from its chevron: the body leaves, the state is Builder's alone (Manager keeps its own).
    fireEvent.click(document.querySelector('#acc-home-group-cost [data-home-group-toggle]')!);
    await waitFor(() => expect(document.getElementById('acc-home-group-cost')?.hasAttribute('data-home-group-folded')).toBe(true));
    expect(JSON.parse(window.localStorage.getItem('acc.views.layout.agents.folded') ?? '[]')).toEqual(['cost']);
    expect(window.localStorage.getItem('acc.views.layout.fleet.folded')).toBeNull();
    // Unfold from the title.
    fireEvent.click(document.getElementById(homeGroupTitleId('cost'))!);
    await waitFor(() => expect(document.getElementById(homeGroupBodyId('cost'))).not.toBeNull());

    // Move Cost & usage above Agents with its grip's keys; the order is stored for Builder.
    const grip = document.querySelector<HTMLElement>('#acc-home-group-cost [data-home-group-grip]')!;
    act(() => grip.focus());
    fireEvent.keyDown(grip, { key: 'Home' });
    await waitFor(() => expect(order()).toEqual(['cost', 'agents']));
    expect(JSON.parse(window.localStorage.getItem('acc.views.layout.agents.order') ?? '[]')).toEqual(['cost', 'agents']);
    // Agents can also reorder directly by its own grip keys (R3.2e).
    const agentsGrip = document.querySelector<HTMLElement>('#acc-home-group-agents [data-home-group-grip]')!;
    act(() => agentsGrip.focus());
    fireEvent.keyDown(agentsGrip, { key: 'ArrowUp' });
    await waitFor(() => expect(order()).toEqual(['agents', 'cost']));
    expect(document.querySelector('#acc-home-group-agents [data-home-group-body] > div > div')?.className).toContain('pb-10');
    expect(document.querySelector('#acc-home-group-agents [data-home-group-body-foot]')).toBeNull();

    // "Agents" and its bare total of every listed row (unregistered included).
    const figure = () => document.querySelector('#acc-home-group-agents-count [aria-hidden="true"]')?.textContent;
    const total = Number(document.getElementById('acc-home-all-table')?.getAttribute('data-agent-count'));
    expect(total).toBeGreaterThan(0);
    expect(document.getElementById(homeGroupTitleId('agents'))?.textContent).toBe(ACC_PICK_AGENTS);
    expect(screen.getByRole('table', { name: ACC_PICK_AGENTS })).toBeTruthy();
    expect(figure()).toBe(total.toLocaleString('en-US'));
    expect(document.querySelector('#acc-home-group-agents-count .sr-only')?.textContent).toBe(
      `${total.toLocaleString('en-US')} ${total === 1 ? 'agent' : 'agents'}`,
    );
    // Agents folds like the others, its count shows folded too, and the fold is Builder's.
    fireEvent.click(document.querySelector('#acc-home-group-agents [data-home-group-toggle]')!);
    await waitFor(() => expect(document.getElementById('acc-home-group-agents')?.hasAttribute('data-home-group-folded')).toBe(true));
    expect(figure()).toBe(total.toLocaleString('en-US'));
    expect(JSON.parse(window.localStorage.getItem('acc.views.layout.agents.folded') ?? '[]')).toEqual(['agents']);
    // Non-agent sections carry no total.
    expect(document.getElementById('acc-home-group-cost-count')).toBeNull();
  });

  it('restores the stored All agents order and folds on the next visit, directly on Home’s main canvas', async () => {
    addViewSection('agents', { id: 'cost', type: 'cost' });
    window.localStorage.setItem('acc.views.layout.agents.order', JSON.stringify(['cost', 'agents']));
    window.localStorage.setItem('acc.views.layout.agents.folded', JSON.stringify(['cost']));
    renderHome();
    await ready();
    const stack = document.querySelector<HTMLElement>('[data-home-group-stack]')!;
    await waitFor(() =>
      expect([...stack.querySelectorAll(':scope > section[data-home-group]')].map((el) => el.getAttribute('data-home-group'))).toEqual([
        'cost',
        'agents',
      ]),
    );
    expect(document.getElementById('acc-home-view-band')).toBeNull();
    expect(document.getElementById('adk-home')?.contains(stack)).toBe(true);
    expect(document.getElementById('acc-home-group-cost')?.hasAttribute('data-home-group-folded')).toBe(true);
  });

  it('reconciles a stored order that lists retired own sections cleanly', async () => {
    window.localStorage.setItem('acc.views.layout.agents.order', JSON.stringify(['attention', 'kpis']));
    renderHome();
    await ready();
    const stack = document.querySelector<HTMLElement>('[data-home-group-stack]')!;
    await waitFor(() =>
      expect([...stack.querySelectorAll(':scope > section[data-home-group]')].map((el) => el.getAttribute('data-home-group'))).toEqual([
        'agents',
      ]),
    );
    expect(document.getElementById('acc-home-view-band')).toBeNull();
    expect(document.getElementById('adk-home')?.contains(stack)).toBe(true);
  });

  it('keeps the plain canvas while Agents is hidden (when another section shows), and the slot follows the stack', async () => {
    addViewSection('agents', { id: 'cost', type: 'cost' });
    window.localStorage.setItem('acc.views.layout.agents.hidden', JSON.stringify(['agents']));
    renderHome();
    await waitFor(() => expect(document.querySelector('[data-home-group-stack] > section')).toBeTruthy(), { timeout: 15_000 });
    expect(document.getElementById('acc-home-view-band')).toBeNull();
    expect(document.querySelector('.acc-wave-ground, .acc-wave-band')).toBeNull();
    expect(document.getElementById('acc-home-group-agents')).toBeNull();
    // The separate band host is gone.
    expect(document.querySelector('[data-view-band-host]')).toBeNull();
    // The slot follows the stack in the column, as on every view.
    const footer = document.querySelector<HTMLElement>('[data-view-add-section]')!;
    expect(footer.closest('[data-home-layout="view"]')).toBeTruthy();
    expect(document.querySelector('[data-home-group-stack]')!.compareDocumentPosition(footer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('ends the page with the add slot after the stack on Home’s main canvas, a view action with no heading and no rail stop (word 8)', async () => {
    renderHome();
    await ready();
    const footer = await waitFor(() => document.querySelector<HTMLElement>('[data-view-add-section]')!);
    expect(footer.querySelector('h2, h3')).toBeNull();
    const stack = document.querySelector('[data-home-group-stack]')!;
    expect(stack.compareDocumentPosition(footer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(stack.contains(footer)).toBe(false);
    // One column holds the stack and the slot after it directly on Home's main canvas, keeping the foot clear of a toast.
    const column = stack.closest('[data-home-layout="view"]')!;
    expect(document.getElementById('acc-home-view-band')).toBeNull();
    expect(document.getElementById('adk-home')!.contains(column)).toBe(true);
    expect(column.contains(footer)).toBe(true);
    expect(column.className.split(/\s+/)).toContain(ADD_SLOT_PAGE_FOOT);
    expect(column.className.split(/\s+/)).not.toContain('pb-8');
    expect(column.className).not.toContain('pb-0');
    expect(footer.closest('[data-home-group]')).toBeNull();
    expect(footer.closest('[data-add-section-host]')!.parentElement!.classList.contains('relative')).toBe(true);
  });
});
