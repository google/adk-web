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

// `notifications` (the Manager's Alerts): IT RINGS. The bell holds, perfectly still. A pair of sound arcs draws at its
// upper left and upper right, outside the dome and curving round it, then a larger pair beyond them; both stay while
// the pointer stays: the sound travels outward. Material Symbols Rounded `notifications` (`uniE7F4`, opsz 20 /
// wght 320, stroke 5.83): the dome is a semicircle about (50, 44.7), inner radius 18.14 and outer ink out to 24.0;
// its sides run straight down from y 44.7 to the lip at y 71.3, with a detached clapper below (y 82.1 to 89.0).
// Selected (the font's fill: the bell solid): the same sound arcs, all outside the dome's ink (`selected: true`).
import { arc, mirror, type IconPt, type IconStoryEntry } from '../iconStrokes.ts';

/** The dome's centre: every arc is concentric with it. */
const CX = 50, CY = 44.7;

/** A right-hand arc of radius `r` from `from` to `to` degrees (drawn downward, away from the knob), and its mirror. */
const pair = (r: number, from: number, to: number): [IconPt[], IconPt[]] => {
  const right = arc(CX, CY, r, from, to);
  return [right, mirror(right)];
};

/** Inner pair: about 5.1% (~1px) clear of the wider dome's ink (r 24.0). Outer pair: spaced cleanly inside the box. */
const [innerR, innerL] = pair(32, -62, -16);
const [outerR, outerL] = pair(42.5, -57, -18);

/**
 * The inner pair draws, then the outer, and both STAY, ringing, while the pointer stays (`holds`: hover is a
 * state); when it leaves, the sound dies back the way it came, the outer pair first.
 */
const INNER = { draw: [25, 285] } as const;
const OUTER = { draw: [215, 520] } as const;

export const story: IconStoryEntry = {
  means: 'a bell: it rings',
  selected: true,
  holds: true,
  says: 'it rings',
  pen: 5.8,
  extras: [
    { line: innerR, ...INNER },
    { line: innerL, ...INNER },
    { line: outerR, ...OUTER },
    { line: outerL, ...OUTER },
  ],
};
