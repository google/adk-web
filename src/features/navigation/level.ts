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
 * The level a page sits on (Home has no left-side panel; the agent view shows it). One pure answer for the shell (the left panel
 * renders at the agent level only), the top bar (mark lockup alone on Home, Back + breadcrumb elsewhere) and the routes
 * (a level switch fades cleanly across pages).
 */
import { ROUTES, agentOfPath, stripAgent } from '../../routes.ts';
import { archetypeById, modulePages } from '../../archetypes/registry.ts';

export type Level = 'top' | 'agent';

export interface PageAddress {
  /** The product-mode-stripped pathname. */
  path: string;
  /** The page's query, as the URL holds it. */
  search: string | URLSearchParams;
  mode?: 'builder' | 'manager';
}

/** Routes that always sit at `top` level even under an agent's path. */
const TOP_ONLY_ROUTES: readonly string[] = [
  ROUTES.DEV_TOOLS_ADK_FLEET,
  ROUTES.DEV_TOOLS_ADK_FLEET_DETAIL,
  ROUTES.DEV_TOOLS_ADK_EXTENSIONS,
  ROUTES.DEV_TOOLS_ADK_ENTRY,
  ROUTES.DEV_TOOLS_ADK_NEW_AGENT,
  ROUTES.DEV_TOOLS_ADK_NEW_VIEW,
  '/views',
  ROUTES.DEV_TOOLS_ADK_WELCOME,
];

/** Routes that belong to one agent under `/agents/<app>` (and are `top` Pick/All views without one). */
const AGENT_ROUTES: readonly string[] = [
  ROUTES.DEV_TOOLS_ADK_HOME,
  ROUTES.DEV_TOOLS_ADK_AGENT_OVERVIEW,
  ROUTES.DEV_TOOLS_ADK_INSPECTOR,
  ROUTES.DEV_TOOLS_ADK_PLAYGROUND,
  ROUTES.DEV_TOOLS_ADK_EVAL_RUNS,
  ROUTES.DEV_TOOLS_ADK_DATASETS,
  ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS,
  ROUTES.DEV_TOOLS_ADK_TRACES,
  ROUTES.DEV_TOOLS_ADK_MONITORING,
  ROUTES.DEV_TOOLS_ADK_EXT,
];

const under = (pathname: string, route: string): boolean => pathname === route || pathname.startsWith(`${route}/`);

export function hasArchetypePage(pathname: string): boolean {
  if (!pathname.startsWith(`${ROUTES.DEV_TOOLS_ADK}/`)) return false;
  const seg = pathname.slice(ROUTES.DEV_TOOLS_ADK.length + 1).split('/')[0];
  return modulePages().some((p) => p.path === seg) || Boolean(archetypeById(seg));
}

/**
 * The level of a page address: `'agent'` only under `/agents/<app>` and the route shows a single agent
 * (Overview, Inspect/Capabilities, Playground, Evaluations, Datasets, Deployments, Traces, Monitoring,
 * extension pages `/ext/:ext/:page`, and archetype module pages). Pick views
 * (including `InspectorPick` on `/inspector` with no agent), Homes, Extensions, Fleet entries, and Manager
 * section redirects are `'top'`.
 */
export function levelFor({ path: full }: PageAddress): Level {
  if (!agentOfPath(full)) return 'top';
  const path = stripAgent(full);
  if (TOP_ONLY_ROUTES.some((route) => under(path, route))) return 'top';
  if (AGENT_ROUTES.some((route) => under(path, route)) || hasArchetypePage(path)) return 'agent';
  return 'top';
}

/**
 * Whether the address is Home (`/`, with no agent), on any of its view tabs (`?view=<id>`: Builder, Manager, a custom
 * view, a pinned extension). On Home the top bar renders only the lockup at the start and the
 * end cluster at the right, and the page holds the inline agent search.
 */
export function isHome({ path }: PageAddress): boolean {
  return !agentOfPath(path) && path === ROUTES.DEV_TOOLS_ADK_HOME;
}
