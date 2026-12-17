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

// A chart in a card: the
// in-page card frame, the title line (the title, then a one-line caption slot under it; a legend or a grip at the
// line's end), the plot slot (one focusable image that skims through `useSkim`), and the readout, in the caption slot or
// in a float on the mark. Hover and focus change only the marks the host draws in the plot and the readout's text: the
// frame never moves, mounts or repaints. The host draws the marks (a canvas, an SVG) from `skim.active`. A caption with
// `captionHover` (how its figure was measured) is a button in the caption's ink: hover and focus
// turn it full ink and open a hover card that takes no pointer; the skim's readout still takes the slot.

import React from 'react';
import { cn } from '../../../lib/utils.ts';
import { ACC_CARD, ACC_CARD_HEADER, ACC_CARD_MUTED, ACC_CARD_TITLE } from '../../../ui/shared/card.ts';
import { Tooltip } from '../../../ui/tooltip/Tooltip.tsx';
import type { HoverBullet } from '../../../ui/shared/calm/hoverCard.tsx';
import { ACC_FOCUS_RING } from '../../../ui/shared/hoverInk.ts';
import { HoverCard } from '../hover-card/HoverCard.tsx';
import type { UseSkimResult } from '../../react/useSkim.ts';

export const CHART_CARD_PATTERN = 'chart-card';
/** The caption slot: one line at rest (the takeaway or the unit) that the readout replaces; it never grows. */
export const CHART_CARD_CAPTION = 'block h-5 truncate tabular-nums';
/**
 * The caption as its hover card's trigger (`captionHover`): text that explains, not a control that acts. A real button
 * for the keyboard, in the caption's muted ink and type; hover and focus turn it full ink, never an underline or a fill
 * It keeps the slot's one line and never moves.
 */
export const CHART_CARD_CAPTION_TRIGGER = `max-w-full cursor-default truncate rounded-extra-small text-left align-top transition-colors duration-short3 ease-standard hover:text-ui-on-surface focus-visible:text-ui-on-surface ${ACC_FOCUS_RING}`;

/**
 * Facts about the caption's figure, for a hover card on the caption (how it was measured: "Sample data"). The card has no
 * action and takes no pointer, so the plot's skim under it still answers.
 */
export interface ChartCardCaptionHover {
  /** The card's title: the chart's name. */
  title: React.ReactNode;
  /** The facts, one bullet each, as `provenanceHoverOf` returns them. */
  bullets: readonly (string | HoverBullet)[];
  /** A data attribute that names the card for tests and probes. */
  marker?: `data-${string}`;
}

/** The plot: one focusable image with the 2px ink focus ring; a crosshair cursor when a press picks buckets. */
export const CHART_CARD_PLOT = 'relative select-none rounded-extra-small outline-none focus-visible:ring-2 focus-visible:ring-ui-on-surface';

export interface ChartCardProps {
  /** The card's id; the title is `<id>-title` and labels the card. */
  id: string;
  title: React.ReactNode;
  /** The caption slot's text at rest: the takeaway, else the unit. */
  caption?: React.ReactNode;
  /**
   * A hover card on the caption at rest: how its figure was measured. The caption keeps the
   * counts ("37M tokens over range"); these facts go here. While the plot skims, the readout takes the slot as before.
   */
  captionHover?: ChartCardCaptionHover;
  /** The skim's readout ("2:30 AM · p50 479 ms"), or null at rest. */
  readout?: string | null;
  /**
   * Where the readout shows: `caption` (the default) swaps it into the caption slot; `float` opens it over the mark at
   * `floatAt` (a chart with no resting caption).
   */
  readoutPlace?: 'caption' | 'float';
  /** The float's anchor in plot pixels, the active mark's point. */
  floatAt?: { x: number; y: number } | null;
  /** At the title line's end: the legend, then a grip. */
  end?: React.ReactNode;
  /** The plot's accessible name. */
  label: string;
  /** The skim the host draws from (`useSkim`). */
  skim: UseSkimResult;
  /** The plot takes focus and keys (it has data). */
  focusable?: boolean;
  /** The plot's height in px, axes included. */
  height: number;
  /** The bucket under a pointer offset from the plot's left edge, or null (`skimBucketAt`). */
  bucketAt?: (offset: number) => number | null;
  /** A press picks buckets: the crosshair cursor. */
  crosshair?: boolean;
  /** The plot element, for the host's width measure. */
  plotRef?: React.Ref<HTMLDivElement>;
  /** The host's own pointer work on the plot (a bucket brush), after the skim. These go on the plot, never the frame. */
  onPointerMove?: (event: React.PointerEvent<HTMLDivElement>) => void;
  onPointerDown?: (event: React.PointerEvent<HTMLDivElement>) => void;
  onPointerUp?: (event: React.PointerEvent<HTMLDivElement>) => void;
  onPointerCancel?: (event: React.PointerEvent<HTMLDivElement>) => void;
  /** Layout only: the classes a board puts on its slot (the card's corners in a connected group). */
  className?: string;
  /** Omit the card's outer surface and border when seated inside a shared multi-chart section card. */
  frameless?: boolean;
  /** The marks: a canvas or an SVG, and absolutely placed labels. */
  children?: React.ReactNode;
}

/** A chart in a card: frame, title line, caption slot, plot with the skim, and the readout. */
export const ChartCard: React.FC<ChartCardProps> = ({
  id,
  title,
  caption,
  captionHover,
  readout = null,
  readoutPlace = 'caption',
  floatAt = null,
  end,
  label,
  skim,
  focusable = true,
  height,
  bucketAt,
  crosshair = false,
  plotRef,
  onPointerMove,
  onPointerDown,
  onPointerUp,
  onPointerCancel,
  className,
  frameless = false,
  children,
}) => {
  const skimming = skim.active !== null;
  const inCaption = readoutPlace === 'caption';
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      data-sdk-pattern={CHART_CARD_PATTERN}
      className={cn(frameless ? 'flex min-w-0 flex-col gap-3 p-4' : ACC_CARD, className)}
    >
      <div data-sdk-part="chart-card-header" className={cn(ACC_CARD_HEADER, 'justify-between gap-4')}>
        <div className="flex min-w-0 flex-col">
          <h3 id={`${id}-title`} data-sdk-part="chart-card-title" className={ACC_CARD_TITLE}>
            {title}
          </h3>
          {(inCaption || caption !== undefined) && (
            <span data-sdk-part="chart-card-caption" data-viz-readout-slot="" className={cn(CHART_CARD_CAPTION, ACC_CARD_MUTED)} aria-live={inCaption && skimming ? 'polite' : 'off'}>
              {(inCaption ? readout : null) ??
                (captionHover && caption !== undefined && caption !== null && caption !== '' ? (
                  <HoverCard
                    title={captionHover.title}
                    bullets={captionHover.bullets}
                    marker={captionHover.marker}
                    interactive={false}
                    trigger={(props) => (
                      <button type="button" {...props} data-sdk-part="chart-card-caption-trigger" className={CHART_CARD_CAPTION_TRIGGER}>
                        {caption}
                      </button>
                    )}
                  />
                ) : (
                  caption
                ))}
            </span>
          )}
        </div>
        {/* The legend and the grip end the header line together. */}
        <div data-sdk-part="chart-card-end" className="flex shrink-0 items-start gap-3 empty:hidden">
          {end}
        </div>
      </div>
      <div
        data-sdk-part="chart-card-plot"
        data-viz-plot=""
        className={cn(CHART_CARD_PLOT, 'shrink-0', crosshair && 'cursor-crosshair')}
        ref={plotRef}
        role="img"
        aria-label={label}
        tabIndex={focusable ? 0 : undefined}
        style={{ height, minHeight: height }}
        onKeyDown={skim.onKeyDown}
        onFocus={skim.onFocus}
        onBlur={skim.onBlur}
        onPointerMove={(e) => {
          if (bucketAt) skim.point(bucketAt(e.clientX - e.currentTarget.getBoundingClientRect().left), e);
          onPointerMove?.(e);
        }}
        onPointerDown={onPointerDown}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        onPointerLeave={skim.leave}
        onMouseLeave={skim.leave}
      >
        {children}
        {!inCaption && readout !== null && floatAt && (
          <Tooltip
            key={skim.active ?? -1}
            content={readout}
            open
            onOpenChange={(next) => {
              if (!next) skim.set(null);
            }}
            placement="top"
            showArrow={false}
          >
            <span
              aria-hidden
              data-sdk-part="chart-card-float"
              className="pointer-events-none absolute h-2 w-2 -translate-x-1/2 -translate-y-1/2"
              style={{ left: floatAt.x, top: floatAt.y }}
            />
          </Tooltip>
        )}
      </div>
    </section>
  );
};
