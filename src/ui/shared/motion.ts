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

import { createContext, useContext, useEffect, useState, type CSSProperties } from 'react';
import { MotionContext, useReducedMotion, type Transition, type Variants } from 'framer-motion';

/**
 * One motion language for every page.
 *
 * The page entrance is one top-to-bottom timeline, the same on every page:
 *
 *   slot 0  header      0ms
 *   slot 1  hero        30ms
 *   slot 2–3 content    60–90ms  (cards one by one, gallery tiles by y)
 *   slot 4  chat box    120ms
 *
 * Page switches happen tens of times a day, so the entrance is quick and
 * quiet (70ms steps and a 700ms rise read as slow and distracting): ease-out,
 * never ease-in; most UI under 300ms; custom curves; faster spinners. So the
 * steps are 30ms, the fade 200ms and the rise 260ms, and the whole page settles
 * in about 380ms (`ACC_ENTRANCE_MS`). This is faster than the UI kit default
 * (40ms steps, 250ms fade, 350ms rise).
 *
 * Each section fades in and rises 8px, vertical travel only (option cards add a
 * 2% scale-up, `accOptionCard`); nothing slides sideways, so the eye reads one downward pass. The header only fades
 * (it sits on the shared top bar line and must stay put).
 *
 * Smoothness: the fade and the rise run on separate clocks of one gentle
 * ease-out (`ACC_EASE_GLIDE`). The fade resolves in 200ms so the content is
 * readable early; the rise glides on for 260ms and settles without a visible
 * stop. Both start slowly enough that no frame jumps (the old
 * emphasized-decelerate entrance covered a third of its travel in the first
 * frame). The rise animates a `transform` string, not framer's `y` shorthand,
 * so it runs on the compositor (WAAPI) and holds 60fps while the page below is
 * still mounting or decoding images.
 *
 * Delays are absolute from the page's mount, not inherited from a stagger
 * parent. A variant's own `transition.delay` overrides the delay a framer
 * parent hands its children, and several sections run their own controllers
 * (an `exit` label for AnimatePresence makes one), so a parent stagger drifts
 * section by section. A fixed slot per section keeps every page in step.
 *
 * Usage:
 *   <motion.div variants={accStagger} initial="hidden" animate="visible">
 *     <motion.header variants={accHeaderItem}>…</motion.header>
 *     <motion.div variants={accHeroItem}>…</motion.div>
 *     <AccOptionGrid … />                 // cards one by one, `accOptionCardDelay`
 *     <motion.div variants={accComposerItem}>…</motion.div>
 *   </motion.div>
 * An element that enters this way must not also take `x` / `y` / `scale` or a
 * `layout` prop: those build their own `transform` and would fight the rise.
 *
 * Under prefers-reduced-motion pass `initial={false}` so everything simply
 * appears.
 *
 * The agent pages (`AdkPage`) run the same clocks on their own frame: the title on step 0, then
 * the content 30ms apart from step 1, capped at step 4 (`adkSectionDelay`), so the last block has settled by
 * `ACC_ENTRANCE_MS`. A block that mounts after the entrance has settled (data that arrived late, a placeholder
 * replaced by a table) is no second entrance: it fades in where it stands over 200ms, with no rise, no blur and no wait
 * (`ACC_LATE_INITIAL`, `ACC_LATE_ANIMATE`).
 */

/** `easing.emphasizedDecelerate`, as a framer bezier. */
export const ACC_EASE_ENTER = [0.05, 0.7, 0.1, 1] as const;
/** `easing.standard`, for layout/resize and state changes. */
export const ACC_EASE_STANDARD = [0.2, 0, 0, 1] as const;
/**
 * The page entrance's ease-out: strong enough to feel responsive, gentle at the
 * start so nothing jumps (the craft bar's UI ease-out, `cubic-bezier(0.23, 1, 0.32, 1)`).
 * Exits take it too (ease-out, never ease-in), so a leaving element is mostly gone within its first frames; the old emphasized-accelerate exit curve is gone.
 */
export const ACC_EASE_GLIDE = [0.23, 1, 0.32, 1] as const;

/**
 * The compositor spring: critically damped, so it never overshoots, for motion that runs on the compositor as WAAPI
 * keyframes sampled from it. It started as the UI kit segmented button's spring
 * (stiffness 500, mass 1.2, settled by 450ms; that component is deleted), made faster while keeping the spring. So it
 * is stiffer (stiffness 600, mass 1), still
 * critically damped: 88% of the way by 150ms, 99.5% by 300ms, settled by 320ms. The segmented track's slide
 * (`accSegment.ts`) and the key metrics' reorder (`AccStatusGrid.tsx`) read it.
 */
const SPRING_OMEGA = Math.sqrt(600 / 1);
export const ACC_SPRING_MS = 320;
/** Keyframes sampled over `ACC_SPRING_MS`, played with linear easing. */
export const ACC_SPRING_STEPS = 24;
/** The spring's progress after `ms`: 0.55 at 75ms, 0.88 at 150ms, 0.995 at 300ms, 0.997 at 320ms. */
export const springPositionAt = (ms: number) => {
  const t = (ms / 1000) * SPRING_OMEGA;
  return 1 - (1 + t) * Math.exp(-t);
};

/** Step between entrance slots (craft bar 30–80ms; the floor, since page switches are frequent). */
export const ACC_STAGGER_S = 0.03;
/** The fade (and the blur clearing with it): 200ms. */
const FADE_S = 0.2;
/** The rise: 260ms, longer than the fade, so the content is readable while it settles. */
const RISE_S = 0.26;
/** Upward travel of an entering section, in px. */
const RISE_PX = 8;
/** The light blur an entering section clears from: enough to soften the fade, not to smear text. */
const ENTER_BLUR = 'blur(2px)';

/**
 * The fade and the rise, for a part that must name a clock (a list's own entrance, a test). Read these; never write
 * 0.25, 0.35 or 0.6 beside `ACC_EASE_GLIDE` (guarded by `motionSpeed.test.ts`).
 */
export const ACC_FADE_S = FADE_S;
export const ACC_RISE_S = RISE_S;

/** The entrance slots, top to bottom. Content spans two slots (2 and 3). */
export const ACC_SLOT = { header: 0, hero: 1, content: 2, composer: 4 } as const;

/** Seconds from the page's mount to a slot's start. */
export const slotDelay = (slot: number) => slot * ACC_STAGGER_S;

/** Milliseconds from the page's mount until its last slot (the chat box) has settled: 120 + 260 = 380. */
export const ACC_ENTRANCE_MS = Math.round((slotDelay(ACC_SLOT.composer) + RISE_S) * 1000);

/** One property's clock. No `delay` key without a delay: it would override a parent's stagger. */
const clock = (duration: number, delay?: number): Transition =>
  delay === undefined ? { duration, ease: ACC_EASE_GLIDE } : { duration, ease: ACC_EASE_GLIDE, delay };

/** The entrance transition: the fade and the blur on one clock, the rise on a longer one. */
const enterTransition = (delay?: number, fade = FADE_S, rise = RISE_S): Transition => ({
  ...clock(fade, delay),
  opacity: clock(fade, delay),
  filter: clock(fade, delay),
  transform: clock(rise, delay),
});

const risen = (px: number) => `translateY(${px}px)`;
const SECTION_HIDDEN = { opacity: 0, transform: risen(RISE_PX), filter: ENTER_BLUR };
const SECTION_SHOWN = { opacity: 1, transform: risen(0), filter: 'blur(0px)' };

/**
 * A block that mounts after its page's entrance has settled: it fades in where it stands, at
 * once, over the fade's 200ms. The transform and the filter already sit at rest (the `late` start), so they don't move.
 */
const LATE_FADE: Transition = {
  ...clock(FADE_S, 0),
  opacity: clock(FADE_S, 0),
  filter: clock(FADE_S, 0),
  transform: clock(FADE_S, 0),
};

/**
 * The page root's `initial` once its entrance has settled: a block that mounts then starts
 * transparent but already at rest (no 8px offset, no blur). A variant set that carries it names the same keys as its
 * `hidden`, so nothing is left without a start value.
 */
export const ACC_LATE_INITIAL = 'late';

/**
 * The page root's `animate` once its entrance has settled: `visible` stays first, so every key
 * keeps its target and nothing already on screen moves, and `arrive` (the same shown values on `LATE_FADE`, with no
 * delay) comes last, so it wins for a block that mounts now. A variant function can't tell a late start from its
 * `current` values (framer creates them only once the first animation starts, so `current` is empty at mount), so the
 * root names the late timeline instead. Never drop `visible` from the root's `animate` after mount: framer sends a key
 * that drops out of the target back to its start, and every block on the page would fade back out.
 */
export const ACC_LATE_ANIMATE = ['visible', 'arrive'];

/** A section's entrance at a fixed slot: fade, 8px rise, a light blur; `late` / `arrive` fade a late mount in place. */
const sectionAt = (slot: number): Variants => ({
  hidden: SECTION_HIDDEN,
  late: { ...SECTION_HIDDEN, transform: risen(0), filter: 'blur(0px)' },
  visible: { ...SECTION_SHOWN, transition: enterTransition(slotDelay(slot)) },
  arrive: { ...SECTION_SHOWN, transition: LATE_FADE },
});

/** The page root: hands `hidden → visible` down; every section carries its own slot. */
export const stagger: Variants = {
  hidden: {},
  visible: {},
};

/**
 * The page header's slot: fade + blur only, no vertical travel. The header
 * sits on the shared top bar line (level with the nav rail toggle), so it must
 * stay put while the page switches; only the content below rises.
 */
export const headerItem: Variants = {
  hidden: { opacity: 0, filter: ENTER_BLUR },
  visible: { opacity: 1, filter: 'blur(0px)', transition: enterTransition(slotDelay(ACC_SLOT.header)) },
};

/**
 * The agent page's title block (`AdkPage`), on step 0 with the same look as a section: fade, 8px rise, a light blur
 * (the title waited a 30ms step that nothing used).
 */
export const titleItem: Variants = sectionAt(ACC_SLOT.header);

/**
 * A block on the content slot (60ms): fade, 8px rise and the 2px blur on the page's clocks. For a block that stands
 * alone on a page's content beat, such as Builder Home's loading block.
 */
export const contentItem: Variants = sectionAt(ACC_SLOT.content);

/**
 * A floating panel that is there when its page opens (the Playground's Session panel): on the hero's beat,
 * beside the header, so it enters on the page's one timeline with the chat box instead of landing ahead of it.
 */
export const panelItem: Variants = sectionAt(ACC_SLOT.hero);

/** The chat box: last, at the bottom of the page. */
export const composerItem: Variants = sectionAt(ACC_SLOT.composer);

/**
 * A card. Pass its entrance delay through `custom`: a number, or a function
 * read when the entrance starts (`AccOptionGrid` measures rows that way).
 * Without one it takes its parent's stagger (`accGrid`).
 *
 * No scale and no blur: a card that grows from its center widens sideways as
 * it enters, and blurring a row of media cards costs frames.
 *
 * `late` / `arrive`: a card that mounts after its page's entrance has settled fades in where it stands, with no rise
 * and no wait (`ACC_LATE_INITIAL`, `ACC_LATE_ANIMATE`).
 */
export const cardClass: Variants = {
  hidden: { opacity: 0, transform: risen(RISE_PX) },
  late: { opacity: 0, transform: risen(0) },
  visible: (delay?: number | (() => number)) => ({
    opacity: 1,
    transform: risen(0),
    transition: enterTransition(typeof delay === 'function' ? delay() : delay),
  }),
  arrive: { opacity: 1, transform: risen(0), transition: LATE_FADE },
  /**
   * Cards "sink away" when a page leaves its initial state: 200ms on the ease-out, so they are mostly gone within the
   * first frames.
   */
  exit: {
    opacity: 0,
    transform: `${risen(16)} scale(0.94)`,
    transition: { duration: 0.2, ease: ACC_EASE_GLIDE },
  },
};

/**
 * A row of a list that plays its own entrance (`StarterPrompts`): it fades where it stands over the fade's 200ms on the
 * ease-out. No `delay` key, so the list's `staggerChildren: ACC_STAGGER_S` sets each row's step. A list whose rows
 * also travel takes `cardClass` (the transform-string rise), never framer's `y`.
 */
export const fadeItem: Variants = {
  hidden: { opacity: 0 },
  visible: { opacity: 1, transition: clock(FADE_S) },
};

/** A list that steps its rows (`fadeItem` or `cardClass`) 30ms apart and paints nothing itself. */
export const listStagger: Variants = {
  hidden: {},
  visible: { transition: { staggerChildren: ACC_STAGGER_S } },
};

/** Step between initial-state cards in their ripple. */
export const ACC_CARD_STAGGER_S = 0.03;

/**
 * Inside a block that already enters on the page's timeline: `AdkSection` and `FleetSection`
 * provide it, so an empty or error state in their body adds no motion of its own.
 */
export const TimelineBlockContext = createContext(false);

/** A variant set that enters: its `hidden` names a start value (the page root's `accStagger` names none). */
const entersOnTimeline = (variants: Variants | undefined) => {
  const hidden = variants?.hidden;
  return typeof hidden === 'function' || (!!hidden && Object.keys(hidden).length > 0);
};

/**
 * Whether this spot already sits in a block that enters on the page's timeline: an explicit
 * `nested` wins; then `AccTimelineBlockContext`; then the motion ancestors up to the page root (`accStagger`), so a
 * page's own `<motion.div variants={accCard}>` wrapper counts too. With no signal, it doesn't: the block enters.
 */
export const useNestedInBlock = (nested?: boolean) => {
  const inBlock = useContext(TimelineBlockContext);
  const { visualElement } = useContext(MotionContext);
  if (nested !== undefined) return nested;
  if (inBlock) return true;
  for (let el = visualElement; el; el = el.parent) {
    const { variants } = el.getProps();
    if (variants === stagger) return false;
    if (entersOnTimeline(variants)) return true;
  }
  return false;
};

/** Step between the cards of one block in their ripple (`useAccRipple`). */
const ACC_RIPPLE_STEP_MS = 30;
/** The last ripple step: a card past the sixth shares it, so a long row still ends early. */
const ACC_RIPPLE_CAP = 5;
/** How long a ripple can still run once the entrance is over: every card step and the 200ms fade. */
const RIPPLE_TAIL_MS = ACC_RIPPLE_CAP * ACC_RIPPLE_STEP_MS + Math.round(FADE_S * 1000);

/**
 * The card ripple inside one block (the New agent option cards, the Monitoring cards, Key metrics and Extensions):
 * the block rises as one on its step, and its cards fade in
 * one after another inside it, 30ms apart in reading order, from the block's own step. Opacity only, in CSS
 * (`[data-acc-ripple]` in index.css), so a grid that moves its own cards (Key metrics' drag: transforms, and `opacity-0`
 * on the drag source) keeps them: the keyframes name no end value, so a card ends on its own opacity.
 *
 * Spread `container` on the element whose children are the cards, and `item(i)` on the i-th card. The ripple runs only
 * when the container mounts while its page enters (the page root's inherited label reads `hidden`, read once at mount); a
 * page that has settled (`late`), arrives settled or runs under reduced motion (`false`) shows the cards at once. The
 * attribute leaves once the entrance and the ripple are over, so a card added later (the Key metrics dialog) never waits.
 * `blockDelaySeconds` is the block's step (`adkSectionDelay(n)`, `ADK_CONTENT_DELAY`), counted from the container's mount,
 * as the block's own framer delay is.
 */
export const useRipple = (blockDelaySeconds: number) => {
  const reduce = useReducedMotion();
  const { initial } = useContext(MotionContext);
  const [on, setOn] = useState(() => !reduce && initial === 'hidden');
  useEffect(() => {
    if (!on) return undefined;
    const timer = window.setTimeout(() => setOn(false), ACC_ENTRANCE_MS + RIPPLE_TAIL_MS);
    return () => window.clearTimeout(timer);
  }, [on]);
  return {
    container: {
      'data-acc-ripple': on ? '' : undefined,
      style: { '--acc-ripple-base': `${Math.round(blockDelaySeconds * 1000)}ms` } as CSSProperties,
    },
    item: (i: number) => ({ style: { '--acc-ripple-i': Math.min(Math.max(0, i), ACC_RIPPLE_CAP) } as CSSProperties }),
  };
};
