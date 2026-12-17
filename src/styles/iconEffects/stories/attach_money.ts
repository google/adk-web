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

// `attach_money` (Cost & budgets): THE SIGN IS WRITTEN BY HAND. The sign is taken away along its own strokes over the
// first 75ms, just ahead of the pen (the engine's erase-in: the glyph is never blank in one frame); the S draws from
// its upper right end round to its lower left end, then the vertical bar's two stubs tick in, top then bottom, each
// drawn downward as one pen stroke through the S would be. Material Symbols Rounded `attach_money` (`uniE227`, opsz 20
// / wght 320, stroke 5.83% of the box): the S's centre line runs from about (63.5, 31.3) over its top at (53, 26.3),
// down its left side at x 40.8, across the spine through (52, 48), round its lower bowl at x 66.2 and its bottom at
// (53, 73.1) to its lower left end about (39, 64.5); the stubs sit at x 52.8, ink y 15.8 to 23.9 and 76.0 to 84.2.
//
// Selected (the designed art: a solid coin, radius 35 about the centre, with the sign knocked out, the font's sign
// scaled 0.62 and moved, its strokes about 5.6 wide; the glyph itself hidden): the stubs and the S's upper end, to the
// top of its bowl, are never covered, so the coin always carries the start of the sign (a blank coin lost the object).
// The rest of the S is covered at the first frame; its cover un-draws from there round to the S's lower left end, so
// the sign is written on by hand, as on the outlined glyph. The cover follows the outlined S's centre line taken
// through the art's own scaling.
import { line, type IconCover, type IconPt, type IconStoryEntry } from '../iconStrokes.ts';

/** The S's centre line, ends a little past the round caps (the outlined telling's line). */
const S: IconPt[] = line(
  [66, 33], [63.5, 31.3], [60, 29], [56.5, 27.1], [53, 26.3], [49.5, 26.6], [45, 28.6], [42.3, 31.3], [40.8, 35],
  [40.8, 39], [42.5, 42.5], [46, 45.3], [52, 48], [57.5, 50.2], [61.5, 52.5], [64.5, 55.5], [66, 59], [66.2, 63],
  [65.3, 67], [62.5, 70], [59, 72.2], [55, 73.1], [52, 73], [48, 72], [44.5, 70.6], [41.5, 68], [39, 64.5], [37.5, 62],
);
/** The art's scaling of the sign (`iconSelectedArt.ts`: 0.62 about (52.96, 50), then 2.96 to the left). */
const onCoin = ([x, y]: IconPt): IconPt => [Math.round((52.96 + (x - 52.96) * 0.62 - 2.96) * 100) / 100, Math.round((50 + (y - 50) * 0.62) * 100) / 100];
/** The sign's knocked-out strokes are about 5.6 wide: covers 8.6 wide, 1.5 past them on each side. */
const W = 8.6;
const coinCover = (pts: IconPt[], leave: readonly [number, number], cap?: 'butt'): IconCover => ({ line: pts.map(onCoin), width: W, how: 'cover', leave, ...(cap ? { cap } : {}) });

export const story: IconStoryEntry = {
  means: 'money: the dollar sign is written',
  says: 'the sign is written by hand',
  redraw: [
    {
      // Each end runs a little past the round cap, into empty space, so the cap's ink is in.
      line: line(
        [66, 33], [63.5, 31.3], [60, 29], [56.5, 27.1], [53, 26.3], [49.5, 26.6], [45, 28.6], [42.3, 31.3], [40.8, 35],
        [40.8, 39], [42.5, 42.5], [46, 45.3], [52, 48], [57.5, 50.2], [61.5, 52.5], [64.5, 55.5], [66, 59], [66.2, 63],
        [65.3, 67], [62.5, 70], [59, 72.2], [55, 73.1], [52, 73], [48, 72], [44.5, 70.6], [41.5, 68], [39, 64.5], [37.5, 62],
      ),
      band: 11,
      keys: [[0, 0], [25, 0], [385, 1]],
    },
    { line: line([52.8, 14], [52.8, 24]), band: 10, keys: [[0, 0], [375, 0], [455, 1]] },
    { line: line([52.8, 75], [52.8, 86]), band: 10, keys: [[0, 0], [450, 0], [530, 1]] },
  ],
  selected: {
    extras: [
      // The stubs and the S's upper end, to the top of its bowl, are never covered (C2, lane 6C review: a blank coin lost
      // the object): the coin always carries the start of the sign, and the S is written on from there by hand. The
      // cover's round start reaches back over the S by its half-width, so the visible part ends at about S[5].
      coinCover(S.slice(6), [35, 510]),
    ],
  },
};
