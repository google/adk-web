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

// A viewport onto a canvas larger than its frame: an agent graph, a whiteboard, a map. It pans and zooms one world
// layer with a single transform and turns screen points into canvas points and back, so items keep plain positions.
// The wheel and a two-finger scroll pan; Ctrl or Command with the wheel, and a trackpad pinch, zoom at the pointer; a
// drag on empty space pans (on `bindDrag`, so a press that does not travel stays a click); two fingers pinch; `+`,
// `-` and `0` zoom from the keyboard. ACC's graph stage is the preset `ACC_GRAPH_VIEWPORT`.

import { sdkViewportZoom } from '../../../copy/sdkManipulation.ts';
import { announce } from '../kernel/announce.ts';
import { flagAttr, type Attrs, type CssDeclarations } from '../kernel/attrs.ts';
import { isComposing, listen } from '../kernel/events.ts';
import { isTypingTarget } from '../kernel/dom.ts';
import { cueOf, type Feedback } from '../kernel/feedback.ts';
import { createDragSession } from '../drag/bindDrag.ts';
import { clamp, detailsOf, hasCommandKey, type ManipulationContext, type ManipulationDetails } from '../manipulation/common.ts';

/** Where the canvas sits: its origin's offset from the surface's top left, in CSS pixels, and its scale. */
export interface Viewport {
  x: number;
  y: number;
  zoom: number;
}

/** A box on the canvas, in canvas units. */
export interface CanvasRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export type ViewportReason = 'wheel' | 'drag' | 'pinch' | 'zoom-key' | 'zoom-button' | 'focus-in' | 'fit' | 'imperative';
export type ViewportSetDetails = ManipulationDetails<ViewportReason>;

/** Screen pixels a side overlay covers (a details panel over the stage), so `fit` centers in what stays visible. */
export interface ViewportInset {
  left?: number;
  right?: number;
  top?: number;
  bottom?: number;
}

export interface ViewportOptions<S extends object> {
  /** The state key holding the `Viewport`. */
  key: keyof S & string;
  /** The state key that is true while a pointer pans or pinches. Optional. */
  panning?: keyof S & string;
  /** The element that clips the canvas and takes the gestures. */
  surface: () => HTMLElement | null | undefined;
  /** Asks for a new viewport. Defaults to writing `key`. */
  set?: (value: Viewport, details: ViewportSetDetails) => boolean;
  /** Defaults to 0.1. */
  minZoom?: () => number;
  /** Defaults to 4. */
  maxZoom?: () => number;
  /** A zoom button's or key's step added to the zoom (ACC's graph: 0.2), rounded to `zoomPrecision`. Without it, steps multiply by 1.25. */
  zoomStep?: () => number | undefined;
  /** Defaults to 0.1 when `zoomStep` is set. */
  zoomPrecision?: number;
  /** Screen pixels a press travels before it pans, so a click on empty space stays a click. Defaults to 0. */
  threshold?: number;
  /** A press on the surface that never panned: ACC's graph clears its selection. */
  onTap?: (event: PointerEvent) => void;
  /** What screen readers hear after a zoom key or button. */
  message?: (percent: number) => string;
  feedback?: Feedback;
}

/** ACC's agent graph stage (GraphTab): 0.4 to 1.6, buttons step 0.2, a 4px slop before a drag pans. */
/**
 * Whether an element between the wheel's target and the surface can still scroll in the wheel's direction (a
 * textarea, a card with its own scroll), so the wheel is its, not the canvas's.
 */
function scrollsInside(event: WheelEvent, surface: Element): boolean {
  for (let el = event.target instanceof Element ? event.target : null; el && el !== surface; el = el.parentElement) {
    if (!surface.contains(el)) return false;
    const style = el.ownerDocument.defaultView?.getComputedStyle(el);
    const scrollsY = el.tagName === 'TEXTAREA' || /auto|scroll|overlay/.test(style?.overflowY ?? '');
    const scrollsX = el.tagName === 'TEXTAREA' || /auto|scroll|overlay/.test(style?.overflowX ?? '');
    if (scrollsY && event.deltaY && el.scrollHeight > el.clientHeight) {
      if (event.deltaY < 0 ? el.scrollTop > 0 : el.scrollTop + el.clientHeight < el.scrollHeight) return true;
    }
    if (scrollsX && event.deltaX && el.scrollWidth > el.clientWidth) {
      if (event.deltaX < 0 ? el.scrollLeft > 0 : el.scrollLeft + el.clientWidth < el.scrollWidth) return true;
    }
  }
  return false;
}

export const ACC_GRAPH_VIEWPORT = { minZoom: 0.4, maxZoom: 1.6, zoomStep: 0.2, zoomPrecision: 0.1, threshold: 4 } as const;

export interface ViewportApi<S extends object> {
  get(): Viewport;
  /** Whether a person has panned or zoomed since the last `fit`, so a host stops refitting on resize. */
  touched(): boolean;
  toCanvas(clientX: number, clientY: number): { x: number; y: number };
  toScreen(point: { x: number; y: number }): { x: number; y: number };
  /** Where an element is on the canvas, from its box on screen. */
  rectOf(el: Element): CanvasRect;
  /** The part of the canvas on screen now. */
  visible(): CanvasRect;
  setViewport(value: Viewport, init?: { reason?: ViewportReason; event?: Event }): boolean;
  panBy(dx: number, dy: number, init?: { reason?: ViewportReason; event?: Event }): boolean;
  /** Zooms keeping the canvas point under `at` (client px) still. Defaults to the surface's center. */
  zoomTo(zoom: number, at?: { x: number; y: number }, init?: { reason?: ViewportReason; event?: Event }): boolean;
  zoomBy(factor: number, at?: { x: number; y: number }, init?: { reason?: ViewportReason; event?: Event }): boolean;
  /** One zoom step in (`zoomStep`, or ×1.25), announced. */
  zoomIn(init?: { reason?: ViewportReason; event?: Event; at?: { x: number; y: number } }): boolean;
  zoomOut(init?: { reason?: ViewportReason; event?: Event; at?: { x: number; y: number } }): boolean;
  canZoomIn(state?: S): boolean;
  canZoomOut(state?: S): boolean;
  /** Shows a canvas box whole and centered, no further in than `maxZoom` (default 1). */
  fit(rect: CanvasRect, options?: { padding?: number; maxZoom?: number; minZoom?: number; inset?: ViewportInset }, init?: { reason?: ViewportReason }): boolean;
  /** Pans the least that brings a box into view, with `padding` screen px around it (a focused node). */
  reveal(rect: CanvasRect, options?: { padding?: number }): boolean;
  wheel(event: WheelEvent): void;
  /** Pans while one pointer drags the surface and pinches with two. Call it for presses on empty space. */
  pointerdown(event: PointerEvent): void;
  /** `+`/`=` and `-` zoom at the center, `0` back to 100%. Returns whether it took the key. */
  keydown(event: KeyboardEvent): boolean;
  /** The world layer's style: one transform for every item. */
  style(state: S): CssDeclarations;
  /** The surface's attributes: `data-panning` and `touch-action: none`. */
  surfaceAttrs(state: S): Attrs;
}

const wheelUnit = (event: WheelEvent, surface: HTMLElement) => (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? surface.clientHeight : 1);
const center = (points: { x: number; y: number }[]) => ({
  x: points.reduce((sum, p) => sum + p.x, 0) / points.length,
  y: points.reduce((sum, p) => sum + p.y, 0) / points.length,
});
const spread = (points: { x: number; y: number }[]) => {
  const [a, b] = points;
  return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
};

/** Pans and zooms a canvas. */
export function createViewport<S extends object>(context: ManipulationContext<S>, options: ViewportOptions<S>): ViewportApi<S> {
  const { store } = context;
  const minZoom = () => options.minZoom?.() ?? 0.1;
  const maxZoom = () => options.maxZoom?.() ?? 4;
  const clampZoom = (zoom: number) => clamp(zoom, minZoom(), maxZoom());
  const session = createDragSession(context.onDestroy);
  const viewOf = (state: S) => (state[options.key] ?? { x: 0, y: 0, zoom: 1 }) as Viewport;
  const write = (value: Viewport, details: ViewportSetDetails) =>
    options.set ? options.set(value, details) : (store.set({ [options.key]: value } as Partial<S>), true);
  const frame = () => {
    const box = options.surface()?.getBoundingClientRect();
    return { left: box?.left ?? 0, top: box?.top ?? 0, width: box?.width ?? 0, height: box?.height ?? 0 };
  };
  let touched = false;
  let panning = false;
  const setPanning = (on: boolean) => {
    panning = on;
    if (options.panning) store.set({ [options.panning]: on } as Partial<S>);
  };

  // Pointers on the surface during a gesture, for a pan and a pinch. The first follows `bindDrag`; a second finger
  // has listeners of its own until it lifts.
  const pointers = new Map<number, { x: number; y: number }>();
  let gesture: { center: { x: number; y: number }; distance: number; view: Viewport } | null = null;
  let offSecond: (() => void) | undefined;
  context.onDestroy(() => offSecond?.());
  const begin = () => {
    const points = [...pointers.values()];
    gesture = points.length ? { center: center(points), distance: spread(points), view: api.get() } : null;
  };
  const follow = (event: Event) => {
    if (!gesture) return;
    const points = [...pointers.values()];
    const now = center(points);
    const { view } = gesture;
    if (points.length > 1 && gesture.distance) {
      const zoom = clampZoom(view.zoom * (spread(points) / gesture.distance));
      const box = frame();
      // The canvas point under the fingers' first center follows the center.
      const cx = (gesture.center.x - box.left - view.x) / view.zoom;
      const cy = (gesture.center.y - box.top - view.y) / view.zoom;
      api.setViewport({ x: now.x - box.left - cx * zoom, y: now.y - box.top - cy * zoom, zoom }, { reason: 'pinch', event });
    } else {
      api.setViewport({ x: view.x + now.x - gesture.center.x, y: view.y + now.y - gesture.center.y, zoom: view.zoom }, { reason: 'drag', event });
    }
  };

  const say = () => announce((options.message ?? sdkViewportZoom)(Math.round(api.get().zoom * 100)));
  const stepZoom = (direction: 1 | -1) => {
    const zoom = api.get().zoom;
    const step = options.zoomStep?.();
    if (step === undefined) return zoom * (direction > 0 ? 1.25 : 0.8);
    const precision = options.zoomPrecision ?? 0.1;
    return Number((Math.round((zoom + direction * step) / precision) * precision).toFixed(6));
  };

  const api: ViewportApi<S> = {
    get: () => viewOf(store.get()),
    touched: () => touched,
    toCanvas(clientX, clientY) {
      const { x, y, zoom } = api.get();
      const box = frame();
      return { x: (clientX - box.left - x) / zoom, y: (clientY - box.top - y) / zoom };
    },
    toScreen(point) {
      const { x, y, zoom } = api.get();
      const box = frame();
      return { x: point.x * zoom + x + box.left, y: point.y * zoom + y + box.top };
    },
    rectOf(el) {
      const box = el.getBoundingClientRect();
      const a = api.toCanvas(box.left, box.top);
      const b = api.toCanvas(box.right, box.bottom);
      return { left: a.x, top: a.y, right: b.x, bottom: b.y };
    },
    visible() {
      const { x, y, zoom } = api.get();
      const box = frame();
      return { left: -x / zoom, top: -y / zoom, right: (box.width - x) / zoom, bottom: (box.height - y) / zoom };
    },
    setViewport(value, init = {}) {
      const reason = init.reason ?? 'imperative';
      const next = { x: value.x, y: value.y, zoom: clampZoom(value.zoom) };
      const now = api.get();
      if (reason !== 'imperative' && reason !== 'fit') touched = true;
      if (next.x === now.x && next.y === now.y && next.zoom === now.zoom) return false;
      return write(next, detailsOf(reason, init.event));
    },
    panBy(dx, dy, init) {
      const { x, y, zoom } = api.get();
      return api.setViewport({ x: x + dx, y: y + dy, zoom }, init);
    },
    zoomTo(zoom, at, init) {
      const view = api.get();
      const box = frame();
      const px = (at?.x ?? box.left + box.width / 2) - box.left;
      const py = (at?.y ?? box.top + box.height / 2) - box.top;
      const next = clampZoom(zoom);
      const k = next / view.zoom;
      return api.setViewport({ x: px - (px - view.x) * k, y: py - (py - view.y) * k, zoom: next }, init);
    },
    zoomBy: (factor, at, init) => api.zoomTo(api.get().zoom * factor, at, init),
    zoomIn(init = {}) {
      const done = api.zoomTo(stepZoom(1), init.at, { reason: init.reason ?? 'zoom-button', event: init.event });
      if (done) say();
      return done;
    },
    zoomOut(init = {}) {
      const done = api.zoomTo(stepZoom(-1), init.at, { reason: init.reason ?? 'zoom-button', event: init.event });
      if (done) say();
      return done;
    },
    canZoomIn: (state = store.get()) => viewOf(state).zoom < maxZoom(),
    canZoomOut: (state = store.get()) => viewOf(state).zoom > minZoom(),
    fit(rect, fitOptions = {}, init = {}) {
      const box = frame();
      const inset = fitOptions.inset ?? {};
      const padding = fitOptions.padding ?? 32;
      const left = inset.left ?? 0;
      const top = inset.top ?? 0;
      const roomW = box.width - left - (inset.right ?? 0);
      const roomH = box.height - top - (inset.bottom ?? 0);
      const width = Math.max(rect.right - rect.left, 1);
      const height = Math.max(rect.bottom - rect.top, 1);
      const zoom = clamp(
        Math.min((roomW - padding * 2) / width, (roomH - padding * 2) / height, fitOptions.maxZoom ?? 1),
        fitOptions.minZoom ?? minZoom(),
        maxZoom(),
      );
      touched = false;
      return api.setViewport(
        { x: left + roomW / 2 - (rect.left + width / 2) * zoom, y: top + roomH / 2 - (rect.top + height / 2) * zoom, zoom },
        { reason: init.reason ?? 'fit' },
      );
    },
    reveal(rect, revealOptions = {}) {
      const { zoom } = api.get();
      const seen = api.visible();
      const pad = (revealOptions.padding ?? 24) / zoom;
      const shift = (low: number, high: number, from: number, to: number) =>
        high - low > to - from - pad * 2 ? (from + to) / 2 - (low + high) / 2 : low < from + pad ? from + pad - low : high > to - pad ? to - pad - high : 0;
      const dx = shift(rect.left, rect.right, seen.left, seen.right);
      const dy = shift(rect.top, rect.bottom, seen.top, seen.bottom);
      return dx || dy ? api.panBy(dx * zoom, dy * zoom, { reason: 'focus-in' }) : false;
    },
    wheel(event) {
      const surface = options.surface();
      if (!surface || event.defaultPrevented) return;
      // A plain wheel over a textarea or a card that can still scroll that way scrolls it; the canvas pans once it
      // reaches its end. Ctrl or Command with the wheel zooms the canvas wherever the pointer is (XG-07).
      if (!event.ctrlKey && !event.metaKey && scrollsInside(event, surface)) return;
      event.preventDefault();
      const unit = wheelUnit(event, surface);
      if (event.ctrlKey || event.metaKey) {
        const delta = clamp(event.deltaY * unit, -50, 50);
        api.zoomBy(Math.exp(-delta * 0.01), { x: event.clientX, y: event.clientY }, { reason: 'wheel', event });
      } else {
        api.panBy(-event.deltaX * unit, -event.deltaY * unit, { reason: 'wheel', event });
      }
    },
    pointerdown(event) {
      const surface = options.surface();
      if (!surface) return;
      // A second finger joins the running gesture as a pinch.
      if (session.active() && event.pointerType !== 'mouse' && !pointers.has(event.pointerId) && pointers.size === 1) {
        event.preventDefault();
        pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
        begin();
        const id = event.pointerId;
        const doc = surface.ownerDocument;
        const offs = [
          listen(doc, 'pointermove', (move) => {
            if (move.pointerId !== id || !pointers.has(id)) return;
            pointers.set(id, { x: move.clientX, y: move.clientY });
            follow(move);
          }),
          listen(doc, 'pointerup', (up) => up.pointerId === id && lift()),
          listen(doc, 'pointercancel', (up) => up.pointerId === id && lift()),
        ];
        const lift = () => {
          offs.forEach((off) => off());
          offSecond = undefined;
          pointers.delete(id);
          begin();
        };
        offSecond = lift;
        return;
      }
      if (!session.accepts(event)) return;
      options.feedback?.prime?.();
      const first = event.pointerId;
      const source = detailsOf('drag', event).source;
      session.start(surface, event, {
        threshold: options.threshold ?? 0,
        // The surface takes every touch (`touch-action: none`), so a finger pans at once, with no hold.
        hold: false,
        onStart: () => {
          pointers.set(first, { x: event.clientX, y: event.clientY });
          begin();
          setPanning(true);
          cueOf(options.feedback, { phase: 'trigger', target: 'canvas', source });
        },
        onMove: ({ x, y, event: move }) => {
          pointers.set(first, { x, y });
          follow(move);
        },
        onEnd: (end, { started, canceled }) => {
          offSecond?.();
          pointers.clear();
          gesture = null;
          if (!started) {
            if (!canceled) options.onTap?.(end);
            return;
          }
          setPanning(false);
          cueOf(options.feedback, { phase: canceled ? 'cancel' : 'rest', target: 'canvas', source });
        },
      });
    },
    keydown(event) {
      // A field inside the canvas (a node's name, a note) types these characters; a key another handler took is theirs (XG-07).
      if (event.defaultPrevented || hasCommandKey(event) || isComposing(event) || isTypingTarget(event.target)) return false;
      if (event.key === '+' || event.key === '=') {
        event.preventDefault();
        api.zoomIn({ reason: 'zoom-key', event });
        return true;
      }
      if (event.key === '-' || event.key === '_') {
        event.preventDefault();
        api.zoomOut({ reason: 'zoom-key', event });
        return true;
      }
      if (event.key === '0') {
        event.preventDefault();
        if (api.zoomTo(1, undefined, { reason: 'zoom-key', event })) say();
        return true;
      }
      return false;
    },
    style(state) {
      const { x, y, zoom } = viewOf(state);
      return { transform: `translate(${x}px, ${y}px) scale(${zoom})`, 'transform-origin': '0 0', '--sdk-canvas-zoom': zoom };
    },
    surfaceAttrs(state) {
      return {
        'data-panning': flagAttr(options.panning ? !!state[options.panning] : panning),
        style: { 'touch-action': 'none' },
      };
    },
  };
  return api;
}
