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

// `terminal` (the top bar's Terminal toggle): PROMPT READY, CURSOR BLINKING. The terminal window frame and title bar
// hold at full ink in every frame. Inside it, the prompt chevron `>` writes down-right to its vertex and back
// down-left, then the underscore cursor `_` lights beside it, blinks once in place, and settles ready for input.
//
// Material Symbols Rounded `terminal` (`uniEB8E`, opsz 20 / wght 320, optical scale 1): a window frame with a solid
// title bar, outer ink x 11.67 to 88.33, y 21.67 to 78.33, inner screen wall x 17.5 to 82.5, y 35 to 72.5 (title bar
// y 21.67 to 35); inside on the left, the 45° prompt chevron `>` (ink x 28.23 to 42.48, y 42.29 to 65.16, vertex
// centre (39.5, 53.7)); beside its foot, the cursor bar `_` (ink x 50.83 to 74.17, y 60.83 to 66.67, centre (62.5,
// 63.75)). At selected weight (`wght` 520, stroke-only fallback because MSR `terminal` has no filled form), the inner
// wall sits at 17.88 to 82.12 x 35.38 to 72.12, chevron at 27.4 to 43.22 x 41.46 to 65.99, cursor at 50 to 75 x 60 to
// 67.5: the same interior erase rectangle and redraw bands cover both weights cleanly (`selected: true`).
//
// One interior erase area (x 23.5 to 77.5, y 38.5 to 69.5, clear of the title bar and inner frame wall at both
// weights) takes `>` and `_` off smoothly over the 75ms erase-in while the window frame and title bar hold
// pixel-for-pixel. `>` draws along its two arms (55 to 235ms), then `_` reveals across its height as a whole bar
// (235 to 295ms), holds, blinks off (405 to 460ms) and back on (525 to 600ms), landing at completion
// (`landAtComplete`) on a 720ms clock.
import { UI_OPTICAL_BALANCE } from '../../Icons.tsx';
import { line, type IconPt, type IconStoryEntry } from '../iconStrokes.ts';

/** Matches `UI_OPTICAL_BALANCE.terminal.scale` about `(50, 50)` so the erase box and bands stay registered. */
const S = UI_OPTICAL_BALANCE.terminal.scale;
const sc = (v: number) => Math.round((50 + (v - 50) * S) * 100) / 100;
const pt = (x: number, y: number): IconPt => [sc(x), sc(y)];
const sw = (w: number) => Math.round(w * S * 100) / 100;

/** The interior screen region around `>` and `_`, clear of the title bar and inner wall at both weights. */
const SCREEN_INTERIOR: IconPt[] = line(pt(23.5, 38.5), pt(77.5, 38.5), pt(77.5, 69.5), pt(23.5, 69.5));

export const story: IconStoryEntry = {
  means: 'a terminal: its prompt comes up and the cursor blinks ready',
  says: 'prompt writes, cursor blinks ready',
  selected: true,
  duration: 720,
  landAtComplete: true,
  erase: [SCREEN_INTERIOR],
  redraw: [
    {
      line: line(pt(28, 42.1), pt(39.5, 53.7), pt(28, 65.3)),
      band: sw(11),
      keys: [[0, 0], [55, 0], [235, 1]],
    },
    {
      // Vertical sweep across the cursor bar so `_` lights and blinks whole rather than wiping sideways.
      line: line(pt(62.5, 58.8), pt(62.5, 68.7)),
      band: sw(27),
      keys: [[0, 0], [235, 0], [295, 1], [405, 1], [460, 0], [525, 0], [600, 1]],
    },
  ],
};
