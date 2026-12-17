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
import { useReducedMotion } from 'framer-motion';

interface ShimmerTextProps {
  children: React.ReactNode;
  /** Base text color (the resting color). Default: '#bdc1c6' */
  baseColor?: string;
  /** Highlight color (the sweep). Default: '#5f6368' */
  highlightColor?: string;
  /** Width of the highlight band as a percentage (0-100). Default: 15 */
  highlightWidth?: number;
  /** Duration of one full sweep in seconds. Default: 1.2: ACC sets this UI kit default (faster
   *  than the old 2). A caller may still pass
   *  its own. */
  duration?: number;
  /** Additional CSS class names */
  className?: string;
}

/**
 * ShimmerText renders text with a sweeping shimmer/highlight animation.
 * Useful for loading or in-progress states (e.g. "Running tasks", "Thinking").
 *
 * @example
 * <ShimmerText>Running tasks</ShimmerText>
 * <ShimmerText baseColor="#9aa0a6" highlightColor="#e8eaed" duration={1.5}>Loading</ShimmerText>
 */
export const ShimmerText: React.FC<ShimmerTextProps> = ({
  children,
  baseColor = 'var(--sys-color-on-surface-variant)',
  highlightColor = 'var(--sys-color-on-surface)',
  highlightWidth = 15,
  duration = 1.2,
  className = '',
}) => {
  // Reduced motion: no sweep, the text rests in its base color (UI kit tool parts).
  const reduce = useReducedMotion();
  if (reduce) {
    return (
      <span className={className} style={{ color: baseColor }}>
        {children}
      </span>
    );
  }

  const half = highlightWidth / 2;
  const gradientStops = [
    `${baseColor} 0%`,
    `${baseColor} ${50 - half}%`,
    `${highlightColor} 50%`,
    `${baseColor} ${50 + half}%`,
    `${baseColor} 100%`,
  ].join(', ');

  return (
    <span
      className={`inline-block bg-clip-text text-transparent ${className}`}
      style={{
        backgroundImage: `linear-gradient(90deg, ${gradientStops})`,
        backgroundSize: '300% 100%',
        animationDuration: `${duration}s`,
        animationTimingFunction: 'linear',
        animationIterationCount: 'infinite',
        animationName: 'shimmer-text',
      }}
    >
      {children}
    </span>
  );
};
