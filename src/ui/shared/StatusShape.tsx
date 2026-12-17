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
 * One status shape for every surface (Oct 25, `docs/oct25/refine.md` R2): the fleet map's items, its legend, Needs
 * attention and the Policies section draw a status the same way, so shape and color agree everywhere and color is never
 * the only cue (WCAG 1.4.1). An error is a rounded square, a warning a diamond, in policy a quiet circle, advisory a
 * hollow circle. Color here only ever means status: an agent's identity hue belongs to its face, never to this mark (R3).
 * Decorative: the words beside it carry the meaning. Owner: lane map. The map draws the same geometry through
 * `AccShapeGlyph`, which takes the paint apart from the shape: on the map the shape is the policy status and the color
 * is the lens.
 */
import React from 'react';
import { cn } from '../../lib/utils.ts';

export type StatusTone = 'error' | 'warning' | 'ok' | 'advisory';
type AccShape = 'square' | 'diamond' | 'circle';

/** The shape of each tone. */
const ACC_TONE_SHAPE: Record<StatusTone, AccShape> = { error: 'square', warning: 'diamond', ok: 'circle', advisory: 'circle' };

/**
 * The one in-policy color: the map's quiet mark, its legend key and every `AccStatusShape` `ok` read
 * these two variables, so they never differ. Dark: on-surface at 28% (on-surface-low's 12% read about 1.3:1); light:
 * on-surface at 36%, about 2.5:1 on the canvas and the card (an 18% fill and edge read faint). Put
 * `ACC_OK_VARS` on any element that paints with `ACC_OK_FILL` and `ACC_OK_EDGE`.
 */
const ACC_OK_VARS =
  '[--acc-ok-fill:color-mix(in_srgb,var(--sys-color-on-surface)_36%,transparent)] [--acc-ok-edge:transparent] dark:[--acc-ok-fill:color-mix(in_srgb,var(--sys-color-on-surface)_28%,transparent)]';
const ACC_OK_FILL = 'var(--acc-ok-fill)';
const ACC_OK_EDGE = 'var(--acc-ok-edge)';

/** Status roles only; in policy is the one quiet color above. */
const INK: Record<StatusTone, string> = {
  error: 'text-ui-error',
  warning: 'text-ui-warning',
  ok: '',
  advisory: 'text-ui-on-surface-variant',
};

/**
 * The geometry, in a 12-unit box: the square and the circle span 10 units and the diamond's diagonal about 11 (an 8-unit
 * square turned 45°: at 7.2 it read smaller than its neighbors on the map), so the three read as one size. An outline
 * insets by half its stroke, so a hollow shape keeps the solid one's outer edge.
 */
function shapeNode(shape: AccShape, inset: number, paint: { fill: string; stroke?: string; strokeWidth?: number }) {
  if (shape === 'circle') return <circle cx="6" cy="6" r={5 - inset} {...paint} />;
  if (shape === 'square') return <rect x={1 + inset} y={1 + inset} width={10 - 2 * inset} height={10 - 2 * inset} rx={Math.max(0, 2.5 - inset)} {...paint} />;
  return <rect x={2 + inset} y={2 + inset} width={8 - 2 * inset} height={8 - 2 * inset} rx={Math.max(0, 1.5 - inset)} transform="rotate(45 6 6)" {...paint} />;
}

interface AccShapeGlyphProps {
  shape: AccShape;
  size?: number;
  /** The fill (`solid`) or the stroke (`outline`); any CSS color. Defaults to `currentColor`. */
  color?: string;
  /** `solid` fills the shape; `outline` draws only its edge. */
  fill?: 'solid' | 'outline';
  /** A solid shape's 1px edge, inside its outline (the light theme's quiet track). */
  edge?: string;
  /** The outline's width in the 12-unit box. */
  stroke?: number;
  className?: string;
  style?: React.CSSProperties;
  'data-status-shape'?: string;
}

/** A status shape with its paint given apart. */
const ShapeGlyph: React.FC<AccShapeGlyphProps> = ({ shape, size = 10, color = 'currentColor', fill = 'solid', edge, stroke = 1.5, className, ...rest }) => {
  const px = 12 / size;
  return (
    <svg aria-hidden viewBox="0 0 12 12" width={size} height={size} data-shape={shape} data-fill={fill} className={cn('shrink-0', className)} {...rest}>
      {fill === 'solid' ? (
        <>
          {shapeNode(shape, 0, { fill: color })}
          {edge && shapeNode(shape, px / 2, { fill: 'none', stroke: edge, strokeWidth: px })}
        </>
      ) : (
        shapeNode(shape, stroke / 2, { fill: 'none', stroke: color, strokeWidth: stroke })
      )}
    </svg>
  );
};

export const StatusShape: React.FC<{ tone: StatusTone; size?: number; className?: string }> = ({ tone, size = 10, className }) =>
  tone === 'ok' ? (
    <ShapeGlyph shape="circle" size={size} color={ACC_OK_FILL} edge={ACC_OK_EDGE} data-status-shape={tone} className={cn(ACC_OK_VARS, className)} />
  ) : (
    <ShapeGlyph shape={ACC_TONE_SHAPE[tone]} fill={tone === 'advisory' ? 'outline' : 'solid'} size={size} data-status-shape={tone} className={cn(INK[tone], className)} />
  );
