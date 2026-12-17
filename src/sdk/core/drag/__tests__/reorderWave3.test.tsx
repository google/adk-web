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

// Review findings against the reorder engine: a cancel glides the neighbors home, the ghost lands in the release's own task, a controlled owner
// that keeps its order hears no false drop, a drop where the item started says it did not move, an item that follows
// the pointer itself stays under it while its list scrolls, and live hit tests read layout boxes, not glides.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SDK_REORDER_MESSAGES } from '../../../../copy/sdkDrag.ts';
import type { GestureCue } from '../../kernel/feedback.ts';
import { createStore } from '../../kernel/store.ts';
import { GLIDE_ID } from '../dragPreview.ts';
import { createReorder, REORDER_PRESETS, type ReorderDraft, type ReorderOptions } from '../reorder.ts';
import { boxOf, fire, installFrames } from './dragHarness.ts';

type State = { order: string[]; draft: ReorderDraft | null };

let frames: ReturnType<typeof installFrames>;
let animate: ReturnType<typeof vi.fn>;

const microtasks = async (count = 6) => {
  for (let i = 0; i < count; i++) await Promise.resolve();
};

beforeEach(() => {
  frames = installFrames();
  animate = vi.fn(function (this: Element) {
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
  vi.restoreAllMocks();
  document.body.innerHTML = '';
  document.documentElement.style.cursor = '';
  delete (Element.prototype as unknown as { animate?: unknown }).animate;
  delete (Element.prototype as unknown as { getAnimations?: unknown }).getAnimations;
});

type Geometry = (index: number) => { left: number; top: number; width: number; height: number };
/** Key metrics: 300x150 cards in one row, 4px apart. */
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
  const said: string[] = [];
  const reorder = createReorder<State>(
    { store, onDestroy: (cleanup) => destroyers.push(cleanup) },
    {
      key: 'order',
      draft: 'draft',
      feedback: { cue: (cue) => cues.push(cue), reducedMotion: () => false },
      autoScroll: false,
      announce: (text) => said.push(text),
      announceDelay: 0,
      ...options,
    },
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
  const drag = (key: string, at: { x: number; y: number }, path: { x: number; y: number }[]) => {
    const grip = els.get(key)!.querySelector('.grip') as HTMLElement;
    const down = fire(grip, 'pointerdown', at);
    const followed = reorder.pointerdown(down, key, grip);
    for (const point of path) {
      fire(document, 'pointermove', point);
      frames.frame();
    }
    return { followed, release: (point = path.at(-1) ?? at) => fire(document, 'pointerup', point) };
  };
  return { store, reorder, cues, said, els, shown, drag, list, destroy: () => destroyers.splice(0).forEach((cleanup) => cleanup()) };
}

const escape = () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
const glidesOn = (el: Element) =>
  animate.mock.contexts.flatMap((context, i) => (context === el ? [animate.mock.calls[i]] : [])).filter(([, timing]) => (timing as KeyframeAnimationOptions).id === GLIDE_ID);
const landings = () =>
  animate.mock.calls.filter(([, timing]) => (timing as KeyframeAnimationOptions).duration === 200 && (timing as KeyframeAnimationOptions).fill === 'forwards');

describe('C-01: a cancel glides the moved neighbors home', () => {
  it('Escape during a pointer drag plays the 320ms glide on the neighbor that made room', () => {
    const { els, shown, drag } = setup(KPI, { ...REORDER_PRESETS.keyMetrics, autoScroll: false });
    drag('a', { x: 280, y: 20 }, [{ x: 290, y: 20 }, { x: 460, y: 20 }]);
    // The last step's own glide plays on the next frame.
    frames.frame();
    expect(shown()).toEqual(['b', 'a', 'c', 'd']);
    animate.mockClear();
    escape();
    frames.frame();
    expect(shown()).toEqual(['a', 'b', 'c', 'd']);
    const glides = glidesOn(els.get('b')!);
    expect(glides).toHaveLength(1);
    expect(glides[0][1]).toMatchObject({ duration: 320, id: GLIDE_ID });
  });

  it('Escape after a key pickup glides the neighbor home too', () => {
    const { els, shown, reorder } = setup(ROWS, { keyboard: 'grab' });
    const a = els.get('a')!;
    reorder.keydown(new KeyboardEvent('keydown', { key: ' ', cancelable: true }), 'a');
    reorder.keydown(new KeyboardEvent('keydown', { key: 'ArrowDown', cancelable: true }), 'a');
    frames.frame();
    expect(shown()).toEqual(['b', 'a', 'c', 'd']);
    animate.mockClear();
    reorder.keydown(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }), 'a');
    frames.frame();
    expect(shown()).toEqual(['a', 'b', 'c', 'd']);
    expect(glidesOn(els.get('b')!)).toHaveLength(1);
    expect(a).toBeTruthy();
  });

  it('a programmatic cancel() during a drag glides home', () => {
    const { els, drag, reorder } = setup(KPI, { ...REORDER_PRESETS.keyMetrics, autoScroll: false });
    drag('a', { x: 280, y: 20 }, [{ x: 290, y: 20 }, { x: 460, y: 20 }]);
    frames.frame();
    animate.mockClear();
    expect(reorder.cancel()).toBe(true);
    frames.frame();
    expect(glidesOn(els.get('b')!)).toHaveLength(1);
  });
});

describe('C-03: the ghost lands in the release’s own task', () => {
  it('starts the 200ms landing before any frame runs, on a drop and on Escape', async () => {
    const { drag } = setup(KPI, { ...REORDER_PRESETS.keyMetrics, autoScroll: false });
    const gesture = drag('a', { x: 280, y: 20 }, [{ x: 290, y: 20 }, { x: 460, y: 20 }]);
    animate.mockClear();
    gesture.release();
    await microtasks();
    expect(landings()).toHaveLength(1);
    // Let the landing finish, then cancel a second drag.
    frames.frame();
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    await microtasks();
    drag('b', { x: 280, y: 20 }, [{ x: 290, y: 20 }, { x: 460, y: 20 }]);
    animate.mockClear();
    escape();
    await microtasks();
    expect(landings()).toHaveLength(1);
  });
});

describe('C-03: the landing starts before a slow render', () => {
  it('lands a drop and an Escape in the same call when the page renders later (React renders in a microtask)', async () => {
    const { store, reorder, drag, list, els } = setup(KPI, { ...REORDER_PRESETS.keyMetrics, autoScroll: false });
    // A framework that renders after the task: the store's own render runs a microtask later.
    let deferred = false;
    const render = () => {
      for (const key of reorder.order(store.get())) list.append(els.get(key)!);
    };
    store.subscribe(() => {
      if (deferred) queueMicrotask(render);
    });
    const gesture = drag('a', { x: 280, y: 20 }, [{ x: 290, y: 20 }, { x: 460, y: 20 }]);
    frames.frame();
    deferred = true;
    animate.mockClear();
    gesture.release();
    // No microtask has run: the ghost already glides to its slot (b, a: slot 1 at x 304).
    expect(landings()).toHaveLength(1);
    expect(String((landings()[0][0] as Keyframe[])[1].transform)).toMatch(/^translate3d\(304px, 0px, 0\)/);
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    await microtasks();
    frames.frame();
    drag('b', { x: 280, y: 20 }, [{ x: 290, y: 20 }, { x: 460, y: 20 }]);
    frames.frame();
    animate.mockClear();
    escape();
    // Escape: the order the page still shows is the moved one, so the ghost heads for the slot it was picked up from.
    expect(landings()).toHaveLength(1);
    expect(String((landings()[0][0] as Keyframe[])[1].transform)).toMatch(/^translate3d\(0px, 0px, 0\)/);
  });
});

describe('XF-05: a controlled owner that keeps its order', () => {
  it('hears no drop: after the settle wait the order glides back, the cancel is said and cued', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    // `set` says yes, but the owner never moves its value (a controlled list that refuses by keeping its order).
    const { store, cues, said, els, shown, drag } = setup(ROWS, { ...REORDER_PRESETS.pickOrder, autoScroll: false, set: () => true, settleTimeout: 100 });
    const gesture = drag('a', { x: 20, y: 20 }, [{ x: 20, y: 30 }, { x: 20, y: 70 }]);
    frames.frame();
    said.length = 0;
    gesture.release();
    await microtasks();
    // Nothing claims the drop while the owner decides.
    expect(said.some((text) => text === SDK_REORDER_MESSAGES.drop({ label: 'A', count: 1, position: 2, total: 4 }))).toBe(false);
    expect(cues.map((cue) => cue.phase)).not.toContain('rest');
    animate.mockClear();
    vi.advanceTimersByTime(100);
    await microtasks();
    frames.frame();
    expect(shown()).toEqual(['a', 'b', 'c', 'd']);
    expect(store.get().order).toEqual(['a', 'b', 'c', 'd']);
    expect(said.at(-1)).toBe(SDK_REORDER_MESSAGES.cancel({ label: 'A', count: 1, position: 1, total: 4 }));
    expect(cues.at(-1)?.phase).toBe('cancel');
    expect(glidesOn(els.get('b')!)).toHaveLength(1);
  });

  it('says the drop and cues rest once the owner’s value arrives', async () => {
    const { store, cues, said, drag } = setup(ROWS, { ...REORDER_PRESETS.pickOrder, autoScroll: false, set: () => true });
    const gesture = drag('a', { x: 20, y: 20 }, [{ x: 20, y: 30 }, { x: 20, y: 70 }]);
    said.length = 0;
    gesture.release();
    expect(cues.map((cue) => cue.phase)).not.toContain('rest');
    store.set({ order: ['b', 'a', 'c', 'd'] });
    expect(said).toEqual([SDK_REORDER_MESSAGES.drop({ label: 'A', count: 1, position: 2, total: 4 })]);
    expect(cues.at(-1)?.phase).toBe('rest');
  });
});

describe('A drop where the item started', () => {
  it('says the item is back in its place and did not move', async () => {
    const { said, drag } = setup(KPI, { ...REORDER_PRESETS.keyMetrics, autoScroll: false });
    const gesture = drag('a', { x: 280, y: 20 }, [{ x: 290, y: 20 }, { x: 300, y: 20 }]);
    said.length = 0;
    gesture.release();
    await microtasks();
    expect(said).toEqual([SDK_REORDER_MESSAGES.stay({ label: 'A', count: 1, position: 1, total: 4 })]);
    expect(said[0]).toMatch(/^A /);
  });
});

describe('XF-15 part 2: without a ghost, the item stays under the pointer while its list scrolls', () => {
  it('adds the scroller’s travel to --drag-y on a move and on each auto-scroll step', () => {
    const { drag, list, els } = setup(ROWS, { preview: false, autoScroll: { scroller: () => document.getElementById('scroller') } });
    const scroller = document.createElement('div');
    scroller.id = 'scroller';
    scroller.style.overflowY = 'auto';
    document.body.append(scroller);
    scroller.append(list);
    Object.defineProperty(scroller, 'scrollHeight', { configurable: true, value: 1000 });
    Object.defineProperty(scroller, 'clientHeight', { configurable: true, value: 300 });
    boxOf(scroller, () => ({ left: 0, top: 0, width: 300, height: 300 }));
    drag('a', { x: 20, y: 20 }, [{ x: 20, y: 30 }]);
    const a = els.get('a')!;
    expect(a.style.getPropertyValue('--drag-y')).toBe('10px');
    scroller.scrollTop = 100;
    scroller.dispatchEvent(new Event('scroll'));
    fire(document, 'pointermove', { x: 20, y: 30 });
    frames.frame();
    // The pointer sits in the scroller's top band, so auto-scroll steps back a little too: every step is added.
    expect(scroller.scrollTop).toBeGreaterThan(50);
    expect(scroller.scrollTop).toBeLessThan(100);
    expect(a.style.getPropertyValue('--drag-y')).toBe(`${10 + scroller.scrollTop}px`);
    const at = scroller.scrollTop;
    frames.frame();
    expect(scroller.scrollTop).toBeLessThan(at);
    expect(a.style.getPropertyValue('--drag-y')).toBe(`${10 + scroller.scrollTop}px`);
  });
});

describe('XF-18: live hit tests read layout boxes, not a glide in flight', () => {
  it('measure: live ignores the translation of a neighbor still gliding', () => {
    const { drag, shown, els } = setup(ROWS, { measure: 'live', hit: 'midpoint' });
    // b glides from 30px below its slot: its box shows at 78..118 while its layout slot is 48..88 (middle 68).
    const b = els.get('b')!;
    const base = b.getBoundingClientRect;
    b.getBoundingClientRect = () => {
      const rect = base.call(b);
      return { ...rect, top: rect.top + 30, bottom: rect.bottom + 30, y: rect.y + 30 } as DOMRect;
    };
    (b as unknown as { getAnimations: () => unknown[] }).getAnimations = () => [{ id: GLIDE_ID, playState: 'running', cancel: () => {} }];
    vi.spyOn(window, 'getComputedStyle').mockImplementation(((el: Element) =>
      ({ transform: el === b ? 'matrix(1, 0, 0, 1, 0, 30)' : 'none', getPropertyValue: () => '', overflowY: 'visible' }) as unknown as CSSStyleDeclaration) as typeof window.getComputedStyle);
    // The probe (the item's centre) passes b's layout middle (68) but not its glide's (98).
    drag('a', { x: 20, y: 20 }, [{ x: 20, y: 30 }, { x: 20, y: 70 }]);
    expect(shown()).toEqual(['b', 'a', 'c', 'd']);
  });
});
