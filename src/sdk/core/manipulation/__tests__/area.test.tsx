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

// createArea (dom project): a press jumps the thumb, a drag follows it, keys step each axis, right to left; and
// checkPattern('slider') on the gallery thumb, on a native range, and on broken copies.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { createStore } from '../../kernel/store.ts';
import { createArea, type AreaValue } from '../area.ts';
import { boxOf, fire, installFrames } from '../../drag/__tests__/dragHarness.ts';
import { checkPattern } from '../../../testing/checkPattern.ts';
import { formatReport } from '../../../testing/engine.ts';
import { demo as resizeDemo } from '../../../gallery/demos/resize.demo.tsx';

type State = { value: AreaValue };

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

function setup() {
  document.body.innerHTML = '<div id="surface"><span id="thumb" data-sdk-area-thumb tabindex="0"></span></div>';
  const surface = document.getElementById('surface') as HTMLElement;
  boxOf(surface, () => ({ left: 0, top: 0, width: 200, height: 100 }));
  const store = createStore<State>({ value: { x: 0.5, y: 0.5 } });
  const commits: AreaValue[] = [];
  const area = createArea<State>(
    { store, onDestroy: () => {} },
    { value: (s) => s.value, set: (value) => (store.set({ value }), true), onCommit: (value) => commits.push(value) },
  );
  const key = (key: string, init: KeyboardEventInit = {}) => area.keydown(new KeyboardEvent('keydown', { key, cancelable: true, ...init }));
  return { surface, store, area, commits, key };
}

describe('createArea', () => {
  let frames: ReturnType<typeof installFrames>;
  beforeEach(() => {
    frames = installFrames();
  });
  afterEach(() => frames.restore());

  it('jumps the thumb under a press, focuses it, follows a drag, and commits once with the last reason', () => {
    const s = setup();
    const down = fire(s.surface, 'pointerdown', { x: 50, y: 25 });
    s.area.pointerdown(down, s.surface);
    expect(s.store.get().value).toEqual({ x: 0.25, y: 0.75 });
    expect(document.activeElement?.id).toBe('thumb');
    fire(document, 'pointermove', { x: 150, y: 100 });
    frames.frame();
    expect(s.store.get().value).toEqual({ x: 0.75, y: 0 });
    fire(document, 'pointerup', { x: 150, y: 100 });
    expect(s.commits).toEqual([{ x: 0.75, y: 0 }]);
  });

  it('flips x in right to left', () => {
    const s = setup();
    s.surface.setAttribute('dir', 'rtl');
    s.area.pointerdown(fire(s.surface, 'pointerdown', { x: 50, y: 50 }), s.surface);
    expect(s.store.get().value.x).toBe(0.75);
  });

  it('steps each axis with the arrows, Shift ten steps, the page keys on y, Home and End on x', () => {
    const { store, key } = setup();
    key('ArrowRight');
    key('ArrowUp', { shiftKey: true });
    expect(store.get().value).toEqual({ x: 0.51, y: 0.6 });
    key('PageDown');
    expect(store.get().value.y).toBe(0.5);
    key('End');
    expect(store.get().value.x).toBe(1);
    key('Home');
    expect(store.get().value.x).toBe(0);
    expect(key('ArrowRight', { metaKey: true })).toBe(false);
  });

  it('describes the thumb as a slider for x with value text for both, and y for the checks', () => {
    const { store, area } = setup();
    const attrs = area.thumbAttrs(store.get());
    expect(attrs).toMatchObject({ role: 'slider', 'aria-valuenow': '0.5', 'aria-valuetext': 'Horizontal 50%, Vertical 50%', 'data-sdk-value-y': '0.5' });
    expect(area.thumbStyle(store.get())).toMatchObject({ 'inset-inline-start': '50%', top: '50%' });
  });
});

describe('checkPattern("slider")', () => {
  it('passes on the gallery focal point thumb', async () => {
    const { container } = render(<resizeDemo.Component />);
    const report = await checkPattern(container.querySelector('[data-sdk-part="resize-demo-area"]') as Element, 'slider', { run: (step) => act(step) });
    expect(report.passed, formatReport(report)).toBe(true);
    expect(report.results.find((r) => r.id === 'slider/page-keys')?.status).toBe('pass');
  });

  it('passes on a native range input', async () => {
    document.body.innerHTML = '<div id="root"><label>Volume <input type="range" min="0" max="10" value="4"></label></div>';
    const input = document.querySelector('input') as HTMLInputElement;
    input.addEventListener('keydown', (event) => {
      const next = { ArrowRight: +input.value + 1, ArrowUp: +input.value + 1, ArrowLeft: +input.value - 1, ArrowDown: +input.value - 1, Home: 0, End: 10 }[event.key];
      if (next === undefined) return;
      event.preventDefault();
      input.value = String(Math.min(10, Math.max(0, next)));
    });
    const report = await checkPattern(document.getElementById('root') as Element, 'slider');
    expect(report.passed, formatReport(report)).toBe(true);
  });

  it('fails on broken copies: no name, a value outside its range, keys that do nothing', async () => {
    document.body.innerHTML = '<div id="root"><div role="slider" tabindex="0" aria-valuenow="5" aria-valuemin="0" aria-valuemax="10"></div><div role="slider" aria-label="Off" tabindex="0" aria-valuenow="50" aria-valuemin="0" aria-valuemax="10"></div></div>';
    const report = await checkPattern(document.getElementById('root') as Element, 'slider');
    expect(report.failures.map((f) => f.id)).toEqual(expect.arrayContaining(['slider/name', 'slider/value']));
    document.body.innerHTML = '<div id="root"><div role="slider" aria-label="Stuck" tabindex="0" aria-valuenow="5" aria-valuemin="0" aria-valuemax="10"></div></div>';
    const stuck = await checkPattern(document.getElementById('root') as Element, 'slider');
    expect(stuck.failures.map((f) => f.id)).toEqual(['slider/arrows', 'slider/home-end']);
  });
});
