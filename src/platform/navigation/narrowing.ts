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
 * What a page is narrowed to: the values of the URL filters a metric card's footer item
 * sets on the page its figure opens ("gemini-3.8-flash-lite", "Production, Staging"), in the order of `keys`, or null
 * while the page shows its whole list. The breadcrumb ends with it: `Home / <card's page> / <item>`.
 */
import { envKeyOf, envLabelOf } from '../../ui/shared/environment.ts';

/**
 * A filter value as its crumb shows it: an environment by its label (`prd` reads Production), and a deployment tier
 * (`?stage=`) the same way, Build being local only, as Manager Home's inventory bars name them.
 */
const narrowingLabel = (key: string, raw: string): string =>
  key === 'env' ? envLabelOf(envKeyOf(raw)) : key === 'stage' ? envLabelOf(raw === 'Build' ? 'local' : envKeyOf(raw)) : raw;

export function narrowingOf(keys: readonly string[], params: URLSearchParams): string | null {
  const values: string[] = [];
  for (const key of keys) {
    const raw = params.get(key);
    if (!raw || raw === 'all') continue;
    for (const part of raw.split(',')) {
      const label = narrowingLabel(key, part.trim());
      if (label && !values.includes(label)) values.push(label);
    }
  }
  return values.length > 0 ? values.join(', ') : null;
}
