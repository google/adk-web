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

// usePosition: binds while the popup is mounted, re-places when its options change, reports side and alignment as
// state without a render per pixel, and leaves nothing behind after unmount (StrictMode included).
import React, { Profiler, StrictMode, useRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { hoverCardPlacement, positionListenerCount, type Side } from '../position.ts';
import { usePosition } from '../../../react/usePosition.ts';

type Layout = { x: number; y: number; width: number; height: number };

function lay(el: Element, box: Layout) {
  const rectOf = () => ({ ...box, left: box.x, top: box.y, right: box.x + box.width, bottom: box.y + box.height, toJSON: () => box });
  Object.defineProperty(el, 'getBoundingClientRect', { configurable: true, writable: true, value: rectOf });
  Object.defineProperty(el, 'getClientRects', { configurable: true, writable: true, value: () => [rectOf()] });
  Object.defineProperty(el, 'offsetWidth', { configurable: true, get: () => box.width });
  Object.defineProperty(el, 'offsetHeight', { configurable: true, get: () => box.height });
  return box;
}

const boxes = { anchor: { x: 100, y: 100, width: 80, height: 32 }, float: { x: 0, y: 0, width: 200, height: 100 } };
let renders = 0;

const Demo: React.FC<{ side?: Side; hover?: boolean; onHidden?: (hidden: boolean) => void }> = ({ side = 'bottom', hover, onHidden }) => {
  const anchorRef = useRef<HTMLButtonElement | null>(null);
  const layAnchor = React.useCallback((el: HTMLButtonElement | null) => {
    anchorRef.current = el;
    if (el) lay(el, boxes.anchor);
  }, []);
  const layFloat = React.useCallback((el: HTMLElement | null) => {
    if (el) lay(el, boxes.float);
  }, []);
  const { ref, placement } = usePosition({
    anchor: anchorRef,
    ...(hover ? hoverCardPlacement() : { side }),
    onAnchorHidden: onHidden ? (hidden) => onHidden(hidden) : undefined,
  });
  const both = React.useCallback(
    (el: HTMLElement | null) => {
      layFloat(el);
      return ref(el);
    },
    [layFloat, ref],
  );
  return (
    <>
      <button ref={layAnchor} type="button">
        anchor
      </button>
      <div ref={both} data-testid="float" />
      <output data-testid="side" data-hidden={String(placement?.anchorHidden ?? false)}>{placement ? `${placement.side} ${placement.align} ${String(placement.flipped)}` : 'none'}</output>
    </>
  );
};

beforeEach(() => {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1000 });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 });
  boxes.anchor = { x: 100, y: 100, width: 80, height: 32 };
  renders = 0;
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('usePosition', () => {
  it('places the popup and reports side and alignment as state', () => {
    render(<Demo />);
    const float = screen.getByTestId('float');
    expect([float.style.left, float.style.top]).toEqual(['100px', '136px']);
    expect(screen.getByTestId('side').textContent).toBe('bottom start false');
  });

  it('places again at once when the options change, and the summary follows', () => {
    const { rerender } = render(<Demo />);
    rerender(<Demo side="right" />);
    const float = screen.getByTestId('float');
    expect([float.style.left, float.style.top]).toEqual(['184px', '100px']);
    expect(screen.getByTestId('side').textContent).toBe('right start false');
  });

  it('takes a preset: the hover card sits 8px under its anchor', () => {
    render(<Demo hover />);
    expect(screen.getByTestId('float').style.top).toBe('140px');
  });

  it('re-renders only when the side or alignment changes, not on every move', async () => {
    render(
      <Profiler id="demo" onRender={() => (renders += 1)}>
        <Demo />
      </Profiler>,
    );
    const settled = renders;
    expect(settled).toBeGreaterThan(0);
    for (let step = 0; step < 5; step += 1) {
      boxes.anchor.x = 110 + step;
      await act(async () => {
        window.dispatchEvent(new Event('resize'));
        await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
      });
    }
    expect(screen.getByTestId('float').style.left).toBe('114px');
    expect(renders).toBe(settled);
  });

  it('reports an anchor scrolled out of sight in the summary when onAnchorHidden is given', async () => {
    const onHidden = vi.fn();
    render(<Demo onHidden={onHidden} />);
    expect(onHidden).not.toHaveBeenCalled();
    boxes.anchor.y = -100;
    await act(async () => {
      window.dispatchEvent(new Event('scroll'));
      await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
    });
    expect(onHidden).toHaveBeenLastCalledWith(true);
    expect(screen.getByTestId('side').getAttribute('data-hidden')).toBe('true');
  });

  it('leaves no listener after unmount, under StrictMode too', async () => {
    const { unmount } = render(
      <StrictMode>
        <Demo />
      </StrictMode>,
    );
    expect(positionListenerCount()).toBe(1);
    expect(screen.getByTestId('float').style.left).toBe('100px');
    unmount();
    await act(async () => {
      await Promise.resolve();
    });
    expect(positionListenerCount()).toBe(0);
  });
});
