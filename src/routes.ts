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
 * Route configuration for hash-based routing
 */
export const ROUTES = {
  /**
   * The ADK dev UI in the UI kit (views/command-center/adk): the Playground plus
   * the cloud command center (Deployments, Sessions, Logs, Monitoring), talking
   * to the `agents-cli` hub at `/api/v1` via `HubClient` (or offline fixtures
   * when no hub is present). Its own rail (`AccModeNav`).
   * Empty: its pages sit at the root, so `${ROUTES.DEV_TOOLS_ADK}/page` is the page's route.
   */
  DEV_TOOLS_ADK: '',
  DEV_TOOLS_ADK_INSPECTOR: '/inspector',
  DEV_TOOLS_ADK_PLAYGROUND: '/playground',
  DEV_TOOLS_ADK_EVAL_RUNS: '/eval-runs',
  DEV_TOOLS_ADK_DATASETS: '/datasets',
  DEV_TOOLS_ADK_DEPLOYMENTS: '/deployments',
  /** Operate → Traces: deployed traffic per environment, read from telemetry (Cloud Trace, then BigQuery). */
  DEV_TOOLS_ADK_TRACES: '/traces',
  DEV_TOOLS_ADK_MONITORING: '/monitoring',
  /** Home: every agent at a glance, the top level of the nav (docs/oct20/redesign.md decision 1). */
  DEV_TOOLS_ADK_HOME: '/',
  /** Extensions catalog (top level, opened from the Builder panel footer). */
  DEV_TOOLS_ADK_EXTENSIONS: '/extensions',
  /** Data sources (top level, `source-status/v1`): opened from a Key metrics section's sources action. */
  DEV_TOOLS_ADK_SOURCES: '/sources',
  /** An extension's Builder or Manager entry (top level): `/entry/<extension>/<mode>`, its pages as sub-tabs. */
  DEV_TOOLS_ADK_ENTRY: '/entry',
  /** Dedicated New agent page under a fleet, replacing the New agent dialog. */
  DEV_TOOLS_ADK_NEW_AGENT: '/new-agent',
  /** Dedicated full-page custom view builder and YAML importer. */
  DEV_TOOLS_ADK_NEW_VIEW: '/views/new',
  /** Dedicated hybrid builder for editing an existing custom view's scope, YAML, and sections. */
  DEV_TOOLS_ADK_VIEW_EDIT: '/views/:id/edit',
  /** An extension's page: `/ext/<extension>/<page>`, a manifest tab (`adk/extensions/routes.ts`); on an agent (`/agents/<app>/ext/...`) a hook panel first. */
  DEV_TOOLS_ADK_EXT: '/ext',
  /** The tab an extension action with a one-time link opens: it runs the action, then goes on to the link (`adk/actionTab/`). */
  DEV_TOOLS_ADK_OPEN: '/open',
  /** An agent's Overview, at `/agents/<app>` (`adkTargetOf` builds the path from the agent). */
  DEV_TOOLS_ADK_AGENT_OVERVIEW: '/overview',
  /** The mode onboarding (M5): pick Builder or Manager. The top bar shows it on a first visit; the gear reopens it. */
  DEV_TOOLS_ADK_WELCOME: '/welcome',
  // Manager pages: Manager's Home is Fleet health. `CC/adk/manager/pages.ts` lists them.
  /** The Fleet map and All agents table, Manager only. */
  DEV_TOOLS_ADK_FLEET: '/fleet',
  /** A Manager Home detail list one level down (`fleet-detail/<group>/<detail>`). */
  DEV_TOOLS_ADK_FLEET_DETAIL: '/fleet-detail',
  /** One fleet group's page: `/groups/<target>/<fleet>[/<page>]` (`fleetGroupPath`). */
  DEV_TOOLS_ADK_GROUPS: '/groups',
} as const;

/** A Manager Home detail's route: its `view` (`<group>.<detail>`) as two segments. */
export const fleetDetailPath = (view: string): string => {
  const [group, ...detail] = view.split('.');
  return `${ROUTES.DEV_TOOLS_ADK_FLEET_DETAIL}/${encodeURIComponent(group)}/${encodeURIComponent(detail.join('.'))}`;
};

/** Route for the dedicated hybrid custom view builder (`/views/<id>/edit`). */
export const viewEditPath = (id: string): string => `/views/${encodeURIComponent(id)}/edit`;

/** A path segment, decoded; as written when it isn't valid encoding. */
export const decodeSegment = (raw: string): string => {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
};

/** The agent a route path names (`/agents/<app>[/...]`, decoded), or ''. Every page of an agent lives under it. */
export const agentOfPath = (pathname: string): string => decodeSegment(/^\/agents\/([^/]+)/.exec(pathname)?.[1] ?? '');

/** The path without its `/agents/<app>` prefix: the stage or page the agent's route shows (`/agents/x` is Home's `/`). */
export const stripAgent = (pathname: string): string => (agentOfPath(pathname) ? pathname.replace(/^\/agents\/[^/]+/, '') || '/' : pathname);

/** The agent in the page's hash, for code outside React. */
export const appOfHash = (): string => agentOfPath(window.location.hash.replace(/^#/, '').split('?')[0]);
