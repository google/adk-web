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

// Small presentation helpers shared by the thread items, cards and composer.
import { PersonAvatar as CollabPersonAvatar } from './PersonAvatar.tsx';
import React, { createContext, useContext, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { Icon } from '../../../styles/Icons.tsx';
import { CircularProgressIndicator } from '../../progress-indicators/CircularProgressIndicator.tsx';
import type { Person } from './person.ts';
import { CHAT_CARD_SURFACE, CHAT_CARD_TITLE, CHAT_INSET_BOTTOM, CHAT_INSET_TOP, CHAT_INSET_X } from '../chatStyles.ts';

export const cn = (...classes: (string | undefined | null | false)[]) => classes.filter(Boolean).join(' ');

/** Fill `{token}` placeholders in a copy constant. */
export function fillCopy(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (m, key: string) => (key in vars ? String(vars[key]) : m));
}

/**
 * One left edge for the whole conversation. The thread insets its column by
 * THREAD_GUTTER (the chat box's host should use the same inset), and every card
 * insets its content by CARD_X. Rows with a hover/selected fill sit in a
 * CARD_ROWS list inside CARD_X, and each CARD_ROW reaches its fill 12px past
 * the content column on both sides, so the content stays on the column.
 * Top and bottom, a card's first block pads CHAT_INSET_TOP and its last block
 * CHAT_INSET_BOTTOM (the chat inset, 20/16, the prompt bubble's); CardHeader and CardFooter
 * already do. A card that ends on a CARD_ROWS list closes with CARD_ROWS_END.
 */
export const THREAD_GUTTER = 'px-6';
const CARD_X = CHAT_INSET_X;
/**
 * A list of filled rows, 4px apart (not full bleed).
 * Inside CARD_X it spans 36 to W-8: 12px either side of the content column, so
 * the fills reach past the content without touching the card's edges. (The
 * offset sits on the list, not the rows, because Collapse clips its children.)
 */
export const CARD_ROWS = 'ml-4 -mr-3 flex flex-col gap-1';
/**
 * Bottom of a card that ends on a CARD_ROWS list: 4px here + 12px row padding
 * puts the last row's text 16px from the edge.
 */
export const CARD_ROWS_END = 'pb-1';

/** Emphasized-decelerate, matching the `emphasized-decelerate` motion token. */
const ENTRY_EASE = [0.05, 0.7, 0.1, 1] as const;

/**
 * UI kit focus ring: 2px on-surface outline, 2px offset (UI kit/components/button).
 */
export const FOCUS_RING =
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-on-surface';

/**
 * The card grid, the UI kit Processing card's: the header glyph alone in a
 * lead column, and everything under the header on the title's edge.
 *
 *   20   40 48                                     W-20
 *   │glyph│ │ title                          [tag] │
 *   │ 20px│8│ subtitle                             │
 *           │ content: rows, marks, lists, wells,  │
 *           │ tables, footers                      │
 *
 * - The lead column (20–40, center 30) holds the header glyph only (CardHeader,
 *   ProcessingCard's top row), 8px (CARD_LEAD_GAP) from the title.
 * - Everything under the header starts at the content column (48, the title's
 *   x) via CARD_TITLE_INDENT inside CARD_X, marks included (marks
 *   in the lead column read as aligned with the icon, not the title; UI kit
 *   indents the status list to the title edge, markers and all).
 * - A small mark (a 20px glyph, logo, choice indicator, status icon) sits in a
 *   CardLead slot at the start of its row, 8px (CARD_LEAD_GAP) from its text,
 *   so row text lands at 76.
 * - A person is a 32px avatar (CARD_AVATAR_SIZE), 12px (CARD_AVATAR_GAP) from a
 *   two-line lockup: name in Body M, role in Body S on-surface-variant (a
 *   20px avatar reads as too small).
 * - Trailing controls, tags and wells end at the right inset (W-20).
 * - Row fills (CARD_ROWS + CARD_ROW) are inset, not full bleed: 16px corners,
 *   reaching 12px past the content column on each side.
 * ProcessingCard `density="compact"` has the same grid built in.
 */

/** Lines that belong to the title, and everything under the header: start at the content column. */
const CARD_TITLE_INDENT = 'pl-7';

const CardIconsContext = createContext(true);
const useCardIcons = () => useContext(CardIconsContext);
/** Width of the lead column and of a row's mark slot: one 20px mark. */
const CARD_LEAD_WIDTH = 'w-5';
/** Mark → text gap, the header's glyph → title gap. */
const CARD_LEAD_GAP = 'gap-2';
/** Header glyph size, in px: one Body M line. */
const CARD_GLYPH_SIZE = 20;
/** A person's avatar in a card, in px: one name + role lockup tall, less its leading. */
const CARD_AVATAR_SIZE = 32;

const CardLead: React.FC<{ children: React.ReactNode; line?: boolean; className?: string }> = ({ children, line, className }) => (
  <span data-card-lead="" aria-hidden className={cn('flex shrink-0 items-center justify-center', CARD_LEAD_WIDTH, line && 'h-5', className)}>
    {children}
  </span>
);

/**
 * Whether an `ItemEntry` mounting now may play its entry. A thread provides `false` while it shows
 * a session it switched to or restored (switching sessions only fades the
 * thread; its rows never rise), and `true` once it's settled, so only items appended while the user
 * watches enter. Read at mount; a later change doesn't touch rows already shown.
 */
export const ItemEntryEnterContext = createContext(true);

/** Subtle fade + rise for newly appended thread items. Honors reduced motion. */
export const ItemEntry: React.FC<{ children: React.ReactNode; className?: string }> = ({ children, className }) => {
  const reduce = useReducedMotion();
  const enter = useContext(ItemEntryEnterContext);
  // Latched at mount so restored rows stay plain divs when the thread settles without remounting.
  const [animateOnMount] = useState(() => !reduce && enter);
  if (!animateOnMount) return <div className={className}>{children}</div>;
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25, ease: ENTRY_EASE }}
    >
      {children}
    </motion.div>
  );
};

/**
 * The one card frame (CHAT_CARD_SURFACE): flat surface-dim, 28px corners, no
 * stroke — the UI kit Processing card's, so a ProcessingCard and a CardShell
 * card read as the same object. On it: one accent button for the card's main
 * action, `variant="bright"` for any other button, CARD_WELL for inner fields
 * (a secondary button inside a well is `on-surface`, transparent).
 */
export const CardShell: React.FC<{
  children: React.ReactNode;
  className?: string;
  'aria-label'?: string;
}> = ({ children, className, ...rest }) => (
  <section aria-label={rest['aria-label']} className={cn('overflow-hidden', CHAT_CARD_SURFACE, className)}>
    {children}
  </section>
);

/**
 * The one card header, the Processing card's top row: a 20px glyph in the
 * lead column, 8px to the title, so every card's title starts at the same x. The
 * glyph names the card (or its status: a spinner while it works). A subtitle
 * sits 4px under the title at the title's x, in Body M muted, so a card keeps
 * two type styles (`shared/accCard.ts`).
 */
export const CardHeader: React.FC<{
  /** A ligature name, or a node (a brand logo, a spinner). Omit for no glyph: the
   *  lead column goes too, so the title and subtitle sit on CARD_X (20) and the
   *  card's content column is CARD_X (rows use CARD_ROWS_FLUSH). */
  icon?: React.ReactNode;
  title: React.ReactNode;
  /** Extra classes for the title, e.g. code font for a table name. */
  titleClassName?: string;
  /** Id for the title, so a control group can point `aria-labelledby` at it. */
  titleId?: string;
  subtitle?: React.ReactNode;
  trailing?: React.ReactNode;
}> = ({ icon: iconProp, title, titleClassName, titleId, subtitle, trailing }) => {
  const icon = useCardIcons() ? iconProp : null;
  return (
    <header className={cn('flex flex-col gap-1 pb-3', CHAT_INSET_TOP, CARD_X)}>
      {/* Top-aligned: the title's padding centers its first line on the 20px slot, so a
          wrapping title keeps the glyph (and a trailing tag) beside its first line. */}
      <div className={cn('flex items-start', CARD_LEAD_GAP)}>
        {icon != null && (
          <CardLead line className="text-ui-on-surface">
            {typeof icon === 'string' ? <Icon size={CARD_GLYPH_SIZE}>{icon}</Icon> : icon}
          </CardLead>
        )}
        <h3 id={titleId} className={cn('min-w-0 flex-1 py-[calc((1.25rem-1lh)/2)]', CHAT_CARD_TITLE, titleClassName)}>
          {title}
        </h3>
        {/* A flex box, so an inline tag can't pick up a line box's baseline gap. The
            24px tag centers on the 20px title line and overhangs it 2px each way. */}
        {trailing && <div className="flex h-5 shrink-0 items-center">{trailing}</div>}
      </div>
      {subtitle && <p className={cn(icon != null && CARD_TITLE_INDENT, 'body-medium text-ui-on-surface-variant')}>{subtitle}</p>}
    </header>
  );
};

/** Card action row on the card's bottom edge. Pass layout (gap, justify) in `className`. */
export const CardFooter: React.FC<{ children: React.ReactNode; className?: string }> = ({ children, className }) => (
  <footer className={cn('flex flex-wrap items-center', CARD_X, CHAT_INSET_BOTTOM, className)}>{children}</footer>
);

/** Indeterminate spinner: on-surface arc, matching the UI kit chat spinner. */
export const Spinner: React.FC<{ size?: number; className?: string }> = ({ size = 16, className }) => (
  <span className={cn('inline-flex shrink-0', className)} role="presentation">
    <CircularProgressIndicator isIndeterminate size={size} strokeWidth={2} className="text-ui-on-surface" />
  </span>
);

/** Same avatar as the feedback rail, so people look identical across surfaces. */
export const PersonAvatar: React.FC<{ person: Person | undefined; fallback: string; size?: number }> = ({ person, fallback, size = CARD_AVATAR_SIZE }) => (
  <CollabPersonAvatar person={person} fallbackId={fallback} size={size} />
);

/** Collapsible region using the grid-rows trick, animated with motion tokens. */
export const Collapse: React.FC<{ open: boolean; id?: string; children: React.ReactNode }> = ({ open, id, children }) => {
  // Mount lazily on first open so collapsed markers stay off the DOM until inspected, and stay mounted once opened so inner state survives re-folding.
  const [mounted, setMounted] = useState(open);
  if (open && !mounted) setMounted(true);
  return (
    <div
      id={id}
      className={cn(
        'grid transition-[grid-template-rows,opacity] duration-medium1 ease-standard motion-reduce:transition-none',
        open ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0',
      )}
      aria-hidden={!open}
      inert={!open}
    >
      <div className="min-h-0 overflow-hidden">{mounted ? children : null}</div>
    </div>
  );
};
