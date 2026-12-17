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

// An Escape that cancels an input method's candidate list belongs to the field. The lasso
// and cell paint now cancel through bindDrag, so a composing Escape must not cancel a started drag.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { bindDrag, type DragEnd } from '../bindDrag.ts';
import { fire, installFrames } from './dragHarness.ts';

let frames: ReturnType<typeof installFrames>;
let el: HTMLElement;

beforeEach(() => {
  frames = installFrames();
  document.body.innerHTML = '<button id="grip">grip</button>';
  el = document.getElementById('grip') as HTMLElement;
});

afterEach(() => {
  frames.restore();
  document.body.innerHTML = '';
});

describe('bindDrag and input methods (m5)', () => {
  it('lets a composing Escape through and cancels on the next plain Escape', () => {
    const ends: DragEnd[] = [];
    const down = fire(el, 'pointerdown');
    bindDrag(el, down, { threshold: 3, onMove: () => {}, onEnd: (_event, end) => ends.push(end) });
    fire(document, 'pointermove', { x: 9 });

    const composing = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true, isComposing: true });
    el.dispatchEvent(composing);
    expect(composing.defaultPrevented).toBe(false);
    expect(ends).toHaveLength(0);

    const plain = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    el.dispatchEvent(plain);
    expect(plain.defaultPrevented).toBe(true);
    expect(ends[0]).toMatchObject({ canceled: true, reason: 'escape-key' });
  });
});
