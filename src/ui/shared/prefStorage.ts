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
 * Small UI preferences live in `localStorage` only, never in a cookie (a cookie rides on every request to the hub). Every
 * call survives a blocked or full store: the choice then lasts for the visit.
 */
import { createLocalStorage, type ValueStorage } from '../../sdk/core/preferences/storage.ts';

const items = new Map<string, ValueStorage>();
const localItem = (key: string): ValueStorage => {
  let item = items.get(key);
  if (!item) items.set(key, (item = createLocalStorage(key)));
  return item;
};

const store = (): Storage | null => {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
};

/** The saved string, or null. Reads through the SDK's storage family (`createLocalStorage`), which never throws. */
export function readPref(key: string): string | null {
  return localItem(key).get();
}

/** Saves a string, or removes the key for null. Storage full or blocked: the choice lasts for the visit. */
export function writePref(key: string, value: string | null): void {
  if (value === null) localItem(key).remove();
  else localItem(key).set(value);
}

/** True when a choice can outlive this visit: a test write to `localStorage` works. */
export function prefsPersist(): boolean {
  const ls = store();
  if (!ls) return false;
  const probe = 'acc.pref-probe';
  try {
    ls.setItem(probe, '1');
    ls.removeItem(probe);
    return true;
  } catch {
    return false;
  }
}

/** Expires the `acc_acc_*` preference cookies (`acc_` + a key starting `acc.`) an earlier build set, so they stop riding on requests. */
export function expireLegacyPrefCookies(): void {
  try {
    for (const part of document.cookie.split(';')) {
      const name = part.split('=')[0]?.trim();
      if (name?.startsWith('acc_acc_')) document.cookie = `${name}=; Path=/; Max-Age=0; SameSite=Lax`;
    }
  } catch {
    // No cookies: nothing to expire.
  }
}

if (typeof document !== 'undefined') expireLegacyPrefCookies();
