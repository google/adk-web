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

/**
 * The monospace stack the product uses for code.
 *
 * This lives in its own module, apart from the rest of the editor theme, for a
 * bundling reason: the loading placeholder and the tab strip both need the
 * font, and both render BEFORE the lazily-loaded editor arrives. Importing it
 * from `codeEditorTheme.ts` would drag that whole spec — every CodeMirror
 * selector in it — into the app's initial bundle, which is exactly what the
 * lazy boundary exists to prevent.
 */
export const CODE_FONT_FAMILY =
  'var(--Font-family-Code, "Google Sans Code"), monospace';
