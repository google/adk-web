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

import { sdkWarn } from '../kernel/dev.ts';

// Damped springs, solved in closed form. Units across the motion family: positions in px, times in ms, velocities
// in px/ms; a spring's `response` (its undamped period) is in seconds, so it reads like SwiftUI's and framer-motion's
// visual duration. ACC's own springs live here as named presets with their shipped values.

/** A spring's shape: `response` is the undamped period in seconds, `dampingRatio` 1 for no overshoot, below 1 to bounce. */
export interface SpringParams {
  response: number;
  dampingRatio: number;
}

/** A spring in physical terms, the way framer-motion takes one. `mass` defaults to 1. */
export interface PhysicalSpring {
  stiffness: number;
  damping: number;
  mass?: number;
}

/** A solved spring: where it is and how fast it moves `t` ms after it started, relative to its target (0 is at rest). */
export interface Spring {
  /** Displacement from the target, in px, at `t` ms. */
  position(t: number): number;
  /** Velocity, in px/ms, at `t` ms. */
  velocity(t: number): number;
  readonly params: SpringParams;
}

const AT_REST: Spring = { position: () => 0, velocity: () => 0, params: { response: 1, dampingRatio: 1 } };

/**
 * Solves a damped spring that starts `displacement` px from its target moving at `velocity` px/ms. The returned
 * closures sample it at any time without allocating, so a frame loop or a keyframe sampler can call them freely.
 * A response that is not a positive finite number warns once and returns a spring already at rest.
 */
export function solveSpring(response: number, dampingRatio: number, displacement: number, velocity: number): Spring {
  if (!(response > 0) || !Number.isFinite(response)) {
    sdkWarn(`solveSpring needs a positive response in seconds; got ${response}. The spring starts at rest.`);
    return AT_REST;
  }
  const params = { response, dampingRatio: Math.max(0, dampingRatio) };
  const zeta = params.dampingRatio;
  const omega = (2 * Math.PI) / (response * 1000);
  const x0 = Number.isFinite(displacement) ? displacement : 0;
  const v0 = Number.isFinite(velocity) ? velocity : 0;

  if (Math.abs(zeta - 1) < 1e-6) {
    const slope = v0 + omega * x0;
    return {
      params,
      position: (t) => Math.exp(-omega * t) * (x0 + slope * t),
      velocity: (t) => Math.exp(-omega * t) * (slope - omega * (x0 + slope * t)),
    };
  }
  if (zeta < 1) {
    const decay = zeta * omega;
    const ringing = omega * Math.sqrt(1 - zeta * zeta);
    const sine = (v0 + decay * x0) / ringing;
    return {
      params,
      position: (t) => Math.exp(-decay * t) * (x0 * Math.cos(ringing * t) + sine * Math.sin(ringing * t)),
      velocity: (t) => {
        const c = Math.cos(ringing * t);
        const s = Math.sin(ringing * t);
        return Math.exp(-decay * t) * ((sine * ringing - decay * x0) * c - (x0 * ringing + decay * sine) * s);
      },
    };
  }
  const spread = omega * Math.sqrt(zeta * zeta - 1);
  const slow = -zeta * omega + spread;
  const fast = -zeta * omega - spread;
  const fastPart = (v0 - slow * x0) / (fast - slow);
  const slowPart = x0 - fastPart;
  return {
    params,
    position: (t) => slowPart * Math.exp(slow * t) + fastPart * Math.exp(fast * t),
    velocity: (t) => slowPart * slow * Math.exp(slow * t) + fastPart * fast * Math.exp(fast * t),
  };
}

/** Converts stiffness, damping and mass (framer-motion's numbers) to a response and a damping ratio. */
export function springParamsOf({ stiffness, damping, mass = 1 }: PhysicalSpring): SpringParams {
  const omega = Math.sqrt(stiffness / mass);
  return { response: (2 * Math.PI) / omega, dampingRatio: damping / (2 * Math.sqrt(stiffness * mass)) };
}

/**
 * framer-motion's visual-duration spring as stiffness and damping, the way ACC's drag spring derives them: the
 * period is `visualDuration × 1.2`, and the damping ratio is `1 - bounce`, kept between 0.05 and 1.
 */
export function springOfVisualDuration(visualDuration: number, bounce: number): { stiffness: number; damping: number } {
  const root = (2 * Math.PI) / (visualDuration * 1.2);
  const stiffness = root * root;
  return { stiffness, damping: 2 * Math.min(1, Math.max(0.05, 1 - bounce)) * Math.sqrt(stiffness) };
}

/**
 * Continues a spring that is interrupted `elapsed` ms in, toward a target `targetShift` px away from the old one,
 * with new params if given. The new spring starts where the old one is and keeps its current velocity, so a retarget
 * never jumps in place or in speed.
 */
export function interruptSpring(spring: Spring, elapsed: number, targetShift = 0, params: SpringParams = spring.params): Spring {
  return solveSpring(params.response, params.dampingRatio, spring.position(elapsed) - targetShift, spring.velocity(elapsed));
}

/**
 * One exact step of a spring toward `target`: the position and velocity `dt` ms later. Use it in a frame loop in
 * place of an Euler integrator; it is stable at any frame time, so no substeps and no clamp are needed.
 */
export function stepSpring(position: number, velocity: number, target: number, dt: number, params: SpringParams): [number, number] {
  const spring = solveSpring(params.response, params.dampingRatio, position - target, velocity);
  const t = Math.max(0, dt);
  return [target + spring.position(t), spring.velocity(t)];
}

/**
 * The first time, in ms, the spring is within `position` px of rest and slower than `velocity` px/ms. Checking both
 * skips the moments a bouncing spring crosses its target at speed. Returns `limit` when it never settles by then.
 */
export function settleTime(spring: Spring, { position = 0.5, velocity = 0.02, step = 1, limit = 10_000 } = {}): number {
  for (let t = 0; t <= limit; t += step) {
    if (Math.abs(spring.position(t)) <= position && Math.abs(spring.velocity(t)) <= velocity) return t;
  }
  return limit;
}

// ── ACC presets ───────────────────────────────────────────────────────────────────────────────────────────────

/**
 * ACC's compositor spring: critically damped (stiffness 600, mass 1, so ω = √600 rad/s), sampled to 24 keyframes over
 * 320ms and played with linear easing on the compositor. Progress is 0.55 at 75ms, 0.88 at 150ms, 0.995 at 300ms.
 * The key metrics reorder, the connected columns, FlipGroup, Compare's swap turn and the segmented track run on it.
 */
export const ACC_COMPOSITOR_SPRING = { stiffness: 600, mass: 1, ms: 320, steps: 24 } as const;

const COMPOSITOR_OMEGA = Math.sqrt(ACC_COMPOSITOR_SPRING.stiffness / ACC_COMPOSITOR_SPRING.mass);

/** The compositor spring's progress from 0 to 1 after `ms` (ACC's `springPositionAt`): `1 - (1 + t)e^-t`, t = ms × ω / 1000. */
export function compositorSpringAt(ms: number): number {
  const t = (ms / 1000) * COMPOSITOR_OMEGA;
  return 1 - (1 + t) * Math.exp(-t);
}

/** ACC's other springs, as shipped. Physical ones go to framer-motion as they are; `springParamsOf` reads them here. */
export const ACC_SPRINGS = {
  /** The settings panel and edge sheet: 0.95 of critical, within 2px by about 300ms, at rest by about 360ms. */
  sheet: { stiffness: 320, damping: 34 },
  /** The illustration scene. */
  scene: { stiffness: 320, damping: 28.6 },
  /** Parts inside the illustration scene. */
  sceneParts: { stiffness: 380, damping: 31 },
  /** The conversation column narrowing beside an opening canvas (framer visual duration). */
  canvasMorph: { visualDuration: 0.3, bounce: 0 },
  /** the `snappy` spring, the drag lean's spring (framer visual duration). */
  dragSnappy: { visualDuration: 0.18, bounce: 0.08 },
} as const;

export interface SpringFramesOptions {
  /** Keyframe count minus one. Defaults to the compositor spring's 24. */
  steps?: number;
  /** The clip length the frames span, in ms. Defaults to 320. */
  duration?: number;
  /** Progress from 0 to 1 at a time in ms. Defaults to the compositor spring. */
  progressAt?: (ms: number) => number;
}

/**
 * Samples a spring into keyframes for the Web Animations API, played with `easing: 'linear'` over `duration`. `frame`
 * builds each keyframe from the progress (0 to 1, the last one forced to exactly 1); `offset` is added. The one
 * sampler behind every compositor glide, whatever property it moves (translate, opacity, rotate, scale).
 */
export function springFrames<T extends object>(frame: (progress: number, index: number) => T, options: SpringFramesOptions = {}): (T & { offset: number })[] {
  const steps = Math.max(1, Math.round(options.steps ?? ACC_COMPOSITOR_SPRING.steps));
  const duration = options.duration ?? ACC_COMPOSITOR_SPRING.ms;
  const at = options.progressAt ?? compositorSpringAt;
  return Array.from({ length: steps + 1 }, (_, index) => {
    const progress = index === steps ? 1 : at((index / steps) * duration);
    return { ...frame(progress, index), offset: index / steps };
  });
}

/** FlipGroup's numbers: the animation id a newer move cancels, and the distance below which nothing glides (px). */
export const ACC_FLIP = { id: 'acc-flip', threshold: 0.5 } as const;

/**
 * FLIP keyframes on the compositor spring: from `(dx, dy)` px away back to the element's place, `transform: none`
 * once both axes are under 0.01px. With `fade`, the element stays put and its opacity follows the same clock (a pill
 * whose words change with the order).
 */
export function flipFrames(dx: number, dy: number, options: { fade?: boolean } = {}): ({ offset: number } & ({ transform: string } | { opacity: number }))[] {
  return springFrames<{ transform: string } | { opacity: number }>((p) => {
    if (options.fade) return { opacity: p };
    const x = dx * (1 - p);
    const y = dy * (1 - p);
    return { transform: Math.abs(x) < 0.01 && Math.abs(y) < 0.01 ? 'none' : `translate(${x}px, ${y}px)` };
  });
}

/** Whether a FLIP move is long enough to glide: either axis at least `ACC_FLIP.threshold` px. */
export const flipMoves = (dx: number, dy: number): boolean => Math.abs(dx) >= ACC_FLIP.threshold || Math.abs(dy) >= ACC_FLIP.threshold;

/** The z-index for an item at `place` of `count` during a FLIP: earlier places pass over later ones. */
export const flipLayer = (place: number, count: number): number => count - place;
