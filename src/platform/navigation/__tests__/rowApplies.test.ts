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

// The one stage rule (`accStageVerdict`): every stage against each kind of agent, from plain facts.
import { describe, expect, it } from 'vitest';
import type { AgentRow } from '../../../hub/index.ts';
import { nativeAgentTabs } from '../../extensions/replacesGuard.ts';
import { buildStageFactsFromRows, stageApplies, stageVerdict, type StageFacts, type StageId } from '../rowApplies.ts';

const STAGES: StageId[] = ['inspector', 'playground', 'eval-runs', 'datasets', 'deployments', 'sessions', 'traces', 'logs', 'monitoring', 'policy', 'gates', 'capabilities', 'instances'];

const facts = (
  patch: Partial<StageFacts> & {
    driver?: string;
    hasEvalData?: boolean;
    noEndpointTabs?: { hasEvals: boolean; hasTraces: boolean };
    hooks?: readonly string[];
  },
): StageFacts => {
  const { driver, hasEvalData, noEndpointTabs, hooks, ...rest } = patch;
  return {
    allowedNativeTabs: nativeAgentTabs({ driver, hasEvalData: hasEvalData ?? false, noEndpoint: noEndpointTabs, hooks }),
    noEndpoint: Boolean(noEndpointTabs ?? rest.noEndpoint),
    isAdk: driver === undefined || driver === 'adk',
    playgroundReplaced: false,
    youCan: ['view', 'chat', 'build'],
    hasLocalRepo: true,
    extensionLabel: '',
    extension: '',
    runsOn: 'Cloud Run',
    page: () => ({ matches: false, localOnly: false }),
    ...rest,
  };
};

const appliesTo = (f?: StageFacts) => STAGES.filter((s) => stageApplies(s, f));

describe('accStageApplies', () => {
  it('applies to every stage with no facts (no agent in scope, or not loaded yet)', () => {
    expect(appliesTo(undefined)).toEqual(STAGES);
  });

  it('gives a no-endpoint evals-only agent Eval runs (and Issues) and nothing else', () => {
    const f = facts({
      noEndpointTabs: { hasEvals: true, hasTraces: false },
      youCan: ['view'],
      hasLocalRepo: false,
      page: () => ({ matches: true, localOnly: false }),
    });
    expect(appliesTo(f)).toEqual(['eval-runs']);
    expect(stageVerdict('datasets', f)).toEqual({ applies: false, reason: 'not-offered' });
    expect(stageVerdict('policy', f)).toEqual({ applies: false, reason: 'not-offered' });
  });

  it('gives an extension agent Traces (and Eval runs with eval data, plus Issues), not the ADK stages', () => {
    const f = facts({ driver: 'substrate', extensionLabel: 'Substrate', youCan: ['view', 'chat'] });
    expect(appliesTo(f)).toEqual(['traces']);
    expect(stageVerdict('logs', f)).toEqual({ applies: false, reason: 'extension' });
    expect(stageVerdict('instances', f)).toEqual({ applies: false, reason: 'extension' });
    expect(appliesTo(facts({ driver: 'substrate', hasEvalData: true }))).toEqual(['eval-runs', 'traces']);
  });

  it('gives an extension agent the stages its declared hooks serve, whatever eval data it has', () => {
    const substrate = facts({ driver: 'substrate', hooks: ['agents.list', 'tabs', 'traces', 'panels', 'evals', 'metrics', 'actions'] });
    expect(appliesTo(substrate)).toEqual(['eval-runs', 'traces']);
    const harbor = facts({ driver: 'harbor', hooks: ['evals'] });
    expect(appliesTo(harbor)).toEqual(['eval-runs']);
    const panelsOnly = facts({ driver: 'quiet', hooks: ['agents.list', 'panels'], hasEvalData: true });
    expect(appliesTo(panelsOnly)).toEqual([]);
    expect(stageVerdict('traces', panelsOnly)).toEqual({ applies: false, reason: 'extension' });
    expect(stageVerdict('eval-runs', panelsOnly)).toEqual({ applies: false, reason: 'extension' });
  });

  it('lets an extension agent reach an archetype page whose own matches says yes', () => {
    const f = facts({ driver: 'substrate', page: (id) => ({ matches: id === 'instances', localOnly: false }) });
    expect(stageApplies('instances', f)).toBe(true);
  });

  it('gives a native agent every native stage, and an archetype page only when it matches', () => {
    const f = facts({ page: (id) => ({ matches: id === 'policy', localOnly: id === 'capabilities' }) });
    expect(appliesTo(f)).toEqual(['inspector', 'playground', 'eval-runs', 'datasets', 'deployments', 'traces', 'monitoring', 'policy', 'gates']);
    expect(stageVerdict('instances', f)).toEqual({ applies: false, reason: 'not-offered' });
  });

  it('says "no local repo" for a local-only page of a deployed-only agent', () => {
    const f = facts({ hasLocalRepo: false, page: (id) => ({ matches: false, localOnly: id === 'capabilities' }) });
    expect(stageVerdict('capabilities', f)).toEqual({ applies: false, reason: 'no-local-repo' });
    expect(stageVerdict('instances', f)).toEqual({ applies: false, reason: 'not-offered' });
  });

  it('needs chat or build in you_can for the Playground, unless an extension replaces it', () => {
    expect(stageVerdict('playground', facts({ youCan: ['view'] }))).toEqual({ applies: false, reason: 'view-only' });
    expect(stageApplies('playground', facts({ youCan: ['view', 'build'] }))).toBe(true);
    expect(stageApplies('playground', facts({ youCan: null }))).toBe(true);
    expect(stageApplies('playground', facts({ youCan: ['view'], playgroundReplaced: true }))).toBe(true);
  });
});

describe('buildStageFactsFromRows', () => {
  const defaultTabState = {
    allowedNativeTabs: ['overview', 'playground', 'traces'],
    noEndpoint: false,
    isAdk: true,
  };

  it('returns null youCan and null hasLocalRepo when the agent has no rows', () => {
    const f = buildStageFactsFromRows({ app: 'unknown_agent', rows: [], tabState: defaultTabState });
    expect(f.youCan).toBeNull();
    expect(f.hasLocalRepo).toBeNull();
    expect(f.runsOn).toBe('');
    expect(stageApplies('playground', f)).toBe(true);
  });

  it('merges you_can, detects local repo, and resolves extension metadata from listed rows', () => {
    const rows: AgentRow[] = [
      { agent: 'billing', target: 'local', where: 'agents/billing', state: 'linked', you_can: ['build'], stage: 'Build' },
      { agent: 'billing', target: 'cloud_run', env: 'prod', where: 'p / us-central1', state: 'serving', you_can: ['view', 'chat'], stage: 'Prod' },
    ];
    const f = buildStageFactsFromRows({
      app: 'billing',
      rows,
      tabState: defaultTabState,
      page: (id) => ({ matches: id === 'capabilities', localOnly: true }),
    });
    expect(f.youCan).toEqual(['build', 'view', 'chat']);
    expect(f.hasLocalRepo).toBe(true);
    expect(f.extension).toBe('');
    expect(f.extensionLabel).toBe('');
    expect(f.runsOn).toBe('Local');
    expect(f.page('capabilities')).toEqual({ matches: true, localOnly: true });
    expect(stageApplies('playground', f)).toBe(true);

    const extRows: AgentRow[] = [
      { agent: 'elia', target: 'substrate', kind: 'actor', where: 'p / z / c / f', state: 'awake', you_can: ['view'], stage: 'Prod', extension: 'substrate', extension_label: 'Substrate' },
    ];
    const extFacts = buildStageFactsFromRows({
      app: 'elia',
      rows: extRows,
      tabState: { allowedNativeTabs: ['overview', 'traces'], noEndpoint: false, isAdk: false },
    });
    expect(extFacts.extension).toBe('substrate');
    expect(extFacts.extensionLabel).toBe('Substrate');
    expect(extFacts.runsOn).toBe('Substrate');
    expect(stageVerdict('playground', extFacts)).toEqual({ applies: false, reason: 'extension' });
  });

  it('derives tabs and you_can from unlisted rows when no listed rows exist', () => {
    const deployableUnlisted: AgentRow[] = [
      { agent: 'shadow_svc', target: 'cloud_run', where: 'p / us-central1', state: 'serving', state_kind: 'unlisted', you_can: ['view'], stage: 'Prod' },
    ];
    const deployableFacts = buildStageFactsFromRows({
      app: 'shadow_svc',
      rows: deployableUnlisted,
      tabState: { ...defaultTabState, noEndpoint: true, playgroundReplacement: { id: 'custom' } },
      page: () => ({ matches: true, localOnly: false }),
    });
    expect(deployableFacts.allowedNativeTabs).toEqual(['overview', 'playground', 'deployments']);
    expect(deployableFacts.youCan).toEqual(['view']);
    expect(deployableFacts.hasLocalRepo).toBe(false);
    expect(deployableFacts.noEndpoint).toBe(false);
    expect(deployableFacts.playgroundReplaced).toBe(false);
    expect(deployableFacts.page('policy')).toEqual({ matches: false, localOnly: false });
    expect(stageVerdict('playground', deployableFacts)).toEqual({ applies: false, reason: 'view-only' });

    const nonDeployableUnlisted: AgentRow[] = [
      { agent: 'shadow_none', target: 'none', where: 'p / us-central1', state: 'stopped', state_kind: 'unlisted', you_can: ['chat'], stage: 'Build' },
    ];
    const nonDeployableFacts = buildStageFactsFromRows({
      app: 'shadow_none',
      rows: nonDeployableUnlisted,
      tabState: defaultTabState,
    });
    expect(nonDeployableFacts.allowedNativeTabs).toEqual(['overview']);
    expect(nonDeployableFacts.youCan).toEqual([]);
    expect(stageApplies('playground', nonDeployableFacts)).toBe(false);
  });
});
