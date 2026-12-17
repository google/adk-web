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

// The Fleet map header count includes every tile shown on the map, while the folded attention
// summary counts only listed ACC agents with issues (unlisted shadow tiles are not attention).
import { describe, expect, it } from 'vitest';
import type { AgentRow } from '../../../../../hub/types.ts';
import { fleetMapGroupCount, fleetMapGroupSummary } from '../FleetMapGroup.tsx';
import type { ManagerHomeData } from '../../managerHomeContext.tsx';

const row = (r: Partial<AgentRow> & Pick<AgentRow, 'agent'>): AgentRow => ({
  target: 'cloud_run',
  where: 'acme / us-central1',
  state: 'deployed',
  state_kind: 'serving',
  you_can: ['view'],
  stage: 'Prod',
  env: 'prod',
  ...r,
});

const summary = (rows: AgentRow[]) => fleetMapGroupSummary({ scope: { scopedRows: rows }, evals: {} } as unknown as ManagerHomeData);
const count = (rows: AgentRow[]) => fleetMapGroupCount({ scope: { scopedRows: rows }, evals: {} } as unknown as ManagerHomeData);

describe('fleetMapGroupSummary', () => {
  it('counts all shown tiles in header count while ignoring unlisted entries in folded attention summary', () => {
    const unlisted = row({ agent: 'stray', state: 'unlisted', state_kind: 'unlisted', env: undefined, stage: 'Dev' });
    expect(summary([row({ agent: 'billing' }), unlisted, { ...unlisted, agent: 'stray-2' }])).toBe(summary([row({ agent: 'billing' })]));
    expect(count([row({ agent: 'billing' }), unlisted, { ...unlisted, agent: 'stray-2' }])).toBe(3);
  });

  it('has no folded attention line when only unlisted entries exist, while count still matches shown shadow tiles', () => {
    const unlisted = [row({ agent: 'stray', state: 'unlisted', state_kind: 'unlisted', env: undefined, stage: 'Dev' })];
    expect(summary(unlisted)).toBeNull();
    expect(count(unlisted)).toBe(1);
    expect(count([])).toBeNull();
  });

  it('excludes other_service and unlisted group summary rows from the Fleet map header count', () => {
    const rows: AgentRow[] = [
      row({ agent: 'refund-helper' }),
      row({ agent: 'stray-agent', state: 'unlisted', state_kind: 'unlisted', env: undefined, stage: 'Dev' }),
      row({ agent: 'non-agent-svc', state: 'unlisted', state_kind: 'unlisted', env: undefined, stage: 'Dev', other_service: true }),
      row({ agent: 'team-pool', target: 'substrate', where: 'acme / us-central1 / team-pool', state: 'unlisted', state_kind: 'unlisted', env: undefined, kind: 'group' }),
    ];
    expect(count(rows)).toBe(2);
  });
});
