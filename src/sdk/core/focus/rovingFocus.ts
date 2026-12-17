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

import { canFocus, focusElement } from '../kernel/dom.ts';
import { createOrder } from '../kernel/elements.ts';
import { isRTL } from '../kernel/env.ts';
import { isComposing } from '../kernel/events.ts';
import type { Store } from '../kernel/store.ts';
import { moveIndex, rovingStop, stepFor, type Orientation } from './collection.ts';
import { createFocusRecovery, lostReason, type FocusRecoveryOptions } from './focusRecovery.ts';
import { createTypeahead, isTypeaheadKey, labelOf, type Typeahead, type TypeaheadOptions } from './typeahead.ts';

/** An item of a roving group as its callbacks see it. `props` is undefined for a key that isn't rendered. */
export interface RovingItem<P = unknown> {
  key: string;
  props: P;
}

/** What `keydown` reports: where focus went, where it came from, whether Shift was held, and why. */
export interface RovingMove {
  key: string;
  from: string;
  shift: boolean;
  reason: 'list-navigation' | 'typeahead';
}

export interface RovingMoveContext<P = unknown> {
  from: RovingItem<P> & { el: HTMLElement };
  /** The items that can take focus now, in order. */
  items: readonly (RovingItem<P> & { el?: HTMLElement })[];
  rtl: boolean;
}

export interface RovingFocusOptions<S extends object, P = unknown> {
  /** The state key that holds the key of the item with the tab stop. Start it at `null`. */
  key: keyof S & string;
  /** Which arrows move: Up and Down (default), Left and Right, or `both`. */
  orientation?: () => Orientation;
  /** Whether moving past either end wraps. Defaults to false. */
  loop?: () => boolean;
  /**
   * Whether the item focused last keeps the stop (a toolbar) rather than the preferred one (tabs). Defaults to true.
   * With false, the focused item holds the stop while focus is in the group, and the stop goes back to the preferred
   * item when focus leaves. A function is read at each use, so it can change after creation.
   */
  remember?: boolean | (() => boolean);
  /** Whether an item can't be activated. Disabled items still take focus unless `skipDisabled` (the APG default for menus and listboxes). */
  disabled?: (item: RovingItem<P>) => boolean;
  /** Whether arrows and typeahead skip disabled items. Defaults to false. */
  skipDisabled?: () => boolean;
  /** Whether an item can take focus now (false for a row under a collapsed branch). Defaults to true. */
  focusable?: (item: RovingItem<P>) => boolean;
  /** Whether an item takes the stop before focus has been in the group (the selected tab). */
  preferred?: (item: RovingItem<P>) => boolean;
  /** Whether an item rendering before any item binds may hold the stop. Defaults to enabled, focusable items. */
  claims?: (state: S, item: RovingItem<P>) => boolean;
  /** Replaces the built-in keys: return the key to move to, or undefined to leave the press alone. */
  move?: (event: KeyboardEvent, context: RovingMoveContext<P>) => string | undefined;
  /**
   * Whether Alt chords reach `move` (Alt+ArrowDown to open a row's menu, Alt+Shift+Arrow to reorder). The built-in
   * arrows and typeahead still ignore them. Defaults to false: the group leaves every Alt chord alone.
   */
  altChords?: () => boolean;
  /**
   * How focus is kept when the focused item leaves (it runs on `createFocusRecovery`): `container` is the last resort
   * when no item is left, `watch` also counts an item that turns disabled or hidden while focused, `onRecover` hears it.
   */
  recovery?: Pick<FocusRecoveryOptions<P>, 'container' | 'watch' | 'onRecover'>;
  /**
   * The full key order, rendered or not, for a virtual list. Arrows, Home, End and typeahead walk it; a key with no
   * bound element goes to `reveal` (scroll it into the window), takes the stop at once, and gets focus when it binds.
   */
  order?: () => readonly string[];
  reveal?: (key: string) => void;
  /**
   * Typeahead on printable keys. `label` names items that aren't rendered; rendered ones read their text. Read at each
   * key press, like `claims`, `move`, `order` and `recovery` (except `recovery.watch`, read once), so a getter on the
   * options object can change them after creation.
   */
  typeahead?: boolean | (TypeaheadOptions & { label?: (key: string) => string });
  /** Runs once after items join or leave, after the stop settled. */
  onItemsChange?: () => void;
}

export interface RovingFocus<S extends object, P = unknown> {
  /** Joins an item element to the group. Call it from the item's `bind` and return its cleanup. */
  bind(el: HTMLElement, item: RovingItem<P>): () => void;
  /** The item's `tabindex`: `0` for the item with the stop, `-1` for the rest. Pure, so `attrs` may call it. */
  tabIndex(state: S, item: RovingItem<P>): 0 | -1;
  /** Handles a key pressed on an item. Returns the move, or undefined for a key that isn't the group's. */
  keydown(event: KeyboardEvent, el: HTMLElement): RovingMove | undefined;
  /** The bound items that can take focus now, in page order. */
  items(): (RovingItem<P> & { el: HTMLElement })[];
  /** Focuses an item, else the one with the stop, else the first. An unrendered key takes the stop and focus once it binds. */
  focus(key?: string): void;
  /** Moves the stop as if focus had landed on the item. */
  remember(key: string): void;
  /** Moves the stop to where the rules put it now. Runs by itself after joins, leaves and state changes. */
  check(): void;
  /** Whether a typeahead query is in progress, so a caller that handles Space knows it continues the query. */
  typeaheadActive(): boolean;
  /**
   * Focuses the item now at `fromIndex` among the items that can take focus (clamped to the last), for a group that
   * learns of a removal after focus already fell to the page (a DOM-scanned menu). Never takes focus from an element
   * that holds it. Returns whether focus moved.
   */
  recover(fromIndex: number): boolean;
}

type Entry<P> = { key: string; el: HTMLElement; item: RovingItem<P> };

/** How long a key move to an unrendered item keeps removal recovery away. */
const MOVE_WAIT_MS = 1000;

/**
 * One tab stop for a group of items, moved by the arrow keys, Home and End, with optional typeahead. The stop lives
 * in the store under `key`, so parts render it. Focus that falls to the page when the focused item is removed moves
 * to its neighbor, or follows the same key if it renders again by the next task.
 */
export function createRovingFocus<S extends object, P = unknown>(
  context: { store: Store<S>; onDestroy(cleanup: () => void): void },
  options: RovingFocusOptions<S, P>,
): RovingFocus<S, P> {
  const { store } = context;
  const stateKey = options.key;
  // Options are read where they are used, never copied at creation (review XF-06), so a binding that passes getters
  // (`useRovingFocus`) applies a changed option on its next use.
  const remembers = () => (typeof options.remember === 'function' ? options.remember() : (options.remember ?? true));
  const order = createOrder<Entry<P>>();
  const typeaheadOptions = (): TypeaheadOptions & { label?: (key: string) => string } =>
    typeof options.typeahead === 'object' ? options.typeahead : {};
  let typeaheadInstance: Typeahead | null = null;
  // Made on first use; its pause reads the latest `timeout`.
  const typeaheadOf = (): Typeahead | null => {
    if (!options.typeahead) return null;
    typeaheadInstance ??= createTypeahead({
      timeout: () => {
        const timeout = typeaheadOptions().timeout;
        return (typeof timeout === 'function' ? timeout() : timeout) ?? 0;
      },
    });
    return typeaheadInstance;
  };

  let remembered: string | null = null;
  let pending: { key: string; from: Element | null } | null = null;
  let queued = false;
  let joined = false;
  let claimed: string | null = null;
  // Keys `tabIndex` answered in this render pass: a key asked again means a new pass, so the claim starts over (XF-17).
  const claimSeen = new Set<string>();
  let destroyed = false;
  // A key move to an unrendered item is on its way; removal recovery must not take focus from it.
  let moving = false;

  const stopOf = () => (store.get()[stateKey] as string | null | undefined) ?? null;
  const setStop = (key: string | null) => {
    if (stopOf() !== key) store.set({ [stateKey]: key } as unknown as Partial<S>);
  };
  const isDisabled = (item: RovingItem<P>) => options.disabled?.(item) ?? false;
  const isFocusable = (item: RovingItem<P>) => options.focusable?.(item) ?? true;
  const isPreferred = (item: RovingItem<P>) => options.preferred?.(item) ?? false;
  const skipDisabled = () => options.skipDisabled?.() ?? false;
  const navigable = (item: RovingItem<P>) => isFocusable(item) && !(skipDisabled() && isDisabled(item));

  const bound = () => order.list();
  const recoveryOptions = () => options.recovery ?? {};
  const recovery = createFocusRecovery<P>(context, {
    follow: true,
    watch: recoveryOptions().watch ?? false,
    container: () => recoveryOptions().container?.() ?? null,
    canTake: (item) => navigable(item) && canFocus(item.el),
    fallback: () => (moving ? null : undefined),
    onRecover: (target, lost) => {
      const entry = bound().find((candidate) => candidate.el === target);
      if (entry) {
        if (remembers()) remembered = entry.key;
        setStop(entry.key);
      }
      recoveryOptions().onRecover?.(target, lost);
    },
  });
  // Bound entries by key, so a virtual list's full `order` walks in one lookup per key.
  const byKey = new Map<string, Entry<P>>();
  const entryOf = (key: string) => byKey.get(key);

  function check() {
    if (destroyed) return;
    const list = bound();
    if (!list.length) return;
    if (pending && !list.some((entry) => entry.key === pending?.key)) return;
    // Without `remember`, the item that holds focus keeps the stop while focus stays in the group (review XF-06); once
    // focus leaves, the stop goes back to the preferred item.
    const stop = rovingStop(
      list.map(({ item }) => ({ key: item.key, disabled: isDisabled(item), focusable: isFocusable(item), preferred: isPreferred(item) })),
      remembers() ? (remembered ?? stopOf()) : focusedKey(list),
    );
    if (stop !== null) setStop(stop);
  }

  function focusedKey(list: readonly Entry<P>[]): string | null {
    const active = list[0]?.el.ownerDocument.activeElement ?? null;
    if (!active) return null;
    return list.find(({ el }) => el === active || el.contains(active))?.key ?? null;
  }

  function focusPending() {
    if (!pending) return;
    const entry = entryOf(pending.key);
    if (!entry || !isFocusable(entry.item)) return;
    const active = entry.el.ownerDocument.activeElement;
    const untouched = active === pending.from || active === null || active === entry.el.ownerDocument.body;
    pending = null;
    moving = false;
    if (untouched) focusElement(entry.el);
  }

  function queue(joinedOrLeft: boolean) {
    joined ||= joinedOrLeft;
    if (queued) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      check();
      focusPending();
      if (joined) options.onItemsChange?.();
      joined = false;
    });
  }

  function moveTo(key: string, from: Element | null) {
    const mine = (pending = { key, from });
    moving = true;
    // A target that never renders (a virtualizer that refused) stops blocking recovery after a while.
    setTimeout(() => {
      if (pending === mine || pending === null) moving = false;
    }, MOVE_WAIT_MS);
    if (remembers()) remembered = key;
    setStop(key);
    options.reveal?.(key);
    queue(false);
  }

  context.onDestroy(
    store.subscribe((state, previous) => {
      const stop = state[stateKey] as string | null;
      if (stop === null && previous[stateKey] !== null) remembered = null;
      if (Object.is(stop, previous[stateKey]) && order.size()) queue(false);
    }),
  );
  context.onDestroy(() => {
    destroyed = true;
    typeaheadInstance?.reset();
  });

  /** The keys arrows walk: the full order for a virtual list, else the bound items that can take focus. */
  function walkable(): (RovingItem<P> & { el?: HTMLElement })[] {
    if (options.order) {
      return options.order()
        .map((key) => {
          const entry = entryOf(key);
          return entry ? { ...entry.item, el: entry.el } : { key, props: undefined as P };
        })
        .filter((item) => navigable(item));
    }
    return bound()
      .filter(({ item }) => navigable(item))
      .map(({ item, el }) => ({ key: item.key, props: item.props, el }));
  }

  const labelFor = (item: RovingItem<P> & { el?: HTMLElement }) =>
    item.el ? labelOf(item.el) : (typeaheadOptions().label?.(item.key) ?? '');

  function go(target: string, from: HTMLElement) {
    const entry = entryOf(target);
    if (entry && entry.el === from) return;
    if (entry && isFocusable(entry.item) && focusElement(entry.el)) return;
    moveTo(target, from);
  }

  const roving: RovingFocus<S, P> = {
    bind(el, item) {
      const entry: Entry<P> = { key: item.key, el, item };
      const leave = order.add(entry);
      byKey.set(item.key, entry);
      const onFocus = (event: FocusEvent) => {
        if (event.target !== el) return;
        if (remembers()) remembered = item.key;
        setStop(item.key);
      };
      // Without `remember`, focus leaving the group sends the stop back to the preferred item (review XF-06).
      const onBlur = () => {
        if (!remembers()) queue(false);
      };
      el.addEventListener('focusin', onFocus);
      el.addEventListener('focusout', onBlur);
      const unrecover = recovery.bind(el, item);
      queue(true);
      return () => {
        el.removeEventListener('focusin', onFocus);
        el.removeEventListener('focusout', onBlur);
        // The focused item left: recovery follows its key if it renders again by the next task (a card moved to
        // another column), else focuses its neighbor, and never takes focus from a key move still on its way.
        unrecover();
        leave();
        if (byKey.get(item.key) === entry) {
          byKey.delete(item.key);
          const twin = bound().find((other) => other.key === item.key);
          if (twin) byKey.set(item.key, twin);
        }
        queue(true);
      };
    },
    tabIndex(state, item) {
      const stop = (state[stateKey] as string | null | undefined) ?? null;
      if (stop !== null) {
        claimed = null;
        claimSeen.clear();
        return stop === item.key ? 0 : -1;
      }
      // A key asked twice starts a new render pass: the claim of the last pass may name an item that is gone (XF-17).
      if (claimSeen.has(item.key)) {
        claimSeen.clear();
        claimed = null;
      }
      claimSeen.add(item.key);
      const eligible = options.claims ? options.claims(state, item) : !isDisabled(item) && isFocusable(item);
      if (claimed === null && eligible) claimed = item.key;
      return claimed === item.key ? 0 : -1;
    },
    keydown(event, el) {
      if (event.defaultPrevented || isComposing(event)) return undefined;
      const alt = event.altKey;
      if (alt && !(options.move && options.altChords?.())) return undefined;
      const items = walkable();
      const fromEntry = bound().find((entry) => entry.el === el);
      if (!fromEntry) return undefined;
      const from = { ...fromEntry.item, el };
      const current = items.findIndex((item) => item.key === from.key);

      // Space continues a query in progress; before one, it is the key that activates.
      const typeahead = typeaheadOf();
      if (!alt && typeahead && isTypeaheadKey(event) && (event.key !== ' ' || typeahead.active())) {
        const index = typeahead.search(event.key, items.map(labelFor), current);
        if (index === -1) {
          if (event.key === ' ') event.preventDefault();
          return undefined;
        }
        event.preventDefault();
        const target = items[index]?.key as string;
        go(target, el);
        return { key: target, from: from.key, shift: false, reason: 'typeahead' };
      }

      let target: string | undefined;
      if (options.move) {
        target = options.move(event, { from, items, rtl: isRTL(el) });
      } else if (!event.ctrlKey && !event.metaKey && !alt) {
        const step = stepFor(event.key, options.orientation?.() ?? 'vertical', isRTL(el));
        if (step !== undefined) target = items[moveIndex(current, step, items.length, options.loop?.() ?? false)]?.key;
      }
      if (target === undefined) return undefined;
      event.preventDefault();
      typeaheadInstance?.reset();
      go(target, el);
      return { key: target, from: from.key, shift: event.shiftKey, reason: 'list-navigation' };
    },
    items: () =>
      bound()
        .filter(({ item }) => isFocusable(item))
        .map(({ item, el }) => ({ key: item.key, props: item.props, el })),
    focus(key) {
      const doc = typeof document === 'undefined' ? null : document;
      if (key !== undefined) {
        const entry = entryOf(key);
        if (entry && isFocusable(entry.item) && focusElement(entry.el)) return;
        moveTo(key, doc?.activeElement ?? null);
        return;
      }
      const stop = stopOf();
      const target = (stop !== null ? entryOf(stop) : undefined) ?? bound().find(({ item }) => navigable(item));
      if (target) focusElement(target.el);
    },
    remember(key) {
      if (!remembers()) return;
      remembered = key;
      setStop(key);
    },
    check,
    typeaheadActive: () => typeaheadInstance?.active() ?? false,
    recover(fromIndex) {
      if (destroyed) return false;
      const list = bound().filter(({ item, el }) => navigable(item) && canFocus(el));
      if (!list.length) return false;
      const doc = list[0]?.el.ownerDocument;
      const active = doc?.activeElement ?? null;
      if (active && doc && active !== doc.body && active.isConnected && lostReason(active) === null) return false;
      const target = list[Math.min(Math.max(fromIndex, 0), list.length - 1)];
      if (!target || !focusElement(target.el)) return false;
      if (remembers()) remembered = target.key;
      setStop(target.key);
      return true;
    },
  };
  return roving;
}
