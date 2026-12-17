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

// createSpans (dom project): draw on an empty stretch, move along and across tracks, resize from an edge, the
// overlap rule, Escape, keys that commit at once, Delete, and an owner changing the spans mid-drag.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createStore } from '../../kernel/store.ts';
import { createSpans, type Span, type SpansDraft, type SpansOptions } from '../spans.ts';
import { boxOf, fire, installFrames } from '../../drag/__tests__/dragHarness.ts';

type State = { spans: Span[]; draft: SpansDraft | null };
let frames: ReturnType<typeof installFrames>;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  frames = installFrames();
  // Two 100px tall tracks, 0 to 100 across 500px: one unit is 5px.
  document.body.innerHTML = `
    <div id="t1"><div id="s-a" tabindex="0"><span data-sdk-span-edge="start"></span><span data-sdk-span-edge="end"></span></div></div>
    <div id="t2"></div>`;
  boxOf(document.getElementById('t1') as HTMLElement, () => ({ left: 0, top: 0, width: 500, height: 100 }));
  boxOf(document.getElementById('t2') as HTMLElement, () => ({ left: 0, top: 100, width: 500, height: 100 }));
});
afterEach(() => {
  frames.restore();
  // Drain timers a drag left (its click swallow), so they cannot reach the next test.
  vi.runOnlyPendingTimers();
  vi.useRealTimers();
  document.body.innerHTML = '';
});

function setup(options: Partial<SpansOptions<State>> = {}) {
  const store = createStore<State>({ spans: [{ id: 'a', track: 't1', start: 10, end: 30 }], draft: null });
  const sets: string[] = [];
  let next = 0;
  const spans = createSpans<State>(
    { store, onDestroy: () => {} },
    {
      key: 'spans',
      draft: 'draft',
      step: () => 5,
      autoScroll: false,
      set: (value, details) => {
        sets.push(`${details.action}:${details.id}`);
        store.set({ spans: value });
        return true;
      },
      create: (span) => ({ ...span, id: `n${++next}` }),
      ...options,
    },
  );
  spans.bindTrack(document.getElementById('t1') as HTMLElement, 't1');
  spans.bindTrack(document.getElementById('t2') as HTMLElement, 't2');
  spans.bindSpan(document.getElementById('s-a') as HTMLElement, 'a');
  const drag = (target: Element, start: [number, number], end: [number, number], escape = false) => {
    const down = fire(target, 'pointerdown', { x: start[0], y: start[1] });
    if (target.closest('#s-a')) spans.spanPointerdown(down, 'a');
    else spans.trackPointerdown(down, target.id);
    fire(document, 'pointermove', { x: end[0], y: end[1] });
    frames.frame();
    if (escape) window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    fire(document, 'pointerup', { x: end[0], y: end[1] });
    vi.advanceTimersByTime(1);
  };
  return { store, spans, sets, drag };
}

const value = (state: State) => state.spans.map(({ id, track, start, end }) => `${id}@${track}:${start}-${end}`);

describe('createSpans', () => {
  it('draws a span on an empty stretch, snapped to the step, in one commit', () => {
    const { store, sets, drag, spans } = setup();
    drag(document.getElementById('t2') as Element, [252, 150], [352, 150]);
    expect(value(store.get())).toEqual(['a@t1:10-30', 'n1@t2:50-75']);
    expect(sets).toEqual(['draw:n1']);
    expect(spans.spanStyle({ id: 'x', track: 't', start: 50, end: 75 })).toMatchObject({ position: 'absolute', 'inset-inline-start': '50%', width: '25%' });
  });

  it('moves a span along its track and to another, keeping its length', () => {
    const { store, drag } = setup();
    const el = document.getElementById('s-a') as HTMLElement;
    drag(el, [100, 50], [150, 150]);
    expect(value(store.get())).toEqual(['a@t2:20-40']);
  });

  it('resizes from an edge and keeps the minimum size', () => {
    const { store, drag } = setup();
    const end = document.querySelector('[data-sdk-span-edge="end"]') as Element;
    drag(end, [150, 50], [250, 50]);
    expect(value(store.get())).toEqual(['a@t1:10-50']);
    const start = document.querySelector('[data-sdk-span-edge="start"]') as Element;
    drag(start, [50, 50], [400, 50]);
    expect(value(store.get())).toEqual(['a@t1:45-50']);
  });

  it('stops a drag where it would overlap when overlap is off, and Escape puts the span back', () => {
    const { store, drag, spans } = setup({ overlap: false });
    store.set({ spans: [...store.get().spans, { id: 'b', track: 't1', start: 40, end: 60 }] });
    spans.bindSpan(document.getElementById('s-a') as HTMLElement, 'a');
    const el = document.getElementById('s-a') as HTMLElement;
    drag(el, [100, 50], [200, 50]);
    expect(value(store.get())[0]).toBe('a@t1:10-30');
    drag(el, [100, 50], [110, 50], true);
    expect(value(store.get())[0]).toBe('a@t1:10-30');
  });

  it('moves a step with the arrows, resizes with Shift, changes track across, and deletes, each at once', () => {
    const { store, spans, sets } = setup();
    const key = (k: string, init: KeyboardEventInit = {}) => {
      const event = new KeyboardEvent('keydown', { key: k, cancelable: true, ...init });
      Object.defineProperty(event, 'target', { value: document.getElementById('s-a') });
      return spans.keydown(event, 'a');
    };
    key('ArrowRight');
    expect(value(store.get())).toEqual(['a@t1:15-35']);
    key('ArrowRight', { shiftKey: true });
    expect(value(store.get())).toEqual(['a@t1:15-40']);
    key('ArrowDown');
    expect(value(store.get())).toEqual(['a@t2:15-40']);
    key('Delete');
    expect(store.get().spans).toEqual([]);
    expect(sets).toEqual(['move:a', 'resize:a', 'move:a', 'delete:a']);
    vi.advanceTimersByTime(1);
    expect(document.querySelector('[data-sdk-announcer="polite"]')?.textContent).toBe('Deleted t2, 15 to 40.');
  });

  it('ends a drag when the owner removes its span mid-drag', () => {
    const { store, spans } = setup();
    const el = document.getElementById('s-a') as HTMLElement;
    spans.spanPointerdown(fire(el, 'pointerdown', { x: 100, y: 50 }), 'a');
    fire(document, 'pointermove', { x: 150, y: 50 });
    frames.frame();
    expect(store.get().draft?.id).toBe('a');
    store.set({ spans: [] });
    expect(store.get().draft).toBe(null);
    fire(document, 'pointerup', { x: 150, y: 50 });
    expect(store.get().spans).toEqual([]);
  });
});
