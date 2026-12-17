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
 * The `chart-card` treatment contract (`checkTreatment` reads it): the measurable facts of a chart in a card. Class and
 * attribute facts run anywhere; CSS facts run in a real browser (the gallery page, `#/tune/sdk`). The marks a skim
 * draws (the guideline, the ringed dots) live in the host's canvas or SVG; their look is guarded by
 * `src/features/monitoring/__tests__/monitoringSkimLook.test.tsx`.
 * Patterns never import `testing`, so the contract matches `TreatmentContract` structurally (`as const`).
 */

const WHY_FRAME = '[chart hover stable] the card is the in-page card frame (surface-bright, the card corner, 16px in) and never changes on hover';
const WHY_NO_HOVER = '[chart hover stable] no card hover: the chart card never takes a hover layer or a whole-card link';
const WHY_SLOT = '[chart hover stable] readout place: a one-line slot shown at rest (h-5, truncate) that the readout replaces, never a row that appears';
const WHY_PLOT = '[one skim] every plot is one focusable image: arrows step, Home and End jump, Escape clears, keyboard focus starts on the latest bucket';
const WHY_RING = '[one skim] the plot shows the 2px ink focus ring on the keyboard path';

const WHY_CAPTION_INK =
  "[provenance in hover] the design spec: a caption that holds a hover card is text that explains: a keyboard-reachable button in the caption's muted ink that turns full ink on hover and focus, never an underline or a fill, and the slot's one line";

const noHover = (value: string) => !/(?:^|\s)hover:/.test(value);
/** No underline and no fill, at rest or on hover or focus. */
const noUnderlineNoFill = (value: string) => !/(?:^|\s)(?:[a-z-]+:)*(?:underline|bg-[^\s]+)(?=\s|$)/.test(value);

export const chartCardTreatment = {
  pattern: 'chart-card',
  parts: {
    root: [
      { kind: 'class', includes: 'rounded-card', why: WHY_FRAME },
      { kind: 'class', includes: 'p-4', why: WHY_FRAME },
      { kind: 'class', includes: 'bg-ui-surface-bright', why: WHY_FRAME },
      { kind: 'attr', name: 'class', expect: noHover, why: WHY_NO_HOVER },
      { kind: 'attr', name: 'aria-labelledby', expect: /-title$/, why: WHY_FRAME },
      { kind: 'css', property: 'padding-top', expect: '16px', why: WHY_FRAME },
    ],
    title: [{ kind: 'class', includes: 'body-medium-emphasized', why: WHY_FRAME }],
    caption: [
      { kind: 'class', includes: 'h-5', why: WHY_SLOT },
      { kind: 'class', includes: 'truncate', why: WHY_SLOT },
      { kind: 'class', includes: 'tabular-nums', why: WHY_SLOT },
      { kind: 'css', property: 'height', expect: '20px', why: WHY_SLOT },
    ],
    'caption-trigger': [
      { kind: 'attr', name: 'type', expect: 'button', why: WHY_CAPTION_INK },
      { kind: 'class', includes: 'hover:text-ui-on-surface', why: WHY_CAPTION_INK },
      { kind: 'class', includes: 'focus-visible:text-ui-on-surface', why: WHY_CAPTION_INK },
      { kind: 'class', includes: 'truncate', why: WHY_CAPTION_INK },
      { kind: 'attr', name: 'class', expect: noUnderlineNoFill, why: WHY_CAPTION_INK },
    ],
    plot: [
      { kind: 'attr', name: 'role', expect: 'img', why: WHY_PLOT },
      { kind: 'attr', name: 'aria-label', expect: /.+/, why: WHY_PLOT },
      { kind: 'attr', name: 'class', expect: noHover, why: WHY_NO_HOVER },
      { kind: 'class', includes: 'outline-none', why: WHY_RING },
      { kind: 'class', includes: 'focus-visible:ring-2', why: WHY_RING },
      { kind: 'class', includes: 'focus-visible:ring-ui-on-surface', why: WHY_RING },
    ],
  },
  optional: ['caption', 'caption-trigger'],
} as const;
