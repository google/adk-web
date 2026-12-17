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
 * The one state of the Home agent search.
 *
 * Home has two places for the one search: the hero field under the title, and the compact field in the top bar that
 * shows once the hero field scrolls above the fold. Both read the query and the open state from here, so typing in one
 * shows in the other, and only the field at the active anchor (the visible one) draws the dropdown.
 *
 * - Query and open state: a module store read with `useSyncExternalStore`. Nothing here persists: the recent searches
 *   persist in `features/ask/askHistory.ts`, and any later persisted value goes through `createStoredState`.
 * - Home presence: the shell mounts the bar seam (`HomeBarSearch`) only when `isHome` is true, and the seam marks Home
 *   here, so ⌘K (`AskHost`) decides by the one Home predicate without importing the navigation feature.
 * - Fields: each mounted field registers its focus by anchor; `focusHomeSearch()` focuses the visible one.
 * - Fold: the generic "is this element above the inner scroller's top" test, shared with the bar lockup
 *   (`app/shell/BarStart.tsx`), and the anchor it gives the search.
 */
import { useCallback, useSyncExternalStore } from 'react';

export type HomeSearchAnchor = 'hero' | 'bar';

export interface HomeSearchState {
  readonly query: string;
  readonly open: boolean;
}

/** The hero search field's trigger carries this attribute; its fold decides the anchor. */
export const ACC_HOME_SEARCH_ATTR = 'data-acc-home-search';
const HOME_SEARCH_SELECTORS = [`[${ACC_HOME_SEARCH_ATTR}]`] as const;
/** Scroll depth that counts as "the hero search is above the fold" when the field has no layout box (tests). */
export const ACC_HOME_SEARCH_FOLD_SCROLL_PX = 260;

const INITIAL: HomeSearchState = { query: '', open: false };
let state: HomeSearchState = INITIAL;
let onHome = false;
const fields = new Map<HomeSearchAnchor, () => void>();
let topBarToggle: (() => void) | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

const write = (next: Partial<HomeSearchState>) => {
  const merged = { ...state, ...next };
  if (merged.query === state.query && merged.open === state.open) return;
  state = merged;
  emit();
};

export const getHomeSearch = (): HomeSearchState => state;
export const setHomeSearchQuery = (query: string) => write({ query });
export const setHomeSearchOpen = (open: boolean) => write({ open });
/** Closes the dropdown and clears the query (after a pick). */
export const closeHomeSearch = () => write({ open: false, query: '' });
/** Test reset. */
export const resetHomeSearch = () => {
  state = INITIAL;
  emit();
};

export const useHomeSearch = (): HomeSearchState => useSyncExternalStore(subscribe, getHomeSearch, getHomeSearch);

/** Marks that the page is Home (the bar seam calls it while the shell shows Home). Returns the undo. */
export function markHomeSearchPage(): () => void {
  onHome = true;
  return () => {
    onHome = false;
  };
}

/** Whether the shown page is Home (any view tab, empty workspace included). */
export const homeSearchOnHome = (): boolean => onHome;

/** A mounted field registers how to focus it. Returns the unregister. */
export function registerHomeSearchField(anchor: HomeSearchAnchor, focus: () => void): () => void {
  fields.set(anchor, focus);
  return () => {
    if (fields.get(anchor) === focus) fields.delete(anchor);
  };
}

/** Focuses the visible Home field and opens its dropdown. False when no field is mounted. */
export function focusHomeSearch(): boolean {
  const anchor = getHomeSearchAnchor();
  const focus = fields.get(anchor) ?? fields.get(anchor === 'bar' ? 'hero' : 'bar');
  if (!focus) return false;
  write({ open: true });
  focus();
  return true;
}

/** Registers the non-Home inline top-bar search toggle for ⌘K (`AskHost`). Returns the unregister. */
export function registerTopBarSearchToggle(toggle: () => void): () => void {
  topBarToggle = toggle;
  return () => {
    if (topBarToggle === toggle) topBarToggle = null;
  };
}

/** Toggles the non-Home inline top-bar search when mounted. False when no inline bar search is mounted. */
export function toggleTopBarSearch(): boolean {
  if (!topBarToggle) return false;
  topBarToggle();
  return true;
}

// ---------------------------------------------------------------------------------------------------------------------
// The fold: Home scrolls inside `[data-acc-zoom-scroller]`, not the window.

/** Home's inner scroller: the one holding the hero, else the first on the page. */
export function findHomeScroller(): HTMLElement | null {
  if (typeof document === 'undefined') return null;
  const hero = document.querySelector<HTMLElement>('[data-acc-hero-mark], [data-adk-page-hero]');
  return (
    hero?.closest<HTMLElement>('[data-acc-zoom-scroller]') ??
    document.querySelector<HTMLElement>('[data-acc-zoom-scroller]')
  );
}

export interface FoldTarget {
  /** Selectors in order of preference; the first that matches inside the scroller is measured. */
  readonly selectors: readonly string[];
  /** Scroll depth that counts as past the fold when the element has no box. */
  readonly fallbackPx: number;
  /** When no selector matches: past the fold by `fallbackPx` (`'scroll'`), or never (`'never'`). */
  readonly whenMissing?: 'scroll' | 'never';
}

/** Whether the target's bottom edge sits at or above the scroller's top edge. */
export function isPastFold(scroller: HTMLElement, target: FoldTarget): boolean {
  let el: HTMLElement | null = null;
  for (const selector of target.selectors) {
    el = scroller.querySelector<HTMLElement>(selector);
    if (el) break;
  }
  if (!el && target.whenMissing === 'never') return false;
  if (el) {
    const rect = el.getBoundingClientRect();
    const scrollerRect = scroller.getBoundingClientRect();
    if (rect.height > 0 && scrollerRect.height > 0) return rect.bottom <= scrollerRect.top;
  }
  return scroller.scrollTop >= target.fallbackPx;
}

/** Any scroll on the page (capture phase reaches the inner scroller), a resize, and one frame after subscribing. */
export function subscribeHomeScroll(onStoreChange: () => void): () => void {
  document.addEventListener('scroll', onStoreChange, { capture: true, passive: true });
  window.addEventListener('resize', onStoreChange, { passive: true });
  const raf = window.requestAnimationFrame(onStoreChange);
  return () => {
    window.cancelAnimationFrame(raf);
    document.removeEventListener('scroll', onStoreChange, true);
    window.removeEventListener('resize', onStoreChange);
  };
}

const subscribeNoop = () => () => undefined;
const getFalse = () => false;

/** Reads the fold of `target` once, now. */
export function homePastFold(target: FoldTarget): boolean {
  const scroller = findHomeScroller();
  return scroller ? isPastFold(scroller, target) : false;
}

/**
 * Whether `target` has scrolled above Home's fold, live. `enabled` false answers false and listens to nothing.
 * `pageKey` re-reads the fold after a navigation (a new page has a new scroller).
 */
export function useHomePastFold(target: FoldTarget, enabled: boolean, pageKey = ''): boolean {
  const { selectors, fallbackPx, whenMissing } = target;
  const selectorKey = selectors.join('\n');
  const getSnapshot = useCallback(
    () => {
      void pageKey; // A new page key gives a new snapshot getter, so the fold is read again after a navigation.
      return enabled ? homePastFold({ selectors: selectorKey.split('\n'), fallbackPx, whenMissing }) : false;
    },
    [enabled, pageKey, selectorKey, fallbackPx, whenMissing],
  );
  return useSyncExternalStore(enabled ? subscribeHomeScroll : subscribeNoop, getSnapshot, getFalse);
}

const SEARCH_FOLD: FoldTarget = {
  selectors: HOME_SEARCH_SELECTORS,
  fallbackPx: ACC_HOME_SEARCH_FOLD_SCROLL_PX,
  whenMissing: 'never',
};

/** The anchor now: the bar once the hero search field is above the fold, else the hero. */
export const getHomeSearchAnchor = (): HomeSearchAnchor => (homePastFold(SEARCH_FOLD) ? 'bar' : 'hero');

/** The anchor, live. */
export function useHomeSearchAnchor(enabled = true): HomeSearchAnchor {
  return useHomePastFold(SEARCH_FOLD, enabled) ? 'bar' : 'hero';
}
