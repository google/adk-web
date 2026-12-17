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
 * The onboarding ring paints. `BuilderLifecycleCard`'s ring reads every fill,
 * edge and glyph ink here from the lifecycle ring's blue tiers over the blue glow.
 */
import type { RingPaintOf, RingStagePaint } from '../agent/overview/ring/ringPaint.ts';

/** The flywheel ring's shape in a 240-unit box: the band, the gap between stages, the chevron's depth and the corners. */
export const ONB_RING_SHAPE = Object.freeze({ size: 240, band: 50, gap: 5, arrow: 8, corner: 4 });

/** A part's fill by its state: full when current (`lit`), one step lighter when finished (`soft`), the track when open. */
export const onbFill = (paint: RingStagePaint): string => `var(--acc-onb-${paint === 'hollow' ? 'open' : paint})`;

/** An open part's edge, drawn inside its shape. */
export const ONB_EDGE = 'var(--acc-onb-edge)';

/** A part's glyph ink: the lit ink on a current part, the soft ink on a finished one, muted on an open one until picked. */
export const onbInk = (paint: RingStagePaint, on: boolean): string => {
  if (paint === 'lit') return 'var(--acc-onb-lit-ink)';
  if (paint === 'soft') return 'var(--acc-onb-soft-ink)';
  return on ? 'var(--sys-color-on-surface)' : 'var(--sys-color-on-surface-variant)';
};

/** Step 1's ring paint (`LifecycleRing`'s `paintOf`). */
export const onbRingPaint: RingPaintOf = (_i, sp) => ({ fill: onbFill(sp), edge: ONB_EDGE, ink: onbInk(sp, false) });
