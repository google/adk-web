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
 * The sample agents' facts (`ui/src/hub/fixtures/agent-facts.json`), read synchronously in demo builds.
 * Views that can wait read `useAgentFacts` (`adkState.ts`).
 *
 * `factsFor` also knows the tier-2 sample agents' facts (`dataAdapterSamples.ts`), which aren't fleet agents, so
 * `SAMPLE_AGENT_FACTS` doesn't list them.
 *
 * Core data, not an archetype module: the registry resolves modules from these facts, and modules
 * may read them (they're in the module kit, `archetypes/README.md`). It imports no module.
 */
import sample from '../../hub/fixtures/agent-facts.json';
import type { AgentFacts } from '../../archetypes/contract.ts';
import { INTERNAL_SAMPLE_AGENT_FACTS } from '../../hub/internalSamplesLoader.ts';
import { DATA_ADAPTER_FACTS } from './dataAdapterSamples.ts';

/**
 * An agent's labels as the type has them. The JSON import's inferred type gives every agent each label any agent
 * has, typed `undefined` where its own `labels` lacks it; no agent in the file holds such a value.
 */
const labelsOf = (labels: Record<string, string | undefined>): Record<string, string> =>
  Object.fromEntries(Object.entries(labels).flatMap(([key, value]) => (value === undefined ? [] : [[key, value]])));

/** Every sample agent's facts, in the fixture's order. */
export const SAMPLE_AGENT_FACTS: readonly AgentFacts[] = !__ACC_DEMO__
  ? []
  : [
      ...(INTERNAL_SAMPLE_AGENT_FACTS as readonly AgentFacts[]),
      ...sample.apps.map((facts) => ({ ...facts, labels: labelsOf(facts.labels) })),
    ];

const BY_APP = new Map([...SAMPLE_AGENT_FACTS, ...DATA_ADAPTER_FACTS].map((f) => [f.app, f]));

/** The agent's facts from the shared fixtures; null when it has none. */
export function factsFor(app: string | undefined): AgentFacts | null {
  if (!app) return null;
  const direct = BY_APP.get(app);
  if (direct) return direct;
  const base = BY_APP.get(app.split('__variant_')[0]);
  return base ? { ...base, app } : null;
}
