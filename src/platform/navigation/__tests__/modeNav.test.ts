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

// The mode nav: a tree per mode that never lists agents; a Builder agent in scope leaves
// out the stages it can't use; an extension's entries join the groups their placement names.
import { describe, expect, it } from 'vitest';
import { ROUTES } from '../../../routes.ts';
import { modeNavFor as navForPath, modeNavItems, type ModeNavContext } from '../../../features/navigation/navModel.ts';
import { nativeAgentTabs } from '../../extensions/replacesGuard.ts';
import type { StageFacts } from '../rowApplies.ts';
import { agentPanelNavModules, type TopEntry } from '../../extensions/extensionEntries.ts';
import { MANAGER_PAGES } from '../../fleet/managerPages.ts';
import { modeOfPath } from '../../shared/mode.ts';
import { HAS_OPTIONAL_MODULES } from '../../../hub/testing/index.ts';
import {
  ACC_NAV_EXTENSIONS_FOOT,
  ACC_NAV_GROUP_OPERATE,
  ACC_NAV_GROUP_QUALITY,
  ACC_NAV_SEARCH,
  ADK_GROUP_BUILD,
  ACC_OVERVIEW_NAV,
} from '../../../copy.ts';

/** The nav for a page of `app`, whose path the test names without its `/agents/<app>` prefix. */
const modeNavFor = (ctx: ModeNavContext) =>
  navForPath({ ...ctx, path: ctx.app ? `/agents/${ctx.app}${ctx.path === '/' || ctx.path === '/overview' ? '' : ctx.path}` : ctx.path });

const base: ModeNavContext = { mode: 'builder', path: ROUTES.DEV_TOOLS_ADK_HOME, app: '' };
const ids = (ctx: Partial<ModeNavContext>) => modeNavItems(modeNavFor({ ...base, ...ctx })).map((i) => i.id);
const current = (ctx: Partial<ModeNavContext>) => modeNavItems(modeNavFor({ ...base, ...ctx })).find((i) => i.selected)?.id;

describe('Builder mode nav (M23)', () => {
  it('hides groups at top level and lists Home + the lifecycle stages on an agent page without Search or Govern', () => {
    const top = modeNavFor(base);
    expect(top.level).toBe('top');
    expect(top.groups).toEqual([]);

    const nav = modeNavFor({ ...base, app: 'billing_assistant' });
    expect(nav.level).toBe('agent');
    expect(nav.landing).toBe(ROUTES.DEV_TOOLS_ADK_HOME);
    expect(nav.groups.map((g) => g.label)).toEqual([null, ADK_GROUP_BUILD, 'Evaluate', 'Ship', 'Operate']);
    const rows = ids({ app: 'billing_assistant' });
    expect(rows).toEqual(['home', 'inspector', 'playground', 'eval-runs', 'datasets', 'deployments', 'traces', 'monitoring']);
    const [home] = nav.groups[0].items;
    expect(home.label).toBe(ACC_OVERVIEW_NAV);
    expect(ACC_OVERVIEW_NAV).toBe('Overview');
    expect(rows.some((id) => id.startsWith('agent:'))).toBe(false);
    expect(ACC_NAV_SEARCH).toBeTruthy();
  });

  it('keeps the same lifecycle rows across agents until facts arrive and emits no hint or status-dot marks (C9)', () => {
    expect(ids({ app: 'billing_assistant' })).toEqual(ids({ app: 'support_agent' }));
    const rows = modeNavItems(modeNavFor({ ...base, app: 'billing_assistant' }));
    expect(rows.some((i) => 'hint' in i || 'dot' in i || 'dotTone' in i)).toBe(false);
  });

  it('marks the stage you are on; Home with an agent is its Overview, so Home stays current there (A29)', () => {
    expect(current({ app: 'billing_assistant' })).toBe('home');
    expect(current({ path: ROUTES.DEV_TOOLS_ADK_AGENT_OVERVIEW, app: 'billing_assistant' })).toBe('home');
    expect(current({ path: ROUTES.DEV_TOOLS_ADK_INSPECTOR, app: 'billing_assistant' })).toBe('inspector');
    expect(current({ path: ROUTES.DEV_TOOLS_ADK_EVAL_RUNS, app: 'billing_assistant' })).toBe('eval-runs');
    expect(current({ path: `${ROUTES.DEV_TOOLS_ADK_TRACES}/run/1`, app: 'billing_assistant' })).toBe('traces');
  });

  it('omits Extensions when an agent has no extension rows, and keeps no source tags anywhere', () => {
    const nav = modeNavFor({ ...base, app: 'billing_assistant' });
    expect(nav.groups.find((g) => g.id === 'extensions')).toBeUndefined();
    expect(modeNavItems(nav).some((i) => i.source)).toBe(false);
  });

  it('always shows Inspect before Playground under Build', () => {
    expect(ids({ app: 'billing_assistant' }).slice(0, 3)).toEqual(['home', 'inspector', 'playground']);
  });
});

describe('Manager mode nav (M10)', () => {
  it('hides the left nav on Manager top pages and lists the agent panel on agent pages', () => {
    const top = modeNavFor({ ...base, mode: 'manager', path: ROUTES.DEV_TOOLS_ADK_FLEET });
    expect(top.landing).toBe(ROUTES.DEV_TOOLS_ADK_FLEET);
    expect(top.level).toBe('top');
    expect(top.groups).toEqual([]);
    expect(MANAGER_PAGES.length).toBeGreaterThan(0);

    const agent = modeNavFor({ ...base, mode: 'manager', path: ROUTES.DEV_TOOLS_ADK_AGENT_OVERVIEW, app: 'billing_assistant' });
    expect(agent.level).toBe('agent');
    expect(agent.landing).toBe(ROUTES.DEV_TOOLS_ADK_FLEET);
    expect(agent.groups.map((g) => g.label)).toEqual([null, ADK_GROUP_BUILD, 'Evaluate', 'Ship', 'Operate']);
    expect(modeNavItems(agent).map((i) => i.id)).toEqual(['home', 'inspector', 'playground', 'eval-runs', 'datasets', 'deployments', 'traces', 'monitoring']);
    expect(modeNavItems(agent).find((i) => i.selected)?.id).toBe('home');
    expect(agent.extensions.icon).toBe('widgets');
    expect(ACC_NAV_GROUP_OPERATE).toBeTruthy();
    expect(ACC_NAV_GROUP_QUALITY).toBeTruthy();
  });
});

const entry = (over: Partial<TopEntry>): TopEntry => ({ extension: 'substrate', label: 'Substrate', mode: 'builder', group: 'home', ...over });

describe("An extension's entries stay out of the left mode nav (B1: ⌘K + Extensions)", () => {
  it('keeps Builder and Manager entries out of accModeNavFor groups at both top and agent levels', () => {
    const b = entry({ after: 'home' });
    const m = entry({ mode: 'manager', group: 'home' });
    const topBuilder = modeNavFor({ ...base, entries: [b, m] });
    expect(topBuilder.groups).toEqual([]);

    const agentBuilder = modeNavFor({ ...base, app: 'billing_assistant', entries: [b, m] });
    expect(modeNavItems(agentBuilder).some((i) => i.id.startsWith('entry:'))).toBe(false);

    const agentManager = modeNavFor({
      ...base,
      mode: 'manager',
      path: ROUTES.DEV_TOOLS_ADK_AGENT_OVERVIEW,
      app: 'billing_assistant',
      entries: [b, m],
    });
    expect(modeNavItems(agentManager).some((i) => i.id.startsWith('entry:'))).toBe(false);
  });

  it('shows Extensions icon (`widgets`) in both Builder and Manager modes (B5)', () => {
    expect(modeNavFor({ ...base, mode: 'builder' }).extensions.route).toBe(ROUTES.DEV_TOOLS_ADK_EXTENSIONS);
    expect(modeNavFor({ ...base, mode: 'manager', path: ROUTES.DEV_TOOLS_ADK_FLEET }).extensions.route).toBe(
      ROUTES.DEV_TOOLS_ADK_EXTENSIONS,
    );
  });
});

// The rule table of the stage rule (`accStageVerdict`) drawn in the nav: every stage stays listed and a row the agent in
// scope can't use draws off (no route) with its reason; no agent or no facts yet leaves every row on.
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
const KINDS: Record<string, { app: string; facts: StageFacts; shown: string[] }> = {
  coder_agent: {
    app: 'coder_agent',
    facts: facts({ noEndpointTabs: { hasEvals: true, hasTraces: false }, youCan: ['view'], hasLocalRepo: false }),
    shown: ['home', 'eval-runs'],
  },
  elia: {
    app: 'elia',
    facts: facts({ driver: 'substrate', hooks: ['agents.list', 'tabs', 'traces', 'evals'], extension: 'substrate', extensionLabel: 'Substrate', runsOn: 'Substrate', youCan: ['view', 'chat'] }),
    shown: ['home', 'eval-runs', 'traces'],
  },
  'demo-adk-tools': {
    app: 'demo-adk-tools',
    facts: facts({}),
    shown: ['home', 'inspector', 'playground', 'eval-runs', 'datasets', 'deployments', 'traces', 'monitoring'],
  },
};
/** The rows that open: every other row is listed off, with the reason it's off. */
const shown = (ctx: Partial<ModeNavContext>) =>
  modeNavItems(modeNavFor({ ...base, ...ctx })).filter((i) => !i.disabledReason).map((i) => i.id);
const ALL = ['home', 'inspector', 'playground', 'eval-runs', 'datasets', 'deployments', 'traces', 'monitoring'];

describe('Builder nav rows the agent in scope cannot use', () => {
  it.each(Object.entries(KINDS))('%s: lists exactly the rows its stages have', (_k, { app, facts: f, shown: want }) => {
    expect(shown({ app, facts: f, evalFacts: f, archetypeFacts: f }).sort()).toEqual([...want].sort());
  });

  it('lists every stage in order, and a row that is off has no route and says why', () => {
    const f = KINDS.elia.facts;
    const nav = modeNavFor({ ...base, app: 'elia', facts: f, evalFacts: f, archetypeFacts: f });
    expect(nav.groups.map((g) => g.id)).toEqual(['home', 'build', 'evaluate', 'ship', 'operate']);
    expect(modeNavItems(nav).map((i) => i.id)).toEqual(ALL);
    const datasets = modeNavItems(nav).find((i) => i.id === 'datasets')!;
    expect(datasets.route).toBeUndefined();
    expect(datasets.disabledReason).toBe('elia runs on Substrate, so it has no datasets here.');
    expect(modeNavItems(nav).find((i) => i.id === 'traces')!.disabledReason).toBeUndefined();
  });

  it('shows every stage with no facts yet, and in Manager', () => {
    const full = ids({ app: 'billing_assistant' });
    expect(full).toEqual(ALL);
    expect(ids({ app: 'coder_agent' })).toEqual(full);
    const manager = { mode: 'manager' as const, path: ROUTES.DEV_TOOLS_ADK_AGENT_OVERVIEW, app: 'coder_agent' };
    expect(ids({ ...manager, facts: KINDS.coder_agent.facts })).toEqual(ids(manager));
  });

  it('reads Eval runs from evalFacts, so it waits on the eval read alone', () => {
    const noEval = facts({ driver: 'substrate', hasEvalData: false });
    const withEval = facts({ driver: 'substrate', hasEvalData: true });
    expect(shown({ app: 'elia', facts: withEval })).toContain('eval-runs');
    expect(shown({ app: 'elia', facts: withEval, evalFacts: noEval })).not.toContain('eval-runs');
    expect(shown({ app: 'elia', facts: noEval })).toContain('eval-runs');
  });

  it("draws the stage of the page you are on off too, unselected: the page says it isn't available", () => {
    const f = KINDS.coder_agent.facts;
    const got = shown({ app: 'coder_agent', facts: f, path: ROUTES.DEV_TOOLS_ADK_DATASETS });
    expect(got).not.toContain('datasets');
    expect(ids({ app: 'coder_agent', facts: f, path: ROUTES.DEV_TOOLS_ADK_DATASETS })).toEqual(ALL);
    expect(current({ app: 'coder_agent', facts: f, path: ROUTES.DEV_TOOLS_ADK_DATASETS })).toBeUndefined();
  });

  it('always keeps Home regardless of agent stage gaps', () => {
    const f = KINDS.coder_agent.facts;
    const got = shown({ app: 'coder_agent', facts: f });
    expect(got).toContain('home');
  });

  it.skipIf(!HAS_OPTIONAL_MODULES)("places every agent-scope extension panel in the Extensions group with its extension's glyph and no source tag (decision 8)", () => {
    const panelModules = agentPanelNavModules({
      agent: 'demo-langgraph',
      panels: [
        { id: 'channels', title: 'Channels', extension: 'agent-channels', placement: { mode: 'agent', group: 'operate' } },
        { id: 'custom', title: 'Custom Audit', extension: 'audit', placement: { mode: 'agent', group: 'monitor' } },
      ],
      entries: [{ extension: 'agent-channels', label: 'Channels', mode: 'builder', group: 'home' }],
      specs: [{ id: 'audit', name: 'audit', displayName: 'Audit', icon: 'policy' }],
    });
    const nav = modeNavFor({
      ...base,
      app: 'demo-langgraph',
      path: `${ROUTES.DEV_TOOLS_ADK_EXT}/agent-channels/channels`,
      panelModules,
    });
    expect(nav.groups.find((g) => g.id === 'operate')!.items.map((i) => i.id)).toEqual(['traces', 'monitoring']);
    const extra = nav.groups.find((g) => g.id === 'extensions')!;
    expect(extra.label).toBe(ACC_NAV_EXTENSIONS_FOOT);
    // No installed order: the extensions A to Z by the drawer's name (Agent Channels, then Audit).
    expect(extra.items.map((i) => i.id)).toEqual(['panel:channels', 'panel:custom']);
    expect(extra.items.find((i) => i.id === 'panel:channels')).toMatchObject({ label: 'Channels', icon: 'forum', selected: true });
    expect(extra.items.find((i) => i.id === 'panel:custom')).toMatchObject({ icon: 'policy', description: expect.stringContaining('Audit') });
    expect(extra.items.some((i) => i.source)).toBe(false);
  });

  it('disambiguates duplicate panel ids across extensions by the extension in the path when selecting nav rows', () => {
    const panelModules = agentPanelNavModules({
      agent: 'billing',
      panels: [
        { id: 'status', title: 'Sandbox', extension: 'substrate', placement: { mode: 'agent', group: 'operate' } },
        { id: 'status', title: 'Audit trail', extension: 'audit', placement: { mode: 'agent', group: 'operate' } },
      ],
      entries: [{ extension: 'substrate', label: 'Substrate', mode: 'builder', group: 'home' }],
    });
    const nav = modeNavFor({
      ...base,
      app: 'billing',
      path: `${ROUTES.DEV_TOOLS_ADK_EXT}/audit/status`,
      panelModules,
    });
    const selectedItems = modeNavItems(nav).filter((i) => i.selected);
    expect(selectedItems.map((i) => i.id)).toEqual(['panel:audit:status']);
  });
});

// An agent's details view shows every item on the left side panel, whatever page opened it.
describe('The agent panel is one list in every mode, whatever page led to the agent', () => {
  const AGENT_PAGES = [
    ROUTES.DEV_TOOLS_ADK_HOME,
    ROUTES.DEV_TOOLS_ADK_AGENT_OVERVIEW,
    ROUTES.DEV_TOOLS_ADK_INSPECTOR,
    ROUTES.DEV_TOOLS_ADK_PLAYGROUND,
    ROUTES.DEV_TOOLS_ADK_EVAL_RUNS,
    ROUTES.DEV_TOOLS_ADK_DATASETS,
    ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS,
    `${ROUTES.DEV_TOOLS_ADK_TRACES}/run/1`,
    ROUTES.DEV_TOOLS_ADK_MONITORING,
  ];
  const elia = { app: 'elia', facts: KINDS.elia.facts, evalFacts: KINDS.elia.facts, archetypeFacts: KINDS.elia.facts };
  /** Everything a row shows or does, minus `landing` (each mode's Home is its own). */
  const panelOf = (mode: 'builder' | 'manager', ctx: Partial<ModeNavContext>) =>
    modeNavFor({ ...base, ...ctx, mode }).groups.map((g) => ({
      id: g.id,
      label: g.label,
      items: g.items.map(({ id, label, icon, description, route, disabledReason, selected }) => ({ id, label, icon, description, route, disabledReason, selected })),
    }));

  it.each(AGENT_PAGES)('on %s, Manager draws exactly the rows Builder draws, with the same current row', (path) => {
    for (const ctx of [{ app: 'billing_assistant' }, elia]) {
      const manager = panelOf('manager', { ...ctx, path });
      expect(manager).toEqual(panelOf('builder', { ...ctx, path }));
      expect(manager.flatMap((g) => g.items).map((i) => i.id)).toEqual(ALL);
    }
  });

  it("draws a stage the agent can't use off in Manager too, with the Builder's reason", () => {
    const rows = modeNavItems(modeNavFor({ ...base, ...elia, mode: 'manager', path: ROUTES.DEV_TOOLS_ADK_AGENT_OVERVIEW }));
    const datasets = rows.find((i) => i.id === 'datasets')!;
    expect(datasets.route).toBeUndefined();
    expect(datasets.disabledReason).toBe('elia runs on Substrate, so it has no datasets here.');
    expect(rows.filter((i) => !i.disabledReason).map((i) => i.id).sort()).toEqual([...KINDS.elia.shown].sort());
  });

  it('no row of the agent panel switches the mode: each opens a page both modes share', () => {
    for (const mode of ['builder', 'manager'] as const) {
      const nav = modeNavFor({ ...base, mode, path: ROUTES.DEV_TOOLS_ADK_AGENT_OVERVIEW, app: 'billing_assistant' });
      const routes = modeNavItems(nav).map((i) => i.route!);
      expect(routes.length).toBe(ALL.length);
      for (const route of routes) expect(modeOfPath(`/agents/billing_assistant${route}`), `${mode} ${route}`).toBeNull();
    }
  });
});
