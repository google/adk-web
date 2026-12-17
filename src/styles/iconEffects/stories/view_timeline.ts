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

// `view_timeline` (Traces): SPANS RUN ONE AFTER ANOTHER. The icon represents a
// horizontal waterfall of traces. A trace is a waterfall of spans; each
// bar of the glyph is a span. The frame holds at full ink the whole time. The three bars are taken off (the 75ms
// erase-in, along each bar), then each span runs: it draws from its own left end to its right end, in the order the
// spans start in time, left to right: the low bar first (it starts earliest), then the middle one, which starts while
// the first still runs, then the top one. A one-shot that lands exactly on rest.
//
// Material Symbols Rounded `view_timeline` at 20px: a rounded frame, ink 16.7 to 83.3%, stroke 1.18px (5.9%), its inner
// edge 22.5 to 77.5%; three round-capped bars ~1.1px tall, staggered up to the right: the low one x 26.25 to 43.75
// about y 66.25, the middle x 41.25 to 58.75 about y 50, the top x 56.25 to 73.75 about y 33.75. The glyph's stagger
// runs from the lower left to the upper right, so time (left to right) climbs: the story follows the bars as drawn,
// low to high.
//
// Each bar's erase area is its own slot, 1 past its ink all round, so on the selected form (the glyph at rest over a
// tone tile, `iconSelectedArt.ts`) an empty slot shows in the tile until its span runs into it; the band, 1.5 past each
// end and 10 tall, takes the whole slot back. One telling for both forms (`selected: true`); it lands when the last span
// completes (`landAtComplete`: no bloom over the tile).
//
// Beats: each span runs 270ms, the next starts 140ms after the one before (still running): 20–290, 160–430, 300–570.
import { line, type IconPt, type IconStoryEntry } from '../iconStrokes.ts';

/** The spans in time order: [left x, right x, centre y] of each bar's ink, % of the box. */
const SPANS: readonly (readonly [number, number, number])[] = [[26.25, 43.75, 66.25], [41.25, 58.75, 50], [56.25, 73.75, 33.75]];
/** When each span starts (ms at pace 1, after the 75ms erase-in clears the waterfall); each runs 240ms. */
const STARTS = [75, 225, 375];
const RUN = 240;

const slot = ([x0, x1, y]: readonly [number, number, number]): IconPt[] => line([x0 - 1, y - 3.5], [x1 + 1, y - 3.5], [x1 + 1, y + 3.5], [x0 - 1, y + 3.5]);

export const story: IconStoryEntry = {
  means: 'a trace: spans run one after another',
  says: 'the spans run, one after another',
  selected: true,
  duration: 720,
  landAtComplete: true,
  erase: SPANS.map(slot),
  redraw: SPANS.map(([x0, x1, y], i) => ({
    line: line([x0 - 1.5, y], [x1 + 1.5, y]),
    band: 10,
    keys: [[0, 0], [STARTS[i], 0], [STARTS[i] + RUN, 1]] as const,
  })),
};
