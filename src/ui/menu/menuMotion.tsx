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

import React from 'react';
import { motion, useIsPresent, useReducedMotion } from 'framer-motion';

/**
 * The floating Menu's open / close motion, after
 * animate-ui's Radix dropdown menu: the menu fades in while it scales up from
 * 95% at the corner nearest its trigger (the Menu's `origin-*` class), and
 * closes the same way.
 *
 * Tuned for how often menus open (tens of times a day, so fast and subtle):
 * 180ms in on a strong ease-out rather than the built-in `easeOut`, and a
 * quicker 120ms out so the page answers a pick at once. A transform string
 * rather than `scale`, so it runs on the compositor. Reduced motion: opacity
 * only.
 *
 * `instant` (a hover menu): no entrance at all, the menu
 * is there in its final state; it leaves with a 120ms fade to 99% on the
 * hover cards' curve (`shared/calm/accHover.ts`, whose own fade is 100ms),
 * none under reduced motion.
 */
const EASE_OUT_STRONG = [0.23, 1, 0.32, 1] as const;

/**
 * The floating menu's frame: fixed, its 0 0 20px themed glow, 8px above and below, a column, and
 * `MENU_FLOAT_INSET` (8px sides on the 12px float corner) unless the rows reach edge to edge. A float that holds a form
 * in the menu's look (a header filter's fields, `HeaderFilter`) takes the same frame from here.
 */
export const MENU_FLOAT_BASE = 'fixed py-2 shadow-[0_0_20px_0_var(--sys-color-elevation-1)] overflow-hidden flex flex-col';
export const MENU_FLOAT_INSET = 'px-2 rounded-medium';
/** The floating menu's row box: the rows' scroller under the frame (and under a search field). The select's popup shares it. */
export const MENU_ROWS = 'flex-1 overflow-y-auto min-h-0 flex flex-col';
/** The Design Layer's `easeReveal`, the hover cards' exit. */
const EASE_REVEAL = [0.22, 1, 0.36, 1] as const;

export const useMenuMotion = (instant = false) => {
  const reduce = !!useReducedMotion();
  if (instant) {
    return {
      initial: false as const,
      // No transform at rest so open hover menus stay off a compositor layer and keep subpixel text AA.
      animate: { opacity: 1, transform: 'none' },
      exit: reduce
        ? { opacity: 0, transition: { duration: 0 } }
        : { opacity: 0, transform: 'scale(0.99)', transition: { duration: 0.12, ease: EASE_REVEAL } },
    };
  }
  if (reduce) {
    return {
      initial: { opacity: 0 },
      animate: { opacity: 1, transition: { duration: 0.15 } },
      exit: { opacity: 0, transition: { duration: 0.1 } },
    };
  }
  return {
    initial: { opacity: 0, transform: 'scale(0.95)' },
    // Clear the identity transform once open so Chrome drops the compositor layer and keeps crisp subpixel text.
    animate: { opacity: 1, transform: 'scale(1)', transition: { duration: 0.18, ease: EASE_OUT_STRONG }, transitionEnd: { transform: 'none' } },
    exit: { opacity: 0, transform: 'scale(0.95)', transition: { duration: 0.12, ease: EASE_OUT_STRONG } },
  };
};

/**
 * The floating menu's surface. While it animates out it is no longer a menu:
 * it drops `role="menu"`, leaves the accessibility tree and the Tab order
 * (`inert`) and ignores the pointer. Code that looks for an open menu (`[role="menu"]`, e.g. a popover
 * deferring Escape to its nested dropdown) skips it, and a click during the
 * fade can't pick an item twice. It carries the SDK's presence phase as
 * `data-state` (`open`, then `closing` while it fades), the attribute the SDK's
 * checks and census read (`createPresence`).
 */
export const MenuSurface = React.forwardRef<HTMLDivElement, React.ComponentProps<typeof motion.div>>(
  ({ role, style, ...props }, ref) => {
    const isPresent = useIsPresent();
    return (
      <motion.div
        ref={ref}
        data-state={isPresent ? 'open' : 'closing'}
        {...props}
        role={isPresent ? role : undefined}
        aria-hidden={isPresent ? props['aria-hidden'] : true}
        // Inert while it leaves: a browser keeps `aria-hidden` content in the Tab order, so a Tab that closed the menu
        // could land on its roving stop, which then unmounts and drops focus to the page (review M1).
        inert={isPresent ? props.inert : true}
        style={isPresent ? style : { ...style, pointerEvents: 'none' }}
      />
    );
  },
);

MenuSurface.displayName = 'MenuSurface';
