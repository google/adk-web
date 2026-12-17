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

import {
  useLayoutEffect,
  useReducer,
  useState,
  useSyncExternalStore,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type Ref,
  type RefCallback,
} from 'react';
import type { ChangeDetails } from '../core/kernel/change.ts';
import { sdkWarn } from '../core/kernel/dev.ts';
import { createStore } from '../core/kernel/store.ts';
import {
  createListbox,
  listItemKey,
  type ListData,
  type ListFilter,
  type Listbox,
  type ListboxEntry,
  type ListboxFocus,
  type ListboxHighlightDetails,
  type ListboxKeyResult,
  type ListboxMessages,
  type ListboxOptionProps,
  type ListboxRow,
} from '../core/lists/listbox.ts';
import type { TypeaheadOptions } from '../core/focus/typeahead.ts';
import { setRef } from './composeRefs.ts';
import { mergeProps } from './mergeProps.ts';
import { attrsToProps, syncSynthetic } from './reactProps.ts';
import { useDestroyOnUnmount } from './useDestroyOnUnmount.ts';
import { useStableId } from './useStableId.ts';

export type ListboxValue = string | string[] | null;

export interface UseListboxOptions<T = string> {
  /** Instance id; option ids are `<id>-option-<key>`. Defaults to a selector-safe generated one. */
  id?: string;
  focus?: ListboxFocus;
  /** With `activedescendant`: which element owns the keys and keeps focus, the list (default) or a combobox input. */
  owner?: 'list' | 'input';
  items?: ListData<T>;
  itemKey?: (value: T) => string;
  query?: string;
  filter?: ListFilter<T>;
  loop?: boolean;
  orientation?: 'vertical' | 'horizontal';
  skipDisabled?: boolean;
  typeahead?: boolean | TypeaheadOptions;
  pageSize?: number;
  chooseKeys?: readonly ('Tab' | 'ArrowRight')[];
  chooseFirstMatch?: boolean;
  autoHighlight?: boolean;
  /** Selection: none unless one of these is given. */
  multiple?: boolean;
  followsFocus?: boolean;
  value?: ListboxValue;
  defaultValue?: ListboxValue;
  onValueChange?: (value: ListboxValue, details: ChangeDetails) => void;
  /** Enter (and the ACC search menu's Tab, ArrowRight) on an option, or a press on it. */
  onChoose?: (key: string, event: Event) => void;
  onHighlight?: (key: string | null, details: ListboxHighlightDetails) => void;
  onEnd?: () => void;
  reveal?: (key: string) => void;
  announce?: boolean;
  messages?: Partial<ListboxMessages>;
}

type State = { highlighted: string | null; value: ListboxValue };
type UserProps = Record<string, unknown> & { ref?: Ref<HTMLElement> };
// One per option key (and one for the list): a stable callback, the user's ref as of the last render, and what is
// bound now. `teardown` runs on unmount, and also when a ref forwarder calls the ref with null or a new element
// instead of running the cleanup it was given (the kit Tooltip clones its child with its own ref).
type RefEntry = {
  callback: RefCallback<HTMLElement>;
  user: Ref<HTMLElement> | undefined;
  el: HTMLElement | null;
  attached: { ref: Ref<HTMLElement> | undefined; cleanup: (() => void) | undefined } | null;
  teardown?: () => void;
};

export interface UseListboxResult<T = string> {
  /** Props for the `role=listbox` element. */
  listProps(user?: UserProps): Record<string, unknown>;
  /**
   * Props for one option. `meta` describes it when the options are parts rather than `items`. Pass your own ref in
   * `user.ref` (a virtualizer's `measure(index)`): it is composed with the listbox's, never replaced.
   */
  optionProps(key: string, meta?: ListboxOptionProps, user?: UserProps): Record<string, unknown>;
  /** Props for a combobox input that keeps focus while the highlight moves (`focus: 'activedescendant'`). */
  inputProps(init: { expanded: boolean }, user?: UserProps): Record<string, unknown>;
  highlighted: string | null;
  value: ListboxValue;
  entries: readonly ListboxEntry<T>[];
  visibleData: readonly ListboxRow<T>[];
  count: number;
  /** Handles a key from an element the hook did not wire. */
  keydown(event: KeyboardEvent, el: HTMLElement): ListboxKeyResult | undefined;
  listbox: Listbox<State, T>;
}

function createKit<T>(id: string, initial: UseListboxOptions<T>) {
  let options = initial;
  const metas = new Map<string, ListboxOptionProps>();
  const refs = new Map<string, RefEntry>();
  // Elements bound per key, so a key no element renders any more drops its ref and meta: a long
  // virtual list keeps only the rows it shows.
  const boundCount = new Map<string, number>();
  let listRef: RefEntry | null = null;
  const store = createStore<State>({ highlighted: null, value: initial.value !== undefined ? initial.value : (initial.defaultValue ?? (initial.multiple ? [] : null)) });
  const destroyers: (() => void)[] = [];
  const selecting = () => options.value !== undefined || options.defaultValue !== undefined || !!options.multiple || options.onValueChange !== undefined;
  // Every option is read when used, so props that change after mount (items that load, a selection that arrives, a
  // locale's messages, chooseKeys) apply on the next call. The focus model and the typeahead timeout are fixed.
  const listbox = createListbox<State, T>(
    { id, store, onDestroy: (c) => destroyers.push(c), options: () => options, isControlled: (key) => key === 'value' && options.value !== undefined },
    {
      key: 'highlighted',
      focus: initial.focus,
      items: () => options.items,
      itemKey: (value) => (options.itemKey ? options.itemKey(value) : listItemKey(value)),
      query: () => options.query ?? '',
      filter: () => options.filter ?? 'contains',
      loop: () => options.loop ?? true,
      orientation: () => options.orientation ?? 'vertical',
      skipDisabled: () => options.skipDisabled ?? true,
      get typeahead() {
        return options.typeahead;
      },
      get pageSize() {
        return options.pageSize;
      },
      selection: { key: 'value', enabled: selecting, multiple: () => !!options.multiple, followsFocus: () => !!options.followsFocus },
      get chooseKeys() {
        return options.chooseKeys;
      },
      get chooseFirstMatch() {
        return options.chooseFirstMatch;
      },
      autoHighlight: () => !!options.autoHighlight,
      onHighlight: (key, details) => options.onHighlight?.(key, details),
      onEnd: () => options.onEnd?.(),
      reveal: (key) => options.reveal?.(key),
      get announce() {
        return options.announce;
      },
      get messages() {
        return options.messages;
      },
    },
  );
  const meta = (key: string) => metas.get(key) ?? {};
  const attachUser = (entry: RefEntry, el: HTMLElement) => {
    entry.attached = { ref: entry.user, cleanup: setRef(entry.user, el) };
  };
  const detachUser = (entry: RefEntry) => {
    const attached = entry.attached;
    if (!attached) return;
    entry.attached = null;
    if (attached.cleanup) attached.cleanup();
    else setRef(attached.ref, null);
  };
  const syncUser = (entry: RefEntry) => {
    if (!entry.el || !entry.attached || entry.attached.ref === entry.user) return;
    detachUser(entry);
    attachUser(entry, entry.el);
  };
  const makeEntry = (user: Ref<HTMLElement> | undefined, bind: (el: HTMLElement) => () => void): RefEntry => {
    const entry: RefEntry = {
      user,
      el: null,
      attached: null,
      callback: (el) => {
        entry.teardown?.();
        if (!el) return;
        const leave = bind(el);
        entry.el = el;
        attachUser(entry, el);
        let done = false;
        const teardown = () => {
          if (done) return;
          done = true;
          if (entry.teardown === teardown) entry.teardown = undefined;
          leave();
          if (entry.el === el) entry.el = null;
          detachUser(entry);
        };
        entry.teardown = teardown;
        return teardown;
      },
    };
    return entry;
  };
  const handle = (result: ListboxKeyResult | undefined, event: Event) => {
    if (result?.type === 'choose') options.onChoose?.(result.key, event);
    return result;
  };
  return {
    store,
    listbox,
    /** Applies fresh options; true when a selection turned on or off, which the last render could not show. */
    setOptions(next: UseListboxOptions<T>): boolean {
      if ((next.focus ?? 'roving') !== (initial.focus ?? 'roving')) {
        sdkWarn('useListbox: `focus` is fixed at mount; remount the list (a new `key`) to change the focus model.');
      }
      if (initial.typeahead === false && next.typeahead !== false) {
        sdkWarn('useListbox: typeahead turned off at mount stays off; pass `typeahead: false` later instead to pause it.');
      }
      if (typeof next.typeahead === 'object' && typeof initial.typeahead === 'object' && next.typeahead.timeout !== initial.typeahead.timeout) {
        sdkWarn('useListbox: the typeahead `timeout` is fixed at mount.');
      }
      const wasSelecting = selecting();
      options = next;
      if (next.value !== undefined) store.set({ value: next.value });
      // The render reads data through `view` (props), so only a selection turning on or off needs another render.
      return selecting() !== wasSelecting;
    },
    options: () => options,
    handle,
    setMeta: (key: string, value: ListboxOptionProps) => metas.set(key, value),
    refFor(key: string, user: Ref<HTMLElement> | undefined) {
      let entry = refs.get(key);
      if (!entry) {
        const option = {
          key,
          get props() {
            return meta(key);
          },
        };
        const created = makeEntry(user, (el) => {
          const leave = listbox.bind(el, option);
          boundCount.set(key, (boundCount.get(key) ?? 0) + 1);
          return () => {
            leave();
            const left = (boundCount.get(key) ?? 1) - 1;
            if (left > 0) {
              boundCount.set(key, left);
              return;
            }
            boundCount.delete(key);
            // A moved option binds again in the same commit; a key that left is dropped after it.
            queueMicrotask(() => {
              if (boundCount.has(key) || refs.get(key) !== created) return;
              refs.delete(key);
              metas.delete(key);
            });
          };
        });
        entry = created;
        refs.set(key, entry);
      }
      entry.user = user;
      return entry.callback;
    },
    listRefFor(user: Ref<HTMLElement> | undefined) {
      listRef ??= makeEntry(user, (el) => listbox.bindList(el));
      listRef.user = user;
      return listRef.callback;
    },
    /** After commit: a user ref that changed since its element was bound gets the element, and the old one lets go. */
    syncUserRefs() {
      if (listRef) syncUser(listRef);
      refs.forEach(syncUser);
    },
    destroy: () => destroyers.splice(0).forEach((cleanup) => cleanup()),
  };
}

/**
 * A listbox or a combobox's list without a primitive: highlight, filter, selection (controlled or not) and the ARIA
 * wiring. `focus: 'roving'` moves DOM focus onto the options; `focus: 'activedescendant'` keeps it on the input (a
 * combobox) or the list. For a full component, call `createListbox` in a primitive's `api` instead.
 */
export function useListbox<T = string>(options: UseListboxOptions<T> = {}): UseListboxResult<T> {
  const id = useStableId(options.id, 'listbox');
  const [kit] = useState(() => createKit<T>(id, options));
  // Options land after commit. The render reads data, query and filter from props (`view`); a selection that turned on
  // or off renders once more.
  const [, rerender] = useReducer((count: number) => count + 1, 0);
  useLayoutEffect(() => {
    kit.syncUserRefs();
    if (kit.setOptions(options)) rerender();
  });
  const state = useSyncExternalStore(kit.store.subscribe, kit.store.get, kit.store.get);
  const query = options.query ?? '';
  const items = options.items;
  useLayoutEffect(() => {
    kit.listbox.update();
  }, [kit, query, items]);
  useLayoutEffect(() => {
    kit.listbox.roving?.check();
  });
  useDestroyOnUnmount(kit.destroy);

  // A controlled value shows in the same render.
  const view: State = options.value !== undefined ? { ...state, value: options.value } : state;
  const focusMode = options.focus ?? 'roving';
  const { listbox } = kit;
  // Data, query and filter as passed now, so a render after new props shows them before the options land.
  const renderView = { items: options.items, query: options.query ?? '', filter: options.filter ?? 'contains' };

  const keydown = (event: KeyboardEvent, el: HTMLElement) => kit.handle(listbox.keydown(event, el), event);
  // A key the listbox handled reaches React handlers above as handled (review XF-10).
  const reactKeydown = (event: ReactKeyboardEvent<HTMLElement>) => {
    keydown(event.nativeEvent, event.currentTarget);
    syncSynthetic(event);
  };

  return {
    listProps(user) {
      const { ref: userRef, ...rest } = user ?? {};
      const ours: Record<string, unknown> = {
        role: 'listbox',
        // The root of `listbox-option`, so a pressed option resolves to its listbox (review XJ-12). A caller's part wins.
        'data-sdk-part': 'listbox',
        ...attrsToProps(listbox.listAttrs(view)),
      };
      if (focusMode === 'activedescendant' && (options.owner ?? 'list') === 'list') {
        ours.tabIndex = 0;
        ours['aria-activedescendant'] = listbox.activeId(view);
        ours.onKeyDown = reactKeydown;
      }
      return { ...mergeProps(ours, rest), ref: kit.listRefFor(userRef) };
    },
    optionProps(key, meta = {}, user) {
      kit.setMeta(key, meta);
      const { ref: userRef, ...rest } = user ?? {};
      const ours: Record<string, unknown> = {
        role: 'option',
        'data-sdk-part': 'listbox-option',
        ...attrsToProps(listbox.optionAttrs(view, { key, props: meta })),
        onPointerMove: (event: ReactPointerEvent<HTMLElement>) => listbox.pointermove(key, event.nativeEvent),
        onPointerDown: (event: ReactPointerEvent<HTMLElement>) => listbox.pointerdown(event.nativeEvent),
        onClick: (event: ReactMouseEvent<HTMLElement>) => {
          if (event.defaultPrevented) return;
          if (listbox.press(key, event.nativeEvent)) kit.options().onChoose?.(key, event.nativeEvent);
        },
      };
      if (focusMode === 'roving') ours.onKeyDown = reactKeydown;
      return { ...mergeProps(ours, rest), ref: kit.refFor(key, userRef) };
    },
    inputProps(init, user) {
      const ours: Record<string, unknown> = {
        role: 'combobox',
        ...attrsToProps(listbox.inputAttrs(view, init)),
        onKeyDown: reactKeydown,
      };
      return mergeProps(ours, user);
    },
    highlighted: view.highlighted,
    value: view.value,
    entries: listbox.entries(renderView),
    visibleData: listbox.visibleData(renderView),
    count: listbox.count(renderView),
    keydown,
    listbox,
  };
}
