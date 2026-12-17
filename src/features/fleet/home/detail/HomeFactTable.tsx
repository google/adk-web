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
 * Shared fact table for Manager Home lists & 1-level-deep detail pages:
 * caps to `HOME_DIGEST_ROWS` (5) under `<HomeDigest>` with `<HomeDetailLink>`, or pages at 50 + Show more.
 */
import React, { useCallback, useMemo, useRef, useState } from 'react';
import { useInRouterContext, useSearchParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ACC_HV2_ATTENTION_COL_ACTIONS,
  ACC_HV2_CLEAR_FILTERS,
  ACC_O24_LIST_SHOW_MORE,
  ADK_PAGE_LOADING,
  accFactNoMatch,
} from '../../../../copy.ts';
import { Icon } from '../../../../styles/Icons.tsx';
import { DataTableCell, DataTableRow } from '../../../../ui/data-display/DataTable.tsx';
import { TR_DIVIDER_BELOW } from '../../../../ui/foundation/Divider.tsx';
import { cn } from '../../../../lib/utils.ts';
import { useReveal } from '../../../../ui/shared/Disclosure.tsx';
import { HeaderIconButton } from '../../../../ui/shared/HeaderIconButton.tsx';
import { ACC_CARD_MUTED } from '../../../../ui/shared/card.ts';
import { ACC_FOCUS_RING, ACC_TEXT_ACTION } from '../../../../ui/shared/hoverInk.ts';
import { Tooltip } from '../../../../ui/tooltip/Tooltip.tsx';
import { SectionCard } from '../../../../ui/shared/calm/SectionCard.tsx';
import type { FilterOption } from '../../../../ui/shared/table/HeaderFilter.tsx';
import {
  ACC_CELL_TRUNCATE,
  ColGroup,
  TableHead,
  tableLayout,
  useTable,
  type TableColumn,
} from '../../../../ui/shared/table/Table.tsx';
import { TableFoot } from '../../../../ui/shared/table/TableFoot.tsx';
import { ROW_PRESS_GUARD } from '../../../../ui/shared/table/cellKeys.ts';
import type { Sort } from '../../../../ui/shared/table/useTableSort.ts';
import { MANAGER_PAGE_SIZE } from '../../manager/managerModel.ts';
import { HeaderSearch } from '../../../../platform/shared/HeaderSearch.tsx';
import { ScrollX } from '../../../../platform/shared/PageFrame.tsx';
import { useIncrementalList } from '../../../../platform/shared/useIncrementalList.ts';
import { FleetHoverProvider } from '../../tables/FleetHoverCard.tsx';
import { HomeDetailLink } from './HomeDetailLink.tsx';
import { useHomeDigest } from './homeDigest.ts';
import { TableSkeleton, type TableSkeletonColumn } from '../../../../sdk/patterns/table/Table.tsx';
import { queryTableBodyRows } from '../../../../sdk/core/motion/inlineExpand.ts';
import { InlineExpandMotion } from '../../../../sdk/react/InlineExpandMotion.tsx';

export * from './homeFactCells.tsx';

export interface HomeFactColumnFacet<T> {
  /** URL query parameter key (`env`, `model`, `project`, `runtime`, `status`, `policy`, `task`, `team`). */
  param: string;
  /** Optional canonicalizer for raw URL values (e.g. `prod` -> `Production`). */
  normalize?: (raw: string) => string;
  /** Canonical facet value ids carried by a row. */
  values: (row: T) => readonly string[];
  /** Optional human-readable label for a canonical value id. */
  labelOf?: (id: string) => string;
  /** Optional leading option order (unlisted values follow alphabetically). */
  order?: readonly string[];
  /** Optional default picked values when no URL param or search query is active. */
  defaultPicked?: readonly string[];
  /**
   * Offered only while its URL param is set: a narrowing a link brings, such as a metric
   * card's agent row (`?agent=`). The header then shows the filter, and Clear in its menu takes the filter away with it.
   */
  entryOnly?: boolean;
}

export interface HomeFactColumn<T> {
  key: string;
  label: string;
  value?: (row: T) => number | string | null | undefined;
  compare?: (a: T, b: T) => number;
  descendingFirst?: boolean;
  numeric?: boolean;
  fill?: boolean;
  floor?: number;
  shrink?: boolean;
  hint?: string;
  facet?: HomeFactColumnFacet<T>;
  cell: (row: T) => React.ReactNode;
}

export interface HomeFactAction {
  id: string;
  icon: string | React.ReactElement<{ size?: number }>;
  label: string;
  onClick: () => void;
  disabled?: boolean;
}

export interface HomeFactTableProps<T> {
  id: string;
  label: string;
  columns: readonly HomeFactColumn<T>[];
  rows: readonly T[];
  rowKey: (row: T) => string;
  initialSort: Sort | null;
  open?: { label: (row: T) => string; onOpen: (row: T, el: HTMLElement | null) => void };
  expand?: {
    isOpen: (row: T) => boolean;
    onToggle: (row: T) => void;
    label: (row: T, open: boolean) => string;
    render: (row: T) => React.ReactNode;
  };
  actions?: (row: T) => readonly HomeFactAction[];
  empty: string;
  /** The rows' read is still out: say so in place of `empty`. */
  loading?: boolean;
  search?: { placeholder: string; text: (row: T) => string; initial?: string };
  detail?: { view: string; label: (count: number, narrowed: boolean) => string };
}

const ACTIONS_KEY = 'actions';
const idPart = (key: string) => key.replace(/[^a-zA-Z0-9_-]/g, '-');

const ActionsCell: React.FC<{ actions: readonly HomeFactAction[] }> = ({ actions }) => (
  <span
    data-home-fact-actions=""
    className="-me-2 inline-flex items-center justify-end gap-1"
    {...ROW_PRESS_GUARD}
  >
    {actions.map((a) => (
      <HeaderIconButton
        key={a.id}
        id={a.id}
        icon={a.icon}
        label={a.label}
        onClick={a.onClick}
        disabled={a.disabled}
      />
    ))}
  </span>
);

type ParamsTuple = readonly [URLSearchParams, (updater: (prev: URLSearchParams) => URLSearchParams) => void];

function useRouterSearchParamsAdapter(): ParamsTuple {
  const [params, setParams] = useSearchParams();
  const update = useCallback(
    (updater: (prev: URLSearchParams) => URLSearchParams) => {
      setParams(updater, { replace: true });
    },
    [setParams],
  );
  return [params, update] as const;
}

function useLocalSearchParamsAdapter(): ParamsTuple {
  const [params, setParams] = useState(() => new URLSearchParams());
  const update = useCallback((updater: (prev: URLSearchParams) => URLSearchParams) => {
    setParams((prev) => updater(new URLSearchParams(prev)));
  }, []);
  return [params, update] as const;
}

const RouterFactTable = <T,>(props: HomeFactTableProps<T>): React.ReactElement => {
  const tuple = useRouterSearchParamsAdapter();
  return <HomeFactTableInner {...props} paramsTuple={tuple} />;
};

const LocalFactTable = <T,>(props: HomeFactTableProps<T>): React.ReactElement => {
  const tuple = useLocalSearchParamsAdapter();
  return <HomeFactTableInner {...props} paramsTuple={tuple} />;
};

export function HomeFactTable<T>(props: HomeFactTableProps<T>): React.ReactElement {
  const inRouter = useInRouterContext();
  return inRouter ? <RouterFactTable {...props} /> : <LocalFactTable {...props} />;
}

const FACET_OFF_SENTINEL = 'all';

/** The exact agent a metric card's agent row narrows its hero's table to. */
const HOME_FACT_AGENT_PARAM = 'agent';

/**
 * The table's `agent` column takes an entry-only agent filter (`?agent=<id>`, exact) unless a column already filters by
 * agent: a footer row that names an agent opens its card's table narrowed to that agent, shown in the Agent header.
 */
function withAgentEntry<T>(columns: readonly HomeFactColumn<T>[]): readonly HomeFactColumn<T>[] {
  if (columns.some((c) => c.facet?.param === HOME_FACT_AGENT_PARAM)) return columns;
  return columns.map((c) => {
    const value = c.value;
    if (c.key !== HOME_FACT_AGENT_PARAM || c.facet || !value) return c;
    return { ...c, facet: { param: HOME_FACT_AGENT_PARAM, values: (r: T) => [String(value(r) ?? '')], entryOnly: true } };
  });
}

function HomeFactTableInner<T>({
  id,
  label,
  columns,
  rows,
  rowKey,
  initialSort,
  open,
  expand,
  actions,
  empty,
  loading = false,
  search,
  detail,
  paramsTuple,
}: HomeFactTableProps<T> & { paramsTuple: ParamsTuple }): React.ReactElement {
  const reveal = useReveal('quick');
  const digest = useHomeDigest();
  const cap = detail ? digest.cap : null;
  const [params, updateParams] = paramsTuple;
  const [query, setQuery] = useState(search?.initial ?? '');
  const words = search ? query.trim() : '';

  // An entry-only facet joins the table while the URL carries its param.
  const tableColumns = useMemo(
    () =>
      withAgentEntry(columns).map((c) =>
        c.facet?.entryOnly && params.get(c.facet.param) === null ? { ...c, facet: undefined } : c,
      ),
    [columns, params],
  );

  const facetColumns = useMemo(
    () => tableColumns.filter((c): c is HomeFactColumn<T> & { facet: HomeFactColumnFacet<T> } => Boolean(c.facet)),
    [tableColumns],
  );

  const hasExplicitNonDefaultParam = useMemo(
    () =>
      words !== '' ||
      facetColumns.some((c) => !c.facet.defaultPicked?.length && Boolean(params.get(c.facet.param))),
    [words, facetColumns, params],
  );

  const pickedByParam = useMemo(() => {
    const map = new Map<string, Set<string>>();
    for (const col of facetColumns) {
      const { param, normalize, defaultPicked } = col.facet;
      const raw = params.get(param);
      if (raw === FACET_OFF_SENTINEL) {
        map.set(param, new Set());
        continue;
      }
      if (raw !== null) {
        const vals = raw
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
          .map((s) => (normalize ? normalize(s) : s));
        map.set(param, new Set(vals));
        continue;
      }
      if (defaultPicked?.length && !hasExplicitNonDefaultParam) {
        map.set(param, new Set(defaultPicked));
      } else {
        map.set(param, new Set());
      }
    }
    return map;
  }, [facetColumns, params, hasExplicitNonDefaultParam]);

  const setFacetPicked = useCallback(
    (col: HomeFactColumn<T> & { facet: HomeFactColumnFacet<T> }, nextSet: Set<string>) => {
      updateParams((prev) => {
        const next = new URLSearchParams(prev);
        if (nextSet.size === 0) {
          if (col.facet.defaultPicked?.length) next.set(col.facet.param, FACET_OFF_SENTINEL);
          else next.delete(col.facet.param);
        } else {
          next.set(col.facet.param, [...nextSet].join(','));
        }
        return next;
      });
    },
    [updateParams],
  );

  const searchKept = useMemo(() => {
    if (!search || !words) return rows;
    const q = words.toLowerCase();
    return rows.filter((r) => search.text(r).toLowerCase().includes(q));
  }, [rows, search, words]);

  const matchesFacet = useCallback((row: T, facet: HomeFactColumnFacet<T>, picked: ReadonlySet<string>): boolean => {
    if (picked.size === 0) return true;
    return facet.values(row).some((v) => picked.has(v));
  }, []);

  const kept = useMemo(() => {
    if (facetColumns.length === 0) return searchKept;
    return searchKept.filter((r) =>
      facetColumns.every((col) => matchesFacet(r, col.facet, pickedByParam.get(col.facet.param) ?? new Set())),
    );
  }, [searchKept, facetColumns, matchesFacet, pickedByParam]);

  const anyFacetActive = useMemo(
    () => [...pickedByParam.values()].some((set) => set.size > 0),
    [pickedByParam],
  );

  const clearAllFilters = useCallback(() => {
    setQuery('');
    updateParams((prev) => {
      const next = new URLSearchParams(prev);
      next.delete('search');
      for (const col of facetColumns) {
        if (col.facet.defaultPicked?.length) next.set(col.facet.param, FACET_OFF_SENTINEL);
        else next.delete(col.facet.param);
      }
      return next;
    });
  }, [facetColumns, updateParams]);

  const specs = useMemo<TableColumn<T>[]>(
    () => [
      ...tableColumns.map<TableColumn<T>>((c) => {
        let filter: TableColumn<T>['filter'];
        if (c.facet) {
          const { facet } = c;
          const picked = pickedByParam.get(facet.param) ?? new Set<string>();
          const pool = searchKept.filter((r) =>
            facetColumns.every((other) =>
              other.facet.param === facet.param
                ? true
                : matchesFacet(r, other.facet, pickedByParam.get(other.facet.param) ?? new Set()),
            ),
          );
          const counts = new Map<string, number>();
          for (const r of pool) {
            for (const v of facet.values(r)) counts.set(v, (counts.get(v) ?? 0) + 1);
          }
          const orderedIds: string[] = [];
          const seen = new Set<string>();
          for (const optId of facet.order ?? []) {
            if (counts.has(optId) || picked.has(optId)) {
              orderedIds.push(optId);
              seen.add(optId);
            }
          }
          for (const optId of [...counts.keys()].sort((a, b) => a.localeCompare(b))) {
            if (!seen.has(optId)) {
              orderedIds.push(optId);
              seen.add(optId);
            }
          }
          const options: FilterOption[] = orderedIds.map((optId) => ({
            id: optId,
            label: facet.labelOf ? facet.labelOf(optId) : optId,
            count: counts.get(optId) ?? 0,
          }));
          filter = {
            id: facet.param,
            label: c.label,
            options,
            picked,
            onChange: (next) => setFacetPicked(c as HomeFactColumn<T> & { facet: HomeFactColumnFacet<T> }, next),
          };
        }
        return {
          key: c.key,
          label: c.label,
          value: c.value,
          compare: c.compare,
          descendingFirst: c.descendingFirst,
          numeric: c.numeric,
          fill: c.fill,
          floor: c.floor,
          shrink: c.shrink,
          hint: c.hint,
          filter,
        };
      }),
      ...(actions
        ? [
            {
              key: ACTIONS_KEY,
              label: ACC_HV2_ATTENTION_COL_ACTIONS,
              numeric: true,
              fixed: true,
            } satisfies TableColumn<T>,
          ]
        : []),
    ],
    [tableColumns, actions, pickedByParam, searchKept, facetColumns, matchesFacet, setFacetPicked],
  );

  const byKey = useMemo(() => new Map(tableColumns.map((c) => [c.key, c])), [tableColumns]);
  const { tableRef: attach, ...parts } = useTable({
    id: `${id}-table`,
    columns: specs,
    rows: kept,
    rowKey,
    initialSort,
    measureRows: rows,
  });
  const table = { ...parts, tableRef: attach };
  const resetKey = useMemo(
    () =>
      `${words}|${[...pickedByParam.entries()]
        .map(([k, v]) => `${k}=${[...v].sort().join(',')}`)
        .join('&')}`,
    [words, pickedByParam],
  );
  // Keep the DOM capped at the visible page even during column width measurement (`parts.rows` already leads with active rows).
  const { visible: drawn, hasMore, showMore } = useIncrementalList(parts.rows, {
    pageSize: MANAGER_PAGE_SIZE,
    cap,
    resetKey,
  });
  const scrollXRef = useRef<HTMLDivElement | null>(null);
  const rowId = (r: T) => `${id}-row-${idPart(rowKey(r))}`;
  const drawnRowIds = expand
    ? drawn.flatMap((r) => (expand.isOpen(r) ? [rowId(r), `${rowId(r)}-detail`] : [rowId(r)]))
    : drawn.map(rowId);

  const cells = (r: T, isOpen = false) =>
    parts.columns.map((col, colIndex) => {
      if (col.key === ACTIONS_KEY) {
        return (
          <DataTableCell key={ACTIONS_KEY} data-col={ACTIONS_KEY} numeric className="whitespace-nowrap">
            <ActionsCell actions={actions!(r)} />
          </DataTableCell>
        );
      }
      const c = byKey.get(col.key)!;
      const content = c.cell(r);
      const rendered =
        c.shrink || c.fill ? (
          typeof content === 'string' ? (
            <div className={ACC_CELL_TRUNCATE}>{content}</div>
          ) : (
            <div className="flex min-w-0 max-w-full">{content}</div>
          )
        ) : (
          content
        );
      return (
        <DataTableCell
          key={c.key}
          data-col={c.key}
          numeric={c.numeric}
          className={cn('whitespace-nowrap', c.numeric && 'tabular-nums')}
        >
          {expand && colIndex === 0 ? (
            <span className="flex min-w-0 max-w-full items-center gap-1.5">
              <Tooltip content={expand.label(r, isOpen)}>
                <button
                  type="button"
                  id={`${rowId(r)}-toggle`}
                  aria-expanded={isOpen}
                  aria-controls={isOpen ? `${rowId(r)}-detail` : undefined}
                  aria-label={expand.label(r, isOpen)}
                  onClick={(e) => {
                    e.stopPropagation();
                    expand.onToggle(r);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape' && isOpen) {
                      e.preventDefault();
                      e.stopPropagation();
                      expand.onToggle(r);
                    }
                  }}
                  className={cn(
                    'inline-flex size-7 -ml-1.5 shrink-0 items-center justify-center rounded-full text-ui-on-surface',
                    ACC_FOCUS_RING,
                  )}
                >
                  <Icon size={18} aria-hidden>
                    {isOpen ? 'expand_more' : 'chevron_right'}
                  </Icon>
                </button>
              </Tooltip>
              <span className="min-w-0 flex-1">{rendered}</span>
            </span>
          ) : (
            rendered
          )}
        </DataTableCell>
      );
    });

  if (rows.length === 0 && loading)
    return (
      // The table it will be while its rows are read: its header labels, its card and rows of bones,
      // never words; the status names it for a screen reader.
      <div id={`${id}-loading`} role="status" aria-label={ADK_PAGE_LOADING}>
        <span className="sr-only">{ADK_PAGE_LOADING}</span>
        <div aria-hidden>
          <TableSkeleton
            id={`${id}-skeleton`}
            label={label}
            columns={[
              ...tableColumns.map(({ key, label: head, numeric, fill, floor, shrink }): TableSkeletonColumn => ({ key, label: head, numeric, fill, floor, shrink })),
              ...(actions ? [{ key: ACTIONS_KEY, label: ACC_HV2_ATTENTION_COL_ACTIONS, numeric: true, fixed: true, bone: 'none' } satisfies TableSkeletonColumn] : []),
            ]}
          />
        </div>
      </div>
    );

  return (
    <FleetHoverProvider>
      {search && rows.length > 0 && (
        <HeaderSearch
          id={`${id}-search`}
          value={query}
          onChange={setQuery}
          placeholder={search.placeholder}
        />
      )}
      <SectionCard id={`${id}-card`} data-home-fact-table={id}>
        {rows.length === 0 ? (
          <p id={`${id}-empty`} className={ACC_CARD_MUTED}>
            {empty}
          </p>
        ) : (
          <>
            <ScrollX frameRef={scrollXRef}>
              <table ref={attach} id={`${id}-table`} aria-label={label} {...tableLayout(parts.widths)}>
                <ColGroup columns={parts.widths} />
                <TableHead id={id} table={table} />
                <tbody>
                  {drawn.map((r, i) => {
                    if (expand) {
                      const isOpen = expand.isOpen(r);
                      const hasDivider = i < drawn.length - 1;
                      const domRowId = rowId(r);
                      return (
                        <React.Fragment key={rowKey(r)}>
                          <DataTableRow
                            id={domRowId}
                            current={isOpen}
                            divider={hasDivider && !isOpen}
                            onClick={() => expand.onToggle(r)}
                            onKeyDown={(e) => {
                              if (e.target !== e.currentTarget) return;
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                expand.onToggle(r);
                              } else if (e.key === 'Escape' && isOpen) {
                                e.preventDefault();
                                e.stopPropagation();
                                expand.onToggle(r);
                              }
                            }}
                          >
                            {cells(r, isOpen)}
                          </DataTableRow>
                          <AnimatePresence initial={false}>
                            {isOpen && (
                              <tr
                                id={`${domRowId}-detail`}
                                data-fact-detail=""
                                className={cn(hasDivider && TR_DIVIDER_BELOW)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Escape') {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    expand.onToggle(r);
                                    document.getElementById(`${domRowId}-toggle`)?.focus();
                                  }
                                }}
                              >
                                <td colSpan={parts.columns.length} className="px-0 pb-4 pt-1">
                                  <motion.div {...reveal} className={cn(reveal.className, 'w-0 min-w-full')}>
                                    <div className="rounded-medium bg-ui-surface-dim px-4 py-4">
                                      {expand.render(r)}
                                    </div>
                                  </motion.div>
                                </td>
                              </tr>
                            )}
                          </AnimatePresence>
                        </React.Fragment>
                      );
                    }
                    return open ? (
                      <DataTableRow
                        key={rowKey(r)}
                        id={rowId(r)}
                        tabIndex={0}
                        divider={i < drawn.length - 1}
                        aria-label={open.label(r)}
                        onClick={(e) => open.onOpen(r, e.currentTarget)}
                        onKeyDown={(e) => {
                          if ((e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget) {
                            e.preventDefault();
                            open.onOpen(r, e.currentTarget);
                          }
                        }}
                      >
                        {cells(r)}
                      </DataTableRow>
                    ) : (
                      <DataTableRow key={rowKey(r)} id={rowId(r)} hoverLayer={false} divider={i < drawn.length - 1}>
                        {cells(r)}
                      </DataTableRow>
                    );
                  })}
                </tbody>
              </table>
            </ScrollX>
            <InlineExpandMotion
              shellRef={scrollXRef}
              ids={drawnRowIds}
              trigger={drawn.length}
              resetKey={resetKey}
              queryItems={queryTableBodyRows}
            />
            {kept.length === 0 && (
              <div id={`${id}-no-match`} className="mt-3 flex items-center justify-between gap-3">
                <p className={ACC_CARD_MUTED}>{accFactNoMatch(words || [...pickedByParam.values()].flatMap((s) => [...s]).join(', '))}</p>
                {(words !== '' || anyFacetActive) && (
                  <button id={`${id}-clear`} type="button" className={ACC_TEXT_ACTION} onClick={clearAllFilters}>
                    {ACC_HV2_CLEAR_FILTERS}
                  </button>
                )}
              </div>
            )}
            {cap !== null && detail
              ? kept.length > cap && (
                  <HomeDetailLink
                    id={id}
                    view={detail.view}
                    label={detail.label(kept.length, words !== '')}
                    extra={{ search: words }}
                  />
                )
              : hasMore && (
                  <TableFoot
                    id={`${id}-foot`}
                    action={
                      <button
                        id={`${id}-more`}
                        type="button"
                        className={ACC_TEXT_ACTION}
                        aria-controls={`${id}-table`}
                        onClick={showMore}
                      >
                        {ACC_O24_LIST_SHOW_MORE}
                      </button>
                    }
                  />
                )}
          </>
        )}
      </SectionCard>
    </FleetHoverProvider>
  );
}
