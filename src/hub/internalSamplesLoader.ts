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
 * Single optional-discovery loader for optional internal sample fixtures and scenario runtime hooks.
 *
 * Uses one Vite `import.meta.glob` across `../_internal/*\/fixtures/internalSamples.ts` so public
 * exports with `ui/src/_internal/` removed compile cleanly with zero broken imports, and alpha hub
 * builds (`__ACC_DEMO__=false`, `__ACC_SCENARIOS__=false`, `__ACC_OPTIONAL_MODULES__=false`) tree-shake
 * all optional internal sample data out of the bundle.
 */
import type { FleetSeed } from './agentSeeds.ts';

export interface ScenarioToolLike {
  readonly name: string;
  readonly description: string;
}

export interface ScenarioAgentLike {
  readonly name: string;
  readonly description: string;
  readonly kind: string;
  readonly model: string;
  readonly tools: readonly ScenarioToolLike[];
}

export interface InternalFixtureEnvironment {
  readonly id: string;
  readonly tier: 'dev' | 'staging' | 'prod';
  readonly gcpProjectId: string;
  readonly region: string;
  readonly target: 'cloud_run' | 'agent_runtime';
  readonly revision: string;
  readonly state: 'ready' | 'updating' | 'failed';
}

type ScenarioRoutePaths = Record<string, Record<string, object>>;

export interface InternalSamplesBundle {
  readonly INTERNAL_AGENT_FACTS?: readonly unknown[];
  readonly INTERNAL_FLEET_SEEDS?: Record<string, FleetSeed>;
  readonly INTERNAL_FIXTURE_ENVIRONMENTS?: Record<string, readonly InternalFixtureEnvironment[]>;
  readonly INTERNAL_EVAL_FIXTURE_AGENTS?: Record<string, { swe: boolean }>;
  readonly INTERNAL_OPTIONAL_FRAMEWORK?: string;
  readonly INTERNAL_OPTIONAL_PATHS?: ScenarioRoutePaths;
  readonly isOptionalScenarioRoute?: (route: string) => boolean;
  readonly matchOptionalScenarioRoute?: (
    method: string,
    url: string,
    agent: ScenarioAgentLike,
    hasAdk: boolean,
    checkApp: (app: string) => void,
  ) => { matched: true; value: unknown } | { matched: true; notFound: true } | { matched: false };
}

const INTERNAL_SAMPLE_MODULES: Record<string, InternalSamplesBundle> =
  (__ACC_DEMO__ || __ACC_SCENARIOS__) && __ACC_OPTIONAL_MODULES__
    ? import.meta.glob<InternalSamplesBundle>('../_internal/*/fixtures/internalSamples.ts', { eager: true })
    : {};

const BUNDLES: readonly InternalSamplesBundle[] = Object.values(INTERNAL_SAMPLE_MODULES);

export const INTERNAL_SAMPLE_AGENT_FACTS: readonly unknown[] = !__ACC_DEMO__
  ? []
  : BUNDLES.flatMap((m) => m.INTERNAL_AGENT_FACTS ?? []);

export const INTERNAL_SAMPLE_FLEET_SEEDS: Record<string, FleetSeed> = !__ACC_DEMO__
  ? {}
  : Object.assign({}, ...BUNDLES.map((m) => m.INTERNAL_FLEET_SEEDS ?? {}));

export const INTERNAL_SAMPLE_ENVIRONMENTS: Record<string, readonly InternalFixtureEnvironment[]> = !__ACC_DEMO__
  ? {}
  : Object.assign({}, ...BUNDLES.map((m) => m.INTERNAL_FIXTURE_ENVIRONMENTS ?? {}));

export const INTERNAL_SAMPLE_EVAL_AGENTS: Record<string, { swe: boolean }> = !__ACC_DEMO__
  ? {}
  : Object.assign({}, ...BUNDLES.map((m) => m.INTERNAL_EVAL_FIXTURE_AGENTS ?? {}));

export const INTERNAL_SCENARIO_HOOKS: InternalSamplesBundle | undefined = !__ACC_SCENARIOS__
  ? undefined
  : BUNDLES.find((m) => m.INTERNAL_OPTIONAL_PATHS || m.INTERNAL_OPTIONAL_FRAMEWORK);
