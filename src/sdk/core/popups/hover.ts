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

// ACC's hover rules for every popup a resting pointer opens (tooltips, hover cards, hover menus), framework-free. The
// kit's owners (`ui/shared/calm/hover.ts`, `hoverCard.tsx`, `ui/tooltip/`) hold the same rules today; the migration
// lanes move them here.
//
//   OPEN     the pointer arrives and the surface is there at once, in its final state (no rest, no fade in).
//   ONE      one hover surface shows on the page at a time: opening one takes the one before down in the same frame.
//   GLIDE    while one shows, or within 320ms of one leaving, the next glides from where the last one showed (120ms,
//            translate only) when the two are neighbours.
//   GRACE    leaving waits 100ms (a hover card), so crossing onto the card is not leaving. A plain tooltip has no
//            grace and no bridge: it leaves in the same frame as the pointer leaves its trigger.
//   BRIDGE   the corridor from the trigger's facing edge to the popup: a pointer inside it is crossing over, so the
//            popup stays (a hover card; a tooltip only with the `hoverable` option, WCAG 1.4.13). Outside it, the
//            strip beside the trigger included, the popup goes.
//   GONE     a scroll or a resize takes it down at once and the slot goes cold; after a scroll nothing opens until the
//            pointer really moves.

import { now, prefersReducedMotion } from '../kernel/env.ts';

/** ACC's hover timing in ms (Design spec: fade and glide faster; the 100ms grace stays for WCAG 1.4.13). */
export const ACC_HOVER_TIMING = {
  /** Leaving a hover card waits this long. */
  grace: 100,
  /** The fade when the pointer left. */
  exit: 100,
  /** The glide from the last surface's place to the next one's. */
  glide: 120,
  /** The slot stays warm this long after a surface leaves. */
  warm: 320,
  /** A glide origin is for the surface opening now: older than this, it belongs to nothing. */
  travelFresh: 250,
} as const;

/** The Design Layer's reveal curve, for the glide and the fade. */
export const ACC_HOVER_EASE = 'cubic-bezier(0.22, 1, 0.36, 1)';

/** Enough of a `DOMRect` to measure with, in viewport px. */
export interface HoverRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** The edges a surface keeps on its anchor, so the glide moves those. */
export interface HoverEdge {
  x: 'start' | 'end' | 'center';
  y: 'top' | 'bottom' | 'center';
}

/** Why the slot let a surface go without its host asking. */
export type HoverSlotReason = 'handoff' | 'scroll';

interface Holder {
  token: symbol;
  dismiss(reason: HoverSlotReason): void;
  /** The surface on screen, for the glide origin, inner-control checks, and scrolling inside it. */
  el(): HTMLElement | null;
  /**
   * The element the surface hangs from (a cell, a card, a trigger). Used when a scroll takes the surface down so the
   * next real pointer move inside it can reopen the surface (S3-04). Never exempts triggers on the page from the
   * single-hover-surface invariant.
   */
  anchor?(): Element | null;
  /**
   * Shows the surface again for the same target. A scroll that takes it down keeps this as the anchor's pending arrival,
   * so the pointer's next real move inside the anchor brings it back (review wave3-sweep S3-04: a scroll that lands
   * after the pointer arrived must not leave the card closed while the pointer moves inside its cell).
   */
  reopen?(): void;
}

interface HoverRealm {
  holder: Holder | null;
  /** Immediate teardown for a recently released surface that is still in its exit fade. */
  fading: { token: symbol; hide: () => void } | null;
  lastRect: HoverRect | null;
  warmUntil: number;
  installed: boolean;
  lastX: number;
  lastY: number;
  quietAt: { x: number; y: number } | null;
  pending: { el: Element; run: () => void } | null;
}

const realm = ((globalThis as Record<symbol, unknown>)[Symbol.for('acc.sdk.hover@1')] ??= {
  holder: null,
  fading: null,
  lastRect: null,
  warmUntil: 0,
  installed: false,
  lastX: Number.NaN,
  lastY: Number.NaN,
  quietAt: null,
  pending: null,
}) as HoverRealm;

const rectOf = (el: Element): HoverRect => {
  const r = el.getBoundingClientRect();
  return { left: r.left, top: r.top, width: r.width, height: r.height };
};
const shownRect = (el: HTMLElement | null | undefined): HoverRect | null => {
  if (!el?.isConnected) return null;
  const r = rectOf(el);
  return r.width > 0 && r.height > 0 ? r : null;
};

function clearFading(exceptToken?: symbol) {
  const fading = realm.fading;
  if (!fading || fading.token === exceptToken) return;
  realm.fading = null;
  fading.hide();
}

function goCold() {
  realm.lastRect = null;
  realm.warmUntil = 0;
  clearFading();
  const holder = realm.holder;
  realm.holder = null;
  holder?.dismiss('scroll');
}

/**
 * Starts the page listeners the hover rules need: a scroll ends the hover surface and makes hover quiet until the
 * pointer moves; a resize ends it too. Idempotent and lazy: nothing listens at import time.
 */
export function installHover(): void {
  if (realm.installed || typeof window === 'undefined') return;
  realm.installed = true;
  window.addEventListener(
    'pointermove',
    (event) => {
      if (event.pointerType === 'touch') return;
      realm.lastX = event.clientX;
      realm.lastY = event.clientY;
      const quiet = realm.quietAt;
      if (!quiet) return;
      // The move Chrome sends once a scroll settles keeps the position: only a change is the person pointing again.
      if (Number.isFinite(quiet.x) && Math.abs(event.clientX - quiet.x) < 1 && Math.abs(event.clientY - quiet.y) < 1) return;
      realm.quietAt = null;
      const held = realm.pending;
      realm.pending = null;
      if (held && held.el.isConnected && event.target instanceof Node && held.el.contains(event.target)) held.run();
    },
    { capture: true, passive: true },
  );
  window.addEventListener(
    'scroll',
    (event) => {
      realm.quietAt = { x: realm.lastX, y: realm.lastY };
      // A kept arrival stays through the rest of the scroll: it runs only on a real move that lands inside its element,
      // and a host whose element the pointer leaves drops it (`cancelPointerWait`).
      // Scrolling inside the surface itself (a long card) keeps it.
      const holder = realm.holder;
      const el = holder?.el();
      if (el && event.target instanceof Node && el.contains(event.target)) return;
      if (!holder) return;
      goCold();
      // Taken down under a resting pointer: the next real move inside its anchor shows it again (S3-04).
      const anchor = holder.anchor?.();
      if (holder.reopen && anchor?.isConnected) realm.pending = { el: anchor, run: holder.reopen };
    },
    { capture: true, passive: true },
  );
  window.addEventListener('resize', () => {
    if (realm.holder) goCold();
  });
}

/** True from a scroll or popup close until the pointer next moves: a pointer's arrival then waits (`whenPointerMoves`). */
export const isHoverQuiet = (): boolean => realm.quietAt !== null;

/** Quiets hover until the pointer moves (e.g. when a dropdown closes and uncovers another trigger under a resting pointer). */
export function quietHover(): void {
  installHover();
  if (Number.isFinite(realm.lastX) && Number.isFinite(realm.lastY)) {
    realm.quietAt = { x: realm.lastX, y: realm.lastY };
  }
  if (realm.holder) goCold();
}

/** Keeps a pointer's arrival on `el` until the pointer moves onto it; the latest arrival replaces any earlier one. */
export function whenPointerMoves(el: Element, run: () => void): void {
  installHover();
  realm.pending = { el, run };
}

/** Drops a kept arrival: any, or only `el`'s. */
export function cancelPointerWait(el?: Element | null): void {
  if (!el || realm.pending?.el === el) realm.pending = null;
}

/**
 * Whether `node` sits inside the portaled hover surface currently on screen (`holder.el()`).
 * A tooltip on an icon-only control mounted inside an open interactive hover dialog keeps that dialog open so the
 * control remains reachable. A trigger on the page — even inside the open surface's own anchor/trigger container
 * (such as a Key metrics card's footer rows, drag grip, sparkline, or truncated label) — is NEVER exempt: it claims
 * the page's one hover slot and takes the open hover card down in the same frame.
 */
export function holdsHoverTarget(node: Node | null | undefined): boolean {
  const holder = realm.holder;
  if (!node || !holder) return false;
  return !!holder.el()?.contains(node);
}

/** Selectors covering every hoverable surface (tooltips and hover cards) across the kit and SDK. */
export const HOVER_SURFACE_SELECTOR =
  '[role="tooltip"], [data-acc-hover-surface], [data-sdk-preset="hovercard"], [data-fleet-hovercard], [data-acc-status-hovercard]';

const isVisibleSurface = (el: HTMLElement): boolean => {
  if (!el.isConnected) return false;
  if (el.hasAttribute('data-acc-hover-gone')) return false;
  const state = el.getAttribute('data-state');
  if (state === 'closing' || state === 'closed') return false;
  if (el.closest('[inert]')) return false;
  if (el.style.visibility === 'hidden' || el.style.display === 'none' || el.style.opacity === '0') return false;
  const view = el.ownerDocument.defaultView;
  for (let node: Element | null = el; node; node = node.parentElement) {
    const cs = view?.getComputedStyle?.(node);
    if (cs && (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0')) return false;
  }
  return true;
};

/**
 * Every visible hover surface currently on screen in `doc` (tooltips and hover cards), deduplicated when an outer
 * portal frame wraps an inner surface marker.
 */
export function activeHoverSurfaces(doc: Document = document): HTMLElement[] {
  const visible = [...doc.querySelectorAll<HTMLElement>(HOVER_SURFACE_SELECTOR)].filter(isVisibleSurface);
  return visible.filter((el) => !visible.some((other) => other !== el && other.contains(el)));
}

const isTooltipOwnedByCard = (tip: HTMLElement, cards: readonly HTMLElement[], doc: Document): boolean => {
  if (tip.getAttribute('role') !== 'tooltip') return false;
  if (cards.some((card) => card.contains(tip))) return true;
  if (!tip.id) return false;
  const triggers = [...doc.querySelectorAll('[aria-describedby]')].filter((el) =>
    (el.getAttribute('aria-describedby') ?? '').split(/\s+/).includes(tip.id),
  );
  return triggers.length > 0 && triggers.every((trigger) => cards.some((card) => card.contains(trigger)));
};

const describeSurface = (el: HTMLElement): string => {
  const role = el.getAttribute('role') ?? (el.hasAttribute('data-acc-status-hovercard') ? 'status-hovercard' : 'hovercard');
  const text = (el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 60);
  return `${role}${el.id ? `#${el.id}` : ''}(${JSON.stringify(text)})`;
};

/**
 * Enforces the one-hover-surface rule: returns a non-empty fault list when two or more page-level hover
 * surfaces (tooltips or hover cards) are visible at the same time. A tooltip owned by a control inside an open
 * interactive hover card is permitted so that control stays reachable.
 */
export function hoverExclusivityFaults(doc: Document = document): string[] {
  const surfaces = activeHoverSurfaces(doc);
  if (surfaces.length <= 1) return [];
  const cards = surfaces.filter((el) => el.getAttribute('role') !== 'tooltip');
  const competing = surfaces.filter((el) => !isTooltipOwnedByCard(el, cards, doc));
  if (competing.length <= 1) return [];
  return [`[one hover surface] ${competing.length} hover surfaces visible simultaneously: ${competing.map(describeSurface).join(' + ')}`];
}

/** Whether the slot is warm: a surface shows, or one left less than 320ms ago. */
export const isHoverWarm = (): boolean => realm.holder !== null || now() < realm.warmUntil;

/**
 * Takes the page's one hover slot for `token`. Any surface currently fading out is hidden in the same frame, the
 * surface on screen is measured first, and another holder is told to let go (`handoff`). Returns where the last
 * surface showed when the slot was warm: the glide origin.
 */
export function claimHover(token: symbol, holder: Omit<Holder, 'token'>): HoverRect | null {
  installHover();
  clearFading(token);
  const warm = isHoverWarm();
  const previous = realm.holder;
  const shown = shownRect(previous?.el());
  if (shown) realm.lastRect = shown;
  realm.holder = { token, ...holder };
  if (previous && previous.token !== token) previous.dismiss('handoff');
  return warm && previous?.token !== token ? realm.lastRect : null;
}

/**
 * The host let go (the pointer left, Escape, a press): the slot stays warm for the next surface.
 * Pass `onSuperseded` when the leaving surface plays a fade exit so any new hover claim hides it immediately.
 */
export function releaseHover(token: symbol, onSuperseded?: () => void): void {
  if (realm.holder?.token !== token) return;
  const shown = shownRect(realm.holder.el());
  if (shown) realm.lastRect = shown;
  realm.warmUntil = now() + ACC_HOVER_TIMING.warm;
  realm.holder = null;
  realm.fading = onSuperseded ? { token, hide: onSuperseded } : null;
}

/** The host left the page: forget it, without warming the slot. */
export function forgetHover(token: symbol): void {
  if (realm.holder?.token === token) realm.holder = null;
  if (realm.fading?.token === token) realm.fading = null;
}

/** For tests: a cold, empty slot with nothing waiting (the listeners stay). */
export function resetHoverForTests(): void {
  realm.holder = null;
  realm.fading = null;
  realm.lastRect = null;
  realm.warmUntil = 0;
  realm.quietAt = null;
  realm.pending = null;
  realm.lastX = Number.NaN;
  realm.lastY = Number.NaN;
}

// ── The bridge ──────────────────────────────────────────────────────────────────────────────────────────────────

type Point = { x: number; y: number };

const corners = (r: HoverRect): Point[] => [
  { x: r.left, y: r.top },
  { x: r.left + r.width, y: r.top },
  { x: r.left + r.width, y: r.top + r.height },
  { x: r.left, y: r.top + r.height },
];

const cross = (o: Point, a: Point, b: Point) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

/** The convex hull of some points, counter-clockwise in screen coordinates (monotone chain). */
function hull(points: Point[]): Point[] {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  if (sorted.length < 3) return sorted;
  const lower: Point[] = [];
  for (const p of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2] as Point, lower[lower.length - 1] as Point, p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper: Point[] = [];
  for (const p of [...sorted].reverse()) {
    while (upper.length >= 2 && cross(upper[upper.length - 2] as Point, upper[upper.length - 1] as Point, p) <= 0) upper.pop();
    upper.push(p);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

/**
 * The trigger's edge that faces the popup, as two points `slop` px inside the trigger (a leave reports the first point
 * past the edge), or null when the two overlap and no edge faces the other.
 */
function facingEdge(trigger: HoverRect, popup: HoverRect, slop: number): Point[] | null {
  const right = trigger.left + trigger.width;
  const bottom = trigger.top + trigger.height;
  const across = (y: number): Point[] => [
    { x: trigger.left - slop, y },
    { x: right + slop, y },
  ];
  const down = (x: number): Point[] => [
    { x, y: trigger.top - slop },
    { x, y: bottom + slop },
  ];
  if (popup.top >= bottom - slop) return across(bottom - slop);
  if (popup.top + popup.height <= trigger.top + slop) return across(trigger.top + slop);
  if (popup.left >= right - slop) return down(right - slop);
  if (popup.left + popup.width <= trigger.left + slop) return down(trigger.left + slop);
  return null;
}

/**
 * Whether a point lies in the bridge from a trigger to its popup: the corridor from the trigger's edge that faces the
 * popup to the popup itself (grown by `slop` px). A pointer there is crossing over; anywhere else, the strip beside the
 * trigger included, it is leaving. When the two overlap, the bridge is the convex hull of both.
 */
export function insideBridge(point: Point, trigger: HoverRect, popup: HoverRect, slop = 1): boolean {
  const grow = (r: HoverRect): HoverRect => ({ left: r.left - slop, top: r.top - slop, width: r.width + 2 * slop, height: r.height + 2 * slop });
  const edge = facingEdge(trigger, popup, slop);
  const polygon = hull([...(edge ?? corners(grow(trigger))), ...corners(grow(popup))]);
  if (polygon.length < 3) return false;
  for (let i = 0; i < polygon.length; i++) {
    if (cross(polygon[i] as Point, polygon[(i + 1) % polygon.length] as Point, point) < 0) return false;
  }
  return true;
}

// ── The glide ───────────────────────────────────────────────────────────────────────────────────────────────────

const GLIDE_ID = 'sdk-hover-glide';
/** Neighbours: edge to edge within twice the smaller height, or within 320px, whichever is more. */
const NEAR = 2;
const NEAR_PX = 320;

/** The offset a surface placed at `to` starts from, after one at `from`; null when they aren't neighbours. */
export function glideOffset(from: HoverRect | null, to: HoverRect, edge: HoverEdge): { dx: number; dy: number } | null {
  if (!from) return null;
  const gapX = Math.max(0, from.left - (to.left + to.width), to.left - (from.left + from.width));
  const gapY = Math.max(0, from.top - (to.top + to.height), to.top - (from.top + from.height));
  if (Math.hypot(gapX, gapY) > Math.max(Math.min(from.height, to.height) * NEAR, NEAR_PX)) return null;
  const x = (r: HoverRect) => (edge.x === 'start' ? r.left : edge.x === 'end' ? r.left + r.width : r.left + r.width / 2);
  const y = (r: HoverRect) => (edge.y === 'top' ? r.top : edge.y === 'bottom' ? r.top + r.height : r.top + r.height / 2);
  const dx = x(from) - x(to);
  const dy = y(from) - y(to);
  if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return null;
  return { dx, dy };
}

/**
 * Glides `el` from where the last surface showed to where it is placed now, on the `translate` property through the
 * Web Animations API (the compositor runs it; it never fights a `transform` the element owns). None under reduced
 * motion. Returns whether it glides.
 */
export function glideFrom(el: HTMLElement, from: HoverRect | null, edge: HoverEdge, options: { reducedMotion?: boolean } = {}): boolean {
  if (!from || (options.reducedMotion ?? prefersReducedMotion()) || typeof el.animate !== 'function') return false;
  el.getAnimations?.().forEach((animation) => {
    if (animation.id === GLIDE_ID) animation.cancel();
  });
  const offset = glideOffset(from, rectOf(el), edge);
  if (!offset) return false;
  const glide = el.animate([{ translate: `${offset.dx}px ${offset.dy}px` }, { translate: '0px 0px' }], {
    duration: ACC_HOVER_TIMING.glide,
    easing: ACC_HOVER_EASE,
  });
  glide.id = GLIDE_ID;
  return true;
}

// ── Hover intent ────────────────────────────────────────────────────────────────────────────────────────────────

export interface HoverIntentOptions {
  /** Rest before opening, in ms. ACC opens at once: 0. */
  openDelay: () => number;
  /** Grace after leaving, in ms: 100 for a hover card, 0 for a tooltip. */
  closeDelay: () => number;
  /** Whether a pointer crossing the bridge keeps the popup. */
  bridge: () => boolean;
  trigger: () => HTMLElement | null;
  content: () => HTMLElement | null;
  isOpen: () => boolean;
  onOpen(event?: Event): void;
  onClose(event?: Event): void;
}

export interface HoverIntent {
  /** The pointer arrived on the trigger or the content. */
  enter(event: Event, on: 'trigger' | 'content'): void;
  /** The pointer left the trigger or the content. */
  leave(event: Event, on: 'trigger' | 'content'): void;
  /** Whether a crossing over the bridge is under way. */
  crossing(): boolean;
  /** Drops any pending open, close or crossing. */
  cancel(): void;
  destroy(): void;
}

const pointOf = (event: Event): Point | null => {
  const e = event as MouseEvent;
  return typeof e.clientX === 'number' ? { x: e.clientX, y: e.clientY } : null;
};
const isTouch = (event: Event) => (event as PointerEvent).pointerType === 'touch';

/**
 * The timing of one hover popup: opens on arrival (after `openDelay`, and after a scroll only once the pointer moves),
 * closes after `closeDelay` once the pointer left both the trigger and the content, and keeps the popup while the
 * pointer crosses the bridge between them. Touch pointers are ignored: a press opens those.
 */
export function createHoverIntent(options: HoverIntentOptions): HoverIntent {
  installHover();
  let openTimer: ReturnType<typeof setTimeout> | undefined;
  let closeTimer: ReturnType<typeof setTimeout> | undefined;
  let stopCrossing: (() => void) | null = null;
  // The pointer's departure closed it and its exit runs: a pointer that reaches the content now brings it back (hover is
  // a state, the fade included, as in the kit `HoverFloat`).
  let faded = false;

  const clearTimers = () => {
    clearTimeout(openTimer);
    clearTimeout(closeTimer);
    openTimer = closeTimer = undefined;
  };
  const endCrossing = () => {
    stopCrossing?.();
    stopCrossing = null;
  };
  const inside = (node: unknown) =>
    node instanceof Node && (!!options.trigger()?.contains(node) || !!options.content()?.contains(node));
  const closeOnLeave = (event?: Event) => {
    options.onClose(event);
    faded = !options.isOpen();
  };
  const scheduleClose = (event?: Event) => {
    clearTimeout(closeTimer);
    const delay = options.closeDelay();
    if (delay <= 0) {
      closeOnLeave(event);
      return;
    }
    closeTimer = setTimeout(() => closeOnLeave(event), delay);
  };
  const inBridge = (point: Point | null) => {
    const trigger = options.trigger();
    const content = options.content();
    if (!point || !trigger || !content) return false;
    return insideBridge(point, rectOf(trigger), rectOf(content));
  };

  return {
    enter(event, on) {
      if (isTouch(event)) return;
      clearTimeout(closeTimer);
      endCrossing();
      if (on === 'content') {
        // Still on the page in its exit after the pointer left: the pointer reached it, so it opens again in place.
        if (faded && !options.isOpen() && options.content()?.isConnected) {
          faded = false;
          options.onOpen(event);
        }
        return;
      }
      if (options.isOpen()) return;
      const trigger = options.trigger();
      const open = () => {
        faded = false;
        if (!options.isOpen()) options.onOpen(event);
      };
      if (trigger && isHoverQuiet()) {
        whenPointerMoves(trigger, open);
        return;
      }
      clearTimeout(openTimer);
      const delay = options.openDelay();
      if (delay <= 0) open();
      else openTimer = setTimeout(open, delay);
    },
    leave(event, on) {
      if (isTouch(event)) return;
      clearTimeout(openTimer);
      if (on === 'trigger') cancelPointerWait(options.trigger());
      if (!options.isOpen()) return;
      // Moving straight onto the other element: its arrival keeps the popup.
      if (inside((event as MouseEvent).relatedTarget)) return;
      if (options.bridge() && inBridge(pointOf(event))) {
        endCrossing();
        const doc = options.trigger()?.ownerDocument ?? document;
        const view = doc.defaultView;
        const giveUp = (why?: Event) => {
          endCrossing();
          scheduleClose(why);
        };
        const onMove = (move: PointerEvent) => {
          if (inside(move.target)) return endCrossing();
          if (!inBridge(pointOf(move))) giveUp(move);
        };
        // A crossing ends: on the popup, out of the bridge, out of the window (no move follows), or when the pointer
        // rests in the gap longer than the slot stays warm (review XG-09: a tip never stays stuck open).
        const onOut = (out: PointerEvent) => {
          if (!out.relatedTarget) giveUp(out);
        };
        const onBlur = () => giveUp();
        const timer = setTimeout(() => giveUp(), ACC_HOVER_TIMING.warm);
        doc.addEventListener('pointermove', onMove, true);
        doc.addEventListener('pointerout', onOut, true);
        view?.addEventListener('blur', onBlur);
        stopCrossing = () => {
          clearTimeout(timer);
          doc.removeEventListener('pointermove', onMove, true);
          doc.removeEventListener('pointerout', onOut, true);
          view?.removeEventListener('blur', onBlur);
        };
        return;
      }
      scheduleClose(event);
    },
    crossing: () => stopCrossing !== null,
    cancel() {
      clearTimers();
      endCrossing();
      faded = false;
      cancelPointerWait(options.trigger());
    },
    destroy() {
      clearTimers();
      endCrossing();
      faded = false;
      // A pointer arrival kept since a scroll must not hold a trigger that left (review XG-09).
      cancelPointerWait(options.trigger());
    },
  };
}
