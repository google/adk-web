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

import type { AtifModel } from '../../../platform/traces/atifModel.ts';

/** Trajectories opened for lens columns, kept briefly so coming back to the list opens nothing again. */
const TTL_MS = 60_000;
const MAX_ENTRIES = 500;
const cache = new Map<string, { at: number; model: AtifModel }>();

export const lensModelGet = (key: string): AtifModel | null => {
  const hit = cache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at > TTL_MS) {
    cache.delete(key);
    return null;
  }
  return hit.model;
};

export const lensModelPut = (key: string, model: AtifModel): void => {
  const now = Date.now();
  for (const [k, v] of cache) if (now - v.at > TTL_MS) cache.delete(k);
  cache.delete(key);
  cache.set(key, { at: now, model });
  if (cache.size > MAX_ENTRIES) cache.delete(cache.keys().next().value as string);
};

export const lensModelsClear = (): void => cache.clear();
export const lensModelsSize = (): number => cache.size;
