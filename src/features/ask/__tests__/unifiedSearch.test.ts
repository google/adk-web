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
import type { ActivityRow } from '../../../hub/activityFeed.ts';
import type { AgentRow, SignalRecord } from '../../../hub/types.ts';
import { agentGroupsOf, groupRowsByAgent, type AgentGroup } from '../../../platform/fleet/allAgentsModel.ts';
import { askAgentsFromRows } from '../../../platform/ask/askFilters.ts';
import type { MarketEntry } from '../../../platform/extensions/marketplace.ts';
import { BUILTIN_VIEWS, DEFAULT_VIEW_SCOPE, type ViewSpec } from '../../../platform/views/index.ts';
import {
  ACC_ASK_GROUP_SWITCH_AGENT,
  ACC_ASK_GROUP_VIEWS,
  ACC_ASK_STATUS_DEPLOYING,
  ACC_ASK_STATUS_EVALUATING,
  ACC_ASK_STATUS_RUNNING,
  ACC_HV2_STATUS_DEPLOY_FAILED,
  ACC_TOP_NAV_FLEET_OVERVIEW,
} from '../../../copy.ts';
import { cliIntentOf } from '../cliIntent.ts';
import {
  agentPresentationOf,
  buildUnifiedSearchState,
  rankZeroQueryAgents,
  rankZeroQueryDestinations,
} from '../unifiedSearch.ts';
import type { AskContext } from '../askResolver.ts';
import type { ExtensionNotice } from '../../extensions/index.ts';

function agentRow(agent: string, overrides: Partial<AgentRow> = {}): AgentRow {
  const target = overrides.target ?? 'cloud_run';
  const state = overrides.state ?? 'serving';
  const inferredKind =
    overrides.state_kind ??
    (target === 'local' ? 'local' : state === 'failed' ? 'failed' : 'serving');
  return {
    agent,
    env: 'dev',
    target,
    where: 'proj / us-central1',
    state,
    state_kind: inferredKind,
    you_can: ['view', 'eval', 'deploy', 'chat'],
    stage: 'Dev',
    ...overrides,
  };
}

function activityRow(overrides: Partial<ActivityRow> = {}): ActivityRow {
  return {
    id: 'inv-1',
    command: 'eval run',
    commandPath: 'eval.run',
    repo: null,
    agent: 'alpha_agent',
    extension: null,
    caller: 'coding-agent',
    startedAt: 1_000,
    status: 'passed',
    exitCode: 0,
    errorClass: null,
    durationMs: 500,
    ...overrides,
  };
}

function extEntry(id: string, overrides: Partial<MarketEntry> = {}): MarketEntry {
  return {
    id,
    name: id,
    publisher: 'Google',
    tier: '1p',
    category: 'other',
    icon: 'extension',
    description: `${id} description`,
    featured: false,
    builtin: false,
    installed: true,
    enabled: true,
    switchable: true,
    from: 'You',
    slots: [],
    agents: [],
    reads: [],
    runs: [],
    ...overrides,
  };
}

describe('cliIntentOf', () => {
  it('filters out hub.* hooks, housekeeping list commands, and settled acc caller rows', () => {
    const intent = cliIntentOf([
      activityRow({ id: '1', commandPath: 'hub.substrate.agents.list', agent: 'ignored_hub', extension: 'substrate', startedAt: 5_000 }),
      activityRow({ id: '2', commandPath: 'deployments.list', agent: 'ignored_list', startedAt: 6_000 }),
      activityRow({ id: '3', commandPath: 'eval.run', caller: 'acc', status: 'passed', agent: 'ignored_acc', startedAt: 7_000 }),
      activityRow({ id: '4', commandPath: 'eval.run', caller: 'acc', status: 'running', agent: 'running_acc', startedAt: 8_000 }),
      activityRow({ id: '5', commandPath: 'deploy', caller: 'person', status: 'running', agent: 'deploying_cli', startedAt: 9_000 }),
      activityRow({ id: '6', commandPath: 'publish', extension: 'agent-channels', agent: 'channels_agent', status: 'passed', startedAt: 10_000, durationMs: 250 }),
    ]);

    expect(intent.agents.has('ignored_hub')).toBe(false);
    expect(intent.agents.has('ignored_list')).toBe(false);
    expect(intent.agents.has('ignored_acc')).toBe(false);
    expect(intent.extensions.has('substrate')).toBe(false);

    expect(intent.agents.get('running_acc')).toMatchObject({
      running: true,
      runningKind: 'eval',
    });
    expect(intent.agents.get('deploying_cli')).toMatchObject({
      running: true,
      runningKind: 'deploy',
    });
    expect(intent.agents.get('channels_agent')).toMatchObject({
      running: false,
      lastAt: 10_250,
    });
    expect(intent.extensions.get('agent-channels')).toMatchObject({
      lastAt: 10_250,
      running: false,
    });
    expect(intent.latestContext).toEqual({
      agent: 'channels_agent',
      extension: 'agent-channels',
      domain: 'extension',
    });
  });
});

describe('rankZeroQueryAgents', () => {
  it('orders running CLI > recent UI/CLI > local workspace > owned > fleet recentAt, ignoring table pins', () => {
    const rows: AgentRow[] = [
      agentRow('fleet_active', { updated_at: 5_000 } as Partial<AgentRow>),
      agentRow('owned_cloud', { updated_at: 1_000 } as Partial<AgentRow>),
      agentRow('local_workspace', { target: 'local', env: undefined, state: 'linked', stage: 'Build' }),
      agentRow('cli_recent', { updated_at: 500 } as Partial<AgentRow>),
      agentRow('ui_recent', { updated_at: 500 } as Partial<AgentRow>),
      agentRow('cli_running', { updated_at: 100 } as Partial<AgentRow>),
    ];
    const groups = agentGroupsOf(groupRowsByAgent(rows));
    const cliIntent = cliIntentOf([
      activityRow({ id: 'a1', agent: 'cli_running', commandPath: 'eval.run', status: 'running', startedAt: 2_000 }),
      activityRow({ id: 'a2', agent: 'cli_recent', commandPath: 'eval.run', status: 'passed', startedAt: 3_000, durationMs: 200 }),
    ]);

    const ranked = rankZeroQueryAgents({
      groups,
      visitTimes: { ui_recent: 4_000 },
      cliIntent,
      ownedAgents: new Set(['owned_cloud']),
      limit: 6,
    });

    expect(ranked.map((g) => g.agent)).toEqual([
      'cli_running',
      'ui_recent',
      'cli_recent',
      'local_workspace',
      'owned_cloud',
      'fleet_active',
    ]);
  });

  it('breaks same-millisecond visitTimes ties using recentOrder', () => {
    const groups = agentGroupsOf(groupRowsByAgent([agentRow('alpha_agent'), agentRow('zeta_agent')]));
    const ranked = rankZeroQueryAgents({
      groups,
      visitTimes: { alpha_agent: 5_000, zeta_agent: 5_000 },
      recentOrder: ['zeta_agent', 'alpha_agent'],
      cliIntent: cliIntentOf([]),
      ownedAgents: new Set(),
      limit: 4,
    });
    expect(ranked.map((g) => g.agent)).toEqual(['zeta_agent', 'alpha_agent']);
  });
});

describe('agentPresentationOf', () => {
  it('spells out full env labels, combines local + deployed, omits Healthy, and shows semantic status / matched metadata', () => {
    const rows: AgentRow[] = [
      agentRow('catalog_qa_agent', { env: 'dev', target: 'cloud_run', state: 'serving' }),
      agentRow('catalog_qa_agent', { env: 'stg', target: 'cloud_run', state: 'serving' }),
      agentRow('catalog_qa_agent', { env: 'prd', target: 'cloud_run', state: 'failed' }),
      agentRow('cart_split_workflow', { target: 'local', env: undefined, state: 'linked', stage: 'Build' }),
      agentRow('cart_split_workflow', {
        target: 'cloud_run',
        env: 'dev',
        state: 'serving',
        details: [
          { label: 'Owner', value: 'Maya Lin' },
          { label: 'Team', value: 'Payments' },
        ],
      }),
    ];
    const groups = agentGroupsOf(groupRowsByAgent(rows));
    const qaGroup = groups.find((g) => g.agent === 'catalog_qa_agent')!;
    const cartGroup = groups.find((g) => g.agent === 'cart_split_workflow')!;

    const cliIntent = cliIntentOf([
      activityRow({ id: 'r1', agent: 'cart_split_workflow', commandPath: 'eval.run', status: 'running', startedAt: 1000 }),
      activityRow({ id: 'r2', agent: 'deploying_agent', commandPath: 'deploy', status: 'running', startedAt: 1000 }),
    ]);

    const deployingGroup = agentGroupsOf(
      groupRowsByAgent([agentRow('deploying_agent', { env: 'dev', target: 'cloud_run', state: 'serving' })]),
    )[0]!;
    expect(agentPresentationOf({ group: deployingGroup, cliIntent }).trailingStatus).toEqual({
      text: ACC_ASK_STATUS_DEPLOYING,
      tone: 'neutral',
    });

    const qaPres = agentPresentationOf({ group: qaGroup, cliIntent });
    expect(qaPres.subtitle).toBe('Cloud Run, Development, Staging, Production');
    expect(qaPres.subtitle).not.toContain('Healthy');
    expect(qaPres.trailingStatus).toEqual({
      text: ACC_HV2_STATUS_DEPLOY_FAILED,
      tone: 'error',
    });

    const cartPres = agentPresentationOf({ group: cartGroup, cliIntent });
    expect(cartPres.subtitle).toBe('Local, Cloud Run, Development');
    expect(cartPres.trailingStatus).toEqual({
      text: ACC_ASK_STATUS_EVALUATING,
      tone: 'neutral',
    });

    const matchedTeam = agentPresentationOf({ group: cartGroup, cliIntent, query: 'payments' });
    expect(matchedTeam.subtitle).toBe('Payments, Local, Cloud Run, Development');

    const healthyPlain: AgentGroup = agentGroupsOf(
      groupRowsByAgent([agentRow('calm_agent', { env: 'dev', target: 'cloud_run', state: 'serving' })]),
    )[0]!;
    const calmPres = agentPresentationOf({ group: healthyPlain, cliIntent: cliIntentOf([]) });
    expect(calmPres.subtitle).toBe('Cloud Run, Development');
    expect(calmPres.trailingStatus).toBeUndefined();

    const evalSignal: SignalRecord = {
      id: 'sig-1',
      agent: 'calm_agent',
      category: 'quality',
      kind: 'eval.regression',
      severity: 'medium',
      state: 'open',
      source: 'adk-eval',
      title: 'Eval regressed',
      reason: 'Pass rate dropped',
      links: {},
      first_seen: '2026-12-05T00:00:00Z',
      last_seen: '2026-12-05T00:00:00Z',
      admitted_to_attention: true,
    };
    const signaledPres = agentPresentationOf({
      group: healthyPlain,
      signalsByAgent: new Map([['calm_agent', [evalSignal]]]),
      cliIntent: cliIntentOf([]),
    });
    expect(signaledPres.trailingStatus?.tone).toBe('warning');
  });
});

describe('rankZeroQueryDestinations', () => {
  it('excludes analytical presets, caps at 4, and ranks running CLI > visits > Fleet > custom > active/pinned extensions', () => {
    const customViews: ViewSpec[] = [
      {
        id: 'checkout-ops',
        name: 'Checkout Ops',
        description: '',
        category: 'custom',
        builtin: false,
        scope: DEFAULT_VIEW_SCOPE,
        sections: [],
      },
    ];
    const installedExtensions: MarketEntry[] = [
      extEntry('idle-ext'),
      extEntry('pinned-ext'),
      extEntry('notice-ext'),
      extEntry('running-ext'),
    ];
    const notices = new Map<string, ExtensionNotice>([
      ['notice-ext', { count: 2, level: 'warn', reason: '2 waiting', issueAgents: 0, waiting: 2 }],
    ]);
    const cliIntent = cliIntentOf([
      activityRow({ id: 'e1', extension: 'running-ext', commandPath: 'deploy', status: 'running', startedAt: 2_000 }),
    ]);

    const items = rankZeroQueryDestinations({
      customViews,
      installedExtensions,
      pinnedExtensionIds: new Set(['pinned-ext']),
      notices,
      visitTimes: { 'view:checkout-ops': 3_000 },
      cliIntent,
      limit: 4,
    });

    expect(items.map((i) => i.title)).toEqual([
      'running-ext',
      'Checkout Ops',
      ACC_TOP_NAV_FLEET_OVERVIEW,
      'notice-ext',
    ]);
    expect(items[0]?.trailingStatus).toEqual({ text: ACC_ASK_STATUS_RUNNING, tone: 'neutral' });
    expect(items[3]?.trailingStatus).toEqual({ text: '2 waiting', tone: 'warning' });
    for (const item of items) {
      expect(item.subtitle).toBeUndefined();
    }
    const analyticalTitles = new Set(BUILTIN_VIEWS.filter((v) => v.category === 'analytical').map((v) => v.name));
    expect(items.some((i) => analyticalTitles.has(i.title))).toBe(false);
  });
});

describe('buildUnifiedSearchState', () => {
  it('builds unlabeled zero-query groups on Home and labeled In <agent> / Switch agent / Views groups when scoped', () => {
    const rows: AgentRow[] = [
      agentRow('alpha_agent', { state: 'failed', env: 'prd' }),
      agentRow('beta_agent', { env: 'dev' }),
    ];
    const groups = agentGroupsOf(groupRowsByAgent(rows));
    const fleet = askAgentsFromRows(rows);
    const askCtx: AskContext = {
      fleet,
      mode: 'builder',
      readOnly: false,
      realAgents: ['alpha_agent', 'beta_agent'],
      scope: 'alpha_agent',
      currentAgent: 'alpha_agent',
      currentAgentPath: '/traces',
      recentAgents: ['alpha_agent', 'beta_agent'],
    };

    const scoped = buildUnifiedSearchState({
      query: '',
      askCtx,
      groups,
      cliIntent: cliIntentOf([]),
      visitTimes: {},
      ownedAgents: new Set(['alpha_agent', 'beta_agent']),
      customViews: [],
      installedExtensions: [],
      pinnedExtensionIds: new Set(),
      notices: new Map(),
    });

    expect(scoped.sections.map((s) => s.label)).toEqual([
      'In alpha_agent',
      ACC_ASK_GROUP_SWITCH_AGENT,
      ACC_ASK_GROUP_VIEWS,
    ]);
    expect(scoped.sections.every((s) => s.showLabel)).toBe(true);
    const inAgentTitles = scoped.sections[0]!.items.map((i) => i.title);
    expect(inAgentTitles).not.toContain('Traces');
    const deploysItem = scoped.sections[0]!.items.find((i) => i.title === 'Deployments');
    expect(deploysItem?.trailingStatus).toEqual({
      text: ACC_HV2_STATUS_DEPLOY_FAILED,
      tone: 'error',
    });
    expect(scoped.sections[1]!.items.map((i) => i.title)).toEqual(['beta_agent']);

    const home = buildUnifiedSearchState({
      query: '',
      askCtx: { ...askCtx, scope: undefined, currentAgent: undefined, currentAgentPath: undefined },
      groups,
      cliIntent: cliIntentOf([]),
      visitTimes: {},
      ownedAgents: new Set(['alpha_agent', 'beta_agent']),
      customViews: [],
      installedExtensions: [],
      pinnedExtensionIds: new Set(),
      notices: new Map(),
    });
    expect(home.sections).toHaveLength(2);
    expect(home.sections.every((s) => !s.showLabel)).toBe(true);

    const activeQuery = buildUnifiedSearchState({
      query: 'deploying',
      askCtx: { ...askCtx, scope: undefined, currentAgent: undefined, currentAgentPath: undefined },
      groups,
      cliIntent: cliIntentOf([
        activityRow({ id: 'd1', agent: 'beta_agent', commandPath: 'deploy', status: 'running', startedAt: 5_000 }),
      ]),
      visitTimes: {},
      ownedAgents: new Set(['alpha_agent', 'beta_agent']),
      customViews: [],
      installedExtensions: [],
      pinnedExtensionIds: new Set(),
      notices: new Map(),
    });
    expect(activeQuery.sections.filter((s) => s.label === 'Go to').length).toBeLessThanOrEqual(1);
  });

  it('deduplicates zero-query agents sharing the same name across local repos', () => {
    const groups = agentGroupsOf(
      groupRowsByAgent([
        agentRow('alpha_agent', { target: 'local', repo: '/repo-a' }),
        agentRow('alpha_agent', { target: 'local', repo: '/repo-b' }),
        agentRow('beta_agent', { target: 'cloud_run' }),
      ]),
    );
    const ranked = rankZeroQueryAgents({
      groups,
      visitTimes: {},
      cliIntent: cliIntentOf([]),
      ownedAgents: new Set(),
      limit: 4,
    });
    expect(ranked.map((g) => g.agent)).toEqual(['alpha_agent', 'beta_agent']);
  });

  it('matches and displays group.displayName while keeping canonical agent slug routing intact', () => {
    const rows: AgentRow[] = [
      agentRow('northstar-intake-agent', {
        display_name: 'Northstar Intake Agent',
        target: 'agent_runtime',
        state: 'serving',
      }),
    ];
    const groups = agentGroupsOf(groupRowsByAgent(rows));
    const state = buildUnifiedSearchState({
      query: 'Northstar Intake',
      askCtx: {
        fleet: askAgentsFromRows(rows),
        mode: 'builder',
        readOnly: false,
        realAgents: ['northstar-intake-agent'],
        recentAgents: [],
      },
      groups,
      cliIntent: cliIntentOf([]),
      visitTimes: {},
      ownedAgents: new Set(['northstar-intake-agent']),
      customViews: [],
      installedExtensions: [],
      pinnedExtensionIds: new Set(),
      notices: new Map(),
    });
    const item = state.sections.flatMap((s) => s.items).find((i) => i.kind === 'agent');
    expect(item?.title).toBe('Northstar Intake Agent');
    expect(item?.agent).toBe('northstar-intake-agent');
  });
});
