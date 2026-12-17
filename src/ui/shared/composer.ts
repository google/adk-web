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

// The chat box: one PromptInput chrome for every composer (the Playground's and
// New agent's). It sits on the right panel's surface, one step above the
// content canvas (`surface-bright`: #FFF / #1F1F1F), with the
// panel's edge (the raised edge every level above the page shares). The
// Playground's box adds the UI kit elevation 1 halo (`shadow-ui-1`,
// 0 0 20px) because it floats over the thread scrolling under it; a box that
// sits in the page (New agent: `ACC_COMPOSER_INPAGE`) is flat, like the panel
// beside it (UI kit: flat in the page, glow when floating). Home's compose
// box floats over its feed (`ACC_HOME_COMPOSER`). PromptInput
// spells the halo `elevation="none"`:
// no drop shadow, only the halo. Typed text and placeholder are UI kit Body L,
// the prompt input's field type (`acc-composer` in index.css), the placeholder in on-surface-variant. The
// text starts 24px in (`fieldInset: 'card'`), on the "+" glyph's edge.
// Guards: __tests__/chatBox.test.tsx, __tests__/elevation.test.tsx.
import type React from 'react';
import type { PromptInput } from '../prompt/PromptInput.tsx';
import { ACC_RAISED_EDGE } from './elevation.ts';

export const ACC_COMPOSER = {
  appearance: 'on-surface',
  elevation: 'none',
  fieldInset: 'card',
  // No expand/collapse button on overflow; the text scrolls in place instead.
  hideExpandButton: true,
  // The raised edge: the same hairline as the settings panel and canvas card (level 1 and up share one edge).
  className: `acc-composer !rounded-extra-large ${ACC_RAISED_EDGE}`,
} as const satisfies Partial<React.ComponentProps<typeof PromptInput>>;

/**
 * The chat box in the page (New agent; review r2: its glow read as a float beside the flat right panel, S5):
 * the same surface-bright fill, raised edge and type, no glow, so it sits at the docked level (`ACC_LEVEL.docked`).
 * Nothing scrolls under it, so it has nothing to float over. The Playground's box keeps `ACC_COMPOSER`.
 */
export const ACC_COMPOSER_INPAGE = {
  ...ACC_COMPOSER,
  className: `${ACC_COMPOSER.className} !shadow-none`,
} as const satisfies Partial<React.ComponentProps<typeof PromptInput>>;

/**
 * The thread fades under the chat box instead of stopping on a hard line (a long
 * conversation clipped just above the box reads as a thick black border). A non-interactive scrim on top of
 * the chat box's column, from transparent to the page color, overlaps the thread's last 32px: the thread's own bottom
 * padding (`pb-8` in AdkThread), so the last message still scrolls fully clear of it. The extra 8px covers the gap
 * between the thread and the column. The color is the page's `surface`, so it fades into the content canvas in both
 * themes: #FDFCFC in light, #171717 in dark, where the canvas's `ui-canvas` scope re-points `surface`.
 */
export const ACC_COMPOSER_FADE_PX = 40;
export const ACC_COMPOSER_FADE_STYLE = {
  height: ACC_COMPOSER_FADE_PX,
  backgroundImage:
    'linear-gradient(to bottom, color-mix(in srgb, var(--sys-color-surface) 0%, transparent), var(--sys-color-surface))',
} as const;

