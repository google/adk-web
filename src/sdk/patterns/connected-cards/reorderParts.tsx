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
 * The reorder chrome every connected group shares (`connected-cards` and `metric-grid`): the grip glyph, the ghost's
 * float, the grabbing cursor, the painted-set gate for the corner morph, and the person's gesture sound as `Feedback`.
 * One owner, so a Key metrics card and a connected column lift, sound and look the same.
 */
import React, { useEffect, useLayoutEffect, useState } from 'react';
import { useReducedMotion } from 'framer-motion';
import { Icon } from '../../../styles/Icons.tsx';
import { ACC_GESTURE_SOUND_DEFAULT } from '../../../ui/shared/gestureSound.ts';
import type { UseGestureFeedbackResult } from '../../react/useGestureFeedback.ts';
import { createGestureFeedback } from '../../sound/gestureFeedback.ts';

/**
 * The grip, every drag handle's one glyph, part of the UI kit icon system with its visual weight balanced against
 * other icons: `drag_indicator` through `<Icon>`, so it takes the size ramp in Material Symbols Rounded, where its dots match
 * `more_vert`'s. At 20px its ink is
 * 7px wide, centred.
 */
export const GripIcon: React.FC<{ size?: number }> = ({ size = 20 }) => (
  <Icon size={size} aria-hidden data-acc-grip-glyph="">
    drag_indicator
  </Icon>
);

/**
 * The ghost: a level-2 float out of the page's flow (`!fixed`: the float's raised edge sets `relative`), taking no pointer
 * events, above the shell's nav (`z-[30100]`), so it never slides under the panel. It sits at the viewport's origin; the
 * drag moves it by its `transform` (`bindDragPreview` with `adopt`).
 */
export const REORDER_GHOST = 'pointer-events-none !fixed left-0 top-0 z-[30100] flex';

/** The class `<html>` takes while a card is dragged: the grabbing cursor everywhere. */
export const REORDER_GRABBING = 'cursor-grabbing';

/** A grip button's own classes: the grab cursor, and no browser pan, so a mouse or pen press is the drag's. */
export const REORDER_GRIP = 'cursor-grab touch-none';

/** ACC's easing for the reorder's eased parts (the landing, the lift's corner morph, a card's fade-in). */
export const REORDER_EASE = 'cubic-bezier(0.2, 0, 0, 1)';

/**
 * Whether the group has painted this set of cards: the corner morph (`ACC_STATUS_MORPH`) is on two frames after the set
 * first paints, and off in a commit where cards come or go, so a first paint or a card the Edit dialog adds never eases
 * its corners from 0px (new corner classes compile after the first style pass).
 */
export function usePaintedSet(ids: readonly string[]): boolean {
  const setKey = [...ids].sort().join('|');
  const [painted, setPainted] = useState<string | null>(null);
  useEffect(() => {
    if (painted === setKey) return undefined;
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => setPainted(setKey));
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
    };
  }, [setKey, painted]);
  return painted === setKey;
}

/**
 * The gesture sound (the kit's `crisp-card` preset, `ACC_GESTURE_SOUND_DEFAULT`) as a stable `Feedback`, with reduced
 * motion from the media query.
 */
export function useCardFeedback(): UseGestureFeedbackResult {
  const reduce = !!useReducedMotion();
  const [kit] = useState(() => {
    const motion = { reduce };
    const sound = createGestureFeedback({ preset: () => ACC_GESTURE_SOUND_DEFAULT, reducedMotion: () => motion.reduce });
    const primeProps = { onPointerDownCapture: () => sound.prime() };
    const feedback: UseGestureFeedbackResult = { ...sound, primeProps: () => primeProps };
    return { feedback, setReduce: (next: boolean) => void (motion.reduce = next) };
  });
  useLayoutEffect(() => {
    kit.setReduce(reduce);
  });
  return kit.feedback;
}
