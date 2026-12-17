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

/** Dataset metadata needed to match runs across canonical id, display name, stem, and CLI aliases. */
export interface DatasetIdentityLike {
  id: string;
  name?: string | null;
  path?: string | null;
  aliases?: readonly string[] | null;
}

/** Filename stem of a dataset path, matching `eval/_datasets.py:dataset_stem`. */
function datasetStemOf(path: string | null | undefined): string {
  if (!path) return '';
  const base = path.split('/').pop() ?? '';
  if (!base) return '';
  const stripped = base
    .replace(/\.evalset\.json$/i, '')
    .replace(/\.test\.json$/i, '')
    .replace(/\.json$/i, '');
  return stripped || base;
}

function candidateAliasesOf(dataset: DatasetIdentityLike): string[] {
  const out: string[] = [];
  const add = (value: string | null | undefined) => {
    if (value && value !== dataset.id && !out.includes(value)) out.push(value);
  };
  for (const alias of dataset.aliases ?? []) add(alias);
  add(dataset.name);
  add(datasetStemOf(dataset.path));
  return out;
}

/**
 * Every dataset ID a run on `dataset` can record: its canonical `id`, plus any
 * unambiguous alias (CLI `aliases`, declared `name`, and filename stem) that is
 * neither claimed as another dataset's canonical `id` nor shared by multiple
 * datasets in `allDatasets`.
 */
export function datasetRunKeys(
  dataset: DatasetIdentityLike,
  allDatasets?: readonly DatasetIdentityLike[],
): readonly string[] {
  const keys: string[] = [];
  if (dataset.id) keys.push(dataset.id);

  const claimedIds = new Set((allDatasets ?? []).map((d) => d.id).filter(Boolean));
  const aliasCounts = new Map<string, number>();
  for (const other of allDatasets ?? []) {
    for (const cand of candidateAliasesOf(other)) {
      aliasCounts.set(cand, (aliasCounts.get(cand) ?? 0) + 1);
    }
  }

  for (const cand of candidateAliasesOf(dataset)) {
    if (keys.includes(cand)) continue;
    if (claimedIds.has(cand)) continue;
    if ((aliasCounts.get(cand) ?? 0) > 1) continue;
    keys.push(cand);
  }
  return keys;
}

/**
 * Stable row key for a dataset inside a list: uses `id` when unique, or
 * `${id}::${path}` if an external source ever emits duplicate `id`s.
 */
export function datasetRowKey(
  dataset: DatasetIdentityLike,
  allDatasets?: readonly DatasetIdentityLike[],
): string {
  if (!allDatasets || allDatasets.length < 2 || !dataset.path) return dataset.id;
  let sameIdCount = 0;
  for (const other of allDatasets) {
    if (other.id === dataset.id) sameIdCount += 1;
    if (sameIdCount > 1) return `${dataset.id}::${dataset.path}`;
  }
  return dataset.id;
}

/**
 * Display label for a dataset inside a list: returns its `name` (falling back
 * to `id`) when unique, or appends the relative `path` (falling back to `id`)
 * when two or more datasets in the list share the same display name.
 */
export function datasetDisplayLabel(
  dataset: DatasetIdentityLike,
  allDatasets?: readonly DatasetIdentityLike[],
): string {
  const base = (dataset.name || '').trim() || dataset.id;
  if (!allDatasets || allDatasets.length < 2) return base;
  const matching: DatasetIdentityLike[] = [];
  for (const other of allDatasets) {
    const otherBase = (other.name || '').trim() || other.id;
    if (otherBase === base) matching.push(other);
  }
  if (matching.length <= 1) return base;
  const path = (dataset.path || '').trim();
  const pathDistinct =
    Boolean(path) &&
    path !== base &&
    matching.filter((other) => (other.path || '').trim() === path).length === 1;
  if (pathDistinct) return `${base} (${path})`;
  if (dataset.id && dataset.id !== base) return `${base} (${dataset.id})`;
  if (path && path !== base) return `${base} (${path})`;
  return base;
}
