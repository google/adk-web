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

import { useLayoutEffect, useState } from 'react';

/**
 * Measures whether an element overflows horizontally (or vertically when `checkHeight` is enabled) so callers can
 * attach an overflow tooltip only when content is clipped.
 */
export function useOverflow<T extends HTMLElement>(
  deps: readonly unknown[],
  checkHeight = false,
): { ref: (el: T | null) => void; truncated: boolean } {
  const [el, setEl] = useState<T | null>(null);
  const [truncated, setTruncated] = useState(false);

  useLayoutEffect(() => {
    const measure = () => {
      const next = Boolean(
        el && (el.scrollWidth > el.clientWidth + 1 || (checkHeight && el.scrollHeight > el.clientHeight + 1)),
      );
      setTruncated((prev) => (prev === next ? prev : next));
    };
    measure();
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- caller passes reactive dependencies explicitly
  }, [el, checkHeight, ...deps]);

  return { ref: setEl, truncated };
}
