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

// Unit tests for `managerSignals.ts`:
// - Zero-waterfall pure signal helpers over `AgentRow[]` and `SignalRecord[]` (`signals/v1`)
// - Detects shadow/unlisted rows (`state === 'unlisted'` or `registered === false`, excluding `other_service` / group rows)
// - Filters active firing alerts, budget breaches, spend spikes, security, and unapproved model signals
// - Narrows all signals (`firingAlerts`, `overBudget`, `shadowAgents`) by `Team`
import { describe, expect, it } from 'vitest';
import type { AgentRow, SignalRecord } from '../../../../hub/types.ts';
import { createFakeFleetHubClient } from '../../../../hub/testing/createFakeHubClient.ts';
import type { Team } from '../../../../platform/navigation/scopeGroups.ts';
import {
  firingAlertSignals,
  hasShadowAgents,
  isShadowAgentRow,
  managerNavSignals,
  overBudgetSignals,
  securitySignals,
  shadowAgentRows,
  spendSpikeSignals,
  unapprovedModelSignals,
} from '../managerSignals.ts';

const baseRow = (overrides: Partial<AgentRow>): AgentRow => ({
  agent: 'billing_assistant',
  target: 'cloud_run',
  where: 'acme-prod / us-central1',
  project: 'acme-prod',
  env: 'prd',
  state: 'serving',
  state_kind: 'serving',
  stage: 'Prod',
  you_can: ['view'],
  ...overrides,
});

const baseSignal = (overrides: Partial<SignalRecord>): SignalRecord => ({
  id: 'sig-1',
  agent: 'billing_assistant',
  env: 'prod',
  category: 'reliability',
  kind: 'cloud-monitoring.alert',
  severity: 'high',
  title: 'Error rate elevated',
  reason: 'Error rate exceeded threshold',
  links: {},
  source: 'cloud_monitoring',
  first_seen: '2026-11-20T00:00:00Z',
  last_seen: '2026-11-20T01:00:00Z',
  state: 'open',
  admitted_to_attention: true,
  ...overrides,
});

describe('managerSignals (signals/v1 + AgentRow registration)', () => {
  it('returns empty/false signals on empty inputs', () => {
    expect(firingAlertSignals([])).toEqual([]);
    expect(overBudgetSignals([])).toEqual([]);
    expect(spendSpikeSignals([])).toEqual([]);
    expect(securitySignals([])).toEqual([]);
    expect(unapprovedModelSignals([])).toEqual([]);
    expect(shadowAgentRows([])).toEqual([]);
    expect(hasShadowAgents([])).toBe(false);
    expect(managerNavSignals([])).toEqual({
      firingAlerts: 0,
      hasFiringAlerts: false,
      overBudget: 0,
      hasOverBudget: false,
      shadowAgents: 0,
      hasShadowAgents: false,
    });
  });

  it('classifies active firing alert, budget breach, spend spike, security, and unapproved model signals', () => {
    const cmAlert = baseSignal({ id: 'cm-1', agent: 'claims_triage', kind: 'cloud-monitoring.alert' });
    const deployFailed = baseSignal({
      id: 'dep-1',
      agent: 'order_router',
      category: 'deploy',
      kind: 'deploy.failed',
      source: 'deploy',
    });
    const resolvedAlert = baseSignal({
      id: 'cm-resolved',
      agent: 'doc_summarizer',
      state: 'resolved',
    });
    const budgetBreach = baseSignal({
      id: 'bud-1',
      agent: 'code_reviewer',
      category: 'cost',
      kind: 'budget.breach',
      source: 'budget',
    });
    const spendSpike = baseSignal({
      id: 'spk-1',
      agent: 'cart_recovery',
      category: 'cost',
      kind: 'spend.spike',
      source: 'spend_spike',
    });
    const secFinding = baseSignal({
      id: 'sec-1',
      agent: 'claims_triage',
      category: 'security',
      kind: 'scc.finding',
      source: 'scc',
    });
    const unapprovedModel = baseSignal({
      id: 'gov-1',
      agent: 'alpha_bot',
      category: 'governance',
      kind: 'model.unapproved',
      source: 'governance',
    });

    const signals = [cmAlert, deployFailed, resolvedAlert, budgetBreach, spendSpike, secFinding, unapprovedModel];

    expect(firingAlertSignals(signals).map((s) => s.id)).toEqual(['cm-1', 'dep-1']);
    expect(overBudgetSignals(signals).map((s) => s.agent)).toEqual(['code_reviewer']);
    expect(spendSpikeSignals(signals).map((s) => s.agent)).toEqual(['cart_recovery']);
    expect(securitySignals(signals).map((s) => s.id)).toEqual(['sec-1']);
    expect(unapprovedModelSignals(signals).map((s) => s.agent)).toEqual(['alpha_bot']);
  });

  it('detects shadow rows from state === unlisted or registered === false and narrows by Team', () => {
    const teamA: Team = { id: 'payments', name: 'Payments', projects: ['payments-prod'] };
    const teamB: Team = { id: 'search', name: 'Search', projects: ['search-prod'] };

    const rows: AgentRow[] = [
      baseRow({
        agent: 'pay_guard',
        project: 'payments-prod',
        where: 'payments-prod / us-central1',
        registered: true,
      }),
      baseRow({
        agent: 'untracked-pay-svc',
        project: 'payments-prod',
        where: 'payments-prod / us-central1',
        state: 'unlisted',
        state_kind: 'unlisted',
      }),
      baseRow({
        agent: 'unregistered-catalog-agent',
        project: 'payments-prod',
        where: 'payments-prod / us-central1',
        state: 'serving',
        registered: false,
      }),
      baseRow({
        agent: 'other-cloud-run-svc',
        project: 'payments-prod',
        where: 'payments-prod / us-central1',
        state: 'unlisted',
        state_kind: 'unlisted',
        other_service: true,
      }),
      baseRow({
        agent: 'unlisted-fleet-group',
        project: 'payments-prod',
        where: 'payments-prod / us-central1',
        kind: 'group',
        state: 'unlisted',
        state_kind: 'unlisted',
      }),
      baseRow({
        agent: 'team-fleet',
        project: 'payments-prod',
        where: 'payments-prod / us-central1-a / acli / team-fleet',
        extension: 'substrate',
        state: 'unlisted',
        state_kind: 'unlisted',
      }),
      baseRow({
        agent: 'local_repo',
        target: 'local',
        state_kind: 'local',
        where: '~/code/local_repo',
        project: undefined,
        registered: false,
      }),
      baseRow({
        agent: 'search_ranker',
        project: 'search-prod',
        where: 'search-prod / us-central1',
        registered: true,
      }),
    ];

    const signals: SignalRecord[] = [
      baseSignal({ id: 's1', agent: 'pay_guard', category: 'deploy', kind: 'deploy.failed' }),
      baseSignal({ id: 's2', agent: 'pay_guard', category: 'cost', kind: 'budget.breach' }),
    ];

    expect(isShadowAgentRow(rows[0]!)).toBe(false);
    expect(isShadowAgentRow(rows[1]!)).toBe(true);
    expect(isShadowAgentRow(rows[2]!)).toBe(true);
    expect(isShadowAgentRow(rows[3]!)).toBe(false);
    expect(isShadowAgentRow(rows[4]!)).toBe(false);
    expect(isShadowAgentRow(rows[5]!)).toBe(false);
    expect(isShadowAgentRow(rows[6]!)).toBe(false);
    expect(hasShadowAgents(rows)).toBe(true);
    expect(shadowAgentRows(rows).map((r) => r.agent)).toEqual(['unregistered-catalog-agent', 'untracked-pay-svc']);

    expect(managerNavSignals(rows, teamA, signals)).toEqual({
      firingAlerts: 1,
      hasFiringAlerts: true,
      overBudget: 1,
      hasOverBudget: true,
      shadowAgents: 2,
      hasShadowAgents: true,
    });

    expect(managerNavSignals(rows, teamB, signals)).toEqual({
      firingAlerts: 0,
      hasFiringAlerts: false,
      overBudget: 0,
      hasOverBudget: false,
      shadowAgents: 0,
      hasShadowAgents: false,
    });
  });

  it('computes signals over the `growing` scenario fleet', async () => {
    const client = createFakeFleetHubClient({ scenario: 'growing', now: 1_762_000_000_000 });
    const [doc, sigDoc] = await Promise.all([client.listAgents(), client.listSignals({ view: 'all' })]);
    const signals = managerNavSignals(doc.rows, null, sigDoc.signals);
    expect(signals.firingAlerts).toBeGreaterThan(0);
    expect(signals.hasFiringAlerts).toBe(true);
    expect(signals.shadowAgents).toBe(6);
    expect(signals.hasShadowAgents).toBe(true);
  });
});
