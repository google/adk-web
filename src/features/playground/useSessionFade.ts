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

import { useState } from 'react';

const afterTwoFrames = (run: () => void) => requestAnimationFrame(() => requestAnimationFrame(run));
import type { Transition } from 'framer-motion';
import { ACC_EASE_GLIDE } from '../../ui/shared/motion.ts';
import { ADK_VIEW_EXIT } from '../../platform/core/motion.ts';

/**
 * Switching chat sessions is a view switch: the
 * outgoing content fades out where it stands, the incoming content fades in where it sits. Nothing travels: no row
 * rises, no panel or canvas slides, no column narrows or widens on screen because a different session opened.
 *
 * - `out`: the old thread fades out (`ADK_VIEW_EXIT`, 150ms), frozen on what it showed, while the
 *   new session loads behind it.
 * - `in`: once both are done, the new thread fades in (200ms). Its rows mount at rest.
 * - `idle`: settled. Only now may a row appended live (the user's send, the reply) play its entry.
 *
 * Another session with the same page around it only fades the thread. A switch to another view (a new session's
 * start for a session or back, or a session that opens on the other right-hand surface, its canvas left open where the
 * new session shows the panel) fades the whole view: the header row, the chat box and the panel or canvas fade with
 * the thread (`frame`, `viewOut`). The page keeps the outgoing view's layout (`side`) until everything has faded,
 * takes the incoming one's at once while nothing shows (`layoutKey`), and the incoming view fades in. The two are
 * different views, so the right panel does not animate from one to the other.
 *
 * A session this view created by sending is not a switch: the conversation already holds it when
 * the URL catches up, so the thread stays put.
 *
 * Smoothness: a URL change re-renders the whole app (~200ms of main-thread work in dev). Call
 * `begin(run, next)` from the click with the view it opens: the fade-out starts at once, everything that leaves
 * with it, and `run` (the URL update) follows two frames later, once the fade runs on the compositor, so the
 * re-render can't stall it.
 */
export type SessionFadePhase = 'out' | 'in' | 'idle';

/** What sits on the Playground's right: the settings panel, the canvas in its spot, or nothing. */
export type Side = 'panel' | 'canvas' | 'none';

/** The page around a session: a new session's start or a session's thread, and the surface on the right. */
export interface SessionView {
  kind: 'new' | 'session';
  side: Side;
}

const FADE_IN: Transition = { duration: 0.2, ease: ACC_EASE_GLIDE };
const SHOWN = { opacity: 1, transition: FADE_IN };
const HIDDEN = { opacity: 0, transition: ADK_VIEW_EXIT.transition };
/** Without a view every switch keeps the page around the thread. */
const SAME_PAGE: SessionView = { kind: 'session', side: 'none' };
const sameView = (a: SessionView, b: SessionView) => a.kind === b.kind && a.side === b.side;

interface Options<T> {
  /** The session the URL names ('' for a new one). */
  sessionId: string;
  /** The session the conversation holds now ('' for none). */
  shownId: string;
  /** The conversation has finished loading `sessionId` (or failed to). */
  ready: boolean;
  /** What the outgoing view keeps showing until the swap: the thread, and what has to change with it. */
  content: T;
  /** The page around the session the URL names. */
  view?: SessionView;
  /** The first entrance's transition (the page timeline's content slot). */
  firstIn: Transition;
  reduceMotion: boolean;
}

export function useSessionFade<T>({ sessionId, shownId, ready, content, view = SAME_PAGE, firstIn, reduceMotion }: Options<T>) {
  const [phase, setPhase] = useState<SessionFadePhase>(reduceMotion ? 'idle' : 'in');
  const [seenId, setSeenId] = useState(sessionId);
  const [frozen, setFrozen] = useState<T>(content);
  const [outDone, setOutDone] = useState(false);
  const [inDone, setInDone] = useState(false);
  const [first, setFirst] = useState(true);
  /** `begin` ran ahead of the URL: hold the fade until the URL names the next session. */
  const [pending, setPending] = useState(false);
  /** The view on screen: the outgoing one until the swap. */
  const [shownView, setShownView] = useState(view);
  /** This switch opens another view: the whole page fades, not only the thread. */
  const [whole, setWhole] = useState(false);
  /** Counts the swaps to another view; the page's geometry lands at once on each. */
  const [layoutKey, setLayoutKey] = useState(0);

  /** Starts a switch to `next`, or widens the one under way when `next` is another view. Returns whether it is. */
  const startOut = (next: SessionView, under: boolean) => {
    const changes = !sameView(next, shownView);
    if (!under) {
      setFrozen(content);
      setPhase('out');
      setOutDone(false);
      setFirst(false);
      setWhole(changes);
    } else if (changes) setWhole(true);
    return changes;
  };

  // Render-phase: a new session named in the URL that the conversation doesn't hold yet.
  // A switch `begin` already started keeps its fade.
  let out = phase === 'out';
  let wholeNow = whole;
  if (seenId !== sessionId) {
    setSeenId(sessionId);
    setPending(false);
    if (!reduceMotion && shownId !== sessionId) {
      const changes = startOut(view, out);
      wholeNow = out ? wholeNow || changes : changes;
      out = true;
    }
  }
  // The URL opened another view than the click said: the rest of the page fades as well.
  if (out && !wholeNow && !sameView(view, shownView)) {
    setWhole(true);
    wholeNow = true;
  }
  if (out && outDone && ready && !pending) {
    setPhase('in');
    setOutDone(false);
    setInDone(false);
    setShownView(view);
    if (wholeNow) setLayoutKey((key) => key + 1);
  } else if (!out && !sameView(view, shownView)) setShownView(view);
  if (phase === 'in' && inDone && ready) {
    setPhase('idle');
    setWhole(false);
  }

  const animate =
    phase === 'out'
      ? HIDDEN
      : { opacity: 1, transition: first ? firstIn : FADE_IN };
  const viewOut = phase === 'out' && whole;

  const onAnimationComplete = () => {
    if (phase === 'out') setOutDone(true);
    else if (phase === 'in') setInDone(true);
  };

  /**
   * Start the fade from the click, then run the switch (the URL update) once it's on the compositor. `next` is the
   * view the switch opens, so everything that leaves with the thread starts leaving on the click too.
   */
  const begin = (run: () => void, next: SessionView = shownView) => {
    if (reduceMotion) return run();
    startOut(next, phase === 'out');
    setPending(true);
    afterTwoFrames(() => {
      run();
      // A switch that turned out not to change the URL (the same session) ends the hold.
      afterTwoFrames(() => setPending(false));
    });
  };

  return {
    phase,
    begin,
    /** The frozen outgoing content while it fades out; the live one otherwise. */
    content: phase === 'out' ? frozen : content,
    /** Spread on the thread's wrapper `motion.div`, with `initial`. */
    animate,
    onAnimationComplete,
    /** Rows may play their entry only for content that arrives while the user watches. */
    rowsEnter: phase === 'idle',
    /** The right side on screen: the outgoing view's until the swap, then the incoming one's. */
    side: shownView.side,
    /** A switch to another view is fading the page out: the panel or canvas leaves with the thread. */
    viewOut,
    /** The incoming view is fading in: its parts fade in with the thread, at their places, with no delay or travel. */
    viewIn: phase === 'in' && whole,
    /** Animate target for the rest of the view (the header row, the chat box, the panel): hidden while `viewOut`. */
    frame: viewOut ? HIDDEN : SHOWN,
    /** True after fade-out finishes while the target session is still loading. */
    waiting: phase === 'out' && outDone && !ready && !pending,
    /** Changes when the page swaps to another view, while nothing shows: its geometry lands at once. */
    layoutKey,
  };
}
