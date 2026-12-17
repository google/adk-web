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

// `account_tree` (Inspect: the agent's graph): FOLLOW THE GRAPH FROM ITS ROOT. The root box (top left) holds. The
// connector draws from the root to the upper right box, which opens round from where the connector meets it; then the
// branch drops from the connector, turns, and the lower box opens the same way: three beats, in the order a graph is read.
// Material Symbols Rounded `account_tree`, stroke about 5.8% of the box: boxes' centre lines x 13.75 to 31.25 (root)
// and 68.75 to 86.25, y 18.75 to 41.25 (top) and 58.75 to 81.25 (lower), corners about 3.5; the connector at y 30 from
// the root's outer edge (x 33.75); the branch at x 50, turning into y 70.
//
// Selected (the font's fill: the three boxes solid, x 10.8 to 34 and 66 to 89.2, y 15.8 to 44 and 56 to 84.2; the
// connector and the branch about 5.8 thick): the same three beats, but each box comes in as a solid, filling from
// where its edge comes in, the side the connector or the branch meets, across to its far side on one band as tall as
// the box (an outline's bands would leave its middle to pop in at the bloom, and two halves round a solid fold over
// themselves in its middle while they widen over the landing, opening holes).
import { UI_OPTICAL_BALANCE } from '../../Icons.tsx';
import { arc, line, path, type IconPt, type IconStroke, type IconStoryEntry } from '../iconStrokes.ts';

/** Matches `UI_OPTICAL_BALANCE.account_tree.scale` about `(50, 50)` so holds and redraw bands stay registered. */
const S = UI_OPTICAL_BALANCE.account_tree.scale;
const sc = (v: number) => Math.round((50 + (v - 50) * S) * 100) / 100;
const pt = (x: number, y: number): IconPt => [sc(x), sc(y)];
const sw = (w: number) => Math.round(w * S * 100) / 100;

const R = sw(3.5);
/** A box's two halves from the middle of its left side (where its edge comes in), top and bottom, meeting on the right. */
const boxHalves = (rawY0: number, rawY1: number): [IconPt[], IconPt[]] => {
  const x0 = sc(68.75), x1 = sc(86.25), y0 = sc(rawY0), y1 = sc(rawY1), my = (y0 + y1) / 2;
  return [
    path(line([x0, my], [x0, y0 + R]), arc(x0 + R, y0 + R, R, 180, 270), line([x0 + R, y0], [x1 - R, y0]), arc(x1 - R, y0 + R, R, 270, 360), line([x1, y0 + R], [x1, my])),
    path(line([x0, my], [x0, y1 - R]), arc(x0 + R, y1 - R, R, 180, 90), line([x0 + R, y1], [x1 - R, y1]), arc(x1 - R, y1 - R, R, 90, 0), line([x1, y1 - R], [x1, my])),
  ];
};
const [upperTop, upperBottom] = boxHalves(18.75, 41.25);
const [lowerTop, lowerBottom] = boxHalves(58.75, 81.25);

/**
 * A solid box (selected form, scaled from x 66.25–88.75) filling from its left side across: one band taller than the
 * box so its antialiased edges are in when the band arrives.
 */
const solidBox = (rawY0: number, rawY1: number, keys: IconStroke['keys']): IconStroke => {
  const y0 = sc(rawY0), y1 = sc(rawY1);
  return { line: line([sc(64.5), (y0 + y1) / 2], [sc(91), (y0 + y1) / 2]), band: Math.round((y1 - y0 + sw(4.5)) * 100) / 100, keys };
};

/** Each beat lands softly (eased out within its keys) across the 30–530ms window on the 680ms default clock. */
const CONNECT = [[0, 0], [30, 0], [155, 1]] as const;
const OPEN_UPPER = [[0, 0], [135, 0], [280, 1]] as const;
const BRANCH = [[0, 0], [270, 0], [395, 1]] as const;
const OPEN_LOWER = [[0, 0], [380, 0], [530, 1]] as const;

export const story: IconStoryEntry = {
  means: 'a graph: boxes joined from a root',
  says: 'the graph is followed from its root',
  // The root box's ink, up to its outer edge where the connector starts.
  holdAreas: [line(pt(8, 12), pt(33.75, 12), pt(33.75, 48), pt(8, 48))],
  redraw: [
    { line: line(pt(33.75, 30), pt(68.75, 30)), band: sw(6.5), keys: CONNECT },
    { line: upperTop, band: sw(11), keys: OPEN_UPPER },
    { line: upperBottom, band: sw(11), keys: OPEN_UPPER },
    { line: path(line(pt(50, 30), [sc(50), sc(70) - R]), arc(sc(50) + R, sc(70) - R, R, 180, 90), line([sc(50) + R, sc(70)], pt(68.75, 70))), band: sw(10), keys: BRANCH },
    { line: lowerTop, band: sw(11), keys: OPEN_LOWER },
    { line: lowerBottom, band: sw(11), keys: OPEN_LOWER },
  ],
  selected: {
    // The solid root box, past its outer edge where the connector starts.
    holdAreas: [line(pt(8, 12), pt(36, 12), pt(36, 48), pt(8, 48))],
    redraw: [
      { line: line(pt(36, 30), pt(66.25, 30)), band: sw(8), keys: CONNECT },
      solidBox(16.25, 43.75, OPEN_UPPER),
      { line: path(line(pt(50, 30), [sc(50), sc(70) - R]), arc(sc(50) + R, sc(70) - R, R, 180, 90), line([sc(50) + R, sc(70)], pt(66.25, 70))), band: sw(10), keys: BRANCH },
      solidBox(56.25, 83.75, OPEN_LOWER),
    ],
    // Its bands reveal all of the solid boxes when it completes: no clip from then on (the clip's seams shade solid ink).
    landAtComplete: true,
  },
};
