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

import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import {
  ACC_AGENT_STAT_NONE,
  ACC_G4_APPROVED,
  ACC_G4_NOT_APPROVED,
  ACC_G4_SHADOW_SCANNER_EXPANDS,
} from '../../../../../copy.ts';
import { ACC_MM_GOV_POLICY_SETUP_CAPTION } from '../../../../../copy/managerMetrics.ts';
import { ACC_SOURCES_NOT_SET_UP } from '../../../../../copy/sources.ts';
import type { AgentRow, FleetMetricsDoc, SignalsDoc, SourceStatusDoc } from '../../../../../hub/types.ts';
import { groupRowsByAgent } from '../../../../../platform/fleet/allAgentsModel.ts';
import { isManagerListedRow } from '../../../manager/managerSignals.ts';
import type { ManagerScopeState } from '../../../manager/managerModel.ts';
import { ManagerHomeProvider, type ManagerHomeData } from '../../managerHomeContext.tsx';
import { GovernanceGroupBody } from '../GovernanceGroup.tsx';
import { buildGovernanceModel } from '../governanceModel.ts';

function homeData(
  rows: readonly AgentRow[],
  opts: { fleetMetrics?: FleetMetricsDoc | null; signals?: SignalsDoc | null; sourcesStatus?: SourceStatusDoc | null } = {},
): ManagerHomeData {
  const listedRows = rows.filter(isManagerListedRow);
  const scope = {
    allRows: rows,
    scopedRows: rows,
    listedRows,
    byAgent: groupRowsByAgent(listedRows),
    allAgentsByAgent: groupRowsByAgent(rows),
    ownersByAgent: new Map<string, string>(),
  } as unknown as ManagerScopeState;
  return {
    scope,
    agentGroups: [],
    kpis: [],
    evals: {},
    fleetMetrics: opts.fleetMetrics ?? null,
    signals: opts.signals ?? null,
    sourcesStatus: opts.sourcesStatus ?? null,
    openAgent: () => {},
    openAgentIn: () => {},
  } as unknown as ManagerHomeData;
}

function renderGovernance(data: ManagerHomeData) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <ManagerHomeProvider value={data}>
          <GovernanceGroupBody />
        </ManagerHomeProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('Governance honesty and runtime telemetry', () => {
  afterEach(() => {
    cleanup();
  });

  it('shows Not set up + neutral Model mix percentages when model_policy needs setup', async () => {
    const rows: AgentRow[] = [
      {
        agent: 'support_bot',
        env: 'prod',
        target: 'cloud_run',
        where: 'acme-prod / us-central1',
        state: 'serving',
        state_kind: 'serving',
        stage: 'Prod',
        you_can: ['view'],
        registered: true,
        model: 'gemini-2.5-flash',
      },
      {
        agent: 'research_bot',
        env: 'prod',
        target: 'cloud_run',
        where: 'acme-prod / us-central1',
        state: 'serving',
        state_kind: 'serving',
        stage: 'Prod',
        you_can: ['view'],
        registered: true,
        model: 'claude-sonnet-4-6',
      },
    ];
    const sourcesStatus: SourceStatusDoc = {
      schema: 'source-status/v1',
      project: 'acme-prod',
      sources: [
        {
          id: 'model_policy',
          label: 'Model policy',
          category: 'governance',
          status: 'needs_setup',
          feeds: ['unapproved_models', 'model_mix'],
          requirements: [
            {
              kind: 'config',
              id: 'hub.yaml:governance.approved_models',
              label: 'Approved model patterns in hub.yaml',
              satisfied: false,
              who: 'self',
              self_serve: false,
              how: { command: '$EDITOR ~/.agents-cli/hub.yaml  # add governance.approved_models patterns' },
            },
          ],
          note: 'Set governance.approved_models in hub.yaml to evaluate model policy.',
        },
        {
          id: 'shadow_discovery',
          label: 'Agent discovery',
          category: 'governance',
          status: 'ready',
          feeds: ['shadow_agents'],
          requirements: [],
          note: 'Active scanners: Agent Runtime and labeled Cloud Run (watched projects)',
        },
      ],
      notes: [],
    };
    const signals: SignalsDoc = {
      schema: 'signals/v1',
      signals: [],
      sources: [{ source: 'governance', category: 'governance', status: 'needs_setup', count: 0 }],
      notes: [],
    };

    const data = homeData(rows, { sourcesStatus, signals });
    const model = buildGovernanceModel(data);
    expect(model.policyKnown).toBe(false);
    expect(model.statuses.get('models')?.value).toBe(ACC_AGENT_STAT_NONE);
    expect(model.statuses.get('models')?.detail).toBe(ACC_SOURCES_NOT_SET_UP);
    expect(model.statuses.get('models')?.footer?.empty).toBe(ACC_MM_GOV_POLICY_SETUP_CAPTION);
    expect(model.statuses.get('models')?.footerChart).toBeUndefined();
    for (const bar of model.modelBars) {
      expect(bar.value).toBe('50%');
      expect(bar.value).not.toContain(ACC_G4_APPROVED);
      expect(bar.value).not.toContain(ACC_G4_NOT_APPROVED);
      expect(bar.state).toBeUndefined();
    }

    renderGovernance(data);
    const modelsCard = document.getElementById('acc-g4-models');
    expect(modelsCard?.textContent).toContain(ACC_SOURCES_NOT_SET_UP);
    const sourcesAction = document.getElementById('acc-g4-governance-sources');
    expect(sourcesAction?.getAttribute('aria-label')).toBe('Data sources: 1 needs setup');

    fireEvent.click(document.getElementById('acc-g4-models-setup')!);
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Set up Model policy' })).toBeInTheDocument());
  });

  it('builds Model mix from observed runtime tokens.by_model when present and falls back to row.model', () => {
    const rows: AgentRow[] = [
      {
        agent: 'agent_a',
        env: 'prod',
        target: 'cloud_run',
        where: 'acme-prod / us-central1',
        state: 'serving',
        state_kind: 'serving',
        stage: 'Prod',
        you_can: ['view'],
        registered: true,
        model: 'gemini-2.5-flash',
      },
      {
        agent: 'agent_b',
        env: 'prod',
        target: 'cloud_run',
        where: 'acme-prod / us-central1',
        state: 'serving',
        state_kind: 'serving',
        stage: 'Prod',
        you_can: ['view'],
        registered: true,
      },
    ];
    const fleetMetrics: FleetMetricsDoc = {
      schema: 'fleet-metrics/v1',
      range: '7d',
      start: '2026-11-09T12:00:00Z',
      end: '2026-11-16T12:00:00Z',
      metrics: [
        {
          id: 'tokens',
          label: 'Tokens',
          unit: 'tokens',
          kind: 'flow',
          value: 1000,
          previous_value: null,
          delta: null,
          basis: { kind: 'measured', source: 'cloud_trace' },
          coverage: { measured: 2, in_scope: 2 },
          by_model: [
            { key: 'gemini-2.5-pro', label: 'gemini-2.5-pro', value: 750, share: 0.75 },
            { key: 'claude-sonnet-5-5', label: 'claude-sonnet-5-5', value: 250, share: 0.25 },
          ],
        },
      ],
      agents: [
        {
          agent: 'agent_a',
          env: 'prod',
          target: 'cloud_run',
          values: {
            tokens: {
              value: 750,
              basis: { kind: 'measured', source: 'cloud_trace' },
              by_model: [{ key: 'gemini-2.5-pro', label: 'gemini-2.5-pro', value: 750, share: 1 }],
            },
          },
        },
        {
          agent: 'agent_b',
          env: 'prod',
          target: 'cloud_run',
          values: {
            tokens: {
              value: 250,
              basis: { kind: 'measured', source: 'cloud_trace' },
              by_model: [{ key: 'claude-sonnet-5-5', label: 'claude-sonnet-5-5', value: 250, share: 1 }],
            },
          },
        },
      ],
      notes: [],
    };
    const signals: SignalsDoc = {
      schema: 'signals/v1',
      signals: [
        {
          id: 'gov-1',
          agent: 'agent_b',
          env: 'prod',
          category: 'governance',
          kind: 'model.unapproved',
          severity: 'medium',
          title: 'Unapproved model claude-sonnet-5-5',
          reason: 'agent_b uses claude-sonnet-5-5',
          evidence: { metric: 'model', value: 'claude-sonnet-5-5' },
          links: { fix_route: '/agents/agent_b' },
          source: 'governance',
          first_seen: '2026-11-16T00:00:00Z',
          last_seen: '2026-11-16T12:00:00Z',
          state: 'open',
          admitted_to_attention: false,
        },
      ],
      sources: [{ source: 'governance', category: 'governance', status: 'ready', count: 1 }],
      notes: [],
    };
    const sourcesStatus: SourceStatusDoc = {
      schema: 'source-status/v1',
      project: 'acme-prod',
      sources: [
        { id: 'model_policy', label: 'Model policy', category: 'governance', status: 'ready', feeds: [], requirements: [] },
        {
          id: 'shadow_discovery',
          label: 'Agent discovery',
          category: 'governance',
          status: 'ready',
          feeds: ['shadow_agents'],
          requirements: [],
          note: 'Active scanners: Agent Runtime and labeled Cloud Run (watched projects)',
        },
      ],
      notes: [],
    };

    const runtimeGov = buildGovernanceModel(homeData(rows, { fleetMetrics, signals, sourcesStatus }));
    expect(runtimeGov.policyKnown).toBe(true);
    expect(runtimeGov.modelBars.map((b) => [b.label, b.value, b.state])).toEqual([
      ['gemini-2.5-pro', 'Approved, 75%', undefined],
      ['claude-sonnet-5-5', 'Not approved, 25%', 'warn'],
    ]);

    const shadowHover = runtimeGov.statuses.get('shadow')?.hover;
    expect(shadowHover?.bullets?.map((b) => b.text)).toEqual([
      'Active scanners: Agent Runtime and labeled Cloud Run (watched projects)',
      ACC_G4_SHADOW_SCANNER_EXPANDS,
    ]);
    for (const b of shadowHover?.bullets ?? []) {
      expect(b.text).not.toContain('·');
    }

    const fallbackGov = buildGovernanceModel(homeData(rows, { signals, sourcesStatus }));
    expect(fallbackGov.modelBars.map((b) => [b.label, b.value])).toEqual([
      ['gemini-2.5-flash', 'Approved, 100%'],
    ]);
  });
});
