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

// `search` (the Search row): LOOKING. The handle holds; the lens ring sweeps once round from the handle's joint.
// Clean-room SVG `search` (`src/styles/customIcons.tsx`): balanced lens at (45, 45), centre line r 25
// (20px stroke 6.4 -> inner 21.8, outer 28.2); tucked 45° handle from (62.68, 62.68) to its round cap at (80, 80).
//
// Selected (the designed art, `iconSelectedArt.ts`: the ring and handle at rest over the whole lens filled as one disc
// at 40% of the ink, `SELECTED_ART_TONE`; the lens centre (45, 45), the disc's edge on the ring's centre line):
// the same sweep, the glass coming with it. The handle holds; the ring sweeps round from the handle's joint and the lens
// fills behind it as a sector growing with the sweep: a second band round the lens centre, radius 10.0 and 20.0 wide,
// so its inner edge sits on the centre and its outer edge passes cleanly under the ring's band (17.5 to 32.5). Both run
// on one clock, so the sector's edge stays with the ring's tip, and nothing of the disc waits for the bloom. The bands
// do not widen over the bloom (`bloomWiden: 0`): they already reveal everything, and the sector's band would fold over
// the centre if widened.
import { SEARCH_ICON_GEOMETRY } from '../../customIcons.tsx';
import { arc, line, type IconStoryEntry } from '../iconStrokes.ts';

/** One clock for the ring and the lens's sector: matches `STORY_DRAW_WINDOW` (`[25, 530]`), so the two sweep as one. */
const SWEEP = [[0, 0], [25, 0], [530, 1]] as const;
const { cx, cy, r, halfStroke20, handleEnd } = SEARCH_ICON_GEOMETRY;
const HANDLE_START = Math.round((cx + (r + halfStroke20) * Math.SQRT1_2) * 10) / 10;
const HANDLE_END = Math.round((handleEnd + halfStroke20 + 0.5) * 10) / 10;
const HANDLE_SELECTED_END = Math.round((handleEnd + halfStroke20 + 1.5) * 10) / 10;
const SECTOR_R = Math.round(((r - halfStroke20 - 1.8) / 2) * 10) / 10;

export const story: IconStoryEntry = {
  means: 'a magnifying glass: it looks around',
  says: 'looking: the lens sweeps round',
  // The handle from just outside the ring's outer ink past its round end cap.
  hold: [{ line: line([HANDLE_START, HANDLE_START], [HANDLE_END, HANDLE_END]), band: 14 }],
  // All the way round and 8° past the start, so the end overlaps the start and the ring closes with no notch.
  redraw: [{ line: arc(cx, cy, r, 45, 413), band: 15 }],
  selected: {
    // The handle past its round end, so its antialiased cap holds too.
    hold: [{ line: line([HANDLE_START, HANDLE_START], [HANDLE_SELECTED_END, HANDLE_SELECTED_END]), band: 14 }],
    redraw: [
      { line: arc(cx, cy, r, 45, 413), band: 15, keys: SWEEP },
      { line: arc(cx, cy, SECTOR_R, 45, 413), band: SECTOR_R * 2, keys: SWEEP },
    ],
    bloomWiden: 0,
    // Its bands reveal all the art's ink when it completes: no clip from then on (the clip's seams shade solid ink).
    landAtComplete: true,
  },
};
