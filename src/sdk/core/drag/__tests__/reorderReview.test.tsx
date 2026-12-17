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

// The reorder review findings, one test per finding:
// presses at the grip's real place (not the item centre), the presets against the live copies' numbers, and the
// treatment pieces the presets lacked (lean, lift spring, corner morph, touch refusal, text selection, auto-scroll
// past the edge, audio prime, settle wait, no nudge on the drop frame, landing guard).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GestureCue } from '../../kernel/feedback.ts';
import { createStore } from '../../kernel/store.ts';
import { createReorder, REORDER_PRESETS, type ReorderDraft, type ReorderOptions } from '../reorder.ts';
import { boxOf, fire, installFrames } from './dragHarness.ts';

type State = { order: string[]; draft: ReorderDraft | null };

let frames: ReturnType<typeof installFrames>;
let animate: ReturnType<typeof vi.fn>;

const flush = async () => {
  for (let i = 0; i < 4; i++) await new Promise<void>((resolve) => setTimeout(resolve, 0));
};

beforeEach(() => {
  frames = installFrames();
  animate = vi.fn(() => {
    const listeners: (() => void)[] = [];
    queueMicrotask(() => listeners.forEach((listener) => listener()));
    return { id: '', cancel: vi.fn(), addEventListener: (_type: string, listener: () => void) => listeners.push(listener) };
  });
  (Element.prototype as unknown as { animate: unknown }).animate = animate;
  (Element.prototype as unknown as { getAnimations: unknown }).getAnimations = () => [];
});

afterEach(() => {
  frames.restore();
  vi.useRealTimers();
  document.body.innerHTML = '';
  document.documentElement.style.cursor = '';
  document.documentElement.className = '';
  delete (Element.prototype as unknown as { animate?: unknown }).animate;
  delete (Element.prototype as unknown as { getAnimations?: unknown }).getAnimations;
});

type Geometry = (index: number) => { left: number; top: number; width: number; height: number };

/** Key metrics: 300x150 cards in one row, 4px apart, the grip 20px from the card's top end. */
const KPI: Geometry = (i) => ({ left: i * 304, top: 0, width: 300, height: 150 });
/** A list: 40px rows 48px apart. */
const ROWS: Geometry = (i) => ({ left: 0, top: i * 48, width: 300, height: 40 });

function setup(geometry: Geometry, options: Partial<ReorderOptions<State>> = {}, keys = ['a', 'b', 'c', 'd']) {
  document.body.innerHTML = '<ul id="list"></ul>';
  const list = document.getElementById('list') as HTMLElement;
  boxOf(list, () => ({ left: 0, top: 0, width: 1400, height: 600 }));
  const store = createStore<State>({ order: [...keys], draft: null });
  const destroyers: (() => void)[] = [];
  const cues: GestureCue[] = [];
  const reorder = createReorder<State>(
    { store, onDestroy: (cleanup) => destroyers.push(cleanup) },
    { key: 'order', draft: 'draft', feedback: { cue: (cue) => cues.push(cue), reducedMotion: () => false }, autoScroll: false, ...options },
  );
  const els = new Map<string, HTMLElement>();
  for (const key of keys) {
    const li = document.createElement('li');
    li.dataset.key = key;
    li.innerHTML = `<div class="frame"><span>${key.toUpperCase()}</span><button class="grip">::</button></div>`;
    boxOf(li, () => geometry([...list.children].indexOf(li)));
    els.set(key, li);
    destroyers.push(reorder.bind(li, { key, props: undefined }));
  }
  const render = () => {
    for (const key of reorder.order(store.get())) list.append(els.get(key)!);
  };
  render();
  store.subscribe(render);
  const shown = () => [...list.children].map((li) => (li as HTMLElement).dataset.key);
  /** Presses `key`'s grip at `at` (viewport px), then moves the pointer through `path`, one frame per step. */
  const drag = (key: string, at: { x: number; y: number }, path: { x: number; y: number }[], type: 'mouse' | 'touch' | 'pen' = 'mouse') => {
    const grip = els.get(key)!.querySelector('.grip') as HTMLElement;
    const down = fire(grip, 'pointerdown', { ...at, type });
    const followed = reorder.pointerdown(down, key, grip);
    for (const point of path) {
      fire(document, 'pointermove', { ...point, type });
      frames.frame();
    }
    return { followed, release: (point = path.at(-1) ?? at) => fire(document, 'pointerup', { ...point, type }) };
  };
  return { store, reorder, cues, els, shown, drag, list, destroy: () => destroyers.splice(0).forEach((cleanup) => cleanup()) };
}

describe('R2: the presets hit-test the pointer, as four live copies do', () => {
  it('keyMetrics swaps after a short pull from the grip at the card’s top end (live: 50px), not after half a card', () => {
    const { shown, drag } = setup(KPI, { ...REORDER_PRESETS.keyMetrics, autoScroll: false });
    // The grip sits 20px in from the first card's top end: (280, 20). A 50px pull to the right is nearer card b's centre.
    const gesture = drag('a', { x: 280, y: 20 }, [{ x: 290, y: 20 }, { x: 330, y: 20 }]);
    expect(gesture.followed).toBe(true);
    // The pointer at x 330 is nearer b's centre (454) than a's (150)? No: 330 - 150 = 180, 454 - 330 = 124. b wins.
    expect(shown()).toEqual(['b', 'a', 'c', 'd']);
  });

  it('pickOrder takes the row nearest the pointer’s y, wherever x is', () => {
    const { shown, drag } = setup(ROWS, { ...REORDER_PRESETS.pickOrder, autoScroll: false, preview: { physics: { rotMax: 0 } } });
    // Pressed 16px below row a's middle (y 36 of a 40px row). At y 50 the pointer is nearer b's middle (68) than a's
    // (20), so the rows swap; the dragged row's centre (20 + 14 = 34) is still nearer a's, so a centre probe would not
    // (the press used to sit on the centre, where both probes agree).
    const gesture = drag('a', { x: 280, y: 36 }, [{ x: 280, y: 44 }, { x: 900, y: 50 }]);
    expect(gesture.followed).toBe(true);
    expect(shown()).toEqual(['b', 'a', 'c', 'd']);
  });
});

describe('R18: a key move keeps focus through a host render that comes late', () => {
  // In React the commit itself puts focus back on a moved element, so a React host cannot show this (the useReorder R18
  // test guards that path). A plain DOM host that renders 100ms after the change, then calls layout() as the docs
  // ask, moves the focused item with insertBefore, which drops its focus (the old restore ran only in
  // a microtask and one frame, both long gone by then).
  it('puts focus back on the grip in the layout() after the late render', async () => {
    let late: ReturnType<typeof setTimeout> | undefined;
    const harness = setup(ROWS, {
      keyboard: 'direct',
      set: (order) => {
        late = setTimeout(() => {
          harness.store.set({ order });
          harness.reorder.layout();
        }, 100);
        return true;
      },
    });
    const grip = harness.els.get('a')!.querySelector('.grip') as HTMLElement;
    grip.focus();
    const event = new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true });
    grip.dispatchEvent(event);
    harness.reorder.keydown(event, 'a');
    frames.frame();
    await new Promise<void>((resolve) => setTimeout(resolve, 150));
    expect(late).toBeDefined();
    expect(harness.shown()).toEqual(['b', 'a', 'c', 'd']);
    expect(document.activeElement).toBe(grip);
    harness.destroy();
  });
});

describe('R1: homeGroups measures after the host collapses its sections on lift', () => {
  it('moves the section once the collapsed header centre passes the next header’s middle', () => {
    // Expanded: a 40px header over a 200px body, 8px apart. Collapsed (on lift): headers only, 48px apart.
    let collapsed = false;
    const geometry: Geometry = (i) => (collapsed ? { left: 0, top: i * 48, width: 600, height: 40 } : { left: 0, top: i * 248, width: 600, height: 240 });
    const { shown, drag } = setup(geometry, {
      ...REORDER_PRESETS.homeGroups,
      autoScroll: false,
      onDrag: (event) => {
        if (event.phase === 'lift') collapsed = true;
        if (event.phase === 'drop' || event.phase === 'cancel') collapsed = false;
      },
    });
    // Press the first header's grip at y 20 and drag 72px down: its centre (20 + 72 = 92) passes b's middle (68).
    drag('a', { x: 560, y: 20 }, [{ x: 560, y: 30 }, { x: 560, y: 92 }]);
    expect(shown()).toEqual(['b', 'a', 'c', 'd']);
  });
});

describe('R6: touch never drags the key metrics or the columns', () => {
  it('refuses a touch press on keyMetrics and columns, and still takes mouse and pen', () => {
    for (const preset of ['keyMetrics', 'columns'] as const) {
      const { drag, store, destroy } = setup(KPI, { ...REORDER_PRESETS[preset], autoScroll: false });
      expect(drag('a', { x: 280, y: 20 }, [{ x: 400, y: 20 }], 'touch').followed).toBe(false);
      expect(store.get().draft).toBeNull();
      const pen = drag('a', { x: 280, y: 20 }, [{ x: 290, y: 20 }], 'pen');
      expect(pen.followed).toBe(true);
      pen.release();
      destroy();
    }
  });
});

describe('R7: a started drag selects no text, whatever the pointer', () => {
  it('cancels selectstart during a mouse drag and lets it through again after the drop', () => {
    const { drag } = setup(ROWS, { ...REORDER_PRESETS.pickOrder, autoScroll: false });
    const gesture = drag('a', { x: 20, y: 20 }, [{ x: 20, y: 40 }]);
    const during = new Event('selectstart', { bubbles: true, cancelable: true });
    document.body.dispatchEvent(during);
    expect(during.defaultPrevented).toBe(true);
    gesture.release();
    const after = new Event('selectstart', { bubbles: true, cancelable: true });
    document.body.dispatchEvent(after);
    expect(after.defaultPrevented).toBe(false);
  });
});

describe('R13: no nudge on the drop frame', () => {
  it('a release that finds a new slot on its own flush plays rest, not nudge then rest', () => {
    const { cues, drag, shown } = setup(ROWS, { ...REORDER_PRESETS.pickOrder, autoScroll: false });
    const grip = document.querySelector('[data-key="a"] .grip') as HTMLElement;
    const gesture = drag('a', { x: 20, y: 20 }, [{ x: 20, y: 30 }]);
    // A move that waits for its frame, then the release flushes it.
    fire(document, 'pointermove', { x: 20, y: 70 });
    gesture.release({ x: 20, y: 70 });
    expect(grip).toBeTruthy();
    expect(shown()).toEqual(['b', 'a', 'c', 'd']);
    expect(cues.map((cue) => cue.phase)).toEqual(['trigger', 'rest']);
  });
});

describe('R3 and R4: the ghost leans and lifts on the drag physics, and morphs its corners', () => {
  it('writes translate, rotate and scale every frame, springing up from 1 (no full lift on the first frame)', () => {
    const { drag, els } = setup(KPI, { ...REORDER_PRESETS.keyMetrics, autoScroll: false });
    drag('a', { x: 280, y: 20 }, [{ x: 290, y: 20 }]);
    const ghost = document.querySelector<HTMLElement>('[data-drag-preview]')!;
    expect(ghost.style.transform).toMatch(/^translate3d\([^)]*\) rotate\(-?[\d.e-]+deg\) scale\([\d.]+\)$/);
    const first = Number(/scale\(([\d.]+)\)/.exec(ghost.style.transform)![1]);
    for (let i = 0; i < 20; i++) frames.frame();
    const later = Number(/scale\(([\d.]+)\)/.exec(ghost.style.transform)![1]);
    expect(first).toBeLessThan(later);
    // The lift is capped by the card's span: each side grows 2px at most (300px card: about 1.0133).
    expect(later).toBeLessThanOrEqual(1 + 2 / 150 + 1e-6);
    expect(els.size).toBe(4);
  });

  it('rounds the ghost from its slot’s corners on lift (150ms) and to the landing frame’s over the 200ms landing', async () => {
    const { drag } = setup(KPI, {
      ...REORDER_PRESETS.keyMetrics,
      autoScroll: false,
      preview: { physics: true, cornersOf: { item: (el) => el.querySelector('.frame'), ghost: (ghost) => ghost.querySelector('.frame') } },
    });
    const gesture = drag('a', { x: 280, y: 20 }, [{ x: 290, y: 20 }]);
    const radiusFrames = (duration: number) =>
      animate.mock.calls.filter(([keyframes, timing]) => (timing as KeyframeAnimationOptions).duration === duration && 'borderStartStartRadius' in (keyframes as Keyframe[])[0]);
    expect(radiusFrames(150)).toHaveLength(1);
    gesture.release();
    frames.frame();
    await flush();
    expect(radiusFrames(200)).toHaveLength(1);
    expect(radiusFrames(200)[0][1]).toMatchObject({ easing: 'cubic-bezier(0.2, 0, 0, 1)', fill: 'forwards' });
  });

  it('stacks gliders farthest over the rest and morphs moved frames’ corners from where they showed', () => {
    const { reorder, els } = setup(KPI, { ...REORDER_PRESETS.keyMetrics, autoScroll: false, flip: { stack: 'later-over', corners: (el) => el.querySelector('.frame') } });
    reorder.move('a', 3);
    frames.frame();
    const z = ['a', 'b', 'c', 'd'].map((key) => els.get(key)!.style.zIndex);
    // a travels three slots, the others one each: a paints over them.
    expect(Number(z[0])).toBeGreaterThan(Math.max(Number(z[1]), Number(z[2]), Number(z[3])));
  });
});

describe('R8: auto-scroll keeps scrolling the list’s scroller past its edge', () => {
  it('fixes the nearest scrolling ancestor at the lift', () => {
    const { drag, list } = setup(ROWS, { ...REORDER_PRESETS.pickOrder });
    const body = document.createElement('div');
    body.style.overflowY = 'auto';
    document.body.append(body);
    body.append(list);
    Object.defineProperty(body, 'scrollHeight', { configurable: true, value: 1000 });
    Object.defineProperty(body, 'clientHeight', { configurable: true, value: 300 });
    boxOf(body, () => ({ left: 0, top: 60, width: 300, height: 300 }));
    body.scrollTop = 200;
    // Dragged above the scroller onto a header at y 30: nothing scrollable is under the pointer.
    drag('d', { x: 20, y: 160 }, [{ x: 20, y: 150 }, { x: 20, y: 30 }]);
    frames.frame();
    frames.frame();
    expect(body.scrollTop).toBeLessThan(200);
  });
});

describe('R11: a drop waits for a controlled owner', () => {
  it('keeps the draft while the owner takes 100ms to commit, then lets go when the value arrives', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { store, drag, reorder } = setup(ROWS, { ...REORDER_PRESETS.pickOrder, autoScroll: false, set: () => true });
    const gesture = drag('a', { x: 20, y: 20 }, [{ x: 20, y: 30 }, { x: 20, y: 70 }]);
    gesture.release();
    frames.frame();
    for (let i = 0; i < 6; i++) await Promise.resolve();
    vi.advanceTimersByTime(100);
    // Still the dropped order: the old order never flashes back while the owner commits.
    expect(store.get().draft).not.toBeNull();
    expect(reorder.order(store.get())).toEqual(['b', 'a', 'c', 'd']);
    store.set({ order: ['b', 'a', 'c', 'd'] });
    expect(store.get().draft).toBeNull();
  });
});

describe('R22: a press during a landing waits for the ghost', () => {
  it('refuses a new press until the landing ghost is gone', async () => {
    const { drag, reorder } = setup(KPI, { ...REORDER_PRESETS.keyMetrics, autoScroll: false });
    const gesture = drag('a', { x: 280, y: 20 }, [{ x: 290, y: 20 }]);
    gesture.release();
    frames.frame();
    const grip = document.querySelector('[data-key="b"] .grip') as HTMLElement;
    expect(reorder.pointerdown(fire(grip, 'pointerdown', { x: 580, y: 20 }), 'b', grip)).toBe(false);
    await flush();
    expect(document.querySelector('[data-drag-preview]')).toBeNull();
    const again = fire(grip, 'pointerdown', { x: 580, y: 20, id: 2 });
    expect(reorder.pointerdown(again, 'b', grip)).toBe(true);
  });
});
