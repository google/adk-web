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

// Deploy defaults with the hub's facts route gone: plain defaults named after the agent, plus framework, ref
// and harness from its agents-list row, the local row first.
import { describe, expect, it } from 'vitest';
import type { AgentRow } from '../../../hub/index.ts';
import { createFakeHubClient } from '../../../hub/testing/index.ts';
import { getDeployDefaults } from '../../../platform/core/hubMappers.ts';

const row = (fields: Partial<AgentRow>): AgentRow => ({ agent: 'billing_assistant', target: 'local', where: 'x', state: 'linked', you_can: [], stage: 'Build', ...fields });

describe('getDeployDefaults', () => {
  it('takes framework, ref and harness from the local row', async () => {
    const rows = [
      row({ target: 'cloud_run', env: 'prod', ref: 'deployed1', framework: 'other' }),
      row({ framework: 'google-adk', ref: 'abc1234', harness: 'coding' }),
      row({ agent: 'billing-assistant', framework: 'not-this-agent' }),
    ];
    const hub = createFakeHubClient({ listAgents: async () => ({ schema: 'agents-list/v1', rows }) });

    const defaults = await getDeployDefaults(hub, 'billing_assistant');

    expect(defaults).toMatchObject({
      displayName: 'billing_assistant',
      description: '',
      serviceName: 'billing-assistant',
      source: null,
      identity: 'billing-assistant',
      gatewayPolicy: 'default',
      framework: 'google-adk',
      ref: 'abc1234',
      harness: 'coding',
    });
  });

  it('takes the manifest region from the local row (#1216)', async () => {
    const rows = [row({ target: 'cloud_run', env: 'prod', region: 'asia-northeast1' }), row({ region: 'us-east1' })];
    const hub = createFakeHubClient({ listAgents: async () => ({ schema: 'agents-list/v1', rows }) });

    expect((await getDeployDefaults(hub, 'billing_assistant')).manifestRegion).toBe('us-east1');
  });

  it('falls back to plain defaults when the agent has no row or the list fails', async () => {
    const hub = createFakeHubClient({
      listAgents: async () => {
        throw new Error('offline');
      },
    });

    const defaults = await getDeployDefaults(hub, 'billing_assistant');

    expect(defaults.serviceName).toBe('billing-assistant');
    expect(defaults).not.toHaveProperty('framework');
    expect(defaults).not.toHaveProperty('harness');
  });
});
