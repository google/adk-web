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

import { canFocus, focusElement, tabbables } from '../kernel/dom.ts';
import { withFocusRestore } from '../kernel/inputSource.ts';
import { layerTriggerOf } from './layers.ts';

/** The attribute a trigger may carry so focus finds it again after a re-render replaced its element. */
export const SDK_RETURN_ATTR = 'data-sdk-return';

export interface FocusReturnOptions {
  /** The element to focus when the trigger and its stand-ins are gone. */
  fallback?: () => HTMLElement | null | undefined;
}

/** The closing layer for `restore`: its element, or a test for nodes inside its tree (nested layers portaled elsewhere). */
export type FocusWithin = Element | ((node: Node) => boolean) | null;

export interface FocusReturn {
  /**
   * Records where focus should go back to: `from`, else the focused element. Call it as the layer opens. With
   * `exclude` (the layer), an element inside it is refused and the earlier capture stays: a layer that focused itself
   * during the commit never records its own element.
   */
  capture(from?: Element | null, options?: { exclude?: FocusWithin }): void;
  /**
   * Puts focus back. Skips (returns false) when focus already moved somewhere the person chose, outside `within`
   * (the closing layer). When the recorded trigger left the page, it tries, in order: the element that now has its
   * `id`, the element with its `data-sdk-return` value, the trigger of the layer it sat in (a menu row that left with
   * its menu stands for the menu's trigger), `fallback()` (the author's pick), the same control in the item now at
   * the trigger's place when a removal took its row, `defaultTarget()`, then the nearest focusable ancestor
   * that is still in the page. With nothing recorded (focus was on the page body as it opened), it uses `fallback()`,
   * else `defaultTarget()`.
   */
  restore(options?: { within?: FocusWithin; fallback?: () => HTMLElement | null | undefined; defaultTarget?: () => HTMLElement | null | undefined }): boolean;
  /** The element focus would return to now, without moving it. A `fallback` passed to `restore` wins over the option. */
  target(): HTMLElement | null;
  clear(): void;
}

const holds = (within: Exclude<FocusWithin, null>, node: Node) => (typeof within === 'function' ? within(node) : within.contains(node));

/** A row-like item that a confirmed removal takes away with the trigger inside it. */
const ITEM = 'tr, [role="row"], li, [role="listitem"]';
const FOCUSABLE = 'a[href], button, input, select, textarea, summary, [tabindex]';

/** Where a trigger sat in its list: the item, the list, the item's index there, the trigger's index in the item. */
interface Place {
  item: Element;
  list: Element;
  index: number;
  slot: number;
}

const placeOf = (el: Element | null): Place | null => {
  const item = el?.closest(ITEM);
  const list = item?.parentElement;
  if (!el || !item || !list) return null;
  return { item, list, index: [...list.children].indexOf(item), slot: [...item.querySelectorAll(FOCUSABLE)].indexOf(el) };
};

/**
 * After a removal took the trigger's item away: the same control in the item now at its
 * place, else in the item before it (the last row went). Null while the item is still in the page.
 */
const neighborOf = (place: Place | null): HTMLElement | null => {
  if (!place || place.item.isConnected || !place.list.isConnected) return null;
  const next = place.list.children[place.index] ?? place.list.children[place.index - 1];
  if (!next) return null;
  const controls = [...next.querySelectorAll<HTMLElement>(FOCUSABLE)];
  const same = controls[place.slot];
  if (canFocus(same)) return same;
  if (canFocus(next)) return next;
  return controls.find((c) => canFocus(c)) ?? null;
};

/**
 * The last resort, never the page: the nearest ancestor still in the page that takes focus itself, else its first Tab
 * stop (the list's empty state action after its last row went).
 */
const regionOf = (ancestors: readonly HTMLElement[]): HTMLElement | null => {
  for (const ancestor of ancestors) {
    if (!ancestor.isConnected) continue;
    if (canFocus(ancestor)) return ancestor;
    const first = tabbables(ancestor)[0];
    if (first) return first;
  }
  return null;
};

interface Captured {
  el: HTMLElement;
  id: string;
  returnKey: string | null;
  ancestors: HTMLElement[];
  /** The trigger of the layer the element sat in when recorded (read again at restore while the layer is bound). */
  layerTrigger: HTMLElement | null;
  /** Where the trigger (or its layer's trigger) sat in a list, for when a removal takes its item away. */
  place: Place | null;
}

/** Focus return that survives a removed trigger (a row re-rendered, a menu button that moved). */
export function createFocusReturn(options: FocusReturnOptions = {}): FocusReturn {
  let captured: Captured | null = null;

  const target = (fallbackNow?: () => HTMLElement | null | undefined, defaultNow?: () => HTMLElement | null | undefined): HTMLElement | null => {
    if (!captured) return null;
    const { el, id, returnKey, ancestors, layerTrigger, place } = captured;
    const doc = el.ownerDocument;
    if (canFocus(el)) return el;
    const byId = id ? doc.getElementById(id) : null;
    if (canFocus(byId)) return byId;
    if (returnKey !== null) {
      const byKey = [...doc.querySelectorAll<HTMLElement>(`[${SDK_RETURN_ATTR}]`)].find(
        (node) => node.getAttribute(SDK_RETURN_ATTR) === returnKey,
      );
      if (canFocus(byKey)) return byKey;
    }
    if (canFocus(layerTrigger)) return layerTrigger;
    // The author's pick wins over the neighbor row (review wave5-fixes V5F-05).
    const fallback = (fallbackNow ?? options.fallback)?.();
    if (canFocus(fallback)) return fallback;
    // Before the default: a confirm opened over a dialog would otherwise return to that dialog's panel, not the row.
    const neighbor = neighborOf(place);
    if (neighbor) return neighbor;
    const byDefault = defaultNow?.();
    if (canFocus(byDefault)) return byDefault;
    return regionOf(ancestors);
  };

  return {
    capture(from, { exclude } = {}) {
      const el = (from ?? (typeof document === 'undefined' ? null : document.activeElement)) as HTMLElement | null;
      if (el && exclude && holds(exclude, el)) return;
      if (!el || el === el.ownerDocument.body) {
        captured = null;
        return;
      }
      const layerTrigger = layerTriggerOf(el);
      // Nearest first; for an element inside a layer (a menu row), the ancestors of the layer's trigger lead, since the
      // layer leaves the page with it.
      const ancestors: HTMLElement[] = [];
      for (const start of layerTrigger ? [layerTrigger, el] : [el]) {
        for (let node = start.parentElement; node && node !== el.ownerDocument.body; node = node.parentElement) ancestors.push(node);
      }
      captured = { el, id: el.id, returnKey: el.getAttribute(SDK_RETURN_ATTR), ancestors, layerTrigger, place: placeOf(layerTrigger ?? el) };
    },
    restore({ within, fallback, defaultTarget } = {}) {
      if (!captured) {
        // Nothing was recorded (it opened from the page body): the fallback, when focus fell or is still inside.
        const pick = (fallback ?? options.fallback)?.() ?? defaultTarget?.();
        if (!canFocus(pick)) return false;
        const active = pick.ownerDocument.activeElement;
        const fell = !active || active === pick.ownerDocument.body || !active.isConnected;
        if (!fell && !(within && active && holds(within, active))) return false;
        return withFocusRestore(() => focusElement(pick));
      }
      const doc = captured.el.ownerDocument;
      const active = doc.activeElement;
      const fell = !active || active === doc.body || !active.isConnected;
      const inside = !!within && !!active && holds(within, active);
      if (!fell && !inside && within !== undefined) {
        // Focus moved on to something the person chose: this capture is spent, so the next open records its own
        // opener (review XG-15).
        captured = null;
        return false;
      }
      const next = target(fallback, defaultTarget);
      captured = null;
      return next ? withFocusRestore(() => focusElement(next)) : false;
    },
    target: () => target(),
    clear() {
      captured = null;
    },
  };
}
