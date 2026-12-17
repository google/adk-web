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

import { ACC_SLOT, slotDelay } from '../../ui/shared/motion.ts';

/**
 * The agent page's timeline: the title on step 0 (`accTitleItem`), then the content 30ms apart
 * from step 1. `sectionDelay(n)` is 30, 60, 90, 120ms for n = 0..3 and stays 120ms for every later block, so the last
 * block has settled by `ACC_ENTRANCE_MS` (120 + 260 = 380ms).
 */
export const ADK_CONTENT_DELAY = slotDelay(1);
export const sectionDelay = (n: number) => slotDelay(1 + Math.min(Math.max(0, n), ACC_SLOT.composer - 1));
