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

import type { Transition, Variants } from 'framer-motion';
import { ACC_CARD_CORNER_PX } from './cardCorner.ts';
import { ACC_EASE_STANDARD } from './motion.ts';

/**
 * Motion for the right-hand surfaces: the floating settings panel
 * and the canvas (two surfaces on one spot; they never morph into each other).
 *
 * - The canvas opening narrows the conversation column on a no-bounce spring
 *   (`ACC_CANVAS_MORPH`), so an interrupted move retargets from where it is.
 * - The settings panel opens and closes like animate-ui's Radix Sheet
 *   (`accSheetMotion`).
 * - A panel drilling into a sub-view pushes like a navigation stack
 *   (`accViewPush`).
 * - Groups and disclosures open like animate-ui's Radix accordion (height is
 *   the sanctioned exception; `ACC_ACCORDION`, see `AccDisclosure.tsx`).
 * Reduced motion: no travel, opacity only.
 *
 * Put `borderRadius` in `style` (not a class) on an element framer animates,
 * so framer corrects the corners while it scales.
 */

/** Strong UI ease-out (enter / reveal). */
export const ACC_EASE_OUT_STRONG = [0.23, 1, 0.32, 1] as const;

/** The conversation column narrowing beside an opening canvas. */
export const ACC_CANVAS_MORPH: Transition = {
  type: 'spring',
  visualDuration: 0.3,
  bounce: 0,
};

/**
 * Group folds and disclosures: 250ms open and 200ms close on the strong ease-out (ease-out, under 300ms, a custom
 * curve). A 350ms ease-in-out read slow on a fold used many times a day. Height is the sanctioned exception; see
 * `AccDisclosure.tsx`.
 */
export const ACC_ACCORDION: Transition = {
  duration: 0.25,
  ease: ACC_EASE_OUT_STRONG,
};
export const ACC_ACCORDION_EXIT: Transition = { duration: 0.2, ease: ACC_EASE_OUT_STRONG };

/**
 * A fold toggled many times a day (the Logs row: quick and snappy): 250ms open and 200ms close
 * on the standard curve, the same values the header search and the panel pins use (`useAccReveal('quick')`).
 */
export const ACC_ACCORDION_QUICK: Transition = { duration: 0.25, ease: ACC_EASE_STANDARD };
export const ACC_ACCORDION_QUICK_EXIT: Transition = { duration: 0.2, ease: ACC_EASE_STANDARD };

/**
 * A section that leaves or joins a view's stack, and everything under it gliding to its new place, smooth and fluid. It starts
 * from the fold's open clock (`ACC_ACCORDION`, 250ms) and grows with the distance the page under the section travels, to
 * 450ms at most, so a tall section never crosses the page in a few frames. The curve is a symmetric ease-in-out: the
 * content under the section is on screen already and moves from rest to rest (the motion skill's curve for a move to a
 * new place on screen). Its gentle start covers the work the page does in the frames right after the commit (measured:
 * 50 to 150ms on a loaded machine), and its even middle keeps every frame's step small when a busy main thread drops
 * frames. It plays as Web Animations keyframes on `transform` and `opacity`, so the compositor runs it while React
 * commits.
 */
/** The room's and the page glide's one curve, a symmetric ease-in-out, as bezier points, defined once. */
const ROOM_CURVE = [0.45, 0, 0.55, 1] as const;

export const ACC_SECTION_ROOM = {
  /** The shortest movement, the fold's open clock (ms). */
  minMs: 250,
  /** The longest movement, for a section taller than the viewport (ms). */
  maxMs: 450,
  /** Added per pixel of travel (ms). */
  msPerPx: 0.2,
  /** The symmetric ease-in-out, as a CSS timing function. */
  easing: `cubic-bezier(${ROOM_CURVE.join(', ')})`,
  /** Reduced motion: no travel, the joining section fades in over the state-change clock (ms). */
  fadeMs: 150,
} as const;

/** The movement's duration for a travel of `px` (either direction), within `ACC_SECTION_ROOM`'s bounds. */
export const sectionRoomMs = (px: number): number =>
  Math.round(Math.min(ACC_SECTION_ROOM.maxMs, Math.max(ACC_SECTION_ROOM.minMs, ACC_SECTION_ROOM.minMs + Math.abs(px) * ACC_SECTION_ROOM.msPerPx)));

/**
 * The page's own glide around the add control, fluid and smooth when a section is added or deleted: the scroll
 * that gives the open list its room and gives it back, and the one that lands an added section. One family with the
 * stack's room (`ACC_SECTION_ROOM`): the same symmetric ease-in-out, because the page is on screen and moves from rest to
 * rest; the room's 250ms plus 0.2ms per px of travel, from 300 to 500ms, so a long glide never crosses the page in a few frames.
 * It runs as a `requestAnimationFrame` loop (`features/views/pageGlide.ts`; a scroll position has no compositor
 * animation), whose clock advances by at most `maxStepMs` per frame, so a frame the main thread delays slows the glide
 * instead of cutting it short. The list, the preview and the control fade over `fadeMs` (the state-change clock).
 */
export const ACC_PAGE_GLIDE = {
  minMs: 300,
  maxMs: 500,
  msPerPx: 0.2,
  /** The symmetric ease-in-out (`ACC_SECTION_ROOM.easing`), as bezier points. */
  bezier: ROOM_CURVE,
  /** The most the glide's clock advances in one frame (ms): three frames at 60Hz. */
  maxStepMs: 48,
  /** The list, the preview and the control fade in or out (ms). */
  fadeMs: 150,
} as const;

/** The glide's duration for a travel of `px` (either direction), within `ACC_PAGE_GLIDE`'s bounds. */
export const pageGlideMs = (px: number): number =>
  Math.round(Math.min(ACC_PAGE_GLIDE.maxMs, Math.max(ACC_PAGE_GLIDE.minMs, ACC_SECTION_ROOM.minMs + Math.abs(px) * ACC_PAGE_GLIDE.msPerPx)));

/**
 * Connected card grid reflow & inline edit ghost-row reveal: one shared organic timing family for editing a section
 * (ghost card row smoothly pushing/pulling lower content while existing cards keep their layout), deleting or adding
 * a card, and resizing cards across 12 tracks (`MetricGrid`, `BoardCards`, `SectionGhostRow`).
 */
const GRID_REFLOW_CURVE = [0.32, 0.72, 0, 1] as const;

export const ACC_GRID_REFLOW = {
  /** Organic deceleration curve for vertical room push/pull and layout glides (zero bounce). */
  bezier: GRID_REFLOW_CURVE,
  easing: `cubic-bezier(${GRID_REFLOW_CURVE.join(', ')})`,
  /** Smooth ease-out for card fades, arrivals, and exits. */
  fadeEasing: `cubic-bezier(${ACC_EASE_OUT_STRONG.join(', ')})`,
  /** Ghost row height shell open/close durations (ms). */
  ghostOpenMs: 300,
  ghostCloseMs: 240,
  /** Ghost card opacity enter/exit inside the height shell (ms): enters after room opens, exits before edge closes. */
  ghostFadeInMs: 200,
  ghostFadeInDelayMs: 50,
  ghostFadeOutMs: 110,
  /** Deleted card receding clone exit (ms). */
  exitCardMs: 150,
  /** Newly added / undone card arrival (ms). */
  enterCardMs: 220,
  enterCardDelayMs: 45,
  /** Calm cross-row wrap handoff (ms) — avoids distracting diagonal fly-across over sibling cards. */
  wrapExitMs: 130,
  wrapEnterMs: 200,
  wrapEnterDelayMs: 45,
  /** Critically damped spring parameters for discrete reflows and active drag resize steps. */
  dragResizeMs: 240,
  dragResizeStiffness: 780,
  /** Reduced motion pure-fade duration (ms). */
  reducedFadeMs: 120,
} as const;

/**
 * damping 34 is 0.95 of critical, so the panel is within 2px by about 300ms and at rest by about 360ms (measured for a
 * 340px slide) with no visible overshoot, and a reopen mid-close still turns around from where the panel is.
 */
const ACC_SHEET_SPRING: Transition = { type: 'spring', stiffness: 320, damping: 34 };

const SHEET_HIDDEN = { opacity: 0, transform: 'translateX(100%)' };
// Both shapes of "shown" name the transform. framer-motion returns a value that drops out of the target
// to its start value, so a panel switching from slide to fade while open went back off-screen.
const SHEET_SHOWN = { opacity: 1, transform: 'translateX(0%)' };
const SHEET_FADE: Transition = { duration: 0.12, ease: ACC_EASE_OUT_STRONG };

/**
 * Open / close props for the floating settings panel's `motion.div`, inside
 * `AnimatePresence`, after animate-ui's Radix Sheet: it slides in from past its
 * right edge by its own width while it fades in, and leaves the same way. A
 * transform string rather than `x`, so it runs on the compositor.
 * `travel` false (reduced motion, or the panel taking over the canvas's spot)
 * fades only.
 */
export const sheetMotion = (travel: boolean) =>
  travel
    ? {
        initial: SHEET_HIDDEN,
        animate: SHEET_SHOWN,
        exit: SHEET_HIDDEN,
        transition: ACC_SHEET_SPRING,
      }
    : {
        initial: { opacity: 0 },
        animate: SHEET_SHOWN,
        exit: { opacity: 0 },
        transition: SHEET_FADE,
      };

/**
 * `accSheetMotion` as variants keyed on `custom` (the `travel` flag), for a
 * panel whose way out is decided in the render that removes it: the settings
 * panel giving its spot to the canvas fades, it doesn't slide away.
 * AnimatePresence hands a leaving child only the props it last rendered with,
 * so pass the current `travel` as `custom` to AnimatePresence as well as to the
 * child (`initial="hidden" animate="shown" exit="hidden"`).
 */
export const sheetVariants: Variants = {
  hidden: (travel: boolean) => (travel ? { ...SHEET_HIDDEN, transition: ACC_SHEET_SPRING } : { opacity: 0, transition: SHEET_FADE }),
  shown: (travel: boolean) => ({ ...SHEET_SHOWN, transition: travel ? ACC_SHEET_SPRING : SHEET_FADE }),
};

/**
 * A panel drilling into a sub-view and back (the Playground's Settings → Model
 * selection: a `›` field into a `‹` view), as a navigation push.
 * Forward, the new view comes in from the right while the old one
 * leaves to the left; Back runs it in reverse, so the motion says where the
 * user went (spatial consistency).
 *
 * A 40px travel with a crossfade rather than a full-width slide, which reads
 * heavy in a 400px panel. Both views move together for 200ms on the strong
 * ease-out; the leaving view fades faster (120ms) so the two never read as two
 * lists at once. Ends on `transform: none`, so nothing lingers on the view.
 * Reduced motion: a crossfade. `custom` is the direction: 1 forward, -1 back.
 */
const PUSH_X = 40;
const PUSH_S = 0.2;
const PUSH: Transition = { duration: PUSH_S, ease: ACC_EASE_OUT_STRONG };
/**
 * The push's clock for a panel that hugs its content (`AccSettingsPanel`): when a drill changes the body's height,
 * the height glides on the same 200ms strong ease-out as the views, as a Web Animations timing.
 */
export const ACC_VIEW_PUSH_GLIDE = {
  duration: PUSH_S * 1000,
  easing: `cubic-bezier(${ACC_EASE_OUT_STRONG.join(', ')})`,
} as const;

export const viewPush = (reduce: boolean): Variants =>
  reduce
    ? {
        enter: { opacity: 0 },
        center: { opacity: 1, transition: { duration: 0.15 } },
        exit: { opacity: 0, transition: { duration: 0.15 } },
      }
    : {
        enter: (dir: number) => ({ opacity: 0, transform: `translateX(${dir * PUSH_X}px)` }),
        center: { opacity: 1, transform: 'translateX(0px)', transition: PUSH, transitionEnd: { transform: 'none' } },
        exit: (dir: number) => ({
          opacity: 0,
          transform: `translateX(${-dir * PUSH_X}px)`,
          transition: { ...PUSH, opacity: { duration: 0.12, ease: ACC_EASE_OUT_STRONG } },
        }),
      };

/** The canvas card's corner (UI kit large-max, `rounded-large-max`, 24px), as a number for framer's corner correction. */
export const ACC_CARD_RADIUS = ACC_CARD_CORNER_PX;
