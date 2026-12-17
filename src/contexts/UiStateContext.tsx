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

import React, { createContext, useContext, useState, useCallback, useEffect, useMemo, useRef } from 'react';
import { ACC_SHORTCUTS } from '../sdk/core/platform/shortcuts.ts';
import { clearWebStorage, storageItem } from '../platform/storage/webStorage.ts';
import { useAccShortcuts } from './accShortcuts.ts';

/**
 * Viewport width below which the left nav rail auto-collapses to icon-only.
 * Raised to 1080px so iPad landscape (1024px) and iPad portrait (768px..834px)
 * automatically collapse the left navigation rail across the app, giving
 * priority to center content and right panels.
 *
 * The user can still manually expand at narrow widths via toggleNav(); their
 * choice is remembered until the next narrow-edge crossing.
 */
export const NAV_COLLAPSE_BREAKPOINT_PX = 1080;

/**
 * Hysteresis deadband (px) above the active collapse breakpoint before the
 * rail auto-expands back. Dragging near the breakpoint boundary never flickers
 * collapse/expand; dragging deliberately wider by >= 48px cleanly restores it.
 */
export const NAV_EXPAND_HYSTERESIS_PX = 48;

/** Persisted expanded/collapsed choice for the left panel (remembered across sessions and agents). */
export const NAV_EXPANDED_STORAGE_KEY = 'acc.navRail.expanded';

// Stored as the text `true` or `false`. Blocked or full storage keeps the choice for this visit (`webStorage.ts`).
const navExpandedItem = () => storageItem(NAV_EXPANDED_STORAGE_KEY);
const readStoredNavExpanded = (): boolean => navExpandedItem().get() !== 'false';
const writeStoredNavExpanded = (expanded: boolean): void => {
  navExpandedItem().set(String(expanded));
};

const matchesNarrowBreakpoint = (bp: number): boolean => {
  if (typeof window === 'undefined') return false;
  if (typeof window.matchMedia === 'function') {
    return window.matchMedia(`(max-width: ${bp - 1}px)`).matches;
  }
  return false;
};


interface UiStateContextType {
  // Navigation
  isNavExpanded: boolean;
  setIsNavExpanded: (expanded: boolean, options?: { persist?: boolean }) => void;
  toggleNav: () => void;
  activeNav: string | null;
  setActiveNav: (nav: string | null) => void;

  // Tools & Overlays
  isInspectorActive: boolean;
  setIsInspectorActive: (active: boolean) => void;
  toggleInspector: () => void;

  // Auto-collapse nav restore
  autoCollapseNav: () => void;
  restoreNavAfterAutoCollapse: () => void;
  clearAutoCollapseRestore: () => void;

  // Viewport width (px) below which the left nav rail auto-collapses. Defaults
  // to NAV_COLLAPSE_BREAKPOINT_PX; routes that need a roomier threshold can
  // raise it while mounted and reset it on unmount.
  setNavCollapseBreakpoint: (px: number) => void;
}

const UiStateContext = createContext<UiStateContextType | undefined>(undefined);

export const UiStateProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // Navigation State. The setter is kept synchronous so the inline
  // `--nav-rail-width` CSS variable on the outer flex container commits in
  // the same frame as the click — that's what drives the nav rail's width
  // transition. Heavy downstream consumers read this value through context;
  // memoizing the context value avoids unnecessary downstream re-renders.
  //
  // Initial value is responsive and persisted:
  // if the viewport is narrower than NAV_COLLAPSE_BREAKPOINT_PX at mount,
  // start collapsed so the rail doesn't crush content on narrow screens;
  // otherwise restore the user's saved expanded/collapsed choice (default true).
  // Dual matchMedia listeners below keep this in sync with later resizes.
  const [isNavExpanded, setIsNavExpandedState] = useState(() => {
    if (typeof window === 'undefined') return true; // SSR-safe
    return !matchesNarrowBreakpoint(NAV_COLLAPSE_BREAKPOINT_PX) && readStoredNavExpanded();
  });
  // Auto-collapse nav restore tracking. Shared between (a) per-feature
  // auto-collapse (e.g. modal/overlay open) and (b) viewport-driven
  // auto-collapse (below NAV_COLLAPSE_BREAKPOINT_PX).
  const navExpandedBeforeAutoCollapseRef = useRef<boolean | null>(null);
  const manualExpandBelowBpRef = useRef(false);
  const navCollapseBreakpointRef = useRef(NAV_COLLAPSE_BREAKPOINT_PX);
  const isNavExpandedRef = useRef(isNavExpanded);
  useEffect(() => {
    isNavExpandedRef.current = isNavExpanded;
  }, [isNavExpanded]);

  const setIsNavExpanded = useCallback((expanded: boolean, { persist = true }: { persist?: boolean } = {}) => {
    isNavExpandedRef.current = expanded;
    manualExpandBelowBpRef.current = expanded && matchesNarrowBreakpoint(navCollapseBreakpointRef.current);
    setIsNavExpandedState(expanded);
    if (persist) writeStoredNavExpanded(expanded);
  }, []);
  // The active viewport breakpoint that governs nav auto-collapse. Starts at
  // the global default; route components can raise it while mounted so their
  // screens collapse the rail at a roomier width, then reset it on unmount.
  const [navCollapseBreakpoint, setNavCollapseBreakpointState] = useState(NAV_COLLAPSE_BREAKPOINT_PX);
  const [activeNav, setActiveNav] = useState<string | null>(null);

  // Tools State
  const [isInspectorActive, setIsInspectorActive] = useState(false);

  // Debug shortcuts, on the product's shortcut rule (`contexts/accShortcuts.ts`). The Option/Alt letters stay out of
  // text fields: on many Mac layouts Option types a character (Option+L is "@" on German), and Option+L wipes storage.
  // Each stays out while a modal is open.
  useAccShortcuts([
    { keys: ACC_SHORTCUTS.inspector, run: () => setIsInspectorActive((prev) => !prev) },
    // Clears localStorage and sessionStorage, so the reload reads as a genuine fresh visit.
    {
      keys: ACC_SHORTCUTS.clearStorage,
      run: () => {
        clearWebStorage();
        window.location.reload();
      },
    },
    {
      keys: ACC_SHORTCUTS.newChat,
      allowInInput: true,
      run: () => {
        window.location.hash = '#/';
      },
    },
  ]);

  const autoCollapseNav = useCallback(() => {
    if (navExpandedBeforeAutoCollapseRef.current === null) {
      navExpandedBeforeAutoCollapseRef.current = isNavExpandedRef.current;
    }
    isNavExpandedRef.current = false;
    setIsNavExpandedState(false);
  }, []);

  const restoreNavAfterAutoCollapse = useCallback(() => {
    if (navExpandedBeforeAutoCollapseRef.current !== null) {
      const restored = navExpandedBeforeAutoCollapseRef.current;
      isNavExpandedRef.current = restored;
      setIsNavExpandedState(restored);
      navExpandedBeforeAutoCollapseRef.current = null;
    }
  }, []);

  const clearAutoCollapseRestore = useCallback(() => {
    navExpandedBeforeAutoCollapseRef.current = null;
  }, []);

  // Viewport-driven auto-collapse with hysteresis: when the viewport crosses
  // below navCollapseBreakpoint, collapse the rail and remember the prior
  // expanded state. When it crosses above navCollapseBreakpoint +
  // NAV_EXPAND_HYSTERESIS_PX, restore (only if it was auto-collapsed). Dual
  // edge-triggered matchMedia listeners prevent boundary jitter and honor
  // manual expansions at narrow widths until the next narrow-edge crossing.
  //
  // The breakpoint is dynamic: a route (e.g. CustomizeView) can raise it while
  // mounted so its screens collapse the rail at a roomier width, then reset it
  // on unmount.
  //
  // First run mirrors the original seed-only behavior: the useState initializer
  // already chose the correct initial state for the DEFAULT breakpoint, so we
  // don't actively toggle — we just seed the restore ref if we mounted narrow
  // (so a later widen can restore to expanded). A breakpoint changed at runtime
  // (e.g. entering/leaving a Customize route) is re-evaluated where it is set,
  // in `setNavCollapseBreakpoint` below; this effect only moves the listeners.
  const didInitNavMediaRef = useRef(false);
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mqCollapse = window.matchMedia(`(max-width: ${navCollapseBreakpoint - 1}px)`);
    const mqExpand = window.matchMedia(`(min-width: ${navCollapseBreakpoint + NAV_EXPAND_HYSTERESIS_PX}px)`);
    if (!didInitNavMediaRef.current) {
      didInitNavMediaRef.current = true;
      // Seed the restore ref with the persisted preference if we mounted narrow
      if (mqCollapse.matches && navExpandedBeforeAutoCollapseRef.current === null) {
        navExpandedBeforeAutoCollapseRef.current = readStoredNavExpanded();
      }
    }
    const onCollapseChange = (e: MediaQueryListEvent) => {
      if (e.matches) {
        manualExpandBelowBpRef.current = false;
        autoCollapseNav();
      }
    };
    const onExpandChange = (e: MediaQueryListEvent) => {
      if (e.matches) {
        manualExpandBelowBpRef.current = false;
        restoreNavAfterAutoCollapse();
      }
    };
    mqCollapse.addEventListener('change', onCollapseChange);
    mqExpand.addEventListener('change', onExpandChange);
    return () => {
      mqCollapse.removeEventListener('change', onCollapseChange);
      mqExpand.removeEventListener('change', onExpandChange);
    };
  }, [navCollapseBreakpoint, autoCollapseNav, restoreNavAfterAutoCollapse]);

  // Moves the breakpoint and checks the rail against the new one at once, so it
  // collapses or restores without waiting for a resize. Setting the breakpoint
  // it already has checks nothing, and an explicit manual expand while narrow
  // is honored until the viewport widens past the expand threshold.
  const setNavCollapseBreakpoint = useCallback((px: number) => {
    if (px === navCollapseBreakpointRef.current) return;
    navCollapseBreakpointRef.current = px;
    setNavCollapseBreakpointState(px);
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    if (window.matchMedia(`(max-width: ${px - 1}px)`).matches) {
      if (!(isNavExpandedRef.current && manualExpandBelowBpRef.current)) {
        autoCollapseNav();
      }
    } else {
      manualExpandBelowBpRef.current = false;
      restoreNavAfterAutoCollapse();
    }
  }, [autoCollapseNav, restoreNavAfterAutoCollapse]);

  // Another tab's pick (or a cleared store) reaches this one. A write from this page reports the value it already shows.
  useEffect(() => navExpandedItem().subscribe((value) => {
    const expanded = value !== 'false';
    isNavExpandedRef.current = expanded;
    setIsNavExpandedState(expanded);
  }), []);

  const toggleNav = useCallback(() => {
    const next = !isNavExpandedRef.current;
    isNavExpandedRef.current = next;
    manualExpandBelowBpRef.current = next && matchesNarrowBreakpoint(navCollapseBreakpointRef.current);
    setIsNavExpandedState(next);
    writeStoredNavExpanded(next);
  }, []);
  const toggleInspector = useCallback(() => setIsInspectorActive(prev => !prev), []);

  const handleSetActiveNav = useCallback((nav: string | null) => {
    setActiveNav(nav);
  }, []);

  const value = useMemo(() => ({
    isNavExpanded,
    setIsNavExpanded,
    toggleNav,
    activeNav,
    setActiveNav: handleSetActiveNav,
    isInspectorActive,
    setIsInspectorActive,
    toggleInspector,
    autoCollapseNav,
    restoreNavAfterAutoCollapse,
    clearAutoCollapseRestore,
    setNavCollapseBreakpoint,
  }), [
    isNavExpanded,
    setIsNavExpanded,
    activeNav,
    handleSetActiveNav,
    isInspectorActive,
    toggleNav,
    toggleInspector,
    autoCollapseNav,
    restoreNavAfterAutoCollapse,
    clearAutoCollapseRestore,
    setNavCollapseBreakpoint,
  ]);

  return (
    <UiStateContext.Provider value={value}>
      {children}
    </UiStateContext.Provider>
  );
};

export const useOptionalUiState = (): UiStateContextType | undefined => useContext(UiStateContext);

export const useUiState = () => {
  const context = useContext(UiStateContext);
  if (context === undefined) {
    throw new Error('useUiState must be used within a UiStateProvider');
  }
  return context;
};
