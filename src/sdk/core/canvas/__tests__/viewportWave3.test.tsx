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

// Review findings against the canvas viewport: the zoom keys and the wheel leave a field and a scrolling card inside the canvas alone; a ref forwarder that
// calls the surface ref with null tears its wheel listener down; the hook's actions keep their identity and
// options changed after mount apply.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { createStore } from '../../kernel/store.ts';
import { createViewport, type Viewport } from '../viewport.ts';
import { useViewport, type UseViewportOptions, type UseViewportResult } from '../../../react/useViewport.ts';
import { boxOf } from '../../drag/__tests__/dragHarness.ts';

type State = { view: Viewport; panning: boolean };
let surface: HTMLElement;

beforeEach(() => {
  document.body.innerHTML =
    '<div id="surface" tabindex="0"><input id="field" /><div data-sdk-canvas-item id="card" style="overflow-y:auto"><p>body</p></div><textarea id="notes"></textarea></div>';
  surface = document.getElementById('surface') as HTMLElement;
  boxOf(surface, () => ({ left: 0, top: 0, width: 800, height: 400 }));
});
afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

function setup() {
  const store = createStore<State>({ view: { x: 0, y: 0, zoom: 1.4 }, panning: false });
  const view = createViewport<State>({ store, onDestroy: () => {} }, { key: 'view', panning: 'panning', surface: () => surface });
  return { store, view };
}

const key = (target: Element, name: string) => {
  const event = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true });
  target.dispatchEvent(event);
  return event;
};
const wheel = (target: Element, init: WheelEventInit) => {
  const event = new WheelEvent('wheel', { bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
};
const scrollable = (el: HTMLElement, top = 0) => {
  Object.defineProperty(el, 'scrollHeight', { configurable: true, value: 600 });
  Object.defineProperty(el, 'clientHeight', { configurable: true, value: 100 });
  el.scrollTop = top;
};

describe('XG-07: a field or a scrolling card inside the canvas keeps its keys and its wheel', () => {
  it('leaves 0, -, _, + and = to a text field and a textarea', () => {
    const { store, view } = setup();
    for (const id of ['field', 'notes']) {
      for (const name of ['0', '-', '_', '+', '=']) {
        const event = key(document.getElementById(id)!, name);
        expect(view.keydown(event)).toBe(false);
        expect(event.defaultPrevented).toBe(false);
      }
    }
    expect(store.get().view.zoom).toBe(1.4);
    // On the surface itself the keys still zoom.
    expect(view.keydown(key(surface, '0'))).toBe(true);
    expect(store.get().view.zoom).toBe(1);
  });

  it('leaves a key another handler took', () => {
    const { store, view } = setup();
    const event = new KeyboardEvent('keydown', { key: '+', bubbles: true, cancelable: true });
    event.preventDefault();
    expect(view.keydown(event)).toBe(false);
    expect(store.get().view.zoom).toBe(1.4);
  });

  it('lets a textarea and a card that can scroll take a plain wheel; the canvas pans once they reach their end', () => {
    const { store, view } = setup();
    const notes = document.getElementById('notes') as HTMLElement;
    const card = document.getElementById('card') as HTMLElement;
    scrollable(notes);
    scrollable(card, 0);
    for (const target of [notes, card.querySelector('p')!]) {
      const event = wheel(target, { deltaY: 40 });
      view.wheel(event);
      expect(event.defaultPrevented).toBe(false);
    }
    expect(store.get().view).toMatchObject({ x: 0, y: 0 });
    // At its top, a card scrolled up hands the wheel to the canvas.
    const up = wheel(card, { deltaY: -40 });
    view.wheel(up);
    expect(up.defaultPrevented).toBe(true);
    expect(store.get().view.y).toBeGreaterThan(0);
    // Ctrl with the wheel zooms the canvas wherever the pointer is.
    const zoom = wheel(notes, { deltaY: -40, ctrlKey: true, clientX: 10, clientY: 10 });
    view.wheel(zoom);
    expect(zoom.defaultPrevented).toBe(true);
    expect(store.get().view.zoom).toBeGreaterThan(1.4);
  });

  it('leaves a wheel another handler took', () => {
    const { store, view } = setup();
    const event = new WheelEvent('wheel', { deltaY: 40, cancelable: true });
    event.preventDefault();
    view.wheel(event);
    expect(store.get().view).toMatchObject({ x: 0, y: 0 });
  });
});

describe('useViewport refs and options', () => {
  let result: UseViewportResult | undefined;
  let forward: ((el: HTMLElement | null) => void) | undefined;
  const Stage: React.FC<UseViewportOptions> = (options) => {
    result = useViewport({ defaultValue: { x: 0, y: 0, zoom: 1 }, ...options });
    const { ref, ...rest } = result.surfaceProps();
    forward = ref as (el: HTMLElement | null) => void;
    return <div data-testid="stage" {...rest} ref={ref} />;
  };

  it('XG-05: a forwarder that calls the surface ref with null removes its wheel listener', () => {
    const add = vi.spyOn(HTMLElement.prototype, 'addEventListener');
    const remove = vi.spyOn(HTMLElement.prototype, 'removeEventListener');
    const { getByTestId } = render(<Stage />);
    const stage = getByTestId('stage');
    // React listens for wheel on its root; count the stage's own listeners only.
    const on = (spy: typeof add | typeof remove) => spy.mock.calls.filter(([type], i) => type === 'wheel' && spy.mock.contexts[i] === stage).length;
    const wheels = () => on(add) - on(remove);
    expect(wheels()).toBe(1);
    act(() => forward?.(null));
    expect(wheels()).toBe(0);
    act(() => forward?.(stage));
    act(() => forward?.(stage));
    expect(wheels()).toBe(1);
    vi.restoreAllMocks();
  });

  it('XG-14: zoomIn, zoomOut and fit keep their identity across renders', () => {
    const { rerender } = render(<Stage />);
    const first = result!;
    act(() => first.zoomIn());
    rerender(<Stage />);
    expect(result!.zoomIn).toBe(first.zoomIn);
    expect(result!.zoomOut).toBe(first.zoomOut);
    expect(result!.fit).toBe(first.fit);
  });

  it('XG-14: zoomPrecision changed after mount applies', () => {
    const { rerender } = render(<Stage zoomPrecision={0.5} zoomStep={0.25} />);
    rerender(<Stage zoomPrecision={0.01} zoomStep={0.25} />);
    act(() => result!.zoomIn());
    expect(result!.viewport.zoom).toBe(1.25);
  });
});
