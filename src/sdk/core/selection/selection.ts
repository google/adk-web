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

import { sdkSelectionAll, sdkSelectionCleared, sdkSelectionCount } from '../../../copy/sdkSelection.ts';
import { announce } from '../kernel/announce.ts';
import { createChange, dispatch, type ChangeInit } from '../kernel/change.ts';
import { hasModifier, isComposing } from '../kernel/events.ts';
import { sourceOf } from '../kernel/inputSource.ts';
import { messagesOf } from '../kernel/messages.ts';
import type { Store } from '../kernel/store.ts';

/**
 * Every row of a data set, except a few, without listing the rows: what Select all writes for a list that isn't
 * fully loaded (`selectAll: 'virtual'`). `except` holds the keys a person unchecked afterwards.
 */
export interface AllSelected {
  readonly all: true;
  readonly except: readonly string[];
}

/** What the selection state key holds: the selected keys in the order they were picked, or every key but a few. */
export type SelectionValue = readonly string[] | AllSelected;

/** Why a selection changed. `same` reports a pick of what was already the whole selection; nothing is written. */
export type SelectionReason =
  | 'item-press'
  | 'list-navigation'
  | 'select-all'
  | 'clear'
  | 'escape-key'
  | 'prune'
  | 'lasso'
  | 'drag'
  | 'imperative'
  | 'same'
  | (string & {});

export type SelectionInit = ChangeInit<SelectionReason>;

/** How a press on an item selects: like a listbox (`replace`) or like a table's checkbox column (`toggle`). */
export type SelectionPressMode = 'replace' | 'toggle';

/** What `press` and `keydown` did, so the caller can follow up (focus, a sound, analytics). */
export type SelectionAction = 'choose' | 'toggle' | 'extend' | 'select-all' | 'clear' | 'same';

export interface SelectionMessages {
  /** The size after a person's change ("3 selected"). */
  count: (count: number) => string;
  /** The selection was cleared. */
  cleared: () => string;
  /** Select all on a list that isn't fully loaded took every row. */
  all: (count: number) => string;
  [name: string]: (...args: never[]) => string;
}

export interface SelectionOptions<S extends object> {
  /** The state key that holds the `SelectionValue`. Start it at `[]`. */
  key: keyof S & string;
  /** Every key ranges and Select all can reach, in list order: the rows shown now, or every key of a virtual list. */
  order: () => readonly string[];
  /** Whether more than one item can be selected. Defaults to false. */
  multiple?: () => boolean;
  /** Whether an item can be chosen, toggled or added by a range or Select all. Replacing can still drop it. */
  selectable?: (key: string) => boolean;
  /** Refuses every change while true, like a bulk action that is running. Defaults to false. */
  disabled?: () => boolean;
  /**
   * Asks for a new value and returns whether it went through. Defaults to the kernel's `createChange` on the
   * context, so `on<Key>Change`, `cancel()` and controlled values work.
   */
  set?: (value: SelectionValue, init: SelectionInit) => boolean;
  /** How Select all writes: every selectable key of `order` (`keys`, the default) or `{ all, except }` (`virtual`). */
  selectAll?: 'keys' | 'virtual';
  /** The size of the whole data set, for the count of a virtual Select all. Defaults to `order().length`. */
  total?: () => number;
  /** How `press` selects. Defaults to `replace` (a listbox); `toggle` is a table's checkbox column. */
  pressMode?: SelectionPressMode;
  /** Reports a pick of what is already the only selection through `on<Key>Change` with reason `same`. Defaults to true. */
  reportSame?: boolean;
  /** Whether `keydown` clears on Escape. Defaults to true. */
  clearOnEscape?: boolean;
  /** Reads the new size out after a person's change (not after a programmatic one). Defaults to false. */
  announce?: boolean;
  messages?: Partial<SelectionMessages>;
}

/** The context slice createSelection needs: a store, its cleanup, and the options holding `on<Key>Change`. */
export interface SelectionContext<S extends object> {
  store: Store<S>;
  onDestroy(cleanup: () => void): void;
  options?(): unknown;
  isControlled?(key: keyof S & string): boolean;
}

export interface Selection<S extends object> {
  /** The value now. */
  value(): SelectionValue;
  /** Whether an item is selected. */
  isSelected(key: string): boolean;
  /** Whether an item is selected in a given state: pure, for a part's `attrs`. */
  selectedIn(state: S, key: string): boolean;
  /** `aria-selected` and `data-selected` for an option or row part. Pure. */
  itemAttrs(state: S, key: string): { 'aria-selected': 'true' | 'false'; 'data-selected': '' | undefined };
  /** How many items are selected; for a virtual Select all, `total() - except.length`. */
  count(): number;
  /** The selected keys among `keys` (default `order()`), in that order. */
  selectedKeys(keys?: readonly string[]): string[];
  /** The first selected key in `order()`, or null: where focus goes after a keyboard clear. */
  firstSelected(): string | null;
  /** Selects only this item and starts the next range there. */
  choose(key: string, init: SelectionInit): boolean;
  /** Adds or removes one item and starts the next range there. In single mode it selects the item or clears it. */
  toggle(key: string, init: SelectionInit): boolean;
  /**
   * Selects the range from the anchor to `key`, on top of what was selected when the anchor was set. `from` starts a
   * range when there is no anchor; `additive: false` drops the base. In single mode it chooses `key`.
   */
  extend(key: string, init: SelectionInit & { from?: string | null; additive?: boolean }): boolean;
  /** Selects every selectable key in `order`, or clears them once they all are (Ctrl or Command+A). Multiple mode only. */
  toggleAll(init: SelectionInit): boolean;
  /** Selects every selectable key (or every row, `virtual`). Multiple mode only. */
  selectAll(init: SelectionInit): boolean;
  /** Adds or removes a group of keys, keeping the rest: a header checkbox over the rows shown now. */
  setAll(keys: readonly string[], on: boolean, init: SelectionInit): boolean;
  /** A header checkbox's state over `keys` (default `order()`): true, false or `mixed`. Unselectable keys don't count. */
  allState(keys?: readonly string[]): boolean | 'mixed';
  /** Empties the selection. */
  clear(init: SelectionInit): boolean;
  /** Drops selected keys that are not in `universe` (rows that left the data), keeping the rest. */
  prune(universe: readonly string[], init?: SelectionInit): boolean;
  /** How many selected keys `visible` doesn't show: the "N hidden by filters" note. */
  hiddenCount(visible?: readonly string[]): number;
  /**
   * A press on an item, read from its modifiers. `replace`: Shift extends, Ctrl or Command toggles, a plain press
   * chooses. `toggle`: Shift extends, any other press toggles. Returns what happened.
   */
  press(key: string, event: Event | undefined, init?: { from?: string | null; mode?: SelectionPressMode }): SelectionAction | undefined;
  /** Escape clears; Ctrl or Command+A selects all. Returns what happened, after `preventDefault`. IME safe. */
  keydown(event: KeyboardEvent): SelectionAction | undefined;
  /** The key ranges start from, or null. */
  anchor(): string | null;
  /** Starts the next range at `key` without selecting (focus moved by an arrow). `null` clears it. */
  setAnchor(key: string | null): void;
}

// ── Pure helpers ──────────────────────────────────────────────────────────────────────────────────────

/** Whether a selection value is a virtual Select all. */
export const isAllSelected = (value: SelectionValue | null | undefined): value is AllSelected =>
  !!value && !Array.isArray(value) && (value as AllSelected).all === true;

/** Whether a selection value holds `key`. */
export function selectionIncludes(value: SelectionValue | null | undefined, key: string): boolean {
  if (!value) return false;
  return isAllSelected(value) ? !value.except.includes(key) : (value as readonly string[]).includes(key);
}

/** How many keys a value selects; a virtual Select all needs the data set's `total`. */
export function selectionCount(value: SelectionValue | null | undefined, total = 0): number {
  if (!value) return 0;
  return isAllSelected(value) ? Math.max(0, total - value.except.length) : (value as readonly string[]).length;
}

const EMPTY: readonly string[] = [];
const sameMembers = (a: readonly string[], b: readonly string[]) => {
  if (a.length !== b.length) return false;
  const set = new Set(b);
  return a.every((key) => set.has(key));
};

/** Whether two values select the same keys, whatever their order or array identity. */
export function isSameSelection(a: SelectionValue, b: SelectionValue): boolean {
  if (isAllSelected(a) || isAllSelected(b)) return isAllSelected(a) && isAllSelected(b) && sameMembers(a.except, b.except);
  return sameMembers(a as readonly string[], b as readonly string[]);
}

/** The value with `keys` added (`on`) or removed, keeping its form. */
function withKeys(value: SelectionValue, keys: readonly string[], on: boolean): SelectionValue {
  if (isAllSelected(value)) {
    const except = new Set(value.except);
    for (const key of keys) {
      if (on) except.delete(key);
      else except.add(key);
    }
    return { all: true, except: [...except] };
  }
  const list = value as readonly string[];
  if (on) {
    const have = new Set(list);
    return [...list, ...keys.filter((key) => !have.has(key))];
  }
  const drop = new Set(keys);
  return list.filter((key) => !drop.has(key));
}

/** The keys from `from` to `to` in `order`, both included, either direction. Empty when one is missing. */
export function keysBetween(order: readonly string[], from: string, to: string): string[] {
  const a = order.indexOf(from);
  const b = order.indexOf(to);
  if (a === -1 || b === -1) return [];
  return order.slice(Math.min(a, b), Math.max(a, b) + 1);
}

const capitalize = (key: string) => key.charAt(0).toUpperCase() + key.slice(1);

type Anchor = { key: string; base: SelectionValue };

/**
 * Selection over string keys, for a listbox, a table's checkbox column, a tree or a card grid: choose, toggle,
 * Shift ranges from an anchor (file-manager rules: a new range replaces the last range, not its base), Select all
 * (listed keys, or `{ all, except }` for a list that isn't loaded), header checkbox state, clear, prune, Escape and
 * Ctrl+A. A value set from outside starts ranges over; the selection's own value coming back, reordered or as a new
 * array, keeps the anchor. A filtered-out anchor is kept and used again once its row shows.
 */
export function createSelection<S extends object>(context: SelectionContext<S>, options: SelectionOptions<S>): Selection<S> {
  const { store } = context;
  const stateKey = options.key;
  const messages = () => messagesOf<SelectionMessages>({ count: sdkSelectionCount, cleared: sdkSelectionCleared, all: sdkSelectionAll }, options.messages);
  const optionsOf = () => context.options?.() ?? {};
  const change = createChange<unknown, S>({ store, options: optionsOf, isControlled: context.isControlled });

  const read = (state: S): SelectionValue => (state[stateKey] as SelectionValue | undefined) ?? EMPTY;
  const value = () => read(store.get());
  const multiple = () => options.multiple?.() ?? false;
  const selectable = (key: string) => options.selectable?.(key) ?? true;
  const disabled = () => options.disabled?.() ?? false;
  const total = () => options.total?.() ?? options.order().length;

  let anchor: Anchor | null = null;
  // A stand-in anchor while the real one is filtered out: ranges run from it until the real one shows again.
  let standIn: Anchor | null = null;
  // The value this selection last asked for, so a controlled value coming back is known as its own.
  let requested: SelectionValue | null = null;
  // Set while pruning, so housekeeping is never read out.
  let quiet = false;

  const write = (next: SelectionValue, init: SelectionInit): boolean => {
    if (disabled()) return false;
    if (isSameSelection(next, value())) return false;
    requested = next;
    const done = options.set ? options.set(next, init) : change(stateKey, next as S[keyof S & string], init);
    if (!done) {
      requested = null;
      return false;
    }
    say(next, init);
    return true;
  };

  function say(next: SelectionValue, init: SelectionInit) {
    if (!options.announce || quiet) return;
    const source = init.source ?? (init.event ? sourceOf(init.event) : 'programmatic');
    if (source === 'programmatic' || source === 'agent') return;
    const size = selectionCount(next, total());
    const words = messages();
    announce(size === 0 ? words.cleared() : isAllSelected(next) ? words.all(size) : words.count(size));
  }

  /** Reports a pick of what is already the whole selection, without writing. */
  function reportSame(init: SelectionInit): boolean {
    if (options.reportSame === false || disabled()) return false;
    dispatch({ options: optionsOf }, `on${capitalize(stateKey)}Change`, value(), { ...init, reason: 'same' });
    return true;
  }

  context.onDestroy(
    store.subscribe((state, previous) => {
      const current = read(state);
      const before = read(previous);
      if (current === before) return;
      if (isSameSelection(current, before)) return;
      const own = requested !== null && isSameSelection(requested, current);
      requested = null;
      if (!own || selectionCount(current, total()) === 0) {
        anchor = null;
        standIn = null;
      }
    }),
  );

  const setAnchorTo = (key: string) => {
    anchor = { key, base: value() };
    standIn = null;
  };

  const api: Selection<S> = {
    value,
    isSelected: (key) => selectionIncludes(value(), key) && (!isAllSelected(value()) || selectable(key)),
    selectedIn: (state, key) => selectionIncludes(read(state), key) && (!isAllSelected(read(state)) || selectable(key)),
    itemAttrs(state, key) {
      const on = api.selectedIn(state, key);
      return { 'aria-selected': on ? 'true' : 'false', 'data-selected': on ? '' : undefined };
    },
    count: () => selectionCount(value(), total()),
    selectedKeys(keys = options.order()) {
      return keys.filter((key) => api.isSelected(key));
    },
    firstSelected() {
      return options.order().find((key) => api.isSelected(key)) ?? null;
    },
    choose(key, init) {
      if (!selectable(key) || disabled()) return false;
      const current = value();
      if (!isAllSelected(current) && current.length === 1 && current[0] === key) {
        setAnchorTo(key);
        return reportSame(init);
      }
      if (!write([key], init)) return false;
      anchor = { key, base: [key] };
      standIn = null;
      return true;
    },
    toggle(key, init) {
      if (!selectable(key) || disabled()) return false;
      if (!multiple()) {
        const current = value();
        const only = !isAllSelected(current) && current.length === 1 && current[0] === key;
        return only ? write([], init) : api.choose(key, init);
      }
      const next = withKeys(value(), [key], !api.isSelected(key));
      if (!write(next, init)) return false;
      anchor = { key, base: next };
      standIn = null;
      return true;
    },
    extend(key, init) {
      if (disabled()) return false;
      if (!multiple()) return api.choose(key, init);
      const list = options.order();
      let start: Anchor;
      if (anchor && list.includes(anchor.key)) {
        standIn = null;
        start = anchor;
      } else if (anchor) {
        // The anchor's row is filtered out: range from a stand-in, and keep the anchor for when its row is back.
        if (!standIn || !list.includes(standIn.key)) standIn = { key: init.from ?? key, base: value() };
        start = standIn;
      } else {
        anchor = { key: init.from ?? key, base: value() };
        start = anchor;
      }
      const range = keysBetween(list, start.key, key).filter(selectable);
      const base: SelectionValue = init.additive === false ? EMPTY : start.base;
      const { from: _from, additive: _additive, ...rest } = init;
      return write(withKeys(base, range, true), rest);
    },
    toggleAll(init) {
      if (!multiple() || disabled()) return false;
      const keys = options.order().filter(selectable);
      if (api.allState(keys) !== true) return api.selectAll(init);
      // A virtual Select all also holds every row that isn't loaded: turning it off must clear them too, or a bulk
      // action would act on rows nobody sees.
      return isAllSelected(value()) ? write(EMPTY, init) : api.setAll(keys, false, init);
    },
    selectAll(init) {
      if (!multiple() || disabled()) return false;
      const list = options.order();
      if (options.selectAll === 'virtual') {
        // Unselectable keys we know about stay out; the rest of the data set is in without being listed.
        const except = list.filter((key) => !selectable(key) && !selectionIncludes(value(), key));
        return write({ all: true, except }, init);
      }
      return write(withKeys(value(), list.filter(selectable), true), init);
    },
    setAll(keys, on, init) {
      if (disabled()) return false;
      const reachable = keys.filter(selectable);
      if (on && !multiple()) return reachable[0] !== undefined ? api.choose(reachable[0], init) : false;
      return write(withKeys(value(), reachable, on), init);
    },
    allState(keys = options.order()) {
      const reachable = keys.filter(selectable);
      if (!reachable.length) return false;
      const on = reachable.filter((key) => api.isSelected(key)).length;
      return on === 0 ? false : on === reachable.length ? true : 'mixed';
    },
    clear(init) {
      if (disabled() || api.count() === 0) return false;
      return write(EMPTY, init);
    },
    prune(universe, init = { reason: 'prune' }) {
      const current = value();
      if (isAllSelected(current)) return false;
      const keep = new Set(universe);
      const next = current.filter((key) => keep.has(key));
      if (next.length === current.length) return false;
      // Pruning is housekeeping, not a person's choice: it never announces and never moves the anchor.
      quiet = true;
      try {
        return write(next, init);
      } finally {
        quiet = false;
      }
    },
    hiddenCount(visible = options.order()) {
      const current = value();
      const shown = new Set(visible);
      if (isAllSelected(current)) return Math.max(0, api.count() - visible.filter((key) => api.isSelected(key)).length);
      return current.filter((key) => !shown.has(key)).length;
    },
    press(key, event, init = {}) {
      const mode = init.mode ?? options.pressMode ?? 'replace';
      const mods = (event ?? {}) as Partial<MouseEvent>;
      const details: SelectionInit = { reason: 'item-press', event };
      if (mods.shiftKey && multiple()) {
        return api.extend(key, { ...details, from: init.from ?? null }) ? 'extend' : undefined;
      }
      if (mode === 'toggle' || mods.ctrlKey || mods.metaKey) {
        return api.toggle(key, details) ? 'toggle' : undefined;
      }
      const wasOnly = (() => {
        const current = value();
        return !isAllSelected(current) && current.length === 1 && current[0] === key;
      })();
      if (!api.choose(key, details)) return undefined;
      return wasOnly ? 'same' : 'choose';
    },
    keydown(event) {
      if (event.defaultPrevented || isComposing(event) || disabled()) return undefined;
      if (event.key === 'Escape' && (options.clearOnEscape ?? true) && !hasModifier(event) && api.count() > 0) {
        if (!api.clear({ reason: 'escape-key', event })) return undefined;
        event.preventDefault();
        return 'clear';
      }
      const mod = event.ctrlKey || event.metaKey;
      if (mod && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'a' && multiple()) {
        event.preventDefault();
        return api.toggleAll({ reason: 'select-all', event }) ? 'select-all' : undefined;
      }
      return undefined;
    },
    anchor: () => anchor?.key ?? null,
    setAnchor(key) {
      if (key === null) {
        anchor = null;
        standIn = null;
      } else setAnchorTo(key);
    },
  };
  return api;
}

/**
 * ACC's table selection: a checkbox column (`toggle` presses, Shift ranges), Escape clears, the count is read out,
 * and the header checkbox works over the rows shown now (`allState(visible)`, `setAll(visible, on)`). Spread it into
 * the options: `createSelection(context, { ...ACC_TABLE_SELECTION, key: 'value', order })`.
 */
export const ACC_TABLE_SELECTION = {
  multiple: () => true,
  pressMode: 'toggle',
  clearOnEscape: true,
  announce: true,
} as const satisfies Partial<SelectionOptions<object>>;
