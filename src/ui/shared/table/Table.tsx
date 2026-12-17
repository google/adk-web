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
 * Sortable headers and resizable, content-fitted columns for a `<table>`: every table sorts from its column headers,
 * its columns resize, and by default each width fits its content. One hook and three pieces:
 *
 *   const table = useAccTable({ id, columns, rows, rowKey, initialSort });
 *   const { tableRef } = table;              // a binding of its own, so `table` reads as data (react-hooks/refs)
 *   <AdkScrollX>
 *     <table ref={tableRef} {...accTableLayout(table.widths)}>
 *       <AccColGroup columns={table.widths} />
 *       <AccTableHead id={id} table={table} />
 *       <tbody>{table.rows.map(…)}</tbody>      // cells in `table.columns` order
 *     </table>
 *   </AdkScrollX>
 *
 * The widths come from every row (`measureRows`: the rows before a filter, when the table has one), never from the order,
 * so a sort never moves a column; the person drags a header edge to resize, and the table keeps the content's width
 * (`accTableColumns.ts`). A column of names or words that may get narrower than its content (`shrink`) puts its text in
 * `ACC_CELL_TRUNCATE`, so it ends in an ellipsis instead of running into the next column.
 */
import React, { useCallback, useMemo, useState } from 'react';
import { cn } from '../../../lib/utils.ts';
import { DataTableHeaderCell } from '../../data-display/DataTable.tsx';
import { Tooltip } from '../../tooltip/Tooltip.tsx';
import type { ColumnFitOptions, ColumnSpec } from './tableColumns.ts';
import { ColumnResizeHandle } from './ColumnResizeHandle.tsx';
import { FilterHead, type HeaderFilterSpec } from './HeaderFilter.tsx';
import { ACC_TABLE_MEASURING } from './headIcons.ts';
import { SortButton } from './SortButton.tsx';
import { rowsSignature, measureAccTable, useTableColumns, type TableColumns } from './useTableColumns.ts';
import { useTableSort, type Sort, type SortColumn, type SortPersist, type TableSort } from './useTableSort.ts';

/** Text in a column that may get narrower than its content: one line, ending in an ellipsis. */
export const ACC_CELL_TRUNCATE = 'block min-w-0 truncate';

/** A row checkbox column's width, px, its padding included: the box's 40px target and its 8px overhang, on the edge. */
export const TABLE_SELECT_COLUMN_WIDTH = 44;

/** Every cell's side padding follows the fit (16px, tightening to 12px when the columns are short of room). */
const ACC_TABLE_PAD = '[&>*>tr>*]:[padding-inline:var(--acc-cell-pad)]';

export interface TableColumn<T> extends ColumnSpec, SortColumn<T> {
  /** The header's label. */
  label: React.ReactNode;
  /**
   * The column's plain name, for its resize edge's accessible name; defaults to `label` when it is text. With an empty
   * `label` (a row checkbox column) it is the header's screen-reader name.
   */
  name?: string;
  /** Right-aligned header (figures). */
  numeric?: boolean;
  /** Extra classes for the header cell. */
  headClassName?: string;
  /** A tooltip on the header (what a short header stands for). */
  hint?: string;
  /** A filter in the header cell it filters: the funnel after the label (`AccHeaderFilter.tsx`). */
  filter?: HeaderFilterSpec;
}

interface UseAccTableOptions<T> {
  /** The table's id: its widths (localStorage) and order (sessionStorage) persist under it. */
  id: string;
  columns: readonly TableColumn<T>[];
  /** The rows to show, in the table's own order. */
  rows: readonly T[];
  rowKey: (row: T) => string;
  /** The order the table opens in, as a column's sort; null keeps `rows`' order until a header is pressed. */
  initialSort: Sort | null;
  /** Every row the table can show (before a filter), so a filter never moves a column either. Default `rows`. */
  measureRows?: readonly T[];
  /**
   * What a row shows, when that changes while its key stays (figures that load, a time that ages: "9 minutes ago" to
   * "10 minutes ago"): a new value measures again, so the column still holds it. Never the order. Default `rowKey`.
   */
  measureKey?: (row: T) => string;
  fitOptions?: ColumnFitOptions;
  /**
   * `false`: no column edge moves, so the head draws no resize edge. For a table that had none before the kit drew it
   * (a move onto the kit adds no control); the widths still fit the content. Default true.
   */
  resize?: boolean;
  /** Where the column sort order persists (`session` for visit-scoped, `local` for browser-persisted). Default `session`. */
  persistSort?: SortPersist;
}

export interface Table<T> {
  /**
   * The table element's ref callback: it measures the columns and watches its scroller (its parent) for the room. Take it
   * out of the object before passing it to `ref` (`const { tableRef } = table`), so the rest of the object reads as data.
   */
  tableRef: (el: HTMLTableElement | null) => void;
  /** The shown columns, in order: draw the cells in this order. */
  columns: TableColumn<T>[];
  /** The rows to draw: sorted, plus the rest of `measureRows` during the one pass that measures. */
  rows: T[];
  sort: TableSort<T>;
  widths: TableColumns;
}

const NO_HANDLE = (): undefined => undefined;

export function useTable<T>({ id, columns, rows, rowKey, initialSort, measureRows, measureKey, fitOptions, resize = true, persistSort = 'session' }: UseAccTableOptions<T>): Table<T> {
  const sort = useTableSort({ id, columns, rows, initial: initialSort, persist: persistSort });
  // The table element in state, so a table that mounts after the hook (a view switch, data that loads) measures on arrival.
  const [tableEl, setTableEl] = useState<HTMLTableElement | null>(null);
  const basis = measureRows ?? rows;
  const signature = rowsSignature(basis.map(measureKey ?? rowKey));
  const wrapKeys = useMemo(() => columns.filter((c) => c.wrap).map((c) => c.key), [columns]);
  const fitted = useTableColumns({ id, specs: columns, signature, target: tableEl, measure: (el) => measureAccTable(el, wrapKeys), fitOptions });
  const widths = resize ? fitted : { ...fitted, handle: NO_HANDLE };
  const { roomRef } = widths;
  const tableRef = useCallback(
    (el: HTMLTableElement | null) => {
      setTableEl(el);
      roomRef(el?.parentElement ?? null);
    },
    [roomRef],
  );
  const byKey = useMemo(() => new Map(columns.map((c) => [c.key, c])), [columns]);
  const shown = useMemo(() => widths.shown.map((k) => byKey.get(k)!).filter(Boolean), [widths.shown, byKey]);
  const drawn = useMemo(() => {
    if (!widths.measuring || !measureRows) return sort.rows;
    // By key, not identity: a host may build its shown and measured rows as separate objects, and a row drawn twice
    // shares one React key (the Fleet group page's Extension rows did).
    const inRows = new Set(sort.rows.map(rowKey));
    return [...sort.rows, ...measureRows.filter((r) => !inRows.has(rowKey(r)))];
  }, [widths.measuring, measureRows, sort.rows, rowKey]);
  return { tableRef, columns: shown, rows: drawn, sort, widths };
}

/** The `<table>`'s classes and style: its content's width while it measures, then fixed widths that add up to the room. */
export function tableLayout(c: TableColumns): { className: string; style?: React.CSSProperties } {
  // Measured with every cell on the full padding, the padding the fit counts on, whatever padding a cell sets itself, and
  // every idle funnel holding its count pill's slot (`ACC_TABLE_MEASURING`).
  if (c.measuring) return { className: cn('w-max table-auto border-collapse', ACC_TABLE_PAD, ACC_TABLE_MEASURING), style: { ['--acc-cell-pad' as string]: '16px' } };
  if (!c.widths) return { className: 'w-full border-collapse' };
  const width = c.shown.reduce((t, k) => t + (c.widths![k] ?? 0), 0);
  return { className: cn('table-fixed border-collapse', ACC_TABLE_PAD), style: { width, ['--acc-cell-pad' as string]: `${c.pad}px` } };
}

/** One `<col>` per shown column with its width; nothing while the table measures. */
export const ColGroup: React.FC<{ columns: TableColumns }> = ({ columns }) =>
  columns.measuring || !columns.widths ? null : (
    <colgroup>
      {columns.shown.map((k) => (
        <col key={k} style={{ width: columns.widths![k] }} />
      ))}
    </colgroup>
  );

/**
 * One header cell: the label as a sort button when the column sorts (`AccSortButton`, `aria-sort` on the cell), its
 * tooltip when it has one, and the resize edge at its end when the column can move.
 */
/** Data attributes a pattern puts on every header cell (`data-sdk-part`), so its checks find them. */
type HeadData = Record<`data-${string}`, string | undefined>;

function AccHeaderCell<T>({
  id,
  column,
  sort,
  widths,
  className,
  data,
}: {
  id: string;
  column: TableColumn<T>;
  sort?: TableSort<T>;
  widths?: TableColumns;
  className?: string;
  data?: HeadData;
}) {
  const sorts = !!sort?.sortable(column.key);
  const bare = sorts ? (
    <SortButton
      id={`${id}-sort-${column.key}`}
      label={column.label}
      active={sort!.sort?.key === column.key}
      descending={sort!.arrowDescending(column.key)}
      onSort={() => sort!.press(column.key)}
      arrowFirst={column.numeric}
    />
  ) : (
    <span data-acc-head="" className="whitespace-nowrap">
      {column.label}
    </span>
  );
  // A filtered column: the label and its funnel, one measured unit (the outer `data-acc-head` is the one the fit reads).
  const label = column.filter ? (
    <FilterHead id={`${id}-filter-${column.key}`} filter={column.filter}>
      {bare}
    </FilterHead>
  ) : (
    bare
  );
  const handle = widths?.handle(column.key);
  const name = column.name ?? (typeof column.label === 'string' ? column.label : column.key);
  return (
    <DataTableHeaderCell
      {...data}
      data-col={column.key}
      numeric={column.numeric}
      onSortClick={sorts ? () => sort!.press(column.key) : undefined}
      aria-sort={sort?.ariaSort(column.key)}
      className={cn('whitespace-nowrap', column.headClassName, className)}
    >
      {column.hint ? (
        <Tooltip content={column.hint} placement="top">
          <span className="inline-flex">{label}</span>
        </Tooltip>
      ) : (
        label
      )}
      {/* A column with no visible label (a row checkbox's) still names its header for a screen reader. */}
      {column.label === '' && column.name ? <span className="sr-only">{column.name}</span> : null}
      {handle && <ColumnResizeHandle id={`${id}-resize-${column.key}`} handle={handle} column={name} />}
    </DataTableHeaderCell>
  );
}

/**
 * The head row: 32px, its labels Emphasized Body S in on-surface on its top line (the one table style), one
 * `AccHeaderCell` per shown column. No line under it: a table's lines run only between two body rows.
 */
export function TableHead<T>({
  id,
  table,
  className,
  cellData,
  headData,
}: {
  id: string;
  table: Table<T>;
  className?: string;
  cellData?: HeadData;
  headData?: HeadData;
}) {
  return (
    <thead {...headData}>
      <tr className={cn('whitespace-nowrap', className)}>
        {table.columns.map((c) => (
          <AccHeaderCell key={c.key} id={id} column={c} sort={table.sort} widths={table.widths} data={cellData} />
        ))}
      </tr>
    </thead>
  );
}
