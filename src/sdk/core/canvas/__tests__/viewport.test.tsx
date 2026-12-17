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

// createViewport and useViewport (dom project): ACC's graph stage numbers, a pan past the slop and a tap, two-finger
// pinch, the wheel, zoom keys and buttons, fit with an overlay inset, reveal, point conversion; and the gallery demo.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { createStore } from '../../kernel/store.ts';
import { ACC_GRAPH_VIEWPORT, createViewport, type Viewport, type ViewportOptions } from '../viewport.ts';
import { boxOf, fire, installFrames } from '../../drag/__tests__/dragHarness.ts';
import { demo as canvasDemo } from '../../../gallery/demos/canvas.demo.tsx';

type State = { view: Viewport; panning: boolean };
let frames: ReturnType<typeof installFrames>;
let surface: HTMLElement;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  frames = installFrames();
  document.body.innerHTML = '<div id="surface" tabindex="0"></div>';
  surface = document.getElementById('surface') as HTMLElement;
  boxOf(surface, () => ({ left: 100, top: 50, width: 800, height: 400 }));
});
afterEach(() => {
  cleanup();
  frames.restore();
  // Drain timers a drag left (its click swallow), so they cannot reach the next test.
  vi.runOnlyPendingTimers();
  vi.useRealTimers();
  document.body.innerHTML = '';
});

function setup(options: Partial<ViewportOptions<State>> = {}) {
  const store = createStore<State>({ view: { x: 0, y: 0, zoom: 1 }, panning: false });
  const view = createViewport<State>({ store, onDestroy: () => {} }, { key: 'view', panning: 'panning', surface: () => surface, ...options });
  return { store, view };
}
const graph = (extra: Partial<ViewportOptions<State>> = {}) =>
  setup({
    minZoom: () => ACC_GRAPH_VIEWPORT.minZoom,
    maxZoom: () => ACC_GRAPH_VIEWPORT.maxZoom,
    zoomStep: () => ACC_GRAPH_VIEWPORT.zoomStep,
    threshold: ACC_GRAPH_VIEWPORT.threshold,
    ...extra,
  });

describe('createViewport', () => {
  it('pans with a drag past the 4px slop, marks panning, and leaves a press that never moved as a tap', () => {
    const tap = vi.fn();
    const { store, view } = graph({ onTap: tap });
    view.pointerdown(fire(surface, 'pointerdown', { x: 300, y: 200 }));
    fire(document, 'pointermove', { x: 302, y: 201 });
    frames.frame();
    expect(store.get().panning).toBe(false);
    fire(document, 'pointermove', { x: 350, y: 230 });
    frames.frame();
    expect(store.get().panning).toBe(true);
    expect(view.surfaceAttrs(store.get())['data-panning']).toBe('');
    expect(store.get().view).toEqual({ x: 50, y: 30, zoom: 1 });
    fire(document, 'pointerup', { x: 350, y: 230 });
    expect(store.get().panning).toBe(false);
    expect(tap).not.toHaveBeenCalled();
    expect(view.touched()).toBe(true);
    view.pointerdown(fire(surface, 'pointerdown', { x: 300, y: 200 }));
    fire(document, 'pointerup', { x: 300, y: 200 });
    expect(tap).toHaveBeenCalledTimes(1);
  });

  it('pinches with a second finger, keeping the canvas point under the fingers', () => {
    const { store, view } = setup();
    view.pointerdown(fire(surface, 'pointerdown', { x: 400, y: 250, type: 'touch', id: 1 }));
    view.pointerdown(fire(surface, 'pointerdown', { x: 500, y: 250, type: 'touch', id: 2, primary: false }));
    fire(document, 'pointermove', { x: 550, y: 250, type: 'touch', id: 2 });
    fire(document, 'pointermove', { x: 350, y: 250, type: 'touch', id: 1 });
    frames.frame();
    expect(store.get().view.zoom).toBe(2);
    // The fingers' center (450, 250) stayed on canvas point (350, 200).
    expect(view.toCanvas(450, 250)).toEqual({ x: 350, y: 200 });
    fire(document, 'pointerup', { x: 550, y: 250, type: 'touch', id: 2 });
    fire(document, 'pointerup', { x: 350, y: 250, type: 'touch', id: 1 });
  });

  it('pans with the wheel and zooms at the pointer with Ctrl, within min and max', () => {
    const { store, view } = graph();
    view.wheel(new WheelEvent('wheel', { deltaX: 10, deltaY: 20, cancelable: true }));
    expect(store.get().view).toEqual({ x: -10, y: -20, zoom: 1 });
    view.wheel(new WheelEvent('wheel', { deltaY: -50, ctrlKey: true, clientX: 100, clientY: 50, cancelable: true }));
    expect(store.get().view.zoom).toBe(1.6);
    expect(view.toCanvas(100, 50)).toEqual({ x: 10, y: 20 });
  });

  it('steps the zoom by 0.2 from buttons and keys, rounded to a tenth, announces it, and 0 goes back to 100%', () => {
    const { store, view } = graph();
    view.zoomIn();
    expect(store.get().view.zoom).toBe(1.2);
    view.keydown(new KeyboardEvent('keydown', { key: '-', cancelable: true }));
    view.keydown(new KeyboardEvent('keydown', { key: '-', cancelable: true }));
    expect(store.get().view.zoom).toBe(0.8);
    vi.advanceTimersByTime(1);
    expect(document.querySelector('[data-sdk-announcer="polite"]')?.textContent).toBe('Zoom 80%');
    for (let i = 0; i < 5; i++) view.zoomOut();
    expect(store.get().view.zoom).toBe(0.4);
    expect(view.canZoomOut()).toBe(false);
    view.keydown(new KeyboardEvent('keydown', { key: '0', cancelable: true }));
    expect(store.get().view.zoom).toBe(1);
    expect(view.keydown(new KeyboardEvent('keydown', { key: '+', ctrlKey: true }))).toBe(false);
  });

  it('fits a box no further in than 100%, centered in what an overlay leaves visible, and clears touched', () => {
    const { store, view } = graph();
    view.panBy(5, 5, { reason: 'drag' });
    view.fit({ left: 0, top: 0, right: 400, bottom: 200 }, { padding: 0, inset: { right: 200 } });
    expect(store.get().view).toEqual({ x: 100, y: 100, zoom: 1 });
    expect(view.touched()).toBe(false);
    view.fit({ left: 0, top: 0, right: 4000, bottom: 2000 }, { padding: 0 });
    expect(store.get().view.zoom).toBe(0.4);
  });

  it('reveals a box with the least pan, and converts points both ways', () => {
    const { store, view } = setup();
    view.setViewport({ x: 0, y: 0, zoom: 2 });
    view.reveal({ left: 450, top: 10, right: 500, bottom: 20 }, { padding: 0 });
    expect(store.get().view).toEqual({ x: -200, y: 0, zoom: 2 });
    expect(view.toScreen(view.toCanvas(321, 123))).toEqual({ x: 321, y: 123 });
    expect(view.style(store.get())).toEqual({ transform: 'translate(-200px, 0px) scale(2)', 'transform-origin': '0 0', '--sdk-canvas-zoom': 2 });
  });
});

describe('the canvas demo', () => {
  it('zooms with its buttons in 20% steps and leaves presses on nodes to the nodes', async () => {
    const { container } = render(<canvasDemo.Component />);
    const zoom = container.querySelector('[data-sdk-part="canvas-demo-zoom"]') as HTMLElement;
    const before = zoom.textContent;
    act(() => (container.querySelector('[data-sdk-part="canvas-demo-zoom-in"]') as HTMLButtonElement).click());
    expect(zoom.textContent).not.toBe(before);
    act(() => (container.querySelector('[data-sdk-part="canvas-demo-fit"]') as HTMLButtonElement).click());
    act(() => (container.querySelector('[data-sdk-part="canvas-demo-zoom-out"]') as HTMLButtonElement).click());
    expect(zoom.textContent).toMatch(/%$/);
    const world = container.querySelector('[data-sdk-part="canvas-demo-world"]') as HTMLElement;
    const transform = world.style.transform;
    const handle = container.querySelector('[data-sdk-part="canvas-demo-node-handle"]') as HTMLElement;
    act(() => {
      fire(handle, 'pointerdown', { x: 10, y: 10 });
      fire(document, 'pointermove', { x: 60, y: 10 });
      frames.frame();
      fire(document, 'pointerup', { x: 60, y: 10 });
    });
    expect(world.style.transform).toBe(transform);
    expect((container.querySelector('[data-sdk-part="canvas-demo-node"]') as HTMLElement).style.left).not.toBe('0px');
  });
});
