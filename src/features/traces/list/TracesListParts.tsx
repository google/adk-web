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
 * The Traces list's parts that act: count filters (Eval's grammar: "3 waiting for approval" is the
 * filter), the "What went wrong" rows (each pattern filters the table) and the run table, one line
 * per run, whose row opens the run page.
 */
import React from 'react';
import { cn } from '../../../lib/utils.ts';
import { DataTableCell, DataTableRow } from '../../../ui/data-display/DataTable.tsx';
import { SectionCard } from '../../../ui/shared/calm/SectionCard.tsx';
import { ACC_HOVER_LAYER, ACC_ROW_FOCUS, ACC_ROW_SELECTED, ACC_ROW_SHAPE } from '../../../ui/shared/hoverInk.ts';
import { duration, relativeTime } from '../../../platform/core/format.ts';
import { PageStatusMark, type PageStatusTone } from '../../../platform/shared/PageFrame.tsx';
import { ColGroup, TableHead, tableLayout, useTable, type TableColumn } from '../../../ui/shared/table/Table.tsx';
import type { TableSkeletonColumn } from '../../../sdk/patterns/table/Table.tsx';
import { TruncatedText } from '../../../sdk/patterns/truncated-text/TruncatedText.tsx';
import type { AtifModel } from '../../../platform/traces/atifModel.ts';
import type { ListColumn, Pattern } from '../../../platform/traces/contract.ts';
import type { TraceListItem, TraceStatus } from '../data/traceList.ts';
import { formatCost, formatPercent, rowCachedShare, rowCost, rowDuration, rowSteps } from './listModel.ts';
import {
  ADK_TRACES_REDACTED,
  TRACES_LIST_COL_ASK,
  TRACES_LIST_COL_CACHE,
  TRACES_LIST_COL_COST,
  TRACES_LIST_COL_DURATION,
  TRACES_LIST_COL_OUTCOME,
  TRACES_LIST_COL_STEPS,
  TRACES_LIST_COL_WHEN,
  TRACES_LIST_CELL_NOT_LOADED,
  TRACES_LIST_NO_MATCH,
  TRACES_LIST_OPEN_RUN,
  TRACES_LIST_OUTCOME_FAILED,
  TRACES_LIST_OUTCOME_RUNNING,
  TRACES_LIST_OUTCOME_SUCCEEDED,
  TRACES_LIST_OUTCOME_UNKNOWN,
  TRACES_LIST_OUTCOME_WAITING,
  TRACES_LIST_PATTERN_RUNS,
  TRACES_LIST_PATTERN_RUNS_ONE,
  ADK_NAV_TRACES,
} from '../../../copy.ts';

export const OUTCOME_MARK: Readonly<Record<TraceStatus, { label: string; tone: PageStatusTone }>> = {
  succeeded: { label: TRACES_LIST_OUTCOME_SUCCEEDED, tone: 'positive' },
  failed: { label: TRACES_LIST_OUTCOME_FAILED, tone: 'error' },
  waiting: { label: TRACES_LIST_OUTCOME_WAITING, tone: 'warning' },
  running: { label: TRACES_LIST_OUTCOME_RUNNING, tone: 'busy' },
  unknown: { label: TRACES_LIST_OUTCOME_UNKNOWN, tone: 'neutral' },
};

const MARK_FILL: Readonly<Record<PageStatusTone, string>> = {
  positive: 'bg-ui-positive',
  error: 'bg-ui-error',
  warning: 'bg-ui-warning',
  busy: 'bg-ui-on-surface-variant',
  neutral: 'bg-ui-on-surface-variant',
};

/**
 * A count that filters (Eval's "1 regressed"): the 8px status mark when it counts an outcome, the
 * words in ink; pressed, the selected-filter accent container. Zero draws nothing.
 */
export const TracesCountFilter: React.FC<{
  id: string;
  label: string;
  count: number;
  tone?: PageStatusTone;
  pressed: boolean;
  onToggle: () => void;
}> = ({ id, label, count, tone, pressed, onToggle }) => {
  if (count === 0) return null;
  return (
    <button
      id={id}
      type="button"
      aria-pressed={pressed}
      onClick={onToggle}
      className={cn(
        'ui-state-layer inline-flex h-7 shrink-0 items-center gap-2 rounded-full px-2.5 body-small text-ui-on-surface',
        pressed ? 'bg-ui-accent-container' : 'bg-ui-on-surface-low',
        'focus:outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-on-surface',
      )}
    >
      {tone && <span aria-hidden className={cn('size-2 shrink-0 rounded-full', MARK_FILL[tone])} />}
      {label.split('{count}').join(String(count))}
    </button>
  );
};

/**
 * "What went wrong": one 48px row per pattern, the label in ink, what it means muted, the run count at the end. The
 * list is the section's body, so it sits in the section card; a row's fill reaches 8px past the
 * card's content edge.
 */
export const TracesPatterns: React.FC<{
  id: string;
  patterns: readonly Pattern[];
  active: string | null;
  onToggle: (id: string) => void;
}> = ({ id, patterns, active, onToggle }) => (
  <SectionCard id={`${id}-card`}>
    <ul id={id} className="-mx-2 flex flex-col">
      {patterns.map((p) => {
        const pressed = active === p.id;
        return (
          <li key={p.id}>
            <button
              id={`${id}-${p.id.replace(/[^\w-]/g, '-')}`}
              type="button"
              aria-pressed={pressed}
              onClick={() => onToggle(p.id)}
              className={cn('flex h-12 w-full cursor-pointer items-center gap-6 px-2 text-left', ACC_ROW_SHAPE, ACC_ROW_FOCUS, pressed ? ACC_ROW_SELECTED : ACC_HOVER_LAYER)}
            >
              <span className="flex min-w-0 flex-1 items-baseline gap-3">
                <span className="shrink-0 body-medium text-ui-on-surface max-sm:min-w-0 max-sm:shrink max-sm:truncate">{p.label}</span>
                {p.detail && <span className="min-w-0 truncate body-medium text-ui-on-surface-variant">{p.detail}</span>}
              </span>
              <span className="w-20 shrink-0 text-right body-medium tabular-nums text-ui-on-surface">
                {p.count === 1 ? TRACES_LIST_PATTERN_RUNS_ONE : TRACES_LIST_PATTERN_RUNS.split('{count}').join(String(p.count))}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  </SectionCard>
);

const EMPTY_CELL = '\u2013';

/**
 * Trajectories loaded for the rows in view, by run id: what a lens column reads (`ListColumn.cell`'s
 * model). Absent: the cell gets null, as the contract allows.
 */
export type RowModels = ReadonlyMap<string, AtifModel>;

/** What a row shows as its ask: the ask, or (without content) that it was not captured and the first tool; a row that names neither shows its run id. */
export const runTitle = (run: TraceListItem) =>
  run.ask ?? (run.firstTool ? ADK_TRACES_REDACTED.split('{tool}').join(run.firstTool) : run.ref.runId);

const RunRow: React.FC<{ id: string; run: TraceListItem; model: AtifModel | null; loaded: boolean; lensColumns?: ReadonlySet<string>; columns: readonly ListColumn[]; showCache: boolean; now: number; divider: boolean; onOpen: () => void }> = ({
  id,
  run,
  model,
  loaded,
  lensColumns,
  columns,
  showCache,
  now,
  divider,
  onOpen,
}) => {
  const title = runTitle(run);
  const steps = rowSteps(run);
  const cache = rowCachedShare(run.row);
  const mark = OUTCOME_MARK[run.outcome];
  return (
    <DataTableRow
      id={`${id}-row-${run.ref.runId}`}
      className={cn('cursor-pointer', ACC_ROW_FOCUS)}
      divider={divider}
      onClick={onOpen}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onOpen();
        }
      }}
      tabIndex={0}
      role="link"
      aria-label={TRACES_LIST_OPEN_RUN.split('{ask}').join(title)}
    >
      <DataTableCell>
        <TruncatedText text={title} focusable={false} />
      </DataTableCell>
      <DataTableCell className="whitespace-nowrap">
        <PageStatusMark tone={mark.tone} label={mark.label} />
      </DataTableCell>
      <DataTableCell numeric className="tabular-nums">
        {steps ?? EMPTY_CELL}
      </DataTableCell>
      <DataTableCell numeric className="whitespace-nowrap tabular-nums">
        {rowDuration(run) === null ? EMPTY_CELL : duration(rowDuration(run) ?? 0)}
      </DataTableCell>
      <DataTableCell numeric className="whitespace-nowrap tabular-nums">
        {rowCost(run) === null ? EMPTY_CELL : formatCost(rowCost(run) ?? 0)}
      </DataTableCell>
      {showCache && (
        <DataTableCell numeric className="whitespace-nowrap tabular-nums">
          {cache === null ? EMPTY_CELL : formatPercent(cache)}
        </DataTableCell>
      )}
      {columns.map((c) => (
        <DataTableCell key={c.id} {...(lensColumns?.has(c.id) ? { 'data-loaded': loaded, title: loaded ? undefined : TRACES_LIST_CELL_NOT_LOADED } : {})} numeric={c.align === 'end'} className="whitespace-nowrap tabular-nums">
          <TruncatedText text={c.cell(run.ref, model) ?? EMPTY_CELL} focusable={false} />
        </DataTableCell>
      ))}
      <DataTableCell className="whitespace-nowrap">{relativeTime(run.ref.startedAt, now)}</DataTableCell>
    </DataTableRow>
  );
};

/**
 * The runs table while the runs load: `TracesTable`'s fixed columns
 * in its order (the lens columns and Cache show only when the runs carry them, so they wait for the runs).
 */
export const TRACES_LIST_SKELETON_COLUMNS: readonly TableSkeletonColumn[] = [
  { key: 'ask', label: TRACES_LIST_COL_ASK, shrink: true, width: 280 },
  { key: 'outcome', label: TRACES_LIST_COL_OUTCOME, width: 72 },
  { key: 'steps', label: TRACES_LIST_COL_STEPS, numeric: true, width: 24 },
  { key: 'duration', label: TRACES_LIST_COL_DURATION, numeric: true, width: 48 },
  { key: 'cost', label: TRACES_LIST_COL_COST, numeric: true, width: 48 },
  { key: 'when', label: TRACES_LIST_COL_WHEN, width: 88 },
];

/**
 * The runs: one table style, 48px rows, core columns plus the resolved lenses' and platform's. Cache % is core
 * but drawn only when the agent's runs carry cached-token metrics (`showCache`).
 */
export const TracesTable: React.FC<{
  id: string;
  runs: readonly TraceListItem[];
  /** Trajectories loaded for lens columns; a row without one passes null to `cell`. */
  models?: RowModels;
  columns: readonly ListColumn[];
  /** Column ids drawn from first paint, whatever the rows hold (a lens's: its cells fill in as trajectories load). */
  stableColumns?: ReadonlySet<string>;
  showCache: boolean;
  now: number;
  onOpen: (run: TraceListItem) => void;
  /** The table's accessible name; the page's title by default. */
  label?: string;
}> = ({ id, runs, models, columns: declared, stableColumns, showCache, now, onOpen, label = ADK_NAV_TRACES }) => {
  const modelOf = (r: TraceListItem) => models?.get(r.ref.runId) ?? null;
  // Strict gating on data: a column with nothing to say for any row in view is not drawn. A lens column's cells
  // fill in as trajectories open, so it holds its place until a row has opened, then follows the opened rows.
  const anyOpened = runs.some((r) => models?.has(r.ref.runId));
  const columns = declared.filter((c) =>
    stableColumns?.has(c.id)
      ? !anyOpened || runs.some((r) => models?.has(r.ref.runId) && c.cell(r.ref, modelOf(r)) !== null)
      : runs.some((r) => c.cell(r.ref, modelOf(r)) !== null),
  );
  // The kit draws the table: the same columns at their content's width, the ask and the lens
  // columns ending in an ellipsis when they run short. No sort and no resize edge, as before.
  const head: TableColumn<TraceListItem>[] = [
    { key: 'ask', label: TRACES_LIST_COL_ASK, shrink: true },
    { key: 'outcome', label: TRACES_LIST_COL_OUTCOME },
    { key: 'steps', label: TRACES_LIST_COL_STEPS, numeric: true },
    { key: 'duration', label: TRACES_LIST_COL_DURATION, numeric: true },
    { key: 'cost', label: TRACES_LIST_COL_COST, numeric: true },
    ...(showCache ? [{ key: 'cache', label: TRACES_LIST_COL_CACHE, numeric: true }] : []),
    ...columns.map((c) => ({ key: `lens-${c.id}`, label: c.label, numeric: c.align === 'end', shrink: true })),
    { key: 'when', label: TRACES_LIST_COL_WHEN },
  ];
  const table = useTable({
    id,
    columns: head,
    rows: runs,
    rowKey: (r) => r.ref.runId,
    measureKey: (r) => `${r.ref.runId}|${r.outcome}|${models?.has(r.ref.runId) ? 1 : 0}|${relativeTime(r.ref.startedAt, now)}`,
    initialSort: null,
    resize: false,
  });
  const { tableRef } = table;
  // Nothing matched: the head stays and one muted line sits under it.
  return (
    <>
      <table ref={tableRef} id={id} aria-label={label} {...tableLayout(table.widths)}>
        <ColGroup columns={table.widths} />
        <TableHead id={id} table={table} />
        <tbody>
          {table.rows.map((run, i) => (
            <RunRow
              key={run.ref.runId}
              id={id}
              run={run}
              model={modelOf(run)}
              loaded={!!models?.has(run.ref.runId)}
              lensColumns={stableColumns}
              columns={columns}
              showCache={showCache}
              now={now}
              divider={i < table.rows.length - 1}
              onOpen={() => onOpen(run)}
            />
          ))}
        </tbody>
      </table>
      {runs.length === 0 && (
        <p id={`${id}-no-match`} className="py-3 body-medium text-ui-on-surface-variant">
          {TRACES_LIST_NO_MATCH}
        </p>
      )}
    </>
  );
};
