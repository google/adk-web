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

import { ACC_CANVAS_CARD_STROKE } from './elevation.ts';

/**
 * The expanded canvas card and the floating settings panel (Figma 1974:213071):
 * UI kit large-max (24px) corners and a 1px on-surface-low hairline that
 * takes no room, flat (see `ACC_CANVAS_CARD_STROKE`). Hosts add the bright
 * surface.
 */
export const ACC_CANVAS_CARD_CLASS = `rounded-large-max ${ACC_CANVAS_CARD_STROKE}`;
