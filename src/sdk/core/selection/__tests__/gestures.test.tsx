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

// createLasso and createCellRange against plain DOM (dom project): pointer, touch, pen and keyboard paths, auto-scroll,
// feedback cues, RTL, IME, controlled values and cleanup.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isDragPress, isDragging } from '../../drag/bindDrag.ts';
import { createStore } from '../../kernel/store.ts';
import { bindLayer } from '../../popups/bindLayer.ts';
import { createCellRange, type CellRange, type CellRangeOptions, type GridCell } from '../cellRange.ts';
import { createLasso, polygonTouchesRect, rectsTouch, type LassoDraft, type LassoItem, type LassoOptions, type LassoRect } from '../lasso.ts';

// ── jsdom helpers: it has no layout and may lack PointerEvent ─────────────────────────────────────────

interface PointerInit {
  x?: number;
  y?: number;
  pointerId?: number;
  pointerType?: 'mouse' | 'pen' | 'touch';
  button?: number;
  buttons?: number;
  shiftKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
}

/** A pointer event with the fields the gestures read, built on MouseEvent where PointerEvent is missing. */
function pointer(type: string, init: PointerInit = {}): PointerEvent {
  const base: MouseEventInit = {
    bubbles: true,
    cancelable: true,
    clientX: init.x ?? 0,
    clientY: init.y ?? 0,
    button: init.button ?? 0,
    buttons: init.buttons ?? (type === 'pointerup' ? 0 : 1),
    shiftKey: init.shiftKey,
    ctrlKey: init.ctrlKey,
    metaKey: init.metaKey,
  };
  const Ctor = (globalThis as { PointerEvent?: typeof PointerEvent }).PointerEvent;
  const event = Ctor
    ? new Ctor(type, { ...base, pointerId: init.pointerId ?? 1, pointerType: init.pointerType ?? 'mouse' })
    : (new MouseEvent(type, base) as PointerEvent);
  if (!Ctor) {
    Object.defineProperty(event, 'pointerId', { value: init.pointerId ?? 1 });
    Object.defineProperty(event, 'pointerType', { value: init.pointerType ?? 'mouse' });
  }
  return event;
}

/** Gives an element a fixed box, since jsdom lays nothing out. */
function place(el: Element, left: number, top: number, width: number, height: number): void {
  const rect = { left, top, width, height, right: left + width, bottom: top + height, x: left, y: top };
  (el as HTMLElement).getBoundingClientRect = () => ({ ...rect, toJSON: () => rect }) as DOMRect;
}

/**
 * Makes `scrollTop` and `scrollLeft` writable numbers clamped to `[0, max]`, as a real scroller's are, and makes the
 * element read as a scroller (overflow auto, content taller than its 300px box), as `createAutoScroll` checks.
 */
function scrollable(el: HTMLElement, max = 1000): void {
  let top = 0;
  let left = 0;
  el.style.overflowX = 'auto';
  el.style.overflowY = 'auto';
  Object.defineProperty(el, 'clientHeight', { configurable: true, value: 300 });
  Object.defineProperty(el, 'clientWidth', { configurable: true, value: 300 });
  Object.defineProperty(el, 'scrollHeight', { configurable: true, value: 300 + max });
  Object.defineProperty(el, 'scrollWidth', { configurable: true, value: 300 + max });
  Object.defineProperty(el, 'scrollTop', { configurable: true, get: () => top, set: (v: number) => {
      top = Math.max(0, Math.min(max, v));
    } });
  Object.defineProperty(el, 'scrollLeft', { configurable: true, get: () => left, set: (v: number) => {
      left = Math.max(0, Math.min(max, v));
    } });
}

/** Counts listeners added to and removed from a target, so a test can prove a gesture left none behind. */
function trackListeners(target: EventTarget) {
  const live = new Map<string, number>();
  const add = target.addEventListener.bind(target);
  const remove = target.removeEventListener.bind(target);
  const keyOf = (type: string, options?: boolean | AddEventListenerOptions | EventListenerOptions) =>
    `${type}:${typeof options === 'boolean' ? options : !!options?.capture}`;
  const handlers = new Map<string, Set<EventListenerOrEventListenerObject>>();
  target.addEventListener = (type: string, fn: EventListenerOrEventListenerObject | null, options?: boolean | AddEventListenerOptions) => {
    if (fn) {
      const k = keyOf(type, options);
      const set = handlers.get(k) ?? new Set();
      if (!set.has(fn)) live.set(k, (live.get(k) ?? 0) + 1);
      set.add(fn);
      handlers.set(k, set);
    }
    add(type, fn, options);
  };
  target.removeEventListener = (type: string, fn: EventListenerOrEventListenerObject | null, options?: boolean | EventListenerOptions) => {
    if (fn) {
      const k = keyOf(type, options);
      if (handlers.get(k)?.delete(fn)) live.set(k, (live.get(k) ?? 1) - 1);
    }
    remove(type, fn, options);
  };
  return {
    /** Listeners still attached, by `type:capture`. */
    live: () => [...live.entries()].filter(([, count]) => count > 0).map(([k]) => k),
    restore() {
      target.addEventListener = add;
      target.removeEventListener = remove;
    },
  };
}

// Every behavior a test made is destroyed after it, so a gesture left open never reaches the next test.
const cleanups: (() => void)[] = [];
afterEach(() => {
  cleanups.splice(0).forEach((fn) => fn());
  document.body.innerHTML = '';
  vi.useRealTimers();
});

const frames = (n = 3) => new Promise<void>((resolve) => setTimeout(resolve, 20 * n));

// ── createLasso ───────────────────────────────────────────────────────────────────────────────────────

type LassoState = { selected: string[]; draft: LassoDraft | null };

/** A 300x300 surface at (0, 0) with four 40px tiles: a (10,10) b (100,10) c (10,100) d (200,200). */
function lassoSetup(options: Partial<LassoOptions<LassoState>> = {}, selected: string[] = []) {
  document.body.innerHTML = `<div id="surface" style="position:relative"><div data-k="a"></div><div data-k="b"></div><div data-k="c"></div><div data-k="d"></div></div><button id="out">out</button>`;
  const surface = document.getElementById('surface') as HTMLElement;
  place(surface, 0, 0, 300, 300);
  const spots: Record<string, [number, number]> = { a: [10, 10], b: [100, 10], c: [10, 100], d: [200, 200] };
  const items = Object.entries(spots).map(([key, [x, y]]) => {
    const el = surface.querySelector<HTMLElement>(`[data-k="${key}"]`) as HTMLElement;
    place(el, x, y, 40, 40);
    return { key, el };
  });
  const store = createStore<LassoState>({ selected, draft: null });
  const destroyers: (() => void)[] = [];
  const set = vi.fn((keys: string[]) => {
    store.set({ selected: keys });
    return true;
  });
  const lasso = createLasso<LassoState>(
    { store, onDestroy: (fn) => destroyers.push(fn) },
    { draft: 'draft', items: () => items, selected: () => store.get().selected, set, ...options },
  );
  const down = (init: PointerInit) => {
    const event = pointer('pointerdown', init);
    surface.dispatchEvent(event);
    return lasso.pointerdown(event, surface);
  };
  const move = (init: PointerInit) => document.dispatchEvent(pointer('pointermove', init));
  const up = (init: PointerInit) => document.dispatchEvent(pointer('pointerup', init));
  const destroy = () => destroyers.splice(0).forEach((fn) => fn());
  cleanups.push(destroy);
  return { store, lasso, surface, set, down, move, up, destroy };
}

describe('createLasso', () => {
  it('waits for the 6px drag slop, then selects every item the rectangle touches, once, on release', () => {
    const { store, set, down, move, up } = lassoSetup();
    down({ x: 5, y: 5 });
    move({ x: 9, y: 9 });
    expect(store.get().draft).toBeNull();
    move({ x: 120, y: 60 });
    expect(store.get().draft?.keys).toEqual(['a', 'b']);
    expect(set).not.toHaveBeenCalled();
    up({ x: 120, y: 60 });
    expect(set).toHaveBeenCalledTimes(1);
    expect(set).toHaveBeenCalledWith(['a', 'b'], expect.objectContaining({ reason: 'lasso', source: 'mouse' }));
    expect(store.get().draft).toBeNull();
  });

  it('announces the count from the copy file when the selection goes through', async () => {
    const { down, move, up } = lassoSetup();
    down({ x: 5, y: 5 });
    move({ x: 60, y: 140 });
    up({ x: 60, y: 140 });
    await frames(1);
    expect(document.querySelector('[data-sdk-announcer="polite"]')?.textContent).toBe('2 items selected');
  });

  it('Escape lets go without selecting, keeps the press from the page, and eats the click of the release', () => {
    const { store, set, down, move, up } = lassoSetup({}, ['d']);
    const pageKeys = vi.fn();
    document.body.addEventListener('keydown', pageKeys);
    down({ x: 5, y: 5 });
    move({ x: 120, y: 120 });
    const esc = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    document.getElementById('out')?.dispatchEvent(esc);
    expect(esc.defaultPrevented).toBe(true);
    expect(pageKeys).not.toHaveBeenCalled();
    expect(store.get().draft).toBeNull();
    up({ x: 120, y: 120 });
    const click = vi.fn();
    document.body.addEventListener('click', click);
    document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(click).not.toHaveBeenCalled();
    expect(set).not.toHaveBeenCalled();
    expect(store.get().selected).toEqual(['d']);
  });

  it('Shift adds to the selection and Ctrl toggles against it', () => {
    const shift = lassoSetup({}, ['d']);
    shift.down({ x: 5, y: 5, shiftKey: true });
    shift.move({ x: 60, y: 60 });
    expect(shift.store.get().draft).toMatchObject({ keys: ['d', 'a'], mode: 'add' });
    shift.up({ x: 60, y: 60 });
    expect(shift.store.get().selected).toEqual(['d', 'a']);

    const toggle = lassoSetup({}, ['a', 'd']);
    toggle.down({ x: 5, y: 5, ctrlKey: true });
    toggle.move({ x: 150, y: 60 });
    toggle.up({ x: 150, y: 60 });
    expect(toggle.store.get().selected).toEqual(['d', 'b']);
  });

  it('filters items that are not selectable (disabled items)', () => {
    const { store, down, move } = lassoSetup({ selectable: (key) => key !== 'b' });
    down({ x: 5, y: 5 });
    move({ x: 150, y: 150 });
    expect(store.get().draft?.keys).toEqual(['a', 'c']);
  });

  it('lasso selects an SVG path or rotated item by its real shape through a `hit` callback', () => {
    // Tile b is a diamond inside its box: the rectangle grazes the box's corner but not the shape.
    const hit = (item: LassoItem, rect: LassoRect) =>
      item.key === 'b'
        ? polygonTouchesRect(
            [
              { x: 120, y: 10 },
              { x: 140, y: 30 },
              { x: 120, y: 50 },
              { x: 100, y: 30 },
            ],
            rect,
          )
        : rectsTouch(item.rect, rect);
    const { store, down, move } = lassoSetup({ hit });
    down({ x: 5, y: 5 });
    move({ x: 104, y: 14 });
    expect(store.get().draft?.keys).toEqual(['a']);
    move({ x: 115, y: 25 });
    expect(store.get().draft?.keys).toEqual(['a', 'b']);
  });

  it('lasso scrolls the surface when the pointer nears an edge and keeps the rectangle growing', async () => {
    const { store, surface, down, move, up, set } = lassoSetup();
    scrollable(surface);
    down({ x: 5, y: 5 });
    move({ x: 60, y: 295 }); // 5px from the bottom edge: inside the 48px zone
    const first = store.get().draft?.bottom ?? 0;
    await frames(4);
    expect(surface.scrollTop).toBeGreaterThan(0);
    expect(store.get().draft?.bottom ?? 0).toBeGreaterThan(first);
    expect(store.get().draft?.bottom).toBe(295 + surface.scrollTop);
    up({ x: 60, y: 295 });
    expect(set).toHaveBeenCalled();
  });

  it('auto-scroll is time-based and runs at half speed under reduced motion', () => {
    // Manual frames with timestamps, so the distance per frame is exact.
    const queue = new Map<number, FrameRequestCallback>();
    let id = 0;
    let now = 0;
    const raf = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      queue.set(++id, cb);
      return id;
    });
    const caf = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((handle) => {
      queue.delete(handle);
    });
    const run = (n: number, ms: number) => {
      for (let i = 0; i < n; i++) {
        now += ms;
        const due = [...queue.values()];
        queue.clear();
        due.forEach((cb) => cb(now));
      }
    };
    try {
      const distance = (reduced: boolean, ms: number) => {
        const { surface, down, move, up, destroy } = lassoSetup({ feedback: { reducedMotion: () => reduced } });
        scrollable(surface);
        down({ x: 5, y: 5 });
        move({ x: 60, y: 299 });
        run(12, ms);
        const scrolled = surface.scrollTop;
        up({ x: 60, y: 299 });
        destroy();
        return scrolled;
      };
      const full = distance(false, 1000 / 60);
      const half = distance(true, 1000 / 60);
      expect(full).toBeGreaterThan(100);
      expect(half).toBeGreaterThan(0);
      expect(half / full).toBeGreaterThan(0.4);
      expect(half / full).toBeLessThan(0.6);
      // A 120 Hz screen scrolls as far in the same time as a 60 Hz one (the old per-frame step went twice as far).
      const fast = distance(false, 1000 / 120);
      const sameTime = full / 2; // 12 frames at 120 Hz last as long as 6 at 60 Hz
      expect(Math.abs(fast - sameTime)).toBeLessThan(full * 0.15);
    } finally {
      raf.mockRestore();
      caf.mockRestore();
    }
  });

  it('touch scrolls on a quick move, and draws after a 300ms long press (the drag family hold)', () => {
    vi.useFakeTimers();
    const { store, down, move, up, set } = lassoSetup();
    expect(down({ x: 5, y: 5, pointerType: 'touch' })).toBe(true);
    move({ x: 40, y: 40, pointerType: 'touch' }); // moved before the hold: a scroll
    vi.advanceTimersByTime(600);
    expect(store.get().draft).toBeNull();
    up({ x: 40, y: 40, pointerType: 'touch' });

    down({ x: 5, y: 5, pointerType: 'touch', pointerId: 2 });
    vi.advanceTimersByTime(299);
    expect(store.get().draft).toBeNull();
    vi.advanceTimersByTime(1);
    const scroll = new Event('touchmove', { cancelable: true });
    document.dispatchEvent(scroll);
    expect(scroll.defaultPrevented).toBe(true);
    move({ x: 60, y: 60, pointerType: 'touch', pointerId: 2 });
    expect(store.get().draft?.keys).toEqual(['a']);
    up({ x: 60, y: 60, pointerType: 'touch', pointerId: 2 });
    expect(set).toHaveBeenCalledWith(['a'], expect.objectContaining({ source: 'touch' }));
  });

  it('a pen draws like a mouse, but never with its eraser or a secondary button', () => {
    const { down, store, move, up } = lassoSetup();
    expect(down({ x: 5, y: 5, pointerType: 'pen', buttons: 32 })).toBe(false);
    expect(down({ x: 5, y: 5, button: 2 })).toBe(false);
    expect(down({ x: 5, y: 5, pointerType: 'pen' })).toBe(true);
    move({ x: 60, y: 60, pointerType: 'pen' });
    expect(store.get().draft?.keys).toEqual(['a']);
    up({ x: 60, y: 60, pointerType: 'pen' });
  });

  it('cues feedback at trigger, nudge, rest and cancel', () => {
    const cue = vi.fn();
    const { down, move, up } = lassoSetup({ feedback: { cue } });
    down({ x: 5, y: 5 });
    move({ x: 60, y: 60 });
    move({ x: 150, y: 60 });
    up({ x: 150, y: 60 });
    expect(cue.mock.calls.map(([c]) => c.phase)).toEqual(['trigger', 'nudge', 'rest']);
    expect(cue.mock.calls[0]?.[0]).toMatchObject({ target: 'lasso', source: 'mouse' });
    cue.mockClear();
    down({ x: 5, y: 5 });
    move({ x: 60, y: 60 });
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(cue.mock.calls.map(([c]) => c.phase)).toEqual(['trigger', 'cancel']);
  });

  it('draws in physical coordinates under dir=rtl', () => {
    const { store, surface, lasso, down, move } = lassoSetup();
    surface.setAttribute('dir', 'rtl');
    down({ x: 200, y: 5 });
    move({ x: 90, y: 60 });
    expect(lasso.style(store.get())).toMatchObject({ left: '90px', top: '5px', width: '110px', height: '55px', position: 'absolute' });
    expect(store.get().draft?.keys).toEqual(['b']);
  });

  it('style hides the rectangle while none is drawn; touches reads the draft', () => {
    const { store, lasso, down, move } = lassoSetup();
    expect(lasso.style(store.get())).toEqual({ display: 'none' });
    down({ x: 5, y: 5 });
    move({ x: 60, y: 60 });
    expect(lasso.touches(store.get(), 'a')).toBe(true);
    expect(lasso.touches(store.get(), 'b')).toBe(false);
    expect(lasso.active()).toBe(true);
  });

  it('reads items from a part through context.elements', () => {
    document.body.innerHTML = '<div id="s"><i id="x"></i></div>';
    const s = document.getElementById('s') as HTMLElement;
    const x = document.getElementById('x') as HTMLElement;
    place(s, 0, 0, 100, 100);
    place(x, 10, 10, 10, 10);
    const store = createStore<LassoState>({ selected: [], draft: null });
    const lasso = createLasso<LassoState>(
      { store, onDestroy: () => {}, elements: () => [{ name: 'tile', key: 'x', el: x, props: {} }] },
      { draft: 'draft', part: 'tile', selected: () => [], set: () => true },
    );
    lasso.pointerdown(pointer('pointerdown', { x: 0, y: 0 }), s);
    document.dispatchEvent(pointer('pointermove', { x: 50, y: 50 }));
    expect(store.get().draft?.keys).toEqual(['x']);
    document.dispatchEvent(pointer('pointerup', { x: 50, y: 50 }));
    expect(lasso.active()).toBe(false);
  });

  it('cleanup: destroy mid-drag leaves no listener or timer and clears the draft', () => {
    vi.useFakeTimers();
    const tracked = trackListeners(document);
    try {
      const { store, down, move, destroy } = lassoSetup();
      down({ x: 5, y: 5, pointerType: 'touch' }); // a hold timer is waiting
      expect(vi.getTimerCount()).toBeGreaterThan(0);
      destroy();
      expect(vi.getTimerCount()).toBe(0);
      expect(tracked.live()).toEqual([]);
      const again = lassoSetup();
      again.down({ x: 5, y: 5 });
      again.move({ x: 60, y: 60 });
      expect(again.store.get().draft).not.toBeNull();
      again.destroy();
      expect(again.store.get().draft).toBeNull();
      expect(tracked.live()).toEqual([]);
      expect(store.get().draft).toBeNull();
      move({ x: 90, y: 90 });
    } finally {
      tracked.restore();
    }
  });

  it('cleanup: an Escape-canceled drag keeps only the click swallow, which leaves once that pointer lifts', async () => {
    const tracked = trackListeners(document);
    try {
      const { down, move, up, destroy } = lassoSetup();
      down({ x: 5, y: 5 });
      move({ x: 60, y: 60 });
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      // bindDrag's swallowNextClick waits for the release, whatever happens to the lasso.
      expect(tracked.live().sort()).toEqual(['click:true', 'pointercancel:true', 'pointerdown:true', 'pointerup:true']);
      destroy();
      up({ x: 60, y: 60 });
      await frames(1);
      expect(tracked.live()).toEqual([]);
    } finally {
      tracked.restore();
    }
  });
});

// ── createCellRange ───────────────────────────────────────────────────────────────────────────────────

type GridState = { range: CellRange | null; active: GridCell | null };

/** A 4x5 grid of 50x20 cells at the page's origin, each bound to the range. */
function gridSetup(options: Partial<CellRangeOptions<GridState>> = {}, dir = 'ltr') {
  const rows = 4;
  const cols = 5;
  document.body.innerHTML = `<div role="grid" dir="${dir}" id="grid">${Array.from({ length: rows }, (_, r) => `<div role="row">${Array.from({ length: cols }, (_, c) => `<div role="gridcell" tabindex="-1" data-cell="${r}:${c}">${r}${c}</div>`).join('')}</div>`).join('')}</div>`;
  const store = createStore<GridState>({ range: null, active: null });
  const destroyers: (() => void)[] = [];
  const onRangeChange = vi.fn();
  const range = createCellRange<GridState>(
    { store, onDestroy: (fn) => destroyers.push(fn), options: () => ({ onRangeChange }) },
    { key: 'range', active: 'active', rows: () => rows, cols: () => cols, ...options },
  );
  const cell = (r: number, c: number) => document.querySelector<HTMLElement>(`[data-cell="${r}:${c}"]`) as HTMLElement;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      place(cell(r, c), c * 50, r * 20, 50, 20);
      range.bind(cell(r, c), { row: r, col: c });
    }
  }
  const key = (k: string, init: KeyboardEventInit = {}) => {
    const target = document.activeElement as HTMLElement;
    const event = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init });
    target.dispatchEvent(event);
    return { handled: range.keydown(Object.defineProperty(event, 'target', { value: target })), event };
  };
  const down = (r: number, c: number, init: PointerInit = {}) => {
    const event = pointer('pointerdown', { x: c * 50 + 25, y: r * 20 + 10, ...init });
    return range.pointerdown(event, { row: r, col: c });
  };
  const moveTo = (r: number, c: number, init: PointerInit = {}) => document.dispatchEvent(pointer('pointermove', { x: c * 50 + 25, y: r * 20 + 10, ...init }));
  const upAt = (r: number, c: number, init: PointerInit = {}) => document.dispatchEvent(pointer('pointerup', { x: c * 50 + 25, y: r * 20 + 10, ...init }));
  const destroy = () => destroyers.splice(0).forEach((fn) => fn());
  cleanups.push(destroy);
  return { store, range, cell, key, down, moveTo, upAt, onRangeChange, destroy };
}

describe('createCellRange', () => {
  it('a press makes the cell active and moves focus; dragging paints the range to the cell under the pointer', () => {
    const { store, range, cell, down, moveTo, upAt } = gridSetup();
    down(1, 1);
    expect(store.get().active).toEqual({ row: 1, col: 1 });
    expect(document.activeElement).toBe(cell(1, 1));
    moveTo(2, 3);
    expect(store.get().range).toEqual({ anchor: { row: 1, col: 1 }, end: { row: 2, col: 3 } });
    upAt(2, 3);
    expect(range.painting()).toBe(false);
    expect(range.cellAttrs(store.get(), { row: 2, col: 3 })).toMatchObject({ 'aria-selected': 'true', 'data-range-edge': 'right bottom' });
    expect(range.cellAttrs(store.get(), { row: 1, col: 1 })).toMatchObject({ 'data-active': '', 'data-range-edge': 'top left' });
    expect(range.cellAttrs(store.get(), { row: 0, col: 0 })).toEqual({ 'aria-selected': 'false', 'data-active': undefined });
  });

  it('Shift+click stretches the range from the active cell', () => {
    const { store, down } = gridSetup();
    down(0, 0);
    document.dispatchEvent(pointer('pointerup', { x: 25, y: 10 }));
    down(3, 2, { shiftKey: true });
    expect(store.get().range).toEqual({ anchor: { row: 0, col: 0 }, end: { row: 3, col: 2 } });
  });

  it('keys: Shift+arrows grow, RTL swaps Left and Right, and the change is read out', async () => {
    const ltr = gridSetup();
    ltr.down(1, 1);
    ltr.upAt(1, 1);
    ltr.key('ArrowRight', { shiftKey: true });
    expect(ltr.store.get().range?.end).toEqual({ row: 1, col: 2 });
    await frames(1);
    expect(document.querySelector('[data-sdk-announcer="polite"]')?.textContent).toBe('1 row by 2 columns selected');

    const rtl = gridSetup({}, 'rtl');
    rtl.down(1, 1);
    rtl.upAt(1, 1);
    rtl.key('ArrowRight', { shiftKey: true });
    expect(rtl.store.get().range?.end).toEqual({ row: 1, col: 0 });
    rtl.key('ArrowLeft');
    expect(rtl.store.get().active).toEqual({ row: 1, col: 2 });
    expect(document.activeElement).toBe(rtl.cell(1, 2));
  });

  it('reports each change through on<Key>Change, with reason and source', () => {
    const { down, moveTo, onRangeChange } = gridSetup();
    down(0, 0);
    moveTo(1, 1);
    expect(onRangeChange).toHaveBeenLastCalledWith({ anchor: { row: 0, col: 0 }, end: { row: 1, col: 1 } }, expect.objectContaining({ reason: 'drag', source: 'mouse' }));
  });

  it('controlled: a range the owner refuses is not written', () => {
    const store = createStore<GridState>({ range: null, active: { row: 0, col: 0 } });
    const range = createCellRange<GridState>(
      { store, onDestroy: () => {}, options: () => ({ range: null }), isControlled: (k) => k === 'range' },
      { key: 'range', active: 'active', rows: () => 3, cols: () => 3 },
    );
    expect(range.select({ anchor: { row: 0, col: 0 }, end: { row: 1, col: 1 } })).toBe(true);
    expect(store.get().range).toBeNull();
  });

  it('Escape during a paint drops the painted range and cues cancel; a finished paint cues trigger, nudge, rest', () => {
    const cue = vi.fn();
    const { store, down, moveTo, upAt } = gridSetup({ feedback: { cue } });
    down(0, 0);
    moveTo(1, 1);
    moveTo(2, 2);
    upAt(2, 2);
    expect(cue.mock.calls.map(([c]) => c.phase)).toEqual(['trigger', 'nudge', 'rest']);
    expect(cue.mock.calls[0]?.[0]).toMatchObject({ target: 'range' });
    cue.mockClear();
    down(0, 0);
    moveTo(3, 3);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(store.get().range).toBeNull();
    expect(cue.mock.calls.map(([c]) => c.phase)).toEqual(['trigger', 'cancel']);
  });

  it('touch long-press starts a range and handles extend it', () => {
    vi.useFakeTimers();
    const { store, range, down, moveTo, upAt, cell } = gridSetup();
    down(1, 1, { pointerType: 'touch' });
    expect(store.get().active).toEqual({ row: 1, col: 1 }); // a tap makes the cell active at once
    vi.advanceTimersByTime(500);
    expect(store.get().range).toEqual({ anchor: { row: 1, col: 1 }, end: { row: 1, col: 1 } });
    moveTo(2, 2, { pointerType: 'touch' });
    upAt(2, 2, { pointerType: 'touch' });
    expect(store.get().range?.end).toEqual({ row: 2, col: 2 });
    // The handle sits on the range's bottom end corner; dragging it moves the end, keeping the anchor.
    expect(range.handleCell(store.get())).toEqual({ row: 2, col: 2 });
    const grab = pointer('pointerdown', { x: 125, y: 50, pointerType: 'touch', pointerId: 7 });
    expect(range.handlePointerdown(grab)).toBe(true);
    moveTo(3, 4, { pointerType: 'touch', pointerId: 7 });
    upAt(3, 4, { pointerType: 'touch', pointerId: 7 });
    expect(store.get().range).toEqual({ anchor: { row: 1, col: 1 }, end: { row: 3, col: 4 } });
    expect(cell(3, 4)).toBeTruthy();
  });

  it('a touch move before the hold is a scroll and paints nothing', () => {
    vi.useFakeTimers();
    const { store, down, moveTo } = gridSetup();
    down(0, 0, { pointerType: 'touch' });
    moveTo(2, 2, { pointerType: 'touch' });
    vi.advanceTimersByTime(600);
    expect(store.get().range).toBeNull();
  });

  it('Escape on a handle drag puts the range back as it was', () => {
    const { store, range } = gridSetup();
    range.select({ anchor: { row: 0, col: 0 }, end: { row: 1, col: 1 } });
    range.handlePointerdown(pointer('pointerdown', { x: 75, y: 30 }));
    document.dispatchEvent(pointer('pointermove', { x: 225, y: 70 }));
    expect(store.get().range?.end).toEqual({ row: 3, col: 4 });
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(store.get().range).toEqual({ anchor: { row: 0, col: 0 }, end: { row: 1, col: 1 } });
  });

  it('leaves keys typed into an editor inside a cell alone', () => {
    const { range, cell } = gridSetup();
    const input = document.createElement('input');
    cell(0, 0).append(input);
    const event = new KeyboardEvent('keydown', { key: 'ArrowRight', shiftKey: true, cancelable: true });
    Object.defineProperty(event, 'target', { value: input });
    expect(range.keydown(event)).toBe(false);
  });

  it('works beside a grid focus behavior that keeps the active cell', () => {
    const store = createStore<GridState>({ range: null, active: null });
    let active: GridCell | null = { row: 0, col: 0 };
    const grid = {
      active: () => active,
      focus: vi.fn((cell: GridCell) => {
        active = cell;
      }),
      keydown: vi.fn((event: KeyboardEvent) => event.key === 'ArrowDown' && ((active = { row: (active?.row ?? 0) + 1, col: active?.col ?? 0 }), true)),
    };
    const range = createCellRange<GridState>({ store, onDestroy: () => {} }, { key: 'range', grid, rows: () => 3, cols: () => 3, announce: false });
    range.keydown(new KeyboardEvent('keydown', { key: 'ArrowRight', shiftKey: true }));
    expect(store.get().range).toEqual({ anchor: { row: 0, col: 0 }, end: { row: 0, col: 1 } });
    range.keydown(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
    expect(grid.keydown).toHaveBeenCalled();
    expect(store.get().range).toBeNull();
    expect(range.active()).toEqual({ row: 1, col: 0 });
  });

  it('cleanup: destroy mid-paint leaves no listener or timer', () => {
    vi.useFakeTimers();
    const tracked = trackListeners(document);
    try {
      const { down, destroy, range } = gridSetup();
      down(0, 0, { pointerType: 'touch' });
      vi.advanceTimersByTime(1); // jsdom's own focus timer
      expect(vi.getTimerCount()).toBe(1); // the long-press hold
      destroy();
      expect(vi.getTimerCount()).toBe(0);
      expect(tracked.live()).toEqual([]);
      expect(range.painting()).toBe(false);
    } finally {
      tracked.restore();
    }
  });
});

// ── Review findings ─────────────────────────────────────────────────────────────────────────

describe('review wave 1: the pointer follower runs on bindDrag (B3, M6)', () => {
  it('B3: Escape during a lasso inside a modal layer cancels the lasso and leaves the dialog open', () => {
    const { store, surface, set, down, move, up } = lassoSetup();
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    document.body.append(dialog);
    dialog.append(surface);
    const onDismiss = vi.fn();
    const unbind = bindLayer(dialog, { modal: true, onDismiss });
    cleanups.push(unbind);
    down({ x: 5, y: 5 });
    move({ x: 120, y: 120 });
    expect(isDragging()).toBe(true);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(onDismiss).not.toHaveBeenCalled();
    expect(store.get().draft).toBeNull();
    up({ x: 120, y: 120 });
    expect(set).not.toHaveBeenCalled();
    expect(isDragging()).toBe(false);
  });

  it('B3: Escape during a cell paint inside a modal layer leaves the dialog open', () => {
    const { range, down, moveTo, upAt, store } = gridSetup();
    const grid = document.getElementById('grid') as HTMLElement;
    const onDismiss = vi.fn();
    cleanups.push(bindLayer(grid, { modal: true, onDismiss }));
    down(0, 0);
    moveTo(2, 3);
    expect(range.painting()).toBe(true);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(onDismiss).not.toHaveBeenCalled();
    expect(range.painting()).toBe(false);
    expect(store.get().range).toBeNull();
    upAt(2, 3);
  });

  it('M6: the window losing focus or the tab hiding cancels a lasso, so a later move with no button commits nothing', () => {
    const cue = vi.fn();
    const { store, set, down, move } = lassoSetup({ feedback: { cue } });
    down({ x: 5, y: 5 });
    move({ x: 120, y: 120 });
    window.dispatchEvent(new Event('blur'));
    expect(store.get().draft).toBeNull();
    move({ x: 130, y: 130, buttons: 0 });
    expect(set).not.toHaveBeenCalled();
    expect(cue.mock.calls.map(([c]) => c.phase)).toEqual(['trigger', 'cancel']);

    down({ x: 5, y: 5, pointerType: 'pen', pointerId: 7 });
    move({ x: 120, y: 120, pointerType: 'pen', pointerId: 7 });
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
    try {
      document.dispatchEvent(new Event('visibilitychange'));
    } finally {
      Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
    }
    expect(store.get().draft).toBeNull();
    expect(set).not.toHaveBeenCalled();
  });

  it('M6: the press is marked for isDragPress, so an outer gesture leaves it alone', () => {
    const { surface, lasso } = lassoSetup();
    const event = new (globalThis.PointerEvent ?? MouseEvent)('pointerdown', { bubbles: true, button: 0, buttons: 1 }) as PointerEvent;
    surface.dispatchEvent(event);
    lasso.pointerdown(event, surface);
    expect(isDragPress(event)).toBe(true);
  });
});

describe('review wave 1: createCellRange keeps its active cell through createGridFocus (M8)', () => {
  it('M8: PageDown to an unrendered row reveals it and focuses the cell once it renders', () => {
    document.body.innerHTML = '<div role="grid" id="g"></div>';
    const gridEl = document.getElementById('g') as HTMLElement;
    const store = createStore<GridState>({ range: null, active: null });
    const destroyers: (() => void)[] = [];
    cleanups.push(() => destroyers.splice(0).forEach((fn) => fn()));
    const render = (row: number) => {
      const el = document.createElement('div');
      el.setAttribute('role', 'gridcell');
      el.tabIndex = -1;
      el.dataset.cell = `${row}:0`;
      gridEl.append(el);
      range.bind(el, { row, col: 0 });
      return el;
    };
    const reveal = vi.fn((cell: GridCell) => {
      if (!gridEl.querySelector(`[data-cell="${cell.row}:0"]`)) render(cell.row);
    });
    const range = createCellRange<GridState>(
      { store, onDestroy: (fn) => destroyers.push(fn) },
      { key: 'range', active: 'active', rows: () => 100, cols: () => 1, pageRows: () => 50, reveal },
    );
    const first = render(0);
    first.focus();
    range.pointerdown(pointer('pointerdown', { x: 0, y: 0 }), { row: 0, col: 0 });
    document.dispatchEvent(pointer('pointerup', { x: 0, y: 0 }));
    const event = new KeyboardEvent('keydown', { key: 'PageDown', bubbles: true, cancelable: true });
    Object.defineProperty(event, 'target', { value: first });
    expect(range.keydown(event)).toBe(true);
    expect(reveal).toHaveBeenCalledWith({ row: 50, col: 0 });
    expect(store.get().active).toEqual({ row: 50, col: 0 });
    expect(document.activeElement?.getAttribute('data-cell')).toBe('50:0');
  });

  it('M8: Ctrl+arrows are left to the page, as createGridFocus leaves them', () => {
    const { cell, key, store, down, upAt } = gridSetup();
    down(1, 1);
    upAt(1, 1);
    cell(1, 1).focus();
    const { handled } = key('ArrowDown', { ctrlKey: true });
    expect(handled).toBe(false);
    expect(store.get().active).toEqual({ row: 1, col: 1 });
  });

  it('M8: without an `active` key the cell is still tracked (own store) and keeps one tab stop', () => {
    document.body.innerHTML = '<div role="grid"><div role="gridcell" id="a"></div><div role="gridcell" id="b"></div></div>';
    const a = document.getElementById('a') as HTMLElement;
    const b = document.getElementById('b') as HTMLElement;
    a.tabIndex = -1;
    b.tabIndex = -1;
    const store = createStore<{ range: CellRange | null }>({ range: null });
    const destroyers: (() => void)[] = [];
    cleanups.push(() => destroyers.splice(0).forEach((fn) => fn()));
    const range = createCellRange<{ range: CellRange | null }>(
      { store, onDestroy: (fn) => destroyers.push(fn) },
      { key: 'range', rows: () => 1, cols: () => 2 },
    );
    range.bind(a, { row: 0, col: 0 });
    range.bind(b, { row: 0, col: 1 });
    a.focus();
    const event = new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true });
    Object.defineProperty(event, 'target', { value: a });
    expect(range.keydown(event)).toBe(true);
    expect(range.active()).toEqual({ row: 0, col: 1 });
    expect(document.activeElement).toBe(b);
    expect(range.tabIndex(store.get(), { row: 0, col: 1 })).toBe(0);
    expect(range.tabIndex(store.get(), { row: 0, col: 0 })).toBe(-1);
  });
});
