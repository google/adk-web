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

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  GRID_REFLOW_GHOST_ATTR,
  GRID_REFLOW_HEIGHT_ID,
  GRID_REFLOW_MOVE_ID,
  GRID_REFLOW_SIZE_ID,
  GRID_REFLOW_SPRING,
  captureGridReflow,
  disposeGridReflow,
  heightFrames,
  playGridReflow,
  type GridReflowItem,
} from '../gridReflow.ts';

interface FakeAnimRecord {
  el: Element;
  frames: Keyframe[];
  opts: KeyframeAnimationOptions;
  finish: () => void;
  cancel: ReturnType<typeof vi.fn>;
}

function makeRect(left: number, top: number, width: number, height: number): DOMRect {
  return {
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
    x: left,
    y: top,
    toJSON: () => ({}),
  } as DOMRect;
}

describe('gridReflow choreography', () => {
  const anims: FakeAnimRecord[] = [];
  const rects = new WeakMap<Element, DOMRect>();
  let shell: HTMLDivElement;
  let host: HTMLUListElement;

  const setRect = (el: Element, left: number, top: number, width: number, height: number) => {
    rects.set(el, makeRect(left, top, width, height));
  };

  const makeCard = (key: string, left: number, top: number, width: number, height: number) => {
    const li = document.createElement('li');
    li.setAttribute('data-acc-status-item', key);
    const box = document.createElement('div');
    box.id = `card-${key}`;
    box.textContent = key;
    li.appendChild(box);
    host.appendChild(li);
    setRect(li, left, top, width, height);
    setRect(box, left, top, width, height);
    return { li, box };
  };

  const queryItems = (h: HTMLElement): GridReflowItem[] =>
    [...h.querySelectorAll<HTMLElement>(':scope > li')].map((li) => ({
      key: li.getAttribute('data-acc-status-item')!,
      el: li,
      box: li.firstElementChild as HTMLElement,
    }));

  beforeEach(() => {
    anims.length = 0;
    shell = document.createElement('div');
    host = document.createElement('ul');
    shell.appendChild(host);
    document.body.appendChild(shell);
    setRect(shell, 100, 200, 1200, 160);
    setRect(host, 100, 200, 1200, 160);

    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      return rects.get(this) ?? makeRect(0, 0, 0, 0);
    });

    Object.defineProperty(Element.prototype, 'animate', {
      configurable: true,
      value: function (this: Element, frames: Keyframe[], opts: KeyframeAnimationOptions = {}) {
        const listeners: Record<string, (() => void)[]> = { finish: [], cancel: [] };
        const rec: FakeAnimRecord = {
          el: this,
          frames,
          opts,
          finish: () => {
            for (const fn of listeners.finish) fn();
          },
          cancel: vi.fn(() => {
            for (const fn of listeners.cancel) fn();
          }),
        };
        anims.push(rec);
        return {
          id: opts.id ?? '',
          cancel: rec.cancel,
          addEventListener: (type: string, fn: () => void) => {
            listeners[type]?.push(fn);
          },
        } as unknown as Animation;
      },
    });
    Object.defineProperty(Element.prototype, 'getAnimations', {
      configurable: true,
      value: () => [],
    });
  });

  afterEach(() => {
    shell.remove();
    vi.restoreAllMocks();
    delete (Element.prototype as { animate?: unknown }).animate;
    delete (Element.prototype as { getAnimations?: unknown }).getAnimations;
  });

  it('samples critically damped spring height keyframes from start to end', () => {
    const frames = heightFrames(150, 300, GRID_REFLOW_SPRING);
    expect(frames).toHaveLength(GRID_REFLOW_SPRING.steps + 1);
    expect(frames[0]!.height).toBe('150px');
    expect(frames[frames.length - 1]!.height).toBe('300px');
    const mid = parseFloat(String(frames[Math.floor(frames.length / 2)]!.height));
    expect(mid).toBeGreaterThan(220);
    expect(mid).toBeLessThan(300);
  });

  it('glides same-row sibling width and position in lockstep and cleans up inline styles on finish', () => {
    const a = makeCard('a', 100, 200, 380, 160);
    const b = makeCard('b', 484, 200, 380, 160);
    const c = makeCard('c', 868, 200, 380, 160);

    const snap = captureGridReflow(host, shell, queryItems);

    // Resize card a wider (+96px) and card b narrower (-96px, shifted right +96px); card c stays static.
    setRect(a.li, 100, 200, 476, 160);
    setRect(a.box, 100, 200, 476, 160);
    setRect(b.li, 580, 200, 284, 160);
    setRect(b.box, 580, 200, 284, 160);

    playGridReflow(host, shell, snap, queryItems, { reduce: false, fast: true });

    const aSize = anims.find((r) => r.el === a.box && r.opts.id === GRID_REFLOW_SIZE_ID);
    const bMove = anims.find((r) => r.el === b.li && r.opts.id === GRID_REFLOW_MOVE_ID);
    const bSize = anims.find((r) => r.el === b.box && r.opts.id === GRID_REFLOW_SIZE_ID);
    const cAnims = anims.filter((r) => r.el === c.li || r.el === c.box);

    expect(aSize).toBeTruthy();
    expect(bMove).toBeTruthy();
    expect(bSize).toBeTruthy();
    expect(cAnims).toHaveLength(0);
    expect(aSize!.frames[0]!.width).toBe('380px');
    expect(aSize!.frames[aSize!.frames.length - 1]!.width).toBe('476px');
    expect(bMove!.frames[0]!.transform).toBe('translate(-96px, 0px)');
    expect(b.box.style.flex).toMatch(/^(?:none|0 0 auto)$/);
    expect(b.li.style.zIndex).toBe('2');

    // Finish cleans up all temporary inline styles cleanly.
    for (const r of anims) r.finish();
    expect(b.box.style.flex).toBe('');
    expect(b.li.style.height).toBe('');
    expect(b.li.style.zIndex).toBe('');
  });

  it('recedes a deleted card behind expanding siblings and smoothly animates added cards', () => {
    const a = makeCard('a', 100, 200, 380, 160);
    const b = makeCard('b', 484, 200, 380, 160);
    const c = makeCard('c', 868, 200, 380, 160);

    const snap = captureGridReflow(host, shell, queryItems);

    // Delete middle card b; a and c expand to halves.
    b.li.remove();
    setRect(a.li, 100, 200, 574, 160);
    setRect(a.box, 100, 200, 574, 160);
    setRect(c.li, 678, 200, 574, 160);
    setRect(c.box, 678, 200, 574, 160);

    playGridReflow(host, shell, snap, queryItems, { reduce: false });

    const ghost = host.querySelector<HTMLElement>(`[${GRID_REFLOW_GHOST_ATTR}="b"]`);
    expect(ghost).toBeTruthy();
    expect(ghost!.getAttribute('aria-hidden')).toBe('true');
    expect(ghost!.id).toBe('');
    expect(ghost!.style.zIndex).toBe('0');
    expect(a.li.style.zIndex).toBe('2');

    for (const r of anims) r.finish();
    expect(host.querySelector(`[${GRID_REFLOW_GHOST_ATTR}]`)).toBeNull();

    // Now add a new card d: arrives calmly with scale(0.96) -> 1 and opacity 0 -> 1.
    anims.length = 0;
    const snap2 = captureGridReflow(host, shell, queryItems);
    const d = makeCard('d', 868, 200, 380, 160);
    playGridReflow(host, shell, snap2, queryItems, { reduce: false });
    const dEnter = anims.find((r) => r.el === d.li && r.opts.id === GRID_REFLOW_MOVE_ID);
    expect(dEnter).toBeTruthy();
    expect(dEnter!.frames[0]).toEqual({ opacity: 0, transform: 'scale(0.96)' });
    expect(dEnter!.frames[1]).toEqual({ opacity: 1, transform: 'scale(1)' });
  });

  it('uses a calm cross-row handoff instead of diagonal translation when a card wraps across rows', () => {
    const a = makeCard('a', 100, 200, 760, 160);
    const wrapped = makeCard('w', 900, 200, 280, 160);

    const snap = captureGridReflow(host, shell, queryItems);

    // Card w wraps from far right of row 0 (900, 200) to far left of row 1 (100, 380), growing shell height.
    setRect(wrapped.li, 100, 380, 280, 160);
    setRect(wrapped.box, 100, 380, 280, 160);
    setRect(shell, 100, 200, 1200, 340);

    playGridReflow(host, shell, snap, queryItems, { reduce: false });

    expect(a.li.style.zIndex).toBe('');
    const ghost = host.querySelector<HTMLElement>(`[${GRID_REFLOW_GHOST_ATTR}="w"]`);
    expect(ghost).toBeTruthy();
    const wrapArrive = anims.find((r) => r.el === wrapped.li && r.opts.id === GRID_REFLOW_MOVE_ID);
    expect(wrapArrive).toBeTruthy();
    expect(wrapArrive!.frames[0]).toEqual({ opacity: 0, transform: 'scale(0.97)' });
    expect(String(wrapArrive!.frames[0]!.transform)).not.toContain('translate(');

    // Outer height shell smoothly transitions 160px -> 340px and clears overflow-y on finish.
    const heightAnim = anims.find((r) => r.el === shell && r.opts.id === GRID_REFLOW_HEIGHT_ID);
    expect(heightAnim).toBeTruthy();
    expect(shell.style.overflowY).toBe('clip');
    heightAnim!.finish();
    expect(shell.style.overflowY).toBe('');
  });

  it('skips all travel and cleans ghosts under reduced motion or dispose', () => {
    const a = makeCard('a', 100, 200, 380, 160);
    const b = makeCard('b', 484, 200, 380, 160);
    const snap = captureGridReflow(host, shell, queryItems);
    b.li.remove();
    setRect(a.li, 100, 200, 764, 160);
    setRect(a.box, 100, 200, 764, 160);

    playGridReflow(host, shell, snap, queryItems, { reduce: true });
    expect(anims).toHaveLength(0);
    expect(host.querySelector(`[${GRID_REFLOW_GHOST_ATTR}]`)).toBeNull();

    disposeGridReflow(host, shell, queryItems);
    expect(shell.style.overflowY).toBe('');
  });

  it('uses host-relative coordinates when scroll clamping shifts host vertically on row removal', () => {
    setRect(shell, 100, 200, 1200, 324);
    setRect(host, 100, 200, 1200, 324);
    const a = makeCard('a', 100, 200, 1200, 160);
    const b = makeCard('b', 100, 364, 1200, 160);

    const snap = captureGridReflow(host, shell, queryItems);

    // Deleting row 2 shrinks the page and clamps scrollY up by 164px, shifting host and row 0 down in viewport coords.
    b.li.remove();
    setRect(shell, 100, 364, 1200, 160);
    setRect(host, 100, 364, 1200, 160);
    setRect(a.li, 100, 364, 1200, 160);
    setRect(a.box, 100, 364, 1200, 160);

    playGridReflow(host, shell, snap, queryItems, { reduce: false });

    // Stationary card a must not jump; deleted card b's receding clone stays on row 2 (top: 164px), not row 1 (0px).
    expect(anims.filter((r) => r.el === a.li || r.el === a.box)).toHaveLength(0);
    const ghost = host.querySelector<HTMLElement>(`[${GRID_REFLOW_GHOST_ATTR}="b"]`);
    expect(ghost).toBeTruthy();
    expect(ghost!.style.top).toBe('164px');
  });
});
