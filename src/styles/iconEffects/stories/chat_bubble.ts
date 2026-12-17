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

// `chat_bubble` (Traces: what happened in a session, recorded): A MESSAGE IS WRITTEN DOWN. The bubble holds. Three short
// lines of text write themselves inside it, left to right, top to bottom, the last one shorter; they stay while the
// pointer rests and, when it leaves, unwrite last line first. Material Symbols Rounded `chat_bubble`
// (`uniE0CA`, opsz 20 / wght 320, stroke 5.83): the bubble's inside runs x 17.5 to 82.5, y 17.5 to 67.5 (centre 50,
// 42.5). The lines sit about that centre, left-aligned, with their round caps 10 clear of the inside on every side.
//
// Selected (the designed art: the bubble solid via Material Symbols Rounded `CHAT_BUBBLE_INNER`, three 1px lines of
// text knocked out, `CHAT_BUBBLE_LINES`): the lines are covered, so the bubble is solid; the covers un-draw left to
// right, top to bottom, at the outlined lines' times, so the message is written down, and it ends on its rest form,
// the lines shown (the outlined telling removes its lines).
import { UI_OPTICAL_BALANCE } from '../../Icons.tsx';
import { CHAT_BUBBLE_LINES } from '../iconSelectedArt.ts';
import { line, type IconCover, type IconExtra, type IconStoryEntry } from '../iconStrokes.ts';

/** Matches `UI_OPTICAL_BALANCE.chat_bubble.scale` about `(50, 50)` so lines and covers stay centred in the bubble. */
const S = UI_OPTICAL_BALANCE.chat_bubble.scale;
const sc = (v: number) => Math.round((50 + (v - 50) * S) * 100) / 100;
const sw = (w: number) => Math.round(w * S * 100) / 100;

/** The covers' un-draw windows on the 680ms selected telling. */
const WRITE: readonly (readonly [number, number])[] = [[35, 195], [190, 350], [345, 505]];
/** A knocked-out line under a cover scaled with the bubble (`CHAT_BUBBLE_LINES` is already scaled). */
const lineCover = ([x0, x1, y]: readonly [number, number, number], i: number): IconCover => ({ line: line([x0, y], [x1, y]), width: sw(8), how: 'cover', leave: WRITE[i] });

/**
 * The lines write calmly across 520ms and STAY while the pointer stays (`holds`).
 * When the pointer leaves, the writing runs backward, last line first.
 */
const X0 = sc(31);
const textLine = (y: number, x1: number, draw: readonly [number, number]): IconExtra => ({ line: line([X0, sc(y)], [sc(x1), sc(y)]), draw });

export const story: IconStoryEntry = {
  means: 'a message: text is written into it',
  says: 'a message is written down',
  pen: sw(5.8),
  // On the outlined form the message is written and stays; the selected telling (the art's own lines) ends on its rest.
  holds: true,
  extras: [textLine(31, 69, [25, 200]), textLine(42.5, 69, [190, 365]), textLine(54, 54, [355, 520])],
  selected: { extras: CHAT_BUBBLE_LINES.map(lineCover) },
};
