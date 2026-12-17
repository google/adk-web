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
 * URL search-param filter state, derived facets/histogram/rows, and navigation
 * mutators for the Two-Stage Conversation Traces view.
 */
import { useCallback, useMemo } from 'react';
import type { SetURLSearchParams } from 'react-router-dom';
import {
  ACC_ASK_PARAM,
  askChipsFor,
  askNormalizeChips,
  askTimeWindow,
  decodeAskChips,
} from '../../platform/ask/askChips.ts';
import type { TraceFacet } from './TracesTable.tsx';
import {
  buildHistogramBuckets,
  filterConversationTraces,
  rowsInTimeBounds,
  TRACE_ANY_TROUBLE,
  TRACE_NO_TROUBLE,
  traceFacetCounts,
  windowBoundsOf,
  type ConversationFilterSpec,
  type ConversationTraceRow,
  type TracesTimeWindow,
} from './tracesWaterfallModel.ts';
import {
  AGENT_PARAM,
  ATIF_PARAM,
  epochParam,
  FAILED_PARAM,
  FROM_PARAM,
  LEGACY_FAILURE_PARAM,
  LEGACY_TRACE_PARAM,
  NODE_PARAM,
  QUERY_PARAM,
  SESSION_PARAM,
  stripAskFields,
  TO_PARAM,
  TOOL_PARAM,
  TRACE_PARAM,
  TRAJECTORY_PARAM,
  TROUBLE_PARAM,
  VALID_WINDOWS,
  VIEW_PARAM,
  WINDOW_PARAM,
} from './tracesViewParams.ts';

export type UpdateSearchParams = (mutate: (next: URLSearchParams) => void, replace?: boolean) => void;

export interface WireTraceQuery {
  since: string;
  until?: string;
  query: string;
}

/** Derives hub `since`/`until` bounds and search text from URL params, anchored to `anchorMs` so arriving rows never re-trigger fetches. */
export function wireTraceQueryOf(params: URLSearchParams, anchorMs: number): WireTraceQuery {
  const askChips = askNormalizeChips(askChipsFor('sessions', decodeAskChips(params.get(ACC_ASK_PARAM))));
  const askQuery = askChips
    .filter((c): c is { kind: 'text'; value: string } => c.kind === 'text')
    .map((c) => c.value)
    .join(' ');
  const askTime = askChips.find((c) => c.kind === 'field' && c.field === 'time')?.value;
  const askWindow: TracesTimeWindow | null =
    askTime === '24h' || askTime === '7d' || askTime === '30d' ? askTime : null;
  const askBounds =
    askTime === '1h' || askTime === 'today' || askTime === 'yesterday' ? askTimeWindow(askTime, anchorMs) : null;

  const rawWindow = params.get(WINDOW_PARAM) as TracesTimeWindow | null;
  const timeWindow: TracesTimeWindow = rawWindow && VALID_WINDOWS.has(rawWindow) ? rawWindow : (askWindow ?? '30d');
  const explicitFromMs = epochParam(params.get(FROM_PARAM));
  const explicitToMs = epochParam(params.get(TO_PARAM));
  const fromMs = explicitFromMs ?? (explicitToMs === null ? askBounds?.from ?? null : null);
  const toMs = explicitToMs ?? (explicitFromMs === null ? askBounds?.to ?? null : null);

  const [startMs, endMs] = windowBoundsOf(timeWindow, fromMs, toMs, anchorMs);
  return {
    since: new Date(startMs).toISOString(),
    ...(toMs !== null ? { until: new Date(endMs).toISOString() } : {}),
    query: params.get(QUERY_PARAM) ?? askQuery,
  };
}

interface UseConversationTraceFiltersArgs {
  params: URLSearchParams;
  setParams: SetURLSearchParams;
  allRows: readonly ConversationTraceRow[];
  nowMs: number;
  serverSearched?: boolean;
}

export function useConversationTraceFilters({
  params,
  setParams,
  allRows,
  nowMs,
  serverSearched = false,
}: UseConversationTraceFiltersArgs) {
  const updateParams: UpdateSearchParams = useCallback(
    (mutate, replace = true) => {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          mutate(next);
          return next;
        },
        { replace },
      );
    },
    [setParams],
  );

  const askChips = useMemo(
    () => askNormalizeChips(askChipsFor('sessions', decodeAskChips(params.get(ACC_ASK_PARAM)))),
    [params],
  );
  const askQuery = useMemo(
    () =>
      askChips
        .filter((c): c is { kind: 'text'; value: string } => c.kind === 'text')
        .map((c) => c.value)
        .join(' '),
    [askChips],
  );
  const askOutcome = useMemo(
    () => askChips.find((c) => c.kind === 'field' && c.field === 'outcome')?.value,
    [askChips],
  );
  const askTime = useMemo(
    () => askChips.find((c) => c.kind === 'field' && c.field === 'time')?.value,
    [askChips],
  );
  const askWindow: TracesTimeWindow | null =
    askTime === '24h' || askTime === '7d' || askTime === '30d' ? askTime : null;
  const askBounds = useMemo(() => {
    if (!askTime || (askTime !== '1h' && askTime !== 'today' && askTime !== 'yesterday')) return null;
    return askTimeWindow(askTime, nowMs);
  }, [askTime, nowMs]);

  const rawWindow = params.get(WINDOW_PARAM) as TracesTimeWindow | null;
  const timeWindow: TracesTimeWindow = rawWindow && VALID_WINDOWS.has(rawWindow) ? rawWindow : (askWindow ?? '30d');
  const explicitFromMs = epochParam(params.get(FROM_PARAM));
  const explicitToMs = epochParam(params.get(TO_PARAM));
  const fromMs = explicitFromMs ?? (explicitToMs === null ? askBounds?.from ?? null : null);
  const toMs = explicitToMs ?? (explicitFromMs === null ? askBounds?.to ?? null : null);
  const windowed = explicitFromMs !== null || explicitToMs !== null || fromMs !== null || toMs !== null;

  const query = params.get(QUERY_PARAM) ?? askQuery;
  const failedOnly =
    params.get(FAILED_PARAM) === '1' ||
    (!params.has(FAILED_PARAM) && (askOutcome === 'error' || askOutcome === 'no-reply'));
  const repliedOnly = !params.has(FAILED_PARAM) && askOutcome === 'replied';
  const troubleKey = params.getAll(TROUBLE_PARAM).join('\n');
  const toolKey = params.getAll(TOOL_PARAM).join('\n');
  const agentKey = params.getAll(AGENT_PARAM).join('\n');
  const legacyFailure = params.get(LEGACY_FAILURE_PARAM);

  // The column header filters. `?failed=1` (and an Ask for errors) is the Trouble filter's
  // "Any trouble"; an Ask for replies is its "No trouble".
  const troublePicks = useMemo(() => {
    const picks = new Set(troubleKey ? troubleKey.split('\n') : []);
    if (failedOnly) picks.add(TRACE_ANY_TROUBLE);
    if (repliedOnly && picks.size === 0) picks.add(TRACE_NO_TROUBLE);
    return picks;
  }, [troubleKey, failedOnly, repliedOnly]);
  const toolPicks = useMemo(() => new Set(toolKey ? toolKey.split('\n') : []), [toolKey]);
  const agentPicks = useMemo(() => new Set(agentKey ? agentKey.split('\n') : []), [agentKey]);
  const picks = useMemo(
    () => ({ troubles: troublePicks, agents: agentPicks, tools: toolPicks }),
    [troublePicks, agentPicks, toolPicks],
  );

  const filterSpec = useMemo<ConversationFilterSpec>(
    () => ({
      query,
      failedOnly: false,
      trouble: null,
      tool: null,
      legacyFailure,
      slowOnly: false,
      window: timeWindow,
      fromMs,
      toMs,
      troubles: troublePicks,
      agents: agentPicks,
      tools: toolPicks,
      serverSearched,
    }),
    [query, legacyFailure, timeWindow, fromMs, toMs, troublePicks, agentPicks, toolPicks, serverSearched],
  );

  const [winStartMs, winEndMs] = useMemo(
    () => windowBoundsOf(timeWindow, fromMs, toMs, nowMs),
    [timeWindow, fromMs, toMs, nowMs],
  );
  const windowRows = useMemo(() => rowsInTimeBounds(allRows, winStartMs, winEndMs), [allRows, winStartMs, winEndMs]);
  const filteredRows = useMemo(() => filterConversationTraces(allRows, filterSpec, nowMs), [allRows, filterSpec, nowMs]);
  const facets = useMemo(() => traceFacetCounts(allRows, filterSpec, nowMs), [allRows, filterSpec, nowMs]);
  const histogramBuckets = useMemo(
    () => buildHistogramBuckets(allRows, timeWindow, fromMs, toMs, nowMs),
    [allRows, timeWindow, fromMs, toMs, nowMs],
  );

  const handlePick = useCallback(
    (facet: TraceFacet, next: Set<string>) =>
      updateParams((p) => {
        if (facet === 'troubles') {
          p.delete(FAILED_PARAM);
          p.delete(TROUBLE_PARAM);
          p.delete(LEGACY_FAILURE_PARAM);
          stripAskFields(p, 'outcome');
          if (next.has(TRACE_ANY_TROUBLE)) p.set(FAILED_PARAM, '1');
          for (const t of next) if (t !== TRACE_ANY_TROUBLE) p.append(TROUBLE_PARAM, t);
          return;
        }
        const key = facet === 'agents' ? AGENT_PARAM : TOOL_PARAM;
        p.delete(key);
        for (const v of next) p.append(key, v);
      }),
    [updateParams],
  );

  const handleWindowChange = useCallback(
    (w: TracesTimeWindow) =>
      updateParams((p) => {
        p.delete(FROM_PARAM);
        p.delete(TO_PARAM);
        stripAskFields(p, 'time');
        if (w === '30d') p.delete(WINDOW_PARAM);
        else p.set(WINDOW_PARAM, w);
      }),
    [updateParams],
  );

  const handleBrushWindow = useCallback(
    (startMs: number, endMs: number) =>
      updateParams((p) => {
        stripAskFields(p, 'time');
        p.set(FROM_PARAM, String(Math.round(startMs)));
        p.set(TO_PARAM, String(Math.round(endMs)));
      }),
    [updateParams],
  );

  const handleResetWindow = useCallback(
    () =>
      updateParams((p) => {
        p.delete(FROM_PARAM);
        p.delete(TO_PARAM);
        stripAskFields(p, 'time');
      }),
    [updateParams],
  );

  const handleClearFilters = useCallback(
    () =>
      updateParams((p) => {
        p.delete(QUERY_PARAM);
        p.delete(FAILED_PARAM);
        p.delete(TROUBLE_PARAM);
        p.delete(TOOL_PARAM);
        p.delete(AGENT_PARAM);
        p.delete(LEGACY_FAILURE_PARAM);
        p.delete(VIEW_PARAM);
        p.delete(ACC_ASK_PARAM);
      }),
    [updateParams],
  );

  const handleQueryChange = useCallback(
    (q: string) =>
      updateParams((p) => {
        stripAskFields(p, 'text');
        if (q) p.set(QUERY_PARAM, q);
        else p.delete(QUERY_PARAM);
      }),
    [updateParams],
  );

  const openRow = useCallback(
    (row: ConversationTraceRow) => {
      updateParams((p) => {
        p.set(SESSION_PARAM, row.sessionId);
        p.delete(NODE_PARAM);
        p.delete(TRAJECTORY_PARAM);
        p.delete(TRACE_PARAM);
        p.delete(LEGACY_TRACE_PARAM);
        p.delete(ATIF_PARAM);
      }, false);
    },
    [updateParams],
  );

  const backToList = useCallback(() => {
    updateParams((p) => {
      p.delete(SESSION_PARAM);
      p.delete(NODE_PARAM);
      p.delete(TRAJECTORY_PARAM);
      p.delete(TRACE_PARAM);
      p.delete(LEGACY_TRACE_PARAM);
      p.delete(ATIF_PARAM);
    }, false);
  }, [updateParams]);

  return {
    updateParams,
    timeWindow,
    windowed,
    query,
    picks,
    filterSpec,
    windowRows,
    filteredRows,
    facets,
    histogramBuckets,
    handlePick,
    handleWindowChange,
    handleBrushWindow,
    handleResetWindow,
    handleClearFilters,
    handleQueryChange,
    openRow,
    backToList,
  };
}
