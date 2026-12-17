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

// User-facing copy for the SDK sound family (`src/sdk/sound/`): the names of the gesture sound presets (moved here
// from copy/keyMetrics.ts with the same export names, which keyMetrics.ts re-exports) and the gallery demo. SDK code
// imports this file directly, never the src/copy.ts barrel. Keep every export name unique across copy/*.ts.

// ── Preset names (Gear -> Drag sound) ───────────────────────────────────────────────────────────────────────
export const ACC_GESTURE_SOUND_CRISP_CARD = 'Crisp card';
export const ACC_GESTURE_SOUND_PAPER_SHEET = 'Paper sheet';
export const ACC_GESTURE_SOUND_PAPER_FLICK = 'Paper flick';
export const ACC_GESTURE_SOUND_OFF = 'Off';

/** Default `messages` of `gestureSoundLabel`: one name per choice. */
export const SDK_GESTURE_SOUND_LABELS = {
  'crisp-card': ACC_GESTURE_SOUND_CRISP_CARD,
  'paper-sheet': ACC_GESTURE_SOUND_PAPER_SHEET,
  'paper-flick': ACC_GESTURE_SOUND_PAPER_FLICK,
  off: ACC_GESTURE_SOUND_OFF,
} as const;

// ── Gesture Sound Demo ──────────────────────────────────────────────────────────────────────────────────────
export const SDK_DEMO_SOUND_TITLE = 'Gesture sound';
export const SDK_DEMO_SOUND_PRESETS = 'Drag sound';
export const SDK_DEMO_SOUND_PREVIEW = 'Play preview';
export const SDK_DEMO_SOUND_SECTION = 'Section sound';
export const SDK_DEMO_SOUND_CARDS = 'Sample cards';
export const SDK_DEMO_SOUND_ITEMS = {
  tokens: 'Tokens',
  spend: 'Spend',
  latency: 'Latency',
  errors: 'Errors',
} as const;
export const sdkDemoSoundGrip = (label: string) => `Move ${label}`;
export const SDK_DEMO_SOUND_HINT = 'Drag a card to hear it. Arrow keys move it in silence.';
export const SDK_DEMO_SOUND_NONE = 'No sound yet';
/** The last cue the demo heard, and whether it played. */
export const sdkDemoSoundLast = (phase: string, target: string, played: boolean) =>
  played ? `Last sound: ${phase} on ${target}` : `Silent: ${phase} on ${target}`;
export const sdkDemoSoundMoved = (label: string, position: number, total: number) => `${label}, ${position} of ${total}`;
