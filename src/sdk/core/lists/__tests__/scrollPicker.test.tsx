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

// bindScrollPicker on a fake wheel (dom project): rest, keys, drag, transforms, RTL, hidden binding and cleanup.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bindScrollPicker, type ScrollPickerOptions } from '../scrollPicker.ts';

const ROW = 40;
const PAD = 40;
const CLIENT = 120;

let observers: { callback: () => void; target?: Element }[] = [];
class FakeResizeObserver {
  private entry: { callback: () => void; target?: Element };
  constructor(callback: () => void) {
    this.entry = { callback };
    observers.push(this.entry);
  }
  observe(target: Element) {
    this.entry.target = target;
  }
  unobserve() {}
  disconnect() {
    observers = observers.filter((o) => o !== this.entry);
  }
}

function pointer(type: string, init: { clientX?: number; clientY?: number; pointerType?: string; button?: number; pointerId?: number }) {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: init.clientX ?? 10, clientY: init.clientY ?? 0, button: init.button ?? 0 });
  Object.defineProperty(event, 'pointerType', { value: init.pointerType ?? 'mouse' });
  Object.defineProperty(event, 'pointerId', { value: init.pointerId ?? 1 });
  return event;
}

/** A vertical (or horizontal) wheel of `count` options, 40 px each, padded so the ends can center. */
function wheel(count: number, init: { selected?: number; disabled?: number[]; horizontal?: boolean; rtl?: boolean; scale?: number; hidden?: boolean } = {}) {
  const labels = Array.from({ length: count }, (_, i) => `${i}`);
  document.body.innerHTML = `<div id="w" role="listbox" tabindex="0" ${init.horizontal ? 'aria-orientation="horizontal"' : ''} ${init.rtl ? 'dir="rtl"' : ''}>${labels
    .map((l, i) => `<div role="option" aria-selected="${i === init.selected}" ${init.disabled?.includes(i) ? 'aria-disabled="true"' : ''}>${l}</div>`)
    .join('')}</div>`;
  const list = document.getElementById('w') as HTMLElement;
  const scale = init.scale ?? 1;
  const state = { pos: 0, hidden: !!init.hidden };
  const axis = init.horizontal ? 'Left' : 'Top';
  const max = PAD * 2 + count * ROW - CLIENT;
  const read = () => (init.rtl ? -state.pos : state.pos);
  const write = (v: number) => {
    const physical = init.rtl ? -v : v;
    state.pos = Math.max(0, Math.min(max, physical));
  };
  Object.defineProperty(list, `scroll${axis}`, { configurable: true, get: read, set: write });
  Object.defineProperty(list, init.horizontal ? 'clientWidth' : 'clientHeight', { configurable: true, get: () => CLIENT });
  Object.defineProperty(list, init.horizontal ? 'scrollWidth' : 'scrollHeight', { configurable: true, get: () => PAD * 2 + count * ROW });
  Object.defineProperty(list, init.horizontal ? 'offsetWidth' : 'offsetHeight', { configurable: true, get: () => (state.hidden ? 0 : CLIENT) });
  Object.defineProperty(list, init.horizontal ? 'clientHeight' : 'clientWidth', { configurable: true, get: () => 100 });
  list.getBoundingClientRect = () => {
    const size = state.hidden ? 0 : CLIENT * scale;
    return (init.horizontal ? { left: 0, right: size, width: size, top: 0, bottom: 100, height: 100 } : { top: 0, bottom: size, height: size, left: 0, right: 100, width: 100 }) as DOMRect;
  };
  const options = [...list.querySelectorAll<HTMLElement>('[role="option"]')];
  options.forEach((option, i) => {
    option.getBoundingClientRect = () => {
      if (state.hidden) return { top: 0, bottom: 0, height: 0, left: 0, right: 0, width: 0 } as DOMRect;
      // Content coordinate of the option's start; RTL lays options out from the right edge.
      const contentStart = PAD + i * ROW;
      let start: number;
      if (init.horizontal && init.rtl) start = CLIENT - (contentStart + ROW - state.pos);
      else start = contentStart - state.pos;
      start *= scale;
      const size = ROW * scale;
      return (init.horizontal ? { left: start, right: start + size, width: size, top: 0, bottom: 100, height: 100 } : { top: start, bottom: start + size, height: size, left: 0, right: 100, width: 100 }) as DOMRect;
    };
  });
  list.scrollTo = ((to: ScrollToOptions) => {
    const v = init.horizontal ? to.left : to.top;
    const before = state.pos;
    if (v !== undefined) write(v);
    list.dispatchEvent(new Event('scroll'));
    // Browsers with scrollend fire it once a programmatic scroll lands.
    if (state.pos !== before && 'onscrollend' in list) list.dispatchEvent(new Event('scrollend'));
  }) as typeof list.scrollTo;
  const userScroll = (pos: number) => {
    state.pos = pos;
    list.dispatchEvent(new Event('scroll'));
  };
  const userScrollEnd = () => list.dispatchEvent(new Event('scrollend'));
  return { list, options, state, userScroll, userScrollEnd, center: (i: number) => PAD + i * ROW + ROW / 2 - CLIENT / 2 };
}

beforeEach(() => {
  observers = [];
  vi.stubGlobal('ResizeObserver', FakeResizeObserver);
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

function bind(w: ReturnType<typeof wheel>, options: ScrollPickerOptions = {}) {
  const onSelect = vi.fn();
  const cue = vi.fn();
  const cleanup = bindScrollPicker(w.list, { onSelect, feedback: { cue, reducedMotion: () => false }, ...options });
  return { onSelect, cue, cleanup };
}

describe('bindScrollPicker', () => {
  it('centers the aria-selected option at bind and writes --picker-offset per option', () => {
    const w = wheel(10, { selected: 4 });
    bind(w);
    expect(w.state.pos).toBe(w.center(4));
    vi.runAllTimers();
    expect(w.options[4]?.style.getPropertyValue('--picker-offset')).toBe('0');
    expect(w.options[6]?.style.getPropertyValue('--picker-offset')).toBe('2');
  });

  it('settles a free scroll on the nearest option at scrollend and selects it', () => {
    const w = wheel(10, { selected: 0 });
    const { onSelect } = bind(w);
    w.userScroll(w.center(3) - 8);
    w.userScrollEnd();
    expect(w.state.pos).toBe(w.center(3));
    expect(onSelect).toHaveBeenCalledWith(3, expect.objectContaining({ reason: 'scroll', element: w.options[3] }));
  });

  it('falls back to a rest timer where scrollend is missing (WebKit)', () => {
    const descriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'onscrollend');
    delete (HTMLElement.prototype as { onscrollend?: unknown }).onscrollend;
    try {
      const w = wheel(10, { selected: 0 });
      const { onSelect } = bind(w);
      w.userScroll(w.center(3) - 8);
      vi.advanceTimersByTime(119);
      expect(onSelect).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(w.state.pos).toBe(w.center(3));
      vi.advanceTimersByTime(120);
      expect(onSelect).toHaveBeenCalledWith(3, expect.objectContaining({ reason: 'scroll' }));
    } finally {
      if (descriptor) Object.defineProperty(HTMLElement.prototype, 'onscrollend', descriptor);
    }
  });

  it('settles on the nearest enabled option when a disabled one rests at the center', () => {
    const w = wheel(10, { selected: 0, disabled: [5] });
    const { onSelect } = bind(w);
    w.userScroll(w.center(5) + 4);
    w.userScrollEnd();
    expect(onSelect).toHaveBeenLastCalledWith(6, expect.anything());
  });

  it('selects through the list with the arrow keys, Home, End and PageDown, skipping disabled options, silently', () => {
    const w = wheel(10, { selected: 0, disabled: [1] });
    const { onSelect, cue } = bind(w);
    w.list.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', cancelable: true }));
    expect(onSelect).toHaveBeenLastCalledWith(2, expect.objectContaining({ reason: 'list-navigation', source: 'keyboard' }));
    w.list.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', cancelable: true }));
    expect(onSelect).toHaveBeenLastCalledWith(9, expect.anything());
    w.list.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', cancelable: true }));
    expect(onSelect).toHaveBeenLastCalledWith(0, expect.anything());
    w.list.dispatchEvent(new KeyboardEvent('keydown', { key: 'PageDown', cancelable: true }));
    expect(onSelect).toHaveBeenLastCalledWith(2, expect.anything());
    vi.runAllTimers();
    expect(cue).not.toHaveBeenCalled();
  });

  it('ignores keys while an IME composes', () => {
    const w = wheel(5, { selected: 0 });
    const { onSelect } = bind(w);
    w.list.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', isComposing: true, cancelable: true }));
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('runs a horizontal wheel from the right in RTL: ArrowLeft goes forward', () => {
    const w = wheel(8, { selected: 2, horizontal: true, rtl: true });
    const { onSelect } = bind(w);
    expect(w.state.pos).toBe(w.center(2));
    w.list.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', cancelable: true }));
    expect(onSelect).toHaveBeenLastCalledWith(3, expect.anything());
    expect(w.state.pos).toBe(w.center(3));
  });

  it('measures centers in layout pixels under a scale transform (a popup opening at 50%)', () => {
    const w = wheel(10, { selected: 6, scale: 0.5 });
    bind(w);
    expect(w.state.pos).toBe(w.center(6));
  });

  it('drags with a mouse: trigger, nudge and rest cues, snap off during the drag and inline styles put back, the ending click ignored', () => {
    const w = wheel(10, { selected: 0 });
    w.list.style.setProperty('scroll-snap-type', 'y mandatory');
    const { onSelect, cue } = bind(w);
    w.list.dispatchEvent(pointer('pointerdown', { clientY: 100 }));
    document.dispatchEvent(pointer('pointermove', { clientY: 99 }));
    expect(cue).not.toHaveBeenCalled();
    document.dispatchEvent(pointer('pointermove', { clientY: 40 }));
    expect(cue).toHaveBeenCalledWith({ phase: 'trigger', target: 'picker', source: 'mouse' });
    expect(w.list.style.getPropertyValue('scroll-snap-type')).toBe('none');
    document.dispatchEvent(pointer('pointermove', { clientY: -30 }));
    vi.advanceTimersByTime(20);
    expect(cue).toHaveBeenCalledWith(expect.objectContaining({ phase: 'nudge' }));
    document.dispatchEvent(pointer('pointerup', { clientY: -30 }));
    const before = onSelect.mock.calls.length;
    // WebKit's click on the option the drag started on comes right after pointerup.
    w.options[0]?.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    expect(onSelect.mock.calls.length).toBe(before);
    expect(w.list.style.getPropertyValue('scroll-snap-type')).toBe('y mandatory');
    expect(onSelect).toHaveBeenCalledWith(3, expect.objectContaining({ reason: 'drag' }));
    expect(cue).toHaveBeenCalledWith(expect.objectContaining({ phase: 'rest', source: 'mouse' }));
  });

  it('cancels a drag on pointercancel: cancel cue and back to where it started', () => {
    const w = wheel(10, { selected: 2 });
    const { cue } = bind(w);
    const start = w.state.pos;
    w.list.dispatchEvent(pointer('pointerdown', { clientY: 100 }));
    document.dispatchEvent(pointer('pointermove', { clientY: 20 }));
    document.dispatchEvent(pointer('pointercancel', { clientY: 20 }));
    expect(cue).toHaveBeenLastCalledWith({ phase: 'cancel', target: 'picker', source: 'mouse' });
    expect(w.state.pos).toBe(start);
  });

  it('leaves a press on the scrollbar to the browser', () => {
    const w = wheel(10, { selected: 0 });
    const { cue } = bind(w);
    w.list.dispatchEvent(pointer('pointerdown', { clientX: 105, clientY: 100 }));
    document.dispatchEvent(pointer('pointermove', { clientX: 105, clientY: 20 }));
    expect(cue).not.toHaveBeenCalled();
  });

  it('selects a clicked option and brings it to the center', () => {
    const w = wheel(10, { selected: 0 });
    const { onSelect } = bind(w);
    w.options[2]?.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    expect(onSelect).toHaveBeenCalledWith(2, expect.objectContaining({ reason: 'item-press' }));
    expect(w.state.pos).toBe(w.center(2));
  });

  it('follows aria-selected written by the app, and centers its value once a list bound while hidden gets a size', async () => {
    const w = wheel(10, { selected: 1 });
    bind(w);
    w.options[1]?.setAttribute('aria-selected', 'false');
    w.options[7]?.setAttribute('aria-selected', 'true');
    await vi.waitFor(() => expect(w.state.pos).toBe(w.center(7)));

    const hidden = wheel(10, { selected: 5, hidden: true });
    bind(hidden);
    expect(hidden.state.pos).toBe(0);
    hidden.state.hidden = false;
    observers.forEach((o) => o.callback());
    expect(hidden.state.pos).toBe(hidden.center(5));
  });

  it('settles a touch flick after the finger lifts, with touch cues, and glides instantly under reduced motion', () => {
    const w = wheel(10, { selected: 0 });
    const scrollTo = vi.spyOn(w.list, 'scrollTo');
    const cueSpy = vi.fn();
    const { onSelect } = bind(w, { feedback: { cue: cueSpy, reducedMotion: () => true } });
    w.list.dispatchEvent(new Event('touchstart'));
    w.userScroll(w.center(4) + 10);
    w.userScrollEnd();
    // Still touching: no rest yet.
    expect(onSelect).not.toHaveBeenCalled();
    w.list.dispatchEvent(new Event('touchend'));
    vi.advanceTimersByTime(120);
    expect(scrollTo).toHaveBeenLastCalledWith({ top: w.center(4), behavior: 'auto' });
    expect(onSelect).toHaveBeenCalledWith(4, expect.objectContaining({ reason: 'scroll', source: 'touch' }));
    expect(cueSpy).toHaveBeenCalledWith({ phase: 'rest', target: 'picker', source: 'touch' });
  });

  it('leaves no listener, observer or timer after cleanup', () => {
    const w = wheel(10, { selected: 0 });
    const { onSelect, cleanup } = bind(w);
    w.userScroll(w.center(4));
    cleanup();
    vi.runAllTimers();
    w.list.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', cancelable: true }));
    expect(onSelect).not.toHaveBeenCalled();
    expect(observers).toHaveLength(0);
  });
});
