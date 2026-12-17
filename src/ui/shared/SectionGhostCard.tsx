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
 * Full-opacity dashed placeholder card placed at the tail of a section in inline edit mode and staged new sections.
 *
 * Draws its 1px dashed outline exclusively through the shared preview-edge owner (`PREVIEW_EDGES` + `ACC_CARD_EDGE`
 * in `index.css`) on an inset `aria-hidden` layer that inherits connected card group corners, so the
 * outer button keeps a clean, non-conflicting keyboard focus ring (`ACC_FOCUS_RING`) and full opacity (`opacity-100`).
 */
import React, { useRef } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { cn } from '../../lib/utils.ts';
import { Icon } from '../../styles/Icons.tsx';
import { PREVIEW_EDGES } from './addSlot.ts';
import { ACC_GRID_REFLOW } from './canvasMotion.ts';
import { ACC_CARD_EDGE } from './card.ts';
import { ACC_ACTION_GLYPH } from './HeaderIconButton.tsx';
import { ACC_FOCUS_RING } from './hoverInk.ts';

export interface SectionGhostCardProps {
  /** DOM id for the ghost card button. */
  id: string;
  /** Primary action label rendered in Body M (`on-surface`). */
  title: string;
  /** Secondary hint rendered in Body S (`on-surface-variant`). */
  subtitle: string;
  /** Accessible name for the button. */
  ariaLabel: string;
  /** Connected card group corner classes. Defaults to `'rounded-card'`. */
  corners?: string;
  /** Optional layout or grid-placement classes from the host. */
  className?: string;
  /** Runs when the person activates the ghost card to add a card or metric. */
  onClick: () => void;
}

export const SectionGhostCard: React.FC<SectionGhostCardProps> = ({
  id,
  title,
  subtitle,
  ariaLabel,
  corners = 'rounded-card',
  className,
  onClick,
}) => (
  <button
    id={id}
    type="button"
    aria-label={ariaLabel}
    data-section-ghost-card=""
    onClick={onClick}
    className={cn(
      PREVIEW_EDGES,
      'group/ghost relative flex min-h-[132px] w-full flex-1 flex-col items-center justify-center gap-1.5 px-6 py-6 text-center',
      'opacity-100 bg-transparent hover:bg-ui-state-hover active:bg-ui-state-pressed',
      'transition-colors duration-short3 ease-standard motion-reduce:transition-none',
      corners,
      ACC_FOCUS_RING,
      className,
    )}
  >
    <span
      aria-hidden
      data-section-ghost-edge=""
      className={cn(
        'pointer-events-none absolute inset-0 rounded-[inherit]',
        ACC_CARD_EDGE,
        'group-hover/ghost:[--sys-color-on-surface-variant:var(--sys-color-on-surface)]',
      )}
    />
    <Icon aria-hidden size={ACC_ACTION_GLYPH} className="text-ui-on-surface">
      add_2
    </Icon>
    <span className="body-medium text-ui-on-surface">{title}</span>
    <span className="body-small text-ui-on-surface-variant">{subtitle}</span>
  </button>
);

export interface SectionGhostRowProps {
  /** Whether the full-width ghost card row is open below the section's cards. */
  open: boolean;
  /** True when cards sit above the ghost row (adds the 4px connected-group seam). */
  gap?: boolean;
  /** Explicit reduced-motion override; falls back to `useReducedMotion()`. */
  reduce?: boolean;
  /** Disables pointer interaction while a card above is actively dragged. */
  inert?: boolean;
  className?: string;
  children: React.ReactNode;
}

const GHOST_ROW_OPEN_TRANSITION = {
  height: { duration: ACC_GRID_REFLOW.ghostOpenMs / 1000, ease: ACC_GRID_REFLOW.bezier },
} as const;

const GHOST_ROW_CLOSE_TRANSITION = {
  height: { duration: ACC_GRID_REFLOW.ghostCloseMs / 1000, ease: ACC_GRID_REFLOW.bezier },
} as const;

const GHOST_CARD_FADE_IN = {
  duration: ACC_GRID_REFLOW.ghostFadeInMs / 1000,
  delay: ACC_GRID_REFLOW.ghostFadeInDelayMs / 1000,
  ease: [0.23, 1, 0.32, 1] as const,
};

const GHOST_CARD_FADE_OUT = {
  duration: ACC_GRID_REFLOW.ghostFadeOutMs / 1000,
  delay: 0,
  ease: [0.23, 1, 0.32, 1] as const,
};

/**
 * Full-width smooth vertical reveal host for `SectionGhostCard` directly below a section's cards in inline edit mode.
 *
 * Opens and closes its height shell on `ACC_GRID_REFLOW` while keeping the ghost card inside at its natural fixed
 * height (so dashed edges never crawl and the closing edge never slices label text). Leaves `overflow: visible` at
 * rest so keyboard focus rings (`ACC_FOCUS_RING`) never clip.
 */
export const SectionGhostRow: React.FC<SectionGhostRowProps> = ({
  open,
  gap = true,
  reduce: explicitReduce,
  inert = false,
  className,
  children,
}) => {
  const prefersReduce = !!useReducedMotion();
  const reduce = explicitReduce ?? prefersReduce;
  const rowRef = useRef<HTMLDivElement | null>(null);

  return (
    <AnimatePresence initial={false}>
      {open && (
        <motion.div
          ref={rowRef}
          key="section-ghost-row"
          data-section-ghost-row=""
          initial={reduce ? false : { height: 0, overflow: 'clip' }}
          animate={reduce ? { height: 'auto', overflow: 'visible' } : { height: 'auto', transition: GHOST_ROW_OPEN_TRANSITION }}
          exit={reduce ? { height: 'auto', overflow: 'visible' } : { height: 0, transition: GHOST_ROW_CLOSE_TRANSITION }}
          onAnimationStart={() => {
            if (!reduce && rowRef.current) rowRef.current.style.overflow = 'clip';
          }}
          onAnimationComplete={() => {
            if (rowRef.current) rowRef.current.style.overflow = 'visible';
          }}
          className={cn('min-w-0', inert && 'pointer-events-none', className)}
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{
              opacity: 1,
              transition: reduce ? { duration: ACC_GRID_REFLOW.reducedFadeMs / 1000 } : GHOST_CARD_FADE_IN,
            }}
            exit={{
              opacity: 0,
              transition: reduce ? { duration: ACC_GRID_REFLOW.reducedFadeMs / 1000 } : GHOST_CARD_FADE_OUT,
            }}
            className={cn('flex min-w-0', gap && 'pt-[4px]')}
          >
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
