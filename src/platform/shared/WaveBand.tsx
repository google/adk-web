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
 * Global wiggly-border section container.
 *
 * Wraps any section in ACC that sits on a shaded band with a wiggly upper border. The band owns its whole look, so every
 * band on every page paints the same:
 *   1. The fill is the `--acc-wave-band-surface` token (`ui/index.css`, UI kit roles, light and dark).
 *   2. One look: the 36px-period, 8px-high wave on a full-bleed band, 56px under the content above (see 5.). A host passes no look: only an id, layout classes and the body's
 *      width and side inset.
 *   3. Every band shares the baked `56px` top padding (`--acc-wavy-band-pt: 56px`), and a border deeper than the
 *      default wave updates `--acc-wavy-edge-depth`, so `.acc-wave-band-body` keeps the same clearance under it.
 *   4. The fill fades in on the page's content beat (`ACC_SLOT.content`) when a parent plays the entrance.
 *   5. The band owns the room above its wave too: `.acc-wave-band`'s top margin reads the
 *      same token, so the content above ends 56px over the wave and the first content starts 56px under it. A host
 *      ends what stands before the band with no foot of its own (no `pb-*`, `py-*` or `mb-*`) and passes no margin.
 *   6. A section of a view's stack stands on the band's ground instead (`WaveGround` below): the same look, drawn by
 *      the section, so the band never needs a host of its own beside the stack.
 */
import React from 'react';
import { motion, type Variants } from 'framer-motion';
import { cn } from '../../lib/utils.ts';
import { slotDelay, ACC_EASE_GLIDE, ACC_FADE_S, ACC_SLOT } from '../../ui/shared/motion.ts';
import { ACC_WAVE_BAND_PAD_TOP_DEFAULT } from '../../ui/shared/waveBand.ts';
import { ACC_SECTIONS } from '../../ui/shared/calm/calm.ts';

/** The fill's entrance: a fade on the page's content beat, under the content it holds. */
export const BAND_ENTER: Variants = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: { duration: ACC_FADE_S, ease: ACC_EASE_GLIDE, delay: slotDelay(ACC_SLOT.content) },
  },
};

export interface WaveBandProps {
  id?: string;
  /** Layout classes on the outer band (never a fill, a padding or a mask: the band owns its look). */
  className?: string;
  /** Width and side inset of the `.acc-wave-band-body` wrapper (`mx-auto w-full max-w-[1200px] px-6` by default). */
  bodyClassName?: string;
  /**
   * Bottom room of the band (`'band'` by default: `pb-8`). Pass `'own'` when the band's child owns its own page foot
   * (Home's view stage, whose column ends on `ADD_SLOT_PAGE_FOOT` or a state gate's `pb-8`), so foot padding never
   * doubles.
   */
  foot?: 'band' | 'own';
  /** Preserves Builder Home's `data-home-agents-band*` attributes when true. */
  homeAgentsBand?: boolean;
  children: React.ReactNode;
}

/**
 * The band's ground under a section of a view's stack: the band's look (2. to 4. above: the wave, the token's fill, the fade on the content beat) as the first
 * child of the section that stands on it (Builder's own Agents), so every section of the view stays in the one stack.
 * - It starts at the wave's top, 56px over the section's first content; the section's own
 *   top margin keeps the room above the wave (`.acc-wave-ground-section`).
 * - It spans the canvas's inline extent (the canvas is the size container, `.acc-wave-ground-canvas`), so the wave's
 *   phase starts at the canvas's left edge, and it runs down past the canvas's foot, where the canvas clips it: it lies
 *   under the section, every section after it and the add control, and never makes the page longer.
 * - It paints under its section's content (`z-index: -1` in the section, which is its own stacking context at rest and
 *   while it glides), and every later section and the add control paint over it.
 * - Only the wave's 10px strip is masked (`.acc-wave-ground-edge`); the fill under it is a plain box.
 * - Being the section's descendant, it moves with the section in every glide (the reorder engine's, the room movement,
 *   the fold) with no script per frame.
 */
export const WaveGround: React.FC<{
  /** The ground's DOM id (`acc-home-agents-band` on Builder). */
  id?: string;
  /** Preserves Builder Home's `data-home-agents-band*` attributes when true. */
  homeAgentsBand?: boolean;
}> = ({ id, homeAgentsBand = false }) => (
  <motion.div
    id={id}
    aria-hidden="true"
    data-acc-wave-ground=""
    data-acc-wave-band-bg=""
    data-acc-wave-bleed="full"
    data-acc-wave-pad-top={ACC_WAVE_BAND_PAD_TOP_DEFAULT}
    {...(homeAgentsBand ? { 'data-home-agents-band': 'wave', 'data-home-agents-bleed': 'full' } : undefined)}
    variants={BAND_ENTER}
    className="acc-wave-ground pointer-events-none absolute"
  >
    <div className="acc-wave-ground-edge" />
    <div className="acc-wave-ground-fill" />
  </motion.div>
);

export const WaveBand: React.FC<WaveBandProps> = ({
  id,
  className,
  bodyClassName,
  foot = 'band',
  homeAgentsBand = false,
  children,
}) => (
  <div
    id={id}
    data-acc-wave-band="wave"
    data-acc-wave-bleed="full"
    data-acc-wave-pad-top={ACC_WAVE_BAND_PAD_TOP_DEFAULT}
    {...(homeAgentsBand ? { 'data-home-agents-band': 'wave', 'data-home-agents-bleed': 'full' } : undefined)}
    className={cn('acc-wave-band relative flex w-full flex-1 flex-col', foot === 'band' && 'pb-8', className)}
  >
    <motion.div
      aria-hidden="true"
      data-acc-wave-band-bg=""
      {...(homeAgentsBand ? { 'data-home-agents-band-bg': '' } : undefined)}
      variants={BAND_ENTER}
      className="acc-wave-band-bg acc-home-agents-band-bg pointer-events-none absolute inset-x-0 inset-y-0"
    />
    <div
      data-acc-wave-band-body=""
      className={cn('acc-wave-band-body relative', bodyClassName ?? 'mx-auto w-full max-w-[1200px] px-6', ACC_SECTIONS)}
    >
      {children}
    </div>
  </div>
);
