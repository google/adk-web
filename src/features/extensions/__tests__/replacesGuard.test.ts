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

// Extension tab ids and the `replaces` guard: published tab ids match `adkModules.ts`,
// native tabs depend on the agent kind, only `playground` is replaceable by an extension that serves the agent, `project`
// scope beats `user` scope, and invalid or tied claims become diagnostic notes while keeping the tab as an addition.
import { describe, expect, it } from 'vitest';
import type { AgentRow } from '../../../hub/types.ts';
import { ADK_MODULES } from '../../../platform/navigation/modules.ts';
import { noneTraceEnvironments } from '../../../hub/fixtureEnvironments.ts';
import { resolveAgentTabState } from '../../../platform/extensions/agentTabRules.ts';
import {
  NATIVE_ADK_EXTENSION,
  PUBLISHED_AGENT_TAB_IDS,
  REPLACEABLE_AGENT_TAB_IDS,
  isReplaceableTabId,
  nativeAgentTabs,
  resolveExtensionTabs,
  type SourcedExtTabEntry,
} from '../../../platform/extensions/replacesGuard.ts';

const entry = (overrides: Partial<SourcedExtTabEntry> & Pick<SourcedExtTabEntry, 'extension' | 'id' | 'title'>): SourcedExtTabEntry => ({
  scope: 'project',
  group: 'build',
  ...overrides,
});

describe('published agent-view tab ids (#29)', () => {
  it('match the non-global modules in adkModules.ts plus traces (eval-runs, never bare eval)', () => {
    const moduleIds = ADK_MODULES.filter((m) => m.group !== 'global').map((m) => m.id);
    for (const id of moduleIds) expect(PUBLISHED_AGENT_TAB_IDS).toContain(id);
    expect(PUBLISHED_AGENT_TAB_IDS).toContain('inspector');
    expect(PUBLISHED_AGENT_TAB_IDS).toContain('traces');
    expect(PUBLISHED_AGENT_TAB_IDS).not.toContain('eval');
    expect(REPLACEABLE_AGENT_TAB_IDS).toEqual(['playground']);
    expect(isReplaceableTabId('playground')).toBe(true);
    expect(isReplaceableTabId('inspector')).toBe(false);
    expect(isReplaceableTabId('traces')).toBe(false);
    expect(isReplaceableTabId('eval-runs')).toBe(false);
    expect(isReplaceableTabId('eval')).toBe(false);
  });

  it('computes native tabs per #43 Option B: ADK gets all; non-ADK gets Overview and Traces, plus Eval runs when eval data exists', () => {
    expect(nativeAgentTabs({ driver: NATIVE_ADK_EXTENSION, hasEvalData: false })).toEqual(PUBLISHED_AGENT_TAB_IDS);
    expect(nativeAgentTabs({ driver: 'claude-code', hasEvalData: true })).toEqual(['overview', 'eval-runs', 'traces']);
    expect(nativeAgentTabs({ driver: 'claude-code', hasEvalData: false })).toEqual(['overview', 'traces']);
  });

  it('follows the hooks the serving extension declares: Traces needs traces, Eval runs needs evals, whatever the eval data', () => {
    const all = ['agents.list', 'tabs', 'traces', 'evals'];
    expect(nativeAgentTabs({ driver: 'substrate', hasEvalData: false, hooks: all })).toEqual(['overview', 'eval-runs', 'traces']);
    expect(nativeAgentTabs({ driver: 'substrate', hasEvalData: true, hooks: ['agents.list', 'tabs'] })).toEqual(['overview']);
    expect(nativeAgentTabs({ driver: 'harbor', hasEvalData: true, hooks: ['evals'] })).toEqual(['overview', 'eval-runs']);
    expect(nativeAgentTabs({ hasEvalData: false, noEndpoint: { hasEvals: true, hasTraces: false } })).toEqual(['overview', 'eval-runs']);
    expect(nativeAgentTabs({ hasEvalData: false, noEndpoint: { hasEvals: false, hasTraces: true } })).toEqual(['overview', 'traces']);
  });

  it('keeps the native agent on every tab, hooks or not', () => {
    expect(nativeAgentTabs({ driver: NATIVE_ADK_EXTENSION, hasEvalData: false, hooks: [] })).toEqual(PUBLISHED_AGENT_TAB_IDS);
  });

  it('gives eval-only, traces-only, eval+traces their data tabs and gives a mixed (none + endpoint) agent the full tab set plus none trace env', () => {
    const noneRow = (agent: string, over: Partial<AgentRow>): AgentRow => ({
      agent,
      env: 'dev',
      target: 'none',
      where: 'acme-dev',
      state: 'Eval results only',
      you_can: ['view'],
      stage: 'Build',
      ...over,
    });
    const endpointRow: AgentRow = {
      agent: 'mixed',
      env: 'prod',
      target: 'cloud_run',
      where: 'acme-prod / us-central1',
      state: 'serving',
      you_can: ['view', 'chat', 'eval', 'deploy'],
      stage: 'Prod',
    };

    expect(resolveAgentTabState({ app: 'eval-only', hubRows: [noneRow('eval-only', { has_evals: true, has_traces: false })] }).allowedNativeTabs).toEqual([
      'overview',
      'eval-runs',
    ]);
    expect(resolveAgentTabState({ app: 'traces-only', hubRows: [noneRow('traces-only', { has_evals: false, has_traces: true })] }).allowedNativeTabs).toEqual([
      'overview',
      'traces',
    ]);
    expect(resolveAgentTabState({ app: 'both', hubRows: [noneRow('both', { has_evals: true, has_traces: true })] }).allowedNativeTabs).toEqual([
      'overview',
      'eval-runs',
      'traces',
    ]);

    const mixedRows = [noneRow('mixed', { env: 'dev', has_evals: true, has_traces: true }), endpointRow];
    const mixedState = resolveAgentTabState({ app: 'mixed', hubRows: mixedRows });
    expect(mixedState.noEndpoint).toBe(false);
    expect(mixedState.hasEvalData).toBe(true);
    expect(mixedState.allowedNativeTabs).toEqual(PUBLISHED_AGENT_TAB_IDS);
    expect(noneTraceEnvironments(mixedRows, 'mixed').map((e) => e.id)).toEqual(['dev']);
  });
});

describe('resolveExtensionTabs (#29 guard)', () => {
  it('allows the extension that serves the agent to replace playground', () => {
    const session = entry({ extension: 'ax-substrate', id: 'session', title: 'Session', replaces: 'playground' });
    const budget = entry({ extension: 'ax-substrate', id: 'budget', title: 'Budget', group: 'operate' });
    const res = resolveExtensionTabs([session, budget], { servingExtensions: ['ax-substrate'] });
    expect(res.replacements.playground).toEqual(session);
    expect(res.added).toEqual([budget]);
    expect(res.notes).toEqual([]);
  });

  it('rejects replaces on protected or unknown tab ids (traces, eval-runs, eval) and keeps the tab as an addition', () => {
    const tracesClaim = entry({ extension: 'ax-substrate', id: 'traj', title: 'Trajectories', group: 'operate', replaces: 'traces' });
    const evalClaim = entry({ extension: 'ax-substrate', id: 'sim', title: 'Simulations', group: 'evaluate', replaces: 'eval-runs' });
    const legacyEvalClaim = entry({ extension: 'ax-substrate', id: 'legacy', title: 'Quality', group: 'evaluate', replaces: 'eval' });
    const res = resolveExtensionTabs([tracesClaim, evalClaim, legacyEvalClaim], { servingExtensions: ['ax-substrate'] });
    expect(res.replacements).toEqual({});
    expect(res.added.map((e) => e.id)).toEqual(['traj', 'sim', 'legacy']);
    expect(res.added.every((e) => e.replaces === undefined)).toBe(true);
    expect(res.notes).toEqual([
      'ax-substrate requested to replace "traces", which is a protected Agent Command Center tab; added "Trajectories" alongside it instead.',
      'ax-substrate requested to replace "eval-runs", which is a protected Agent Command Center tab; added "Simulations" alongside it instead.',
      'ax-substrate requested to replace "eval", which is a protected Agent Command Center tab; added "Quality" alongside it instead.',
    ]);
  });

  it('rejects playground replacement from an extension that does not serve the agent', () => {
    const studio = entry({ extension: 'example-ext', id: 'studio', title: 'Example Studio', replaces: 'playground' });
    const res = resolveExtensionTabs([studio], { servingExtensions: [NATIVE_ADK_EXTENSION] });
    expect(res.replacements).toEqual({});
    expect(res.added).toEqual([{ ...studio, replaces: undefined }]);
    expect(res.notes).toEqual([
      'example-ext requested to replace "playground", but adk serves this agent; added "Example Studio" alongside it instead.',
    ]);
  });

  it('prefers project scope over user scope, and keeps ACC’s tab on a same-scope tie', () => {
    const userExt = entry({ extension: 'ext-user', scope: 'user', id: 's1', title: 'User Session', replaces: 'playground' });
    const projExt = entry({ extension: 'ext-proj', scope: 'project', id: 's2', title: 'Project Session', replaces: 'playground' });
    const won = resolveExtensionTabs([userExt, projExt], { servingExtensions: ['ext-user', 'ext-proj'] });
    expect(won.replacements.playground).toEqual(projExt);
    expect(won.added).toEqual([{ ...userExt, replaces: undefined }]);
    expect(won.notes).toEqual([]);

    const projTieA = entry({ extension: 'ext-a', scope: 'project', id: 'a', title: 'Session A', replaces: 'playground' });
    const projTieB = entry({ extension: 'ext-b', scope: 'project', id: 'b', title: 'Session B', replaces: 'playground' });
    const tied = resolveExtensionTabs([projTieA, projTieB], { servingExtensions: ['ext-a', 'ext-b'] });
    expect(tied.replacements).toEqual({});
    expect(tied.added.map((e) => e.id)).toEqual(['a', 'b']);
    expect(tied.notes).toEqual([
      'ext-a and ext-b both requested to replace "playground" at project scope; kept the Agent Command Center tab and added both alongside it.',
    ]);
  });
});
