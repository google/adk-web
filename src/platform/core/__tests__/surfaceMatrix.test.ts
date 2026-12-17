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

// The surface matrix: a characterization test of what every core surface shows for each sample agent
// today (archetype-modules plan, Phase 0.3). It's the safety net for moving archetype code into
// modules: a pure move leaves every expected file unchanged; a behavior change updates the file in
// the same change and says why. Update with `npx vitest run <this file> -u` (the flag last: `-u` takes an
// optional value) and read the diff of `surfaceMatrix/<agent>.json`.
//
// Each section reads the same pure model or resolver the surface reads, with the prototype options
// at their demo defaults. The Playground panel is rendered, since its rows are decided in the view.
// `graph` is the sample graph the Playground falls back to offline; null where the graph only comes
// from adk web.
//
// Phase 3 & Phase 6b: every surface routes through `ARCHETYPES` (from `factsFor`) and the extension
// store (`extensions/` — installed means active, from the install records). `deploy.override` is the
// `commands.override.deploy` agents-cli runs for the agent (`deployOverrides.ts`).
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { ROUTES } from '../../../routes.ts';
import { createFixtureHubClient } from '../../../hub/index.ts';
import { HAS_OPTIONAL_MODULES } from '../../../hub/testing/index.ts';
import { buildGraph } from '../runtimeScope.ts';
import { factsFor } from '../agentFacts.ts';
import { deployInputFields, deployOverrideFor } from '../../extensions/deployOverrides.ts';
import { extensionsFor, installFor } from '../../extensions/spec.ts';
import { defaultExtensionSpecs } from '../../extensions/index.ts';
import { modulePagesFor, navModelFor } from '../../../features/navigation/navModel.ts';
import { PlaygroundPanel, ADK_PANEL_ID } from '../../../features/playground/PlaygroundPanel.tsx';
import { archetypeById, archetypesFor, sampleSessions } from '../../../archetypes/registry.ts';
import { isToolNode, layoutGraph } from '../../../features/inspector/graph/graphModel.ts';
import { resolveTraceContributions, type ResolvedTraceLens, type ResolvedTracePlatform } from '../../../features/traces/registry.ts';

const SAMPLE_AGENTS = [
  'llm_assistant',
  'order_workflow',
  'pr_reviewer',
  'incident_responder',
  'gear_advisor',
  'billing_assistant',
  'support_agent',
] as const;

const ids = (items: readonly { id: string }[] | undefined) => items?.map((i) => i.id);

function playgroundPanel(app: string) {
  const noop = vi.fn();
  render(
    React.createElement(PlaygroundPanel, {
      app,
      onClose: noop,
      onOpenTab: noop,
      userId: 'user',
      onUserChange: noop,
      streaming: false,
      onStreamingChange: noop,
      artifacts: [],
      onOpenArtifact: noop,
      entries: {},
      session: null,
      state: {},
    }),
  );
  const prefix = `${ADK_PANEL_ID}-`;
  const found = [...document.querySelectorAll(`[id^="${prefix}"]`)].map((el) => el.id.slice(prefix.length));
  const panelIds = [...new Set(found)];
  cleanup();
  // A section draws `<id>-title`; rows are the remaining ids outside any section (entry rows, then settings fields).
  const sections = panelIds.filter((id) => id.endsWith('-title')).map((id) => id.slice(0, -'-title'.length));
  const inSection = (id: string) => sections.some((s) => id === s || id.startsWith(`${s}-`));
  const rows = panelIds.filter((id) => id !== 'title' && id !== 'close' && !inSection(id));
  return { rows, sections };
}

/** The sample workflow graph from OfflineHubClient (`buildGraph`); null for plain LLM agents without a workflow DAG. */
async function sampleGraph(app: string) {
  try {
    const graph = await buildGraph(createFixtureHubClient(), app);
    if (graph.source === 'app-info') return null;
    return layoutGraph(graph.root_agent, archetypesFor(app, graph)).nodes.map((n) =>
      isToolNode(n)
        ? { name: n.name, kind: n.kind }
        : { name: n.name, kind: n.kind, module: n.module.id, shape: n.view.shape, ...(n.archetypeBadge ? { badge: n.archetypeBadge } : {}) },
    );
  } catch {
    return null;
  }
}

const lensSlots = (lens: ResolvedTraceLens) => ({
  moduleId: lens.moduleId,
  id: lens.id,
  segments: Boolean(lens.segments),
  palette: Object.keys(lens.palette),
  runLabel: Boolean(lens.runLabel),
  railSections: ids(lens.railSections),
  kpis: ids(lens.kpis),
  stepRenderers: ids(lens.stepRenderers),
  overlays: ids(lens.overlays),
  listColumns: ids(lens.listColumns),
  listFilters: ids(lens.listFilters),
  ingest: lens.ingest ? Object.keys(lens.ingest) : undefined,
});

const platformSlots = (p: ResolvedTracePlatform) => ({
  extensionId: p.extensionId,
  slots: (['traceSource', 'timelineMarks', 'runFacts', 'patternProvider', 'stepBadges'] as const).filter((s) => p[s]),
  traceSource: p.traceSource?.id,
  listColumns: ids(p.listColumns),
  listFilters: ids(p.listFilters),
  actions: ids(p.actions),
});

function navFor(app: string) {
  const nav = navModelFor({
    path: ROUTES.DEV_TOOLS_ADK_PLAYGROUND,
    app,
    localApps: [...SAMPLE_AGENTS],
    modulePages: modulePagesFor(app),
  });
  return nav.blocks.flatMap((b) =>
    b.kind === 'group' ? [{ group: b.id, items: b.items.map((i) => (i.route ? i.id : `${i.id} (off)`)) }] : [],
  );
}

function deployOverride(app: string) {
  const { winner, shadowed } = deployOverrideFor(defaultExtensionSpecs(), app);
  return {
    provider: winner?.extension.id ?? null,
    inputs: deployInputFields(winner?.entry).map((f) => f.flag),
    ignored: shadowed.map((s) => `${s.extension.id} (${s.why})`),
  };
}

async function surfaceMatrix(app: string) {
  const extensions = defaultExtensionSpecs();
  const facts = factsFor(app);
  const traces = resolveTraceContributions(app);
  const archetypes = archetypesFor(app);
  const slot = <T extends { id: string; matches?: (app: string) => boolean }>(
    pick: (m: (typeof archetypes.modules)[number]) => readonly T[] | undefined,
  ) =>
    archetypes.modules
      .flatMap((m) => pick(m) ?? [])
      .filter((x) => !x.matches || x.matches(app))
      .map((x) => x.id);
  const addedTabs = modulePagesFor(app).map((m) => `${m.group}/${m.id}`);
  return {
    agent: app,
    archetypes: { root: archetypes.root.id, modules: archetypes.modules.map((m) => m.id) },
    facts: {
      archetypes: [...new Set((facts?.nodes ?? []).map((n) => n.kind))],
      harness: facts?.blocks.harness ?? null,
    },
    installedExtensions: extensionsFor(extensions, app).map((ext) => {
      const inst = installFor(ext, app);
      return `${ext.id} (${inst?.scope ?? ''})`;
    }),
    playground: {
      canvasTabs: ['graph', 'trace', 'events', ...slot((m) => m.build?.canvasTabs)],
      panelSections: slot((m) => m.build?.panelSections),
      samples: sampleSessions()
        .filter((s) => s.listedFor(app))
        .map((s) => `${s.id}${s.opensFor?.(app) ? ' (opens)' : ''}`),
      panel: playgroundPanel(app),
    },
    graph: await sampleGraph(app),
    traces: {
      lenses: traces.lenses.map(lensSlots),
      platform: traces.platform.map(platformSlots),
    },
    monitoring: { kpis: slot((m) => m.operate?.kpis) },
    logs: { filters: slot((m) => m.operate?.logFilters) },
    deploy: {
      moduleFields: slot((m) => m.ship?.deployFields),
      override: deployOverride(app),
    },
    addedTabs,
    nav: navFor(app),
  };
}

beforeEach(() => {
});

afterEach(() => {
  cleanup();
});

const HARNESS_SAMPLE_AGENTS = new Set(['pr_reviewer', 'incident_responder']);
const ACTIVE_SAMPLE_AGENTS = archetypeById('harness')
  ? SAMPLE_AGENTS
  : SAMPLE_AGENTS.filter((app) => !HARNESS_SAMPLE_AGENTS.has(app));

describe.skipIf(!HAS_OPTIONAL_MODULES)('surface matrix: what each surface shows per sample agent (characterization)', () => {
  it.each(ACTIVE_SAMPLE_AGENTS)('%s', async (app) => {
    const matrix = await surfaceMatrix(app);
    await expect(`${JSON.stringify(matrix, null, 2)}\n`).toMatchFileSnapshot(`./surfaceMatrix/${app}.json`);
  });
});
