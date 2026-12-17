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

import { describe, expect, it } from 'vitest';
import { readJson } from '../../../hub/testing/jsonSchema.ts';
import { AGENT_ROW_STATE_KINDS, type AgentRow } from '../../../hub/types.ts';
import { fixtureAgentsList } from '../../../hub/fixtureSeed.ts';
import { createFakeFleetHubClient } from '../../../hub/testing/createFakeHubClient.ts';
import {
  catalogRevisionStateOf,
  classifyDeploymentState,
  classifyRowState,
  deploymentStateOf,
  isAvatarStoppedState,
  isAvatarUpdatingState,
  isFailingRowState,
  rowStateMeta,
  type RowStateKind,
} from '../rowState.ts';
import { isDeployedRow, isUnlisted } from '../../core/extensionRowsModel.ts';
import { isActiveRow, isFailingRow } from '../agentOverviewModel.ts';
import { deploymentEnvRows } from '../agentDeploymentsModel.ts';
import { agentGroupOf, groupRowsByAgent } from '../allAgentsModel.ts';
import { fleetAgentsFromHubRows, fleetLabelRow, fleetLifecycle, fleetStatus, type FleetEvalFact } from '../fleetModel.ts';
import { productionCell } from '../homeFacts.ts';
import { rowHealth } from '../fleetMapModel.ts';
import { isServingRow } from '../../metrics/fleetKpis.ts';
import { stateLabelOf } from '../../../features/playground/TrySwitcher.tsx';
import { ACC_AGENT_DEPLOY_STOPPED, ADK_DEPLOY_STATE_LIVE, ADK_DEPLOY_STATE_UNKNOWN } from '../../../copy.ts';

const ALL_KINDS: readonly RowStateKind[] = [
  'serving',
  'updating',
  'failed',
  'missing',
  'inactive',
  'not-deployed',
  'local',
  'unlisted',
  'unknown',
];

const mkRow = (over: Partial<AgentRow>): AgentRow => ({
  agent: 'billing',
  target: 'cloud_run',
  where: 'proj / us-central1',
  state: 'serving',
  state_kind: 'serving',
  you_can: ['view', 'chat'],
  stage: 'Prod',
  env: 'prod',
  ...over,
});

describe('classifyRowState (hub-owned state_kind, #1990)', () => {
  it('pins AGENT_ROW_STATE_KINDS and ROW_STATE_META semantics to schemas/agents-list-v1.schema.json', () => {
    const schema = readJson('schemas/agents-list-v1.schema.json') as {
      properties: {
        rows: {
          items: {
            properties: {
              state_kind: {
                enum: string[];
                'x-state-semantics': {
                  deployed: string[];
                  deployed_with_record: string[];
                  serving: string[];
                  failing: string[];
                };
              };
            };
          };
        };
      };
    };
    const spec = schema.properties.rows.items.properties.state_kind;
    expect(AGENT_ROW_STATE_KINDS).toEqual(spec.enum);
    const sem = spec['x-state-semantics'];
    expect(ALL_KINDS.filter((k) => rowStateMeta(k).countsAsDeployed)).toEqual(sem.deployed);
    expect(ALL_KINDS.filter((k) => rowStateMeta(k).countsAsServing)).toEqual(sem.serving);
    expect(ALL_KINDS.filter((k) => rowStateMeta(k).failing)).toEqual(sem.failing);
    const deployedWithRecord = ALL_KINDS.filter((k) =>
      isDeployedRow(
        mkRow({
          target: k === 'local' ? 'local' : k === 'not-deployed' ? 'none' : 'cloud_run',
          state: k === 'unlisted' ? 'unlisted' : 'x',
          state_kind: k,
        }),
      ),
    );
    expect(new Set(deployedWithRecord)).toEqual(new Set([...sem.deployed, ...sem.deployed_with_record]));
  });

  it.each(ALL_KINDS)('returns hub state_kind %s directly regardless of raw state prose', (kind) => {
    expect(classifyRowState(mkRow({ state: 'arbitrary prose', state_kind: kind }))).toBe(kind);
  });

  it('defaults missing or invalid state_kind to unknown (never serving)', () => {
    for (const rawState of ['serving', 'asleep', 'deploying', 'crashed', 'not-deployed', 'weird-state', '']) {
      expect(classifyRowState({ state: rawState, target: 'cloud_run' } as AgentRow)).toBe('unknown');
    }
    expect(
      classifyRowState({ state_kind: 'bogus' as RowStateKind }),
    ).toBe('unknown');
  });
});

describe('rowStateMeta', () => {
  const expectedFlags: Record<RowStateKind, { deployed: boolean; active: boolean; serving: boolean }> = {
    serving: { deployed: true, active: true, serving: true },
    updating: { deployed: true, active: true, serving: true },
    failed: { deployed: true, active: false, serving: false },
    missing: { deployed: false, active: false, serving: false },
    inactive: { deployed: true, active: false, serving: false },
    'not-deployed': { deployed: false, active: false, serving: false },
    local: { deployed: false, active: false, serving: false },
    unlisted: { deployed: false, active: false, serving: false },
    unknown: { deployed: false, active: false, serving: false },
  };

  it('provides consistent copy labels, tones, and counting flags for every closed kind', () => {
    for (const [kind, flags] of Object.entries(expectedFlags) as [
      RowStateKind,
      { deployed: boolean; active: boolean; serving: boolean },
    ][]) {
      const meta = rowStateMeta(kind);
      expect(meta.label.length).toBeGreaterThan(0);
      expect(meta.countsAsDeployed).toBe(flags.deployed);
      expect(meta.countsAsActive).toBe(flags.active);
      expect(meta.countsAsServing).toBe(flags.serving);
    }
  });
});

describe('cross-surface state_kind consistency (#1990)', () => {
  it('treats missing consistently as not deployed, not serving, and failing across every surface', () => {
    const missing = mkRow({ target: 'cloud_run', env: 'prod', state: 'missing', state_kind: 'missing' });
    expect(isDeployedRow(missing)).toBe(false);
    expect(isFailingRow(missing)).toBe(true);
    expect(isFailingRowState(missing)).toBe(true);
    expect(isActiveRow(missing)).toBe(false);
    expect(isServingRow(missing)).toBe(false);
    expect(deploymentStateOf(missing)).toBe('failed');
    expect(catalogRevisionStateOf(missing)).toBe('failed');
    expect(rowHealth(missing)).toBe('error');
    const group = agentGroupOf('billing', [missing]);
    expect(group.status).toBe('failing');
    expect(group.envs).toEqual([]);
  });

  it('never classifies asleep, deploying, crashed, not-deployed, or unknown as serving', () => {
    const asleep = mkRow({ target: 'substrate', state: 'asleep', state_kind: 'inactive' });
    expect(isServingRow(asleep)).toBe(false);
    expect(isActiveRow(asleep)).toBe(false);
    expect(isAvatarStoppedState(asleep)).toBe(true);
    expect(catalogRevisionStateOf(asleep)).toBe('stopped');

    const deploying = mkRow({ target: 'cloud_run', state: 'deploying', state_kind: 'updating' });
    expect(isServingRow(deploying)).toBe(true);
    expect(deploymentStateOf(deploying)).toBe('updating');
    expect(catalogRevisionStateOf(deploying)).toBe('updating');
    expect(isAvatarUpdatingState(deploying)).toBe(true);
    expect(deploymentEnvRows([deploying]).find((r) => r.key === 'prod')?.status).toBe('updating');

    const crashed = mkRow({ target: 'substrate', state: 'crashed', state_kind: 'failed', attention: true });
    expect(isServingRow(crashed)).toBe(false);
    expect(isFailingRow(crashed)).toBe(true);
    expect(isFailingRowState(crashed)).toBe(true);
    expect(rowHealth(crashed)).toBe('error');

    const notDeployed = mkRow({ target: 'cloud_run', state: 'not-deployed', state_kind: 'not-deployed' });
    expect(isDeployedRow(notDeployed)).toBe(false);
    expect(isServingRow(notDeployed)).toBe(false);
    expect(isActiveRow(notDeployed)).toBe(false);

    const unknownWithEnv = mkRow({ target: 'cloud_run', env: 'prod', state: 'no access', state_kind: 'unknown' });
    // An unknown row carrying a deployment record/env (such as `no access`) counts as deployed, not serving, not failing.
    expect(isDeployedRow(unknownWithEnv)).toBe(true);
    expect(isServingRow(unknownWithEnv)).toBe(false);
    expect(isActiveRow(unknownWithEnv)).toBe(false);
    expect(isFailingRow(unknownWithEnv)).toBe(false);

    const unknownBare = mkRow({ target: 'cloud_run', env: undefined, you_can: ['view'], state: 'mystery', state_kind: 'unknown' });
    expect(isDeployedRow(unknownBare)).toBe(false);
    const unknownGroup = mkRow({ target: 'substrate', kind: 'group', env: 'prod', state: 'not checked', state_kind: 'unknown' });
    expect(isDeployedRow(unknownGroup)).toBe(false);
  });

  it('never maps any non-serving state_kind to live, ready, or serving in any surface mapper', () => {
    for (const kind of ALL_KINDS) {
      const target = kind === 'local' ? 'local' : kind === 'not-deployed' ? 'none' : 'cloud_run';
      const row = mkRow({ target, state: 'arbitrary', state_kind: kind, env: kind === 'local' ? undefined : 'prod' });
      const depState = deploymentStateOf(row);
      const revState = catalogRevisionStateOf(row);
      const envStatus = deploymentEnvRows([row]).find((r) => r.key === 'prod')?.status;
      const tryLabel = stateLabelOf({
        id: 'billing-prod',
        target: 'cloud_run',
        region: 'us-central1',
        project: 'proj',
        resourceName: 'projects/proj/locations/us-central1/services/billing',
        state: depState,
        stateKind: kind,
        labels: {},
        matchesApp: true,
      });
      const fStatus = fleetStatus([
        {
          id: 'billing-prod',
          target: 'cloud_run',
          state: depState,
          stateKind: kind,
          name: 'billing',
          variant: 'main',
          updatedAt: 0,
        },
      ]);

      if (kind === 'serving') {
        expect(depState, kind).toBe('ready');
        expect(revState, kind).toBe('live');
        expect(envStatus, kind).toBe('live');
        expect(tryLabel, kind).toBe(ADK_DEPLOY_STATE_LIVE);
        expect(fStatus, kind).toBe('live');
      } else {
        expect(depState, kind).not.toBe('ready');
        expect(revState, kind).not.toBe('live');
        expect(envStatus, kind).not.toBe('live');
        expect(tryLabel, kind).not.toBe(ADK_DEPLOY_STATE_LIVE);
        expect(fStatus, kind).not.toBe('live');
      }
    }
  });

  it('gives stopped and unknown (no access) cloud_run deployments non-live deployed status instead of local/not-deployed', () => {
    const passEval: FleetEvalFact = {
      source: 'hub',
      runs: 1,
      latest: {
        id: 'r1',
        name: 'r1',
        datasetId: 'ds',
        passRate: 1,
        passed: 5,
        total: 5,
        at: 1000,
        baselineId: null,
        delta: null,
        regressed: 0,
        improved: 0,
        revision: 'abc',
      },
      recent: [],
    };
    const localRow = mkRow({ agent: 'locked-bot', target: 'local', env: undefined, state: 'linked', state_kind: 'local', stage: 'Build' });
    const noAccessRow = mkRow({ agent: 'locked-bot', target: 'cloud_run', env: 'prod', state: 'no access', state_kind: 'unknown', you_can: ['view'], stage: 'Prod' });
    const [locked] = fleetAgentsFromHubRows(groupRowsByAgent([localRow, noAccessRow]));
    expect(locked.status).toBe('unknown');
    expect(fleetLifecycle(locked, passEval)).toMatchObject({ stage: 'operate', kind: 'unknown' });
    expect(productionCell(locked, false, Date.now()).text).toBe(ADK_DEPLOY_STATE_UNKNOWN);

    const stoppedRow = mkRow({ agent: 'stopped-bot', target: 'cloud_run', env: 'prod', state: 'stopped', state_kind: 'inactive', you_can: ['view'], stage: 'Prod' });
    const [stopped] = fleetAgentsFromHubRows(groupRowsByAgent([
      { ...localRow, agent: 'stopped-bot' },
      stoppedRow,
    ]));
    expect(stopped.status).toBe('stopped');
    expect(fleetLifecycle(stopped, passEval)).toMatchObject({ stage: 'operate', kind: 'stopped' });
    expect(productionCell(stopped, false, Date.now()).text).toBe(ACC_AGENT_DEPLOY_STOPPED);
  });

  it('reads unlisted and serving label rows from state_kind instead of raw strings', () => {
    const unlisted = mkRow({ state: 'custom-unlisted', state_kind: 'unlisted' });
    expect(isUnlisted(unlisted)).toBe(true);
    expect(rowHealth(unlisted)).toBe('unlisted');

    const serving = mkRow({ agent: 'bot', state: 'serving', state_kind: 'serving', stage: 'Prod' });
    const local = mkRow({ agent: 'bot', target: 'local', env: undefined, state: 'linked', state_kind: 'local', stage: 'Build' });
    expect(fleetLabelRow([local, serving], 'bot')).toBe(serving);
  });

  it('maps Deployment summaries using stateKind when present', () => {
    expect(classifyDeploymentState({ state: 'failed', stateKind: 'missing' })).toBe('missing');
    expect(classifyDeploymentState({ state: 'failed', stateKind: 'failed' })).toBe('failed');
    expect(classifyDeploymentState({ state: 'updating', stateKind: 'updating' })).toBe('updating');
    expect(classifyDeploymentState({ state: 'ready', stateKind: 'serving' })).toBe('serving');
    expect(classifyDeploymentState({ state: 'ready', stateKind: 'unknown' })).toBe('unknown');
    expect(classifyDeploymentState({ state: 'failed' })).toBe('failed');
    expect(classifyDeploymentState({ state: 'updating' })).toBe('updating');
    expect(classifyDeploymentState({ state: 'ready' })).toBe('serving');
  });

  it('emits valid state_kind on every row from fixture and scenario sources', async () => {
    const valid = new Set<string>(ALL_KINDS);
    const fixture = await fixtureAgentsList({ all: true });
    expect(fixture.rows.length).toBeGreaterThan(0);
    for (const r of fixture.rows) expect(valid.has(r.state_kind ?? '')).toBe(true);

    const scenario = await createFakeFleetHubClient({ scenario: 'growing', now: Date.UTC(2026, 10, 8) }).listAgents();
    expect(scenario.rows.length).toBeGreaterThan(0);
    for (const r of scenario.rows) expect(valid.has(r.state_kind ?? '')).toBe(true);

    const unl = await fixtureAgentsList({ unlisted: true });
    expect(unl.rows.length).toBeGreaterThan(0);
    for (const r of unl.rows) expect(valid.has(r.state_kind ?? '')).toBe(true);
  });
});
