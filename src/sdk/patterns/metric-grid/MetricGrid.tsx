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
 * `metric-grid`: the Key metrics grid, design's signature treatment. Status
 * cards in one connected group: 4px seams, the card corner on the group's outline and UI kit small where two cards meet,
 * and the reorder:
 *
 * - No row with an empty slot: the rows split the cards evenly
 *   and a shorter row's cards widen to share it, so the outline is one rectangle (`statusFillOf`, the SDK's
 *   `groupFillOf`). A `tail` (the chart or table that closes a `StatusCluster`) takes the last row's empty slots, or a row
 *   of its own when the cards fill theirs.
 * - The tail is one more piece of the order (Design spec: "Make sure you can reorder and can
 *   drag to reorder all the cards here"): its grip ends its title line (`StatusTailGripContext`, drawn by
 *   `StatusTailCard`), the keys and the drag move it like a card, and it keeps its width wherever it lands while the rows
 *   fill around it. It lifts whole: a copy of its card (`liftedCopyOf`) on glow 1 that stays over the
 *   group, its corners going from its slot's to the card corner and, on the drop, to its landing slot's. The host keeps
 *   its place (`onReorder`'s `tailAt`).
 * - A grip at each card's title line end (the host places `cell.handle`), shown on hover and focus. A mouse or pen press
 *   and 6px of travel lift the card; touch keeps the order. The ghost (the host's lifted card on a level-2 float) leans
 *   and lifts on the drag physics while the card's slot stays empty, and the slot follows the pointer to the nearest
 *   place while the other cards glide out of its way on the 320ms spring, the farthest over the rest.
 * - While held every cell takes the card corner all round (a 150ms morph), and the ghost rounds from its slot's corners;
 *   on the drop the group re-forms and the ghost lands in 200ms with its landing slot's corners. Escape puts it back.
 * - Gesture sound: trigger at the lift, nudge per place, rest at the drop or cancel; keys stay silent.
 * - Keys on the grip: arrows one place, Home and End to the ends; focus stays on the grip. A polite live region says
 *   where it went ("Spend this month moved to 1 of 3"). Reduced motion: no lean, no glide.
 *
 * Built on `useReorder` (preset `keyMetrics`) and the group fill; the host keeps the order (`onReorder`). The root carries
 * its rows (`data-sdk-fill`, `groupFillWord`) and every piece its corners from 900px (`data-sdk-corners`).
 */
import React, { useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { useReducedMotion } from 'framer-motion';
import { cn } from '../../../lib/utils.ts';
import { HeaderIconButton } from '../../../ui/shared/HeaderIconButton.tsx';
import { liftedCopyOf, type LiftedCopy } from '../../../ui/shared/dragLiftCopy.ts';
import { ACC_ELEVATION } from '../../../ui/shared/elevation.ts';
import { useRipple } from '../../../ui/shared/motion.ts';
import { dismissTooltip } from '../../../ui/tooltip/tooltipWarmth.ts';
import { StatusClusterContext, StatusTailGripContext, useStatusCluster } from '../../../ui/shared/calm/StatusCluster.tsx';
import { statusFillAt, statusFillOf, type StatusFill } from '../../../ui/shared/calm/groupFill.ts';
import { ACC_STATUS_MORPH } from '../../../ui/shared/calm/statusGroup.ts';
import { SectionGhostRow } from '../../../ui/shared/SectionGhostCard.tsx';
import { ACC_STATUS_MOVE_HINT, ACC_STATUS_MOVE_TIP, accStatusMove, accStatusMoved } from '../../../copy/foundations.ts';
import { ACC_LAND, ACC_LIFT } from '../../core/drag/dragPreview.ts';
import {
  SPAN_GRID_CLASS,
  baseSpansFromFill,
  cardSpanClass,
  defaultSpanForColumns,
  fillSpanRows,
  packSpanRows,
  spanCornerClasses,
  spanOuterCorners,
  type CardSpanSpec,
} from '../../core/groups/cardSpans.ts';
import { GROUP_CORNERS, GROUP_GAP_PX } from '../../core/groups/groupCorners.ts';
import { groupFillCorners, groupFillWord, type GroupFillCorners } from '../../core/groups/groupFill.ts';
import { TILE_MIN_WIDTH, tilesFitting } from '../../core/groups/tileGrid.ts';
import type { GridReflowItem } from '../../core/motion/gridReflow.ts';
import { GridReflowMotion } from '../../react/GridReflowMotion.tsx';
import { useReorder } from '../../react/useReorder.ts';
import { useTileGroup } from '../../react/useTileGroup.ts';
import { GripIcon, REORDER_GHOST, REORDER_GRABBING, REORDER_GRIP, useCardFeedback, usePaintedSet } from '../connected-cards/reorderParts.tsx';

export const METRIC_GRID_PATTERN = 'metric-grid';

/** The grid's classes, spans and corners for `count` cards, with or without a tail after `tailAt` of them. */
export const metricGridFillOf = (count: number, maxColumns: 3 | 4 = 4, tail = false, tailAt = count, below = false): StatusFill =>
  statusFillOf(count, maxColumns, tail, tailAt, below);

/** The grid's classes at one measured column cap (`1..4`, container width so every card keeps >= 200px). */
export const metricGridFillAt = (count: number, columns: number, tail = false, tailAt = count, below = false): StatusFill =>
  statusFillAt(count, columns, tail, tailAt, below);

/** A grid item holding one card: it stretches the card to its row's height, so the cards of a row end on one line. */
export const METRIC_GRID_ITEM = 'flex min-w-0';

/** A piece's corners as the `data-sdk-corners` word: `o` for the card corner, `i` for the small one, ss se es ee. */
const cornersWord = (corners: GroupFillCorners | undefined): string => GROUP_CORNERS.map((k) => (corners?.[k] ? 'o' : 'i')).join('');

/** `ids` with the tail `key` after `at` of them (default, and past the last card: last). */
export const withTail = (ids: readonly string[], key: string, at?: number | null): string[] => {
  const place = at == null ? ids.length : Math.max(0, Math.min(Math.floor(at), ids.length));
  return [...ids.slice(0, place), key, ...ids.slice(place)];
};

/** The tail's float: glow 1 on the card corner, under the copy of its card (which keeps its own fill and edge). */
const TAIL_LIFT = `rounded-card ${ACC_ELEVATION.float}`;

export interface MetricGridItem {
  id: string;
  /** The card's name: the grip's label and the announcement. */
  label: string;
}

/** The card that closes a cluster, one more piece of the order. */
export interface MetricGridTail {
  /** Its key in the order and its grip's (`<id>-move`): unique on the page. */
  id: string;
  /** Its name: the grip's label and the live region's word. */
  label: string;
  /** Its place: the cards before it (default, and past the last card: last). */
  at?: number | null;
  /** The card, a `StatusTailCard`, which draws the grip at the end of its title line. */
  card: React.ReactNode;
}

/** What a cell draws with. */
export interface MetricGridCell {
  index: number;
  /** The cards in the order shown now (the drag's draft while one moves), the tail left out. */
  order: readonly string[];
  /** A card is held: every cell is the card corner all round (`corners` is undefined). */
  held: boolean;
  /** This card is the one dragged (its slot is empty while the ghost flies). */
  source: boolean;
  /** The cell's corner classes by position in the filled group, or undefined while held. */
  corners: string | undefined;
  /** The corner morph is on (the set has painted). */
  morph: boolean;
  /** The grip, for the cell's title line end. */
  handle: React.ReactNode;
  /** The row the card at `index` (of `order`) sits in from 900px: a foot line is kept per row. */
  rowOf: (index: number) => number;
  /** Effective 12-track column span for this cell. */
  colSpan: number;
  /** Effective row span for this cell (1 or 2). */
  rowSpan: 1 | 2;
}

export interface MetricGridProps {
  items: readonly MetricGridItem[];
  /**
   * The new order, by id: a drop that moved a card, or an arrow key on its grip. With a `tail`, its place too (the cards
   * before it).
   */
  onReorder: (ids: string[], tailAt?: number) => void;
  /** Three on Manager pages, four elsewhere. */
  maxColumns?: 3 | 4;
  /** The step of the block the grid sits in, in seconds: the cards fade in 30ms apart from it (`useRipple`). */
  rippleDelay?: number;
  className?: string;
  /**
   * The card that closes the group (inside a `StatusCluster`): a chart or table in the section card frame. Last, it takes
   * the empty slots of the last row, or a row of its own when the cards fill theirs. It moves with the cards: a grip, a
   * drop slot, its place kept by the host.
   */
  tail?: MetricGridTail;
  /** Optional per-card 12-track span & height overrides, keyed by item id or tail id. */
  customSpans?: Readonly<Record<string, CardSpanSpec>>;
  /** Inline edit mode flag (marks `data-acc-editing` on the grid root). */
  editing?: boolean;
  /** True while a card's resize handle is actively dragged so reflow choreography uses the snappier drag spring. */
  resizing?: boolean;
  /** Optional full-width ghost card rendered on the row below the cards in inline edit mode (preserves existing card layout). */
  renderGhostCell?: (ctx: { corners: string | undefined; spanClass: string }) => React.ReactNode;
  /** Draws one cell: a `StatusCard frame="cell"` with `corners`, `morph` and `handle`. */
  renderCell: (item: MetricGridItem, cell: MetricGridCell) => React.ReactNode;
  /** Draws the lifted ghost: the same card on a level-2 float, with no controls. */
  renderGhost: (item: MetricGridItem, cell: { index: number; order: readonly string[]; rowOf: (index: number) => number }) => React.ReactNode;
}

interface Ghost {
  id: string;
  width: number;
  height: number;
}

interface SpanLayout {
  gridClass: string;
  dataFill: string;
  cellSpanOf: (id: string) => string;
  cellCornersOf: (place: number) => string;
  tailSpanClass: string;
  tailCorners: string | undefined;
  cornerWordOf: (place: number) => string;
  rowOf: (index: number) => number;
  colSpanOf: (id: string) => number;
  rowSpanOf: (id: string) => 1 | 2;
}

function computeSpanLayout(
  order: readonly string[],
  ids: readonly string[],
  tailKey: string | null,
  tailAt: number,
  maxColumns: 3 | 4,
  customSpans: Readonly<Record<string, CardSpanSpec>> | undefined,
  hasGhostRow: boolean,
): SpanLayout {
  const baseSpan = defaultSpanForColumns(maxColumns);
  const resolveCardSpan = (id: string): number => {
    const custom = customSpans?.[id]?.colSpan;
    return custom !== undefined && Number.isFinite(custom) ? Math.max(1, Math.min(12, Math.floor(custom))) : baseSpan;
  };
  let defaultTailSpan = 12;
  if (tailKey !== null) {
    const cardOnlySpans = ids.map(resolveCardSpan);
    const cardOnlyRows = packSpanRows(cardOnlySpans, 12);
    if (cardOnlyRows.length > 0) {
      const lastCardRow = cardOnlyRows[cardOnlyRows.length - 1];
      const lastCardRowUsed = lastCardRow.reduce((sum, idx) => sum + cardOnlySpans[idx], 0);
      const rem = 12 - lastCardRowUsed;
      defaultTailSpan = rem >= 3 ? rem : 12;
    }
  }
  const resolvePieceSpan = (id: string): number => {
    const custom = customSpans?.[id]?.colSpan;
    if (custom !== undefined && Number.isFinite(custom)) return Math.max(1, Math.min(12, Math.floor(custom)));
    return id === tailKey ? defaultTailSpan : baseSpan;
  };
  const resolveRowSpan = (id: string): 1 | 2 => (customSpans?.[id]?.rowSpan === 2 ? 2 : 1);

  const orderSpans = order.map(resolvePieceSpan);
  const pinnedIndices = new Set<number>();
  order.forEach((id, idx) => {
    if (customSpans?.[id] !== undefined) pinnedIndices.add(idx);
  });

  // Always expand every under-filled row so every row fills 100% of the 12 tracks (zero blanks or orphans).
  const filled = fillSpanRows(orderSpans, 12, pinnedIndices);
  const allSpans = filled.spans;
  const wideRows = filled.rows;
  const wideOuter = spanOuterCorners(wideRows, allSpans, 12, hasGhostRow);
  const cornerClasses = spanCornerClasses(allSpans, hasGhostRow);
  const pieceRow = new Array<number>(allSpans.length).fill(0);
  wideRows.forEach((row, r) => {
    for (const idx of row) pieceRow[idx] = r;
  });
  const spanByPieceId = new Map<string, number>();
  order.forEach((id, idx) => {
    spanByPieceId.set(id, allSpans[idx] ?? resolvePieceSpan(id));
  });
  const resolvedSpanOf = (id: string): number => spanByPieceId.get(id) ?? resolvePieceSpan(id);

  return {
    gridClass: SPAN_GRID_CLASS,
    dataFill: groupFillWord({ tracks: 12, rows: wideRows.map((row) => row.map((idx) => allSpans[idx])) }),
    colSpanOf: resolvedSpanOf,
    rowSpanOf: resolveRowSpan,
    cellSpanOf: (id) => cardSpanClass(resolvedSpanOf(id), resolveRowSpan(id)),
    cellCornersOf: (place) => cornerClasses[place] ?? '',
    tailSpanClass: tailKey !== null ? cardSpanClass(resolvedSpanOf(tailKey), resolveRowSpan(tailKey)) : '',
    tailCorners: tailKey !== null ? cornerClasses[tailAt] : undefined,
    cornerWordOf: (place) => cornersWord(wideOuter[place]),
    rowOf: (index) => pieceRow[tailKey !== null && index >= tailAt ? index + 1 : index] ?? 0,
  };
}

function queryMetricGridItems(host: HTMLElement): GridReflowItem[] {
  const out: GridReflowItem[] = [];
  for (const li of host.querySelectorAll<HTMLElement>(':scope > li')) {
    const key = li.getAttribute('data-acc-status-item') ?? (li.hasAttribute('data-acc-status-tail') ? '__tail__' : null);
    const box = li.firstElementChild;
    if (key && box instanceof HTMLElement) out.push({ key, el: li, box });
  }
  return out;
}

/** The element that draws a cell's corners: the card a host marks (`data-acc-status-frame`, inside a landing spot), else the cell's first child. */
const frameOf = (el: Element | null | undefined) => el?.querySelector('[data-acc-status-frame]') ?? el?.firstElementChild ?? null;
/** The tail lifts as a copy that morphs its own corners (`liftedCopyOf`), so the drag's corner morph leaves it alone. */
const isTailItem = (el: Element) => el.hasAttribute('data-acc-status-tail');
const isTailGhost = (el: Element) => el.hasAttribute('data-acc-status-lift');

export const MetricGrid: React.FC<MetricGridProps> = ({
  items,
  onReorder,
  maxColumns = 4,
  rippleDelay = 0,
  className,
  tail,
  customSpans,
  editing,
  resizing,
  renderGhostCell,
  renderCell,
  renderGhost,
}) => {
  // The card ripple runs in CSS: the grid owns its cards' transforms (the glides) and the drag source's opacity.
  const ripple = useRipple(rippleDelay);
  const hintId = useId();
  const feedback = useCardFeedback();
  const gridEl = useRef<HTMLUListElement | null>(null);
  const heightShellRef = useRef<HTMLDivElement | null>(null);
  const ghostEl = useRef<HTMLDivElement | null>(null);
  const liveEl = useRef<HTMLParagraphElement | null>(null);
  const [ghost, setGhost] = useState<Ghost | null>(null);
  /** The tail's float: a copy of its card, made at the lift (before the pieces take the card corner). */
  const lifted = useRef<LiftedCopy | null>(null);
  /** The piece a pointer holds, from the lift to the ghost's removal: the tail's float stays over the group. */
  const heldKey = useRef<string | null>(null);
  const byId = new Map(items.map((item) => [item.id, item]));
  const tailKey = tail?.id ?? null;
  const latest = useRef({ byId, tail });
  useLayoutEffect(() => {
    latest.current = { byId, tail };
  });
  const labelOf = (id: string) => (id === latest.current.tail?.id ? latest.current.tail.label : (latest.current.byId.get(id)?.label ?? id));
  const moved = (say: { key: string; position: number; total: number }) => accStatusMoved(labelOf(say.key), say.position, say.total);
  const given = items.map((item) => item.id);

  const { order: shownOrder, draft, itemProps, handleProps } = useReorder({
    preset: 'keyMetrics',
    value: tail ? withTail(given, tail.id, tail.at) : given,
    onValueChange: (next) => {
      const last = latest.current.tail;
      if (!last) onReorder(next);
      else onReorder(next.filter((id) => id !== last.id), next.indexOf(last.id));
    },
    feedback,
    label: labelOf,
    announce: (text) => {
      if (liveEl.current) liveEl.current.textContent = text;
    },
    // Key moves are read at once, as the grid always did; a drop says where the card went.
    announceDelay: 0,
    messages: { drop: moved, moved },
    grabbingCursor: REORDER_GRABBING,
    preview: {
      adopt: true,
      // The lean reads the pointer's speed from the lift, and the ghost lands on the frame after the release with its
      // corners going to the landing slot's from the render that shows the drop: the grid's timing.
      physicsFrom: 'lift',
      landing: 'next-frame',
      of: () => ghostEl.current,
      onRemove: () => {
        lifted.current = null;
        heldKey.current = null;
        setGhost(null);
      },
      cornersOf: { item: (el) => (isTailItem(el) ? null : frameOf(el)), ghost: (el) => (isTailGhost(el) ? null : frameOf(el)) },
      // The tail's float runs up to the group's width and stays on screen, Monitoring's way:
      // past the group's edge the pointer runs on alone. A card's float follows the pointer anywhere.
      bounds: () => {
        const grid = heldKey.current !== null && heldKey.current === latest.current.tail?.id ? gridEl.current?.getBoundingClientRect() : null;
        if (!grid) return null;
        const left = Math.max(grid.left, 0);
        const top = Math.max(grid.top, 0);
        const right = Math.min(grid.right, window.innerWidth);
        const bottom = Math.min(grid.bottom, window.innerHeight);
        return { left, top, right, bottom, width: right - left, height: bottom - top, x: left, y: top, toJSON: () => ({}) } as DOMRect;
      },
    },
    // Card set changes (delete/add/undo) are choreographed by `GridReflowMotion`; `useReorder` owns pure reorders only.
    flip: { stack: 'later-over', corners: frameOf, enter: undefined },
    onDrag: (event) => {
      if (event.phase !== 'lift') return;
      const li = gridEl.current?.querySelector(`[data-sdk-reorder-item="${CSS.escape(event.key)}"]`);
      const box = li?.getBoundingClientRect();
      if (!li || !box) return;
      heldKey.current = event.key;
      // The tail lifts whole: a copy of its card as it shows now, with its slot's corners, before every piece takes the
      // card corner. A card's float is the card itself (`renderGhost`).
      const card = event.key === latest.current.tail?.id ? li.firstElementChild : null;
      lifted.current = card instanceof HTMLElement ? liftedCopyOf(card) : null;
      // The ghost renders now, so the drag adopts it in the same move (`preview.of`).
      flushSync(() => setGhost({ id: event.key, width: box.width, height: box.height }));
    },
  });

  // The pieces in order: the cards, with the tail among them where the host keeps it (a drag's draft while one is held).
  let order = shownOrder.filter((id) => byId.has(id) || id === tailKey);
  if (tailKey && !order.includes(tailKey)) order = [...order, tailKey];
  const ids = tailKey ? order.filter((id) => id !== tailKey) : order;
  const tailAt = tailKey ? order.indexOf(tailKey) : ids.length;
  const held = draft?.phase === 'moving';
  const dragId = draft?.pointer ? draft.key : null;
  const dragging = dragId !== null;
  const prefersReduce = !!useReducedMotion();
  const reduce = prefersReduce || (feedback.reducedMotion?.() ?? false);
  const morph = usePaintedSet(order);
  const cluster = useStatusCluster();
  // Size the grid by its container so every card keeps >= 200px, falling back to statusFillOf before measure.
  const { observe: observeWidth, width: gridWidth } = useTileGroup({ count: Math.max(1, ids.length), minWidth: TILE_MIN_WIDTH });
  useLayoutEffect(() => observeWidth(gridEl.current), [observeWidth]);
  const measuredColumns = gridWidth > 0 ? Math.min(maxColumns, tilesFitting(gridWidth, TILE_MIN_WIDTH, GROUP_GAP_PX)) : undefined;
  const hasGhostRow = Boolean(renderGhostCell);
  // No row with an empty slot: the tail takes the last row's, else the last row's cards widen.
  // Entering inline edit keeps the exact original card layout; the ghost card sits on its own full-width row below.
  const fill =
    measuredColumns !== undefined
      ? metricGridFillAt(ids.length, measuredColumns, tailKey !== null, tailAt, hasGhostRow)
      : metricGridFillOf(ids.length, maxColumns, tailKey !== null, tailAt, hasGhostRow);
  const wideCorners = groupFillCorners(fill.wide, false, hasGhostRow);
  const pieceCorners = (place: number) => cornersWord(wideCorners[place]);
  const syncCluster = cluster?.syncGrid;
  useLayoutEffect(() => {
    syncCluster?.(ids.length, held, morph, tailAt, measuredColumns);
  }, [syncCluster, ids.length, held, morph, tailAt, measuredColumns]);

  // Flexible 12-track mode engages ONLY when customSpans match current pieces so entering edit never alters layout.
  const baseSpan = defaultSpanForColumns(maxColumns);
  const hasCustomSpan = Boolean(customSpans && order.some((id) => customSpans[id] !== undefined));
  const useSpanMode = hasCustomSpan;
  const spanLayout = useSpanMode ? computeSpanLayout(order, ids, tailKey, tailAt, maxColumns, customSpans, hasGhostRow) : null;

  // Displayed 12-track spans in fill mode so the first resize step starts from each card's exact rendered width.
  const fillSpans12 = !useSpanMode ? baseSpansFromFill(ids.length, maxColumns, tailKey !== null, tailAt) : null;
  const fillSpanById = fillSpans12
    ? new Map(order.map((id, idx) => [id, fillSpans12[idx] ?? baseSpan]))
    : null;

  const gridClass = spanLayout ? spanLayout.gridClass : fill.grid;
  const dataFill = spanLayout ? spanLayout.dataFill : groupFillWord(fill.wide);
  const cellSpanOf = (id: string, i: number) => (spanLayout ? spanLayout.cellSpanOf(id) : fill.cellSpan(i));
  const cellCornersOf = (place: number, i: number) => (spanLayout ? spanLayout.cellCornersOf(place) : fill.cellCorners(i));
  const tailSpanClass = spanLayout ? spanLayout.tailSpanClass : fill.tailSpan;
  const resolvedTailCorners = spanLayout ? spanLayout.tailCorners : fill.tailCorners;
  const cornerWordOf = (place: number) => (spanLayout ? spanLayout.cornerWordOf(place) : pieceCorners(place));
  const rowOf = spanLayout ? spanLayout.rowOf : fill.rowOf;
  const colSpanOf = (id: string) => (spanLayout ? spanLayout.colSpanOf(id) : (fillSpanById?.get(id) ?? baseSpan));
  const rowSpanOf = (id: string): 1 | 2 => (spanLayout ? spanLayout.rowSpanOf(id) : 1);
  const ghostRowCorners =
    !held && order.length > 0
      ? cn('rounded-ss-small rounded-se-small rounded-es-card rounded-ee-card', morph && ACC_STATUS_MORPH)
      : cn('rounded-card', morph && ACC_STATUS_MORPH);

  const tailClusterValue =
    (useSpanMode || hasGhostRow) && cluster ? { ...cluster, tailCorners: held ? undefined : resolvedTailCorners, morph } : null;

  // Semantic layout signature independent of viewport width so responsive column count changes never fight window resize.
  const layoutSig = order.map((id) => `${id}:${colSpanOf(id)}:${rowSpanOf(id)}`).join('|');

  // The tail's float takes the copy made at the lift, whose own morph rounds its corners to the card corner.
  const ghostKey = ghost?.id ?? null;
  const tailGhost = ghostKey !== null && ghostKey === tailKey;
  useLayoutEffect(() => {
    if (!tailGhost) return;
    const copy = lifted.current;
    if (!copy || !ghostEl.current) return;
    ghostEl.current.replaceChildren(copy.root);
    if (!reduce) copy.lift(ACC_LIFT.duration, ACC_LIFT.easing);
  }, [ghostKey, tailGhost, reduce]);
  // The drop: the tail's card takes its landing corners from the cluster a render after the cells (`syncGrid`), so its
  // float's corners go to them once they are there, over what is left of the 200ms landing.
  const wasHeld = useRef(false);
  const tailLanding = useRef(false);
  useLayoutEffect(() => {
    const was = wasHeld.current;
    wasHeld.current = held;
    if (was && !held && tailGhost && !reduce) tailLanding.current = true;
  }, [held, tailGhost, reduce]);
  const tailCorners = cluster?.tailCorners;
  useLayoutEffect(() => {
    if (!tailLanding.current || held || (cluster && tailCorners === undefined)) return;
    tailLanding.current = false;
    lifted.current?.land(ACC_LAND.duration, ACC_LAND.easing);
  }, [held, cluster, tailCorners]);

  const gripOf = (id: string, label: string, source: boolean) => {
    const { 'aria-pressed': _pressed, ...grip } = handleProps(id, {
      onPointerDown: (event: React.PointerEvent<HTMLElement>) => {
        if (event.button === 0 && event.pointerType !== 'touch') dismissTooltip();
      },
    });
    return (
      <HeaderIconButton
        id={`${id}-move`}
        icon={<GripIcon />}
        label={accStatusMove(label)}
        tooltip={ACC_STATUS_MOVE_TIP}
        pressed={source}
        aria-describedby={hintId}
        data-acc-status-grip=""
        data-sdk-part={`${METRIC_GRID_PATTERN}-grip`}
        className={REORDER_GRIP}
        {...grip}
      />
    );
  };

  const ghostItem = ghost ? byId.get(ghost.id) : undefined;
  return (
    <>
      <div className="min-w-0">
        <div ref={heightShellRef} data-grid-height-shell="" className="min-w-0">
          <ul
            ref={gridEl}
            {...ripple.container}
            className={cn('relative', gridClass, dragging && 'select-none', className)}
            data-sdk-pattern={METRIC_GRID_PATTERN}
            data-sdk-fill={dataFill}
            data-acc-status-grid=""
            data-acc-status-group=""
            data-acc-editing={editing || undefined}
            data-acc-dragging={dragging || undefined}
            data-acc-held={held || undefined}
          >
            {order.map((id, place) => {
              const source = dragId === id;
              if (tail && id === tail.id) {
                const tailInner = <StatusTailGripContext.Provider value={gripOf(id, tail.label, source)}>{tail.card}</StatusTailGripContext.Provider>;
                return (
                  // The cluster's closing card: last, across the last row's empty slots; moved, at its width
                  // where it went. Its corners come from the cluster, its grip from here.
                  <li
                    key={id}
                    {...itemProps(id, {
                      ...ripple.item(place),
                      className: cn(METRIC_GRID_ITEM, tailSpanClass, source && 'opacity-0', dragging && 'pointer-events-none'),
                      'data-acc-status-tail': '',
                      'data-acc-drag-source': source || undefined,
                      'data-sdk-part': `${METRIC_GRID_PATTERN}-tail`,
                      'data-sdk-corners': cornerWordOf(place),
                    })}
                  >
                    {tailClusterValue ? <StatusClusterContext.Provider value={tailClusterValue}>{tailInner}</StatusClusterContext.Provider> : tailInner}
                  </li>
                );
              }
              const item = byId.get(id)!;
              const i = ids.indexOf(id);
              return (
                <li
                  key={id}
                  {...itemProps(id, {
                    ...ripple.item(place),
                    // While one card is dragged its slot is empty: the card in the grid is invisible (the float is the card),
                    // and no card takes the pointer, so nothing under the float opens a hover card.
                    className: cn(METRIC_GRID_ITEM, cellSpanOf(id, i), source && 'opacity-0', dragging && 'pointer-events-none'),
                    'data-acc-status-item': id,
                    'data-acc-drag-source': source || undefined,
                    'data-sdk-part': `${METRIC_GRID_PATTERN}-cell`,
                    'data-sdk-corners': cornerWordOf(place),
                  })}
                >
                  {renderCell(item, {
                    index: i,
                    order: ids,
                    held,
                    source,
                    // Held, every cell is the card corner all round; at rest, its corners by position in the filled group.
                    corners: held ? undefined : cellCornersOf(place, i),
                    morph,
                    handle: gripOf(id, item.label, source),
                    rowOf,
                    colSpan: colSpanOf(id),
                    rowSpan: rowSpanOf(id),
                  })}
                </li>
              );
            })}
          </ul>
        </div>
        <SectionGhostRow open={hasGhostRow} gap={order.length > 0} reduce={reduce} inert={dragging}>
          {renderGhostCell ? renderGhostCell({ corners: ghostRowCorners, spanClass: 'w-full' }) : null}
        </SectionGhostRow>
      </div>
      <GridReflowMotion
        hostRef={gridEl}
        shellRef={heightShellRef}
        ids={order}
        layoutSig={layoutSig}
        dragging={dragging}
        fast={Boolean(resizing)}
        reduce={reduce}
        queryItems={queryMetricGridItems}
      />
      <span id={hintId} className="sr-only">
        {ACC_STATUS_MOVE_HINT}
      </span>
      <p ref={liveEl} role="status" className="sr-only" data-acc-status-live="" data-sdk-part={`${METRIC_GRID_PATTERN}-live`} />
      {ghost &&
        tailGhost &&
        createPortal(
          // The tail on glow 1: the copy made at the lift goes in by the layout effect.
          <div
            ref={ghostEl}
            aria-hidden
            inert
            data-acc-status-ghost=""
            data-acc-status-lift="card"
            data-sdk-part={`${METRIC_GRID_PATTERN}-ghost`}
            className={cn(REORDER_GHOST, TAIL_LIFT)}
            style={{ width: ghost.width, height: ghost.height }}
          />,
          document.body,
        )}
      {ghost &&
        ghostItem &&
        createPortal(
          <div
            ref={ghostEl}
            aria-hidden
            data-acc-status-ghost=""
            data-sdk-part={`${METRIC_GRID_PATTERN}-ghost`}
            className={REORDER_GHOST}
            style={{ width: ghost.width, height: ghost.height }}
          >
            {renderGhost(ghostItem, { index: ids.indexOf(ghost.id), order: ids, rowOf })}
          </div>,
          document.body,
        )}
    </>
  );
};
