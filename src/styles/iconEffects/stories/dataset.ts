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

// `dataset` (Datasets): DATA FILLS IN. The rounded square holds. Its four dots are erased and come back one by one in
// reading order (top left, top right, bottom left, bottom right), each opening from its own centre. Material Symbols
// Rounded `dataset`, stroke about 5.8% of the box: the dots are rounded squares about 13 across centred on
// (37.5 | 62.5, 37.5 | 62.5); the square's inside starts at 22.5 and ends at 77.5.
//
// Selected (the font's fill: a solid square with the four dots knocked out, at x | y 30.8 to 44.2 and 55.8 to 69.2):
// each dot is covered by two flat-ended halves meeting at its centre, so the square is solid; in the same order and at
// the same times the halves un-draw outward, so each dot opens from its own centre, as on the outlined square.
import { line, type IconCover, type IconPt, type IconStroke, type IconStoryEntry } from '../iconStrokes.ts';

const DOTS: IconPt[] = [[37.5, 37.5], [62.5, 37.5], [37.5, 62.5], [62.5, 62.5]];
const FIRST = 65, STEP = 115, OPEN = 115;

/** One dot's two halves, from its centre out to each side at once, so it opens from the middle rather than wiping across. */
const dotStrokes = ([cx, cy]: IconPt, i: number): IconStroke[] => {
  const t = FIRST + STEP * i;
  const keys = [[0, 0], [t, 0], [t + OPEN, 1]] as const;
  return [{ line: line([cx, cy], [cx - 7, cy]), band: 15, keys }, { line: line([cx, cy], [cx + 7, cy]), band: 15, keys }];
};

/**
 * One dot's cover: two halves from its centre out to each side, 1.5 past the hole all round, un-drawn outward. Each half
 * starts 1 past the centre, so the two overlap there and no seam shows between them.
 */
const dotCovers = ([cx, cy]: IconPt, i: number): IconCover[] => {
  const t = 40 + 155 * i;
  return [-1, 1].map((d): IconCover => ({ line: line([cx - d, cy], [cx + d * 7.75, cy]), width: 15.5, cap: 'butt', how: 'cover', leave: [t, t + 150] }));
};

/** An erase area per dot, through the empty space round it (neighbouring areas stay 2 apart). */
const areaAround = ([cx, cy]: IconPt): IconPt[] => line([cx - 11.5, cy - 11.5], [cx + 11.5, cy - 11.5], [cx + 11.5, cy + 11.5], [cx - 11.5, cy + 11.5]);

export const story: IconStoryEntry = {
  means: 'a grid of data: its cells fill in',
  says: 'data fills in',
  erase: DOTS.map(areaAround),
  redraw: DOTS.flatMap(dotStrokes),
  // The first dot is never covered (C2, lane 6C review: a blank tile lost the object): the other three return in order.
  selected: { extras: DOTS.slice(1).flatMap((d, i) => dotCovers(d, i)) },
};
