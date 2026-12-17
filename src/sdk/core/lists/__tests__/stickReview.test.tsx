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

// Review findings on stick-to-bottom: the IME guard on its key intent and options read live by the hook.
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { useStickToBottom } from '../../../react/useStickToBottom.ts';
import { createStickToBottom } from '../stickToBottom.ts';

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

/** A scroller 100px tall over 1000px of content, at its end. */
function tallScroller(el: HTMLElement) {
  let top = 900;
  Object.defineProperty(el, 'scrollHeight', { configurable: true, get: () => 1000 });
  Object.defineProperty(el, 'clientHeight', { configurable: true, get: () => 100 });
  Object.defineProperty(el, 'scrollTop', { configurable: true, get: () => top, set: (v: number) => {
      top = Math.max(0, Math.min(900, v));
    } });
  el.scrollTo = ((init: ScrollToOptions) => {
    if (init.top !== undefined) top = Math.max(0, Math.min(900, init.top));
  }) as typeof el.scrollTo;
  return {
    scroll(to: number) {
      top = to;
      el.dispatchEvent(new Event('scroll'));
    },
  };
}

describe('review wave 1: stick-to-bottom', () => {
  it('m5: a key an input method is composing never releases the follow, even with release: any', () => {
    document.body.innerHTML = '<div id="s"></div>';
    const el = document.getElementById('s') as HTMLElement;
    tallScroller(el);
    const stick = createStickToBottom({ release: 'any' });
    const unbind = stick.bind(el);
    try {
      el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Process', isComposing: true, bubbles: true }));
      const legacy = new KeyboardEvent('keydown', { key: 'a', bubbles: true });
      Object.defineProperty(legacy, 'keyCode', { value: 229 });
      el.dispatchEvent(legacy);
      expect(stick.get().following).toBe(true);
      el.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
      expect(stick.get().following).toBe(false);
    } finally {
      unbind();
      stick.destroy();
    }
  });

  it('m3: useStickToBottom applies a new threshold without a remount', async () => {
    let box: ReturnType<typeof tallScroller> | null = null;
    function Log({ threshold }: { threshold: number }) {
      const stick = useStickToBottom({ threshold });
      return (
        <div
          ref={(el) => {
            if (el && !box) box = tallScroller(el);
            stick.scroller(el);
          }}
          data-at-end={String(stick.atEnd)}
        />
      );
    }
    const { rerender } = render(<Log threshold={0} />);
    const el = document.querySelector('[data-at-end]') as HTMLElement;
    await act(async () => box!.scroll(850));
    expect(el.dataset.atEnd).toBe('false');
    rerender(<Log threshold={80} />);
    await act(async () => box!.scroll(840));
    expect(el.dataset.atEnd).toBe('true');
  });
});
