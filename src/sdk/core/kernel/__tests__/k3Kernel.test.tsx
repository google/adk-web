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

// Kernel review findings. Each test failed on the code before the fix.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { css } from '../attrs.ts';
import { createChange } from '../change.ts';
import { canFocus, isInertOrHidden, tabbables } from '../dom.ts';
import { isFocusFromKeyboard, resetInputTracking, sourceOf, trackInput } from '../inputSource.ts';
import { definePrimitive } from '../primitive.ts';
import { createStore } from '../store.ts';

afterEach(() => {
  document.body.innerHTML = '';
  vi.useRealTimers();
  resetInputTracking();
});

describe('F-07: aria-hidden does not take an element out of the Tab order', () => {
  it('canFocus and tabbables keep an aria-hidden control, as a browser does; inert and hidden still drop it', () => {
    document.body.innerHTML = `
      <div id="wrap">
        <button id="plain">Plain</button>
        <div aria-hidden="true"><button id="under-aria-hidden">Under aria-hidden</button></div>
        <div inert><button id="under-inert">Under inert</button></div>
        <div hidden><button id="under-hidden">Under hidden</button></div>
      </div>`;
    const wrap = document.getElementById('wrap') as HTMLElement;
    expect(tabbables(wrap).map((el) => el.id)).toEqual(['plain', 'under-aria-hidden']);
    expect(canFocus(document.getElementById('under-aria-hidden'))).toBe(true);
    // The assistive-technology question keeps its meaning.
    expect(isInertOrHidden(document.getElementById('under-aria-hidden') as HTMLElement)).toBe(true);
  });
});

describe('XF-04: a redirect back to the current value wins', () => {
  it('an on<Key>Change that redirects to the value already in the store keeps that value', () => {
    const store = createStore({ value: 'a' });
    const heard: string[] = [];
    let change!: ReturnType<typeof createChange<{ onValueChange?: (v: string) => void }, { value: string }>>;
    const options = {
      onValueChange: (v: string) => {
        heard.push(v);
        // Validation that refuses 'b' by asking for the old value instead.
        if (v === 'b') change('value', 'a', { reason: 'imperative' });
      },
    };
    change = createChange({ store, options: () => options });
    change('value', 'b', { reason: 'item-press' });
    expect(store.get().value).toBe('a');
    expect(heard).toEqual(['b', 'a']);
  });
});

describe('XF-14: live style properties clear', () => {
  it('a CSS custom property that a live part stops writing is removed from the element', () => {
    const meter = definePrimitive({
      name: 'k3-meter',
      state: () => ({ x: '12px' as string | undefined }),
      live: ['x'],
      api: (context) => ({ set: (x: string | undefined) => context.store.set({ x }) }),
      parts: (part) => ({ bar: part({ live: (state) => ({ style: css({ '--x': state.x, width: state.x }) }) }) }),
    });
    const instance = meter.create({});
    const el = document.createElement('div');
    document.body.append(el);
    const unbind = instance.bindPart('bar', '', el);
    expect(el.style.getPropertyValue('--x')).toBe('12px');
    expect(el.style.width).toBe('12px');
    instance.api.set(undefined);
    expect(el.style.getPropertyValue('--x')).toBe('');
    expect(el.style.width).toBe('');
    instance.api.set('20px');
    expect(el.style.getPropertyValue('--x')).toBe('20px');
    unbind();
  });

  it('a style the author set on the element is left alone', () => {
    const meter = definePrimitive({
      name: 'k3-meter-2',
      state: () => ({ x: '12px' as string | undefined }),
      live: ['x'],
      api: (context) => ({ set: (x: string | undefined) => context.store.set({ x }) }),
      parts: (part) => ({ bar: part({ live: (state) => ({ style: css({ '--x': state.x }) }) }) }),
    });
    const instance = meter.create({});
    const el = document.createElement('div');
    el.style.setProperty('--y', '4px');
    document.body.append(el);
    const unbind = instance.bindPart('bar', '', el);
    instance.api.set(undefined);
    expect(el.style.getPropertyValue('--y')).toBe('4px');
    unbind();
  });
});

describe('XF-08 (rest): the last input expires', () => {
  it('sourceOf() with no event forgets a key press after a second', () => {
    vi.useFakeTimers({ toFake: ['Date', 'performance'] });
    trackInput();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
    expect(sourceOf()).toBe('keyboard');
    vi.advanceTimersByTime(5 * 60 * 1000);
    expect(sourceOf()).toBe('programmatic');
  });

  it('a focus event long after a key press is not the keyboard', () => {
    vi.useFakeTimers({ toFake: ['Date', 'performance'] });
    trackInput();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab' }));
    expect(sourceOf(new FocusEvent('focus'))).toBe('keyboard');
    vi.advanceTimersByTime(60 * 1000);
    expect(sourceOf(new FocusEvent('focus'))).toBe('programmatic');
  });
});

describe('r2 eval: announcer regions carry sr-only', () => {
  it('a reader that drops .sr-only elements gets no announcer text, while the message is still in its region', async () => {
    const { announce, prepareAnnouncements, SDK_ANNOUNCER_ATTR } = await import('../announce.ts');
    document.body.innerHTML = '<main><p>2 agents</p></main>';
    prepareAnnouncements(document);
    announce('2 selected');
    await new Promise((resolve) => setTimeout(resolve, 5));
    const regions = [...document.querySelectorAll<HTMLElement>(`[${SDK_ANNOUNCER_ATTR}]`)];
    expect(regions).toHaveLength(2);
    for (const region of regions) {
      expect(region.classList.contains('sr-only')).toBe(true);
      // The inline styles stay, so the region hides without the stylesheet too.
      expect(region.style.position).toBe('absolute');
    }
    expect(document.body.textContent).toContain('2 selected');
    const copy = document.body.cloneNode(true) as HTMLElement;
    copy.querySelectorAll('.sr-only').forEach((el) => el.remove());
    expect(copy.textContent).not.toContain('2 selected');
    expect(copy.textContent).toContain('2 agents');
  });
});

describe('XF-08 (rest): isFocusFromKeyboard expires', () => {
  it('a focus long after the last key press is not keyboard focus', () => {
    vi.useFakeTimers({ toFake: ['Date', 'performance'] });
    trackInput();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab' }));
    expect(isFocusFromKeyboard()).toBe(true);
    vi.advanceTimersByTime(2 * 60 * 1000);
    expect(isFocusFromKeyboard()).toBe(false);
  });
});

describe('XF-02 (rest): visibility hidden on an ancestor', () => {
  it('canFocus drops a control under visibility: hidden and keeps one an inner visibility: visible shows again', () => {
    document.body.innerHTML = '<div style="visibility: hidden"><button id="in">In</button><span style="visibility: visible"><button id="shown">Shown</button></span></div>';
    expect(canFocus(document.getElementById('in'))).toBe(false);
    expect(canFocus(document.getElementById('shown'))).toBe(true);
  });
});
