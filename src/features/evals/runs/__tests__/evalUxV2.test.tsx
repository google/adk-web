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

// Eval runs and Datasets surfaces over the hub:
// - KeyMetricsSection on `pageKeyMetricsStore('eval-runs')` with skip-not-drop
// - the 180px progress chart and the AccSectionCard frames on the list
// - Streamlined `AdkEmptyState` with single CLI command pill
import React from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, render, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { createFakeHubClient, HAS_OPTIONAL_MODULES } from '../../../../hub/testing/index.ts';
import { resetAccModeForTests } from '../../../../platform/shared/mode.ts';
import { CLIMB_HEIGHT } from '../../experiments/ExperimentClimb.tsx';
import { ExperimentsListBody, filtersFromParams } from '../../experiments/ExperimentsList.tsx';
import { buildModel } from '../../../../platform/evals/experimentStats.ts';
import { useEvalSelection } from '../../../../platform/evals/EvalBits.tsx';
import { EvalRunsView } from '../EvalRunsView.tsx';
import { resetPageKeyMetrics } from '../../../../platform/shared/keyMetricsStore.ts';
import { evalRunsKeyMetricsStore } from '../runsView.ts';
import { agentUrl } from '../../../../platform/core/__tests__/agentUrl.ts';

import { PlatformQueryProvider, type HubClient } from '../../../../platform/query/index.ts';

let testHubClient: HubClient | undefined;
const byId = (id: string) => document.getElementById(id);

function renderPage(search: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <PlatformQueryProvider client={testHubClient} queryClient={qc}>
      <MemoryRouter initialEntries={[agentUrl('/eval-runs', search)]}>
        <EvalRunsView />
      </MemoryRouter>
    </PlatformQueryProvider>,
  );
}

beforeEach(() => {
  resetAccModeForTests();
  window.localStorage.clear();
  resetPageKeyMetrics();
  testHubClient = createFakeHubClient();
});

afterEach(() => {
  cleanup();
  testHubClient = undefined;
  resetAccModeForTests();
  resetPageKeyMetrics();
  window.localStorage.clear();
});

describe.skipIf(!HAS_OPTIONAL_MODULES)('KeyMetricsSection, the 180px chart card and the list frame (E12 to E14)', () => {
  it('mounts KeyMetricsSection on pageKeyMetricsStore("eval-runs", app) and skips, never drops, a stored key the list does not know', async () => {
    expect(CLIMB_HEIGHT).toBe(180);
    evalRunsKeyMetricsStore('reference_harness').set(['pass-rate', 'metric.reward']);

    renderPage('app=reference_harness&experiment=terminal-bench-fast60');
    await waitFor(() => expect(byId('adk-eval-exp-kpis')).toBeTruthy());
    expect(byId('adk-eval-exp-kpis')).toBeTruthy();
    expect(byId('adk-eval-exp-kpi-metric.reward')).toBeTruthy();
    expect(byId('adk-eval-exp-kpi-cost')).toBeNull();
    expect(byId('adk-eval-exp-climb-card')?.className).toContain('bg-ui-surface-bright');
    expect(byId('adk-eval-exp-card-terminal-bench-fast60')?.className).toContain('bg-ui-surface-bright');

    // Stored list still holds both keys (skip, never drop) and leaves other agents isolated.
    expect(evalRunsKeyMetricsStore('reference_harness').get()).toEqual(['pass-rate', 'metric.reward']);
    expect(evalRunsKeyMetricsStore('other_agent').get()).toBeNull();
  });
});

describe('Streamlined empty state with single CLI command pill (`[empty states]`, E11, E28, E29, E30)', () => {
  it('renders one AdkEmptyState with header, body, and single agents-cli eval run command on an empty list', () => {
    const EmptyExpHarness: React.FC = () => {
      const selection = useEvalSelection();
      const emptyModel = buildModel([]);
      return (
        <ExperimentsListBody
          app="coder_agent"
          evals={{ schema: 'agent-evals/draft', agent: 'coder_agent', env: null, runs: [], notes: [] }}
          model={emptyModel}
          headlineParam={null}
          selection={selection}
          filters={filtersFromParams(new URLSearchParams())}
          climbCandidate={null}
          onFilters={() => undefined}
          onOpen={() => undefined}
          onCompare={() => undefined}
        />
      );
    };
    render(
      <MemoryRouter>
        <EmptyExpHarness />
      </MemoryRouter>,
    );
    const empty = byId('adk-eval-exp-empty')!;
    expect(empty.getAttribute('data-acc-empty')).toBe('page');
    expect(empty.textContent).toContain('agents-cli eval run');
    expect(empty.querySelector('ol')).toBeNull();
  });
});

