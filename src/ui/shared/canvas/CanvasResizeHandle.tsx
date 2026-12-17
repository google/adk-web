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

// Vertical drag edge between the conversation and the app canvas: App builder's treatment. A 16px hit area over the gutter that draws nothing at rest,
// on hover or while dragging, and shows no tooltip: the col-resize cursor is the cue. Keyboard focus shows
// an on-surface pill. Keyboard: ←/→ nudge 24px, Home/End jump to the limits (ARIA window-splitter pattern);
// with `defaultValue`, Enter and a double click go to it. The gesture, the keys and
// the separator's values come from the SDK's `useResize`; the width stays with the caller.
import React, { useLayoutEffect, useRef } from 'react';
import { ACC_ARIA_RESIZE_CANVAS } from '../../../copy.ts';
import { useResize } from '../../../sdk/react/useResize.ts';

const cn = (...classes: (string | undefined | null | false)[]) => classes.filter(Boolean).join(' ');

const KEY_STEP = 24;

interface CanvasResizeHandleProps {
  /** DOM id; defaults to the live workspace's. */
  id?: string;
  /** Current conversation width in px. */
  value: number;
  min: number;
  max: number;
  onChange: (width: number) => void;
  onDragStateChange?: (dragging: boolean) => void;
  /** The width the page opens at: Enter and a double click go there. Without it the edge has no reset. */
  defaultValue?: number;
  className?: string;
}

export const CanvasResizeHandle: React.FC<CanvasResizeHandleProps> = ({
  id = 'canvas-resize',
  value,
  min,
  max,
  onChange,
  onDragStateChange,
  defaultValue,
  className,
}) => {
  const edge = useResize({
    id,
    label: ACC_ARIA_RESIZE_CANVAS,
    value,
    min,
    max,
    step: KEY_STEP,
    // Shift steps as far as a plain arrow.
    largeStep: KEY_STEP,
    defaultSize: defaultValue,
    // Enter goes to the default every time, never back. No default: no reset.
    enterRestores: false,
    onValueChange: (next) => onChange(next),
  });
  const dragging = edge.dragging;
  // Tells the page once per change, never at mount: the page drops its width tween while the pointer drags.
  const told = useRef(false);
  useLayoutEffect(() => {
    if (dragging === told.current) return;
    told.current = dragging;
    onDragStateChange?.(dragging);
  }, [dragging, onDragStateChange]);

  return (
    <div
      {...edge.separatorProps({
        'aria-valuenow': Math.round(value),
        'aria-valuemin': Math.round(min),
        'aria-valuemax': Math.round(max),
        'data-dragging': dragging || undefined,
      })}
      className={cn(
        'group relative flex w-4 shrink-0 cursor-col-resize touch-none select-none items-center justify-center',
        'focus-visible:outline-none',
        className,
      )}
    >
      {/* Only keyboard focus draws a mark, App builder's 56px pill; the pointer gets the cursor alone. */}
      <span
        aria-hidden
        data-canvas-resize-grip
        className="h-14 w-1 rounded-full bg-ui-on-surface opacity-0 transition-opacity duration-short4 ease-standard group-focus-visible:opacity-100 motion-reduce:transition-none"
      />
    </div>
  );
};
