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

// The row link's contract, beside the table's look in
// `treatment.ts`: matched structurally where `checkTreatment` reads it (patterns may not import the testing tier).

const WHY_ROW_PAGE = '[row opens a page] rule 1: a row opens its item page (Tab stop, Enter or Space, the whole row lights), never a card';
const WHY_ROW_NOTHING = '[row opens a page] rule 3: a row with nothing more to show is no control: no stop, hover layer or name';

/** The row link: every body row says what it opens, a page or nothing. */
export const tableRowOpensTreatment = {
  pattern: 'table',
  optional: ['row'],
  parts: {
    row: [{ kind: 'attr', name: 'data-sdk-row-opens', expect: /^(page|nothing)$/, why: WHY_ROW_PAGE }],
  },
} as const;

/** What a side card looks like in the DOM: a dialog, a complementary region, an aside, a non-modal side panel. */
export const SIDE_CARD_SELECTOR = '[role="dialog"], [role="alertdialog"], [role="complementary"], aside, [data-sdk-popup="side-panel"]';

/**
 * The faults of a rendered table's rows: a row that opens a page must be a Tab stop with
 * the hover layer and a name; a row that opens nothing must have none of them. Pass `sideCardsBefore` (the count of
 * `SIDE_CARD_SELECTOR` matches before a row press) after a press to also fail a card that opened beside the table.
 */
export function rowOpensFaults(root: ParentNode, sideCardsBefore?: number): string[] {
  const faults: string[] = [];
  for (const row of root.querySelectorAll('[data-sdk-part="table-row"]')) {
    const opens = row.getAttribute('data-sdk-row-opens');
    const stop = row.getAttribute('tabindex') === '0';
    const layer = row.classList.contains('acc-tr-act');
    if (opens === 'page' && !(stop && layer)) faults.push(`${row.id}: ${WHY_ROW_PAGE}`);
    if (opens === 'nothing' && (stop || layer || row.hasAttribute('aria-label'))) faults.push(`${row.id}: ${WHY_ROW_NOTHING}`);
    if (opens !== 'page' && opens !== 'nothing') faults.push(`${row.id}: no data-sdk-row-opens`);
  }
  if (sideCardsBefore !== undefined) {
    const doc = (root as Node).ownerDocument ?? (root as Document);
    const now = doc.querySelectorAll(SIDE_CARD_SELECTOR).length;
    if (now > sideCardsBefore) faults.push(`a row press opened ${now - sideCardsBefore} card(s) beside the table: ${WHY_ROW_PAGE}`);
  }
  return faults;
}
