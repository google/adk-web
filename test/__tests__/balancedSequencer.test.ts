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

import { describe, expect, it } from 'vitest';
import {
  BalancedSequencer,
  estimateSpecWeight,
  loadDefaultWeights,
  partitionShards,
} from '../balancedSequencer.ts';
import { loadInternalTestConfig } from '../internalConfig.ts';

describe('balancedSequencer', () => {
  it('partitions every item across shards without duplicates or omissions', () => {
    const items = [
      { id: 'slow-a', ms: 26_000 },
      { id: 'slow-b', ms: 20_000 },
      { id: 'slow-c', ms: 19_000 },
      { id: 'med-a', ms: 10_000 },
      { id: 'med-b', ms: 9_000 },
      { id: 'fast-a', ms: 2_000 },
      { id: 'fast-b', ms: 2_000 },
      { id: 'fast-c', ms: 2_000 },
    ];

    for (const shardCount of [2, 3, 4]) {
      const seen: string[] = [];
      const totals: number[] = [];
      for (let index = 1; index <= shardCount; index += 1) {
        const shard = partitionShards(
          items,
          shardCount,
          index,
          (x) => x.id,
          (x) => x.ms,
        );
        seen.push(...shard.map((x) => x.id));
        totals.push(shard.reduce((acc, x) => acc + x.ms, 0));
      }

      expect(seen.sort()).toEqual(items.map((x) => x.id).sort());
      const spread = Math.max(...totals) - Math.min(...totals);
      expect(spread).toBeLessThanOrEqual(20_000);
    }
  });

  it('produces identical balanced shards regardless of input order', () => {
    const a = [
      { id: 'a', ms: 5000 },
      { id: 'b', ms: 4000 },
      { id: 'c', ms: 3000 },
      { id: 'd', ms: 2000 },
    ];
    const reversed = [...a].reverse();

    expect(partitionShards(a, 2, 1, (x) => x.id, (x) => x.ms)).toEqual(
      partitionShards(reversed, 2, 1, (x) => x.id, (x) => x.ms),
    );
    expect(partitionShards(a, 2, 2, (x) => x.id, (x) => x.ms)).toEqual(
      partitionShards(reversed, 2, 2, (x) => x.id, (x) => x.ms),
    );
  });

  it('uses measured dom weights and falls back deterministically for unknown files', () => {
    const weights = loadDefaultWeights();
    expect(Object.keys(weights).length).toBeGreaterThan(50);
    expect(weights).toMatchObject(loadInternalTestConfig().domShardWeights);

    const known = estimateSpecWeight(
      'src/features/traces/trajectory/__tests__/trajectoryRestored.test.tsx',
      'dom',
      weights,
    );
    const unknownSmall = estimateSpecWeight('src/features/new/__tests__/new.test.tsx', 'dom', weights, 1024);
    const unknownLarge = estimateSpecWeight('src/features/new/__tests__/huge.test.tsx', 'dom', weights, 70_000);
    const unknownUnit = estimateSpecWeight('src/platform/core/__tests__/foo.test.ts', 'unit', weights, 1024);

    expect(known).toBeGreaterThan(10_000);
    expect(unknownSmall).toBe(1850 + 200);
    expect(unknownLarge).toBe(1850 + 2000);
    expect(unknownUnit).toBe(350 + 100);
  });

  it('rejects out-of-range shard indexes and exposes BalancedSequencer class', () => {
    expect(() => partitionShards(['a'], 2, 3, (x) => x, () => 100)).toThrow(RangeError);
    expect(typeof BalancedSequencer).toBe('function');
  });
});
