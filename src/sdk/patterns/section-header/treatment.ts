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

/**
 * A page-level section's frame (canon A4.01 to A4.04, A4.09): the section, its title line and its title. Every
 * `<SectionHeader>` at the page level meets it, with or without actions. Add `sectionHeaderActionsTreatment` when the
 * line holds actions or an end control, `sectionHeaderCountTreatment` when it shows a total, and check a narrow section
 * with `sectionHeaderNarrowTreatment` instead (XG-12: one contract for every prop failed valid sections).
 * Class facts run anywhere; CSS facts in a real browser.
 */
export const sectionHeaderTreatment = {
  pattern: 'section-header',
  parts: {
    root: [
      { kind: 'attr', name: 'data-sdk-level', expect: 'page', why: 'the page level (a narrow section takes sectionHeaderNarrowTreatment)' },
      { kind: 'class', includes: 'gap-[var(--acc-section-gap,16px)]', why: 'A4.04: the section gap token (16px) from title line to body' },
      { kind: 'css', property: 'row-gap', expect: '16px', why: 'A4.04: 16px, the newest code value (D-116 20px is older ledger text)' },
    ],
    row: [
      { kind: 'class', includes: 'min-h-6', why: 'A4.03: the title line is 24px' },
      { kind: 'class', includes: 'pe-1', why: 'A4.03: the line ends on the text axis, 4px in' },
      { kind: 'css', property: 'height', expect: '24px', why: 'A4.03: controls on the line add no height' },
    ],
    title: [
      { kind: 'class', includes: 'acc-section-title', why: 'A4.01: Headline S from the owner' },
      { kind: 'class', includes: 'ps-1', why: 'A4.02: the title starts 4px in on the text axis' },
      { kind: 'css', property: 'font-size', expect: '20px', why: 'A4.01: Headline S 20/24' },
    ],
  },
} as const;

/**
 * The count slot of a section that shows its total ("Agents 4"): a separate contract, so a section
 * without a total still meets `sectionHeaderTreatment`. Run both on a counted section.
 */
export const sectionHeaderCountTreatment = {
  pattern: 'section-header',
  parts: {
    count: [
      { kind: 'class', includes: 'body-medium', why: '[section count] rule 1: the total is a bare figure in Body M' },
      { kind: 'class', includes: 'text-ui-on-surface-variant', why: '[section count] rule 1: in muted ink' },
      { kind: 'css', property: 'font-size', expect: '15px', why: '[section count] rule 1: Body M 15/20' },
    ],
    lead: [
      { kind: 'class', includes: 'items-baseline', why: '[section count] rule 1: the figure sits on the title baseline' },
      { kind: 'class', includes: 'gap-x-2', why: '[section count] rule 1: 8px after the title, one unit with it' },
    ],
  },
} as const;

/** The line's end slot and its icon-only actions (A4.03, A4.06): for a section whose line holds actions. */
export const sectionHeaderActionsTreatment = {
  pattern: 'section-header',
  parts: {
    run: [
      { kind: 'class', includes: 'self-center', why: 'A4.03: the controls centre on the 24px line' },
      { kind: 'class', includes: 'h-6', why: 'A4.03, FT-06: the end slot is 24px whatever it holds, so a 40px control adds no height' },
      { kind: 'css', property: 'height', expect: '24px', why: 'A4.03: the end slot stays on the line' },
    ],
    actions: [
      { kind: 'class', includes: 'opacity-0', why: 'A4.06: icon-only actions rest hidden' },
      { kind: 'class', includes: 'group-hover/sdk-section:opacity-100', why: 'A4.06: shown on the section hover' },
      { kind: 'class', includes: 'group-has-[:focus-visible]/sdk-section:opacity-100', why: 'A4.06: and on keyboard focus' },
      { kind: 'class', includes: 'focus-within:opacity-100', why: 'FT-04, WCAG 2.4.7: a focused action shows even with no section group above it' },
      { kind: 'class', includes: '[@media(hover:none)]:opacity-100', why: 'A4.06: always on touch' },
    ],
  },
} as const;

/** A narrow section (a drawer's column): one role down, Emphasized Body L, 12px to the body. */
export const sectionHeaderNarrowTreatment = {
  pattern: 'section-header',
  // A narrow root carries `data-sdk-variant="narrow"`, so a page-wide audit checks it with this contract only.
  variant: 'narrow',
  parts: {
    root: [
      { kind: 'attr', name: 'data-sdk-level', expect: 'narrow', why: 'the narrow level, one role down' },
      { kind: 'class', includes: 'gap-3', why: 'D-03: 12px from the title line to the body in a narrow column' },
      { kind: 'css', property: 'row-gap', expect: '12px', why: 'D-03: 12px' },
    ],
    row: [
      { kind: 'class', includes: 'min-h-6', why: 'A4.03: the title line is 24px' },
    ],
    title: [
      { kind: 'class', includes: 'body-large-emphasized', why: 'D-02: Emphasized Body L under a Sheet title' },
      { kind: 'css', property: 'font-size', expect: '17px', why: 'D-02: Body L 17/24' },
    ],
  },
} as const;

/**
 * Folding and reordering are abilities of a section, off by default (Design spec: * "These two features, about collapsing and drag to re-order, are reserved for the managers view"). A section folds
 * only when its host passes `fold.onToggle`, and reorders only when its host's reorder owner passes a grip in
 * `actions`. The pattern keeps no fold or order state. Check a section that has neither with
 * `sectionHeaderNoAbilitiesTreatment`, beside the page contract, and one that folds with `sectionHeaderFoldTreatment`.
 */
export const sectionHeaderNoAbilitiesTreatment = {
  pattern: 'section-header',
  parts: {
    row: [
      { kind: 'attr', name: 'data-sdk-fold', expect: '', why: 'A6: no fold ability passed, so the line toggles nothing and shows no chevron' },
    ],
    title: [
      { kind: 'attr', name: 'aria-expanded', expect: '', why: 'A6: the title states no fold' },
    ],
  },
} as const;

/**
 * A section whose host passes the fold ability (`fold.onToggle`): Manager Home's groups. A `<SectionHeader>` root that
 * folds carries `data-sdk-variant="fold"`, so a page audit checks it with this contract only and never a section without
 * the ability. It therefore restates the page frame (`sectionHeaderTreatment`) and the title line's count and end slot
 * when the section shows them; the icon-only actions of a folding section reveal on its own group (`SECTION_FOLD_GROUP`),
 * not by `sectionHeaderActionsTreatment`. A narrow section keeps the `narrow` variant.
 */
export const sectionHeaderFoldTreatment = {
  pattern: 'section-header',
  variant: 'fold',
  parts: {
    root: sectionHeaderTreatment.parts.root,
    row: [
      ...sectionHeaderTreatment.parts.row,
      { kind: 'attr', name: 'data-sdk-fold', expect: 'on', why: 'A6: the host passed the fold ability' },
      { kind: 'class', includes: 'flex-wrap', why: 'the folded summary wraps 8px under the title' },
    ],
    title: [
      ...sectionHeaderTreatment.parts.title,
      { kind: 'attr', name: 'tabindex', expect: '-1', why: 'the title is a focus target that toggles the fold' },
      { kind: 'class', includes: 'cursor-pointer', why: 'a title that toggles shows it to the pointer' },
    ],
    lead: sectionHeaderCountTreatment.parts.lead,
    count: sectionHeaderCountTreatment.parts.count,
    run: sectionHeaderActionsTreatment.parts.run,
  },
  optional: ['count', 'run'],
} as const;

/**
 * A section showing an empty-state lockup (Design spec: "in this empty state, no need
 * to display the section headers. remember this as a UI SDK rule"): the lockup names what is empty, so the section
 * omits its visible title line, count and actions, keeping only an `sr-only` heading for `aria-labelledby`.
 */
export const sectionHeaderEmptyTreatment = {
  pattern: 'section-header',
  variant: 'empty',
  parts: {
    root: [
      { kind: 'attr', name: 'data-sdk-variant', expect: 'empty', why: '[empty section no header]: an empty section carries the empty variant' },
    ],
    title: [
      { kind: 'class', includes: 'sr-only', why: '[empty section no header]: no visible section header above an empty-state lockup; keep heading sr-only for aria-labelledby' },
    ],
  },
} as const;
