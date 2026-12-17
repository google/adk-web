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

// User-facing copy for the ACC UI SDK (`src/sdk/`): shared kernel copy and the SDK gallery (`#/tune/sdk`).
// Re-exported from src/copy.ts: keep all export names unique across copy/*.ts. SDK code imports this file directly,
// never the src/copy.ts barrel. A behavior family adds its announcements in its own `copy/sdk<Family>.ts`.

// ── SDK Gallery (`#/tune/sdk`) ─────────────────────────────────────────────────────────────────────────────
export const SDK_GALLERY_TITLE = 'ACC UI SDK';
export const SDK_GALLERY_BEHAVIORS = 'Behaviors';
export const SDK_GALLERY_PATTERNS = 'Patterns';
export const SDK_GALLERY_NO_PATTERNS = 'No patterns yet.';
export const SDK_GALLERY_RTL = 'Right to left';
export const SDK_GALLERY_ROW = 'In a row';

// ── Roving Focus Demo ──────────────────────────────────────────────────────────────────────────────────
export const SDK_DEMO_ROVING_TITLE = 'Roving focus and typeahead';
export const SDK_DEMO_ROVING_LIST = 'Sample agents';
export const SDK_DEMO_ROVING_ITEMS = {
  billing: 'Billing agent',
  catalog: 'Catalog agent',
  checkout: 'Checkout agent',
  refunds: 'Refunds agent',
  search: 'Search agent',
  support: 'Support agent',
} as const;
export const sdkDemoFocused = (label: string) => `Tab stop: ${label}`;

// ── Menu Button Demo ───────────────────────────────────────────────────────────────────────────────────
export const SDK_DEMO_MENU_TITLE = 'Menu button';
export const SDK_DEMO_MENU_TRIGGER = 'Agent actions';
export const SDK_DEMO_MENU_ITEMS = {
  open: 'Open',
  rename: 'Rename',
  duplicate: 'Duplicate',
  pause: 'Pause',
  share: 'Share',
} as const;
export const SDK_DEMO_MENU_NO_ACTION = 'No action yet';
export const sdkDemoLastAction = (label: string) => `Last action: ${label}`;
export const SDK_PRESENCE_PHASES = { open: 'Open', closing: 'Closing', closed: 'Closed' } as const;
export const sdkDemoPhase = (phase: string) => `Menu state: ${phase}`;
