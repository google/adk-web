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

// The ADK dev UI's pages (docs/oct20/redesign.md decision 1). Two levels: the top
// level's Home, and the agent level's lifecycle pages, which all read
// the agent in the path. `ia/accNavModel.ts` places them in the nav.
import { ROUTES, stripAgent } from '../../routes.ts';
import type { AgentRow } from '../../hub/index.ts';
import { ADK_TRACES_GLYPH } from '../core/glyphs.ts';
import { resolveAgentTabState } from '../extensions/agentTabRules.ts';
import type { ExtensionSpec } from '../extensions/spec.ts';
import { ADK_INSPECTOR_MODULE, ADK_INSPECTOR_ROUTE } from './inspectorModule.ts';
import {
  ACC_OVERVIEW_NAV,
  ADK_GROUP_BUILD,
  ADK_GROUP_EVALUATE,
  ADK_GROUP_OPERATE,
  ADK_GROUP_SHIP,
  ADK_NAV_HOME,
  ADK_RAIL_DESC_HOME,
  ADK_NAV_DATASETS,
  ADK_NAV_DEPLOYMENTS,
  ADK_NAV_EVAL_RUNS,
  ADK_NAV_MONITORING,
  ADK_NAV_PLAYGROUND,
  ADK_NAV_TRACES,
  ADK_RAIL_DESC_DATASETS,
  ADK_RAIL_DESC_DEPLOYMENTS,
  ADK_RAIL_DESC_EVAL_RUNS,
  ADK_RAIL_DESC_MONITORING,
  ADK_RAIL_DESC_OVERVIEW,
  ADK_RAIL_DESC_PLAYGROUND,
  ADK_RAIL_DESC_TRACES,
  adkRailPlaygroundLink,
} from '../../copy.ts';
import { MANAGER_PAGES } from '../fleet/managerPages.ts';
import type { Module, ModuleGroup, ModuleId } from './moduleTypes.ts';
export type { Module, ModuleGroup, ModuleId } from './moduleTypes.ts';

/** The lifecycle groups, in order, with their label rows. */
export const ADK_MODULE_GROUPS: { id: ModuleGroup; label: string }[] = [
  { id: 'build', label: ADK_GROUP_BUILD },
  { id: 'evaluate', label: ADK_GROUP_EVALUATE },
  { id: 'ship', label: ADK_GROUP_SHIP },
  { id: 'operate', label: ADK_GROUP_OPERATE },
];

const ADK_TRACES_MODULE: Module = {
  id: 'traces',
  group: 'operate',
  label: ADK_NAV_TRACES,
  description: ADK_RAIL_DESC_TRACES,
  icon: ADK_TRACES_GLYPH,
  route: ROUTES.DEV_TOOLS_ADK_TRACES,
};

export const ADK_MODULES: Module[] = [
  { id: 'home', group: 'global', label: ADK_NAV_HOME, description: ADK_RAIL_DESC_HOME, icon: 'home', route: ROUTES.DEV_TOOLS_ADK_HOME },
  { id: 'overview', group: 'overview', label: ACC_OVERVIEW_NAV, description: ADK_RAIL_DESC_OVERVIEW, icon: 'dashboard', route: ROUTES.DEV_TOOLS_ADK_AGENT_OVERVIEW },
  { id: 'playground', group: 'build', label: ADK_NAV_PLAYGROUND, description: ADK_RAIL_DESC_PLAYGROUND, icon: 'forum', route: ROUTES.DEV_TOOLS_ADK_PLAYGROUND },
  { id: 'eval-runs', group: 'evaluate', label: ADK_NAV_EVAL_RUNS, description: ADK_RAIL_DESC_EVAL_RUNS, icon: 'fact_check', route: ROUTES.DEV_TOOLS_ADK_EVAL_RUNS },
  { id: 'datasets', group: 'evaluate', label: ADK_NAV_DATASETS, description: ADK_RAIL_DESC_DATASETS, icon: 'dataset', route: ROUTES.DEV_TOOLS_ADK_DATASETS },
  { id: 'deployments', group: 'ship', label: ADK_NAV_DEPLOYMENTS, description: ADK_RAIL_DESC_DEPLOYMENTS, icon: 'rocket_launch', route: ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS },
  ADK_TRACES_MODULE,
  { id: 'monitoring', group: 'operate', label: ADK_NAV_MONITORING, description: ADK_RAIL_DESC_MONITORING, icon: 'monitoring', route: ROUTES.DEV_TOOLS_ADK_MONITORING },
];

/** The Manager's pages as nav modules (`manager/pages.ts`), in the Manager nav's order. */
export const ADK_MANAGER_MODULES: readonly Module[] = MANAGER_PAGES.map((p) => ({
  id: p.id,
  group: p.group === 'home' ? 'global' : p.group,
  label: p.label,
  description: p.description,
  icon: p.icon,
  route: p.route,
}));

/**
 * The module a path belongs to, under an agent or not: `/`, an agent's Overview and an unknown page are `home`.
 */
export const moduleForPath = (full: string): ModuleId | null => {
  const pathname = stripAgent(full);
  const under = (route: string) => pathname === route || pathname.startsWith(`${route}/`);
  if (under(ROUTES.DEV_TOOLS_ADK_EXTENSIONS)) return 'settings';
  if (under(ROUTES.DEV_TOOLS_ADK_ENTRY)) return 'extension-entry';
  // Which tab's nav entry is current is the nav model's call: it knows the entries' routes and aliases.
  if (under(ROUTES.DEV_TOOLS_ADK_EXT)) return 'extension-tab';
  if (under(ROUTES.DEV_TOOLS_ADK_TRACES)) return 'traces';
  if (under(ADK_INSPECTOR_ROUTE)) return 'inspector';
  return ADK_MODULES.find((m) => m.route && under(m.route))?.id ?? 'home';
};

export const module = (id: ModuleId): Module =>
  id === 'inspector' ? ADK_INSPECTOR_MODULE : ADK_MODULES.find((m) => m.id === id)!;

/** The modules as the nav draws them. */
export const ADK_NAV_MODULES: Module[] = ADK_MODULES;

/**
 * Per-agent native modules:
 * - Global entries (`home`) remain intact.
 * - `overview` and `traces` are native for every agent.
 * - `eval-runs` shows for ADK agents and for any non-ADK agent with eval data (ADK eval sets or Harbor bundles).
 * - ADK-only tabs (`playground`, `datasets`, `deployments`, `sessions`, `logs`, `monitoring`) show only when the
 *   agent uses the native ADK driver, unless the serving extension replaces `playground` under its own title: with a
 *   manifest tab (demo store), or with a route 13 page or action (`playgroundLink`), which the row opens in a new
 *   browser tab.
 */
export function agentModulesFor(opts: {
  app?: string;
  hubRows?: readonly AgentRow[];
  hasEvalData?: boolean;
  specs?: readonly ExtensionSpec[];
  playgroundLink?: { title: string; pending?: boolean } | null;
}): Module[] {
  const state = resolveAgentTabState({
    app: opts.app ?? '',
    hubRows: opts.hubRows,
    hasEvalData: opts.hasEvalData,
    specs: opts.specs,
  });
  const base = ADK_NAV_MODULES;
  const allowed = new Set<string>(state.allowedNativeTabs);
  const out: Module[] = [];
  for (const mod of base) {
    if (mod.group === 'global') {
      out.push(mod);
      continue;
    }
    if (mod.id === 'playground' && state.playgroundReplacementSpec) {
      out.push({
        ...mod,
        label: state.playgroundReplacementSpec.title,
        description: state.playgroundReplacementSpec.description,
        icon: state.playgroundReplacementSpec.icon,
        route: state.playgroundReplacementSpec.route,
        ...(state.playgroundReplacementSpec.link ? { externalLink: true } : {}),
      });
      continue;
    }
    if (mod.id === 'playground' && opts.playgroundLink?.pending) {
      // Its place, off, while its link loads: the rows below stay where they are when it arrives.
      out.push({ ...mod, route: undefined, pending: true });
      continue;
    }
    if (mod.id === 'playground' && opts.playgroundLink) {
      const { title } = opts.playgroundLink;
      // The row keeps its route, so it draws enabled; `useAccNav` opens the Playground instead of routing.
      out.push({ ...mod, label: title, description: adkRailPlaygroundLink(title), opensOutside: true, externalLink: true });
      continue;
    }
    if (allowed.has(mod.id)) {
      out.push(mod);
    }
  }
  return out;
}
