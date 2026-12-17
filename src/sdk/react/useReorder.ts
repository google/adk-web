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
  useState,
  useSyncExternalStore,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type Ref,
  type RefCallback,
} from 'react';
import { createDetails, type ChangeDetails } from '../core/kernel/change.ts';
import { prefersReducedMotion } from '../core/kernel/env.ts';
import type { Feedback } from '../core/kernel/feedback.ts';
import { createStore } from '../core/kernel/store.ts';
import {
  createReorder,
  REORDER_PRESETS,
  type Reorder,
  type ReorderDraft,
  type ReorderOptions,
  type ReorderOrientation,
  type ReorderSetDetails,
  type ReorderSnapshot,
} from '../core/drag/reorder.ts';
import { setRef } from './composeRefs.ts';
import { mergeProps } from './mergeProps.ts';
import { useDestroyOnUnmount } from './useDestroyOnUnmount.ts';

type ReorderState = { order: string[]; draft: ReorderDraft | null };

/** What `onValueChange` hears: the change details plus what moved, from where to where. */
export type ReorderChangeDetails = ChangeDetails<ReorderSetDetails['reason']> & Pick<ReorderSetDetails, 'key' | 'from' | 'to'>;

export interface UseReorderOptions extends Omit<ReorderOptions<ReorderState>, 'key' | 'draft' | 'set' | 'orientation' | 'columns' | 'disabled'> {
  /** The order, controlled. Pass with `onValueChange`. */
  value?: readonly string[];
  /** The starting order, uncontrolled. */
  defaultValue?: readonly string[];
  /** Hears every committed move (a drop, a key move, `move`). `details.cancel()` refuses an uncontrolled one. */
  onValueChange?: (order: string[], details: ReorderChangeDetails) => void;
  /** One of ACC's five copies; options you pass win over it. */
  preset?: keyof typeof REORDER_PRESETS;
  orientation?: ReorderOrientation;
  columns?: number;
  /** Whether an item can't be picked up. It still moves aside for others. */
  disabled?: (key: string) => boolean;
}

type UserProps = Record<string, unknown> & { ref?: Ref<HTMLElement> };
type RefEntry = {
  callback: RefCallback<HTMLElement>;
  user: Ref<HTMLElement> | undefined;
  el?: HTMLElement;
  attached?: Ref<HTMLElement>;
  cleanup?: (() => void) | void;
  teardown?: () => void;
};

export interface UseReorderResult {
  /** The order to render now: the draft's while an item moves, else the value. */
  order: readonly string[];
  /** The draft while an item moves or lands, else null. */
  draft: ReorderDraft | null;
  /** Props for an item: a stable ref and `data-moving`, `data-dragging`, `data-landing`. */
  itemProps(key: string, user?: UserProps): Record<string, unknown> & { ref: RefCallback<HTMLElement> };
  /** Props for an item's grip (or the item itself): keys and the pointer, plus `data-held` and `aria-pressed`. */
  handleProps(key: string, user?: Record<string, unknown>): Record<string, unknown>;
  /** Moves an item at once, like a "Move to top" menu item. */
  move(key: string, index: number): boolean;
  reorder: Reorder<ReorderState>;
}

const ORIENTATION_DEFAULT: ReorderOrientation = 'vertical';

// Everything the hook keeps across renders, made once. Options are read fresh through `current`.
function createKit(initial: UseReorderOptions) {
  let current = initial;
  const preset = (): Partial<ReorderOptions<object>> => (current.preset ? REORDER_PRESETS[current.preset] : {});
  // Object options (the ghost, the scrolling, the glide's extras) merge over the preset's, so passing a scroller or a
  // ghost keeps the preset's band or physics; every other option replaces the preset's.
  const MERGED = new Set<string>(['autoScroll', 'preview', 'flip']);
  const pick = <K extends keyof ReorderOptions<ReorderState>>(name: K) => {
    const mine = (current as unknown as Partial<ReorderOptions<ReorderState>>)[name];
    const theirs = (preset() as Partial<ReorderOptions<ReorderState>>)[name];
    if (MERGED.has(name) && mine && typeof mine === 'object' && theirs && typeof theirs === 'object') return { ...theirs, ...mine } as typeof mine;
    return mine ?? theirs;
  };
  const store = createStore<ReorderState>({ order: [...(initial.value ?? initial.defaultValue ?? [])], draft: null });
  const destroyers: (() => void)[] = [];
  const refs = new Map<string, RefEntry>();
  // Feedback is read on each cue, so a changed sound setting applies mid-session; reduced motion falls back to the query.
  const feedback: Feedback = {
    cue: (cue) => (pick('feedback') as Feedback | undefined)?.cue?.(cue),
    reducedMotion: () => (pick('feedback') as Feedback | undefined)?.reducedMotion?.() ?? prefersReducedMotion(),
    // Browsers start audio only inside a user activation: the press primes it, the lift's sound comes on a later move.
    prime: () => (pick('feedback') as Feedback | undefined)?.prime?.(),
  };
  // Every option createReorder reads is a getter over the newest options, so a re-render needs no new instance.
  const live = new Proxy({} as ReorderOptions<ReorderState>, {
    get(_target, name: string) {
      if (name === 'key') return 'order';
      if (name === 'draft') return 'draft';
      if (name === 'feedback') return feedback;
      if (name === 'orientation') return () => current.orientation ?? preset().orientation?.() ?? ORIENTATION_DEFAULT;
      if (name === 'columns') return current.columns === undefined ? undefined : () => current.columns as number;
      if (name === 'disabled') return (item: { key: string }) => current.disabled?.(item.key) ?? false;
      if (name === 'set') {
        return (order: string[], details: ReorderSetDetails) => {
          const change = Object.assign(createDetails({ reason: details.reason, event: details.event, source: details.source }), {
            key: details.key,
            from: details.from,
            to: details.to,
          });
          current.onValueChange?.(order, change);
          if (change.canceled) return false;
          if (current.value === undefined) store.set({ order });
          return true;
        };
      }
      return pick(name as keyof ReorderOptions<ReorderState>);
    },
  });
  const reorder = createReorder<ReorderState>({ store, onDestroy: (cleanup) => destroyers.push(cleanup) }, live);
  const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((key, i) => key === b[i]);
  const sameSet = (a: readonly string[], b: readonly string[]) => {
    if (a.length !== b.length) return false;
    const seen = new Set(a);
    return b.every((k) => seen.has(k));
  };
  const flipAcceptsSetChange = () => {
    const flip = pick('flip');
    return typeof flip === 'object' && flip !== null && Boolean(flip.enter);
  };
  // Where the items showed before a controlled value the owner changed itself, read in the render that brought it.
  let pending: { value: readonly string[]; measured: ReorderSnapshot | null } | null = null;
  return {
    store,
    reorder,
    setOptions(next: UseReorderOptions) {
      current = next;
      // A controlled value takes effect once rendered; the draft settles on it.
      if (next.value !== undefined) {
        const now = store.get().order;
        if (!same(now, next.value)) {
          // Only run a host-driven FLIP glide when the same items reordered, or when `flip.enter` explicitly
          // opts into animating insertions/removals (so async cards arriving on a board never fly over each other).
          if (pending && same(pending.value, next.value) && !store.get().draft && (sameSet(now, next.value) || flipAcceptsSetChange())) {
            reorder.expect(pending.measured);
          }
          store.set({ order: [...next.value] });
        }
      }
      pending = null;
    },
    /**
     * Reads where the items show when a controlled value the owner just rendered differs from the order shown (a Swap,
     * a Back, a host move). Called in render, it only reads the page: no engine state, no frame (XF-15). The layout
     * effect of the same commit passes the reading to the engine, and the next layout pass glides from it.
     */
    noteValue(next: readonly string[] | undefined) {
      if (next === undefined || store.get().draft || same(store.get().order, next)) return;
      if (!sameSet(store.get().order, next) && !flipAcceptsSetChange()) return;
      if (pending && same(pending.value, next)) return;
      pending = { value: next, measured: reorder.measure() };
    },
    refFor(key: string, user: Ref<HTMLElement> | undefined) {
      let entry = refs.get(key);
      if (!entry) {
        const created: RefEntry = {
          user,
          callback: (el) => {
            // A forwarder (the kit Tooltip clones its child with its own ref) may call the ref with null, or with a new
            // element, instead of running the cleanup React gave it. Tear the old binding down first either way (XG-05).
            created.teardown?.();
            if (!el) return;
            const leave = reorder.bind(el, { key, props: undefined });
            const attached = created.user;
            const cleanup = setRef(attached, el);
            created.el = el;
            created.attached = attached;
            created.cleanup = cleanup;
            let done = false;
            const teardown = () => {
              if (done) return;
              done = true;
              if (created.teardown === teardown) created.teardown = undefined;
              leave();
              if (created.el === el) created.el = undefined;
              if (created.cleanup) created.cleanup();
              else setRef(created.attached, null);
              created.cleanup = undefined;
              // A moved item binds again in the same commit; a key that left is dropped after it (XF-16).
              queueMicrotask(() => {
                if (!created.el && refs.get(key) === created) refs.delete(key);
              });
            };
            created.teardown = teardown;
            return teardown;
          },
        };
        entry = created;
        refs.set(key, entry);
      }
      // A new ref for an attached item: detach the old one and hand the element to the new one.
      if (user !== entry.user && entry.el) {
        if (entry.cleanup) entry.cleanup();
        else setRef(entry.attached, null);
        entry.attached = user;
        entry.cleanup = setRef(user, entry.el);
      }
      entry.user = user;
      return entry.callback;
    },
    destroy: () => destroyers.splice(0).forEach((cleanup) => cleanup()),
  };
}

/**
 * Drag and key reorder for a list or grid without a primitive, on ACC's numbers by default. Render `order`, spread
 * `itemProps(key)` on each item and `handleProps(key)` on its grip (or on the item for a press anywhere). The
 * neighbors' glide runs in a layout effect, before paint.
 */
export function useReorder(options: UseReorderOptions = {}): UseReorderResult {
  const [kit] = useState(() => createKit(options));
  // A controlled order the owner changed itself glides: the items are read before React moves them, and the commit
  // hands that reading to the engine.
  kit.noteValue(options.value);
  useLayoutEffect(() => {
    kit.setOptions(options);
  });
  const state = useSyncExternalStore(kit.store.subscribe, kit.store.get, kit.store.get);
  useLayoutEffect(() => {
    kit.reorder.layout();
  });
  useDestroyOnUnmount(kit.destroy);
  // A controlled value shows in the same render, before the layout effect writes it to the store.
  const shown = state.draft ? state : options.value !== undefined ? { ...state, order: [...options.value] } : state;

  return {
    order: kit.reorder.order(shown),
    draft: state.draft,
    itemProps(key, user) {
      const { ref: userRef, ...rest } = user ?? {};
      return { ...mergeProps(kit.reorder.itemAttrs(state, key), rest), ref: kit.refFor(key, userRef) };
    },
    handleProps(key, user) {
      const ours = {
        ...kit.reorder.handleAttrs(state, key),
        onKeyDown: (event: ReactKeyboardEvent<HTMLElement>) => {
          kit.reorder.keydown(event.nativeEvent, key);
          // React's handlers above see what the engine did to the native key (XF-10).
          if (event.nativeEvent.defaultPrevented && !event.isDefaultPrevented()) event.preventDefault();
          if (event.nativeEvent.cancelBubble && !event.isPropagationStopped()) event.stopPropagation();
        },
        onPointerDown: (event: ReactPointerEvent<HTMLElement>) => {
          kit.reorder.pointerdown(event.nativeEvent, key, event.currentTarget);
        },
      };
      return mergeProps(ours, user);
    },
    move: (key, index) => kit.reorder.move(key, index),
    reorder: kit.reorder,
  };
}
