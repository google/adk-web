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
 * A subtle bar behind a name or number: a share drawn as a low-contrast bar
 * under the content, so a table column reads as a chart without a chart. The value is 0..1 (or `value / max`), clamped;
 * the bar starts at the content's start edge and fills that share of the cell. It reads only the palette tokens
 * (`VIZ_BAR`: `--acc-bar` on `--acc-bar-track`), so the gear's palette decides how loud it is; a `tone` tints it with a
 * status pop (`--acc-pop-good|warn|bad`) at the same low strength. The bar is decoration: the content beside it says
 * the number, so it is hidden from assistive tech. A width change eases over 300ms, at once under reduced motion.
 */
import React from 'react';
import { cn } from '../../../lib/utils.ts';
import { VIZ_BAR, VIZ_POP } from './viz.ts';

type InlineBarTone = 'good' | 'warn' | 'bad' | 'accent';

export interface InlineBarProps {
  /** The share, 0..1; with `max`, a raw value divided by it. Not finite or below 0 draws nothing; above 1 fills. */
  value: number;
  /** The value that fills the bar (the column's largest, a budget). Unset: `value` is already a share. */
  max?: number;
  /** A status tint from the palette's pops. Unset: the palette's bar ink. */
  tone?: InlineBarTone;
  /** The name or number the bar sits under. */
  children?: React.ReactNode;
  className?: string;
  /** The wrapper element: `span` (default) for a cell's text, `div` for a block. */
  as?: 'span' | 'div';
}

/** How strong a toned bar is: the pop at this share, so a status tint stays as quiet as the plain bar. */
const TONE_STRENGTH = 18;

/** The bar's share, clamped to 0..1. */
export function inlineBarShare(value: number, max?: number): number {
  const share = max === undefined ? value : max > 0 ? value / max : 0;
  if (!Number.isFinite(share) || share <= 0) return 0;
  return Math.min(share, 1);
}

/** The bar's fill: the palette's bar ink, or a pop at `TONE_STRENGTH`%. */
export const inlineBarFill = (tone?: InlineBarTone): string =>
  tone ? `color-mix(in srgb, ${VIZ_POP[tone === 'accent' ? 'accent' : tone]} ${TONE_STRENGTH}%, transparent)` : VIZ_BAR.fill;

export const InlineBar: React.FC<InlineBarProps> = ({ value, max, tone, children, className, as = 'span' }) => {
  const share = inlineBarShare(value, max);
  const Tag = as;
  return (
    <Tag data-acc-inline-bar="" className={cn('relative isolate inline-flex min-w-0 items-center', as === 'div' && 'flex', className)}>
      <span
        aria-hidden
        data-acc-inline-bar-track=""
        className="pointer-events-none absolute inset-0 -z-10 overflow-hidden rounded-[4px]"
        style={{ backgroundColor: VIZ_BAR.track }}
      >
        <span
          data-acc-inline-bar-fill=""
          data-tone={tone}
          className="absolute inset-y-0 start-0 rounded-[4px] transition-[width] duration-300 ease-[cubic-bezier(0.2,0,0,1)] motion-reduce:transition-none"
          style={{ width: `${share * 100}%`, backgroundColor: inlineBarFill(tone) }}
        />
      </span>
      {children}
    </Tag>
  );
};
