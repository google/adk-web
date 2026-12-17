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

/**
 * Pure builder for the top bar's breadcrumb trail and Back label helper (`accCameFromName`).
 *
 * Navigation depth contract:
 * - Level 1 (Home: Builder `/`, Manager `/fleet`): `[{ id: 'home', ... }]` (hidden on Home by `AccAgentBreadcrumb`).
 * - Level 2 (every page one step below Home — ALWAYS 2 crumbs):
 *   - Single-agent views (`/agents/<agent>` across Overview, Inspect, Playground, Evaluations, Datasets, Deployments,
 *     Traces, Monitoring, extension panels/tabs/entries, and Manager agent views): `Home / <agent>`.
 *     Left-panel section tabs switch laterally inside Level 2 and never add a 3rd crumb.
 *   - Manager Home detail subpages (`/fleet-detail/<group>/<id>`): `Home / <detail>` (sections on Manager Home are
 *     in-page anchors, never an extra breadcrumb level). Narrowed by one of its filters (a metric card's footer item:
 *     `&model=`, `&env=`, `&agent=`, ...), the view adds its narrowing: `Home / <detail> / <item>`, and `<detail>` opens the whole list, the card's hero view.
 *   - Top-level unscoped pages (All-agents / Pick views, standalone Extensions, Fleet entries, Fleet groups): `Home / <Page>`.
 *     Monitoring and Deployments narrowed by a Builder card's footer item (`&agent=`, `&env=`) add it the same way, and
 *     `<Page>` keeps the figure's own query (`sort`, `status`).
 * - Level 3+ (in-page drill-downs registered via `useAccBreadcrumbSubview`): `Home / <Level 2> [/ <parent>...] / <subview>`,
 *   adding +1 crumb per drill-down step. On an agent's page a drill-down first names the page it drills from: `Home / <agent> / <Page> [/ <parent>...] / <subview>`, `<Page>` being the page's left
 *   panel row (Evaluations, Traces, Deployments). `<Page>` opens the page's list and `<agent>` the agent's Overview.
 */
import { matchPath } from 'react-router-dom';
import { ROUTES, agentOfPath, decodeSegment, stripAgent } from '../../routes.ts';
import {
  ACC_CRUMB_HOME,
  ACC_NAV_EXTENSIONS_FOOT,
  ACC_NEW_AGENT_TITLE,
  ACC_TOP_NAV_FLEET_OVERVIEW,
  ACC_VIEW_ACTION_EDIT,
  ACC_VIEW_PAGE_NEW_TITLE,
  accNarrowedCrumbName,
} from '../../copy.ts';
import { getViewById } from '../../platform/views/index.ts';
import { ACC_SOURCES_PAGE_TITLE } from '../../copy/sources.ts';
import {
  ADK_MANAGER_MODULES,
  ADK_MODULES,
  ADK_NAV_MODULES,
  module,
  type Module,
} from '../../platform/navigation/modules.ts';
import { fleetGroupFromPath } from '../../platform/fleet/fleetGroupModel.ts';
import { homeDetailNarrowing, homeDetailOf, homeDetailView } from '../../platform/fleet/homeDetails.ts';
import { isHome, levelFor } from './level.ts';
import { narrowingOf } from '../../platform/navigation/narrowing.ts';
import { MARKETPLACE_CATALOG } from '../../platform/extensions/marketplace.ts';

export type CrumbId = 'home' | 'agent' | 'page' | 'subpage' | 'subview' | 'group' | 'detail';

export interface CrumbTarget {
  route: string;
  query: Record<string, string>;
}

export interface Crumb {
  id: CrumbId;
  label: string;
  name: string;
  to?: CrumbTarget;
}

/**
 * The filters a top-level page's crumb names: the narrowing a Builder Key metrics card's
 * footer item sets on the page its figure opens (Errors, Latency and Requests open Monitoring; Active deployments opens
 * Deployments).
 */
const PAGE_NARROWING: Readonly<Record<string, readonly string[]>> = {
  [ROUTES.DEV_TOOLS_ADK_MONITORING]: ['agent'],
  [ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS]: ['env', 'agent'],
};

/** A narrowed page's own target with the narrowing (and any search) left out: the figure's view. */
function withoutNarrowing(route: string, params: URLSearchParams, keys: readonly string[]): CrumbTarget {
  const query: Record<string, string> = { app: '', tab: '' };
  for (const [key, value] of params) {
    if (key !== 'app' && key !== 'tab' && key !== 'find' && key !== 'search' && !keys.includes(key)) query[key] = value;
  }
  return { route, query };
}

interface AccBreadcrumbSection {
  id: string;
  label: string;
  route: string;
}

const INSPECTOR_MODULE = module('inspector');

const CORE_STAGE_SECTIONS: readonly AccBreadcrumbSection[] = [
  ...ADK_NAV_MODULES.filter((m): m is Module & { route: string } => m.id !== 'overview' && Boolean(m.route)).map(
    (m) => ({ id: m.id, label: m.label, route: m.route }),
  ),
  { id: INSPECTOR_MODULE.id, label: INSPECTOR_MODULE.label, route: INSPECTOR_MODULE.route! },
];

const MANAGER_STAGE_SECTIONS: readonly AccBreadcrumbSection[] = ADK_MANAGER_MODULES.filter(
  (m): m is Module & { route: string } => Boolean(m.route),
).map((m) => ({ id: m.id, label: m.label, route: m.route }));

const EXTENSIONS_SECTION: AccBreadcrumbSection = {
  id: 'extensions',
  label: ACC_NAV_EXTENSIONS_FOOT,
  route: ROUTES.DEV_TOOLS_ADK_EXTENSIONS,
};

/**
 * Top-level pages that no module names (every subpage has a breadcrumb in its header): each reads `Home / <Page>`, titled
 * as its own header titles it. A new top-level route lands here, or the route census in `breadcrumbTrail.test.ts` fails.
 */
const TOP_PAGE_SECTIONS: readonly AccBreadcrumbSection[] = [
  { id: 'sources', label: ACC_SOURCES_PAGE_TITLE, route: ROUTES.DEV_TOOLS_ADK_SOURCES },
  { id: 'new-agent', label: ACC_NEW_AGENT_TITLE, route: ROUTES.DEV_TOOLS_ADK_NEW_AGENT },
  { id: 'new-view', label: ACC_VIEW_PAGE_NEW_TITLE, route: ROUTES.DEV_TOOLS_ADK_NEW_VIEW },
];

const ALL_SECTIONS: readonly AccBreadcrumbSection[] = [
  ...CORE_STAGE_SECTIONS,
  ...MANAGER_STAGE_SECTIONS,
  ...ADK_MODULES.filter((m): m is Module & { route: string } => Boolean(m.route)).map((m) => ({
    id: m.id,
    label: m.label,
    route: m.route,
  })),
  EXTENSIONS_SECTION,
  ...TOP_PAGE_SECTIONS,
];

const under = (pathname: string, route: string): boolean => pathname === route || pathname.startsWith(`${route}/`);

function topSectionForPath(pathname: string, mode: 'builder' | 'manager' = 'builder'): AccBreadcrumbSection | null {
  const preferred = mode === 'manager' ? [...MANAGER_STAGE_SECTIONS, ...CORE_STAGE_SECTIONS] : [...CORE_STAGE_SECTIONS, ...MANAGER_STAGE_SECTIONS];
  return (
    preferred.find((s) => under(pathname, s.route)) ??
    ALL_SECTIONS.find((s) => under(pathname, s.route)) ??
    null
  );
}

function isAgentOverviewPath(pathname: string): boolean {
  return (
    pathname === ROUTES.DEV_TOOLS_ADK_HOME ||
    under(pathname, ROUTES.DEV_TOOLS_ADK_AGENT_OVERVIEW) ||
    under(pathname, ROUTES.DEV_TOOLS_ADK_FLEET) ||
    under(pathname, ROUTES.DEV_TOOLS_ADK_EXT)
  );
}

/** The agent page a path shows, named as its left panel row names it; null on the agent's Overview. */
function agentPageOf(pathname: string): AccBreadcrumbSection | null {
  if (isAgentOverviewPath(pathname)) return null;
  return CORE_STAGE_SECTIONS.find((s) => under(pathname, s.route)) ?? null;
}

function entryExtensionLabel(path: string, known?: string | null): string | null {
  if (!under(path, ROUTES.DEV_TOOLS_ADK_ENTRY)) return null;
  const seg = path.slice(ROUTES.DEV_TOOLS_ADK_ENTRY.length + 1).split('/')[0];
  if (!seg) return null;
  return (
    known?.trim() ||
    seg
      .split(/[-_]+/)
      .filter(Boolean)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(' ')
  );
}

/**
 * An extension's details page (`/extensions/<id>`): its name as the catalog gives it, else the
 * id in words. Null on any other path, `/extensions` (the drawer) included.
 */
function extensionDetailsLabel(path: string, known?: string | null): string | null {
  if (!path.startsWith(`${ROUTES.DEV_TOOLS_ADK_EXTENSIONS}/`)) return null;
  const seg = decodeURIComponent(path.slice(ROUTES.DEV_TOOLS_ADK_EXTENSIONS.length + 1).split('/')[0] ?? '');
  if (!seg) return null;
  const cat = MARKETPLACE_CATALOG.find((c) => c.names.includes(seg));
  return (
    known?.trim() ||
    cat?.displayName ||
    seg
      .split(/[-_]+/)
      .filter(Boolean)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(' ')
  );
}

function appendSubviews(
  crumbs: Crumb[],
  subview: string | null | undefined,
  subviewParents: readonly string[] | undefined,
  parentTo: CrumbTarget,
): Crumb[] {
  if (subviewParents?.length) {
    for (const parentLabel of subviewParents) {
      const prev = crumbs[crumbs.length - 1];
      if (parentLabel && parentLabel !== prev?.label) {
        crumbs.push({ id: 'subpage', label: parentLabel, name: parentLabel, to: parentTo });
      }
    }
  }
  const end = crumbs[crumbs.length - 1];
  if (subview && subview !== end?.label) {
    crumbs.push({ id: 'subview', label: subview, name: subview });
  }
  const last = crumbs[crumbs.length - 1];
  crumbs[crumbs.length - 1] = { id: last.id, label: last.label, name: last.name };
  return crumbs;
}

/**
 * The trail for the page on screen.
 * Returns `[]` on `/welcome`.
 * Home returns `[{ id: 'home', label: 'Home', name: 'Home' }]` unless `subview` is set.
 */
export function breadcrumbTrail({
  mode = 'builder',
  path: fullPath,
  search,
  subview,
  subviewParents,
  agentLabel,
  extensionLabel,
}: {
  mode?: 'builder' | 'manager';
  path: string;
  search: string;
  subview?: string | null;
  subviewParents?: readonly string[];
  agentLabel?: string | null;
  /** On an extension's details page, the name the page shows (the catalog's otherwise), so the leaf and the title agree. */
  extensionLabel?: string | null;
  /** Kept for callers: every Home view tab is Home itself (`isHome`), so the trail names no view. */
  activeView?: { id: string; name: string } | null;
}): Crumb[] {
  if (under(fullPath, ROUTES.DEV_TOOLS_ADK_WELCOME)) return [];
  // The agent is in the path (`/agents/<app>/...`); `path` is the page under it.
  const app = agentOfPath(fullPath);
  const path = stripAgent(fullPath);
  const homeRoute = ROUTES.DEV_TOOLS_ADK_HOME;
  const homeTo: CrumbTarget = {
    route: homeRoute,
    query: { app: '', tab: '', focus: '', view: '' },
  };
  const homeCrumb: Crumb = {
    id: 'home',
    label: ACC_CRUMB_HOME,
    name: ACC_CRUMB_HOME,
    to: homeTo,
  };
  const params = new URLSearchParams(search);
  const fleetGroup = fleetGroupFromPath(path)?.group;

  if (isHome({ mode, path: fullPath, search })) {
    return appendSubviews([homeCrumb], subview, subviewParents, homeTo);
  }

  // Manager Home's old address (`/fleet`, which opens Fleet overview at bare `/`): its crumb names the tab and opens it.
  if (!app && under(path, ROUTES.DEV_TOOLS_ADK_FLEET) && !under(path, ROUTES.DEV_TOOLS_ADK_FLEET_DETAIL)) {
    const managerTo: CrumbTarget = { route: ROUTES.DEV_TOOLS_ADK_HOME, query: { app: '', tab: '', view: '' } };
    const label = getViewById('fleet')?.name ?? ACC_TOP_NAV_FLEET_OVERVIEW;
    return appendSubviews([homeCrumb, { id: 'page', label, name: label, to: managerTo }], subview, subviewParents, managerTo);
  }

  // Manager Home detail views (`/fleet-detail/<group>/<id>`): second-level pages under Manager Home (`Home / <detail>`).
  if (under(path, ROUTES.DEV_TOOLS_ADK_FLEET_DETAIL)) {
    const at = matchPath(`${ROUTES.DEV_TOOLS_ADK_FLEET_DETAIL}/:group/:detail`, path)?.params;
    const detail = homeDetailOf(at ? `${at.group}.${at.detail}` : null);
    if (!detail) return [{ id: homeCrumb.id, label: homeCrumb.label, name: homeCrumb.name }];
    const detailTo: CrumbTarget = {
      route: ROUTES.DEV_TOOLS_ADK_FLEET_DETAIL,
      query: { app: '', tab: '', view: homeDetailView(detail) },
    };
    const crumbs: Crumb[] = [homeCrumb, { id: 'detail', label: detail.title, name: detail.title, to: detailTo }];
    const narrowing = homeDetailNarrowing(detail, params);
    if (narrowing) {
      crumbs.push({ id: 'subview', label: narrowing, name: accNarrowedCrumbName(detail.title, narrowing) });
    }
    return appendSubviews(crumbs, subview, subviewParents, detailTo);
  }

  // Agent-level views (`/agents/<agent>/...`): second-level navigation (`Home / <agent>`). A drill-down inside one of the agent's
  // pages names that page before its item (`Home / <agent> / Evaluations / checkout_faq`): the page crumb opens the list
  // the item came from, the agent crumb the agent's Overview.
  if (app && levelFor({ path: fullPath, search, mode }) === 'agent') {
    const label = agentLabel?.trim() || app;
    const page = subview ? agentPageOf(path) : null;
    if (page && subview !== page.label && subview !== label) {
      const pageTo: CrumbTarget = { route: page.route, query: { app, tab: '' } };
      const overviewTo: CrumbTarget = { route: ROUTES.DEV_TOOLS_ADK_AGENT_OVERVIEW, query: { app, tab: '' } };
      return appendSubviews(
        [
          homeCrumb,
          { id: 'agent', label, name: label, to: overviewTo },
          { id: 'page', label: page.label, name: page.label, to: pageTo },
        ],
        subview,
        subviewParents,
        pageTo,
      );
    }
    const parentRoute = isAgentOverviewPath(path) ? homeRoute : path;
    const agentTo: CrumbTarget = { route: parentRoute, query: { app, tab: '' } };
    return appendSubviews(
      [homeCrumb, { id: 'agent', label, name: label, to: agentTo }],
      subview,
      subviewParents,
      agentTo,
    );
  }

  // Top-level unscoped second-level pages (`Home / <Page>`).
  if (fleetGroup) {
    const groupTo: CrumbTarget = { route: ROUTES.DEV_TOOLS_ADK_HOME, query: { app: '', tab: '' } };
    return appendSubviews(
      [homeCrumb, { id: 'page', label: fleetGroup.fleet, name: fleetGroup.fleet, to: groupTo }],
      subview,
      subviewParents,
      groupTo,
    );
  }

  const entryLabel = entryExtensionLabel(path, extensionLabel);
  if (entryLabel) {
    const entryTo: CrumbTarget = { route: path, query: { app: '', tab: '' } };
    return appendSubviews(
      [homeCrumb, { id: 'page', label: entryLabel, name: entryLabel, to: entryTo }],
      subview,
      subviewParents,
      entryTo,
    );
  }

  const viewEditMatch = matchPath(ROUTES.DEV_TOOLS_ADK_VIEW_EDIT, path);
  if (viewEditMatch?.params.id) {
    const view = getViewById(decodeSegment(viewEditMatch.params.id));
    const label = view?.name ?? ACC_VIEW_ACTION_EDIT;
    const viewTo: CrumbTarget = { route: path, query: { app: '', tab: '' } };
    return appendSubviews([homeCrumb, { id: 'page', label, name: label, to: viewTo }], subview, subviewParents, viewTo);
  }

  // `Home / Extensions / <extension>`: Extensions opens the drawer, the way back to where the page was opened from.
  const detailsLabel = extensionDetailsLabel(path, extensionLabel);
  if (detailsLabel) {
    const listTo: CrumbTarget = { route: ROUTES.DEV_TOOLS_ADK_EXTENSIONS, query: { app: '', tab: '' } };
    const pageTo: CrumbTarget = { route: path, query: { app: '', tab: '' } };
    return appendSubviews(
      [
        homeCrumb,
        { id: 'page', label: ACC_NAV_EXTENSIONS_FOOT, name: ACC_NAV_EXTENSIONS_FOOT, to: listTo },
        { id: 'subpage', label: detailsLabel, name: detailsLabel, to: pageTo },
      ],
      subview,
      subviewParents,
      pageTo,
    );
  }

  const section = topSectionForPath(path, mode);
  if (!section || section.id === 'home' || section.id === 'fleet') {
    return appendSubviews([homeCrumb], subview, subviewParents, homeTo);
  }

  const narrowingKeys = PAGE_NARROWING[section.route] ?? [];
  const narrowing = narrowingOf(narrowingKeys, params);
  const pageTo: CrumbTarget = narrowing
    ? withoutNarrowing(section.route, params, narrowingKeys)
    : { route: section.route, query: { app: '', tab: '' } };
  const crumbs: Crumb[] = [homeCrumb, { id: 'page', label: section.label, name: section.label, to: pageTo }];
  if (narrowing) crumbs.push({ id: 'subview', label: narrowing, name: accNarrowedCrumbName(section.label, narrowing) });
  return appendSubviews(crumbs, subview, subviewParents, pageTo);
}

/**
 * The name of the page a history entry was opened from, for Back's tooltip ("Back to Evaluations", "Back to Home").
 */
export function cameFromName({
  mode = 'builder',
  from,
}: {
  mode?: 'builder' | 'manager';
  from: { path: string; search: string; subview?: string | null; agentLabel?: string | null };
  path: string;
}): string | null {
  if (under(from.path, ROUTES.DEV_TOOLS_ADK_WELCOME)) return null;
  if (from.subview) return from.subview;
  if (isHome({ mode, path: from.path, search: from.search })) return ACC_CRUMB_HOME;
  const fromApp = agentOfPath(from.path);
  const fromPath = stripAgent(from.path);
  if (fromApp && levelFor({ path: from.path, search: from.search, mode }) === 'agent') {
    if (isAgentOverviewPath(fromPath)) return from.agentLabel?.trim() || fromApp;
    const section = topSectionForPath(fromPath, 'builder') ?? topSectionForPath(fromPath, mode);
    if (section && section.id !== 'home' && section.id !== 'fleet') return section.label;
    return from.agentLabel?.trim() || fromApp;
  }
  const trail = breadcrumbTrail({
    mode,
    path: from.path,
    search: from.search,
    subview: from.subview,
    agentLabel: from.agentLabel,
  });
  const last = trail[trail.length - 1];
  return last ? last.name : null;
}
