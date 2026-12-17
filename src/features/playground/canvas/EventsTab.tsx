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

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '../../../styles/Icons.tsx';
import { StatusBadge } from '../../../ui/foundation/StatusBadge.tsx';
import { Scrollbar, type ScrollbarRef } from '../../../ui/foundation/Scrollbar.tsx';
import { TabToolbar, TAB_TOOLBAR_TEXT_CLASS } from '../../../ui/shared/canvas/TabToolbar.tsx';
import { cn } from '../../../ui/shared/conversation/threadParts.tsx';
import { ACC_CARD_STATE_LAYER } from '../../../ui/shared/card.ts';
import { ACC_GRID_ROW, ACC_GRID_ROW_LIT, ACC_ROW_BLEED_FULL, ACC_ROW_FOCUS, ACC_ROW_SHAPE } from '../../../ui/shared/hoverInk.ts';
import { DIVIDER_BELOW } from '../../../ui/foundation/Divider.tsx';
import type { AdkEvent } from '../../../platform/core/adkTypes.ts';
import { isInternalStateKey } from '../../../archetypes/registry.ts';
import { eventGlyph, eventSummary } from '../../traces/thread.ts';
import { CanvasEmpty } from './CanvasEmpty.tsx';
import { ScrollX } from '../../../platform/shared/PageFrame.tsx';
import { SortButton, headerCellSortClick } from '../../../ui/shared/table/SortButton.tsx';
import { ColumnResizeHandle } from '../../../ui/shared/table/ColumnResizeHandle.tsx';
import type { ColumnSpec } from '../../../ui/shared/table/tableColumns.ts';
import { ACC_GRID_TABLE, gridLayout, rowsSignature, measureAccGrid, useTableColumns } from '../../../ui/shared/table/useTableColumns.ts';
import { useTableSort, type SortColumn } from '../../../ui/shared/table/useTableSort.ts';
import {
  ADK_EVENTS_COL_AUTHOR,
  ADK_EVENTS_COL_CONTENT,
  ADK_EVENTS_COL_INDEX,
  ADK_EVENTS_COL_TIME,
  ADK_EVENTS_EMPTY,
  ADK_EVENT_STATE_DELTA,
  ADK_PANEL_EVENTS,
  adkPanelEventsStatus,
} from '../../../copy.ts';

/** Secondary ink in a row: muted in every state (the row's state layer is its hover). */
const ROW_MUTED = 'text-ui-on-surface-variant';

const ID = 'adk-events';

const timeOf = (ts?: number) =>
  ts ? new Date(ts * 1000).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', second: '2-digit' }) : '';

const TRACKS = 'grid grid-cols-[52px_192px_minmax(0,1fr)_112px]';
const GRID = `${TRACKS} items-center`;
/** Matches each row's `h-12` height (`DIVIDER_BELOW` is a zero-height `::before` layer). */
const EVENT_ROW_HEIGHT = 48;
/** Header row (`h-8`) + container top padding (`pt-4`). */
const EVENT_HEADER_OFFSET = 48;
const EVENT_OVERSCAN = 12;
const DEFAULT_VIEWPORT_HEIGHT = 960;

type EventColumn = ColumnSpec & SortColumn<AdkEvent> & { label: string; end?: boolean };

/**
 * The Events tab: every event in the session as a 48px grid-table row with fitted/resizable columns
 * (`useAccTableColumns` / `useAccTableSort` / `AdkScrollX`), preserving the `Δ N` state delta badge.
 */
export const EventsTab: React.FC<{ events: AdkEvent[]; selectedId: string | null; onSelect: (id: string) => void }> = ({
  events,
  selectedId,
  onSelect,
}) => {
  const { indexOf, summaryOf } = useMemo(() => {
    const idx = new Map<string, number>();
    const sum = new Map<string, string>();
    for (let i = 0; i < events.length; i++) {
      const e = events[i];
      idx.set(e.id, i + 1);
      sum.set(e.id, eventSummary(e));
    }
    return { indexOf: idx, summaryOf: sum };
  }, [events]);
  const columns = useMemo<EventColumn[]>(
    () => [
      { key: 'index', label: ADK_EVENTS_COL_INDEX, end: true, value: (e) => indexOf.get(e.id) },
      { key: 'author', label: ADK_EVENTS_COL_AUTHOR, shrink: true, value: (e) => e.author || null },
      { key: 'content', label: ADK_EVENTS_COL_CONTENT, fill: true, value: (e) => summaryOf.get(e.id) || null },
      { key: 'time', label: ADK_EVENTS_COL_TIME, end: true, descendingFirst: true, value: (e) => e.timestamp },
    ],
    [indexOf, summaryOf],
  );
  const sort = useTableSort({ id: `${ID}-table`, columns, rows: events, initial: { key: 'index', descending: false } });
  const scrollRef = useRef<ScrollbarRef>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(DEFAULT_VIEWPORT_HEIGHT);
  const hasEvents = events.length > 0;
  useEffect(() => {
    const el = scrollRef.current?.element;
    if (!el) return;
    const syncHeight = () => {
      if (el.clientHeight > 0) setViewportHeight(el.clientHeight);
    };
    syncHeight();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(syncHeight);
    ro.observe(el);
    return () => ro.disconnect();
  }, [hasEvents]);
  const handleScroll = useCallback(() => {
    const el = scrollRef.current?.element;
    if (!el) return;
    const next = el.scrollTop;
    setScrollTop((prev) => (Math.abs(prev - next) >= EVENT_ROW_HEIGHT / 2 ? next : prev));
  }, []);

  const totalRows = sort.rows.length;
  const maxScrollTop = Math.max(0, totalRows * EVENT_ROW_HEIGHT + EVENT_HEADER_OFFSET - viewportHeight);
  const effectiveScrollTop = Math.min(scrollTop, maxScrollTop);
  const startRow =
    totalRows === 0
      ? 0
      : Math.min(
          totalRows - 1,
          Math.max(0, Math.floor(Math.max(0, effectiveScrollTop - EVENT_HEADER_OFFSET) / EVENT_ROW_HEIGHT) - EVENT_OVERSCAN),
        );
  const endRow = Math.min(totalRows, Math.ceil((effectiveScrollTop + viewportHeight) / EVENT_ROW_HEIGHT) + EVENT_OVERSCAN);
  const visibleRows = useMemo(() => sort.rows.slice(startRow, endRow), [sort.rows, startRow, endRow]);
  const topSpacer = startRow * EVENT_ROW_HEIGHT;
  const bottomSpacer = (totalRows - endRow) * EVENT_ROW_HEIGHT;

  const tableEl = useRef<HTMLDivElement | null>(null);
  const signature = useMemo(
    () =>
      rowsSignature([
        String(events.length),
        events[0]?.id ?? '',
        events[events.length - 1]?.id ?? '',
      ]),
    [events],
  );
  const widths = useTableColumns({
    id: `${ID}-table`,
    specs: columns,
    signature,
    target: tableEl,
    measure: (el) => measureAccGrid(el ?? null),
  });
  const { roomRef } = widths;
  const setTableEl = useCallback(
    (el: HTMLDivElement | null) => {
      tableEl.current = el;
      roomRef(el);
    },
    [roomRef],
  );
  const grid = gridLayout(widths, columns.length);
  const trackStyle = grid.tracks ? { gridTemplateColumns: grid.tracks } : undefined;

  if (events.length === 0) return <CanvasEmpty id="adk-events-empty" scene="events" title={ADK_PANEL_EVENTS} body={ADK_EVENTS_EMPTY} />;
  return (
    <>
      <TabToolbar id={`${ID}-toolbar`} start={<span className={TAB_TOOLBAR_TEXT_CLASS}>{adkPanelEventsStatus(events.length)}</span>} />
      <Scrollbar ref={scrollRef} onScroll={handleScroll} className="min-h-0 flex-1">
        <div className="px-4 pb-6 pt-4">
          <ScrollX>
            <div ref={setTableEl} role="table" aria-label={ADK_PANEL_EVENTS} aria-rowcount={totalRows + 1} className={ACC_GRID_TABLE} style={grid.style}>
              <div role="row" aria-rowindex={1} style={trackStyle} className={cn(TRACKS, 'h-8 items-stretch body-small-emphasized text-ui-on-surface')}>
                {columns.map((c) => {
                  const handle = widths.handle(c.key);
                  const sorts = sort.sortable(c.key);
                  return (
                    <span
                      key={c.key}
                      role="columnheader"
                      data-col={c.key}
                      aria-sort={sort.ariaSort(c.key)}
                      onClick={headerCellSortClick(sorts ? () => sort.press(c.key) : undefined)}
                      className={cn('group/th relative flex min-w-0 items-start whitespace-nowrap', sorts && 'cursor-pointer', c.end && 'justify-end')}
                    >
                      <SortButton id={`${ID}-sort-${c.key}`} label={c.label} active={sort.sort?.key === c.key} descending={sort.arrowDescending(c.key)} onSort={() => sort.press(c.key)} arrowFirst={c.end} />
                      {handle && <ColumnResizeHandle id={`${ID}-resize-${c.key}`} handle={handle} column={c.label} />}
                    </span>
                  );
                })}
              </div>
              {topSpacer > 0 && <div aria-hidden style={{ height: topSpacer }} />}
              {visibleRows.map((event, offset) => {
                const i = startRow + offset;
                const glyph = eventGlyph(event);
                const error = glyph === 'error';
                const selected = selectedId === event.id;
                const deltaKeys = Object.keys(event.actions?.stateDelta ?? {}).filter((k) => !isInternalStateKey(k));
                const deltaCount = deltaKeys.length;
                return (
                  <div key={event.id} className={i < totalRows - 1 ? DIVIDER_BELOW : undefined}>
                    <button
                      role="row"
                      aria-rowindex={i + 2}
                      type="button"
                      id={`${ID}-${event.id}`}
                      aria-selected={selected}
                      onClick={() => onSelect(event.id)}
                      style={trackStyle}
                      className={cn(
                        GRID,
                        'h-12 cursor-pointer text-left',
                        ACC_ROW_BLEED_FULL,
                        ACC_ROW_SHAPE,
                        ACC_CARD_STATE_LAYER,
                        selected && 'bg-ui-surface-dim',
                        ACC_ROW_FOCUS,
                        ACC_GRID_ROW,
                        selected && ACC_GRID_ROW_LIT,
                      )}
                    >
                      <span role="cell" data-col="index" className={cn('whitespace-nowrap text-right body-small tabular-nums', ROW_MUTED)}>
                        {indexOf.get(event.id)}
                      </span>
                      <span role="cell" data-col="author" className="flex min-w-0 items-center gap-2 whitespace-nowrap">
                        <Icon size={16} className={cn('shrink-0', error ? 'text-ui-error' : ROW_MUTED)}>
                          {glyph}
                        </Icon>
                        <span className="min-w-0 truncate body-medium text-ui-on-surface">{event.author}</span>
                      </span>
                      <span role="cell" data-col="content" className={cn('flex min-w-0 items-center justify-between gap-2 whitespace-nowrap body-medium', ROW_MUTED)}>
                        <span className="min-w-0 truncate">{summaryOf.get(event.id)}</span>
                        {deltaCount > 0 && (
                          <StatusBadge
                            variant="label"
                            className="tabular-nums"
                            title={`${ADK_EVENT_STATE_DELTA}: ${deltaKeys.join(', ')}`}
                            label={`Δ ${deltaCount}`}
                          />
                        )}
                      </span>
                      <span role="cell" data-col="time" className="whitespace-nowrap text-right body-small tabular-nums text-ui-on-surface-variant">
                        {timeOf(event.timestamp)}
                      </span>
                    </button>
                  </div>
                );
              })}
              {bottomSpacer > 0 && <div aria-hidden style={{ height: bottomSpacer }} />}
            </div>
          </ScrollX>
        </div>
      </Scrollbar>
    </>
  );
};
