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

// Press and hold: a button held to confirm, a long press on touch, a stepper arrow that repeats. A short press clicks
// as usual; a held or canceled one does not. The pointer path runs on `bindDrag` (release, pointercancel, the window
// losing focus and the tab hiding all end it); Escape and focus leaving cancel it too.

import { cueOf, type Feedback } from '../kernel/feedback.ts';
import { isComposing, listen } from '../kernel/events.ts';
import { bindDrag, holdGesture, swallowNextClick } from '../drag/bindDrag.ts';

/** What pressed: a pointer type, or `keyboard`. */
export type HoldInput = 'mouse' | 'touch' | 'pen' | 'keyboard';

export interface HoldDetails {
  /** The `pointerdown` or `keydown` that started the press. */
  event: PointerEvent | KeyboardEvent;
  input: HoldInput;
}

export interface HoldEndDetails {
  event: Event;
  input: HoldInput;
  /** Whether the press lasted past `delay`. */
  held: boolean;
  /** Ended without a release: moved past `tolerance`, Escape, focus or the window left, the tab hid. */
  canceled: boolean;
}

export interface BindHoldOptions {
  /** Milliseconds before a press is held. Defaults to 500. */
  delay?: number;
  /** Runs `onHold` again this often while held, in ms. Without it, `onHold` runs once. */
  repeat?: number;
  /** How far, in px, a pointer may move before it is held; further cancels (a finger starting to scroll). Defaults to 10. */
  tolerance?: number;
  /** Keys that press it while it has focus. An empty list leaves keys alone. Defaults to Space and Enter. */
  keys?: readonly string[];
  disabled?: () => boolean;
  /** Runs as a press starts; return false to ignore it. */
  onPress?: (details: HoldDetails) => boolean | void;
  /** Runs once held, then every `repeat` ms. Return false to stop repeating. */
  onHold?: (details: HoldDetails & { count: number }) => boolean | void;
  onEnd?: (details: HoldEndDetails) => void;
  /** Cues `trigger` when a pointer press is held (a long press confirming). Keys stay silent. */
  feedback?: Feedback;
  /** What is held, for the sound layer. Defaults to `button`. */
  target?: string;
}

/** ACC's hold-to-confirm delay, and the long press on touch. */
export const ACC_HOLD_DELAY = 500;

interface Press {
  input: HoldInput;
  pointerId?: number;
  key?: string;
  held: boolean;
  timer?: number;
  off: (() => void)[];
}

/**
 * Makes `el` answer a held press: after `delay`, `onHold` runs (again every `repeat` ms when set). Mouse, touch,
 * pen, and Space or Enter while it has focus. While pressed `el` carries `data-holding`, and `data-held` once held;
 * `--sdk-hold-delay` holds `delay`, so CSS can fill a hold-to-confirm button over it. Returns a cleanup that stops a
 * press under way without calling `onEnd`.
 */
export function bindHold(el: HTMLElement, options: BindHoldOptions = {}): () => void {
  const doc = el.ownerDocument;
  const view = doc.defaultView ?? window;
  const delay = options.delay ?? ACC_HOLD_DELAY;
  const tolerance = options.tolerance ?? 10;
  const keys = options.keys ?? [' ', 'Enter'];
  let press: Press | undefined;

  el.style.setProperty('--sdk-hold-delay', `${delay}ms`);
  el.style.setProperty('-webkit-touch-callout', 'none');

  function start(details: HoldDetails, extra: Pick<Press, 'pointerId' | 'key'>): boolean {
    if (press || options.disabled?.() || options.onPress?.(details) === false) return false;
    let count = 0;
    const current: Press = { input: details.input, ...extra, held: false, off: [] };
    const tick = () => {
      if (press !== current || options.disabled?.()) return;
      if (!current.held && details.input !== 'keyboard') {
        cueOf(options.feedback, { phase: 'trigger', target: options.target ?? 'button', source: details.input });
      }
      current.held = true;
      el.setAttribute('data-held', '');
      const goOn = options.onHold?.({ ...details, count: ++count }) !== false;
      if (goOn && options.repeat && press === current) current.timer = view.setTimeout(tick, options.repeat);
    };
    press = current;
    current.timer = view.setTimeout(tick, delay);
    // Escape cancels without reaching a dialog around it; focus leaving cancels too. The press counts as a running
    // gesture, so a layer whose Escape listener came first leaves the key to it (XG-11).
    current.off.push(
      holdGesture(),
      listen(
        view,
        'keydown',
        (event) => {
          // An Escape that closes an input method's candidate list is the field's.
          if (event.key !== 'Escape' || press !== current || isComposing(event)) return;
          event.preventDefault();
          event.stopPropagation();
          end(event, true);
        },
        { capture: true },
      ),
      listen(el, 'blur', (event) => end(event, true)),
    );
    el.setAttribute('data-holding', '');
    return true;
  }

  function stop(): Press | undefined {
    const current = press;
    press = undefined;
    if (!current) return undefined;
    if (current.timer !== undefined) view.clearTimeout(current.timer);
    current.off.splice(0).forEach((off) => off());
    el.removeAttribute('data-holding');
    el.removeAttribute('data-held');
    return current;
  }

  function end(event: Event, canceled: boolean) {
    const current = stop();
    if (!current) return;
    const { input, pointerId, key, held } = current;
    if (pointerId !== undefined) {
      // A held or canceled pointer press must not click; a release still to come waits for its pointer.
      if ((held || canceled) && event.type !== 'pointercancel') {
        const released = event.type === 'pointerup';
        swallowNextClick(doc, !released, released ? undefined : pointerId);
      }
    }
    if (key !== undefined && canceled && doc.activeElement === el) swallowKey(key);
    options.onEnd?.({ event, input, held, canceled });
    if (key !== undefined && !held && !canceled) el.click();
  }

  // A button clicks on Enter's repeats and Space's keyup, so a canceled key press holds both until the key lifts.
  function swallowKey(key: string) {
    const off = [
      listen(el, 'keydown', (down) => {
        if (down.key === key) down.preventDefault();
      }),
      listen(el, 'keyup', (up) => {
        if (up.key !== key) return;
        up.preventDefault();
        off.forEach((remove) => remove());
      }),
      listen(el, 'blur', () => off.forEach((remove) => remove())),
    ];
  }

  const onPointerDown = (event: PointerEvent) => {
    // The main button, the first finger or pen; a mouse is always primary.
    const secondary = !event.isPrimary && event.pointerType !== 'mouse' && event.pointerType !== '';
    if (event.button !== 0 || secondary || event.defaultPrevented) return;
    const input = (event.pointerType || 'mouse') as HoldInput;
    if (!start({ event, input }, { pointerId: event.pointerId })) return;
    const current = press;
    if (!current) return;
    // `stop` takes the drag down with the press, without calling its onEnd.
    current.off.push(bindDrag(el, event, {
      threshold: tolerance,
      hold: false,
      // Moving past the tolerance before the hold cancels the press; after it, the press goes on.
      onStart: () => !!current?.held,
      onMove: () => {},
      onEnd: (endEvent, { canceled, reason }) => {
        if (press !== current) return;
        end(endEvent, canceled || reason !== 'release');
      },
    }));
  };
  const onContextMenu = (event: Event) => {
    if (press && press.input !== 'mouse' && press.input !== 'keyboard') event.preventDefault();
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.target !== el || !keys.includes(event.key)) return;
    if (press?.input === 'keyboard') {
      // The key's own repeats would click a button again and again.
      event.preventDefault();
      return;
    }
    if (event.repeat || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
    if (!start({ event, input: 'keyboard' }, { key: event.key })) return;
    event.preventDefault();
    const current = press;
    current?.off.push(
      listen(el, 'keyup', (up) => {
        if (up.key !== event.key || press !== current) return;
        up.preventDefault();
        end(up, false);
      }),
    );
  };

  const off = [listen(el, 'pointerdown', onPointerDown), listen(el, 'keydown', onKeyDown), listen(el, 'contextmenu', onContextMenu)];
  return () => {
    stop();
    off.forEach((remove) => remove());
    el.style.removeProperty('--sdk-hold-delay');
    el.style.removeProperty('-webkit-touch-callout');
  };
}
