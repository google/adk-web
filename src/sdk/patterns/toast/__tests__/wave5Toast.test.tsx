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

// A hovered toast replaced by one that is not under the pointer must not
// keep the countdown paused for good. A new toast under a resting pointer keeps the pause.
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { ToastHost } from '../Toast.tsx';
import { createToaster } from '../toastStore.ts';
import { hover, leave, settle } from '../../../testing/input.ts';
import { resetInputTracking } from '../../../core/kernel/index.ts';

const run = (step: () => Promise<void>) => act(step);

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  resetInputTracking();
});

// Test fixtures, not product copy.
const T = { first: 'Removed Agent Channels', second: 'Saved', page: 'Page' };
const toastEl = () => document.querySelector<HTMLElement>('[data-sdk-pattern="toast"]')!;

/** A pointer move the browser sends to whatever is under the pointer. */
const moveOn = (target: Element) =>
  act(async () => {
    target.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, composed: true, pointerType: 'mouse', clientX: 40, clientY: 40 }));
  });

describe('XJ-08: the pointer pause after a replaced toast', () => {
  it('ends at the first pointer move that is not over the new toast', async () => {
    const toaster = createToaster();
    render(
      <>
        <button type="button" id="page">
          {T.page}
        </button>
        <ToastHost toaster={toaster} />
      </>,
    );
    act(() => void toaster.show(T.first, { position: 'bottom-left' }));
    await settle(run);
    await hover(toastEl(), {}, run);
    expect(toaster.paused()).toBe(true);
    act(() => void toaster.show(T.second, { position: 'bottom-center' }));
    await settle(run);
    await moveOn(document.getElementById('page')!);
    expect(toaster.paused()).toBe(false);
  });

  it('stays while the pointer moves on the new toast (XH-11 kept), and ends when it leaves', async () => {
    const toaster = createToaster();
    render(<ToastHost toaster={toaster} />);
    act(() => void toaster.show(T.first));
    await settle(run);
    await hover(toastEl(), {}, run);
    act(() => void toaster.show(T.second));
    await settle(run);
    expect(toaster.paused()).toBe(true);
    await moveOn(toastEl());
    expect(toaster.paused()).toBe(true);
    await leave(toastEl(), {}, run);
    expect(toaster.paused()).toBe(false);
  });
});
