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

import React from 'react';

const cn = (...classes: (string | undefined | null | false)[]) => classes.filter(Boolean).join(' ');

// Original neutral geometric hex-node emblem on a 32x32 viewBox using V2 system tokens.
const HEX_PATH =
  'M13.75 4.3Q16 3 18.25 4.3L25.01 8.2Q27.26 9.5 27.26 12.1V19.9Q27.26 22.5 25.01 23.8L18.25 27.7Q16 29 13.75 27.7L6.99 23.8Q4.74 22.5 4.74 19.9V12.1Q4.74 9.5 6.99 8.2Z';

export interface BrandSpark32Props extends React.HTMLAttributes<HTMLDivElement> {
  className?: string;
  /**
   * Color treatment of the fallback geometric emblem.
   * - `multicolor` (default): layered tonal accent hex-node using V2 surface and accent tokens.
   * - `blue`: solid V2 accent hex-node variation.
   */
  variant?: 'multicolor' | 'blue';
}

export const BrandSpark32 = ({ className, variant = 'multicolor', ...props }: BrandSpark32Props) => {
  const isSolid = variant === 'blue';

  return (
    <div
      className={cn('flex items-center justify-center w-8 h-8 shrink-0 aspect-square select-none', className)}
      style={{ display: 'flex', width: '32px', height: '32px', justifyContent: 'center', alignItems: 'center', aspectRatio: '1/1' }}
      {...props}
    >
      <svg
        xmlns="http://www.w3.org/2000/svg"
        width="32"
        height="32"
        viewBox="0 0 32 32"
        fill="none"
        className="w-full h-full"
        aria-hidden="true"
      >
        {isSolid ? (
          <>
            <path d={HEX_PATH} fill="var(--sys-color-accent-fixed)" />
            <circle cx="16" cy="16" r="5.5" stroke="var(--sys-color-white)" strokeWidth="2.25" />
            <circle cx="16" cy="16" r="1.8" fill="var(--sys-color-white)" />
          </>
        ) : (
          <>
            <path
              d={HEX_PATH}
              fill="var(--sys-color-accent-container)"
              stroke="var(--sys-color-accent-fixed)"
              strokeWidth="2.25"
              strokeLinejoin="round"
            />
            <circle cx="16" cy="16" r="5.5" fill="var(--sys-color-accent-fixed)" />
            <circle cx="16" cy="16" r="2.2" fill="var(--sys-color-surface-bright)" />
          </>
        )}
      </svg>
    </div>
  );
};
