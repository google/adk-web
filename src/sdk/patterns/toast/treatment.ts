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
// reads it: patterns may not import the testing tier. One contract per look (open question N1 keeps both).

/** The surface look: the surface snackbar. CSS facts run in a real browser. */
export const toastSurfaceTreatment = {
  pattern: 'toast',
  variant: 'surface',
  parts: {
    root: [
      { kind: 'attr', name: 'role', expect: 'region', why: 'a named landmark while it shows, so a reader can find the toast' },
      { kind: 'class', includes: 'bottom-6', why: 'toasts.06: 24px above the window bottom' },
      { kind: 'class', includes: 'z-[40000]', why: 'toasts.07: over the dialog layer' },
      { kind: 'class', includes: 'motion-reduce:translate-y-0', why: 'reduced motion keeps the fade and drops the rise' },
      { kind: 'css', property: 'position', expect: 'fixed', why: 'toasts.06: floats, so the page never moves (the toast rule)' },
    ],
    surface: [
      { kind: 'class', includes: 'bg-ui-surface-bright', why: 'toasts.01: surface-bright container' },
      { kind: 'class', includes: 'rounded-large', why: 'toasts.01: 16px corners' },
      { kind: 'class', includes: 'shadow-ui-1', why: 'toasts.05 and pa-01: the level-1 float shadow, deeper in dark' },
      { kind: 'attr', name: 'aria-live', expect: '', why: 'F-09: the host announces once; the box is no second live region' },
    ],
    message: [
      { kind: 'class', includes: 'body-medium', why: 'toasts.03: Body M message' },
      { kind: 'class', includes: 'text-ui-on-surface', why: 'toasts.03: on-surface ink' },
    ],
    action: [{ kind: 'class', includes: 'h-[36px]', why: 'toasts.04: the Small tonal button, 36px' }],
  },
  optional: ['action'],
} as const;

/** The inverse look: the eval run's pill. */
export const toastInverseTreatment = {
  pattern: 'toast',
  variant: 'inverse',
  parts: {
    root: [
      { kind: 'attr', name: 'role', expect: 'region', why: 'a named landmark while it shows, so a reader can find the toast' },
      { kind: 'class', includes: 'bottom-6', why: 'toasts.06: 24px above the window bottom' },
      { kind: 'class', includes: 'z-[35000]', why: 'toasts.07: the pill layer, kept until N1 settles one look' },
      { kind: 'css', property: 'position', expect: 'fixed', why: 'floats, so the page never moves (the toast rule)' },
    ],
    surface: [
      { kind: 'class', includes: 'bg-ui-tooltip-surface', why: 'toasts.13: the inverse float' },
      { kind: 'class', includes: 'ui-inverse', why: 'toasts.13: inverse ink inside' },
      { kind: 'class', includes: 'rounded-full', why: 'toasts.13: full corners' },
      { kind: 'class', includes: 'min-h-12', why: 'toasts.13: 48px tall' },
    ],
    message: [
      { kind: 'class', includes: 'body-medium', why: 'toasts.13: Body M message' },
      { kind: 'class', includes: 'text-ui-tooltip-on-surface', why: 'toasts.13: inverse ink' },
    ],
    action: [
      { kind: 'class', includes: 'h-9', why: 'toasts.14: a 36px action' },
      { kind: 'class', includes: 'body-medium-emphasized', why: 'toasts.14: emphasized label' },
      { kind: 'class', includes: 'focus-visible:outline-2', why: 'toasts.14: a 2px focus outline' },
    ],
  },
  optional: ['action'],
} as const;
