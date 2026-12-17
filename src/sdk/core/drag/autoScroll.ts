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

export interface AutoScrollOptions {
  /** How far in from an edge scrolling starts, in px. Defaults to 48. */
  edge?: number;
  /**
   * The fastest it scrolls with the pointer at the edge, in px per 60 Hz frame (so 18 is 1080 px a second). Speed is
   * measured in time, so a 144 Hz screen scrolls as far per second as a 60 Hz one. Defaults to 18.
   */
  speed?: number;
  /** Runs after each frame that scrolled, so a drag can find its place again under a pointer that didn't move. */
  onScroll?: () => void;
  /** The dragged element, which sits under the pointer, so the scrollers under it are found instead. */
  ignore?: () => Element | null | undefined;
  /** Scroll only this element (ACC's zoom scroller), instead of the scrollers under the pointer and the window. */
  scroller?: () => Element | null | undefined;
  /** Whether the window scrolls too when no scroller under the pointer can. Defaults to true. */
  window?: boolean;
  /**
   * The band never takes more than this share of a short scroller (a third by default). `false` keeps the full
   * `edge`, as ACC's lists do.
   */
  bandCap?: number | false;
}

/** ACC's pick-and-order list: a 40px band, 12px a frame at most. */
export const ACC_AUTO_SCROLL_LIST: AutoScrollOptions = { edge: 40, speed: 12, bandCap: false };
/** ACC's Home section stack: a 48px band, 16px a frame at most, in the zoom scroller. */
export const ACC_AUTO_SCROLL_SECTIONS: AutoScrollOptions = { edge: 48, speed: 16, bandCap: false };

export interface AutoScroll {
  /** The pointer is at `x, y` in viewport px. Starts scrolling when it nears an edge. */
  update(x: number, y: number): void;
  /** Stops scrolling (the drag ended). */
  stop(): void;
  /** Whether a frame is scheduled. */
  running(): boolean;
}

const FRAME_MS = 1000 / 60;
/** A frame gap longer than this (a hidden tab, a long task) counts as this, so nothing jumps. */
const MAX_GAP_MS = 50;

/** Velocity along one axis, in px per 60 Hz frame: negative toward the start, by how deep into the band the pointer is. */
export function edgeVelocity(at: number, start: number, end: number, edge: number, speed: number, cap: number | false = 1 / 3): number {
  const band = cap === false ? Math.min(edge, (end - start) / 2) : Math.min(edge, (end - start) * cap);
  if (band <= 0) return 0;
  if (at < start + band) return -speed * Math.min(1, (start + band - at) / band);
  if (at > end - band) return speed * Math.min(1, (at - (end - band)) / band);
  return 0;
}

const canScroll = (el: Element, axis: 'x' | 'y') => {
  const style = el.ownerDocument.defaultView?.getComputedStyle(el);
  const overflow = axis === 'x' ? style?.overflowX : style?.overflowY;
  return /auto|scroll|overlay/.test(overflow ?? '') && (axis === 'x' ? el.scrollWidth > el.clientWidth : el.scrollHeight > el.clientHeight);
};

/** The parent across a shadow boundary: an element in an open shadow root continues at its host. */
const parentOf = (el: Element): Element | null => {
  if (el.parentElement) return el.parentElement;
  const root = el.parentNode;
  return root && 'host' in root ? ((root as ShadowRoot).host ?? null) : null;
};

/** The innermost element under a point, entering open shadow roots, skipping the dragged element. */
function hitAt(doc: Document, x: number, y: number, ignored: Element | null | undefined): Element | null {
  const skip = (hit: Element) => !!ignored && (ignored === hit || ignored.contains(hit));
  let hit: Element | null = (doc.elementsFromPoint?.(x, y) ?? []).find((el) => !skip(el)) ?? null;
  for (let depth = 0; hit?.shadowRoot && depth < 8; depth++) {
    const inner = (hit.shadowRoot.elementsFromPoint?.(x, y) ?? []).find((el) => !skip(el) && el !== hit);
    if (!inner) break;
    hit = inner;
  }
  return hit;
}

/**
 * Scrolls the scrollers under a dragging pointer when it nears their edges: the innermost first (inside open
 * shadow roots too), then the window, on both axes. Speed is time-based. Call `update` from every pointer move and
 * `stop` when the drag ends. Nothing listens or runs between drags.
 */
export function createAutoScroll(options: AutoScrollOptions = {}): AutoScroll {
  let point: { x: number; y: number } | null = null;
  let frame = 0;
  let last = 0;
  // Sub-pixel travel carried to the next frame, per element and axis, so slow frames still add up.
  const carry = new Map<Element | Window, { x: number; y: number }>();
  const view = () => (typeof window === 'undefined' ? null : window);

  const step = (target: Element | Window, axis: 'x' | 'y', delta: number) => {
    const entry = carry.get(target) ?? { x: 0, y: 0 };
    entry[axis] += delta;
    const whole = Math.trunc(entry[axis]);
    carry.set(target, entry);
    if (!whole) return false;
    entry[axis] -= whole;
    if (target instanceof Element) {
      const before = axis === 'x' ? target.scrollLeft : target.scrollTop;
      if (axis === 'x') target.scrollLeft = before + whole;
      else target.scrollTop = before + whole;
      return (axis === 'x' ? target.scrollLeft : target.scrollTop) !== before;
    }
    const before = axis === 'x' ? target.scrollX : target.scrollY;
    target.scrollBy(axis === 'x' ? whole : 0, axis === 'y' ? whole : 0);
    return (axis === 'x' ? target.scrollX : target.scrollY) !== before;
  };

  function tick(now: number) {
    frame = 0;
    const win = view();
    if (!point || !win) return;
    const elapsed = last ? Math.min(MAX_GAP_MS, Math.max(0, now - last)) : FRAME_MS;
    last = now;
    const factor = elapsed / FRAME_MS;
    const edge = options.edge ?? 48;
    const speed = options.speed ?? 18;
    const done = { x: false, y: false };
    let active = false;
    let moved = false;

    const tryScroll = (el: Element) => {
      const rect = el.getBoundingClientRect();
      for (const axis of ['x', 'y'] as const) {
        if (done[axis] || !canScroll(el, axis)) continue;
        const v = axis === 'x' ? edgeVelocity(point!.x, rect.left, rect.right, edge, speed, options.bandCap) : edgeVelocity(point!.y, rect.top, rect.bottom, edge, speed, options.bandCap);
        if (!v) continue;
        const atEnd =
          axis === 'x'
            ? v < 0 ? el.scrollLeft <= 0 : el.scrollLeft >= el.scrollWidth - el.clientWidth
            : v < 0 ? el.scrollTop <= 0 : el.scrollTop >= el.scrollHeight - el.clientHeight;
        if (atEnd) continue;
        done[axis] = active = true;
        if (step(el, axis, v * factor)) moved = true;
      }
    };

    const only = options.scroller?.();
    if (only) {
      tryScroll(only);
    } else {
      for (let el = hitAt(win.document, point.x, point.y, options.ignore?.()); el && !(done.x && done.y); el = parentOf(el)) tryScroll(el);
      if (options.window !== false) {
        for (const axis of ['x', 'y'] as const) {
          if (done[axis]) continue;
          const size = axis === 'x' ? win.innerWidth : win.innerHeight;
          const v = edgeVelocity(axis === 'x' ? point.x : point.y, 0, size, edge, speed, options.bandCap);
          if (!v) continue;
          const root = win.document.documentElement;
          const max = axis === 'x' ? root.scrollWidth - win.innerWidth : root.scrollHeight - win.innerHeight;
          const at = axis === 'x' ? win.scrollX : win.scrollY;
          if ((v < 0 && at <= 0) || (v > 0 && at >= max)) continue;
          active = true;
          if (step(win, axis, v * factor)) moved = true;
        }
      }
    }
    if (moved) options.onScroll?.();
    if (active) frame = win.requestAnimationFrame(tick);
    else last = 0;
  }

  return {
    update(x, y) {
      point = { x, y };
      const win = view();
      if (!frame && win) frame = win.requestAnimationFrame(tick);
    },
    stop() {
      point = null;
      if (frame) view()?.cancelAnimationFrame(frame);
      frame = 0;
      last = 0;
      carry.clear();
    },
    running: () => frame !== 0,
  };
}
