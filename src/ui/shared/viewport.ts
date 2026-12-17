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

import { useCallback, useSyncExternalStore } from 'react';

/**
 * Phone width: below Tailwind's `sm` (640px) the shell swaps the nav for a top bar and a menu, and pages
 * stack their columns. Tablets (768px) keep the collapsed rail. Tailwind's `sm:` prefix marks the same edge in CSS.
 */
export const ACC_COMPACT_QUERY = '(max-width: 639px)';

// No matchMedia (jsdom, SSR) reads as a desktop window.
const hasMatchMedia = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function';

/** True while `query` matches the window. */
export const useMediaQuery = (query: string): boolean => {
  const subscribe = useCallback(
    (onChange: () => void) => {
      if (!hasMatchMedia()) return () => {};
      const mq = window.matchMedia(query);
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    },
    [query],
  );
  return useSyncExternalStore(subscribe, () => hasMatchMedia() && window.matchMedia(query).matches, () => false);
};

/** True while the window is phone width (`ACC_COMPACT_QUERY`). */
export const useCompact = (): boolean => useMediaQuery(ACC_COMPACT_QUERY);

/**
 * A touch screen below `lg`: the same query as `index.css`'s responsive block, where controls grow to 44px
 * targets. For a control whose size its own code draws (a segmented switch's raised segment), not its CSS.
 */
export const ACC_COARSE_TOUCH_QUERY = '(pointer: coarse) and (max-width: 1023px)';

/** True on a touch screen below `lg` (`ACC_COARSE_TOUCH_QUERY`). */
export const useCoarseTouch = (): boolean => useMediaQuery(ACC_COARSE_TOUCH_QUERY);
