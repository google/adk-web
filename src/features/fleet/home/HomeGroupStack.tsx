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
 * The one section stack of every view (first drawn for
 * Manager Home). `viewId` picks the view's layout in `viewLayoutStore` (order, hidden, folded;
 * default `manager`), and `rail` draws the magnetic `HomeTickRail` once beside it.
 * - Fold: toggles `homeGroupStores`, reserving temporary foot room (`data-home-foot-room`, `footNeedOf`) when folding
 *   near the bottom of the scroll container so the header under the pointer never jumps, trimming smoothly on scroll/resize.
 * - Reorder: the SDK reorder engine (`useReorder`, preset `homeGroups`) owns the drag (6px slop, the
 *   section cues, the header's centre past the other headers, the 48px zoom-scroller band, the 320ms glides, the 200ms
 *   landing, Escape), the keys on the grip (ArrowUp, ArrowDown, Home, End; focus stays), and the announcements. This
 *   stack adds what Home does around a drag (`onDrag`): on the lift it auto-collapses every section (`held`), fades the
 *   outgoing bodies in place over 150ms (`data-home-group-fade`), keeps the grabbed header where it was, and renders the
 *   compact `ACC_STATUS_CELL_LIFTED` header float the engine adopts; once the drop has landed it re-expands the open
 *   sections while pinning the dropped header (`pinHeader`).
 * - Direct section children under `[data-home-group-stack]` are `<section data-home-group>` elements for `HomeTickRail`,
 *   every section of the view in its order.
 * - The section on the wave band's ground (`HomeGroupSpec.ground`, Builder's own Agents; a
 *   new section is added at the bottom, where the add button is, not at the top) is a section of the stack like any other: it folds, keeps its header
 *   actions and its tick, and moves aside when another section passes it (drag and keys). It has no Move grip (the
 *   engine's `disabled`: it cannot be picked up), and the section before it ends with no foot, so the wave stands 56px
 *   under the content above. It draws the ground itself (`HomeGroup`, `WaveGround`).
 * - Leave and join (`StackMotion`): a section deleted from its header, or brought back by the
 *   toast's Undo, or added, closes or opens its room in one movement while everything under it glides
 *   (`sectionRoom.ts`, `ACC_SECTION_ROOM`); every other change of the stack (first paint, the progressive mount, a
 *   reload, a tab change, the view's Edit dialog, a remount of the stack, fold and drag) takes its layout at rest.
 */
import React, { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { cancelFrame, frame as motionFrame, useReducedMotion } from 'framer-motion';
import { cn } from '../../../lib/utils.ts';
import { ACC_STATUS_MOVE_HINT, accStatusMoved } from '../../../copy.ts';
import { dismissTooltip } from '../../../ui/tooltip/tooltipWarmth.ts';
import { ACC_EASE_STANDARD } from '../../../ui/shared/motion.ts';
import { ACC_STATUS_CELL_LIFTED } from '../../../platform/shared/calm/StatusCard.tsx';
import { REORDER_HANDLE_ATTR, REORDER_ITEM_ATTR } from '../../../sdk/core/drag/reorder.ts';
import { useReorder, type UseReorderResult } from '../../../sdk/react/useReorder.ts';
import { REORDER_GHOST, REORDER_GRABBING, useCardFeedback } from '../../../sdk/patterns/connected-cards/reorderParts.tsx';
import { HOME_GROUP_STACK_GAP, HomeGroup, HomeGroupFace, homeGroupId, type HomeGroupSpec } from '../HomeGroups.tsx';
import type { HomeGroupId } from '../../../platform/fleet/homeGroupStores.ts';
import { FLEET_VIEW_ID } from '../../../platform/views/builtinViews.ts';
import {
  setViewFolded,
  setViewOrder,
  useViewFolded,
  useViewHidden,
  useViewOrder,
} from '../../../platform/views/viewLayoutStore.ts';
import {
  forgetSectionView,
  hasSectionMotion,
  mountSectionStack,
  peekSectionLeave,
  takeSectionJoin,
  takeSectionLeave,
  unmountSectionStack,
} from '../../../platform/views/sectionMotion.ts';
import { HomeTickRail, type HomeRailStop } from './HomeTickRail.tsx';
import { RoomPlayer, captureRoom, releaseRoom, type RoomSnapshot, type RoomTargets } from './sectionRoom.ts';

/** The rail's fixed stops: none, every stop is a section of the stack, in the page's order. */
const NO_FIXED_STOPS: readonly string[] = [];

/**
 * What a stack reads on the page for its room movement: its sections and the add slot's box (`sectionRoom.ts`). Inside a
 * view's canvas, the canvas's foot holds a leaving room: the canvas clips its block overflow (the band's ground), so a
 * room held under it left the add control and the ground cut at its new foot while they glided up.
 */
const roomTargetsOf = (stack: HTMLElement): RoomTargets => {
  const viewCanvas = stack.closest<HTMLElement>('[data-view-canvas]');
  const canvas = viewCanvas ?? stack.parentElement ?? stack;
  return {
    scroller: stack.closest<HTMLElement>('[data-acc-zoom-scroller]'),
    host: stack,
    foot: viewCanvas,
    movers: () => {
      const movers = new Map<string, HTMLElement>();
      for (const el of stack.querySelectorAll<HTMLElement>(':scope > section[data-home-group]')) {
        movers.set(`s:${el.getAttribute('data-home-group')}`, el);
      }
      const slot = canvas.querySelector<HTMLElement>('[data-view-add-section]');
      const slotBox = slot?.closest<HTMLElement>('[data-add-section-host]') ?? slot;
      if (slotBox) movers.set('slot', slotBox);
      return movers;
    },
    elementOf: (id) => ([...stack.children].find((el) => el.id === homeGroupId(id)) as HTMLElement | undefined) ?? null,
  };
};

/**
 * Where a section appended to the stack's end will stand, read before it mounts (the add control
 * starts closing its old row at the press and adds the section when that glide ends, so the movement never waits for
 * the add's commit). `top`: its top in the viewport as the layout places it now (the stack at rest). `extra`: what the
 * stack grows by besides the section's own height: the stack's gap and the foot the last section's open body takes once
 * another follows it (`HomeGroup`'s `foot`, measured by putting it on for one layout read). Null with no section.
 */
export function stackJoinPlace(stack: HTMLElement): { top: number; extra: number } | null {
  const sections = stack.querySelectorAll<HTMLElement>(':scope > section[data-home-group]');
  const last = sections[sections.length - 1];
  if (!last) return null;
  const gap = Number.parseFloat(getComputedStyle(stack).rowGap) || 0;
  let foot = 0;
  const body = last.hasAttribute('data-home-group-folded') ? null : last.querySelector<HTMLElement>('[data-home-group-body-foot]');
  const footClasses = body?.getAttribute('data-home-group-body-foot')?.split(/\s+/).filter((c) => c && !body.classList.contains(c)) ?? [];
  if (body && footClasses.length > 0) {
    const before = body.offsetHeight;
    body.classList.add(...footClasses);
    foot = body.offsetHeight - before;
    body.classList.remove(...footClasses);
  }
  return { top: last.getBoundingClientRect().bottom + foot + gap, extra: foot + gap };
}

interface StackMotionProps {
  viewId: string;
  /** The sections the stack draws now, in order (the one on the band's ground among them). */
  ids: readonly string[];
  stack: React.RefObject<HTMLDivElement | null>;
  reduce: boolean;
}

/** A stack that unmounted while a section of its view was asked to move: what its page looked like, for its successor. */
interface Departing {
  at: number;
  /** The departed stack's generation: its successor plays the requests made for it. */
  gen: number;
  ids: readonly string[];
  snap: RoomSnapshot;
  scroller: HTMLElement | null;
}
const departing = new Map<string, Departing>();
/** A successor mounts in the same commit as its predecessor leaves (a state gate replaced the canvas's tree): a short window. */
const DEPARTING_MS = 1000;

const shownIdsOf = (p: StackMotionProps) => p.ids;

/**
 * The stack's room movement, as a class for the one React hook that runs before the page
 * changes: `getSnapshotBeforeUpdate` reads the page and copies a leaving section, `componentDidUpdate` plays the
 * movement on the committed page (`RoomPlayer`). A section moves only when asked (`sectionMotion.ts`), so the stack's
 * other changes stay at rest. When a state gate replaces the canvas's tree and with it the mounted stack (an add or its
 * Undo re-renders one tree), the leaving stack reads the page as it unmounts (React removes its elements after) and the
 * new one plays it as it mounts.
 */
class StackMotion extends React.Component<StackMotionProps> {
  private player = new RoomPlayer();
  /** This stack's generation (`mountSectionStack`): it plays only the requests made while it was mounted. */
  private gen = -1;
  /**
   * The stack's element, kept: React clears the stack's ref before this unmounts (it detaches refs as it walks the
   * removed tree), while the element itself stays on the page until React removes the tree's top element after.
   */
  private stackEl: HTMLElement | null = null;

  private targets(): RoomTargets | null {
    const stack = this.props.stack.current ?? this.stackEl;
    if (stack) this.stackEl = stack;
    return stack?.isConnected ? roomTargetsOf(stack) : null;
  }

  getSnapshotBeforeUpdate(prev: StackMotionProps): { snap: RoomSnapshot; joining: string[] } | null {
    const { viewId } = this.props;
    if (prev.viewId !== viewId) return null;
    const before = shownIdsOf(prev);
    const after = shownIdsOf(this.props);
    const gone = before.filter((id) => !after.includes(id));
    const come = after.filter((id) => !before.includes(id));
    if (gone.length === 0 && come.length === 0) return null;
    const leaving = gone.filter((id) => takeSectionLeave(viewId, id, this.gen));
    const joining = come.filter((id) => takeSectionJoin(viewId, id, this.gen));
    if (leaving.length === 0 && joining.length === 0) return null;
    const t = this.targets();
    if (!t) return null;
    this.player.holdAnchor(t.scroller);
    return { snap: captureRoom(t, leaving), joining };
  }

  componentDidUpdate(_prev: StackMotionProps, _state: unknown, value: { snap: RoomSnapshot; joining: string[] } | null): void {
    if (!value) return;
    const t = this.targets();
    if (t) this.player.play(t, value.snap, value.joining, this.props.reduce);
  }

  componentDidMount(): void {
    this.stackEl = this.props.stack.current;
    const { viewId } = this.props;
    this.gen = mountSectionStack(viewId);
    const was = departing.get(viewId);
    departing.delete(viewId);
    if (!was) return;
    if (performance.now() - was.at > DEPARTING_MS) {
      releaseRoom(was.snap);
      was.scroller?.style.removeProperty('overflow-anchor');
      return;
    }
    const after = shownIdsOf(this.props);
    const leaving = new Set(was.ids.filter((id) => !after.includes(id) && takeSectionLeave(viewId, id, was.gen)));
    const joining = after.filter((id) => !was.ids.includes(id) && takeSectionJoin(viewId, id, was.gen));
    const t = this.targets();
    if (!t) {
      releaseRoom(was.snap);
      was.scroller?.style.removeProperty('overflow-anchor');
      return;
    }
    this.player.holdAnchor(was.scroller, true);
    this.player.play(t, { ...was.snap, leaving: was.snap.leaving.filter((l) => leaving.has(l.id)) }, joining, this.props.reduce);
  }

  componentWillUnmount(): void {
    const { viewId } = this.props;
    const t = this.targets();
    this.player.dispose();
    unmountSectionStack(viewId);
    // Only when its view has a section asked to move: the successor (a swapped stack) plays it. Else the view is forgotten
    // once no stack of it is left (a tab change): a return counts as first seen (code review M2).
    if (!t || !hasSectionMotion(viewId)) {
      forgetSectionView(viewId);
      return;
    }
    const ids = shownIdsOf(this.props);
    const scroller = t.scroller;
    scroller?.style.setProperty('overflow-anchor', 'none');
    // No successor took it (a tab change while a request was live): scroll anchoring comes back on, and the view's
    // requests go with it.
    const gen = this.gen;
    const entry: Departing = {
      at: performance.now(),
      gen,
      ids,
      snap: captureRoom(t, ids.filter((id) => peekSectionLeave(viewId, id, gen))),
      scroller,
    };
    departing.set(viewId, entry);
    window.setTimeout(() => {
      if (departing.get(viewId) !== entry) return;
      departing.delete(viewId);
      releaseRoom(entry.snap);
      scroller?.style.removeProperty('overflow-anchor');
      forgetSectionView(viewId);
    }, DEPARTING_MS);
  }

  render(): null {
    return null;
  }
}

const EASE_STANDARD = `cubic-bezier(${ACC_EASE_STANDARD.join(', ')})`;
/** Outgoing body clone fade duration (ms) when auto-collapsing on drag start. */
const FADE_MS = 150;
/** Header pin window while sections above the dropped header re-expand (`ACC_ACCORDION` 250ms + settle frames). */
const PIN_MS = 320;
const PIN_STILL_FRAMES = 3;
const PIN_MAX_MS = 1500;
/** Padding of `ACC_STATUS_CELL_LIFTED` (`p-4` = 16px) so the lifted title aligns with the in-flow row. */
const FLOAT_PAD = 16;

interface StackFloat {
  id: HomeGroupId;
  width: number;
  height: number;
}

const rowOf = (section: HTMLElement | undefined) =>
  section?.querySelector<HTMLElement>('[data-home-group-title-row]') ?? null;

/** The float's box over a header row: the row grown by the lifted card's padding. */
const floatBoxOf = (row: DOMRect) =>
  new DOMRect(row.left - FLOAT_PAD, row.top - FLOAT_PAD, row.width + 2 * FLOAT_PAD, row.height + 2 * FLOAT_PAD);

/** The foot room a fold needs so the content under the pointer never jumps: what the settled stack would leave unfilled. */
const stackFootNeedOf = (s: HTMLElement, sections: ReadonlyMap<HomeGroupId, HTMLElement>, room: number, foldingId?: HomeGroupId) => {
  let settled = s.scrollHeight - room;
  for (const [id, el] of sections) {
    if (id !== foldingId && !el.hasAttribute('data-home-group-folded')) continue;
    settled -= el.querySelector<HTMLElement>('[data-home-group-body]')?.getBoundingClientRect().height ?? 0;
  }
  return Math.max(0, Math.ceil(s.scrollTop + s.clientHeight - settled));
};

export const HomeGroupStack: React.FC<{
  groups: readonly HomeGroupSpec[];
  mountedCount?: number;
  delayBase?: number;
  /** The view whose layout (order, hidden, folded) the stack reads and writes (`viewLayoutStore`). */
  viewId?: string;
  /** Draws the view's magnetic section rail (`HomeTickRail`) once beside the stack. */
  rail?: boolean;
}> = ({ groups, mountedCount, delayBase = 0, viewId = FLEET_VIEW_ID, rail = false }) => {
  const reduce = !!useReducedMotion();
  const hintId = useId();
  const feedback = useCardFeedback();
  const defaultIds = useMemo(() => groups.map((g) => g.id), [groups]);
  const storedOrder = useViewOrder(viewId, defaultIds);
  const foldedSet = useViewFolded(viewId);
  const hiddenSet = useViewHidden(viewId);

  /** The section a pointer holds, from the lift until its landing has settled: every section folds to its header. */
  const [dragId, setDragId] = useState<HomeGroupId | null>(null);
  const [float, setFloat] = useState<StackFloat | null>(null);
  const [room, setRoom] = useState(0);
  const [roomHost, setRoomHost] = useState<HTMLElement | null>(null);

  const folding = dragId !== null;
  const byId = useMemo(() => new Map(groups.map((g) => [g.id, g])), [groups]);
  const fullOrder = storedOrder.filter((id) => byId.has(id));
  const visibleOrder = fullOrder.filter((id) => !hiddenSet.has(id));
  const activeOrder = visibleOrder.length > 0 ? visibleOrder : fullOrder.slice(0, 1);

  const stackEl = useRef<HTMLDivElement | null>(null);
  /** The mounted sections by id (a plain map: the engine binds the same elements; nothing renders from it). */
  const [sectionEls] = useState(() => new Map<HomeGroupId, HTMLElement>());
  const [sectionRefs] = useState(() => new Map<HomeGroupId, (el: HTMLElement | null) => void>());
  const floatEl = useRef<HTMLDivElement | null>(null);
  const footEl = useRef<HTMLDivElement | null>(null);
  const liveEl = useRef<HTMLParagraphElement | null>(null);
  const footRoom = useRef(0);
  const anchor = useRef<{ id: HomeGroupId; top: number } | null>(null);
  const pinned = useRef<HomeGroupId | null>(null);
  const pinStop = useRef<(() => void) | null>(null);
  const reorderRef = useRef<UseReorderResult['reorder'] | null>(null);

  const live = useRef({ storedOrder, foldedSet, reduce, defaultIds, byId, viewId });
  useLayoutEffect(() => {
    live.current = { storedOrder, foldedSet, reduce, defaultIds, byId, viewId };
  });

  const scroller = () => stackEl.current?.closest<HTMLElement>('[data-acc-zoom-scroller]') ?? null;
  const scrollContent = () => (scroller()?.firstElementChild as HTMLElement | null) ?? null;
  /**
   * The page's end inside the view's canvas, where the rooms a fold or a drag reserves go: under the add slot (so a fold
   * near the foot never pushes the slot down first) and on the band's ground (the canvas clips the ground at its foot).
   * Unset outside a canvas: the fold's room stays at the stack's end, the drag's at the page's end.
   */
  const [pageEnd, setPageEnd] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    setPageEnd(stackEl.current?.closest<HTMLElement>('[data-view-canvas]') ?? null);
  }, []);

  const anchorOff = (off: boolean) => {
    const s = scroller();
    if (!s) return;
    if (off) s.style.overflowAnchor = 'none';
    else s.style.removeProperty('overflow-anchor');
  };

  const setFootRoom = (px: number) => {
    footRoom.current = px;
    if (footEl.current) footEl.current.style.height = px > 0 ? `${px}px` : '';
  };

  useEffect(() => {
    const s = scroller();
    const stack = stackEl.current;
    if (!s || !stack) return undefined;
    const trim = () => {
      if (footRoom.current > 0) setFootRoom(Math.min(footRoom.current, stackFootNeedOf(s, sectionEls, footRoom.current)));
    };
    s.addEventListener('scroll', trim, { passive: true });
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(trim) : null;
    ro?.observe(stack);
    return () => {
      s.removeEventListener('scroll', trim);
      ro?.disconnect();
    };
  }, [sectionEls]);

  const mergeWithHidden = (nextVisible: readonly HomeGroupId[], full: readonly HomeGroupId[]) => {
    const shownSet = new Set(nextVisible);
    let k = 0;
    return full.map((id) => (shownSet.has(id) ? (nextVisible[k++] ?? id) : id));
  };

  const labelOf = (id: string) => live.current.byId.get(id)?.label ?? id;
  const moved = (say: { key: string; position: number; total: number }) => accStatusMoved(labelOf(say.key), say.position, say.total);

  /** A stable ref per section: the engine binds the section through it, and the stack keeps it for its own reads. */
  const registerSection = (id: HomeGroupId) => {
    let ref = sectionRefs.get(id);
    if (!ref) {
      ref = (el: HTMLElement | null) => {
        if (el) sectionEls.set(id, el);
        else sectionEls.delete(id);
      };
      sectionRefs.set(id, ref);
    }
    return ref;
  };

  const toggleFold = useCallback((id: HomeGroupId) => {
    dismissTooltip();
    const fold = !live.current.foldedSet.has(id);
    const s = scroller();
    if (fold && s) setFootRoom(Math.max(footRoom.current, stackFootNeedOf(s, sectionEls, footRoom.current, id)));
    setViewFolded(live.current.viewId, id, fold);
  }, [sectionEls]);

  /** Fades visible section bodies in place over 150ms when auto-collapsing at drag start. */
  const fadeBodies = () => {
    if (live.current.reduce) return;
    const s = scroller();
    const view = s
      ? s.getBoundingClientRect()
      : { top: 0, bottom: typeof window !== 'undefined' ? window.innerHeight || 1000 : 1000 };
    for (const el of sectionEls.values()) {
      const body = el.querySelector<HTMLElement>('[data-home-group-body]');
      if (!body) continue;
      const r = body.getBoundingClientRect();
      if (r.height <= 0 || r.bottom <= view.top || r.top >= view.bottom) continue;
      const copy = body.cloneNode(true) as HTMLElement;
      copy.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id'));
      copy.removeAttribute('id');
      const top = Math.max(r.top, view.top);
      const bottom = Math.min(r.bottom, view.bottom);
      const layer = document.createElement('div');
      layer.setAttribute('aria-hidden', 'true');
      layer.setAttribute('data-home-group-fade', '');
      Object.assign(layer.style, {
        position: 'fixed',
        left: `${r.left}px`,
        top: `${top}px`,
        width: `${r.width}px`,
        height: `${bottom - top}px`,
        overflow: 'hidden',
        pointerEvents: 'none',
        zIndex: '999',
      });
      copy.style.marginTop = `${r.top - top}px`;
      layer.appendChild(copy);
      document.body.appendChild(layer);
      const fade =
        typeof layer.animate === 'function'
          ? layer.animate([{ opacity: 1 }, { opacity: 0 }], {
              duration: FADE_MS,
              easing: EASE_STANDARD,
              fill: 'forwards',
            })
          : null;
      if (fade) fade.onfinish = () => layer.remove();
      else layer.remove();
    }
  };

  /** Holds `id`'s header stationary on screen while open groups above it re-expand after drop. */
  const pinHeader = (id: HomeGroupId) => {
    pinStop.current?.();
    const s = scroller();
    const row = rowOf(sectionEls.get(id));
    if (!s || !row) {
      setRoom(0);
      setRoomHost(null);
      anchorOff(false);
      return;
    }
    const target = row.getBoundingClientRect().top;
    let start: number | null = null;
    let still = 0;
    const stop = () => {
      cancelFrame(keep);
      pinStop.current = null;
      anchorOff(false);
      setRoom(0);
      setRoomHost(null);
    };
    const keep = ({ timestamp }: { timestamp: number }) => {
      start ??= timestamp;
      const r = rowOf(sectionEls.get(id));
      const drift = r ? r.getBoundingClientRect().top - target : 0;
      if (Math.abs(drift) > 0.5) {
        s.scrollTop += drift;
        still = 0;
      } else {
        still++;
      }
      const elapsed = timestamp - start;
      if ((elapsed >= (live.current.reduce ? 0 : PIN_MS) && still >= PIN_STILL_FRAMES) || elapsed >= PIN_MAX_MS) {
        stop();
      }
    };
    motionFrame.postRender(keep, true);
    pinStop.current = stop;
  };

  /** The float's box over a section's header row as it shows now. */
  const floatBox = (id: string) => {
    const row = rowOf(sectionEls.get(id))?.getBoundingClientRect();
    return row && row.width > 0 ? floatBoxOf(row) : null;
  };

  /** The lift: fold every section to its header, keep the grabbed header where it was, and render the float. */
  const lift = (id: HomeGroupId) => {
    anchorOff(true);
    pinStop.current?.();
    const section = sectionEls.get(id);
    const box = floatBox(id);
    fadeBodies();
    // Where every section shows before the fold, so the headers glide up to their folded places.
    const first = reorderRef.current?.measure() ?? null;
    anchor.current = section ? { id, top: section.getBoundingClientRect().top } : null;
    flushSync(() => {
      const sc = scroller();
      const need = sc && sc.scrollTop > 0 ? sc.clientHeight : 0;
      setRoom(need);
      setRoomHost(need > 0 ? (pageEnd ?? scrollContent()) : null);
      setDragId(id);
      if (box) setFloat({ id, width: box.width, height: box.height });
    });
    // After the engine has measured its slots on the folded stack (the rest of this press), the headers glide.
    if (first) {
      queueMicrotask(() => {
        reorderRef.current?.expect(first);
        reorderRef.current?.layout();
      });
    }
  };

  // The fold moved the sections: put the grabbed header back where it was, before the engine's glide reads the page.
  useLayoutEffect(() => {
    const held = anchor.current;
    anchor.current = null;
    const s = scroller();
    if (!held || !s) return;
    const now = sectionEls.get(held.id)?.getBoundingClientRect().top;
    if (now !== undefined) s.scrollTop += now - held.top;
  });

  const { order, reorder, itemProps, handleProps } = useReorder({
    preset: 'homeGroups',
    // The other headers are read where they sit in the draft, each frame, as the stack always did.
    measure: 'live',
    value: activeOrder,
    onValueChange: (next, details) => {
      if (details.source === 'keyboard') {
        anchorOff(true);
        requestAnimationFrame(() => anchorOff(false));
      }
      setViewOrder(live.current.viewId, mergeWithHidden(next, live.current.storedOrder), live.current.defaultIds);
    },
    feedback,
    label: labelOf,
    announce: (text) => {
      if (liveEl.current) liveEl.current.textContent = text;
    },
    // Key moves are read at once, as the stack always did; a drop says where the section went.
    announceDelay: 0,
    messages: { drop: moved, moved },
    grabbingCursor: REORDER_GRABBING,
    autoScroll: { scroller: () => scroller() },
    preview: {
      adopt: true,
      of: () => floatEl.current,
      origin: (key) => floatBox(key) ?? new DOMRect(),
      target: (key) => floatBox(key),
      onRemove: () => setFloat(null),
    },
    // Gliders stack over the sections at rest, the farthest over the rest; the section on the band's ground stays under
    // them all (`!z-0` in `HomeGroup`), so a section that passes it never slips under its ground.
    flip: { stack: 'later-over' },
    // The section on the band's ground has no grip: it is never picked up, and it moves aside for the others.
    disabled: (key) => live.current.byId.get(key)?.ground !== undefined,
    onDrag: (event) => {
      if (event.phase === 'lift') lift(event.key);
      else if (event.phase === 'settled') setDragId(null);
    },
  });
  useLayoutEffect(() => {
    reorderRef.current = reorder;
  }, [reorder]);

  // Once a drop or a cancel has landed and settled, the open sections re-expand while the dropped header holds still.
  useLayoutEffect(() => {
    if (dragId) {
      pinned.current = dragId;
      return;
    }
    const id = pinned.current;
    pinned.current = null;
    if (id) pinHeader(id);
  });

  // The engine's marks on each section and its grip, so `checkPattern('reorder')`, a census and an agent bridge find them.
  useLayoutEffect(() => {
    for (const [id, el] of sectionEls) {
      if (el.getAttribute(REORDER_ITEM_ATTR) !== id) el.setAttribute(REORDER_ITEM_ATTR, id);
      const grip = el.querySelector('[data-home-group-grip]');
      if (grip && grip.getAttribute(REORDER_HANDLE_ATTR) !== id) grip.setAttribute(REORDER_HANDLE_ATTR, id);
    }
  });

  useEffect(
    () => () => {
      pinStop.current?.();
      document.querySelectorAll('[data-home-group-fade]').forEach((n) => n.remove());
    },
    [],
  );

  const shownOrder = useMemo(() => order.filter((id) => byId.has(id)), [order, byId]);
  const plannedStops = useMemo<readonly HomeRailStop[]>(
    () => shownOrder.map((id) => ({ id: homeGroupId(id), label: byId.get(id)!.label })),
    [shownOrder, byId],
  );
  const limit = mountedCount ?? shownOrder.length;
  const orderedIds = folding ? shownOrder : shownOrder.slice(0, limit);
  const floatSpec = float ? byId.get(float.id) : undefined;

  return (
    <>
      <div
        ref={stackEl}
        data-home-group-stack=""
        data-home-dragging={folding || undefined}
        className={cn(
          'relative flex flex-col',
          HOME_GROUP_STACK_GAP,
          folding && 'pointer-events-none select-none',
          // No section mounted yet: the stack takes no room and no gap.
          orderedIds.length === 0 && 'hidden',
        )}
      >
        {orderedIds.map((id, i) => {
          const spec = byId.get(id)!;
          const { onKeyDown } = handleProps(id) as { onKeyDown: (e: React.KeyboardEvent<HTMLButtonElement>) => void };
          const next = orderedIds[i + 1];
          return (
            <HomeGroup
              key={id}
              spec={spec}
              delay={delayBase + i}
              folded={foldedSet.has(id)}
              held={folding}
              // Open bodies take the stack's foot, but not the last one, and not the one before the band's ground: the
              // ground's section keeps the room over its wave itself.
              foot={next !== undefined && byId.get(next)?.ground === undefined}
              bodyFootClassName={spec.bodyFootClassName}
              digest={spec.digest}
              onToggleFold={toggleFold}
              dragHidden={dragId === id}
              sectionRef={itemProps(id, { ref: registerSection(id) }).ref}
              gripProps={
                spec.ground !== undefined
                  ? undefined
                  : {
                      describedBy: hintId,
                      pressed: dragId === id,
                      onPointerDown: (e) => {
                        if (e.button !== 0) return;
                        dismissTooltip();
                        if (reorder.pointerdown(e.nativeEvent, id, e.currentTarget)) e.preventDefault();
                      },
                      onKeyDown,
                    }
              }
            />
          );
        })}
        {!pageEnd && <div ref={footEl} aria-hidden data-home-foot-room="" className="-mt-6" />}
      </div>
      {pageEnd && createPortal(<div ref={footEl} aria-hidden data-home-foot-room="" />, pageEnd)}
      {room > 0 &&
        (roomHost ? (
          createPortal(<div aria-hidden data-home-drag-room="" style={{ height: room }} />, roomHost)
        ) : (
          <div aria-hidden data-home-drag-room="" style={{ height: room }} />
        ))}
      <span id={hintId} className="sr-only">
        {ACC_STATUS_MOVE_HINT}
      </span>
      <p ref={liveEl} role="status" className="sr-only" data-home-group-live="" />
      <StackMotion viewId={viewId} ids={orderedIds} stack={stackEl} reduce={reduce} />
      {rail && <HomeTickRail fixed={NO_FIXED_STOPS} planned={plannedStops} />}
      {float &&
        floatSpec &&
        createPortal(
          <div
            ref={floatEl}
            data-home-group-float=""
            data-home-group-ghost=""
            className={REORDER_GHOST}
            style={{ width: float.width, height: float.height }}
          >
            <div className={cn(ACC_STATUS_CELL_LIFTED, 'items-center')}>
              <HomeGroupFace spec={floatSpec} folded={foldedSet.has(float.id)} />
            </div>
          </div>,
          document.body,
        )}
    </>
  );
};

