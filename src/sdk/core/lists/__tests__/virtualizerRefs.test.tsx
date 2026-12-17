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

// useVirtualizer's measure refs against the defect class found in useRovingFocus: a ref forwarder calls the ref with null instead of running the cleanup it was given. A row that left must
// still drop its measure ref, or a long scroll keeps a closure for every row it ever showed.
import React, { useLayoutEffect } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { useVirtualizer } from '../../../react/useVirtualizer.ts';

const cleanups: (() => void)[] = [];
afterEach(() => {
  cleanup();
  cleanups.splice(0).forEach((fn) => fn());
  document.body.innerHTML = '';
});

/** Clones its child with a ref that forwards the element and drops the returned cleanup, as a legacy forwarder does. */
const Forwarder: React.FC<{ children: React.ReactElement<{ ref?: React.Ref<HTMLElement> }> }> = ({ children }) => {
  const childRef = (children.props as { ref?: React.Ref<HTMLElement> }).ref;
  const forward = React.useCallback(
    (el: HTMLElement | null) => {
      if (typeof childRef === 'function') childRef(el);
    },
    [childRef],
  );
  return React.cloneElement(children, { ref: forward });
};

/** Gives a scroller a fixed box and a writable scroll offset: jsdom has no layout. */
function fakeBox(el: HTMLElement, height: number) {
  let top = 0;
  Object.defineProperty(el, 'clientHeight', { configurable: true, get: () => height });
  Object.defineProperty(el, 'clientWidth', { configurable: true, get: () => 300 });
  Object.defineProperty(el, 'scrollTop', {
    configurable: true,
    get: () => top,
    set: (value: number) => {
      top = value;
    },
  });
  return {
    scroll(to: number) {
      top = to;
      el.dispatchEvent(new Event('scroll'));
    },
  };
}

describe('useVirtualizer behind a ref forwarder (wave 3, the P07 class)', () => {
  it('a row that left drops its measure ref even when a forwarder calls it with null', async () => {
    const original = HTMLElement.prototype.getBoundingClientRect;
    HTMLElement.prototype.getBoundingClientRect = function rect(this: HTMLElement) {
      return this.hasAttribute('data-index') ? ({ top: 0, left: 0, width: 300, height: 20, right: 300, bottom: 20, x: 0, y: 0, toJSON: () => ({}) } as DOMRect) : original.call(this);
    };
    cleanups.push(() => {
      HTMLElement.prototype.getBoundingClientRect = original;
    });
    let probe: ReturnType<typeof useVirtualizer> | null = null;
    function Measured() {
      const v = useVirtualizer({ count: 10_000, estimate: () => 20, initialViewport: 200, overscan: 2 });
      useLayoutEffect(() => {
        probe = v;
      });
      const { items, scroller, measure, rowProps, spacerStyle } = v;
      return (
        <div ref={scroller} data-name="scroller">
          <div style={spacerStyle}>
            {items.map((item) => (
              <Forwarder key={item.key}>
                <div ref={measure(item.index)} {...rowProps(item.index)} />
              </Forwarder>
            ))}
          </div>
        </div>
      );
    }
    render(<Measured />);
    const scroller = document.querySelector('[data-name="scroller"]') as HTMLElement;
    const box = fakeBox(scroller, 200);
    await act(async () => {
      probe!.scroller(null);
      probe!.scroller(scroller);
    });
    const ref5 = probe!.measure(5);
    for (let at = 0; at < 100_000; at += 5_000) await act(async () => box.scroll(at));
    expect(document.querySelector('[data-index="5"]')).toBeNull();
    expect(probe!.measure(5)).not.toBe(ref5);
  });
});
