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
 * Sample runs per fleet agent, until a real trace source lists them. Each archetype module ships
 * its own (`operate.traceFixtures`, read through the registry, so core names no module); this
 * folder keeps the runs no one module owns (the hybrid). The `*.atif.json` files are ATIF-v2.0
 * written by the contract; optional archetype modules register their own sample runs and driver
 * captures through `operate.traceFixtures`. The tier-2 sample agents' ATIF runs
 * (`dataAdapterSamples.ts`) are listed the same way. Files load lazily, as text, by file name (unique
 * across folders).
 */
import type { TraceFixture } from '../../../archetypes/contract.ts';
import { ARCHETYPES } from '../../../archetypes/registry.ts';
import { dataAdapterTraceFixtures } from '../../../platform/core/dataAdapterSamples.ts';
import type { RunRef } from '../../../platform/traces/contract.ts';

export type { TraceFixture } from '../../../archetypes/contract.ts';

type FixtureList = Readonly<Record<string, readonly TraceFixture[]>>;

/** Runs no single module owns. */
const CORE_FIXTURES: FixtureList = !__ACC_DEMO__
  ? {}
  : {
      incident_hybrid: [{ file: 'hybrid_run.atif.json', format: 'atif' }],
    };

/**
 * The tier-2 samples' runs, then the registered modules' fixture sets, read when asked (the registry can gain a
 * module after this file loads).
 */
const moduleSets = () => [dataAdapterTraceFixtures, ...ARCHETYPES.flatMap((m) => (m.operate?.traceFixtures ? [m.operate.traceFixtures] : []))];

/** Every fleet agent's sample runs; an agent with none lists none. */
export function traceFixtures(): FixtureList {
  return Object.assign({}, CORE_FIXTURES, ...moduleSets().map((s) => s.runs));
}

const RAW = !__ACC_DEMO__ ? {} : import.meta.glob<string>(['./*.json', './*.jsonl'], { query: '?raw', import: 'default' });
const FILES = new Map(Object.entries(RAW).map(([p, load]) => [p.slice(p.lastIndexOf('/') + 1), load]));

export function fixturesFor(app: string): readonly TraceFixture[] {
  return traceFixtures()[app] ?? [];
}

/** The fixture's text, or null when neither this folder nor a module has the file. */
export async function loadFixtureText(file: string): Promise<string | null> {
  const load = FILES.get(file);
  if (load) return load();
  for (const set of moduleSets()) {
    const text = await set.load(file);
    if (text !== null) return text;
  }
  return null;
}

/** A fixture as the list sees it. */
export function fixtureRunRef(app: string, fixture: TraceFixture): RunRef {
  return { app, runId: fixture.file, source: 'fixture', ...(fixture.format === 'atif' ? {} : { format: fixture.format }) };
}
