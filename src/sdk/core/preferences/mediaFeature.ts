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
 * A media query as a readable, subscribable value. Every reader of one query on one window shares one
 * `MediaQueryList` and one `change` listener, so a page with two hundred readers costs one listener per query.
 */

/** System preference queries the SDK reads. Style by the same queries in CSS; read them here for behavior. */
export const MEDIA_FEATURES = {
  dark: '(prefers-color-scheme: dark)',
  reducedMotion: '(prefers-reduced-motion: reduce)',
  moreContrast: '(prefers-contrast: more)',
  forcedColors: '(forced-colors: active)',
  reducedTransparency: '(prefers-reduced-transparency: reduce)',
} as const;

/**
 * ACC's window and pointer queries (`src/ui/shared/viewport.ts`, `ui/menu/MenuItem.tsx`, `index.css`): phone width
 * below Tailwind `sm`, narrow below `lg`, coarse-pointer touch targets (44px) below 1024px, and the tap-to-push
 * submenu on a phone without hover.
 */
export const ACC_MEDIA_QUERIES = {
  compact: '(max-width: 639px)',
  narrow: '(max-width: 1023px)',
  coarseTouch: '(pointer: coarse) and (max-width: 1023px)',
  tapSubmenu: '(hover: none) and (max-width: 639px)',
} as const;

/** One window's list for one query, its listeners, and whether the browser knows the feature. */
export interface SharedQuery {
  list: MediaQueryList;
  /** False when the browser reports the query as `not all` (an unknown feature). */
  supported: boolean;
  matches(): boolean;
  /** Adds a listener; the first one attaches the window's single `change` listener. Returns its removal. */
  listen(listener: () => void): () => void;
  /** How many readers listen now (a count gate for tests). */
  size(): number;
}

// Lists per window, made by that window's `matchMedia`: a polyfill installed later (or a test's fake) starts afresh.
const byView = new WeakMap<Window, { matchMedia: Window['matchMedia']; lists: Map<string, SharedQuery> }>();

const viewOf = (view?: Window): Window | undefined => view ?? (typeof window === 'undefined' ? undefined : window);

function attach(list: MediaQueryList, handler: () => void): () => void {
  if (typeof list.addEventListener === 'function') {
    list.addEventListener('change', handler);
    return () => list.removeEventListener('change', handler);
  }
  // Safari before 14 has only the older pair.
  const legacy = list as MediaQueryList & { addListener?: (h: () => void) => void; removeListener?: (h: () => void) => void };
  legacy.addListener?.(handler);
  return () => legacy.removeListener?.(handler);
}

/** The shared list for `query` on `view`, made on first use. Undefined without a window or `matchMedia`. */
export function sharedQuery(query: string, view?: Window): SharedQuery | undefined {
  const target = viewOf(view);
  if (!target || typeof target.matchMedia !== 'function') return undefined;
  let entry = byView.get(target);
  if (!entry || entry.matchMedia !== target.matchMedia) byView.set(target, (entry = { matchMedia: target.matchMedia, lists: new Map() }));
  const lists = entry.lists;
  const existing = lists.get(query);
  if (existing) return existing;
  let list: MediaQueryList;
  try {
    list = target.matchMedia(query);
  } catch {
    return undefined;
  }
  if (!list) return undefined;
  const listeners = new Set<() => void>();
  let detach: (() => void) | null = null;
  const notify = () => {
    for (const listener of [...listeners]) listener();
  };
  const shared: SharedQuery = {
    list,
    supported: list.media !== 'not all',
    matches: () => list.matches,
    listen(listener) {
      const entry = () => listener();
      listeners.add(entry);
      if (!detach) detach = attach(list, notify);
      return () => {
        if (listeners.delete(entry) && listeners.size === 0 && detach) {
          detach();
          detach = null;
        }
      };
    },
    size: () => listeners.size,
  };
  lists.set(query, shared);
  return shared;
}

export interface MediaFeatureState {
  /** Whether the query matches; `initial` where it can't be read. */
  matches: boolean;
  /** False without a window, without `matchMedia`, or for a feature the browser doesn't know. */
  known: boolean;
}

export interface MediaFeatureOptions {
  /** What to assume where the query can't be read. Defaults to false. */
  initial?: boolean;
  view?: Window;
}

export interface MediaFeature {
  readonly query: string;
  readonly initialState: MediaFeatureState;
  /** The same object until the answer changes. */
  get(): MediaFeatureState;
  subscribe(listener: (state: MediaFeatureState) => void): () => void;
}

/**
 * A media query as state, like `createMediaFeature(MEDIA_FEATURES.forcedColors)`. Forced colors and more contrast
 * go through here, sharing the window's one list per query with every other reader.
 */
export function createMediaFeature(query: string, options: MediaFeatureOptions = {}): MediaFeature {
  const initial = options.initial ?? false;
  const initialState: MediaFeatureState = { matches: initial, known: false };
  let state = initialState;
  const read = (): MediaFeatureState => {
    const shared = sharedQuery(query, options.view);
    if (!shared?.supported) return initialState;
    const matches = shared.matches();
    if (state.matches !== matches || !state.known) state = { matches, known: true };
    return state;
  };
  return {
    query,
    initialState,
    get: read,
    subscribe(listener) {
      const shared = sharedQuery(query, options.view);
      if (!shared?.supported) return () => {};
      let last = read();
      return shared.listen(() => {
        const next = read();
        if (next === last) return;
        last = next;
        listener(next);
      });
    },
  };
}
