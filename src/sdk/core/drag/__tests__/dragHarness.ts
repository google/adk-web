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

// Test seams for the drag family under jsdom: pointer events with ids and types, a frame clock the test drives,
// boxes for elements (jsdom has no layout), and a ledger of document and window listeners for cleanup checks.

export interface PointerInit {
  x?: number;
  y?: number;
  id?: number;
  type?: 'mouse' | 'touch' | 'pen';
  button?: number;
  buttons?: number;
  primary?: boolean;
}

/** A pointer event with the fields jsdom leaves out. */
export function pointer(kind: string, init: PointerInit = {}): PointerEvent {
  const Ctor = (globalThis as { PointerEvent?: typeof PointerEvent }).PointerEvent ?? MouseEvent;
  const event = new Ctor(kind, {
    bubbles: true,
    cancelable: true,
    composed: true,
    clientX: init.x ?? 0,
    clientY: init.y ?? 0,
    button: init.button ?? 0,
    buttons: init.buttons ?? (kind === 'pointerup' ? 0 : 1),
  }) as PointerEvent;
  const define = (name: string, value: unknown) => Object.defineProperty(event, name, { value, configurable: true });
  define('pointerId', init.id ?? 1);
  define('pointerType', init.type ?? 'mouse');
  define('isPrimary', init.primary ?? true);
  return event;
}

/** Fires a pointer event on a target and returns it. */
export function fire(target: EventTarget, kind: string, init: PointerInit = {}): PointerEvent {
  const event = pointer(kind, init);
  target.dispatchEvent(event);
  return event;
}

/** A frame clock: `requestAnimationFrame` queues until the test calls `frame(ms)`. */
export function installFrames() {
  let now = 0;
  let next = 1;
  const queue = new Map<number, FrameRequestCallback>();
  const original = { raf: window.requestAnimationFrame, caf: window.cancelAnimationFrame };
  window.requestAnimationFrame = (callback: FrameRequestCallback) => {
    const id = next++;
    queue.set(id, callback);
    return id;
  };
  window.cancelAnimationFrame = (id: number) => {
    queue.delete(id);
  };
  return {
    /** Runs every queued callback at `now + ms`. */
    frame(ms = 16) {
      now += ms;
      const due = [...queue.entries()];
      queue.clear();
      for (const [, callback] of due) callback(now);
    },
    pending: () => queue.size,
    restore() {
      window.requestAnimationFrame = original.raf;
      window.cancelAnimationFrame = original.caf;
    },
  };
}

/** Gives an element a box, since jsdom has no layout. `rect` may change between calls (a moved item). */
export function boxOf(el: Element, rect: () => { left: number; top: number; width: number; height: number }) {
  el.getBoundingClientRect = () => {
    const { left, top, width, height } = rect();
    return { left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) } as DOMRect;
  };
}

/** Counts listeners added and removed on the document and window, to prove nothing is left after a drag or destroy. */
export function listenerLedger() {
  const live = new Map<string, number>();
  const key = (target: string, type: string) => `${target}:${type}`;
  const restore: (() => void)[] = [];
  for (const [name, target] of [
    ['document', document],
    ['window', window],
  ] as const) {
    const add = target.addEventListener.bind(target);
    const remove = target.removeEventListener.bind(target);
    target.addEventListener = ((type: string, listener: EventListenerOrEventListenerObject, options?: boolean | AddEventListenerOptions) => {
      live.set(key(name, type), (live.get(key(name, type)) ?? 0) + 1);
      add(type, listener, options);
    }) as typeof target.addEventListener;
    target.removeEventListener = ((type: string, listener: EventListenerOrEventListenerObject, options?: boolean | EventListenerOptions) => {
      live.set(key(name, type), (live.get(key(name, type)) ?? 0) - 1);
      remove(type, listener, options);
    }) as typeof target.removeEventListener;
    restore.push(() => {
      target.addEventListener = add;
      target.removeEventListener = remove;
    });
  }
  return {
    /** Listener types still attached (added more often than removed), ignoring the ones in `except`. */
    leftover(except: readonly string[] = []) {
      return [...live.entries()].filter(([name, count]) => count > 0 && !except.some((type) => name.endsWith(`:${type}`))).map(([name]) => name);
    },
    restore: () => restore.forEach((undo) => undo()),
  };
}
