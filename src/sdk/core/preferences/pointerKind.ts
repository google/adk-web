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

/**
 * The device's pointers, from the `pointer`, `hover`, `any-pointer` and `any-hover` media features, for behavior such
 * as opening on tap where nothing hovers. Style with the same media queries in CSS instead. Every pointer kind on a
 * window shares the window's lists and their listeners (`mediaFeature.ts`).
 */
import { followIn, type PreferenceStore } from './preference.ts';
import { sharedQuery, type SharedQuery } from './mediaFeature.ts';

/** `fine` (mouse, trackpad, stylus), `coarse` (a finger), `none`, or `unknown` before it is known. */
export type PointerPrecision = 'fine' | 'coarse' | 'none' | 'unknown';
export type PointerHover = 'hover' | 'none' | 'unknown';

export interface PointerKindState {
  /** The primary pointer's precision: `coarse` on a phone. */
  pointer: PointerPrecision;
  hover: PointerHover;
  /** The most precise of all pointers (`fine` for a tablet with a trackpad). */
  anyPointer: PointerPrecision;
  anyHover: PointerHover;
}

export interface PointerKindOptions {
  /** What a server and the first render assume; fields left out are `unknown`. `pointerKindOf` guesses from a request. */
  initial?: Partial<PointerKindState>;
  view?: Window;
  /** Server rendering: start at `initial` and read the device once something subscribes. */
  hydrate?: boolean;
}

export interface PointerKind {
  readonly initialState: PointerKindState;
  /** The same object until something changes. */
  get(): PointerKindState;
  /** Hears a change, like a mouse plugged into a tablet. */
  subscribe(listener: (state: PointerKindState) => void): () => void;
  follow<K extends string>(store: PreferenceStore<K, PointerKindState>, key: K): () => void;
}

const QUERIES = {
  pointerFine: '(pointer: fine)',
  pointerCoarse: '(pointer: coarse)',
  pointerNone: '(pointer: none)',
  hover: '(hover: hover)',
  hoverNone: '(hover: none)',
  anyFine: '(any-pointer: fine)',
  anyCoarse: '(any-pointer: coarse)',
  anyNone: '(any-pointer: none)',
  anyHover: '(any-hover: hover)',
  anyHoverNone: '(any-hover: none)',
} as const;

type Lists = Record<keyof typeof QUERIES, SharedQuery | undefined>;

// A browser that doesn't know a feature matches none of its values: that reads as unknown.
const on = (list: SharedQuery | undefined) => Boolean(list?.supported && list.matches());
const precision = (fine?: SharedQuery, coarse?: SharedQuery, none?: SharedQuery): PointerPrecision =>
  on(fine) ? 'fine' : on(coarse) ? 'coarse' : on(none) ? 'none' : 'unknown';
const hovering = (hover?: SharedQuery, none?: SharedQuery): PointerHover => (on(hover) ? 'hover' : on(none) ? 'none' : 'unknown');

const same = (a: PointerKindState, b: PointerKindState) =>
  a.pointer === b.pointer && a.hover === b.hover && a.anyPointer === b.anyPointer && a.anyHover === b.anyHover;

/** The device's pointers as state. Read it with `get`, `subscribe`, `follow`, or `usePreference` in React. */
export function createPointerKind(options: PointerKindOptions = {}): PointerKind {
  const initialState: PointerKindState = { pointer: 'unknown', hover: 'unknown', anyPointer: 'unknown', anyHover: 'unknown', ...options.initial };
  const lists = (): Lists | undefined => {
    const probe = sharedQuery(QUERIES.pointerFine, options.view);
    if (!probe) return undefined;
    return Object.fromEntries(Object.entries(QUERIES).map(([name, query]) => [name, sharedQuery(query, options.view)])) as Lists;
  };
  const read = (q: Lists): PointerKindState => ({
    pointer: precision(q.pointerFine, q.pointerCoarse, q.pointerNone),
    hover: hovering(q.hover, q.hoverNone),
    anyPointer: precision(q.anyFine, q.anyCoarse, q.anyNone),
    anyHover: hovering(q.anyHover, q.anyHoverNone),
  });
  let state = initialState;
  let subscribed = false;
  const get = (): PointerKindState => {
    if (options.hydrate && !subscribed) return state;
    const q = lists();
    if (!q) return state;
    const next = read(q);
    if (!same(state, next)) state = next;
    return state;
  };

  const listeners = new Set<(state: PointerKindState) => void>();
  let stops: (() => void)[] = [];
  let last: PointerKindState | undefined;
  const notify = () => {
    const next = get();
    if (next === last) return;
    last = next;
    for (const listener of [...listeners]) listener(next);
  };

  const kind: PointerKind = {
    initialState,
    get,
    subscribe(listener) {
      const entry = (current: PointerKindState) => listener(current);
      listeners.add(entry);
      if (listeners.size === 1) {
        subscribed = true;
        last = state;
        const q = lists();
        stops = q ? Object.values(q).flatMap((list) => (list ? [list.listen(notify)] : [])) : [];
        notify();
      }
      return () => {
        if (!listeners.delete(entry) || listeners.size > 0) return;
        stops.forEach((stop) => stop());
        stops = [];
      };
    },
    follow: (store, key) => followIn({ get, subscribe: kind.subscribe }, store, key, options.hydrate),
  };
  return kind;
}

/**
 * A guess at the pointer from a `Sec-CH-UA-Mobile` request header: a finger without hover on a phone (`?1`), a mouse
 * otherwise (`?0`). Only Chromium sends it; without it the guess is empty.
 */
export function pointerKindOf(mobileHint: string | null | undefined): Partial<PointerKindState> {
  const hint = mobileHint?.trim();
  if (hint === '?1') return { pointer: 'coarse', hover: 'none' };
  if (hint === '?0') return { pointer: 'fine', hover: 'hover' };
  return {};
}

/**
 * Whether a pointer event may start hover intent (a hover card, a tooltip, a hover-only drag start). ACC's rule, one
 * place instead of 24 `pointerType` reads: a touch never hovers; a mouse and a pen do. A hybrid laptop is judged per
 * event, so switching from the trackpad to the screen needs no device state. Set `strict` for ACC's icon effects,
 * which also refuse an unknown pointer type.
 */
export function isHoverPointer(event: { pointerType?: string } | null | undefined, options: { strict?: boolean } = {}): boolean {
  const type = event?.pointerType;
  if (type === 'touch') return false;
  if (options.strict) return type === 'mouse' || type === 'pen';
  return true;
}

/** Whether the device can hover now, for a choice made without an event (show hover-only actions at rest when not). */
export const canHover = (state: PointerKindState): boolean => state.anyHover === 'hover' || (state.anyHover === 'unknown' && state.hover !== 'none');
