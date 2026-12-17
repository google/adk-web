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

const WHY_LOCKUP = '[error states] rule 1: a failed page, tab or section is the empty-state lockup, never a card';
const WHY_ALERT = '[error states] rule 5: the root keeps role="alert" and the site id';
const WHY_REFRESH = '[error states] rules 1 and 2: one centered tonal Refresh that reads again';
const WHY_INLINE = '[error states] rule 3: a failed part beside live content stays one compact card';

/** The lockup look (`page`, `section`). The lockup's own parts follow `emptyStateTreatment`. */
export const errorStateTreatment = {
  pattern: 'error-state',
  parts: {
    root: [
      { kind: 'attr', name: 'role', expect: 'alert', why: WHY_ALERT },
      { kind: 'attr', name: 'data-sdk-scope', expect: /^(page|section)$/, why: WHY_LOCKUP },
      { kind: 'attr', name: 'data-acc-error', expect: /^(page|section)$/, why: WHY_LOCKUP },
    ],
    retry: [
      { kind: 'attr', name: 'id', expect: /-retry$/, why: WHY_ALERT },
      { kind: 'class', includes: '!bg-ui-on-surface-low', why: WHY_REFRESH },
    ],
  },
} as const;

/**
 * The inline look: one card with the error glyph, the message and Refresh at the end. Its root carries
 * `data-sdk-variant="inline"` (`ERROR_STATE_INLINE_VARIANT`), so a page audit checks it with this contract only and the
 * lockup (no variant) with `errorStateTreatment` only: the two looks share the root and Refresh parts.
 */
export const errorInlineTreatment = {
  pattern: 'error-state',
  variant: 'inline',
  parts: {
    root: [
      { kind: 'attr', name: 'role', expect: 'alert', why: WHY_ALERT },
      { kind: 'attr', name: 'data-sdk-scope', expect: 'inline', why: WHY_INLINE },
    ],
    glyph: [{ kind: 'class', includes: 'text-ui-error', why: WHY_INLINE }],
    message: [{ kind: 'class', includes: 'min-w-0', why: WHY_INLINE }],
    retry: [{ kind: 'attr', name: 'id', expect: /-retry$/, why: WHY_ALERT }],
  },
} as const;
