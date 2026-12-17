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

// The fleet group page's Spend tile (`FleetMatrix`), on demo totals: the rest line keeps the token count, and "Sample
// data" sits in the hover card on the figure. The enterprise
// sample does not reach this page, so this test is its cover.
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import type { AgentRow } from '../../../hub/index.ts';
import { createFakeHubClient } from '../../../hub/testing/index.ts';
import { buildFleet } from '../../../platform/fleet/fleetModel.ts';
import { resetHoverForTests } from '../../../sdk/core/popups/hover.ts';
import { hover, leave } from '../../../sdk/testing/input.ts';
import { FleetMatrix } from '../FleetMatrix.tsx';

import { PlatformQueryProvider, type HubClient } from '../../../platform/query/index.ts';

let testHubClient: HubClient | undefined;
const ROW: AgentRow = {
  agent: 'adk-sonar',
  env: 'prod',
  target: 'cloud_run',
  where: 'projects/acme/locations/us-central1/services/adk-sonar',
  state: 'deployed',
  you_can: ['view', 'chat'],
  stage: 'Prod',
};

afterEach(() => {
  cleanup();
  testHubClient = undefined;
  resetHoverForTests();
});

describe('the fleet Spend tile keeps its count at rest and says "Sample data" on hover', () => {
  it('rest line "{tokens} tokens", hover card "Sample data" on the figure', async () => {
    const client = createFakeHubClient({ listAgents: async () => ({ schema: 'agents-list/v1', rows: [ROW], notes: [] }) });
    testHubClient = client;
    const agents = buildFleet([], [], {}, { samples: false, rows: [ROW] }).map((a) => ({
      ...a,
      production: { ...a.production, measured: true, cost7d: 22.28, tokens7d: 628_000_000 },
    }));
    render(
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter>
          <FleetMatrix agents={agents} evals={{}} onNavigateTarget={() => {}} />
        </MemoryRouter>
      </PlatformQueryProvider>,
    );
    const rest = await waitFor(() => {
      const el = document.getElementById('adk-fleet-matrix-card-spend-tokens');
      expect(el).toBeTruthy();
      return el!;
    });
    expect(rest.textContent).toBe('628M tokens');
    const tile = document.getElementById('adk-fleet-matrix-card-spend')!;
    expect(tile.textContent).not.toMatch(/sample data/i);
    expect(document.getElementById('adk-fleet-matrix-card-requests')?.textContent).toContain('Requests, 7 days');
    const figure = document.getElementById('adk-fleet-matrix-card-spend-figure')!;
    const run = (step: () => Promise<void>) => act(step);
    await hover(figure, {}, run);
    const card = document.querySelector<HTMLElement>('[data-acc-fleet-spend-hovercard]');
    expect(card?.textContent).toContain('Sample data');
    expect(card?.classList.contains('pointer-events-none')).toBe(true);
    await leave(figure, {}, run);
  });
});
