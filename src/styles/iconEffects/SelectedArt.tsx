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
 * Draws a glyph's designed selected form (`iconSelectedArt.ts`): the outlined
 * `<Icon>` as at rest over the authored art, in one 1em box that lays out exactly as a plain `<Icon>`.
 *
 * - `<SelectedIcon>` draws the selected form whole; a glyph with no art (or drawn over its `maxPx`) falls back to
 *   `<Icon filled>` (the font's form).
 * - `<SelectedArt>` is the art layer alone, filling its parent's 1em box (`absolute inset-0`), for a component that
 *   draws the glyph itself (mount it before the glyph in a `relative` box; the glyph keeps its rest weight).
 *
 * Both are `aria-hidden`, add no text node and no pointer target, and paint in `currentColor`. Nothing animates.
 */
import React from 'react';
import { Icon, resolveIconPx, type IconProps } from '../Icons.tsx';
import { selectedArtFor, type SelectedArtShape, type SelectedIconArt } from './iconSelectedArt.ts';

const cn = (...classes: (string | undefined | null | false)[]) => classes.filter(Boolean).join(' ');

/** SVG attributes of one shape, painted in `paint` (`currentColor` for ink, `black` for a cut in the mask). */
const shapeAttrs = (s: SelectedArtShape, paint: string): React.SVGProps<SVGPathElement> => {
  // `opacity` on the element composites its fill and stroke as one, so a grown region keeps one alpha.
  if (s.line) return { d: s.d, fill: 'none', stroke: paint, strokeWidth: s.line, strokeLinecap: 'round', strokeLinejoin: 'round', opacity: s.opacity };
  return {
    d: s.d,
    opacity: s.opacity,
    fill: paint,
    fillRule: s.fillRule,
    clipRule: s.fillRule,
    ...(s.grow ? { stroke: paint, strokeWidth: s.grow * 2, strokeLinejoin: 'round' as const } : {}),
  };
};

export interface SelectedArtProps {
  /** The glyph whose art to draw (looked up with `selectedArtFor`). */
  glyph: string;
  /** The glyph's size in px (default 20): over the entry's `maxPx` nothing draws, and the glyph keeps the font's form. */
  px?: number;
  /** Draw this art instead of the glyph's entry (the tune page's candidates). */
  art?: SelectedIconArt;
  className?: string;
}

/** The art layer alone, filling its parent's 1em box. Renders nothing for a glyph with no art at `px`. */
export const SelectedArt: React.FC<SelectedArtProps> = ({ glyph, px, art: artProp, className }) => {
  const art = artProp ?? selectedArtFor(glyph, px);
  const maskId = `selected-art-${React.useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  if (!art) return null;
  const cuts = art.cuts ?? [];
  return (
    <svg
      viewBox="0 0 100 100"
      aria-hidden="true"
      focusable="false"
      data-selected-art={glyph}
      className={cn('pointer-events-none absolute inset-0 size-full overflow-visible', className)}
    >
      {cuts.length > 0 && (
        <mask id={maskId} maskUnits="userSpaceOnUse" x="-10" y="-10" width="120" height="120">
          <rect x="-10" y="-10" width="120" height="120" fill="white" />
          {cuts.map((c, i) => <path key={i} {...shapeAttrs(c, 'black')} />)}
        </mask>
      )}
      <g mask={cuts.length > 0 ? `url(#${maskId})` : undefined}>
        {art.shapes.map((s, i) => <path key={i} {...shapeAttrs(s, 'currentColor')} />)}
      </g>
    </svg>
  );
};
SelectedArt.displayName = 'SelectedArt';

export interface SelectedIconProps extends Pick<IconProps, 'className' | 'size' | 'style' | 'font'> {
  /** The glyph's name, as for `<Icon>`. */
  children: string;
  /** Draw this art instead of the glyph's entry; `null` forces the font's form (`<Icon filled>`). */
  art?: SelectedIconArt | null;
}

/**
 * A glyph's selected form, laid out as a plain `<Icon>` with the same props: the designed art under the outlined glyph,
 * or `<Icon filled>` for a glyph with no art.
 */
export const SelectedIcon: React.FC<SelectedIconProps> = ({ children, className, size, style, font, art: artProp }) => {
  const px = resolveIconPx(size, className, style);
  const art = artProp === null ? undefined : (artProp ?? selectedArtFor(children, px));
  if (!art) return <Icon className={className} size={size} style={style} font={font} filled>{children}</Icon>;
  return (
    <span
      data-selected-icon={children}
      aria-hidden="true"
      className={cn('relative flex items-center justify-center align-middle leading-none select-none', className)}
      style={{ fontSize: px, ...style }}
    >
      <SelectedArt glyph={children} art={art} />
      <Icon size={px} font={font} className="relative" style={art.outline === 'none' ? { visibility: 'hidden' } : undefined}>
        {children}
      </Icon>
    </span>
  );
};
SelectedIcon.displayName = 'SelectedIcon';
