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

// Notification badges, an agent's extension rows and its Insights tab.
// Pinned extensions are Home view tabs (`copy/pinnedTabs.ts`) showing extension details directly.
// Re-exported from src/copy.ts: import it from there like any other string.

/** The count a badge stands for, in words (the drawer card's wording). */
const alerts = (count: number) => `${count} ${count === 1 ? 'alert' : 'alerts'}`;

// ── Top bar: the Extensions button (R3.4) ──────────────────────────────────────────────────────────────────────────
/** The Extensions button's accessible name when installed extensions need the person (its badge counts them all). */
export const accNavExtensionsLabel = (label: string, count: number) => (count > 0 ? `${label}, ${alerts(count)}` : label);
