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
 * `connected-cards`: two or more cards that read as columns of one subject are one connected group: 4px
 * seams (`ACC_GROUP_GAP`), the card corner on the group's outline, UI kit small (8px) where two cards meet. The cards
 * keep the in-page card colors.
 *
 * Reorder: a grip at the end of each card's header line on hover or focus (the host places `handle`), a mouse or pen
 * drag that lifts a compact ghost (the card's header on a float, leaning on the drag physics, kept over the group and on
 * screen) while the columns open the slot nearest the pointer, and the arrow keys, Home and End on the grip. While a card
 * is held every card shows the card corner all round (`ACC_STATUS_MORPH`); on the drop the seams form again and the ghost
 * lands in its header. Escape cancels. Touch keeps the order. Gesture sound as Key metrics. Reduced motion: no tilt, no
 * glide.
 *
 * A reorder the host makes itself glides too: the cards travel on the spring with the
 * card corner all round, the card taking the earlier place passing over, and the seams form again as they land. A
 * full-width `lead` card over the columns joins the group by the same seam and keeps its place.
 *
 * Cards a screen tall at most lift whole (`ghost="card"`, on Monitoring: "no need to
 * collapse them. They should have the same drag behavior as the key stats card"): the float is a copy of the card at its
 * size (`liftedCopyOf`), on glow 1 with the card corner, leaning and lifting on the drag physics sized by its longer
 * side, its corners going from its slot's to the card corner on the lift. It goes wherever the pointer takes it ("you
 * should also be able to freeform to drag them around"). A card whose slot changes size on a reorder grows or shrinks to
 * it on the glide's spring (`flip.size`). On the drop the card itself takes over from the float where it
 * was let go and the drop spring carries it into its slot at the release's speed (`landCard`, `dropSpring.ts`). Columns
 * that run past the screen keep the compact header, which lands in its header over 200ms.
 *
 * The board form (`form="board"`): every card of one subject on a page in one list, each
 * with a width (`item.width`: full, half, third); the cards fill rows in order and the outline stays one rectangle
 * (`board.ts`), a grip on every card, full-width ones included.
 *
 * Built on `useReorder` (preset `columns`) and the group corners; the host owns the order (`onReorder`), and a page that
 * keeps a person's order uses `useConnectedCardsOrder` (`createColumnOrder`, `acc.columns.<key>`).
 */
import React, { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { cn } from '../../../lib/utils.ts';
import { HeaderIconButton } from '../../../ui/shared/HeaderIconButton.tsx';
import { ACC_CARD_SURFACE, ACC_CARD_TITLE } from '../../../ui/shared/card.ts';
import { ACC_ELEVATION, ACC_FLOAT_SURFACE } from '../../../ui/shared/elevation.ts';
import { liftedCopyOf, type LiftedCopy } from '../../../ui/shared/dragLiftCopy.ts';
import { ACC_SPRING_MS } from '../../../ui/shared/motion.ts';
import { readPref, writePref } from '../../../ui/shared/prefStorage.ts';
import { dismissTooltip } from '../../../ui/tooltip/tooltipWarmth.ts';
import { ACC_SECTION_CARD_ROOM, SectionCardContext } from '../../../ui/shared/calm/SectionCard.tsx';
import { ACC_CARD_GAP } from '../../../ui/shared/calm/calm.ts';
import { ACC_GROUP_GAP, ACC_STATUS_MORPH, groupCornerClass, groupLeadCornerClass, type GroupLayout } from '../../../ui/shared/calm/statusGroup.ts';
import { ACC_STATUS_MOVE_HINT, ACC_STATUS_MOVE_TIP, accStatusMove, accStatusMoved } from '../../../copy/foundations.ts';
import { GROUP_CORNER_MORPH } from '../../core/groups/groupCorners.ts';
import { COLUMN_ORDER_PREFIX, ORDER_COLUMNS, createColumnOrder, mergeOrder } from '../../core/groups/columnOrder.ts';
import { SETTLE_TIMEOUT_MS } from '../../core/drag/settleDraft.ts';
import { ACC_LAND, ACC_LIFT, releaseSize, stopGlide } from '../../core/drag/dragPreview.ts';
import type { ReorderRelease } from '../../core/drag/reorder.ts';
import { DROP_STEP_S, dropOffset, dropSeconds } from '../../core/motion/dropSpring.ts';
import { createStore } from '../../core/kernel/store.ts';
import { useReorder } from '../../react/useReorder.ts';
import { GripIcon, REORDER_GHOST, REORDER_GRABBING, REORDER_GRIP, useCardFeedback, usePaintedSet } from './reorderParts.tsx';
import { BOARD_ITEM, BOARD_ROOT, boardCornerClasses, type BoardWidth } from './board.ts';

export const CONNECTED_CARDS_PATTERN = 'connected-cards';

export interface ConnectedCardItem {
  id: string;
  /** The column's name: the grip's label, the ghost's title and the announcement. */
  label: string;
  /** `form="board"`: the card's width (default full). */
  width?: BoardWidth;
}

export interface ConnectedCardCtx {
  /** The grip: the host puts it at the end of the card's header line (the element marked `data-acc-col-head`). */
  handle: React.ReactNode;
  index: number;
  /** A card is held: every card shows the card corner all round. */
  held: boolean;
  /** `frame="host"`: the corner classes and the corner morph for the host's own card frame. */
  corners: string;
}

export interface ConnectedCardsProps {
  id: string;
  /** The group's accessible name. */
  label: string;
  items: readonly ConnectedCardItem[];
  onReorder: (ids: string[]) => void;
  /** The columns, at the base width and at one breakpoint. Default: every card on one row. */
  layout?: GroupLayout;
  /** Layout only: the grid's column classes for `layout` (`grid-cols-2`, `lg:grid-cols-2`). Default: one equal column per card. */
  columnsClassName?: string;
  /** With the default columns, the narrowest a column gets before the group runs past its box (the host scrolls it). */
  minColumnWidth?: number;
  /** The cards share this many rows (CSS subgrid), so a row of one card sits on the line of the same row in the others. */
  rows?: number;
  /** `section`: the pattern draws the card (16px, an 8px room). `host`: the host's card takes `ctx.corners`. */
  frame?: 'section' | 'host';
  /** `host` (default): the host places `ctx.handle`. `corner`: the grip sits in the card's top end corner, 16px in. */
  handlePlacement?: 'host' | 'corner';
  /** Layout only: classes for the room of a `section` card (a subgrid, a flex column). */
  roomClassName?: string;
  /** Layout only: classes for each card's slot. */
  itemClassName?: string;
  renderCard: (item: ConnectedCardItem, ctx: ConnectedCardCtx) => React.ReactNode;
  /** What the lifted ghost shows (default: the column's name). */
  renderGhost?: (item: ConnectedCardItem) => React.ReactNode;
  /**
   * What a pointer drag lifts. `header` (default): the compact ghost, the card's header on a float, for columns that run
   * past the screen. `card`: the whole card, the Key metrics' way, for cards a screen tall at most.
   */
  ghost?: 'header' | 'card';
  /**
   * `columns` (default): one row of equal columns (`layout`, `columnsClassName`). `board`: every
   * card of the page's subject in one wrapping row, each at its `item.width`, the rows filled and the outline one
   * rectangle; `ctx.corners` carries the board's corners.
   */
  form?: 'columns' | 'board';
  /** The sentence the live region says after a move (default: "<name> moved to <n> of <total>"). */
  announce?: (item: ConnectedCardItem, position: number, total: number) => string;
  /** A full-width card over the columns, joined by the group's seam; it holds its place (no grip, never a drop slot). */
  lead?: (frame: { corners: string }) => React.ReactNode;
  /**
   * `group` (default): connected cards with 4px seams (`ACC_GROUP_GAP`) and inner `rounded-small` corners.
   * `separate`: independent cards spaced with the 16px card gap (`ACC_CARD_GAP`) and full `rounded-card` corners.
   */
  spacing?: 'group' | 'separate';
  /** Lets users reorder cards via drag handle and keyboard keys (default true when more than one card is shown). */
  reorderable?: boolean;
  /** Layout only: classes for the columns' grid (with a `lead`, the grid under it). */
  className?: string;
}

/** A `section` column's frame: the in-page card (surface-bright, the toned edge, the card corner, 16px on every side). */
const COLUMN_CARD = `${ACC_CARD_SURFACE} relative min-w-0 rounded-card p-4`;
/** A card that shares the group's rows: it and its room take every row as a subgrid, with no row gap of their own. */
const SUBGRID = 'row-span-full grid [grid-template-rows:subgrid] gap-y-0';
/** The ghost's frame: the lifted card (glow 1 and the raised edge), the card corner, the section card's 24px. */
const GHOST_FRAME = `${ACC_FLOAT_SURFACE} relative flex w-full min-w-0 items-center gap-2 rounded-card p-4`;
/** The section card's 24px: the frame's 16px and the room's 8px, so the ghost's header lands on the card's. */
const HEAD_INSET = 24;
/** How long a reorder that is not a drag keeps the card corner all round: the seams form as the 320ms glide lands. */
const GLIDE_HOLD_MS = ACC_SPRING_MS - GROUP_CORNER_MORPH.duration;
/** A whole card's float: glow 1 on the card corner, under the copy (the card keeps its own fill and edge). */
const CARD_LIFT = `rounded-card ${ACC_ELEVATION.float}`;
/** The id of a landing's animations. */
const LAND = 'acc-columns-land';
/**
 * The float's glow 1 (`shadow-ui-1`, `0 0 20px` in the elevation-1 ink) as a filter on the landing card: a drop shadow
 * takes the card's own corners whatever its frame, and its blur is a standard deviation, so 10px draws the same glow.
 */
const dropGlow = (percent: number) => `drop-shadow(0 0 10px color-mix(in srgb, var(--sys-color-elevation-1) ${percent}%, transparent))`;
/** A connected group's corner class at any breakpoint, and an element's four corner radii in px (logical longhands). */
const GROUP_CORNER = /(?:^|:)rounded-(?:ss|se|es|ee)-/;
const CORNER_KEYS = ['borderStartStartRadius', 'borderStartEndRadius', 'borderEndStartRadius', 'borderEndEndRadius'] as const;
const radiiPx = (el: Element) => {
  const cs = getComputedStyle(el);
  return CORNER_KEYS.map((k) => parseFloat(cs[k]) || 0);
};
/** The card in a slot: the host's card or the section frame, never the corner grip beside it. */
const cardIn = (slot: HTMLElement) =>
  [...slot.children].find((c): c is HTMLElement => c instanceof HTMLElement && !c.hasAttribute('data-acc-col-corner-grip')) ?? null;

/** The grip shows while the pointer or keyboard focus is on its card, and always while it is held. */
export const CONNECTED_CARDS_GRIP =
  'opacity-0 transition-opacity duration-short3 ease-standard group-hover/acc-col:opacity-100 group-has-[:focus-visible]/acc-col:opacity-100 motion-reduce:transition-none';

/** An order's set of cards, whatever their order. */
const setOf = (orderKey: string) => orderKey.split('|').sort().join('|');
const headIn = (el: Element) => el.querySelector<HTMLElement>('[data-acc-col-head]');

export const ConnectedCards: React.FC<ConnectedCardsProps> = ({
  id,
  label,
  items,
  onReorder,
  layout: layoutProp,
  columnsClassName,
  minColumnWidth = 0,
  rows,
  frame = 'section',
  handlePlacement = 'host',
  roomClassName,
  itemClassName,
  renderCard,
  renderGhost,
  ghost: lift = 'header',
  form = 'columns',
  spacing = 'group',
  reorderable: reorderableProp = true,
  announce: announceOf = (item, position, total) => accStatusMoved(item.label, position, total),
  lead,
  className,
}) => {
  const hintId = useId();
  const feedback = useCardFeedback();
  const byId = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const gridEl = useRef<HTMLDivElement | null>(null);
  const ghostEl = useRef<HTMLDivElement | null>(null);
  const liveEl = useRef<HTMLParagraphElement | null>(null);
  const [ghost, setGhost] = useState<{ id: string; width: number; height: number } | null>(null);
  const latest = useRef({ byId, announceOf, lift });
  useLayoutEffect(() => {
    latest.current = { byId, announceOf, lift };
  });
  /** A `card` lift's copy of the card, made at the lift (before the cards take the card corner). */
  const lifted = useRef<LiftedCopy | null>(null);
  /** The cards landing now (`landCard`), each with what ends its landing at once, the card at rest in its slot. */
  const [landings] = useState(() => new Map<string, () => void>());
  const stopLandings = (key?: string) => {
    for (const [k, stop] of [...landings]) if (key === undefined || k === key) stop();
  };
  const say = (m: { key: string; position: number; total: number }) => {
    const item = latest.current.byId.get(m.key);
    return item ? latest.current.announceOf(item, m.position, m.total) : '';
  };
  const itemEl = (key: string) => gridEl.current?.querySelector<HTMLElement>(`[data-acc-col="${CSS.escape(key)}"]`) ?? null;
  /** Where a column's header sits on screen: the ghost starts there and lands there. */
  const headOf = (key: string, el = itemEl(key)) => {
    if (!el) return null;
    const card = el.getBoundingClientRect();
    const head = headIn(el)?.getBoundingClientRect();
    return new DOMRect(card.left, head ? head.top - HEAD_INSET : card.top, card.width, 0);
  };
  /** A whole card's slot as laid out, without the glide a move may have put on it (offsets ignore transforms). */
  const slotOf = (el: HTMLElement) => {
    const grid = gridEl.current?.getBoundingClientRect();
    return grid ? new DOMRect(grid.left + el.offsetLeft, grid.top + el.offsetTop, el.offsetWidth, el.offsetHeight) : null;
  };

  /**
   * A card lifted whole lands itself (Design spec: "make it very fluid and very smooth"). Where the
   * float was let go the card takes over, at the float's place, size, lean and glow, and the drop spring carries it into
   * its slot at the release's speed: its width and height laid out at every step (no stretching), its lean, lift and glow
   * settling and its corners forming the group's seams on the way. One card the whole way: nothing fades through it. It
   * flies `fixed`, so no clipping box cuts it wherever it was let go, while its slot keeps its place in the row.
   */
  const landCard = (key: string, held: ReorderRelease) => {
    const float = ghostEl.current;
    const slot = itemEl(key);
    const card = slot ? cardIn(slot) : null;
    const grid = gridEl.current;
    lifted.current = null;
    if (feedback.reducedMotion() || !float || !slot || !card || !grid || typeof card.animate !== 'function') return;
    stopLandings(key);
    // The glides the drag left on the hidden card end: it rests in its slot, at its place and size.
    stopGlide(slot);
    slot.style.removeProperty('position');
    slot.style.removeProperty('z-index');
    releaseSize(slot, card);
    const g = grid.getBoundingClientRect();
    const rx = g.left + slot.offsetLeft + card.offsetLeft;
    const ry = g.top + slot.offsetTop + card.offsetTop;
    const rw = card.offsetWidth;
    const rh = card.offsetHeight;
    const dx = held.x - rx;
    const dy = held.y - ry;
    const dw = held.width - rw;
    const dh = held.height - rh;
    const seconds = dropSeconds([
      [dx, held.vx],
      [dy, held.vy],
      [dw, 0],
      [dh, 0],
    ]);
    const n = Math.max(2, Math.round(seconds / DROP_STEP_S));
    /** The drop's keyframes, each from the spring's offsets at its time (rest on the last). */
    const sample = (frame: (off: (x0: number, v0?: number) => number) => Keyframe): Keyframe[] =>
      Array.from({ length: n + 1 }, (_, i) => ({ ...frame((x0, v0 = 0) => (i === n ? 0 : dropOffset((i / n) * seconds, x0, v0))), offset: i / n }));
    // The corners have been on their way to the seams since the release: they go on with the drop, not their own morph.
    const corners = [card, ...card.querySelectorAll<HTMLElement>('*')]
      .filter((el) => [...el.classList].some((c) => GROUP_CORNER.test(c)))
      .map((el) => {
        const now = radiiPx(el);
        el.style.transition = 'none';
        return { el, now, rest: radiiPx(el) };
      });
    // The slot keeps the row's height while the card is out of it, and rises over the cards after it. It shows at once:
    // the drag's class hides it until the next commit. (An opacity animation would make it a stacking context that holds
    // the card under the cards after it.)
    slot.style.height = `${slot.offsetHeight}px`;
    slot.style.zIndex = '40';
    slot.style.setProperty('opacity', '1', 'important');
    Object.assign(card.style, { position: 'fixed', left: '0px', top: '0px', zIndex: '40', pointerEvents: 'none' });
    // The grip stays hidden as on the float (it shows on its card's hover, which the copy is outside of); at rest it takes
    // its own fade again.
    const grips = [...slot.querySelectorAll<HTMLElement>('[data-acc-col-grip-slot] > span')];
    for (const el of grips) Object.assign(el.style, { transition: 'none', opacity: '0' });
    const options = { duration: seconds * 1000, easing: 'linear', fill: 'forwards', id: LAND } as const;
    const anims = [
      card.animate(
        sample((off) => ({
          width: `${rw + off(dw)}px`,
          height: `${rh + off(dh)}px`,
          transform: `translate(${rx + off(dx, held.vx)}px, ${ry + off(dy, held.vy)}px) rotate(${off(held.rotate)}deg) scale(${1 + off(held.scale - 1)})`,
          filter: dropGlow(Math.max(0, off(100))),
        })),
        options,
      ),
      ...corners.map(({ el, now, rest }) =>
        el.animate(
          sample((off) => Object.fromEntries(CORNER_KEYS.map((k, j) => [k, `${rest[j] + off(now[j] - rest[j])}px`]))),
          options,
        ),
      ),
    ];
    float.style.visibility = 'hidden';
    const stop = () => {
      if (landings.get(key) !== stop) return;
      landings.delete(key);
      anims.forEach((a) => a.cancel());
      for (const { el } of corners) el.style.removeProperty('transition');
      for (const el of grips) for (const p of ['transition', 'opacity']) el.style.removeProperty(p);
      for (const p of ['position', 'left', 'top', 'z-index', 'pointer-events']) card.style.removeProperty(p);
      for (const p of ['height', 'z-index', 'opacity']) slot.style.removeProperty(p);
    };
    landings.set(key, stop);
    anims[0].onfinish = stop;
  };

  // A key move shows at once, as the columns always did: the cards take the new order in this render, while a host that
  // keeps the order elsewhere (the eval Compare view keeps it in the URL) catches up a few frames later. The draft
  // stands until the host's order changes (to it, or to anything else) or the settle timeout passes (review F1a issue:
  // 4 to 7 frames, 86 to 199ms, on :3054 against 1 frame on :3055).
  const hostIds = items.map((i) => i.id);
  const hostKey = hostIds.join('|');
  const [keyDraft, setKeyDraft] = useState<{ ids: string[]; from: string } | null>(null);
  if (keyDraft && keyDraft.from !== hostKey) setKeyDraft(null);
  const latestHost = useRef(hostKey);
  useEffect(() => {
    latestHost.current = hostKey;
    if (!keyDraft) return undefined;
    const t = window.setTimeout(() => setKeyDraft(null), SETTLE_TIMEOUT_MS);
    return () => window.clearTimeout(t);
  }, [keyDraft, hostKey]);
  const shownIds = keyDraft && keyDraft.from === hostKey && setOf(keyDraft.ids.join('|')) === setOf(hostKey) ? keyDraft.ids : hostIds;

  const { order, draft, itemProps, handleProps } = useReorder({
    preset: 'columns',
    value: shownIds,
    onValueChange: (ids, details) => {
      if (details.reason === 'keyboard-move') setKeyDraft({ ids, from: latestHost.current });
      onReorder(ids);
    },
    feedback,
    label: (key) => latest.current.byId.get(key)?.label,
    announce: (text) => {
      if (liveEl.current && text) liveEl.current.textContent = text;
    },
    announceDelay: 0,
    messages: { drop: say, moved: say },
    grabbingCursor: REORDER_GRABBING,
    // The slot's centre is its header's: a column can run far below the screen, its header is where the pointer is.
    measureEl: (_key, el) => headIn(el) ?? el,
    preview: {
      adopt: true,
      of: () => ghostEl.current,
      // Where the ghost starts: a column's header (`header`), or the whole card's slot (`card`, with its height).
      origin: (key, el) => (lift === 'card' ? slotOf(el) : headOf(key, el)) ?? el.getBoundingClientRect(),
      target: (key, el) => headOf(key, el),
      onRemove: () => setGhost(null),
      // The header ghost is a column wide: it stays over the group and on screen; past the group's edge the pointer runs
      // on alone. A card lifted whole goes wherever the pointer takes it, as a Key metrics card does (Design spec: // "you should also be able to freeform to drag them around ... They don't need to be bounded by the section
      // container").
      bounds:
        lift === 'card'
          ? undefined
          : () => {
              const g = gridEl.current?.getBoundingClientRect();
              if (!g) return null;
              const left = Math.max(g.left, 0);
              const top = Math.max(g.top, 0);
              return new DOMRect(left, top, Math.min(g.right, window.innerWidth) - left, Math.min(g.bottom, window.innerHeight) - top);
            },
      // A card lifted whole lands itself, a frame after the release, on the drop spring (`landCard`).
      release: lift === 'card' ? landCard : undefined,
      // The lean reads the pointer from the lift on: the slop's 6px give no kick.
      physicsFrom: 'lift',
    },
    flip: {
      // A card whose slot changes size (a row it now shares, or fills alone) grows or shrinks to it on the glide's spring,
      // laid out at every step (Design spec: "make sure the transition between the full width to the
      // smaller width is very smooth and clear"). A card still landing rests in its slot first: its slot may move.
      size: (el) => cardIn(el),
      settle: () => stopLandings(),
    },
    onDrag: (event) => {
      if (event.phase !== 'lift') return;
      const el = itemEl(event.key);
      if (latest.current.lift === 'card') {
        // The copy is made now, with its slot's corners, before every card takes the card corner.
        const card = el ? cardIn(el) : null;
        lifted.current = card ? liftedCopyOf(card) : null;
        // The copy is no part, item or handle: a census, a check or an agent bridge must not find it twice.
        const copy = lifted.current?.root;
        if (copy) for (const node of [copy, ...copy.querySelectorAll('*')]) for (const name of node.getAttributeNames()) if (name.startsWith('data-sdk-')) node.removeAttribute(name);
        const place = el ? slotOf(el) : null;
        if (place) flushSync(() => setGhost({ id: event.key, width: place.width, height: place.height }));
        return;
      }
      const head = headOf(event.key);
      if (head) flushSync(() => setGhost({ id: event.key, width: head.width, height: 0 }));
    },
  });

  const ids = order.filter((x) => byId.has(x));
  const orderKey = ids.join('|');
  const layout = layoutProp ?? { columns: Math.max(1, ids.length) };
  const holding = draft?.phase === 'moving';
  const dragId = draft?.pointer ? draft.key : null;
  const morph = usePaintedSet(ids);
  const setKey = setOf(orderKey);

  // A reorder that is not a drag (keys, a cancel, the host's own: Swap) glides every card; on the way each card shows the
  // card corner all round, and the seams form again as they land.
  const [gliding, setGliding] = useState(false);
  const [seenOrder, setSeenOrder] = useState(orderKey);
  if (seenOrder !== orderKey) {
    setSeenOrder(orderKey);
    if (!holding && !feedback.reducedMotion() && setOf(seenOrder) === setKey) setGliding(true);
  }
  useEffect(() => {
    if (!gliding) return undefined;
    const t = window.setTimeout(() => setGliding(false), GLIDE_HOLD_MS);
    return () => window.clearTimeout(t);
  }, [gliding, orderKey]);

  // A card still landing rests in its slot when the order changes: its slot may move.
  useLayoutEffect(() => {
    stopLandings();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the landings map is stable; the order is the trigger.
  }, [orderKey]);

  // A `card` lift (the Key metrics' way): the float takes the copy made at the lift, its corners going from
  // its slot's to the card corner. On the release or the cancel, once the cards have their places' corners again, the
  // copy's corners head for its landing slot's until the card takes over from it (`landCard`).
  const ghostId = ghost?.id ?? null;
  useLayoutEffect(() => {
    const copy = lifted.current;
    const holder = ghostEl.current;
    if (!ghostId || !copy || !holder) return;
    holder.replaceChildren(copy.root);
    if (!feedback.reducedMotion()) copy.lift(ACC_LIFT.duration, ACC_LIFT.easing);
  }, [ghostId, feedback]);
  const wasHolding = useRef(false);
  useLayoutEffect(() => {
    const was = wasHolding.current;
    wasHolding.current = holding;
    if (was && !holding && !feedback.reducedMotion()) lifted.current?.land(ACC_LAND.duration, ACC_LAND.easing);
  }, [holding, feedback]);
  useEffect(
    () => () => {
      for (const stop of [...landings.values()]) stop();
    },
    [landings],
  );

  const dragging = dragId !== null;
  // One card has no order to change: it draws no grip.
  const reorderable = reorderableProp && ids.length > 1;
  const ghostItem = ghost ? byId.get(ghost.id) : undefined;
  const board = form === 'board';
  const separate = spacing === 'separate';
  const boardCorners = board && !separate ? boardCornerClasses(ids.map((key) => byId.get(key)?.width ?? 'full')) : null;
  const grid = (
    <div
      ref={gridEl}
      id={id}
      role="list"
      aria-label={label}
      data-sdk-pattern={CONNECTED_CARDS_PATTERN}
      // A look per contract (`treatmentApplies`): the board, columns whose host draws each card's frame, the owner's frame.
      data-sdk-variant={separate ? 'separate' : board ? 'board' : frame === 'host' ? 'host' : undefined}
      data-acc-columns=""
      data-acc-held={holding || undefined}
      data-acc-gliding={gliding || undefined}
      className={cn('relative grid', separate ? ACC_CARD_GAP : ACC_GROUP_GAP, board ? BOARD_ROOT : columnsClassName, dragging && 'select-none', className)}
      style={{
        ...(columnsClassName || board ? {} : { gridTemplateColumns: `repeat(${Math.max(1, ids.length)}, minmax(${minColumnWidth}px, 1fr))` }),
        ...(rows ? { gridTemplateRows: `repeat(${rows}, auto)` } : {}),
      }}
    >
      {ids.map((key, i) => {
        const item = byId.get(key)!;
        const source = dragId === key;
        const rest = separate ? 'rounded-card' : boardCorners ? boardCorners[i] : groupCornerClass(i, ids.length, layout, false, !!lead);
        const corners = separate ? 'rounded-card' : cn(holding || gliding ? undefined : rest, morph && ACC_STATUS_MORPH);
        const { 'aria-pressed': _pressed, ...gripProps } = handleProps(key, {
          onPointerDown: (event: React.PointerEvent<HTMLElement>) => {
            // A card still landing rests in its slot first, where the new drag starts.
            stopLandings(key);
            if (event.button === 0 && event.pointerType !== 'touch') dismissTooltip();
          },
        });
        // The grip keeps a 20px slot on its line, the glyph's own box: the 36px button centres on it and reaches 8px past
        // it into the card's padding (the Key metrics' way).
        const handle = (
          <span data-acc-col-grip-slot="" className="relative flex size-5 shrink-0 items-center justify-center">
            <span className={cn('absolute left-1/2 top-1/2 flex -translate-x-1/2 -translate-y-1/2', !source && CONNECTED_CARDS_GRIP)}>
              <HeaderIconButton
                id={`${id}-${key}-move`}
                icon={<GripIcon />}
                label={accStatusMove(item.label)}
                tooltip={ACC_STATUS_MOVE_TIP}
                pressed={source}
                aria-describedby={hintId}
                data-acc-col-grip=""
                data-sdk-part={`${CONNECTED_CARDS_PATTERN}-grip`}
                className={REORDER_GRIP}
                {...gripProps}
              />
            </span>
          </span>
        );
        const ctx: ConnectedCardCtx = { handle: reorderable && handlePlacement === 'host' ? handle : null, index: i, held: holding, corners };
        return (
          <div
            key={key}
            {...itemProps(key, {
              role: 'listitem',
              'data-acc-col': key,
              'data-acc-drag-source': source || undefined,
              'data-sdk-part': `${CONNECTED_CARDS_PATTERN}-card`,
              'data-board-width': board ? (item.width ?? 'full') : undefined,
              className: cn('group/acc-col relative min-w-0', rows ? SUBGRID : 'flex flex-col', source && 'opacity-0', dragging && 'pointer-events-none', board && BOARD_ITEM, itemClassName),
            })}
          >
            {reorderable && handlePlacement === 'corner' && (
              <span data-acc-col-corner-grip="" className="absolute end-4 top-4 z-[1] flex">
                {handle}
              </span>
            )}
            {frame === 'section' ? (
              <div data-section-card="" data-acc-col-card="" data-sdk-part={`${CONNECTED_CARDS_PATTERN}-frame`} className={cn(COLUMN_CARD, rows ? SUBGRID : 'flex flex-1 flex-col', corners)}>
                <div className={cn(ACC_SECTION_CARD_ROOM, rows ? SUBGRID : 'flex flex-1 flex-col', roomClassName)}>
                  <SectionCardContext.Provider value={true}>{renderCard(item, ctx)}</SectionCardContext.Provider>
                </div>
              </div>
            ) : (
              renderCard(item, ctx)
            )}
          </div>
        );
      })}
    </div>
  );
  return (
    <>
      {lead ? (
        // The lead and the columns are one group: the same seam between them, and the lead's corners by its place over the
        // first row (while a column is held or the cards glide, the card corner all round).
        <div data-acc-columns-group="" className={cn('flex min-w-0 flex-col', ids.length > 0 && ACC_GROUP_GAP)}>
          <div data-acc-columns-lead="" className="flex min-w-0 flex-col">
            {lead({ corners: cn(holding || gliding ? undefined : groupLeadCornerClass(ids.length, layout), morph && ACC_STATUS_MORPH) })}
          </div>
          {grid}
        </div>
      ) : (
        grid
      )}
      <span id={hintId} hidden className="sr-only">
        {ACC_STATUS_MOVE_HINT}
      </span>
      <p ref={liveEl} role="status" className="sr-only" data-acc-columns-live="" />
      {ghost &&
        ghostItem &&
        createPortal(
          lift === 'card' ? (
            // The whole card on glow 1: the copy made at the lift goes in by the layout effect.
            <div
              ref={ghostEl}
              aria-hidden
              inert
              data-acc-columns-ghost=""
              data-acc-columns-lift="card"
              data-sdk-pattern={CONNECTED_CARDS_PATTERN}
              data-sdk-variant="lift"
              className={cn(REORDER_GHOST, CARD_LIFT)}
              style={{ width: ghost.width, height: ghost.height }}
            />
          ) : (
            <div ref={ghostEl} aria-hidden data-acc-columns-ghost="" data-sdk-part={`${CONNECTED_CARDS_PATTERN}-ghost`} className={REORDER_GHOST} style={{ width: ghost.width }}>
              <div className={GHOST_FRAME}>
                <div className="flex min-w-0 flex-1 items-center gap-2 p-2">
                  {renderGhost ? renderGhost(ghostItem) : <span className={cn('min-w-0 truncate', ACC_CARD_TITLE)}>{ghostItem.label}</span>}
                  <span className="ms-auto flex shrink-0 text-ui-on-surface">
                    <GripIcon />
                  </span>
                </div>
              </div>
            </div>
          ),
          document.body,
        )}
    </>
  );
};

const NO_IDS: readonly string[] = [];

/** The kit's preference storage, as the SDK's order storage. */
const PREF_STORAGE = { read: readPref, write: writePref };

/**
 * A person's column order, kept per page (`acc.columns.<key>`, `createColumnOrder` with `ORDER_COLUMNS`): the saved order
 * of the ids still present, then any new id where the host lists it. Changing the set never drops a saved place.
 */
export function useConnectedCardsOrder(key: string, ids: readonly string[]): [string[], (next: string[]) => void] {
  // One order per key: a host that switches its key (another comparison, another agent) reads and writes that key's
  // saved order, never the first one's (review wave2-xfamily XG-14). Building it only reads storage.
  const kit = useMemo(() => {
    const store = createStore<{ saved: string[] }>({ saved: [] });
    // The hook merges the saved order with the ids of each render itself; `ORDER_COLUMNS` has no default-order rule,
    // so the order's own `ids` are never read on a save.
    const order = createColumnOrder(
      { store },
      { key: 'saved', ids: () => NO_IDS, storage: PREF_STORAGE, storageKey: `${COLUMN_ORDER_PREFIX}${key}`, policy: ORDER_COLUMNS },
    );
    return { store, order };
  }, [key]);
  const state = useSyncExternalStore(kit.store.subscribe, kit.store.get, kit.store.get);
  // The order reads the ids of this render (the latest ref catches up after commit).
  const order = useMemo(() => mergeOrder(kit.order.saved(state), ids, ORDER_COLUMNS), [kit, state, ids]);
  const set = useCallback((next: string[]) => {
    kit.order.set(next);
  }, [kit]);
  return [order, set];
}
