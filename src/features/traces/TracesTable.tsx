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
 * The conversations table, in Builder Home's agents table treatment:
 * a table header (`AdkTableSection`: "Conversations", the window's total, then search and edit columns resting hidden),
 * every filter in the column it filters (Trouble, Agent, Tools), and every cell in Body M primary ink. A trouble code
 * leads with its status glyph; a healthy conversation leaves Trouble blank. Sortable, content-fitted columns come from
 * `useAccTable`; When and Asked are fixed, the rest the person picks and orders (`AdkPickOrderDialog`).
 */
import React, { useCallback, useMemo, useState } from 'react';
import { cn } from '../../lib/utils.ts';
import { Icon } from '../../styles/Icons.tsx';
import { DataTableCell, DataTableRow } from '../../ui/data-display/DataTable.tsx';
import { HeaderIconButton } from '../../ui/shared/HeaderIconButton.tsx';
import { ACC_TEXT_ACTION } from '../../ui/shared/hoverInk.ts';
import { SectionCard } from '../../ui/shared/calm/SectionCard.tsx';
import { readPref, writePref } from '../../ui/shared/prefStorage.ts';
import type { FilterOption } from '../../ui/shared/table/HeaderFilter.tsx';
import {
  ColGroup,
  TableHead,
  tableLayout,
  useTable,
  type TableColumn,
} from '../../ui/shared/table/Table.tsx';
import { TableFoot } from '../../ui/shared/table/TableFoot.tsx';
import { useStoredSortKey } from '../../ui/shared/table/useTableSort.ts';
import { TruncatedText } from '../../sdk/patterns/truncated-text/TruncatedText.tsx';
import { duration } from '../../platform/core/format.ts';
import { ROW_CLASS, useRowOpen } from '../../platform/evals/runsShared.tsx';
import { ExpandableSearch } from '../../platform/shared/HeaderSearch.tsx';
import { ScrollX, type PageLoadingTable } from '../../platform/shared/PageFrame.tsx';
import {
  checkConfigurableColumns,
  tableColumnConfigData,
  type TableColumnConfig,
  type TableSkeletonColumn,
} from '../../sdk/patterns/table/Table.tsx';
import { PickOrderDialog } from '../../platform/shared/PickOrderDialog.tsx';
import { TableSection } from '../../platform/shared/TableSection.tsx';
import {
  DEFAULT_OPTIONAL_COLUMNS,
  TRACE_ANY_TROUBLE,
  TRACE_COLUMN_CATALOG,
  TRACE_NO_TROUBLE,
  formatCommaInt,
  formatTraceAgo,
  type ConversationTraceRow,
  type OptionalTraceColumn,
  type TraceFacetCounts,
} from './tracesWaterfallModel.ts';
import {
  ACC_AGENTS_COLS_DIALOG_LEAD,
  ACC_AGENTS_COLS_DIALOG_LIST,
  ACC_AGENTS_COLS_DIALOG_MIN,
  ACC_AGENTS_COLS_DIALOG_TITLE,
  ACC_AGENTS_COLS_EDIT,
  ACC_AGENT_STAT_NONE,
  ACC_TRACES_CONVERSATIONS_TITLE,
  ACC_TRACES_FILTER_ANY_TROUBLE,
  ACC_TRACES_FILTER_NO_TROUBLE,
  ACC_TRACES_NO_INPUT,
  ACC_TRACES_SWIM_CLEAR_FILTERS,
  ACC_TRACES_SWIM_COL_AGENT,
  ACC_TRACES_SWIM_COL_ASKED,
  ACC_TRACES_SWIM_COL_DURATION,
  ACC_TRACES_SWIM_COL_TOKENS,
  ACC_TRACES_SWIM_COL_TOOLS,
  ACC_TRACES_SWIM_COL_TROUBLE,
  ACC_TRACES_SWIM_COL_TURNS,
  ACC_TRACES_SWIM_COL_WHEN,
  ACC_TRACES_SWIM_SEARCH_CONV,
  ACC_TRACES_SWIM_TABLE_ARIA,
  ACC_WORKBENCH_NONE_TITLE,
  TRACES_LIST_LOAD_MORE,
  accTracesSwimConvNoun,
  accTracesSwimTokenFlow,
} from '../../copy.ts';

/** The header filters the table owns, by the facet each one sets. */
export type TraceFacet = 'troubles' | 'agents' | 'tools';
export type TracePicks = Readonly<Record<TraceFacet, ReadonlySet<string>>>;

/** Where the person's column picks and order persist. */
const TRACE_COLUMNS_KEY = 'acc.traces.cols';

const COLUMN_LABEL: Readonly<Record<OptionalTraceColumn, string>> = {
  trouble: ACC_TRACES_SWIM_COL_TROUBLE,
  agent: ACC_TRACES_SWIM_COL_AGENT,
  tools: ACC_TRACES_SWIM_COL_TOOLS,
  turns: ACC_TRACES_SWIM_COL_TURNS,
  duration: ACC_TRACES_SWIM_COL_DURATION,
  tokens: ACC_TRACES_SWIM_COL_TOKENS,
};
const COLUMN_CATALOG = TRACE_COLUMN_CATALOG.map((key) => ({ key, label: COLUMN_LABEL[key] }));
/** The column each header filter sits in: a filter that applies keeps its column shown. */
const FACET_COLUMN: Readonly<Record<TraceFacet, OptionalTraceColumn>> = { troubles: 'trouble', agents: 'agent', tools: 'tools' };

const readColumns = (): OptionalTraceColumn[] => {
  try {
    const parsed: unknown = JSON.parse(readPref(TRACE_COLUMNS_KEY) ?? 'null');
    if (!Array.isArray(parsed)) return [...DEFAULT_OPTIONAL_COLUMNS];
    const keys = parsed.filter((k): k is OptionalTraceColumn => (TRACE_COLUMN_CATALOG as readonly string[]).includes(k));
    return keys.length > 0 ? [...new Set(keys)] : [...DEFAULT_OPTIONAL_COLUMNS];
  } catch {
    return [...DEFAULT_OPTIONAL_COLUMNS];
  }
};

/** The optional columns' heads and alignment before any row is read (`TracesTable`'s own, without their filters). */
const SKELETON_COLUMN: Readonly<Record<OptionalTraceColumn, TableSkeletonColumn>> = {
  trouble: { key: 'trouble', label: ACC_TRACES_SWIM_COL_TROUBLE, shrink: true, floor: 120, width: 96 },
  agent: { key: 'agent', label: ACC_TRACES_SWIM_COL_AGENT, shrink: true, floor: 120, width: 112 },
  tools: { key: 'tools', label: ACC_TRACES_SWIM_COL_TOOLS, shrink: true, floor: 120, width: 128 },
  turns: { key: 'turns', label: ACC_TRACES_SWIM_COL_TURNS, numeric: true, width: 24 },
  duration: { key: 'duration', label: ACC_TRACES_SWIM_COL_DURATION, numeric: true, width: 48 },
  tokens: { key: 'tokens', label: ACC_TRACES_SWIM_COL_TOKENS, numeric: true, width: 96 },
};

/**
 * The conversations table while the conversations load: its title and the columns it opens with
 * (When, Asked, then the person's picked columns), a bone in each cell. Data-gated Trouble waits for the rows unless a
 * Trouble filter or sort already requires it (`includeTrouble`).
 */
export const tracesSkeletonTable = (includeTrouble = false): PageLoadingTable => ({
  title: ACC_TRACES_CONVERSATIONS_TITLE,
  columns: [
    { key: 'when', label: ACC_TRACES_SWIM_COL_WHEN, width: 88 },
    { key: 'asked', label: ACC_TRACES_SWIM_COL_ASKED, shrink: true, floor: 240, width: 280 },
    ...readColumns()
      .filter((k) => k !== 'trouble' || includeTrouble)
      .map((k) => SKELETON_COLUMN[k]),
  ],
});

/** A trouble code's mark: the status glyph in its tone, the code in ink (`StatusCell`'s anatomy). */
const TROUBLE_GLYPH = { error: 'error', warning: 'warning' } as const;
const TROUBLE_INK = { error: 'text-ui-error', warning: 'text-ui-warning' } as const;

const TroubleMark: React.FC<{ tone: 'error' | 'warning' }> = ({ tone }) => (
  <span aria-hidden="true" className="flex h-5 w-4 shrink-0 items-center justify-center">
    <Icon size={16} className={TROUBLE_INK[tone]}>
      {TROUBLE_GLYPH[tone]}
    </Icon>
  </span>
);

const TraceTableRow: React.FC<{
  idPrefix: string;
  row: ConversationTraceRow;
  columns: readonly TableColumn<ConversationTraceRow>[];
  nowMs: number;
  divider: boolean;
  onOpen: () => void;
}> = ({ idPrefix, row, columns, nowMs, divider, onOpen }) => {
  const rowOpen = useRowOpen(onOpen);
  const askedText = row.asked || (row.wireOnly ? row.slug : ACC_TRACES_NO_INPUT);
  return (
    <DataTableRow
      id={`${idPrefix}-row-${row.sessionId}`}
      data-trace-id={row.sessionId}
      role="link"
      divider={divider}
      onClick={rowOpen.onClick}
      {...rowOpen.props}
      className={ROW_CLASS}
    >
      {columns.map((c) => (
        <DataTableCell
          key={c.key}
          data-col={c.key}
          numeric={c.numeric}
          className={c.key === 'asked' || c.key === 'tools' ? undefined : 'whitespace-nowrap'}
        >
          {c.key === 'when' ? (
            <span className="tabular-nums">{formatTraceAgo(row.startSec, nowMs)}</span>
          ) : c.key === 'asked' ? (
            <TruncatedText text={askedText} focusable={false} open={rowOpen.focused} />
          ) : c.key === 'trouble' ? (
            row.trouble ? (
              <span data-trouble-code={row.trouble} className="flex min-w-0 items-center gap-1.5">
                <TroubleMark tone={row.troubleTone === 'error' ? 'error' : 'warning'} />
                <TruncatedText text={row.trouble} focusable={false} />
              </span>
            ) : null
          ) : c.key === 'agent' ? (
            <TruncatedText text={row.agent} focusable={false} />
          ) : c.key === 'tools' ? (
            row.tools.length > 0 ? (
              <TruncatedText text={[...new Set(row.tools)].join(', ')} focusable={false} />
            ) : (
              <span>{ACC_AGENT_STAT_NONE}</span>
            )
          ) : c.key === 'turns' ? (
            <span className="tabular-nums">{row.turns}</span>
          ) : c.key === 'duration' ? (
            <span className="tabular-nums">{row.durationMs > 0 ? duration(row.durationMs) : ACC_AGENT_STAT_NONE}</span>
          ) : (
            <span className="tabular-nums">
              {row.inputTokens > 0 || row.outputTokens > 0
                ? accTracesSwimTokenFlow(formatCommaInt(row.inputTokens), formatCommaInt(row.outputTokens))
                : ACC_AGENT_STAT_NONE}
            </span>
          )}
        </DataTableCell>
      ))}
    </DataTableRow>
  );
};

/** Values in the window, most frequent first, plus any pick the window no longer holds (so it can be cleared). */
function valuesOf(counts: Map<string, number>, seen: readonly string[], picked: ReadonlySet<string>): string[] {
  const order = new Map<string, number>();
  for (const v of seen) order.set(v, (order.get(v) ?? 0) + 1);
  for (const v of picked) if (!order.has(v)) order.set(v, 0);
  return [...order.keys()].sort((a, b) => (counts.get(b) ?? 0) - (counts.get(a) ?? 0) || a.localeCompare(b));
}

export const TracesTable: React.FC<{
  /** The section's id. */
  id: string;
  /** The table's id (default `<id>-table`); its search, edit and dialog ids hang off it. */
  tableId?: string;
  allRows: readonly ConversationTraceRow[];
  /** The rows in the page's time range, before a search or filter: the header's total and the filters' values. */
  windowRows: readonly ConversationTraceRow[];
  filteredRows: readonly ConversationTraceRow[];
  facets: TraceFacetCounts;
  picks: TracePicks;
  onPick: (facet: TraceFacet, next: Set<string>) => void;
  query: string;
  onQueryChange: (q: string) => void;
  nowMs: number;
  onClearFilters: () => void;
  onOpenRow: (row: ConversationTraceRow) => void;
  hasMore?: boolean;
  loadingMore?: boolean;
  onLoadMore?: () => void;
}> = ({ id, tableId = `${id}-table`, allRows, windowRows, filteredRows, facets, picks, onPick, query, onQueryChange, nowMs, onClearFilters, onOpenRow, hasMore = false, loadingMore = false, onLoadMore }) => {
  const [saved, setSaved] = useState<OptionalTraceColumn[]>(readColumns);
  const [preview, setPreview] = useState<OptionalTraceColumn[] | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [dialogSeq, setDialogSeq] = useState(0);
  const picked = preview ?? saved;
  // Drop Trouble when every conversation in view is healthy, unless filtered or sorted by it.
  const hasTrouble = useMemo(() => windowRows.some((r) => Boolean(r.trouble)), [windowRows]);
  const sortedByTrouble = useStoredSortKey(tableId) === 'trouble';
  const shownColumns = useMemo(() => {
    const keys = picked.filter((k) => k !== 'trouble' || hasTrouble || picks.troubles.size > 0 || sortedByTrouble);
    for (const facet of ['troubles', 'agents', 'tools'] as const) {
      if (picks[facet].size > 0 && !keys.includes(FACET_COLUMN[facet])) keys.push(FACET_COLUMN[facet]);
    }
    return keys;
  }, [picked, hasTrouble, picks, sortedByTrouble]);

  const troubleOptions = useMemo<FilterOption[]>(() => {
    const tone = new Map<string, 'error' | 'warning'>();
    for (const r of windowRows) if (r.trouble && !tone.has(r.trouble)) tone.set(r.trouble, r.troubleTone === 'error' ? 'error' : 'warning');
    const codes = valuesOf(
      facets.troubles,
      windowRows.flatMap((r) => (r.trouble ? [r.trouble] : [])),
      new Set([...picks.troubles].filter((t) => t !== TRACE_ANY_TROUBLE && t !== TRACE_NO_TROUBLE)),
    );
    return [
      { id: TRACE_ANY_TROUBLE, label: ACC_TRACES_FILTER_ANY_TROUBLE, count: facets.anyTrouble },
      ...codes.map((code) => ({
        id: code,
        label: code,
        count: facets.troubles.get(code) ?? 0,
        lead: <TroubleMark tone={tone.get(code) ?? 'warning'} />,
      })),
      { id: TRACE_NO_TROUBLE, label: ACC_TRACES_FILTER_NO_TROUBLE, count: facets.noTrouble },
    ];
  }, [windowRows, facets, picks.troubles]);
  const agentOptions = useMemo<FilterOption[]>(
    () =>
      valuesOf(facets.agents, windowRows.map((r) => r.agent), picks.agents).map((a) => ({
        id: a,
        label: a,
        count: facets.agents.get(a) ?? 0,
      })),
    [windowRows, facets, picks.agents],
  );
  const toolOptions = useMemo<FilterOption[]>(
    () =>
      valuesOf(facets.tools, windowRows.flatMap((r) => [...new Set(r.tools)]), picks.tools).map((t) => ({
        id: t,
        label: t,
        count: facets.tools.get(t) ?? 0,
      })),
    [windowRows, facets, picks.tools],
  );

  const columns = useMemo<TableColumn<ConversationTraceRow>[]>(() => {
    const byKey: Record<OptionalTraceColumn, TableColumn<ConversationTraceRow>> = {
      trouble: {
        key: 'trouble',
        label: ACC_TRACES_SWIM_COL_TROUBLE,
        shrink: true,
        floor: 120,
        value: (r) => r.trouble ?? '',
        filter: { id: 'trouble', label: ACC_TRACES_SWIM_COL_TROUBLE, options: troubleOptions, picked: picks.troubles, onChange: (next) => onPick('troubles', next) },
      },
      agent: {
        key: 'agent',
        label: ACC_TRACES_SWIM_COL_AGENT,
        shrink: true,
        floor: 120,
        value: (r) => r.agent,
        filter: { id: 'agent', label: ACC_TRACES_SWIM_COL_AGENT, options: agentOptions, picked: picks.agents, onChange: (next) => onPick('agents', next) },
      },
      tools: {
        key: 'tools',
        label: ACC_TRACES_SWIM_COL_TOOLS,
        shrink: true,
        floor: 120,
        value: (r) => [...new Set(r.tools)].join(', '),
        filter: { id: 'tools', label: ACC_TRACES_SWIM_COL_TOOLS, options: toolOptions, picked: picks.tools, onChange: (next) => onPick('tools', next) },
      },
      turns: { key: 'turns', label: ACC_TRACES_SWIM_COL_TURNS, numeric: true, descendingFirst: true, value: (r) => r.turns },
      duration: { key: 'duration', label: ACC_TRACES_SWIM_COL_DURATION, numeric: true, descendingFirst: true, value: (r) => r.durationMs },
      tokens: {
        key: 'tokens',
        label: ACC_TRACES_SWIM_COL_TOKENS,
        numeric: true,
        descendingFirst: true,
        value: (r) => r.inputTokens + r.outputTokens,
      },
    };
    return [
      { key: 'when', label: ACC_TRACES_SWIM_COL_WHEN, descendingFirst: true, value: (r) => r.startSec },
      // Short of room, Asked and the word columns narrow to one cap, widest first (`squeeze`); Asked keeps a readable line.
      { key: 'asked', label: ACC_TRACES_SWIM_COL_ASKED, shrink: true, floor: 240, value: (r) => r.asked || r.slug },
      ...shownColumns.map((k) => byKey[k]),
    ];
  }, [shownColumns, troubleOptions, agentOptions, toolOptions, picks, onPick]);

  const columnConfig = useMemo<TableColumnConfig>(
    () => ({
      catalogKeys: COLUMN_CATALOG.map((c) => c.key),
      fixedKeys: ['when', 'asked'],
      availableKeys: TRACE_COLUMN_CATALOG,
    }),
    [],
  );
  checkConfigurableColumns({
    renderedKeys: columns.map((c) => c.key),
    ...columnConfig,
  });

  const table = useTable({
    id: tableId,
    columns,
    rows: filteredRows,
    measureRows: allRows,
    rowKey: (r) => r.sessionId,
    measureKey: (r) =>
      `${r.sessionId}|${r.startSec}|${r.trouble ?? ''}|${r.agent}|${r.tools.join(',')}|${r.turns}|${r.durationMs}|${r.inputTokens}|${r.outputTokens}`,
    initialSort: { key: 'when', descending: true },
    fitOptions: { squeeze: true },
  });
  const { tableRef } = table;

  const openDialog = () => {
    setDialogSeq((n) => n + 1);
    setDialogOpen(true);
  };
  const closeDialog = useCallback(() => {
    const keys = document.activeElement instanceof HTMLElement && document.activeElement.matches(':focus-visible');
    setPreview(null);
    setDialogOpen(false);
    if (keys) requestAnimationFrame(() => document.getElementById(`${tableId}-edit`)?.focus({ preventScroll: true }));
  }, [tableId]);
  const saveColumns = useCallback((keys: OptionalTraceColumn[]) => {
    setSaved(keys);
    const isDefault = keys.join('|') === DEFAULT_OPTIONAL_COLUMNS.join('|');
    writePref(TRACE_COLUMNS_KEY, isDefault ? null : JSON.stringify(keys));
  }, []);

  return (
    <TableSection
      id={id}
      title={ACC_TRACES_CONVERSATIONS_TITLE}
      count={filteredRows.length}
      countLabel={(n) => accTracesSwimConvNoun(n, formatCommaInt(n))}
      actions={
        <>
          <ExpandableSearch id={`${tableId}-search`} value={query} onChange={onQueryChange} placeholder={ACC_TRACES_SWIM_SEARCH_CONV} />
          <HeaderIconButton id={`${tableId}-edit`} icon="edit" label={ACC_AGENTS_COLS_EDIT} aria-haspopup="dialog" onClick={openDialog} />
        </>
      }
    >
      <SectionCard id={`${id}-card`} innerClassName="flex flex-col">
        <ScrollX>
          <table
            ref={tableRef}
            id={tableId}
            aria-label={ACC_TRACES_SWIM_TABLE_ARIA}
            data-row-count={filteredRows.length}
            {...tableColumnConfigData(columnConfig)}
            {...tableLayout(table.widths)}
          >
            <ColGroup columns={table.widths} />
            <TableHead id={tableId} table={table} />
            <tbody>
              {table.rows.map((r, idx) => (
                <TraceTableRow
                  key={r.sessionId}
                  idPrefix={tableId}
                  row={r}
                  columns={table.columns}
                  nowMs={nowMs}
                  divider={idx < table.rows.length - 1}
                  onOpen={() => onOpenRow(r)}
                />
              ))}
            </tbody>
          </table>
        </ScrollX>
        {filteredRows.length === 0 && (
          <div id={`${id}-no-match`} className={cn('flex items-center justify-between gap-3 py-3')}>
            <p className="body-medium text-ui-on-surface-variant">{ACC_WORKBENCH_NONE_TITLE}</p>
            <button id={`${id}-clear`} type="button" className={ACC_TEXT_ACTION} onClick={onClearFilters}>
              {ACC_TRACES_SWIM_CLEAR_FILTERS}
            </button>
          </div>
        )}
        {hasMore && onLoadMore && (
          <TableFoot
            id={`${id}-foot`}
            action={
              <button
                id={`${id}-more`}
                type="button"
                className={cn(ACC_TEXT_ACTION, 'disabled:text-ui-on-surface-variant')}
                disabled={loadingMore}
                onClick={onLoadMore}
              >
                {TRACES_LIST_LOAD_MORE}
              </button>
            }
          />
        )}
      </SectionCard>
      <PickOrderDialog<OptionalTraceColumn>
        key={dialogSeq}
        id={`${tableId}-dialog`}
        open={dialogOpen}
        onClose={closeDialog}
        title={ACC_AGENTS_COLS_DIALOG_TITLE}
        lead={ACC_AGENTS_COLS_DIALOG_LEAD}
        listLabel={ACC_AGENTS_COLS_DIALOG_LIST}
        minError={ACC_AGENTS_COLS_DIALOG_MIN}
        catalog={COLUMN_CATALOG}
        shown={saved}
        defaults={DEFAULT_OPTIONAL_COLUMNS}
        onSave={saveColumns}
        onPreview={setPreview}
      />
    </TableSection>
  );
};
