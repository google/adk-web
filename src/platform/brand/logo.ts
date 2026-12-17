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
 * The team's custom logo, when the hub has one: the session's `brand.logo` (`/brand/logo?v=<hash>`, served by the hub
 * itself, so no third party sees the page). One store, so the sidebar header, the top bar's lockup, Home's large mark
 * and the welcome mark switch together: they all draw `AccBrandMark`, or `HeroMark` beside it.
 *
 * The last answer is kept in `localStorage`, so a returning visit draws the logo on first paint instead of the ADK mark
 * until the session read lands. An image that fails to load clears the logo for every place at once, and they fall back
 * to the ADK mark.
 */
import { useEffect, useSyncExternalStore } from 'react';
import { currentHubSession } from '../cloud/cloudStatus.ts';
import { useHubClient, type HubClient } from '../query/index.ts';
import { createStoredState } from '../storage/index.ts';

const KEPT_KEY = 'acc.brand.logo';

/** The hub's logo route only, as the session contract spells it: anything looser (`/\\host`, `/<tab>/host`) can resolve to another site. */
const OWN_LOGO = /^\/brand\/logo\?v=[0-9a-f]{16}$/;
const ownPath = (value: unknown): string | null => (typeof value === 'string' && OWN_LOGO.test(value) ? value : null);

const logoStore = createStoredState<string | null>({
  key: KEPT_KEY,
  defaultValue: null,
  parse: (raw) => ownPath(raw),
  serialize: (value) => value,
});

let failed = false;
let startedFor: HubClient | null = null;
const failedListeners = new Set<() => void>();

const emitFailed = () => failedListeners.forEach((l) => l());

function setSrc(next: string | null): void {
  if (next === logoStore.get()) return;
  // A new logo gets its own chance to load.
  failed = false;
  logoStore.set(next);
}

async function readLogo(client: HubClient): Promise<void> {
  if (startedFor === client) return;
  startedFor = client;
  try {
    setSrc(ownPath((await currentHubSession(client)).brand?.logo));
  } catch {
    // No session, no custom logo: keep what was kept, and read again on the next mount.
    if (startedFor === client) startedFor = null;
  }
}

/** An image of the logo failed to load: every place falls back to the ADK mark. */
export function markAccLogoFailed(): void {
  if (failed) return;
  failed = true;
  emitFailed();
}

const subscribe = (listener: () => void) => {
  const unsubStore = logoStore.subscribe(listener);
  failedListeners.add(listener);
  return () => {
    unsubStore();
    failedListeners.delete(listener);
  };
};
const getSnapshot = (): string | null => (failed ? null : logoStore.get());

/** The custom logo's URL, or null for the ADK mark. */
export function useLogo(): string | null {
  const client = useHubClient();
  useEffect(() => {
    void readLogo(client);
  }, [client]);
  return useSyncExternalStore(subscribe, getSnapshot, () => null);
}

/** Back to nothing kept and nothing read, for tests. */
export function resetAccLogoForTests(): void {
  failed = false;
  startedFor = null;
  logoStore.reset();
  emitFailed();
}
