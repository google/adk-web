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

// `home` (Overview): THE DOOR OPENS. An earlier version felt too
// complex (it erased the door and crawled a line up one post, over the arch and down the other: a path round a small
// detail that means nothing). Now one element, one motion, one direction: the house holds whole, door outline
// included; a solid door leaf in the glyph's ink closes the doorway (fading in over 100ms), stays a beat, then swings
// open on its hinge, the left post: it narrows toward the hinge over 450ms, easing out, until it is gone. Rest is the
// open doorway: the glyph as it is.
//
// The leaf is one wide flat-ended stroke laid from the latch side (right) to the hinge (left), un-drawn from its first
// point toward its last (`how: 'undraw'`), so its free edge moves to the hinge.
// Material Symbols Rounded `home` (`uniE88A`, opsz 20 / wght 320, stroke 5.83): outer house x 21.67 to 78.33, y 18.73
// to 83.33; the doorway posts run x 38.65 to 44.49 and 55.51 to 61.35, the lintel y 52.69 to 58.53, with an open
// threshold at y 83.33. The doorway opening inside is x 44.49 to 55.51, y 58.53 to 83.33. The leaf (x 42.5 to 57.5,
// y 56.5 to 83.3) fills the doorway flush with the floor line and tucks inside the posts' and lintel's centre lines.
//
// Selected (Material Symbols Rounded `home` FILL 1: a solid house with the doorway cut out as an open notch, x 42.82
// to 57.18, y 56.86 to 83.33): the same story, with the hinge side kept. The leaf (x 45.5 to 58.2, y 56.8 to 83.3,
// flat on the floor line) closes the doorway from the solid right wall to 2.7 units short of the left wall, so a hint
// of the doorway stays visible at the hinge and the house always reads as a house before the leaf swings open.
import { UI_OPTICAL_BALANCE } from '../../Icons.tsx';
import { line, type IconPt, type IconStoryEntry } from '../iconStrokes.ts';

/** Matches `UI_OPTICAL_BALANCE.home.scale` about `(50, 50)` so the door leaf registers with the balanced doorway. */
const S = UI_OPTICAL_BALANCE.home.scale;
const sc = (v: number) => Math.round((50 + (v - 50) * S) * 100) / 100;
const pt = (x: number, y: number): IconPt => [sc(x), sc(y)];
const sw = (w: number) => Math.round(w * S * 100) / 100;

/** In, a beat, open: the same beats on both forms (760ms clock, 620ms active). */
const BEATS = { enter: 'fade', draw: [20, 135], leave: [215, 640], how: 'undraw', cap: 'butt' } as const;

export const story: IconStoryEntry = {
  means: 'a house: its door opens (come in)',
  says: 'the door opens',
  duration: 760,
  extras: [{ line: line(pt(57.5, 69.9), pt(42.5, 69.9)), width: sw(26.8), ...BEATS }],
  selected: {
    duration: 760,
    // The leaf closes the doorway notch from the latch side to 2.7 short of the hinge wall (x 42.82), never erasing
    // the whole doorway (a wholly solid house without its door loses the object).
    extras: [{ line: line(pt(58.2, 70.05), pt(45.5, 70.05)), width: sw(26.5), ...BEATS }],
  },
};
