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

import React, { useState } from 'react';
import { Icon } from '../../styles/Icons.tsx';
import { Checkbox } from '../switches-controls/Checkbox.tsx';
import { IconButton } from '../actions/IconButton.tsx';
import { Tooltip } from '../tooltip/Tooltip.tsx';
import { Menu } from '../menu/Menu.tsx';
import { MenuItem } from '../menu/MenuItem.tsx';
import { TR_DIVIDER_BELOW } from '../foundation/Divider.tsx';
import { ACC_ROW_FOCUS } from '../shared/hoverInk.ts';
import { DATA_TABLE_NEXT_PAGE, DATA_TABLE_PREVIOUS_PAGE, DATA_TABLE_ROWS_PER_PAGE, DATA_TABLE_SELECT_ROW } from '../../copy.ts';

const cn = (...classes: (string | undefined | null | false)[]) => classes.filter(Boolean).join(' ');

// True when a caller's className already sets an ink color (a lumi class or an
// arbitrary color). Two text-color utilities on one element resolve by CSS
// order, not class order, so the cell's default ink is dropped instead.
const hasInk = (className?: string) => /(?:^|\s)text-(?:ui-|\[(?:color:|var\(|#))/.test(className ?? '');

// --- DataTableCell ---
// A cell that takes keyboard focus (a page that hands it focus) shows the 2px on-surface ring inside its edge, on
// keyboard focus only. Nothing shows at rest or on a click. The table's row keys move between the controls in the
// cells (`shared/table/tableGrid.ts`), never the cells themselves.
interface DataTableCellProps extends React.TdHTMLAttributes<HTMLTableCellElement> {
  numeric?: boolean;
}
export const DataTableCell = React.forwardRef<HTMLTableCellElement, DataTableCellProps>(({ children, className, numeric = false, ...props }, ref) => (
  <td
    ref={ref}
    className={cn(
      'h-12 px-4 body-medium',
      ACC_ROW_FOCUS,
      !hasInk(className) && 'text-ui-on-surface',
      numeric ? 'text-right' : 'text-left',
      className
    )}
    {...props}
  >
    {children}
  </td>
));
DataTableCell.displayName = 'DataTableCell';

// --- DataTableRow ---
interface DataTableRowProps extends React.HTMLAttributes<HTMLTableRowElement> {
  /** A selected row keeps its accent-container fill; the hover layer paints over the fill. */
  selected?: boolean;
  /** The row whose detail is open (not selected): the surface-dim fill, the hover layer over it like a selected row. */
  current?: boolean;
  /**
   * Paint the hover state layer across the row (default). Pass `false` for a
   * row that does nothing (hover highlights the container, never underlines).
   */
  hoverLayer?: boolean;
  /**
   * The hairline under the row (default), across the row (`TR_DIVIDER_BELOW`): the row's text and line share one
   * extent, the content's; the fill reaches 8px past it. The table's last row draws none, so the lines only part two
   * rows. Pass `false` when the next row continues this one (an expanded row's detail).
   */
  divider?: boolean;
}
export const DataTableRow = React.forwardRef<HTMLTableRowElement, DataTableRowProps>(({ children, className, selected = false, current = false, hoverLayer = true, divider = true, ...props }, ref) => (
  <tr
    ref={ref}
    aria-selected={selected}
    className={cn(
      // The row's highlight (hover, pressed, selected, current) takes the list row's shape and reach: the cells paint it, rounded at the ends and 8px past the content (`.acc-tr` in index.css).
      'acc-tr',
      divider && TR_DIVIDER_BELOW,
      selected ? 'acc-tr-selected' : current && 'acc-tr-current',
      hoverLayer && 'acc-tr-act',
      className
    )}
    {...props}
  >
    {children}
  </tr>
));
DataTableRow.displayName = 'DataTableRow';

// --- DataTableHeaderCell ---
// The one table style (as Home's canvas table): a 32px header row, 48px rows, hairlines only between two
// rows: none under the header row, none under the last row. The labels are Emphasized Body S in on-surface, every column
// alike, on the header row's top line
//: the cell aligns to the top with no padding above, and its content is one label line tall, so a
// taller control in it (a funnel, a checkbox) centres on that line and overhangs it. In a section card the label then
// sits 24px from the card's top, as from its start.
interface DataTableHeaderCellProps extends React.ThHTMLAttributes<HTMLTableCellElement> {
  numeric?: boolean;
  sortDirection?: 'asc' | 'desc';
  onSortClick?: () => void;
}
export const DataTableHeaderCell = React.forwardRef<HTMLTableCellElement, DataTableHeaderCellProps>(({ children, className, numeric = false, sortDirection, onSortClick, ...props }, ref) => {
  const sortIcon = sortDirection === 'asc' ? 'arrow_upward' : sortDirection === 'desc' ? 'arrow_downward' : null;

  const content = (
    <div className={cn('flex h-[1lh] items-center gap-1', numeric ? 'justify-end' : 'justify-start')}>
      {children}
      {sortIcon && <Icon className="text-[18px]">{sortIcon}</Icon>}
    </div>
  );

  return (
    <th
      ref={ref}
      aria-sort={sortDirection ? (sortDirection === 'asc' ? 'ascending' : 'descending') : 'none'}
      className={cn(
        'h-8 px-4 py-0 align-top body-small-emphasized',
        'group/th relative',
        ACC_ROW_FOCUS,
        !hasInk(className) && 'text-ui-on-surface',
        numeric ? 'text-right' : 'text-left',
        onSortClick && 'cursor-pointer',
        className
      )}
      onClick={
        onSortClick
          ? (e) => {
              // Ignore portaled menu clicks and nested controls (sort button, filter funnel, resize handle) that handle their own press.
              if (!(e.target instanceof Element) || !e.currentTarget.contains(e.target)) return;
              if (e.target !== e.currentTarget && e.target.closest('button, [role="separator"], [role="menu"], a, input')) return;
              onSortClick();
            }
          : undefined
      }
      {...props}
    >
      {content}
    </th>
  );
});
DataTableHeaderCell.displayName = 'DataTableHeaderCell';

// No header cell selects all rows: rows are picked one by one.

// --- DataTableRowSelectorCell ---
interface DataTableRowSelectorCellProps {
    checked: boolean;
    onChange: (checked: boolean) => void;
    className?: string;
}
const DataTableRowSelectorCell: React.FC<DataTableRowSelectorCellProps> = ({ checked, onChange, className }) => (
    <DataTableCell className={cn("w-[72px] p-4", className)}>
        <Checkbox checked={checked} onChange={onChange} aria-label={DATA_TABLE_SELECT_ROW} />
    </DataTableCell>
);
DataTableRowSelectorCell.displayName = 'DataTableRowSelectorCell';

// --- DataTable ---
interface DataTableProps extends React.HTMLAttributes<HTMLDivElement> {
  /**
   * When true, the inner `<table>` uses `border-separate` (with zero spacing)
   * instead of the default `border-collapse`. This is required for rows to show
   * rounded corners on hover — `border-radius` on table cells is ignored by
   * browsers under `border-collapse: collapse`. Note: in separate mode, borders
   * on `<tr>` don't render, so dividers must be applied to the cells instead.
   * Defaults to false (collapsed) to preserve existing table behavior.
   */
  separateRows?: boolean;
  /** The table's accessible name, when no visible title names it. */
  label?: string;
  /** The id of the visible title that names the table. */
  labelledBy?: string;
}
const DataTable = React.forwardRef<HTMLDivElement, DataTableProps>(({ children, className, separateRows = false, label, labelledBy, ...props }, ref) => (
  <div ref={ref} className={cn('w-full border border-ui-on-surface-low rounded-extra-small overflow-hidden', className)} {...props}>
    <div className="overflow-x-auto scroll-thin">
      <table
        aria-label={labelledBy ? undefined : label}
        aria-labelledby={labelledBy}
        className={cn('w-full', separateRows ? 'border-separate' : 'border-collapse')}
        // Inline borderSpacing:0 guarantees adjacent cells' borders join into a
        // single continuous divider (utility classes alone can be overridden by
        // the UA table default of 2px, which would segment the row divider).
        style={separateRows ? { borderSpacing: 0 } : undefined}
      >
        {children}
      </table>
    </div>
  </div>
));
DataTable.displayName = 'DataTable';

// --- DataTablePagination ---
interface DataTablePaginationProps extends React.HTMLAttributes<HTMLDivElement> {
  page: number;
  rowsPerPage: number;
  totalRows: number;
  onPageChange: (newPage: number) => void;
  onRowsPerPageChange: (newRowsPerPage: number) => void;
  rowsPerPageOptions?: number[];
}
const DataTablePagination = React.forwardRef<HTMLDivElement, DataTablePaginationProps>(({
  page,
  rowsPerPage,
  totalRows,
  onPageChange,
  onRowsPerPageChange,
  rowsPerPageOptions = [5, 10, 25],
  className,
  ...props
}, ref) => {
  const startRow = totalRows > 0 ? page * rowsPerPage + 1 : 0;
  const endRow = Math.min((page + 1) * rowsPerPage, totalRows);
  const totalPages = Math.ceil(totalRows / rowsPerPage);

  const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);

  const handleRowsPerPageSelect = (rows: number) => {
    onRowsPerPageChange(rows);
    onPageChange(0); // Reset to first page
    setMenuAnchor(null);
  };
  
  return (
    <div
      ref={ref}
      className={cn(
        'h-[52px] flex items-center justify-end px-4 gap-x-8 text-ui-on-surface-variant body-medium border-t border-ui-on-surface-low',
        className
      )}
      {...props}
    >
      <div className="flex items-center gap-x-2">
        <span>{DATA_TABLE_ROWS_PER_PAGE}</span>
        <div className="relative">
          <button type="button" aria-haspopup="menu" aria-expanded={Boolean(menuAnchor)} onClick={(e) => setMenuAnchor(e.currentTarget)} className="flex items-center gap-1 p-2 rounded-full hover:bg-ui-state-hover">
            <span>{rowsPerPage}</span>
            <Icon className="text-[20px]">arrow_drop_down</Icon>
          </button>
          <Menu anchorEl={menuAnchor} open={Boolean(menuAnchor)} onClose={() => setMenuAnchor(null)} aria-label={DATA_TABLE_ROWS_PER_PAGE}>
            {rowsPerPageOptions.map(option => (
                <MenuItem key={option} headline={String(option)} onClick={() => handleRowsPerPageSelect(option)} />
            ))}
          </Menu>
        </div>
      </div>
      <span>{startRow}–{endRow} of {totalRows}</span>
      <div className="flex items-center">
        {/* Icon-only, so each names itself in the kit tooltip. */}
        <Tooltip content={DATA_TABLE_PREVIOUS_PAGE}>
          <IconButton onClick={() => onPageChange(page - 1)} disabled={page === 0} aria-label={DATA_TABLE_PREVIOUS_PAGE}>
            <Icon>chevron_left</Icon>
          </IconButton>
        </Tooltip>
        <Tooltip content={DATA_TABLE_NEXT_PAGE}>
          <IconButton onClick={() => onPageChange(page + 1)} disabled={page >= totalPages - 1} aria-label={DATA_TABLE_NEXT_PAGE}>
            <Icon>chevron_right</Icon>
          </IconButton>
        </Tooltip>
      </div>
    </div>
  );
});
DataTablePagination.displayName = 'DataTablePagination';
