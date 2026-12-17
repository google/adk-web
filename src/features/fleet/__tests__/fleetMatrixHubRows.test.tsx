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

// The Fleet matrix over the hub's own rows, with no sample seeds (the hub build and the team instance): what the
// agent and production cells say about a deployed agent the hub lists.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import type { AgentRow, HubClient } from '../../../hub/index.ts';
import { createFakeHubClient } from '../../../hub/testing/index.ts';
import type { Deployment } from '../../../platform/core/adkTypes.ts';
import { FleetMatrix } from '../FleetMatrix.tsx';
import { buildFleet } from '../../../platform/fleet/fleetModel.ts';
import { ADK_DATA_UNMEASURED, ADK_FLEET_ENV_NOT_DEPLOYED } from '../../../copy.ts';

import { PlatformQueryProvider } from '../../../platform/query/index.ts';

let testHubClient: HubClient | undefined;
const ROW: AgentRow = {
  agent: 'adk-sonar',
  env: 'dev',
  target: 'cloud_run',
  where: 'projects/acme/locations/us-central1/services/adk-sonar',
  state: 'deployed',
  you_can: ['view', 'chat'],
  stage: 'Dev',
};

const DEPLOYMENT: Deployment = {
  id: 'adk-sonar-dev',
  target: 'cloud_run',
  region: 'us-central1',
  project: 'acme',
  resourceName: ROW.where,
  state: 'ready',
  labels: { env: 'dev' },
  matchesApp: true,
  agent: 'adk-sonar',
};

function renderMatrix(over: Partial<HubClient> = {}) {
  const client = createFakeHubClient({ transport: 'http', listAgents: async () => ({ schema: 'agents-list/v1', rows: [ROW], notes: [] }), ...over });
  testHubClient = client;
  // `drafts` runs only in the local adk web, so it has no deployment.
  const agents = buildFleet(['drafts'], [DEPLOYMENT], {}, { samples: false, rows: [ROW] });
  render(
    <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <FleetMatrix agents={agents} evals={{}} onNavigateTarget={() => {}} />
      </MemoryRouter>
    </PlatformQueryProvider>,
  );
}

const cells = async (agent: string) => {
  const row = await waitFor(() => {
    const el = document.getElementById(`adk-fleet-matrix-row-${agent}`);
    expect(el).toBeTruthy();
    return el!;
  });
  return [...row.querySelectorAll('td')].map((td) => td.textContent);
};

describe('Fleet matrix over hub rows', () => {
  afterEach(() => {
    cleanup();
    testHubClient = undefined;
  });

  it("reads a row's Overview ahead once the pointer rests on it", async () => {
    const listEvalRuns = vi.fn(async (agent: string) => ({ schema: 'eval-runs-list/v1' as const, agent, runs: [], notes: [] }));
    renderMatrix({ listEvalRuns });
    await cells('adk-sonar');
    fireEvent.pointerEnter(document.getElementById('adk-fleet-matrix-row-adk-sonar')!);
    await waitFor(() => expect(listEvalRuns).toHaveBeenCalledWith('adk-sonar', undefined, expect.anything()));
  });

  it('names the agent with no team badge when the hub gives no team', async () => {
    renderMatrix();
    expect((await cells('adk-sonar'))[0]).toBe('adk-sonar');
  });

  it('names a row by its stage when the hub reports one, and leaves an unknown stage out, with no dash', async () => {
    renderMatrix();
    await waitFor(() => expect(document.getElementById('adk-fleet-matrix-row-adk-sonar')?.getAttribute('aria-label')).toMatch(/^adk-sonar, stage Dev, next step: /));
    // `drafts` has no hub row, so no stage.
    expect(document.getElementById('adk-fleet-matrix-row-drafts')?.getAttribute('aria-label')).toMatch(/^drafts, next step: [^\u2013]+$/);
  });

  it('says production is unmeasured, not undeployed, for a deployed agent with no metrics', async () => {
    renderMatrix();
    expect((await cells('adk-sonar'))[3]).toBe(ADK_DATA_UNMEASURED);
    expect((await cells('drafts'))[3]).toBe(ADK_FLEET_ENV_NOT_DEPLOYED);
  });

  it('shows unmeasured spend (not $0 or seeded tokens) when a live agent has measured requests but no token or cost metrics', async () => {
    const client = createFakeHubClient({ transport: 'http', listAgents: async () => ({ schema: 'agents-list/v1', rows: [ROW], notes: [] }) });
    testHubClient = client;
    const liveMetrics = {
      'adk-sonar': {
        deploymentId: DEPLOYMENT.id,
        day: {
          start: '2026-10-01T00:00:00Z',
          end: '2026-10-02T00:00:00Z',
          bucketSeconds: 3600,
          summaries: [
            { id: 'requests', label: 'Requests', value: 500, unit: 'requests' },
            { id: 'errors', label: 'Server errors', value: 5, unit: 'requests', rate: 0.01 },
            { id: 'latency', label: 'p95 latency', value: 800, unit: 'ms' },
          ],
          charts: [],
        },
        week: {
          start: '2026-09-25T00:00:00Z',
          end: '2026-10-02T00:00:00Z',
          bucketSeconds: 86400,
          summaries: [{ id: 'requests', label: 'Requests', value: 3_500, unit: 'requests' }],
          charts: [],
        },
      },
    };
    const agents = buildFleet([], [DEPLOYMENT], liveMetrics, { samples: false, rows: [ROW] });
    render(
      <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter>
          <FleetMatrix agents={agents} evals={{}} onNavigateTarget={() => {}} />
        </MemoryRouter>
      </PlatformQueryProvider>,
    );
    await waitFor(async () => expect((await cells('adk-sonar'))[4]).toBe(ADK_DATA_UNMEASURED));
    expect(document.getElementById('adk-fleet-matrix-card-spend')?.textContent).toContain(ADK_DATA_UNMEASURED);
    expect(document.getElementById('adk-fleet-matrix-card-spend-tokens')).toBeNull();
  });
});
