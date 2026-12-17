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

// A treatment contract (`testing/treatment.ts`, `TreatmentContract`), matched structurally where `checkTreatment`
// reads it: patterns may not import the testing tier.

/** The lockup. CSS facts run in a real browser. */
export const emptyStateTreatment = {
  pattern: 'empty-state',
  parts: {
    root: [{ kind: 'css', property: 'display', expect: 'contents', why: 'A7.01: the pattern draws no box of its own; the lockup stands on the ground' }],
    lockup: [
      { kind: 'attr', name: 'data-acc-empty', expect: /^(page|section)$/, why: 'A7.01: one scope, page or section' },
      { kind: 'css', property: 'background-color', expect: 'rgba(0, 0, 0, 0)', why: 'A7.01: no card, fill or border' },
      { kind: 'css', property: 'box-shadow', expect: 'none', why: 'A7.01: no shadow' },
      { kind: 'css', property: 'border-top-width', expect: '0px', why: 'A7.01: no border' },
    ],
    title: [{ kind: 'css', property: 'color', expect: /^rgb\((0, 0, 0|230, 230, 230)\)$/, why: 'A7.02: the title in on-surface ink' }],
    body: [
      { kind: 'class', includes: 'text-ui-on-surface-variant', why: 'A7.02/A7.03: one muted body line' },
      { kind: 'css', property: '-webkit-line-clamp', expect: 'none', why: 'A7.04: single-line-first, never clamped' },
    ],
    actions: [
      { kind: 'css', property: 'display', expect: 'flex', why: 'A7.05: the one call to action sits under the line' },
    ],
  },
} as const;

/** The compact horizontal banner treatment (`variant="banner"`): mini spot on the start, title + body, one CTA at the end. */
export const emptyBannerTreatment = {
  pattern: 'empty-state',
  variant: 'banner',
  parts: {
    root: [{ kind: 'css', property: 'display', expect: 'contents', why: 'banner root draws no wrapper box of its own' }],
    lockup: [
      { kind: 'attr', name: 'data-acc-empty', expect: 'banner', why: 'banner empty state marks its horizontal banner variant' },
      { kind: 'class', includes: 'bg-ui-surface-dim', why: 'inline banner sits on the tonal surface-dim ground' },
      { kind: 'class', includes: 'rounded-card', why: 'inline banner shares the in-page card corner token' },
      { kind: 'class', includes: 'p-4', why: 'inline banner keeps 16px padding on all sides' },
      { kind: 'css', property: 'box-shadow', expect: 'none', why: 'inline banner stays flat with no shadow' },
      { kind: 'css', property: 'border-top-width', expect: '0px', why: 'inline banner uses surface fill with no border' },
    ],
    title: [
      { kind: 'class', includes: 'body-medium-emphasized', why: 'banner title uses Emphasized Body M' },
      { kind: 'css', property: 'color', expect: /^rgb\((18, 18, 18|234, 234, 234)\)$/, why: 'banner title paints in on-surface ink' },
    ],
    body: [
      { kind: 'class', includes: 'body-small', why: 'banner body uses Body S' },
      { kind: 'class', includes: 'text-ui-on-surface-variant', why: 'banner body paints in muted ink' },
      { kind: 'css', property: '-webkit-line-clamp', expect: 'none', why: 'banner body never clamps' },
    ],
    actions: [
      { kind: 'css', property: 'display', expect: 'flex', why: 'banner places its one call to action at the row end' },
    ],
  },
} as const;

/** The one-line look inside a card or a filtered table. */
export const emptyLineTreatment = {
  pattern: 'empty-state',
  parts: {
    line: [
      { kind: 'class', includes: 'body-medium', why: 'A7.09: one Body M line' },
      { kind: 'class', includes: 'text-ui-on-surface-variant', why: 'A7.09: muted ink' },
    ],
  },
} as const;
