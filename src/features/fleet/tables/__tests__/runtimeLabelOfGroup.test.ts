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
import type { AgentRow } from '../../../../hub/types.ts';
import { agentGroupOf } from '../../../../platform/fleet/allAgentsModel.ts';
import { runtimeLabelOfGroup } from '../CatalogCells.tsx';

const row = (over: Partial<AgentRow>): AgentRow => ({
  agent: 'my-agent',
  target: 'agent_runtime',
  where: 'proj / us-east1',
  state: 'deployed',
  state_kind: 'serving',
  you_can: ['view', 'chat'],
  stage: 'Dev',
  ...over,
});

describe('tier-first, then most recent runtime for Home Runtime column', () => {
  it('picks prod over a more recently updated dev deployment', () => {
    const group = agentGroupOf('my-agent', [
      row({ target: 'local', state: 'linked', state_kind: 'local', stage: 'Build' }),
      row({ target: 'agent_runtime', env: 'dev', tier: 'dev', stage: 'Dev', update_time: '2026-12-10T10:30:00Z' }),
      row({ target: 'cloud_run', env: 'prod', tier: 'prod', stage: 'Prod', update_time: '2026-12-10T10:00:00Z' }),
    ]);

    expect(group.env).toBe('prod');
    expect(group.runtime).toBe('Cloud Run');
    expect(runtimeLabelOfGroup(group)).toBe('Cloud Run');
  });

  it('picks Cloud Run when Cloud Run was deployed more recently within the same tier', () => {
    const group = agentGroupOf('my-agent', [
      row({ target: 'local', state: 'linked', state_kind: 'local', stage: 'Build' }),
      row({ target: 'agent_runtime', env: 'dev', update_time: '2026-12-10T10:00:00Z' }),
      row({ target: 'cloud_run', env: 'dev', update_time: '2026-12-10T10:15:00Z' }),
    ]);

    expect(group.runtime).toBe('Cloud Run');
    expect(runtimeLabelOfGroup(group)).toBe('Cloud Run');
  });

  it('picks Agent Runtime when Agent Runtime was updated more recently within the same tier', () => {
    const group = agentGroupOf('my-agent', [
      row({ target: 'cloud_run', env: 'staging', stage: 'Staging', update_time: '2026-12-10T10:00:00Z' }),
      row({ target: 'agent_runtime', env: 'staging', stage: 'Staging', update_time: '2026-12-10T10:20:00Z' }),
    ]);

    expect(group.runtime).toBe('Agent Runtime');
    expect(runtimeLabelOfGroup(group)).toBe('Agent Runtime');
  });

  it('falls back to create_time when update_time is absent within the same tier', () => {
    const group = agentGroupOf('my-agent', [
      row({ target: 'agent_runtime', env: 'dev', create_time: '2026-12-10T08:00:00Z' }),
      row({ target: 'cloud_run', env: 'dev', create_time: '2026-12-10T09:00:00Z' }),
    ]);

    expect(group.runtime).toBe('Cloud Run');
    expect(runtimeLabelOfGroup(group)).toBe('Cloud Run');
  });

  it('prefers higher serving tier over array order when timestamps are absent', () => {
    const group = agentGroupOf('my-agent', [
      row({ target: 'agent_runtime', env: 'dev', stage: 'Dev' }),
      row({ target: 'cloud_run', env: 'staging', stage: 'Staging' }),
    ]);

    expect(group.env).toBe('staging');
    expect(group.runtime).toBe('Cloud Run');
    expect(runtimeLabelOfGroup(group)).toBe('Cloud Run');
  });
});
