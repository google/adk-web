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

// What the eye sees during a drag: the ghost that follows the pointer, its landing glide, and the neighbors that
// glide out of its way on ACC's compositor spring.

import { createDragPhysics, type DragPhysicsOptions } from '../motion/dragPhysics.ts';

/** A glide played as WAAPI keyframes sampled from a critically damped spring, with linear easing between them. */
export interface SpringGlide {
  /** Milliseconds. */
  duration: number;
  /** Keyframes sampled over `duration`. */
  steps: number;
  /** The spring's stiffness with mass 1. */
  stiffness: number;
}

/** A plain eased glide. */
export interface EasedGlide {
  duration: number;
  easing: string;
}

/**
 * ACC's compositor spring for neighbors that make room: stiffness 600, mass 1, critically damped, so it never
 * overshoots; 88% of the way by 150ms, settled by 320ms, sampled in 24 steps (`ui/shared/motion.ts`).
 */
export const ACC_GLIDE: SpringGlide = { duration: 320, steps: 24, stiffness: 600 };

/** ACC's landing: the ghost glides into its slot, or home on a cancel, in 200ms on the standard curve. */
export const ACC_LAND: EasedGlide = { duration: 200, easing: 'cubic-bezier(0.2, 0, 0, 1)' };

/** ACC's lift: the ghost's corner morph and fade-in when it lifts, 150ms on the standard curve. */
export const ACC_LIFT: EasedGlide = { duration: 150, easing: 'cubic-bezier(0.2, 0, 0, 1)' };

/** The most a ghost grows when it lifts, and how far its edge may move: a 300px card lifts to about 1.013. */
export const ACC_LIFT_SCALE = 1.025;
export const ACC_LIFT_EDGE_PX = 2;

/** The lift for an object of `span` px (its longer side): ACC's 1.025, capped so its edge moves at most 2px. */
export const liftFor = (span: number, max = ACC_LIFT_SCALE): number =>
  span > 0 ? Math.min(max, 1 + ACC_LIFT_EDGE_PX / (span / 2)) : max;

/** A critically damped spring's progress after `ms`: 0 at rest, 1 at the target. */
export const glideProgress = (ms: number, stiffness = ACC_GLIDE.stiffness): number => {
  const t = (ms / 1000) * Math.sqrt(stiffness);
  return 1 - (1 + t) * Math.exp(-t);
};

/** Keyframes that carry an element from `dx, dy` off its place back to it, on the spring. */
export function glideFrames(dx: number, dy: number, glide: SpringGlide = ACC_GLIDE): Keyframe[] {
  return Array.from({ length: glide.steps + 1 }, (_, i) => {
    const p = i === glide.steps ? 1 : glideProgress((i / glide.steps) * glide.duration, glide.stiffness);
    const x = dx * (1 - p);
    const y = dy * (1 - p);
    const still = Math.abs(x) < 0.01 && Math.abs(y) < 0.01;
    return { offset: i / glide.steps, transform: still ? 'none' : `translate(${x}px, ${y}px)` };
  });
}

/** The id every neighbor glide carries, so a newer move finds and replaces it. */
export const GLIDE_ID = 'sdk-drag-glide';

/** Cancels an element's running glide, so it sits at its layout place for a measurement. */
export function stopGlide(el: Element): void {
  for (const animation of el.getAnimations?.() ?? []) if (animation.id === GLIDE_ID) animation.cancel();
}

/**
 * Plays a glide from `dx, dy` off the element's place back to it. A glide already running is replaced. Returns the
 * animation, or null where WAAPI is missing or the move is under half a pixel.
 */
export function glideBack(el: Element, dx: number, dy: number, timing: SpringGlide | EasedGlide = ACC_GLIDE): Animation | null {
  if (typeof el.animate !== 'function' || (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5)) return null;
  stopGlide(el);
  const frames: Keyframe[] =
    'steps' in timing
      ? glideFrames(dx, dy, timing)
      : [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }];
  return el.animate(frames, { duration: timing.duration, easing: 'steps' in timing ? 'linear' : timing.easing, id: GLIDE_ID });
}

/** The translation a computed `transform` carries (`matrix()` or `matrix3d()`), or null for none or one it can't read. */
function translationOf(transform: string | null | undefined): { x: number; y: number } | null {
  const match = /^matrix(3d)?\(([^)]*)\)$/.exec(transform?.trim() ?? '');
  if (!match) return null;
  const values = match[2].split(',').map(Number);
  const [x, y] = match[1] ? [values[12], values[13]] : [values[4], values[5]];
  return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null;
}

/**
 * Where an element sits in layout: its box without the translation of a neighbor glide still running. A hit test that
 * measures while neighbors glide (a live list, a tree, a move between lists) reads the slots, not where the glide
 * shows them, so a pointer that turns back within the 320ms does not jitter between slots (XF-18).
 */
export function layoutRectOf(el: Element): DOMRect {
  const rect = el.getBoundingClientRect();
  const gliding = (el.getAnimations?.() ?? []).some((animation) => animation.id === GLIDE_ID && animation.playState !== 'finished');
  if (!gliding) return rect;
  const shift = translationOf(el.ownerDocument.defaultView?.getComputedStyle(el).transform);
  if (!shift || (!shift.x && !shift.y)) return rect;
  const left = rect.left - shift.x;
  const top = rect.top - shift.y;
  return { left, top, right: left + rect.width, bottom: top + rect.height, width: rect.width, height: rect.height, x: left, y: top, toJSON: () => ({}) } as DOMRect;
}

/** Where each element shows now, running glides included: the "first" of a FLIP. */
export function measureRects(elements: Iterable<Element>): Map<Element, DOMRect> {
  const rects = new Map<Element, DOMRect>();
  for (const el of elements) if (el.isConnected) rects.set(el, el.getBoundingClientRect());
  return rects;
}

/** The four corner radii an element shows now, as logical longhands (a morph in flight included). */
const CORNER_KEYS = ['borderStartStartRadius', 'borderStartEndRadius', 'borderEndStartRadius', 'borderEndEndRadius'] as const;
export function radiiOf(el: Element): Keyframe {
  const computed = el.ownerDocument.defaultView?.getComputedStyle(el);
  return Object.fromEntries(CORNER_KEYS.map((key) => [key, computed?.[key] ?? '']));
}

/** The id of a moved element's corner morph, so a newer move finds and replaces it. */
export const CORNER_MORPH_ID = 'sdk-drag-corners';

/** The radii an element's classes give it at rest: a corner morph or transition in flight skipped to its end. */
export function settledRadiiOf(el: Element): Keyframe {
  for (const animation of el.getAnimations?.() ?? []) if (animation.id === CORNER_MORPH_ID) animation.cancel();
  const style = (el as HTMLElement).style;
  const transition = style?.transition;
  if (style) style.transition = 'none';
  const radii = radiiOf(el);
  if (style) style.transition = transition ?? '';
  return radii;
}

const radiiDiffer = (a: Keyframe, b: Keyframe) =>
  CORNER_KEYS.some((key) => Math.abs(parseFloat(String(a[key] ?? 0)) - parseFloat(String(b[key] ?? 0))) > 0.5);

/** Extras for a FLIP: who paints over whom, the corners of moved frames, and elements that just arrived. */
export interface FlipOptions {
  /**
   * Gliders stack by distance, the farthest over the rest (ACC). Ties: `later-over` (the element later in the new order
   * paints over, the key metrics) or `earlier-over` (the one taking the earlier place passes over, connected columns).
   * The order is the elements' order in `before`'s keys after the render, read from `order`.
   */
  stack?: { tie: 'later-over' | 'earlier-over'; order: (el: Element) => number };
  /** The frame of an element whose corners morph from `beforeRadii` (a frame React moved loses its CSS transition). */
  corners?: { of: (el: Element) => Element | null | undefined; before: Map<Element, Keyframe>; timing?: EasedGlide; skip?: (el: Element) => boolean };
  /** Elements not in `before` fade in where they land. */
  enter?: { elements: Iterable<Element>; timing: EasedGlide };
  /**
   * The size glide (ACC's connected cards): the box inside an element (`of`) whose size changed since
   * `before` (its old box) grows or shrinks to its new one on the same spring, laid out at every step, while the element
   * holds its height. Every element's glide and size glide in flight is let go before any is measured.
   */
  size?: { of: (el: Element) => HTMLElement | null | undefined; before: Map<Element, DOMRect> };
}

/** The id of a box's size glide (the id connected columns always gave it), so a newer move finds and replaces it. */
export const SIZE_GLIDE_ID = 'acc-columns-size';

/** A box's width and height from its old size to its new one, on the glide's spring. */
export function sizeFrames(from: { width: number; height: number }, to: { width: number; height: number }, glide: SpringGlide = ACC_GLIDE): Keyframe[] {
  return Array.from({ length: glide.steps + 1 }, (_, i) => {
    const p = i === glide.steps ? 1 : glideProgress((i / glide.steps) * glide.duration, glide.stiffness);
    return {
      offset: i / glide.steps,
      width: `${from.width + (to.width - from.width) * p}px`,
      height: `${from.height + (to.height - from.height) * p}px`,
    };
  });
}

/** A size glide lets go of its element: the box fills it again. */
export function releaseSize(el: Element, box: HTMLElement): void {
  box.getAnimations?.().find((a) => a.id === SIZE_GLIDE_ID)?.cancel();
  box.style.removeProperty('flex');
  (el as HTMLElement).style?.removeProperty('height');
}

const unstack = (el: Element) => {
  const style = (el as HTMLElement).style;
  if (!style) return;
  style.removeProperty('position');
  style.removeProperty('z-index');
};

/**
 * Glides every element from where `before` saw it to where it sits now (a FLIP). Each running glide is stopped
 * first, so a move that interrupts another starts from where the element showed. Elements in `skip` jump.
 */
export function flipFrom(before: Map<Element, DOMRect>, timing: SpringGlide | EasedGlide = ACC_GLIDE, skip?: (el: Element) => boolean, options: FlipOptions = {}): void {
  const moves: { el: Element; dx: number; dy: number }[] = [];
  const { size } = options;
  if (size) {
    // Every element's new place first, with any glide in flight let go; then the glides, so no box's start moves another's.
    for (const [el] of before) {
      if (!el.isConnected) continue;
      stopGlide(el);
      const box = size.of(el);
      if (box) releaseSize(el, box);
    }
  }
  const resized: { el: Element; box: HTMLElement; was: DOMRect; slot: DOMRect }[] = [];
  for (const [el, first] of before) {
    if (!el.isConnected) continue;
    stopGlide(el);
    if (skip?.(el)) continue;
    const last = el.getBoundingClientRect();
    if (size) {
      const box = size.of(el);
      const was = size.before.get(el);
      if (box && was) resized.push({ el, box, was, slot: last });
    }
    const dx = first.left - last.left;
    const dy = first.top - last.top;
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) {
      if (options.stack) unstack(el);
      continue;
    }
    moves.push({ el, dx, dy });
  }
  // A box whose element changed size grows or shrinks to it on the same spring; its element holds the row's height.
  const sizes = resized.map((entry) => ({ ...entry, now: entry.box.getBoundingClientRect() }));
  for (const { el, box, was, slot, now } of sizes) {
    if (typeof box.animate !== 'function' || (Math.abs(was.width - now.width) <= 0.5 && Math.abs(was.height - now.height) <= 0.5)) continue;
    (el as HTMLElement).style.height = `${slot.height}px`;
    box.style.flex = 'none';
    const resize = box.animate(sizeFrames(was, now, 'steps' in timing ? timing : ACC_GLIDE), { duration: 'steps' in timing ? timing.duration : ACC_GLIDE.duration, easing: 'linear', id: SIZE_GLIDE_ID });
    resize.onfinish = () => releaseSize(el, box);
  }
  const { stack } = options;
  if (stack) {
    const far = (m: { dx: number; dy: number }) => Math.round(Math.hypot(m.dx, m.dy));
    moves.sort((a, b) => far(a) - far(b) || (stack.tie === 'earlier-over' ? stack.order(b.el) - stack.order(a.el) : stack.order(a.el) - stack.order(b.el)));
  }
  moves.forEach(({ el, dx, dy }, i) => {
    const animation = glideBack(el, dx, dy, timing);
    if (!stack || !animation) return;
    const style = (el as HTMLElement).style;
    style.position = 'relative';
    style.zIndex = String(i + 1);
    if (typeof animation.addEventListener === 'function') animation.addEventListener('finish', () => unstack(el), { once: true });
  });
  if (options.enter) {
    for (const el of options.enter.elements) {
      if (before.has(el) || typeof el.animate !== 'function') continue;
      el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: options.enter.timing.duration, easing: options.enter.timing.easing });
    }
  }
  const { corners } = options;
  if (corners) {
    for (const [el] of before) {
      const frame = el.isConnected ? corners.of(el) : null;
      const from = corners.before.get(el);
      if (!frame || !from || typeof frame.animate !== 'function' || corners.skip?.(el)) continue;
      for (const animation of frame.getAnimations?.() ?? []) if (animation.id === CORNER_MORPH_ID) animation.cancel();
      const to = radiiOf(frame);
      if (!radiiDiffer(from, to)) continue;
      const morph = corners.timing ?? ACC_LIFT;
      frame.animate([from, to], { duration: morph.duration, easing: morph.easing, id: CORNER_MORPH_ID });
    }
  }
}

/** Styles the copy keeps from the element, as longhands: the inherited ones it would lose outside its ancestors. */
const SIDES = ['top', 'right', 'bottom', 'left'];
const KEPT = [
  'color',
  'font-family',
  'font-size',
  'font-style',
  'font-weight',
  'font-variation-settings',
  'letter-spacing',
  'line-height',
  'text-align',
  'text-transform',
  'direction',
  'background-color',
  ...SIDES.flatMap((side) => [`padding-${side}`, `border-${side}-width`, `border-${side}-style`, `border-${side}-color`]),
  ...['top-left', 'top-right', 'bottom-right', 'bottom-left'].map((corner) => `border-${corner}-radius`),
];

export interface DragPreviewOptions {
  /** How much the copy grows while held. A number, or `true` for ACC's size-capped lift. Defaults to no lift. Ignored with `physics`. */
  lift?: number | boolean;
  /**
   * The lean and the lift spring of `createDragPhysics` (ACC's drag physics), stepped once a frame while held: the
   * ghost leans with the pointer's speed and lifts on the spring, then springs upright as it lands. `true` takes ACC's
   * numbers (sized by the ghost's longer side); `{ rotMax: 0 }` lifts without a lean (ACC's lists). Upright under
   * reduced motion.
   */
  physics?: boolean | Pick<DragPhysicsOptions, 'rotMax' | 'lift' | 'vScale' | 'tau'>;
  /**
   * Where the lean's speed is first read: `press` (default), the drag's start point, or `lift`, the first `move` (the
   * point where the slop was passed). ACC's Key metrics and connected cards start it at the lift, so the slop's travel never shows as a lean.
   */
  physicsFrom?: 'press' | 'lift';
  /** Keeps the copy inside a box (the group and the viewport), like ACC's column ghost. */
  bounds?: () => DOMRect | null | undefined;
  /** Moves the copy on one axis only (ACC's Home sections follow the pointer up and down). Defaults to both. */
  axis?: 'both' | 'x' | 'y';
  /** Attributes for the copy, like a level-2 float's data attribute. */
  attrs?: Record<string, string>;
  /**
   * `el` is the ghost already: a float the owner rendered (ACC's lifted card), fixed at the viewport's origin. The
   * preview positions it with `transform` from `origin`, leans, lands and morphs it, and on `remove` calls `onRemove`
   * so the owner unmounts it. Nothing is cloned.
   */
  adopt?: boolean;
  /** Where an adopted ghost starts, in viewport px (the item's box at the press). Defaults to `el`'s box. */
  origin?: DOMRect;
  /** Runs on `remove` for an adopted ghost, so its owner takes it out. */
  onRemove?: () => void;
  /**
   * The corner morph (ACC's Key metrics): the ghost's frame rounds from `from`'s radii to its own over `ACC_LIFT` when it
   * lifts, and to the landing frame's settled radii over the landing glide. `frame` finds the frame inside the ghost
   * (default the ghost), `landing` the frame inside the landing target.
   */
  corners?: { from?: Element | null; frame?: (ghost: HTMLElement) => Element | null | undefined; landing?: (target: Element) => Element | null | undefined };
  /** Reduced motion: no lift, no lean, no landing glide, no corner morph. Read on each call. */
  reducedMotion?: () => boolean;
}

export interface DragPreview {
  /** The copy, for styles a drag sets as it goes. */
  el: HTMLElement;
  /** Moves the copy by as far as the pointer moved from where the drag started. `extra` adds a transform (a lean). */
  move(x: number, y: number, extra?: string): void;
  /**
   * Glides the copy onto `target` (a slot, or a box), upright and unscaled, then resolves. With `corners`, its frame
   * morphs to the landing frame's corners on the same glide; `landing: false` leaves the corners for a later
   * `landCorners` (the landing frame takes its corners only once the page renders the drop). Resolves at once under
   * reduced motion.
   */
  land(target: Element | DOMRect | null | undefined, timing?: EasedGlide | false, landing?: Element | null | false): Promise<void>;
  /** Morphs the copy's frame to `frame`'s settled corners over what is left of the running landing. */
  landCorners(frame: Element | null | undefined): void;
  /** Morphs the copy's frame from the corners it shows to `frame`'s settled corners over `timing`, starting now. */
  cornersTo(frame: Element | null | undefined, timing?: EasedGlide | false): void;
  /** Takes the copy out of the page (an adopted ghost: asks its owner to). */
  remove(): void;
  /**
   * Where the copy shows now, for an owner that lands the item itself: its place in viewport px without the lean, its
   * size at the lift, and the lean and lift of this frame (upright under reduced motion or without `physics`).
   */
  pose(): { x: number; y: number; width: number; height: number; rotate: number; scale: number };
}

/**
 * Shows a copy of `el` over the page (in the top layer where the browser has one) at `el`'s place, and moves it
 * with the pointer from the point the drag started at. The copy has `data-drag-preview`, is `inert`, hidden from
 * screen readers and from hit testing, and carries no ids or group names (a radio or a `details` it copies leaves
 * the real one alone). The element itself stays where it would land. With `adopt`, `el` is the owner's own ghost.
 */
export function bindDragPreview(el: HTMLElement, from: { x: number; y: number }, options: DragPreviewOptions = {}): DragPreview {
  const doc = el.ownerDocument;
  const view = doc.defaultView ?? window;
  const adopt = !!options.adopt;
  const rect = adopt ? (options.origin ?? el.getBoundingClientRect()) : el.getBoundingClientRect();
  let copy: HTMLElement;
  if (adopt) {
    copy = el;
  } else {
    const computed = view.getComputedStyle(el);
    copy = el.cloneNode(true) as HTMLElement;
    for (const node of [copy, ...copy.querySelectorAll('[id]')]) node.removeAttribute('id');
    const grouped = 'input[type=radio][name], details[name]';
    for (const node of [copy, ...copy.querySelectorAll(grouped)]) if (node.matches(grouped)) node.removeAttribute('name');
    for (const node of [copy, ...copy.querySelectorAll('[tabindex]')]) node.removeAttribute('tabindex');
    // The copy is no part, item or handle: a census, a check or an agent bridge must not find it twice.
    for (const node of [copy, ...copy.querySelectorAll('*')]) {
      for (const name of node.getAttributeNames()) if (name.startsWith('data-sdk-')) node.removeAttribute(name);
    }
    copy.removeAttribute('data-dragging');
    copy.removeAttribute('data-moving');
    copy.setAttribute('aria-hidden', 'true');
    copy.setAttribute('data-drag-preview', '');
    for (const [name, value] of Object.entries(options.attrs ?? {})) copy.setAttribute(name, value);
    copy.inert = true;
    for (const name of KEPT) copy.style.setProperty(name, computed.getPropertyValue(name));
    Object.assign(copy.style, {
      position: 'fixed',
      inset: 'auto',
      left: `${rect.left}px`,
      top: `${rect.top}px`,
      width: `${rect.width}px`,
      height: `${rect.height}px`,
      margin: '0',
      boxSizing: 'border-box',
      overflow: 'visible',
      pointerEvents: 'none',
      zIndex: '2147483647',
      opacity: '1',
      transform: 'none',
      translate: 'none',
      transformOrigin: 'center',
    });
    doc.body.append(copy);
    if ('showPopover' in copy) {
      copy.popover = 'manual';
      try {
        copy.showPopover();
      } catch {
        // Not supported: the fixed position and z-index stand in.
      }
    }
  }
  // An adopted ghost sits at the viewport's origin and travels by its transform alone; a copy sits at `rect`.
  const base = adopt ? { x: rect.left, y: rect.top } : { x: 0, y: 0 };
  const reduced = () => options.reducedMotion?.() ?? false;
  const span = Math.max(rect.width, rect.height);
  const liftOf = () => {
    if (reduced() || !options.lift) return 1;
    return options.lift === true ? liftFor(span) : options.lift;
  };
  const physicsOptions = options.physics ? (options.physics === true ? {} : options.physics) : null;
  const physics = physicsOptions ? createDragPhysics({ ...physicsOptions, feedback: { reducedMotion: reduced } }) : null;
  let physicsFrame = 0;
  let shown = { x: 0, y: 0, extra: '' };
  let removed = false;

  const write = () => {
    const at = `translate3d(${base.x + shown.x}px, ${base.y + shown.y}px, 0)`;
    if (physics) {
      const { rotate, scale } = reduced() ? { rotate: 0, scale: 1 } : physics.frame();
      copy.style.transform = `${at} rotate(${rotate}deg) scale(${scale})${shown.extra ? ` ${shown.extra}` : ''}`;
      return;
    }
    const scale = liftOf();
    copy.style.transform = `${at}${scale !== 1 ? ` scale(${scale})` : ''}${shown.extra ? ` ${shown.extra}` : ''}`;
  };
  const stopPhysics = () => {
    if (physicsFrame) view.cancelAnimationFrame(physicsFrame);
    physicsFrame = 0;
  };
  const loop = (now: number) => {
    physics?.tick(now);
    write();
    physicsFrame = view.requestAnimationFrame(loop);
  };
  const startPhysics = (x: number) => {
    if (!physics) return;
    physics.start(x, view.performance?.now?.() ?? Date.now(), span, 'programmatic');
    if (!reduced() && view.requestAnimationFrame) physicsFrame = view.requestAnimationFrame(loop);
  };
  // From the lift, the physics wait for the first move.
  let physicsStarted = options.physicsFrom !== 'lift';
  if (physicsStarted) startPhysics(from.x);

  const clamp = (dx: number, dy: number) => {
    const box = options.bounds?.();
    if (!box) return { x: dx, y: dy };
    const width = adopt ? copy.offsetWidth || rect.width : rect.width;
    const height = adopt ? copy.offsetHeight || rect.height : rect.height;
    const minX = box.left - rect.left;
    const maxX = box.right - rect.left - width;
    const minY = box.top - rect.top;
    const maxY = box.bottom - rect.top - height;
    // Too big for the box: it pins to the box's start edge.
    return { x: Math.min(Math.max(minX, maxX), Math.max(minX, dx)), y: Math.min(Math.max(minY, maxY), Math.max(minY, dy)) };
  };

  const frameOf = (ghost: HTMLElement) => options.corners?.frame?.(ghost) ?? ghost;
  // The lift: the ghost's frame rounds from its slot's corners to its own (the card corner) over 150ms.
  const liftFrom = options.corners?.from;
  if (liftFrom && !reduced()) {
    const frame = frameOf(copy);
    if (frame && typeof frame.animate === 'function') frame.animate([radiiOf(liftFrom), radiiOf(frame)], { duration: ACC_LIFT.duration, easing: ACC_LIFT.easing });
  }

  const axis = options.axis ?? 'both';
  // The running landing, so a late corner morph ends with it.
  let landed: { start: number; timing: EasedGlide } | null = null;
  const now = () => view.performance?.now?.() ?? Date.now();
  // A late morph runs on the landing's own clock: started `elapsed` ms in (a negative delay), it ends with the glide.
  const morphCorners = (landFrame: Element, timing: EasedGlide, elapsed: number) => {
    const frame = options.corners ? frameOf(copy) : null;
    if (!frame || typeof frame.animate !== 'function' || elapsed >= timing.duration) return;
    const shownRadii = radiiOf(frame);
    for (const running of frame.getAnimations?.() ?? []) running.cancel();
    frame.animate([shownRadii, settledRadiiOf(landFrame)], { duration: timing.duration, delay: -Math.max(0, elapsed), easing: timing.easing, fill: 'forwards' });
  };
  write();
  return {
    el: copy,
    move(x, y, extra = '') {
      const at = clamp(axis === 'y' ? 0 : x - from.x, axis === 'x' ? 0 : y - from.y);
      shown = { x: at.x, y: at.y, extra: reduced() ? '' : extra };
      if (!physicsStarted && !removed) {
        physicsStarted = true;
        startPhysics(x);
      }
      physics?.move(x);
      write();
    },
    land(target, timing = ACC_LAND, landing) {
      stopPhysics();
      physics?.release('programmatic');
      if (removed) return Promise.resolve();
      const box = target instanceof Element ? (target.isConnected ? target.getBoundingClientRect() : null) : target;
      if (!box || !timing || reduced() || typeof copy.animate !== 'function') return Promise.resolve();
      const to = `translate3d(${box.left - rect.left + base.x}px, ${box.top - rect.top + base.y}px, 0)${physics ? ' rotate(0deg) scale(1)' : ''}`;
      const animation = copy.animate([{ transform: copy.style.transform }, { transform: to }], {
        duration: timing.duration,
        easing: timing.easing,
        fill: 'forwards',
      });
      landed = { start: now(), timing };
      // The corners go from where they show to the landing frame's, on the same glide.
      const landFrame = landing === false ? null : (landing ?? (target instanceof Element && options.corners ? (options.corners.landing?.(target) ?? null) : null));
      if (landFrame) morphCorners(landFrame, timing, 0);
      return new Promise<void>((resolve) => {
        const done = () => resolve();
        animation.addEventListener('finish', done, { once: true });
        animation.addEventListener('cancel', done, { once: true });
        // A browser that never runs the animation (a hidden tab) still resolves.
        view.setTimeout(done, timing.duration + 50);
      });
    },
    landCorners(frame) {
      if (removed || !frame || !landed || reduced()) return;
      morphCorners(frame, landed.timing, now() - landed.start);
    },
    cornersTo(frame, timing = ACC_LAND) {
      if (removed || !frame || !timing || reduced()) return;
      morphCorners(frame, timing, 0);
    },
    remove() {
      if (removed) return;
      removed = true;
      stopPhysics();
      physics?.reset();
      if (adopt) options.onRemove?.();
      else copy.remove();
    },
    pose() {
      const lean = physics && !reduced() ? physics.frame() : { rotate: 0, scale: 1 };
      return { x: rect.left + shown.x, y: rect.top + shown.y, width: rect.width, height: rect.height, rotate: lean.rotate, scale: lean.scale };
    },
  };
}
