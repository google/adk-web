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
 * Unified Agents table for a binding extension (`extension-bindings/v1` `applies_to: binds`, such as Agent Channels):
 * combines configured and unconfigured agents into one SDK `Table` titled "Agents with this extension".
 * Columns focus strictly on this extension's channel/binding state and
 * key metrics matching its Overview tab (`metric_columns` / `metrics`), omitting generic fleet columns (Stage, Status,
 * Runtime, p95 latency, Spend). Unconfigured agents show an empty state ("Not configured" and "–" in metric cells) with
 * a shared `HoverDialogFloat` hover card and a primary CTA to enable the extension on that agent.
 */
import React, { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence } from 'framer-motion';
import type { ExtensionBinding, ExtensionBindingsDoc } from '../../../hub/index.ts';
import { cn } from '../../../lib/utils.ts';
import { ExtensionMark } from '../../../platform/extensions/brandMarks.tsx';
import { ExpandableSearch } from '../../../platform/shared/HeaderSearch.tsx';
import { HoverDialogFloat, useHover } from '../../../sdk/patterns/hover-card/HoverCard.tsx';
import { Table, TableSkeleton, TableStatus, type TablePatternColumn, type TableSkeletonColumn } from '../../../sdk/patterns/table/Table.tsx';
import { TruncatedText } from '../../../sdk/patterns/truncated-text/TruncatedText.tsx';
import { isFocusFromKeyboard } from '../../../sdk/core/kernel/inputSource.ts';
import { HeaderIconButton } from '../../../ui/shared/HeaderIconButton.tsx';
import { ACC_HOVER_CARD, HoverAction, HoverBody, HoverFoot, HoverHeader, focusVisible, hoverUnder, type HoverPlacement } from '../../../ui/shared/calm/hoverCard.tsx';
import { ACC_FOCUS_RING } from '../../../ui/shared/hoverInk.ts';
import { stopRowPress } from '../../../ui/shared/table/cellKeys.ts';
import type { FilterOption } from '../../../ui/shared/table/HeaderFilter.tsx';
import {
  ACC_EXT_AGENTS_TITLE,
  ACC_EXT_BOUND_COL_AGENT,
  ACC_EXT_BOUND_COL_DEFAULT,
  ACC_EXT_BOUND_CONNECTED,
  ACC_EXT_BOUND_ENABLE_CTA,
  ACC_EXT_BOUND_NO_MATCH,
  ACC_EXT_BOUND_NOT_CONFIGURED,
  ACC_EXT_BOUND_NOT_READY,
  ACC_NAV_SEARCH,
  ADK_DATA_UNMEASURED,
  accExtBoundCellLabel,
  accExtBoundNotConfiguredBody,
  accExtBoundRowCount,
  accExtBoundRowLabel,
} from '../../../copy.ts';

const UNCONFIGURED_FILTER = '__unconfigured__';
const CONNECTED_FILTER = '__connected__';
const EDGE_MARGIN = 12;

export interface BoundAgentRow {
  agent: string;
  binding: ExtensionBinding | null;
}

interface DisplayBindingItem {
  filterKey: string;
  label: string;
  icon?: string;
}

function bindingItemsOf(binding: ExtensionBinding | null): DisplayBindingItem[] {
  if (!binding?.items?.length) return [];
  return binding.items.map((item) => ({
    filterKey: item.id ?? item.label,
    label: item.label,
    icon: item.icon,
  }));
}

function placeCellHover(own: DOMRect, anchor: DOMRect): HoverPlacement {
  const viewportWidth = typeof window === 'undefined' ? 1280 : window.innerWidth;
  const x = anchor.left - 16 + own.width <= viewportWidth - EDGE_MARGIN ? 'start' : 'end';
  return hoverUnder(own, anchor, x, 16);
}

/** Plain-text description of a binding's items for sorting, search and screen readers. */
function bindingWordsOf(binding: ExtensionBinding | null): string | null {
  if (!binding) return null;
  const words = [...bindingItemsOf(binding).map((item) => item.label), binding.label].filter(Boolean);
  return words.length ? words.join(', ') : ACC_EXT_BOUND_CONNECTED;
}

function formatMetricValue(value: number | string | null | undefined): string {
  if (value === undefined || value === null) return ADK_DATA_UNMEASURED;
  return typeof value === 'number' ? value.toLocaleString('en-US') : value;
}

export interface BoundExtensionAgentsTableProps {
  id: string;
  /** The extension's display name (for the unconfigured hover card copy). */
  name: string;
  /** Bound (configured) agents first, then deployed candidate agents not yet configured. */
  enabled: readonly string[];
  candidates: readonly string[];
  bindings?: ReadonlyMap<string, ExtensionBinding>;
  bindTitle: string;
  bindingsDoc?: ExtensionBindingsDoc;
  pending: boolean;
  onOpenAgent: (agent: string) => void;
  /** Absent in read-only mode: no add action and no Enable CTA (`b969ca9a5`, hide mutating CTAs when read-only). */
  onBind?: (agent?: string) => void;
}

export const BoundExtensionAgentsTable: React.FC<BoundExtensionAgentsTableProps> = ({
  id,
  name,
  enabled,
  candidates,
  bindings,
  bindTitle,
  bindingsDoc,
  pending,
  onOpenAgent,
  onBind,
}) => {
  const [search, setSearch] = useState('');
  const [itemFilter, setItemFilter] = useState<ReadonlySet<string>>(() => new Set());

  const bindingColTitle = bindingsDoc?.column?.title?.trim() || ACC_EXT_BOUND_COL_DEFAULT;
  const columnOrder = useMemo(() => bindingsDoc?.column?.order ?? [], [bindingsDoc]);
  const metricCols = useMemo(() => bindingsDoc?.metric_columns ?? [], [bindingsDoc]);

  const allRows = useMemo<BoundAgentRow[]>(
    () => [
      ...enabled.map((agent) => ({ agent, binding: bindings?.get(agent) ?? null })),
      ...candidates.map((agent) => ({ agent, binding: null })),
    ],
    [enabled, candidates, bindings],
  );

  // Shared hover card for the Channels column (`HoverDialogFloat` + `useHover`, one card across every row).
  const triggers = useRef(new Map<string, HTMLButtonElement>());
  const shownAgentRef = useRef<string | null>(null);
  const pinnedRef = useRef(false);
  const refocus = useCallback(() => {
    if (shownAgentRef.current) triggers.current.get(shownAgentRef.current)?.focus({ preventScroll: true });
  }, []);
  const hover = useHover({
    onEscape: () => {
      pinnedRef.current = false;
      refocus();
    },
    closeOnOutsidePress: () => {
      pinnedRef.current = false;
      return true;
    },
    contains: (t) => [...triggers.current.values()].some((el) => el.contains(t)),
  });
  const shownAgent = typeof hover.shown === 'string' ? hover.shown : null;
  useLayoutEffect(() => {
    shownAgentRef.current = shownAgent;
    if (!shownAgent) pinnedRef.current = false;
  }, [shownAgent]);
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [focusInto, setFocusInto] = useState(false);

  const shownRow = useMemo(
    () => (shownAgent ? allRows.find((r) => r.agent === shownAgent) ?? null : null),
    [allRows, shownAgent],
  );

  const closeHover = useCallback(
    (returnFocus = false) => {
      pinnedRef.current = false;
      if (returnFocus) refocus();
      hover.close();
    },
    [hover, refocus],
  );

  const openHover = useCallback(
    (agent: string, el: HTMLElement, opts: { fromPointer?: boolean; pinned?: boolean; viaKeyboard?: boolean } = {}) => {
      if (opts.fromPointer && pinnedRef.current && shownAgentRef.current !== agent) return;
      pinnedRef.current = opts.pinned ?? false;
      setAnchor(el);
      if (opts.fromPointer) hover.enter(agent, el);
      else hover.show(agent);
      if (opts.viaKeyboard) setFocusInto(true);
    },
    [hover],
  );

  // Search filters across agent name, binding items/label, and configured state.
  const searchFiltered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return allRows;
    return allRows.filter((row) => {
      if (row.agent.toLowerCase().includes(q)) return true;
      const words = bindingWordsOf(row.binding) ?? ACC_EXT_BOUND_NOT_CONFIGURED;
      return words.toLowerCase().includes(q);
    });
  }, [allRows, search]);

  // Column header filter options reflect the items shown.
  const filterOptions = useMemo<FilterOption[]>(() => {
    const presentItems = new Map<string, DisplayBindingItem>();
    let hasLabelOnlyConnected = false;
    let hasUnconfigured = false;
    for (const row of allRows) {
      if (!row.binding) {
        hasUnconfigured = true;
        continue;
      }
      const items = bindingItemsOf(row.binding);
      if (items.length > 0) {
        for (const item of items) {
          if (!presentItems.has(item.filterKey)) presentItems.set(item.filterKey, item);
        }
      } else {
        hasLabelOnlyConnected = true;
      }
    }
    const orderedKeys: string[] = [];
    const seenKeys = new Set<string>();
    for (const wanted of columnOrder) {
      if (presentItems.has(wanted) && !seenKeys.has(wanted)) {
        seenKeys.add(wanted);
        orderedKeys.push(wanted);
      }
    }
    for (const key of presentItems.keys()) {
      if (!seenKeys.has(key)) {
        seenKeys.add(key);
        orderedKeys.push(key);
      }
    }
    const opts: FilterOption[] = orderedKeys.map((key) => {
      const item = presentItems.get(key)!;
      return {
        id: item.filterKey,
        label: item.label,
        lead: item.icon ? <ExtensionMark icon={item.icon} size={16} /> : undefined,
        count: searchFiltered.filter((r) => bindingItemsOf(r.binding).some((bi) => bi.filterKey === key)).length,
      };
    });
    if (hasLabelOnlyConnected) {
      opts.push({
        id: CONNECTED_FILTER,
        label: ACC_EXT_BOUND_CONNECTED,
        count: searchFiltered.filter((r) => r.binding !== null && bindingItemsOf(r.binding).length === 0).length,
      });
    }
    if (hasUnconfigured) {
      opts.push({
        id: UNCONFIGURED_FILTER,
        label: ACC_EXT_BOUND_NOT_CONFIGURED,
        count: searchFiltered.filter((r) => r.binding === null).length,
      });
    }
    return opts;
  }, [allRows, columnOrder, searchFiltered]);

  const filteredRows = useMemo(() => {
    if (itemFilter.size === 0) return searchFiltered;
    return searchFiltered.filter((row) => {
      if (!row.binding) return itemFilter.has(UNCONFIGURED_FILTER);
      const items = bindingItemsOf(row.binding);
      if (items.length > 0) return items.some((item) => itemFilter.has(item.filterKey));
      return itemFilter.has(CONNECTED_FILTER);
    });
  }, [searchFiltered, itemFilter]);

  const columns = useMemo<TablePatternColumn<BoundAgentRow>[]>(() => {
    const base: TablePatternColumn<BoundAgentRow>[] = [
      {
        key: 'agent',
        label: ACC_EXT_BOUND_COL_AGENT,
        shrink: true,
        floor: 160,
        value: (r) => r.agent,
        cell: (r) => <TruncatedText focusable={false} text={r.agent} />,
      },
      {
        key: 'binding',
        label: bindingColTitle,
        shrink: true,
        floor: 180,
        filter:
          filterOptions.length > 0
            ? {
                id: `${id}-binding-filter`,
                label: bindingColTitle,
                options: filterOptions,
                picked: itemFilter,
                onChange: setItemFilter,
              }
            : undefined,
        value: (r) => bindingWordsOf(r.binding),
        cell: (r) => {
          const isOpen = shownAgent === r.agent;
          const items = bindingItemsOf(r.binding);
          const stateWords = bindingWordsOf(r.binding) ?? ACC_EXT_BOUND_NOT_CONFIGURED;
          return (
            <button
              ref={(el) => {
                if (el) triggers.current.set(r.agent, el);
                else triggers.current.delete(r.agent);
              }}
              type="button"
              aria-haspopup="dialog"
              aria-expanded={isOpen}
              aria-label={accExtBoundCellLabel(r.agent, stateWords)}
              data-ext-binding-trigger={r.agent}
              data-ext-configured={r.binding ? 'true' : 'false'}
              className={cn(
                'inline-flex min-w-0 max-w-full items-center rounded-extra-small text-left body-medium text-ui-on-surface',
                ACC_FOCUS_RING,
              )}
              onKeyDown={stopRowPress}
              onPointerDown={(e) => e.stopPropagation()}
              onPointerEnter={(e) => {
                if (e.pointerType !== 'touch') openHover(r.agent, e.currentTarget, { fromPointer: true });
              }}
              onPointerLeave={() => {
                if (!pinnedRef.current) hover.leave();
              }}
              onFocus={(e) => {
                if (e.target === e.currentTarget && (focusVisible(e.currentTarget) || isFocusFromKeyboard())) {
                  openHover(r.agent, e.currentTarget);
                }
              }}
              onBlur={(e) => {
                if (e.target === e.currentTarget && !pinnedRef.current) hover.leave();
              }}
              onClick={(e) => {
                e.stopPropagation();
                if (shownAgentRef.current === r.agent && pinnedRef.current) {
                  closeHover(false);
                  return;
                }
                openHover(r.agent, e.currentTarget, { pinned: true, viaKeyboard: e.detail === 0 });
              }}
            >
              {r.binding ? (
                <span className="inline-flex min-w-0 items-center gap-3" data-ext-bound-items={r.agent}>
                  {items.map((item, idx) => (
                    <span key={`${item.filterKey}-${idx}`} className="inline-flex shrink-0 items-center gap-1.5">
                      {item.icon ? <ExtensionMark icon={item.icon} size={16} /> : null}
                      <span>{item.label}</span>
                    </span>
                  ))}
                  {r.binding.label ? (
                    r.binding.status === 'error' ? (
                      <TableStatus word={r.binding.label} tone="error" />
                    ) : (
                      <span>{r.binding.label}</span>
                    )
                  ) : items.length === 0 ? (
                    <span>{ACC_EXT_BOUND_CONNECTED}</span>
                  ) : null}
                </span>
              ) : (
                <span data-ext-unconfigured={r.agent}>{ACC_EXT_BOUND_NOT_CONFIGURED}</span>
              )}
            </button>
          );
        },
      },
    ];

    const metrics: TablePatternColumn<BoundAgentRow>[] = metricCols.map((mc) => {
      const numeric = mc.numeric !== false;
      return {
        key: `metric-${mc.key}`,
        label: mc.label,
        numeric,
        descendingFirst: numeric,
        value: (r) => {
          const val = r.binding?.metrics?.[mc.key];
          return val === undefined || val === null ? null : val;
        },
        cell: (r) => formatMetricValue(r.binding?.metrics?.[mc.key]),
      };
    });

    return [...base, ...metrics];
  }, [bindingColTitle, closeHover, filterOptions, hover, id, itemFilter, metricCols, openHover, shownAgent]);

  const skeletonColumns = useMemo<TableSkeletonColumn[]>(
    () => [
      { key: 'agent', label: ACC_EXT_BOUND_COL_AGENT, shrink: true, width: 168 },
      { key: 'binding', label: bindingColTitle, shrink: true, width: 180 },
      ...metricCols.map((mc) => ({ key: `metric-${mc.key}`, label: mc.label, numeric: mc.numeric !== false, width: 56 })),
    ],
    [bindingColTitle, metricCols],
  );

  if (pending) {
    return <TableSkeleton id={`${id}-loading`} title={ACC_EXT_AGENTS_TITLE} columns={skeletonColumns} />;
  }

  const hasFilters = search.trim().length > 0 || itemFilter.size > 0;
  const clearFilters = () => {
    setSearch('');
    setItemFilter(new Set());
  };

  const enableShown = () => {
    if (!shownRow || !onBind) return;
    const targetAgent = shownRow.agent;
    hover.close();
    onBind(targetAgent);
  };

  return (
    <>
      <Table<BoundAgentRow>
        id={id}
        title={ACC_EXT_AGENTS_TITLE}
        count={filteredRows.length}
        countLabel={accExtBoundRowCount}
        headerActions={
          <span className="flex items-center gap-1">
            <ExpandableSearch id={`${id}-search`} value={search} onChange={setSearch} placeholder={ACC_NAV_SEARCH} />
            {onBind && <HeaderIconButton id={`${id}-bind`} icon="add_2" label={bindTitle} onClick={() => onBind()} />}
          </span>
        }
        columns={columns}
        rows={filteredRows}
        measureRows={allRows}
        rowKey={(r) => r.agent}
        rowLabel={(r) => accExtBoundRowLabel(r.agent, bindingWordsOf(r.binding) ?? ACC_EXT_BOUND_NOT_CONFIGURED)}
        onOpen={(r) => onOpenAgent(r.agent)}
        empty={{ text: ACC_EXT_BOUND_NO_MATCH, onClear: hasFilters ? clearFilters : undefined }}
      />
      <AnimatePresence>
        {shownRow && anchor && (
          <HoverDialogFloat
            label={accExtBoundCellLabel(
              shownRow.agent,
              shownRow.binding
                ? shownRow.binding.status === 'error'
                  ? ACC_EXT_BOUND_NOT_READY
                  : ACC_EXT_BOUND_CONNECTED
                : ACC_EXT_BOUND_NOT_CONFIGURED,
            )}
            dialog={!shownRow.binding && !!onBind}
            describes={Boolean(shownRow.binding) || !onBind}
            focusInto={!shownRow.binding && !!onBind && focusInto}
            onFocused={() => setFocusInto(false)}
            onTabOut={() => closeHover(true)}
            anchor={anchor}
            placeKey={shownRow.agent}
            place={placeCellHover}
            onPointerEnter={hover.hold}
            onPointerLeave={() => {
              if (!pinnedRef.current) hover.leave();
            }}
            data-ext-bound-hovercard={shownRow.agent}
          >
            <div className={ACC_HOVER_CARD} style={{ width: 'max-content', maxWidth: 293 }}>
              <HoverHeader
                title={
                  shownRow.binding
                    ? shownRow.binding.status === 'error'
                      ? ACC_EXT_BOUND_NOT_READY
                      : ACC_EXT_BOUND_CONNECTED
                    : ACC_EXT_BOUND_NOT_CONFIGURED
                }
              />
              <HoverBody>{shownRow.binding ? shownRow.binding.summary : accExtBoundNotConfiguredBody(name)}</HoverBody>
              {!shownRow.binding && onBind && (
                <HoverFoot>
                  <HoverAction primary icon="add_2" data-ext-enable-cta={shownRow.agent} onClick={enableShown}>
                    {ACC_EXT_BOUND_ENABLE_CTA}
                  </HoverAction>
                </HoverFoot>
              )}
            </div>
          </HoverDialogFloat>
        )}
      </AnimatePresence>
    </>
  );
};
