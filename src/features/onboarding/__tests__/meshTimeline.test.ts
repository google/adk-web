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

// The welcome shader's clocks and unified radial wipe geometry:
// pure functions of time and viewport size, checked against `ONB_CLOCK`.
import { describe, expect, it } from 'vitest';
import { ONB_CLOCK } from '../onboardMotion.ts';
import {
  MESH_LAND_DEADLINE,
  MESH_LAND_MAX_STEP,
  MESH_POINTER,
  MESH_WIPE_STOPS,
  advanceLandClock,
  easeToward,
  leaveMeshPointer,
  meshEntranceAt,
  meshEntranceDone,
  meshLandingAt,
  meshLandingEnded,
  meshPointerSettled,
  meshWipeGeometry,
  moveMeshPointer,
  newMeshPointer,
  settleMeshPointer,
  stepCritical,
  stepMeshPointer,
} from '../mesh/meshTimeline.ts';

const PRELUDE = 0.1;
const run = (from: number, to: number, dt: number, f: (t: number) => void) => {
  for (let t = from; t <= to + 1e-9; t += dt) f(t);
};

describe('meshEntranceAt', () => {
  it('fades the backdrop in once inside its slot, on opacity alone, in at most 1.05s', () => {
    const { at, dur } = ONB_CLOCK.backdrop;
    expect(dur).toBeLessThanOrEqual(1.05);
    expect(meshEntranceAt(PRELUDE + at - 0.01, PRELUDE)).toBe(0);
    expect(meshEntranceAt(PRELUDE + at + dur / 2, PRELUDE)).toBeGreaterThan(0.5);
    expect(meshEntranceAt(PRELUDE + at + dur, PRELUDE)).toBe(1);
    expect(meshEntranceDone(PRELUDE + at + dur, PRELUDE)).toBe(true);
    expect(meshEntranceDone(PRELUDE + at + dur - 0.01, PRELUDE)).toBe(false);
  });

  it('only rises, then holds still: no pulse and no loop', () => {
    let last = -1;
    run(0, 6, 1 / 60, (t) => {
      const v = meshEntranceAt(t, PRELUDE);
      expect(v).toBeGreaterThanOrEqual(last);
      last = v;
    });
    expect(meshEntranceAt(30, PRELUDE)).toBe(1);
  });
});

describe('the unified mesh + gradient wipe', () => {
  it('blends the ink-tint layer in over land.fade and sweeps wipe monotonically 0 -> 1 by land.total', () => {
    const L = ONB_CLOCK.land;
    expect(L.total).toBeLessThanOrEqual(1.2);
    expect(meshLandingAt(0)).toEqual({ wipe: 0, tint: 0, done: false });
    expect(meshLandingAt(L.fade).tint).toBe(1);
    let lastWipe = 0;
    run(0, L.total, 1 / 60, (e) => {
      const { wipe } = meshLandingAt(e);
      expect(wipe).toBeGreaterThanOrEqual(lastWipe);
      lastWipe = wipe;
    });
    expect(meshLandingAt(L.total - 0.01).done).toBe(false);
    expect(meshLandingAt(L.total)).toEqual({ wipe: 1, tint: 1, done: true });
    expect(MESH_LAND_DEADLINE).toBeLessThanOrEqual(1.3);
  });

  it('starts the outer 14.25% edge right on the bottom of the viewport at wipe=0 and clears every corner by 2px at wipe=1', () => {
    for (const [w, h] of [
      [1512, 910],
      [2560, 1371],
      [1024, 1366],
    ] as const) {
      const start = meshWipeGeometry(0, w, h);
      expect(start.cx).toBe(w / 2);
      expect(start.cy - MESH_WIPE_STOPS.outer * start.r100).toBeCloseTo(h, 4);
      const end = meshWipeGeometry(1, w, h);
      expect([end.cx, end.cy]).toEqual([w / 2, h / 2]);
      expect(MESH_WIPE_STOPS.center * end.r100).toBeCloseTo(Math.hypot(w, h) / 2 + 2, 4);
    }
  });

  it('is wall time on smooth frames', () => {
    let e = 0;
    let wall = 0;
    while (e < ONB_CLOCK.land.total) {
      wall += 1 / 60;
      e = advanceLandClock(e, wall, 1 / 60);
    }
    expect(wall).toBeCloseTo(ONB_CLOCK.land.total, 1);
  });

  it('holds a stall to one capped step, so the wave never jumps past the page, and still ends by the deadline', () => {
    const e1 = advanceLandClock(0.1, 0.43, 0.33);
    expect(e1 - 0.1).toBeLessThanOrEqual(MESH_LAND_MAX_STEP * 2 + 1e-9);
    let e = e1;
    let wall = 0.43;
    while (!meshLandingEnded(e, wall)) {
      wall += 1 / 60;
      e = advanceLandClock(e, wall, 1 / 60);
    }
    expect(wall).toBeLessThanOrEqual(MESH_LAND_DEADLINE + 1 / 60);
  });

  it('ends on the wall-clock deadline even when frames keep stalling', () => {
    expect(meshLandingEnded(0.5, MESH_LAND_DEADLINE)).toBe(true);
    expect(meshLandingEnded(0.5, MESH_LAND_DEADLINE - 0.01)).toBe(false);
    expect(meshLandingEnded(ONB_CLOCK.land.total, 0.2)).toBe(true);
  });
});

describe('the pointer', () => {
  it('stepCritical never overshoots from rest, at any frame rate, and lands in the same place', () => {
    for (const dt of [1 / 30, 1 / 60, 1 / 120]) {
      let x = 0;
      let v = 0;
      let max = 0;
      run(dt, 2, dt, () => {
        [x, v] = stepCritical(x, v, 100, MESH_POINTER.omega, dt);
        max = Math.max(max, x);
      });
      expect(max).toBeLessThanOrEqual(100 + 1e-9);
      expect(x).toBeCloseTo(100, 0);
    }
    let a: [number, number] = [0, 0];
    for (let i = 0; i < 20; i++) a = stepCritical(a[0], a[1], 50, 7, 0.01);
    const b = stepCritical(0, 0, 50, 7, 0.2);
    expect(a[0]).toBeCloseTo(b[0], 6);
  });

  it('easeToward is frame-rate independent', () => {
    let a = 0;
    for (let i = 0; i < 10; i++) a = easeToward(a, 1, 3, 0.01);
    expect(a).toBeCloseTo(easeToward(0, 1, 3, 0.1), 9);
  });

  it('wakes the sparks while it moves, eases them out after 1.4s, and settles within 3s of the last move; the pool stays', () => {
    const p = newMeshPointer();
    moveMeshPointer(p, 300, 200, 0);
    expect([p.x, p.y]).toEqual([300, 200]);
    let t = 0;
    const dt = 1 / 60;
    const step = (to: number) => {
      while (t < to) {
        t += dt;
        stepMeshPointer(p, t, dt);
      }
    };
    step(0.5);
    expect(p.wake).toBeGreaterThan(0.95);
    expect(meshPointerSettled(p, t)).toBe(false);
    step(MESH_POINTER.hold - 0.05);
    expect(p.wake).toBeGreaterThan(0.95);
    expect(meshPointerSettled(p, t)).toBe(false);
    step(3);
    expect(meshPointerSettled(p, t)).toBe(true);
    settleMeshPointer(p);
    expect(p.wake).toBe(0);
    expect(p.pool).toBe(MESH_POINTER.poolRest);
    // A settled pointer stays settled: nothing left to draw.
    stepMeshPointer(p, t + dt, dt);
    expect(meshPointerSettled(p, t + dt)).toBe(true);
    leaveMeshPointer(p);
    expect(meshPointerSettled(p, t + dt)).toBe(false);
    step(t + 4);
    expect(p.pool).toBeLessThan(0.01);
  });

  it('follows a pointer that moved, with the damped lag, and is not settled until it arrives', () => {
    const p = newMeshPointer();
    moveMeshPointer(p, 0, 0, 0);
    let t = 0;
    const dt = 1 / 60;
    while (t < 3) {
      t += dt;
      stepMeshPointer(p, t, dt);
    }
    settleMeshPointer(p);
    moveMeshPointer(p, 400, 0, t);
    t += dt;
    stepMeshPointer(p, t, dt);
    expect(p.x).toBeGreaterThan(0);
    expect(p.x).toBeLessThan(400);
    expect(meshPointerSettled(p, t)).toBe(false);
  });
});
