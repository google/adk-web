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

// User-facing copy for the SDK platform family (`src/sdk/core/platform/`, `src/sdk/core/preferences/`): the key names
// a shortcut hint shows, and the gallery demos. Re-exported from src/copy.ts at merge: keep all export names unique
// across copy/*.ts. SDK code imports this file directly, never the src/copy.ts barrel.

// ── Shortcut hints (`formatShortcut`) ──────────────────────────────────────────────────────────────────────────
/** Key names a hint shows off Apple platforms, by `aria-keyshortcuts` name. A key not listed shows its own name. */
export const SDK_SHORTCUT_KEY_NAMES: Readonly<Record<string, string>> = {
  Control: 'Ctrl',
  Meta: 'Win',
  Delete: 'Del',
  Escape: 'Esc',
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
  PageUp: 'PgUp',
  PageDown: 'PgDn',
};
/** Key glyphs a hint shows on Apple platforms, by `aria-keyshortcuts` name. */
export const SDK_SHORTCUT_APPLE_GLYPHS: Readonly<Record<string, string>> = {
  Meta: '⌘',
  Control: '⌃',
  Alt: '⌥',
  Shift: '⇧',
  Backspace: '⌫',
  Delete: '⌦',
  Enter: '↩',
  Escape: '⎋',
  Tab: '⇥',
  Space: '␣',
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
  PageUp: '⇞',
  PageDown: '⇟',
  Home: '↖',
  End: '↘',
};
/** A key sequence's hint: each step's keys, in order (`G then I`). */
export const sdkShortcutSequence = (steps: readonly string[]) => steps.join(' then ');

// ── Shortcuts Demo ─────────────────────────────────────────────────────────────────────────────────────────────
export const SDK_DEMO_SHORTCUTS_TITLE = 'Keyboard shortcuts';
export const SDK_DEMO_SHORTCUTS_LIST = 'Sample shortcuts';
export const SDK_DEMO_SHORTCUTS_APPLE = 'Apple keys';
export const SDK_DEMO_SHORTCUTS_ACTIONS = {
  commandBar: 'Open the command bar',
  newChat: 'New chat',
  help: 'Show shortcuts',
  zoomIn: 'Zoom in',
  goInbox: 'Go to the inbox',
  nextTrace: 'Next trace',
} as const;
export const SDK_DEMO_SHORTCUTS_FIELD = 'Type here: plain keys stay text';
export const SDK_DEMO_SHORTCUTS_IDLE = 'Press a shortcut on this page.';
export const sdkDemoShortcutRan = (action: string) => `Ran: ${action}`;

// ── Preferences Demo ───────────────────────────────────────────────────────────────────────────────────────────
export const SDK_DEMO_PREFS_TITLE = 'Preferences, storage and the viewport';
export const SDK_DEMO_PREFS_SCHEME = 'Color scheme';
export const SDK_DEMO_PREFS_SCHEMES = { system: 'System', light: 'Light', dark: 'Dark' } as const;
export const SDK_DEMO_PREFS_BLOCK = 'Block storage';
export const sdkDemoPrefsResolved = (resolved: string) => `Shows: ${resolved}`;
export const sdkDemoPrefsSaved = (status: string) => (status === 'unavailable' ? 'Not saved: storage is blocked, so the pick lasts for this visit.' : 'Saved in this browser.');
export const sdkDemoPrefsPointer = (pointer: string, hover: string) => `Pointer: ${pointer}, hover: ${hover}`;
export const sdkDemoPrefsContrast = (forced: boolean, more: boolean) => `Forced colors: ${forced ? 'on' : 'off'}, more contrast: ${more ? 'on' : 'off'}`;
export const sdkDemoPrefsViewport = (width: number, height: number, keyboard: number) => `Viewport: ${width} × ${height}, keyboard: ${keyboard}px`;
