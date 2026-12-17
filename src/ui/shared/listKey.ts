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
 * Builds stable React keys for lists whose items have a natural base key
 * (such as plain strings or composite attributes) that can repeat across items.
 * Unique base keys stay unchanged; duplicates receive a `-1`, `-2`, ... suffix.
 */
export function createKeyCounter(): (base: string) => string {
  const counts = new Map<string, number>();
  const used = new Set<string>();
  return (base: string) => {
    let n = counts.get(base) ?? 0;
    let candidate = n === 0 ? base : `${base}-${n}`;
    while (used.has(candidate)) {
      n += 1;
      candidate = `${base}-${n}`;
    }
    counts.set(base, n + 1);
    used.add(candidate);
    return candidate;
  };
}
