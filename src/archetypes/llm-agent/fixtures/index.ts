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

// The LlmAgent module's sample runs (`operate.traceFixtures`), listed with every module's in
// traces/fixtures/index.ts.
import type { TraceFixtureSet } from '../../contract.ts';

const RAW = !__ACC_DEMO__ ? {} : import.meta.glob<string>('./*.json', { query: '?raw', import: 'default' });
const FILES = new Map(Object.entries(RAW).map(([p, load]) => [p.slice(p.lastIndexOf('/') + 1), load]));

export const llmAgentTraceFixtures: TraceFixtureSet = !__ACC_DEMO__
  ? { runs: {}, load: async () => null }
  : {
      runs: {
        llm_assistant: [{ file: 'llm_run.atif.json', format: 'atif' }],
        inventory_agent: [{ file: 'inventory_run.atif.json', format: 'atif' }],
      },
      load: async (file) => (await FILES.get(file)?.()) ?? null,
    };
