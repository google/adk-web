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

// User-facing copy for the SDK text family (`src/sdk/core/text/`): input history and search result announcements,
// and the text demo on the SDK gallery (`#/tune/sdk`). SDK code imports this file directly, never the src/copy.ts
// barrel. Keep every export name unique across copy/*.ts.

// ── Input history announcements (`createInputHistory`, `announce: true`) ──────────────────────────────────────
/** Read out when ArrowUp or ArrowDown brings back an earlier entry. `position` counts from the oldest. */
export const sdkTextHistoryRecalled = ({ position, count }: { position: number; count: number }) =>
  `Earlier message ${position} of ${count}`;
/** Read out when ArrowDown past the newest entry brings back what was being typed. */
export const sdkTextHistoryDraft = () => 'Back to your draft';

// ── Search result announcements (`createResultAnnouncer`) ─────────────────────────────────────────────────────
/** The Ask bar's wording: "<n> result(s). First: <title>". */
export const sdkTextResults = ({ count, first }: { count: number; first?: string }) => {
  const counted = `${count} ${count === 1 ? 'result' : 'results'}.`;
  return first ? `${counted} First: ${first}` : counted;
};
export const sdkTextNoResults = () => 'No results';

// ── Text demo (`#/tune/sdk`) ───────────────────────────────────────────────────────────────────────────────────
export const SDK_DEMO_TEXT_TITLE = 'Text matching, input history and Enter';
export const SDK_DEMO_TEXT_SEARCH_LABEL = 'Search sample agents';
export const SDK_DEMO_TEXT_SEARCH_PLACEHOLDER = 'Search agents, try "cafe", "strasse", "京" or "teh"';
export const SDK_DEMO_TEXT_MODES = {
  contains: 'Contains',
  words: 'Word starts',
  fuzzy: 'Fuzzy',
} as const;
export const SDK_DEMO_TEXT_MODE_GROUP = 'Match mode';
export const SDK_DEMO_TEXT_RESULTS_LABEL = 'Matching agents';
/** Invented sample agents: accents, a sharp s, CJK, an emoji and a camel-cased name exercise the matcher. */
export const SDK_DEMO_TEXT_AGENTS = [
  'Café orders agent',
  'Straße route planner',
  '東京の京都 concierge',
  'The weekly digest',
  'Tehran weather desk',
  'Git push reviewer',
  'Delivery 🚚 tracker',
  'invoiceMatcher',
  'Øresund ferry desk',
  'Support triage',
] as const;
export const sdkDemoTextCount = (shown: number, total: number) => `${shown} of ${total} agents`;
export const SDK_DEMO_TEXT_COMPOSER_LABEL = 'Message the sample agent';
export const SDK_DEMO_TEXT_COMPOSER_PLACEHOLDER = 'Type, press Enter to send, then ArrowUp to bring it back';
export const SDK_DEMO_TEXT_SENT_LABEL = 'Sent messages';
export const SDK_DEMO_TEXT_NOTHING_SENT = 'Nothing sent yet';
export const SDK_DEMO_TEXT_HINT = 'Shift+Enter adds a line. Enter that confirms an input method candidate never sends.';
