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
import {
  ACC_ENV_DEV,
  ACC_ENV_LOCAL,
  ACC_ENV_PROD,
  ACC_ENV_STAGING,
  ACC_OVERVIEW_ENV_DEV,
  ACC_OVERVIEW_ENV_LOCAL,
  ACC_OVERVIEW_ENV_PROD,
  ACC_OVERVIEW_ENV_STAGING,
} from '../../../copy.ts';
import { createFakeFleetHubClient } from '../../../hub/testing/createFakeHubClient.ts';
import { deploymentEnvironments } from '../../../hub/fixtureEnvironments.ts';
import { fleetKpiCatalog } from '../../../platform/metrics/fleetKpis.ts';
import { compareEnvPromotion, compareEnvServing, envKeyOf, envLabelOf, envTierRoleOf } from '../environment.ts';

const BANNED_RAW_ENV_LABELS = new Set(['prd', 'prod', 'production', 'stg', 'stage', 'staging', 'dev', 'development', 'Dev', 'Prod']);

function findInvalidEnvLabels(labels: readonly string[]): string[] {
  return labels.filter((label) => !label || BANNED_RAW_ENV_LABELS.has(label));
}

describe('canonical environment naming', () => {
  it('catches representative raw wire codes and abbreviated Dev/Prod while allowing custom env names', () => {
    expect(findInvalidEnvLabels(['prd', 'stg', 'dev', 'Dev', 'Prod', 'canary'])).toEqual([
      'prd',
      'stg',
      'dev',
      'Dev',
      'Prod',
    ]);
    expect(findInvalidEnvLabels(['Production', 'Staging', 'Development', 'Local', 'canary', 'eu-prod'])).toEqual([]);
  });

  it('pins canonical copy constants to Production, Staging, Development, and Local', () => {
    expect([ACC_OVERVIEW_ENV_PROD, ACC_OVERVIEW_ENV_STAGING, ACC_OVERVIEW_ENV_DEV, ACC_OVERVIEW_ENV_LOCAL]).toEqual([
      'Production',
      'Staging',
      'Development',
      'Local',
    ]);
    expect([ACC_ENV_PROD, ACC_ENV_STAGING, ACC_ENV_DEV, ACC_ENV_LOCAL]).toEqual([
      'Production',
      'Staging',
      'Development',
      'Local',
    ]);
  });

  it('normalizes canonical wire aliases and preserves custom environment names verbatim in envLabelOf', () => {
    for (const alias of ['prd', 'prod', 'production', 'PROD', 'Production']) {
      expect(envKeyOf(alias)).toBe('prod');
      expect(envLabelOf(alias)).toBe('Production');
    }
    for (const alias of ['stg', 'stage', 'staging', 'STG', 'Staging']) {
      expect(envKeyOf(alias)).toBe('staging');
      expect(envLabelOf(alias)).toBe('Staging');
    }
    for (const alias of ['dev', 'development', 'DEV', 'Development']) {
      expect(envKeyOf(alias)).toBe('dev');
      expect(envLabelOf(alias)).toBe('Development');
    }
    expect(envKeyOf('local')).toBe('local');
    expect(envLabelOf('local')).toBe('Local');
    expect(envLabelOf('canary')).toBe('canary');
    expect(envLabelOf('prod-eu')).toBe('prod-eu');
    expect(envLabelOf('')).toBe('');
  });

  it('formats Active deployments KPI footer rows as Production, Staging, and Development on sample fleets', async () => {
    const client = createFakeFleetHubClient({ scenario: 'growing', now: Date.parse('2026-11-13T12:00:00Z') });
    const { rows } = await client.listAgents();
    const catalog = fleetKpiCatalog({ rows, series: [], servingRows: rows.length, evals: null });
    const active = catalog.find((e) => e.key === 'active')!.status;
    const labels = active.footer!.rows.map((r) => r.label);
    expect(labels).toEqual(['Production', 'Staging', 'Development']);
    expect(findInvalidEnvLabels(labels)).toEqual([]);
  });

  it('orders environments by tier then manifest order across 2-env, 5-env, multi-prod, and unset-tier shapes', () => {
    const five = [
      { env: 'prod', tier: 'prod' as const, order: 4 },
      { env: 'qa', tier: 'staging' as const, order: 2 },
      { env: 'dev', tier: 'dev' as const, order: 0 },
      { env: 'preprod', tier: 'staging' as const, order: 3 },
      { env: 'test', tier: 'staging' as const, order: 1 },
    ];
    expect([...five].sort(compareEnvPromotion).map((e) => e.env)).toEqual(['dev', 'test', 'qa', 'preprod', 'prod']);
    expect([...five].sort(compareEnvServing).map((e) => e.env)).toEqual(['prod', 'test', 'qa', 'preprod', 'dev']);

    const multiProd = [
      { env: 'eu-prod', tier: 'prod' as const, order: 2 },
      { env: 'dev', tier: 'dev' as const, order: 0 },
      { env: 'us-prod', tier: 'prod' as const, order: 1 },
    ];
    expect([...multiProd].sort(compareEnvServing).map((e) => e.env)).toEqual(['us-prod', 'eu-prod', 'dev']);

    // Explicit null tier stays unset even when deprecated stage is 'Dev'.
    const unset = { env: 'legacy-qa', tier: null, stage: 'Dev' };
    expect(envTierRoleOf(unset)).toBeNull();
    expect(
      [unset, { env: 'dev', tier: 'dev' as const }, { env: 'prod', tier: 'prod' as const }, { env: null }]
        .sort(compareEnvServing)
        .map((e) => e.env),
    ).toEqual(['prod', 'dev', 'legacy-qa', null]);
    // Promotion order matches `_environments.py`: dev < staging < prod < unset.
    expect(
      [{ env: 'prod', tier: 'prod' as const }, unset, { env: 'dev', tier: 'dev' as const }]
        .sort(compareEnvPromotion)
        .map((e) => e.env),
    ).toEqual(['dev', 'prod', 'legacy-qa']);
  });

  it('honors explicit tier in deploymentEnvironments without substring guessing', () => {
    const envs = deploymentEnvironments([
      { id: 'd1', target: 'cloud_run', state: 'ready', variant: 'main', env: 'preprod', tier: null, project: 'p-pre', region: 'us-central1' },
      { id: 'd2', target: 'cloud_run', state: 'ready', variant: 'main', env: 'eu-live', tier: 'prod', project: 'p-eu', region: 'europe-west1' },
    ]);
    expect(envs.map((e) => [e.id, e.tier])).toEqual([
      ['eu-live', 'prod'],
      ['preprod', 'dev'],
    ]);
  });
});
