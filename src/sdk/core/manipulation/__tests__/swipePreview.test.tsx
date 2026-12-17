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

// createSwipeActions and createPreview (dom project): a swipe opens, closes, flicks and runs a full swipe; a vertical
// press stays a scroll; keys reach the actions; a slide previews options and a release chooses.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createStore } from '../../kernel/store.ts';
import { createSwipeActions, type SwipeDraft, type SwipeOpen, type SwipeSide } from '../swipeActions.ts';
import { createPreview } from '../preview.ts';
import { boxOf, fire, installFrames, pointer } from '../../drag/__tests__/dragHarness.ts';

let frames: ReturnType<typeof installFrames>;
beforeEach(() => {
  frames = installFrames();
});
afterEach(() => {
  frames.restore();
  document.body.innerHTML = '';
});

type SwipeState = { open: SwipeOpen | null; draft: SwipeDraft | null };

function swipeSetup(onFullSwipe?: (key: string, side: SwipeSide) => boolean) {
  document.body.innerHTML = `
    <div id="row" tabindex="0"><div id="start"><button>Archive</button></div><div id="end"><button>Mute</button><button>Delete</button></div><div id="content">Row</div></div>
    <button id="outside">Outside</button>`;
  const row = document.getElementById('row') as HTMLElement;
  const start = document.getElementById('start') as HTMLElement;
  const end = document.getElementById('end') as HTMLElement;
  boxOf(row, () => ({ left: 0, top: 0, width: 300, height: 56 }));
  boxOf(start, () => ({ left: 0, top: 0, width: 80, height: 56 }));
  boxOf(end, () => ({ left: 140, top: 0, width: 160, height: 56 }));
  const store = createStore<SwipeState>({ open: null, draft: null });
  const swipe = createSwipeActions<SwipeState>({ store, onDestroy: () => {} }, { key: 'open', draft: 'draft', onFullSwipe: onFullSwipe && ((key, side) => onFullSwipe(key, side)) });
  swipe.bindRow(row, 'r');
  swipe.bindActions(start, 'r', 'start');
  swipe.bindActions(end, 'r', 'end');
  // Each point is 200ms after the one before (a slow swipe), unless `gap` says otherwise.
  const at = (target: EventTarget, kind: string, x: number, y: number, time: number) => {
    const event = pointer(kind, { x, y });
    Object.defineProperty(event, 'timeStamp', { value: time });
    target.dispatchEvent(event);
    return event;
  };
  const gesture = (points: [number, number][], gap = 200) => {
    const [x0, y0] = points[0] as [number, number];
    swipe.pointerdown(at(row, 'pointerdown', x0, y0, 0), 'r', row);
    points.slice(1).forEach(([x, y], i) => {
      at(document, 'pointermove', x, y, (i + 1) * gap);
      frames.frame();
    });
    const [x1, y1] = points.at(-1) as [number, number];
    at(document, 'pointerup', x1, y1, (points.length - 1) * gap);
  };
  return { store, swipe, row, gesture };
}

describe('createSwipeActions', () => {
  it('opens the end side when a slow swipe passes half its actions, and the open row shows their width', () => {
    const { store, swipe, gesture } = swipeSetup();
    gesture([[250, 20], [240, 20], [200, 20], [160, 20]]);
    expect(store.get().open).toEqual({ key: 'r', side: 'end' });
    expect(swipe.offset(store.get(), 'r')).toBe(-160);
    expect(swipe.contentAttrs(store.get(), 'r')).toMatchObject({ style: { '--sdk-swipe-x': '-160px' }, 'data-swipe': 'end' });
    expect(swipe.actionsAttrs(store.get(), 'r', 'end').inert).toBeUndefined();
    expect(swipe.actionsAttrs(store.get(), 'r', 'start').inert).toBe('');
  });

  it('decides by direction on a flick: a short fast swipe opens, a fast one back closes', () => {
    const { store, gesture } = swipeSetup();
    gesture([[250, 20], [240, 20], [225, 20]], 16);
    expect(store.get().open).toEqual({ key: 'r', side: 'end' });
    gesture([[100, 20], [110, 20], [130, 20]], 16);
    expect(store.get().open).toBe(null);
  });

  it('stays closed short of half, and a press outside closes an open row', () => {
    const { store, gesture, swipe } = swipeSetup();
    gesture([[250, 20], [240, 20], [220, 20]]);
    expect(store.get().open).toBe(null);
    swipe.show('r', 'start');
    fire(document.getElementById('outside') as HTMLElement, 'pointerdown', { x: 500, y: 500 });
    expect(store.get().open).toBe(null);
  });

  it('leaves a press that moves up or down first to the page scroll', () => {
    const { store, gesture } = swipeSetup();
    gesture([[100, 20], [102, 40], [60, 60]]);
    expect(store.get().draft).toBe(null);
    expect(store.get().open).toBe(null);
  });

  it('rubber-bands past the actions without a full swipe, and runs the first action on a long swipe with one', () => {
    const plain = swipeSetup();
    plain.swipe.pointerdown(fire(plain.row, 'pointerdown', { x: 10, y: 20 }), 'r', plain.row);
    fire(document, 'pointermove', { x: 30, y: 20 });
    fire(document, 'pointermove', { x: 200, y: 20 });
    frames.frame();
    const x = plain.store.get().draft?.x ?? 0;
    expect(x).toBeGreaterThan(80);
    expect(x).toBeLessThan(190);
    fire(document, 'pointerup', { x: 200, y: 20 });
    const ran = vi.fn(() => true);
    const full = swipeSetup(ran);
    full.gesture([[10, 20], [30, 20], [220, 20]]);
    expect(ran).toHaveBeenCalledWith('r', 'start');
    expect(full.store.get().open).toBe(null);
  });

  it('opens with Left and Right from the row, moves through the actions, and Escape closes with focus back on the row', () => {
    const { store, swipe, row } = swipeSetup();
    const key = (k: string) => swipe.keydown(new KeyboardEvent('keydown', { key: k, cancelable: true, bubbles: true }), 'r');
    const keyOn = (k: string) => {
      const event = new KeyboardEvent('keydown', { key: k, cancelable: true, bubbles: true });
      Object.defineProperty(event, 'target', { value: document.activeElement });
      return swipe.keydown(event, 'r');
    };
    row.focus();
    expect(key('ArrowLeft')).toBe(true);
    expect(store.get().open).toEqual({ key: 'r', side: 'end' });
    expect(document.activeElement?.textContent).toBe('Mute');
    keyOn('ArrowRight');
    expect(document.activeElement?.textContent).toBe('Delete');
    keyOn('ArrowRight');
    expect(document.activeElement?.textContent).toBe('Delete');
    keyOn('ArrowLeft');
    keyOn('ArrowLeft');
    // Left from the first action heads back toward the row's content, which closes them.
    expect(store.get().open).toBe(null);
    expect(document.activeElement).toBe(row);
    key('ArrowLeft');
    keyOn('Escape');
    expect(store.get().open).toBe(null);
    expect(document.activeElement).toBe(row);
  });
});

type PreviewState = { preview: string | null; value: string };

describe('createPreview', () => {
  function previewSetup() {
    document.body.innerHTML = '<div id="list"><button id="a">A</button><button id="b">B</button><button id="c">C</button></div>';
    const store = createStore<PreviewState>({ preview: null, value: 'a' });
    const preview = createPreview<PreviewState>(
      { store, onDestroy: () => {} },
      { key: 'preview', value: () => store.get().value, choose: (key) => (store.set({ value: key }), true), label: (key) => key.toUpperCase() },
    );
    ['a', 'b', 'c'].forEach((key, i) => {
      const el = document.getElementById(key) as HTMLElement;
      boxOf(el, () => ({ left: i * 100, top: 0, width: 100, height: 40 }));
      preview.bindOption(el, key);
    });
    return { store, preview, list: document.getElementById('list') as HTMLElement };
  }

  it('previews each option a pressed pointer slides over and chooses the one it lets go on', () => {
    const { store, preview, list } = previewSetup();
    const seen: (string | null)[] = [];
    store.subscribe((s) => seen.push(s.preview));
    preview.pointerdown(fire(document.getElementById('b') as HTMLElement, 'pointerdown', { x: 150, y: 20 }), 'b', list);
    expect(preview.sliding()).toBe(true);
    fire(document, 'pointermove', { x: 250, y: 20 });
    frames.frame();
    fire(document, 'pointerup', { x: 250, y: 20 });
    expect(seen.filter((value, i) => value !== seen[i - 1])).toEqual(['b', 'c', null]);
    expect(store.get().value).toBe('c');
  });

  it('puts the page back when the slide ends off the options, and the chosen option previews as nothing', () => {
    const { store, preview, list } = previewSetup();
    preview.pointerdown(fire(document.getElementById('b') as HTMLElement, 'pointerdown', { x: 150, y: 20 }), 'b', list);
    fire(document, 'pointermove', { x: 150, y: 300 });
    frames.frame();
    fire(document, 'pointerup', { x: 150, y: 300 });
    expect(store.get()).toEqual({ preview: null, value: 'a' });
    expect(preview.show('a')).toBe(false);
  });

  it('keeps the preview with Enter and puts it back with Escape, announcing a keyboard preview', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { store, preview } = previewSetup();
    preview.show('b', { reason: 'list-navigation' });
    vi.advanceTimersByTime(10);
    expect(document.querySelector('[data-sdk-announcer="polite"]')?.textContent).toBe('Previewing B. Press Enter to keep it.');
    preview.keydown(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }), 'b');
    expect(store.get()).toEqual({ preview: null, value: 'a' });
    preview.show('c', { reason: 'list-navigation' });
    preview.keydown(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true }), 'c');
    expect(store.get()).toEqual({ preview: null, value: 'c' });
    vi.useRealTimers();
  });
});
