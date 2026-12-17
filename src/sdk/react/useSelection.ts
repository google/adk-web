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

import { useLayoutEffect, useState, useSyncExternalStore, type KeyboardEvent as ReactKeyboardEvent, type SyntheticEvent } from 'react';
import type { ChangeDetails } from '../core/kernel/change.ts';
import { sourceOf } from '../core/kernel/inputSource.ts';
import { createStore } from '../core/kernel/store.ts';
import {
  createSelection,
  isSameSelection,
  type Selection,
  type SelectionAction,
  type SelectionInit,
  type SelectionOptions,
  type SelectionValue,
} from '../core/selection/selection.ts';
import { useDestroyOnUnmount } from './useDestroyOnUnmount.ts';

type State = { value: SelectionValue };
type Rule<T> = T | (() => T);
const ruleOf = <T>(rule: Rule<T> | undefined, fallback: T): T => (typeof rule === 'function' ? (rule as () => T)() : (rule ?? fallback));

export interface UseSelectionOptions
  extends Pick<SelectionOptions<State>, 'selectable' | 'selectAll' | 'pressMode' | 'reportSame' | 'clearOnEscape' | 'announce' | 'messages'> {
  /**
   * The keys in list order: the rows shown now, or every key of a virtual list. Under the table pattern the table's
   * drawn order (after its sort) takes its place (`setShownOrder`).
   */
  order: readonly string[];
  /** The selection, when the app holds it. */
  value?: SelectionValue;
  /** The starting selection when the hook holds it. Defaults to `[]`. */
  defaultValue?: SelectionValue;
  /** Hears every request (reason `same` for a pick of what was already selected); cancel it to refuse. */
  onValueChange?: (value: SelectionValue, details: ChangeDetails) => void;
  multiple?: Rule<boolean>;
  /** Refuses every change while true (a bulk run). */
  disabled?: Rule<boolean>;
  /** The data set's size, for a virtual Select all's count. */
  total?: Rule<number>;
}

/** Props for a row's checkbox: the kit `Checkbox` (or a native one) takes them as they are. */
export interface SelectionCheckboxProps {
  checked: boolean;
  disabled: boolean;
  /** Kept for the kit Checkbox's required prop; the press is read in `onClick`, which carries Shift. */
  onChange: (checked: boolean) => void;
  onClick: (event: SyntheticEvent) => void;
}

/** Props for a header checkbox over the rows shown now. */
export interface SelectionHeaderProps {
  checked: boolean;
  indeterminate: boolean;
  disabled: boolean;
  onChange: (checked: boolean) => void;
}

export interface UseSelectionResult {
  value: SelectionValue;
  count: number;
  isSelected(key: string): boolean;
  /** A row checkbox: a press toggles, Shift+press selects the range from the last box. */
  checkboxProps(key: string): SelectionCheckboxProps;
  /** The header checkbox over `keys` (default: `order`): mixed while some are picked; a press picks them all or none. */
  headerCheckboxProps(keys?: readonly string[]): SelectionHeaderProps;
  /** Escape clears, Ctrl or Command+A selects all. Put it on the table's wrapper or the bulk band. */
  onKeyDown(event: ReactKeyboardEvent): SelectionAction | undefined;
  /**
   * Clears. When the press came from the keys and `focusAfter` finds the first selected row's control, focus moves
   * there on the next frame, since a band that leaves with the selection would drop it (ACC `SelectionRow`).
   */
  clear(event?: SyntheticEvent | Event, focusAfter?: (key: string) => HTMLElement | null): boolean;
  /** The core selection, for everything else: ranges, `setAll`, `prune`, `hiddenCount`, `firstSelected`. */
  selection: Selection<State>;
  /**
   * For an owner that draws the rows in an order of its own (the table pattern after a sort): the keys as drawn, which
   * ranges, Ctrl or Command+A, Select all and `firstSelected` follow instead of `order`; `null` goes back to `order`.
   * A caller of the table pattern never calls it; the table does. Stable across renders.
   */
  setShownOrder(keys: readonly string[] | null): void;
}

function createKit(initial: UseSelectionOptions) {
  let options = initial;
  // The order an owner draws (`setShownOrder`), or null for the caller's `order`.
  let shown: readonly string[] | null = null;
  const orderNow = () => shown ?? options.order;
  const store = createStore<State>({ value: initial.value ?? initial.defaultValue ?? [] });
  const destroyers: (() => void)[] = [];
  let frame = 0;
  const selection = createSelection<State>(
    { store, onDestroy: (fn) => destroyers.push(fn), options: () => options, isControlled: () => options.value !== undefined },
    {
      key: 'value',
      order: orderNow,
      multiple: () => ruleOf(options.multiple, false),
      disabled: () => ruleOf(options.disabled, false),
      total: () => ruleOf(options.total, orderNow().length),
      selectable: (key) => options.selectable?.(key) ?? true,
      get selectAll() {
        return options.selectAll;
      },
      get pressMode() {
        return options.pressMode;
      },
      get reportSame() {
        return options.reportSame;
      },
      get clearOnEscape() {
        return options.clearOnEscape;
      },
      get announce() {
        return options.announce;
      },
      get messages() {
        return options.messages;
      },
    },
  );
  return {
    store,
    selection,
    shown: () => shown,
    setShown(keys: readonly string[] | null) {
      shown = keys;
    },
    setOptions(next: UseSelectionOptions) {
      options = next;
      // A controlled value comes into the store; the same keys handed back as a new array change nothing.
      if (next.value !== undefined && !isSameSelection(next.value, store.get().value)) store.set({ value: next.value });
    },
    focusSoon(el: HTMLElement | null) {
      if (!el || typeof window === 'undefined') return;
      if (frame) window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        if (el.isConnected) el.focus();
      });
    },
    destroy() {
      if (frame && typeof window !== 'undefined') window.cancelAnimationFrame(frame);
      frame = 0;
      destroyers.splice(0).forEach((fn) => fn());
    },
  };
}

/**
 * Selection for a list or table without a primitive: ACC's checkbox column, header checkbox, bulk band, Escape and
 * Ctrl+A, with controlled or uncontrolled values. Spread `ACC_TABLE_SELECTION` for ACC's table rules. For a full
 * component, call `createSelection` in a primitive's `api` instead.
 */
export function useSelection(options: UseSelectionOptions): UseSelectionResult {
  const [kit] = useState(() => createKit(options));
  useLayoutEffect(() => {
    kit.setOptions(options);
  });
  const stored = useSyncExternalStore(kit.store.subscribe, () => kit.store.get().value, () => kit.store.get().value);
  useDestroyOnUnmount(kit.destroy);
  // A controlled value shows in the same render; the layout effect then brings the store along.
  const value = options.value ?? stored;
  const { selection } = kit;
  const multiple = ruleOf(options.multiple, false);
  const disabled = ruleOf(options.disabled, false);
  const selectable = (key: string) => options.selectable?.(key) ?? true;
  // This render's order: the owner's drawn order when it set one, else this render's `order` (the kit's copy of the
  // options lags a render until the layout effect).
  const order = kit.shown() ?? options.order;
  const total = ruleOf(options.total, order.length);
  const has = (key: string) => {
    if (Array.isArray(value)) return (value as readonly string[]).includes(key);
    return !(value as { except: readonly string[] }).except.includes(key) && selectable(key);
  };
  const count = Array.isArray(value) ? value.length : Math.max(0, total - (value as { except: readonly string[] }).except.length);

  const headerState = (keys: readonly string[]) => {
    const reachable = keys.filter(selectable);
    const on = reachable.filter(has).length;
    return { reachable, state: !reachable.length || on === 0 ? false : on === reachable.length ? true : ('mixed' as const) };
  };

  return {
    value,
    count,
    isSelected: has,
    checkboxProps: (key) => ({
      checked: has(key),
      disabled: disabled || !selectable(key),
      onChange: () => {},
      onClick: (event) => {
        selection.press(key, event.nativeEvent, { mode: 'toggle' });
      },
    }),
    headerCheckboxProps(keys = order) {
      const { reachable, state } = headerState(keys);
      return {
        checked: state === true,
        indeterminate: state === 'mixed',
        disabled: disabled || !reachable.length || !multiple,
        onChange: () => {
          selection.setAll(keys, state !== true, { reason: 'select-all' });
        },
      };
    },
    onKeyDown: (event) => selection.keydown(event.nativeEvent),
    clear(event, focusAfter) {
      const native = event && 'nativeEvent' in event ? event.nativeEvent : (event as Event | undefined);
      const first = selection.firstSelected();
      const init: SelectionInit = { reason: 'clear', event: native };
      if (!selection.clear(init)) return false;
      if (first !== null && focusAfter && native && sourceOf(native) === 'keyboard') kit.focusSoon(focusAfter(first));
      return true;
    },
    selection,
    setShownOrder: kit.setShown,
  };
}
