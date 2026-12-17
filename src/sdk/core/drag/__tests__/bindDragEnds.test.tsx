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

// What a drag's end reports. A session's cancel
// tells the truth about `started` and `dragged` and keeps the release's click from landing; a touch hold that lifted
// the item swallows its click even when the finger never moved 3px; `useDrag` hears no end for a press that never
// became a drag (a plain click). A composing Escape is in bindDragIme.test.tsx.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { drag, pointer } from '../../../testing/input.ts';
import { useDrag } from '../../../react/useDrag.ts';
import { bindDrag, createDragSession, TOUCH_HOLD_MS, type DragEnd } from '../bindDrag.ts';
import { fire, installFrames } from './dragHarness.ts';

let frames: ReturnType<typeof installFrames>;
let el: HTMLElement;

beforeEach(() => {
  frames = installFrames();
  document.body.innerHTML = '<button id="grip">grip</button>';
  el = document.getElementById('grip') as HTMLElement;
});

afterEach(() => {
  cleanup();
  frames.restore();
  vi.useRealTimers();
  document.body.innerHTML = '';
});

const click = (target: Element) => {
  const event = new MouseEvent('click', { bubbles: true, cancelable: true });
  target.dispatchEvent(event);
  return event;
};

describe('XF-11 part 2: a session cancel reports what happened', () => {
  it('reports started false for a cancel before the threshold', () => {
    const ends: DragEnd[] = [];
    const session = createDragSession();
    const down = fire(el, 'pointerdown', { x: 10, y: 10 });
    session.start(el, down, { threshold: 6, onMove: () => {}, onEnd: (_event, end) => ends.push(end) });
    session.cancel();
    expect(ends).toEqual([expect.objectContaining({ canceled: true, reason: 'refused', started: false, dragged: false })]);
  });

  it('reports dragged true after a 50px drag, and the release that follows clicks nothing', () => {
    const ends: DragEnd[] = [];
    const onClick = vi.fn();
    el.addEventListener('click', onClick);
    const session = createDragSession();
    const down = fire(el, 'pointerdown', { x: 10, y: 10 });
    session.start(el, down, { threshold: 6, onMove: () => {}, onEnd: (_event, end) => ends.push(end) });
    fire(document, 'pointermove', { x: 60, y: 10 });
    frames.frame();
    session.cancel();
    expect(ends).toEqual([expect.objectContaining({ canceled: true, reason: 'refused', started: true, dragged: true })]);
    // The button is still held: its release and click come after the cancel.
    fire(document, 'pointerup', { x: 60, y: 10 });
    click(el);
    expect(onClick).not.toHaveBeenCalled();
  });
});

describe('XF-11 part 3: a touch hold that lifted swallows its click', () => {
  it('swallows the click of a finger that lifted the item and moved under 3px', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    el.style.touchAction = 'auto';
    const ends: DragEnd[] = [];
    const onClick = vi.fn();
    el.addEventListener('click', onClick);
    const down = fire(el, 'pointerdown', { x: 10, y: 10, type: 'touch' });
    bindDrag(el, down, { threshold: 6, onMove: () => {}, onEnd: (_event, end) => ends.push(end) });
    vi.advanceTimersByTime(TOUCH_HOLD_MS + 1);
    fire(document, 'pointermove', { x: 11, y: 11, type: 'touch' });
    fire(document, 'pointerup', { x: 11, y: 11, type: 'touch' });
    expect(ends[0]).toMatchObject({ started: true, dragged: true, canceled: false });
    click(el);
    expect(onClick).not.toHaveBeenCalled();
  });
});

describe('XF-11 part 1: useDrag hears no end for a plain click', () => {
  it('calls onEnd for a drag, never for a press that stayed under the threshold', async () => {
    // The input helpers wait for real frames.
    frames.restore();
    const onEnd = vi.fn();
    const Grip: React.FC = () => {
      const { dragProps } = useDrag({ onEnd });
      return (
        <button type="button" {...dragProps}>
          drag
        </button>
      );
    };
    render(<Grip />);
    const button = screen.getByRole('button', { name: 'drag' });
    const run = (step: () => Promise<void>) => act(step);
    await pointer(button, { at: { x: 10, y: 10 } }, run);
    expect(onEnd).not.toHaveBeenCalled();
    await drag(button, [{ x: 10, y: 10 }, { x: 40, y: 10 }], {}, run);
    expect(onEnd).toHaveBeenCalledTimes(1);
    expect(onEnd.mock.calls[0][1]).toMatchObject({ canceled: false, reason: 'release', started: true, dragged: true });
  });
});
