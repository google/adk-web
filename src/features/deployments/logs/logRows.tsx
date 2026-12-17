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
 * A deployment's log entries as the one table: the shared
 * `AccTable` (sortable, content-fitted, resizable columns; each filter in the head of the column it filters), Body M in
 * primary ink in every cell, the severity as the status mark (`AdkStatusMark`) before its word. One 48px row per entry; a
 * press (or Enter) opens the entry's JSON under it, and the row keeps its open fill while it shows.
 */
import React, { useCallback, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { cn } from '../../../lib/utils.ts';
import { DataTableCell, DataTableRow } from '../../../ui/data-display/DataTable.tsx';
import { TR_DIVIDER_BELOW } from '../../../ui/foundation/Divider.tsx';
import { GetCodeSnippet } from '../../../ui/shared/GetCodeSnippet.tsx';
import { useReveal } from '../../../ui/shared/Disclosure.tsx';
import type { HeaderFilterSpec } from '../../../ui/shared/table/HeaderFilter.tsx';
import { ACC_CELL_TRUNCATE, ColGroup, TableHead, tableLayout, useTable, type TableColumn } from '../../../ui/shared/table/Table.tsx';
import type { TableSkeletonColumn } from '../../../sdk/patterns/table/Table.tsx';
import { TruncatedText } from '../../../sdk/patterns/truncated-text/TruncatedText.tsx';
import { Tooltip } from '../../../ui/tooltip/Tooltip.tsx';
import { clockDateTime, clockTime } from '../../../platform/core/format.ts';
import type { LogEntry } from '../../../platform/core/adkTypes.ts';
import { ROW_CLASS, useRowOpen } from '../../../platform/evals/runsShared.tsx';
import { PageStatusMark, type PageStatusTone } from '../../../platform/shared/PageFrame.tsx';
import type { RangeOption } from '../../../platform/shared/RangeMenu.tsx';
import {
  ACC_O28S_RANGE_1D,
  ACC_O28S_RANGE_1H,
  ACC_O28S_RANGE_30D,
  ACC_O28S_RANGE_6H,
  ACC_O28S_RANGE_7D,
  ADK_DEPLOY_REVISION,
  ADK_LOGS_COL_LOG,
  ADK_LOGS_COL_MESSAGE,
  ADK_LOGS_COL_SEVERITY,
  ADK_LOGS_COL_TIME,
  ADK_LOGS_RANGE_15M,
} from '../../../copy.ts';

export type LogsRange = '15m' | '1h' | '6h' | '1d' | '7d' | '30d';
export const RANGE_MS: Record<LogsRange, number> = {
  '15m': 15 * 60_000,
  '1h': 3_600_000,
  '6h': 6 * 3_600_000,
  '1d': 24 * 3_600_000,
  '7d': 7 * 24 * 3_600_000,
  '30d': 30 * 24 * 3_600_000,
};
/** The time ranges, in the words every range menu uses ("Last 24 hours", not "Last day"). */
export const RANGES: readonly RangeOption<LogsRange>[] = [
  { value: '15m', label: ADK_LOGS_RANGE_15M },
  { value: '1h', label: ACC_O28S_RANGE_1H },
  { value: '6h', label: ACC_O28S_RANGE_6H },
  { value: '1d', label: ACC_O28S_RANGE_1D },
  { value: '7d', label: ACC_O28S_RANGE_7D },
  { value: '30d', label: ACC_O28S_RANGE_30D },
];

/** Worst first when Severity sorts high to low. */
export const SEVERITY_RANK: Record<string, number> = { EMERGENCY: 8, ALERT: 7, CRITICAL: 6, ERROR: 5, WARNING: 4, NOTICE: 3, INFO: 2, DEBUG: 1, DEFAULT: 0 };

/** Status color on the mark only: error and above in the error role, a warning in warning, the rest in muted ink. */
const severityMarkTone = (severity: string): PageStatusTone =>
  (SEVERITY_RANK[severity] ?? 0) >= SEVERITY_RANK.ERROR ? 'error' : severity === 'WARNING' ? 'warning' : 'neutral';

/** The severity as a word ("Error", "Info"): Cloud Logging's names, in the sentence case every status word takes. */
export const severityWord = (severity: string) => (severity ? severity.charAt(0) + severity.slice(1).toLowerCase() : severity);

/** The log's own name: the part after the service (`aiplatform.googleapis.com/reasoning_engine_stdout` reads its end). */
export const logNameOf = (log: string | undefined) => (log ? (log.split('/').pop() ?? log) : '');

/** An HTTP status as the status mark: 2xx positive, 4xx warning, 5xx error, the code in ink. */
const HttpStatus: React.FC<{ status: number }> = ({ status }) => (
  <PageStatusMark tone={status >= 500 ? 'error' : status >= 400 ? 'warning' : 'positive'} label={String(status)} />
);

/** Formats a Cloud Run / HTTP request object into a readable message string. */
const formatHttpRequestMessage = (http: NonNullable<LogEntry['httpRequest']>): string =>
  [
    http.method,
    http.path,
    http.status !== undefined ? String(http.status) : undefined,
    http.latencyMs !== undefined ? `${Math.round(http.latencyMs)} ms` : undefined,
  ]
    .filter(Boolean)
    .join(' ');

const hasHttpDetails = (http: LogEntry['httpRequest']): http is NonNullable<LogEntry['httpRequest']> =>
  Boolean(http && (http.status !== undefined || http.method || http.path || http.latencyMs !== undefined));

const httpRequestForDisplay = (entry: LogEntry): NonNullable<LogEntry['httpRequest']> | null => {
  const http = entry.httpRequest;
  return hasHttpDetails(http) && (http.status !== undefined || !entry.message.trim()) ? http : null;
};

/** An entry's message: a request's method, status mark, path and latency, or the entry's text, on one line. */
const LogMessage: React.FC<{ entry: LogEntry; open?: boolean }> = ({ entry, open }) => {
  const http = httpRequestForDisplay(entry);
  return http ? (
    <span className="flex min-w-0 items-center gap-2">
      {http.method && <span className="shrink-0">{http.method}</span>}
      {http.status !== undefined && <HttpStatus status={http.status} />}
      {http.path && <TruncatedText text={http.path} focusable={false} open={open} />}
      {http.latencyMs !== undefined && <span className="shrink-0 tabular-nums">{`${Math.round(http.latencyMs)} ms`}</span>}
    </span>
  ) : (
    <TruncatedText text={entry.message} focusable={false} open={open} />
  );
};

/** The header filters, per column the table can filter. */
export interface LogsTableFilters {
  severity?: HeaderFilterSpec;
  log?: HeaderFilterSpec;
  revision?: HeaderFilterSpec;
  message?: HeaderFilterSpec;
}

/** One entry's row and, while open, its JSON under it; memoized, so a toggle re-renders only the two rows that change. */
const LogRow = React.memo(function LogRow({
  tableId,
  entry,
  columns,
  open,
  onToggle,
  divider,
  withDate,
}: {
  tableId: string;
  entry: LogEntry;
  columns: readonly TableColumn<LogEntry>[];
  open: boolean;
  onToggle: (id: string) => void;
  /** The line under the row (under its open JSON while open); the last row draws none. */
  divider: boolean;
  withDate: boolean;
}) {
  const reveal = useReveal('quick');
  const row = useRowOpen(() => onToggle(entry.id));
  return (
    <>
      <DataTableRow
        id={`${tableId}-row-${entry.id}`}
        data-log-row={entry.id}
        aria-expanded={open}
        current={open}
        divider={divider && !open}
        onClick={row.onClick}
        {...row.props}
        className={ROW_CLASS}
      >
        {columns.map((c) => (
          <DataTableCell key={c.key} data-col={c.key} className="whitespace-nowrap">
            {c.key === 'time' ? (
              <span className="tabular-nums">{withDate ? clockDateTime(entry.timestamp) : clockTime(entry.timestamp)}</span>
            ) : c.key === 'severity' ? (
              <PageStatusMark tone={severityMarkTone(entry.severity)} label={severityWord(entry.severity)} />
            ) : c.key === 'log' ? (
              // The cell names the log; the kit tooltip names it whole on every hover.
              entry.log && entry.log !== logNameOf(entry.log) ? (
                <Tooltip content={entry.log} placement="top">
                  <span className={ACC_CELL_TRUNCATE}>{logNameOf(entry.log)}</span>
                </Tooltip>
              ) : (
                <TruncatedText text={logNameOf(entry.log)} focusable={false} />
              )
            ) : c.key === 'revision' ? (
              entry.revision ? <TruncatedText text={entry.revision} focusable={false} /> : null
            ) : (
              <LogMessage entry={entry} open={row.focused} />
            )}
          </DataTableCell>
        ))}
      </DataTableRow>
      <AnimatePresence initial={false}>
        {open && (
          <tr key="detail" data-log-detail="" className={divider ? TR_DIVIDER_BELOW : undefined}>
            <td colSpan={columns.length} className="px-0 pb-4">
              <motion.div {...reveal} className={cn(reveal.className, 'w-0 min-w-full')}>
                <GetCodeSnippet code={JSON.stringify(entry, null, 2)} language="json" label={entry.id} />
              </motion.div>
            </td>
          </tr>
        )}
      </AnimatePresence>
    </>
  );
});

/**
 * The logs table's columns while the entries load: `LogsTable`'s own heads in its order, the
 * Revision when the table will show it, the Message taking the room the others leave.
 */
export const logsSkeletonColumns = (revisionColumn = false): TableSkeletonColumn[] => [
  { key: 'time', label: ADK_LOGS_COL_TIME, width: 104 },
  { key: 'severity', label: ADK_LOGS_COL_SEVERITY, width: 56 },
  { key: 'log', label: ADK_LOGS_COL_LOG, shrink: true, width: 72 },
  ...(revisionColumn ? [{ key: 'revision', label: ADK_DEPLOY_REVISION, shrink: true, width: 96 }] : []),
  { key: 'message', label: ADK_LOGS_COL_MESSAGE, fill: true, width: 320 },
];

/**
 * The entries as a table: Time, Severity, Log, the Revision when asked (the entries name more than one, or its filter
 * applies), then the Message, which takes the room the others leave. Row ids are `${id}-row-${entry.id}`; sort and widths
 * persist under `${id}-table`. `measure` is every entry read, so a filter never moves a column.
 */
export const LogsTable: React.FC<{
  id: string;
  label: string;
  entries: readonly LogEntry[];
  /** Every entry read, before a filter: the columns fit these. */
  measure?: readonly LogEntry[];
  filters?: LogsTableFilters;
  revisionColumn?: boolean;
  showDate?: boolean;
}> = ({ id, label, entries, measure, filters, revisionColumn = false, showDate = false }) => {
  const [openId, setOpenId] = useState<string | null>(null);
  const toggleRow = useCallback((rowId: string) => setOpenId((o) => (o === rowId ? null : rowId)), []);
  const withDate = useMemo(() => {
    if (showDate) return true;
    const today = new Date().toDateString();
    return (measure ?? entries).some((e) => new Date(e.timestamp).toDateString() !== today);
  }, [showDate, measure, entries]);
  const columns = useMemo<TableColumn<LogEntry>[]>(
    () => [
      { key: 'time', label: ADK_LOGS_COL_TIME, descendingFirst: true, value: (e) => Date.parse(e.timestamp) },
      { key: 'severity', label: ADK_LOGS_COL_SEVERITY, descendingFirst: true, value: (e) => SEVERITY_RANK[e.severity] ?? 0, filter: filters?.severity },
      { key: 'log', label: ADK_LOGS_COL_LOG, shrink: true, value: (e) => logNameOf(e.log) || null, filter: filters?.log },
      ...(revisionColumn ? [{ key: 'revision', label: ADK_DEPLOY_REVISION, shrink: true, value: (e: LogEntry) => e.revision ?? null, filter: filters?.revision }] : []),
      {
        key: 'message',
        label: ADK_LOGS_COL_MESSAGE,
        fill: true,
        value: (e) => {
          const http = httpRequestForDisplay(e);
          return http ? formatHttpRequestMessage(http) || null : e.message || null;
        },
        filter: filters?.message,
      },
    ],
    [filters, revisionColumn],
  );
  const { tableRef, ...parts } = useTable({
    id: `${id}-table`,
    columns,
    rows: entries,
    measureRows: measure ?? entries,
    rowKey: (e) => e.id,
    initialSort: { key: 'time', descending: true },
  });
  const table = { ...parts, tableRef };
  return (
    <table ref={tableRef} id={`${id}-table`} aria-label={label} data-row-count={entries.length} {...tableLayout(parts.widths)}>
      <ColGroup columns={parts.widths} />
      <TableHead id={`${id}-table`} table={table} />
      <tbody>
        {parts.rows.map((entry, i) => (
          <LogRow
            key={entry.id}
            tableId={id}
            entry={entry}
            columns={parts.columns}
            divider={i < parts.rows.length - 1}
            open={openId === entry.id}
            onToggle={toggleRow}
            withDate={withDate}
          />
        ))}
      </tbody>
    </table>
  );
};
