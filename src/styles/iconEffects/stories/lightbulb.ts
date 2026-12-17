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

// `lightbulb` (Learnings): AN IDEA. The bulb holds, perfectly still. Five short rays light up round its head, fanning
// out from 12 o'clock to 9 and 3, and stay lit while the pointer stays; it goes off the way it came on. Material
// Symbols Rounded `lightbulb`, stroke about 5.8% of the box: the head is a circle about (49.5, 39.5), radius 25 at the
// stroke's centre, its ink out to about 29; the base's two bars sit below it.
// Selected (the font's fill: the bulb solid): the same rays, all outside the head's ink (`selected: true`).
import { line, type IconPt, type IconStoryEntry } from '../iconStrokes.ts';

/** The head's centre, and the rays' inner and outer radii: the inner cap's edge about 4% (0.8px) off the head's ink. */
const C: IconPt = [49.5, 39.5];
const R_IN = 34.5;
const R_OUT = 46;

/** A ray at `deg` (0 at 3 o'clock, -90 at 12), drawn outward from the head. */
const ray = (deg: number): IconPt[] => {
  const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  return line([C[0] + R_IN * c, C[1] + R_IN * s], [C[0] + R_OUT * c, C[1] + R_OUT * s]);
};

/**
 * One ray, `delay` ms after the first: it comes on over 240ms, drawn out from the head, and stays lit while the pointer
 * stays (`holds`). Slowed so it does not feel too quick: a 540ms arrival matched to sibling
 * stories.
 */
const beat = (deg: number, delay: number) => ({
  line: ray(deg),
  draw: [30 + delay, 270 + delay] as const,
});

export const story: IconStoryEntry = {
  means: 'a light bulb: it lights up',
  selected: true,
  holds: true,
  says: 'an idea: the bulb lights up',
  pen: 5.6,
  // 12 o'clock first, then the pairs either side of it, 135ms apart: all five are on by 540ms.
  extras: [beat(-90, 0), beat(-135, 135), beat(-45, 135), beat(180, 270), beat(0, 270)],
};
