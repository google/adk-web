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
 * A module-level choice persisted in localStorage: one store per option, read
 * once at load, so every consumer (shell, pages, the settings menu) agrees.
 * Reload after changing the stored value in tests. An adapter over the SDK's
 * `createPreference` and `createLocalStorage` (`src/sdk/core/preferences/`),
 * which never throw: blocked or full storage keeps the pick for the
 * visit. Two stores on one key (this kit store and the sound tier's) stay in step,
 * and so do other tabs.
 */
import { useSyncExternalStore } from 'react';
import { createPreference } from '../../sdk/core/preferences/preference.ts';
import { createLocalStorage } from '../../sdk/core/preferences/storage.ts';

export function persistedChoice<T extends string>(
  key: string,
  fallback: T,
  allowed: readonly T[],
  migrate?: (raw: string | null) => T | null | undefined,
) {
  const preference = createPreference<T>({
    values: allowed,
    defaultValue: () => fallback,
    storage: createLocalStorage(key),
    migrate: migrate ? (raw) => migrate(raw) : undefined,
  });
  const subscribe = (l: () => void) => preference.subscribe(() => l());
  const get = (): T => preference.get().value;
  // Blocked storage: the choice still applies for this visit.
  const set = (next: T) => {
    preference.set(next);
  };
  const use = (): [T, (next: T) => void] => [useSyncExternalStore(subscribe, get, () => fallback), set];
  return { use, set, get };
}
