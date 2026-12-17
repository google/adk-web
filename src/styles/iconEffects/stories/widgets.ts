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

// `widgets` (Extensions): THE ODD BLOCK TURNS AND KNOCKS ITS NEIGHBOURS. The top right square
// rotates and bounces a little, and the other squares answer it as a physical interaction. (It replaces "a piece is added", which only drew the diamond's
// outline.) The glyph is four blocks: three upright in an L and the fourth, top right, turned into a diamond. The
// diamond is flicked a half turn about its centre (balanced in
// speed and optical movement with `settings`) and caught by a damped spring: it runs past, swings back and settles; as
// corners come round they knock the two blocks beside it (~1.36px, counter-turning ~14°, like meshed gears: the
// `geared` variant), recoiling ~0.72px to keep the icon's centre in place, and pass the knock to the diagonal block
// 55ms later at 0.66 strength (~10° turn). Every block returns on its own spring (~950ms clock).
//
// The motion is data: `widgetsMotion.ts` (the model, the pieces' regions and origins, measured at 20px) on
// `iconPhysics.ts` (springs, impulses, sampling every 10ms, trimmed to exact rest and held 20ms). Each piece is a
// `part`: one copy of the glyph clipped to the piece's region through the gaps, turning about its ink centre and
// shifting at most 0.7px. The regions hold for a 20px glyph (the panel's size).
import type { IconStoryEntry } from '../iconStrokes.ts';
import { WIDGETS_PART_IDS, widgetsMotion } from '../widgetsMotion.ts';

const MOTION = widgetsMotion('geared');

export const story: IconStoryEntry = {
  means: 'a set of blocks: the odd one turns and knocks its neighbours',
  says: 'the odd block turns and settles',
  selected: true,
  duration: MOTION.clockMs,
  parts: WIDGETS_PART_IDS.map((id) => ({ id, region: MOTION.parts[id].part.region, origin: MOTION.parts[id].part.origin, keyframes: MOTION.parts[id].keyframes })),
};
