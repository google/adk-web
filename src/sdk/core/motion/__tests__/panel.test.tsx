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

// bindPanel and find in page: opening modes, measured sizes, exits that finish or are canceled, focus out of a
// closing panel, hidden="until-found", reduced motion and cleanup.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createStore, type Store } from '../../kernel/store.ts';
import { bindFindable, hiddenAttrs, supportsHiddenUntilFound } from '../findable.ts';
import { PANEL_SIZE_VARS, bindPanel, type PanelOptions } from '../panel.ts';
import { ACC_FOLD } from '../panel.ts';

const motion = { reducedMotion: () => false };
const still = { reducedMotion: () => true };

/** Find in page is supported where elements have `onbeforematch` (jsdom has it). */
function supportFind() {
  expect('onbeforematch' in document.body).toBe(true);
}

/** Runs `fn` as in a browser without `hidden="until-found"`: no `onbeforematch` on elements. */
function withoutFind(fn: () => void) {
  const owner = [HTMLElement.prototype, Element.prototype, Node.prototype].find((proto) => Object.prototype.hasOwnProperty.call(proto, 'onbeforematch'));
  const descriptor = owner ? Object.getOwnPropertyDescriptor(owner, 'onbeforematch') : undefined;
  if (owner) delete (owner as unknown as Record<string, unknown>).onbeforematch;
  try {
    fn();
  } finally {
    if (owner && descriptor) Object.defineProperty(owner, 'onbeforematch', descriptor);
  }
}

const flushObservers = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

describe('hiddenAttrs and supportsHiddenUntilFound', () => {
  it('hiddenAttrs: absent when shown, until-found when closed and findable, else plain hidden', () => {
    expect(hiddenAttrs(true, true)).toEqual({ hidden: undefined });
    expect(hiddenAttrs(false, true)).toEqual({ hidden: 'until-found' });
    expect(hiddenAttrs(false, false)).toEqual({ hidden: '' });
  });

  it('supportsHiddenUntilFound is false on a server, before <body> exists, and where beforematch is missing', () => {
    expect(supportsHiddenUntilFound(null)).toBe(false);
    const bare = document.implementation.createDocument(null, null);
    expect(supportsHiddenUntilFound(bare as Document)).toBe(false);
    withoutFind(() => expect(supportsHiddenUntilFound()).toBe(false));
    expect(supportsHiddenUntilFound()).toBe(true);
  });
});

describe('bindFindable', () => {
  it('keeps a closed findable panel until-found, and puts it back after a framework writes hidden as a boolean', async () => {
    supportFind();
    const el = document.createElement('div');
    document.body.append(el);
    const binding = bindFindable(el, { shown: () => false, findable: () => true, reveal: () => {} });
    expect(el.getAttribute('hidden')).toBe('until-found');
    el.setAttribute('hidden', '');
    await flushObservers();
    expect(el.getAttribute('hidden')).toBe('until-found');
    binding();
  });

  it('a find match the owner refuses gets hidden back; a match it accepts calls reveal once', async () => {
    supportFind();
    const el = document.createElement('div');
    document.body.append(el);
    let shown = false;
    const reveal = vi.fn();
    const binding = bindFindable(el, { shown: () => shown, findable: () => true, reveal });
    el.dispatchEvent(new Event('beforematch'));
    el.removeAttribute('hidden');
    await flushObservers();
    expect(reveal).toHaveBeenCalledTimes(1);
    expect(el.getAttribute('hidden')).toBe('until-found');
    shown = true;
    el.dispatchEvent(new Event('beforematch'));
    expect(reveal).toHaveBeenCalledTimes(1);
    binding();
  });

  it('falls back to plain hidden when not findable or when find in page cannot reveal; check() follows the option', async () => {
    const el = document.createElement('div');
    document.body.append(el);
    withoutFind(() => {
      const unsupported = bindFindable(el, { shown: () => false, findable: () => true, reveal: () => {} });
      expect(el.getAttribute('hidden')).toBe('');
      unsupported();
    });
    let findable = true;
    const binding = bindFindable(el, { shown: () => false, findable: () => findable, reveal: () => {} });
    expect(el.getAttribute('hidden')).toBe('until-found');
    findable = false;
    binding.check();
    expect(el.getAttribute('hidden')).toBe('');
    binding();
  });

  it('its cleanup removes the beforematch listener and the observer', async () => {
    supportFind();
    const el = document.createElement('div');
    document.body.append(el);
    const reveal = vi.fn();
    const binding = bindFindable(el, { shown: () => false, findable: () => true, reveal });
    binding();
    el.dispatchEvent(new Event('beforematch'));
    el.setAttribute('hidden', '');
    await flushObservers();
    expect(reveal).not.toHaveBeenCalled();
    expect(el.getAttribute('hidden')).toBe('');
  });
});

describe('bindPanel', () => {
  let store: Store<{ open: boolean }>;
  let el: HTMLElement;
  let trigger: HTMLButtonElement;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame'] });
    store = createStore<{ open: boolean }>({ open: false });
    trigger = document.createElement('button');
    trigger.setAttribute('aria-controls', 'panel');
    el = document.createElement('div');
    el.id = 'panel';
    el.innerHTML = '<a href="#x">Link</a>';
    Object.defineProperty(el, 'scrollHeight', { value: 120, configurable: true });
    Object.defineProperty(el, 'scrollWidth', { value: 300, configurable: true });
    document.body.append(trigger, el);
  });

  const bind = (extra: Partial<PanelOptions> = {}) =>
    bindPanel(el, { open: () => store.get().open, subscribe: (listener) => store.subscribe(listener), feedback: motion, ...extra });
  const height = () => el.style.getPropertyValue(PANEL_SIZE_VARS.height);
  const frames = (count = 3) => vi.advanceTimersByTimeAsync(16 * count);

  it('a panel open on mount shows without an animation and reports no settle', async () => {
    store.set({ open: true });
    const settled = vi.fn();
    const cleanup = bind({ settled });
    expect(height()).toBe('auto');
    expect(el.hasAttribute('data-starting-style')).toBe(false);
    await frames();
    expect(settled).not.toHaveBeenCalled();
    cleanup();
  });

  it('opening writes data-state ahead of the render, starts from the starting style, measures, then settles at auto', async () => {
    el.setAttribute('hidden', '');
    const settled = vi.fn();
    const cleanup = bind({ settled });
    expect(height()).toBe('0px');
    store.set({ open: true });
    expect(el.getAttribute('data-state')).toBe('open');
    expect(el.hasAttribute('hidden')).toBe(false);
    expect(el.hasAttribute('data-starting-style')).toBe(true);
    expect(height()).toBe('120px');
    expect(el.style.getPropertyValue(PANEL_SIZE_VARS.width)).toBe('300px');
    await frames();
    expect(height()).toBe('auto');
    expect(settled).toHaveBeenCalledWith(true);
    cleanup();
  });

  it('closing plays the exit from the size it has now, moves focus inside back to the trigger, then calls exited', async () => {
    store.set({ open: true });
    const exited = vi.fn();
    const settled = vi.fn();
    const cleanup = bind({ exited, settled });
    (el.querySelector('a') as HTMLElement).focus();
    vi.spyOn(window, 'getComputedStyle').mockReturnValue({ height: '64px', width: '300px' } as CSSStyleDeclaration);
    store.set({ open: false });
    expect(document.activeElement).toBe(trigger);
    expect(el.getAttribute('data-state')).toBe('closing');
    expect(el.hasAttribute('data-ending-style')).toBe(true);
    expect(height()).toBe('64px');
    expect(exited).not.toHaveBeenCalled();
    await frames();
    expect(exited).toHaveBeenCalledTimes(1);
    expect(settled).toHaveBeenLastCalledWith(false);
    expect(el.getAttribute('data-state')).toBe('closed');
    expect(height()).toBe('0px');
    cleanup();
  });

  it('a transform-scaled ancestor does not change its measurements: layout sizes, never the scaled box', () => {
    store.set({ open: true });
    const cleanup = bind();
    vi.spyOn(el, 'getBoundingClientRect').mockReturnValue({ height: 32, width: 150, top: 0, left: 0, right: 150, bottom: 32, x: 0, y: 0, toJSON: () => ({}) } as DOMRect);
    vi.spyOn(window, 'getComputedStyle').mockReturnValue({ height: '64px', width: '300px' } as CSSStyleDeclaration);
    store.set({ open: false });
    expect(height()).toBe('64px');
    expect(el.style.getPropertyValue(PANEL_SIZE_VARS.width)).toBe('300px');
    store.set({ open: true });
    expect(height()).toBe('120px');
    cleanup();
  });

  it('a panel closed one frame after opening unmounts after its exit', async () => {
    const exited = vi.fn();
    const cleanup = bind({ exited });
    store.set({ open: true });
    await frames(1);
    store.set({ open: false });
    expect(el.hasAttribute('data-starting-style')).toBe(false);
    await frames();
    expect(exited).toHaveBeenCalledTimes(1);
    expect(el.getAttribute('data-state')).toBe('closed');
    cleanup();
  });

  it('reopening during the exit cancels it: exited never runs and the panel stays open', async () => {
    store.set({ open: true });
    const exited = vi.fn();
    const cleanup = bind({ exited });
    (el as HTMLElement & { getAnimations: () => Animation[] }).getAnimations = () => [
      { finished: new Promise(() => {}), timeline: null, effect: { getComputedTiming: () => ({ endTime: 200, localTime: 0 }) }, finish: () => {} } as unknown as Animation,
    ];
    store.set({ open: false });
    await frames(1);
    store.set({ open: true });
    expect(el.getAttribute('data-state')).toBe('open');
    expect(el.hasAttribute('data-ending-style')).toBe(false);
    await frames(40);
    expect(exited).not.toHaveBeenCalled();
    cleanup();
  });

  it('a find in page match opens the closed panel at once, with no animation', async () => {
    supportFind();
    const settled = vi.fn();
    const cleanup = bind({ findable: () => true, reveal: () => store.set({ open: true }), settled });
    expect(el.getAttribute('hidden')).toBe('until-found');
    el.dispatchEvent(new Event('beforematch'));
    expect(el.hasAttribute('data-starting-style')).toBe(false);
    expect(el.hasAttribute('hidden')).toBe(false);
    expect(height()).toBe('auto');
    expect(settled).toHaveBeenCalledWith(true);
    cleanup();
  });

  it('a closed findable panel goes back to until-found after its exit', async () => {
    supportFind();
    store.set({ open: true });
    const cleanup = bind({ findable: () => true });
    store.set({ open: false });
    await frames();
    expect(el.getAttribute('hidden')).toBe('until-found');
    cleanup();
  });

  it('reduced motion opens and closes at once, with no starting or ending style', () => {
    const exited = vi.fn();
    const settled = vi.fn();
    const cleanup = bind({ feedback: still, exited, settled });
    store.set({ open: true });
    expect(el.hasAttribute('data-starting-style')).toBe(false);
    expect(settled).toHaveBeenLastCalledWith(true);
    store.set({ open: false });
    expect(el.hasAttribute('data-ending-style')).toBe(false);
    expect(exited).toHaveBeenCalledTimes(1);
    expect(el.getAttribute('data-state')).toBe('closed');
    cleanup();
  });

  it('exit: false closes at once; a custom size writer and opening mode are used', () => {
    const size = vi.fn();
    const cleanup = bind({ exit: () => false, size, opening: () => 'instant' });
    store.set({ open: true });
    expect(size).toHaveBeenLastCalledWith(el, 'auto', 'auto');
    store.set({ open: false });
    expect(size).toHaveBeenLastCalledWith(el, '0px', '0px');
    expect(el.getAttribute('data-state')).toBe('closed');
    cleanup();
  });

  it('cleanup leaves no store listener, timer, frame or beforematch handler behind', async () => {
    supportFind();
    const reveal = vi.fn();
    const subscribe = vi.fn((listener: () => void) => store.subscribe(listener));
    const cleanup = bindPanel(el, { open: () => store.get().open, subscribe, findable: () => true, reveal, feedback: motion });
    store.set({ open: true });
    cleanup();
    expect(vi.getTimerCount()).toBe(0);
    store.set({ open: false });
    expect(el.hasAttribute('data-ending-style')).toBe(false);
    el.dispatchEvent(new Event('beforematch'));
    expect(reveal).not.toHaveBeenCalled();
  });
});

describe('ACC fold preset', () => {
  it("is ACC's useReveal: 250ms open, 200ms close on the glide curve; quick on the standard curve; 120ms reduced fade; 150ms chevron", () => {
    expect(ACC_FOLD).toEqual({
      default: { openMs: 250, closeMs: 200, ease: [0.23, 1, 0.32, 1] },
      quick: { openMs: 250, closeMs: 200, ease: [0.2, 0, 0, 1] },
      reduced: { fadeMs: 120 },
      chevron: { ms: 150, turnDeg: 180, ease: [0.23, 1, 0.32, 1] },
    });
  });
});
