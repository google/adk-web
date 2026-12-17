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
 * The section header gap constant (the default).
 * Bakes `sectionGap = 16` (16px, UI kit spacing l)
 * directly into every `ACC_SECTION` / `ACC_SECTION_BODY` owner without shipping prototype Fine-tune sliders.
 */

/** The UI kit spacing ramp, xs .. xxxl (ui-design SKILL.md "Spacing"): even steps, 4px apart. */
export const ACC_SPACING_RAMP = [4, 8, 12, 16, 20, 24, 28] as const;

export const ACC_SECTION_GAP_DEFAULT = 16;
export const ACC_SECTION_GAP_VAR = '--acc-section-gap';
