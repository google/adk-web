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

// A treatment contract (`testing/treatment.ts`, `TreatmentContract`): patterns sit above `testing` in no tier, so the
// shape is matched structurally where `checkTreatment` reads it.
/** The measurable facts of a right panel's body. */
export const panelTreatment = {
  pattern: 'panel',
  parts: {
    tabs: [
      { kind: 'attr', name: 'role', expect: 'tablist', why: 'APG tabs: the views are a tablist' },
      { kind: 'class', includes: 'gap-1.5', why: 'tabs.15: tabs 6px apart' },
      { kind: 'css', property: 'column-gap', expect: '6px', why: 'tabs.15: tabs 6px apart' },
    ],
    tab: [
      { kind: 'class', includes: 'h-8', why: 'tabs.15 + D-02: a 32px tab pill in the narrow panel column' },
      { kind: 'class', includes: 'rounded-medium', why: 'N2 open: the owner keeps the medium tab corner token' },
      { kind: 'class', includes: 'max-w-[170px]', why: 'tabs.15: a tab is at most 170px' },
      { kind: 'css', property: 'height', expect: '32px', why: 'tabs.15: 32px' },
      { kind: 'css', property: 'color', expect: (v: string) => /^rgb\(0, 0, 0\)$|^rgb\(230, 230, 230\)$/.test(v), why: 'N6 open: tab ink stays on-surface' },
    ],
    body: [{ kind: 'attr', name: 'role', expect: 'tabpanel', why: 'APG tabs: the active view is a tabpanel' }],
  },
} as const;

/**
 * The rows of a view that lists rows (`PanelRows`): add it to `panelTreatment` when the active view holds rows. A
 * separate contract, so a view with no row (an empty view, a form) still meets `panelTreatment`.
 */
export const panelRowsTreatment = {
  pattern: 'panel',
  parts: {
    row: [
      { kind: 'css', property: 'height', expect: '36px', why: 'A9.04: a panel row is one 36px line' },
    ],
  },
} as const;
