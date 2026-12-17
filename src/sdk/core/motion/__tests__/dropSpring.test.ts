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

// The drop spring a card lifted whole lands on: Apple's smooth spring (critically damped, a
// half-second response), sampled at 60Hz, resting within half a pixel in 450 to 900ms, starting at the release's speed
// read from the pointer's last 100ms (capped at 2400px/s).
import { describe, expect, it } from 'vitest';
import {
  DROP_MAX_S,
  DROP_MAX_SPEED,
  DROP_MIN_S,
  DROP_OMEGA,
  dropOffset,
  dropSeconds,
  dropSpeed,
  pushTrail,
  releaseSpeed,
  type TrailPoint,
} from '../dropSpring.ts';

describe('the drop spring', () => {
  it('is critically damped with a half-second response: no overshoot, at rest by its end', () => {
    expect(DROP_OMEGA).toBeCloseTo((2 * Math.PI) / 0.5, 6);
    expect(dropOffset(0, 100, 0)).toBe(100);
    expect(dropSpeed(0, 0, 500)).toBe(500);
    const path = Array.from({ length: 55 }, (_, i) => dropOffset(i / 60, 100, 0));
    expect(path.every((x) => x >= 0)).toBe(true);
    expect(path.every((x, i) => i === 0 || x <= path[i - 1])).toBe(true);
  });

  it('runs between 450 and 900ms: until every channel rests within half a pixel', () => {
    expect(dropSeconds([[0, 0]])).toBeCloseTo(DROP_MIN_S, 6);
    const far = dropSeconds([[600, 0], [0, 0], [400, 0]]);
    expect(far).toBeGreaterThan(DROP_MIN_S);
    expect(far).toBeLessThanOrEqual(DROP_MAX_S);
    expect(Math.abs(dropOffset(far, 600, 0))).toBeLessThan(0.5);
    expect(dropSeconds([[5000, DROP_MAX_SPEED]])).toBe(DROP_MAX_S);
  });
});

describe('the release speed', () => {
  const trail = (...points: [number, number][]): TrailPoint[] => {
    const out: TrailPoint[] = [];
    for (const [x, t] of points) pushTrail(out, { x, y: 0, t });
    return out;
  };

  it('reads the pointer’s last 100ms, from the oldest point in it to the last place', () => {
    const t = trail([0, 0], [10, 40], [30, 80], [60, 120]);
    // At 150ms: the oldest point within 100ms is (30, 80), so 30px over 70ms.
    expect(releaseSpeed(t, { x: 60, y: 0 }, 150).vx).toBeCloseTo((30 * 1000) / 70, 6);
  });

  it('is none for a still pointer or a sample under 16ms, and capped at 2400px/s', () => {
    expect(releaseSpeed(trail([0, 0]), { x: 0, y: 0 }, 300)).toEqual({ vx: 0, vy: 0 });
    expect(releaseSpeed(trail([0, 100]), { x: 40, y: 0 }, 110)).toEqual({ vx: 0, vy: 0 });
    expect(releaseSpeed(trail([0, 0], [400, 20]), { x: 400, y: 0 }, 20).vx).toBe(DROP_MAX_SPEED);
    expect(releaseSpeed(trail([400, 0], [0, 20]), { x: 0, y: 0 }, 20).vx).toBe(-DROP_MAX_SPEED);
  });

  it('keeps the trail short: points older than the window go, two always stay', () => {
    const t = trail([0, 0], [1, 10], [2, 300]);
    expect(t.map((p) => p.t)).toEqual([10, 300]);
  });
});
