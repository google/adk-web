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

import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ROUTES, fleetDetailPath } from '../../../routes.ts';
import { SRC } from '../../../../test/sourceIndex.ts';
import { modulePages } from '../../../archetypes/registry.ts';
import { ACC_SOURCES_PAGE_TITLE } from '../../../copy/sources.ts';
import {
  ACC_KM_TOKENS,
  ACC_MGR_COST_KPI_SPEND,
  ACC_VIEW_BUILTIN_MANAGER_NAME,
  ACC_GROUP_ISSUES,
  ACC_NAV_EXTENSIONS_FOOT,
  ACC_NEW_AGENT_TITLE,
  ACC_CRUMB_HOME,
  ADK_NAV_DATASETS,
  ADK_NAV_DEPLOYMENTS,
  ADK_NAV_EVAL_RUNS,
  ADK_NAV_HOME,
  ADK_NAV_MONITORING,
  ADK_NAV_PLAYGROUND,
  ADK_NAV_TRACES,
  accNarrowedCrumbName,
} from '../../../copy.ts';
import type { Mode } from '../../shared/mode.ts';
import { ADK_NAV_MODULES, module } from '../modules.ts';
import { HOME_DETAILS, homeDetailView } from '../../fleet/homeDetails.ts';
import { breadcrumbTrail, cameFromName, type Crumb } from '../../../features/navigation/breadcrumbTrail.ts';

const trail = (
  mode: Mode,
  at: string,
  opts?: { subview?: string | null; subviewParents?: readonly string[]; agentLabel?: string | null },
) => {
  const [path, search = ''] = at.split('?');
  return breadcrumbTrail({
    mode,
    path,
    search: search ? `?${search}` : '',
    subview: opts?.subview,
    subviewParents: opts?.subviewParents,
    agentLabel: opts?.agentLabel,
  });
};
const labels = (crumbs: Crumb[]) => crumbs.map((c) => c.label);
const homeOf = (route: string) => ({ route, query: { app: '', tab: '', focus: '', view: '' } });

describe('the breadcrumb trail (`[breadcrumb depth]`)', () => {
  it('is Home alone on every Home view tab, and /fleet names the Manager tab it opens (requirements 2026-12-04)', () => {
    const crumbs = trail('builder', ROUTES.DEV_TOOLS_ADK_HOME);
    expect(crumbs).toEqual([{ id: 'home', label: ACC_CRUMB_HOME, name: ACC_CRUMB_HOME }]);
    expect(ACC_CRUMB_HOME).toBe('Home');
    expect(labels(trail('manager', ROUTES.DEV_TOOLS_ADK_HOME))).toEqual([ACC_CRUMB_HOME]);
    // The view tabs are Home itself: Builder, Manager, a custom view.
    for (const view of ['builder', 'manager', 'latency-watch']) {
      expect(labels(trail('builder', `${ROUTES.DEV_TOOLS_ADK_HOME}?view=${view}`)), view).toEqual([ACC_CRUMB_HOME]);
    }
    // `/fleet` redirects to the Manager tab; its crumb names the tab and opens it.
    const fleet = trail('manager', ROUTES.DEV_TOOLS_ADK_FLEET);
    expect(labels(fleet)).toEqual([ACC_CRUMB_HOME, ACC_VIEW_BUILTIN_MANAGER_NAME]);
  });

  it('renders exact 2-level `Home / <agent>` on every second-level agent page across Builder and Manager', () => {
    const builderAgentRoutes = [
      ROUTES.DEV_TOOLS_ADK_HOME,
      ROUTES.DEV_TOOLS_ADK_AGENT_OVERVIEW,
      ROUTES.DEV_TOOLS_ADK_INSPECTOR,
      ROUTES.DEV_TOOLS_ADK_PLAYGROUND,
      ROUTES.DEV_TOOLS_ADK_EVAL_RUNS,
      ROUTES.DEV_TOOLS_ADK_DATASETS,
      ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS,
      ROUTES.DEV_TOOLS_ADK_TRACES,
      ROUTES.DEV_TOOLS_ADK_MONITORING,
      `${ROUTES.DEV_TOOLS_ADK_EXT}/ax-substrate/overview`,
      `${ROUTES.DEV_TOOLS_ADK_EXT}/budget/metrics`,
    ];
    expect(builderAgentRoutes.length).toBeGreaterThanOrEqual(10);
    for (const route of builderAgentRoutes) {
      const crumbs = trail('builder', `/agents/address_validator${route}`);
      expect(labels(crumbs), `builder ${route}`).toEqual([ACC_CRUMB_HOME, 'address_validator']);
      expect(crumbs[0].to, `builder ${route}`).toEqual(homeOf(ROUTES.DEV_TOOLS_ADK_HOME));
      expect(crumbs[1].to, `builder ${route}`).toBeUndefined();
    }

    const managerAgentRoutes = [
      ROUTES.DEV_TOOLS_ADK_AGENT_OVERVIEW,
      ROUTES.DEV_TOOLS_ADK_HOME,
      ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS,
      ROUTES.DEV_TOOLS_ADK_TRACES,
      ROUTES.DEV_TOOLS_ADK_MONITORING,
      ROUTES.DEV_TOOLS_ADK_EVAL_RUNS,
      ROUTES.DEV_TOOLS_ADK_DATASETS,
      ROUTES.DEV_TOOLS_ADK_PLAYGROUND,
      ROUTES.DEV_TOOLS_ADK_INSPECTOR,
    ];
    for (const route of managerAgentRoutes) {
      const crumbs = trail('manager', `/agents/inventory_agent${route}`);
      expect(labels(crumbs), `manager ${route}`).toEqual([ACC_CRUMB_HOME, 'inventory_agent']);
      expect(crumbs[0].to, `manager ${route}`).toEqual(homeOf(ROUTES.DEV_TOOLS_ADK_HOME));
      expect(crumbs[1].to, `manager ${route}`).toBeUndefined();
    }

    expect(
      labels(trail('builder', `/agents/billing_assistant${ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS}`, { agentLabel: 'Billing Assistant' })),
    ).toEqual([ACC_CRUMB_HOME, 'Billing Assistant']);
  });

  it('draws every top-level unscoped second-level view as 2-level `Home / <Page>`', () => {
    const cases: readonly [Mode, string, string][] = [
      ['builder', ROUTES.DEV_TOOLS_ADK_EVAL_RUNS, ADK_NAV_EVAL_RUNS],
      ['builder', ROUTES.DEV_TOOLS_ADK_DATASETS, ADK_NAV_DATASETS],
      ['builder', ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS, ADK_NAV_DEPLOYMENTS],
      ['builder', ROUTES.DEV_TOOLS_ADK_TRACES, ADK_NAV_TRACES],
      ['builder', ROUTES.DEV_TOOLS_ADK_MONITORING, ADK_NAV_MONITORING],
      ['builder', ROUTES.DEV_TOOLS_ADK_PLAYGROUND, ADK_NAV_PLAYGROUND],
      ['builder', ROUTES.DEV_TOOLS_ADK_INSPECTOR, module('inspector').label],
      ['builder', ROUTES.DEV_TOOLS_ADK_EXTENSIONS, ACC_NAV_EXTENSIONS_FOOT],
      ['builder', `${ROUTES.DEV_TOOLS_ADK_ENTRY}/substrate/builder`, 'Substrate'],
      ['builder', '/groups/gke/alpha', 'alpha'],
      ['manager', ROUTES.DEV_TOOLS_ADK_TRACES, ADK_NAV_TRACES],
      ['manager', ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS, ADK_NAV_DEPLOYMENTS],
    ];
    for (const [mode, route, pageLabel] of cases) {
      const crumbs = trail(mode, route);
      expect(labels(crumbs), `${mode} ${route}`).toEqual([ACC_CRUMB_HOME, pageLabel]);
      expect(crumbs).toHaveLength(2);
      expect(crumbs[1].to).toBeUndefined();
    }
  });

  it('renders exact 2-level `Home / <detail>` across all 23 Manager Home detail views', () => {
    expect(HOME_DETAILS).toHaveLength(23);
    for (const detail of HOME_DETAILS) {
      const view = homeDetailView(detail);
      const crumbs = trail('manager', fleetDetailPath(view));
      expect(labels(crumbs), view).toEqual([ACC_CRUMB_HOME, detail.title]);
      expect(crumbs.map((c) => c.id), view).toEqual(['home', 'detail']);
      expect(crumbs[0].to, view).toEqual(homeOf(ROUTES.DEV_TOOLS_ADK_HOME));
      expect(crumbs[1].to, view).toBeUndefined();
    }

    expect(labels(trail('manager', '/fleet-detail/issues/all'))).toEqual([
      ACC_CRUMB_HOME,
      ACC_GROUP_ISSUES,
    ]);
  });

  it('ends a narrowed detail view with its narrowing, and the detail crumb opens the whole list (`[footer item drill]`)', () => {
    const detail = ROUTES.DEV_TOOLS_ADK_FLEET_DETAIL;
    const tokens = trail('manager', `/fleet-detail/kpis/tokens?model=gemini-3.8-flash`);
    expect(labels(tokens)).toEqual([ACC_CRUMB_HOME, ACC_KM_TOKENS, 'gemini-3.8-flash']);
    expect(tokens.map((c) => c.id)).toEqual(['home', 'detail', 'subview']);
    expect(tokens[1].to).toEqual({ route: detail, query: { app: '', tab: '', view: 'kpis.tokens' } });
    expect(tokens[2].to).toBeUndefined();
    expect(tokens[2].name).toBe(accNarrowedCrumbName(ACC_KM_TOKENS, 'gemini-3.8-flash'));

    // An environment reads as its label, an agent as its id; a search or a filter the view doesn't declare names nothing.
    expect(labels(trail('manager', `/fleet-detail/kpis/active?env=prd`)).at(-1)).toBe('Production');
    expect(labels(trail('manager', `/fleet-detail/cost/spend?agent=case_router&search=case`))).toEqual([
      ACC_CRUMB_HOME,
      ACC_MGR_COST_KPI_SPEND,
      'case_router',
    ]);
    expect(labels(trail('manager', `/fleet-detail/cost/spend?search=case`))).toEqual([ACC_CRUMB_HOME, ACC_MGR_COST_KPI_SPEND]);
  });

  it('ends Monitoring and Deployments narrowed by a Builder footer item with it; the page crumb keeps the figure query', () => {
    const monitoring = trail('builder', `${ROUTES.DEV_TOOLS_ADK_MONITORING}?sort=errorRate&agent=shipping_options_agent`);
    expect(labels(monitoring)).toEqual([ACC_CRUMB_HOME, ADK_NAV_MONITORING, 'shipping_options_agent']);
    expect(monitoring[1].to).toEqual({ route: ROUTES.DEV_TOOLS_ADK_MONITORING, query: { app: '', tab: '', sort: 'errorRate' } });
    const deployments = trail('builder', `${ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS}?status=live,updating&env=Production`);
    expect(labels(deployments)).toEqual([ACC_CRUMB_HOME, ADK_NAV_DEPLOYMENTS, 'Production']);
    expect(deployments[1].to?.query).toEqual({ app: '', tab: '', status: 'live,updating' });
    // The figure's own query is not a narrowing.
    expect(labels(trail('builder', `${ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS}?status=live,updating`))).toEqual([
      ACC_CRUMB_HOME,
      ADK_NAV_DEPLOYMENTS,
    ]);
  });

  it('reads a retired new-tab query as Home / module without an agent crumb', () => {
    const crumbs = trail('builder', `${ROUTES.DEV_TOOLS_ADK_EVAL_RUNS}?tab=new:n1`);
    expect(labels(crumbs)).toEqual([ACC_CRUMB_HOME, ADK_NAV_EVAL_RUNS]);
    expect(crumbs[0].to).toEqual(homeOf(ROUTES.DEV_TOOLS_ADK_HOME));
    expect(crumbs[1].to).toBeUndefined();
  });

  it('names the agent page a drill-down opens from, then adds +1 crumb per step (`[drill-down names its page]`)', () => {
    const overviewOf = (app: string) => ({ route: ROUTES.DEV_TOOLS_ADK_AGENT_OVERVIEW, query: { app, tab: '' } });
    const listOf = (route: string, app: string) => ({ route, query: { app, tab: '' } });

    // The experiment opened from the Evaluations table.
    const experiment = trail('builder', `/agents/checkout_assistant${ROUTES.DEV_TOOLS_ADK_EVAL_RUNS}?experiment=checkout_faq`, {
      subview: 'checkout_faq',
    });
    expect(labels(experiment)).toEqual([ACC_CRUMB_HOME, 'checkout_assistant', ADK_NAV_EVAL_RUNS, 'checkout_faq']);
    expect(experiment.map((c) => c.id)).toEqual(['home', 'agent', 'page', 'subview']);
    expect(experiment[1].to).toEqual(overviewOf('checkout_assistant'));
    expect(experiment[2].to).toEqual(listOf(ROUTES.DEV_TOOLS_ADK_EVAL_RUNS, 'checkout_assistant'));
    expect(experiment[3]).toEqual({ id: 'subview', label: 'checkout_faq', name: 'checkout_faq' });

    const evalCase = trail('builder', `/agents/billing_assistant${ROUTES.DEV_TOOLS_ADK_EVAL_RUNS}?exp=r1&case=refund`, {
      subviewParents: ['billing_faq', 'run-r1'],
      subview: 'refund',
    });
    expect(labels(evalCase)).toEqual([ACC_CRUMB_HOME, 'billing_assistant', ADK_NAV_EVAL_RUNS, 'billing_faq', 'run-r1', 'refund']);
    expect(evalCase.map((c) => c.id)).toEqual(['home', 'agent', 'page', 'subpage', 'subpage', 'subview']);

    const deploymentDetail = trail('builder', `/agents/address_validator${ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS}?deployment=dep-prod`, {
      subview: 'Production · Cloud Run',
    });
    expect(labels(deploymentDetail)).toEqual([ACC_CRUMB_HOME, 'address_validator', ADK_NAV_DEPLOYMENTS, 'Production · Cloud Run']);
    expect(deploymentDetail[2].to).toEqual(listOf(ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS, 'address_validator'));

    // Manager names the same page under unified Home.
    const managerRun = trail('manager', `/agents/support_agent${ROUTES.DEV_TOOLS_ADK_TRACES}?session=s1`, { subview: 'Where is my order?' });
    expect(labels(managerRun)).toEqual([ACC_CRUMB_HOME, 'support_agent', ADK_NAV_TRACES, 'Where is my order?']);
    expect(managerRun[0].to).toEqual(homeOf(ROUTES.DEV_TOOLS_ADK_HOME));
    expect(managerRun[1].to).toEqual(overviewOf('support_agent'));

    // A page's own list stays `Home / <agent>`; a sub-view named like the agent or the page adds nothing new.
    expect(labels(trail('builder', `/agents/checkout_assistant${ROUTES.DEV_TOOLS_ADK_EVAL_RUNS}`))).toEqual([ACC_CRUMB_HOME, 'checkout_assistant']);
    expect(labels(trail('builder', `/agents/support_agent${ROUTES.DEV_TOOLS_ADK_DATASETS}`, { subview: 'support_agent' }))).toEqual([
      ACC_CRUMB_HOME,
      'support_agent',
    ]);
    expect(labels(trail('builder', `/agents/support_agent${ROUTES.DEV_TOOLS_ADK_TRACES}?session=s1`, { subview: ADK_NAV_TRACES }))).toEqual([
      ACC_CRUMB_HOME,
      'support_agent',
      ADK_NAV_TRACES,
    ]);
  });

  it('names each agent page by its left panel row, in both modes, and adds no page crumb on the Overview', () => {
    const pages = [...ADK_NAV_MODULES.filter((m) => m.id !== 'home' && m.id !== 'overview'), module('inspector')];
    expect(pages.map((m) => m.label)).toEqual(expect.arrayContaining([ADK_NAV_EVAL_RUNS, ADK_NAV_TRACES, ADK_NAV_DEPLOYMENTS]));
    for (const mode of ['builder', 'manager'] as const) {
      for (const m of pages) {
        const crumbs = trail(mode, `/agents/support_agent${m.route}?item=i1`, { subview: 'item one' });
        expect(labels(crumbs), `${mode} ${m.route}`).toEqual([ACC_CRUMB_HOME, 'support_agent', m.label, 'item one']);
        expect(crumbs[2].to, `${mode} ${m.route}`).toEqual({ route: m.route, query: { app: 'support_agent', tab: '' } });
      }
      const onOverview = trail(mode, `/agents/support_agent`, { subview: 'item one' });
      expect(onOverview.map((c) => c.id)).toEqual(['home', 'agent', 'subview']);
    }
  });

  it('is empty on Welcome', () => {
    expect(trail('builder', ROUTES.DEV_TOOLS_ADK_WELCOME)).toEqual([]);
  });

  it('names Data sources and New agent as `Home / <Page>` (`[every page has a crumb]`)', () => {
    for (const mode of ['builder', 'manager'] as const) {
      expect(labels(trail(mode, ROUTES.DEV_TOOLS_ADK_SOURCES)), mode).toEqual([ACC_CRUMB_HOME, ACC_SOURCES_PAGE_TITLE]);
      expect(labels(trail(mode, ROUTES.DEV_TOOLS_ADK_NEW_AGENT)), mode).toEqual([ACC_CRUMB_HOME, ACC_NEW_AGENT_TITLE]);
    }
  });
});

/**
 * The route census (every subpage has a breadcrumb on its
 * header). Every `<Route path>` in
 * `app/Routes.tsx` is listed here with the addresses it serves, or with why it has no trail of its own; each address
 * reads at least `Home / <Page>` in both modes. A new route fails the first test until it is listed, so no page below
 * Home ships without a crumb again.
 */
describe('the route census: every page below Home has a breadcrumb', () => {
  const routesSource = fs.readFileSync(path.join(SRC, 'app/Routes.tsx'), 'utf8');
  /** Every `path=` a `<Route>` takes, as written: a string literal, or the expression in braces. */
  const routePaths = [...routesSource.matchAll(/<Route\b[^>]*?\bpath=(?:"([^"]*)"|\{(.+?)\}\s+(?:element|>))/g)].map((m) => m[1] ?? m[2]);
  const agentPages = () => modulePages().map((p) => `/agents/a1/${p.path}`);
  const stage = (route: string) => [route, `/agents/a1${route}`];
  /** Each route's addresses (its params filled in), or null with the reason it shows no trail. */
  const CENSUS: Record<string, readonly string[] | { none: string }> = {
    playground: stage(ROUTES.DEV_TOOLS_ADK_PLAYGROUND),
    'eval-runs': stage(ROUTES.DEV_TOOLS_ADK_EVAL_RUNS),
    datasets: stage(ROUTES.DEV_TOOLS_ADK_DATASETS),
    deployments: stage(ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS),
    traces: stage(ROUTES.DEV_TOOLS_ADK_TRACES),
    monitoring: stage(ROUTES.DEV_TOOLS_ADK_MONITORING),
    inspector: stage(ROUTES.DEV_TOOLS_ADK_INSPECTOR),
    'entry/:extension/:mode/:page?': ['/entry/substrate/builder', '/entry/substrate/manager/overview'],
    'relativeTo(ROUTES.DEV_TOOLS_ADK_NEW_AGENT)': [ROUTES.DEV_TOOLS_ADK_NEW_AGENT],
    'relativeTo(ROUTES.DEV_TOOLS_ADK_NEW_VIEW)': [ROUTES.DEV_TOOLS_ADK_NEW_VIEW],
    'relativeTo(ROUTES.DEV_TOOLS_ADK_VIEW_EDIT)': ['/views/ops/edit'],
    'groups/:target/:fleet/:page?': ['/groups/gke/alpha', '/groups/gke/alpha/traces'],
    extensions: [ROUTES.DEV_TOOLS_ADK_EXTENSIONS],
    // An extension's details page: `Home / Extensions / <extension>`.
    'extensions/:extension': [`${ROUTES.DEV_TOOLS_ADK_EXTENSIONS}/ax-substrate`, `${ROUTES.DEV_TOOLS_ADK_EXTENSIONS}/partner-ext`],
    'relativeTo(ROUTES.DEV_TOOLS_ADK_SOURCES)': [ROUTES.DEV_TOOLS_ADK_SOURCES],
    'relativeTo(ROUTES.DEV_TOOLS_ADK_WELCOME)': { none: 'the mode onboarding: a full-window stage, no top bar trail' },
    'relativeTo(ROUTES.DEV_TOOLS_ADK_FLEET)': [ROUTES.DEV_TOOLS_ADK_FLEET],
    '`${relativeTo(ROUTES.DEV_TOOLS_ADK_FLEET_DETAIL)}/:group/:detail`': ['/fleet-detail/kpis/tokens', '/fleet-detail/issues/all'],
    'agents/:app': ['/agents/a1'],
    'ext/:extension/:page': ['/agents/a1/ext/substrate/overview'],
    'p.path': agentPages(),
    '*': { none: 'an unknown page opens the mode’s landing (Home)' },
  };

  it('lists every route in app/Routes.tsx', () => {
    // The current population, so an empty scan can't pass for a clean one.
    expect(routePaths.length).toBeGreaterThanOrEqual(18);
    expect(routePaths.filter((p) => !(p in CENSUS))).toEqual([]);
    expect(Object.keys(CENSUS).filter((p) => !routePaths.includes(p))).toEqual([]);
  });

  it('gives every listed address at least `Home / <Page>` in both modes', () => {
    const missing: string[] = [];
    for (const [route, at] of Object.entries(CENSUS)) {
      if (!Array.isArray(at)) continue;
      for (const address of at as readonly string[]) {
        for (const mode of ['builder', 'manager'] as const) {
          const crumbs = trail(mode, address);
          if (crumbs.length < 2 || crumbs[0].id !== 'home' || !crumbs.at(-1)?.label) missing.push(`${mode} ${address} (${route}): ${labels(crumbs).join(' / ')}`);
        }
      }
    }
    expect(missing).toEqual([]);
  });
});

describe('the name of the page a history entry was opened from', () => {
  const name = (mode: Mode, from: string, at: string, opts?: { subview?: string | null; agentLabel?: string | null }) => {
    const [path, search = ''] = from.split('?');
    return cameFromName({
      mode,
      from: { path, search: search ? `?${search}` : '', subview: opts?.subview, agentLabel: opts?.agentLabel },
      path: at.split('?')[0],
    });
  };

  it('names an agent Overview by the agent, a section page by its section, and a sub-view by its title', () => {
    expect(
      name('builder', `/agents/billing_assistant`, `/agents/billing_assistant${ROUTES.DEV_TOOLS_ADK_EVAL_RUNS}`),
    ).toBe('billing_assistant');
    expect(
      name(
        'builder',
        `/agents/billing_assistant`,
        `/agents/billing_assistant${ROUTES.DEV_TOOLS_ADK_EVAL_RUNS}`,
        { agentLabel: 'Billing Assistant' },
      ),
    ).toBe('Billing Assistant');
    expect(
      name('builder', `/agents/billing_assistant${ROUTES.DEV_TOOLS_ADK_EVAL_RUNS}`, `/agents/billing_assistant${ROUTES.DEV_TOOLS_ADK_DATASETS}`),
    ).toBe(ADK_NAV_EVAL_RUNS);
    expect(
      name(
        'builder',
        `/agents/support_agent${ROUTES.DEV_TOOLS_ADK_DATASETS}?dataset=support-orders`,
        `/agents/support_agent${ROUTES.DEV_TOOLS_ADK_EVAL_RUNS}`,
        { subview: 'support-orders' },
      ),
    ).toBe('support-orders');
  });

  it('uses Home or the section name for another section’s page or Pick view', () => {
    expect(name('builder', ROUTES.DEV_TOOLS_ADK_HOME, `/agents/inventory_agent${ROUTES.DEV_TOOLS_ADK_TRACES}`)).toBe(ADK_NAV_HOME);
    expect(name('builder', ROUTES.DEV_TOOLS_ADK_EVAL_RUNS, `/agents/billing_assistant`)).toBe(
      ADK_NAV_EVAL_RUNS,
    );
    expect(name('manager', ROUTES.DEV_TOOLS_ADK_HOME, `/agents/inventory_agent${ROUTES.DEV_TOOLS_ADK_TRACES}`)).toBe(
      ADK_NAV_HOME,
    );
    expect(name('manager', ROUTES.DEV_TOOLS_ADK_FLEET, `/agents/inventory_agent${ROUTES.DEV_TOOLS_ADK_TRACES}`)).toBe(
      ACC_VIEW_BUILTIN_MANAGER_NAME,
    );
    // Every Home view tab is Home.
    expect(name('manager', `${ROUTES.DEV_TOOLS_ADK_HOME}?view=fleet`, `/agents/inventory_agent${ROUTES.DEV_TOOLS_ADK_TRACES}`)).toBe(
      ADK_NAV_HOME,
    );
  });

  it('keeps the module or section name inside the same section', () => {
    expect(
      name('builder', ROUTES.DEV_TOOLS_ADK_EVAL_RUNS, `/agents/billing_assistant${ROUTES.DEV_TOOLS_ADK_EVAL_RUNS}?run=run-bi-3`),
    ).toBe(ADK_NAV_EVAL_RUNS);
  });

  it('uses extensionLabel on /entry/:extension/:mode so acronyms like AX keep their casing', () => {
    const crumbs = breadcrumbTrail({
      mode: 'manager',
      path: '/entry/ax/manager',
      search: '',
      extensionLabel: 'AX',
    });
    expect(labels(crumbs)).toEqual([ADK_NAV_HOME, 'AX']);
  });
});
