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

// `monitoring` (Monitoring; the Manager's Production health): A CHART COMES ALIVE. The bars rise from the baseline,
// left to right, then the trend line draws left to right. Material Symbols Rounded `monitoring` at scale 1.2, stroke
// about 7%.
//
// Selected (the designed art, `iconSelectedArt.ts`: the bars widened into solid columns, 1px apart, their tops following
// the trend line 1px under it, so a column reaches higher on the side where the line is higher): the same chart. The
// columns rise from the baseline, left to right, to the lowest point of their sloped tops; then the line draws left to
// right on a band wide enough (about 29 of the box, measured upright) to take in, as it passes, the line itself and the
// columns' sloped tops under it: the tops meet the line as it is drawn. The line's foot is `monitoringLineFoot`
// (shared with the art); the band's centre runs 4.6 under it.
import { DIAGONAL_PX_GAP, MONITORING_COLUMNS, monitoringLineFoot } from '../iconSelectedArt.ts';
import { line, type IconStoryEntry } from '../iconStrokes.ts';

/** A column's lowest top (its sloped top 1px under the line, at its lower end). */
const lowestTop = ([x0, x1]: readonly [number, number]) => Math.max(monitoringLineFoot(x0), monitoringLineFoot(x1)) + DIAGONAL_PX_GAP;
const shifted = (x: number) => monitoringLineFoot(x) + 4.6;

export const story: IconStoryEntry = {
  means: 'a chart: bars rise and a line is plotted',
  says: 'the bars rise, the line draws',
  redraw: [
    { line: line([18.5, 85.5], [18.5, 72.5]), band: 17 },
    { line: line([34, 85.5], [34, 54]), band: 17, start: 'with', lag: 8 },
    { line: line([49.5, 85.5], [49.5, 66.5]), band: 17, start: 'with', lag: 8 },
    { line: line([65.5, 85.5], [65.5, 57.5]), band: 17, start: 'with', lag: 8 },
    { line: line([81.5, 85.5], [81.5, 45.5]), band: 17, start: 'with', lag: 8 },
    { line: line([16, 56], [38.8, 33.3], [56, 49.9], [84, 22]), band: 17 },
  ],
  selected: {
    redraw: [
      ...MONITORING_COLUMNS.map(([x0, x1], i) => ({
        line: line([(x0 + x1) / 2, 86], [(x0 + x1) / 2, lowestTop([x0, x1])]), band: 12.5,
        ...(i ? { start: 'with' as const, lag: 8 } : {}),
      })),
      // 22.5 wide (31.8 upright): 1.4 of margin past the line's top edge, so its antialiasing is in when it is drawn.
      { line: line([10, shifted(10)], [38, shifted(38)], [56, shifted(56)], [90, shifted(90)]), band: 22.5 },
    ],
    // Its bands reveal all the art's ink when it completes: no clip from then on (the clip's seams shade solid ink).
    landAtComplete: true,
  },
};
