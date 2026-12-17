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

// Release velocity from samples, and throw projection.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setSdkStrict } from '../../kernel/dev.ts';
import { DECELERATION_RATE, createVelocityTracker, projectDistance } from '../velocity.ts';

afterEach(() => {
  vi.restoreAllMocks();
  setSdkStrict(false);
});

/** Feeds `position(t)` at `hz` from `from` to `to` ms; returns the tracker. */
function replay(position: (t: number) => number, hz: number, from: number, to: number) {
  const tracker = createVelocityTracker();
  const dt = 1000 / hz;
  for (let t = from; t <= to + 1e-9; t += dt) tracker.add(t, position(t));
  return tracker;
}

describe('createVelocityTracker', () => {
  it('reads 0 with fewer than two samples, and once the newest is older than 40ms (a pointer that stopped)', () => {
    const tracker = createVelocityTracker();
    expect(tracker.velocity(0)).toBe(0);
    tracker.add(0, 0);
    expect(tracker.velocity(0)).toBe(0);
    tracker.add(16, 24);
    expect(tracker.velocity(16)).toBeCloseTo(1.5, 9);
    expect(tracker.velocity(56)).toBeCloseTo(1.5, 9);
    expect(tracker.velocity(57)).toBe(0);
  });

  it('reads a steady drag exactly with the line and with the parabola', () => {
    expect(replay((t) => 2 * t, 60, 0, 32).velocity(32)).toBeCloseTo(2, 9);
    expect(replay((t) => -0.75 * t + 10, 120, 0, 100).velocity(100)).toBeCloseTo(-0.75, 9);
  });

  it('a golden flick reads the same at 60, 120 and 240 Hz input', () => {
    // A slow drag (0.2 px/ms) that ends in a 50ms flick to 2 px/ms.
    const position = (t: number) => (t < 200 ? 0.2 * t : 40 + 0.2 * (t - 200) + (0.9 * (t - 200) ** 2) / 50);
    const readings = [60, 120, 240].map((hz) => replay(position, hz, 0, 250).velocity(250));
    for (const reading of readings) expect(reading).toBeGreaterThan(1.6);
    expect(Math.max(...readings) - Math.min(...readings)).toBeLessThan(0.25);
  });

  it('ignores older samples and lets a coalesced sample at the same time replace the newest', () => {
    const tracker = createVelocityTracker();
    tracker.add(0, 0);
    tracker.add(10, 10);
    tracker.add(5, 999);
    tracker.add(10, 20);
    expect(tracker.size()).toBe(2);
    expect(tracker.velocity(10)).toBeCloseTo(2, 9);
    tracker.add(Number.NaN, 5);
    tracker.add(20, Number.POSITIVE_INFINITY);
    expect(tracker.size()).toBe(2);
  });

  it('three coarse samples fit a line, so a hard stop between them never flips a fling', () => {
    const tracker = createVelocityTracker();
    tracker.add(0, 0);
    tracker.add(16, 40);
    tracker.add(32, 42);
    expect(tracker.velocity(32)).toBeGreaterThan(0);
  });

  it('clamps to maxSpeed, counts only the horizon, wraps its ring, and resets', () => {
    expect(replay((t) => 50 * t, 60, 0, 48).velocity(48)).toBe(8);
    expect(createVelocityTracker({ maxSpeed: 3 }).velocity(0)).toBe(0);
    const tracker = createVelocityTracker({ capacity: 4, horizon: 1000 });
    for (let t = 0; t <= 160; t += 16) tracker.add(t, t < 100 ? 0 : 3 * (t - 100));
    expect(tracker.size()).toBe(4);
    expect(tracker.velocity(160)).toBeCloseTo(3, 6);
    // A long-ago pause outside the 70ms horizon does not drag the reading down.
    const late = replay((t) => (t < 300 ? 0 : 1.2 * (t - 300)), 120, 0, 400);
    expect(late.velocity(400)).toBeCloseTo(1.2, 6);
    late.reset();
    expect(late.size()).toBe(0);
    expect(late.velocity(400)).toBe(0);
  });
});

describe('projectDistance', () => {
  it('projects v × r / (1 - r): a scroll view rate of 0.998 carries 1 px/ms 499px, the fast rate 99px', () => {
    expect(DECELERATION_RATE).toEqual({ normal: 0.998, fast: 0.99 });
    expect(projectDistance(1)).toBeCloseTo(499, 6);
    expect(projectDistance(1, DECELERATION_RATE.fast)).toBeCloseTo(99, 6);
    expect(projectDistance(-2, 0.99)).toBeCloseTo(-198, 6);
    expect(projectDistance(Number.NaN, 0.99)).toBe(0);
  });

  it('warns and projects nothing for a rate outside (0, 1)', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(projectDistance(1, 1)).toBe(0);
    expect(projectDistance(1, 1.5)).toBe(0);
    expect(warn).toHaveBeenCalled();
  });
});
