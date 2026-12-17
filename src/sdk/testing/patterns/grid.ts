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

// The WAI-ARIA grid pattern (data and layout grids): a named grid of rows and cells, one Tab stop, arrows by cell
// (Left and Right swapped in right-to-left text), Home and End along the row, Control with them to the corners.

import { canFocus, tabbables } from '../../core/kernel/dom.ts';
import { isRTL } from '../../core/kernel/env.ts';
import { accessibleName, danglingReferences, describe, isDisabled, isShown, roleOf } from '../aria.ts';
import type { PatternDefinition, PatternRule, RuleContext } from '../engine.ts';

interface GridShared {
  grid: HTMLElement | null;
}

const CELL_ROLES = ['gridcell', 'columnheader', 'rowheader'];
const shared = (context: RuleContext) => context.shared as unknown as GridShared;

const rowsOf = (grid: HTMLElement) =>
  [...grid.querySelectorAll<HTMLElement>('[role="row"]')].filter((row) => row.closest('[role="grid"]') === grid && isShown(row));
const cellsOf = (row: HTMLElement) =>
  [...row.querySelectorAll<HTMLElement>(CELL_ROLES.map((role) => `[role="${role}"]`).join(','))].filter((cell) => cell.closest('[role="row"]') === row);
/** The element in a cell that takes focus: the cell itself, else its one focusable control. */
function focusTarget(cell: HTMLElement): HTMLElement | null {
  const own: boolean = canFocus(cell);
  if (own) return cell;
  return tabbables(cell)[0] ?? [...cell.querySelectorAll<HTMLElement>('[tabindex]')].find((el) => canFocus(el)) ?? null;
}
const navigable = (cell: HTMLElement) => !!focusTarget(cell) && !isDisabled(cell);

/** The row and column of the cell holding focus, or null. */
function where(context: RuleContext): { row: number; col: number } | null {
  const grid = shared(context).grid as HTMLElement;
  const active = context.doc.activeElement;
  const rows = rowsOf(grid);
  for (let row = 0; row < rows.length; row++) {
    const col = cellsOf(rows[row] as HTMLElement).findIndex((cell) => cell === active || cell.contains(active));
    if (col !== -1) return { row, col };
  }
  return null;
}
const cellAt = (context: RuleContext, row: number, col: number) => {
  const line = rowsOf(shared(context).grid as HTMLElement)[row];
  return line ? cellsOf(line)[col] : undefined;
};

/** Focuses the grid's Tab stop, the way Tab enters it. */
async function enter(context: RuleContext): Promise<boolean> {
  if (where(context)) return true;
  const grid = shared(context).grid as HTMLElement;
  const stop = tabbables(grid)[0];
  if (!stop) return false;
  await context.step(() => stop.focus());
  return !!where(context);
}

/** The first navigable cell past `from` going by `dr`, `dc`, for the expected landing spot. */
function expectedStep(context: RuleContext, from: { row: number; col: number }, dr: number, dc: number) {
  for (let row = from.row + dr, col = from.col + dc; ; row += dr, col += dc) {
    const cell = cellAt(context, row, col);
    if (!cell) return null;
    if (navigable(cell)) return cell;
  }
}

/** Where a grid keeps selection: on rows or on cells (whichever carries aria-selected), or null when it has none. */
function selectionLevel(grid: HTMLElement): { level: 'row' | 'cell'; items: HTMLElement[] } | null {
  const rows = rowsOf(grid);
  const cells = rows.flatMap((row) => cellsOf(row).filter((cell) => roleOf(cell) === 'gridcell'));
  const multi = grid.getAttribute('aria-multiselectable') === 'true';
  if (rows.some((row) => row.hasAttribute('aria-selected'))) {
    // Header rows (only column headers) are not selectable.
    return { level: 'row', items: rows.filter((row) => cellsOf(row).some((cell) => roleOf(cell) === 'gridcell')) };
  }
  if (cells.some((cell) => cell.hasAttribute('aria-selected')) || multi) return { level: 'cell', items: cells };
  return null;
}
const isSelected = (el: HTMLElement) => el.getAttribute('aria-selected') === 'true';

const rules: PatternRule[] = [
  {
    id: 'present',
    title: 'A grid is present',
    run(context) {
      if (!shared(context).grid) context.fail('has no element with role grid (APG grid).', context.root);
    },
  },
  {
    id: 'name',
    title: 'The grid has a name',
    requires: ['present'],
    run(context) {
      const grid = shared(context).grid as HTMLElement;
      const named = grid.hasAttribute('aria-label') || grid.hasAttribute('aria-labelledby');
      if (!named || !accessibleName(grid)) context.fail('needs aria-label or aria-labelledby (APG grid).', grid);
    },
  },
  {
    id: 'structure',
    title: 'Rows hold cells with grid cell roles',
    requires: ['present'],
    run(context) {
      const grid = shared(context).grid as HTMLElement;
      const rows = rowsOf(grid);
      if (!rows.length) return context.fail('owns no row; a grid holds elements with role row (APG grid).', grid);
      for (const row of rows) if (!cellsOf(row).length) context.fail('a row holds no gridcell, columnheader or rowheader (APG grid).', row);
      const strays = [...grid.querySelectorAll<HTMLElement>('[role="gridcell"]')].filter((cell) => !cell.closest('[role="row"]'));
      for (const stray of strays) context.fail('a gridcell outside any row (APG grid).', stray);
    },
  },
  {
    id: 'references',
    title: 'Every id reference resolves',
    requires: ['present'],
    run(context) {
      for (const { el, attribute, id } of danglingReferences(shared(context).grid as HTMLElement)) {
        context.fail(`${attribute} points at "${id}", which is not in the page (ARIA).`, el);
      }
    },
  },
  {
    id: 'one-tab-stop',
    title: 'The grid is one Tab stop',
    requires: ['structure'],
    run(context) {
      const stops = tabbables(shared(context).grid as HTMLElement);
      if (stops.length > 1) context.fail(`${stops.length} elements in the grid are Tab stops; keep one and move with the arrows (APG grid).`, stops[1]);
      if (!stops.length) context.fail('nothing in the grid is a Tab stop, so Tab skips it (APG grid).', shared(context).grid);
    },
  },
  {
    id: 'arrow-keys',
    title: 'The arrows move one cell, Left and Right swapped in right-to-left text',
    requires: ['one-tab-stop'],
    async run(context) {
      if (!(await enter(context))) return context.skip('needs a cell that can take focus');
      const grid = shared(context).grid as HTMLElement;
      const rtl = isRTL(grid);
      const checks: [string, number, number][] = [
        [rtl ? 'ArrowLeft' : 'ArrowRight', 0, 1],
        ['ArrowDown', 1, 0],
        [rtl ? 'ArrowRight' : 'ArrowLeft', 0, -1],
        ['ArrowUp', -1, 0],
      ];
      for (const [key, dr, dc] of checks) {
        const from = where(context);
        if (!from) return context.fail(`focus left the grid before ${key} (APG grid).`, grid);
        const expected = expectedStep(context, from, dr, dc);
        const fromCell = cellAt(context, from.row, from.col) as HTMLElement;
        await context.press(key);
        const now = where(context);
        const landed = now ? cellAt(context, now.row, now.col) : null;
        if (expected && landed !== expected) {
          return context.fail(`${key} from ${describe(fromCell)} went to ${describe(context.doc.activeElement)}, not ${describe(expected)} (APG grid).`, fromCell);
        }
        if (!expected && landed !== fromCell) {
          return context.fail(`${key} at the grid's edge moved focus to ${describe(context.doc.activeElement)}; it stays (APG grid).`, fromCell);
        }
      }
    },
  },
  {
    id: 'home-end',
    title: "Home and End move to the row's first and last cells",
    requires: ['arrow-keys'],
    async run(context) {
      if (!(await enter(context))) return context.skip('needs a cell that can take focus');
      const from = where(context) as { row: number; col: number };
      const row = rowsOf(shared(context).grid as HTMLElement)[from.row] as HTMLElement;
      const cells = cellsOf(row).filter(navigable);
      await context.press('End');
      if (where(context)?.row !== from.row || cellAt(context, from.row, where(context)?.col ?? -1) !== cells.at(-1)) {
        context.fail(`End went to ${describe(context.doc.activeElement)}, not the last cell of its row (APG grid).`, cells.at(-1));
      }
      await context.press('Home');
      if (cellAt(context, from.row, where(context)?.col ?? -1) !== cells[0]) {
        context.fail(`Home went to ${describe(context.doc.activeElement)}, not the first cell of its row (APG grid).`, cells[0]);
      }
    },
  },
  {
    id: 'control-home-end',
    title: "Control with Home and End moves to the grid's first and last cells",
    requires: ['arrow-keys'],
    async run(context) {
      if (!(await enter(context))) return context.skip('needs a cell that can take focus');
      const all = rowsOf(shared(context).grid as HTMLElement).flatMap((row) => cellsOf(row)).filter(navigable);
      await context.press('Control+End');
      const atEnd = where(context);
      if (!atEnd || cellAt(context, atEnd.row, atEnd.col) !== all.at(-1)) {
        context.fail(`Control+End went to ${describe(context.doc.activeElement)}, not the grid's last cell (APG grid).`, all.at(-1));
      }
      await context.press('Control+Home');
      const atStart = where(context);
      if (!atStart || cellAt(context, atStart.row, atStart.col) !== all[0]) {
        context.fail(`Control+Home went to ${describe(context.doc.activeElement)}, not the grid's first cell (APG grid).`, all[0]);
      }
    },
  },
];

rules.push(
  {
    id: 'selected-state',
    title: 'A grid that selects marks every selectable row or cell with aria-selected',
    requires: ['structure'],
    run(context) {
      const grid = shared(context).grid as HTMLElement;
      const found = selectionLevel(grid);
      if (!found) return context.pass('the grid does not select');
      const { level, items } = found;
      for (const item of items) {
        const value = item.getAttribute('aria-selected');
        if (value !== 'true' && value !== 'false') {
          context.fail(`a selectable ${level} needs aria-selected="true" or "false"; this one has ${value === null ? 'none' : `"${value}"`} (APG grid).`, item);
        }
      }
      const selected = items.filter(isSelected);
      if (selected.length > 1 && grid.getAttribute('aria-multiselectable') !== 'true') {
        context.fail(`${selected.length} ${level}s are selected; a grid that selects more than one needs aria-multiselectable="true" (APG grid).`, grid);
      }
    },
  },
  {
    id: 'shift-arrow-extends',
    title: 'In a multi-select grid, Shift with an arrow extends the selection to the next row or cell',
    requires: ['arrow-keys', 'selected-state'],
    async run(context) {
      const grid = shared(context).grid as HTMLElement;
      if (grid.getAttribute('aria-multiselectable') !== 'true') return context.pass('the grid selects one item at most');
      if (!(await enter(context))) return context.skip('needs a cell that can take focus');
      const found = selectionLevel(grid);
      if (!found) return context.skip('no selectable rows or cells');
      const from = where(context) as { row: number; col: number };
      const down = expectedStep(context, from, 1, 0);
      const up = expectedStep(context, from, -1, 0);
      const [key, target] = down ? ['Shift+ArrowDown', down] : up ? ['Shift+ArrowUp', up] : [null, null];
      if (!key || !target) return context.skip('needs a second row to extend into');
      const fromCell = cellAt(context, from.row, from.col) as HTMLElement;
      const owner = (cell: HTMLElement) => (found.level === 'row' ? (cell.closest('[role="row"]') as HTMLElement) : cell);
      await context.press(key);
      // Focus may follow the range's end or stay on its anchor (a spreadsheet), but it stays in the grid.
      const now = where(context);
      const landed = now ? cellAt(context, now.row, now.col) : null;
      if (landed !== target && landed !== fromCell) {
        return context.fail(`${key} from ${describe(fromCell)} moved focus to ${describe(context.doc.activeElement)}; it stays on the anchor or moves to ${describe(target)} (APG grid).`, fromCell);
      }
      const start = owner(fromCell);
      const end = owner(target);
      if (!isSelected(start) || !isSelected(end)) {
        context.fail(`${key} should select both ${describe(start)} and ${describe(end)}; aria-selected reads "${start.getAttribute('aria-selected')}" and "${end.getAttribute('aria-selected')}" (APG grid).`, end);
      }
    },
  },
);

export const pattern: PatternDefinition = {
  name: 'grid',
  locate(context) {
    const { root, doc } = context;
    const grid =
      (roleOf(root) === 'grid' && isShown(root) ? (root as HTMLElement) : null) ??
      [...root.querySelectorAll<HTMLElement>('[role="grid"]')].find((el) => isShown(el)) ??
      [...doc.querySelectorAll<HTMLElement>('[role="grid"]')].filter((el) => isShown(el)).at(-1) ??
      null;
    shared(context).grid = grid;
    return grid;
  },
  rules,
};
