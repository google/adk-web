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

// `forum` (Playground: talk to the agent): SOMEONE IS TYPING. Both bubbles hold. Three typing dots appear one after
// another inside the front (upper left) bubble, stay while the pointer rests and, when it leaves, go the last first.
// Material Symbols Rounded `forum` (`uniE0BF`, opsz 20 / wght 320, stroke 5.83): the front bubble's inside runs
// x 18.14 to 63.91 and y 17.5 to 48.27 above its tail, so its optical centre is (41.0, 32.9). The three dots sit on
// y 33, spaced 13 apart (x 28, 41, 54), radius 4.5 (diameter 9), leaving 5.4 clear to the bubble's side walls, 4.0
// between dots, and 10.8 clear above and below.
//
// Selected (`SELECTED_ART.forum`: the front bubble filled solid): the same three dots, knocked out of the solid front
// bubble instead of drawn in it (ink on ink would not show). Each is a punch that opens from its own centre at the
// outlined dots' times and stays open while the pointer rests.
import { UI_OPTICAL_BALANCE } from '../../Icons.tsx';
import { disc, type IconExtra, type IconPunch, type IconStoryEntry } from '../iconStrokes.ts';

/** Matches `UI_OPTICAL_BALANCE.forum.scale` about `(50, 50)` so typing dots stay centred in the front bubble. */
const S = UI_OPTICAL_BALANCE.forum.scale;
const sc = (v: number) => Math.round((50 + (v - 50) * S) * 100) / 100;
const Y = sc(33);
const R = Math.round(4.5 * S * 100) / 100;
/**
 * The dots come one by one across 520ms (readable 155ms beat per dot, scaled with the
 * optically balanced front bubble) and STAY while the pointer stays (`holds`).
 */
const typingDot = (x: number, from: number): IconExtra => ({ line: disc(sc(x), Y, R), fill: true, draw: [from, from + 155] });
const typingHole = (x: number, from: number): IconPunch => ({ area: disc(sc(x), Y, R), open: [from, from + 155] });

export const story: IconStoryEntry = {
  means: 'a conversation: someone is typing back',
  says: 'someone is typing',
  pen: Math.round(5.8 * S * 100) / 100,
  holds: true,
  extras: [typingDot(28, 30), typingDot(41, 195), typingDot(54, 365)],
  selected: { holds: true, punches: [typingHole(28, 30), typingHole(41, 195), typingHole(54, 365)] },
};
