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
 * A column's end edge in a table header: drag it to resize the column. An 8px hit strip centered on the edge, over the header row, with the col-resize cursor.
 * Hovering or keyboard-focusing anywhere in the header cell (`group/th`, where hovering the header shows all its
 * icons and actions) reveals the 2×16px grip in muted ink alongside the
 * header's icons; hovering the edge itself, focusing the splitter, or dragging steps it to 20px in full ink. The columns
 * follow the pointer live; the table keeps its width (`resizeAccColumns`).
 *
 * Keyboard (the ARIA window splitter pattern, as the other splitters here): ←/→ move the edge 16px, Home and End to the
 * column's least and most, Enter fits the column to its content; double-click fits it too. Its value is the column's
 * width in px. Place it inside a header cell that is `position: relative`.
 *
 * The gesture (one pointer, its capture, Escape and a lost window putting the widths back), the keys and the
 * separator's values come from the SDK's `useResize`. How far the columns move stays with the table
 * (`resizeAccColumns` through `ColumnHandle`): a drag past the column's least shrinks the columns before it, so the edge
 * reports what each gesture asked for and the table decides the widths.
 */
import React, { useLayoutEffect, useRef } from 'react';
import { cn } from '../../../lib/utils.ts';
import { accTableResizeColumn } from '../../../copy.ts';
import { hasModifier, isComposing } from '../../../sdk/core/kernel/events.ts';
import { useResize } from '../../../sdk/react/useResize.ts';
import type { ColumnHandle } from './useTableColumns.ts';

const KEY_STEP = 16;
// The edge's own limits are the table's, decided per gesture by `resizeAccColumns`: wide enough that `useResize`
// never stops a drag or a key short of where the table would go.
const REACH = 1e6;
/** A pointer's travel, without the float residue of adding and taking away the start width. */
const travel = (to: number, from: number) => Math.round((to - from) * 1e6) / 1e6;

export const ColumnResizeHandle: React.FC<{ id?: string; handle: ColumnHandle; column: string }> = ({ id, handle, column }) => {
  // The column's width when the drag started, while a drag moves the columns.
  const from = useRef<number | null>(null);
  const edge = useResize({
    id,
    label: accTableResizeColumn(column),
    value: handle.width,
    min: -REACH,
    max: REACH,
    step: KEY_STEP,
    largeStep: KEY_STEP,
    precision: 0,
    onValueChange: (size, details) => {
      // A drag put back (Escape, a lost window): the table restores the widths it started from, and keeps nothing.
      if (details.reason === 'drag' && !edge.resize.isDragging()) {
        if (from.current !== null) handle.drag(0);
        from.current = null;
        return;
      }
      if (details.reason === 'drag') {
        if (from.current === null) {
          from.current = handle.width;
          handle.start();
        }
        handle.drag(travel(size, from.current));
        return;
      }
      // Keys: each moves the edge as far as it did before the move, and the table keeps the widths.
      const key = details.event instanceof KeyboardEvent ? details.event.key : '';
      if (key === 'Home') handle.step(handle.min - handle.width);
      else if (key === 'End') handle.step(handle.max - handle.width);
      else handle.step(Math.sign(size - handle.width) * KEY_STEP);
    },
    onValueCommit: (_size, details) => {
      if (details.reason !== 'drag') return;
      from.current = null;
      handle.end();
    },
  });
  const dragging = edge.dragging;
  // A drag that ended without a commit (Escape, a lost window) and with the column's own width where it started (held
  // at its least while the columns before it gave room) sent no change: put the widths back here. The
  // table's `end` keeps widths, so a canceled drag never calls it; `drag(0)` restores them without saving.
  useLayoutEffect(() => {
    if (dragging || from.current === null) return;
    from.current = null;
    handle.drag(0);
  }, [dragging, handle]);
  const fit = (e: React.SyntheticEvent) => {
    e.preventDefault();
    e.stopPropagation();
    handle.fit();
  };

  return (
    <div
      {...edge.separatorProps({
        'aria-valuenow': Math.round(handle.width),
        'aria-valuemin': Math.round(handle.min),
        'aria-valuemax': Math.round(handle.max),
        'data-col-resize': handle.key,
        'data-dragging': dragging ? '' : undefined,
        // The press, the click and the double click stay on the edge: the header's sort button must not take them.
        onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => e.stopPropagation(),
        onClick: (e: React.MouseEvent<HTMLDivElement>) => e.stopPropagation(),
        // Enter and a double click fit the column to its content, every time (the table owns the fitted width).
        onKeyDown: (e: React.KeyboardEvent<HTMLDivElement>) => {
          if (e.key === 'Enter' && !isComposing(e) && !hasModifier(e.nativeEvent)) fit(e);
        },
        onDoubleClick: fit,
      })}
      className="group/resize absolute inset-y-0 -right-1 z-10 flex w-2 cursor-col-resize touch-none select-none items-start justify-center focus-visible:outline-none"
    >
      {/* The grip centres on the label's line, the header row's top line. */}
      <span aria-hidden className="pointer-events-none flex h-[1lh] items-center">
        <span
          className={cn(
            'w-0.5 rounded-full transition-[opacity,height,background-color] duration-short3 ease-standard motion-reduce:transition-none',
            dragging
              ? 'h-5 bg-ui-on-surface opacity-100'
              : 'h-4 bg-ui-on-surface-variant opacity-0 group-hover/th:opacity-100 group-has-[:focus-visible]/th:opacity-100 group-hover/resize:h-5 group-hover/resize:bg-ui-on-surface group-hover/resize:opacity-100 group-focus-visible/resize:h-5 group-focus-visible/resize:bg-ui-on-surface group-focus-visible/resize:opacity-100',
          )}
        />
      </span>
    </div>
  );
};
