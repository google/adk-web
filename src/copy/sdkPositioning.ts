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

// ACC UI SDK, positioning lane: the gallery demo's strings. Positioning announces nothing, so core takes no messages.

export const SDK_DEMO_POSITION_TITLE = 'Positioning';
export const SDK_DEMO_POSITION_PRESETS = {
  hover: 'Hover card',
  menu: 'Menu',
  tooltip: 'Tooltip',
  custom: 'Any side',
} as const;
export const SDK_DEMO_POSITION_PRESET_GROUP = 'Placement rules';
export const SDK_DEMO_POSITION_SIDES = {
  top: 'Top',
  bottom: 'Bottom',
  start: 'Start',
  end: 'End',
} as const;
export const SDK_DEMO_POSITION_SIDE_GROUP = 'Side';
export const SDK_DEMO_POSITION_INSIDE = 'Keep inside the box';
export const SDK_DEMO_POSITION_ANCHOR = 'Billing agent';
export const SDK_DEMO_POSITION_STAGE = 'Scroll this box';
export const SDK_DEMO_POSITION_HINT = 'Scroll the box: the float flips when it runs out of room and hides when its anchor leaves the box.';
export const SDK_DEMO_POSITION_FLOAT_TITLE = 'Billing agent';
export const SDK_DEMO_POSITION_FLOAT_BODY = 'Placed by the same rules as the kit owner you picked.';
export const SDK_DEMO_POSITION_NOT_PLACED = 'Not placed yet';
export const SDK_DEMO_POSITION_FLIPPED = 'flipped';
export const SDK_DEMO_POSITION_HIDDEN = 'anchor out of sight';
export const sdkDemoPlacement = (side: string, align: string, notes: readonly string[]) =>
  `Side: ${side}, Align: ${align}${notes.length ? `, ${notes.join(', ')}` : ''}`;
