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

import { useLayoutEffect, useRef } from 'react';
import { MotionGlobalConfig, animate, useMotionValue } from 'framer-motion';
import { ACC_CANVAS_MORPH } from '../../ui/shared/canvasMotion.ts';
import { ACC_EASE_STANDARD } from '../../ui/shared/motion.ts';

/** The settings panel's reservation tween (`ACC_PANEL_RESERVE_TRANSITION`, 300ms standard), for framer. */
const RESERVE_TWEEN = { duration: 0.3, ease: ACC_EASE_STANDARD };
/** A keyboard step on the canvas' resize handle. */
const NUDGE = { duration: 0.2, ease: ACC_EASE_STANDARD };

/**
 * Custom properties on the Playground's root, in px: the conversation column's
 * width and the settings panel's reservation. The column, the header, the
 * thread and the chat box read them through CSS (`var(--adk-col)`,
 * `var(--adk-reserve)`).
 */
export const ADK_COLUMN_VAR = '--adk-col';
export const ADK_RESERVE_VAR = '--adk-reserve';

export interface ColumnMotionInput {
  /** The workspace's width. */
  rootWidth: number;
  /** The conversation column's width beside the canvas. */
  chatWidth: number;
  showCanvas: boolean;
  /** What the page reserves on the right for the settings panel; 0 while it's hidden. */
  reserve: number;
  /** The panel's edge is being dragged: the reservation follows it 1:1. */
  panelResizing: boolean;
  /** The canvas' handle is being dragged: the column follows it 1:1. */
  canvasResizing: boolean;
  /**
   * Changes when a session switch swaps the page to another view while nothing shows (`useAdkSessionFade`): the
   * column and the reservation land at once, never morph, so no canvas slides in with the column's edge.
   */
  layoutKey?: number;
  reduceMotion: boolean;
  /** The Playground's root, which carries the custom properties. An element, not a ref, so they follow it. */
  root: HTMLElement | null;
}

/**
 * The Playground's conversation column as one moving object.
 * Opening the canvas narrows the column while the panel's
 * reservation lets go, and closing it runs back, both on `ACC_CANVAS_MORPH`
 * from the same frame. Every edge the eye follows (the thread's center line,
 * the chat box, the header's actions) is a straight mix of the two, so the page
 * glides one way with no back-and-forth. The header toggle's panel slide keeps
 * the 300ms reservation tween. Window resizes, drags, a session switch to
 * another view (`layoutKey`) and reduced motion land at once. A move retargets from where it is.
 *
 * Both values are written to the root's custom properties on every change, in
 * the same call. An element that mounts mid-way then draws the current geometry
 * from its first frame: bound to motion values in its own style, it lost a jump
 * made as it mounted (React's development double mount drops framer's pending
 * frame), and the chat box sat under the panel.
 */
export function useColumnMotion({
  rootWidth,
  chatWidth,
  showCanvas,
  reserve: reserveTarget,
  panelResizing,
  canvasResizing,
  layoutKey = 0,
  reduceMotion,
  root,
}: ColumnMotionInput): void {
  const width = useMotionValue(rootWidth);
  const reserve = useMotionValue(reserveTarget);
  const widthTarget = showCanvas ? chatWidth : rootWidth;

  // A new root gets the current values at once, then every change.
  useLayoutEffect(() => {
    if (!root) return;
    const write = (name: string) => (v: number) => root.style.setProperty(name, `${v}px`);
    if (width.get()) write(ADK_COLUMN_VAR)(width.get());
    write(ADK_RESERVE_VAR)(reserve.get());
    const offWidth = width.on('change', write(ADK_COLUMN_VAR));
    const offReserve = reserve.on('change', write(ADK_RESERVE_VAR));
    return () => {
      offWidth();
      offReserve();
    };
  }, [root, width, reserve]);

  // What the column last followed, to tell a canvas move from a resize. Seeded before paint (the column starts at 0).
  const followed = useRef<{ rootWidth: number; showCanvas: boolean; layoutKey: number } | null>(null);
  useLayoutEffect(() => {
    if (followed.current || !rootWidth) return;
    followed.current = { rootWidth, showCanvas, layoutKey };
    width.set(widthTarget);
    root?.style.setProperty(ADK_COLUMN_VAR, `${widthTarget}px`);
  }, [rootWidth, showCanvas, layoutKey, widthTarget, width, root]);

  // Layout effects, so a jump (a resize, a session's view) lands before the frame is painted.
  useLayoutEffect(() => {
    const prev = followed.current;
    if (!prev || !rootWidth) return;
    followed.current = { rootWidth, showCanvas, layoutKey };
    if (MotionGlobalConfig.skipAnimations || reduceMotion || canvasResizing || prev.rootWidth !== rootWidth || prev.layoutKey !== layoutKey) {
      width.set(widthTarget);
      return;
    }
    const controls = animate(width, widthTarget, prev.showCanvas !== showCanvas ? ACC_CANVAS_MORPH : NUDGE);
    return () => controls.stop();
  }, [widthTarget, rootWidth, showCanvas, layoutKey, canvasResizing, reduceMotion, width]);

  const reserved = useRef({ rootWidth, showCanvas, layoutKey });
  useLayoutEffect(() => {
    const prev = reserved.current;
    reserved.current = { rootWidth, showCanvas, layoutKey };
    if (MotionGlobalConfig.skipAnimations || reduceMotion || panelResizing || prev.rootWidth !== rootWidth || prev.layoutKey !== layoutKey) {
      reserve.set(reserveTarget);
      return;
    }
    const controls = animate(reserve, reserveTarget, prev.showCanvas !== showCanvas ? ACC_CANVAS_MORPH : RESERVE_TWEEN);
    return () => controls.stop();
  }, [reserveTarget, rootWidth, showCanvas, layoutKey, panelResizing, reduceMotion, reserve]);
}
