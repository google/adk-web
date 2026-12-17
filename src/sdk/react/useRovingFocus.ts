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

import { useLayoutEffect, useState, useSyncExternalStore, type KeyboardEvent as ReactKeyboardEvent, type Ref, type RefCallback } from 'react';
import { createStore } from '../core/kernel/store.ts';
import { createRovingFocus, type RovingFocus, type RovingFocusOptions, type RovingMove } from '../core/focus/rovingFocus.ts';
import { setRef } from './composeRefs.ts';
import { mergeProps } from './mergeProps.ts';
import { syncSynthetic } from './reactProps.ts';
import { useDestroyOnUnmount } from './useDestroyOnUnmount.ts';

/** What an item tells the group: it can't activate, or it is the preferred stop (selected, checked). */
export interface RovingItemMeta {
  disabled?: boolean;
  preferred?: boolean;
}

type StopState = { stop: string | null };

export interface UseRovingFocusOptions
  extends Pick<
    RovingFocusOptions<StopState, RovingItemMeta>,
    'remember' | 'move' | 'order' | 'reveal' | 'typeahead' | 'claims' | 'focusable' | 'altChords' | 'recovery'
  > {
  orientation?: 'vertical' | 'horizontal' | 'both';
  loop?: boolean;
  skipDisabled?: boolean;
  /** Hears every move (arrows, Home, End, typeahead), so a list can select or a toolbar can do nothing. */
  onMove?: (move: RovingMove, event: KeyboardEvent) => void;
}

type UserProps = Record<string, unknown> & { ref?: Ref<HTMLElement> };
type RefEntry = { callback: RefCallback<HTMLElement>; user: Ref<HTMLElement> | undefined; teardown?: () => void };

export interface UseRovingFocusResult {
  /** Props for one item: `tabIndex`, `onKeyDown` and a stable ref. Spread them on the focusable element. */
  itemProps(key: string, meta?: RovingItemMeta, user?: UserProps): Record<string, unknown> & { tabIndex: number; ref: RefCallback<HTMLElement> };
  /** The key with the tab stop. */
  stop: string | null;
  focus(key?: string): void;
  roving: RovingFocus<StopState, RovingItemMeta>;
}

// Everything the hook keeps across renders, made once. Options and item metas are read fresh through it: the core
// gets getters, never a value copied from the first render (review XF-06).
function createKit(initial: UseRovingFocusOptions) {
  // Committed options, set after each commit; event handlers and effects read them.
  let options = initial;
  // The options of the render in progress, for what a render reads (`claims` decides a stop before any item binds).
  let rendering = initial;
  const metas = new Map<string, RovingItemMeta>();
  const refs = new Map<string, RefEntry>();
  // Elements bound per key, so a key no element renders any more drops its meta and ref (a long-lived feed).
  const boundCount = new Map<string, number>();
  const store = createStore<StopState>({ stop: null });
  const destroyers: (() => void)[] = [];
  const meta = (key: string) => metas.get(key) ?? {};
  const roving = createRovingFocus<StopState, RovingItemMeta>(
    { store, onDestroy: (cleanup) => destroyers.push(cleanup) },
    {
      key: 'stop',
      remember: () => {
        const remember = options.remember;
        return typeof remember === 'function' ? remember() : (remember ?? true);
      },
      get typeahead() {
        return options.typeahead;
      },
      get claims() {
        return rendering.claims;
      },
      orientation: () => options.orientation ?? 'vertical',
      loop: () => options.loop ?? false,
      skipDisabled: () => options.skipDisabled ?? false,
      disabled: (item) => meta(item.key).disabled ?? false,
      preferred: (item) => meta(item.key).preferred ?? false,
      focusable: (item) => options.focusable?.(item) ?? true,
      get move() {
        return options.move;
      },
      get order() {
        return options.order;
      },
      reveal: (key) => options.reveal?.(key),
      altChords: () => options.altChords?.() ?? false,
      get recovery() {
        return options.recovery;
      },
    },
  );
  return {
    store,
    roving,
    setOptions(next: UseRovingFocusOptions) {
      options = next;
      rendering = next;
    },
    setRendering(next: UseRovingFocusOptions) {
      rendering = next;
    },
    onMove: (move: RovingMove, event: KeyboardEvent) => options.onMove?.(move, event),
    setMeta: (key: string, value: RovingItemMeta) => metas.set(key, value),
    refFor(key: string, user: Ref<HTMLElement> | undefined) {
      let entry = refs.get(key);
      if (!entry) {
        const created: RefEntry = {
          user,
          callback: (el) => {
            // A forwarder (the kit Tooltip clones its child with its own ref) may call the ref with null, or with a
            // new element, instead of running the cleanup it was given. Tear the old binding down first either way,
            // so an item never stays joined twice (StrictMode would then break the arrows).
            created.teardown?.();
            if (!el) return;
            const leave = roving.bind(el, {
              key,
              get props() {
                return meta(key);
              },
            });
            boundCount.set(key, (boundCount.get(key) ?? 0) + 1);
            const attached = created.user;
            const cleanup = setRef(attached, el);
            let done = false;
            const teardown = () => {
              if (done) return;
              done = true;
              if (created.teardown === teardown) created.teardown = undefined;
              leave();
              if (cleanup) cleanup();
              else setRef(attached, null);
              const left = (boundCount.get(key) ?? 1) - 1;
              if (left > 0) {
                boundCount.set(key, left);
                return;
              }
              boundCount.delete(key);
              // A moved item binds again in the same commit; a key that left is dropped after it.
              queueMicrotask(() => {
                if (boundCount.has(key) || refs.get(key) !== created) return;
                refs.delete(key);
                metas.delete(key);
              });
            };
            created.teardown = teardown;
            return teardown;
          },
        };
        entry = created;
        refs.set(key, entry);
      }
      entry.user = user;
      return entry.callback;
    },
    destroy: () => destroyers.splice(0).forEach((cleanup) => cleanup()),
  };
}

/**
 * Roving focus for a list of items without a primitive: one Tab stop, arrows, Home, End, RTL, disabled items and
 * optional typeahead. For a full component, call `createRovingFocus` in a primitive's `api` instead.
 */
export function useRovingFocus(options: UseRovingFocusOptions = {}): UseRovingFocusResult {
  const [kit] = useState(() => createKit(options));
  // What this render reads; a discarded render is overwritten by the next one, and the commit sets both.
  kit.setRendering(options);
  useLayoutEffect(() => {
    kit.setOptions(options);
  });
  const stop = useSyncExternalStore(kit.store.subscribe, () => kit.store.get().stop, () => kit.store.get().stop);
  useLayoutEffect(() => {
    kit.roving.check();
  });
  useDestroyOnUnmount(kit.destroy);

  const itemProps: UseRovingFocusResult['itemProps'] = (key, meta = {}, user) => {
    kit.setMeta(key, meta);
    const { ref: userRef, ...rest } = user ?? {};
    const ours = {
      tabIndex: kit.roving.tabIndex(kit.store.get(), { key, props: meta }),
      onKeyDown: (event: ReactKeyboardEvent<HTMLElement>) => {
        const move = kit.roving.keydown(event.nativeEvent, event.currentTarget);
        // A handled key reaches React handlers above as handled (review XF-10).
        syncSynthetic(event);
        if (move) kit.onMove(move, event.nativeEvent);
      },
    };
    return { ...mergeProps(ours, rest), ref: kit.refFor(key, userRef) };
  };

  return { itemProps, stop, focus: (key) => kit.roving.focus(key), roving: kit.roving };
}
