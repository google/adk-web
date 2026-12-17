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

// The fleet overview with extension rows, rendered: a Substrate-style fleet row with its actors and the
// extension's attention (#4, #5), the fleet row opening the Fleet page filtered to its fleet, unlisted rows with a
// `hub add` hint that never count toward attention, and the native Stage column.
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { createFixtureHubClient, type AgentRow, type HubClient, type ListAgentsOptions } from '../../../hub/index.ts';
import { createFakeHubClient } from '../../../hub/testing/index.ts';
import { ADK_FLEET_ENV_NOT_DEPLOYED } from '../../../copy.ts';
import { FleetMatrix, FleetMatrixFilterControls, useFleetMatrixFilters } from '../FleetMatrix.tsx';
import { PlatformQueryProvider } from '../../../platform/query/index.ts';
import { FLEET_CLOUD_ONLY, buildFleet } from '../../../platform/fleet/fleetModel.ts';
import { LOCAL_APPS, family, fleetMetrics } from './fleetFixture.tsx';
import { FAKE_FLEET, FLEET_WHERE, SUBSTRATE_AS_SERVED, servedRows } from '../../../platform/core/__tests__/fixtures/fakeFleetExtension.ts';
import { FleetExtensionRows } from '../extensionRows/FleetExtensionRows.tsx';
import { fleetGroupPath } from '../../../platform/fleet/fleetGroupModel.ts';

const HOME = '/';

const Where: React.FC = () => {
  const loc = useLocation();
  return <p id="navigated">{`${loc.pathname}${loc.search}`}</p>;
};

const renderMatrix = (hub: HubClient = createFixtureHubClient()) =>
  render(
    <PlatformQueryProvider client={hub} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[HOME]}>
        <Routes>
          <Route
            path={HOME}
            element={
              <>
                <FleetMatrix agents={buildFleet(LOCAL_APPS, [...LOCAL_APPS, ...FLEET_CLOUD_ONLY].flatMap(family), fleetMetrics())} evals={{}} onNavigateTarget={() => {}} />
                <Where />
              </>
            }
          />
          <Route path="*" element={<Where />} />
        </Routes>
      </MemoryRouter>
    </PlatformQueryProvider>,
  );

const FLEET = 'adk-fleet-ext-fleet-platform-fleet';

describe('fleet overview: extension rows', () => {
  afterEach(() => {
    cleanup();
  });

  it('shows the fleet row, its actors and the attention the extension reported', async () => {
    renderMatrix();
    const fleetRow = await waitFor(() => {
      const el = document.getElementById(FLEET);
      expect(el).toBeTruthy();
      return el!;
    });
    // Named by the extension's label on its rows, not by core.
    expect(fleetRow.textContent).toContain('Substrate fleet');
    expect(fleetRow.textContent).toContain('3 agents (1 awake)');
    expect(document.getElementById(`${FLEET}-attention`)?.textContent).toBe('2 agents with issues');
    // Actors needing attention first.
    const actorIds = [...document.querySelectorAll(`[id^="${FLEET}-actor-"]`)].filter((e) => e.tagName === 'TR').map((e) => e.id.replace(`${FLEET}-actor-`, ''));
    expect(actorIds).toEqual(['dep-bumper', 'pr-triage', 'release-notes']);
    expect(document.getElementById(`${FLEET}-actor-pr-triage-attention`)?.textContent).toBe('Waiting for approval: push to main');
    expect(document.getElementById(`${FLEET}-actor-dep-bumper-attention`)?.textContent).toBe('Warning');
    expect(document.getElementById(`${FLEET}-actor-dep-bumper`)?.textContent).toContain('Ask for roles/example.operator');
    expect(document.getElementById(`${FLEET}-actor-release-notes-attention`)).toBeNull();
  });

  // A fleet's row counts its agents with issues in the UI's words, never the
  // hub's own fleet phrase, so "needs attention" never shows.
  // Both tables sit under a table header in a section card, with no weight above Body M and no code face in a cell,
  // and an environment is one-line Label pill.
  it('draws the Fleet matrix and Extension rows in the Home agents table treatment, attention as "with issues"', async () => {
    const fixture = createFixtureHubClient();
    // The hub's own fleet phrase on the fleet row (the extension words it so today).
    const listAgents: HubClient['listAgents'] = async (opts?: ListAgentsOptions) => {
      const listed = await fixture.listAgents(opts);
      return { ...listed, rows: listed.rows.map((r) => (r.kind === 'group' ? { ...r, attention: '2 agents need attention' } : r)) };
    };
    renderMatrix(createFakeHubClient({ listAgents }));
    await waitFor(() => expect(document.getElementById(FLEET)).toBeTruthy());
    expect(document.getElementById(`${FLEET}-attention`)?.textContent).toBe('2 agents with issues');
    expect(document.getElementById('adk-fleet-ext')?.textContent?.toLowerCase()).not.toContain('needs attention');
    for (const id of ['adk-fleet-matrix-table', 'adk-fleet-ext-table']) {
      const table = document.getElementById(id)!;
      expect(table.closest('[data-section-card]'), `${id} sits in a section card`).toBeTruthy();
      expect(table.closest('[data-table-section]')?.querySelector('h2, h3')?.textContent, `${id} has a table header`).toBeTruthy();
      expect(table.querySelectorAll('[role="separator"]'), `${id} adds no resize edge`).toHaveLength(0);
      expect(table.querySelectorAll('thead button[id*="-sort-"]'), `${id} adds no sort`).toHaveLength(0);
      for (const el of table.querySelectorAll<HTMLElement>('tbody td *')) {
        // The Label pill's `font-normal` takes back the badge's base weight.
        const weight = el.className.includes('font-normal') ? el.className.replace(/(^|\s)font-medium(?=\s|$)/, ' ') : el.className;
        expect(weight, `${id}: ${el.textContent}`).not.toMatch(/(^|\s)(font-medium|font-semibold|font-bold|text-\[1[0-4]px\])(\s|$)/);
        // No code face in a cell (an icon's symbol font is a glyph, not text).
        expect(el.style.fontFamily, `${id}: ${el.textContent}`).not.toMatch(/code|mono/i);
      }
    }
    const pills = [...document.querySelectorAll<HTMLElement>('#adk-fleet-matrix-table [data-env-pill]')];
    expect(pills.length).toBeGreaterThan(0);
    for (const pill of pills) {
      expect(pill.className).toContain('whitespace-nowrap');
      expect(pill.className).toContain('bg-ui-on-surface-low');
    }
  });

  // A filter for the whole page is a quiet menu button in the page header: a page that holds the
  // filters draws them as menu buttons in its header and the matrix draws no switch row over its table.
  it('takes its page filters from the page header, as quiet menu buttons that filter both tables', async () => {
    const Page: React.FC = () => {
      const filters = useFleetMatrixFilters();
      return (
        <>
          <header id="page-controls">
            <FleetMatrixFilterControls filters={filters} />
          </header>
          <FleetMatrix agents={buildFleet(LOCAL_APPS, [...LOCAL_APPS, ...FLEET_CLOUD_ONLY].flatMap(family), fleetMetrics())} evals={{}} onNavigateTarget={() => {}} filters={filters} />
        </>
      );
    };
    render(
      <PlatformQueryProvider client={createFixtureHubClient()} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[HOME]}>
          <Page />
        </MemoryRouter>
      </PlatformQueryProvider>,
    );
    await waitFor(() => expect(document.getElementById(`${FLEET}-actor-release-notes`)).toBeTruthy());
    expect(document.getElementById('adk-fleet-matrix-filters')).toBeNull();
    expect(document.querySelector('#adk-fleet-matrix [role="radiogroup"]')).toBeNull();
    const health = document.getElementById('adk-fleet-matrix-health-filter')!;
    expect(health.closest('#page-controls')).toBeTruthy();
    expect(health.getAttribute('aria-haspopup')).toBe('listbox');
    fireEvent.click(health);
    fireEvent.click(await waitFor(() => document.getElementById('adk-fleet-matrix-health-filter-option-attention')!));
    await waitFor(() => expect(document.getElementById(`${FLEET}-actor-release-notes`)).toBeNull());
    expect(document.getElementById(`${FLEET}-actor-pr-triage`)).toBeTruthy();
  });

  it.each([FAKE_FLEET, SUBSTRATE_AS_SERVED])("lists $label's agents in the agents table with its label as their tag", async (ext) => {
    const hub = createFakeHubClient({ transport: 'http', listAgents: async () => ({ schema: 'agents-list/v1', rows: servedRows(ext) }) });
    const agents = buildFleet([], [], {}, { samples: false, rows: servedRows(ext) });
    render(
      <PlatformQueryProvider client={hub} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[HOME]}>
          <FleetMatrix agents={agents} evals={{}} onNavigateTarget={() => {}} />
        </MemoryRouter>
      </PlatformQueryProvider>,
    );
    for (const agent of ['ivy', 'oak']) {
      const row = document.getElementById(`adk-fleet-matrix-row-${agent}`)!;
      expect(within(row).getByText(ext.label)).toBeTruthy();
      // Its Prod cell is its row's state, never Not deployed.
      expect(row.textContent).not.toContain(ADK_FLEET_ENV_NOT_DEPLOYED);
    }
    expect(within(document.getElementById('adk-fleet-matrix-row-ivy')!).getByText('awake')).toBeTruthy();
    // It sends no eval runs: a quiet dash, not ADK's "No eval".
    expect(document.getElementById('adk-fleet-matrix-row-ivy')!.textContent).not.toContain('No eval');
    expect(document.getElementById('adk-fleet-matrix-row-fleet-ns')).toBeNull();
    expect(document.body.textContent).not.toMatch(/actor/i);
    // Extension rows keep the fleet's own row and leave out the agents the table above lists already.
    await waitFor(() => expect(document.getElementById('adk-fleet-ext-fleet-fleet-ns')).toBeTruthy());
    expect(document.querySelectorAll('tr[id^="adk-fleet-ext-fleet-fleet-ns-actor-"]')).toHaveLength(0);
  });

  it("opens an extension's agent on its Overview", async () => {
    renderMatrix();
    fireEvent.click(await screen.findByRole('link', { name: 'Open release-notes' }, { timeout: 5000 }));
    expect(document.getElementById('navigated')?.textContent).toBe('/agents/release-notes');
  });

  it('opens the fleet row on the Fleet page filtered to it, by its where when it has no fleet key, and embeds no extension page', async () => {
    renderMatrix();
    fireEvent.click(await screen.findByRole('link', { name: 'Open the platform-fleet fleet' }, { timeout: 5000 }));
    expect(document.getElementById('navigated')!.textContent).toBe(fleetGroupPath({ fleet: 'trailhead-prod / us-central1-a / acli / platform-fleet', target: 'substrate' }));
    expect(document.querySelector('iframe')).toBeNull();
  });

  it('carries the fleet row\'s fleet and target in the URL, so a fleet of the same name elsewhere is not opened', async () => {
    const rows = servedRows(FAKE_FLEET);
    const hub = createFakeHubClient({ transport: 'http', listAgents: async () => ({ schema: 'agents-list/v1', rows }) });
    render(
      <PlatformQueryProvider client={hub} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[HOME]}>
          <Routes>
            <Route path={HOME} element={<FleetExtensionRows rows={rows} tier="all" health="all" />} />
          </Routes>
          <Where />
        </MemoryRouter>
      </PlatformQueryProvider>,
    );
    fireEvent.click(await screen.findByRole('link', { name: 'Open the fleet-ns fleet' }));
    expect(document.getElementById('navigated')!.textContent).toBe(fleetGroupPath({ fleet: FLEET_WHERE, target: FAKE_FLEET.target }));
  });

  it('lists unlisted rows with a hub add hint and keeps them out of attention', async () => {
    renderMatrix();
    const faq = await waitFor(() => {
      const el = document.getElementById('adk-fleet-ext-unlisted-faq-responder');
      expect(el).toBeTruthy();
      return el!;
    });
    expect(faq.textContent).toContain(
      'agents-cli hub add projects/trailhead-sandbox/locations/us-central1/services/faq-responder --agent faq-responder --environment <env> --catalog-project trailhead-sandbox',
    );
    expect(faq.textContent).not.toContain('not ready');
    fireEvent.click(screen.getByRole('radio', { name: 'With issues' }));
    expect(document.getElementById('adk-fleet-ext-unlisted-faq-responder')).toBeNull();
    expect(document.getElementById(`${FLEET}-actor-release-notes`)).toBeNull();
    expect(document.getElementById(`${FLEET}-actor-pr-triage`)).toBeTruthy();
    expect(document.getElementById(FLEET)).toBeTruthy();
  });

  it('shows the native Stage column (furthest place reached) beside the lifecycle gate', async () => {
    renderMatrix();
    await waitFor(() => expect(document.getElementById(FLEET)).toBeTruthy());
    const head = document.querySelector('#adk-fleet-matrix-table thead')?.textContent ?? '';
    expect(head).toContain('Stage');
    expect(head).toContain('Lifecycle gate');
    expect(head).toContain('Tokens & spend (7d, sample data)');
    const billing = document.getElementById('adk-fleet-matrix-row-billing_assistant')!;
    expect(billing.getAttribute('aria-label')).toMatch(/^billing_assistant, stage (Build|Dev|Staging|Prod), next step: /);
  });

  it('keeps the rows it has, with the hub error as a note, when only the full read fails', async () => {
    const unlisted: AgentRow = {
      agent: 'faq-responder',
      target: 'cloud_run',
      where: 'projects/trailhead-sandbox/locations/us-central1/services/faq-responder',
      state: 'unlisted',
      state_kind: 'unlisted',
      you_can: ['view'],
      stage: 'Dev',
    };
    const partly: HubClient = createFakeHubClient({
      transport: 'http',
      listAgents: async (options?: ListAgentsOptions | AbortSignal) => {
        if (options && !(options instanceof AbortSignal)) options.onRows?.([unlisted], { source: 'local', status: 'ok', notes: [] });
        await Promise.resolve();
        throw new Error('hook timed out');
      },
    });
    renderMatrix(partly);
    await waitFor(() => expect(document.getElementById('adk-fleet-matrix-hub-error')?.textContent).toContain('hook timed out'));
    expect(document.getElementById('adk-fleet-ext-unlisted-faq-responder')).toBeTruthy();
  });

  it('shows the hub error instead of extension rows when the hub fails', async () => {
    const failing: HubClient = createFakeHubClient({ transport: 'http', listAgents: () => Promise.reject(new Error('connection refused')) });
    renderMatrix(failing);
    await waitFor(() => expect(document.getElementById('adk-fleet-matrix-hub-error')?.textContent).toContain('connection refused'));
    expect(document.getElementById('adk-fleet-ext')).toBeNull();
  });
});
