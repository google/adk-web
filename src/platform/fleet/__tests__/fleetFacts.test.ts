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
import {
  agentDisplayTitleOf,
  agentEnvironmentOf,
  agentsWithIssues,
  discoveredAgentCountOf,
  fleetNameOf,
  hasVisibleFleetRows,
  isAgentRow,
  isCoreAgentRow,
  isCoreServingRow,
  isDeployedRow,
  isExtensionAgentRow,
  isExtensionRow,
  isFleetlessAgentRow,
  isGroupRow,
  isListedAgentRow,
  isRegisteredNoRecordRow,
  isServingRow,
  isShadowAgentRow,
  isUnlisted,
  isUnlistedAgentRow,
  listedAgentNames,
  listedAgentRows,
  needsAttention,
  rowAttention,
  rowHasIssue,
  rowProjectOf,
} from '../fleetFacts.ts';

const row = (agent: string, over: Partial<AgentRow> = {}): AgentRow => ({
  agent,
  env: 'prod',
  target: 'cloud_run',
  where: 'acme-prod / us-central1',
  state: 'serving',
  state_kind: 'serving',
  you_can: ['view'],
  stage: 'Prod',
  ...over,
});

describe('fleetFacts', () => {
  it('classifies listed vs unlisted vs group/other_service/extension-summary rows consistently', () => {
    const coreServing = row('billing_bot');
    const localRepo = row('draft_bot', { env: undefined, target: 'local', where: '~/code/draft_bot', state: 'linked', state_kind: 'local', stage: 'Build' });
    const unlistedAgent = row('shadow_bot', { state: 'unlisted', state_kind: 'unlisted' });
    const otherService = row('billing-api', { other_service: true, state: 'unlisted', state_kind: 'unlisted' });
    const coreGroup = row('fleet-summary', { kind: 'group' });
    const legacyCoreFleet = row('fleet-summary-2', { kind: 'fleet' });
    const extGroup = row('team-fleet', { kind: 'group', target: 'substrate', extension: 'substrate', where: 'p / z / c / team-fleet' });
    const extLegacySummary = row('team-fleet', { target: 'substrate', extension: 'substrate', where: 'p / z / c / team-fleet' });
    const extActor = row('ivy', { kind: 'actor', target: 'substrate', extension: 'substrate', where: 'p / z / c / team-fleet', fleet: 'p / z / c / team-fleet' });
    const extFleetless = row('coder_agent', { kind: 'agent', target: 'harbor', extension: 'harbor', where: 'coder_agent', env: undefined, state: 'eval only', state_kind: 'not-deployed' });
    const unlistedExtSummary = row('team-fleet', { target: 'substrate', extension: 'substrate', where: 'p / z / c / team-fleet', state: 'unlisted', state_kind: 'unlisted' });
    const blankAgent = row('');

    expect(isListedAgentRow(coreServing)).toBe(true);
    expect(isListedAgentRow(localRepo)).toBe(true);
    expect(isListedAgentRow(extActor)).toBe(true);
    expect(isListedAgentRow(extFleetless)).toBe(true);

    for (const nonListed of [unlistedAgent, otherService, coreGroup, legacyCoreFleet, extGroup, extLegacySummary, unlistedExtSummary, blankAgent]) {
      expect(isListedAgentRow(nonListed), nonListed.agent || '<empty>').toBe(false);
    }

    expect(isUnlisted(unlistedAgent)).toBe(true);
    expect(isUnlistedAgentRow(unlistedAgent)).toBe(true);
    expect(isUnlistedAgentRow(otherService)).toBe(false);
    expect(isUnlistedAgentRow(unlistedExtSummary)).toBe(false);
    expect(isUnlistedAgentRow(coreServing)).toBe(false);

    expect(isAgentRow(coreServing)).toBe(true);
    expect(isAgentRow(unlistedAgent)).toBe(true);
    expect(isAgentRow(otherService)).toBe(false);
    expect(isAgentRow(coreGroup)).toBe(false);
    expect(isAgentRow(extLegacySummary)).toBe(false);

    expect(isGroupRow(coreGroup)).toBe(true);
    expect(isGroupRow(legacyCoreFleet)).toBe(true);
    expect(isExtensionRow(extActor)).toBe(true);
    expect(isExtensionRow(unlistedExtSummary)).toBe(false);
    expect(isFleetlessAgentRow(extFleetless)).toBe(true);
    expect(isExtensionAgentRow(extActor)).toBe(true);
    expect(isExtensionAgentRow(extLegacySummary)).toBe(false);
    expect(fleetNameOf('p / z / c / team-fleet')).toBe('team-fleet');
  });

  it('identifies shadow agent rows (unlisted or non-local unregistered) without counting other_service or summaries', () => {
    expect(isShadowAgentRow(row('shadow_bot', { state: 'unlisted', state_kind: 'unlisted' }))).toBe(true);
    expect(isShadowAgentRow(row('unreg_cloud', { registered: false }))).toBe(true);
    expect(isShadowAgentRow(row('local_unreg', { target: 'local', env: undefined, state_kind: 'local', registered: false }))).toBe(false);
    expect(isShadowAgentRow(row('billing-api', { other_service: true, state: 'unlisted', state_kind: 'unlisted' }))).toBe(false);
    expect(isShadowAgentRow(row('team-fleet', { target: 'substrate', extension: 'substrate', where: 'p/z/c/team-fleet', registered: false }))).toBe(false);
  });

  it('derives deployed and serving predicates strictly from listed rows and rowState metadata', () => {
    const serving = row('a', { env: 'prod', state_kind: 'serving' });
    const updating = row('b', { env: 'staging', state_kind: 'updating' });
    const failed = row('c', { env: 'prod', state_kind: 'failed' });
    const inactive = row('d', { env: 'dev', state_kind: 'inactive' });
    const local = row('e', { env: undefined, target: 'local', state_kind: 'local' });
    const unlisted = row('u', { env: 'prod', state_kind: 'unlisted' });
    const otherService = row('o', { env: 'prod', state_kind: 'serving', other_service: true });
    const groupRow = row('g', { env: 'prod', kind: 'group', state_kind: 'serving' });

    expect(isServingRow(serving)).toBe(true);
    expect(isServingRow(updating)).toBe(true);
    for (const r of [failed, inactive, local, unlisted, otherService, groupRow]) {
      expect(isServingRow(r), r.agent).toBe(false);
    }

    expect(isDeployedRow(serving)).toBe(true);
    expect(isDeployedRow(failed)).toBe(true);
    expect(isDeployedRow(inactive)).toBe(true);
    expect(isDeployedRow(local)).toBe(false);
    expect(isDeployedRow(unlisted)).toBe(false);
    expect(isDeployedRow(otherService)).toBe(false);
    expect(isDeployedRow(groupRow)).toBe(false);

    expect([serving, updating, failed, unlisted, otherService, groupRow].filter(isServingRow).map((r) => r.agent)).toEqual(['a', 'b']);
  });

  it('never counts Unlisted or other_service rows toward attention, issues, or listed inventory counts', () => {
    const rows: AgentRow[] = [
      row('alpha', { attention: 'Error rate high' }),
      row('alpha', { env: 'dev', attention: true }),
      row('beta', { attention: '   ' }),
      row('gamma', { state_kind: 'failed' }),
      row('healthy'),
      row('shadow', { state: 'unlisted', state_kind: 'unlisted', attention: 'CrashLoop' }),
      row('svc', { other_service: true, state: 'unlisted', state_kind: 'unlisted', attention: 'Alert' }),
      row('team-fleet', { kind: 'group', target: 'substrate', extension: 'substrate', where: 'p/z/c/team-fleet', attention: '3 dead-lettered' }),
      row('legacy-fleet', { target: 'substrate', extension: 'substrate', where: 'p/z/c/legacy-fleet', attention: 'over budget' }),
    ];

    expect(rowAttention(rows[0])).toBe('Error rate high');
    expect(rowAttention(rows[2])).toBe(true);
    expect(rowAttention(rows[5])).toBeNull();
    expect(rowAttention(rows[6])).toBeNull();
    // Extension fleet group rows keep their own rowAttention for fleet-level banners, while agentsWithIssues counts agents only.
    expect(rowAttention(rows[7])).toBe('3 dead-lettered');

    expect(needsAttention(rows[0])).toBe(true);
    expect(needsAttention(rows[5])).toBe(false);
    expect(rowHasIssue(rows[0])).toBe(true);
    expect(rowHasIssue(rows[3])).toBe(true);
    expect(rowHasIssue(rows[4])).toBe(false);
    expect(rowHasIssue(rows[5])).toBe(false);
    expect(rowHasIssue(rows[7])).toBe(false);

    expect(listedAgentRows(rows).map((r) => r.agent)).toEqual(['alpha', 'alpha', 'beta', 'gamma', 'healthy']);
    expect(listedAgentNames(rows)).toEqual(['alpha', 'beta', 'gamma', 'healthy']);
    expect(agentsWithIssues(rows)).toBe(2);
  });

  it('detects visible fleet rows for Home non-empty check', () => {
    expect(hasVisibleFleetRows([])).toBe(false);
    expect(hasVisibleFleetRows([row('svc', { other_service: true, state_kind: 'unlisted' })])).toBe(false);
    expect(hasVisibleFleetRows([row('shadow', { state_kind: 'unlisted' })])).toBe(true);
    expect(hasVisibleFleetRows([row('team-fleet', { kind: 'group', target: 'substrate', extension: 'substrate', where: 'p/z/c/team-fleet' })])).toBe(true);
    expect(hasVisibleFleetRows([row('alpha')])).toBe(true);
  });

  it('extracts canonical projects across explicit, spaced, extension-slash, and resource paths', () => {
    expect(rowProjectOf({ project: 'p1', where: 'other / y', target: 'cloud_run' })).toBe('p1');
    expect(rowProjectOf({ where: 'acme-prod / us-central1', target: 'cloud_run' })).toBe('acme-prod');
    expect(rowProjectOf({ where: 'acme-prod/us-central1-a/fleet/actor', target: 'ax' })).toBe('acme-prod');
    expect(rowProjectOf({ where: 'projects/acme-prod/locations/us-central1/services/bot', target: 'cloud_run' })).toBe('acme-prod');
    expect(rowProjectOf({ where: '~/code/bot', target: 'local' })).toBeNull();
  });

  it('classifies core rows and keeps failed, missing, or unrecorded cloud deployments out of local environment', () => {
    const prodMissing = row('m', { env: 'prod', state: 'missing', state_kind: 'missing', stage: 'Prod' });
    const devFailed = row('f', { env: 'dev', state: 'failed', state_kind: 'failed', stage: 'Dev' });
    const devUnknown = row('u', { env: undefined, state: 'registered, no record', state_kind: 'unknown', stage: 'Dev', you_can: ['view'] });
    const localOnly = row('l', { env: undefined, target: 'local', where: '~/l', state: 'linked', state_kind: 'local', stage: 'Build' });
    const evalOnly = row('e', { env: undefined, target: 'none', where: 'evals', state: 'Eval results only', state_kind: 'not-deployed', stage: 'Build' });
    const axServing = row('ax-bot', { target: 'ax', extension: 'ax', env: 'dev', state: 'ready', state_kind: 'serving' });

    expect(isCoreAgentRow(prodMissing)).toBe(true);
    expect(isCoreAgentRow(axServing)).toBe(false);
    expect(isCoreServingRow(row('s'))).toBe(true);
    expect(isCoreServingRow(axServing)).toBe(false);
    expect(agentEnvironmentOf([prodMissing, localOnly])).toBe('prod');
    expect(agentEnvironmentOf([devFailed])).toBe('dev');
    expect(agentEnvironmentOf([devUnknown])).toBe('dev');
    expect(agentEnvironmentOf([localOnly])).toBe('local');
    expect(agentEnvironmentOf([evalOnly])).toBeNull();
    expect(agentEnvironmentOf([axServing])).toBeNull();
  });

  it('resolves logical agent display titles without Cloud Run env-suffix hijacking', () => {
    // Multi-env Cloud Run suffixes fall back to canonical agent slug.
    expect(
      agentDisplayTitleOf('issue-triage-workflow', [
        row('issue-triage-workflow', { env: 'canary-us', display_name: 'issue-triage-workflow-canary' }),
        row('issue-triage-workflow', { env: 'eu-staging', display_name: 'issue-triage-workflow-eu' }),
      ]),
    ).toBe('issue-triage-workflow');

    // Single deployed env suffix also falls back to canonical slug.
    expect(
      agentDisplayTitleOf('incident-commander', [
        row('incident-commander', { env: 'dev', display_name: 'incident-commander-dev' }),
      ]),
    ).toBe('incident-commander');

    // Local display_name wins when present.
    expect(
      agentDisplayTitleOf('incident-commander', [
        row('incident-commander', { target: 'local', env: undefined, state: 'not deployed', state_kind: 'local', display_name: 'Incident Commander' }),
        row('incident-commander', { env: 'dev', display_name: 'incident-commander-dev' }),
      ]),
    ).toBe('Incident Commander');

    // Unlisted or registered-no-record Vertex Agent Runtime punctuated title is preserved,
    // while env-suffixed Cloud Run service names fall back to the agent slug.
    expect(
      agentDisplayTitleOf('claims-triage-routing-agent-v2.1', [
        row('claims-triage-routing-agent-v2.1', {
          target: 'agent_runtime',
          env: undefined,
          state: 'registered, no record',
          state_kind: 'unknown',
          display_name: 'Claims Triage & Routing Agent (v2.1)',
        }),
      ]),
    ).toBe('Claims Triage & Routing Agent (v2.1)');
    expect(
      agentDisplayTitleOf('regional-support-cloud', [
        row('regional-support-cloud', {
          target: 'cloud_run',
          env: undefined,
          state: 'registered, no record',
          state_kind: 'unknown',
          display_name: 'regional-support-cloud-dev',
        }),
      ]),
    ).toBe('regional-support-cloud');

    // Mixed listed rows (one human title + one env-suffixed row) preserve the human title.
    expect(
      agentDisplayTitleOf('northstar_intake', [
        row('northstar_intake', { env: 'prod', display_name: 'Northstar Intake Agent' }),
        row('northstar_intake', { env: 'dev', display_name: 'northstar_intake-dev' }),
      ]),
    ).toBe('Northstar Intake Agent');

    // Distinct single human title is preserved.
    expect(
      agentDisplayTitleOf('northstar_intake', [row('northstar_intake', { env: 'prod', display_name: 'Northstar Intake Agent' })]),
    ).toBe('Northstar Intake Agent');
  });

  it('recognizes registered-no-record rows and counts distinct discovered agents', () => {
    expect(isRegisteredNoRecordRow(row('a', { state: 'registered, no record', state_kind: 'unknown' }))).toBe(true);
    expect(isRegisteredNoRecordRow(row('a', { state: 'serving' }))).toBe(false);

    expect(
      discoveredAgentCountOf([
        row('listed-a'),
        row('listed-a', { state: 'unlisted', state_kind: 'unlisted' }),
        row('ghost-1', { state: 'unlisted', state_kind: 'unlisted' }),
        row('ghost-1', { env: 'staging', state: 'unlisted', state_kind: 'unlisted' }),
        row('ghost-2', { state: 'unlisted', state_kind: 'unlisted' }),
        row('bg-svc', { other_service: true, state: 'unlisted', state_kind: 'unlisted' }),
      ]),
    ).toBe(2);
  });
});
