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
import type { AgentRow } from '../../../hub/index.ts';
import { activeDeploymentRevisionOf, deploymentRowRevisionOf } from '../agentDeploymentsModel.ts';

const mkRow = (overrides: Partial<AgentRow>): AgentRow => ({
  agent: 'refund-helper',
  env: 'dev',
  target: 'cloud_run',
  where: 'proj / us-central1',
  state: 'deployed',
  state_kind: 'serving',
  you_can: ['view', 'chat'],
  stage: 'Dev',
  ...overrides,
});

describe('deploymentRowRevisionOf', () => {
  it('returns trimmed git ref when present even when active_revision is also set', () => {
    expect(
      deploymentRowRevisionOf({ ref: '  abc1234  ', active_revision: 'refund-helper-ffgcs-00001-mkj' }),
    ).toBe('abc1234');
  });

  it('falls back to active_revision when ref is absent or blank', () => {
    expect(deploymentRowRevisionOf({ active_revision: 'refund-helper-ffgcs-00001-mkj' })).toBe(
      'refund-helper-ffgcs-00001-mkj',
    );
    expect(deploymentRowRevisionOf({ ref: '   ', active_revision: ' 5 ' })).toBe('5');
  });

  it('returns null when neither ref nor active_revision has text', () => {
    expect(deploymentRowRevisionOf({})).toBeNull();
    expect(deploymentRowRevisionOf({ ref: ' ', active_revision: '' })).toBeNull();
  });
});

describe('activeDeploymentRevisionOf', () => {
  it('picks the highest-tier serving environment first (Production before Staging and Dev)', () => {
    const rows: AgentRow[] = [
      mkRow({ env: 'dev', stage: 'Dev', ref: 'dev1111' }),
      mkRow({ env: 'staging', stage: 'Staging', active_revision: 'svc-stg-00002-aaa' }),
      mkRow({ env: 'prod', stage: 'Prod', active_revision: 'svc-prod-00009-zzz' }),
    ];
    expect(activeDeploymentRevisionOf(rows)).toBe('svc-prod-00009-zzz');
  });

  it('falls through to lower-tier rows when the highest-tier row has no revision', () => {
    const rows: AgentRow[] = [
      mkRow({ env: 'prod', stage: 'Prod' }),
      mkRow({ env: 'dev', stage: 'Dev', active_revision: 'svc-dev-00001-mkj' }),
    ];
    expect(activeDeploymentRevisionOf(rows)).toBe('svc-dev-00001-mkj');
  });

  it('returns null for empty rows or rows with no revisions', () => {
    expect(activeDeploymentRevisionOf([])).toBeNull();
    expect(activeDeploymentRevisionOf([mkRow({})])).toBeNull();
  });
});
