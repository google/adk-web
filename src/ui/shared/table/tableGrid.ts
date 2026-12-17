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
 * Row keys for every kit table, added on top of the Tab order the table already has, with no visual
 * change at rest. `ScrollX` binds it to the table it scrolls, so a table drawn by hand moves like one drawn by the
 * `table` pattern, and no call site changes.
 *
 * The table keeps its Tab order: every link, button, checkbox, menu button, row target and resize edge stays a Tab stop,
 * and the kit changes no `tabindex`. The role stays `table` (no `grid`, no Enter or F2 to enter a cell). While focus is
 * on a control in a body row, ArrowDown and ArrowUp move to the matching control of the next and the previous row (the
 * same column and the same place in the cell; when that cell has no control, the row's first control), Home and End go
 * to the first and the last row, Page Down and Page Up move by a page of rows. A row with no control is passed over.
 *
 * The keys do nothing in a text field or a select, with a modifier (Control or Command with Page Up or Page Down switch
 * browser tabs), during composition, inside a nested composite (a menu, a listbox, a radio group, a toolbar), on a
 * control that uses them itself (a select trigger's ArrowDown opens its listbox, an open popup keeps its keys, a resize
 * edge moves on its arrows), or when a cell's own handler already took the key (`defaultPrevented`: a menu button that
 * opens on ArrowDown). A closed popup trigger that does not open on the arrows (a hover card's trigger, a More menu)
 * leaves them to the rows. At the first or the last row the key does nothing, so
 * the page scrolls as before.
 *
 * It keeps no model: each key press reads the rows from the DOM, so rows that sort, filter, load, hide or come back from
 * an `inert` hold (a modal, the onboarding) always move. A control that CSS hides, a
 * disabled one or one under `inert` is never a target (the kernel's `canFocus`). A table with a role of its own (a
 * `grid` or `treegrid` that moves itself), or `data-sdk-grid="off"` on it or its scroller, is left alone.
 *
 * The keys arrive through React's bubbling `onKeyDown` on the scroller, after the cells' own handlers. A cell control
 * that stops every keydown therefore blocks them: stop only the keys the control uses (Enter and Space for a button in a
 * clickable row). A design guard test guards that.
 */
import { moveIndex } from '../../../sdk/core/focus/collection.ts';
import { canFocus, focusElement, isTypingTarget } from '../../../sdk/core/kernel/dom.ts';

/** Marks a table (or its scroller) whose keys the kit leaves alone. */
const TABLE_GRID_OFF = 'data-sdk-grid';
/** Set on a bound table while the kit adds its row keys, for checks and the census. */
export const TABLE_GRID_ON = 'data-table-grid';

/** The keys the kit adds. */
const TABLE_ROW_KEYS = ['ArrowDown', 'ArrowUp', 'Home', 'End', 'PageDown', 'PageUp'] as const;
type RowKey = (typeof TABLE_ROW_KEYS)[number];

const FOCUSABLE =
  'a[href], area[href], button, input:not([type="hidden"]), select, textarea, summary, iframe, [contenteditable=""], [contenteditable="true"], [tabindex]';
/** A table with one of these roles moves its own focus. */
const OWN_ROLES = new Set(['grid', 'treegrid', 'presentation', 'none', 'listbox', 'tree']);
/** Roles that use the arrows, Home and End themselves: on the target or around it inside the cell. */
const KEY_ROLES = new Set([
  'textbox',
  'searchbox',
  'combobox',
  'slider',
  'spinbutton',
  'scrollbar',
  'separator',
  'listbox',
  'option',
  'menu',
  'menubar',
  'menuitem',
  'menuitemcheckbox',
  'menuitemradio',
  'grid',
  'gridcell',
  'tree',
  'treeitem',
  'treegrid',
  'radiogroup',
  'radio',
  'tablist',
  'tab',
  'toolbar',
]);
/** Rows a page key moves when no row has a height (no layout, as in jsdom). */
const PAGE_FALLBACK = 10;

export interface TableGrid {
  /** Hand the scroller's key presses here (React `onKeyDown`, after the cells' own handlers). */
  keydown(event: KeyboardEvent): void;
  /** Marks the table again now (tests; the observer does it on every change). */
  refresh(): void;
  destroy(): void;
}

/** The table a scroller draws: its first `<table>` that sits in no other table inside the host. */
function tableIn(host: HTMLElement): HTMLTableElement | null {
  for (const table of host.querySelectorAll('table')) {
    const outer = table.parentElement?.closest('table');
    if (!outer || !host.contains(outer)) return table;
  }
  return null;
}

/** Whether the kit should add keys to this table. */
function wanted(host: HTMLElement, table: HTMLTableElement | null): table is HTMLTableElement {
  if (!table) return false;
  if (host.getAttribute(TABLE_GRID_OFF) === 'off' || table.getAttribute(TABLE_GRID_OFF) === 'off') return false;
  const role = table.getAttribute('role');
  return !(role && OWN_ROLES.has(role));
}

const isRowKey = (key: string): key is RowKey => (TABLE_ROW_KEYS as readonly string[]).includes(key);

/** The table's body rows, in order (every `<tbody>`; the head and the foot are not rows the keys move through). */
function bodyRows(table: HTMLTableElement): HTMLTableRowElement[] {
  return [...table.tBodies].flatMap((body) => [...body.rows]);
}

/** Tab stops a person reaches in a cell, outermost first, in page order (a nested table's are its own). */
function controlsIn(cell: HTMLTableCellElement, table: HTMLTableElement): HTMLElement[] {
  const out: HTMLElement[] = [];
  for (const el of cell.querySelectorAll<HTMLElement>(FOCUSABLE)) {
    if (el.tabIndex < 0 || !canFocus(el)) continue;
    if (el.closest('table') !== table) continue;
    if (out.some((outer) => outer.contains(el))) continue;
    out.push(el);
  }
  return out;
}

/** Whether a row is itself a Tab stop (a `<tr tabindex="0">` that opens something). */
const isRowTarget = (row: HTMLTableRowElement): boolean => row.hasAttribute('tabindex') && row.tabIndex >= 0 && canFocus(row);

/** Each cell of a row with the column it starts in (`colspan` counted). */
function cellsOf(row: HTMLTableRowElement): { cell: HTMLTableCellElement; col: number; span: number }[] {
  let col = 0;
  return [...row.cells].map((cell) => {
    const span = Math.max(1, cell.colSpan || 1);
    const entry = { cell, col, span };
    col += span;
    return entry;
  });
}

/** A row's Tab stops in order: the row when it is a target, then each cell's controls. */
function rowStops(row: HTMLTableRowElement, table: HTMLTableElement): HTMLElement[] {
  const stops: HTMLElement[] = isRowTarget(row) ? [row] : [];
  for (const { cell } of cellsOf(row)) stops.push(...controlsIn(cell, table));
  return stops;
}

/** Whether the target, or a composite around it inside its cell, uses this key itself. */
function ownsKey(target: HTMLElement, cell: HTMLElement | null, key: RowKey): boolean {
  if (isTypingTarget(target)) return true;
  if (target.getAttribute('aria-expanded') === 'true') return true;
  // A value picker's trigger opens its listbox on ArrowDown and ArrowUp by its pattern (APG combobox). A menu button
  // that opens on the arrows takes the key itself (`defaultPrevented`, checked before this); a closed menu button that
  // does not, and a dialog trigger (a hover card on a Status or Owner cell), leave the arrows to the rows.
  if (target.getAttribute('aria-haspopup') === 'listbox' && (key === 'ArrowDown' || key === 'ArrowUp')) return true;
  const stop = cell ?? target;
  for (let node: HTMLElement | null = target; node; node = node.parentElement) {
    const role = node.getAttribute('role');
    if (role && KEY_ROLES.has(role)) return true;
    if (node === stop) break;
  }
  return false;
}

/** Rows a page key moves: how many rows fit in the window, less one so the last row seen stays in view. */
function pageSize(row: HTMLElement): number {
  const height = row.getBoundingClientRect().height;
  const view = row.ownerDocument.defaultView?.innerHeight ?? 0;
  if (!(height > 0) || !(view > 0)) return PAGE_FALLBACK;
  return Math.max(1, Math.floor(view / height) - 1);
}

/** The row a key moves to among the rows that hold a stop, or undefined when it stays. */
function rowFor(live: HTMLTableRowElement[], rows: HTMLTableRowElement[], from: HTMLTableRowElement, key: RowKey): HTMLTableRowElement | undefined {
  if (!live.length) return undefined;
  if (key === 'Home' || key === 'End') return live[moveIndex(0, key === 'Home' ? 'first' : 'last', live.length, false)];
  const forward = key === 'ArrowDown' || key === 'PageDown';
  const steps = key === 'ArrowDown' || key === 'ArrowUp' ? 1 : pageSize(from);
  // Where `from` sits among the live rows (a row with no stop of its own sits between two).
  const at = rows.indexOf(from);
  const before = live.filter((r) => rows.indexOf(r) < at).length;
  const own = live.includes(from);
  const start = own ? before : forward ? before - 1 : before;
  const index = Math.min(live.length - 1, Math.max(0, start + (forward ? steps : -steps)));
  return live[index];
}

/**
 * Binds the row keys to the table inside `host` (a table's scroller), now and whenever one mounts there. Returns the
 * handle; call `destroy` when the host leaves.
 */
export function createTableGrid(host: HTMLElement): TableGrid {
  let destroyed = false;
  let marked: HTMLTableElement | null = null;

  function refresh() {
    if (destroyed) return;
    const table = tableIn(host);
    const next = wanted(host, table) ? table : null;
    if (marked && marked !== next) marked.removeAttribute(TABLE_GRID_ON);
    if (next && !next.hasAttribute(TABLE_GRID_ON)) next.setAttribute(TABLE_GRID_ON, '');
    marked = next;
  }

  const observer = typeof MutationObserver === 'undefined' ? null : new MutationObserver(refresh);
  observer?.observe(host, { childList: true, subtree: true, attributes: true, attributeFilter: ['role', TABLE_GRID_OFF] });
  refresh();

  /** The stop a key moves to, or null when focus stays (an edge, a key the control uses, no row with a stop). */
  function destination(table: HTMLTableElement, target: HTMLElement, key: RowKey): HTMLElement | null {
    const row = target.closest('tr');
    if (!row || row.closest('table') !== table || row.parentElement?.tagName !== 'TBODY') return null;
    const cell = target === row ? null : (target.closest('td, th') as HTMLTableCellElement | null);
    if (target !== row && (!cell || cell.closest('tr') !== row)) return null;
    if (ownsKey(target, cell, key)) return null;

    const rows = bodyRows(table);
    const stops = new Map<HTMLTableRowElement, HTMLElement[]>();
    for (const r of rows) stops.set(r, rowStops(r, table));
    const live = rows.filter((r) => (stops.get(r) ?? []).length > 0);
    const to = rowFor(live, rows, row, key);
    if (!to || to === row) return null;

    const toStops = stops.get(to) ?? [];
    if (target === row) return isRowTarget(to) ? to : (toStops[0] ?? null);
    // The same column and the same place in the cell; else the row's first stop.
    const here = cellsOf(row).find((entry) => entry.cell === cell);
    const index = cell ? Math.max(0, controlsIn(cell, table).findIndex((c) => c === target || c.contains(target))) : 0;
    const there = here ? cellsOf(to).find((entry) => entry.col <= here.col && here.col < entry.col + entry.span) : undefined;
    const controls = there ? controlsIn(there.cell, table) : [];
    return controls[Math.min(index, controls.length - 1)] ?? toStops[0] ?? null;
  }

  function keydown(event: KeyboardEvent) {
    if (destroyed || event.defaultPrevented || !isRowKey(event.key)) return;
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.isComposing || event.keyCode === 229) return;
    const table = tableIn(host);
    if (!wanted(host, table)) return;
    const target = event.target;
    if (!(target instanceof HTMLElement) || !table.contains(target)) return;
    const to = destination(table, target, event.key);
    if (!to || !focusElement(to)) return;
    event.preventDefault();
    if (typeof to.scrollIntoView === 'function') to.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  return {
    keydown,
    refresh,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      observer?.disconnect();
      marked?.removeAttribute(TABLE_GRID_ON);
      marked = null;
    },
  };
}
