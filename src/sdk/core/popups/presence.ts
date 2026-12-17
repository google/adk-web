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

import type { PresencePhase } from '../kernel/attrs.ts';
import { reducedMotionOf, type Feedback } from '../kernel/feedback.ts';
import { finiteAnimations, longestTransitionMs, nextFrame, remainingMs } from '../motion/timing.ts';

/**
 * Options. `exit`, `timeout` and `feedback` are read each time an exit starts, so an object with getters (what
 * `usePresence` passes) keeps them fresh.
 */
export interface PresenceOptions {
  /** Whether it starts open. */
  open: boolean;
  /**
   * Who ends the exit: `css` (default) waits for the element's CSS animations and transitions, with a timeout from
   * their computed durations; `external` waits for `done()`, which framer-motion's `onExitComplete` calls.
   */
  exit?: 'css' | 'external';
  /** The longest wait for an exit, in ms, when nothing reports its end. Defaults to 1000 for `external`. */
  timeout?: number;
  /** Reduced motion closes at once, with no `closing` phase to wait out. */
  feedback?: Feedback;
}

export interface Presence {
  /** `open`, `closing` while the exit plays, `closed` once it may unmount. */
  phase(): PresencePhase;
  /** Whether the element should be in the page (`open` or `closing`). */
  mounted(): boolean;
  /** Opens or starts closing. Opening while closing cancels the exit. */
  set(open: boolean): void;
  /** The element whose animations the exit waits for. Returns its release. */
  bind(el: HTMLElement): () => void;
  /** Ends a `closing` phase now. */
  done(): void;
  subscribe(listener: (phase: PresencePhase) => void): () => void;
  destroy(): void;
}

/**
 * Presence that knows exit animations. Closing goes `open` → `closing` → `closed`, and every SDK consumer reads
 * the same phase: a layer stops hearing dismissals at `closing`, focus returns at `closing` (an inert subtree can't
 * hold it), the testing kit treats `closing` as closed, and the element unmounts at `closed`.
 */
export function createPresence(options: PresenceOptions): Presence {
  let phase: PresencePhase = options.open ? 'open' : 'closed';
  let el: HTMLElement | null = null;
  let cancelWait: (() => void) | null = null;
  const listeners = new Set<(phase: PresencePhase) => void>();

  const setPhase = (next: PresencePhase) => {
    if (next === phase) return;
    phase = next;
    // Each listener hears the phase this call set. When one advances the phase again (a `done()` on 'closing'), that
    // inner call has told everyone the newer phase, so this loop stops rather than hand out a stale one (XF-13).
    for (const listener of [...listeners]) {
      if (phase !== next) break;
      listener(next);
    }
  };
  const stopWaiting = () => {
    cancelWait?.();
    cancelWait = null;
  };
  const finish = () => {
    stopWaiting();
    if (phase === 'closing') setPhase('closed');
  };

  function waitForExit() {
    const external = options.exit === 'external';
    if (reducedMotionOf(options.feedback) || (!external && !el)) {
      setPhase('closed');
      return;
    }
    if (external) {
      const timer = setTimeout(finish, options.timeout ?? 1000);
      cancelWait = () => clearTimeout(timer);
      return;
    }
    // A frame first, so `data-state="closing"` is styled and its exit animation is running when it is read.
    let timer: ReturnType<typeof setTimeout> | undefined;
    let settled = false;
    const cancelFrame = nextFrame(() => {
      const target = el;
      // Infinite and scroll-driven animations never end, so a closing element never waits for them.
      const animations = target ? finiteAnimations(target) : [];
      if (!target || animations.length === 0) {
        finish();
        return;
      }
      // The longest of the CSS durations on the element and what its running animations (the subtree's, script ones
      // with no CSS duration included) still have to go.
      timer = setTimeout(finish, (options.timeout ?? Math.max(longestTransitionMs(target), remainingMs(animations))) + 50);
      Promise.allSettled(animations.map((animation) => animation.finished)).then(() => {
        if (!settled) finish();
      });
    });
    cancelWait = () => {
      settled = true;
      cancelFrame();
      if (timer !== undefined) clearTimeout(timer);
    };
  }

  return {
    phase: () => phase,
    mounted: () => phase !== 'closed',
    set(open) {
      if (open) {
        stopWaiting();
        setPhase('open');
        return;
      }
      if (phase !== 'open') return;
      setPhase('closing');
      // A listener may have reopened it while hearing `closing`.
      if ((phase as PresencePhase) === 'closing') waitForExit();
    },
    bind(next) {
      el = next;
      return () => {
        if (el === next) el = null;
      };
    },
    done: finish,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    destroy() {
      stopWaiting();
      listeners.clear();
    },
  };
}
