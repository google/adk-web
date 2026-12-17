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
 * Small marks shared by Fleet and Pick tables:
 * 16px trend arrow in reserved slot and lifecycle track tokens.
 */
import React from 'react';
import { cn } from '../../../lib/utils.ts';
import { Icon } from '../../../styles/Icons.tsx';
import { VIZ_TONE_INK, type VizDirection, type VizTone } from '../../../ui/shared/dataviz/viz.ts';

export interface TableTrendMark {
  direction: VizDirection;
  tone: VizTone;
}

/**
 * A figure's trend in a row: one 16px arrow in a fixed 16px slot so aligned columns keep one right edge
 * whether a row is marked or not.
 */
export const TrendMark: React.FC<{ trend?: TableTrendMark; className?: string }> = ({ trend, className }) => {
  const direction = trend?.direction ?? 'none';
  return (
    <span
      aria-hidden
      data-trend={direction}
      data-tone={direction === 'none' ? undefined : trend!.tone}
      className={cn('flex size-4 shrink-0 items-center justify-center', className)}
    >
      {direction !== 'none' && (
        <Icon size={16} style={{ color: VIZ_TONE_INK[trend!.tone] }}>
          {direction === 'up' ? 'arrow_upward' : 'arrow_downward'}
        </Icon>
      )}
    </span>
  );
};

