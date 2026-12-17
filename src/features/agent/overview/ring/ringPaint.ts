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
 * The lifecycle ring's paint:
 * Spotlight in colour, the one design. The stage the agent is in draws lit (`--acc-ring-tier-3`), finished stages draw
 * soft (`--acc-ring-tier-2`), and unreached and skipped stages draw hollow (`on-surface-low`): a skipped Evaluate is a
 * hollow segment between finished ones. Stage glyphs draw on-surface.
 */
import { VIZ_DASH } from '../../../../ui/shared/dataviz/viz.ts';
import type { RingStage, RingStageId } from './lifecycleRingView.ts';

const ON = 'var(--sys-color-on-surface)';
const LOW = 'var(--sys-color-on-surface-low)';
/** The ring's blue tiers (accent-fixed at two strengths, `index.css`). */
const TIER_2 = 'var(--acc-ring-tier-2)';
const TIER_3 = 'var(--acc-ring-tier-3)';

/** The UI kit hover state layer: on-surface at 8%, over the segment's paint. */
export const RING_HOVER_LAYER = 'var(--sys-color-state-hover)';
/**
 * `focus: 'highlight'`: the outline inside the edge of the stage in focus, in on-surface.
 */
export const RING_HIGHLIGHT_INK = ON;

export const RING_PAINT = {
  lit: TIER_3,
  soft: TIER_2,
  hollow: LOW,
  glyph: ON,
} as const;

/**
 * The hub's link to the stage it names (`hubLinkOf`): a 1px spoke in muted ink, dashed as the
 * charts dash a reference line (`VIZ_DASH.plan`), starting `gap` px past the hub's label and ending on the segment.
 */
export const RING_HUB_LINK = { ink: 'var(--sys-color-on-surface-variant)', width: 1, dash: VIZ_DASH.plan, gap: 6 } as const;

/** A segment's Spotlight paint: current (`lit`), finished (`soft`), or unreached outline (`hollow`). */
export type RingStagePaint = 'lit' | 'soft' | 'hollow';

/**
 * One stage's paint on a ring drawn outside the Agent Overview (the onboarding's primary colors): the segment's fill,
 * the hollow segment's edge and the glyph's ink. A hollow segment with a paint draws its fill under the edge.
 */
export type RingStageInk = { fill: string; edge: string; ink: string };
/** A ring's per-stage paint, by the stage's index and its Spotlight paint. */
export type RingPaintOf = (i: number, sp: RingStagePaint) => RingStageInk;

/** What Spotlight draws on one stage: lit for current, soft for finished, hollow for unreached or skipped. */
export function ringStagePaint(stage: RingStage, current: RingStageId): RingStagePaint {
  if (stage.id === current) return 'lit';
  return stage.state === 'done' ? 'soft' : 'hollow';
}
