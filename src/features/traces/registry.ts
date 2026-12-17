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
 * The Traces registry: what Traces draws for an agent. Lenses come from the archetype modules the
 * agent's nodes resolve to (`module.operate.traces`, through `archetypes/registry.ts`), each one
 * drawing what it implements; ingest drivers come from those modules' `ingest`. Platform
 * contributions come from the extensions installed for the agent: what each manifest's `acc.traces`
 * declares, answered by the extension's own commands (`extensions/traceSlots.ts`). No extension is
 * named here. Lens files import contract.ts, never this file.
 */
import { ARCHETYPES, archetypesFor } from '../../archetypes/registry.ts';
import type { ExtensionSpec } from '../../platform/extensions/spec.ts';
import { extensionsFor } from '../../platform/extensions/spec.ts';
import { defaultExtensionSpecs } from '../../platform/extensions/index.ts';
import { tracePlatformFor, type ExtensionTracePlatform } from './traceSlots.ts';
import type { AtifRaw } from '../../platform/traces/atifModel.ts';
import {
  runSpanMeta,
  spanMetaAt,
  type AtifSpanMeta,
  type SpanSource,
  type StepRange,
  type TraceIngestFormat,
  type TraceLens,
} from '../../platform/traces/contract.ts';

/** A lens as Traces draws it, with the module that contributes it. */
export type ResolvedTraceLens = TraceLens & { readonly moduleId: string };
export type ResolvedTracePlatform = ExtensionTracePlatform;

export interface TraceContributions {
  lenses: ResolvedTraceLens[];
  platform: ResolvedTracePlatform[];
}

/** Drops undefined slots, so `'railSections' in lens` means it has some. */
function compact<T extends object>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as T;
}

/**
 * The lens's slots as Traces draws them. `segmentLabel` stays out, as it did under manifest gating,
 * so the legend still names segments by their keys.
 */
function lensOf(moduleId: string, lens: TraceLens): ResolvedTraceLens {
  return compact<ResolvedTraceLens>({
    moduleId,
    id: lens.id,
    matches: lens.matches,
    palette: lens.palette,
    runLabel: lens.runLabel,
    segments: lens.segments,
    needsContent: lens.needsContent,
    railSections: lens.railSections,
    kpis: lens.kpis,
    stepRenderers: lens.stepRenderers,
    overlays: lens.overlays,
    trajectory: lens.trajectory,
    listColumns: lens.listColumns,
    listFilters: lens.listFilters,
    ingest: lens.ingest,
  });
}

/**
 * What Traces draws for `app`:
 * - the lens of each module its nodes resolve to (`archetypesFor`), in registry order, each
 *   drawing what it implements; a node no module claims (`generic`) adds none;
 * - the Traces slots of each extension installed for it (`extensionsFor`), in store order, as its
 *   manifest declares them. An extension that declares nothing, or isn't installed for the agent,
 *   contributes nothing.
 */
export function resolveTraceContributions(
  app: string,
  specs: readonly ExtensionSpec[] = defaultExtensionSpecs(),
): TraceContributions {
  const { modules } = archetypesFor(app);
  const lenses = ARCHETYPES.filter((m) => modules.includes(m)).flatMap((m) => (m.operate?.traces ? [lensOf(m.id, m.operate.traces)] : []));
  const platform = extensionsFor(specs, app).flatMap((ext) => tracePlatformFor(ext) ?? []);
  return { lenses, platform };
}

/**
 * The driver that turns `format` into ATIF for `app`: the first of its modules, in registry order,
 * with one (`module.ingest`). `atif` needs none: null.
 */
export function ingestFor(app: string, format: TraceIngestFormat): ((raw: string) => AtifRaw) | null {
  if (format === 'atif') return null;
  const { modules } = archetypesFor(app);
  for (const module of ARCHETYPES.filter((m) => modules.includes(m))) {
    const ingest = module.ingest?.[format];
    if (ingest) return ingest;
  }
  return null;
}

/**
 * The kind a span without its own (`extra.span.archetype`) falls back to: the agent's root node
 * kind from its facts; undefined without facts.
 */
export function rootKind(app: string): string | undefined {
  return archetypesFor(app).nodes[0]?.node.kind;
}

/** The lens a span resolves to: the first resolved lens that matches it. */
export function lensForSpan<L extends TraceLens>(lenses: readonly L[], span: AtifSpanMeta): L | undefined {
  return lenses.find((lens) => lens.matches(span));
}

/** The run's root lens: the one its own span (`agent.extra.span`, else the agent's root kind) resolves to. */
export function rootLens<L extends TraceLens>(model: Pick<SpanSource, 'agentExtra'>, lenses: readonly L[], app: string): L | undefined {
  return lensForSpan(lenses, runSpanMeta(model, rootKind(app)));
}

/**
 * Per-span resolution over a run: each lens id's step ranges. A step's span is its own
 * `extra.span` over the run's, else the agent's root kind; steps no lens matches are in no range.
 */
export function lensScopes(model: SpanSource, lenses: readonly TraceLens[], app: string): Map<string, StepRange[]> {
  const fallback = rootKind(app);
  const scopes = new Map<string, StepRange[]>();
  let open: { id: string; range: StepRange } | null = null;
  for (let i = 0; i < model.steps.length; i++) {
    const id = lensForSpan(lenses, spanMetaAt(model, i, fallback))?.id;
    if (open && open.id === id && open.range.end === i - 1) {
      open.range.end = i;
      continue;
    }
    open = null;
    if (id === undefined) continue;
    open = { id, range: { start: i, end: i } };
    scopes.set(id, [...(scopes.get(id) ?? []), open.range]);
  }
  return scopes;
}
