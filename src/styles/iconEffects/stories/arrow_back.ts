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

// `arrow_back` (Back button, optical scale 1.08): THE ARROW GOES BACK. The arrow shifts
// to the left a little to show it is going left, instead of only drawing the horizontal line. Matches the
// `pointAct('arrow_back', 180, { opticalScale: 1.08 })` story from the Animated Icons library: dips right 1.2% of the
// box over 40ms, lunges left 12% of the box on screen (divided by optical scale 1.08 -> 11.11% in glyph space) by 200ms,
// holds 40ms, and springs home on a well-damped spring (2.2Hz, zeta 0.9) to exact rest held 20ms (600ms clock).
import {
  PHYSICS_STEP_MS,
  springEnvelope,
  springResponse,
  transformOf,
  type Spring,
} from '../iconPhysics.ts';
import type { IconStoryEntry } from '../iconStrokes.ts';

const POINT_DISTANCE = 12;
const OPTICAL_SCALE = 1.08;
const POINT_CLOCK = 600;
const REST_HOLD_MS = 20;
const HOME_SPRING: Spring = { freq: 2.2, zeta: 0.9 };
const WHOLE_REGION = 'polygon(-15% -15%, 115% -15%, 115% 115%, -15% 115%)';

const clamp01 = (u: number) => (u <= 0 ? 0 : u >= 1 ? 1 : u);
const smooth = (u: number) => {
  const v = clamp01(u);
  return v * v * (3 - 2 * v);
};
const easeInOut = (u: number) => (1 - Math.cos(Math.PI * clamp01(u))) / 2;
const easeSoft = (u: number) => {
  const v = clamp01(u);
  return 0.5 * easeInOut(v) + 0.5 * (1 - (1 - v) ** 2);
};

const r6 = (v: number) => Math.round(v * 1e6) / 1e6;

function buildArrowBackKeyframes(): Keyframe[] {
  const dist = -POINT_DISTANCE / OPTICAL_SCALE;
  const dip = -0.1 * dist;
  const e0 = Math.max(springEnvelope(HOME_SPRING, dist, 0, 0), 1e-6);
  const floor = Math.max(0.015 * e0, 0.01);
  let within = 0;
  while (within < 3000 && springEnvelope(HOME_SPRING, dist, 0, within / 1000) > floor) {
    within += PHYSICS_STEP_MS;
  }
  within = Math.max(120, within);

  const xAt = (ms: number): number => {
    if (ms <= 0) return 0;
    if (ms < 40) return dip * easeInOut(ms / 40);
    if (ms < 200) return dip + (dist - dip) * easeSoft((ms - 40) / 160);
    if (ms < 240) return dist;
    const t = ms - 240;
    if (t >= within) return 0;
    return springResponse(HOME_SPRING, dist, 0, t / 1000) * (1 - smooth((t - 0.7 * within) / (0.3 * within)));
  };

  const pinFrom = POINT_CLOCK - REST_HOLD_MS;
  const frames: Keyframe[] = [];
  for (let ms = 0; ms <= POINT_CLOCK; ms += PHYSICS_STEP_MS) {
    const rest = ms === 0 || ms >= pinFrom;
    frames.push({
      offset: r6(ms / POINT_CLOCK),
      transform: rest ? transformOf(0, 0, 0, '%') : transformOf(xAt(ms), 0, 0, '%'),
    });
  }
  return frames;
}

export const story: IconStoryEntry = {
  means: 'a back arrow: it takes you back, to the left',
  says: 'The arrow goes back',
  selected: true,
  duration: POINT_CLOCK,
  parts: [
    {
      id: 'whole',
      region: WHOLE_REGION,
      origin: '50% 50%',
      keyframes: buildArrowBackKeyframes(),
    },
  ],
};
