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

// usePosition against two defect classes found elsewhere in the SDK. (1) "A hook reads its options
// at mount only": render, render again with the anchor or a callback changed. (2) "A ref
// forwarder calls the ref with null instead of running its cleanup": one positioner per popup.
import React, { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { positionListenerCount, type PositionResult } from '../position.ts';
import { usePosition, type UsePositionOptions } from '../../../react/usePosition.ts';

type Layout = { x: number; y: number; width: number; height: number };

function lay(el: Element, box: Layout) {
  const rectOf = () => ({ ...box, left: box.x, top: box.y, right: box.x + box.width, bottom: box.y + box.height, toJSON: () => box });
  Object.defineProperty(el, 'getBoundingClientRect', { configurable: true, writable: true, value: rectOf });
  Object.defineProperty(el, 'getClientRects', { configurable: true, writable: true, value: () => [rectOf()] });
  Object.defineProperty(el, 'offsetWidth', { configurable: true, get: () => box.width });
  Object.defineProperty(el, 'offsetHeight', { configurable: true, get: () => box.height });
}

const BOXES = { a: { x: 100, y: 100, width: 80, height: 32 }, b: { x: 500, y: 300, width: 80, height: 32 }, float: { x: 0, y: 0, width: 200, height: 100 } };

/** Clones its child with a ref that forwards the element and drops the returned cleanup, as a legacy forwarder does. */
const Forwarder: React.FC<{ children: React.ReactElement<{ ref?: React.Ref<HTMLElement> }> }> = ({ children }) => {
  const childRef = (children.props as { ref?: React.Ref<HTMLElement> }).ref;
  const forward = React.useCallback(
    (el: HTMLElement | null) => {
      if (el) lay(el, BOXES.float);
      if (typeof childRef === 'function') childRef(el);
    },
    [childRef],
  );
  return React.cloneElement(children, { ref: forward });
};

const Demo: React.FC<{ on: 'a' | 'b'; forward?: boolean } & Omit<UsePositionOptions, 'anchor'>> = ({ on, forward, ...options }) => {
  const [anchors] = React.useState(() => {
    const make = (box: Layout) => {
      const el = document.createElement('button');
      document.body.append(el);
      lay(el, box);
      return el;
    };
    return { a: make(BOXES.a), b: make(BOXES.b) };
  });
  const { ref, placement } = usePosition({ anchor: anchors[on], side: 'bottom', ...options });
  const plain = React.useCallback(
    (el: HTMLElement | null) => {
      if (el) lay(el, BOXES.float);
      return ref(el);
    },
    [ref],
  );
  return (
    <>
      {forward ? (
        <Forwarder>
          <div ref={ref} data-testid="float" />
        </Forwarder>
      ) : (
        <div ref={plain} data-testid="float" />
      )}
      <output data-testid="side">{placement ? placement.side : 'none'}</output>
    </>
  );
};

beforeEach(() => {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1000 });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 });
});
afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

const float = () => screen.getByTestId('float');

describe('usePosition reads its options when it uses them (wave 3)', () => {
  it('anchor: a new anchor element after mount moves the popup under it', () => {
    const view = render(<Demo on="a" />);
    expect([float().style.left, float().style.top]).toEqual(['100px', '136px']);
    view.rerender(<Demo on="b" />);
    expect([float().style.left, float().style.top]).toEqual(['500px', '336px']);
  });

  it('onPlace: the newest callback hears the next placement', () => {
    const first = vi.fn();
    const second = vi.fn<(result: PositionResult) => void>();
    const view = render(<Demo on="a" onPlace={first} />);
    const before = first.mock.calls.length;
    view.rerender(<Demo on="b" onPlace={second} />);
    expect(first.mock.calls.length).toBe(before);
    expect(second).toHaveBeenCalled();
    expect(second.mock.calls.at(-1)?.[0].x).toBe(500);
  });
});

describe('usePosition behind a ref forwarder (wave 3, the P07 class)', () => {
  it('keeps one positioner under StrictMode and leaves no listener after unmount', async () => {
    const onPlace = vi.fn();
    const view = render(
      <StrictMode>
        <Demo on="a" forward onPlace={onPlace} />
      </StrictMode>,
    );
    expect(float().style.top).toBe('136px');
    onPlace.mockClear();
    await act(async () => {
      BOXES.a.x = 120;
      window.dispatchEvent(new Event('resize'));
      await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
    });
    BOXES.a.x = 100;
    expect(onPlace).toHaveBeenCalledTimes(1);
    view.unmount();
    await act(async () => {
      await Promise.resolve();
    });
    expect(positionListenerCount()).toBe(0);
  });
});
