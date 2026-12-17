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
import type { AgentRow } from '../../../hub/types.ts';
import { agentEnvironmentPlanOf } from '../agentEnvironmentsModel.ts';
import { agentActivityOf } from '../agentAvatarModel.ts';

const local = (environments?: AgentRow['environments']): AgentRow => ({
  agent: 'bot',
  target: 'local',
  where: '~/bot',
  state: 'linked',
  state_kind: 'local',
  you_can: ['view', 'deploy', 'eval'],
  stage: 'Build',
  ...(environments ? { environments } : {}),
});

const deployed = (env: string, over: Partial<AgentRow> = {}): AgentRow => ({
  agent: 'bot',
  env,
  target: 'cloud_run',
  where: `projects/p/locations/us-central1/services/bot-${env}`,
  state: 'deployed',
  state_kind: 'serving',
  you_can: ['view', 'chat'],
  stage: over.tier === 'prod' ? 'Prod' : over.tier === 'staging' ? 'Staging' : 'Dev',
  ...over,
});

describe('agentEnvironmentPlanOf', () => {
  it('computes declared, deployed, prodEnv, furthestEnv, and metaOf from one ordered environments list', () => {
    const plan = agentEnvironmentPlanOf([
      local([
        { name: 'sandbox', tier: 'dev' },
        { name: 'qa', tier: 'staging' },
        { name: 'eu-live', tier: 'prod' },
        { name: 'legacy', tier: null },
      ]),
      deployed('sandbox', { tier: 'dev', order: 0 }),
      deployed('eu-live', { tier: 'prod', order: 2 }),
      deployed('legacy', { tier: null, order: 3 }),
    ]);

    expect(plan.declared.map((d) => [d.name, d.tier, d.order])).toEqual([
      ['sandbox', 'dev', 0],
      ['qa', 'staging', 1],
      ['eu-live', 'prod', 2],
      ['legacy', null, 3],
    ]);
    expect(plan.hasProdDeployed).toBe(true);
    expect(plan.prodEnv).toBe('eu-live');
    expect(plan.declaredProdEnv).toBe('eu-live');
    expect(plan.furthestEnv).toBe('eu-live');
    expect(plan.metaOf('qa')).toEqual({ env: 'qa', tier: 'staging', order: 1 });
    expect(plan.nextTargetEnv()).toBeNull();
  });

  it('never walks backwards, skips undeclared-tier targets, and never defaults deploy dialog to prod', () => {
    const reverse = agentEnvironmentPlanOf([
      local([
        { name: 'eu-live', tier: 'prod' },
        { name: 'qa', tier: 'staging' },
        { name: 'sandbox', tier: 'dev' },
      ]),
    ]);
    expect(reverse.nextTargetEnv()).toBe('sandbox');
    expect(reverse.deployDialogOptions()).toMatchObject({
      environments: ['eu-live', 'qa', 'sandbox'],
      defaultEnv: 'sandbox',
    });

    const prodOnly = agentEnvironmentPlanOf([local([{ name: 'eu-live', tier: 'prod' }])]);
    expect(prodOnly.deployDialogOptions()).toMatchObject({
      environments: ['dev', 'eu-live'],
      defaultEnv: 'dev',
    });

    const withUnsetMiddle = agentEnvironmentPlanOf([
      local([
        { name: 'dev', tier: 'dev' },
        { name: 'untyped', tier: null },
        { name: 'prod', tier: 'prod' },
      ]),
      deployed('dev', { tier: 'dev', order: 0 }),
    ]);
    expect(withUnsetMiddle.nextTargetEnv()).toBe('prod');
  });

  it('recognizes a stopped or serving custom prod-tier environment in agentActivityOf', () => {
    const stopped = agentActivityOf({
      agent: 'bot',
      rows: [deployed('eu-live', { tier: 'prod', state: 'stopped', state_kind: 'inactive' })],
    });
    expect(stopped.status).toBe('stopped');
    expect(stopped.activity).toMatch(/production/i);

    const serving = agentActivityOf({
      agent: 'bot',
      rows: [deployed('eu-live', { tier: 'prod', state: 'deployed', state_kind: 'serving' })],
    });
    expect(serving.status).toBe('ready');
  });
});
