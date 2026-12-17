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

import React, { useState } from 'react';

interface AvatarProps {
  /**
   * The image source URL for the avatar.
   */
  src?: string;
  /**
   * Alternative text for the image. Also used to generate initials for the fallback.
   */
  alt?: string;
  /**
   * Size of the avatar in pixels. Defaults to 24.
   */
  size?: number;
  /**
   * Additional CSS classes.
   */
  className?: string;
  /**
   * If true, renders an accent ring around the avatar to indicate a signed-in account. The ring sits inside `size`,
   * around a face 80% as wide, so a ringed avatar takes the same room as a plain one.
   */
  gRing?: boolean;
  /**
   * Optional background color override for the avatar circle.
   */
  backgroundColor?: string;
  /**
   * Optional text color override for the initials/fallback text.
   */
  textColor?: string;
  /**
   * The avatar sits beside the person's visible name: it is hidden from assistive tech and shows no native tooltip, so
   * the name is read once and nothing pops over it (UI kit avatar, Accessibility).
   */
  decorative?: boolean;
}

/**
 * Monogram palette: ACC sapphire person-avatar tokens so light and dark surfaces keep crisp contrast.
 */
const MONOGRAM_FILL = 'var(--color-ge-agents-blue)';
const MONOGRAM_INK = 'var(--color-ge-agents-on-blue)';

/**
 * Avatar component representing a user or entity.
 * Features a circular image with a subtle On Surface Low outline overlay (the
 * UI kit `after:border-border` hairline, 1px at every size) so photos with light edges keep their shape.
 * Supports personalized initials fallback for named users (the UI kit Monogram)
 * and a high-quality default image fallback for anonymous users.
 * Optionally features an accent ring variation for signed-in accounts.
 */
export const Avatar: React.FC<AvatarProps> = ({
  src,
  alt = 'Avatar',
  size = 24,
  className = '',
  gRing = false,
  backgroundColor,
  textColor,
  decorative = false,
}) => {
  const [hasError, setHasError] = useState(false);

  const hasSpecificName = alt && alt !== 'Avatar';
  
  // Show initials if:
  // - src is missing AND we have a specific name to generate initials from.
  // - OR if image loading failed, and we have a specific name.
  const showInitialsFallback = (!src && hasSpecificName) || (hasError && hasSpecificName);
  
  // Show image if:
  // - src is provided (and hasn't failed).
  const showImage = src && !hasError;

  const getInitials = (name: string) => {
    if (!name || name === 'Avatar') return '';
    // Monogram shows a single letter: the first character of the name.
    return name.trim().charAt(0).toUpperCase();
  };

  const initials = getInitials(alt);

  // Outer container size style.
  const sizeStyle = {
    width: `${size}px`,
    height: `${size}px`,
  };

  // The G ring hugs the avatar inside its frame, as the UI kit Figma kit draws it (Avatar 16839:20438; the Storybook
  // draws it outside, 6px wider): its band and the gap under it each take a twentieth of the size a side, and the face
  // is the middle 80%. A ringed avatar then fills a glyph slot as a glyph does; drawn outside, the panel's 20px account
  // avatar painted 25px and crowded the row above it.
  const faceSize = gRing ? size * 0.8 : size;

  // Caller fill if given; otherwise monograms use sapphire tonal fill and anonymous fallback keeps `bg-ui-surface-dim`.
  const fill = backgroundColor ?? (showInitialsFallback ? MONOGRAM_FILL : undefined);

  // Inner container size.
  const innerSizeStyle = {
    width: `${faceSize}px`,
    height: `${faceSize}px`,
    ...(fill ? { backgroundColor: fill } : {}),
    ...(textColor ? { color: textColor } : {}),
  };

  return (
    <div
      className={`relative flex flex-shrink-0 select-none items-center justify-center ${gRing ? 'overflow-visible' : 'overflow-hidden rounded-full'} ${className}`}
      style={sizeStyle}
      title={decorative ? undefined : alt}
      aria-hidden={decorative || undefined}
    >
      {/* Inner circular avatar content */}
      <div
        className={`relative rounded-full overflow-hidden flex items-center justify-center ${fill ? '' : 'bg-ui-surface-dim'}`}
        style={innerSizeStyle}
      >
        {showInitialsFallback ? (
          // Monogram letter scales with avatar size so 24px avatars stay balanced and crisp.
          <span
            className={faceSize >= 28 ? 'body-medium-emphasized' : 'body-small-emphasized'}
            style={{ color: textColor ?? MONOGRAM_INK, lineHeight: 1 }}
          >
            {initials}
          </span>
        ) : showImage ? (
          <img
            src={src}
            alt={decorative ? '' : alt}
            onError={() => setHasError(true)}
            className="w-full h-full object-cover rounded-full"
          />
        ) : (
          // Generic icon fallback (Anonymous SVG)
          <svg
            xmlns="http://www.w3.org/2000/svg"
            width="14"
            height="15"
            viewBox="0 0 14 15"
            fill="none"
            className="w-[58%] h-[58%] text-ui-on-surface-variant"
          >
            <path
              d="M9.54492 3C9.54492 4.66 8.20492 6 6.54492 6C4.88492 6 3.54492 4.66 3.54492 3C3.54492 1.34 4.88492 0 6.54492 0C8.20492 0 9.54492 1.34 9.54492 3Z"
              fill="currentColor"
            />
            <path
              d="M0 11.1812C0 9.54496 2.87875 7.77246 6.545 7.77246C10.2113 7.77246 13.09 9.54496 13.09 11.1812C11.7038 13.3137 9.27625 14.7262 6.545 14.7262C3.81375 14.7262 1.38625 13.3137 0 11.1812Z"
              fill="currentColor"
            />
          </svg>
        )}

        {/* Standard Outline overlay from UI kit spec for photo avatars */}
        {showImage && (
          <div className="absolute inset-0 pointer-events-none">
            <svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" className="w-full h-full">
              {/* 1px at every size, as UI kit draws it (a scaling stroke drew 1.33px at 32px). */}
              <circle cx="12" cy="12" r="11.5" stroke="var(--sys-color-on-surface-low)" vectorEffect="non-scaling-stroke" />
            </svg>
          </div>
        )}
      </div>

      {/* Signed-in account ring: the frame's own box, so the ring never paints past `size`. */}
      {gRing && (
        <div className="absolute inset-0 pointer-events-none">
          <svg viewBox="0 0 30 30" fill="none" xmlns="http://www.w3.org/2000/svg" className="w-full h-full">
            {/*
              Single-token accent ring: a centered stroke width of 1.5 on a
              circle of radius 14.25 produces a 1.5-wide band spanning radius
              13.5 to 15 (45% to 50% of the box, flush with the ring container
              edge) so it aligns with the LiveMark sweep.
            */}
            <circle cx="15" cy="15" r="14.25" stroke="var(--sys-color-accent-fixed)" strokeWidth="1.5" />
          </svg>
        </div>
      )}
    </div>
  );
};

Avatar.displayName = 'Avatar';
