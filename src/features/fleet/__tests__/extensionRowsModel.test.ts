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

// Extension rows on the fleet overview: grouping into fleets, attention only from the rows, unlisted rows
// never counting, the `hub add` hint, and the supplement's rows against agents-list/v1.
import { describe, expect, it } from 'vitest';
import { readJson, validate, type Schema } from '../../../hub/testing/jsonSchema.ts';
import type { AgentRow, AgentsList, HubClient } from '../../../hub/index.ts';
import { createFixtureHubClient } from '../../../hub/index.ts';
import { createFakeHubClient } from '../../../hub/testing/index.ts';
import { listAgentTabs } from '../../../platform/fleet/fleetTabsSource.ts';
import { loadFleetAgents } from '../../../platform/fleet/useHubAgents.ts';
import {
  fleetNameOf,
  fleetNeedsAttention,
  groupExtensionFleets,
  hubAddParts,
  hubAttentionByAgent,
  isExtensionRow,
  isGroupRow,
  rowAttention,
  rowMatchesTier,
  stageByAgent,
  unlistedRows,
} from '../../../platform/core/extensionRowsModel.ts';

function withUnionTypes(schema: Schema): Schema {
  return JSON.parse(JSON.stringify(schema), (_key, value) => {
    if (value && Array.isArray(value.type)) {
      const { type, ...rest } = value;
      return { ...rest, anyOf: (type as string[]).map((t) => ({ type: t })) };
    }
    return value;
  });
}
const AGENTS_LIST_SCHEMA = withUnionTypes(readJson('schemas/agents-list-v1.schema.json') as Schema);
const TABS_SCHEMA = readJson('schemas/tabs-hook.schema.json') as Schema;

const WHERE = 'p / z / c / team-fleet';
const row = (over: Partial<AgentRow>): AgentRow => ({ agent: 'a', target: 'substrate', where: WHERE, state: 'awake', state_kind: 'serving', you_can: ['view'], stage: 'Prod', ...over });

describe('extension rows model', () => {
  it('treats every target core does not describe as an extension row, and never an unlisted one', () => {
    expect(isExtensionRow(row({ target: 'substrate' }))).toBe(true);
    for (const target of ['local', 'agent_runtime', 'cloud_run', 'gke', 'other', 'none'] as const) expect(isExtensionRow(row({ target }))).toBe(false);
    expect(isExtensionRow(row({ state: 'unlisted', state_kind: 'unlisted' }))).toBe(false);
  });

  it('treats a row the hub says an extension returned as an extension row, whatever its target', () => {
    expect(isExtensionRow(row({ target: 'cloud_run', extension: 'acme' }))).toBe(true);
    expect(isExtensionRow(row({ target: 'cloud_run', extension: 'acme', state: 'unlisted', state_kind: 'unlisted' }))).toBe(false);
  });

  it('reads attention only from the row, and never from an unlisted row', () => {
    expect(rowAttention(row({}))).toBeNull();
    expect(rowAttention(row({ attention: false }))).toBeNull();
    expect(rowAttention(row({ attention: true }))).toBe(true);
    expect(rowAttention(row({ attention: 'over budget' }))).toBe('over budget');
    expect(rowAttention(row({ attention: '  ' }))).toBe(true);
    expect(rowAttention(row({ state: 'unlisted', state_kind: 'unlisted', attention: 'not ready' }))).toBeNull();
  });

  it('groups a fleet row and its actors by where, with attention first, then stage', () => {
    const rows = [
      row({ agent: 'zeta', stage: 'Dev' }),
      row({ agent: 'team-fleet', state: '3 agents (1 awake)' }),
      row({ agent: 'alpha', stage: 'Prod' }),
      row({ agent: 'mid', attention: 'waiting for approval' }),
      row({ agent: 'other-actor', where: 'p / z / c / other-fleet' }),
      row({ agent: 'local-one', target: 'local', where: '~/x' }),
    ];
    const fleets = groupExtensionFleets(rows);
    expect(fleets.map((f) => f.name)).toEqual(['team-fleet', 'other-fleet']);
    const [team, other] = fleets;
    expect(team.fleetRow?.state).toBe('3 agents (1 awake)');
    expect(team.actors.map((a) => a.agent)).toEqual(['mid', 'zeta', 'alpha']);
    expect(team.actorsNeedingAttention).toBe(1);
    expect(fleetNeedsAttention(team)).toBe(true);
    // A fleet whose extension sent no fleet row still groups its actors.
    expect(other.fleetRow).toBeNull();
    expect(other.actors.map((a) => a.agent)).toEqual(['other-actor']);
    expect(fleetNeedsAttention(other)).toBe(false);
  });

  it.each([
    ['group', true],
    ['fleet', true],
    ['agent', false],
    ['actor', false],
    [undefined, false],
  ] as [AgentRow['kind'], boolean][])('reads kind %s as a group row: %s (the old fleet and actor stay readable)', (kind, group) => {
    expect(isGroupRow({ kind })).toBe(group);
  });

  it("takes a row the hub marks as a group as its fleet's row, whatever its name", () => {
    const where = 'p / z / c / ns';
    // A fleet's rows carry its `fleet`, as the hub sends them; an agent row without one is outside any fleet.
    const row = (agent: string, kind: AgentRow['kind']): AgentRow => ({ agent, kind, target: 'acme-fleets', where, fleet: where, state: 'awake', you_can: ['view'], stage: 'Dev' });
    const [fleet] = groupExtensionFleets([row('ivy', 'agent'), row('Acme pool', 'group')]);
    expect(fleet.fleetRow?.agent).toBe('Acme pool');
    expect(fleet.actors.map((r) => r.agent)).toEqual(['ivy']);
  });

  it('names a fleet by the last segment of where', () => {
    expect(fleetNameOf('acme / us-central1-a / acli / team-fleet')).toBe('team-fleet');
    expect(fleetNameOf('acme/us/acli/f')).toBe('f');
  });

  it('builds the hub add hint from an unlisted row', () => {
    const r = row({ agent: 'faq', target: 'cloud_run', where: 'acme-dev / us-central1', state: 'unlisted', state_kind: 'unlisted', url: 'projects/acme-dev/services/faq' });
    expect(hubAddParts(r)).toEqual({ resource: 'projects/acme-dev/services/faq', agent: 'faq', env: null, project: 'acme-dev' });
    expect(hubAddParts({ ...r, url: undefined, env: 'dev' })).toMatchObject({ resource: 'acme-dev / us-central1', env: 'dev' });
    expect(unlistedRows([r, row({})]).map((x) => x.agent)).toEqual(['faq']);
  });

  it('keeps unlisted rows out of the native stage and attention joins', () => {
    const rows = [
      row({ agent: 'bot', target: 'cloud_run', stage: 'Prod', attention: true }),
      row({ agent: 'bot', target: 'local', state_kind: 'local', stage: 'Prod' }),
      row({ agent: 'ghost', target: 'cloud_run', state: 'unlisted', state_kind: 'unlisted', stage: 'Dev', attention: 'not ready' }),
      row({ agent: 'actor', attention: 'x' }),
    ];
    expect(stageByAgent(rows)).toEqual({ bot: 'Prod', actor: 'Prod' });
    expect(hubAttentionByAgent(rows)).toEqual({ bot: [true] });
  });

  it('matches the environment filter on the stage reached', () => {
    expect(rowMatchesTier(row({ stage: 'Prod' }), 'prod')).toBe(true);
    expect(rowMatchesTier(row({ stage: 'Dev' }), 'prod')).toBe(false);
    expect(rowMatchesTier(row({ stage: 'Build' }), 'all')).toBe(true);
  });
});

describe('offline hub agents and tabs', () => {
  it('returns schema-valid agents-list/v1 extension and unlisted rows from OfflineHubClient', async () => {
    const offline = createFixtureHubClient();
    const full = await offline.listAgents();
    const unlisted = await offline.listAgents({ unlisted: true });
    for (const list of [full, unlisted]) expect(validate(list, AGENTS_LIST_SCHEMA)).toEqual([]);
    expect(full.rows.some(isExtensionRow)).toBe(true);
    expect(unlisted.rows.some((r) => r.state === 'unlisted')).toBe(true);
  });

  it('returns no sample tabs, since a fleet has panels (#374)', async () => {
    const fixture = createFakeHubClient();
    const tabs = await listAgentTabs(fixture, { agent: 'platform-fleet', target: 'substrate' });
    expect(validate(tabs, TABS_SCHEMA)).toEqual([]);
    expect(tabs).toEqual([]);
    expect(await listAgentTabs(fixture, { agent: 'nope', target: 'substrate' })).toEqual([]);
  });

  it('reads loadFleetAgents straight from HubClient without branching on transport', async () => {
    const base: AgentsList = { schema: 'agents-list/v1', rows: [row({ agent: 'x', target: 'local', where: '~/x' })], notes: ['n'] };
    const client = (transport: HubClient['transport']): HubClient => createFakeHubClient({ transport, listAgents: async () => base });
    expect(await loadFleetAgents(client('http'))).toEqual(base);
    expect(await loadFleetAgents(client('fixture'))).toEqual(base);
  });
});
