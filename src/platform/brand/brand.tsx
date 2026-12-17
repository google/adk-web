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
 * The product's mark and name, wherever the shell shows them: the sidebar
 * header (the mark beside the name), the module rail's home button (40px) and
 * Home's large mark. One owner, so every place draws the same brand.
 *
 * Agent Command Center is the official name ("ACC"), and the ADK logo stays
 * for now. There is no Logo option and no alternative mark.
 *
 * A team's custom logo (`accLogo.ts`, the session's `brand.logo`) replaces the ADK mark in all of them; with none, or
 * when the image fails to load, the ADK mark stays.
 */
import React from 'react';
import { ADK_LOGO_SRC } from '../core/glyphs.ts';
import { markAccLogoFailed, useLogo } from './logo.ts';
import { ACC_PRODUCT_NAME } from '../../copy.ts';

/** The mark's size beside the name in the sidebar header (measured: AGENTS.md "Visual: surfaces, content canvas, brand"). */
export const ACC_BRAND_MARK_SIZE = 24;

export interface BrandMarkProps extends Omit<React.ImgHTMLAttributes<HTMLImageElement>, 'src' | 'alt' | 'width' | 'height'> {
  size: number;
  /** A custom logo may be wider than tall (up to 4x), for a wordmark; the ADK mark stays square. */
  wide?: boolean;
}

/**
 * The mark at a size in px, in a square box, decorative (the name beside it or the button's label says what it is).
 * `object-contain` fits a logo that is not square inside the box without stretching it.
 */
export const BrandMark: React.FC<BrandMarkProps> = ({ size, wide, className, ...rest }) => {
  const logo = useLogo();
  return (
    <img
      {...rest}
      src={logo ?? ADK_LOGO_SRC}
      alt=""
      aria-hidden
      width={wide && logo ? undefined : size}
      height={size}
      // Preflight's `height: auto` would otherwise let a wide logo grow taller once its width is capped.
      style={wide ? { height: size, ...rest.style } : rest.style}
      className={`${className ?? 'shrink-0'} object-contain${wide ? ' w-auto max-w-[96px]' : ''}`}
      onError={logo ? markAccLogoFailed : undefined}
    />
  );
};

/** The mark and name for `NavRail headerBrand` and the module rail's label. */
export function useBrand(): { mark: React.ReactNode; name: string } {
  // `wide` also lifts the preflight's max-width: the mark draws larger than the 20px glyph slot it centers in.
  return { mark: <BrandMark size={ACC_BRAND_MARK_SIZE} wide className="shrink-0" />, name: ACC_PRODUCT_NAME };
}
