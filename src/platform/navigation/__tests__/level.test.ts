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
import { ROUTES } from '../../../routes.ts';
import { modulePages } from '../../../archetypes/registry.ts';
import { isHome, levelFor } from '../../../features/navigation/level.ts';

/** A page of the agent `gear_advisor`: `/agents/gear_advisor<path>` (its Overview for Home). */
const forAgent = (path: string) => (path === ROUTES.DEV_TOOLS_ADK_HOME || path === ROUTES.DEV_TOOLS_ADK_AGENT_OVERVIEW ? '/agents/gear_advisor' : `/agents/gear_advisor${path}`);

describe('accLevelFor', () => {
  it('places Homes on top level and keeps an agent Overview at agent level', () => {
    expect(levelFor({ path: ROUTES.DEV_TOOLS_ADK_HOME, search: '', mode: 'builder' })).toBe('top');
    expect(levelFor({ path: ROUTES.DEV_TOOLS_ADK_FLEET, search: '', mode: 'manager' })).toBe('top');

    expect(levelFor({ path: forAgent(ROUTES.DEV_TOOLS_ADK_HOME), search: '', mode: 'builder' })).toBe('agent');
    expect(levelFor({ path: forAgent(ROUTES.DEV_TOOLS_ADK_AGENT_OVERVIEW), search: '', mode: 'manager' })).toBe('agent');
  });

  it('puts a fleet group page at top level', () => {
    expect(levelFor({ path: '/groups/sample_ext/default', search: '', mode: 'builder' })).toBe('top');
  });

  it('keeps top-only routes at top level even under an agent path', () => {
    const topOnly = [
      ROUTES.DEV_TOOLS_ADK_FLEET,
      ROUTES.DEV_TOOLS_ADK_EXTENSIONS,
      `${ROUTES.DEV_TOOLS_ADK_ENTRY}/sample_ext/builder`,
      ROUTES.DEV_TOOLS_ADK_WELCOME,
      `${ROUTES.DEV_TOOLS_ADK}/fleet-define`,
      `${ROUTES.DEV_TOOLS_ADK}/fleet-operate`,
      `${ROUTES.DEV_TOOLS_ADK}/fleet-spend`,
      `${ROUTES.DEV_TOOLS_ADK}/fleet-evaluate`,
    ];
    for (const path of topOnly) {
      expect(levelFor({ path: forAgent(path), search: '', mode: 'builder' })).toBe('top');
    }
  });

  it('treats agent pick views (Inspect, Playground, Eval runs, Panels) as top when empty and agent when scoped', () => {
    const pickRoutes = [
      ROUTES.DEV_TOOLS_ADK_INSPECTOR,
      ROUTES.DEV_TOOLS_ADK_PLAYGROUND,
      ROUTES.DEV_TOOLS_ADK_EVAL_RUNS,
      ROUTES.DEV_TOOLS_ADK_DATASETS,
      ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS,
      ROUTES.DEV_TOOLS_ADK_TRACES,
      ROUTES.DEV_TOOLS_ADK_MONITORING,
      `${ROUTES.DEV_TOOLS_ADK_EXT}/sample_ext/status`,
    ];
    for (const path of pickRoutes) {
      expect(levelFor({ path, search: '', mode: 'builder' })).toBe('top');
      expect(levelFor({ path: forAgent(path), search: '', mode: 'builder' })).toBe('agent');
    }
  });

  it('resolves archetype module pages and registered archetypes at agent level only under an agent', () => {
    const pages = modulePages();
    const archetypePath = `${ROUTES.DEV_TOOLS_ADK}/${pages[0]?.path ?? 'workflow'}`;
    expect(levelFor({ path: archetypePath, search: '', mode: 'builder' })).toBe('top');
    expect(levelFor({ path: forAgent(archetypePath), search: '', mode: 'builder' })).toBe('agent');
    expect(levelFor({ path: forAgent(`${ROUTES.DEV_TOOLS_ADK}/workflow`), search: '', mode: 'builder' })).toBe('agent');
    expect(levelFor({ path: forAgent(`${ROUTES.DEV_TOOLS_ADK}/nonexistent-route`), search: '', mode: 'builder' })).toBe('top');
  });
});

describe('accIsHome', () => {
  it('returns true on Home with any view tab (bare / or ?view=<id>), outside an agent and a fleet group', () => {
    expect(isHome({ path: ROUTES.DEV_TOOLS_ADK_HOME, search: '', mode: 'builder' })).toBe(true);
    expect(isHome({ path: ROUTES.DEV_TOOLS_ADK_HOME, search: '', mode: 'manager' })).toBe(true);
    // Every Home tab is Home: Builder, Manager, a custom view, a pinned extension.
    for (const view of ['builder', 'manager', 'latency-watch', 'ext-agent-channels']) {
      expect(isHome({ path: ROUTES.DEV_TOOLS_ADK_HOME, search: `?view=${view}`, mode: 'builder' }), view).toBe(true);
      expect(isHome({ path: ROUTES.DEV_TOOLS_ADK_HOME, search: new URLSearchParams({ view }), mode: 'manager' }), view).toBe(true);
    }
    expect(isHome({ path: ROUTES.DEV_TOOLS_ADK_FLEET, search: '', mode: 'manager' })).toBe(false);

    expect(isHome({ path: forAgent(ROUTES.DEV_TOOLS_ADK_HOME), search: '', mode: 'builder' })).toBe(false);
    expect(isHome({ path: '/groups/demo/prod', search: '', mode: 'builder' })).toBe(false);
    expect(isHome({ path: ROUTES.DEV_TOOLS_ADK_EXTENSIONS, search: '', mode: 'builder' })).toBe(false);
    expect(isHome({ path: ROUTES.DEV_TOOLS_ADK_INSPECTOR, search: '', mode: 'builder' })).toBe(false);
    expect(isHome({ path: '/fleet-detail/inventory/evals', search: '', mode: 'manager' })).toBe(false);
    expect(levelFor({ path: '/fleet-detail/inventory/evals', search: '', mode: 'manager' })).toBe('top');
  });
});
