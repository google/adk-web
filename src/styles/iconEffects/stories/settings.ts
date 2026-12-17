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

// `settings` (Settings): THE GEAR TURNS. A gear's own action is to turn, so the whole gear turns, clockwise,
// in place about its centre (`turn`), on both forms (outlined, and the font's fill). Nothing is redrawn and nothing is
// added; it does not travel or change size.
// Tuned down so it does not spin too fast or too far: optically balanced with Extensions (`widgets`) and sibling
// stories in both speed (860ms clock, 774ms active turn) and visual movement: three-eighths of a turn (135°, three
// tooth pitches of the clean-room eight-lobe precision gear in `customIcons.tsx`, landing on its own picture) slowing
// smoothly to rest.
//
// Clean-room `settings` (`src/styles/customIcons.tsx`): eight smooth lobes, exact 8-fold rotational symmetry about
// (50, 50) on both outlined and filled forms, so it turns cleanly about the box's centre.
import type { IconStoryEntry } from '../iconStrokes.ts';

export const story: IconStoryEntry = {
  means: 'a gear: it turns',
  says: 'the gear turns',
  selected: true,
  duration: 860,
  turn: { by: 0.375, about: [50, 50], window: [0, 774], cruise: 0.45 },
};
