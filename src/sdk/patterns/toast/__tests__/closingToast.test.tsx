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

// The pointer pause holds exactly while the pointer is over the toast that shows.
// Four cases for a toast that replaces a hovered one: the pointer rests over the new toast (the pause is kept), rests away from
// it (the pause ends once it has settled, with no pointer move), moves over it during its entrance (it takes the
// pointer from its first frame), and moves off it (XJ-08 kept). jsdom has no layout, so the toast boxes are stubbed
// and a pointer move goes where a browser's hit test would send it.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { ToastHost } from '../Toast.tsx';
import { createToaster, type Toaster } from '../toastStore.ts';
import { hover, settle } from '../../../testing/input.ts';
import { resetInputTracking } from '../../../core/kernel/index.ts';

const run = (step: () => Promise<void>) => act(step);
const wait = (ms: number) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));

// Test fixtures, not product copy.
const T = { first: 'Removed Agent Channels', second: 'Removed Invoice triage', page: 'Page' };
const toastEl = () => document.querySelector<HTMLElement>('[data-sdk-pattern="toast"]:not([data-sdk-state="closing"])')!;

// A 1440x900 window: the bottom-left toast at x 24 to 424, the centered one at x 520 to 920, both at y 800 to 876.
const LEFT_BOX = { left: 24, right: 424, top: 800, bottom: 876 };
const CENTER_BOX = { left: 520, right: 920, top: 800, bottom: 876 };
const ON_LEFT = { x: 100, y: 840 };
const ON_CENTER = { x: 700, y: 840 };
const ON_PAGE = { x: 40, y: 40 };

const rectOf = (box: { left: number; right: number; top: number; bottom: number } | null) => {
  const b = box ?? { left: 0, right: 0, top: 0, bottom: 0 };
  return { ...b, x: b.left, y: b.top, width: b.right - b.left, height: b.bottom - b.top, toJSON: () => b } as DOMRect;
};

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    if (this.getAttribute('data-sdk-pattern') !== 'toast') return rectOf(null);
    return rectOf(this.className.includes('left-6') ? LEFT_BOX : CENTER_BOX);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  cleanup();
  document.body.innerHTML = '';
  resetInputTracking();
});

/** A pointer move, sent where the browser's hit test sends it: the toast, unless it lets the pointer through. */
const move = (at: { x: number; y: number }) =>
  act(async () => {
    const toast = toastEl();
    const page = document.getElementById('page')!;
    const box = toast.getBoundingClientRect();
    const overToast = at.x >= box.left && at.x <= box.right && at.y >= box.top && at.y <= box.bottom;
    const target = overToast && !toast.className.split(/\s+/).includes('pointer-events-none') ? toast : page;
    target.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, composed: true, pointerType: 'mouse', clientX: at.x, clientY: at.y }));
  });

function mount(): Toaster {
  const toaster = createToaster();
  render(
    <>
      <button type="button" id="page">
        {T.page}
      </button>
      <ToastHost toaster={toaster} />
    </>,
  );
  return toaster;
}

describe('XK-02: the pointer pause follows the toast that shows', () => {
  it('holds while the pointer rests over the toast that replaced the hovered one', async () => {
    const toaster = mount();
    act(() => void toaster.show(T.first, { duration: 150 }));
    await settle(run);
    await hover(toastEl(), { at: ON_CENTER }, run);
    act(() => void toaster.show(T.second, { duration: 150 }));
    await settle(run);
    await wait(600);
    expect(toaster.paused()).toBe(true);
    expect(toaster.current()?.message).toBe(T.second);
  });

  it('ends once the new toast has settled away from a resting pointer, so the toast leaves with no pointer move', async () => {
    const toaster = mount();
    act(() => void toaster.show(T.first, { position: 'bottom-left', duration: 150 }));
    await settle(run);
    await hover(toastEl(), { at: ON_LEFT }, run);
    expect(toaster.paused()).toBe(true);
    act(() => void toaster.show(T.second, { position: 'bottom-center', duration: 150 }));
    await settle(run);
    await wait(700);
    expect(toaster.paused()).toBe(false);
    expect(toaster.current()).toBeNull();
  });

  it('holds when the pointer moves over the new toast during its entrance frame', async () => {
    const toaster = mount();
    act(() => void toaster.show(T.first, { duration: 150 }));
    await settle(run);
    await hover(toastEl(), { at: ON_CENTER }, run);
    act(() => void toaster.show(T.second, { duration: 150 }));
    expect(toastEl().getAttribute('data-sdk-state')).toBe('enter');
    await move({ x: ON_CENTER.x + 10, y: ON_CENTER.y });
    expect(toaster.paused()).toBe(true);
    await settle(run);
    await wait(600);
    expect(toaster.paused()).toBe(true);
    expect(toaster.current()?.message).toBe(T.second);
  });

  it('ends at the first pointer move off the new toast, and the toast leaves', async () => {
    const toaster = mount();
    act(() => void toaster.show(T.first, { duration: 150 }));
    await settle(run);
    await hover(toastEl(), { at: ON_CENTER }, run);
    act(() => void toaster.show(T.second, { duration: 150 }));
    await settle(run);
    expect(toaster.paused()).toBe(true);
    await move(ON_PAGE);
    expect(toaster.paused()).toBe(false);
    await wait(400);
    expect(toaster.current()).toBeNull();
  });
});
