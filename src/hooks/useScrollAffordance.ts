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

/* eslint-disable react-hooks/set-state-in-effect --
 * react-hooks/set-state-in-effect: effects here sync local UI state from props/route/DOM measurements (reset-on-open, caret/scroll measurement). These are the intended use of an effect; the cascading-render concern does not apply.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';

/**
 * useScrollAffordance
 * --------------------
 * Single source of truth for the "there's more content to scroll" affordance
 * used by the composer menus (the Add menu's Skills / Connected apps flyouts,
 * the `@` mention menu, the `/` slash-command menu, and the agent-canvas
 * AddMenu sub-menus).
 *
 * It tracks whether a scroll container has hidden content above and/or below
 * and returns an inline `maskImage` that fades ONLY the edge(s) that actually
 * have more content. The bottom fade reads as a "peek" cue (the last visible
 * row fades into nothing); the top fade appears once you've scrolled. Pair it
 * with the `.scroll-thin` class so a precise scrollbar shows during scrolling.
 *
 * For capping a menu to N visible rows, see the companion pure helper
 * `measureItemCapHeight` below — that lives outside the hook because the menu
 * primitives need to fold the cap into their own positioning math
 * synchronously (the menus open upward, so an async cap would make them jump).
 *
 * Why a hook (not a component): the menus are built on two different Menu
 * primitives plus several hand-rolled hover popouts, so the logic can't live
 * in one wrapper. Centralizing it here keeps every menu behaving identically
 * and prevents the call sites from drifting.
 *
 * Usage (hand-rolled scroll container):
 *   const { setScrollNode, maskStyle } = useScrollAffordance({ deps: [items.length] });
 *   <div ref={setScrollNode} className="overflow-y-auto scroll-thin" style={maskStyle}>…</div>
 *
 * Usage (an existing RefObject scroll container, e.g. inside a primitive):
 *   <div ref={(n) => { existingRef.current = n; setScrollNode(n); }} style={maskStyle}>…</div>
 */

/** Selectable menu rows carry this marker (see MenuItem.tsx); headers do not. */
export const MENU_ITEM_SELECTOR = '[data-ge-menu-item="true"]';

/**
 * Compute the scroll-container height that shows `maxVisibleItems` rows, cutting
 * the next row at its fractional point (e.g. `8.5` → 8 full rows + a half-cut
 * 9th). Returns `null` when there aren't enough rows to need a cap. Measured
 * from live DOM offsets, so it's exact regardless of row height and ignores
 * non-item rows (e.g. section headers) that sit between items.
 *
 * Pure + synchronous on purpose: the menu primitives call this inside their
 * positioning layout-effect so the menu is sized AND anchored correctly on the
 * first paint (important for menus that open upward).
 */
export function measureItemCapHeight(
  container: HTMLElement | null,
  maxVisibleItems: number,
  itemSelector: string = MENU_ITEM_SELECTOR
): number | null {
  if (!container || !maxVisibleItems || maxVisibleItems <= 0) return null;
  const rows = container.querySelectorAll<HTMLElement>(itemSelector);
  const whole = Math.floor(maxVisibleItems);
  const frac = maxVisibleItems - whole;
  // The row we cut is at 0-based index `whole` (the (whole+1)-th item). If it
  // doesn't exist, everything fits — no cap needed.
  const target = rows[whole];
  if (!target) return null;

  const containerTop = container.getBoundingClientRect().top;
  const scrollTop = container.scrollTop;
  const targetRect = target.getBoundingClientRect();
  // Absolute offset of the target row's top within the scroll content
  // (scroll-independent: adding scrollTop compensates for current scroll pos).
  const targetTopWithin = targetRect.top - containerTop + scrollTop;
  const cap = targetTopWithin + targetRect.height * frac;
  return Math.max(0, Math.ceil(cap));
}

export interface UseScrollAffordanceOptions {
  /**
   * When false the hook is inert (no listeners, empty mask). Lets a shared
   * primitive expose the affordance as an opt-in prop without changing
   * behavior for every existing consumer.
   */
  enabled?: boolean;
  /**
   * Re-measure overflow whenever any of these change — e.g. a filtered list
   * length, or a sub-menu push/pop that swaps the scroll content.
   */
  deps?: React.DependencyList;
  /** Size of the fade gradient at each overflowing edge, in px. */
  fadePx?: number;
}

export interface ScrollAffordance {
  /** Callback ref to attach to the scrollable element. */
  setScrollNode: (node: HTMLElement | null) => void;
  /**
   * Inline style carrying a dynamic edge-fade mask. Empty when nothing is
   * clipped, so a menu that fits shows no fade at all.
   */
  maskStyle: React.CSSProperties;
  /** Whether there is hidden content above / below right now. */
  edges: { top: boolean; bottom: boolean };
  /** Imperatively re-check overflow (listeners cover most cases). */
  recheck: () => void;
}

const EMPTY_MASK: React.CSSProperties = {};

export function useScrollAffordance(
  options: UseScrollAffordanceOptions = {}
): ScrollAffordance {
  const { enabled = true, deps = [], fadePx = 28 } = options;

  const [node, setNode] = useState<HTMLElement | null>(null);
  const [edges, setEdges] = useState({ top: false, bottom: false });

  const recheck = useCallback(() => {
    if (!node) return;
    const { scrollTop, scrollHeight, clientHeight } = node;
    // 1px tolerance avoids flicker from sub-pixel rounding.
    const top = scrollTop > 1;
    const bottom = Math.ceil(scrollTop + clientHeight) < scrollHeight - 1;
    setEdges((prev) =>
      prev.top === top && prev.bottom === bottom ? prev : { top, bottom }
    );
  }, [node]);

  // Bind scroll/resize listeners to the live node. Re-runs whenever the node
  // or `enabled` changes (the node arrives via a callback ref → state).
  useEffect(() => {
    if (!enabled || !node) {
      setEdges((prev) => (prev.top || prev.bottom ? { top: false, bottom: false } : prev));
      return;
    }

    recheck();
    // One more pass after first paint, in case layout/fonts settle late.
    const raf = requestAnimationFrame(recheck);

    node.addEventListener('scroll', recheck, { passive: true });
    const ro = new ResizeObserver(recheck);
    ro.observe(node);
    // Content height can change without the container resizing (e.g. the list
    // grows); observing the first child catches that.
    if (node.firstElementChild) ro.observe(node.firstElementChild);
    window.addEventListener('resize', recheck);

    return () => {
      cancelAnimationFrame(raf);
      node.removeEventListener('scroll', recheck);
      ro.disconnect();
      window.removeEventListener('resize', recheck);
    };
  }, [enabled, node, recheck]);

  // Re-measure when caller-provided content deps change.
  useEffect(() => {
    recheck();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- caller-provided dependency list triggers re-measurement.
  }, deps);

  const maskStyle = useMemo<React.CSSProperties>(() => {
    if (!enabled || (!edges.top && !edges.bottom)) return EMPTY_MASK;
    const topStop = edges.top ? 'transparent' : 'black';
    const bottomStop = edges.bottom ? 'transparent' : 'black';
    const mask = `linear-gradient(to bottom, ${topStop} 0%, black ${fadePx}px, black calc(100% - ${fadePx}px), ${bottomStop} 100%)`;
    return { maskImage: mask, WebkitMaskImage: mask };
  }, [enabled, edges.top, edges.bottom, fadePx]);

  return { setScrollNode: setNode, maskStyle, edges, recheck };
}
