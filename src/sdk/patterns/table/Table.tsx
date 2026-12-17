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
 * The `table` pattern: one owner for ACC's table treatment, the Home
 * agents table's look by default. It draws the table header (the title in Headline S, its total, the icon-only actions
 * hidden at rest), one section card holding the table alone, header labels in primary ink with no band and no line at
 * rest that stay sticky while scrolling through tall tables,
 * 48px rows of Body M in primary ink, a row that opens something lit whole on hover, a header filter on the column it
 * filters, row actions as glyph buttons (and a row's More menu) under an "Actions" header, a status as its words, row
 * selection with the kit's selection row (no select-all box), and the row keys of every kit table.
 * Columns fit their content and never hide.
 *
 * It composes the table kit, never beside it: `useTable`, `TableHead`, `tableLayout` and `ColGroup`
 * (`ui/shared/table/Table.tsx`), `ScrollX`, `SectionCard`, `SelectionRow`, `MoreMenu`, `DataTableRow` and
 * `DataTableCell`; the title line is the section header's `SectionTitleRow`. Sort, filter and resize
 * come only from the columns: a column with no `value` does not sort, one with no `filter` has no funnel, and
 * `resize={false}` draws no resize edge (whether every table must sort and resize is open design question).
 */
import React from 'react';
import { motion } from 'framer-motion';
import { cn } from '../../../lib/utils.ts';
import { ACC_SECTION } from '../../../ui/shared/calm/calm.ts';
import { SECTION_COUNT, SECTION_HEADER_GROUP, SECTION_TITLE_WITH_COUNT, SectionEmptyScope, SectionTitleRow, useSectionEmptyHost } from '../section-header/SectionHeader.tsx';
import { SectionCard } from '../../../ui/shared/calm/SectionCard.tsx';
import { DataTableCell, DataTableRow } from '../../../ui/data-display/DataTable.tsx';
import { HeaderIconButton } from '../../../ui/shared/HeaderIconButton.tsx';
import { ACC_TEXT_ACTION } from '../../../ui/shared/hoverInk.ts';
import { MoreMenu, type MoreMenuItem } from '../../../ui/shared/MoreMenu.tsx';
import { cardClass } from '../../../ui/shared/motion.ts';
import { ROW_PRESS_GUARD } from '../../../ui/shared/table/cellKeys.ts';
import { ScrollX } from '../../../ui/shared/table/ScrollX.tsx';
import { SelectionRow } from '../../../ui/shared/table/SelectionRow.tsx';
import { ACC_CELL_TRUNCATE, ColGroup, TABLE_SELECT_COLUMN_WIDTH, TableHead, tableLayout, useTable, type TableColumn } from '../../../ui/shared/table/Table.tsx';
import type { Sort } from '../../../ui/shared/table/useTableSort.ts';
import { Checkbox } from '../../../ui/switches-controls/Checkbox.tsx';
import { SkeletonBone, boneWidth } from '../../../ui/feedback/Skeleton.tsx';
import type { UseSelectionResult } from '../../react/useSelection.ts';
import { accSectionCount } from '../../../copy/managerHome.ts';
import {
  SDK_TABLE_ACTIONS,
  SDK_TABLE_CLEAR,
  SDK_TABLE_COUNT_MISMATCH,
  SDK_TABLE_NO_MATCH,
  SDK_TABLE_SELECT_COLUMN,
} from '../../../copy/sdkTable.ts';
import { sdkWarn } from '../../core/kernel/dev.ts';
import {
  checkConfigurableColumns,
  tableColumnConfigData,
  type TableColumnConfig,
} from './columnConfig.ts';

export {
  TABLE_STRUCTURAL_COLUMN_KEYS,
  checkConfigurableColumns,
  configurableColumnCatalogOf,
  defaultConfigurableColumnKeys,
  missingConfigurableColumns,
  tableColumnConfigData,
  type ConfigurableColumnSpec,
  type TableColumnConfig,
} from './columnConfig.ts';

/** The pattern name on the root (`data-sdk-pattern`), and the prefix of every part. */
export const TABLE_PATTERN = 'table';

type Data = Record<`data-${string}`, string | undefined>;
const part = (name: string): Data => ({ 'data-sdk-part': `${TABLE_PATTERN}-${name}` });

/** What presses itself: a press on or inside one of these never opens the row (review wave5-xfamily XK-01). */
const ROW_CONTROL =
  'button, a[href], input, select, textarea, label, summary, [contenteditable="true"], [role="button"], [role="link"], [role="checkbox"], [role="switch"], [role="combobox"], [role="menuitem"], [role="option"], [role="tab"]';

/**
 * A press opens the row only when it lands on the row itself: on plain cell text, not on or inside a control in a
 * cell, and not inside a popup that a cell opened (a React click crosses the portal; the header cells do the same).
 */
const pressesRow = (event: React.MouseEvent<HTMLElement>): boolean => {
  const target = event.target;
  if (!(target instanceof Element) || !event.currentTarget.contains(target)) return false;
  const control = target.closest(ROW_CONTROL);
  return !control || !event.currentTarget.contains(control);
};

// ── The table header ────────────────────────────────────────────────────────────────────────────────────────────

/** The title and its total, one unit: the section header's (`SECTION_TITLE_WITH_COUNT`), one owner. */
export const ACC_TITLE_WITH_COUNT = SECTION_TITLE_WITH_COUNT;

/**
 * A table's row count after its title: a bare figure in muted Body M (the section header's
 * `SECTION_COUNT`), simply showing the number of rows currently in the table (after any active
 * column filters or search). `srLabel` is what a screen reader hears instead ("88 conversations"). 0 draws nothing.
 * A table under `TableSectionFrame` or the pattern's `title` gets it through the section header's count slot; this
 * part stays for a title line a host draws itself (Builder Home's groups).
 */
export const TableTitleCount: React.FC<{ id?: string; count: number | null | undefined; srLabel?: string }> = ({ id, count, srLabel }) => {
  if (!count) return null;
  return (
    <span id={id} data-table-count="" data-home-group-count="" className={SECTION_COUNT}>
      {srLabel ? (
        <>
          <span aria-hidden="true">{accSectionCount(count)}</span>
          <span className="sr-only">{srLabel}</span>
        </>
      ) : (
        accSectionCount(count)
      )}
    </span>
  );
};

export interface TableSectionFrameProps {
  id: string;
  title: string;
  titleContent?: React.ReactNode;
  /** The number of rows currently in the table (following active column filters and search; 0 draws nothing). */
  count?: number | null;
  /** What a screen reader hears for the count ("88 conversations"). */
  countLabel?: (count: number) => string;
  /**
   * The table's icon-only actions (search, register, edit columns), in that order. Never a filter toggle, chip bar or
   * quick-filter button: every table filter lives in its column header.
   */
  actions?: React.ReactNode;
  /** Keeps the section header actions visible at rest (e.g. reorder controls on a reorderable panel). */
  actionsShown?: boolean;
  /** The heading level: 3 inside a page section, else 2. */
  level?: 2 | 3;
  /** The entrance's delay, seconds (the page's content delay). */
  delay?: number;
  /** Data attributes for the section (a pattern root takes `data-sdk-pattern`). */
  data?: Data;
  children: React.ReactNode;
}

/**
 * A table's header and its body: the header Builder Home's agents table wears, for any table that shares its page
 * with other blocks. The title line is the section header's (`SectionTitleRow`, review wave2-frames-tables FT-09): the
 * title in Headline S on the text axis, the table's row count in its count slot, the icon-only
 * actions in its 24px end slot hidden at rest and shown while the pointer or focus is in the section, and no filter
 * controls outside column headers. 16px to the table's card (`ACC_SECTION`).
 * `platform/shared/TableSection` is this frame with the page's level and delay.
 */
export const TableSectionFrame: React.FC<TableSectionFrameProps> = ({ id, title, titleContent, count, countLabel, actions, actionsShown, level = 2, delay = 0, data, children }) => {
  const { hasEmpty, register } = useSectionEmptyHost();
  const Heading = level === 3 ? 'h3' : 'h2';
  return (
    <motion.section
      id={id}
      variants={cardClass}
      custom={delay}
      aria-labelledby={`${id}-title`}
      data-table-section=""
      {...data}
      className={cn(SECTION_HEADER_GROUP, 'min-w-0', hasEmpty ? 'flex flex-col' : ACC_SECTION)}
    >
      {hasEmpty ? (
        <Heading id={`${id}-title`} className="sr-only">
          {title}
        </Heading>
      ) : (
        /* `contents`: the part marker adds no box, so the title line is the section's first flex item. */
        <div id={`${id}-header`} data-table-section-title-row="" {...part('header')} className="contents">
          <SectionTitleRow
            titleId={`${id}-title`}
            title={title}
            titleContent={titleContent}
            as={Heading}
            count={count}
            countId={`${id}-count`}
            countLabel={count && countLabel ? countLabel(count) : undefined}
            actions={
              actions ? (
                <span data-table-section-actions="" className="contents">
                  {actions}
                </span>
              ) : undefined
            }
            actionsShown={actionsShown}
          />
        </div>
      )}
      <SectionEmptyScope value={register}>{children}</SectionEmptyScope>
    </motion.section>
  );
};

// ── Cells ─────────────────────────────────────────────────────────────────────────────────────────────────────────

export type TableStatusTone = 'error' | 'warning' | 'neutral';

/**
 * A status's ink: an error's words in error ink, a warning's in warning ink, every other state in
 * primary ink. The one owner of status ink in a pattern table, as `STATUS_TONE_INK` is in the agents tables.
 */
export const TABLE_STATUS_INK: Record<TableStatusTone, string> = {
  error: 'text-ui-error',
  warning: 'text-ui-warning',
  neutral: 'text-ui-on-surface',
};

/** A status cell: its words, no glyph and no dot, in its tone's ink. */
export const TableStatus: React.FC<{ word: string; tone?: TableStatusTone; id?: string }> = ({ word, tone = 'neutral', id }) => (
  <span id={id} {...part('status')} data-tone={tone} className={cn('whitespace-nowrap body-medium', TABLE_STATUS_INK[tone])}>
    {word}
  </span>
);

/** One row action: a glyph button with its name as tooltip. */
export interface TableRowAction {
  /** A UI kit symbol that names this row's action (`chat_bubble`, `content_copy`), never a generic arrow. */
  icon: string;
  label: string;
  onClick: () => void;
  disabled?: boolean;
}

/**
 * The row actions: glyph buttons, end-aligned, then the row's More (`more_vert`, an icon-only menu button, the kit
 * `MoreMenu`) last. A press, Enter or Space never opens the row; the row keys still reach the table (`ROW_PRESS_GUARD`).
 */
export const TableRowActions: React.FC<{ id: string; actions: readonly TableRowAction[]; more?: readonly MoreMenuItem[]; moreLabel?: string }> = ({
  id,
  actions,
  more,
  moreLabel,
}) => (
  <span {...part('actions')} className="-me-2 inline-flex items-center justify-end gap-0.5" {...ROW_PRESS_GUARD}>
    {actions.map((a, i) => (
      <HeaderIconButton key={a.label} id={`${id}-${i}`} icon={a.icon} label={a.label} disabled={a.disabled} onClick={a.onClick} />
    ))}
    {more?.length ? <MoreMenu idPrefix={id} items={more} label={moreLabel} /> : null}
  </span>
);

// ── Columns ───────────────────────────────────────────────────────────────────────────────────────────────────────

/** A pattern column: the kit column (label, `value` to sort, `filter`, fit) plus what its body cell shows. */
export interface TablePatternColumn<T> extends TableColumn<T> {
  /** The body cell: words and figures render in Body M primary ink; never set a muted ink, Body S or the code face. */
  cell: (row: T) => React.ReactNode;
}

/** A Status column: each row's state as words, with an optional header filter. */
export function statusColumn<T>(spec: {
  key?: string;
  label: React.ReactNode;
  status: (row: T) => { word: string; tone?: TableStatusTone };
  filter?: TableColumn<T>['filter'];
  value?: TableColumn<T>['value'];
}): TablePatternColumn<T> {
  return {
    key: spec.key ?? 'status',
    label: spec.label,
    filter: spec.filter,
    value: spec.value,
    cell: (row) => {
      const s = spec.status(row);
      return <TableStatus word={s.word} tone={s.tone} />;
    },
  };
}

/**
 * The Actions column: the last column, headed "Actions", end-aligned over each row's glyph buttons and, with `more`,
 * the row's More menu after them (`more_vert`). `moreLabel` names each row's More ("More for invoice_matcher");
 * its tooltip stays "More".
 */
export function actionsColumn<T>(spec: {
  id: string;
  rowKey: (row: T) => string;
  actions: (row: T) => readonly TableRowAction[];
  more?: (row: T) => readonly MoreMenuItem[];
  moreLabel?: (row: T) => string;
}): TablePatternColumn<T> {
  return {
    key: 'actions',
    label: SDK_TABLE_ACTIONS,
    numeric: true,
    fixed: true,
    cell: (row) => (
      <TableRowActions
        id={`${spec.id}-${spec.rowKey(row)}-action`}
        actions={spec.actions(row)}
        more={spec.more?.(row)}
        moreLabel={spec.moreLabel?.(row)}
      />
    ),
  };
}

/**
 * Row selection: a checkbox column first, each row's box named by `label`, picked rows drawn
 * selected, and the kit's selection row as the table's last row while rows are picked, with the count, the actions
 * and ✕. No header box selects all rows (tables.27): rows are picked one by one, Shift ranges them.
 */
export interface TableSelection<T> {
  /**
   * `useSelection({ ...ACC_TABLE_SELECTION, order })` (`sdk/react/useSelection.ts`), `order` the rows' keys. The table
   * hands the selection the order it draws (after its sort), so ranges and Control+A follow the screen with no more code.
   */
  rows: UseSelectionResult;
  /** Each row box's accessible name ("Select invoice_matcher"), from `src/copy*`. */
  label: (row: T) => string;
  /** The selection row's words for the count ("2 selected"). */
  countLabel: (count: number) => string;
  /** ✕'s name and tooltip ("Clear selection"). */
  clearLabel: string;
  /** What to do with the picked rows: labeled `on-surface` buttons (`size="ui-small"`). */
  actions: React.ReactNode;
}

/** The checkbox column the pattern puts first when the table selects rows. */
function selectColumn<T>(id: string, rowKey: (row: T) => string, selection: TableSelection<T>): TablePatternColumn<T> {
  return {
    key: 'select',
    label: '',
    name: SDK_TABLE_SELECT_COLUMN,
    fixed: TABLE_SELECT_COLUMN_WIDTH,
    cell: (row) => {
      const key = rowKey(row);
      return (
        <span {...part('select')} className="inline-flex" {...ROW_PRESS_GUARD}>
          <Checkbox id={`${id}-select-${key}`} aria-label={selection.label(row)} className="-ml-2" {...selection.rows.checkboxProps(key)} />
        </span>
      );
    },
  };
}

// ── The table ─────────────────────────────────────────────────────────────────────────────────────────────────────

export interface TableProps<T> {
  /** The table's id: the section, card, table (`<id>-table`), rows (`<id>-row-<key>`); widths persist under it. */
  id: string;
  /**
   * The table header's title. Give it when the table shares its page with other blocks; omit it when the table is the
   * page's only block (the page title is its header), and pass `label` instead.
   */
  title?: string;
  titleContent?: React.ReactNode;
  /** The table's accessible name when it has no title. */
  label?: string;
  /**
   * The number of rows currently in the table, shown after `title`. Defaults to `rows.length`
   * when omitted; omit it on unpaginated tables so the header count always follows active column filters and search.
   */
  count?: number | null;
  countLabel?: (count: number) => string;
  /** The table header's icon-only actions (search, edit columns). Never filter toggles. */
  headerActions?: React.ReactNode;
  columns: readonly TablePatternColumn<T>[];
  rows: readonly T[];
  rowKey: (row: T) => string;
  /**
   * Opens the row's item page: a drill-in titled by the item, one more breadcrumb, an address that
   * names the item (`?deployment=`), so Back and a link land on it. Never a side panel, inspector, drawer, popover card,
   * dialog or a card beside the table. Given, the row lights whole on hover, is a Tab stop (Enter or Space opens it) and
   * shows the pointer, and the row carries `data-sdk-row-opens="page"`. Absent (a page would only repeat the cells),
   * the row is no control: no pointer, hover layer, focus stop or name, and `data-sdk-row-opens="nothing"`.
   */
  onOpen?: (row: T) => void;
  /** A row target's accessible name. */
  rowLabel?: (row: T) => string;
  /** The order the table opens in; null keeps `rows`' order. */
  initialSort?: Sort | null;
  /** Every row the table can show before a filter, so a filter never moves a column. */
  measureRows?: readonly T[];
  /** `false`: no resize edge (a table that had none). Default true. */
  resize?: boolean;
  /** The line under the head when no row shows, with Clear. Defaults to the pattern's line, without Clear. */
  empty?: { text?: string; onClear?: () => void };
  /** Row selection: a checkbox per row and the selection row (`TableSelection`). */
  selection?: TableSelection<T>;
  /**
   * When this table has an Edit columns modal (`PickOrderDialog`), declares the modal's `catalogKeys`, `fixedKeys`, and
   * `availableKeys` so the SDK enforces that every rendered and available non-fixed column
   * must appear in the configure modal.
   */
  columnConfig?: TableColumnConfig;
  level?: 2 | 3;
  delay?: number;
}

/**
 * The table pattern. Its root (the section with a title, else a box-less wrapper of the card) carries
 * `data-sdk-pattern="table"`; its parts
 * `table-header`, `table-card`, `table-scroller`, `table-grid` (the `<table>`), `table-thead`, `table-head`,
 * `table-row`, `table-cell`, `table-status`, `table-actions`, `table-select` and `table-empty`. `treatment.ts` is the
 * contract `checkTreatment` reads.
 */
export function Table<T>({
  id,
  title,
  titleContent,
  label,
  count,
  countLabel,
  headerActions,
  columns,
  rows,
  rowKey,
  onOpen,
  rowLabel,
  initialSort = null,
  measureRows,
  resize = true,
  empty,
  selection,
  columnConfig,
  level,
  delay,
}: TableProps<T>) {
  const all = React.useMemo(
    () => (selection ? [selectColumn(id, rowKey, selection), ...columns] : columns),
    [selection, id, rowKey, columns],
  );
  const resolvedCount = count === undefined ? rows.length : count;
  if (title && count !== undefined && count !== null && count !== rows.length) {
    sdkWarn(SDK_TABLE_COUNT_MISMATCH);
  }
  if (columnConfig) {
    checkConfigurableColumns({
      renderedKeys: all.map((c) => c.key),
      catalogKeys: columnConfig.catalogKeys,
      fixedKeys: columnConfig.fixedKeys,
      availableKeys: columnConfig.availableKeys,
    });
  }
  const table = useTable({ id: `${id}-table`, columns: all, rows, rowKey, initialSort, measureRows, resize });
  const { tableRef } = table;
  // The selection follows the rows as drawn (after the sort; `rows` comes filtered), not the caller's `order`: a Shift
  // range, Control or Command+A and the selection row's count take the rows the person sees.
  const setShownOrder = selection?.rows.setShownOrder;
  const shownRows = table.sort.rows;
  React.useLayoutEffect(() => {
    if (!setShownOrder) return undefined;
    setShownOrder(shownRows.map(rowKey));
    return () => setShownOrder(null);
  }, [setShownOrder, shownRows, rowKey]);
  const byKey = React.useMemo(() => new Map(all.map((c) => [c.key, c])), [all]);
  const card = (
    <SectionCard id={`${id}-card`} {...part('card')} innerClassName="flex flex-col">
      <ScrollX data={part('scroller')}>
        <table
          ref={tableRef}
          id={`${id}-table`}
          aria-labelledby={title ? `${id}-title` : undefined}
          aria-label={title ? undefined : label}
          data-table-row-count={String(rows.length)}
          {...(columnConfig ? tableColumnConfigData(columnConfig) : undefined)}
          {...part('grid')}
          {...tableLayout(table.widths)}
        >
          <ColGroup columns={table.widths} />
          <TableHead id={`${id}-table`} table={table} cellData={part('head')} headData={part('thead')} />
          <tbody>
            {table.rows.map((row, i) => {
              const key = rowKey(row);
              const open = onOpen ? () => onOpen(row) : undefined;
              return (
                <DataTableRow
                  key={key}
                  id={`${id}-row-${key}`}
                  {...part('row')}
                  data-sdk-row-opens={open ? 'page' : 'nothing'}
                  hoverLayer={!!open}
                  selected={selection?.rows.isSelected(key) ?? false}
                  divider={i < table.rows.length - 1}
                  tabIndex={open ? 0 : undefined}
                  aria-label={open && rowLabel ? rowLabel(row) : undefined}
                  onClick={
                    open
                      ? (e) => {
                          if (pressesRow(e)) open();
                        }
                      : undefined
                  }
                  onKeyDown={
                    open
                      ? (e) => {
                          if ((e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget) {
                            e.preventDefault();
                            open();
                          }
                        }
                      : undefined
                  }
                >
                  {table.columns.map((c) => {
                    const column = byKey.get(c.key) as TablePatternColumn<T>;
                    const node = column.cell(row);
                    return (
                      <DataTableCell
                        key={c.key}
                        data-col={c.key}
                        {...part('cell')}
                        numeric={c.numeric}
                        className={c.key === 'select' && selection ? 'py-0' : c.numeric ? 'whitespace-nowrap tabular-nums' : 'whitespace-nowrap'}
                      >
                        {c.shrink ? typeof node === 'string' ? <div className={ACC_CELL_TRUNCATE}>{node}</div> : <div className="flex min-w-0 max-w-full">{node}</div> : node}
                      </DataTableCell>
                    );
                  })}
                </DataTableRow>
              );
            })}
          </tbody>
        </table>
      </ScrollX>
      {rows.length === 0 && (
        <div id={`${id}-no-match`} {...part('empty')} className="flex items-center justify-between gap-3 py-3">
          <p className="body-medium text-ui-on-surface-variant">{empty?.text ?? SDK_TABLE_NO_MATCH}</p>
          {empty?.onClear && (
            <button id={`${id}-clear`} type="button" className={ACC_TEXT_ACTION} onClick={empty.onClear}>
              {SDK_TABLE_CLEAR}
            </button>
          )}
        </div>
      )}
      {selection && (
        <SelectionRow
          id={`${id}-bulk`}
          count={selection.rows.count}
          label={selection.countLabel(selection.rows.count)}
          clearLabel={selection.clearLabel}
          onClear={() => selection.rows.clear()}
        >
          {selection.actions}
        </SelectionRow>
      )}
    </SectionCard>
  );
  // With no title the root is a box-less wrapper around the card, so the card is a part a check finds inside the root.
  if (!title)
    return (
      <div data-sdk-pattern={TABLE_PATTERN} className="contents">
        {card}
      </div>
    );
  return (
    <TableSectionFrame
      id={id}
      title={title}
      titleContent={titleContent}
      count={resolvedCount}
      countLabel={countLabel}
      actions={headerActions}
      level={level}
      delay={delay}
      data={{ 'data-sdk-pattern': TABLE_PATTERN }}
    >
      {card}
    </TableSectionFrame>
  );
}

// ── While it loads ───────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * A column of a table that is loading, as the loaded table draws it: its header label, its alignment and its fit (the
 * kit column's `fill`, `floor`, `fixed`, `shrink`), and what its cells show meanwhile.
 */
export interface TableSkeletonColumn extends Pick<TableColumn<number>, 'key' | 'label' | 'name' | 'numeric' | 'fill' | 'floor' | 'fixed' | 'shrink'> {
  /**
   * What each cell shows while the rows load: `text` (default) a bone the length of a typical value; `box` a checkbox's
   * box (a row checkbox column); `none` nothing (the row's actions, a column that is often empty).
   */
  bone?: 'text' | 'box' | 'none';
  /** A typical value's length, px; the rows vary around it (`boneWidth`). Default: from the column's label and kind. */
  width?: number;
}

export interface TableSkeletonProps {
  /** The skeleton's id: the section (with a title), its card (`<id>-card`), its table (`<id>-table`). Not the loaded table's. */
  id: string;
  /** The loaded table's title, when it has one: drawn as it will be, without the total and the actions that come with the rows. */
  title?: string;
  /** The loaded table's accessible name, when it has no title. */
  label?: string;
  columns: readonly TableSkeletonColumn[];
  /** Rows of bones. Default 3. */
  rows?: number;
  level?: 2 | 3;
}

/** A typical value's length for a column the caller gave no `width`: a name fills, a figure is short, words follow the label. */
const typicalWidth = (c: TableSkeletonColumn): number => {
  if (c.width) return c.width;
  if (c.fill) return 176;
  if (c.numeric) return 56;
  const words = typeof c.label === 'string' ? c.label.length : 8;
  return Math.max(48, Math.min(128, Math.round(words * 8)));
};

/** The box a row checkbox draws (`Checkbox`'s 18px square). */
const CHECKBOX_BOX = 18;

/**
 * A table while its rows load: the table structure stays, and the skeleton applies only to the
 * text in each cell. The
 * pattern draws its own table, so the skeleton is the table it will be: the title line (`title`, without the total and
 * the actions that come with the rows), the section card, the header labels in their columns, the 48px rows and the
 * lines between them, every column fitted by the kit as the loaded table's are. Only each cell's words are a bone, whose
 * glint runs inside it, a beat after the column before, so a sweep crosses the row. Rows never act: no hover layer, no
 * focus stop. Decorative: the host's status (`PageLoading`) names what is loading. Root: `data-sdk-pattern="table"`,
 * `data-table-skeleton`.
 */
export function TableSkeleton({ id, title, label, columns, rows = 3, level = 2 }: TableSkeletonProps) {
  const rowKeys = React.useMemo(() => Array.from({ length: rows }, (_, i) => i), [rows]);
  const kitColumns = React.useMemo(
    () => columns.map(({ key, label: head, name, numeric, fill, floor, fixed, shrink }): TableColumn<number> => ({ key, label: head, name, numeric, fill, floor, fixed, shrink })),
    [columns],
  );
  const table = useTable<number>({ id: `${id}-table`, columns: kitColumns, rows: rowKeys, rowKey: String, initialSort: null, resize: false });
  const { tableRef } = table;
  const byKey = new Map(columns.map((c) => [c.key, c]));
  const card = (
    <SectionCard id={`${id}-card`} {...part('card')} data-table-skeleton="" innerClassName="flex flex-col">
      <ScrollX data={part('scroller')}>
        <table
          ref={tableRef}
          id={`${id}-table`}
          aria-labelledby={title ? `${id}-title` : undefined}
          aria-label={title ? undefined : label}
          {...part('grid')}
          {...tableLayout(table.widths)}
        >
          <ColGroup columns={table.widths} />
          <TableHead id={`${id}-table`} table={table} cellData={part('head')} headData={part('thead')} />
          <tbody data-table-skeleton-rows="">
            {table.rows.map((row, i) => (
              <DataTableRow key={row} {...part('row')} data-sdk-row-opens="nothing" hoverLayer={false} divider={i < table.rows.length - 1}>
                {table.columns.map((c, j) => {
                  const column = byKey.get(c.key)!;
                  const kind = column.bone ?? 'text';
                  return (
                    <DataTableCell key={c.key} data-col={c.key} {...part('cell')} numeric={c.numeric} className="whitespace-nowrap">
                      {kind === 'text' && <SkeletonBone width={boneWidth(typicalWidth(column), row, j)} delay={j * 60} />}
                      {kind === 'box' && <SkeletonBone shape="box" width={CHECKBOX_BOX} height={CHECKBOX_BOX} delay={j * 60} />}
                    </DataTableCell>
                  );
                })}
              </DataTableRow>
            ))}
          </tbody>
        </table>
      </ScrollX>
    </SectionCard>
  );
  if (!title)
    return (
      <div data-sdk-pattern={TABLE_PATTERN} className="contents">
        {card}
      </div>
    );
  // The title line of `TableSectionFrame`, without its entrance (the skeleton enters with its host) and with nothing in
  // its count and action slots yet.
  return (
    <section id={id} aria-labelledby={`${id}-title`} data-sdk-pattern={TABLE_PATTERN} data-table-skeleton-section="" className={cn(SECTION_HEADER_GROUP, 'min-w-0', ACC_SECTION)}>
      <div id={`${id}-header`} {...part('header')} className="contents">
        <SectionTitleRow titleId={`${id}-title`} title={title} as={level === 3 ? 'h3' : 'h2'} />
      </div>
      {card}
    </section>
  );
}
