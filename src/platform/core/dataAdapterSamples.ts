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
 * Tier-2 sample agents: agents built with a framework ACC has no
 * archetype module for, which provide only agents-cli's three standard shapes: facts, a graph and ATIF runs. Each
 * is a folder under `ui/src/hub/fixtures/data-adapters/<app>/` (`facts.json`, `graph.json`, `runs/*.atif.json`).
 *
 * They aren't fleet agents: no list (Home, Fleet, the agent pickers) shows them. A direct URL (`/agents/<app>`) opens
 * one, and every surface draws it through the generic module.
 */
import type { AgentFacts, TraceFixture, TraceFixtureSet } from '../../archetypes/contract.ts';

const FACTS = !__ACC_DEMO__
  ? {}
  : import.meta.glob<AgentFacts>('../../hub/fixtures/data-adapters/*/facts.json', {
      eager: true,
      import: 'default',
    });
const RUNS = !__ACC_DEMO__
  ? {}
  : import.meta.glob<string>('../../hub/fixtures/data-adapters/*/runs/*.atif.json', {
      query: '?raw',
      import: 'default',
    });

/** `…/data-adapters/<app>/runs/<file>` → `[app, file]`. */
const appAndFile = (p: string): [string, string] => {
  const parts = p.split('/');
  return [parts[parts.length - 3], parts[parts.length - 1]];
};

/** Every tier-2 sample agent's facts. */
export const DATA_ADAPTER_FACTS: readonly AgentFacts[] = Object.values(FACTS);

const RUN_FILES = new Map(Object.entries(RUNS).map(([p, load]) => [appAndFile(p)[1], load]));

/** The sample agents' ATIF runs, as a fixture set Traces lists with the modules' (`traces/fixtures/index.ts`). */
export const dataAdapterTraceFixtures: TraceFixtureSet = !__ACC_DEMO__
  ? { runs: {}, load: async () => null }
  : {
      runs: Object.keys(RUNS).reduce<Record<string, TraceFixture[]>>((runs, p) => {
        const [app, file] = appAndFile(p);
        (runs[app] ??= []).push({ file, format: 'atif' });
        return runs;
      }, {}),
      load: async (file) => (await RUN_FILES.get(file)?.()) ?? null,
    };
