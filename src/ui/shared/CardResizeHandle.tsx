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
 * Tactile, accessible drag-to-resize affordances for cards in inline edit mode.
 *
 * Built on the SDK's `useResize` (WAI-ARIA window splitter keyboard stepping, Escape cancellation, RTL awareness)
 * and `useDrag` (pointer capture and unified 2D corner tracking without manual window listeners):
 * - Right-edge handle (`data-card-resize-edge`) snaps horizontal width across `steps`.
 * - Bottom-right corner handle (`data-card-resize-corner`) steps width horizontally and toggles height (`rowSpan`
 *   1 <-> 2) when dragged >= 56px vertically or stepped with ArrowUp / ArrowDown.
 * - Live size badge (`data-card-resize-badge`) appears inside the card only while actively dragging.
 */
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { cn } from '../../lib/utils.ts';
import { isRTL } from '../../sdk/core/kernel/env.ts';
import { hasModifier, isComposing } from '../../sdk/core/kernel/events.ts';
import { syncSynthetic } from '../../sdk/react/reactProps.ts';
import { useDrag } from '../../sdk/react/useDrag.ts';
import { useResize } from '../../sdk/react/useResize.ts';
import { ACC_FOCUS_RING } from './hoverInk.ts';

/** Vertical pointer travel (in px) required on the corner handle to snap between Standard (1) and Tall (2). */
export const CARD_RESIZE_ROW_DRAG_PX = 56;
const DEFAULT_CONTAINER_SELECTOR = '[data-acc-status-grid], [data-acc-columns]';
const FALLBACK_STEP_PX = 80;
const MIN_STEP_PX = 48;

export interface CardResizeHandleProps {
  /** Base DOM id; edge takes `<id>-edge`, corner takes `<id>-corner`. */
  id: string;
  /** Current column span value (one of `steps`). */
  colSpan: number;
  /** Ordered list of allowed column span steps (e.g. `[3, 4, 6, 8, 9, 12]`). */
  steps: readonly number[];
  /** Current row span (1 = standard, 2 = tall). Defaults to 1. */
  rowSpan?: 1 | 2;
  /** Optional canonical column span for Enter / double-click reset (defaults to initial `colSpan`). */
  defaultColSpan?: number;
  /** Optional canonical row span for Enter / double-click reset (defaults to 1). */
  defaultRowSpan?: 1 | 2;
  /** Accessible name for the right-edge resize separator. */
  resizeLabel: string;
  /** Accessible name for the bottom-right 2D corner resize separator. */
  cornerLabel: string;
  /** Formats both the `aria-valuetext` and the live size badge shown while dragging. */
  formatValueText: (colSpan: number, rowSpan: 1 | 2) => string;
  /** Called whenever width or height snaps to a new value. */
  onChange: (next: { colSpan: number; rowSpan: 1 | 2 }) => void;
  /** Called when active pointer dragging starts or stops (and `false` on unmount while dragging). */
  onDraggingChange?: (dragging: boolean) => void;
  /** Closest ancestor selector used to measure grid width for proportional pointer stepping. */
  containerSelector?: string;
}

function nearestStepIndex(steps: readonly number[], value: number): number {
  if (steps.length === 0) return 0;
  let bestIndex = 0;
  let bestDist = Math.abs(steps[0] - value);
  for (let i = 1; i < steps.length; i++) {
    const dist = Math.abs(steps[i] - value);
    if (dist < bestDist) {
      bestDist = dist;
      bestIndex = i;
    }
  }
  return bestIndex;
}

interface CornerDragOrigin {
  stepIndex: number;
  colSpan: number;
  rowSpan: 1 | 2;
  lastColSpan: number;
  lastRowSpan: 1 | 2;
  scale: number;
  sign: number;
  moved: boolean;
}

export const CardResizeHandle: React.FC<CardResizeHandleProps> = ({
  id,
  colSpan,
  steps,
  rowSpan = 1,
  defaultColSpan,
  defaultRowSpan = 1,
  resizeLabel,
  cornerLabel,
  formatValueText,
  onChange,
  onDraggingChange,
  containerSelector = DEFAULT_CONTAINER_SELECTOR,
}) => {
  const safeSteps = steps.length > 0 ? steps : [colSpan];
  const minCol = safeSteps[0];
  const maxCol = safeSteps[safeSteps.length - 1];
  const maxIndex = Math.max(0, safeSteps.length - 1);
  const stepIndex = nearestStepIndex(safeSteps, colSpan);

  const [initialColSpan] = useState(colSpan);
  const resolvedDefaultCol = defaultColSpan ?? initialColSpan;
  const defaultIndex = nearestStepIndex(safeSteps, resolvedDefaultCol);

  const edgeRef = useRef<HTMLDivElement | null>(null);
  const liveRef = useRef({ colSpan, rowSpan, stepIndex });
  const onChangeRef = useRef(onChange);
  const onDraggingChangeRef = useRef(onDraggingChange);
  useLayoutEffect(() => {
    liveRef.current = { colSpan, rowSpan, stepIndex };
    onChangeRef.current = onChange;
    onDraggingChangeRef.current = onDraggingChange;
  });

  const emitChange = (nextColSpan: number, nextRowSpan: 1 | 2) => {
    const cur = liveRef.current;
    if (nextColSpan === cur.colSpan && nextRowSpan === cur.rowSpan) return;
    liveRef.current = {
      colSpan: nextColSpan,
      rowSpan: nextRowSpan,
      stepIndex: nearestStepIndex(safeSteps, nextColSpan),
    };
    onChangeRef.current({ colSpan: nextColSpan, rowSpan: nextRowSpan });
  };

  const measureScale = () => {
    const el = edgeRef.current;
    const container = el?.closest(containerSelector) ?? el?.parentElement?.parentElement ?? el?.parentElement;
    const width = container?.getBoundingClientRect().width ?? 0;
    if (width <= 0) return FALLBACK_STEP_PX;
    const intervals = Math.max(1, safeSteps.length - 1);
    const spanRange = Math.max(1, maxCol - minCol);
    const fullRangePx = maxCol > 0 ? (width * spanRange) / maxCol : width;
    return Math.max(MIN_STEP_PX, fullRangePx / intervals);
  };

  const stepAt = (index: number) => safeSteps[Math.min(maxIndex, Math.max(0, Math.round(index)))] ?? colSpan;
  const valueText = formatValueText(colSpan, rowSpan);

  const edgeResize = useResize({
    id: `${id}-edge`,
    label: resizeLabel,
    axis: 'x',
    edge: 'end',
    value: stepIndex,
    min: 0,
    max: maxIndex,
    step: 1,
    largeStep: 1,
    precision: 1,
    scale: measureScale,
    defaultSize: defaultIndex,
    enterRestores: false,
    valueText: (idx) => formatValueText(stepAt(idx), liveRef.current.rowSpan),
    onValueChange: (nextIndex) => {
      emitChange(stepAt(nextIndex), liveRef.current.rowSpan);
    },
  });

  const cornerX = useResize({
    id: `${id}-corner`,
    label: cornerLabel,
    axis: 'x',
    edge: 'end',
    value: stepIndex,
    min: 0,
    max: maxIndex,
    step: 1,
    largeStep: 1,
    precision: 1,
    scale: measureScale,
    defaultSize: defaultIndex,
    enterRestores: false,
    valueText: (idx) => formatValueText(stepAt(idx), liveRef.current.rowSpan),
    onValueChange: (nextIndex) => {
      emitChange(stepAt(nextIndex), liveRef.current.rowSpan);
    },
  });

  const cornerY = useResize({
    id: `${id}-corner-y`,
    label: cornerLabel,
    axis: 'y',
    edge: 'end',
    value: rowSpan,
    min: 1,
    max: 2,
    step: 1,
    largeStep: 1,
    precision: 1,
    scale: CARD_RESIZE_ROW_DRAG_PX,
    defaultSize: defaultRowSpan,
    enterRestores: false,
    valueText: (nextRow) => formatValueText(liveRef.current.colSpan, nextRow >= 2 ? 2 : 1),
    onValueChange: (nextRow) => {
      emitChange(liveRef.current.colSpan, nextRow >= 2 ? 2 : 1);
    },
  });

  const cornerOrigin = useRef<CornerDragOrigin | null>(null);
  const cornerDrag = useDrag({
    threshold: 0,
    onStart: (_event, el) => {
      const cur = liveRef.current;
      cornerOrigin.current = {
        stepIndex: cur.stepIndex,
        colSpan: cur.colSpan,
        rowSpan: cur.rowSpan,
        lastColSpan: cur.colSpan,
        lastRowSpan: cur.rowSpan,
        scale: measureScale(),
        sign: isRTL(el) ? -1 : 1,
        moved: false,
      };
    },
    onMove: (sample) => {
      const origin = cornerOrigin.current;
      if (!origin) return;
      const rawIdx = origin.stepIndex + (sample.dx * origin.sign) / origin.scale;
      const nextColSpan = stepAt(rawIdx);
      let nextRowSpan: 1 | 2 = origin.rowSpan;
      if (origin.rowSpan === 1 && sample.dy >= CARD_RESIZE_ROW_DRAG_PX) nextRowSpan = 2;
      else if (origin.rowSpan === 2 && sample.dy <= -CARD_RESIZE_ROW_DRAG_PX) nextRowSpan = 1;
      if (nextColSpan !== origin.lastColSpan || nextRowSpan !== origin.lastRowSpan) {
        origin.lastColSpan = nextColSpan;
        origin.lastRowSpan = nextRowSpan;
        origin.moved = true;
        emitChange(nextColSpan, nextRowSpan);
      }
    },
    onEnd: (_event, end) => {
      const origin = cornerOrigin.current;
      cornerOrigin.current = null;
      if (end.canceled && origin?.moved) {
        emitChange(origin.colSpan, origin.rowSpan);
      }
    },
  });

  const dragging = edgeResize.dragging || cornerDrag.dragging;
  const toldDragging = useRef(false);
  useLayoutEffect(() => {
    if (toldDragging.current === dragging) return;
    toldDragging.current = dragging;
    onDraggingChangeRef.current?.(dragging);
  }, [dragging]);
  useEffect(
    () => () => {
      if (toldDragging.current) onDraggingChangeRef.current?.(false);
    },
    [],
  );

  const resetBoth = () => {
    emitChange(stepAt(defaultIndex), defaultRowSpan);
  };

  const stopBubble = (e: React.SyntheticEvent) => {
    e.stopPropagation();
  };

  const {
    onPointerDown: _cornerXPointerDown,
    onKeyDown: _cornerXKeyDown,
    onDoubleClick: _cornerXDblClick,
    style: cornerBaseStyle,
    ...cornerSeparatorProps
  } = cornerX.separatorProps({
    'aria-valuenow': String(colSpan),
    'aria-valuemin': String(minCol),
    'aria-valuemax': String(maxCol),
    'aria-valuetext': valueText,
    'data-dragging': cornerDrag.dragging ? '' : undefined,
  });

  const onCornerKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (isComposing(event) || hasModifier(event.nativeEvent)) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      resetBoth();
      return;
    }
    cornerX.resize.keydown(event.nativeEvent, event.currentTarget);
    syncSynthetic(event);
    if (!event.isDefaultPrevented()) {
      cornerY.resize.keydown(event.nativeEvent, event.currentTarget);
      syncSynthetic(event);
    }
  };

  return (
    <>
      <div
        ref={edgeRef}
        {...edgeResize.separatorProps({
          'aria-valuenow': String(colSpan),
          'aria-valuemin': String(minCol),
          'aria-valuemax': String(maxCol),
          'aria-valuetext': valueText,
          'data-card-resize-edge': '',
          style: { cursor: 'ew-resize' },
          onPointerDown: stopBubble,
          onClick: stopBubble,
        })}
        className={cn(
          'group/resize-edge absolute -right-1.5 inset-y-3 z-10 flex w-3.5 cursor-ew-resize touch-none select-none items-center justify-center rounded-full',
          ACC_FOCUS_RING,
        )}
      >
        <span
          aria-hidden
          className={cn(
            'pointer-events-none h-7 w-[3px] rounded-full transition-colors duration-short3 ease-standard motion-reduce:transition-none',
            edgeResize.dragging
              ? 'bg-[color:var(--sys-color-accent-fixed)]'
              : 'bg-ui-on-surface-low group-hover/resize-edge:bg-ui-on-surface-variant group-focus-visible/resize-edge:bg-ui-on-surface',
          )}
        />
      </div>

      <div
        {...cornerSeparatorProps}
        data-card-resize-corner=""
        style={{ ...(cornerBaseStyle as React.CSSProperties), cursor: 'nwse-resize' }}
        onClick={stopBubble}
        onPointerDown={(event) => {
          event.stopPropagation();
          cornerDrag.dragProps.onPointerDown(event);
          event.preventDefault();
        }}
        onKeyDown={onCornerKeyDown}
        onDoubleClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          resetBoth();
        }}
        className={cn(
          'group/resize-corner absolute bottom-0 right-0 z-10 flex size-6 cursor-nwse-resize touch-none select-none items-end justify-end rounded-small p-1.5 transition-colors duration-short3 ease-standard hover:bg-ui-state-hover active:bg-ui-state-pressed motion-reduce:transition-none',
          ACC_FOCUS_RING,
        )}
      >
        <svg
          aria-hidden
          width={10}
          height={10}
          viewBox="0 0 10 10"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.3}
          strokeLinecap="round"
          strokeLinejoin="round"
          className={cn(
            'pointer-events-none shrink-0 transition-colors duration-short3 ease-standard motion-reduce:transition-none',
            cornerDrag.dragging ? 'text-[color:var(--sys-color-accent-fixed)]' : 'text-ui-on-surface-variant',
          )}
        >
          <path d="M2 8.5L8.5 2" />
          <path d="M5.5 8.5L8.5 5.5" />
        </svg>
      </div>

      {dragging && (
        <span
          data-card-resize-badge=""
          aria-hidden
          className="pointer-events-none absolute bottom-2 right-7 z-20 select-none whitespace-nowrap rounded-small bg-ui-tooltip-surface px-2 py-0.5 body-small tabular-nums text-ui-tooltip-on-surface"
        >
          {valueText}
        </span>
      )}
    </>
  );
};
