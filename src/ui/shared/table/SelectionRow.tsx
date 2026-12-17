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
 * A table's selection actions as its last row, in place of a floating pill toolbar. If the table has an average row in
 * its footer, this row replaces it.
 *
 * - Place: the host renders it right after the table's scroller (`AdkScrollX`), where a table's foot goes, so a wide table never scrolls it sideways. It shows while rows are selected and is gone otherwise.
 * - A band: 48px, a table row's height, in the card's inset fill (surface-dim, the run's Average band's), with no line: the
 *   fill parts it from the rows. In a card table it runs edge to edge and square, and index.css pulls it onto the card's
 *   bottom border, so as the table's last row it takes the card's bottom corners; outside a section card it reaches 8px
 *   past the text with the row highlight's 12px ends.
 * - Sticky on the page scroller's bottom while the table runs past the fold, so the actions stay in reach of a box checked
 *   at the top; at the table's end it sits in its place. It paints over the rows that pass under it.
 * - Content: "N selected" on the content edge; the host's actions (labeled `on-surface` buttons) at the row's end; then ✕,
 *   whose glyph's box ends on the content edge. A ✕ pressed from the keys hands focus to the first box that was checked,
 *   since the row leaves with the selection.
 * - `replaces`: the table's foot row (an eval run's Average) steps aside while this row shows, so the row takes the band's
 *   place at once and only its words fade in; elsewhere it folds open and shut with the shared fold (`useAccReveal`).
 * - Placement and margins are inline styles: the row mounts on a press, and a class the page hasn't drawn yet would make
 *   the runtime Tailwind compile on that frame.
 */
import React, { useContext, useRef } from 'react';
import { AnimatePresence, motion, PresenceContext, useReducedMotion } from 'framer-motion';
import { cn } from '../../../lib/utils.ts';
import { HeaderIconButton } from '../HeaderIconButton.tsx';
import { useReveal } from '../Disclosure.tsx';
import { ACC_ROW_SHAPE } from '../hoverInk.ts';
import { ACC_EASE_GLIDE } from '../motion.ts';
import { SectionCardContext } from '../calm/SectionCard.tsx';

/** Sticky on the page scroller's bottom, over the rows that pass under it. */
const STICKY: React.CSSProperties = { position: 'sticky', bottom: 0, zIndex: 1 };
/** The band's fill: the card's inset fill, as the run's Average band paints it. */
const BAND: React.CSSProperties = { backgroundColor: 'var(--sys-color-surface-dim)' };
/** 12px between the count and the actions, the actions at the row's end, ✕'s glyph box on the content edge. */
const COUNT_GAP: React.CSSProperties = { marginInlineEnd: 12 };
const ACTIONS_END: React.CSSProperties = { marginInlineStart: 'auto' };
const CLEAR_PULL: React.CSSProperties = { marginInlineEnd: -8 };

interface AccSelectionRowProps {
  /** The band's id (`<page>-bulk`); its ✕ is `<id>-clear`. */
  id: string;
  /** How many rows are selected; the row shows while it is above 0. */
  count: number;
  /** The count in words ("2 selected"): the visible text and the toolbar's name. */
  label: string;
  /** ✕'s name and tooltip ("Clear selection"). */
  clearLabel: string;
  onClear: () => void;
  /** It takes the place of the table's foot row while it shows, so it mounts in place with no fold. */
  replaces?: boolean;
  /** The selection's actions, in order. */
  children: React.ReactNode;
}

export const SelectionRow: React.FC<AccSelectionRowProps> = ({ id, count, label, clearLabel, onClear, replaces = false, children }) => {
  const card = useContext(SectionCardContext);
  const reveal = useReveal();
  const reduceMotion = useReducedMotion();
  const rowRef = useRef<HTMLDivElement>(null);
  const clear = (e: React.MouseEvent) => {
    // A press from the keys (`detail` 0) hands focus to the first box that was checked: this row leaves with the selection.
    const box = e.detail === 0 ? rowRef.current?.parentElement?.querySelector<HTMLInputElement>('input[type="checkbox"]:checked') : null;
    onClear();
    if (box) window.requestAnimationFrame(() => box.focus());
  };
  const band = (
    <div id={id} role="toolbar" aria-label={label} className={card ? 'px-6' : cn('px-2', ACC_ROW_SHAPE)} style={BAND}>
      <motion.div
        className="flex h-12 min-w-0 items-center gap-1"
        initial={replaces && !reduceMotion ? { opacity: 0 } : false}
        animate={{ opacity: 1, transition: { duration: 0.15, ease: ACC_EASE_GLIDE } }}
      >
        <span className="whitespace-nowrap body-medium tabular-nums text-ui-on-surface" style={COUNT_GAP}>
          {label}
        </span>
        <div className="flex min-w-0 items-center gap-1" style={ACTIONS_END}>
          {children}
        </div>
        <HeaderIconButton id={`${id}-clear`} icon="close" label={clearLabel} onClick={clear} style={CLEAR_PULL} />
      </motion.div>
    </div>
  );
  const reach = card ? '-mx-6' : '-mx-2';
  if (replaces) {
    if (count <= 0) return null;
    // A host inside `AnimatePresence initial={false}` (the page's view switch) would hand the words its `initial={false}`
    // and skip the fade: the row arrives after that first render, so it takes no presence of its own.
    return (
      <div ref={rowRef} data-acc-selection-row="" className={reach} style={STICKY}>
        <PresenceContext.Provider value={null}>{band}</PresenceContext.Provider>
      </div>
    );
  }
  return (
    <AnimatePresence initial={false}>
      {count > 0 && (
        <motion.div key="selection" ref={rowRef} data-acc-selection-row="" {...reveal} className={cn(reveal.className, reach)} style={STICKY}>
          {band}
        </motion.div>
      )}
    </AnimatePresence>
  );
};
