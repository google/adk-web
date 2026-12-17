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

import fs from 'node:fs';
import path from 'node:path';
import { BaseSequencer, type TestSpecification } from 'vitest/node';
import { loadInternalTestConfig } from './internalConfig.ts';

// Fixed per-file startup cost observed on 4-core CI/local runs under `--pool=threads`:
// jsdom initialization, setup.ts, module imports, and transform average ~1.85s per dom file
// vs ~0.35s per node file. Adding this to measured test duration prevents LPT from packing
// hundreds of tiny files into one shard while slow files sit in another.
const DOM_FILE_OVERHEAD_MS = 1850;
const NODE_FILE_OVERHEAD_MS = 350;
const DEFAULT_DOM_TEST_MS = 200;
const DEFAULT_NODE_TEST_MS = 100;

export type WeightMap = Readonly<Record<string, number>>;

let cachedWeights: WeightMap | undefined;

export function loadDefaultWeights(): WeightMap {
  if (cachedWeights) return cachedWeights;
  let publicWeights: WeightMap = {};
  try {
    const raw = fs.readFileSync(new URL('./domShardWeights.json', import.meta.url), 'utf8');
    publicWeights = JSON.parse(raw) as WeightMap;
  } catch {
    publicWeights = {};
  }
  cachedWeights = { ...publicWeights, ...loadInternalTestConfig().domShardWeights };
  return cachedWeights;
}

export function normalizeSpecPath(root: string, moduleId: string): string {
  return path.relative(root, moduleId).split(path.sep).join('/');
}

export function estimateSpecWeight(
  relPath: string,
  projectName: string,
  weights: WeightMap,
  fileSizeBytes?: number,
): number {
  const isDom = projectName === 'dom' || relPath.endsWith('.test.tsx');
  const overhead = isDom ? DOM_FILE_OVERHEAD_MS : NODE_FILE_OVERHEAD_MS;
  const known = weights[relPath];
  if (typeof known === 'number' && Number.isFinite(known) && known >= 0) {
    return overhead + known;
  }
  const fallbackDefault = isDom ? DEFAULT_DOM_TEST_MS : DEFAULT_NODE_TEST_MS;
  const sizeEstimate =
    typeof fileSizeBytes === 'number' && fileSizeBytes > 0 ? Math.round(fileSizeBytes / 35) : 0;
  return overhead + Math.max(fallbackDefault, sizeEstimate);
}

/**
 * Assigns items deterministically across `shardCount` buckets using Longest Processing Time
 * (LPT) first greedy scheduling and returns the `shardIndex`-th bucket (1-based).
 */
export function partitionShards<T>(
  items: readonly T[],
  shardCount: number,
  shardIndex: number,
  getKey: (item: T) => string,
  getWeight: (item: T) => number,
): T[] {
  if (shardCount <= 1) return [...items];
  if (shardIndex < 1 || shardIndex > shardCount) {
    throw new RangeError(`Invalid shard ${shardIndex}/${shardCount}`);
  }

  const ordered = items
    .map((item) => ({
      item,
      key: getKey(item),
      weight: getWeight(item),
    }))
    .sort((a, b) => {
      if (b.weight !== a.weight) return b.weight - a.weight;
      return a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
    });

  const buckets: T[][] = Array.from({ length: shardCount }, () => []);
  const loads = new Array<number>(shardCount).fill(0);

  for (const entry of ordered) {
    let minIdx = 0;
    for (let i = 1; i < shardCount; i += 1) {
      if (loads[i] < loads[minIdx]) minIdx = i;
    }
    buckets[minIdx].push(entry.item);
    loads[minIdx] += entry.weight;
  }

  return buckets[shardIndex - 1];
}

function readFileSizeSafe(absPath: string): number | undefined {
  try {
    return fs.statSync(absPath).size;
  } catch {
    return undefined;
  }
}

export class BalancedSequencer extends BaseSequencer {
  private readonly weights = loadDefaultWeights();

  private specWeight(spec: TestSpecification): number {
    const rel = normalizeSpecPath(this.ctx.config.root, spec.moduleId);
    return estimateSpecWeight(rel, spec.project.name, this.weights, readFileSizeSafe(spec.moduleId));
  }

  override async shard(files: TestSpecification[]): Promise<TestSpecification[]> {
    const shard = this.ctx.config.shard;
    if (!shard || shard.count <= 1) return files;
    const root = this.ctx.config.root;
    return partitionShards(
      files,
      shard.count,
      shard.index,
      (spec) => `${spec.project.name}:${normalizeSpecPath(root, spec.moduleId)}`,
      (spec) => this.specWeight(spec),
    );
  }

  override async sort(files: TestSpecification[]): Promise<TestSpecification[]> {
    const cache = this.ctx.cache;
    const root = this.ctx.config.root;
    return [...files].sort((a, b) => {
      const groupOrderDiff = a.project.config.sequence.groupOrder - b.project.config.sequence.groupOrder;
      if (groupOrderDiff !== 0) return groupOrderDiff;
      if (a.project.name !== b.project.name) return a.project.name < b.project.name ? -1 : 1;
      if (a.project.config.isolate && !b.project.config.isolate) return -1;
      if (!a.project.config.isolate && b.project.config.isolate) return 1;

      const relA = normalizeSpecPath(root, a.moduleId);
      const relB = normalizeSpecPath(root, b.moduleId);
      const aState = cache.getFileTestResults(`${a.project.name}:${relA}`);
      const bState = cache.getFileTestResults(`${b.project.name}:${relB}`);
      if (aState && bState) {
        if (aState.failed && !bState.failed) return -1;
        if (!aState.failed && bState.failed) return 1;
        if (bState.duration !== aState.duration) return bState.duration - aState.duration;
      }

      const weightDiff = this.specWeight(b) - this.specWeight(a);
      if (weightDiff !== 0) return weightDiff;
      return relA < relB ? -1 : relA > relB ? 1 : 0;
    });
  }
}
