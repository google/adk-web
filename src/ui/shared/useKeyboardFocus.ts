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

import { useCallback, useState, type FocusEvent } from 'react';
import { focusVisible } from './calm/hoverCard.tsx';

/**
 * Tracks whether a focusable element currently holds keyboard focus (`:focus-visible`),
 * avoiding a pointer-down latch that can stick after drag-off, right-click, or a click on an already-focused element.
 */
export function useKeyboardFocus() {
  const [focused, setFocused] = useState(false);

  const onFocus = useCallback((e: FocusEvent<Element>) => {
    setFocused(focusVisible(e.currentTarget));
  }, []);

  const onBlur = useCallback(() => {
    setFocused(false);
  }, []);

  const onPointerDown = useCallback(() => {
    setFocused(false);
  }, []);

  return {
    focused,
    focusProps: { onFocus, onBlur, onPointerDown },
  } as const;
}
