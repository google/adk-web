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

// Resistance past an edge. Travel of `x` px past the edge shows as `(1 - 1 / (x·c / d + 1))·d`: it starts at the
// finger's speed and approaches `d` without reaching it, like a scroll view pulled past its end.

/** The scroll view coefficient. */
export const RUBBER_BAND_COEFFICIENT = 0.55;

/**
 * How far something dragged `overshoot` px past an edge shows, resisting more the further it goes. 0 for no
 * overshoot, and 0 when `dimension` (the most it may ever show) is not positive.
 */
export function rubberBand(overshoot: number, dimension: number, coefficient = RUBBER_BAND_COEFFICIENT): number {
  if (!(overshoot > 0) || !(dimension > 0) || !(coefficient > 0)) return 0;
  return (1 - 1 / ((overshoot * coefficient) / dimension + 1)) * dimension;
}

/** The travel that shows as `shown` px: picks up a drag that starts inside the band where it is drawn, with no jump. */
export function rubberBandInverse(shown: number, dimension: number, coefficient = RUBBER_BAND_COEFFICIENT): number {
  if (!(shown > 0) || !(dimension > 0) || !(coefficient > 0)) return 0;
  const ratio = Math.min(shown / dimension, 1 - 1e-6);
  return ((1 / (1 - ratio) - 1) * dimension) / coefficient;
}

/**
 * How fast the shown distance moves per px of travel at `overshoot` (1 before the edge). Multiply a release velocity
 * by it so a spring that takes over inside the band starts at the speed the eye saw.
 */
export function rubberBandSlope(overshoot: number, dimension: number, coefficient = RUBBER_BAND_COEFFICIENT): number {
  if (!(overshoot > 0) || !(dimension > 0) || !(coefficient > 0)) return 1;
  const base = (overshoot * coefficient) / dimension + 1;
  return coefficient / (base * base);
}

/**
 * Keeps `value` between `min` and `max` with a rubber band past either end, so one call drags a thumb, a sheet or a
 * card along a track with resistance both ways. `dimension` is the most the band shows at each end.
 */
export function rubberClamp(value: number, min: number, max: number, dimension: number, coefficient = RUBBER_BAND_COEFFICIENT): number {
  if (value < min) return min - rubberBand(min - value, dimension, coefficient);
  if (value > max) return max + rubberBand(value - max, dimension, coefficient);
  return value;
}
