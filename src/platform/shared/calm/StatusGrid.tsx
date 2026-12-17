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
 * Key metrics the person can reorder. The kit's adapter of
 * the SDK `metric-grid` pattern (`src/sdk/patterns/metric-grid/MetricGrid.tsx`), which owns the whole treatment: the
 * connected group with no row left with an empty slot (`groupFill.ts`), the closing `tail` as one more
 * piece of the order that lifts whole, the grip, the drag (6px slop, mouse and pen, the
 * leaning ghost, the neighbours' spring, the 200ms landing with its corners, Escape), the gesture sound, the keys and the
 * live region. This file draws each cell as a `StatusCard` and keeps its public props, so no caller changes.
 */
import React, { useLayoutEffect, useRef } from 'react';
import { ACC_GLIDE, GLIDE_ID, glideFrames } from '../../../sdk/core/drag/dragPreview.ts';
import { movedTo, nearestIndex } from '../../../sdk/core/drag/reorder.ts';
import type { CardSpanSpec } from '../../../sdk/core/groups/cardSpans.ts';
import { GROUP_GAP_PX } from '../../../sdk/core/groups/groupCorners.ts';
import { TILE_MIN_WIDTH, tilesFitting } from '../../../sdk/core/groups/tileGrid.ts';
import { useTileGroup } from '../../../sdk/react/useTileGroup.ts';
import { GripIcon } from '../../../sdk/patterns/connected-cards/reorderParts.tsx';
import { MetricGrid, METRIC_GRID_ITEM, metricGridFillAt, metricGridFillOf, withTail, type MetricGridTail } from '../../../sdk/patterns/metric-grid/MetricGrid.tsx';
import { cn } from '../../../lib/utils.ts';
import { SkeletonLine } from '../../../ui/feedback/Skeleton.tsx';
import { ACC_CARD_DIVIDER_ABOVE } from '../../../ui/shared/card.ts';
import { ACC_STATUS_CELL, ACC_STATUS_FIGURE, ACC_STATUS_HEAD, ACC_STATUS_LINE, ACC_STATUS_ROOM, ACC_STATUS_ROW, ACC_STATUS_SUB, ACC_STATUS_TITLE, StatusCard, type Status } from './StatusCard.tsx';

export { GripIcon, withTail };

/** The id of a card's glide, so a newer move can find and replace it: the SDK's glide id (review wave2-cards C-12). */
export const MOVE = GLIDE_ID;
/** The ghost's corner morph on lift, on the standard curve (the cells' CSS transition takes the same 150ms). */
export const LIFT_MS = 150;

/** A card's glide from `dx, dy` off its slot back to it, on the spring (the SDK's glide frames). */
export const gridMoveFrames = (dx: number, dy: number): Keyframe[] => glideFrames(dx, dy, ACC_GLIDE);

/** `ids` with `id` moved to `to`. */
export const moveId = (ids: readonly string[], id: string, to: number): string[] => {
  const next = movedTo(ids, id, to);
  return next === ids ? [...ids] : next;
};

/** The slot nearest a point: slot centres relative to the grid's box. */
export const nearestSlot = (slots: readonly { cx: number; cy: number }[], x: number, y: number): number =>
  nearestIndex(
    slots.map((s) => ({ left: s.cx, right: s.cx, top: s.cy, bottom: s.cy })),
    { x, y },
  );

export const settle = (el: HTMLElement) => {
  el.style.removeProperty('position');
  el.style.removeProperty('z-index');
};

/** The card that closes a cluster, one more piece of the order: the SDK pattern's tail. */
export type StatusGridTail = MetricGridTail;

export const StatusGrid: React.FC<{
  statuses: Status[];
  /**
   * The new order, by status id: a drop that moved a card, or an arrow key on its grip. With a `tail`, its place too
   * (the cards before it).
   */
  onReorder: (ids: string[], tailAt?: number) => void;
  maxColumns?: 3 | 4;
  className?: string;
  /**
   * The step of the block the grid sits in, in seconds (`adkSectionDelay(n)`): while the page enters, the cards fade in
   * one after another from it, 30ms apart (`useAccRipple`).
   */
  rippleDelay?: number;
  /**
   * The card that closes the group (inside a `StatusCluster`): a chart or table in the section card frame.
   * Last, it takes the empty slots of the last row, or a row of its own when the cards fill theirs. It moves with the
   * cards: a grip, a drop slot, its place kept by the host.
   */
  tail?: StatusGridTail;
  /** Inline edit mode: forwards to `MetricGrid` and each `StatusCard`. */
  editing?: boolean;
  /** Optional per-card 12-track span & height overrides, keyed by item id or tail id. */
  customSpans?: Readonly<Record<string, CardSpanSpec>>;
  /** Optional inline header actions per card while `editing` is true. */
  renderItemActions?: (id: string) => React.ReactNode;
  /** Optional resize overlay per card while `editing` is true. */
  renderItemResize?: (id: string, ctx: { colSpan: number; rowSpan: 1 | 2 }) => React.ReactNode;
  /** Id of the card actively being resized (highlights its card frame). */
  resizingId?: string | null;
  /** Optional tail ghost cell rendered as the final `<li>` (outside reorder order, fused into connected corners). */
  renderGhostCell?: (ctx: { corners: string | undefined; spanClass: string }) => React.ReactNode;
}> = ({
  statuses,
  onReorder,
  maxColumns = 4,
  className,
  rippleDelay = 0,
  tail,
  editing,
  customSpans,
  renderItemActions,
  renderItemResize,
  resizingId,
  renderGhostCell,
}) => {
  const byId = new Map(statuses.map((s) => [s.id, s]));
  // A foot on a card keeps its line on every card of its row with a footer, the ghost included.
  const footRoom = (order: readonly string[], index: number, rowOf: (index: number) => number) => {
    const row = rowOf(index);
    return order.some((id, i) => !!byId.get(id)?.foot && rowOf(i) === row);
  };
  return (
    <MetricGrid
      items={statuses.map((s) => ({ id: s.id, label: s.title }))}
      onReorder={onReorder}
      maxColumns={maxColumns}
      rippleDelay={rippleDelay}
      className={className}
      tail={tail}
      editing={editing}
      resizing={Boolean(resizingId)}
      customSpans={customSpans}
      renderGhostCell={renderGhostCell}
      renderCell={(item, cell) => (
        <StatusCard
          status={byId.get(item.id)!}
          frame="cell"
          corners={cell.corners}
          morph={cell.morph}
          footRoom={footRoom(cell.order, cell.index, cell.rowOf)}
          handle={cell.handle}
          editing={editing}
          editActions={editing ? renderItemActions?.(item.id) : undefined}
          resizeOverlay={editing ? renderItemResize?.(item.id, { colSpan: cell.colSpan, rowSpan: cell.rowSpan }) : undefined}
          resizing={resizingId != null && resizingId === item.id}
        />
      )}
      renderGhost={(item, cell) => <StatusCard status={byId.get(item.id)!} frame="cell" lifted footRoom={footRoom(cell.order, cell.index, cell.rowOf)} />}
    />
  );
};

/** Bone lengths for a card's title and figure, varied from card to card so the row reads as words, not a stripe. */
const SKELETON_TITLE = [88, 72, 96, 64, 80];
const SKELETON_FIGURE = [64, 80, 56, 72, 60];

/**
 * The grid while its readings load: the group it will be (the same
 * rows, seams and corners, `metricGridFillOf`), each card in the Key metrics cell's frame and room with its title line
 * and figure line. A title the page knows before the readings (a fixed catalog) is drawn as its words; every other title
 * and every figure is a bone, whose glint starts a beat after the card before it, so a sweep crosses the group. Nothing
 * reorders or opens meanwhile. Decorative: the host's status names what is loading.
 */
export const StatusGridSkeleton: React.FC<{
  /** The cards' titles in order, `null` for a title that comes with the readings; its length is the card count. */
  titles?: readonly (string | null)[];
  /** The card count when no title is known yet. Default 4. */
  count?: number;
  maxColumns?: 3 | 4;
  /**
   * Rows of the cards' footer (the hairline, then a name and a figure a row), when the loaded cards carry
   * one (Key metrics on Home and Overview). Default none.
   */
  footerRows?: number;
  className?: string;
}> = ({ titles, count = 4, maxColumns = 4, footerRows = 0, className }) => {
  const n = titles?.length ?? count;
  const gridRef = useRef<HTMLUListElement | null>(null);
  const { observe: observeWidth, width } = useTileGroup({ count: Math.max(1, n), minWidth: TILE_MIN_WIDTH });
  useLayoutEffect(() => observeWidth(gridRef.current), [observeWidth]);
  const measuredColumns = width > 0 ? Math.min(maxColumns, tilesFitting(width, TILE_MIN_WIDTH, GROUP_GAP_PX)) : undefined;
  const fill = measuredColumns !== undefined ? metricGridFillAt(n, measuredColumns) : metricGridFillOf(n, maxColumns);
  return (
    <ul ref={gridRef} aria-hidden data-status-grid-skeleton="" className={cn('relative', fill.grid, className)}>
      {Array.from({ length: n }, (_, i) => {
        const title = titles?.[i];
        return (
          <li key={i} className={cn(METRIC_GRID_ITEM, fill.cellSpan(i))}>
            <div className={cn(ACC_STATUS_CELL, fill.cellCorners(i))}>
              <span className={ACC_STATUS_ROOM}>
                <span className="relative flex min-w-0 flex-col gap-3">
                  <span className={ACC_STATUS_HEAD}>
                    {title ? (
                      <span className={cn(ACC_STATUS_TITLE, 'min-w-0 truncate')}>{title}</span>
                    ) : (
                      <SkeletonLine className={ACC_STATUS_TITLE} width={SKELETON_TITLE[i % SKELETON_TITLE.length]} delay={i * 80} />
                    )}
                  </span>
                  <span className={ACC_STATUS_LINE}>
                    <SkeletonLine className={ACC_STATUS_FIGURE} width={SKELETON_FIGURE[i % SKELETON_FIGURE.length]} delay={i * 80 + 40} />
                  </span>
                </span>
                {footerRows > 0 && (
                  <span className="mt-auto flex flex-col pt-4">
                    <span className={cn(ACC_CARD_DIVIDER_ABOVE, 'flex flex-col pt-3')}>
                      {Array.from({ length: footerRows }, (_, r) => (
                        <span key={r} className={cn(ACC_STATUS_ROW, 'justify-between gap-3')}>
                          <SkeletonLine className={ACC_STATUS_SUB} width={SKELETON_TITLE[(i + r + 1) % SKELETON_TITLE.length] + 16} delay={i * 80 + 80} />
                          <SkeletonLine className={ACC_STATUS_SUB} width={32} delay={i * 80 + 120} />
                        </span>
                      ))}
                    </span>
                  </span>
                )}
              </span>
            </div>
          </li>
        );
      })}
    </ul>
  );
};
