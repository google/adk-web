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

import { sourceOf, trackInput, type InputSource } from './inputSource.ts';
import type { Store } from './store.ts';

/**
 * Shared change reasons. Use one when it fits; a custom string works too. A reason names the interaction
 * (`escape-key`), not the fact that something changed.
 */
export type ReasonVocabulary =
  | 'trigger-press'
  | 'item-press'
  | 'close-press'
  | 'escape-key'
  | 'outside-press'
  | 'focus-out'
  | 'window-blur'
  | 'tab-key'
  | 'swipe'
  | 'list-navigation'
  | 'typeahead'
  | 'drag'
  | 'drop'
  | 'keyboard-move'
  | 'timeout'
  | 'select-all'
  | 'clear'
  | 'prune'
  | 'lasso'
  | 'same'
  | 'imperative';

const DISMISSALS = new Set<string>(['escape-key', 'outside-press', 'focus-out', 'window-blur', 'swipe']);

/** Whether a reason is a dismissal (Escape, a press outside, focus or the window leaving, a swipe). */
export const isDismissal = (reason: string): boolean => DISMISSALS.has(reason);

/** What a change callback (`on<Key>Change`) receives besides the value. */
export interface ChangeDetails<R extends string = string> {
  reason: R;
  /** The DOM event behind it; undefined for controllers and timers. */
  event?: Event;
  source: InputSource;
  /** Refuses an uncontrolled change. A controlled one is decided by the value passed back. */
  cancel(): void;
  readonly canceled: boolean;
}

/** What a commit callback (`on<Key>Commit`) receives. A commit reports; it never writes and can't be canceled. */
export interface CommitDetails<R extends string = string> {
  reason: R;
  event?: Event;
  source: InputSource;
}

export interface ChangeInit<R extends string = string> {
  reason: R;
  event?: Event;
  /** Overrides the source read from `event`, like `agent` for a call from an agent bridge. */
  source?: InputSource;
}

/** The slice of a primitive context the change helpers need, so a hook without a primitive can use them too. */
export interface ChangeContext<O, S extends object> {
  store: Store<S>;
  options(): O;
  /** Whether the app controls this state key (passes `<key>`); controlled keys are reported, never written. */
  isControlled?(key: keyof S & string): boolean;
  /** Whether the owner was destroyed; a change, commit or dispatch after that calls nothing and writes nothing. */
  destroyed?(): boolean;
  /** The instance id, for observers of the change bus (a primitive's context has it). */
  readonly id?: string;
  /** The component's name, like `listbox`, for observers of the change bus (a primitive's context has it). */
  readonly name?: string;
  /** A bound part's element, so an observer can point at the component (a primitive's context has it). */
  element?(part: string): HTMLElement | null;
  /** State keys an interaction changes in steps and then commits (a resize's `value`), so `observe` reports them once. */
  readonly commits?: readonly string[];
}

// ── The change bus ───────────────────────────────────────────────────────────────────────────────────
// `observe`, `createHistory` and the agent bridge (`core/observe`, `core/history`, `core/agent`) hear every change,
// commit and dispatch that goes through, here. Nobody listening costs one `size` read per call.

/** What the change bus reports: one change, commit or dispatch that went through. */
export interface ChangeNotice {
  kind: 'change' | 'commit' | 'dispatch';
  /** The context the owner passed to `createChange`, `createCommit` or `dispatch`, with its `id`, `name` and `element` when it has them. */
  owner: object;
  /**
   * The owner's store, for a change or a commit: its identity, since an owner may pass one context to `createChange`
   * and another to `createCommit` over the same store.
   */
  store?: object;
  /** The state key, or the action option for a dispatch (`onDelete`). */
  key: string;
  value: unknown;
  /** The store's value before a change; undefined for a commit or a dispatch. */
  previous?: unknown;
  reason: string;
  source: InputSource;
  event?: Event;
  /** Asks the owner for another value of this key through the same `change`, like an undo. Changes only. */
  rewrite?: (value: unknown, init: ChangeInit) => boolean;
}

export type ChangeListener = (notice: ChangeNotice) => void;

interface ChangeBus {
  listeners: Set<ChangeListener>;
  /** The source `withSource` set for the changes it runs. */
  cause: InputSource | undefined;
}

// One bus per page, shared by every copy of this module (Vite HMR can load two), like the input tracker.
const bus = ((globalThis as Record<symbol, unknown>)[Symbol.for('acc.sdk.changeBus@1')] ??= {
  listeners: new Set<ChangeListener>(),
  cause: undefined,
}) as ChangeBus;

/** Hears every change, commit and dispatch that goes through, until the returned function runs. For `core/observe`. */
export function listenChanges(listener: ChangeListener): () => void {
  bus.listeners.add(listener);
  return () => {
    bus.listeners.delete(listener);
  };
}

/** Runs `run` with `source` as the cause of the changes it makes. `withSource` in `core/observe` is the public name. */
export function runWithCause<T>(source: InputSource | undefined, run: () => T): T {
  const outer = bus.cause;
  bus.cause = source;
  try {
    return run();
  } finally {
    bus.cause = outer;
  }
}

function notify(notice: ChangeNotice): void {
  for (const listener of [...bus.listeners]) {
    try {
      listener(notice);
    } catch (error) {
      // An observer's mistake never breaks the change that already went through.
      console.error(error);
    }
  }
}

// An agent's call, and every change it causes, reports the agent. Otherwise an explicit source, then the event's,
// then the cause `withSource` set, then `programmatic`.
const sourceFor = (init: ChangeInit): InputSource =>
  bus.cause === 'agent' ? 'agent' : (init.source ?? (init.event ? sourceOf(init.event) : (bus.cause ?? 'programmatic')));

const capitalize = (key: string) => key.charAt(0).toUpperCase() + key.slice(1);

const callbackOf = (options: unknown, name: string): ((...args: unknown[]) => void) | undefined => {
  const value = (options as Record<string, unknown> | undefined)?.[name];
  return typeof value === 'function' ? (value as (...args: unknown[]) => void) : undefined;
};

export function createDetails<R extends string>(init: ChangeInit<R>): ChangeDetails<R> {
  let canceled = false;
  return {
    reason: init.reason,
    event: init.event,
    source: sourceFor(init),
    cancel() {
      canceled = true;
    },
    get canceled() {
      return canceled;
    },
  };
}

/**
 * Returns `change(key, value, init)`, which asks to change a state value: it calls `on<Key>Change(value, details)`
 * first, then writes the value unless the callback canceled it or the app controls the key. Returns whether the
 * request went through: false when the value is the same, when it was canceled, and when the callback redirected to
 * another value (the redirect wins; a redirect back to the stored value changes nothing and notifies no one).
 */
export function createChange<O, S extends object>(context: ChangeContext<O, S>) {
  trackInput();
  // Re-entrancy (review XF-04): a callback that asks for the value already in flight for its key gets `true` without a
  // second call (no endless recursion), and a callback that redirects to another value wins over the outer write.
  const inFlight = new Map<string, { value: unknown }>();
  const latest = new Map<string, number>();
  let epochs = 0;
  return function change<K extends keyof S & string>(key: K, value: S[K], init: ChangeInit): boolean {
    if (context.destroyed?.()) return false;
    // Read before the callback, and only while someone listens to the bus (a quiet page reads the store once).
    const previous = bus.listeners.size ? context.store.get()[key] : undefined;
    const pending = inFlight.get(key);
    if (pending && Object.is(pending.value, value)) return true;
    // The same value is no change, unless another change for this key is in flight: then asking for the value the
    // store holds is a redirect back to it (validation that refuses the new value), and it must win.
    const stored = context.store.get()[key];
    if (!pending && Object.is(stored, value)) return false;
    const details = createDetails(init);
    const epoch = ++epochs;
    inFlight.set(key, { value });
    try {
      callbackOf(context.options(), `on${capitalize(key)}Change`)?.(value, details);
    } finally {
      if (pending) inFlight.set(key, pending);
      else inFlight.delete(key);
    }
    if (details.canceled) return false;
    // A newer change for this key went through during the callback: it wrote its value, so this one stops here. It
    // went through only if the store ended on the value it asked for.
    if ((latest.get(key) ?? 0) > epoch) return Object.is(context.store.get()[key], value);
    latest.set(key, epoch);
    // A redirect back to the value the store held is no change: it wins over the outer write, but nothing changed, so
    // the bus hears nothing and the call says so.
    if (pending && Object.is(stored, value)) return false;
    if (!context.isControlled?.(key)) context.store.set({ [key]: value } as unknown as Partial<S>);
    // The change went through and is the newest for its key (a redirect returned above), so the bus hears it.
    if (bus.listeners.size) {
      notify({
        kind: 'change',
        owner: context,
        store: context.store,
        key,
        value,
        previous,
        reason: details.reason,
        source: details.source,
        event: details.event,
        rewrite: (next, again) => change(key, next as S[K], again),
      });
    }
    return true;
  };
}

/**
 * Returns `commit(key, value, init)`, which reports the final value when an interaction ends (a drag released, an
 * edit confirmed) through `on<Key>Commit`. Use `change` for each step and `commit` once at the end.
 */
export function createCommit<O, S extends object>(context: Pick<ChangeContext<O, S>, 'options' | 'store' | 'destroyed'>) {
  trackInput();
  return function commit<K extends keyof S & string>(key: K, value: S[K], init: ChangeInit): void {
    if (context.destroyed?.()) return;
    const details: CommitDetails = {
      reason: init.reason,
      event: init.event,
      source: sourceFor(init),
    };
    callbackOf(context.options(), `on${capitalize(key)}Commit`)?.(value, details);
    if (bus.listeners.size) notify({ kind: 'commit', owner: context, store: context.store, key, value, reason: details.reason, source: details.source, event: details.event });
  };
}

/**
 * Calls an action option that isn't state, like `onDelete`, with change details. Returns `true` when the callback
 * canceled the action. After the owner was destroyed it calls nothing and returns `true` (the action did not run).
 */
export function dispatch<O>(context: { options(): O; destroyed?(): boolean }, option: string, value: unknown, init: ChangeInit): boolean {
  if (context.destroyed?.()) return true;
  const details = createDetails(init);
  callbackOf(context.options(), option)?.(value, details);
  if (!details.canceled && bus.listeners.size) {
    notify({ kind: 'dispatch', owner: context, key: option, value, reason: details.reason, source: details.source, event: details.event });
  }
  return details.canceled;
}
