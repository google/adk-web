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

// Treatment contracts (`testing/treatment.ts`, `TreatmentContract`), matched structurally where `checkTreatment` reads
// them: patterns may not import the testing tier.

const WHY_CUT = '[tooltip text fits] rule 2 / [table treatment]: one line that ends in an ellipsis (ACC_CELL_TRUNCATE)';
const WHY_NO_TITLE = '[tooltip text fits] rule 2: never a native title, which the browser draws outside the page styles';
const WHY_FITS = '[tooltip text fits] rule 1: the tip breaks an unbroken run inside its frame, so no text shows outside it';

/** The cut text's span (the pattern root). */
export const truncatedTextTreatment = {
  pattern: 'truncated-text',
  parts: {
    root: [
      { kind: 'class', includes: 'truncate', why: WHY_CUT },
      { kind: 'class', includes: 'min-w-0', why: WHY_CUT },
      { kind: 'css', property: 'text-overflow', expect: 'ellipsis', why: WHY_CUT },
      { kind: 'css', property: 'white-space', expect: 'nowrap', why: WHY_CUT },
    ],
  },
} as const;

/**
 * The facts of the tooltip a cut text opens (portaled to the body, so outside the root): read them on the element of
 * `role="tooltip"`; `truncatedTextFaults` also measures that the popup holds the whole value in a real browser.
 */
export const truncatedTextTipFacts = [
  { kind: 'class', includes: '[overflow-wrap:anywhere]', why: WHY_FITS },
  { kind: 'css', property: 'overflow-wrap', expect: 'anywhere', why: WHY_FITS },
] as const;

/** The reasons a rendered cut text breaks the rule: a native title on it, or a tip whose text runs past its frame. */
export function truncatedTextFaults(span: Element, tip: HTMLElement | null): string[] {
  const faults: string[] = [];
  if (span.hasAttribute('title')) faults.push(WHY_NO_TITLE);
  if (tip) {
    if (!tip.className.split(/\s+/).includes('[overflow-wrap:anywhere]')) faults.push(WHY_FITS);
    // Layout only exists in a browser: a jsdom element measures 0 by 0, so this reads only real widths.
    if (tip.clientWidth > 0 && tip.scrollWidth > tip.clientWidth + 1) faults.push(`${WHY_FITS} (scrollWidth ${tip.scrollWidth} > clientWidth ${tip.clientWidth})`);
  }
  return faults;
}
