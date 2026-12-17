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

/**
 * The horizontal tabs and breadcrumb pills corner constant (the default).
 * Selects `medium` (12px) for the 36px strip pills
 * without shipping prototype Fine-tune sliders.
 */

/** The pills' height (`h-9`, 36px): the short side `smoothCornersFor` measures a step against. */
export const ACC_TAB_PILL_HEIGHT = 36;

const ACC_TAB_CORNER_PX = 12;

/** The tab pills' corner in px (baked default: 12px `medium`). */
export const useTabCornerPx = (): number => ACC_TAB_CORNER_PX;
