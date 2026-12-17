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

/**
 * The drop spring (very fluid and very smooth): a critically damped spring with a half-second response (Apple's smooth spring) that starts at the release's
 * speed. A card lifted whole lands itself on it (`ConnectedCards`' `landCard`). Its keyframes are sampled at 60Hz and end
 * once every channel rests within half a pixel, between 450ms (the lean, glow and corners settle) and 900ms.
 */

/** The spring's natural frequency, per s: a half-second response. */
export const DROP_OMEGA = (2 * Math.PI) / 0.5;
/** The keyframes' step, in s (60Hz). */
export const DROP_STEP_S = 1 / 60;
/** The shortest and the longest drop, in s. */
export const DROP_MIN_S = 0.45;
export const DROP_MAX_S = 0.9;
/** The fastest release the drop carries, in px/s: a flick past it lands no farther. */
export const DROP_MAX_SPEED = 2400;
/** How far back the release's speed reads the pointer, in ms, and the shortest sample it trusts. */
export const DROP_SPEED_WINDOW_MS = 100;
export const DROP_SPEED_MIN_MS = 16;

/** The drop spring's offset from rest after `t` s, from offset `x0` at speed `v0` (per s). */
export const dropOffset = (t: number, x0: number, v0: number): number => (x0 + (v0 + DROP_OMEGA * x0) * t) * Math.exp(-DROP_OMEGA * t);

/** Its speed then, per s. */
export const dropSpeed = (t: number, x0: number, v0: number): number => (v0 - DROP_OMEGA * (v0 + DROP_OMEGA * x0) * t) * Math.exp(-DROP_OMEGA * t);

/** How long a drop runs, in s: until every `[offset, speed]` channel rests within half a pixel, slower than 20px/s. */
export function dropSeconds(channels: readonly (readonly [number, number])[]): number {
  for (let t = DROP_MIN_S; t < DROP_MAX_S; t += DROP_STEP_S) {
    if (channels.every(([x0, v0]) => Math.abs(dropOffset(t, x0, v0)) < 0.5 && Math.abs(dropSpeed(t, x0, v0)) < 20)) return t;
  }
  return DROP_MAX_S;
}

/** A pointer position at a time (ms, an event's `timeStamp`). */
export interface TrailPoint {
  x: number;
  y: number;
  t: number;
}

/** Keeps a trail to the last `DROP_SPEED_WINDOW_MS` (and at least two points), newest last. */
export function pushTrail(trail: TrailPoint[], point: TrailPoint): void {
  trail.push(point);
  while (trail.length > 2 && point.t - trail[0].t > DROP_SPEED_WINDOW_MS) trail.shift();
}

/**
 * The pointer's speed at the release (px/s) from its last 100ms: from the oldest point of that window to `at`, the
 * pointer's last place. Still, or too short a sample, is none. Capped at `DROP_MAX_SPEED`.
 */
export function releaseSpeed(trail: readonly TrailPoint[], at: { x: number; y: number }, t: number): { vx: number; vy: number } {
  const first = trail.find((p) => t - p.t <= DROP_SPEED_WINDOW_MS);
  if (!first || t - first.t < DROP_SPEED_MIN_MS) return { vx: 0, vy: 0 };
  const per = 1000 / (t - first.t);
  const cap = (v: number) => Math.max(-DROP_MAX_SPEED, Math.min(DROP_MAX_SPEED, v));
  return { vx: cap((at.x - first.x) * per), vy: cap((at.y - first.y) * per) };
}
