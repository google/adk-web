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

import { useCallback, useLayoutEffect, useRef, useState, useSyncExternalStore, type RefCallback } from 'react';
import { presenceAttrs, type PresencePhase } from '../core/kernel/attrs.ts';
import { createPresence, type Presence, type PresenceOptions } from '../core/popups/presence.ts';
import { attrsToProps } from './reactProps.ts';
import { useDestroyOnUnmount } from './useDestroyOnUnmount.ts';

export interface UsePresenceResult {
  phase: PresencePhase;
  /** Whether to render the element: open, or closing while its exit plays. */
  mounted: boolean;
  /** Attach to the animated element, so a CSS exit is waited for. */
  ref: RefCallback<HTMLElement>;
  /** `data-state`, plus `inert` and `aria-hidden` while closing, as React props. */
  props: Record<string, unknown>;
  /** Ends the exit now: pass it to framer-motion's `onExitComplete` with `exit: 'external'`. */
  done(): void;
  presence: Presence;
}

/**
 * Presence that knows exit animations, in React. The phase derives from `open` during render, so opening shows at once.
 * `exit`, `timeout` and `feedback` are read fresh each time an exit starts.
 */
export function usePresence(open: boolean, options: Omit<PresenceOptions, 'open'> = {}): UsePresenceResult {
  const latest = useRef(options);
  useLayoutEffect(() => {
    latest.current = options;
  });
  const [presence] = useState(() =>
    createPresence({
      open,
      get exit() {
        return latest.current.exit;
      },
      get timeout() {
        return latest.current.timeout;
      },
      get feedback() {
        return latest.current.feedback;
      },
    }),
  );
  const stored = useSyncExternalStore(
    useCallback((notify: () => void) => presence.subscribe(notify), [presence]),
    () => presence.phase(),
    () => presence.phase(),
  );
  useLayoutEffect(() => {
    presence.set(open);
  }, [presence, open]);
  useDestroyOnUnmount(() => presence.destroy());

  const phase: PresencePhase = open ? 'open' : stored;
  // Torn down on `null` and on a new element too, for a ref forwarder that drops React's cleanup (review XG-05).
  const bound = useRef<{ el: HTMLElement; release: () => void } | null>(null);
  const ref = useCallback<RefCallback<HTMLElement>>(
    (el) => {
      if (bound.current && bound.current.el !== el) {
        const previous = bound.current;
        bound.current = null;
        previous.release();
      }
      if (!el || bound.current) return;
      const entry = { el, release: presence.bind(el) };
      bound.current = entry;
      return () => {
        if (bound.current === entry) bound.current = null;
        entry.release();
      };
    },
    [presence],
  );
  return {
    phase,
    mounted: phase !== 'closed',
    ref,
    props: attrsToProps(presenceAttrs(phase)),
    done: () => presence.done(),
    presence,
  };
}
