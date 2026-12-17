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
 * Lists update themselves; a pill floating over the table's top brings in new rows, as a
 * social feed does.
 *
 * A page checks for new rows in the background (`ACC_POLL_MS`, paused while the tab is hidden) and never moves the rows
 * on screen: a row already shown takes its latest values in place, a new one waits, and a pill over the table says how
 * many, the social feed's "Show N new posts". A press takes them in at once. The first rows, a change of what the list is
 * of (`scope`) and the mount's own fetch come in at once, so nothing waits behind a pill the person never saw.
 */
import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Icon } from '../../styles/Icons.tsx';
import { cn } from '../../lib/utils.ts';
import { accNewRowsShow } from '../../copy.ts';
import { ACC_FLOAT_SURFACE } from './elevation.ts';
import { ACC_EASE_GLIDE } from './motion.ts';
import { ACC_FOCUS_RING } from './hoverInk.ts';

/** The pill's height: a 36px float, the UI kit small button's. */
const PILL_H = 36;
/** A table row's height (the one table style), so the pill rests centred on the first body row. */
const ROW_H = 48;
/** How far under the sticky column header the pill holds once the table scrolls past its rest (UI kit m). */
const STUCK_GAP = 12;
/** The page column's top inset, where a scrolled-back section's title lands. */
const PAGE_INSET = 24;
/** The scroller's padding under the table (`AdkScrollX`'s `py-2`): the frame's content box ends this far past it. */
const FRAME_PAD = 8;
/**
 * Where the pill's top rests in the table's frame (`AdkScrollX`): the scroller's 8px, the header row (a card table's
 * `--acc-table-band`, else the 32px header row), then half the room a row leaves around the pill, so it centres on the
 * first body row.
 */
const REST = `(var(--acc-table-band, 32px) + ${FRAME_PAD + (ROW_H - PILL_H) / 2}px)`;
/**
 * The room the float's box takes at the frame's top: down to the pill's bottom, plus the scroller's 8px under the table.
 * The host hands it to the frame with the pill (`AdkScrollX float={{ node, room: ACC_NEW_ROWS_ROOM }}`), whose scroller
 * gives it back, so the rows keep their place.
 */
export const ACC_NEW_ROWS_ROOM = `calc(${REST} + ${PILL_H + FRAME_PAD}px)`;
/**
 * The float's box, an inline style (it mounts with the table): sticky on the page scroller, as tall as its room, the pill
 * at the foot of its content, 8px of padding under it. The box keeps its room in the flow (the frame's scroller gives it
 * back), so its margin box holds the pill: once the table scrolls past the pill's rest the pill holds `STUCK_GAP` under
 * the sticky column header over the rows passing beneath, until the table's last row takes it away. It paints above the
 * sticky header and resize edges (z 11) and takes no pointer, so the rows under its box stay live.
 */
const FLOAT: React.CSSProperties = {
  position: 'sticky',
  top: `calc(var(--acc-table-band, 32px) + ${STUCK_GAP}px - ${REST})`,
  zIndex: 11,
  height: ACC_NEW_ROWS_ROOM,
  paddingBottom: FRAME_PAD,
  display: 'flex',
  alignItems: 'flex-end',
  justifyContent: 'center',
  pointerEvents: 'none',
};
/** The class primer: never shown (an inline style outranks the pill's `inline-flex`), only read by the runtime Tailwind. */
const PRIMER: React.CSSProperties = { display: 'none' };
/**
 * The pill: a level-2 float (`ACC_FLOAT_SURFACE`: the bright fill, the raised edge, glow 1), 36px, full round; the glyph
 * and the words in Body M ink; the state layer on `::before`, over the fill and under the words (the raised edge holds
 * `::after`), 8% on hover and 12% pressed; the 2px on-surface ring 2px outside it on keyboard focus.
 */
const PILL = cn(
  ACC_FLOAT_SURFACE,
  'pointer-events-auto inline-flex h-9 shrink-0 cursor-pointer items-center gap-2 whitespace-nowrap rounded-full ps-3 pe-4 body-medium text-ui-on-surface',
  "before:pointer-events-none before:absolute before:inset-0 before:-z-10 before:rounded-[inherit] before:content-[''] before:transition-colors before:duration-short3 before:ease-standard hover:before:bg-ui-state-hover active:before:bg-ui-state-pressed",
  ACC_FOCUS_RING,
);
/** In: from 8px above at 96%, fading, 200ms on the glide; out: fading to 96% in 120ms. */
const HIDDEN = { opacity: 0, transform: 'translateY(-8px) scale(0.96)' };
const SHOWN = { opacity: 1, transform: 'translateY(0px) scale(1)', transition: { duration: 0.2, ease: ACC_EASE_GLIDE } };
const GONE = { opacity: 0, transform: 'translateY(0px) scale(0.96)', pointerEvents: 'none' as const, transition: { duration: 0.12, ease: ACC_EASE_GLIDE } };
/** Reduced motion: the fade alone. */
const FADE_IN = { opacity: 1, transition: { duration: 0.12, ease: ACC_EASE_GLIDE } };
const FADE_OUT = { opacity: 0, pointerEvents: 'none' as const, transition: { duration: 0.12, ease: ACC_EASE_GLIDE } };

/**
 * After a press the rows come in at the table's top. When the table has scrolled past it (the pill held under the
 * scroller's top), the page scrolls back: to the section's top when the table sits in a titled section (Logs All's
 * Entries), else to the page's top. Reduced motion jumps.
 */
const revealTableTop = (frame: HTMLElement | null, smooth: boolean) => {
  const scroller = frame?.closest<HTMLElement>('[data-acc-zoom-scroller]');
  if (!frame || !scroller) return;
  const view = scroller.getBoundingClientRect();
  if (frame.getBoundingClientRect().top >= view.top) return;
  const section = frame.closest('section');
  const top = section ? scroller.scrollTop + section.getBoundingClientRect().top - view.top - PAGE_INSET : 0;
  scroller.scrollTo({ top: Math.max(0, top), behavior: smooth ? 'smooth' : 'auto' });
};

/**
 * The new-rows pill: "↑ 3 new sessions" floating over the table's top, the social feed's "Show N new posts". The host
 * hands it to its table's frame with its room (`AdkScrollX float={{ node, room: ACC_NEW_ROWS_ROOM }}`), which draws it
 * before the scroller and outside it: a wide table never scrolls it sideways, the scroller's overflow never clips its
 * glow, and its sticky box reads the page scroller.
 * - Place: centred on the table's visible width; at rest centred on the first body row, floating over it, so no row
 *   moves; once the table scrolls past that, it holds 16px under the page scroller's top over the rows passing beneath,
 *   until the table's last row takes it away.
 * - Motion: it drops in from 8px above at 96%, fading, over 200ms, and fades out at 96% in 120ms; reduced motion fades
 *   only. Its words change in place as the count grows.
 * - A press takes the rows in, and when the table had scrolled past its top the page scrolls back to it; from the
 *   keyboard `focusId` (the newest row) takes focus. At 0 the pill goes. Assistive tech hears it once, when it appears,
 *   from a status region outside the table.
 * - Its classes are on the page from the table's first render (a hidden primer), so the runtime Tailwind compiles
 *   nothing on the frame the pill arrives.
 */
export const NewRowsPill: React.FC<{
  id: string;
  /** How many rows wait: 0 shows no pill. */
  count: number;
  /** Its words: "3 new sessions" (copy.ts). */
  label: string;
  onShow: () => void;
  /** The element a keyboard press focuses once the rows are in: the newest row. */
  focusId?: string;
}> = ({ id, count, label, onShow, focusId }) => {
  const reduce = useReducedMotion();
  const shown = count > 0;
  // The last words stay, so a leaving pill never reads "0 new sessions".
  const [words, setWords] = useState(label);
  if (shown && label !== words) setWords(label);
  // Said once, when it appears; a count that grows doesn't speak again.
  const [said, setSaid] = useState('');
  if (shown && !said) setSaid(label);
  if (!shown && said) setSaid('');
  const press = (e: React.MouseEvent<HTMLButtonElement>) => {
    const keyboard = e.detail === 0;
    const frame = e.currentTarget.closest<HTMLElement>('[data-acc-scrollx]');
    onShow();
    requestAnimationFrame(() => {
      revealTableTop(frame, !reduce);
      if (keyboard && focusId) document.getElementById(focusId)?.focus({ preventScroll: true });
    });
  };
  return (
    <div data-acc-new-rows="" style={FLOAT}>
      <span aria-hidden data-acc-class-primer="" className={PILL} style={PRIMER} />
      <AnimatePresence initial={false}>
        {shown && (
          <motion.button
            key="pill"
            type="button"
            id={id}
            aria-label={accNewRowsShow(words)}
            onClick={press}
            className={PILL}
            initial={reduce ? { opacity: 0 } : HIDDEN}
            animate={reduce ? FADE_IN : SHOWN}
            exit={reduce ? FADE_OUT : GONE}
          >
            <Icon size={20} aria-hidden>
              arrow_upward
            </Icon>
            <span data-acc-new-rows-words="">{words}</span>
          </motion.button>
        )}
      </AnimatePresence>
      {createPortal(
        <span role="status" className="sr-only">
          {said}
        </span>,
        document.body,
      )}
    </div>
  );
};
