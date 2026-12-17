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

// Key presses and pointer input the way a person makes them, with the browser's default actions a synthetic event
// never gets: Enter clicks a button or link, Space clicks a button (never a link) when its keyup lands where its
// keydown did, Tab moves focus along rendered elements with one stop per radio group, arrows move a native radio
// group. Pointer helpers send the pointer, mouse, focus and click sequence. Works in jsdom and in a real browser.

import { canFocus, tabbables } from '../core/kernel/dom.ts';
import { isRTL } from '../core/kernel/env.ts';

/** Wraps each step, so a React test can pass `(step) => act(step)`. */
export type StepRunner = (step: () => Promise<void>) => Promise<void>;
export const runDirect: StepRunner = (step) => step();

const CODES: Record<string, string> = {
  Enter: 'Enter',
  ' ': 'Space',
  Escape: 'Escape',
  Tab: 'Tab',
  ArrowUp: 'ArrowUp',
  ArrowDown: 'ArrowDown',
  ArrowLeft: 'ArrowLeft',
  ArrowRight: 'ArrowRight',
  Home: 'Home',
  End: 'End',
};

const frame = () =>
  new Promise<void>((resolve) => {
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => resolve());
    else setTimeout(resolve, 16);
  });

/** Waits for microtasks, a timer turn and two animation frames: long enough for a render, a bind and a focus move. */
export async function settle(run: StepRunner = runDirect): Promise<void> {
  await run(async () => {
    await Promise.resolve();
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    await frame();
    await frame();
  });
}

/** Whether an element is rendered: `checkVisibility` where the browser has it, else no `display: none` or hidden up the tree. */
function rendered(el: Element): boolean {
  const check = (el as Element & { checkVisibility?: (options?: object) => boolean }).checkVisibility;
  if (typeof check === 'function') return check.call(el, { visibilityProperty: true });
  const view = el.ownerDocument.defaultView;
  for (let node: Element | null = el; node; node = node.parentElement) {
    const style = view?.getComputedStyle?.(node);
    if (style && (style.display === 'none' || (node === el && style.visibility === 'hidden'))) return false;
  }
  return true;
}

const radioGroupOf = (radio: HTMLInputElement): HTMLInputElement[] => {
  if (!radio.name) return [radio];
  const scope: ParentNode = radio.form ?? radio.ownerDocument;
  return [...scope.querySelectorAll<HTMLInputElement>('input[type="radio"]')].filter(
    (other) => other.name === radio.name && other.form === radio.form,
  );
};

/** The Tab order a browser walks: rendered, focusable, and one stop per radio group (the checked radio, else the end Tab enters from). */
function tabOrder(doc: Document, backward: boolean): HTMLElement[] {
  const all = tabbables(doc.body).filter(rendered);
  const seen = new Set<string>();
  const order: HTMLElement[] = [];
  for (const el of all) {
    if (!(el instanceof HTMLInputElement) || el.type !== 'radio' || !el.name) {
      order.push(el);
      continue;
    }
    const group = radioGroupOf(el).filter((radio) => all.includes(radio));
    const id = `${el.form ? 'form' : 'doc'}:${el.name}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const checked = group.find((radio) => radio.checked);
    // The group sits at its first radio's place in the order.
    order.push(checked ?? (backward ? (group.at(-1) as HTMLInputElement) : (group[0] as HTMLInputElement)));
  }
  return order;
}

/** Where focus was last, so Tab after the focused element was removed starts from its old place, as a browser does. */
interface FocusPlace {
  el: Element;
  parent: Element | null;
  next: Element | null;
}
const places = new WeakMap<Document, FocusPlace>();
const tracked = new WeakSet<Document>();
function remember(doc: Document, el: Element | null) {
  if (!el || el === doc.body || el === doc.documentElement) return;
  places.set(doc, { el, parent: el.parentElement, next: el.nextElementSibling });
}
function track(doc: Document) {
  if (tracked.has(doc)) return;
  tracked.add(doc);
  doc.addEventListener('focusin', (event) => remember(doc, event.target as Element), true);
}

// The browser moves focus after the keydown handlers ran, from wherever focus is then (a menu that closed on Tab has
// already sent it back to its trigger). An element outside the Tab order, or one removed from the page, moves to its
// neighbor in page order.
function moveTab(doc: Document, backward: boolean) {
  const order = tabOrder(doc, backward);
  const active = doc.activeElement && doc.activeElement !== doc.body ? doc.activeElement : null;
  const at = active ? order.indexOf(active as HTMLElement) : -1;
  let next: HTMLElement | undefined;
  if (at !== -1) {
    next = order[backward ? at - 1 : at + 1];
  } else {
    // The start point in page order: after the focused element (it is outside the Tab order), or where the removed
    // focused element was (before its old next sibling, else at the end of its old parent).
    let after: ((el: Element) => boolean) | null = null;
    const place = places.get(doc);
    // A blurred element still in the page stays the start point, as in a browser.
    const anchor = active ?? (place?.el.isConnected ? place.el : null);
    if (anchor) {
      after = (el) => el !== anchor && (anchor.compareDocumentPosition(el) & 4) !== 0;
    } else {
      if (place && !place.el.isConnected) {
        const { next: sibling, parent } = place;
        if (sibling?.isConnected) after = (el) => el === sibling || (sibling.compareDocumentPosition(el) & 4) !== 0;
        else if (parent?.isConnected) after = (el) => (parent.compareDocumentPosition(el) & 4) !== 0 && !parent.contains(el);
      }
    }
    if (!after) next = backward ? order.at(-1) : order[0];
    else if (backward) next = order.filter((el) => !after(el) && el !== anchor).at(-1);
    else next = order.find(after);
  }
  if (next && canFocus(next)) next.focus();
}

// Enter clicks only buttons, links and summary; a checkbox or radio takes Space alone.
function activatesOnEnter(el: Element): boolean {
  if (el.matches('button, a[href], summary')) return true;
  return el instanceof HTMLInputElement && ['button', 'submit', 'reset', 'image'].includes(el.type);
}

// Space clicks buttons, checkboxes, radios and summary, never a link (the page scrolls instead).
function activatesOnSpace(el: Element): boolean {
  if (el.matches('button, summary')) return true;
  return el instanceof HTMLInputElement && ['button', 'submit', 'reset', 'image', 'checkbox', 'radio'].includes(el.type);
}

const ARROW_STEP: Record<string, 1 | -1> = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 };

/** Arrows in a native radio group move focus and the check to the next enabled radio, wrapping, as browsers do. */
function moveRadio(radio: HTMLInputElement, key: string) {
  const step = ARROW_STEP[key];
  if (!step) return;
  const horizontal = key === 'ArrowLeft' || key === 'ArrowRight';
  const delta = horizontal && isRTL(radio) ? -step : step;
  const group = radioGroupOf(radio).filter((other) => !other.disabled && rendered(other));
  const at = group.indexOf(radio);
  if (at === -1 || group.length < 2) return;
  const next = group[(at + delta + group.length) % group.length] as HTMLInputElement;
  next.focus();
  next.click(); // Browsers check the radio with a click, which fires input and change.
}

const MODIFIER = /^(Shift|Control|Meta|Alt)\+(.+)$/;
const MODIFIER_FLAGS = { Shift: 'shiftKey', Control: 'ctrlKey', Meta: 'metaKey', Alt: 'altKey' } as const;

/**
 * Presses a key on the focused element: keydown, the browser's default action unless prevented, keyup on whatever
 * holds focus then, then `settle`. Prefixes hold modifiers, in any order: `Shift+Tab`, `Control+Home`,
 * `Meta+Shift+z`, `Alt+ArrowDown`.
 */
export async function press(doc: Document, combo: string, run: StepRunner = runDirect): Promise<void> {
  track(doc);
  const held = { shiftKey: false, ctrlKey: false, metaKey: false, altKey: false };
  let key = combo;
  for (let match = MODIFIER.exec(key); match; match = MODIFIER.exec(key)) {
    held[MODIFIER_FLAGS[match[1] as keyof typeof MODIFIER_FLAGS]] = true;
    key = match[2] as string;
  }
  const shiftKey = held.shiftKey;
  const target = (doc.activeElement as HTMLElement | null) ?? doc.body;
  remember(doc, target);
  const KeyboardEventCtor = doc.defaultView?.KeyboardEvent ?? KeyboardEvent;
  const init: KeyboardEventInit = {
    key,
    code: CODES[key] ?? (key.length === 1 ? `Key${key.toUpperCase()}` : key),
    bubbles: true,
    cancelable: true,
    composed: true,
    ...held,
  };
  const plain = !held.ctrlKey && !held.metaKey && !held.altKey;
  const down = new KeyboardEventCtor('keydown', init);
  // The keydown runs in its own step: React flushes a discrete update before the browser's default action, so a
  // menu that closed on Tab is gone before focus moves on.
  await run(async () => {
    target.dispatchEvent(down);
  });
  await run(async () => {
    if (!down.defaultPrevented) {
      if (key === 'Enter' && activatesOnEnter(target)) target.click();
      if (key === 'Tab') moveTab(doc, shiftKey);
      if (plain && !shiftKey && target instanceof HTMLInputElement && target.type === 'radio' && key in ARROW_STEP) moveRadio(target, key);
    }
    const up = new KeyboardEventCtor('keyup', init);
    const upTarget = (doc.activeElement as HTMLElement | null) ?? target;
    upTarget.dispatchEvent(up);
    // A button clicks on the Space keyup only when the keyup reaches the element its keydown pressed.
    if (key === ' ' && !down.defaultPrevented && !up.defaultPrevented && upTarget === target && activatesOnSpace(target)) target.click();
  });
  await settle(run);
}

/** Which device a pointer helper acts as. Touch sends its compatibility mouse events after `pointerup`, as browsers do. */
export type PointerKind = 'mouse' | 'touch' | 'pen';

export interface PointerInit {
  type?: PointerKind;
  /** Client coordinates; defaults to the target's center. */
  at?: { x: number; y: number };
  /** 0 primary (default), 1 middle, 2 secondary. */
  button?: number;
  shiftKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  /** The pointer's id; defaults to 1. */
  pointerId?: number;
}

const BUTTONS: Record<number, number> = { 0: 1, 1: 4, 2: 2 };

function centerOf(target: Element): { x: number; y: number } {
  const rect = target.getBoundingClientRect();
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
}

function fire(target: Element, type: string, init: PointerInit, at: { x: number; y: number }, extra: { buttons?: number; detail?: number } = {}): Event {
  const view = target.ownerDocument.defaultView;
  const bubbles = !type.endsWith('enter') && !type.endsWith('leave');
  const base: MouseEventInit = {
    bubbles,
    cancelable: type !== 'pointerenter' && type !== 'pointerleave' && type !== 'mouseenter' && type !== 'mouseleave' && type !== 'pointercancel',
    composed: true,
    clientX: at.x,
    clientY: at.y,
    screenX: at.x,
    screenY: at.y,
    button: type.endsWith('move') || type.endsWith('over') || type.endsWith('enter') || type.endsWith('out') || type.endsWith('leave') ? -1 : (init.button ?? 0),
    buttons: extra.buttons ?? 0,
    detail: extra.detail ?? 0,
    shiftKey: !!init.shiftKey,
    ctrlKey: !!init.ctrlKey,
    metaKey: !!init.metaKey,
    altKey: !!init.altKey,
  };
  let event: Event;
  if (type.startsWith('pointer')) {
    const PointerCtor = (view as (Window & { PointerEvent?: typeof PointerEvent }) | null)?.PointerEvent;
    const pointerInit = { ...base, pointerId: init.pointerId ?? 1, pointerType: init.type ?? 'mouse', isPrimary: true, width: 1, height: 1, pressure: extra.buttons ? 0.5 : 0 };
    if (PointerCtor) {
      event = new PointerCtor(type, pointerInit);
    } else {
      // jsdom without PointerEvent: a MouseEvent that carries the pointer fields.
      const MouseCtor = view?.MouseEvent ?? MouseEvent;
      event = new MouseCtor(type, base);
      for (const [name, value] of Object.entries({ pointerId: pointerInit.pointerId, pointerType: pointerInit.pointerType, isPrimary: true, width: 1, height: 1, pressure: pointerInit.pressure })) {
        Object.defineProperty(event, name, { value });
      }
    }
  } else {
    const MouseCtor = view?.MouseEvent ?? MouseEvent;
    event = new MouseCtor(type, base);
  }
  target.dispatchEvent(event);
  return event;
}

/** The focus a press gives: the nearest focusable ancestor, else focus leaves to the page (a mousedown's default action). */
function focusFromPress(target: Element) {
  const doc = target.ownerDocument;
  for (let node: Element | null = target; node; node = node.parentElement) {
    if (canFocus(node)) {
      if (doc.activeElement !== node) node.focus();
      return;
    }
  }
  const active = doc.activeElement as HTMLElement | null;
  if (active && active !== doc.body) active.blur();
}

/** Presses and releases a pointer on an element: pointerdown, mousedown, focus, pointerup, mouseup, click, then `settle`. */
export async function pointer(target: Element, init: PointerInit = {}, run: StepRunner = runDirect): Promise<void> {
  const at = init.at ?? centerOf(target);
  const buttons = BUTTONS[init.button ?? 0] ?? 1;
  const touch = init.type === 'touch';
  await run(async () => {
    const down = fire(target, 'pointerdown', init, at, { buttons });
    // A canceled pointerdown suppresses the compatibility mouse events, not the click.
    const compat = !down.defaultPrevented;
    let mouseDown: Event | null = null;
    if (compat && !touch) mouseDown = fire(target, 'mousedown', init, at, { buttons, detail: 1 });
    if (!touch && (!mouseDown || !mouseDown.defaultPrevented) && compat) focusFromPress(target);
    fire(target, 'pointerup', init, at);
    if (compat && touch) {
      const touchDown = fire(target, 'mousedown', init, at, { buttons, detail: 1 });
      if (!touchDown.defaultPrevented) focusFromPress(target);
    }
    if (compat) fire(target, 'mouseup', init, at, { detail: 1 });
    if ((init.button ?? 0) === 0) fire(target, 'click', init, at, { detail: 1 });
    else if (init.button === 2) fire(target, 'contextmenu', init, at, { detail: 1 });
  });
  await settle(run);
}

/** Moves a mouse or pen onto an element: pointerover, pointerenter, mouseover, mouseenter, pointermove, mousemove. */
export async function hover(target: Element, init: PointerInit = {}, run: StepRunner = runDirect): Promise<void> {
  const at = init.at ?? centerOf(target);
  await run(async () => {
    fire(target, 'pointerover', init, at);
    fire(target, 'pointerenter', init, at);
    if (init.type !== 'touch') {
      fire(target, 'mouseover', init, at);
      fire(target, 'mouseenter', init, at);
    }
    fire(target, 'pointermove', init, at);
    if (init.type !== 'touch') fire(target, 'mousemove', init, at);
  });
  await settle(run);
}

/** Moves the pointer off an element: pointerout, pointerleave, mouseout, mouseleave. */
export async function leave(target: Element, init: PointerInit = {}, run: StepRunner = runDirect): Promise<void> {
  const at = init.at ?? centerOf(target);
  await run(async () => {
    fire(target, 'pointerout', init, at);
    fire(target, 'pointerleave', init, at);
    if (init.type !== 'touch') {
      fire(target, 'mouseout', init, at);
      fire(target, 'mouseleave', init, at);
    }
  });
  await settle(run);
}

export interface DragInit extends PointerInit {
  /** Waits this many milliseconds after pointerdown, for a touch hold that starts a drag. */
  hold?: number;
  /** Sends a click after the release, as a browser does when down and up land on one element. Defaults to false. */
  click?: boolean;
}

/**
 * Drags from an element along client points: pointerdown at the first point (the target's center when `path` is
 * empty), one pointermove per point with a frame between, then pointerup at the last point. Moves go to the element
 * under the point when the page can tell (`elementFromPoint`), else to the target; both bubble to the window.
 */
export async function drag(target: Element, path: readonly { x: number; y: number }[], init: DragInit = {}, run: StepRunner = runDirect): Promise<void> {
  const doc = target.ownerDocument;
  const start = path[0] ?? init.at ?? centerOf(target);
  const buttons = BUTTONS[init.button ?? 0] ?? 1;
  const under = (point: { x: number; y: number }) => {
    if (init.type === 'touch') return target; // Touch keeps its implicit capture on the pressed element.
    const found = typeof doc.elementFromPoint === 'function' ? doc.elementFromPoint(point.x, point.y) : null;
    return found ?? target;
  };
  await run(async () => {
    const down = fire(target, 'pointerdown', init, start, { buttons });
    if (!down.defaultPrevented && init.type !== 'touch') {
      const mouseDown = fire(target, 'mousedown', init, start, { buttons, detail: 1 });
      if (!mouseDown.defaultPrevented) focusFromPress(target);
    }
  });
  if (init.hold) await run(() => new Promise<void>((resolve) => setTimeout(resolve, init.hold)));
  let last = start;
  for (const point of path.slice(1)) {
    last = point;
    await run(async () => {
      const at = under(point);
      fire(at, 'pointermove', init, point, { buttons });
      if (init.type !== 'touch') fire(at, 'mousemove', init, point, { buttons });
      await frame();
    });
  }
  await run(async () => {
    const end = under(last);
    fire(end, 'pointerup', init, last);
    if (init.type !== 'touch') fire(end, 'mouseup', init, last, { detail: 1 });
    if (init.click) fire(end, 'click', init, last, { detail: 1 });
  });
  await settle(run);
}

/** Starts a press and lets the browser take it back (a scroll or a system gesture): pointerdown, then pointercancel, no click. */
export async function pointerCancel(target: Element, init: PointerInit = {}, run: StepRunner = runDirect): Promise<void> {
  const at = init.at ?? centerOf(target);
  await run(async () => {
    fire(target, 'pointerdown', init, at, { buttons: BUTTONS[init.button ?? 0] ?? 1 });
    fire(target, 'pointercancel', init, at);
  });
  await settle(run);
}
