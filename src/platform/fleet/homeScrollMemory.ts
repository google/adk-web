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
 * Home remembers its scroll position while the person is away: saved on unmount with the
 * Home's view path and history entry key, restored once when returning to that same history entry (Back / `POP`) once
 * content height is tall enough (up to `HOME_SCROLL_RESTORE_MS` after `ready`), then cleared. A new navigation to Home
 * (clicking the Home breadcrumb link, the top-bar logo, or search, which creates a new `location.key`) and `?focus=`
 * start at the initial scroll position (`0`) and clear any saved slot.
 */
import { useEffect, useEffectEvent, useRef, useState, type RefObject } from 'react';

interface HomeScrollSlot {
  path: string;
  key?: string;
  top: number;
}

let slot: HomeScrollSlot | null = null;

/** Current module scroll slot (tests). */
export const homeScrollSlot = (): HomeScrollSlot | null => slot;
/** Sets or clears the module scroll slot (tests). */
export const setHomeScrollSlot = (next: HomeScrollSlot | null) => {
  slot = next;
};

/** Max duration (ms) to keep polling `requestAnimationFrame` once `ready` is true. */
export const HOME_SCROLL_RESTORE_MS = 1000;

const SCROLLER = '[data-acc-zoom-scroller]';

const matchesSlot = (candidate: HomeScrollSlot | null, path: string, key?: string): candidate is HomeScrollSlot =>
  candidate !== null && candidate.path === path && (key === undefined || candidate.key === key);

/**
 * Tracks scrollTop on the enclosing `[data-acc-zoom-scroller]` while mounted and restores it on a return to the same
 * `path` (and history entry `key`, when supplied) once `ready` is true and content height can reach the saved position.
 */
export function useHomeScrollMemory(
  anchor: RefObject<HTMLElement | null>,
  { path, key, ready, focus }: { path: string; key?: string; ready: boolean; focus: boolean },
) {
  const [restore] = useState<{ path: string; key?: string; top: number } | null>(() =>
    !focus && matchesSlot(slot, path, key) ? { path, key, top: slot.top } : null,
  );
  const doneRef = useRef(false);
  const topRef = useRef(0);
  const latestRef = useRef({ path, key });

  useEffect(() => {
    latestRef.current = { path, key };
  }, [path, key]);

  useEffect(() => {
    const scroller = anchor.current?.closest<HTMLElement>(SCROLLER);
    if (!scroller) return;
    topRef.current = restore !== null && !doneRef.current ? restore.top : scroller.scrollTop;
    const follow = () => {
      topRef.current = scroller.scrollTop;
    };
    scroller.addEventListener('scroll', follow, { passive: true });
    return () => {
      scroller.removeEventListener('scroll', follow);
      const { path: latestPath, key: latestKey } = latestRef.current;
      slot =
        latestKey !== undefined
          ? { path: latestPath, key: latestKey, top: topRef.current }
          : { path: latestPath, top: topRef.current };
    };
  }, [anchor, restore]);

  const clearStaleSlot = useEffectEvent(() => {
    if ((restore === null || doneRef.current) && slot) slot = null;
  });

  useEffect(() => {
    clearStaleSlot();
  }, []);

  useEffect(() => {
    if (restore === null || doneRef.current) return;
    if (focus || path !== restore.path || key !== restore.key) {
      doneRef.current = true;
      topRef.current = anchor.current?.closest<HTMLElement>(SCROLLER)?.scrollTop ?? 0;
      if (matchesSlot(slot, restore.path, restore.key)) slot = null;
      return;
    }
    let frame = 0;
    let cancelled = false;
    const readyAt = ready ? performance.now() : null;
    const step = () => {
      if (cancelled || doneRef.current) return;
      const scroller = anchor.current?.closest<HTMLElement>(SCROLLER);
      const late = readyAt !== null && performance.now() - readyAt > HOME_SCROLL_RESTORE_MS;
      if (scroller && (scroller.scrollHeight - scroller.clientHeight >= restore.top || late)) {
        scroller.scrollTop = restore.top;
        topRef.current = scroller.scrollTop;
        doneRef.current = true;
        if (matchesSlot(slot, restore.path, restore.key)) slot = null;
        return;
      }
      frame = requestAnimationFrame(step);
    };
    step();
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
    };
  }, [anchor, restore, path, key, ready, focus]);
}
