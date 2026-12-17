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

import { canFocus, focusElement, isInertOrHidden } from '../kernel/dom.ts';
import { createOrder } from '../kernel/elements.ts';

/** An item of a collection whose focus is kept, as the callbacks see it. */
export interface RecoveryItem<P = unknown> {
  key: string;
  props: P;
}

/** Why the item that held focus can't keep it. */
export type LostReason = 'removed' | 'disabled' | 'hidden' | 'inert';

/** An item that lost focus: its key, the props of its last render, its element and why. */
export interface LostFocus<P = unknown> extends RecoveryItem<P> {
  el: HTMLElement;
  reason: LostReason;
}

export interface FocusRecoveryOptions<P = unknown> {
  /**
   * Picks the element to focus instead. `nearest()` is the default pick (next sibling, else previous, else parent,
   * else `container`). Return `null` to leave focus alone, `undefined` for the default.
   */
  fallback?: (lost: LostFocus<P>, nearest: () => HTMLElement | null) => HTMLElement | null | undefined;
  /** The last resort when no item can take focus: the list, the section or the page heading. Made focusable with `tabindex="-1"` until it blurs. */
  container?: () => HTMLElement | null | undefined;
  /** Whether an item may take recovered focus. Defaults to `canFocus(el)` (connected, enabled, not inert or hidden). */
  canTake?: (item: RecoveryItem<P> & { el: HTMLElement }) => boolean;
  /** Whether focus follows the same key when it renders again by the next task (a card moved to another column). Defaults to true. */
  follow?: boolean;
  /** Whether an item that turns disabled, `hidden`, inert or `display: none` while it holds focus counts as lost. Defaults to true. */
  watch?: boolean;
  /**
   * Names the control focus was on inside the lost item, so it lands on the same control in the new one (the Done
   * button of the next row, not the row). Defaults to the element's `data-sdk-part`.
   */
  partOf?: (el: HTMLElement) => string | null;
  /** Hears each recovery, with the element that took focus. */
  onRecover?: (target: HTMLElement, lost: LostFocus<P>) => void;
}

export interface FocusRecovery<P = unknown> {
  /** Joins an item. Call it from the item's `bind` and return its cleanup. */
  bind(el: HTMLElement, item: RecoveryItem<P>): () => void;
  /** The key of the item that holds focus now, or null. */
  holder(): string | null;
  /** Checks the holder at once, after a change the watcher can't see (a class that hides it by a media query). */
  check(): void;
  /** The element the default rule picks for a bound key: next sibling, else previous, else parent, else `container`. */
  nearest(key: string): HTMLElement | null;
}

type Entry<P> = { key: string; el: HTMLElement; item: RecoveryItem<P> };

/** Where a lost item sat when it lost focus, so the pick can run after it left the page. */
interface Snapshot<P> {
  lost: Entry<P>;
  reason: LostReason;
  list: Entry<P>[];
  parents: Map<Entry<P>, Entry<P> | null>;
  part: string | null;
}

const byPage = (a: { el: Element }, b: { el: Element }) => {
  if (a.el === b.el) return 0;
  const position = a.el.compareDocumentPosition(b.el);
  return position & 4 ? -1 : position & 2 ? 1 : 0;
};

const WATCHED = ['disabled', 'hidden', 'inert', 'aria-hidden', 'style', 'class'];

/** Whether an element is displayed: `checkVisibility` where the browser has it, else no `display: none` up the tree. */
function displayed(el: Element): boolean {
  const check = (el as Element & { checkVisibility?: (options?: object) => boolean }).checkVisibility;
  if (typeof check === 'function') return check.call(el, { visibilityProperty: true });
  const view = el.ownerDocument.defaultView;
  for (let node: Element | null = el; node; node = node.parentElement) {
    const style = view?.getComputedStyle?.(node);
    if (style && (style.display === 'none' || style.visibility === 'hidden')) return false;
  }
  return true;
}

/** Why an element can't hold focus now, or null when it can. Pure reads, so a test or a watcher may call it. */
export function lostReason(el: Element): LostReason | null {
  if (!el.isConnected) return 'removed';
  if (el.matches(':disabled')) return 'disabled';
  for (let node: Element | null = el; node; node = node.parentElement) {
    if ((node as HTMLElement).inert === true || node.hasAttribute('inert')) return 'inert';
  }
  if (isInertOrHidden(el) || !displayed(el)) return 'hidden';
  return null;
}

/** Focuses an element; one that takes no focus by itself gets `tabindex="-1"` until it blurs (a heading, a list). */
export function focusTemporarily(el: HTMLElement): boolean {
  const focusable: boolean = canFocus(el);
  if (focusable) return focusElement(el);
  if (el.hasAttribute('tabindex') || !el.isConnected) return false;
  el.setAttribute('tabindex', '-1');
  el.addEventListener('blur', () => el.removeAttribute('tabindex'), { once: true });
  return focusElement(el);
}

/**
 * Keeps focus in a collection when the item holding it can't keep it: removed, disabled, `hidden`, inert or no
 * longer displayed. Focus goes to the next sibling, else the previous one, else the parent item, else `container`,
 * with no callback to write; it follows the same key if that renders again by the next task, lands on the same
 * control inside the new item, and never takes focus back from something that took it meanwhile (a dialog).
 * Nested items work: focus belongs to the innermost bound item around it.
 */
export function createFocusRecovery<P = unknown>(
  context: { onDestroy(cleanup: () => void): void },
  options: FocusRecoveryOptions<P> = {},
): FocusRecovery<P> {
  const order = createOrder<Entry<P>>();
  const byEl = new Map<Element, Entry<P>>();
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const follow = options.follow ?? true;
  const watch = options.watch ?? true;
  const partOf = options.partOf ?? ((el: HTMLElement) => el.getAttribute('data-sdk-part'));

  let holder: Entry<P> | null = null;
  let focused: HTMLElement | null = null;
  let observer: MutationObserver | null = null;
  let pending: Snapshot<P> | null = null;
  let destroyed = false;
  // Where the holder sat in page order when it took focus, for a holder that leaves the page before its unbind.
  let holderIndex = -1;

  const isBound = (entry: Entry<P>) => byEl.get(entry.el) === entry;
  const canTake = (entry: Entry<P>) =>
    (options.canTake ? options.canTake({ ...entry.item, el: entry.el }) : canFocus(entry.el)) && lostReason(entry.el) === null;

  function innermost(node: Node | null): Entry<P> | null {
    for (let el = node instanceof Element ? node : (node?.parentElement ?? null); el; el = el.parentElement) {
      const entry = byEl.get(el);
      if (entry) return entry;
    }
    return null;
  }

  function stopWatching() {
    observer?.disconnect();
    observer = null;
  }

  function setHolder(entry: Entry<P> | null, target: HTMLElement | null) {
    holder = entry;
    focused = target;
    holderIndex = entry ? order.list().indexOf(entry) : -1;
    if (!entry || !watch || typeof MutationObserver === 'undefined') return stopWatching();
    if (observer) return;
    observer = new MutationObserver(() => check());
    observer.observe(entry.el.ownerDocument.body, { attributes: true, attributeFilter: WATCHED, subtree: true });
  }

  /**
   * The entries in page order. A lost element already out of the page has no page position (a DOM-scanned list
   * removes it before its unbind), so it goes back at the index it held when it took focus.
   */
  function pageOrder(lost: Entry<P>): Entry<P>[] {
    if (lost.el.isConnected) return [...order.list()];
    const list = order.list().filter((entry) => entry !== lost && entry.el.isConnected).sort(byPage);
    list.splice(Math.min(Math.max(holderIndex, 0), list.length), 0, lost);
    return list;
  }

  function snapshot(lost: Entry<P>, reason: LostReason): Snapshot<P> {
    const list = pageOrder(lost);
    const parents = new Map<Entry<P>, Entry<P> | null>();
    for (const entry of list) parents.set(entry, innermost(entry.el.parentElement));
    const inner = focused && focused !== lost.el && lost.el.contains(focused) ? partOf(focused) : null;
    return { lost, reason, list, parents, part: inner };
  }

  /** The default pick for a snapshot: siblings after, siblings before, then the parent, climbing while parents left too. */
  function pick(shot: Snapshot<P>): HTMLElement | null {
    const alive = (entry: Entry<P>) =>
      entry !== shot.lost && isBound(entry) && !shot.lost.el.contains(entry.el) && canTake(entry);
    let current: Entry<P> | null = shot.lost;
    while (current) {
      const parent: Entry<P> | null = shot.parents.get(current) ?? null;
      const siblings = shot.list.filter((entry) => (shot.parents.get(entry) ?? null) === parent);
      const at = siblings.indexOf(current);
      const next = siblings.slice(at + 1).find(alive) ?? siblings.slice(0, Math.max(at, 0)).reverse().find(alive);
      if (next) return next.el;
      if (parent && alive(parent)) return parent.el;
      current = parent;
    }
    const container = options.container?.();
    return container?.isConnected ? container : null;
  }

  /** The same control inside the item that takes focus, when the lost focus sat on a named control. */
  function samePart(target: HTMLElement, part: string | null): HTMLElement {
    if (!part) return target;
    const match = [...target.querySelectorAll<HTMLElement>('*')].find((el) => partOf(el) === part && canFocus(el));
    return match ?? target;
  }

  function resolve(shot: Snapshot<P>) {
    if (destroyed || pending !== shot) return;
    pending = null;
    const doc = shot.lost.el.ownerDocument;
    const active = doc.activeElement as HTMLElement | null;
    const taken = active && active !== doc.body && !shot.lost.el.contains(active) && lostReason(active) === null;
    if (taken) return;
    // The same element joined again and still holds focus (a framework re-ran its ref): nothing was lost.
    if (byEl.has(shot.lost.el) && lostReason(shot.lost.el) === null && active && shot.lost.el.contains(active)) return;
    const again = follow
      ? order.list().find((entry) => entry.key === shot.lost.key && entry.el !== shot.lost.el && canTake(entry))
      : undefined;
    const lost: LostFocus<P> = { ...shot.lost.item, key: shot.lost.key, el: shot.lost.el, reason: shot.reason };
    let target: HTMLElement | null | undefined = again?.el;
    if (!target) {
      const chosen = options.fallback?.(lost, () => pick(shot));
      if (chosen === null) return;
      target = chosen ?? pick(shot);
    }
    if (!target) return;
    const final = again ? target : samePart(target, shot.part);
    if (focusTemporarily(final)) options.onRecover?.(final, lost);
  }

  function lose(lost: Entry<P>, reason: LostReason) {
    if (destroyed || pending?.lost === lost) return;
    const shot = snapshot(lost, reason);
    pending = shot;
    if (holder === lost) setHolder(null, null);
    // A task, not a microtask: a framework that re-renders the key elsewhere has bound it by then.
    const timer = setTimeout(() => {
      timers.delete(timer);
      resolve(shot);
    });
    timers.add(timer);
  }

  function check() {
    if (destroyed || !holder) return;
    const current = holder;
    const reason = lostReason(current.el);
    if (reason) return lose(current, reason);
    // A control inside the item turned unusable: the item itself takes focus back when it can.
    if (focused && focused !== current.el && current.el.contains(focused) && lostReason(focused)) {
      const doc = current.el.ownerDocument;
      if (canTake(current)) {
        focused = null;
        if (doc.activeElement === doc.body || doc.activeElement === null || lostReason(doc.activeElement)) focusTemporarily(current.el);
      }
    }
  }

  context.onDestroy(() => {
    destroyed = true;
    pending = null;
    stopWatching();
    for (const timer of timers) clearTimeout(timer);
    timers.clear();
  });

  return {
    bind(el, item) {
      const entry: Entry<P> = { key: item.key, el, item };
      const leave = order.add(entry);
      byEl.set(el, entry);
      const doc = el.ownerDocument;
      const onFocusIn = (event: FocusEvent) => {
        if (innermost(event.target as Node) === entry) setHolder(entry, event.target as HTMLElement);
      };
      const onFocusOut = () =>
        queueMicrotask(() => {
          if (holder !== entry || destroyed) return;
          const active = doc.activeElement;
          if (active && active !== doc.body && el.contains(active)) return;
          // Focus fell to the page from an item that can't keep it (Chrome blurs a disabled button a frame later).
          const reason = lostReason(el);
          if (reason && (!active || active === doc.body)) return lose(entry, reason);
          setHolder(null, null);
        });
      el.addEventListener('focusin', onFocusIn);
      el.addEventListener('focusout', onFocusOut);
      if (el.contains(doc.activeElement) && innermost(doc.activeElement) === entry) setHolder(entry, doc.activeElement as HTMLElement);
      return () => {
        el.removeEventListener('focusin', onFocusIn);
        el.removeEventListener('focusout', onFocusOut);
        const active = doc.activeElement;
        const fell = !active || active === doc.body;
        const inside = !!holder && (holder === entry || el.contains(holder.el));
        const held = (active !== null && active !== doc.body && el.contains(active)) || (inside && fell);
        if (held && holder && inside) lose(holder, 'removed');
        else if (held) lose(entry, 'removed');
        byEl.delete(el);
        leave();
      };
    },
    holder: () => holder?.key ?? null,
    check,
    nearest(key) {
      const entry = order.list().find((candidate) => candidate.key === key);
      return entry ? pick(snapshot(entry, 'removed')) : null;
    },
  };
}
