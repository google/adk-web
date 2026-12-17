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
import { classifyCacheSteps, summarizeCache } from '../promptCache.ts';

describe('promptCache', () => {
  it('classifies a cold start followed by warm hits and computes steady-state warmPct', () => {
    const calls = [
      { promptTokens: 10_000, cachedTokens: 0 },
      { promptTokens: 12_000, cachedTokens: 10_200 },
      { promptTokens: 14_000, cachedTokens: 12_600 },
    ];
    const steps = classifyCacheSteps(calls);
    expect(steps.map((s) => [s.state, s.hitPct])).toEqual([
      ['warming', 0],
      ['warm', 85],
      ['warm', 90],
    ]);

    const summary = summarizeCache(calls);
    expect(summary).toMatchObject({
      state: 'warm',
      overallPct: 63,
      warmPct: 88,
      totalPrompt: 36_000,
      totalCached: 22_800,
      totalUncached: 13_200,
      breakCount: 0,
      callCount: 3,
      warmCallCount: 2,
    });
  });

  it('distinguishes single-step warming from multi-step cache misses', () => {
    const singleCold = summarizeCache([{ promptTokens: 8_000, cachedTokens: 0 }]);
    expect(singleCold.state).toBe('warming');
    expect(singleCold.overallPct).toBe(0);
    expect(singleCold.warmPct).toBeNull();

    const multiCold = classifyCacheSteps([
      { promptTokens: 8_000, cachedTokens: 0 },
      { promptTokens: 9_000, cachedTokens: 0 },
    ]);
    expect(multiCold.map((s) => s.state)).toEqual(['warming', 'miss']);
    expect(summarizeCache([
      { promptTokens: 8_000, cachedTokens: 0 },
      { promptTokens: 9_000, cachedTokens: 0 },
    ]).state).toBe('miss');
  });

  it('flags explicit cache breaks with attribution', () => {
    const calls = [
      { promptTokens: 10_000, cachedTokens: 0 },
      { promptTokens: 12_000, cachedTokens: 10_000 },
      { promptTokens: 14_000, cachedTokens: 1_400, breakReason: 'WorkspaceSkills' },
    ];
    const steps = classifyCacheSteps(calls);
    expect(steps[2]).toMatchObject({
      state: 'break',
      hitPct: 10,
      breakReason: 'WorkspaceSkills',
    });
    const summary = summarizeCache(calls);
    expect(summary.state).toBe('break');
    expect(summary.breakCount).toBe(1);
  });

  it('handles zero-token calls and clamps cached tokens to prompt tokens', () => {
    const steps = classifyCacheSteps([
      { promptTokens: 0, cachedTokens: 0 },
      { promptTokens: 5_000, cachedTokens: 6_000 },
    ]);
    expect(steps[0]).toMatchObject({ state: 'none', hitPct: null });
    expect(steps[1]).toMatchObject({ state: 'warm', hitPct: 100, cachedTokens: 5_000, uncachedTokens: 0 });
    expect(summarizeCache([{ promptTokens: 0, cachedTokens: 0 }]).state).toBe('none');
  });
});
