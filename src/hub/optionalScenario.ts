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

import type { HubClient } from './HubClient.ts';

interface OptionalScenarioChoiceModule {
  readonly SAMPLE_FLEET_CHANGE_EVENT: string;
  readonly editionHref: (href: string, edition: 'live' | 'sample' | null) => string | null;
  readonly pageEdition: () => 'live' | 'sample' | null;
  readonly hybridRequested: () => boolean;
  readonly scenarioRequested: () => boolean;
}

interface ScenarioEntryModule {
  readonly scenarioHubClientFor: (base: HubClient) => HubClient;
}

const SCENARIO_CHOICE_MODULES: Record<string, OptionalScenarioChoiceModule> =
  __ACC_SCENARIOS__ && __ACC_OPTIONAL_MODULES__
    ? import.meta.glob<OptionalScenarioChoiceModule>('../_internal/scenario/scenarioChoice.ts', { eager: true })
    : {};

const SCENARIO_ENTRY_LOADERS: Record<string, () => Promise<ScenarioEntryModule>> =
  __ACC_SCENARIOS__ && __ACC_OPTIONAL_MODULES__
    ? import.meta.glob<ScenarioEntryModule>('../_internal/scenario/index.ts')
    : {};

export const OPTIONAL_SCENARIO_CHOICE: OptionalScenarioChoiceModule | null =
  Object.values(SCENARIO_CHOICE_MODULES)[0] ?? null;
export const OPTIONAL_SCENARIO_ENTRY_LOADER: (() => Promise<ScenarioEntryModule>) | null =
  Object.values(SCENARIO_ENTRY_LOADERS)[0] ?? null;
