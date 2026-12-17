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

import React, { useEffect, useMemo, useState, useRef } from 'react';
import { LUM_PROGRESS_LOADING } from '../../copy.ts';

interface AngleValues {
  p_start_deg: number;
  p_len_deg: number;
  p_end_deg: number;
  s_start_deg: number;
  s_len_deg: number;
  s_end_deg: number;
}
interface CircularProgressIndicatorProps {
  /** The progress value (0-100) for determinate spinners. */
  value?: number;
  /** If true, the spinner will be indeterminate. */
  isIndeterminate?: boolean;
  /** The size (width and height) of the spinner in pixels. Defaults to 40. */
  size?: number;
  /** The thickness of the spinner stroke in pixels. Defaults to 10% of size. */
  strokeWidth?: number;
  /** Additional CSS classes to apply to the primary ring. */
  className?: string;
  /** Additional CSS classes for the secondary (track) ring in indeterminate mode. */
  secondaryClassName?: string;
  /** If true, displays the percentage value in the center. */
  showLabel?: boolean;
  /** For indeterminate spinners, allows scrubbing through the animation. Value is number of cycles (e.g., 0.5 is halfway). */
  animationProgress?: number;
  /** Callback that returns calculated angles when scrubbing. */
  onValuesChange?: (values: AngleValues) => void;
  /** The separation between the primary and secondary rings, in degrees. Defaults to 24. */
  gapAngleDegrees?: number;
  /** The duration of one full rotation cycle in milliseconds. Defaults to 1000: ACC sets this UI kit default (a
   *  faster spinner reads as working harder; was 2000). A caller may still pass its own. */
  rotationDuration?: number;
  /** The duration of one full "breathing" (grow/shrink) cycle in milliseconds. Defaults to 3000, three turns per
   *  breath: ACC sets this UI kit default (faster spinner; was 6000). A caller may still
   *  pass its own. */
  breathingDuration?: number;
  /** The maximum size of the primary ring as a percentage of circumference. Defaults to 85. */
  maxRingSizePercent?: number;
  /** If true, the breathing animation will be reversed (shrink then grow). Defaults to false. */
  reverseBreathing?: boolean;
  /** Additional styles for the primary ring. */
  primaryStyle?: React.CSSProperties;
  /** Additional styles for the secondary ring. */
  secondaryStyle?: React.CSSProperties;
}

const easeInOutCubic = (t: number) => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

export const CircularProgressIndicator: React.FC<CircularProgressIndicatorProps> = ({
  value = 0,
  isIndeterminate = false,
  size = 40,
  strokeWidth: strokeWidthProp,
  className = 'text-[color:var(--sys-color-accent-fixed)]',
  secondaryClassName,
  showLabel = false,
  animationProgress,
  onValuesChange,
  gapAngleDegrees: gapAngleDegreesProp,
  rotationDuration = 1000,
  breathingDuration = 3000,
  maxRingSizePercent = 85,
  reverseBreathing = false,
  primaryStyle,
  secondaryStyle,
}) => {
  const [localRotationProgress, setLocalRotationProgress] = useState(0);
  const [localBreathingProgress, setLocalBreathingProgress] = useState(0);
  const animationFrameId = useRef<number | undefined>(undefined);
  const lastTimestamp = useRef<number | undefined>(undefined);
  
  // If strokeWidth or gapAngleDegrees are not provided, calculate default values.
  // strokeWidth scales proportionally with size.
  const strokeWidth = strokeWidthProp ?? size * 0.1;
  // gapAngleDegrees is constant to maintain visual proportions of the gap at any size.
  const gapAngleDegrees = gapAngleDegreesProp ?? 24;
  
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;

  // Animate standard indeterminate spinners using requestAnimationFrame
  useEffect(() => {
    if (isIndeterminate && animationProgress === undefined) {
      const animate = (timestamp: number) => {
        if (lastTimestamp.current === undefined) {
          lastTimestamp.current = timestamp;
        }
        const delta = timestamp - lastTimestamp.current;
        lastTimestamp.current = timestamp;

        setLocalRotationProgress(prev => prev + (delta / rotationDuration));
        setLocalBreathingProgress(prev => prev + (delta / breathingDuration));

        animationFrameId.current = requestAnimationFrame(animate);
      };
      animationFrameId.current = requestAnimationFrame(animate);
    } else {
        // Reset for determinate or controlled spinners
        lastTimestamp.current = undefined;
    }

    return () => {
      if (animationFrameId.current) {
        cancelAnimationFrame(animationFrameId.current);
      }
    };
  }, [isIndeterminate, animationProgress, rotationDuration, breathingDuration]);
  

  // Unified calculation logic for all indeterminate spinners
  const indeterminateSpinnerData = useMemo(() => {
    if (!isIndeterminate) {
      return null;
    }
    
    // Use the external animationProgress if provided (for scrubbing), otherwise use the internal animation states
    const effectiveRotationProgress = animationProgress ?? localRotationProgress;
    const effectiveBreathingProgress = animationProgress ?? localBreathingProgress;

    const C = circumference;
    const minLength = C * 0.16;
    const maxLength = C * (maxRingSizePercent / 100);
    
    const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

    // "Breathing" effect is driven by the breathing progress
    const p_arc_phase = effectiveBreathingProgress % 1.0;
    let t_unidirectional = p_arc_phase < 0.5 ? p_arc_phase * 2 : (1 - p_arc_phase) * 2;
    
    if (reverseBreathing) {
      t_unidirectional = 1 - t_unidirectional;
    }

    const t_eased = easeInOutCubic(t_unidirectional);
    const p_len = lerp(minLength, maxLength, t_eased);
    
    // Rotation is driven by the linear rotation progress
    const p_off = -(effectiveRotationProgress * C);
    
    const totalGapDegrees = gapAngleDegrees * 2;
    const gapPixels = (gapAngleDegrees / 360) * C;
    const totalGapPixels = (totalGapDegrees / 360) * C;

    const s_len = Math.max(0, C - p_len - totalGapPixels);
    // The secondary ring's offset tracks the primary ring to maintain the gap
    const s_off = p_off - p_len - gapPixels;

    const styles = {
      primaryStyle: { strokeDasharray: `${p_len} ${C - p_len}`, strokeDashoffset: p_off },
      secondaryStyle: { strokeDasharray: `${s_len} ${C - s_len}`, strokeDashoffset: s_off },
    };

    const toPositiveAngle = (val: number) => (val % 360 + 360) % 360;

    const p_len_deg = (p_len / C) * 360;
    const p_start_deg = toPositiveAngle((-p_off / C) * 360);
    const p_end_deg = toPositiveAngle(p_start_deg + p_len_deg);

    const s_len_deg = (s_len / C) * 360;
    const s_start_deg = toPositiveAngle((-s_off / C) * 360);
    const s_end_deg = toPositiveAngle(s_start_deg + s_len_deg);
    
    const angles = { p_start_deg, p_len_deg, p_end_deg, s_start_deg, s_len_deg, s_end_deg };
    
    return { styles, angles };

  }, [isIndeterminate, animationProgress, localRotationProgress, localBreathingProgress, size, strokeWidth, circumference, gapAngleDegrees, maxRingSizePercent, reverseBreathing]);

  // Report values back to parent when scrubbing
  useEffect(() => {
    if (indeterminateSpinnerData && onValuesChange && animationProgress !== undefined) {
      onValuesChange(indeterminateSpinnerData.angles);
    }
  }, [indeterminateSpinnerData, onValuesChange, animationProgress]);

  // Determinate spinner renderer
  const determinateSpinnerData = useMemo(() => {
    const C = circumference;
    
    // At 100, the ring becomes a full circle with no gap for a "complete" look.
    if (value >= 100) {
      return {
        primaryStyle: {
          strokeDasharray: `${C} 0`,
          transition: 'stroke-dasharray 0.3s ease-in-out',
        },
        secondaryStyle: {
          // Explicitly hide secondary ring at 100%
          strokeDasharray: `0 ${C}`,
          transition: 'stroke-dasharray 0.3s ease-in-out, stroke-dashoffset 0.3s ease-in-out',
          opacity: 0,
        },
      };
    }

    const totalGapDegrees = gapAngleDegrees * 2;
    const totalGapPixels = (totalGapDegrees / 360) * C;
    const gapPixels = totalGapPixels / 2;

    const clampedValue = Math.max(0, value);

    // The primary ring length is a percentage of the total circumference
    const p_len = (clampedValue / 100) * C;
    
    // The secondary ring fills the rest, minus the gaps
    const s_len_raw = C - p_len - totalGapPixels;
    
    // The secondary ring is offset to start after the primary ring and one gap
    const s_off = -p_len - gapPixels;

    // Hide the secondary ring if its calculated length is less than a small threshold (e.g., 1px).
    // This prevents a "dot" artifact from appearing due to the round line caps
    // on a zero or near-zero length segment, which was causing it to appear at the wrong position.
    const isSecondaryVisible = s_len_raw > 1;
    const s_len = Math.max(0, s_len_raw);

    return {
      primaryStyle: {
        strokeDasharray: `${p_len} ${C - p_len}`,
        transition: 'stroke-dasharray 0.3s ease-in-out',
      },
      secondaryStyle: {
        strokeDasharray: `${s_len} ${C - s_len}`,
        strokeDashoffset: s_off,
        transition: 'stroke-dasharray 0.3s ease-in-out, stroke-dashoffset 0.3s ease-in-out, opacity 0.3s ease-in-out',
        opacity: isSecondaryVisible ? 1 : 0,
      },
    };
  }, [value, circumference, gapAngleDegrees]);

  // Render logic

  if (isIndeterminate) {
    const finalSecondaryClassName = secondaryClassName ?? 'text-ui-accent-container';
    
    // Unified Renderer for all Indeterminate spinners
    if (indeterminateSpinnerData) {

      return (
        <div
          className="relative"
          style={{ width: size, height: size }}
          role="progressbar"
          aria-busy="true"
          aria-label={LUM_PROGRESS_LOADING}
        >
          <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
            <circle
              className={finalSecondaryClassName}
              stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round"
              fill="transparent" r={radius} cx={size / 2} cy={size / 2}
              style={{ ...indeterminateSpinnerData.styles.secondaryStyle, ...secondaryStyle }}
            />
            <circle
              className={className}
              stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round"
              fill="transparent" r={radius} cx={size / 2} cy={size / 2}
              style={{ ...indeterminateSpinnerData.styles.primaryStyle, ...primaryStyle }}
            />
          </svg>
        </div>
      );
    }
    return null;
  }

  const finalSecondaryClassName = secondaryClassName ?? 'text-ui-accent-container';

  return (
    <div
      className="relative" style={{ width: size, height: size }}
      role="progressbar" aria-valuenow={value} aria-valuemin={0} aria-valuemax={100}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
        <circle
          className={finalSecondaryClassName}
          stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round"
          fill="transparent" r={radius} cx={size / 2} cy={size / 2}
          style={{ ...determinateSpinnerData.secondaryStyle, ...secondaryStyle }}
        />
        <circle
          className={className}
          stroke="currentColor" strokeWidth={strokeWidth}
          strokeLinecap="round" fill="transparent"
          r={radius} cx={size / 2} cy={size / 2}
          style={{ ...determinateSpinnerData.primaryStyle, ...primaryStyle }}
        />
      </svg>
      {showLabel && (
        <span
          className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 text-lg font-semibold text-ui-on-surface-variant"
          style={{ fontSize: size / 5 }}
        >
          {`${Math.round(value)}%`}
        </span>
      )}
    </div>
  );
};
