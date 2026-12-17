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

import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { createFocusReturn, type FocusReturn, type FocusReturnOptions, type FocusWithin } from '../core/popups/focusReturn.ts';

export interface UseFocusReturnOptions extends FocusReturnOptions {
  /** Whether the layer is open. Pass `presence.phase === 'open'`: focus goes back as the exit starts, not after it. */
  open: boolean;
  /**
   * The layer's element, or a test for nodes in its tree. Focus that moved outside it on purpose is left alone. Without
   * it, focus always goes back when `open` turns false.
   */
  within?: RefObject<HTMLElement | null> | ((node: Node) => boolean);
  /** Decides at close time whether focus goes back (a menu that returns it only after a keyboard close). Defaults to yes. */
  restore?: () => boolean;
}

const activeElement = () => (typeof document === 'undefined' ? null : document.activeElement);

const withinOf = (within: UseFocusReturnOptions['within']): FocusWithin | undefined =>
  within === undefined ? undefined : typeof within === 'function' ? within : within.current;

/**
 * Records the focused element when `open` turns true and puts focus back when it turns false, surviving a trigger
 * that re-rendered or left. The element is read during the render that opens the layer, before React commits it, so
 * a layer that focuses itself on mount (`autoFocus`, a child's effect) never records its own element.
 */
export function useFocusReturn(options: UseFocusReturnOptions): FocusReturn {
  const [focusReturn] = useState(() => createFocusReturn());
  // What had focus when `open` last turned true, read in render (before any child's autoFocus).
  const [opener, setOpener] = useState<Element | null>(() => (options.open ? activeElement() : null));
  const [seenOpen, setSeenOpen] = useState(options.open);
  if (options.open !== seenOpen) {
    setSeenOpen(options.open);
    setOpener(options.open ? activeElement() : null);
  }
  const latest = useRef(options);
  const wasOpen = useRef(false);
  useLayoutEffect(() => {
    latest.current = options;
  });
  useLayoutEffect(() => {
    const at = latest.current;
    if (options.open && !wasOpen.current) {
      if (!focusReturn.target()) focusReturn.capture(opener ?? undefined, { exclude: withinOf(at.within) ?? null });
    } else if (!options.open && wasOpen.current) {
      if (at.restore?.() === false) focusReturn.clear();
      else focusReturn.restore({ within: withinOf(at.within), fallback: at.fallback });
    }
    wasOpen.current = options.open;
  }, [focusReturn, options.open, opener]);
  return focusReturn;
}
