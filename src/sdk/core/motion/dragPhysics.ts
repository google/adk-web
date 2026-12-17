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

import { cueOf, reducedMotionOf, type Feedback } from '../kernel/feedback.ts';
import type { InputSource } from '../kernel/inputSource.ts';
import { springOfVisualDuration } from './spring.ts';

// ACC's drag physics: the pointer's
// translation stays direct; only the held object leans with its recent horizontal speed and lifts a little.
//
// - Velocity: the pointer's x sampled once per frame and smoothed by an exponential moving average (τ 50ms), so one
//   jumpy event or an idle frame never snaps the lean.
// - Lean: `rotMax × tanh(vx / vScale)`, 1.8° at most, reaching 76% of it at 720px/s; held, the object lifts to 1.025.
// - Both step toward their targets on the `snappy` spring (visual duration 0.18s, bounce 0.08: stiffness about
//   846, damping about 53.5, mass 1) with 4ms semi-implicit Euler substeps and a 100ms frame cap; released, they spring
//   back to 0° and 1.
// - Sized by the held object: the lean and lift are capped so the far edge travels at most 3px and each side grows at
//   most 2px (`ACC_DRAG_EDGE`, `dragLimitsFor`). A chip-sized object keeps 1.8° and 1.025.
//
// The one owner: the kit's re-export with a framer-motion hook was deleted when its last caller left.

/** the `snappy` spring: visual duration 0.18s, bounce 0.08, as framer-motion turns a visual duration into a spring. */
export const ACC_DRAG_SNAPPY = { type: 'spring', visualDuration: 0.18, bounce: 0.08 } as const;

/** `ACC_DRAG_SNAPPY` as stiffness and damping (about 846 and 53.5). */
export const ACC_DRAG_SPRING = springOfVisualDuration(ACC_DRAG_SNAPPY.visualDuration, ACC_DRAG_SNAPPY.bounce);

/**
 * How far a held object's far edge may travel at the full lean, and how far each side may grow when it lifts, in px:
 * a subtle 1.8° lean and 1.025 lift.
 */
export const ACC_DRAG_EDGE = { lean: 3, lift: 2 } as const;

/** The physics defaults: the largest lean (°), the speed (px/s) at 76% of it, the velocity average's τ (ms), the held scale. */
export const ACC_DRAG_PHYSICS = { rotMax: 1.8, vScale: 720, tau: 50, lift: 1.025, stepMs: 4, maxFrameMs: 100 } as const;

export interface DragPhysicsOptions {
  /** The largest lean, in degrees. Defaults to 1.8. */
  rotMax?: number;
  /** The speed (px/s) at which the lean reaches tanh(1), about 76% of `rotMax`. Defaults to 720. */
  vScale?: number;
  /** The velocity average's time constant, in ms. Defaults to 50. */
  tau?: number;
  /** The held scale. Defaults to 1.025. */
  lift?: number;
  /**
   * Gesture feedback: `trigger` on `start`, `rest` on `release`, `cancel` on `cancel`, for the source passed to each
   * (pointer sources by default; keyboard and programmatic stay silent). Reduced motion: no lean, no lift.
   */
  feedback?: Feedback;
  /** What the cues name as moving. Defaults to `card`. */
  target?: string;
}

export interface DragPhysicsFrame {
  /** The lean, in degrees. */
  rotate: number;
  scale: number;
}

export interface DragPhysics {
  /** A press that becomes a drag, at pointer x `x` and time `t` (ms), of an object `span` px on its longer side. */
  start(x: number, t: number, span?: number, source?: InputSource): void;
  /** The pointer's latest x; the velocity samples it on the next `tick`. */
  move(x: number, t?: number): void;
  /** One frame: samples the velocity while held, steps the lean and lift. */
  tick(now: number): DragPhysicsFrame;
  /** Let go: the lean and lift spring back. */
  release(source?: InputSource): void;
  /** The drag was abandoned (Escape, pointercancel): springs back like `release` and sends the `cancel` cue. */
  cancel(source?: InputSource): void;
  /** Everything at rest at once. */
  reset(): void;
  /** The smoothed horizontal velocity (px/s), for a fling. */
  velocity(): number;
  /** The current lean and lift. */
  frame(): DragPhysicsFrame;
  /** True while the lean or lift still moves. */
  moving(): boolean;
}

/**
 * The lean (degrees) and the lift (scale) an object `span` px long may take: `rotMax` and `lift`, or less when they
 * would move its edge past `ACC_DRAG_EDGE`. No span (0): the numbers as they are.
 */
export function dragLimitsFor(span: number, rotMax: number = ACC_DRAG_PHYSICS.rotMax, lift: number = ACC_DRAG_PHYSICS.lift): { rotMax: number; lift: number } {
  if (!(span > 0)) return { rotMax, lift };
  const half = span / 2;
  return {
    rotMax: Math.min(rotMax, (Math.asin(Math.min(1, ACC_DRAG_EDGE.lean / half)) * 180) / Math.PI),
    lift: Math.min(lift, 1 + ACC_DRAG_EDGE.lift / half),
  };
}

/** The framework-free drag physics: feed it the pointer's x, tick it once a frame, write the frame's lean and lift. */
export function createDragPhysics(options: DragPhysicsOptions = {}): DragPhysics {
  const { rotMax = ACC_DRAG_PHYSICS.rotMax, vScale = ACC_DRAG_PHYSICS.vScale, tau = ACC_DRAG_PHYSICS.tau, lift = ACC_DRAG_PHYSICS.lift } = options;
  const { stiffness, damping } = ACC_DRAG_SPRING;
  const target = options.target ?? 'card';
  /** This drag's limits: the options', capped by the held object's span. */
  let limit = { rotMax, lift };
  let held = false;
  let still = false;
  let x = 0;
  let sampleX = 0;
  let sampleT = 0;
  let vx = 0;
  let rotate = 0;
  let rotV = 0;
  let scale = 1;
  let scaleV = 0;
  let last: number | null = null;

  const stepSpring = (value: number, speed: number, goal: number, dt: number): [number, number] => {
    const a = -stiffness * (value - goal) - damping * speed;
    const v = speed + a * dt;
    return [value + v * dt, v];
  };
  const cue = (phase: 'trigger' | 'rest' | 'cancel', source: InputSource) => cueOf(options.feedback, { phase, target, source });

  return {
    start(px, t, span = 0, source = 'mouse') {
      limit = dragLimitsFor(span, rotMax, lift);
      held = true;
      // Reduced motion is read once per drag, so a drag never changes its look halfway.
      still = reducedMotionOf(options.feedback);
      x = px;
      sampleX = px;
      sampleT = t;
      vx = 0;
      last = t;
      cue('trigger', source);
    },
    move(px) {
      x = px;
    },
    tick(now) {
      if (held) {
        const elapsed = Math.max(1, now - sampleT);
        const measured = ((x - sampleX) * 1000) / elapsed;
        vx += (measured - vx) * (1 - Math.exp(-elapsed / tau));
        sampleX = x;
        sampleT = now;
      }
      if (still) {
        last = now;
        rotate = 0;
        rotV = 0;
        scale = 1;
        scaleV = 0;
        return { rotate, scale };
      }
      const rotTarget = held ? limit.rotMax * Math.tanh(vx / vScale) : 0;
      const scaleTarget = held ? limit.lift : 1;
      let left = Math.min(ACC_DRAG_PHYSICS.maxFrameMs, Math.max(0, now - (last ?? now)));
      last = now;
      while (left > 0) {
        const dt = Math.min(ACC_DRAG_PHYSICS.stepMs, left) / 1000;
        [rotate, rotV] = stepSpring(rotate, rotV, rotTarget, dt);
        [scale, scaleV] = stepSpring(scale, scaleV, scaleTarget, dt);
        left -= ACC_DRAG_PHYSICS.stepMs;
      }
      return { rotate, scale };
    },
    release(source = 'mouse') {
      if (!held) return;
      held = false;
      cue('rest', source);
    },
    cancel(source = 'mouse') {
      if (!held) return;
      held = false;
      cue('cancel', source);
    },
    reset() {
      held = false;
      still = false;
      vx = 0;
      rotate = 0;
      rotV = 0;
      scale = 1;
      scaleV = 0;
      last = null;
    },
    velocity: () => vx,
    frame: () => ({ rotate, scale }),
    moving: () => held || Math.abs(rotate) > 0.01 || Math.abs(rotV) > 0.01 || Math.abs(scale - 1) > 0.0005 || Math.abs(scaleV) > 0.001,
  };
}

/**
 * Steps `physics` once an animation frame and hands each frame to `write`, until it rests. Returns the stop, which
 * cancels the pending frame.
 */
export function driveDragPhysics(physics: DragPhysics, write: (frame: DragPhysicsFrame) => void): () => void {
  let id: number | null = null;
  const step = (now: number) => {
    write(physics.tick(now));
    id = physics.moving() ? requestAnimationFrame(step) : null;
  };
  id = requestAnimationFrame(step);
  return () => {
    if (id !== null) cancelAnimationFrame(id);
    id = null;
  };
}
