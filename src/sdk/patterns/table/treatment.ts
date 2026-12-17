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
 * The `table` treatment contract (`checkTreatment` reads it): the measurable facts of the Home agents table's look,
 * per part. Class and attribute facts run anywhere; CSS facts run in a real browser (the gallery page, `#/tune/sdk`,
 * or a page that draws the pattern). A table drawn by hand carries no `data-sdk-pattern="table"`, so every fact fails
 * on it: the contract is how a check tells the pattern from a copy of it.
 */
// Patterns sit above `testing` in no tier, so the contract matches `TreatmentContract` (`testing/treatment.ts`)
// structurally (`as const`); the pattern's test passes it to `checkTreatment`, which type-checks the shape.
import { TABLE_GRID_ON } from '../../../ui/shared/table/tableGrid.ts';
import { missingConfigurableColumns } from './columnConfig.ts';

const WHY_CARD = '[table card alone] rules/table-card-alone.md: the section card holds the table alone, nothing above its head';
const WHY_KEYS = '[table keys] the Tab order of a plain table plus row keys: ArrowDown, ArrowUp, Home, End, Page Down, Page Up (createTableGrid, wired by ScrollX)';
const WHY_ACTIONS = '[table treatment] row actions: glyph buttons, then the row More (more_vert), end-aligned under "Actions"';
const WHY_SELECT = '[selection row] a row box per row, never a select-all box in the header (tables.27)';
const WHY_HEAD_INK = '[table treatment] rule 3: header labels in primary ink (text-ui-on-surface), every column alike';
const WHY_HEAD_LINE = '[table header] no line and no band under the head: a table draws lines only between two body rows';
const WHY_STICKY = '[sticky table header] rules/table-treatment.md rule 7: column headers stay sticky while scrolling through tall tables';
const WHY_HEADER_FILTERS =
  '[table header filters only] rules/table-treatment.md rule 2: never put a filter toggle, chip bar, or quick-filter button in a table header';
const WHY_ROW_COUNT =
  '[table row count] rules/table-treatment.md rule 1: the count after the title equals the number of rows currently in the table';
const WHY_CONFIGURE_COLUMNS =
  '[table configure all columns] rules/table-treatment.md rule 5: every rendered and available non-fixed column of a configurable table must appear in its Configure Columns catalog';
const WHY_ROW = '[row highlight] the row highlight (.acc-tr): a row that opens something lights whole on hover';
const WHY_CELL = '[table treatment] rule 3, D-106: 48px rows (h-12) of Body M in primary ink';
const WHY_STATUS = '[status words] a status cell is its words, error and warning words in their ink, no glyph or dot';
const WHY_COLUMNS = '[table overflow] columns fit their content and never hide; data-col names each one';

const transparent = (value: string) => value === 'transparent' || /^rgba\(0, 0, 0, 0\)$/.test(value);

const byId = (id: string): HTMLElement | null => (id && typeof document !== 'undefined' ? document.getElementById(id) : null);

/** Controls that belong in column headers (`HeaderFilter`), never in a table's section header. */
const HEADER_FILTER_CONTROL = '[data-unregistered-toggle], [data-sdk-part="section-header-end"], button[aria-pressed], [role="radiogroup"]';

/** The table header with this id carries no filter toggles, segmented switches, or persistent filter buttons. */
const noHeaderFilterControls = (id: string): boolean => {
  const header = byId(id);
  if (!header || !header.closest('[data-sdk-pattern="table"]')) return false;
  return header.querySelector(HEADER_FILTER_CONTROL) === null;
};

/**
 * The table header's count equals the number of rows currently in its table:
 * 0 draws no count element; N > 0 draws `N.toLocaleString('en-US')`. Loading skeletons carry no count.
 */
const headerCountMatchesRows = (id: string): boolean => {
  const header = byId(id);
  const root = header?.closest('[data-sdk-pattern="table"]');
  if (!header || !root) return false;
  if (root.hasAttribute('data-table-skeleton-section') || root.querySelector('[data-table-skeleton]')) return true;
  const grid = root.querySelector('[data-sdk-part="table-grid"]');
  if (!grid) return false;
  const declared = grid.getAttribute('data-table-row-count');
  const expected = declared !== null ? Number(declared) : grid.querySelectorAll('tbody tr').length;
  if (!Number.isFinite(expected) || expected < 0) return false;
  const countEl = header.querySelector('[data-sdk-part="section-header-count"]');
  if (expected === 0) return countEl === null;
  if (!countEl) return false;
  const visible = (countEl.querySelector('[aria-hidden="true"]')?.textContent ?? countEl.textContent ?? '').trim();
  return visible === expected.toLocaleString('en-US');
};

const splitCsv = (raw: string | null): string[] =>
  raw
    ? raw
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : [];

/**
 * When a table exposes a Configure Columns modal (`data-table-column-catalog`), every rendered and available non-fixed
 * column must appear in that catalog. Tables without column configuration pass.
 */
const everyColumnConfigurable = (id: string): boolean => {
  const grid = byId(id);
  if (!grid) return false;
  const rawCatalog = grid.getAttribute('data-table-column-catalog');
  if (rawCatalog === null) return true;
  const renderedKeys = Array.from(grid.querySelectorAll('thead th[data-col]'), (th) => th.getAttribute('data-col') ?? '').filter(Boolean);
  return (
    missingConfigurableColumns({
      renderedKeys,
      catalogKeys: splitCsv(rawCatalog),
      fixedKeys: splitCsv(grid.getAttribute('data-table-fixed-columns')),
      availableKeys: splitCsv(grid.getAttribute('data-table-available-columns')),
    }).length === 0
  );
};

export const tableTreatment = {
  pattern: 'table',
  // An untitled table draws no header; a table with no rows draws no row, cell or status; actions and selection are optional.
  optional: ['header', 'row', 'cell', 'status', 'actions', 'select'],
  parts: {
    root: [{ kind: 'attr', name: 'data-sdk-pattern', expect: 'table', why: WHY_CARD }],
    header: [
      { kind: 'attr', name: 'id', expect: noHeaderFilterControls, why: WHY_HEADER_FILTERS },
      { kind: 'attr', name: 'id', expect: headerCountMatchesRows, why: WHY_ROW_COUNT },
    ],
    card: [{ kind: 'attr', name: 'data-section-card', expect: '', why: WHY_CARD }],
    scroller: [{ kind: 'attr', name: 'data-acc-sticky-head', expect: 'on', why: WHY_STICKY }],
    grid: [
      { kind: 'attr', name: TABLE_GRID_ON, expect: '', why: WHY_KEYS },
      { kind: 'attr', name: 'id', expect: everyColumnConfigurable, why: WHY_CONFIGURE_COLUMNS },
    ],
    thead: [
      { kind: 'css', property: 'position', expect: (v: string) => v === 'sticky' || v === 'relative', why: WHY_STICKY },
      { kind: 'css', property: 'z-index', expect: (v: string) => Number(v) >= 5, why: WHY_STICKY },
    ],
    head: [
      { kind: 'class', includes: 'text-ui-on-surface', why: WHY_HEAD_INK },
      { kind: 'attr', name: 'data-col', expect: /\S/, why: WHY_COLUMNS },
      // The reset gives every element a solid style at zero width, so the width says whether a line draws.
      { kind: 'css', property: 'border-bottom-width', expect: (v: string) => parseFloat(v) === 0, why: WHY_HEAD_LINE },
      { kind: 'css', property: 'background-color', expect: transparent, why: WHY_HEAD_LINE },
      { kind: 'css', property: 'background-image', expect: 'none', why: WHY_HEAD_LINE },
    ],
    row: [{ kind: 'class', includes: 'acc-tr', why: WHY_ROW }],
    cell: [
      { kind: 'class', includes: 'h-12', why: WHY_CELL },
      { kind: 'class', includes: 'body-medium', why: WHY_CELL },
      { kind: 'class', includes: 'text-ui-on-surface', why: WHY_CELL },
      { kind: 'attr', name: 'data-col', expect: /\S/, why: WHY_COLUMNS },
    ],
    status: [
      { kind: 'class', includes: 'body-medium', why: WHY_STATUS },
      { kind: 'attr', name: 'data-tone', expect: /^(error|warning|neutral)$/, why: WHY_STATUS },
    ],
    actions: [{ kind: 'class', includes: 'justify-end', why: WHY_ACTIONS }],
    select: [{ kind: 'class', includes: 'inline-flex', why: WHY_SELECT }],
  },
} as const;
