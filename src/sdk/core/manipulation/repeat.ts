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

// A button that steps once when pressed and keeps stepping while held: a stepper's arrows, a zoom button. Built on
// `bindHold`. A mouse or a key steps as it goes down; a finger or pen steps on release or once held, so a scroll that
// starts on the button never steps. Repeats wait while the pointer is off the button.

import { listen } from '../kernel/events.ts';
import { bindHold, type HoldDetails, type HoldInput } from './hold.ts';

export interface RepeatDetails {
  /** The press's `pointerdown` or `keydown`, a tap's `pointerup`, or a `click`. */
  event: Event;
  /** `click` is a click with no press behind it: a screen reader's, or `el.click()`. */
  input: HoldInput | 'click';
  /** Which step of this press, from 1. */
  count: number;
}

export interface RepeatEndDetails {
  event: Event;
  input: HoldInput | 'click';
  /** How many times the press stepped. */
  count: number;
}

export interface BindRepeatOptions {
  /** Milliseconds before a held press starts repeating. Defaults to 400. */
  delay?: number;
  /** Milliseconds between repeats. Defaults to 60. */
  repeat?: number;
  /** Keys that press it while focused. An empty list leaves keys to the browser's click. Defaults to Space and Enter. */
  keys?: readonly string[];
  disabled?: () => boolean;
  onPress?: (details: HoldDetails) => boolean | void;
  /** Runs once per press, then every `repeat` ms while held. Return false to stop, like at a bound. */
  onStep?: (details: RepeatDetails) => boolean | void;
  onEnd?: (details: RepeatEndDetails) => void;
}

/** Makes `el` step on press and repeat while held. Returns a cleanup. */
export function bindRepeat(el: HTMLElement, options: BindRepeatOptions = {}): () => void {
  let count = 0;
  let stopped = false;
  let inside = true;
  let afterKey = false;
  let unfollow: (() => void) | undefined;

  const step = (event: Event, input: RepeatDetails['input']) => {
    if (stopped) return false;
    count += 1;
    stopped = options.onStep?.({ event, input, count }) === false;
    return !stopped;
  };
  // Repeats pause while the pointer is off the button, read against the box it had when pressed.
  const follow = (down: PointerEvent) => {
    const box = el.getBoundingClientRect();
    unfollow = listen(el.ownerDocument, 'pointermove', (move) => {
      if (move.pointerId !== down.pointerId) return;
      inside = move.clientX >= box.left && move.clientX <= box.right && move.clientY >= box.top && move.clientY <= box.bottom;
    });
  };
  const reset = () => {
    unfollow?.();
    unfollow = undefined;
    inside = true;
  };

  const unbindHold = bindHold(el, {
    delay: options.delay ?? 400,
    repeat: options.repeat ?? 60,
    keys: options.keys,
    tolerance: Infinity,
    disabled: options.disabled,
    onPress: (press) => {
      if (options.onPress?.(press) === false) return false;
      count = 0;
      stopped = false;
      if (press.input === 'touch' || press.input === 'pen') {
        follow(press.event as PointerEvent);
        return;
      }
      step(press.event, press.input);
      if (press.input === 'mouse') follow(press.event as PointerEvent);
    },
    onHold: ({ event, input }) => !inside || step(event, input),
    onEnd: ({ event, input, held, canceled }) => {
      const tapped = (input === 'touch' || input === 'pen') && !held && !canceled && inside && !options.disabled?.();
      reset();
      if (tapped) step(event, input);
      // `bindHold` clicks after a short key press, which already stepped on keydown.
      if (input === 'keyboard') {
        afterKey = true;
        queueMicrotask(() => {
          afterKey = false;
        });
      }
      options.onEnd?.({ event, input, count });
    },
  });

  const unlistenClick = listen(el, 'click', (event) => {
    // A pointer press already stepped; only a click with no press behind it steps here.
    if (event.detail !== 0 || event.defaultPrevented || afterKey || options.disabled?.()) return;
    options.onStep?.({ event, input: 'click', count: 1 });
    options.onEnd?.({ event, input: 'click', count: 1 });
  });

  return () => {
    unbindHold();
    unlistenClick();
    reset();
  };
}
