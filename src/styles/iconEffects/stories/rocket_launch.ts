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

// `rocket_launch` (Deployments): FIRE COMES OUT OF THE BODY.
// The rocket holds, pixel for pixel. Its flame (the teardrop at the lower left) is erased from the first frame. Then:
// 1. THE JET (20–210ms): three streaks start AT the nozzle (the base of the body on its axis, between the fins) and draw
//    outward along the axis toward the lower left, so the eye sees the fire leave the body: one on the axis, about 10px
//    long at 20px, and two shorter ones fanned 9° either side.
// 2. IT FLIES OFF (200–340ms): each streak's tail lets go of the nozzle and runs out along it to its far end (`retract`),
//    and dies.
// 3. A SECOND, SMALLER PULSE (300–500ms) leaves the nozzle the same way, so the thrust reads as continuing.
// 4. THE FLAME RETURNS (440–670ms): the glyph's own flame grows from its round end nearest the nozzle out to its tip,
//    slowly enough to see the direction (170ms), behind the pulse's tail (no streak ever lies on it once it is back),
//    and settles with one soft flicker.
// Its beats need 780ms, past the 450ms default clock (`duration`; the ceiling is 1500ms, `iconEffects.ts`).
//
// Material Symbols Rounded `rocket_launch`, stroke about 5.8% of the box. The flame's round end is a circle about
// (26.5, 73.5), radius 7, its tip about (16, 85); the rocket's axis runs x + y = 101.9. The NOZZLE, the tail's outer
// edge on the axis, is about (41, 61) on both forms (the edge y - x ≈ 20 outlined, 20.5 filled). The streaks start at
// (37, 64.9), 1.1px out along the axis, so their round caps reach back to 0.5px off the nozzle and stay 2% of the box
// (0.4px, over a device pixel of antialiasing) clear of the body's ink: the body never changes. The selected form
// (`FILL 1`, no art) fills the flame solid inside the same outline, so the same erase area and bands cover both forms
// (`selected: true`).
//
// The streaks use the reach (`ICON_FX_REACH`): they leave the box by up to 15% of it, and stay inside the row's pill in
// the collapsed rail, its tightest frame (a 32px round button about the box's centre: radius 80% of the box), with at
// least 0.5px to spare, caps included.
import { arc, line, path, type IconPt, type IconStoryEntry } from '../iconStrokes.ts';

/** Where every streak starts: on the axis, its cap just clear of the nozzle. */
const NOZZLE: IconPt = [37, 64.9];
/** A streak from the nozzle `len` (% of the box) out at `deg` (135 is the axis, down and to the left). */
const fromNozzle = (deg: number, len: number): IconPt[] => {
  const a = (deg * Math.PI) / 180;
  return line(NOZZLE, [NOZZLE[0] + len * Math.cos(a), NOZZLE[1] + len * Math.sin(a)]);
};

/** The flame waits for the jet and the pulse, grows out over 170ms, then one soft flicker, and settles at 670ms. */
const RETURN = [[0, 0], [440, 0], [610, 1], [640, 0.9], [670, 1]] as const;

export const story: IconStoryEntry = {
  means: 'a rocket: fire leaves its engine',
  says: 'fire comes out of the body',
  selected: true,
  duration: 780,
  // Only the flame's corner is erased: a polygon through the empty space between the flame and the rocket.
  erase: [line([5, 60], [30, 57], [43, 67], [41, 97], [3, 97])],
  redraw: [
    // Each side from the round end nearest the nozzle round to the tip, a little past it so the pointed tip's ink is in.
    // The two start 10° apart either side of the nozzle end (-45°) and overlap there, so no seam of two square starts
    // is left at the flame's top when the redraw completes.
    { line: path(arc(26.5, 73.5, 7, -55, 77.8), line([27.98, 80.34], [14, 85.5])), band: 12, keys: RETURN },
    { line: path(arc(26.5, 73.5, 7, -35, -171), line([19.59, 72.4], [15.5, 87])), band: 12, keys: RETURN },
    // The core, nozzle end to tip along the axis: narrower than the ring's inner edge, so on the outlined form it shows
    // only what the sides show; on the solid flame it fills the middle.
    { line: line([31.5, 68.5], [26.5, 73.5], [15, 85]), band: 8, keys: RETURN },
  ],
  // Its flame's bands reveal the flame whole when it settles (670ms) on both forms: no clip from then on, no bloom.
  landAtComplete: true,
  // The flame is gone from the first frame: the fire comes out of the body (no erase-in; its first frame keeps 92%).
  eraseIn: 0,
  pen: 5.6,
  extras: [
    // The jet: the axis streak (49.5% of the box, about 10px), then the two fanned ones, each drawn out from the body.
    { line: fromNozzle(135, 49.5), width: 6, draw: [20, 200], leave: [200, 340], how: 'retract' },
    { line: fromNozzle(126, 33), width: 4.5, draw: [45, 200], leave: [200, 320], how: 'retract' },
    { line: fromNozzle(144, 33), width: 4.5, draw: [60, 210], leave: [210, 330], how: 'retract' },
    // The second pulse: shorter and thinner, gone before the flame has grown past the place it runs through.
    { line: fromNozzle(135, 34), width: 4.5, draw: [300, 420], leave: [420, 500], how: 'retract' },
  ],
};
