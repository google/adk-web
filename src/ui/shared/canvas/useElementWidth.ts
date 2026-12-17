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

import { createContext, useContext, useLayoutEffect, useState, type RefObject } from 'react';

/** An element's content width, live. Infinity until measured (and in jsdom), so layouts start roomy. */
export function useElementWidth(ref: RefObject<HTMLElement | null>): number {
  const [width, setWidth] = useState(Infinity);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width || Infinity));
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return width;
}

/**
 * The expanded view's width, for tab toolbars that fold labeled actions into
 * icon buttons. Outside the expanded view (a tab body rendered alone) it is
 * Infinity: full labels.
 */
export const ExpandedWidthContext = createContext(Infinity);
export const useExpandedWidth = () => useContext(ExpandedWidthContext);

/** Below this width a tab toolbar's labeled actions become icon buttons (the accent action keeps its label). */
export const TAB_TOOLBAR_COMPACT_BELOW = 560;
