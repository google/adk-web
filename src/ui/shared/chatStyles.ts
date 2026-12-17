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

// The chat treatment: one type and inset spec for every thread. Threads sit in
// a narrower column than the full-width UI kit chat, so they run one step down
// from Storybook's Body L: Body M text, Emphasized Body M card titles, and one
// 20/16 inset (spacing xl / l) shared by the prompt bubble and every chat card
// (cards take the bubble's padding everywhere).
// Guard test: __tests__/chatTreatment.test.tsx.

/** Chat body copy: prompt text, agent replies, option and row labels in cards. */
export const CHAT_TEXT = 'body-medium text-ui-on-surface';

/** Titles of cards that sit in a chat thread. */
export const CHAT_CARD_TITLE = 'body-medium-emphasized text-ui-on-surface';

/**
 * The chat inset, 20px sides / 16px top and bottom: the prompt bubble's padding,
 * and every chat card's.
 */
export const CHAT_INSET_X = 'px-5';
export const CHAT_INSET_TOP = 'pt-4';
export const CHAT_INSET_BOTTOM = 'pb-4';
const CHAT_INSET_Y = 'py-4';
const CHAT_INSET = `${CHAT_INSET_X} ${CHAT_INSET_Y}`;

/** The prompt bubble surface (`PromptBubble`). */
export const PROMPT_BUBBLE = `max-w-[484px] rounded-extra-large-increased bg-ui-surface-dim ${CHAT_INSET}`;

/**
 * The one chat card surface, the UI kit Processing card's (UI-Screens
 * "Processing Cards"): flat surface-dim, extra-large (28px) corners, no stroke,
 * no shadow. Every card in a thread sits on it — the agent's work
 * (ProcessingCard), its questions, the things it needs, and its results.
 */
export const CHAT_CARD_SURFACE = 'rounded-extra-large bg-ui-surface-dim';

/** Long prompts collapse to this many lines behind a chevron. */
export const PROMPT_CLAMP_LINES = 5;

/** Body M line height, in px. Keep in step with CHAT_TEXT. */
export const CHAT_LINE_HEIGHT = 20;
