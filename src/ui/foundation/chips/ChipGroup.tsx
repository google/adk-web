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

import React from 'react';
import { cn } from '../../../lib/utils.ts';
import { useRovingFocus } from '../../../sdk/react/useRovingFocus.ts';
import { ChipGroupContext } from './chipGroupContext.ts';

/**
 * A row of interactive chips that is one Tab stop: a WAI-ARIA toolbar on the SDK's roving focus (`useRovingFocus`).
 * Tab reaches the chip focused last (else the first); Left and Right (swapped in right-to-left text) move between
 * chips without wrapping; Home and End go to the ends; a chip with `aria-disabled` is skipped. Each `Chip` inside
 * joins by itself and keeps its own look and `onClick`: the group adds keys and roles, never a style of its own
 * beyond the row (an 8px gap, wrapping).
 *
 * @example
 * <ChipGroup label={FILTERS_ARIA}>
 *   <Chip label={RUNNING} onClick={() => toggle('running')} aria-pressed={on.running} />
 *   <Chip label={FAILED} onClick={() => toggle('failed')} aria-pressed={on.failed} />
 * </ChipGroup>
 */
export const ChipGroup: React.FC<{
  /** What the chips are for, for assistive tech ("Filter runs"). */
  label: string;
  children: React.ReactNode;
  className?: string;
}> = ({ label, children, className }) => {
  const roving = useRovingFocus({ orientation: 'horizontal', skipDisabled: true });
  return (
    <ChipGroupContext.Provider value={roving}>
      <div
        role="toolbar"
        aria-label={label}
        aria-orientation="horizontal"
        data-sdk-part="chip-group"
        className={cn('flex flex-wrap items-center gap-2', className)}
      >
        {children}
      </div>
    </ChipGroupContext.Provider>
  );
};
