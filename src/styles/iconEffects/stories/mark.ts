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

// The account avatar (`ICON_FX_MARK`): its single-token account ring (`Avatar gRing`: radius 45 to 50% of the box) is drawn once
// round from 12 o'clock, clockwise, while the face (the middle 80%) holds.
import { arc, disc, type IconStoryEntry } from '../iconStrokes.ts';

export const story: IconStoryEntry = {
  means: 'the account: the person, ringed by their mark',
  says: 'the ring is drawn round',
  holdAreas: [disc(50, 50, 42.5)],
  // Once round and 8° past 12 o'clock, so the end overlaps the start and the ring closes with no notch.
  redraw: [{ line: arc(50, 50, 48, -90, 278), band: 12 }],
};
