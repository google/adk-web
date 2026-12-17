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
 * Skeleton bones. Only the bones animate: the whole section never shimmers on a gray background, and a bone covers
 * each run of text in a cell.
 *
 * A bone stands in for one run of words or one figure, where those words will stand: a table cell, a card's title line,
 * a figure's line. The glint (`.acc-viz-skeleton` in index.css) sweeps inside each bone, clipped to its shape. The frame
 * around the bones (a card, a section's title, a table's header labels and row lines) is drawn by its owner as it will
 * be once loaded, and never glints. This file is the one owner of the glint on a bone; a chart's ghost marks take theirs
 * from `VizSkeleton`.
 */
import React from 'react';
import { cn } from '../../lib/utils.ts';
import { VIZ_INK } from '../shared/dataviz/viz.ts';

/** The bone's look: the Data Viz ghost ink (on-surface 8%, the same on any surface and in both themes) under the glint. */
const BONE = 'acc-viz-skeleton inline-block shrink-0 align-middle';

const SHAPE = {
  /** Words and figures: a bar with round ends. */
  pill: 'rounded-full',
  /** A dot or an avatar: `width` is its diameter. */
  circle: 'rounded-full',
  /** A glyph, a checkbox or a control's face: small corners. */
  box: 'rounded-extra-small',
} as const;

type SkeletonBoneShape = keyof typeof SHAPE;

export interface SkeletonBoneProps {
  id?: string;
  /** The bone's length: px, or a CSS length (`'60%'`). Default 64px; `null` leaves it to `className` (`flex-1`). */
  width?: number | string | null;
  /**
   * Its thickness: px, or a CSS length. Default `0.8em`: a bar a little under the words' height in the line it sits in,
   * so a bone in a Body M cell is about 11px and one on a Headline M figure about 22px. `null` leaves it to `className`.
   */
  height?: number | string | null;
  shape?: SkeletonBoneShape;
  /**
   * The glint's start, in ms after the first bone's: bones of one row or grid that start a little later, left to right,
   * read as one sweep across them (`--acc-glint-delay`).
   */
  delay?: number;
  className?: string;
}

/** One bone: decorative, so hidden from assistive tech (the skeleton's `role="status"` names what is loading). */
export const SkeletonBone: React.FC<SkeletonBoneProps> = ({ id, width = 64, height, shape = 'pill', delay, className }) => {
  const style: React.CSSProperties = {
    width: width === null ? undefined : width,
    height: height === null ? undefined : (height ?? (shape === 'circle' ? (width ?? undefined) : '0.8em')),
    background: VIZ_INK.ghost,
  };
  if (delay) (style as Record<string, string>)['--acc-glint-delay'] = `${delay}ms`;
  return <span id={id} aria-hidden data-skeleton-bone="" className={cn(BONE, SHAPE[shape], className)} style={style} />;
};

/**
 * One line of words in its own line box: the line height of the type class it is given (`className="body-small"`), the
 * bone centred in it, so the words take its place without moving anything.
 */
export const SkeletonLine: React.FC<{ width?: number | string | null; delay?: number; className?: string }> = ({ width, delay, className }) => (
  <span aria-hidden data-skeleton-line="" className={cn('flex h-[1lh] min-w-0 items-center', className)}>
    <SkeletonBone width={width} delay={delay} />
  </span>
);

/** A paragraph's lengths, % of its block: full lines and a short last one. */
const PARAGRAPH = [96, 88, 92, 64] as const;

/**
 * The card button (`ACC_CARD_BUTTON`, the 36px outlined pill) while its label loads: its frame as it will be, its words
 * one bone (`width`, the label's length), so the button stands where it will and only its label glints.
 */
export const SkeletonCardButton: React.FC<{ width: number; delay?: number; className?: string }> = ({ width, delay, className }) => (
  <span aria-hidden data-skeleton-card-button="" className={cn('inline-flex h-9 shrink-0 items-center rounded-full border border-ui-on-surface-low px-3 body-medium', className)}>
    <SkeletonBone width={width} delay={delay} />
  </span>
);

/**
 * A block of words while it loads (a step's content, a document): its lines as `SkeletonLine`s in the type class it is
 * given, of lengths that vary (`widths`, % of the block), each glint a beat after the line above.
 */
export const SkeletonLines: React.FC<{ widths?: readonly number[]; className?: string }> = ({ widths = PARAGRAPH, className }) => (
  <span aria-hidden data-skeleton-lines="" className="flex min-w-0 flex-col">
    {widths.map((width, i) => (
      // The lines never reorder: a line's place is its key.
      <SkeletonLine key={i} width={`${width}%`} delay={i * 60} className={className} />
    ))}
  </span>
);

/**
 * Widths that vary from row to row around a column's own (`base`), so a column of bones reads as words of different
 * lengths, never as one stripe. Pure: the same row and column always give the same width.
 */
export const boneWidth = (base: number, row: number, column = 0): number => {
  const steps = [1, 0.72, 0.88, 0.6, 0.94, 0.78];
  return Math.max(16, Math.round(base * steps[(row * 2 + column) % steps.length]));
};
