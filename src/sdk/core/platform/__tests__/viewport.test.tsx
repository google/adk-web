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

// bindViewport and bindAvoidKeyboard against a scripted visual viewport: a phone keyboard opening and closing, a
// hardware keyboard, iOS panning, pinch zoom, shared listeners and cleanup.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bindAvoidKeyboard, bindViewport, opensKeyboard, viewportFollowers, type ViewportState } from '../viewport.ts';

/** A visual viewport the test moves, like a phone's when its keyboard opens. */
class FakeViewport extends EventTarget {
  width = 390;
  height = 800;
  offsetTop = 0;
  offsetLeft = 0;
  scale = 1;
  set(patch: Partial<Pick<FakeViewport, 'width' | 'height' | 'offsetTop' | 'offsetLeft' | 'scale'>>) {
    Object.assign(this, patch);
    this.dispatchEvent(new Event('resize'));
  }
}

let visual: FakeViewport;
const original = Object.getOwnPropertyDescriptor(window, 'visualViewport');
const cleanups: (() => void)[] = [];

beforeEach(() => {
  visual = new FakeViewport();
  Object.defineProperty(window, 'visualViewport', { configurable: true, value: visual });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 });
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 });
});
afterEach(() => {
  cleanups.splice(0).forEach((stop) => stop());
  if (original) Object.defineProperty(window, 'visualViewport', original);
  else delete (window as { visualViewport?: unknown }).visualViewport;
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

const field = () => {
  const input = document.createElement('input');
  document.body.append(input);
  return input;
};

function track(el: HTMLElement) {
  const states: ViewportState[] = [];
  cleanups.push(bindViewport(el, { onChange: (state) => states.push(state) }));
  return states;
}

describe('bindViewport', () => {
  it('reports once at the start and writes the viewport variables', () => {
    const el = document.createElement('div');
    document.body.append(el);
    const states = track(el);
    expect(states).toHaveLength(1);
    expect(states[0]).toMatchObject({ keyboard: 0, keyboardInset: 0, width: 390, height: 800, scale: 1, safeArea: { top: 0, right: 0, bottom: 0, left: 0 } });
    expect(el.style.getPropertyValue('--visual-viewport-height')).toBe('800px');
    expect(el.style.getPropertyValue('--keyboard-inset')).toBe('0px');
    expect(el.hasAttribute('data-keyboard')).toBe(false);
  });

  it('measures an on-screen keyboard while a field has focus, and keeps it while focus moves between fields', () => {
    const el = document.createElement('div');
    document.body.append(el);
    const states = track(el);
    const a = field();
    const b = field();
    a.focus();
    visual.set({ height: 500 });
    expect(states.at(-1)).toMatchObject({ keyboard: 300, keyboardInset: 300, height: 500 });
    expect(el.style.getPropertyValue('--keyboard-inset')).toBe('300px');
    expect(el.hasAttribute('data-keyboard')).toBe(true);
    b.focus();
    expect(states.at(-1)).toMatchObject({ keyboard: 300 });
    b.blur();
    visual.set({ height: 800 });
    expect(states.at(-1)).toMatchObject({ keyboard: 0, keyboardInset: 0 });
    expect(el.hasAttribute('data-keyboard')).toBe(false);
  });

  it('keeps the keyboard inset at zero when a hardware keyboard is attached and a field is focused', () => {
    const el = document.createElement('div');
    document.body.append(el);
    const states = track(el);
    field().focus();
    visual.dispatchEvent(new Event('resize'));
    expect(states.at(-1)).toMatchObject({ keyboard: 0, keyboardInset: 0 });
    expect(el.hasAttribute('data-keyboard')).toBe(false);
  });

  it('reports less inset while iOS pans the visual viewport, and the pan offset', () => {
    const el = document.createElement('div');
    document.body.append(el);
    const states = track(el);
    field().focus();
    visual.set({ height: 500, offsetTop: 120 });
    expect(states.at(-1)).toMatchObject({ keyboard: 300, keyboardInset: 180, offsetTop: 120 });
    expect(el.style.getPropertyValue('--visual-viewport-top')).toBe('120px');
  });

  it('does not read pinch zoom as a keyboard', () => {
    const el = document.createElement('div');
    document.body.append(el);
    const states = track(el);
    visual.set({ width: 195, height: 400, scale: 2 });
    field().focus();
    visual.dispatchEvent(new Event('resize'));
    expect(states.at(-1)).toMatchObject({ keyboard: 0, scale: 2 });
  });

  it('re-measures after the phone turns while typing', () => {
    const el = document.createElement('div');
    document.body.append(el);
    const states = track(el);
    field().focus();
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 390 });
    visual.set({ width: 800, height: 390 });
    expect(states.at(-1)).toMatchObject({ keyboard: 0 });
    visual.set({ height: 190 });
    expect(states.at(-1)).toMatchObject({ keyboard: 200 });
  });

  it('shares one set of listeners per window, and removes everything at cleanup', () => {
    const add = vi.spyOn(visual, 'addEventListener');
    const remove = vi.spyOn(visual, 'removeEventListener');
    const a = document.createElement('div');
    const b = document.createElement('div');
    document.body.append(a, b);
    const stopA = bindViewport(a);
    const stopB = bindViewport(b);
    expect(viewportFollowers(window)).toBe(2);
    expect(add.mock.calls.map(([type]) => type)).toEqual(['resize', 'scroll']);
    expect(document.querySelectorAll('[data-sdk-safe-area-probe]')).toHaveLength(2);
    stopA();
    stopB();
    expect(viewportFollowers(window)).toBe(0);
    expect(remove.mock.calls.map(([type]) => type)).toEqual(['resize', 'scroll']);
    expect(document.querySelectorAll('[data-sdk-safe-area-probe]')).toHaveLength(0);
    expect(a.getAttribute('style') ?? '').not.toContain('--visual-viewport');
  });

  it('works without a visual viewport (an old browser), reading the window', () => {
    delete (window as { visualViewport?: unknown }).visualViewport;
    Object.defineProperty(window, 'visualViewport', { configurable: true, value: undefined });
    const el = document.createElement('div');
    document.body.append(el);
    const states = track(el);
    expect(states[0]).toMatchObject({ width: 390, height: 800, keyboard: 0 });
  });
});

describe('bindAvoidKeyboard', () => {
  function bar(bottom: number, height = 56) {
    const el = document.createElement('div');
    document.body.append(el);
    let lift = 0;
    vi.spyOn(el, 'getBoundingClientRect').mockImplementation(() => ({ top: bottom - height - lift, bottom: bottom - lift, left: 0, right: 390, width: 390, height, x: 0, y: bottom - height - lift, toJSON: () => ({}) }) as DOMRect);
    const lifts: number[] = [];
    cleanups.push(bindAvoidKeyboard(el, { onLift: (value) => { lift = value; lifts.push(value); } }));
    return { el, lifts };
  }

  it('lifts a bottom bar above the keyboard through translate, and puts it back when the keyboard closes', () => {
    const { el, lifts } = bar(800);
    const input = field();
    input.focus();
    visual.set({ height: 500 });
    expect(lifts.at(-1)).toBe(300);
    expect(el.style.translate).toBe('0px -300px');
    expect(el.hasAttribute('data-keyboard')).toBe(true);
    input.blur();
    visual.set({ height: 800 });
    expect(lifts.at(-1)).toBe(0);
    expect(el.style.translate).toBe('');
    expect(el.hasAttribute('data-keyboard')).toBe(false);
  });

  it('keeps its own translate, percentages too', () => {
    const el = document.createElement('div');
    // jsdom's style parser drops calc() in translate; a browser keeps it. Hold the written value as a browser would.
    let translate = '-50% 0px';
    Object.defineProperty(el.style, 'translate', { configurable: true, get: () => translate, set: (value: string) => {
        translate = value;
      },
    });
    document.body.append(el);
    const real = window.getComputedStyle.bind(window);
    vi.spyOn(window, 'getComputedStyle').mockImplementation((target, pseudo) => (target === el ? ({ translate: '-50% -10%' } as unknown as CSSStyleDeclaration) : real(target, pseudo)));
    vi.spyOn(el, 'getBoundingClientRect').mockImplementation(() => ({ top: 744, bottom: 800, left: 0, right: 0, width: 0, height: 56, x: 0, y: 744, toJSON: () => ({}) }) as DOMRect);
    let stopped = false;
    const unbind = bindAvoidKeyboard(el);
    const stop = () => {
      if (!stopped) unbind();
      stopped = true;
    };
    cleanups.push(stop);
    field().focus();
    visual.set({ height: 600 });
    expect(el.style.translate).toBe('-50% calc(-10% - 200px)');
    stop();
    expect(el.style.translate).toBe('-50% 0px');
  });

  it('leaves an element below the layout viewport where it is', () => {
    const { lifts } = bar(1200);
    field().focus();
    visual.set({ height: 500 });
    expect(lifts).toEqual([]);
  });

  it('measures again once a frame on a container scroll, only while the keyboard is open', () => {
    const frame = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
      callback(0);
      return 1;
    });
    bar(800);
    document.body.dispatchEvent(new Event('scroll'));
    expect(frame).not.toHaveBeenCalled();
    field().focus();
    visual.set({ height: 500 });
    document.body.dispatchEvent(new Event('scroll'));
    expect(frame).toHaveBeenCalledTimes(1);
  });

  it('does nothing without a visual viewport, and its cleanup removes its origin marker', () => {
    const el = document.createElement('div');
    document.body.append(el);
    const stop = bindAvoidKeyboard(el);
    expect(document.querySelectorAll('[data-sdk-viewport-origin]')).toHaveLength(1);
    stop();
    expect(document.querySelectorAll('[data-sdk-viewport-origin]')).toHaveLength(0);
    Object.defineProperty(window, 'visualViewport', { configurable: true, value: undefined });
    const none = bindAvoidKeyboard(el);
    expect(document.querySelectorAll('[data-sdk-viewport-origin]')).toHaveLength(0);
    none();
  });
});

describe('opensKeyboard', () => {
  it('knows which focus opens an on-screen keyboard', () => {
    expect(opensKeyboard(document.createElement('textarea'))).toBe(true);
    expect(opensKeyboard(Object.assign(document.createElement('input'), { type: 'email' }))).toBe(true);
    expect(opensKeyboard(Object.assign(document.createElement('input'), { type: 'checkbox' }))).toBe(false);
    expect(opensKeyboard(document.createElement('iframe'))).toBe(true);
    expect(opensKeyboard(document.createElement('button'))).toBe(false);
  });
});
