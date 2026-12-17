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

// The ask resolver (Oct 22, problem 7): language -> places over HubClient AgentRow[] data, real agents-cli commands,
// AccMode & readOnly lock awareness, and scale performance against the 2,400-agent scenario hub.
import { describe, expect, it } from 'vitest';
import { fixtureSession, type AgentRow } from '../../../hub/index.ts';
import { createFakeFleetHubClient, HAS_OPTIONAL_MODULES } from '../../../hub/testing/index.ts';
import { ACC_SCALE_DETAIL_DATA, ACC_SCALE_DETAIL_DATA_SAMPLE, ACC_SCALE_DETAIL_OWNER, ACC_SCALE_DETAIL_SPEND, ACC_SCALE_DETAIL_TEAM, ACC_SCALE_OWNER_YOU } from '../../../copy.ts';
import { MARKETPLACE_CATALOG } from '../../../platform/extensions/marketplace.ts';
import { DEFAULT_VIEW_SCOPE, resetCustomViews, saveCustomView } from '../../../platform/views/index.ts';
import { resolveAsk, askAgentSwitchResult, isAskPathAllowedInMode, type AskContext } from '../askResolver.ts';
import { askAgentPredicate, askAgentsFromRows } from '../../../platform/ask/askFilters.ts';
import { askChip, askMergeChips, askNormalizeChips, decodeAskChips, encodeAskChips, type AskChip } from '../../../platform/ask/askChips.ts';

const row = (agent: string, env: string | undefined, extra: Partial<AgentRow> = {}): AgentRow => ({
  agent,
  env,
  target: env ? 'cloud_run' : 'local',
  where: env ? 'proj-a / us-central1' : `~/code/${agent}`,
  state: env ? 'serving' : 'linked',
  you_can: ['view', 'eval', 'deploy', 'chat'],
  stage: env ? 'Prod' : 'Build',
  ...extra,
});

const HUB_ROWS: AgentRow[] = [
  row('billing_assistant', 'prod', {
    details: [
      { label: ACC_SCALE_DETAIL_OWNER, value: ACC_SCALE_OWNER_YOU },
      { label: ACC_SCALE_DETAIL_TEAM, value: 'Checkout' },
      { label: ACC_SCALE_DETAIL_SPEND, value: '$14,000' },
    ],
  }),
  // Owned through its Owner email: the session email in another case.
  row('gear_advisor', 'dev', { details: [{ label: ACC_SCALE_DETAIL_OWNER, value: 'me@example.com' }] }),
  row('support_agent', undefined),
  row('catalog_enrichment_swarm', 'prod', {
    details: [
      { label: ACC_SCALE_DETAIL_DATA, value: ACC_SCALE_DETAIL_DATA_SAMPLE },
      { label: ACC_SCALE_DETAIL_OWNER, value: 'Dana Whitfield' },
      { label: ACC_SCALE_DETAIL_TEAM, value: 'Catalog' },
    ],
  }),
];

const fleet = askAgentsFromRows(HUB_ROWS, 'Me@Example.com');
const realAgents = fleet.agents.filter((a) => !a.isSample).map((a) => a.name);

const ctx = (overrides: Partial<AskContext> = {}): AskContext => ({
  fleet,
  mode: 'builder',
  readOnly: false,
  realAgents,
  ...overrides,
});

const fields = (chips: readonly AskChip[]) => chips.map((c) => encodeAskChips([c]));

describe('resolveAsk', () => {
  it('offers no analytical starter as a view to open: only Home tabs open from search (round 1 walk)', () => {
    const views = resolveAsk('agents', ctx()).results.filter((r) => r.id.startsWith('view:'));
    expect(views.map((r) => r.id)).not.toContain('view:evaluations');
    expect(resolveAsk('evaluations', ctx()).results.some((r) => r.id.startsWith('view:'))).toBe(false);
  });

  it("takes 'billing's sessions today' to Traces with time:today chip", () => {
    const r = resolveAsk("take me to billing's sessions today", ctx());
    const top = r.results[0];
    expect(top.title).toBe('billing_assistant, Traces, Today');
    expect(top.route).toBe('/traces');
    expect(top.query).toEqual({ app: 'billing_assistant', ask: 'time:today' });
    expect(top.cli).toBe('agents-cli ui');
    expect(r.read.find((t) => t.label === 'Today')?.role).toBe('time');
  });

  it('reads "today\'s sessions" against the agent in scope', () => {
    const r = resolveAsk("today's sessions", ctx({ scope: 'gear_advisor' }));
    expect(r.results[0].agent).toBe('gear_advisor');
    expect(r.confident).toBe(true);
  });

  it('offers each HubClient agent when a page needs one and none is named or in scope', () => {
    const r = resolveAsk('sessions today', ctx());
    expect(r.confident).toBe(false);
    expect(r.results.filter((x) => x.kind === 'go').map((x) => x.agent)).toEqual(realAgents);
  });

  it('compiles fleet language into chips within the current mode (Builder Home in Builder, Fleet in Manager)', () => {
    const builder = resolveAsk('agents over $10k on cloud run', ctx());
    const bTop = builder.results[0];
    expect(bTop.route).toBe('/');
    expect(fields(bTop.chips)).toEqual(['spend>10000', 'runtime:cloud-run']);
    expect(bTop.query.ask).toBe('spend>10000,runtime:cloud-run');
    expect(bTop.count).toBe(fleet.agents.filter(askAgentPredicate(bTop.chips)).length);
    expect(bTop.count).toBe(1);

    const manager = resolveAsk('agents over $10k on cloud run', ctx({ mode: 'manager', readOnly: true }));
    const mTop = manager.results[0];
    expect(mTop.route).toBe('/fleet');
    expect(fields(mTop.chips)).toEqual(['spend>10000', 'runtime:cloud-run']);
    expect(mTop.query.ask).toBe('spend>10000,runtime:cloud-run');
    expect(mTop.cli).toBe('agents-cli deployments list');
    expect(mTop.count).toBe(1);
  });

  it('keeps unreadable words as a visible text chip on lists, and unparsed tokens elsewhere', () => {
    const list = resolveAsk('agents about refund loops', ctx());
    expect(fields(list.results[0].chips)).toContain('"refund loops"');
    const page = resolveAsk('billing deployments zebra', ctx());
    expect(page.read.find((t) => t.role === 'unparsed')?.label).toBe('zebra');
    expect(page.confident).toBe(false);
  });

  it('routes logs queries directly to Deployments Logs (?view=logs) and strikes ignored filters cleanly', () => {
    const named = resolveAsk('billing logs today', ctx());
    expect(named.results[0].route).toBe('/deployments');
    expect(named.results[0].query).toEqual({ app: 'billing_assistant', view: 'logs' });
    expect(named.results[0].path).toBe('/agents/billing_assistant/deployments?view=logs');
    expect(named.results[0].icon).toBe('description');
    expect(named.results[0].chips).toEqual([]);
    expect(named.results[0].cli).toBe('agents-cli deployments logs --agent billing_assistant');
    expect(named.read.find((t) => t.label === 'Today')?.role).toBe('ignored');

    const scoped = resolveAsk('logs', ctx({ scope: 'gear_advisor' }));
    expect(scoped.confident).toBe(true);
    expect(scoped.results[0]).toMatchObject({
      route: '/deployments',
      agent: 'gear_advisor',
      icon: 'description',
      query: { app: 'gear_advisor', view: 'logs' },
      path: '/agents/gear_advisor/deployments?view=logs',
    });

    const unscoped = resolveAsk('logs', ctx());
    expect(unscoped.results[0]).toMatchObject({
      route: '/deployments',
      icon: 'description',
      query: { app: '', view: 'logs' },
      path: '/deployments?view=logs',
    });
    expect(unscoped.results[0].agent).toBeUndefined();
    expect(unscoped.results.slice(1).filter((x) => x.kind === 'go').map((x) => x.path)).toEqual(
      realAgents.map((a) => `/agents/${encodeURIComponent(a)}/deployments?view=logs`),
    );
    expect(unscoped.results.map((x) => x.route)).not.toContain('/logs');
  });

  it('keeps searches inside Builder or Manager mode: never crosses between the two views', () => {
    expect(resolveAsk('my agents', ctx()).results[0].route).toBe('/');
    expect(resolveAsk('my agents', ctx({ mode: 'manager', readOnly: true })).results[0].route).toBe('/fleet');
    expect(resolveAsk('home', ctx({ mode: 'manager', readOnly: true })).results[0].route).toBe('/fleet');

    const builderSample = resolveAsk('catalog enrichment swarm', ctx());
    expect(builderSample.results[0].route).toBe('/');
    expect(builderSample.results[0].query.ask).toBe('agent:catalog_enrichment_swarm');

    const managerSample = resolveAsk('catalog enrichment swarm', ctx({ mode: 'manager', readOnly: true }));
    expect(managerSample.results[0].route).toBe('/fleet');
    expect(managerSample.results[0].query.ask).toBe('agent:catalog_enrichment_swarm');

    // Builder mode allows Fleet overview (/fleet) and /fleet-detail/* linked from Unified Home, while Fleet queries still respect mode.
    for (const phrase of ['fleet', 'alerts', 'production health', 'cost', 'eval trends', 'eval coverage', 'agents in production']) {
      const res = resolveAsk(phrase, ctx({ mode: 'builder' }));
      for (const r of res.results) {
        expect(isAskPathAllowedInMode(r.path, 'builder'), `${phrase} -> ${r.path}`).toBe(true);
      }
    }
    expect(resolveAsk('agents in production', ctx({ mode: 'builder' })).results[0]?.route).toBe('/');

    // Manager mode never emits Builder / or unscoped Builder stage routes.
    for (const phrase of ['home', 'my agents', 'deployments', 'traces']) {
      const res = resolveAsk(phrase, ctx({ mode: 'manager', readOnly: true, realAgents: [] }));
      for (const r of res.results) {
        expect(isAskPathAllowedInMode(r.path, 'manager'), `${phrase} -> ${r.path}`).toBe(true);
      }
    }

    // Extension entries are strictly scoped to the active mode.
    const entries = [
      { extension: 'custom-fleet', label: 'Workspaces', mode: 'builder' as const, group: 'home' as const },
      { extension: 'custom-fleet', label: 'Workspaces', mode: 'manager' as const, group: 'home' as const },
    ];
    expect(resolveAsk('Workspaces', ctx({ mode: 'builder', extensionEntries: entries })).results.map((r) => r.route)).toEqual([
      '/entry/custom-fleet/builder',
    ]);
    expect(resolveAsk('Workspaces', ctx({ mode: 'manager', readOnly: true, extensionEntries: entries })).results.map((r) => r.route)).toEqual([
      '/entry/custom-fleet/manager',
    ]);
  });

  it('keeps the current detailed agent tab when switching agents via search, and opens Overview only when explicitly requested', () => {
    const onPlayground = ctx({ currentAgent: 'gear_advisor', currentAgentPath: '/playground', scope: 'gear_advisor' });
    // Exact agent name keeps Playground tab.
    const exact = resolveAsk('billing_assistant', onPlayground);
    expect(exact.results[0].route).toBe('/playground');
    expect(exact.results[0].path).toBe('/agents/billing_assistant/playground');
    expect(exact.results[0].agentSwitch).toBe(true);

    // Partial agent prefix keeps Playground tab.
    const prefix = resolveAsk('supp', onPlayground);
    const supportRow = prefix.results.find((r) => r.agent === 'support_agent');
    expect(supportRow?.route).toBe('/playground');
    expect(supportRow?.path).toBe('/agents/support_agent/playground');

    // Custom extension tab path stays intact when switching agents.
    const onExtTab = ctx({ currentAgent: 'gear_advisor', currentAgentPath: '/ext/agent-channels/channels', scope: 'gear_advisor' });
    expect(askAgentSwitchResult(onExtTab, 'billing_assistant', 'agent').path).toBe(
      '/agents/billing_assistant/ext/agent-channels/channels',
    );
    expect(resolveAsk('billing_assistant', onExtTab).results[0].path).toBe(
      '/agents/billing_assistant/ext/agent-channels/channels',
    );

    // Explicitly asking for Overview lands on Overview even from Playground.
    const explicitOverview = resolveAsk('billing_assistant overview', onPlayground);
    expect(explicitOverview.results[0].route).toBe('/overview');
    expect(explicitOverview.results[0].path).toBe('/agents/billing_assistant');

    const scopedOverview = resolveAsk('overview', onPlayground);
    expect(scopedOverview.results[0].route).toBe('/overview');
    expect(scopedOverview.results[0].path).toBe('/agents/gear_advisor');

    // Full agent name beats a longer agent whose first word is a stop word (e.g. `agent_assist_copilot` vs `order_edit_agent`).
    const withStopFirst = ctx({
      realAgents: ['agent_assist_copilot', 'order_edit_agent', ...realAgents],
      currentAgent: 'billing_assistant',
      currentAgentPath: '/playground',
      scope: 'billing_assistant',
    });
    expect(resolveAsk('order_edit_agent', withStopFirst).results[0].path).toBe('/agents/order_edit_agent/playground');

    // Outside detailed tabs (Home/Fleet/Overview), switching to an agent lands on Overview.
    expect(resolveAsk('billing_assistant', ctx()).results[0].path).toBe('/agents/billing_assistant');
  });

  it('turns verbs into real agents-cli commands and respects remote/Manager readOnly lock', () => {
    const one = resolveAsk('run evals on billing', ctx());
    expect(one.results[0]).toMatchObject({
      kind: 'action',
      action: 'run-evals',
      mutates: true,
      copyOnly: false,
      agent: 'billing_assistant',
      cli: '',
    });
    const many = resolveAsk('run evals on my agents', ctx());
    expect(many.results[0]).toMatchObject({
      copyOnly: true,
      title: 'Run evals on 3 agents',
      cli: '',
    });
    const evalSet = resolveAsk('make an eval set from billing failed sessions', ctx());
    expect(evalSet.results[0]).toMatchObject({
      kind: 'action',
      action: 'eval-set',
      agent: 'billing_assistant',
      cli: '',
    });
    const locked = resolveAsk('deploy billing', ctx({ readOnly: true }));
    expect(locked.results[0]).toMatchObject({
      kind: 'action',
      action: 'deploy',
      copyOnly: true,
      cli: 'agents-cli deploy',
    });
    const addAgent = resolveAsk('add agent', ctx());
    expect(addAgent.results[0]).toMatchObject({
      kind: 'action',
      action: 'add-agent',
      copyOnly: true,
      cli: 'agents-cli hub add',
    });
  });

  it('excludes retired /sessions, /logs, /gates and Manager Govern routes from resolution', () => {
    const routes = resolveAsk('gates', ctx({ mode: 'manager', readOnly: true })).results.map((r) => r.route);
    expect(routes).not.toContain('/gates');
    expect(routes).not.toContain('/sessions');
    expect(routes).not.toContain('/logs');
    expect(routes).not.toContain('/gateway');
  });

  it('tells which agents are yours without filtering, and counts the whole fleet on Home (small scenario)', async () => {
    const small = createFakeFleetHubClient({ scenario: 'small', owned: '12', now: Date.UTC(2026, 10, 8) });
    const rows = (await small.listAgents()).rows;
    const email = (await fixtureSession()).email ?? '';
    const smallFleet = askAgentsFromRows(rows, email);
    const total = smallFleet.agents.length;
    const mine = smallFleet.agents.filter(askAgentPredicate([askChip('owner', 'is', 'me')]));
    expect(mine).toHaveLength(12);
    expect(total).toBeGreaterThan(mine.length);
    const home = resolveAsk('home', ctx({ fleet: smallFleet }));
    expect(home.results.find((r) => r.route === '/')?.count).toBe(total);
  });

  it('resolves against the 2,400-agent global scenario HubClient', async () => {
    const scenario = createFakeFleetHubClient({ scenario: 'global', now: Date.UTC(2026, 10, 8) });
    const rows = (await scenario.listAgents()).rows;
    const bigFleet = askAgentsFromRows(rows);
    const bigCtx = ctx({ fleet: bigFleet, realAgents: bigFleet.agents.slice(0, 5).map((a) => a.name) });
    const result = resolveAsk('agents over $5k on gke', bigCtx);
    expect(result.results.length).toBeGreaterThan(0);
  });

  it.skipIf(!HAS_OPTIONAL_MODULES)('does not emit framework chips for langgraph text, routes Manager groups to /fleet?focus=<id>, keeps Failed today on Traces, and indexes catalog extensions + entries', () => {
    const lg = resolveAsk('langgraph agents', ctx());
    expect(fields(lg.results[0].chips)).not.toContain('framework:langgraph');

    for (const [phrase, focus] of [
      ['alerts', 'alerts'],
      ['production health', 'production-health'],
      ['cost', 'cost'],
      ['eval trends', 'eval-trends'],
      ['eval coverage', 'eval-coverage'],
    ] as const) {
      const r = resolveAsk(phrase, ctx({ mode: 'manager', readOnly: true }));
      expect(r.results[0].route).toBe('/fleet');
      expect(r.results[0].query.focus).toBe(focus);
    }

    const failedToday = resolveAsk('failed sessions today', ctx({ scope: 'billing_assistant' })).results[0];
    expect(failedToday?.route).toBe('/traces');
    expect(failedToday?.query.ask).toBe('outcome:error,time:today');

    const firstCatalogExt = MARKETPLACE_CATALOG.find((e) => !e.builtin)!;
    const extRes = resolveAsk(firstCatalogExt.displayName, ctx());
    expect(extRes.results.some((r) => r.route === `/extensions/${encodeURIComponent(firstCatalogExt.names[0])}`)).toBe(true);

    const entryRes = resolveAsk(
      'Workspaces',
      ctx({
        mode: 'manager',
        extensionEntries: [{ extension: 'custom-fleet', label: 'Workspaces', mode: 'manager', group: 'home' }],
      }),
    );
    expect(entryRes.results.some((r) => r.route === '/entry/custom-fleet/manager')).toBe(true);
  });

  it('excludes analytical built-in views from search while resolving custom views to /?view=<id>', () => {
    resetCustomViews();
    saveCustomView({
      id: 'checkout-ops',
      name: 'Checkout Ops',
      description: 'Orders dashboard metrics',
      category: 'custom',
      builtin: false,
      scope: DEFAULT_VIEW_SCOPE,
      sections: [{ id: 'sec-1', type: 'key_metrics' }],
    });
    try {
      for (const title of ['Cost & Cache', 'Errors', 'Evaluations', 'Agent Quality']) {
        const res = resolveAsk(title, ctx());
        expect(res.results.some((r) => r.id.startsWith('view:'))).toBe(false);
      }
      const custom = resolveAsk('Checkout Ops', ctx());
      expect(custom.results[0]).toMatchObject({
        id: 'view:checkout-ops',
        route: '/',
        query: { app: '', view: 'checkout-ops' },
        path: '/?view=checkout-ops',
        detail: 'Orders dashboard metrics',
      });
    } finally {
      resetCustomViews();
    }
  });
});

describe('ask chips', () => {
  it('round-trips through the URL syntax, text included', () => {
    const chips: AskChip[] = [askChip('spend', '>', '10000'), askChip('policy', 'is not', 'ok'), { kind: 'text', value: 'refund, loop' }];
    expect(decodeAskChips(encodeAskChips(chips))).toEqual(chips);
    expect(decodeAskChips('nonsense,,time:today')).toEqual([{ kind: 'text', value: 'nonsense' }, askChip('time', 'is', 'today')]);
    expect(askNormalizeChips(decodeAskChips('time:yesterday,time:yesterday,outcome:error'))).toHaveLength(2);
  });

  it('keeps one value for a single-value field', () => {
    expect(fields(askMergeChips([askChip('time', 'is', 'today')], [askChip('time', 'is', '7d')]))).toEqual(['time:7d']);
  });
});
