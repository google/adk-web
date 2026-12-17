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
 * The one list of archetype modules, and their resolution per agent. Core asks this
 * file which modules an agent's nodes and spans belong to; it never names a module itself.
 *
 * Resolution is per node, so hybrids work: each facts node goes to the module with the most
 * specific claim (`ArchetypeModule.claims`), registry order breaks ties, and a node no module
 * claims goes to `generic`. The result names no archetype: it lists modules.
 *
 * It is the composition root: the only file that imports the modules. Nothing a module imports (the
 * module kit) may import it back, or loading would cycle (README.md, "Boundaries").
 */
import { useEffect, useSyncExternalStore, type ComponentType } from 'react';
import { useHubClient, type HubClient } from '../platform/query/index.ts';
import type { AdkAppGraph, AdkEvent, AdkGraphAgent } from '../platform/core/adkTypes.ts';
import type { AtifModel } from '../platform/traces/atifModel.ts';
import type { AtifSpanMeta, RunRef } from '../platform/traces/contract.ts';
import type {
  AgentFacts,
  AgentNodeFacts,
  ArchetypeClaim,
  ArchetypeGraphNode,
  ArchetypeModule,
  ArchetypeProbe,
  CanvasTab,
  GraphViewSpec,
  InspectorNodeSection,
  InspectorView,
  OverviewSection,
  PageSpec,
  ParentSessionRef,
  PlaygroundBackend,
  PlaygroundRecordsSlot,
  PlaygroundTurnViewSpec,
  RunView,
  SampleSession,
  ThreadActions,
} from './contract.ts';
import { factsFor } from '../platform/core/agentFacts.ts';

export { factsFor };
import { genericArchetype } from './generic/index.ts';
import { llmAgentArchetype } from './llm-agent/index.ts';
import { OPTIONAL_ARCHETYPES } from '../platform/optionalModules.ts';
import { workflowArchetype } from './workflow/index.ts';

/** The built-in modules, in tie-break order; `generic` last, since it claims nothing. */
const BUILT_IN: readonly ArchetypeModule[] = [...OPTIONAL_ARCHETYPES, workflowArchetype, llmAgentArchetype, genericArchetype];

const registered: ArchetypeModule[] = [...BUILT_IN];

/* Probe subscription fan-in across all registered modules with a `probe` lifecycle. */
const probeListeners = new Set<() => void>();
const probeCleanups = new Map<ArchetypeProbe, () => void>();
let probeRegistryVersion = 0;

function notifyProbeListeners(): void {
  for (const fn of probeListeners) fn();
}

function attachProbe(probe: ArchetypeProbe | undefined): void {
  if (!probe || probeCleanups.has(probe)) return;
  probeCleanups.set(probe, probe.subscribe(notifyProbeListeners));
}

function detachProbe(probe: ArchetypeProbe | undefined): void {
  if (!probe) return;
  const unsub = probeCleanups.get(probe);
  if (unsub) {
    unsub();
    probeCleanups.delete(probe);
  }
}

for (const m of registered) attachProbe(m.probe);

function subscribeArchetypeProbes(onStoreChange: () => void): () => void {
  probeListeners.add(onStoreChange);
  return () => probeListeners.delete(onStoreChange);
}

function getArchetypeProbeRevision(): number {
  let total = probeRegistryVersion;
  for (const m of registered) {
    if (m.probe) total += m.probe.getRevision();
  }
  return total;
}

/**
 * Every registered module, in tie-break order; `generic` last, since it claims nothing. Surfaces
 * that list several modules' contributions (Traces columns, KPIs, story) list them in this order,
 * so a hybrid's columns don't move with its root. Read it when needed, never copy it at load: a
 * module registered later (`registerArchetype`) shows up everywhere.
 */
export const ARCHETYPES: readonly ArchetypeModule[] = registered;

/**
 * The composition seam: adds `module` to the registry, just before `generic` (which stays last),
 * and returns the call that removes it. Core never calls it; the built-in modules are listed
 * above. The fourth-archetype test (`__tests__/fourthArchetype.test.tsx`) registers a test-only
 * module through it, to prove a new archetype needs no core edit.
 */
export function registerArchetype(module: ArchetypeModule): () => void {
  if (registered.some((m) => m.id === module.id)) throw new Error(`Archetype module ${module.id} is already registered`);
  registered.splice(registered.indexOf(genericArchetype), 0, module);
  if (module.probe) {
    attachProbe(module.probe);
    probeRegistryVersion += 1;
    notifyProbeListeners();
  }
  return () => {
    const at = registered.indexOf(module);
    if (at >= 0) registered.splice(at, 1);
    if (module.probe) {
      detachProbe(module.probe);
      probeRegistryVersion += 1;
      notifyProbeListeners();
    }
  };
}

/** A node and the module it resolved to. */
interface ResolvedNode {
  node: AgentNodeFacts;
  module: ArchetypeModule;
}

export interface ArchetypeResolution {
  /** Each module the agent's nodes resolved to, once, the root node's first; empty without nodes. */
  modules: readonly ArchetypeModule[];
  /** The root node's module; `generic` when the agent has no nodes. */
  root: ArchetypeModule;
  /** The facts nodes (then graph nodes a module claims by their declared type), each with its module. */
  nodes: readonly ResolvedNode[];
  /** A graph node or agent by name: its own module, else the root's (a node inside the root, a tool). */
  forNode(name: string): ArchetypeModule;
  /** A trace span: the best claim on its kind (`generic` when none), else its agent's module, else the root's. */
  forSpan(span: AtifSpanMeta): ArchetypeModule;
}

const score = (claim: ArchetypeClaim): number => (claim === true ? 1 : claim === false ? 0 : Math.max(0, claim));

/** The module whose claim on `node` is most specific, first in `modules` on a tie; null when none claims it. */
export function bestClaim(
  node: AgentNodeFacts,
  modules: readonly ArchetypeModule[] = ARCHETYPES,
  env?: string,
): ArchetypeModule | null {
  let best: ArchetypeModule | null = null;
  let bestScore = 0;
  for (const module of modules) {
    const s = score(module.claims(node, env));
    if (s > bestScore) {
      best = module;
      bestScore = s;
    }
  }
  return best;
}

/** Every named node in the ADK graph, below the root: sub-agents and workflow nodes, depth first. */
function graphNodes(agent: AdkGraphAgent): { name: string; type?: string }[] {
  const children = [...(agent.graph?.nodes ?? []), ...(agent.sub_agents ?? [])];
  return children.flatMap((child) => [
    { name: child.name, type: child.type },
    ...('sub_agents' in child || 'graph' in child ? graphNodes(child as AdkGraphAgent) : []),
  ]);
}

/**
 * Which modules draw `facts`' agent, per node. `graph` (adk web's `build_graph`) adds the nodes the
 * facts don't list when a module claims their declared type; any other graph node belongs to the
 * root's module.
 */
export function resolveArchetypes(
  facts: Pick<AgentFacts, 'nodes'> | null | undefined,
  graph?: AdkAppGraph | null,
  modules: readonly ArchetypeModule[] = ARCHETYPES,
  env?: string,
): ArchetypeResolution {
  const fallback = modules.find((m) => m.id === genericArchetype.id) ?? genericArchetype;
  const claim = (node: AgentNodeFacts) => bestClaim(node, modules, env) ?? fallback;

  const nodes: ResolvedNode[] = (facts?.nodes ?? []).map((node) => ({ node, module: claim(node) }));
  const named = new Set(nodes.map((n) => n.node.name));
  for (const g of graph?.root_agent ? graphNodes(graph.root_agent) : []) {
    if (!g.type || named.has(g.name)) continue;
    const node = { name: g.name, kind: g.type };
    const module = bestClaim(node, modules, env);
    if (module) {
      nodes.push({ node, module });
      named.add(g.name);
    }
  }

  const root = nodes[0]?.module ?? fallback;
  const byName = new Map(nodes.map((n) => [n.node.name, n.module]));
  return {
    modules: [...new Set(nodes.map((n) => n.module))],
    root,
    nodes,
    forNode: (name) => byName.get(name) ?? root,
    forSpan: (span) =>
      span.archetype
        ? claim({ name: span.agent ?? '', kind: span.archetype })
        : ((span.agent && byName.get(span.agent)) || root),
  };
}

/**
 * The facts to resolve `app` by: agents-cli's when it has them, else what ADK itself reports, the root node
 * under the ADK graph's own type (`agent` when the graph has none or isn't loaded). So an `adk web` agent with no
 * facts entry resolves as ADK describes it (an `agent`, which a module claims), while a kind the facts give
 * explicitly and no module claims (`live`) still resolves to `generic`. No app and no graph: no nodes.
 */
export function factsOrReported(
  app: string | undefined,
  facts: Pick<AgentFacts, 'nodes'> | null | undefined,
  graph?: AdkAppGraph | null,
): Pick<AgentFacts, 'nodes'> {
  if (facts) return facts;
  const root = graph?.root_agent;
  const name = root?.name || app;
  return { nodes: name ? [{ name, kind: root?.type || 'agent' }] : [] };
}

/**
 * `app`'s modules from its agents-cli facts (the shared fixture, synchronously; `useAgentFacts`
 * reads the same facts from the cloud mock), else from what ADK reports (`factsOrReported`).
 */
export function archetypesFor(app: string | undefined, graph?: AdkAppGraph | null, env?: string): ArchetypeResolution {
  return resolveArchetypes(factsOrReported(app, factsFor(app), graph), graph, ARCHETYPES, env);
}

/** A registered module by id; undefined for an id no module has. */
export const archetypeById = (id: string): ArchetypeModule | undefined => ARCHETYPES.find((m) => m.id === id);

/** The module whole-graph view (`build.graphView`), first registered wins; it says itself which apps it draws. */
export const graphView = (): GraphViewSpec | undefined => ARCHETYPES.find((m) => m.build?.graphView)?.build?.graphView;

/**
 * A canvas tab any registered module contributes, by id (the canvas opens a tab by id).
 * @deprecated Use `inspectorViewsFor` / `moduleInspectorView` or `runViewsFor`; scheduled for removal.
 */
export const moduleCanvasTab = (id: string): CanvasTab | undefined =>
  ARCHETYPES.flatMap((m) => m.build?.canvasTabs ?? []).find((t) => t.id === id);

/** An `inspector.views` tab resolved for an agent, with its owning module and that module's nodes. */
export interface ResolvedInspectorView extends InspectorView {
  module: ArchetypeModule;
  nodes: readonly AgentNodeFacts[];
}

/** The `inspector.views` tabs that `app`'s resolved modules contribute, in module resolution order. */
export function inspectorViewsFor(app: string | undefined, graph?: AdkAppGraph | null, env?: string): ResolvedInspectorView[] {
  const resolution = archetypesFor(app, graph, env);
  return resolution.modules.flatMap((module) => {
    const nodes = resolution.nodes.filter((n) => n.module === module).map((n) => n.node);
    return (module.inspector?.views ?? [])
      .filter((v) => !v.matches || v.matches(app ?? ''))
      .map((v) => ({ ...v, module, nodes }));
  });
}

/** An `inspector.views` tab any registered module contributes, by id. */
export const moduleInspectorView = (id: string): InspectorView | undefined =>
  ARCHETYPES.flatMap((m) => m.inspector?.views ?? []).find((v) => v.id === id);

/** An `inspector.nodeSections` section resolved for a graph node, with its owning module and node badge. */
export interface ResolvedInspectorNodeSection extends InspectorNodeSection {
  module: ArchetypeModule;
  badge: string | null;
}

/**
 * The `inspector.nodeSections` sections for `node` on `app`'s graph: first from the primary module
 * that resolved `node`, then any matching sections from other modules active in `app`'s graph
 * (so a hybrid node, such as a Harness step inside a Workflow DAG, gets both facets).
 */
export function inspectorNodeSectionsFor(
  app: string | undefined,
  node: ArchetypeGraphNode,
  graph?: AdkAppGraph | null,
  env?: string,
): ResolvedInspectorNodeSection[] {
  const resolution = archetypesFor(app, graph, env);
  const primary = resolution.forNode(node.name);
  const candidates = [primary, ...resolution.modules.filter((m) => m !== primary)];
  return candidates.flatMap((module) => {
    const isPrimary = module === primary;
    const badge = module.build?.badge?.(node) ?? null;
    return (module.inspector?.nodeSections ?? [])
      .filter((s) => (s.matches ? s.matches(node) : isPrimary || Boolean(module.claims(node))))
      .map((s) => ({ ...s, module, badge }));
  });
}

/** An `operate.runViews` section resolved for a run, with its owning module. */
export interface ResolvedRunView extends RunView {
  module: ArchetypeModule;
}

/** The `operate.runViews` sections that `app`'s resolved modules contribute for `run` and `model`. */
export function runViewsFor(
  app: string | undefined,
  model?: AtifModel,
  run?: RunRef,
  graph?: AdkAppGraph | null,
): ResolvedRunView[] {
  const resolution = archetypesFor(app, graph);
  return resolution.modules.flatMap((module) =>
    (module.operate?.runViews ?? [])
      .filter((v) => !v.matches || v.matches(app ?? '', model, run))
      .map((v) => ({ ...v, module })),
  );
}

/** An `overview.sections` section resolved for an agent, with its owning module and that module's nodes. */
export interface ResolvedOverviewSection extends OverviewSection {
  module: ArchetypeModule;
  nodes: readonly AgentNodeFacts[];
}

/** The `overview.sections` sections that `app`'s resolved modules contribute, in module resolution order. */
export function overviewSectionsFor(app: string | undefined, graph?: AdkAppGraph | null): ResolvedOverviewSection[] {
  const resolution = archetypesFor(app, graph);
  return resolution.modules.flatMap((module) => {
    const nodes = resolution.nodes.filter((n) => n.module === module).map((n) => n.node);
    return (module.overview?.sections ?? [])
      .filter((s) => !s.matches || s.matches(app ?? ''))
      .map((s) => ({ ...s, module, nodes }));
  });
}

/** Every registered module's thread actions, in registry order: the first that knows a tool draws it. */
export const threadActionSets = (): ThreadActions[] => ARCHETYPES.flatMap((m) => (m.playground?.actions ? [m.playground.actions] : []));

/** Every registered module's sample sessions. */
export const sampleSessions = (): SampleSession[] => ARCHETYPES.flatMap((m) => m.playground?.samples ?? []);

/** The sample session with this id; undefined for any other session. */
export const sampleSessionById = (id: string | undefined): SampleSession | undefined =>
  id ? sampleSessions().find((s) => s.id === id) : undefined;

/** Pages that have no route: Capabilities (the Inspector's tab), Instances (Deployments) and Policy. */
export const RETIRED_MODULE_PAGE_PATHS: ReadonlySet<string> = new Set(['capabilities', 'instances', 'policy']);

/** Every registered module's routed pages (each under every agent; the nav lists an agent's own). */
export const modulePages = (): PageSpec[] =>
  ARCHETYPES.flatMap((m) => [...(m.build?.pages ?? []), ...(m.operate?.pages ?? [])]).filter((p) => !RETIRED_MODULE_PAGE_PATHS.has(p.path));

/**
 * True once the probes behind the modules' `PageSpec.matches` have answered for `app` (it starts them), so a page guard
 * doesn't decide on a guess. True with no agent.
 */
export function useArchetypeProbesSettled(app: string): boolean {
  const hub = useHubClient();
  useArchetypeProbeRevision();
  useEffect(() => {
    if (!app) return;
    for (const m of ARCHETYPES) {
      void m.probe?.detect(hub, app);
    }
  }, [hub, app]);
  if (!app) return true;
  return ARCHETYPES.every((m) => !m.probe || m.probe.isAnswered(app));
}

/**
 * Whether a probe some page already started has answered for `app`. It starts nothing (a nav row must not cold-start a
 * runtime) and re-renders when an answer lands. True with no agent.
 */
export function useArchetypeProbesAnswered(app: string, env?: string): boolean {
  useArchetypeProbeRevision();
  if (!app) return true;
  return ARCHETYPES.every((m) => !m.probe || m.probe.isAnswered(app, env));
}

/** Subscribes to archetype probe revision changes so surfaces recompute resolved modules when a probe updates. */
export function useArchetypeProbeRevision(): number {
  return useSyncExternalStore(subscribeArchetypeProbes, getArchetypeProbeRevision, getArchetypeProbeRevision);
}

/** The module Playground backend that owns `app`; undefined when standard `adk web` serves it. */
export const playgroundBackendFor = (app: string): PlaygroundBackend | undefined =>
  ARCHETYPES.map((m) => m.playground?.backend).find((b) => b?.ownsApp(app));

/**
 * Ensures registered archetype probes have completed before querying Playground backends.
 */
export async function resolvePlaygroundBackend(client: HubClient, app: string): Promise<PlaygroundBackend | undefined> {
  await Promise.all(ARCHETYPES.map((m) => m.probe?.detect(client, app)));
  return playgroundBackendFor(app);
}

/** Every registered module's structured Playground event-record slots, in registry order. */
export const playgroundRecordSlots = (): PlaygroundRecordsSlot[] =>
  ARCHETYPES.flatMap((m) => (m.playground?.records ? [m.playground.records] : []));

/** Whether any registered module's records slot treats `event` as superseding a plain user event. */
export function replacesUserEvent(event: AdkEvent): { replaces?: string } | null {
  for (const slot of playgroundRecordSlots()) {
    const match = slot.replacesUserEvent?.(event);
    if (match) return match;
  }
  return null;
}

/** Whether any registered module's records slot marks `event` as a synthetic non-human user event. */
export function isSyntheticUserEvent(event: AdkEvent): boolean {
  return playgroundRecordSlots().some((slot) => slot.isSyntheticUserEvent?.(event) ?? false);
}

/** Parent session reference extracted from a child session's state by any registered module, else null. */
export function parentSessionFromState(state: Readonly<Record<string, unknown>> | undefined): ParentSessionRef | null {
  for (const slot of playgroundRecordSlots()) {
    const ref = slot.parentSessionFromState?.(state);
    if (ref) return ref;
  }
  return null;
}

/** True when any registered module marks `key` as runtime-internal state hidden from user-facing state views. */
export function isInternalStateKey(key: string): boolean {
  return playgroundRecordSlots().some((slot) => slot.isInternalStateKey?.(key) ?? false);
}

/** Session or delta state entries with runtime-internal keys excluded. */
export function filterVisibleState(state: Readonly<Record<string, unknown>> | undefined): [string, unknown][] {
  if (!state) return [];
  return Object.entries(state).filter(([key]) => !isInternalStateKey(key));
}

/** The module Playground turn view that applies to `app`, or null when core `Thread` draws it unchanged. */
export function usePlaygroundTurnView(
  app: string | undefined,
  envId?: string,
  probeEnabled = true,
  events?: readonly AdkEvent[],
): PlaygroundTurnViewSpec | null {
  const spec = ARCHETYPES.find((m) => m.playground?.turnView)?.playground?.turnView;
  const applies = spec?.useApplies(app, envId, probeEnabled, events) ?? false;
  return applies && spec ? spec : null;
}

/**
 * Every registered module's chat box accessory, in registry order. Not by the agent's resolved modules: a runtime
 * capability is detected by what the runtime serves, not by its facts, so each accessory decides for itself whether it shows.
 */
export const composerAccessories = (): {
  id: string;
  Component: ComponentType<{ app: string; envId?: string; probeEnabled?: boolean }>;
}[] =>
  ARCHETYPES.flatMap((m) => (m.playground?.composerAccessory ? [{ id: m.id, Component: m.playground.composerAccessory }] : []));

/** Tells the archetype probes whether `app` has a local repo; a deployed-only agent is never probed locally. */
export function setAppHasLocalRepo(app: string, available: boolean): void {
  for (const m of ARCHETYPES) m.probe?.setLocalAvailable?.(app, available);
}

/** Test seam: resets every registered archetype probe's cached state. */
export function resetArchetypeProbes(): void {
  for (const m of ARCHETYPES) m.probe?.reset?.();
}
