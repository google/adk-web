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

// Escape during a hold inside an open SDK modal cancels the hold
// and leaves the dialog open; an Escape that closes an input method's candidate list cancels nothing.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bindLayer } from '../../popups/bindLayer.ts';
import { bindHold } from '../hold.ts';
import { fire } from '../../drag/__tests__/dragHarness.ts';

let cleanups: (() => void)[] = [];

beforeEach(() => {
  vi.useFakeTimers();
  document.body.innerHTML = '<div id="dialog" role="dialog"><button id="hold">Delete</button></div>';
});
afterEach(() => {
  cleanups.splice(0).forEach((cleanup) => cleanup());
  vi.runOnlyPendingTimers();
  vi.useRealTimers();
  document.body.innerHTML = '';
});

const escape = (init: KeyboardEventInit = {}) => {
  const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true, ...init });
  document.getElementById('hold')!.dispatchEvent(event);
  return event;
};

describe('XG-11: Escape during a hold', () => {
  it('cancels the hold and leaves the modal around it open', () => {
    const onDismiss = vi.fn();
    const onEnd = vi.fn();
    // The dialog opened first, so its Escape listener runs before the hold's.
    cleanups.push(bindLayer(document.getElementById('dialog')!, { onDismiss, modal: true }));
    const button = document.getElementById('hold')!;
    cleanups.push(bindHold(button, { onEnd }));
    fire(button, 'pointerdown', { x: 5, y: 5 });
    vi.advanceTimersByTime(100);
    escape();
    expect(onEnd).toHaveBeenCalledWith(expect.objectContaining({ canceled: true }));
    expect(onDismiss).not.toHaveBeenCalled();
    // With no hold running, Escape closes the dialog as before.
    escape();
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('leaves a composing Escape to the input method', () => {
    const onEnd = vi.fn();
    const button = document.getElementById('hold')!;
    cleanups.push(bindHold(button, { onEnd }));
    fire(button, 'pointerdown', { x: 5, y: 5 });
    const composing = escape({ isComposing: true });
    expect(composing.defaultPrevented).toBe(false);
    expect(onEnd).not.toHaveBeenCalled();
  });
});
