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

// Pure rules of ACC following the local repo.
import { ROUTES, stripAgent } from '../../routes.ts';
import { levelFor, hasArchetypePage } from '../navigation/level.ts';

/** How long after the last pointer or key use a visible tab counts as in use, ms. */
export const IN_USE_MS = 30_000;

const COMMAND_LANDING_RULES: readonly (readonly [string, string])[] = [
  ['eval.dataset', ROUTES.DEV_TOOLS_ADK_DATASETS],
  ['eval', ROUTES.DEV_TOOLS_ADK_EVAL_RUNS],
  ['deployments.traces', ROUTES.DEV_TOOLS_ADK_TRACES],
  ['deploy', ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS],
  ['deployments', ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS],
  ['observability', ROUTES.DEV_TOOLS_ADK_TRACES],
  ['telemetry.setup', ROUTES.DEV_TOOLS_ADK_TRACES],
];

/** The page a browser the hook opened lands on: the CLI's `command_path` (`~ext` segments stripped) maps to a page. */
export function landingRoute(cmd: string): string {
  const normalized = cmd
    .split('.')
    .map((seg) => seg.replace(/~.*/, ''))
    .filter(Boolean)
    .join('.');
  for (const [prefix, route] of COMMAND_LANDING_RULES) {
    if (normalized === prefix || normalized.startsWith(`${prefix}.`)) return route;
  }
  return ROUTES.DEV_TOOLS_ADK_PLAYGROUND;
}

const under = (path: string, route: string) => path === route || path.startsWith(`${route}/`);

/**
 * The page a switch lands on: the page on screen, which shows the new agent's own data (an object page drops its
 * parameters and so shows its list: a run or eval detail, a trace, a session). Overview when the page has no
 * counterpart for the new agent: a `?node=`, an extension tab, a module page.
 */
export function switchRoute(path: string, search: URLSearchParams): string {
  const overview = ROUTES.DEV_TOOLS_ADK_AGENT_OVERVIEW;
  if (levelFor({ path, search, mode: 'builder' }) !== 'agent' || search.has('node')) return overview;
  const page = stripAgent(path);
  const own = [ROUTES.DEV_TOOLS_ADK_EXT, ROUTES.DEV_TOOLS_ADK_ENTRY];
  if (own.some((r) => under(page, r)) || hasArchetypePage(page)) return overview;
  return page;
}

/** The folder a repo path ends in: how two repos of one agent name read apart. */
const repoFolder = (repo: string | null): string => repo?.split(/[\\/]/).filter(Boolean).pop() ?? '';

/** An agent's name, with its repo folder when `other` carries the same name. */
export const agentLabel = (agent: string, repo: string | null, other: string): string =>
  agent === other && repo ? `${agent} (${repoFolder(repo)})` : agent;
