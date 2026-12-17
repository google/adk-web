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

// The All agents table's model: one group per agent name from one pass, status words, env chips, GAP details
// by label, filters and the URL, and the `global` scenario's 2,400 agents grouped in one Map.
import { describe, expect, it } from 'vitest';
import { ACC_HV2_RUNTIME_LOCAL, ACC_SCALE_DETAIL_OWNER, ACC_SCALE_DETAIL_SPEND, ADK_TARGET_CLOUD_RUN } from '../../../../copy.ts';
import type { AgentRow } from '../../../../hub/types.ts';
import { createFakeFleetHubClient } from '../../../../hub/testing/createFakeHubClient.ts';
import {
  agentFiltersOf,
  agentGroupsOf,
  envTierOf,
  filterAgentGroups,
  filterOptionsOf,
  groupRowsByAgent,
  isDeployedRow,
  listedGroupsOf,
  unlistedLast,
  spendValueOf,
  withAgentFilters,
} from '../../../../platform/fleet/allAgentsModel.ts';

const row = (r: Partial<AgentRow> & Pick<AgentRow, 'agent' | 'target'>): AgentRow => ({ where: 'acme / us-central1', state: 'deployed', state_kind: 'serving', you_can: ['view'], stage: 'Dev', ...r });

const ROWS: AgentRow[] = [
  row({ agent: 'billing', target: 'local', state: 'not deployed', state_kind: 'local', stage: 'Build' }),
  row({ agent: 'billing', target: 'cloud_run', env: 'dev', stage: 'Prod', details: [{ label: ACC_SCALE_DETAIL_SPEND, value: '$1,240' }] }),
  row({ agent: 'billing', target: 'cloud_run', env: 'prod', stage: 'Prod' }),
  row({ agent: 'billing', target: 'cloud_run', env: 'staging', stage: 'Prod', details: [{ label: ACC_SCALE_DETAIL_OWNER, value: 'ana@example.com' }] }),
  row({ agent: 'support', target: 'agent_runtime', env: 'stg', state: 'not ready', state_kind: 'failed', stage: 'Staging' }),
  row({ agent: 'drafts', target: 'local', state: 'not deployed', state_kind: 'local', stage: 'Build' }),
  row({ agent: 'triage', target: 'substrate', extension: 'substrate', extension_label: 'Substrate', state: 'awake', state_kind: 'serving', you_can: ['view', 'chat'], attention: '2 panics in 1h', stage: 'Prod' }),
  row({ agent: 'ghost', target: 'cloud_run', state: 'unlisted', state_kind: 'unlisted' }),
];

describe('unlisted registry rows', () => {
  // What `hub agents list` sends for a registry entry with no record: no env, no repo, the resource as `where` and `url`.
  const registryRow = (agent: string, where?: string) =>
    ({ agent, target: 'agent_runtime', where: where as string, state: 'unlisted', state_kind: 'unlisted', you_can: ['view'], stage: 'Dev', url: where }) as AgentRow;
  const MIXED = [
    registryRow('stray-a', 'projects/1/locations/us-central1/reasoningEngines/1'),
    registryRow('stray-b'),
    row({ agent: 'billing', target: 'cloud_run', env: 'prod', stage: 'Prod', attention: 'p95 high' }),
    row({ agent: 'drafts', target: 'local', state: 'not deployed', state_kind: 'local', stage: 'Build' }),
  ];

  it('lists them after the agents in ACC and survives rows with minimal fields', () => {
    const groups = agentGroupsOf(groupRowsByAgent(MIXED));
    expect(groups.map((g) => g.agent)).toEqual(['billing', 'drafts', 'stray-a', 'stray-b']);
    expect(groups.slice(2).map((g) => g.status)).toEqual(['unlisted', 'unlisted']);
  });

  it('unlistedLast moves unlisted groups to the end, keeping each side in order', () => {
    const groups = agentGroupsOf(groupRowsByAgent(MIXED));
    const reversed = [...groups].reverse();
    expect(unlistedLast(reversed).map((g) => g.agent)).toEqual(['drafts', 'billing', 'stray-b', 'stray-a']);
  });

  it('keeps them out of the counts fleet health and inventory read', () => {
    const byAgent = groupRowsByAgent(MIXED);
    expect(listedGroupsOf(byAgent).map((g) => g.agent)).toEqual(['billing', 'drafts']);
    expect(agentGroupsOf(byAgent).filter((g) => g.status === 'attention')).toHaveLength(1);
  });
});

describe('All agents model', () => {
  it('groups by agent in one pass and keeps one table row per agent name, including unlisted services', () => {
    const byAgent = groupRowsByAgent(ROWS);
    expect([...byAgent.keys()]).toEqual(['billing', 'support', 'drafts', 'triage', 'ghost']);
    expect(byAgent.get('billing')).toHaveLength(4);
    expect(agentGroupsOf(byAgent).map((g) => g.agent)).toEqual(['billing', 'support', 'drafts', 'triage', 'ghost']);
    // When an agent has both a listed row and a stray unlisted row, its listed rows win.
    const mixed = groupRowsByAgent([
      row({ agent: 'hybrid', target: 'local', state: 'not deployed', state_kind: 'local', stage: 'Build' }),
      row({ agent: 'hybrid', target: 'cloud_run', state: 'unlisted', state_kind: 'unlisted', attention: 'stray' }),
    ]);
    expect(agentGroupsOf(mixed)).toMatchObject([{ agent: 'hybrid', status: 'healthy', reason: null }]);
  });

  it('words status, stage, runtime and env chips, and reads GAP details by label', () => {
    const groups = new Map(agentGroupsOf(groupRowsByAgent(ROWS)).map((g) => [g.agent, g]));
    const billing = groups.get('billing')!;
    expect(billing.status).toBe('healthy');
    expect(billing.stage).toBe('Prod');
    expect(billing.runtime).toBe(ADK_TARGET_CLOUD_RUN);
    expect(billing.envs).toEqual(['dev', 'stg', 'prd']);
    expect(billing.spend).toBe('$1,240');
    expect(billing.spendValue).toBe(1240);
    expect(billing.owner).toBe('ana@example.com');
    expect(groups.get('support')!.status).toBe('failing');
    // Where it runs is the Runtime column's: a local agent's status is Healthy.
    expect(groups.get('drafts')!).toMatchObject({ status: 'healthy', runtime: ACC_HV2_RUNTIME_LOCAL, envs: [] });
    expect(groups.get('triage')!).toMatchObject({ status: 'attention', reason: '2 panics in 1h', runtime: 'Substrate', extension: 'Substrate' });
    expect(groups.get('ghost')!).toMatchObject({ status: 'unlisted', runtime: ADK_TARGET_CLOUD_RUN, runtimes: [ADK_TARGET_CLOUD_RUN], envs: [], extension: null });
  });

  it('does not count an eval-results-only or none-target row as deployed', () => {
    const harbor = row({ agent: 'coder_agent', target: 'harbor' as AgentRow['target'], extension: 'harbor', extension_label: 'Harbor', where: 'gs://evals/jobs', state: 'Eval results only', state_kind: 'not-deployed' });
    expect(isDeployedRow(harbor)).toBe(false);
    expect(agentGroupsOf(groupRowsByAgent([harbor]))[0]).toMatchObject({ status: 'not-deployed', runtime: 'Harbor', runtimes: ['Harbor'] });
    const noneRow = row({
      agent: 'bench-bot',
      env: 'prod',
      target: 'none',
      where: 'acme',
      state: 'Eval results only',
      state_kind: 'not-deployed',
      you_can: ['view'],
      stage: 'Build',
      has_evals: true,
      has_traces: false,
    });
    expect(isDeployedRow(noneRow)).toBe(false);
    expect(agentGroupsOf(groupRowsByAgent([noneRow]))[0]).toMatchObject({
      status: 'not-deployed',
      runtime: 'No endpoint',
      runtimes: ['No endpoint'],
      stage: 'Build',
      envs: [],
    });
    expect(isDeployedRow(row({ agent: 'a', target: 'cloud_run', env: 'dev' }))).toBe(true);
    expect(isDeployedRow(row({ agent: 'a', target: 'substrate', kind: 'team', env: 'dev' }))).toBe(true);
    expect(isDeployedRow(row({ agent: 'a', target: 'substrate', you_can: ['view', 'chat'] }))).toBe(true);
  });

  it('filters by search and header filters, AND across columns and OR inside one', () => {
    const groups = agentGroupsOf(groupRowsByAgent(ROWS));
    const names = (f: Parameters<typeof filterAgentGroups>[1]) => filterAgentGroups(groups, f).map((g) => g.agent);
    expect(names({ find: 'bill', status: [], runtime: [], env: [] })).toEqual(['billing']);
    expect(names({ find: 'ana@', status: [], runtime: [], env: [] })).toEqual(['billing']);
    expect(names({ find: '', status: ['failing', 'attention'], runtime: [], env: [] })).toEqual(['support', 'triage']);
    expect(names({ find: '', status: ['unlisted'], runtime: [], env: [] })).toEqual(['ghost']);
    expect(names({ find: '', status: [], runtime: [], env: ['stg'] })).toEqual(['billing', 'support']);
    expect(names({ find: '', status: ['healthy'], runtime: [ACC_HV2_RUNTIME_LOCAL], env: [] })).toEqual(['drafts']);
    // An older link still lands: Serving and Local only both read Healthy.
    expect(agentFiltersOf(new URLSearchParams('status=serving,local')).status).toEqual(['healthy']);
    expect(filterOptionsOf(groups)).toEqual({ status: ['failing', 'attention', 'healthy', 'unlisted'], runtime: [ACC_HV2_RUNTIME_LOCAL, 'Agent Runtime', ADK_TARGET_CLOUD_RUN, 'Substrate'].sort((a, b) => (a === ACC_HV2_RUNTIME_LOCAL ? -1 : b === ACC_HV2_RUNTIME_LOCAL ? 1 : a.localeCompare(b))), env: ['dev', 'stg', 'prd'] });
  });

  it('keeps search and filters in the URL beside the rest of the query (never ?q=, which is the composed request)', () => {
    const next = withAgentFilters(new URLSearchParams('q=what%20failed&app='), { find: 'bill', status: ['failing', 'attention'], env: [] });
    expect(next.get('q')).toBe('what failed');
    expect(next.get('find')).toBe('bill');
    expect(next.get('status')).toBe('failing,attention');
    expect(next.has('env')).toBe(false);
    expect(agentFiltersOf(next)).toEqual({ find: 'bill', status: ['failing', 'attention'], runtime: [], env: [] });
  });

  it('reads env words and spend figures', () => {
    expect([envTierOf('prod'), envTierOf('staging'), envTierOf('Dev'), envTierOf('eu-prod'), envTierOf(undefined)]).toEqual(['prd', 'stg', 'dev', 'eu-prod', null]);
    expect([
      spendValueOf('$12.50 / mo'),
      spendValueOf('-$5'),
      spendValueOf('$12.4K'),
      spendValueOf('$3 million'),
      spendValueOf('$1.5M'),
      spendValueOf('$12.50 monthly'),
      spendValueOf('n/a'),
      spendValueOf(null),
    ]).toEqual([12.5, -5, 12_400, 3_000_000, 1_500_000, 12.5, null, null]);
  });

  it('excludes extension fleet group rows (kind: group or fleet, or agent matching fleet name) while keeping actor rows', () => {
    const substrateWhere = 'acme / us-central1-a / acli / team-fleet';
    const extRows: AgentRow[] = [
      row({ agent: 'team-fleet', kind: 'group', target: 'substrate', extension: 'substrate', extension_label: 'Substrate', where: substrateWhere, fleet: substrateWhere, state: '2 agents (1 awake)' }),
      row({ agent: 'legacy-fleet', target: 'substrate', extension: 'substrate', extension_label: 'Substrate', where: 'acme / us-central1-a / acli / legacy-fleet', state: '1 agent' }),
      row({ agent: 'task-d97', kind: 'actor', target: 'substrate', extension: 'substrate', extension_label: 'Substrate', where: substrateWhere, fleet: substrateWhere, state: 'awake' }),
      row({ agent: 'reviewer', target: 'substrate', extension: 'substrate', extension_label: 'Substrate', where: substrateWhere, fleet: substrateWhere, state: 'asleep', state_kind: 'inactive' }),
      row({ agent: 'sidecar', target: 'cloud_run', other_service: true }),
      row({ agent: 'unlisted-sidecar', target: 'cloud_run', state: 'unlisted', state_kind: 'unlisted', other_service: true }),
    ];
    expect(agentGroupsOf(groupRowsByAgent(extRows)).map((g) => g.agent)).toEqual(['task-d97', 'reviewer']);
  });

  it('groups the global scenario (2,400 agents, about 5.5k rows) into one row per agent', async () => {
    const client = createFakeFleetHubClient({ scenario: 'global', now: Date.UTC(2026, 10, 8) });
    const { rows } = await client.listAgents();
    expect(rows.length).toBeGreaterThan(4000);
    const groups = agentGroupsOf(groupRowsByAgent(rows));
    const filtered = filterAgentGroups(groups, { find: 'a', status: ['attention', 'failing', 'healthy'], runtime: [], env: ['prd'] });
    expect(groups).toHaveLength(2400);
    expect(filtered.length).toBeGreaterThan(0);
    // Env chips: a sample agent's dev, stg and prd rows read as chips on its one row.
    expect(groups.some((g) => g.envs.length === 3)).toBe(true);
  });
});
