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

// Release velocity from pointer samples, and how far a throw travels. Times in ms, positions in px, velocities in px/ms.

export interface VelocityTrackerOptions {
  /** How far back samples count, in ms before the newest. Defaults to 70: long enough to read a fling, short enough to follow a late flick. */
  horizon?: number;
  /** How old the newest sample may be at `velocity(now)`, in ms, before the pointer counts as stopped (0). Defaults to 40. */
  staleAfter?: number;
  /** The largest speed it reports, in px/ms either way. Defaults to 8. */
  maxSpeed?: number;
  /** Samples kept. Defaults to 20, enough for the horizon at 240 Hz. */
  capacity?: number;
}

export interface VelocityTracker {
  /** Adds a sample: the pointer's position along one axis at `time` (an event's `timeStamp`). Older samples are ignored; a sample at the newest time replaces it. */
  add(time: number, position: number): void;
  /** The velocity at `now`, in px/ms, fitted to the samples inside the horizon. 0 with fewer than two, or when the newest is stale. */
  velocity(now: number): number;
  /** Forgets every sample, so the next gesture starts fresh. */
  reset(): void;
  /** How many samples it holds. */
  size(): number;
}

/**
 * The slope at `t = 0` of a least-squares fit of `positions` over `times` (times relative to the newest sample, so
 * the newest is 0). Four samples or more fit a parabola, which follows a flick at the end of a slow drag; fewer fit a
 * line, because three points fit a parabola exactly and one coarse sample can flip its end slope.
 */
function fittedSlope(times: Float64Array, positions: Float64Array, count: number): number {
  if (count < 2) return 0;
  let n = 0;
  let st = 0;
  let stt = 0;
  let sttt = 0;
  let stttt = 0;
  let sp = 0;
  let stp = 0;
  let sttp = 0;
  for (let i = 0; i < count; i++) {
    const t = times[i] ?? 0;
    const p = positions[i] ?? 0;
    n += 1;
    st += t;
    stt += t * t;
    sttt += t * t * t;
    stttt += t * t * t * t;
    sp += p;
    stp += t * p;
    sttp += t * t * p;
  }
  if (count >= 4) {
    // p = a + b·t + c·t²: the normal equations' determinant, and b's by Cramer's rule.
    const det = n * (stt * stttt - sttt * sttt) - st * (st * stttt - sttt * stt) + stt * (st * sttt - stt * stt);
    if (Math.abs(det) > 1e-9) {
      const detB = n * (stp * stttt - sttt * sttp) - sp * (st * stttt - sttt * stt) + stt * (st * sttp - stp * stt);
      return detB / det;
    }
  }
  const variance = stt - (st * st) / n;
  return variance > 1e-12 ? (stp - (st * sp) / n) / variance : 0;
}

/**
 * Measures a release velocity along one axis: `add(time, position)` on each move, `velocity(now)` on release. A
 * pointer that stopped before letting go reads 0. Samples live in a fixed ring, so moves allocate nothing. Track x
 * and y with one tracker each. The fit gives the same reading at 60, 120 and 240 Hz input.
 */
export function createVelocityTracker(options: VelocityTrackerOptions = {}): VelocityTracker {
  const horizon = options.horizon ?? 70;
  const staleAfter = options.staleAfter ?? 40;
  const maxSpeed = options.maxSpeed ?? 8;
  const capacity = Math.max(2, Math.floor(options.capacity ?? 20));
  const times = new Float64Array(capacity);
  const positions = new Float64Array(capacity);
  const windowTimes = new Float64Array(capacity);
  const windowPositions = new Float64Array(capacity);
  let count = 0;
  let newest = -1;

  return {
    add(time, position) {
      if (!Number.isFinite(time) || !Number.isFinite(position)) return;
      if (count > 0) {
        const last = times[newest] as number;
        if (time < last) return;
        // Coalesced events can share a timestamp: the latest position wins.
        if (time === last) {
          positions[newest] = position;
          return;
        }
      }
      newest = (newest + 1) % capacity;
      times[newest] = time;
      positions[newest] = position;
      count = Math.min(count + 1, capacity);
    },
    velocity(now) {
      if (count < 2) return 0;
      const newestTime = times[newest] as number;
      if (now - newestTime > staleAfter) return 0;
      let size = 0;
      for (let age = count - 1; age >= 0; age--) {
        const index = (newest - age + capacity) % capacity;
        const t = (times[index] as number) - newestTime;
        if (-t > horizon) continue;
        windowTimes[size] = t;
        windowPositions[size] = positions[index] as number;
        size++;
      }
      const slope = fittedSlope(windowTimes, windowPositions, size);
      return Math.max(-maxSpeed, Math.min(maxSpeed, slope));
    },
    reset() {
      count = 0;
      newest = -1;
    },
    size: () => count,
  };
}

/** Per-millisecond deceleration rates of a scroll view: `normal` (0.998) and `fast` (0.99). */
export const DECELERATION_RATE = { normal: 0.998, fast: 0.99 } as const;

/**
 * How far something thrown at `velocity` px/ms travels before it stops, slowing by `rate` each ms:
 * `velocity × rate / (1 - rate)`. A rate outside (0, 1) warns once and projects no travel.
 */
export function projectDistance(velocity: number, rate: number = DECELERATION_RATE.normal): number {
  if (!(rate > 0 && rate < 1)) {
    sdkWarn(`projectDistance needs a rate between 0 and 1 (like 0.998); got ${rate}.`);
    return 0;
  }
  if (!Number.isFinite(velocity)) return 0;
  return (velocity * rate) / (1 - rate);
}
