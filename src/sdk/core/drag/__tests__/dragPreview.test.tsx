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

// bindDragPreview and the glide helpers against plain DOM (dom project).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ACC_LAND, bindDragPreview, flipFrom, GLIDE_ID, glideBack, measureRects, stopGlide } from '../dragPreview.ts';
import { boxOf } from './dragHarness.ts';

let animate: ReturnType<typeof vi.fn>;

beforeEach(() => {
  animate = vi.fn(() => {
    const listeners: (() => void)[] = [];
    queueMicrotask(() => listeners.forEach((listener) => listener()));
    return { id: GLIDE_ID, cancel: vi.fn(), addEventListener: (_type: string, listener: () => void) => listeners.push(listener) };
  });
  (Element.prototype as unknown as { animate: unknown }).animate = animate;
});

afterEach(() => {
  document.body.innerHTML = '';
  delete (Element.prototype as unknown as { animate?: unknown }).animate;
  delete (Element.prototype as unknown as { getAnimations?: unknown }).getAnimations;
});

function card() {
  document.body.innerHTML = `<div id="card" tabindex="0" data-sdk-part="list-item" data-dragging="">
    <span id="title">Cost</span><input type="radio" name="pick" checked><details name="more"></details><button tabindex="-1">grip</button>
  </div>`;
  const el = document.getElementById('card') as HTMLElement;
  boxOf(el, () => ({ left: 40, top: 100, width: 300, height: 80 }));
  return el;
}

describe('bindDragPreview', () => {
  it('copies the element above the page, inert, hidden from screen readers, with no ids, names or tab stops', () => {
    const el = card();
    const preview = bindDragPreview(el, { x: 50, y: 110 });
    const copy = preview.el;
    expect(copy.parentElement).toBe(document.body);
    expect(copy.getAttribute('aria-hidden')).toBe('true');
    expect(copy.hasAttribute('data-drag-preview')).toBe(true);
    expect(copy.inert).toBe(true);
    expect(copy.querySelector('[id]')).toBeNull();
    expect(copy.id).toBe('');
    expect(copy.querySelector('[name]')).toBeNull();
    expect(copy.querySelector('[tabindex]')).toBeNull();
    expect(copy.hasAttribute('data-sdk-part')).toBe(false);
    expect(copy.hasAttribute('data-dragging')).toBe(false);
    // The real radio keeps its check: the copy left its group.
    expect((el.querySelector('input') as HTMLInputElement).checked).toBe(true);
    expect(copy.style.position).toBe('fixed');
    expect(copy.style.left).toBe('40px');
    expect(copy.style.width).toBe('300px');
    expect(copy.style.pointerEvents).toBe('none');
    preview.remove();
    expect(copy.isConnected).toBe(false);
  });

  it('follows the pointer, lifts by ACC size-capped scale, adds a lean, and stays inside its bounds', () => {
    const el = card();
    const preview = bindDragPreview(el, { x: 50, y: 110 }, { lift: true, bounds: () => ({ left: 0, top: 0, right: 400, bottom: 400 }) as DOMRect });
    preview.move(70, 140, 'rotate(1deg)');
    expect(preview.el.style.transform).toBe('translate3d(20px, 30px, 0) scale(1.0133333333333334) rotate(1deg)');
    preview.move(500, 140);
    expect(preview.el.style.transform).toMatch(/^translate3d\(60px, 30px, 0\)/);
  });

  it('lands on its slot in 200ms on the standard curve, and at once under reduced motion', async () => {
    const el = card();
    const target = document.createElement('div');
    document.body.append(target);
    boxOf(target, () => ({ left: 40, top: 300, width: 300, height: 80 }));
    const preview = bindDragPreview(el, { x: 0, y: 0 });
    await preview.land(target);
    expect(animate).toHaveBeenCalledTimes(1);
    expect(animate.mock.calls[0][0]).toEqual([{ transform: 'translate3d(0px, 0px, 0)' }, { transform: 'translate3d(0px, 200px, 0)' }]);
    expect(animate.mock.calls[0][1]).toMatchObject({ duration: ACC_LAND.duration, easing: ACC_LAND.easing, fill: 'forwards' });
    const still = bindDragPreview(el, { x: 0, y: 0 }, { reducedMotion: () => true, lift: 1.1 });
    still.move(10, 10);
    expect(still.el.style.transform).not.toContain('scale');
    await still.land(target);
    expect(animate).toHaveBeenCalledTimes(1);
  });
});

describe('glides', () => {
  it('flipFrom glides each element from where it was on the spring, skipping the held one', () => {
    document.body.innerHTML = '<p id="a"></p><p id="b"></p>';
    const a = document.getElementById('a') as HTMLElement;
    const b = document.getElementById('b') as HTMLElement;
    let aTop = 0;
    boxOf(a, () => ({ left: 0, top: aTop, width: 10, height: 10 }));
    boxOf(b, () => ({ left: 0, top: 50, width: 10, height: 10 }));
    const before = measureRects([a, b]);
    aTop = 100;
    flipFrom(before, undefined, (el) => el === b);
    expect(animate).toHaveBeenCalledTimes(1);
    const [frames, timing] = animate.mock.calls[0] as [Keyframe[], KeyframeAnimationOptions];
    expect(frames).toHaveLength(25);
    expect(frames[0].transform).toBe('translate(0px, -100px)');
    expect(timing).toMatchObject({ duration: 320, easing: 'linear', id: GLIDE_ID });
  });

  it('glideBack ignores sub-pixel moves, and stopGlide cancels only the SDK glide', () => {
    document.body.innerHTML = '<p></p>';
    const p = document.querySelector('p') as HTMLElement;
    expect(glideBack(p, 0.2, 0.1)).toBeNull();
    const ours = { id: GLIDE_ID, cancel: vi.fn() };
    const theirs = { id: 'other', cancel: vi.fn() };
    (p as unknown as { getAnimations: () => unknown[] }).getAnimations = () => [ours, theirs];
    stopGlide(p);
    expect(ours.cancel).toHaveBeenCalled();
    expect(theirs.cancel).not.toHaveBeenCalled();
  });
});
