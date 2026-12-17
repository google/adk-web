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

// `trending_up` (the Manager's Eval trends): THE TREND CLIMBS. The line draws left to right, then the arrow head
// opens from its tip. Material Symbols Rounded `trending_up`, stroke about 5.8%.
//
// Selected (the designed art, `iconSelectedArt.ts`: the area under the line solid from x 25 to 75, down to a flat
// baseline at y 85, its top 1px under the line, between y 56.9 and 77): the trend climbs, the head opens, and the area
// under it fills in along its baseline, left to right, as the last stroke of the drawing (a band 31 tall reaching from
// y 55.5 to 86.5), so it does not pop in at the bloom.
import { line, type IconStoryEntry } from '../iconStrokes.ts';

export const story: IconStoryEntry = {
  means: 'a trend: the line climbs',
  says: 'the trend climbs',
  redraw: [
    { line: line([14, 75.5], [39, 50.5], [54.5, 66], [86.5, 34]), band: 15 },
    { line: line([88.5, 36], [64, 36]), band: 15 },
    { line: line([85.5, 33], [85.5, 57]), band: 15, start: 'with' },
  ],
  selected: {
    redraw: [
      // From 2 before the line's round end, so its antialiased cap is in when the line is drawn.
      { line: line([12, 77.5], [39, 50.5], [54.5, 66], [86.5, 34]), band: 15 },
      { line: line([88.5, 36], [64, 36]), band: 15 },
      { line: line([85.5, 33], [85.5, 57]), band: 15, start: 'with' },
      { line: line([23, 71], [77, 71]), band: 31 },
    ],
    // Its bands reveal all the art's ink when it completes: no clip from then on (the clip's seams shade solid ink).
    landAtComplete: true,
  },
};
