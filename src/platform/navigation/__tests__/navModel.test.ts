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

// The two-level nav (docs/oct20/redesign.md decision 1; spec S1.2, S3): the top level on Home,
// the agent level on every other page, and the cloud-only gate.
import { describe, expect, it } from 'vitest';
import { ROUTES } from '../../../routes.ts';
import {
  modulePagesFor,
  navAgentRoute,
  navModelFor,
  navItems,
  navLevelFor,
  type Nav,
  type NavContext,
} from '../../../features/navigation/navModel.ts';
import { moduleForPath } from '../modules.ts';
import { ADK_INSPECTOR_ROUTE } from '../inspectorModule.ts';
import { ACC_NAV_AGENTS_GROUP, ACC_NAV_BACK_HOME, ADK_FLEET_LOCAL_REPO } from '../../../copy.ts';

const LOCAL = ['billing_assistant', 'gear_advisor', 'support_agent'];
const AGENTS = [
  ...LOCAL.map((app) => ({ app, local: true })),
  { app: 'docs_qa_bot', local: false },
  { app: 'inventory_agent', local: false, failing: true },
];

const ctx = (patch: Partial<NavContext>): NavContext => ({
  path: ROUTES.DEV_TOOLS_ADK_PLAYGROUND,
  app: 'billing_assistant',
  localApps: LOCAL,
  agents: AGENTS,
  ...patch,
});

const ids = (nav: Nav) => navItems(nav).map((i) => i.id);
const selected = (nav: Nav) => navItems(nav).filter((i) => i.selected).map((i) => i.id);
const off = (nav: Nav) => navItems(nav).filter((i) => !i.route).map((i) => i.id);
const AGENT_PAGES = ['overview', 'playground', 'eval-runs', 'datasets', 'deployments', 'traces', 'monitoring'];

describe('accNavFor: top level', () => {
  it('lists Home first, then every agent under one label, with Home selected', () => {
    const nav = navModelFor(ctx({ path: ROUTES.DEV_TOOLS_ADK_HOME }));
    expect(nav.level).toBe('top');
    expect(ids(nav)).toEqual(['home', ...AGENTS.map((a) => `agent:${a.app}`)]);
    expect(selected(nav)).toEqual(['home']);
    expect(nav.blocks.map((b) => (b.kind === 'group' ? b.label : b.kind))).toEqual([null, ACC_NAV_AGENTS_GROUP]);
    expect(nav.landing).toBe(ROUTES.DEV_TOOLS_ADK_HOME);
  });

  it('opens every agent on its Overview, local or cloud-only, setting ?app=', () => {
    const rows = navItems(navModelFor(ctx({ path: ROUTES.DEV_TOOLS_ADK_HOME })));
    expect(rows.find((r) => r.id === 'agent:gear_advisor')).toMatchObject({ route: ROUTES.DEV_TOOLS_ADK_AGENT_OVERVIEW, query: { app: 'gear_advisor' } });
    expect(rows.find((r) => r.id === 'agent:docs_qa_bot')).toMatchObject({ route: ROUTES.DEV_TOOLS_ADK_AGENT_OVERVIEW, query: { app: 'docs_qa_bot' } });
    expect(navAgentRoute({ local: true })).toBe(ROUTES.DEV_TOOLS_ADK_AGENT_OVERVIEW);
  });

  it('marks only an agent whose deployments all failed, and names that state', () => {
    const rows = navItems(navModelFor(ctx({ path: ROUTES.DEV_TOOLS_ADK_HOME })));
    expect(rows.filter((r) => r.agent?.failing).map((r) => r.id)).toEqual(['agent:inventory_agent']);
    expect(rows.find((r) => r.id === 'agent:inventory_agent')!.description).toMatch(/failed/);
  });

  it('falls back to the local agents while the fleet loads', () => {
    expect(ids(navModelFor(ctx({ path: ROUTES.DEV_TOOLS_ADK_HOME, agents: undefined })))).toEqual(['home', ...LOCAL.map((a) => `agent:${a}`)]);
  });

  it('badges an agent with Local repo when localRepo is true', () => {
    const nav = navModelFor(ctx({ path: ROUTES.DEV_TOOLS_ADK_HOME, agents: [{ app: 'billing_assistant', local: true, localRepo: true }] }));
    const row = navItems(nav).find((r) => r.id === 'agent:billing_assistant');
    expect(row?.badge).toBe(ADK_FLEET_LOCAL_REPO);
  });
});

describe('accNavFor: agent level', () => {
  it('heads the level with Back and the agent name, then exactly the lifecycle pages in their groups', () => {
    const nav = navModelFor(ctx({ path: ROUTES.DEV_TOOLS_ADK_MONITORING, app: 'gear_advisor' }));
    expect(nav.level).toBe('agent');
    expect(nav.blocks[0]).toEqual({ kind: 'header', title: 'gear_advisor', back: { label: ACC_NAV_BACK_HOME, route: ROUTES.DEV_TOOLS_ADK_HOME } });
    expect(ids(nav)).toEqual(AGENT_PAGES);
    expect(nav.blocks.slice(1).map((b) => (b.kind === 'group' ? `${b.label}:${b.items.map((i) => i.id).join(',')}` : b.kind))).toEqual([
      'null:overview',
      'Build:playground',
      'Evaluate:eval-runs,datasets',
      'Ship:deployments',
      'Operate:traces,monitoring',
    ]);
    expect(selected(nav)).toEqual(['monitoring']);
  });

  it("has no Home, Agents or Experiments row on any page, and an agent's level starts with its Overview", () => {
    for (const path of [ROUTES.DEV_TOOLS_ADK_HOME, ROUTES.DEV_TOOLS_ADK_PLAYGROUND, ROUTES.DEV_TOOLS_ADK_MONITORING]) {
      const rows = ids(navModelFor(ctx({ path })));
      for (const gone of ['agents', 'experiments']) expect(rows).not.toContain(gone);
    }
    expect(ids(navModelFor(ctx({ path: ROUTES.DEV_TOOLS_ADK_HOME })))).not.toContain('overview');
    expect(ids(navModelFor(ctx({ path: ROUTES.DEV_TOOLS_ADK_PLAYGROUND })))).not.toContain('home');
    expect(ids(navModelFor(ctx({ path: ROUTES.DEV_TOOLS_ADK_PLAYGROUND })))[0]).toBe('overview');
    expect(selected(navModelFor(ctx({ path: ROUTES.DEV_TOOLS_ADK_AGENT_OVERVIEW })))).toEqual(['overview']);
  });


  it('lists no page for the retired module pages (capabilities, instances, policy)', () => {
    for (const app of ['gear_advisor', 'reference_harness', 'support_harness']) expect(modulePagesFor(app)).toEqual([]);
  });

  it('shows Build: Playground; the Builder nav (`accModeNavFor`) adds Inspect before it (#274)', () => {
    const nav = navModelFor(ctx({ path: ROUTES.DEV_TOOLS_ADK_PLAYGROUND, app: 'gear_advisor' }));
    expect(
      nav.blocks.slice(1).map((b) => (b.kind === 'group' ? `${b.label}:${b.items.map((i) => i.id).join(',')}` : b.kind)),
    ).toEqual([
      'null:overview',
      'Build:playground',
      'Evaluate:eval-runs,datasets',
      'Ship:deployments',
      'Operate:traces,monitoring',
    ]);
    expect(selected(nav)).toEqual(['playground']);
  });
});

describe('accNavFor: cloud-only agents', () => {
  it('opens every page, with no Local only gate', () => {
    const nav = navModelFor(ctx({ path: ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS, app: 'docs_qa_bot' }));
    expect(off(nav)).toEqual([]);
    expect(navItems(nav).some((i) => i.badge)).toBe(false);
    expect(selected(nav)).toEqual(['deployments']);
  });
});

describe('levels and routes', () => {
  it('puts Home, the root and unknown pages at the top level, every other page at the agent level', () => {
    for (const path of [ROUTES.DEV_TOOLS_ADK_HOME, '/unknown']) {
      expect(navLevelFor(path)).toBe('top');
    }
    for (const path of [ADK_INSPECTOR_ROUTE, ROUTES.DEV_TOOLS_ADK_PLAYGROUND, ROUTES.DEV_TOOLS_ADK_EVAL_RUNS, ROUTES.DEV_TOOLS_ADK_AGENT_OVERVIEW]) {
      expect(navLevelFor(path)).toBe('agent');
    }
  });

  it('maps an unknown page to Home', () => {
    expect(moduleForPath(ROUTES.DEV_TOOLS_ADK_AGENT_OVERVIEW)).toBe('overview');
    expect(moduleForPath(ADK_INSPECTOR_ROUTE)).toBe('inspector');
    expect(moduleForPath('/chat')).toBe('home');
  });
});

