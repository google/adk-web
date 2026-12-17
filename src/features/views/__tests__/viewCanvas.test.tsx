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

// The one view canvas: every view, default or custom, renders through the
// section registry and the one stack, with fold, grip, the rail's stack, the add slot (its list and its YAML dialog),
// `?focus=`, Manager's states and the custom-module row on Cost & usage's Edit, and Builder's own Agents standing on the
// wave band's ground as a section of the one stack.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { clearAgentsListCache } from '../../../hub/agentsList.ts';
import { createFakeFleetHubClient, createFakeHubClient } from '../../../hub/testing/createFakeHubClient.ts';
import { PlatformQueryProvider } from '../../../platform/query/index.ts';
import { resetAccModeForTests } from '../../../platform/shared/mode.ts';
import {
  BUILTIN_VIEWS,
  clearViewLayout,
  getViewHidden,
  resetCustomViews,
  resetViewLayoutStoresForTests,
  resetViewEnvForTests,
  setViewEnv,
  saveCustomView,
  type ViewSpec,
} from '../../../platform/views/index.ts';
import {
  ACC_ADD_SECTION_CUSTOM_OPTION,
  ACC_ADD_SECTION_LABEL,
  BUTTON_SAVE,
} from '../../../copy.ts';
import { addViewSection, deleteCustomView, deleteViewSection } from '../../../platform/views/index.ts';
import { resetInputTracking } from '../../../sdk/core/kernel/inputSource.ts';
import { toast } from '../../../sdk/patterns/toast/toastStore.ts';
import { ViewCanvas } from '../ViewCanvas.tsx';
import { ViewSectionsDialog } from '../ViewSectionsDialog.tsx';
import { sectionGroupOf, sectionLabel } from '../sectionRegistry.tsx';

vi.setConfig({ testTimeout: 20_000 });

const builtin = (id: string): ViewSpec => BUILTIN_VIEWS.find((v) => v.id === id)!;

const Where: React.FC = () => {
  const loc = useLocation();
  return <output data-testid="where">{`${loc.pathname}${loc.search}`}</output>;
};

const renderCanvas = (view: ViewSpec, at = '/') => {
  const client = createFakeFleetHubClient({ scenario: 'small', now: Date.UTC(2026, 10, 8) });
  render(
    <ThemeProvider>
      <PlatformQueryProvider client={client} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[at]}>
          <ViewCanvas view={view} />
          <Where />
        </MemoryRouter>
      </PlatformQueryProvider>
    </ThemeProvider>,
  );
};

const stackOrder = () =>
  [...document.querySelectorAll('[data-home-group-stack] > section[data-home-group]')].map((el) => el.getAttribute('data-home-group'));

beforeEach(() => {
  clearAgentsListCache();
  resetAccModeForTests();
  resetCustomViews();
  window.localStorage.clear();
  resetViewLayoutStoresForTests();
  resetViewEnvForTests();
});

afterEach(() => {
  cleanup();
  for (const id of ['agents', 'fleet', 'ops']) clearViewLayout(id);
  resetCustomViews();
  window.localStorage.clear();
});

describe('ViewCanvas', () => {
  it('draws Fleet overview’s six sections in the one stack (with Key metrics first), each folding, moving and with Delete, then the add slot', async () => {
    renderCanvas(builtin('fleet'));
    await waitFor(() => expect(stackOrder()).toEqual(['kpis', 'fleet', 'inventory', 'cost', 'issues', 'governance']), {
      timeout: 15_000,
    });
    expect(document.querySelectorAll('[data-home-group-stack]')).toHaveLength(1);
    for (const id of stackOrder()) {
      const section = document.getElementById(`acc-home-group-${id}`)!;
      expect(section.querySelector('[data-home-group-toggle]'), id ?? '').toBeTruthy();
      expect(section.querySelector('[data-home-group-grip]'), id ?? '').toBeTruthy();
      expect(section.querySelector('[data-home-group-delete]'), id ?? '').toBeTruthy();
    }
    // Manager's states keep Manager Home's ids.
    expect(document.getElementById('acc-fleet')).toBeTruthy();
    expect(screen.getByPlaceholderText(ACC_ADD_SECTION_LABEL)).toBeTruthy();
  });

  it('builds a custom view from Builder and Manager sections, and its layout is its own', async () => {
    const ops = saveCustomView({
      id: 'ops',
      name: 'Ops',
      description: '',
      category: 'custom',
      scope: { agents: [], env: 'all', range: '7d' },
      sections: [
        { id: 'sec-agents', type: 'agents_table' },
        { id: 'sec-issues', type: 'issues' },
        { id: 'sec-cost', type: 'cost' },
      ],
    });
    renderCanvas(ops);
    await waitFor(() => expect(stackOrder()).toEqual(['sec-agents', 'sec-issues', 'sec-cost']), { timeout: 15_000 });
    // Agents counts its agents on the title line, as on Builder.
    await waitFor(() => expect(document.getElementById('acc-home-group-sec-agents-count')).toBeTruthy());
    // Move Cost & usage to the top by keys: stored for this view only.
    const grip = document.querySelector<HTMLElement>('#acc-home-group-sec-cost [data-home-group-grip]')!;
    act(() => grip.focus());
    fireEvent.keyDown(grip, { key: 'Home' });
    await waitFor(() => expect(stackOrder()).toEqual(['sec-cost', 'sec-agents', 'sec-issues']));
    expect(JSON.parse(window.localStorage.getItem('acc.views.layout.ops.order') ?? '[]')).toEqual(['sec-cost', 'sec-agents', 'sec-issues']);
    expect(window.localStorage.getItem('acc.views.layout.fleet.order')).toBeNull();
  });

  it('honors ?focus=<section>: shows a hidden section, unfolds it, focuses its title and drops the parameter', async () => {
    window.localStorage.setItem('acc.views.layout.fleet.hidden', JSON.stringify(['governance']));
    window.localStorage.setItem('acc.views.layout.fleet.folded', JSON.stringify(['governance']));
    resetViewLayoutStoresForTests();
    renderCanvas(builtin('fleet'), '/?view=fleet&focus=governance');
    await waitFor(() => expect(document.getElementById('acc-home-group-governance')).toBeTruthy(), { timeout: 15_000 });
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/?view=fleet'), { timeout: 5_000 });
    expect(document.getElementById('acc-home-group-governance')?.hasAttribute('data-home-group-folded')).toBe(false);
    expect(document.activeElement?.id).toBe('acc-home-group-governance-title');
  });

  it('opens the add slot’s list in place with no YAML option and stages Custom section inline with no dialog', async () => {
    renderCanvas(builtin('agents'));
    const input = await waitFor(() => screen.getByRole('combobox', { name: ACC_ADD_SECTION_LABEL }));
    fireEvent.change(input, { target: { value: 'yaml' } });
    expect(screen.queryByRole('option', { name: /yaml/i })).toBeNull();
    fireEvent.change(input, { target: { value: 'custom' } });
    const option = await screen.findByRole('option', { name: ACC_ADD_SECTION_CUSTOM_OPTION });
    // The list and staged custom section open on the page: no dialog, no navigation.
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(option);
    await waitFor(() => expect(document.querySelector('[data-staged-section]')).toBeTruthy());
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByTestId('where').textContent).toBe('/');
  });

  it('offers inline editing with Ghost Card and icon-only Cancel/Save on Cost & usage, with no header + or YAML button', async () => {
    renderCanvas(builtin('fleet'));
    const edit = await waitFor(() => {
      const el = document.getElementById('acc-manager-home-cost-edit');
      if (!el) throw new Error('no Cost & usage Edit yet');
      return el;
    }, { timeout: 15_000 });
    expect(document.getElementById('acc-manager-home-cost-add-module')).toBeNull();
    fireEvent.click(edit);
    await waitFor(() => expect(document.getElementById('cost-save')).toBeTruthy());
    expect(document.getElementById('cost-cancel')).toBeTruthy();
    expect(document.getElementById('cost-yaml')).toBeNull();
    expect(document.getElementById('cost-reset')).toBeNull();
    expect(document.getElementById('acc-manager-home-cost-ghost-card')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('the section registry', () => {
  it('draws Key metrics by the section’s flavor, never by the view (code review #3)', () => {
    const builderKm = { id: 'kpis', type: 'key_metrics' as const, flavor: 'builder' as const };
    const managerKm = { id: 'kpis', type: 'key_metrics' as const, flavor: 'manager' as const };
    const onBuilder = sectionGroupOf(builderKm, { viewId: 'agents', agentsCount: null });
    // Builder's body in Manager too, and Manager's in Builder: the view does not choose.
    expect(sectionGroupOf(builderKm, { viewId: 'fleet', agentsCount: null }).Body).toBe(onBuilder.Body);
    expect(sectionGroupOf(managerKm, { viewId: 'agents', agentsCount: null }).Body).toBe(
      sectionGroupOf(managerKm, { viewId: 'fleet', agentsCount: null }).Body,
    );
    expect(sectionGroupOf(managerKm, { viewId: 'agents', agentsCount: null }).Body).not.toBe(onBuilder.Body);
    // A stored Key metrics with no flavor is Manager's, as every view but Builder drew it.
    expect(sectionGroupOf({ id: 'k', type: 'key_metrics' }, { viewId: 'ops', agentsCount: null }).Body).toBe(
      sectionGroupOf(managerKm, { viewId: 'ops', agentsCount: null }).Body,
    );
    // Fleet overview includes compact Key metrics (builder flavor) first; All agents holds Agents alone.
    expect(builtin('agents').sections.find((x) => x.type === 'key_metrics')).toBeUndefined();
    expect(builtin('fleet').sections[0]).toEqual({ id: 'kpis', type: 'key_metrics', flavor: 'builder' });
    expect(sectionLabel('agents', builderKm)).toBe(sectionLabel('fleet', managerKm));
    // One body per spec: a re-render never remounts a section's content.
    expect(sectionGroupOf({ id: 'a', type: 'agents_table' }, { viewId: 'x', agentsCount: 3 }).count).toBe(3);
    const spec = { id: 'a', type: 'agents_table' as const };
    expect(sectionGroupOf(spec, { viewId: 'x', agentsCount: 1 }).Body).toBe(sectionGroupOf(spec, { viewId: 'x', agentsCount: 2 }).Body);
  });

  it('scopes a section to its view: own on All agents and Fleet overview, its own elsewhere (code review #4)', () => {
    const cost = { id: 'cost', type: 'cost' as const };
    expect(sectionGroupOf(cost, { viewId: 'fleet', agentsCount: null }).scope).toEqual({ viewId: 'fleet', sectionId: 'cost', own: true, title: 'Cost & usage', defaultTitle: 'Cost & usage', defaultIsTitle: false });
    // A numbered copy's default name is its numbered name, a title of its own.
    const copy = addViewSection('fleet', { id: 'cost', type: 'cost', title: 'Cost & usage 2' });
    expect(sectionGroupOf(copy, { viewId: 'fleet', agentsCount: null }).scope).toMatchObject({ title: 'Cost & usage 2', defaultTitle: 'Cost & usage 2', defaultIsTitle: true });
    // The scope names the section as the view shows it, a rename included: Edit reads it, and its
    // dialog's "Reset to default" reads the default name.
    expect(sectionGroupOf({ ...cost, title: 'Spend' }, { viewId: 'fleet', agentsCount: null }).scope).toMatchObject({ title: 'Spend', defaultTitle: 'Cost & usage' });
    expect(sectionGroupOf(cost, { viewId: 'agents', agentsCount: null }).scope?.own).toBe(false);
    expect(sectionGroupOf(cost, { viewId: 'ops', agentsCount: null }).scope?.own).toBe(false);
    expect(sectionGroupOf({ id: 'cost-2', type: 'cost' }, { viewId: 'fleet', agentsCount: null }).scope?.own).toBe(false);
    const builderAgents = builtin('agents').sections[0]!;
    expect(sectionGroupOf(builderAgents, { viewId: 'agents', agentsCount: null }).scope?.own).toBe(true);
    expect(sectionGroupOf(builderAgents, { viewId: 'ops', agentsCount: null }).scope?.own).toBe(false);
  });
});

describe('a section’s edits stay in its view (code review #4, UI review 17)', () => {
  const ops = (): ViewSpec =>
    saveCustomView({
      id: 'ops',
      name: 'Ops',
      description: '',
      category: 'custom',
      scope: { agents: [], env: 'all', range: '7d' },
      sections: [
        { id: 'sec-cost', type: 'cost' },
        { id: 'sec-cost-2', type: 'cost' },
      ],
    });
  const editOf = (id: string) =>
    waitFor(
      () => {
        const el = document.getElementById(id);
        if (!el) throw new Error(`no ${id} yet`);
        return el;
      },
      { timeout: 15_000 },
    );

  it('stores a custom view’s Cost & usage picks under its own key and leaves Manager’s alone', async () => {
    renderCanvas(ops());
    fireEvent.click(await editOf('acc-manager-home-cost--ops--sec-cost-edit'));
    await waitFor(() => expect(document.getElementById('sec-cost-save')).toBeTruthy());
    // Delete Spend inline on the custom view's Cost & usage section, then Save inline edit.
    const spendDelete = document.getElementById('acc-g2-spend--ops--sec-cost-delete-card')!;
    expect(spendDelete).toBeTruthy();
    fireEvent.click(spendDelete);
    fireEvent.click(document.getElementById('sec-cost-save')!);
    await waitFor(() => expect(window.localStorage.getItem('acc.managerHome.g2--ops--sec-cost')).toBeTruthy());
    expect(JSON.parse(window.localStorage.getItem('acc.managerHome.g2--ops--sec-cost')!)).not.toContain('spend');
    // Manager's own Cost & usage and the view's second one keep their defaults.
    expect(window.localStorage.getItem('acc.managerHome.g2')).toBeNull();
    expect(window.localStorage.getItem('acc.managerHome.g2--ops--sec-cost-2')).toBeNull();
    // Two sections of one type in one view: no DOM id twice.
    const ids = [...document.querySelectorAll('[id]')].map((el) => el.id);
    expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([]);
    expect(document.getElementById('acc-manager-home-cost--ops--sec-cost-2-edit')).toBeTruthy();
    expect(document.getElementById('acc-manager-home-cost-edit')).toBeNull();

    // Deleting the view forgets its sections' picks and its layout.
    window.localStorage.setItem('acc.views.layout.ops.folded', JSON.stringify(['sec-cost-2']));
    window.localStorage.setItem('acc.views.layout.ops-2.folded', JSON.stringify(['x']));
    cleanup();
    deleteCustomView('ops');
    expect(window.localStorage.getItem('acc.managerHome.g2--ops--sec-cost')).toBeNull();
    expect(window.localStorage.getItem('acc.views.layout.ops.folded')).toBeNull();
    // Another view's keys stay.
    expect(window.localStorage.getItem('acc.views.layout.ops-2.folded')).toBe('["x"]');
    window.localStorage.removeItem('acc.views.layout.ops-2.folded');
  });
});

describe('every section that holds data folds to one line (UI review 3, K3)', () => {
  const foldedLine = (id: string) => document.getElementById(`acc-home-group-${id}-summary`)?.textContent ?? '';

  it('Builder’s Key metrics folds to its picked values when added to a view, as Manager’s does', async () => {
    addViewSection('agents', { id: 'kpis', type: 'key_metrics', flavor: 'builder' });
    window.localStorage.setItem('acc.views.layout.agents.folded', JSON.stringify(['kpis']));
    resetViewLayoutStoresForTests();
    renderCanvas(builtin('agents'));
    await waitFor(() => expect(document.getElementById('acc-home-group-kpis')?.hasAttribute('data-home-group-folded')).toBe(true), {
      timeout: 15_000,
    });
    // The default picks (Active deployments, Requests, ...) read as phrases: "N deployed, N requests".
    await waitFor(() => expect(foldedLine('kpis')).toMatch(/, /), { timeout: 15_000 });
    expect(foldedLine('kpis')).toMatch(/deployed|requests|errors|p95/);
  });
});

describe('title-line actions keep one order in every state (UI review 5)', () => {
  const actionsOf = (sectionId: string) =>
    [...document.querySelectorAll(`#acc-home-group-${sectionId} [data-home-group-controls] button`)].map((b) => b.id);

  it('keeps Builder Key metrics’ Data sources before its Edit after a fold and an unfold', async () => {
    addViewSection('agents', { id: 'kpis', type: 'key_metrics', flavor: 'builder' });
    renderCanvas(builtin('agents'));
    await waitFor(() => expect(actionsOf('kpis')).toContain('acc-home-kpis--agents--kpis-edit'), { timeout: 15_000 });
    const before = actionsOf('kpis');
    const toggle = document.querySelector<HTMLElement>('#acc-home-group-kpis [data-home-group-toggle]')!;
    fireEvent.click(toggle);
    await waitFor(() => expect(actionsOf('kpis')).toEqual([]));
    fireEvent.click(document.querySelector<HTMLElement>('#acc-home-group-kpis [data-home-group-toggle]')!);
    await waitFor(() => expect(actionsOf('kpis')).toContain('acc-home-kpis--agents--kpis-edit'), { timeout: 15_000 });
    await waitFor(() => expect(actionsOf('kpis')).toEqual(before));
    // Edit closes the run (Data sources sits before Edit).
    expect(actionsOf('kpis').at(-1)).toBe('acc-home-kpis--agents--kpis-edit');
  });

  it('keeps Data sources before Edit when the sources read lands after the cards (mount order never decides)', async () => {
    addViewSection('agents', { id: 'kpis', type: 'key_metrics', flavor: 'builder' });
    const client = createFakeFleetHubClient({ scenario: 'small', now: Date.UTC(2026, 10, 8) });
    const listSources = client.listSources.bind(client);
    client.listSources = async (...args: Parameters<typeof listSources>) => {
      await new Promise((resolve) => setTimeout(resolve, 400));
      const doc = await listSources(...args);
      // The fake fleet reports every source ready: one that needs setup is what draws Data sources.
      return {
        ...doc,
        sources: [
          ...doc.sources,
          { id: 'cloud_trace', label: 'Cloud Trace', category: 'reliability', status: 'needs_setup', feeds: ['latency_p95'], requirements: [] },
        ],
      };
    };
    render(
      <ThemeProvider>
        <PlatformQueryProvider client={client} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <MemoryRouter initialEntries={['/']}>
            <ViewCanvas view={builtin('agents')} />
          </MemoryRouter>
        </PlatformQueryProvider>
      </ThemeProvider>,
    );
    await waitFor(
      () =>
        expect(actionsOf('kpis')).toEqual([
          'acc-home-kpis--agents--kpis-sources',
          'acc-home-kpis--agents--kpis-edit',
        ]),
      { timeout: 15_000 },
    );
  });

  // ── Every view's sections sit in the one stack (Home wraps every view in one wave band below the tabs)

  it('draws All agents’ Agents as a uniform reorderable section of the stack with no nested wave ground', async () => {
    addViewSection('agents', { id: 'agents', type: 'agents_table' });
    renderCanvas(builtin('agents'));
    await waitFor(() => expect(stackOrder()).toEqual(['agents', 'agents-2']), { timeout: 15_000 });
    expect(document.querySelector('.acc-wave-ground')).toBeNull();
    expect(document.querySelector('.acc-wave-band')).toBeNull();
    expect(document.querySelector('#acc-home-group-agents [data-home-group-grip]')).toBeTruthy();
    expect(document.querySelector('#acc-home-group-agents-2 [data-home-group-grip]')).toBeTruthy();
    // The add slot follows the stack in the column, the page's last element.
    const column = document.querySelector('[data-home-layout="view"]')!;
    await waitFor(() => expect(column.contains(document.querySelector('[data-view-add-section]'))).toBe(true));
    expect(document.getElementById('acc-home-group-agents')!.contains(document.querySelector('[data-view-add-section]'))).toBe(false);
  });

  it('draws no nested band on Manager or in a custom view with an Agents section (B6)', async () => {
    const ops = saveCustomView({
      id: 'ops',
      name: 'Ops',
      description: '',
      category: 'custom',
      scope: { agents: [], env: 'all', range: '7d' },
      sections: [
        { id: 'agents', type: 'agents_table' },
        { id: 'sec-cost', type: 'cost' },
      ],
    });
    renderCanvas(ops);
    await waitFor(() => expect(stackOrder()).toEqual(['agents', 'sec-cost']), { timeout: 15_000 });
    expect(document.getElementById('acc-home-agents-band')).toBeNull();
    expect(document.querySelector('[data-acc-wave-ground], [data-view-band-host]')).toBeNull();
    cleanup();
    renderCanvas(builtin('fleet'));
    await waitFor(() => expect(stackOrder()).toHaveLength(5), { timeout: 15_000 });
    expect(document.getElementById('acc-home-agents-band')).toBeNull();
  });

  it('keeps Agents as the stack’s one section when every other added section is hidden', async () => {
    addViewSection('agents', { id: 'cost', type: 'cost' });
    window.localStorage.setItem('acc.views.layout.agents.hidden', JSON.stringify(['cost']));
    resetViewLayoutStoresForTests();
    renderCanvas(builtin('agents'));
    await waitFor(() => expect(stackOrder()).toEqual(['agents']), { timeout: 15_000 });
    expect(document.querySelector('[data-home-group-stack]')?.className).not.toContain('hidden');
  });

  it('honors ?focus=agents: unfolds the section, focuses its title and drops the parameter (B6)', async () => {
    window.localStorage.setItem('acc.views.layout.agents.folded', JSON.stringify(['agents']));
    resetViewLayoutStoresForTests();
    renderCanvas(builtin('agents'), '/?focus=agents');
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/'), { timeout: 15_000 });
    expect(document.getElementById('acc-home-group-agents')?.hasAttribute('data-home-group-folded')).toBe(false);
    expect(document.activeElement?.id).toBe('acc-home-group-agents-title');
  });

  it('lists Edit All agents’ rows in the page’s order with Agents unlocked and reorderable (R3.2e)', () => {
    addViewSection('agents', { id: 'kpis', type: 'key_metrics', flavor: 'builder' });
    addViewSection('agents', { id: 'issues', type: 'issues' });
    window.localStorage.setItem('acc.views.layout.agents.order', JSON.stringify(['agents', 'kpis', 'issues']));
    resetViewLayoutStoresForTests();
    const builder = builtin('agents');
    render(
      <ThemeProvider>
        <MemoryRouter>
          <ViewSectionsDialog view={builder} open onClose={() => {}} />
        </MemoryRouter>
      </ThemeProvider>,
    );
    const id = 'acc-view-agents-sections';
    const rows = () => [...document.querySelectorAll(`#${id} [data-pick-option]`)].map((li) => li.getAttribute('data-pick-option'));
    expect(rows()).toEqual(['agents', 'kpis', 'issues']);
    const agentsGrip = document.getElementById(`${id}-move-agents`);
    expect(agentsGrip).toBeTruthy();
    expect(document.querySelector(`#${id} [data-pick-option="agents"] [data-pick-row]`)?.hasAttribute('data-pick-locked')).toBe(false);
    expect(document.querySelector(`#${id} [data-pick-option="agents"] input[type="checkbox"]`)).toBeTruthy();
    expect((screen.getByRole('button', { name: BUTTON_SAVE }) as HTMLButtonElement).disabled).toBe(true);
    // Agents itself reorders directly with ArrowDown, and unchecking Key metrics persists the non-default order and hide.
    act(() => agentsGrip!.focus());
    fireEvent.keyDown(agentsGrip!, { key: 'ArrowDown' });
    expect(rows()).toEqual(['kpis', 'agents', 'issues']);
    fireEvent.click(document.querySelector(`#${id} [data-pick-option="kpis"] input`)!);
    fireEvent.click(screen.getByRole('button', { name: BUTTON_SAVE }));
    expect([...getViewHidden('agents')]).toEqual(['kpis']);
    expect(JSON.parse(window.localStorage.getItem('acc.views.layout.agents.order') ?? '[]')).toEqual(['agents', 'issues', 'kpis']);
  });
});

// Focus after a section removal: pointer deletes
// reset focus cleanly to `document.body` (never placing a text caret in the add slot or pinning focus on a sibling
// section); keyboard deletes move focus through `focusAfterRemoval` to the neighboring section's title (`nextId ??
// prevId`), never to the add slot's input; Undo of a delete focuses the restored section's title.
describe('focus after a removal (the removal owner)', () => {
  const slotInput = (viewId: string) => document.getElementById(`acc-view-${viewId}-add-section-input`) as HTMLInputElement | null;
  const slot = (viewId: string) => document.getElementById(`acc-view-${viewId}-add-section`)!;
  const deleteOf = (id: string) => document.querySelector<HTMLButtonElement>(`#acc-home-group-${id} [data-home-group-delete]`)!;
  // A section's Delete is the inline delete confirmation: a press arms it, Confirm deletes.
  const confirmOf = (id: string) =>
    waitFor(() => {
      const el = document.querySelector<HTMLButtonElement>(`#acc-home-group-${id} [data-inline-delete-confirm]`);
      if (!el) throw new Error(`#acc-home-group-${id} has no Confirm yet`);
      return el;
    });

  beforeEach(() => {
    resetInputTracking();
    toast.dismiss();
  });
  afterEach(() => {
    resetInputTracking();
    toast.dismiss();
  });

  it('a pointer delete of the stack’s last section resets focus to document.body (never focuses the add slot); Undo focuses the restored title', async () => {
    addViewSection('fleet', { id: 'cost-2', type: 'cost' });
    renderCanvas(builtin('fleet'));
    await waitFor(() => expect(stackOrder()).toContain('cost-2'), { timeout: 15_000 });
    fireEvent.pointerDown(deleteOf('cost-2'));
    fireEvent.click(deleteOf('cost-2'));
    const confirm = await confirmOf('cost-2');
    fireEvent.pointerDown(confirm);
    fireEvent.click(confirm);
    await waitFor(() => expect(stackOrder()).not.toContain('cost-2'));
    await new Promise((r) => setTimeout(r, 20));
    expect(document.activeElement).toBe(document.body);
    expect(document.activeElement).not.toBe(slotInput('fleet'));
    expect(slot('fleet').hasAttribute('data-keyboard-focus')).toBe(false);
    act(() => toast.act(toast.current()!.key));
    await waitFor(() => expect(stackOrder()).toContain('cost-2'));
    await waitFor(() => expect(document.activeElement?.id).toBe('acc-home-group-cost-2-title'));
  });

  it('a pointer delete of a middle section also resets focus to document.body', async () => {
    addViewSection('fleet', { id: 'cost-2', type: 'cost' });
    renderCanvas(builtin('fleet'));
    await waitFor(() => expect(stackOrder()).toContain('cost-2'), { timeout: 15_000 });
    fireEvent.pointerDown(deleteOf('governance'));
    fireEvent.click(deleteOf('governance'));
    const confirm = await confirmOf('governance');
    fireEvent.pointerDown(confirm);
    fireEvent.click(confirm);
    await waitFor(() => expect(stackOrder()).not.toContain('governance'));
    await new Promise((r) => setTimeout(r, 20));
    expect(document.activeElement).toBe(document.body);
  });

  it('a keyboard delete focuses the next section’s title, or the previous section’s title when deleting the last section (never the add slot)', async () => {
    addViewSection('fleet', { id: 'cost-2', type: 'cost' });
    renderCanvas(builtin('fleet'));
    await waitFor(() => expect(stackOrder()).toContain('cost-2'), { timeout: 15_000 });
    fireEvent.keyDown(deleteOf('governance'), { key: 'Enter' });
    fireEvent.click(deleteOf('governance'));
    let confirm = await confirmOf('governance');
    fireEvent.keyDown(confirm, { key: 'Enter' });
    fireEvent.click(confirm);
    await waitFor(() => expect(document.activeElement?.id).toBe('acc-home-group-cost-2-title'));
    toast.dismiss();
    fireEvent.keyDown(deleteOf('cost-2'), { key: 'Enter' });
    fireEvent.click(deleteOf('cost-2'));
    confirm = await confirmOf('cost-2');
    fireEvent.keyDown(confirm, { key: 'Enter' });
    fireEvent.click(confirm);
    await waitFor(() => expect(document.activeElement?.id).toBe('acc-home-group-issues-title'));
    expect(document.activeElement).not.toBe(slotInput('fleet'));
  });

  it('the add’s Undo resets focus on pointer (never focuses the add slot)', async () => {
    renderCanvas(builtin('fleet'));
    await waitFor(() => expect(slotInput('fleet')).toBeTruthy(), { timeout: 15_000 });
    fireEvent.mouseDown(slot('fleet'));
    fireEvent.change(slotInput('fleet')!, { target: { value: 'cost' } });
    fireEvent.keyDown(slotInput('fleet')!, { key: 'Enter' });
    // Stage-and-confirm add flow: arm and accept the staged section.
    const stagedTrigger = await waitFor(
      () => {
        const el = document.querySelector<HTMLButtonElement>('[data-staged-section] [data-inline-add-trigger]');
        if (!el) throw new Error('no staged confirm trigger yet');
        return el;
      },
      { timeout: 15_000 },
    );
    fireEvent.pointerDown(stagedTrigger);
    fireEvent.click(stagedTrigger);
    const stagedAccept = await waitFor(() => {
      const el = document.querySelector<HTMLButtonElement>('[data-staged-section] [data-inline-add-accept]');
      if (!el) throw new Error('no staged accept button yet');
      return el;
    });
    fireEvent.pointerDown(stagedAccept);
    fireEvent.click(stagedAccept);
    await waitFor(() => expect(stackOrder()).toContain('cost-2'), { timeout: 15_000 });
    fireEvent.pointerDown(document.body);
    act(() => toast.act(toast.current()!.key));
    await waitFor(() => expect(stackOrder()).not.toContain('cost-2'));
    await new Promise((r) => setTimeout(r, 20));
    expect(document.activeElement).toBe(document.body);
    expect(document.activeElement).not.toBe(slotInput('fleet'));
  });

  // A view takes Manager Home's states while it shows a Manager section, and its own again
  // after the Undo of that section, in the same mounted canvas (one tree, so the add and the Undo mount nothing anew).
  it('after the Undo of Builder’s first Manager section, Builder shows its own sections again, not Connect cloud', async () => {
    const local = createFakeHubClient({
      transport: 'http',
      listAgents: async () => ({
        schema: 'agents-list/v1',
        rows: [{ agent: 'local_agent', env: 'dev', target: 'local', where: 'local', state: 'serving', you_can: ['view', 'chat'], stage: 'Dev' }],
        notes: [],
      }),
    });
    const client = createFakeHubClient({
      transport: 'http',
      listAgents: local.listAgents,
      getSession: async (signal, options) => ({
        ...(await local.getSession(signal, options)),
        signed_in: false,
        catalog_projects: [],
        credential_source: 'adc_missing',
      }),
    });
    render(
      <ThemeProvider>
        <PlatformQueryProvider client={client} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <MemoryRouter initialEntries={['/']}>
            <ViewCanvas view={builtin('agents')} />
          </MemoryRouter>
        </PlatformQueryProvider>
      </ThemeProvider>,
    );
    await waitFor(() => expect(stackOrder()).toContain('agents'), { timeout: 15_000 });
    expect(document.getElementById('acc-fleet-connect-cloud')).toBeNull();
    let added: { id: string } | null = null;
    act(() => {
      added = addViewSection('agents', { id: 'cost', type: 'cost' });
    });
    // Manager's states while the view shows a Manager section: no cloud rows, no cloud connection.
    await waitFor(() => expect(document.getElementById('acc-fleet-connect-cloud')).toBeTruthy(), { timeout: 15_000 });
    act(() => {
      deleteViewSection('agents', added!.id);
    });
    await waitFor(() => expect(document.getElementById('acc-fleet-connect-cloud')).toBeNull());
    await waitFor(() => expect(stackOrder()).toContain('agents'));
    expect(document.getElementById('adk-home-sections')).toBeTruthy();
  });

  it('adding a Manager section to All agents keeps every mounted section mounted (no second tree)', async () => {
    renderCanvas(builtin('agents'));
    await waitFor(() => expect(stackOrder()).toEqual(['agents']), { timeout: 15_000 });
    const before = [...document.querySelectorAll('[data-home-group-stack] > section[data-home-group]')];
    let added: { id: string } | null = null;
    act(() => {
      added = addViewSection('agents', { id: 'cost', type: 'cost' });
    });
    await waitFor(() => expect(stackOrder()).toContain(added!.id), { timeout: 15_000 });
    // The same elements: nothing above the new section mounted again.
    for (const el of before) expect(el.isConnected, el.id).toBe(true);
    act(() => {
      deleteViewSection('agents', added!.id);
    });
    await waitFor(() => expect(stackOrder()).not.toContain(added!.id));
    for (const el of before) expect(el.isConnected, el.id).toBe(true);
  });
});

describe('a view’s environment narrows every section (Phil, 2026-12-05, word 2; `[view tabs underline]` rule 5)', () => {
  const agentsCount = async () => {
    const count = await waitFor(
      () => {
        const el = document.querySelector('#acc-home-group-agents [data-section-count]');
        if (!el?.textContent) throw new Error('no count yet');
        return el;
      },
      { timeout: 15_000 },
    );
    return Number(count.textContent!.replace(/\D/g, ''));
  };

  it('counts and lists only the environment’s agents on Builder, and the Env picker is gone from Manager', async () => {
    renderCanvas(builtin('agents'));
    const all = await agentsCount();
    cleanup();
    setViewEnv(builtin('agents'), 'staging');
    renderCanvas(builtin('agents'), '/?env=staging');
    await waitFor(async () => expect(await agentsCount()).toBeLessThan(all), { timeout: 15_000 });
    expect(await agentsCount()).toBeGreaterThan(0);
    cleanup();
    renderCanvas(builtin('fleet'), '/?view=fleet');
    await waitFor(() => expect(stackOrder().length).toBeGreaterThan(0), { timeout: 15_000 });
    expect(document.getElementById('acc-fleet-env')).toBeNull();
  });
});
