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

// createReorder against plain DOM (dom project). A tiny renderer re-orders the item elements whenever the store
// changes, and lays them out by index, so drags, glides and landings see real moves without a browser.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SDK_ANNOUNCER_ATTR } from '../../kernel/announce.ts';
import type { GestureCue } from '../../kernel/feedback.ts';
import { createStore } from '../../kernel/store.ts';
import { createReorder, REORDER_PRESETS, type ReorderDraft, type ReorderOptions, type ReorderSetDetails } from '../reorder.ts';
import { boxOf, fire, installFrames, listenerLedger } from './dragHarness.ts';

type State = { order: string[]; draft: ReorderDraft | null };

const LABELS: Record<string, string> = { a: 'Alpha', b: 'Bravo', c: 'Charlie', d: 'Delta', e: 'Echo', f: 'Foxtrot' };

let frames: ReturnType<typeof installFrames>;
let animate: ReturnType<typeof vi.fn>;

const flush = async () => {
  for (let i = 0; i < 4; i++) await new Promise<void>((resolve) => setTimeout(resolve, 0));
};
const said = () => document.querySelector(`[${SDK_ANNOUNCER_ATTR}="polite"]`)?.textContent ?? '';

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
  delete (Element.prototype as unknown as { animate?: unknown }).animate;
  delete (Element.prototype as unknown as { getAnimations?: unknown }).getAnimations;
});

interface Setup {
  keys?: string[];
  layout?: 'vertical' | 'horizontal' | 'grid';
  dir?: 'rtl';
  options?: Partial<ReorderOptions<State>>;
  controlled?: boolean;
}

/** A list rendered from the store: items in `order(state)` order, each with a grip, laid out by index. */
function setup({ keys = ['a', 'b', 'c', 'd'], layout = 'vertical', dir, options = {}, controlled = false }: Setup = {}) {
  document.body.innerHTML = `<ul id="list"${dir ? ` dir="${dir}"` : ''}></ul><button id="after">after</button>`;
  const list = document.getElementById('list') as HTMLElement;
  boxOf(list, () => ({ left: 0, top: 0, width: 600, height: 600 }));
  const store = createStore<State>({ order: [...keys], draft: null });
  const destroyers: (() => void)[] = [];
  const cues: GestureCue[] = [];
  const set = vi.fn((order: string[], _details: ReorderSetDetails) => {
    if (!controlled) store.set({ order });
    return true;
  });
  const reorder = createReorder<State>(
    { store, onDestroy: (cleanup) => destroyers.push(cleanup) },
    {
      key: 'order',
      draft: 'draft',
      set,
      orientation: () => layout,
      feedback: { cue: (cue) => cues.push(cue), reducedMotion: () => false },
      autoScroll: false,
      ...options,
    },
  );
  const els = new Map<string, HTMLElement>();
  const slotOf = (el: HTMLElement) => {
    const index = [...list.children].indexOf(el);
    if (layout === 'vertical') return { left: 0, top: index * 50, width: 200, height: 40 };
    if (layout === 'horizontal') return dir === 'rtl' ? { left: 500 - index * 100, top: 0, width: 90, height: 40 } : { left: index * 100, top: 0, width: 90, height: 40 };
    return { left: (index % 3) * 100, top: Math.floor(index / 3) * 50, width: 90, height: 40 };
  };
  for (const key of keys) {
    const li = document.createElement('li');
    li.dataset.key = key;
    li.innerHTML = `<span>${LABELS[key]}</span><button class="grip" aria-label="Move ${LABELS[key]}">::</button>`;
    boxOf(li, () => slotOf(li));
    els.set(key, li);
    destroyers.push(reorder.bind(li, { key, props: undefined }));
  }
  const render = () => {
    const state = store.get();
    for (const key of reorder.order(state)) {
      const li = els.get(key);
      if (!li) continue;
      list.append(li);
      for (const [name, value] of Object.entries(reorder.itemAttrs(state, key))) {
        if (value === undefined) li.removeAttribute(name);
        else li.setAttribute(name, value);
      }
    }
  };
  render();
  store.subscribe(render);
  const grip = (key: string) => els.get(key)?.querySelector('.grip') as HTMLElement;
  const shown = () => [...list.children].map((li) => (li as HTMLElement).dataset.key);
  // Keys reach the reorder from the list, as a grip's handler would, before anything around it hears them.
  let last: ReturnType<typeof reorder.keydown>;
  list.addEventListener('keydown', (event) => {
    const target = event.target as HTMLElement;
    last = reorder.keydown(event, target.closest('li')?.getAttribute('data-key') ?? '');
  });
  const press = (key: string, target: HTMLElement, init: KeyboardEventInit = {}) => {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
    last = undefined;
    target.dispatchEvent(event);
    return { result: last, event };
  };
  /** Presses a grip and drags its item's centre by `dx, dy` in steps. */
  const drag = (key: string, steps: { x: number; y: number }[], init: { type?: 'mouse' | 'touch' } = {}) => {
    const g = grip(key);
    const box = els.get(key)!.getBoundingClientRect();
    const start = { x: box.left + box.width / 2, y: box.top + box.height / 2 };
    const down = fire(g, 'pointerdown', { ...start, type: init.type });
    reorder.pointerdown(down, key, g);
    for (const step of steps) {
      fire(document, 'pointermove', { x: start.x + step.x, y: start.y + step.y, type: init.type });
      frames.frame();
    }
    return {
      release: (at = steps.at(-1) ?? { x: 0, y: 0 }) => fire(document, 'pointerup', { x: start.x + at.x, y: start.y + at.y, type: init.type }),
    };
  };
  return { store, reorder, set, cues, els, grip, shown, press, drag, list, destroy: () => destroyers.splice(0).forEach((cleanup) => cleanup()) };
}

describe('createReorder: pointer', () => {
  it('lifts after ACC 6px slop, shows a ghost, glides neighbors, commits on release and lands in 200ms', async () => {
    const { store, set, cues, shown, drag, els } = setup();
    const gesture = drag('b', [{ x: 0, y: 4 }]);
    expect(store.get().draft).toBeNull();
    gesture.release({ x: 0, y: 4 });

    const second = drag('b', [{ x: 0, y: 10 }, { x: 0, y: 60 }]);
    const ghost = document.querySelector<HTMLElement>('[data-drag-preview]');
    expect(ghost).not.toBeNull();
    expect(ghost?.getAttribute('aria-hidden')).toBe('true');
    expect(ghost?.inert).toBe(true);
    expect(ghost?.querySelector('[id]')).toBeNull();
    expect(els.get('b')?.hasAttribute('data-dragging')).toBe(true);
    expect(shown()).toEqual(['a', 'c', 'b', 'd']);
    expect(set).not.toHaveBeenCalled();
    frames.frame();
    // Charlie made room: it glides from its old slot on the 320ms spring.
    const glide = animate.mock.calls.find(([, timing]) => (timing as KeyframeAnimationOptions).duration === 320);
    expect(glide).toBeDefined();

    second.release();
    expect(set).toHaveBeenCalledTimes(1);
    expect(set.mock.calls[0][0]).toEqual(['a', 'c', 'b', 'd']);
    expect(set.mock.calls[0][1]).toMatchObject({ reason: 'drag', source: 'mouse', key: 'b', from: 1, to: 2 });
    frames.frame();
    await flush();
    const land = animate.mock.calls.find(([, timing]) => (timing as KeyframeAnimationOptions).duration === 200);
    expect(land?.[1]).toMatchObject({ easing: 'cubic-bezier(0.2, 0, 0, 1)' });
    expect(document.querySelector('[data-drag-preview]')).toBeNull();
    expect(store.get().draft).toBeNull();
    expect(els.get('b')?.hasAttribute('data-dragging')).toBe(false);
    expect(cues.map((cue) => cue.phase)).toEqual(['trigger', 'nudge', 'rest']);
    expect(cues.every((cue) => cue.target === 'card' && cue.source === 'mouse')).toBe(true);
  });

  it('announces on pickup, move, drop and cancel', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { drag } = setup();
    const gesture = drag('b', [{ x: 0, y: 10 }]);
    vi.advanceTimersByTime(1);
    expect(said()).toBe('Bravo picked up, 2 of 4.');
    fire(document, 'pointermove', { x: 100, y: 125 });
    frames.frame();
    vi.advanceTimersByTime(200);
    expect(said()).toBe('Bravo, 3 of 4.');
    gesture.release({ x: 0, y: 60 });
    vi.advanceTimersByTime(1);
    expect(said()).toBe('Bravo moved to 3 of 4');
    vi.useRealTimers();
    frames.frame();
    await flush();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    drag('a', [{ x: 0, y: 60 }]);
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    vi.advanceTimersByTime(1);
    expect(said()).toBe('Alpha is back in its place, 1 of 4.');
  });

  it('cancels with Escape: the order goes back, the ghost lands home, cue cancel, nothing commits', async () => {
    const { store, set, cues, shown, drag } = setup();
    drag('a', [{ x: 0, y: 110 }]);
    expect(shown()).toEqual(['b', 'c', 'a', 'd']);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(shown()).toEqual(['a', 'b', 'c', 'd']);
    expect(set).not.toHaveBeenCalled();
    expect(cues.at(-1)?.phase).toBe('cancel');
    frames.frame();
    await flush();
    expect(store.get().draft).toBeNull();
    expect(document.querySelector('[data-drag-preview]')).toBeNull();
  });

  it('cancels a drag and restores the draft when the window loses focus or the tab is hidden', async () => {
    const { set, shown, drag } = setup();
    drag('a', [{ x: 0, y: 110 }]);
    window.dispatchEvent(new Event('blur'));
    expect(shown()).toEqual(['a', 'b', 'c', 'd']);
    frames.frame();
    await flush();
    drag('b', [{ x: 0, y: 60 }]);
    expect(shown()).toEqual(['a', 'c', 'b', 'd']);
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    visibility.mockRestore();
    expect(shown()).toEqual(['a', 'b', 'c', 'd']);
    expect(set).not.toHaveBeenCalled();
  });

  it('swallows the click a drop sends, so a drop never presses the grip', async () => {
    const { grip, drag } = setup();
    const clicked = vi.fn();
    grip('b').addEventListener('click', clicked);
    drag('b', [{ x: 0, y: 60 }]).release();
    grip('b').click();
    expect(clicked).not.toHaveBeenCalled();
  });

  it('starts a touch drag after a 300 ms still press on a grip that lets the page pan', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { store, grip, reorder, els } = setup();
    const box = els.get('c')!.getBoundingClientRect();
    const down = fire(grip('c'), 'pointerdown', { x: 100, y: box.top + 20, type: 'touch' });
    reorder.pointerdown(down, 'c', grip('c'));
    vi.advanceTimersByTime(299);
    expect(store.get().draft).toBeNull();
    vi.advanceTimersByTime(1);
    expect(store.get().draft).toMatchObject({ key: 'c', pointer: true });
  });

  it('keeps a disabled item in place but lets it move aside for others', () => {
    const { store, reorder, grip, shown, drag, press } = setup({ options: { disabled: (item) => item.key === 'c' } });
    const down = fire(grip('c'), 'pointerdown', { x: 100, y: 120 });
    expect(reorder.pointerdown(down, 'c', grip('c'))).toBe(false);
    grip('c').focus();
    expect(press('ArrowDown', grip('c')).result).toBeUndefined();
    expect(store.get().order).toEqual(['a', 'b', 'c', 'd']);
    drag('d', [{ x: 0, y: -60 }]);
    expect(shown()).toEqual(['a', 'b', 'd', 'c']);
  });

  it('moves a group as one block and says how many items move', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { shown, drag } = setup({ keys: ['a', 'b', 'c', 'd', 'e'], options: { group: () => ['b', 'd'] } });
    drag('b', [{ x: 0, y: 160 }]);
    vi.advanceTimersByTime(1);
    expect(said()).toMatch(/^2 items picked up/);
    expect(shown().join('')).toContain('bd');
  });

  it('finds the nearest slot in a grid (ACC key metrics)', () => {
    const { shown, drag } = setup({ keys: ['a', 'b', 'c', 'd', 'e', 'f'], layout: 'grid' });
    // Alpha's centre travels from slot 0 (45, 20) to slot 4 (145, 70).
    drag('a', [{ x: 100, y: 50 }]);
    expect(shown()).toEqual(['b', 'c', 'd', 'e', 'a', 'f']);
  });

  it('mirrors a horizontal drag right to left', () => {
    const { shown, drag } = setup({ layout: 'horizontal', dir: 'rtl' });
    // In RTL the first item sits on the right; moving left goes later.
    drag('a', [{ x: -110, y: 0 }]);
    expect(shown()).toEqual(['b', 'a', 'c', 'd']);
  });

  it('under reduced motion, nothing glides, the ghost does not lift, and it leaves without a landing', async () => {
    const { drag, store } = setup({ options: { feedback: { reducedMotion: () => true }, preview: { lift: true } } });
    const gesture = drag('a', [{ x: 0, y: 60 }]);
    const ghost = document.querySelector<HTMLElement>('[data-drag-preview]');
    expect(ghost?.style.transform).not.toContain('scale');
    gesture.release();
    frames.frame();
    await flush();
    expect(animate).not.toHaveBeenCalled();
    expect(store.get().draft).toBeNull();
  });

  it('removes the ghost and leaves no listener, frame or timer when destroyed mid-drag', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const ledger = listenerLedger();
    try {
      const { drag, destroy } = setup();
      drag('a', [{ x: 0, y: 60 }]);
      destroy();
      expect(document.querySelector('[data-drag-preview]')).toBeNull();
      // The button is still down: the release's click is swallowed (XF-11), and that guard goes with the release.
      fire(document, 'pointerup', { x: 0, y: 60 });
      vi.runAllTimers();
      frames.frame();
      expect(frames.pending()).toBe(0);
      expect(vi.getTimerCount()).toBe(0);
      expect(ledger.leftover(['pointerdown', 'keydown'])).toEqual([]);
      expect(document.documentElement.style.cursor).toBe('');
    } finally {
      ledger.restore();
    }
  });
});

describe('createReorder: keys on a grip (direct)', () => {
  it('moves with arrows, Home and End, commits each move, keeps focus on the grip, and stays silent', async () => {
    const { store, set, cues, grip, press } = setup({ options: { keyboard: 'direct' } });
    grip('b').focus();
    expect(press('ArrowDown', grip('b')).result).toEqual({ type: 'moved', key: 'b' });
    expect(store.get().order).toEqual(['a', 'c', 'b', 'd']);
    expect(set.mock.calls[0][1]).toMatchObject({ reason: 'keyboard-move', source: 'keyboard' });
    press('End', grip('b'));
    expect(store.get().order).toEqual(['a', 'c', 'd', 'b']);
    press('ArrowDown', grip('b'));
    expect(set).toHaveBeenCalledTimes(2);
    press('Home', grip('b'));
    expect(store.get().order).toEqual(['b', 'a', 'c', 'd']);
    await flush();
    expect(document.activeElement).toBe(grip('b'));
    expect(press('ArrowRight', grip('b')).result).toBeUndefined();
    expect(cues).toEqual([]);
  });

  it('announces the final position once, not each intermediate step, when keys repeat fast', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { grip, press } = setup({ keys: ['a', 'b', 'c', 'd', 'e'] });
    grip('a').focus();
    const region = () => document.querySelector(`[${SDK_ANNOUNCER_ATTR}="polite"]`);
    const heard: string[] = [];
    for (let i = 0; i < 3; i++) {
      press('ArrowDown', grip('a'));
      vi.advanceTimersByTime(40);
      if (region()?.textContent) heard.push(region()!.textContent!);
    }
    vi.advanceTimersByTime(200);
    heard.push(region()?.textContent ?? '');
    expect(heard).toEqual(['Alpha moved to 4 of 5']);
  });

  it('takes Up and Left as one place earlier with crossKeys (ACC columns), mirrored right to left', () => {
    const { store, grip, press } = setup({ layout: 'horizontal', dir: 'rtl', options: { ...REORDER_PRESETS.columns, orientation: () => 'horizontal' } });
    grip('b').focus();
    press('ArrowLeft', grip('b'));
    expect(store.get().order).toEqual(['a', 'c', 'b', 'd']);
    press('ArrowUp', grip('b'));
    expect(store.get().order).toEqual(['a', 'b', 'c', 'd']);
  });

  it('moves a row at a time with Up and Down in a grid', () => {
    const { store, grip, press } = setup({ keys: ['a', 'b', 'c', 'd', 'e', 'f'], layout: 'grid' });
    grip('a').focus();
    press('ArrowDown', grip('a'));
    expect(store.get().order).toEqual(['b', 'c', 'd', 'a', 'e', 'f']);
    press('ArrowDown', grip('a'));
    expect(store.get().order).toEqual(['b', 'c', 'd', 'a', 'e', 'f']);
  });

  it('ignores keys while an input method composes', () => {
    const { store, grip, press } = setup();
    grip('a').focus();
    expect(press('ArrowDown', grip('a'), { isComposing: true }).result).toBeUndefined();
    expect(press('ArrowDown', grip('a'), { keyCode: 229 } as KeyboardEventInit).result).toBeUndefined();
    expect(store.get().order).toEqual(['a', 'b', 'c', 'd']);
  });
});

describe('createReorder: keys on an item (grab)', () => {
  it('picks up with Space, moves the draft, drops with Space, committing once', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { store, set, grip, press, reorder } = setup({ options: { keyboard: 'grab' } });
    grip('a').focus();
    expect(press('ArrowDown', grip('a')).result).toBeUndefined();
    expect(press(' ', grip('a')).result).toEqual({ type: 'grab', key: 'a' });
    expect(reorder.handleAttrs(store.get(), 'a')).toMatchObject({ 'aria-pressed': 'true', 'data-held': '' });
    vi.advanceTimersByTime(1);
    expect(said()).toBe('Alpha picked up, 1 of 4.');
    press('ArrowDown', grip('a'));
    press('ArrowDown', grip('a'));
    expect(reorder.order(store.get())).toEqual(['b', 'c', 'a', 'd']);
    expect(set).not.toHaveBeenCalled();
    expect(press('x', grip('a')).result).toEqual({ type: 'swallow', key: 'a' });
    press('Enter', grip('a'));
    expect(set).toHaveBeenCalledTimes(1);
    expect(set.mock.calls[0][1]).toMatchObject({ reason: 'keyboard-move', source: 'keyboard' });
    vi.advanceTimersByTime(1);
    expect(said()).toBe('Alpha moved to 3 of 4');
    expect(store.get().draft).toBeNull();
  });

  it('puts the item back with Escape (which goes no further) or Tab', () => {
    const { store, set, grip, press, reorder } = setup({ options: { keyboard: 'grab' } });
    grip('a').focus();
    press(' ', grip('a'));
    press('ArrowDown', grip('a'));
    const outer = vi.fn();
    document.body.addEventListener('keydown', outer);
    const { event } = press('Escape', grip('a'));
    expect(event.defaultPrevented).toBe(true);
    expect(outer).not.toHaveBeenCalled();
    expect(reorder.order(store.get())).toEqual(['a', 'b', 'c', 'd']);
    press(' ', grip('a'));
    press('ArrowDown', grip('a'));
    expect(press('Tab', grip('a')).result).toEqual({ type: 'cancel', key: 'a' });
    expect(reorder.order(store.get())).toEqual(['a', 'b', 'c', 'd']);
    expect(set).not.toHaveBeenCalled();
  });
});

describe('createReorder: controlled values', () => {
  it('keeps the draft until a controlled value arrives, then clears it', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { store, press, grip, reorder } = setup({ controlled: true, options: { keyboard: 'grab' } });
    grip('a').focus();
    press(' ', grip('a'));
    press('ArrowDown', grip('a'));
    press(' ', grip('a'));
    expect(reorder.order(store.get())).toEqual(['b', 'a', 'c', 'd']);
    store.set({ order: ['b', 'a', 'c', 'd'] });
    expect(store.get().draft).toBeNull();
    expect(reorder.order(store.get())).toEqual(['b', 'a', 'c', 'd']);
  });

  it('shows the owner order when it keeps its value, and puts the item back when the owner cancels', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { store, press, grip, reorder, set } = setup({ controlled: true, options: { keyboard: 'grab' } });
    grip('a').focus();
    press(' ', grip('a'));
    press('ArrowDown', grip('a'));
    press(' ', grip('a'));
    vi.runAllTimers();
    expect(reorder.order(store.get())).toEqual(['a', 'b', 'c', 'd']);
    set.mockImplementation(() => false);
    press(' ', grip('a'));
    press('ArrowDown', grip('a'));
    press(' ', grip('a'));
    vi.advanceTimersByTime(1);
    expect(said()).toBe('Alpha is back in its place, 1 of 4.');
    expect(reorder.order(store.get())).toEqual(['a', 'b', 'c', 'd']);
  });

  it('rebases the draft when the owner changes the order mid-drag', () => {
    const { store, shown, drag } = setup();
    drag('b', [{ x: 0, y: 60 }]);
    expect(shown()).toEqual(['a', 'c', 'b', 'd']);
    // Charlie, which Bravo had passed, is gone: Bravo keeps its place after Alpha.
    store.set({ order: ['a', 'b', 'd'] });
    expect(store.get().draft?.order).toEqual(['a', 'b', 'd']);
    store.set({ order: ['a', 'b', 'd', 'e'] });
    expect(store.get().draft?.order).toEqual(['a', 'b', 'd', 'e']);
    store.set({ order: ['a', 'd'] });
    expect(store.get().draft).toBeNull();
  });

  it('moves from code with reason imperative and announces it', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { store, reorder, set } = setup();
    expect(reorder.move('d', 0)).toBe(true);
    expect(store.get().order).toEqual(['d', 'a', 'b', 'c']);
    expect(set.mock.calls[0][1]).toMatchObject({ reason: 'imperative', source: 'programmatic' });
    expect(reorder.move('d', 0)).toBe(false);
    vi.advanceTimersByTime(200);
    expect(said()).toBe('Delta moved to 1 of 4');
  });
});

describe('createReorder: virtual lists', () => {
  it('drags to an unrendered row in a virtualized list by auto scrolling and re-hit-testing on each frame', () => {
    // 12 rows of 50px in a 200px scroller; only the rows in view are rendered.
    const keys = Array.from({ length: 12 }, (_, i) => `r${i}`);
    document.body.innerHTML = '<div id="scroller"><ul id="list"></ul></div>';
    const scroller = document.getElementById('scroller') as HTMLElement;
    const list = document.getElementById('list') as HTMLElement;
    scroller.style.overflowY = 'auto';
    let scrollTop = 0;
    Object.defineProperty(scroller, 'scrollHeight', { value: 600, configurable: true });
    Object.defineProperty(scroller, 'clientHeight', { value: 200, configurable: true });
    boxOf(scroller, () => ({ left: 0, top: 0, width: 200, height: 200 }));
    const store = createStore<State>({ order: keys, draft: null });
    const destroyers: (() => void)[] = [];
    const reorder = createReorder<State>(
      { store, onDestroy: (cleanup) => destroyers.push(cleanup) },
      { key: 'order', draft: 'draft', measure: 'live', glide: false, feedback: { reducedMotion: () => true }, autoScroll: { edge: 48, speed: 18 } },
    );
    const els = new Map<string, HTMLElement>();
    const unbind = new Map<string, () => void>();
    const render = () => {
      const order = reorder.order(store.get());
      const first = Math.floor(scrollTop / 50);
      const visible = new Set(order.slice(first, first + 5));
      // The dragged row stays mounted, as a virtualizer keeps the active item.
      const dragging = store.get().draft?.key;
      if (dragging) visible.add(dragging);
      for (const [key, el] of els) {
        if (!visible.has(key)) {
          el.remove();
          unbind.get(key)?.();
          els.delete(key);
        }
      }
      for (const key of order) {
        if (!visible.has(key)) continue;
        let el = els.get(key);
        if (!el) {
          el = document.createElement('li');
          el.textContent = key;
          const row = el;
          boxOf(row, () => ({ left: 0, top: order.indexOf(key) * 50 - scrollTop, width: 200, height: 40 }));
          els.set(key, row);
          unbind.set(key, reorder.bind(row, { key, props: undefined }));
        }
        list.append(el);
      }
    };
    Object.defineProperty(scroller, 'scrollTop', {
      configurable: true,
      get: () => scrollTop,
      set: (next: number) => {
        scrollTop = Math.max(0, Math.min(400, next));
        render();
      },
    });
    render();
    store.subscribe(render);
    document.elementsFromPoint = () => [scroller];

    const row = els.get('r1')!;
    const down = fire(row, 'pointerdown', { x: 100, y: 70 });
    reorder.pointerdown(down, 'r1');
    fire(document, 'pointermove', { x: 100, y: 80 });
    frames.frame();
    // Hold the pointer in the bottom band: each frame scrolls and the drop place follows rows that render.
    fire(document, 'pointermove', { x: 100, y: 195 });
    for (let i = 0; i < 40; i++) frames.frame(16);
    expect(scrollTop).toBe(400);
    const draft = store.get().draft;
    expect(draft?.order.indexOf('r1')).toBeGreaterThanOrEqual(10);
    fire(document, 'pointerup', { x: 100, y: 195 });
    expect(store.get().order.indexOf('r1')).toBeGreaterThanOrEqual(10);
    destroyers.forEach((cleanup) => cleanup());
  });
});
