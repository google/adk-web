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

import { afterEach, describe, expect, it, vi } from 'vitest';
import { readJson, validate, type Schema } from '../testing/jsonSchema.ts';
import { HttpHubClient } from '../HttpHubClient.ts';
import { createFixtureHubClient } from '../fixtureSeed.ts';
import { createFakeFleetHubClient } from '../testing/createFakeHubClient.ts';
import { createFakeHubClient } from '../testing/index.ts';
import { DEFAULT_REGION_FALLBACK } from '../hubInfo.ts';
import type { AgentRow, HubInfo } from '../types.ts';
import {
  DEFAULT_HUB_TARGETS,
  applyHubCapabilities,
  applyHubTargets,
  deployableTargets,
  getHubCapabilitiesVersion,
  getTargetCapability,
  isCoreTarget,
  isDeployTarget,
  isEndpointTarget,
  resetHubTargets,
  subscribeHubCapabilities,
  targetCliSlug,
  targetResourceCollection,
  targetSupports,
  targetSupportsDeployOption,
} from '../targets.ts';
import {
  DEFAULT_HUB_ENVIRONMENTS,
  applyHubEnvironments,
  deploymentEnvs,
  envKeyOf,
  envPromotionRankOf,
  envServingRankOf,
  envTierRoleOf,
  isCanonicalTier,
  resetHubEnvironments,
} from '../../lib/environment.ts';
import { agentMaturity } from '../../platform/fleet/readiness.ts';
import { operateDeployment } from '../../platform/core/state.ts';
import { firstDeployedEnv } from '../../platform/core/runtimeScope.ts';
import { agentGroupOf } from '../../platform/fleet/allAgentsModel.ts';
import { agentStageFromHub } from '../../platform/fleet/agentAvatarModel.ts';
import { coreDeploymentTargets } from '../../platform/fleet/fleetMapModel.ts';
import { fleetLabelRow } from '../../platform/fleet/fleetModel.ts';
import { rowMatchesTier } from '../../platform/core/extensionRowsModel.ts';
import { askAgentPredicate, askAgentsFromRows } from '../../platform/ask/askFilters.ts';
import { envForDeployment } from '../../features/deployments/deploymentCardsModel.ts';
import { identityGapsOf, rowModelOf } from '../../features/fleet/home/groups/governanceModel.ts';
import type { Deployment } from '../adkTypes.ts';

function withUnionTypes(schema: Schema): Schema {
  return JSON.parse(JSON.stringify(schema), (_key, value) => {
    if (value && Array.isArray(value.type)) {
      const { type, ...rest } = value;
      return { ...rest, anyOf: (type as string[]).map((t) => ({ type: t })) };
    }
    return value;
  });
}

const INFO_SCHEMA = withUnionTypes(readJson('schemas/hub-info-v1.schema.json') as Schema);
const DEFAULTS_CONTRACT = readJson('schemas/hub-info-defaults.json') as {
  default_region: string;
  targets: typeof DEFAULT_HUB_TARGETS;
  environments: typeof DEFAULT_HUB_ENVIRONMENTS;
};

const row = (over: Partial<AgentRow>): AgentRow => ({
  agent: 'support-bot',
  target: 'cloud_run',
  where: 'projects/acme/locations/us-central1/services/bot',
  state: 'serving',
  state_kind: 'serving',
  you_can: ['view', 'chat'],
  stage: 'Dev',
  ...over,
});

afterEach(() => {
  resetHubTargets();
  resetHubEnvironments();
});

describe('hub target capabilities and environment tiers (hub-info/v1)', () => {
  it('exposes core target capabilities from one owner and applies hub-info/v1 updates', async () => {
    expect(isCoreTarget('cloud_run')).toBe(true);
    expect(isCoreTarget('substrate')).toBe(false);
    expect(isDeployTarget('gke')).toBe(true);
    expect(isDeployTarget('other')).toBe(false);
    expect(isEndpointTarget('local')).toBe(false);
    expect(isEndpointTarget('none')).toBe(false);
    expect(isEndpointTarget('substrate')).toBe(true);
    expect(deployableTargets()).toEqual(['agent_runtime', 'cloud_run', 'gke']);
    expect(targetSupports('cloud_run', 'trace_series')).toBe(true);
    expect(targetSupports('other', 'trace_series')).toBe(false);
    expect(targetSupports('agent_runtime', 'live_streaming')).toBe(false);
    expect(targetSupports('cloud_run', 'live_streaming')).toBe(true);
    expect(targetSupportsDeployOption('cloud_run', 'iap')).toBe(true);
    expect(targetSupportsDeployOption('gke', 'iap')).toBe(false);
    expect(targetResourceCollection('agent_runtime')).toBe('reasoningEngines');
    expect(targetResourceCollection('cloud_run')).toBe('services');
    expect(targetCliSlug('agent_runtime')).toBe('agent-runtime');

    // HttpHubClient.getInfo() applies hub-supplied targets and environment aliases.
    const customTargets = DEFAULT_HUB_TARGETS.map((t) =>
      t.id === 'gke' ? { ...t, logs: true, live_status: true } : t,
    );
    const customEnvs = {
      tiers: [...DEFAULT_HUB_ENVIRONMENTS.tiers],
      promotion_order: [...DEFAULT_HUB_ENVIRONMENTS.promotion_order],
      serving_order: [...DEFAULT_HUB_ENVIRONMENTS.serving_order],
      aliases: { ...DEFAULT_HUB_ENVIRONMENTS.aliases, canary_live: 'prod' },
    };
    const payload: HubInfo = {
      schema: 'hub-info/v1',
      api_version: 'v1',
      contract_version: '1.0',
      min_contract_version: '1.0',
      cli: { cli_version: '2.0.0', extensions: [] },
      targets: customTargets,
      environments: customEnvs,
    };
    expect(validate(payload, INFO_SCHEMA)).toEqual([]);

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify(payload), { status: 200, headers: { 'content-type': 'application/json' } }),
    );
    const client = new HttpHubClient('/api/v1', fetchMock as unknown as typeof fetch);
    await client.getInfo();

    expect(targetSupports('gke', 'logs')).toBe(true);
    expect(targetSupports('gke', 'live_status')).toBe(true);
    expect(envKeyOf('canary_live')).toBe('prod');

    applyHubTargets(DEFAULT_HUB_TARGETS);
    applyHubEnvironments(DEFAULT_HUB_ENVIRONMENTS);
    expect(targetSupports('gke', 'logs')).toBe(false);
  });

  it('emits schema-valid targets and environments from OfflineHubClient and FakeFleetHubClient', async () => {
    const fixtureInfo = await createFixtureHubClient().getInfo();
    expect(validate(fixtureInfo, INFO_SCHEMA)).toEqual([]);
    expect(fixtureInfo.targets?.map((t) => t.id)).toEqual(['local', 'agent_runtime', 'cloud_run', 'gke', 'other', 'none']);
    expect(fixtureInfo.environments?.tiers).toEqual(['dev', 'staging', 'prod']);

    const scenarioClient = createFakeFleetHubClient({ scenario: 'growing', now: Date.parse('2026-11-13T12:00:00Z') });
    const scenarioInfo = await scenarioClient.getInfo();
    expect(validate(scenarioInfo, INFO_SCHEMA)).toEqual([]);
    expect(scenarioInfo.targets?.length).toBe(6);
    expect(scenarioInfo.environments?.aliases.stage).toBe('staging');
  });
});

describe('environment tier ranking replaces PROD_ENVS and deprecated row.stage', () => {
  it('ranks a declared tier:prod env named production or eu-live as prod in readiness, and honors explicit tier:null', () => {
    const prodCustom = agentMaturity([row({ env: 'eu-live', tier: 'prod', stage: 'Dev' })]);
    expect(prodCustom.rungs).toContain('production');

    const prodNamed = agentMaturity([row({ env: 'production', tier: 'prod', stage: 'Dev' })]);
    expect(prodNamed.rungs).toContain('production');

    const explicitUnset = agentMaturity([row({ env: 'production', tier: null, stage: 'Dev' })]);
    expect(explicitUnset.rungs).not.toContain('production');
  });

  it('ranks operateDeployment and firstDeployedEnv by tier and order instead of deprecated stage', async () => {
    const dep = (over: Partial<Deployment>): Deployment => ({
      id: 'd',
      target: 'cloud_run',
      region: 'us-central1',
      project: 'acme',
      resourceName: 'projects/acme/locations/us-central1/services/bot',
      state: 'ready',
      stage: 'Dev',
      labels: {},
      matchesApp: true,
      ...over,
    });
    const picked = operateDeployment([
      dep({ id: 'dev-1', env: 'dev', tier: 'dev', order: 0 }),
      dep({ id: 'prod-1', env: 'production', tier: 'prod', order: 2 }),
      dep({ id: 'prod-0', env: 'us-prod', tier: 'prod', order: 1 }),
    ]);
    expect(picked?.id).toBe('prod-0');

    const client = createFakeHubClient({
      listAgents: async () => ({
        schema: 'agents-list/v1',
        rows: [
          row({ env: 'dev', tier: 'dev', order: 0, stage: 'Dev' }),
          row({ env: 'production', tier: 'prod', order: 1, stage: 'Dev' }),
        ],
      }),
    });
    expect(await firstDeployedEnv(client, 'support-bot')).toBe('production');
  });

  it('derives agentGroupOf stage, rowMatchesTier, askFilters, and governanceModel prod checks from envTierRoleOf', () => {
    const prodRow = row({
      env: 'eu-live',
      tier: 'prod',
      stage: 'Dev',
      model: 'gemini-3.8-flash',
      identity: '123-compute@developer.gserviceaccount.com',
    });
    const unsetProdNamedRow = row({
      env: 'production',
      tier: null,
      stage: 'Dev',
      model: 'gemini-2.5-flash',
      identity: '456-compute@developer.gserviceaccount.com',
    });

    expect(envTierRoleOf(prodRow)).toBe('prod');
    expect(envTierRoleOf(unsetProdNamedRow)).toBeNull();

    // allAgentsModel: declared prod tier wins over stale stage: 'Dev'.
    expect(agentGroupOf('support-bot', [prodRow]).stage).toBe('Prod');

    // extensionRowsModel: rowMatchesTier reads tier, not raw stage.
    expect(rowMatchesTier(prodRow, 'prod')).toBe(true);
    expect(rowMatchesTier(unsetProdNamedRow, 'prod')).toBe(false);

    // askFilters: custom prod-tier env matches env:prod; explicit tier:null and serving dev rows do not match env:prod.
    const devRow = row({ env: 'dev', tier: 'dev', model: 'gemini-dev' });
    const fleet = askAgentsFromRows([
      { ...prodRow, agent: 'prod-bot' },
      { ...unsetProdNamedRow, agent: 'unset-bot' },
      { ...devRow, agent: 'dev-bot' },
    ]);
    const prodPred = askAgentPredicate([{ kind: 'field', field: 'env', op: 'is', value: 'prod', label: 'env: prod' }]);
    expect(fleet.agents.filter(prodPred).map((a) => a.name)).toEqual(['prod-bot']);

    // governanceModel: prefers tier:prod model and flags identity gaps only on true prod rows.
    expect(rowModelOf([devRow, prodRow])).toBe('gemini-3.8-flash');
    const gaps = identityGapsOf({
      byAgent: new Map([
        ['prod-bot', [prodRow]],
        ['unset-bot', [unsetProdNamedRow]],
      ]),
      ownersByAgent: new Map(),
    } as Parameters<typeof identityGapsOf>[0]);
    expect(gaps?.production).toBe(1);
    expect(gaps?.gaps.map((g) => g.agent)).toEqual(['prod-bot']);
  });

  it('matches checked-in hub-info-defaults.json parity contract', () => {
    expect(DEFAULT_REGION_FALLBACK).toBe(DEFAULTS_CONTRACT.default_region);
    expect(DEFAULT_HUB_TARGETS).toEqual(DEFAULTS_CONTRACT.targets);
    expect(DEFAULT_HUB_ENVIRONMENTS).toEqual(DEFAULTS_CONTRACT.environments);
  });

  it('reads dynamic coreDeploymentTargets and deploymentEnvs after hub updates (no import-time snapshots)', () => {
    applyHubTargets(
      DEFAULT_HUB_TARGETS.map((t) => (t.id === 'other' ? { ...t, deployable: true } : t)),
    );
    expect(coreDeploymentTargets()).toEqual(['local', 'agent_runtime', 'cloud_run', 'gke', 'other']);

    applyHubEnvironments({
      ...DEFAULT_HUB_ENVIRONMENTS,
      tiers: ['dev', 'qa', 'staging', 'prod'],
      promotion_order: ['dev', 'qa', 'staging', 'prod'],
      serving_order: ['prod', 'staging', 'qa', 'dev'],
    });
    expect(deploymentEnvs()).toEqual(['dev', 'qa', 'staging', 'prod']);
    expect(isCanonicalTier('qa')).toBe(true);
    expect(
      envForDeployment({
        id: 'd1',
        target: 'cloud_run',
        region: 'us-central1',
        project: 'p',
        resourceName: 'projects/p/locations/us-central1/services/s',
        state: 'ready',
        labels: {},
        matchesApp: true,
        env: 'qa',
      }),
    ).toEqual({ envKey: 'qa', envLabel: 'qa' });
  });

  it('guards prototype keys, validates wire entries and input.tier, resets on omission, notifies subscribers, and applies in Fixture/Scenario getInfo', async () => {
    // Prototype keys must never resolve to Object.prototype functions.
    expect(envKeyOf('toString')).toBe('tostring');
    expect(envKeyOf('constructor')).toBe('constructor');
    expect(envKeyOf('__proto__')).toBe('__proto__');
    expect(envServingRankOf('toString')).toBe(3);
    expect(envPromotionRankOf('constructor')).toBe(3);
    expect(envTierRoleOf({ env: 'toString' })).toBeNull();
    // Unrecognized explicit tier is rejected like CLI row_tier.
    expect(envTierRoleOf({ env: 'live', tier: 'canary' as never })).toBeNull();

    // Subscriber notifications fire on apply and reset.
    const listener = vi.fn();
    const unsub = subscribeHubCapabilities(listener);
    const v0 = getHubCapabilitiesVersion();

    // Malformed target entry missing deploy_options never throws.
    applyHubTargets([
      { ...DEFAULT_HUB_TARGETS[2], deploy_options: undefined as unknown as string[] },
      { id: '' } as never,
    ]);
    expect(getHubCapabilitiesVersion()).toBeGreaterThan(v0);
    expect(listener).toHaveBeenCalled();
    expect(() => targetSupportsDeployOption('cloud_run', 'iap')).not.toThrow();
    expect(targetSupportsDeployOption('cloud_run', 'iap')).toBe(false);

    // Omitting targets/environments in applyHubCapabilities resets back to defaults.
    applyHubCapabilities({});
    expect(targetSupportsDeployOption('cloud_run', 'iap')).toBe(true);

    // OfflineHubClient.getInfo (fixture and scenario seeds) also applies capabilities (resetting stale overrides).
    applyHubTargets(DEFAULT_HUB_TARGETS.map((t) => (t.id === 'gke' ? { ...t, logs: true } : t)));
    expect(targetSupports('gke', 'logs')).toBe(true);
    await createFixtureHubClient().getInfo();
    expect(targetSupports('gke', 'logs')).toBe(false);

    applyHubTargets(DEFAULT_HUB_TARGETS.map((t) => (t.id === 'gke' ? { ...t, logs: true } : t)));
    const scenarioClient = createFakeFleetHubClient({ scenario: 'growing', now: Date.parse('2026-11-13T12:00:00Z') });
    await scenarioClient.getInfo();
    expect(targetSupports('gke', 'logs')).toBe(false);

    unsub();
  });

  it('ranks agentStageFromHub and fleetLabelRow by tier/order and allows unknown targets for live streaming', () => {
    const prodRow = row({ env: 'eu-live', tier: 'prod', stage: 'Dev', state: 'deployed' });
    const devRow = row({ env: 'dev', tier: 'dev', stage: 'Dev', state: 'deployed' });
    expect(agentStageFromHub([prodRow])).toBe('production');
    expect(fleetLabelRow([devRow, prodRow], 'support-bot')?.env).toBe('eu-live');
    // Unknown extension target has no explicit live_streaming: false refusal.
    expect(getTargetCapability('substrate')?.live_streaming === false).toBe(false);
    expect(getTargetCapability('agent_runtime')?.live_streaming === false).toBe(true);
  });
});
