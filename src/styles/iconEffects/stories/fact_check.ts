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

// `fact_check` (Evaluations): CHECKED. The card holds; its three lines write left to right, top to bottom, then the
// check ticks last. Material Symbols Rounded `fact_check` (opsz 20 / wght 320): outer frame x 11.67 to 88.33, y 16.67
// to 83.33, inner wall x 17.5 to 82.5, y 22.5 to 77.5 (stroke 5.83, centre-line corner radius 4).
//
// Selected (the font's fill: a solid card with the lines and the check knocked out: line holes x 22.81 to 41.15,
// y 30.83 to 36.67, 47.08 to 52.92, 63.44 to 69.27; check hole x 52.4 to 76.03, y 41.74 to 59.98, centre line
// (55.2, 51.5) to (60.6, 56.8) to (73.1, 44.7)): covered, the card is solid; the covers un-draw left to right, top to
// bottom, then along the check, so the lines write and the check ticks last, as on the outlined card. The first line
// is never covered (a wholly blank card for about 130ms loses the object).
import { UI_OPTICAL_BALANCE } from '../../Icons.tsx';
import { line, roundRect, type IconCover, type IconPt, type IconStoryEntry } from '../iconStrokes.ts';

/** Matches `UI_OPTICAL_BALANCE.fact_check.scale` about `(50, 50)` so clip bands and covers stay registered. */
const S = UI_OPTICAL_BALANCE.fact_check.scale;
const sc = (v: number) => Math.round((50 + (v - 50) * S) * 100) / 100;
const pt = (x: number, y: number): IconPt => [sc(x), sc(y)];
const sw = (w: number) => Math.round(w * S * 100) / 100;

/** A cover over one knocked-out line or the check, un-drawn over `leave`. */
const cover = (pts: IconPt[], width: number, leave: readonly [number, number]): IconCover => ({ line: pts, width: sw(width), how: 'cover', leave });

export const story: IconStoryEntry = {
  means: 'a checklist: lines written, then checked off',
  says: 'lines written, then checked',
  hold: [{ line: roundRect(sc(14.5), sc(19.5), sc(85.5), sc(80.5), sw(4)), band: sw(14) }],
  redraw: [
    { line: line(pt(22.5, 33.75), pt(41.5, 33.75)), band: sw(11) },
    { line: line(pt(22.5, 50), pt(41.5, 50)), band: sw(11) },
    { line: line(pt(22.5, 66.35), pt(41.5, 66.35)), band: sw(11) },
    { line: line(pt(52, 49.5), pt(60.6, 57.6), pt(76.5, 42.5)), band: sw(14) },
  ],
  selected: {
    extras: [
      // The first line stays (the card reads as a list in every frame); the second and third write, then the check. The
      // lines' covers end flat past the holes' round ends (x 22.81 to 41.15), so a line shows as soon as it is written.
      { ...cover(line(pt(21.8, 50), pt(42.2, 50)), 9.25, [35, 195]), cap: 'butt' },
      { ...cover(line(pt(21.8, 66.35), pt(42.2, 66.35)), 9.25, [195, 355]), cap: 'butt' },
      cover(line(pt(55.2, 51.5), pt(60.6, 56.8), pt(73.1, 44.7)), 9.5, [355, 530]),
    ],
  },
};
