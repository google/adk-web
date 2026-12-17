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
 * The action spot's receiver half.
 * A link that sends someone somewhere to act carries `spot=<id>` (`accSpot.ts`). `AccSpot`
 * wraps the section, card or table row that holds that action. When the spot is its own:
 *
 * 1. it scrolls into view (to the middle; an element taller than its scroller to its top) and takes focus (`tabIndex -1`,
 *    never a tab stop, and no ring: the fill marks it, and no ring pops in when the fill fades);
 * 2. once the page has settled (`ACC_SPOT_DELAY_MS`), its fill box flashes the spot fill, the accent container
 *    (the UI kit's selected container). The fill alone marks the landing: no callout, words, Dismiss, frame, pointer or mark
 *    of its own;
 * 3. the flash has no hold: it rises over `ACC_SPOT_RISE_MS`, fades away over `ACC_SPOT_FADE_MS` (3s), and the landing
 *    ends. A strip's words are the element's description for assistive tech while it lands, so a
 *    screen reader still says why focus moved.
 *
 * Nothing else ends the landing; a navigation away unmounts it.
 *
 * The URL key: `useAccSpot()` reads it once and drops it. Every instance reads it in its first render, so several on one
 * page all see it. An element that mounts later (a table row after its data) finds it in `pending`, held for the
 * pathname it arrived on for a few seconds, until an instance claims it.
 */
import React, { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useReducedMotion } from 'framer-motion';
import { useLocation, useSearchParams } from 'react-router-dom';
import { cn } from '../../lib/utils.ts';
import { ACC_ENTRANCE_MS } from './motion.ts';
import { ACC_SPOT_PARAM, isAccSpot, useSpot, type SpotId } from './spot.ts';

/**
 * The landing's words: what happened or what to do, then the fact. Never drawn: while the spot
 * lands they are its accessible description (`aria-describedby`), on a section or a card spot.
 */
export interface SpotStrip {
  /** What happened, or what to do. */
  title: string;
  /** The TL;DR fact, read after the title. */
  fact?: string;
}

type AccSpotCorner = 'section' | 'card' | 'row';

/**
 * How long the flash waits after the landing, in ms: the page's entrance settles within it, and so does the scroll to the
 * spot, so the fill rises from the element's regular state, at rest and in view (measured: a Monitoring card's entrance
 * ends about 200ms after it lands, and its rise used to play inside that fade).
 */
export const ACC_SPOT_DELAY_MS = ACC_ENTRANCE_MS;
/** The flash's rise to the accent container, in ms (it flashes briefly). */
export const ACC_SPOT_RISE_MS = 500;
/** The fade back to the element's regular state, in ms (it fades away in 3s). */
export const ACC_SPOT_FADE_MS = 3_000;
/** The whole flash: one keyframe run in index.css (3500ms, sine ease-in-out halves), no hold. */
export const ACC_SPOT_FLASH_MS = ACC_SPOT_RISE_MS + ACC_SPOT_FADE_MS;
/** How long a spot whose element is not drawn yet waits for it (a table row after its data), in ms. */
const PENDING_MS = 8_000;
/** How long a landed element that unmounted leaves its spot for a successor, in ms. */
const HANDBACK_MS = 1_500;
/** `.acc-spot`'s `scroll-margin-block`: an element taller than its scroller less twice this lands on its top. */
const SCROLL_MARGIN = 96;

/**
 * The spot a link asked for, held for an element that mounts after the key left the URL: a tiny store, so an element
 * already on screen hears when a landed one hands its claim back. An entry expires on its own timer.
 */
type Pending = { id: SpotId; path: string; claimed: boolean };
let pending: Pending | null = null;
let pendingTimer: number | undefined;
const pendingListeners = new Set<() => void>();
const setPending = (next: Pending | null, ttl?: number) => {
  pending = next;
  window.clearTimeout(pendingTimer);
  if (next && ttl) pendingTimer = window.setTimeout(() => setPending(null), ttl);
  pendingListeners.forEach((l) => l());
};
const subscribePending = (l: () => void) => {
  pendingListeners.add(l);
  return () => pendingListeners.delete(l);
};
const pendingSnapshot = () => pending;
/** Tests: forget the held spot. */
export const resetAccSpotPending = () => setPending(null);

/** The band an element scrolls in: the page's scroller (`AdkPage`), else the window. */
const viewOf = (node: HTMLElement) => node.closest('[data-acc-zoom-scroller]')?.getBoundingClientRect() ?? { top: 0, bottom: window.innerHeight };
/** True while the element is taller than its scroller less the scroll margins at both ends: it lands on its top. */
const isTall = (node: HTMLElement) => {
  const view = viewOf(node);
  return node.getBoundingClientRect().height > view.bottom - view.top - 2 * SCROLL_MARGIN;
};
/** True while the element's middle (a tall element's top) is inside its scroll band. */
const landedInView = (node: HTMLElement) => {
  const r = node.getBoundingClientRect();
  const view = viewOf(node);
  const y = isTall(node) ? r.top : (r.top + r.bottom) / 2;
  return y >= view.top && y <= view.bottom;
};

const idsOf = (id: SpotId | readonly SpotId[] | undefined): readonly SpotId[] => (id === undefined ? [] : typeof id === 'string' ? [id] : id);
const domIdOf = (id: SpotId) => `acc-spot-${id.replace(':', '-')}`;

interface AccSpotProps {
  /** The spot (or spots) this element owns. Unset: it renders its element and nothing else. */
  id?: SpotId | readonly SpotId[];
  /** The landing's words (`AccSpotStrip`), or the words for the spot that landed. Never drawn: a description only. */
  strip?: SpotStrip | ((id: SpotId) => SpotStrip | undefined);
  /**
   * `section` (default): the fill reaches 16px past the content's sides and 12px past its top and bottom, 12px corners.
   * `card`: the fill takes the card's place (its corners; the card's own fill gives way while it shows).
   * `row`: a table row group (`as="tbody"`); its cells take the row fill (`--acc-tr-fill`), as `acc-tr-landed` does. A
   * row group holds rows only, so a row spot carries no description: its cells are what it says.
   */
  corner?: AccSpotCorner;
  as?: 'div' | 'section' | 'tbody';
  /** Runs once the spot lands and its key has left the URL (Sessions applies its Failed filter). */
  onLand?: (id: SpotId) => void;
  className?: string;
  children?: React.ReactNode;
  /** Other attributes for the element (an id, aria-labelledby, a data mark). */
  [attr: `data-${string}` | `aria-${string}`]: string | undefined;
}

type Phase = 'idle' | 'landed' | 'done';

export const Spot: React.FC<AccSpotProps> = ({ id, strip, corner = 'section', as = 'div', onLand, className, children, ...attrs }) => {
  const ids = idsOf(id);
  const { spot, clear } = useSpot();
  const { pathname } = useLocation();
  const [search] = useSearchParams();
  const reduce = !!useReducedMotion();
  // The spot this element landed on: from the URL in its first render, or held for an element that came later (and
  // handed back by a landed one that went). A later link to the page already on screen lands again with a new key.
  const held = useSyncExternalStore(subscribePending, pendingSnapshot, pendingSnapshot);
  const heldForMe = !!held && !held.claimed && held.path === pathname && ids.includes(held.id);
  const [landing, setLanding] = useState<{ id: SpotId; key: number } | null>(() =>
    spot && ids.includes(spot) ? { id: spot, key: 0 } : !spot && heldForMe ? { id: held!.id, key: 0 } : null,
  );
  const landedId = landing?.id ?? null;
  const [phase, setPhase] = useState<Phase>(landing ? 'landed' : 'idle');
  const [painted, setPainted] = useState(false);
  const resolved = landing ? (typeof strip === 'function' ? strip(landing.id) : strip) : undefined;
  // Focusable from a landing on (never in the tab order), so focus stays on the spot after the fill has gone.
  const [focusable, setFocusable] = useState(!!landing);
  if (!focusable && landing) setFocusable(true);
  const el = useRef<HTMLElement | null>(null);
  const landRan = useRef<number | null>(null);
  const domId = landedId ? domIdOf(landedId) : ids[0] ? domIdOf(ids[0]) : 'acc-spot';
  if (!landing && heldForMe) {
    setLanding({ id: held!.id, key: 1 });
    setPhase('landed');
  }

  // The URL's key is held for an element that mounts later; a landing claims it. A landed element that unmounts while
  // its fill holds (a table drawn again under a new key) hands the claim back for a moment, so its successor lands.
  const phaseNow = useRef(phase);
  useEffect(() => {
    phaseNow.current = phase;
  }, [phase]);
  const landingKey = landing?.key;
  const seedPendingOnMount = useEffectEvent(() => {
    if (!landedId && spot && !(pending && pending.id === spot && pending.path === pathname)) setPending({ id: spot, path: pathname, claimed: false }, PENDING_MS);
  });
  useEffect(() => {
    seedPendingOnMount();
  }, []);
  const claimPending = useEffectEvent((id: SpotId) => {
    setPending({ id, path: pathname, claimed: true }, PENDING_MS);
  });
  const releasePending = useEffectEvent((id: SpotId) => {
    if (phaseNow.current !== 'landed' || !pending || pending.id !== id || pending.path !== pathname) return;
    const handed = { ...pending, claimed: false };
    setPending(handed, HANDBACK_MS);
    // A successor drawn in the same update claims it at once; with none, the spot is gone (no landing on a later visit).
    window.setTimeout(() => {
      if (pending === handed) setPending(null);
    });
  });
  useEffect(() => {
    if (!landedId || landingKey === undefined) return;
    claimPending(landedId);
    return () => releasePending(landedId);
  }, [landingKey, landedId]);

  // A spot key that arrives while this element is on screen (a link to the page already open) lands it again: state
  // adjusted while rendering, when the URL's key changes to one of this element's.
  const urlSpot = search.get(ACC_SPOT_PARAM);
  const [seenUrlSpot, setSeenUrlSpot] = useState(urlSpot);
  if (urlSpot !== seenUrlSpot) {
    setSeenUrlSpot(urlSpot);
    if (isAccSpot(urlSpot) && ids.includes(urlSpot)) {
      setLanding({ id: urlSpot, key: (landing?.key ?? 0) + 1 });
      setPhase('landed');
      setPainted(false);
    }
  }

  const getReduceMotion = useEffectEvent(() => reduce);
  // Land: scroll into view, focus without a ring for a pointer's arrival, then, once the page has settled, the flash.
  useLayoutEffect(() => {
    if (!landedId || landingKey === undefined) return;
    const node = el.current;
    // An element taller than its scroller lands on its top (`scroll-margin-block` keeps 96px over it); any other to the
    // middle.
    const land = () => node?.scrollIntoView?.({ block: isTall(node) ? 'start' : 'center', behavior: getReduceMotion() ? 'auto' : 'smooth' });
    land();
    node?.focus({ preventScroll: true });
    const raf = window.requestAnimationFrame(() => {
      // On a cold load this effect runs before the page's frame has its final size (its scroller still taller than the
      // window, its sections not all laid out: measured 1033 of 2186px on the Contract page), so the first scroll falls
      // short. By the next frame the page has its size: land again if the element's middle (a tall one's top) is still
      // out of view.
      if (node && !landedInView(node)) land();
    });
    const flash = window.setTimeout(() => setPainted(true), ACC_SPOT_DELAY_MS);
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(flash);
    };
  }, [landingKey, landedId]);

  // The page's own landing work, once the key has left the URL (so its URL change can't bring the key back).
  const keyGone = !search.has(ACC_SPOT_PARAM);
  useEffect(() => {
    if (!landing || !keyGone || landRan.current === landing.key) return;
    landRan.current = landing.key;
    onLand?.(landing.id);
  }, [landing, keyGone, onLand]);

  const finishFlash = useEffectEvent(() => {
    setPainted(false);
    setPhase('done');
    clear();
  });
  // The flash runs once, back to the element's own fill, and the landing ends with it: no Dismiss, so nothing else ends
  // it. Reduced motion keeps it (a color change; nothing moves).
  useEffect(() => {
    if (phase !== 'landed' || !painted || landingKey === undefined) return;
    const t = window.setTimeout(finishFlash, ACC_SPOT_FLASH_MS);
    return () => window.clearTimeout(t);
  }, [phase, painted, landingKey]);

  // The words, for assistive tech only, while the spot lands (a row group holds rows only: no description there).
  const described = phase === 'landed' && !!resolved && corner !== 'row';
  const Tag = as;
  const describedBy = [attrs['aria-describedby'], described ? `${domId}-desc` : undefined].filter(Boolean).join(' ') || undefined;

  return (
    <Tag
      {...attrs}
      ref={el as React.Ref<never>}
      aria-describedby={describedBy}
      data-acc-spot={ids.length ? ids.join(' ') : undefined}
      data-acc-spot-landed={phase === 'landed' ? '' : undefined}
      data-acc-spot-fill={painted ? '' : undefined}
      // Focusable from its landing on (never in the tab order).
      tabIndex={focusable ? -1 : undefined}
      className={cn(ids.length > 0 && `acc-spot acc-spot-${corner}`, className)}
    >
      {corner === 'row' ? (
        children
      ) : (
        <>
          {described && resolved && (
            <span id={`${domId}-desc`} className="sr-only">
              {resolved.title}
              {resolved.fact && ` ${resolved.fact}`}
            </span>
          )}
          {/* The fill box: it paints the corners and the fill (the card giving way). A card host's `flex-1` card still
              stretches inside it. */}
          <div className={cn('acc-spot-box', corner === 'card' && 'flex min-h-0 flex-1 flex-col')}>{children}</div>
        </>
      )}
    </Tag>
  );
};
