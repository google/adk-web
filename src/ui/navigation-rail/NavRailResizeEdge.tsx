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

// Invisible drag target on the nav rail's right edge (expanded and collapsed),
// over the panel's divider: nothing draws at rest,
// on hover or during a drag, so the divider stays the one line there and the
// col-resize cursor is the cue. Keyboard focus shows a 2px on-surface mark
// along the edge.
// Drag: expanded widths clamp 240..480; dragging past NAV_RAIL_COLLAPSE_THRESHOLD
// previews the 52px icon rail and collapses on release (keeping the last expanded
// width); dragging the collapsed edge outward past the threshold expands back.
// Keyboard (ARIA window splitter): ←/→ nudge 16px (← at 240 collapses to 52;
// → from 52 expands), Home collapses (or jumps to min when non-collapsible),
// End jumps to 480 (expanding if collapsed), Enter and double-click reset to 240
// (expanding if collapsed; Enter never collapses the rail). The gesture, the
// keys and the separator's values come from the SDK's `useResize`; the width
// and its saving stay in `navRailWidth.ts`.
import React, { useLayoutEffect, useRef } from 'react';
import { ARIA_RESIZE_NAV_RAIL } from '../../copy.ts';
import { useResize } from '../../sdk/react/useResize.ts';
import {
  getNavRailWidth,
  NAV_RAIL_COLLAPSED_WIDTH,
  NAV_RAIL_COLLAPSE_THRESHOLD,
  NAV_RAIL_DEFAULT_WIDTH,
  NAV_RAIL_MAX_WIDTH,
  NAV_RAIL_MIN_WIDTH,
  setNavRailDragging,
  setNavRailPreview,
  setNavRailWidth,
  useNavRailWidth,
} from './navRailWidth.ts';

const cn = (...classes: (string | undefined | null | false)[]) => classes.filter(Boolean).join(' ');

const KEY_STEP = 16;

export interface NavRailResizeEdgeProps {
  /** Committed expanded state of the rail. Defaults to true for standalone width-only use. */
  isExpanded?: boolean;
  /** Called when a drag or keyboard action collapses or expands the rail. */
  onExpandedChange?: (expanded: boolean) => void;
  /** Optional id of the controlled rail element for `aria-controls`. */
  controlsId?: string;
  /** Optional viewport-aware upper width bound (defaults to `NAV_RAIL_MAX_WIDTH`). */
  maxWidth?: number;
}

export const NavRailResizeEdge: React.FC<NavRailResizeEdgeProps> = ({
  isExpanded = true,
  onExpandedChange,
  controlsId,
  maxWidth,
}) => {
  const { width, dragging, previewWidth, previewCollapsed } = useNavRailWidth();
  const effectiveMax = Math.max(NAV_RAIL_MIN_WIDTH, Math.min(NAV_RAIL_MAX_WIDTH, maxWidth ?? NAV_RAIL_MAX_WIDTH));
  const clampedWidth = Math.min(effectiveMax, width);
  const collapsible = onExpandedChange !== undefined;
  const dragStartRef = useRef<{ width: number; wasCollapsed: boolean; lastRaw: number | null } | null>(null);

  const value = collapsible
    ? previewCollapsed !== null
      ? previewCollapsed
        ? NAV_RAIL_COLLAPSED_WIDTH
        : Math.min(effectiveMax, Math.max(NAV_RAIL_MIN_WIDTH, previewWidth ?? clampedWidth))
      : isExpanded
        ? clampedWidth
        : NAV_RAIL_COLLAPSED_WIDTH
    : clampedWidth;

  const edge = useResize({
    id: 'nav-rail-resize-edge',
    label: ARIA_RESIZE_NAV_RAIL,
    value,
    min: NAV_RAIL_MIN_WIDTH,
    max: effectiveMax,
    step: KEY_STEP,
    // Shift steps as far as a plain arrow, as before the move.
    largeStep: KEY_STEP,
    defaultSize: NAV_RAIL_DEFAULT_WIDTH,
    // Enter goes to 240 every time, never back and never collapses.
    enterRestores: false,
    enterCollapses: false,
    collapsedSize: collapsible ? NAV_RAIL_COLLAPSED_WIDTH : undefined,
    collapseThreshold: collapsible ? NAV_RAIL_MIN_WIDTH - NAV_RAIL_COLLAPSE_THRESHOLD : undefined,
    onDragPreview: collapsible
      ? (preview) => {
          if (preview === null) {
            setNavRailPreview(null);
            return;
          }
          if (!dragStartRef.current) {
            dragStartRef.current = { width: getNavRailWidth(), wasCollapsed: !isExpanded, lastRaw: preview.size };
          } else {
            dragStartRef.current.lastRaw = preview.size;
          }
          setNavRailPreview({
            width: preview.collapsed ? NAV_RAIL_COLLAPSED_WIDTH : preview.size,
            collapsed: preview.collapsed,
          });
        }
      : undefined,
    // Every step shows at once; the store saves when the gesture ends (each key, a reset, a drop).
    onValueChange: (next, details) => {
      if (collapsible && next === NAV_RAIL_COLLAPSED_WIDTH) {
        // Restore expanded width on Escape cancel or when dragging back into collapsed after dragging outward.
        if (dragStartRef.current?.wasCollapsed) {
          setNavRailWidth(dragStartRef.current.width, { persist: false });
        }
        return;
      }
      if (collapsible && details.reason === 'expand') return;
      if (collapsible && details.reason === 'drag' && dragStartRef.current?.wasCollapsed) {
        if ((dragStartRef.current.lastRaw ?? next) < NAV_RAIL_MIN_WIDTH) return;
      }
      setNavRailWidth(next, { persist: false });
    },
    onValueCommit: (next, details) => {
      const start = dragStartRef.current;
      dragStartRef.current = null;
      if (collapsible && next === NAV_RAIL_COLLAPSED_WIDTH) {
        if (start) setNavRailWidth(start.width, { persist: false });
        // Starting and ending a drag while already collapsed must not clear auto-expand memory or re-persist.
        if (isExpanded) onExpandedChange(false);
        return;
      }
      if (collapsible && details.reason === 'expand') {
        onExpandedChange(true);
        return;
      }
      if (collapsible && details.reason === 'drag' && start?.wasCollapsed) {
        if ((start.lastRaw ?? next) < NAV_RAIL_MIN_WIDTH) {
          setNavRailWidth(start.width, { persist: false });
        } else {
          setNavRailWidth(next);
        }
        onExpandedChange(true);
        return;
      }
      setNavRailWidth(next);
      if (collapsible && !isExpanded) onExpandedChange(true);
    },
  });
  // The rail drops its width transition while the pointer drags.
  useLayoutEffect(() => {
    setNavRailDragging(edge.dragging);
    if (!edge.dragging) {
      dragStartRef.current = null;
      setNavRailPreview(null);
    }
  }, [edge.dragging]);

  // Unmounting mid-drag must not leave the shared navRailWidth store stuck in dragging/preview state.
  useLayoutEffect(
    () => () => {
      dragStartRef.current = null;
      setNavRailDragging(false);
      setNavRailPreview(null);
    },
    [],
  );

  return (
    <div
      {...edge.separatorProps({
        'aria-controls': controlsId,
        // The press and click stay on the edge: the rail under it must not take them as its own.
        onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => e.stopPropagation(),
        onClick: (e: React.MouseEvent<HTMLDivElement>) => e.stopPropagation(),
        'data-dragging': dragging || undefined,
      })}
      // 8px hit area centered on the rail's edge; sits above the panel's divider
      // (z-[20001]) so its keyboard focus mark covers it.
      className="group absolute inset-y-0 -right-1 z-[20002] w-2 cursor-col-resize touch-none select-none focus-visible:outline-none"
    >
      <span
        aria-hidden
        className={cn(
          'pointer-events-none absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 bg-ui-on-surface',
          'opacity-0 transition-opacity duration-short4 ease-standard motion-reduce:transition-none group-focus-visible:opacity-100',
        )}
      />
    </div>
  );
};
