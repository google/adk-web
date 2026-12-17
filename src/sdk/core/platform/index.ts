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


export {
  ACC_SHORTCUTS,
  ACC_SHORTCUT_SKIP,
  SDK_SHORTCUT_MESSAGES,
  ariaKeyshortcuts,
  bindShortcuts,
  createShortcutSequence,
  formatShortcut,
  isAltGraphPress,
  isApplePlatform,
  matchesShortcut,
  matchesStep,
  parseShortcut,
  setShortcutPlatform,
  type BindShortcutsOptions,
  type FormatShortcutOptions,
  type SequenceResult,
  type ShortcutEntry,
  type ShortcutMessages,
  type ShortcutSequence,
  type ShortcutSequenceOptions,
  type ShortcutStep,
} from './shortcuts.ts';
export {
  bindAvoidKeyboard,
  bindViewport,
  opensKeyboard,
  viewportFollowers,
  type AvoidKeyboardOptions,
  type BindViewportOptions,
  type ViewportState,
} from './viewport.ts';
export {
  bindBreakpointHysteresis,
  matchesNarrowViewport,
  type BreakpointHysteresisOptions,
} from './breakpoint.ts';
