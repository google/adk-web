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

// Springs in closed form, their interruption and stepping, and ACC's spring presets with their shipped values.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setSdkStrict } from '../../kernel/dev.ts';
import {
  ACC_COMPOSITOR_SPRING,
  ACC_FLIP,
  ACC_SPRINGS,
  compositorSpringAt,
  flipFrames,
  flipLayer,
  flipMoves,
  interruptSpring,
  settleTime,
  solveSpring,
  springFrames,
  springOfVisualDuration,
  springParamsOf,
  stepSpring,
} from '../spring.ts';
import { ACC_DRAG_SPRING } from '../dragPhysics.ts';

afterEach(() => {
  vi.restoreAllMocks();
  setSdkStrict(false);
});

const derivative = (f: (t: number) => number, t: number, h = 1e-3) => (f(t + h) - f(t - h)) / (2 * h);

describe('solveSpring', () => {
  const regimes = { underdamped: 0.5, critical: 1, overdamped: 1.6 };

  for (const [name, ratio] of Object.entries(regimes)) {
    it(`${name}: starts at its displacement and velocity, and obeys x'' = -ω²x - 2ζωx'`, () => {
      const spring = solveSpring(0.4, ratio, 120, -0.8);
      expect(spring.position(0)).toBeCloseTo(120, 9);
      expect(spring.velocity(0)).toBeCloseTo(-0.8, 9);
      const omega = (2 * Math.PI) / 400;
      for (const t of [10, 75, 200, 600]) {
        expect(spring.velocity(t)).toBeCloseTo(derivative(spring.position, t), 6);
        const acceleration = derivative(spring.velocity, t);
        expect(acceleration).toBeCloseTo(-omega * omega * spring.position(t) - 2 * ratio * omega * spring.velocity(t), 6);
      }
    });
  }

  it('critically damped from rest never passes its target; underdamped does', () => {
    const critical = solveSpring(0.34, 1, 100, 0);
    const bouncy = solveSpring(0.34, 0.5, 100, 0);
    let crossed = false;
    let bounced = false;
    for (let t = 0; t < 2000; t += 4) {
      crossed ||= critical.position(t) < -1e-9;
      bounced ||= bouncy.position(t) < -1;
    }
    expect(crossed).toBe(false);
    expect(bounced).toBe(true);
  });

  it('warns once and rests when the response is not a positive number', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const spring = solveSpring(0, 1, 50, 1);
    expect(spring.position(100)).toBe(0);
    expect(warn).toHaveBeenCalledTimes(1);
    setSdkStrict(true);
    expect(() => solveSpring(-1, 1, 50, 1)).toThrow(/positive response/);
  });

  it('an interrupted spring continues from its current velocity, not zero', () => {
    const first = solveSpring(0.34, 1, 200, 0);
    const at = 80;
    expect(Math.abs(first.velocity(at))).toBeGreaterThan(0.1);
    // Retargeted 60px further mid-flight: same place on screen, same speed.
    const second = interruptSpring(first, at, 60);
    expect(second.position(0) + 60).toBeCloseTo(first.position(at), 9);
    expect(second.velocity(0)).toBeCloseTo(first.velocity(at), 9);
    expect(second.velocity(0)).not.toBe(0);
  });

  it('stepSpring is exact: the same path at 60, 120 and 240 Hz frame times', () => {
    const params = { response: 0.34, dampingRatio: 0.88 };
    const run = (hz: number) => {
      let x = 0;
      let v = 0;
      const dt = 1000 / hz;
      for (let t = 0; t < 300 - 1e-9; t += dt) [x, v] = stepSpring(x, v, 100, dt, params);
      return x;
    };
    const exact = 100 + solveSpring(0.34, 0.88, -100, 0).position(300);
    for (const hz of [60, 120, 240]) expect(run(hz)).toBeCloseTo(exact, 6);
  });

  it('settleTime skips the moments a bouncing spring crosses its target at speed', () => {
    const bouncy = solveSpring(0.34, 0.5, 100, 0);
    const settled = settleTime(bouncy);
    expect(Math.abs(bouncy.position(settled))).toBeLessThanOrEqual(0.5);
    expect(Math.abs(bouncy.velocity(settled))).toBeLessThanOrEqual(0.02);
    const firstCrossing = [...Array(1000).keys()].find((t) => bouncy.position(t) <= 0) ?? 0;
    expect(settled).toBeGreaterThan(firstCrossing);
    expect(settleTime(solveSpring(0.34, 1, 100, 0), { limit: 5 })).toBe(5);
  });
});

describe('ACC spring presets', () => {
  it('the compositor spring is critically damped at stiffness 600: 0.55 at 75ms, 0.88 at 150ms, 0.995 at 300ms, 24 steps over 320ms', () => {
    expect(ACC_COMPOSITOR_SPRING).toEqual({ stiffness: 600, mass: 1, ms: 320, steps: 24 });
    expect(compositorSpringAt(0)).toBe(0);
    expect(compositorSpringAt(75)).toBeCloseTo(0.55, 2);
    expect(compositorSpringAt(150)).toBeCloseTo(0.88, 2);
    expect(compositorSpringAt(300)).toBeCloseTo(0.995, 3);
    expect(compositorSpringAt(320)).toBeCloseTo(0.997, 3);
    // The same curve as solveSpring at response 2π/√600 s and ratio 1, from 1 to 0.
    const spring = solveSpring((2 * Math.PI) / Math.sqrt(600), 1, -1, 0);
    for (const ms of [40, 120, 260]) expect(compositorSpringAt(ms)).toBeCloseTo(1 + spring.position(ms), 9);
  });

  it('springFrames samples 25 keyframes, offsets 0 to 1, the last forced to exactly 1', () => {
    const frames = springFrames((p) => ({ opacity: p }));
    expect(frames).toHaveLength(25);
    expect(frames[0]).toEqual({ opacity: 0, offset: 0 });
    expect(frames.at(-1)).toEqual({ opacity: 1, offset: 1 });
    expect(frames[3]?.opacity).toBeCloseTo(compositorSpringAt((3 / 24) * 320), 12);
    expect(springFrames((p) => ({ p }), { steps: 4, duration: 100, progressAt: (ms) => ms / 100 }).map((f) => f.p)).toEqual([0, 0.25, 0.5, 0.75, 1]);
  });

  it("flipFrames reproduces FlipGroup's glide and fade keyframes", () => {
    const glide = flipFrames(30, -12);
    expect(glide).toHaveLength(ACC_COMPOSITOR_SPRING.steps + 1);
    expect(glide[0]).toEqual({ offset: 0, transform: 'translate(30px, -12px)' });
    const p = compositorSpringAt((5 / 24) * 320);
    expect(glide[5]).toEqual({ offset: 5 / 24, transform: `translate(${30 * (1 - p)}px, ${-12 * (1 - p)}px)` });
    expect(glide.at(-1)).toEqual({ offset: 1, transform: 'none' });
    const fade = flipFrames(30, -12, { fade: true });
    expect(fade[0]).toEqual({ offset: 0, opacity: 0 });
    expect(fade.at(-1)).toEqual({ offset: 1, opacity: 1 });
    expect(ACC_FLIP).toEqual({ id: 'acc-flip', threshold: 0.5 });
    expect(flipMoves(0.4, 0.49)).toBe(false);
    expect(flipMoves(0, -0.5)).toBe(true);
    expect([0, 1, 2].map((place) => flipLayer(place, 3))).toEqual([3, 2, 1]);
  });

  it('the sheet spring is 0.95 of critical; the drag spring is the snappy spring (stiffness 846, damping 53.5)', () => {
    expect(ACC_SPRINGS.sheet).toEqual({ stiffness: 320, damping: 34 });
    expect(springParamsOf(ACC_SPRINGS.sheet).dampingRatio).toBeCloseTo(0.95, 2);
    expect(springParamsOf({ stiffness: 600, damping: 2 * Math.sqrt(600) })).toEqual({ response: (2 * Math.PI) / Math.sqrt(600), dampingRatio: 1 });
    const snappy = springOfVisualDuration(ACC_SPRINGS.dragSnappy.visualDuration, ACC_SPRINGS.dragSnappy.bounce);
    expect(snappy).toEqual(ACC_DRAG_SPRING);
    expect(snappy.stiffness).toBeCloseTo(846, 0);
    expect(snappy.damping).toBeCloseTo(53.5, 0);
    expect(ACC_SPRINGS.scene).toEqual({ stiffness: 320, damping: 28.6 });
    expect(ACC_SPRINGS.canvasMorph).toEqual({ visualDuration: 0.3, bounce: 0 });
  });
});
