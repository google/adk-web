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
import { useReducedMotion } from 'framer-motion';
import { Icon } from '../../styles/Icons.tsx';
import { cn } from '../../lib/utils.ts';
import { ACC_ACCORDION, ACC_ACCORDION_EXIT, ACC_ACCORDION_QUICK, ACC_ACCORDION_QUICK_EXIT } from './canvasMotion.ts';

/**
 * The shared disclosure motion (replacing animate-ui's
 * rise-and-wipe): every fold in the settings panels, the canvas
 * popover and the projects panel.
 *
 * - The body's height runs between 0 and its own height while its content only
 *   fades (`ACC_ACCORDION`, 250ms open and 200ms close on the strong ease-out). The
 *   content never travels: no rise, no slide, no wipe, so on fold the rows fade
 *   out where they are instead of sliding against the closing edge.
 * - The chevron points down while folded and turns 180° to point up while open.
 * - `useAccReveal('quick')` runs the same fold at 250ms open / 200ms close on the standard curve, for a fold toggled
 *   many times a day (the Logs row's JSON).
 *
 * Reduced motion: the body only fades and the chevron flips without turning.
 */

const CLOSED = { height: 0, opacity: 0 };

/** Reveal props for a disclosure body's `motion.div`, inside `AnimatePresence`. */
export const useReveal = (speed: 'default' | 'quick' = 'default') => {
  const reduce = !!useReducedMotion();
  if (reduce) {
    return {
      initial: { opacity: 0 },
      animate: { opacity: 1 },
      exit: { opacity: 0 },
      transition: { duration: 0.12 },
      className: 'overflow-hidden',
    };
  }
  if (speed === 'quick') {
    return {
      initial: CLOSED,
      animate: { height: 'auto', opacity: 1 },
      exit: { height: 0, opacity: 0, transition: ACC_ACCORDION_QUICK_EXIT },
      transition: ACC_ACCORDION_QUICK,
      className: 'overflow-hidden',
    };
  }
  return {
    initial: CLOSED,
    animate: { height: 'auto', opacity: 1 },
    exit: { height: 0, opacity: 0, transition: ACC_ACCORDION_EXIT },
    transition: ACC_ACCORDION,
    className: 'overflow-hidden',
  };
};

interface AccDisclosureChevronProps {
  open: boolean;
  /** Glyph size; the weight follows from it (`<Icon>`). */
  size?: number;
  className?: string;
}

/** The disclosure arrow: down while folded, turned 180° while open (150ms on the strong ease-out; 200ms ease-in-out before). */
export const DisclosureChevron: React.FC<AccDisclosureChevronProps> = ({ open, size = 20, className }) => (
  <Icon
    aria-hidden
    size={size}
    className={cn(
      'transition-transform duration-short3 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none',
      open && 'rotate-180',
      className,
    )}
  >
    keyboard_arrow_down
  </Icon>
);
