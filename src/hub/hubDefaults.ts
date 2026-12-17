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
 * Active `default_region` and `trust_policy` synced from `GET /api/v1/info` (`hub-info/v1`),
 * wired into `applyHubCapabilities` / `subscribeHubCapabilities` so all hub-info-derived values
 * (`targets`, `environments`, `default_region`, `trust_policy`) share one subscription mechanism.
 */
import type { HubInfo, HubTrustRule } from './types.ts';

/** Fallback before `GET /api/v1/info` resolves; mirrors `cli/_defaults.py:DEFAULT_REGION`. */
export const DEFAULT_REGION_FALLBACK = 'us-east1';

let activeRegion: string = DEFAULT_REGION_FALLBACK;
let activeTrustRules: readonly HubTrustRule[] | undefined;
let defaultsVersion = 0;
const listeners = new Set<() => void>();

function notify(): void {
  defaultsVersion += 1;
  for (const listener of listeners) listener();
}

/** Subscribes to `default_region` / `trust_policy` updates from `GET /api/v1/info`. */
export function subscribeHubDefaults(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Monotonic version incremented whenever active hub default region or trust policy changes. */
export function getHubDefaultsVersion(): number {
  return defaultsVersion;
}

/** Applies `default_region` and `trust_policy` from a `hub-info/v1` response. */
export function applyHubDefaults(info: Pick<HubInfo, 'default_region' | 'trust_policy'>): void {
  const nextRegion = info.default_region?.trim() || DEFAULT_REGION_FALLBACK;
  const nextRules = Array.isArray(info.trust_policy?.rules) ? info.trust_policy.rules : undefined;
  const rulesChanged = JSON.stringify(activeTrustRules ?? null) !== JSON.stringify(nextRules ?? null);
  if (nextRegion === activeRegion && !rulesChanged) return;
  activeRegion = nextRegion;
  activeTrustRules = nextRules;
  notify();
}

/** Resets active `default_region` and `trust_policy` back to pre-handshake defaults. */
export function resetHubDefaults(): void {
  if (activeRegion === DEFAULT_REGION_FALLBACK && activeTrustRules === undefined) return;
  activeRegion = DEFAULT_REGION_FALLBACK;
  activeTrustRules = undefined;
  notify();
}

/** Active default region from the latest `GET /api/v1/info`, or `DEFAULT_REGION_FALLBACK`. */
export function activeDefaultRegion(): string {
  return activeRegion;
}

/** Active trust policy rules from the latest `GET /api/v1/info`, or `undefined`. */
export function activeTrustPolicyRules(): readonly HubTrustRule[] | undefined {
  return activeTrustRules;
}
