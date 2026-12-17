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

// The Extensions drawer's cards: reorder and badge. The
// card's pin, which makes the extension its own Home tab, says so in `copy/pinnedTabs.ts`.
// Re-exported from src/copy.ts: import it from there like any other string.

/** What a card's accessible name adds when its extension needs the person (the tile's badge says only the count). */
export const accExtDrawerCardNotice = (count: number, reason: string | null) =>
  `${count} ${count === 1 ? 'alert' : 'alerts'}${reason ? `: ${reason}` : ''}`;

/** Zero-state copy shown in the Extensions drawer when neither the catalog nor the hub has any extensions. */
export const ACC_EXT_DRAWER_EMPTY_TITLE = 'No extensions installed';
export const ACC_EXT_DRAWER_EMPTY_BODY_LOCAL =
  'Connect frameworks, evals, or custom tools from GitHub or a local folder.';
export const ACC_EXT_DRAWER_EMPTY_BODY_REMOTE =
  'Extensions are bundled when this hub is deployed.';
export const ACC_EXT_DRAWER_ADD_COMMAND = 'agents-cli extension add <org/repo> --global';
export const ACC_EXT_DRAWER_ADD_LEAD =
  'Run this command in a terminal (or pass local@./path for a local folder). ACC shows the extension when you close this dialog.';
