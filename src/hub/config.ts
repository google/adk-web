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

// Picks the hub transport. Order: an explicit override, then VITE_HUB_TRANSPORT / VITE_HUB_BASE_URL, then the
// `<meta name="agents-cli-hub">` tag `agents-cli hub serve` adds to index.html, then fixtures. So the same build
// talks to the hub when the hub serves it and uses fixtures under `npm run dev` and Vitest. A hub build
// (`__ACC_DEMO__` false) always uses HTTP and contains no fixtures. A build with scenarios (`__ACC_SCENARIOS__`, every
// mode but `hub`) wraps that client with the optional `_internal/scenario/` fleet when present (`lazyHubClient.ts`).
import type { HubClient, HubTransport } from './HubClient.ts';
import { DEFAULT_HUB_BASE_URL, HttpHubClient } from './HttpHubClient.ts';
import { lazyHubClient } from './lazyHubClient.ts';
import { OPTIONAL_SCENARIO_CHOICE, OPTIONAL_SCENARIO_ENTRY_LOADER } from './optionalScenario.ts';

export const HUB_META_NAME = 'agents-cli-hub';
/** `<meta name="agents-cli-hub-host" content="remote">`: the team instance, which has no local activity feed. */
export const HUB_HOST_META_NAME = 'agents-cli-hub-host';

export interface HubConfig {
  transport: HubTransport;
  /** The /api/v1 prefix the HTTP transport calls. */
  baseUrl: string;
}

export interface HubConfigSources {
  env?: { VITE_HUB_TRANSPORT?: string; VITE_HUB_BASE_URL?: string };
  document?: Pick<Document, 'querySelector'>;
}

const isTransport = (value: unknown): value is HubTransport => value === 'fixture' || value === 'http';

export function resolveHubConfig(
  override: Partial<HubConfig> = {},
  sources: HubConfigSources = { env: import.meta.env, document: typeof document === 'undefined' ? undefined : document },
): HubConfig {
  const meta = sources.document?.querySelector<HTMLMetaElement>(`meta[name="${HUB_META_NAME}"]`)?.content || undefined;
  const envTransport = sources.env?.VITE_HUB_TRANSPORT;
  const transport = override.transport ?? (isTransport(envTransport) ? envTransport : meta ? 'http' : 'fixture');
  const baseUrl = override.baseUrl ?? (sources.env?.VITE_HUB_BASE_URL || meta || DEFAULT_HUB_BASE_URL);
  return { transport, baseUrl };
}

export function createHubClient(config: HubConfig = resolveHubConfig()): HubClient {
  const base =
    __ACC_DEMO__ && config.transport === 'fixture'
      ? lazyHubClient({
          transport: 'fixture',
          load: () => import('./fixtureSeed.ts').then((m) => m.createFixtureHubClient()),
        })
      : new HttpHubClient(config.baseUrl);
  if (__ACC_SCENARIOS__ && __ACC_OPTIONAL_MODULES__) {
    if (OPTIONAL_SCENARIO_CHOICE && OPTIONAL_SCENARIO_ENTRY_LOADER && OPTIONAL_SCENARIO_CHOICE.scenarioRequested()) {
      const hybrid = OPTIONAL_SCENARIO_CHOICE.hybridRequested();
      const loadScenario = OPTIONAL_SCENARIO_ENTRY_LOADER;
      return lazyHubClient({
        transport: hybrid ? base.transport : 'http',
        ...(hybrid ? { base } : {}),
        load: () => loadScenario().then((m) => m.scenarioHubClientFor(base)),
      });
    }
  }
  return base;
}
