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

// Copy for the page scroller's and the composer controls' gallery demos. SDK code imports
// this file directly, never the src/copy.ts barrel. Keep every export name unique across copy/*.ts.

// ── Gallery: page scroller ──────────────────────────────────────────────────────────────────────────────────────────
export const SDK_DEMO_PAGE_SCROLLER_TITLE = 'Page scroller';
export const SDK_DEMO_PAGE_SCROLLER_FOLD = 'Fold the rows';
export const SDK_DEMO_PAGE_SCROLLER_UNFOLD = 'Show the rows';
export const SDK_DEMO_PAGE_SCROLLER_HINT = 'Fold the rows: the page stops overflowing, and the column stays where it is.';
export const sdkDemoPageScrollerRow = (n: number): string => `Row ${n}`;

// ── Gallery: composer controls ──────────────────────────────────────────────────────────────────────────────────────
export const SDK_DEMO_COMPOSER_TITLE = 'Chat box controls';
export const SDK_DEMO_COMPOSER_PLACEHOLDER = 'Ask the agent';
export const SDK_DEMO_COMPOSER_CAMERA = 'Camera';
export const SDK_DEMO_COMPOSER_UPLOAD = 'Upload a file';

// ── Gallery: a section that folds (its host passes the ability) ─────────────────────────────────────────────────────
export const SDK_DEMO_SECTION_FOLDS = 'Cost & usage';
export const SDK_DEMO_SECTION_FOLDS_BODY = 'A section folds only when its host passes the fold ability. Without it: no chevron, no grip.';
export const SDK_DEMO_SECTION_FOLDS_SUMMARY = '3 charts';
export const sdkDemoSectionFoldLabel = (open: boolean, title: string): string => `${open ? 'Fold' : 'Unfold'} ${title}`;
