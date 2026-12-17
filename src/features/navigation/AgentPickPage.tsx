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
 * Shared Builder Pick page host:
 *
 *   - Default order is recent-first (`initialSort = null`) with per-view pinned agents (`useAccViewPinList`)
 *     leading via 260ms FLIP `usePinGlide` and `RowPin` beside each available agent name.
 *   - Incompatible agents stay after all available rows as disabled (`aria-disabled`, `Tooltip` with reason,
 *     disabled ink, no pin button or open handler).
 *   - Uses `useAccTable` (`useAccTableSort` 3-state cycle + `measureAccTable`) + `<AccTableFoot>`.
 */
import { VizSkeletonPill } from '../../ui/shared/dataviz/VizParts.tsx';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useHref, useLocation, useSearchParams } from 'react-router-dom';
import { useReducedMotion } from 'framer-motion';
import { DataTableCell, DataTableRow } from '../../ui/data-display/DataTable.tsx';
import { Icon } from '../../styles/Icons.tsx';
import { Button } from '../../ui/foundation/Button.tsx';
import { Tooltip } from '../../ui/tooltip/Tooltip.tsx';
import { ROW_PRESS_GUARD } from '../../ui/shared/table/cellKeys.ts';
import { ACC_FOCUS_RING, ACC_TEXT_ACTION } from '../../ui/shared/hoverInk.ts';
import { SectionCard } from '../../ui/shared/calm/SectionCard.tsx';
import type { Status, StatusLink } from '../../platform/shared/calm/StatusCard.tsx';
import { ACC_SECTIONS } from '../../ui/shared/calm/calm.ts';
import type { FilterOption } from '../../ui/shared/table/HeaderFilter.tsx';
import { ACC_CELL_TRUNCATE, ColGroup, TableHead, tableLayout, useTable, type TableColumn } from '../../ui/shared/table/Table.tsx';
import { TableFoot } from '../../ui/shared/table/TableFoot.tsx';
import { ROUTES } from '../../routes.ts';
import { nextAccSort, sortAccRows, type Sort, type TableSort } from '../../ui/shared/table/useTableSort.ts';
import { useCapabilities } from '../../platform/shared/capabilitiesStore.ts';
import { ExpandableSearch, HeaderSearch } from '../../platform/shared/HeaderSearch.tsx';
import { TableSection } from '../../platform/shared/TableSection.tsx';
import { KeyMetricsSection, keyMetricsEntriesOf, type KeyMetricsEntry } from '../metrics/KeyMetricsSection.tsx';
import { KPI_AGENT_PARAM } from '../../platform/metrics/fleetKpis.ts';
import { shownKeysOf, usePageKeyMetrics, withUnshown } from '../../platform/shared/keyMetricsStore.ts';
import { useIncrementalList } from '../../platform/shared/useIncrementalList.ts';
import { queryTableBodyRows } from '../../sdk/core/motion/inlineExpand.ts';
import { InlineExpandMotion } from '../../sdk/react/InlineExpandMotion.tsx';
import { useAppNavigate } from '../../platform/core/state.ts';
import { useScopeLabel } from '../../platform/navigation/scope.ts';
import { pickMatchesSearch, type PickAgent } from './agentPickFacts.ts';
import { groupKey, unlistedLast } from '../../platform/fleet/allAgentsModel.ts';
import { recordAccVisit, useViewPinList, useVisitTimes } from '../../platform/navigation/pins.ts';
import { recentFirst } from '../../platform/navigation/recent.ts';
import { FleetPinViewContext, pinsFirst, usePinGlide, type FleetPinView } from '../../platform/navigation/fleetPinView.ts';
import { FleetAgentCell } from '../../platform/navigation/RowPin.tsx';
import { pinImplicitly } from '../../platform/navigation/followPin.ts';
import { AsyncSurface, type AsyncSource } from '../../platform/asyncState/index.ts';
import {
  ErrorState,
  PageFrame,
  ScrollX,
} from '../../platform/shared/PageFrame.tsx';
import {
  ACC_AGENT_STAT_NONE,
  ACC_EMPTY_BACK_HOME,
  ACC_NAV_SEARCH,
  ACC_HV2_CLEAR_FILTERS,
  ACC_HV2_COL_AGENT,
  ACC_HV2_FLEET_EMPTY_BODY,
  ACC_HV2_FLEET_EMPTY_COMMAND,
  ACC_HV2_FLEET_EMPTY_TITLE,
  ACC_PICK_NO_MATCH,
  ACC_O24_LIST_SHOW_MORE,
  ADK_HOME_LOADING,
  accAgentsTableTitle,
  accOpenDetail,
  accPickRowsFailed,
  accScaleAgents,
} from '../../copy.ts';

export const PICK_PAGE_SIZE = 50;

interface PickColumnFacet {
  /** URL query parameter key (`env`, `status`, `runtime`, `model`, `traces`, `traffic`). */
  param: string;
  /** Optional canonicalizer for raw URL values (e.g. `prod` -> `Production`). */
  normalize?: (raw: string) => string;
  /** Canonical facet value ids carried by an agent row. */
  values: (agent: PickAgent) => readonly string[];
  /** Optional human-readable label for a canonical value id. */
  labelOf?: (id: string) => string;
  /** Optional leading option order (unlisted values follow alphabetically). */
  order?: readonly string[];
}

export interface PickColumn extends TableColumn<PickAgent> {
  facet?: PickColumnFacet;
  cell: (agent: PickAgent) => React.ReactNode;
}

const domId = (agent: string) => agent.replace(/[^a-zA-Z0-9_-]/g, '_');

/** The exact agent a metric card's agent row narrows a pick page to (`?agent=`). */
export const PICK_AGENT_PARAM = KPI_AGENT_PARAM;

const AGENT_COLUMN: PickColumn = {
  key: 'agent',
  label: ACC_HV2_COL_AGENT,
  value: (a) => a.agent,
  shrink: true,
  cell: (a) => <FleetAgentCell id={a.agent} name={a.agent} />,
};

const AGENT_FACET: PickColumnFacet = { param: PICK_AGENT_PARAM, values: (a) => [a.agent] };

const ROW_UNAVAILABLE = '[&>td]:!text-ui-state-disabled-label [&>td_*]:!text-ui-state-disabled-label';

/** Numeric figure aligned to the cell's text size and weight. */
export const PickFigure: React.FC<{ text: string }> = ({ text }) => (
  <span className="tabular-nums">{text}</span>
);

/** Unmeasured or inapplicable cell dash in the row's ink. */
export const PickNone: React.FC = () => <span>{ACC_AGENT_STAT_NONE}</span>;

/** Subtle loading placeholder while a row's fact settles. */
export const PickPending: React.FC<{ w?: string }> = ({ w = 'w-8' }) => (
  <VizSkeletonPill data-pick-pending="" className={`h-2.5 ${w}`} />
);

/** Relative time text in the row's primary ink. */
export const PickTime: React.FC<{ text: string }> = ({ text }) => <span>{text}</span>;

export interface PickRowError {
  /** Short status text when Retry is ready (or non-rate-limited error). */
  label: string;
  /** Optional countdown label while `retryAtMs` is in the future (e.g. "Rate limited, retry in 15s"). */
  waitingLabel?: (remainingSeconds: number) => string;
  /** Epoch ms until which Retry stays disabled (429 `retry_after_ms`); omitted for immediate retry. */
  retryAtMs?: number;
  /** Full error message shown in the tooltip and wired to assistive tech via `aria-describedby`. */
  detail: string;
  tone: 'warning' | 'error';
  retryText: string;
  retryLabel: string;
  onRetry: () => void;
}

export const PickRowErrorContent: React.FC<{ id: string; err: PickRowError }> = ({ id, err }) => {
  const [now, setNow] = useState(() => Date.now());
  const remainingMs = err.retryAtMs !== undefined ? Math.max(0, err.retryAtMs - now) : 0;
  const waiting = remainingMs > 0;

  useEffect(() => {
    const retryAt = err.retryAtMs;
    if (retryAt === undefined) return;
    let timeoutId: ReturnType<typeof setTimeout> | undefined;
    let intervalId: ReturnType<typeof setInterval> | undefined;
    let cancelled = false;

    const scheduleDone = (delayMs: number) => {
      timeoutId = setTimeout(() => {
        if (cancelled) return;
        const current = Date.now();
        setNow(current);
        if (current >= retryAt) {
          if (intervalId !== undefined) {
            clearInterval(intervalId);
            intervalId = undefined;
          }
          return;
        }
        // Timers can wake slightly before wall-clock `retryAt`; reschedule so Retry cannot stay disabled.
        scheduleDone(Math.max(1, retryAt - current));
      }, delayMs);
    };

    const left = retryAt - Date.now();
    // Schedule 0ms when `retryAt` already elapsed so `now` catches up cleanly outside the effect body.
    scheduleDone(Math.max(0, left));
    if (left > 1000) {
      intervalId = setInterval(() => {
        const current = Date.now();
        setNow(current);
        if (current >= retryAt && intervalId !== undefined) {
          clearInterval(intervalId);
          intervalId = undefined;
        }
      }, 1000);
    }
    return () => {
      cancelled = true;
      if (timeoutId !== undefined) clearTimeout(timeoutId);
      if (intervalId !== undefined) clearInterval(intervalId);
    };
  }, [err.retryAtMs]);

  const remainingSecs = Math.ceil(remainingMs / 1000);
  const displayLabel = waiting && err.waitingLabel ? err.waitingLabel(remainingSecs) : err.label;
  const detailId = `${id}-error-detail`;

  return (
    <div data-pick-row-error="" className="flex items-center justify-end gap-3">
      <Tooltip content={err.detail} placement="top">
        <span
          tabIndex={0}
          aria-describedby={detailId}
          className={`inline-flex min-w-0 items-center gap-1.5 rounded-small ${ACC_FOCUS_RING}`}
        >
          <Icon
            size={16}
            aria-hidden="true"
            className={err.tone === 'warning' ? 'shrink-0 text-ui-warning' : 'shrink-0 text-ui-error'}
          >
            {err.tone === 'warning' ? 'warning' : 'error'}
          </Icon>
          <span className="truncate">{displayLabel}</span>
        </span>
      </Tooltip>
      <span id={detailId} className="sr-only">
        {err.detail}
      </span>
      <span className="inline-flex shrink-0 items-center" {...ROW_PRESS_GUARD}>
        <Button
          id={`${id}-retry`}
          variant="on-surface"
          size="ui-small"
          disabled={waiting}
          onClick={err.onRetry}
          aria-label={err.retryLabel}
          aria-describedby={detailId}
        >
          {err.retryText}
        </Button>
      </span>
    </div>
  );
};

export interface AgentPickPageProps {
  id: string;
  route?: string;
  title: string;
  scopeLabel?: string;
  loading?: boolean;
  error?: unknown;
  onRetry?: () => void;
  agents: readonly PickAgent[];
  columns: readonly PickColumn[];
  /** Default order: null opens recent-first; pass an AccSort only when an override is requested. */
  initialSort?: Sort | null;
  onOpen?: (agent: string, repo?: string) => void;
  onVisibleChange?: (visible: readonly PickAgent[]) => void;
  /** Returns why `agent` cannot open this section, pushing it after available rows in disabled ink. */
  unavailable?: (agent: PickAgent) => string | null;
  /** True while this row's async facts are still queued or loading (`aria-busy`, `data-row-pending`). */
  rowPending?: (agent: PickAgent) => boolean;
  /** Per-row read failure (rate limit or error) with a Retry action spanning the fact columns. */
  rowError?: (agent: PickAgent) => PickRowError | null;
  emptyTitle?: string;
  emptyBody?: string;
  emptyCommand?: string;
  /** Scoped page store key (`pageKeyMetricsKey(metricsKey)`) for top Key metrics. */
  metricsKey?: string;
  /** Live Hub-backed module KPI statuses rendered above the Pick table with `overview={false}`. */
  metrics?: readonly Status[];
  /** Query-param patches triggered by clicking each top KPI card (`empty string` clears that param). */
  metricLinks?: Readonly<Record<string, Readonly<Record<string, string>>>>;
}

function decodePickUrlSort(raw: string | null, columns: readonly PickColumn[]): Sort | null {
  if (!raw) return null;
  const reversed = raw.endsWith('-reverse');
  const rawKey = reversed ? raw.slice(0, -'-reverse'.length) : raw;
  const key = rawKey === 'name' ? 'agent' : rawKey;
  const col = columns.find((c) => c.key === key && (c.value || c.compare));
  if (!col) return null;
  const naturalDesc = Boolean(col.descendingFirst);
  return { key, descending: reversed ? !naturalDesc : naturalDesc };
}

function encodePickUrlSort(sort: Sort | null, columns: readonly PickColumn[], fallback: Sort | null): string {
  if (!sort) return '';
  if (fallback && sort.key === fallback.key && sort.descending === fallback.descending) return '';
  const col = columns.find((c) => c.key === sort.key);
  const naturalDesc = Boolean(col?.descendingFirst);
  const urlKey = sort.key === 'agent' ? 'name' : sort.key;
  return sort.descending !== naturalDesc ? `${urlKey}-reverse` : urlKey;
}

const PickKeyMetrics: React.FC<{
  id: string;
  metricsKey: string;
  metrics: readonly Status[];
  cardLink?: (entry: KeyMetricsEntry) => StatusLink | undefined;
}> = ({ id, metricsKey, metrics, cardLink }) => {
  const [stored, setKpis] = usePageKeyMetrics(metricsKey);
  const catalog = useMemo(() => keyMetricsEntriesOf(metrics, id), [metrics, id]);
  const catalogKeys = useMemo(() => catalog.map((e) => e.key), [catalog]);
  // A stored key the catalog no longer holds (a removed card) is skipped on read and kept on write, never dropped.
  const change = useCallback((keys: string[]) => setKpis(withUnshown(stored, catalogKeys, keys)), [setKpis, stored, catalogKeys]);
  return (
    <KeyMetricsSection
      id={id}
      overview={false}
      catalog={catalog}
      shown={shownKeysOf(stored, catalogKeys)}
      onChange={change}
      cardLink={cardLink}
      delay={0}
    />
  );
};

export const AgentPickPage: React.FC<AgentPickPageProps> = ({
  id,
  route,
  title,
  scopeLabel: scopeOverride,
  loading = false,
  error,
  onRetry,
  agents,
  columns: extraColumns,
  initialSort = null,
  onOpen,
  onVisibleChange,
  unavailable,
  rowPending,
  rowError,
  emptyTitle = ACC_HV2_FLEET_EMPTY_TITLE,
  emptyBody = ACC_HV2_FLEET_EMPTY_BODY,
  emptyCommand = ACC_HV2_FLEET_EMPTY_COMMAND,
  metricsKey,
  metrics,
  metricLinks,
}) => {
  const defaultScope = useScopeLabel();
  const scopeLabel = scopeOverride ?? (defaultScope || undefined);
  const tableId = `${id}-table`;
  const [params, setParams] = useSearchParams();
  const { canWrite } = useCapabilities({ params });
  const { pathname } = useLocation();
  const rootHref = useHref('/');
  const [search, setSearchState] = useState(() => params.get('find') ?? '');
  const reduce = useReducedMotion();

  const setSearch = useCallback(
    (nextSearch: string) => {
      setSearchState(nextSearch);
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (nextSearch.trim()) next.set('find', nextSearch);
          else next.delete('find');
          return next;
        },
        { replace: true },
      );
    },
    [setParams],
  );

  const pinned = useViewPinList(id);
  const visitAt = useVisitTimes();

  // A metric card's agent row opens the page narrowed to that agent (`?agent=`): while it is set, the Agent column filters
  // like a facet column, so its header shows the narrowing and Clear in its menu takes it away.
  const agentEntry = params.get(PICK_AGENT_PARAM) !== null;
  const agentColumn = useMemo<PickColumn>(() => (agentEntry ? { ...AGENT_COLUMN, facet: AGENT_FACET } : AGENT_COLUMN), [agentEntry]);
  const facetColumns = useMemo(
    () => [agentColumn, ...extraColumns].filter((c): c is PickColumn & { facet: PickColumnFacet } => Boolean(c.facet)),
    [agentColumn, extraColumns],
  );

  const pickedByParam = useMemo(() => {
    const map = new Map<string, Set<string>>();
    for (const col of facetColumns) {
      const { param, normalize } = col.facet;
      const raw = params.get(param);
      const vals = raw
        ? raw
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
            .map((s) => (normalize ? normalize(s) : s))
        : [];
      map.set(param, new Set(vals));
    }
    return map;
  }, [facetColumns, params]);

  const searchFiltered = useMemo(
    () => (search.trim() ? agents.filter((a) => pickMatchesSearch(a, search)) : agents),
    [agents, search],
  );

  const matchesFacet = useCallback((agent: PickAgent, facet: PickColumnFacet, picked: ReadonlySet<string>): boolean => {
    if (picked.size === 0) return true;
    const rowVals = facet.values(agent);
    return rowVals.some((v) => picked.has(v));
  }, []);

  const filtered = useMemo(() => {
    if (facetColumns.length === 0) return searchFiltered;
    return searchFiltered.filter((a) =>
      facetColumns.every((col) => matchesFacet(a, col.facet, pickedByParam.get(col.facet.param) ?? new Set())),
    );
  }, [searchFiltered, facetColumns, matchesFacet, pickedByParam]);

  const setFacetPicked = useCallback(
    (param: string, nextSet: Set<string>) => {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (nextSet.size === 0) next.delete(param);
          else next.set(param, [...nextSet].join(','));
          return next;
        },
        { replace: true },
      );
    },
    [setParams],
  );

  const clearAllFilters = useCallback(() => {
    setSearchState('');
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete('find');
        for (const col of facetColumns) next.delete(col.facet.param);
        return next;
      },
      { replace: true },
    );
  }, [setParams, facetColumns]);

  const { available, disabled } = useMemo(() => {
    if (!unavailable) return { available: filtered, disabled: [] as { agent: PickAgent; reason: string }[] };
    const ok: PickAgent[] = [];
    const off: { agent: PickAgent; reason: string }[] = [];
    for (const a of filtered) {
      const reason = unavailable(a);
      if (reason) off.push({ agent: a, reason });
      else ok.push(a);
    }
    return { available: ok, disabled: off };
  }, [filtered, unavailable]);

  const reasonByAgent = useMemo(
    () => new Map(disabled.map((d) => [d.agent.agent, d.reason])),
    [disabled],
  );

  const recentAvailable = useMemo(() => recentFirst(available, visitAt), [available, visitAt]);

  const allColumns = useMemo<PickColumn[]>(
    () => [
      ...[agentColumn, ...extraColumns].map((col): PickColumn => {
        if (!col.facet) return col;
        const { facet } = col;
        const picked = pickedByParam.get(facet.param) ?? new Set<string>();
        const pool = searchFiltered.filter((a) =>
          facetColumns.every((other) =>
            other.facet.param === facet.param ? true : matchesFacet(a, other.facet, pickedByParam.get(other.facet.param) ?? new Set()),
          ),
        );
        const counts = new Map<string, number>();
        for (const a of pool) {
          for (const v of facet.values(a)) counts.set(v, (counts.get(v) ?? 0) + 1);
        }
        const orderedIds: string[] = [];
        const seen = new Set<string>();
        for (const idItem of facet.order ?? []) {
          if (counts.has(idItem) || picked.has(idItem)) {
            orderedIds.push(idItem);
            seen.add(idItem);
          }
        }
        for (const idItem of [...counts.keys()].sort((a, b) => a.localeCompare(b))) {
          if (!seen.has(idItem)) {
            orderedIds.push(idItem);
            seen.add(idItem);
          }
        }
        const options: FilterOption[] = orderedIds.map((optId) => ({
          id: optId,
          label: facet.labelOf ? facet.labelOf(optId) : optId,
          count: counts.get(optId) ?? 0,
        }));
        const labelText = col.name ?? (typeof col.label === 'string' ? col.label : col.key);
        return {
          ...col,
          filter: {
            id: facet.param,
            label: labelText,
            options,
            picked,
            onChange: (next) => setFacetPicked(facet.param, next),
          },
        };
      }),
    ],
    [agentColumn, extraColumns, pickedByParam, searchFiltered, facetColumns, matchesFacet, setFacetPicked],
  );

  const urlSort = useMemo(() => decodePickUrlSort(params.get('sort'), allColumns), [params, allColumns]);

  const { tableRef: attachTable, ...tableParts } = useTable({
    id: tableId,
    columns: allColumns,
    rows: recentAvailable,
    rowKey: (a) => groupKey(a),
    initialSort,
    measureRows: agents,
  });

  const activeSort = urlSort ?? tableParts.sort.sort;
  const activeSortedRows = useMemo(
    () => (urlSort ? sortAccRows(recentAvailable, allColumns, urlSort) : tableParts.sort.rows),
    [urlSort, recentAvailable, allColumns, tableParts.sort.rows],
  );

  const pressSort = useCallback(
    (key: string) => {
      const col = allColumns.find((c) => c.key === key && (c.value || c.compare));
      if (!col) return;
      if (urlSort) {
        const next = nextAccSort(urlSort, key, Boolean(col.descendingFirst), initialSort);
        const encoded = encodePickUrlSort(next, allColumns, initialSort);
        setParams(
          (prev) => {
            const p = new URLSearchParams(prev);
            if (encoded) p.set('sort', encoded);
            else p.delete('sort');
            return p;
          },
          { replace: true },
        );
      } else {
        tableParts.sort.press(key);
      }
    },
    [allColumns, urlSort, initialSort, setParams, tableParts.sort],
  );

  const { sortable } = tableParts.sort;
  const effectiveSortApi = useMemo<TableSort<PickAgent>>(
    () => ({
      sort: activeSort,
      rows: activeSortedRows,
      sortable,
      press: pressSort,
      ariaSort: (key: string) =>
        !sortable(key)
          ? undefined
          : activeSort?.key === key
            ? activeSort.descending
              ? 'descending'
              : 'ascending'
            : 'none',
      arrowDescending: (key: string) =>
        activeSort?.key === key ? activeSort.descending : Boolean(allColumns.find((c) => c.key === key)?.descendingFirst),
    }),
    [activeSort, activeSortedRows, sortable, pressSort, allColumns],
  );

  const orderedAvailable = useMemo(() => {
    const base = activeSort ? activeSortedRows : recentAvailable;
    return unlistedLast(pinsFirst(base, pinned, (a) => a.agent));
  }, [activeSort, activeSortedRows, recentAvailable, pinned]);

  const ordered = useMemo(
    () => [...orderedAvailable, ...disabled.map((d) => d.agent)],
    [orderedAvailable, disabled],
  );

  const facetSig = useMemo(
    () => facetColumns.map((c) => `${c.facet.param}=${[...(pickedByParam.get(c.facet.param) ?? [])].join(',')}`).join('|'),
    [facetColumns, pickedByParam],
  );
  const resetKey = `${search.trim().toLowerCase()}|${facetSig}|${activeSort?.key ?? 'recent'}|${activeSort?.descending ? '1' : '0'}`;
  const { visible, remaining: more, showMore } = useIncrementalList(ordered, {
    pageSize: PICK_PAGE_SIZE,
    resetKey,
  });

  useEffect(() => {
    onVisibleChange?.(visible);
  }, [onVisibleChange, visible]);

  const tbodyRef = useRef<HTMLTableSectionElement | null>(null);
  const scrollXRef = useRef<HTMLDivElement | null>(null);
  const beforePinChange = usePinGlide(tbodyRef, pinned, Boolean(reduce));
  const pinContext = useMemo<FleetPinView>(
    () => ({ view: id, beforeChange: beforePinChange }),
    [id, beforePinChange],
  );

  const shownCols = useMemo(
    () => tableParts.widths.shown.map((k) => allColumns.find((c) => c.key === k)).filter((c): c is PickColumn => Boolean(c)),
    [tableParts.widths.shown, allColumns],
  );
  const rows = visible;
  const table = { ...tableParts, sort: effectiveSortApi, tableRef: attachTable };

  const metricCardLink = useCallback(
    (entry: KeyMetricsEntry): StatusLink | undefined => {
      const patch = metricLinks?.[entry.key];
      if (!patch) return undefined;
      const applyPatch = (baseParams: URLSearchParams) => {
        const next = new URLSearchParams(baseParams);
        for (const [k, v] of Object.entries(patch)) {
          if (v) next.set(k, v);
          else next.delete(k);
        }
        return next;
      };
      const next = applyPatch(params);
      const q = next.toString();
      const targetPath = route ?? pathname;
      const raw = q ? `${targetPath}?${q}` : targetPath;
      const base = rootHref.endsWith('/') ? rootHref.slice(0, -1) : rootHref;
      return {
        href: `${base}${raw}`,
        label: accOpenDetail(entry.status.title),
        onOpen: () => setParams((prev) => applyPatch(prev), { replace: true }),
      };
    },
    [metricLinks, params, pathname, rootHref, route, setParams],
  );

  const navigate = useAppNavigate();
  const openRow = (agent: string, repo?: string) => {
    recordAccVisit(agent);
    pinImplicitly('pick');
    if (onOpen) (repo ? onOpen(agent, repo) : onOpen(agent));
    else if (route) navigate(route, { app: agent, repo: repo ?? '' });
  };

  const errorText = error ? (error instanceof Error ? error.message : String(error)) : undefined;
  const pickSource: AsyncSource<readonly PickAgent[], string> = {
    data: agents.length > 0 ? agents : errorText || loading ? undefined : agents,
    isPending: loading && agents.length === 0,
    error: errorText && agents.length === 0 ? errorText : null,
    retry: onRetry,
    isEmpty: (list) => list.length === 0,
  };
  const cmd = canWrite && emptyCommand ? emptyCommand : '';

  const anyRowPending = Boolean(rowPending && rows.some((a) => !reasonByAgent.get(a.agent) && rowPending(a)));
  const settledErrorCount = rowError
    ? rows.filter((a) => !reasonByAgent.get(a.agent) && !rowPending?.(a) && Boolean(rowError(a))).length
    : 0;

  const tableCard = (
    <FleetPinViewContext.Provider value={pinContext}>
      {!(metricsKey && metrics?.length) && <HeaderSearch id={`${id}-search`} value={search} onChange={setSearch} placeholder={ACC_NAV_SEARCH} />}
      <SectionCard id={`${id}-card`} data-agent-pick={id} innerClassName="flex flex-col">
        <div className="flex min-w-0 flex-col" data-pin-view={id}>
          {rowPending && (
            <span id={`${id}-rows-loading`} role="status" className="sr-only">
              {anyRowPending ? ADK_HOME_LOADING : ''}
            </span>
          )}
          {rowError && (
            <span id={`${id}-rows-error`} role="status" aria-live="polite" aria-atomic="true" className="sr-only">
              {!anyRowPending && settledErrorCount > 0 ? accPickRowsFailed(settledErrorCount) : ''}
            </span>
          )}
          <ScrollX frameRef={scrollXRef}>
            <table ref={attachTable} id={tableId} aria-label={title} {...tableLayout(tableParts.widths)}>
              <ColGroup columns={tableParts.widths} />
              <TableHead id={tableId} table={table} />
              <tbody ref={tbodyRef}>
                {rows.map((a, index) => {
                  const why = reasonByAgent.get(a.agent) ?? null;
                  const pendingRow = !why && Boolean(rowPending?.(a));
                  const errRow = !why && !pendingRow ? (rowError?.(a) ?? null) : null;
                  const rowDomId = `${tableId}-row-${domId(a.agent)}`;
                  const rowDescribedBy = why ? `${id}-why-${domId(a.agent)}` : errRow ? `${rowDomId}-error-detail` : undefined;
                  const row = (
                    <DataTableRow
                      key={groupKey(a)}
                      id={rowDomId}
                      data-agent={a.agent}
                      data-agent-row={a.agent}
                      data-status={a.status}
                      data-row-pending={pendingRow ? 'true' : undefined}
                      data-row-error={errRow ? 'true' : undefined}
                      tabIndex={0}
                      aria-busy={pendingRow ? 'true' : undefined}
                      aria-disabled={why ? 'true' : undefined}
                      aria-describedby={rowDescribedBy}
                      hoverLayer={!why}
                      className={why ? ROW_UNAVAILABLE : undefined}
                      divider={index < rows.length - 1}
                      onClick={() => {
                        if (!why) openRow(a.agent, a.repo);
                      }}
                      onKeyDown={(e) => {
                        if ((e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget && !why) {
                          e.preventDefault();
                          openRow(a.agent, a.repo);
                        }
                      }}
                    >
                      {errRow && shownCols.length >= 1 ? (
                        shownCols.length > 1 ? (
                          <>
                            {(() => {
                              const firstCol = shownCols[0]!;
                              const content = firstCol.cell(a);
                              return (
                                <DataTableCell
                                  key={firstCol.key}
                                  data-col={firstCol.key}
                                  numeric={firstCol.numeric}
                                  className="whitespace-nowrap text-ui-on-surface"
                                >
                                  {firstCol.shrink ? (
                                    typeof content === 'string' ? (
                                      <div className={ACC_CELL_TRUNCATE}>{content}</div>
                                    ) : (
                                      <div className="flex min-w-0 max-w-full">{content}</div>
                                    )
                                  ) : (
                                    content
                                  )}
                                </DataTableCell>
                              );
                            })()}
                            <DataTableCell
                              colSpan={shownCols.length - 1}
                              data-col="error"
                              className="whitespace-nowrap text-ui-on-surface"
                            >
                              <PickRowErrorContent id={rowDomId} err={errRow} />
                            </DataTableCell>
                          </>
                        ) : (
                          (() => {
                            const firstCol = shownCols[0]!;
                            const content = firstCol.cell(a);
                            return (
                              <DataTableCell
                                key={firstCol.key}
                                data-col={firstCol.key}
                                numeric={firstCol.numeric}
                                className="whitespace-nowrap text-ui-on-surface"
                              >
                                <div className="flex min-w-0 items-center justify-between gap-3">
                                  <div className="flex min-w-0 flex-1">{content}</div>
                                  <PickRowErrorContent id={rowDomId} err={errRow} />
                                </div>
                              </DataTableCell>
                            );
                          })()
                        )
                      ) : (
                        shownCols.map((c, ci) => {
                          const content = c.cell(a);
                          return (
                            <DataTableCell
                              key={c.key}
                              data-col={c.key}
                              numeric={c.numeric}
                              className={c.numeric ? 'whitespace-nowrap tabular-nums text-ui-on-surface' : 'whitespace-nowrap text-ui-on-surface'}
                            >
                              {c.shrink ? (
                                typeof content === 'string' ? (
                                  <div className={ACC_CELL_TRUNCATE}>{content}</div>
                                ) : (
                                  <div className="flex min-w-0 max-w-full">{content}</div>
                                )
                              ) : (
                                content
                              )}
                              {why && ci === 0 && (
                                <span hidden id={`${id}-why-${domId(a.agent)}`}>
                                  {why}
                                </span>
                              )}
                            </DataTableCell>
                          );
                        })
                      )}
                    </DataTableRow>
                  );
                  return why ? (
                    <FleetPinViewContext.Provider key={groupKey(a)} value={null}>
                      <Tooltip content={why} placement="top" align="start">
                        {row}
                      </Tooltip>
                    </FleetPinViewContext.Provider>
                  ) : (
                    row
                  );
                })}
              </tbody>
            </table>
          </ScrollX>
          <InlineExpandMotion
            shellRef={scrollXRef}
            ids={rows.map((a) => a.agent)}
            trigger={visible.length}
            resetKey={resetKey}
            reduce={Boolean(reduce)}
            queryItems={queryTableBodyRows}
          />
          {filtered.length === 0 && (
            <div id={`${id}-no-match`} className="flex items-center justify-between gap-3 py-3">
              <p className="body-medium text-ui-on-surface-variant">{ACC_PICK_NO_MATCH}</p>
              <button id={`${id}-clear`} type="button" className={ACC_TEXT_ACTION} onClick={clearAllFilters}>
                {ACC_HV2_CLEAR_FILTERS}
              </button>
            </div>
          )}
          <TableFoot
            id={`${id}-foot`}
            action={
              more > 0 ? (
                <button
                  id={`${id}-more`}
                  type="button"
                  className={ACC_TEXT_ACTION}
                  onClick={showMore}
                >
                  {ACC_O24_LIST_SHOW_MORE}
                </button>
              ) : undefined
            }
          />
        </div>
      </SectionCard>
    </FleetPinViewContext.Provider>
  );

  return (
    <PageFrame id={id} title={title} scopeLabel={scopeLabel}>
      <AsyncSurface
        id={id}
        source={pickSource}
        resetKey={id}
        loading={{
          id: `${id}-loading`,
          shape: 'table',
          label: ADK_HOME_LOADING,
          nested: true,
          // The pick table it will be: the same columns under their labels, a bone in each cell.
          table: { columns: allColumns },
        }}
        error={(message, retryFn) => <ErrorState id={`${id}-error`} message={message} onRetry={retryFn} />}
        empty={
          cmd
            ? {
                id: `${id}-empty`,
                scene: 'agents',
                scope: 'page',
                title: emptyTitle,
                body: emptyBody,
                command: cmd,
              }
            : {
                id: `${id}-empty`,
                scene: 'agents',
                scope: 'page',
                title: emptyTitle,
                body: emptyBody,
                action: { label: ACC_EMPTY_BACK_HOME, onClick: () => navigate(ROUTES.DEV_TOOLS_ADK_HOME, { app: '' }) },
              }
        }
      >
        {() =>
          metricsKey && metrics?.length ? (
            // Key metrics, then the table's header a section's 40px below.
            <div className={ACC_SECTIONS} data-module-page={id}>
              <PickKeyMetrics
                id={`${id}-kpis`}
                metricsKey={metricsKey}
                metrics={metrics}
                cardLink={metricLinks ? metricCardLink : undefined}
              />
              <TableSection
                id={`${id}-agents`}
                title={accAgentsTableTitle(true)}
                count={ordered.length}
                countLabel={accScaleAgents}
                actions={<ExpandableSearch id={`${id}-search`} value={search} onChange={setSearch} placeholder={ACC_NAV_SEARCH} />}
                delay={0}
              >
                {tableCard}
              </TableSection>
            </div>
          ) : (
            tableCard
          )
        }
      </AsyncSurface>
    </PageFrame>
  );
};
