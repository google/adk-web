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
 * Step 2 onboarding control:
 * Lists the 7 Home key metrics (`fleet-metrics/v1`), with the 4 defaults (`active`, `requests`, `errors`, `latency`)
 * pre-checked:
 *   - Left: bare UI kit `<Icon>` illustrating each metric.
 *   - Middle: metric title + concise 1-line blurb.
 *   - Right: subtle drag handle + right-hand checkmark (`Checkbox`).
 *   - Solid opaque surface in rest, hover, and drag states (`bg-ui-surface-bright` with crisp border refinement;
 *     never a semi-transparent hover wash).
 * Commits on completion to `overviewKeyMetricsStore('builder')` so Home opens with the exact chosen metrics and order.
 * The drag, the keys, the glide and the announcements are the SDK's (`useReorder`, preset `onboardingMetrics`).
 */
import React, { useCallback, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { cn } from '../../lib/utils.ts';
import { Icon } from '../../styles/Icons.tsx';
import { Checkbox } from '../../ui/switches-controls/Checkbox.tsx';
import { ACC_CARD_SURFACE } from '../../ui/shared/card.ts';
import { ACC_FLOAT_SURFACE } from '../../ui/shared/elevation.ts';
import { ACC_FOCUS_RING } from '../../ui/shared/hoverInk.ts';
import { ACC_GROUP_GAP, ACC_GROUP_OUTER, groupCornerClass } from '../../ui/shared/calm/statusGroup.ts';
import { Tooltip } from '../../ui/tooltip/Tooltip.tsx';
import { useReorder } from '../../sdk/react/useReorder.ts';
import { GripIcon, REORDER_GRABBING } from '../../sdk/patterns/connected-cards/reorderParts.tsx';
import { BUILDER_FLEET_KPI_DEFAULTS } from '../../platform/metrics/fleetKpis.ts';
import { overviewKeyMetricsStore, withUnshown } from '../../platform/shared/keyMetricsStore.ts';
import {
  ACC_KM_ACTIVE,
  ACC_KM_ERRORS,
  ACC_KM_LATENCY,
  ACC_KM_REQUESTS,
  ACC_KM_SPEND_ESTIMATED,
  ACC_KM_TOKENS,
  ACC_ONB_METRICS_ARIA,
  ACC_ONB_METRICS_MIN_ONE,
  ACC_ONB_METRIC_ACTIVE_DESC,
  ACC_ONB_METRIC_ERRORS_DESC,
  ACC_ONB_METRIC_EVAL_COVERAGE_DESC,
  ACC_ONB_METRIC_EVAL_COVERAGE_TITLE,
  ACC_ONB_METRIC_LATENCY_DESC,
  ACC_ONB_METRIC_REQUESTS_DESC,
  ACC_ONB_METRIC_SPEND_DESC,
  ACC_ONB_METRIC_TOKENS_DESC,
  ACC_STATUS_MOVE_HINT,
  ACC_STATUS_MOVE_TIP,
  accStatusMove,
  accStatusMoved,
} from '../../copy.ts';

export type HomeMetricId = 'active' | 'requests' | 'errors' | 'latency' | 'tokens' | 'spend' | 'eval_coverage';

interface HomeMetricOption {
  readonly id: HomeMetricId;
  readonly icon: string;
  readonly title: string;
  readonly desc: string;
}

export const ONB_HOME_METRICS: readonly HomeMetricOption[] = [
  { id: 'active', icon: 'rocket_launch', title: ACC_KM_ACTIVE, desc: ACC_ONB_METRIC_ACTIVE_DESC },
  { id: 'requests', icon: 'trending_up', title: ACC_KM_REQUESTS, desc: ACC_ONB_METRIC_REQUESTS_DESC },
  { id: 'errors', icon: 'crisis_alert', title: ACC_KM_ERRORS, desc: ACC_ONB_METRIC_ERRORS_DESC },
  { id: 'latency', icon: 'speed', title: ACC_KM_LATENCY, desc: ACC_ONB_METRIC_LATENCY_DESC },
  { id: 'tokens', icon: 'token', title: ACC_KM_TOKENS, desc: ACC_ONB_METRIC_TOKENS_DESC },
  { id: 'spend', icon: 'attach_money', title: ACC_KM_SPEND_ESTIMATED, desc: ACC_ONB_METRIC_SPEND_DESC },
  { id: 'eval_coverage', icon: 'fact_check', title: ACC_ONB_METRIC_EVAL_COVERAGE_TITLE, desc: ACC_ONB_METRIC_EVAL_COVERAGE_DESC },
];

export const ONB_HOME_METRIC_IDS: readonly HomeMetricId[] = ONB_HOME_METRICS.map((m) => m.id);
const METRIC_ID_SET: ReadonlySet<string> = new Set(ONB_HOME_METRIC_IDS);

export interface HomeMetricsDraft {
  orderedIds: HomeMetricId[];
  selectedIds: HomeMetricId[];
}

export function initialHomeMetricsDraft(): HomeMetricsDraft {
  const stored = overviewKeyMetricsStore('builder').get();
  const validStored = (stored ?? []).filter((id): id is HomeMetricId => METRIC_ID_SET.has(id));
  const selectedIds: HomeMetricId[] =
    validStored.length > 0
      ? validStored
      : BUILDER_FLEET_KPI_DEFAULTS.filter((id): id is HomeMetricId => METRIC_ID_SET.has(id));
  const selectedSet = new Set<HomeMetricId>(selectedIds);
  const orderedIds: HomeMetricId[] = [
    ...selectedIds,
    ...ONB_HOME_METRIC_IDS.filter((id) => !selectedSet.has(id)),
  ];
  return { orderedIds, selectedIds };
}

export function commitHomeMetricsSelection(orderedIds: readonly string[], selectedSet: ReadonlySet<string>): void {
  const picked = orderedIds.filter((id) => METRIC_ID_SET.has(id) && selectedSet.has(id));
  if (picked.length === 0) return;
  const store = overviewKeyMetricsStore('builder');
  store.set(withUnshown(store.get(), ONB_HOME_METRIC_IDS, picked));
}

const GHOST_WRAP = 'pointer-events-none !fixed left-0 top-0 z-[30100]';
const GROUP_LAYOUT = { columns: 1 } as const;

/** Solid card row: stays 100% opaque `bg-ui-surface-bright` on hover, sharpening only its 1px inset border. */
const SOLID_ROW_SURFACE = `${ACC_CARD_SURFACE} hover:ring-ui-on-surface-low`;

const MetricRowFace: React.FC<{
  item: HomeMetricOption;
  boxId?: string;
  checked: boolean;
  corners: string;
  lifted?: boolean;
  dragging?: boolean;
  dragHidden?: boolean;
  onToggle?: (checked: boolean) => void;
  onRowPointerDown?: (e: React.PointerEvent<HTMLElement>) => void;
  gripProps?: {
    id: string;
    describedBy: string;
    pressed: boolean;
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => void;
    onKeyDown: (e: React.KeyboardEvent<HTMLButtonElement>) => void;
  };
}> = ({
  item,
  boxId,
  checked,
  corners,
  lifted = false,
  dragging = false,
  dragHidden = false,
  onToggle,
  onRowPointerDown,
  gripProps,
}) => (
  <div
    data-onb-metric-row={lifted ? undefined : item.id}
    data-checked={checked ? 'true' : 'false'}
    onPointerDown={onRowPointerDown}
    style={{ minHeight: 59, paddingBlock: 10, paddingInlineStart: 16, paddingInlineEnd: 12, gap: 14 }}
    className={cn(
      'group/metric-row flex w-full items-center text-left',
      'transition-[border-radius,box-shadow] duration-150 ease-standard motion-reduce:transition-none',
      lifted ? ACC_FLOAT_SURFACE : SOLID_ROW_SURFACE,
      corners,
      dragHidden && 'opacity-0',
    )}
  >
    <span
      data-onb-metric-icon={item.id}
      className={cn(
        'flex size-6 shrink-0 items-center justify-center transition-colors duration-150',
        checked ? 'text-ui-on-surface' : 'text-ui-on-surface-variant',
      )}
    >
      <Icon size={20} aria-hidden>
        {item.icon}
      </Icon>
    </span>

    <label
      htmlFor={boxId}
      className="flex min-w-0 flex-1 cursor-pointer select-none flex-col gap-0.5"
    >
      <span
        className={cn(
          'body-medium-emphasized transition-colors duration-150',
          checked ? 'text-ui-on-surface' : 'text-ui-on-surface-variant',
        )}
      >
        {item.title}
      </span>
      <span className="body-small text-ui-on-surface-variant">{item.desc}</span>
    </label>

    <div className="flex shrink-0 items-center gap-0.5">
      {gripProps ? (
        <span className="flex shrink-0 items-center" data-onb-metric-grip-slot="">
          <Tooltip content={ACC_STATUS_MOVE_TIP} disabled={dragging || gripProps.pressed}>
            <button
              id={gripProps.id}
              type="button"
              aria-label={accStatusMove(item.title)}
              aria-pressed={gripProps.pressed || undefined}
              aria-describedby={gripProps.describedBy}
              data-onb-metrics-grip={item.id}
              onPointerDown={gripProps.onPointerDown}
              onKeyDown={gripProps.onKeyDown}
              className={cn(
                'flex h-8 w-8 items-center justify-center rounded-full cursor-grab touch-none text-ui-on-surface',
                'transition-colors duration-150 hover:bg-ui-surface-dim motion-reduce:transition-none',
                ACC_FOCUS_RING,
              )}
            >
              <GripIcon size={18} />
            </button>
          </Tooltip>
        </span>
      ) : (
        <span className="flex h-8 w-8 shrink-0 items-center justify-center text-ui-on-surface">
          <GripIcon size={18} />
        </span>
      )}

      <span className="flex shrink-0 items-center" data-onb-metric-check-slot="">
        <Checkbox
          id={boxId}
          size="s"
          checked={checked}
          tabIndex={lifted ? -1 : undefined}
          aria-label={lifted ? item.title : undefined}
          onChange={(next) => onToggle?.(next)}
        />
      </span>
    </div>
  </div>
);

export const HomeMetricsList: React.FC<{
  idPrefix: string;
  reduce: boolean;
  orderedIds?: readonly HomeMetricId[];
  selectedIds?: ReadonlySet<HomeMetricId>;
  onOrderChange?: (next: HomeMetricId[]) => void;
  onToggle?: (id: HomeMetricId, checked: boolean) => void;
}> = ({
  idPrefix,
  reduce,
  orderedIds: controlledOrder,
  selectedIds: controlledSelected,
  onOrderChange,
  onToggle,
}) => {
  const hintId = useId();
  const [fallbackDraft, setFallbackDraft] = useState<HomeMetricsDraft>(initialHomeMetricsDraft);
  const currentOrder = controlledOrder ?? fallbackDraft.orderedIds;
  const currentSelected = useMemo(
    () => controlledSelected ?? new Set<HomeMetricId>(fallbackDraft.selectedIds),
    [controlledSelected, fallbackDraft.selectedIds],
  );
  const handleOrderChange = useCallback(
    (next: string[]) => {
      const typed = next.filter((id): id is HomeMetricId => METRIC_ID_SET.has(id));
      if (onOrderChange) onOrderChange(typed);
      else setFallbackDraft((prev) => ({ ...prev, orderedIds: typed }));
    },
    [onOrderChange],
  );
  const handleToggle = useCallback(
    (id: HomeMetricId, checked: boolean) => {
      if (onToggle) {
        onToggle(id, checked);
      } else {
        setFallbackDraft((prev) => {
          const nextSelected = checked
            ? prev.selectedIds.includes(id)
              ? prev.selectedIds
              : [...prev.selectedIds, id]
            : prev.selectedIds.filter((k) => k !== id);
          return { ...prev, selectedIds: nextSelected };
        });
      }
    },
    [onToggle],
  );

  const byId = useMemo(() => new Map(ONB_HOME_METRICS.map((m) => [m.id, m])), []);
  const listRef = useRef<HTMLUListElement | null>(null);
  const ghostEl = useRef<HTMLDivElement | null>(null);
  const liveEl = useRef<HTMLParagraphElement | null>(null);
  const [ghost, setGhost] = useState<{ id: HomeMetricId; width: number } | null>(null);
  const reduced = useRef(reduce);
  useLayoutEffect(() => {
    reduced.current = reduce;
  });
  const labelOf = (id: string) => byId.get(id as HomeMetricId)?.title ?? id;
  const moved = (say: { key: string; position: number; total: number }) =>
    accStatusMoved(labelOf(say.key), say.position, say.total);

  const { order, draft, itemProps, handleProps, reorder } = useReorder({
    preset: 'onboardingMetrics',
    value: currentOrder.filter((id) => byId.has(id)),
    onValueChange: handleOrderChange,
    feedback: { reducedMotion: () => reduced.current },
    label: labelOf,
    announce: (text) => {
      if (liveEl.current && text) liveEl.current.textContent = text;
    },
    announceDelay: 0,
    messages: { drop: moved, moved },
    grabbingCursor: REORDER_GRABBING,
    preview: { adopt: true, of: () => ghostEl.current, onRemove: () => setGhost(null) },
    onDrag: (event) => {
      if (event.phase !== 'lift') return;
      const row = listRef.current?.querySelector(`[data-onb-metric-row="${CSS.escape(event.key)}"]`)?.closest('li');
      const box = row?.getBoundingClientRect();
      if (box) flushSync(() => setGhost({ id: event.key as HomeMetricId, width: box.width }));
    },
  });

  const orderedIds = (order as HomeMetricId[]).filter((id) => byId.has(id));
  const selectedCount = orderedIds.filter((id) => currentSelected.has(id)).length;
  const dragId = (draft?.pointer && draft.phase === 'moving' ? draft.key : null) as HomeMetricId | null;
  const press = (id: HomeMetricId, fromGrip: boolean) => (e: React.PointerEvent<HTMLElement>) => {
    if (!fromGrip && (e.target as HTMLElement | null)?.closest('[data-onb-metric-grip-slot], [data-onb-metric-check-slot]')) return;
    reorder.pointerdown(e.nativeEvent, id, e.currentTarget);
    if (fromGrip) e.preventDefault();
  };
  const ghostItem = ghost ? byId.get(ghost.id) : undefined;
  const count = orderedIds.length;

  return (
    <div className="mx-auto flex w-full max-w-[752px] flex-col" data-onb-home-metrics="">
      <ul
        ref={listRef}
        data-onb-metrics-list=""
        aria-label={ACC_ONB_METRICS_ARIA}
        className={cn('relative flex w-full flex-col', ACC_GROUP_GAP)}
      >
        {orderedIds.map((id, i) => {
          const item = byId.get(id)!;
          const checked = currentSelected.has(id);
          const boxId = `${idPrefix}-metric-${id}`;
          const corners = dragId ? ACC_GROUP_OUTER : groupCornerClass(i, count, GROUP_LAYOUT);
          const { onKeyDown } = handleProps(id) as { onKeyDown: (e: React.KeyboardEvent<HTMLButtonElement>) => void };
          return (
            <li key={id} {...itemProps(id, { className: 'list-none' })}>
              <MetricRowFace
                item={item}
                boxId={boxId}
                checked={checked}
                corners={corners}
                dragging={dragId !== null}
                dragHidden={dragId === id}
                onToggle={(on) => handleToggle(id, on)}
                onRowPointerDown={press(id, false)}
                gripProps={{
                  id: `${idPrefix}-metric-move-${id}`,
                  describedBy: hintId,
                  pressed: dragId === id,
                  onPointerDown: press(id, true),
                  onKeyDown,
                }}
              />
            </li>
          );
        })}
      </ul>
      {selectedCount === 0 && (
        <p
          id={`${idPrefix}-metrics-min-one`}
          role="alert"
          className="mt-2 text-center body-small text-ui-error"
        >
          {ACC_ONB_METRICS_MIN_ONE}
        </p>
      )}
      <span id={hintId} className="sr-only">
        {ACC_STATUS_MOVE_HINT}
      </span>
      <p ref={liveEl} role="status" className="sr-only" data-onb-metrics-live="" />
      {ghost &&
        ghostItem &&
        createPortal(
          <div ref={ghostEl} data-onb-metrics-ghost="" className={GHOST_WRAP} style={{ width: ghost.width }}>
            <MetricRowFace
              item={ghostItem}
              checked={currentSelected.has(ghost.id)}
              corners={ACC_GROUP_OUTER}
              lifted
            />
          </div>,
          document.body,
        )}
    </div>
  );
};
