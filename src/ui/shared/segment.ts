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
 * The raised segment of a segmented track: the canvas tabs and every `AccSegmentedSwitch`
 * (the Fleet map's mode). One segment sits in the track under the labels and slides from the item it leaves to the item
 * it lands on, on the compositor spring (`accSpringAt`: stiffness 600, mass 1, critically damped; stiffer than the
 * UI kit segmented button's 500/1.2),
 * so it never passes the track: 88% of the way by 150ms, 99.5% by 300ms, settled by 320ms. It runs on the
 * compositor (WAAPI transform keyframes sampled from the spring), since a view often mounts under it while it slides
 * (Fleet overview held the main thread for about 200ms in the dev build, and a main-thread spring froze there). Reduced
 * motion moves it at once.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import { useReducedMotion } from 'framer-motion';
import { ACC_SPRING_MS as SLIDE_MS, ACC_SPRING_STEPS as STEPS, springPositionAt as springAt } from './motion.ts';

/** Where the segment sits in the track: its left edge and width, in px. */
interface SegmentBox {
  x: number;
  w: number;
}

const placeSegment = (seg: HTMLElement, box: SegmentBox) => {
  seg.style.width = `${box.w}px`;
  seg.style.transform = `translateX(${box.x}px)`;
};

/**
 * Slide the segment from `from` to `to`: its left edge moves and its width follows as a scale from that edge, both in one
 * transform animation. A second animation counter-scales the ends' radius so they stay round; it runs on the main thread,
 * so a stall can stretch the ends for a moment, never stop the slide.
 */
function slideSegment(seg: HTMLElement, from: SegmentBox, to: SegmentBox, radius: number) {
  if (!seg.animate) return;
  const move: Keyframe[] = [];
  const ends: Keyframe[] = [];
  for (let i = 0; i <= STEPS; i++) {
    const p = i === STEPS ? 1 : springAt((i / STEPS) * SLIDE_MS);
    const scale = (from.w + (to.w - from.w) * p) / to.w;
    const offset = i / STEPS;
    move.push({ offset, transform: `translateX(${from.x + (to.x - from.x) * p}px) scaleX(${scale})` });
    // figma-round: a capsule's ends, counter-scaled so they draw as half circles at every width.
    ends.push({ offset, borderRadius: `${radius / scale}px / ${radius}px` });
  }
  seg.animate(move, { duration: SLIDE_MS, easing: 'linear' });
  seg.animate(ends, { duration: SLIDE_MS, easing: 'linear' });
}

/**
 * Keeps the segment (`segRef`, positioned at the track's left edge with `origin-left`) under the item of the track that
 * `selector` finds: there from the first paint (a page load slides nothing in), sliding there when `current` changes, from
 * where it shows (so a second change mid-slide turns it around from there), and following at once when the items' size
 * changes (the web font landing, a resize). `radius` is half the segment's height: its ends stay half circles.
 */
export function useSegment(
  trackRef: RefObject<HTMLElement | null>,
  segRef: RefObject<HTMLElement | null>,
  current: unknown,
  selector: string,
  radius: number,
) {
  const reduce = useReducedMotion();
  const shown = useRef<SegmentBox | null>(null);
  const boxOfCurrent = useCallback((): SegmentBox | null => {
    const item = trackRef.current?.querySelector<HTMLElement>(selector);
    return item ? { x: item.offsetLeft, w: item.offsetWidth } : null;
  }, [trackRef, selector]);

  useLayoutEffect(() => {
    const track = trackRef.current;
    const seg = segRef.current;
    if (!track || !seg) return;
    const to = boxOfCurrent();
    let from = shown.current;
    const running = seg.getAnimations?.() ?? [];
    if (from && running.length) {
      // Mid-slide: start from the box on screen.
      const r = seg.getBoundingClientRect();
      from = { x: r.left - track.getBoundingClientRect().left, w: r.width };
    }
    for (const a of running) a.cancel();
    shown.current = to;
    if (!to) {
      seg.style.width = '0px';
      return;
    }
    placeSegment(seg, to);
    if (from && !reduce && (from.x !== to.x || from.w !== to.w)) slideSegment(seg, from, to, radius);
  }, [current, reduce, boxOfCurrent, trackRef, segRef, radius]);

  useEffect(() => {
    const track = trackRef.current;
    const seg = segRef.current;
    if (!track || !seg || typeof ResizeObserver === 'undefined') return;
    const follow = new ResizeObserver(() => {
      const to = boxOfCurrent();
      const at = shown.current;
      if (!to || (at && at.x === to.x && at.w === to.w)) return;
      for (const a of seg.getAnimations?.() ?? []) a.cancel();
      shown.current = to;
      placeSegment(seg, to);
    });
    follow.observe(track);
    return () => follow.disconnect();
  }, [boxOfCurrent, trackRef, segRef]);
}
