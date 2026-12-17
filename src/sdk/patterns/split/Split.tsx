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

// Two panes and the edge between them (the WAI-ARIA window splitter on `useResize`). The edge is a focusable
// `separator` that names the primary pane (`aria-controls`) and carries its size, minimum and maximum. Arrows step,
// Home and End go to the limits, Enter collapses and restores (or goes to the default size and back), a double click
// resets, a drag snaps to `snap` points, and a saved size comes back through `storage`. Right-to-left text flips the
// keys and the drag. The look is ACC's resize edge: nothing drawn at rest, on hover or
// while dragging, no tooltip; the resize cursor is the cue, and keyboard focus shows a 2px on-surface mark. The edge is
// the joined pair's 4px seam (`ACC_GROUP_GAP_PX`), its target reaching 4px past each side; with
// `panes="cards"` the two panes are cards with the group's corners (outer card corner, small corners at the seam), at
// every width (the panes never stack by themselves), and a pane left alone by a collapse takes the card corner all
// round. The primary pane never takes the room the other pane needs (`secondaryMin`): the root is measured, and the
// edge's maximum is what the root leaves, so neither pane is crushed and the root never overflows.

import React, { useId, useLayoutEffect, useRef, useState } from 'react';
import { sdkSplitPercent } from '../../../copy/sdkSplit.ts';
import type { ChangeDetails, CommitDetails } from '../../core/kernel/change.ts';
import type { ResizeAxis, ResizeReason } from '../../core/manipulation/resize.ts';
import type { ValueStorage } from '../../core/preferences/storage.ts';
import { useResize } from '../../react/useResize.ts';
import { ACC_CARD_SURFACE } from '../../../ui/shared/card.ts';
import { ACC_GROUP_GAP_PX, groupCornerClass } from '../../../ui/shared/calm/statusGroup.ts';

export const SPLIT_PATTERN = 'split';

// The edge is the 4px seam between the panes (its size is `ACC_GROUP_GAP_PX`, set inline); `::before` reaches 4px
// past each side, so the target is 12px. Static classes per axis; the cursor comes from `separatorProps`.
const EDGE: Readonly<Record<ResizeAxis, string>> = {
  x: "group relative z-10 shrink-0 touch-none select-none focus-visible:outline-none before:absolute before:inset-y-0 before:-inset-x-1 before:content-['']",
  y: "group relative z-10 shrink-0 touch-none select-none focus-visible:outline-none before:absolute before:inset-x-0 before:-inset-y-1 before:content-['']",
};
// With the primary pane collapsed, the edge sits at the root's start or end: its target reaches 8px inward instead, so
// the 12px target stays and nothing hangs past the root (P3-08: the root never overflows).
const EDGE_COLLAPSED: Readonly<Record<`${ResizeAxis}-${'start' | 'end'}`, string>> = {
  'x-start': 'data-[collapsed]:before:inset-x-0 data-[collapsed]:before:-me-2',
  'x-end': 'data-[collapsed]:before:inset-x-0 data-[collapsed]:before:-ms-2',
  'y-start': 'data-[collapsed]:before:inset-y-0 data-[collapsed]:before:-mb-2',
  'y-end': 'data-[collapsed]:before:inset-y-0 data-[collapsed]:before:-mt-2',
};
// The 2px on-surface mark, shown on keyboard focus only.
const MARK: Readonly<Record<ResizeAxis, string>> = {
  x: 'pointer-events-none absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 bg-ui-on-surface opacity-0 transition-opacity duration-short4 ease-standard motion-reduce:transition-none group-focus-visible:opacity-100',
  y: 'pointer-events-none absolute inset-x-0 top-1/2 h-0.5 -translate-y-1/2 bg-ui-on-surface opacity-0 transition-opacity duration-short4 ease-standard motion-reduce:transition-none group-focus-visible:opacity-100',
};
const ROOT: Readonly<Record<ResizeAxis, string>> = {
  x: 'flex min-h-0 min-w-0',
  y: 'flex min-h-0 min-w-0 flex-col',
};
const SECONDARY = 'min-h-0 min-w-0 flex-1';
/** A pane drawn as a card of the joined pair: the card surface, its content clipped to the corners. */
const CARD = `flex flex-col overflow-hidden ${ACC_CARD_SURFACE}`;
// The joined pair's corners by place: side by side is two columns, stacked is one. The panes keep their axis at every
// width, so no phone stack corners (`phone: false`, review P3-07).
const CORNERS: Readonly<Record<ResizeAxis, readonly [string, string]>> = {
  x: [groupCornerClass(0, 2, { columns: 2, phone: false }), groupCornerClass(1, 2, { columns: 2, phone: false })],
  y: [groupCornerClass(0, 2, { columns: 1, phone: false }), groupCornerClass(1, 2, { columns: 1, phone: false })],
};
/** The primary pane's limit along the axis: the root less the seam. */
const PANE_LIMIT = `calc(100% - ${ACC_GROUP_GAP_PX}px)`;
/** A pane alone after a collapse: one card, the card corner all round (review P3-09). */
const LONE = groupCornerClass(0, 1, { columns: 1, phone: false });
/** The root's content box along the axis, or undefined before it has a size. */
const roomOf = (el: HTMLElement | null, axis: ResizeAxis): number | undefined => {
  if (!el) return undefined;
  const style = getComputedStyle(el);
  const pad = axis === 'x' ? parseFloat(style.paddingLeft) + parseFloat(style.paddingRight) : parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
  const room = (axis === 'x' ? el.clientWidth : el.clientHeight) - (pad || 0);
  return room > 0 ? room : undefined;
};
const join = (...classes: (string | false | undefined)[]) => classes.filter(Boolean).join(' ');

export interface SplitProps {
  /** The edge's accessible name, from a copy file: "Resize the steps and detail cards". */
  label: string;
  /** The pane whose size the edge sets. */
  primary: React.ReactNode;
  /** The pane that takes the rest. */
  secondary: React.ReactNode;
  /** Where the primary pane sits, in reading order: `start` (a list on the left, the default) or `end` (a side panel). */
  side?: 'start' | 'end';
  /** `x`: side by side, a vertical edge (the default). `y`: stacked, a horizontal edge. */
  axis?: ResizeAxis;
  /** `px` (the default) or `percent` of the root's size along the axis. */
  unit?: 'px' | 'percent';
  /**
   * `plain` (the default): the panes are bare boxes; put your own content in them. `cards`: each pane is a card of
   * the joined pair, with the group's corners. Use `cards` for a list beside its details.
   */
  panes?: 'plain' | 'cards';
  min: number;
  max: number;
  /**
   * The least room the other pane keeps, in `unit`. The edge's maximum becomes what the root leaves after it and the
   * 4px seam, and `aria-valuemax` says so. Defaults to `min` for `px`; a `percent` split needs none, since `max`
   * already leaves the rest. When the root holds less than both minimums, the primary pane keeps `min`.
   */
  secondaryMin?: number;
  /** Where a double click and Enter go. Without it and without `collapsible`, the edge has no reset. */
  defaultSize?: number;
  /** An arrow key's step in `unit`. Defaults to 16 for `px` and 2 for `percent`. */
  step?: number;
  /** Shift with an arrow. Defaults to four steps. */
  largeStep?: number;
  /** Sizes a drag snaps to within 8px and a key step stops at. */
  snap?: readonly number[];
  /** The primary pane collapses: Enter collapses and restores, Home collapses, a drag far past `min` does. */
  collapsible?: boolean;
  /** Keeps the size between visits (`createLocalStorage(key)`): read at mount, written on each commit, removed at the default. */
  storage?: ValueStorage;
  /** Controlled size. Pass with `onValueChange`. */
  value?: number;
  /** Every step of a drag, each key, a reset. */
  onValueChange?: (size: number, details: ChangeDetails<ResizeReason>) => void;
  /** Once an interaction ends: a drop, a key, a reset. */
  onValueCommit?: (size: number, details: CommitDetails<ResizeReason>) => void;
  /** What screen readers hear instead of the number. Defaults to the percent for `percent`. */
  valueText?: (size: number) => string | undefined;
  disabled?: boolean;
  /** The root's id; the primary pane is `<id>-primary` and the edge `<id>-edge`. Defaults to a generated id. */
  id?: string;
  className?: string;
  primaryClassName?: string;
  secondaryClassName?: string;
}

/**
 * Two panes with a resizable edge. Use it for a list beside its details, a canvas beside a conversation, a log under
 * an editor. A floating side panel over the page keeps `usePanelWidth` and `PanelResizeHandle` (the kit's adapter on
 * the same `useResize`); a table column keeps `ColumnResizeHandle`.
 */
export const Split: React.FC<SplitProps> = ({
  label,
  primary,
  secondary,
  side = 'start',
  axis = 'x',
  unit = 'px',
  panes = 'plain',
  min,
  max,
  secondaryMin,
  defaultSize,
  step,
  largeStep,
  snap,
  collapsible = false,
  storage,
  value,
  onValueChange,
  onValueCommit,
  valueText,
  disabled,
  id,
  className,
  primaryClassName,
  secondaryClassName,
}) => {
  const generated = useId();
  const rootId = id ?? `sdk-split-${generated.replace(/:/g, '')}`;
  const primaryId = `${rootId}-primary`;
  const root = useRef<HTMLDivElement>(null);
  const percent = unit === 'percent';
  // The root's size along the axis, measured before paint and on each resize (P3-08).
  const [room, setRoom] = useState<number | undefined>(undefined);
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    const measure = () => setRoom(roomOf(el, axis));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [axis]);
  // The edge's maximum: what the root leaves after the seam and the other pane's minimum, never under `min`.
  const otherMin = secondaryMin ?? (percent ? undefined : min);
  const left = otherMin === undefined ? undefined : percent ? 100 - otherMin : room === undefined ? undefined : room - ACC_GROUP_GAP_PX - otherMin;
  const limit = left === undefined ? max : Math.max(min, Math.min(max, left));
  const edge = useResize({
    label,
    min,
    max: limit,
    axis,
    // The edge is the primary pane's end when the pane leads, its start when the pane follows.
    edge: side === 'start' ? 'end' : 'start',
    step: step ?? (percent ? 2 : 16),
    largeStep,
    precision: percent ? 0.1 : 1,
    // A share moves one unit per hundredth of the root's content box, the box a percent basis measures.
    scale: () => {
      const el = root.current;
      if (!percent || !el) return 1;
      const style = getComputedStyle(el);
      const pad = axis === 'x' ? parseFloat(style.paddingLeft) + parseFloat(style.paddingRight) : parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
      return Math.max(1, ((axis === 'x' ? el.clientWidth : el.clientHeight) - (pad || 0)) / 100);
    },
    snap,
    defaultSize,
    collapsedSize: collapsible ? 0 : undefined,
    storage,
    value,
    onValueChange,
    onValueCommit,
    valueText: valueText ?? (percent ? sdkSplitPercent : undefined),
    disabled,
    id: `${rootId}-edge`,
  });
  const basis = `${edge.size}${percent ? '%' : 'px'}`;
  const cards = panes === 'cards';
  // Corners go by place: the pane that comes first in the row or column takes the leading corners; a pane left alone
  // by a collapse takes the card corner all round.
  const [first, second] = CORNERS[axis];
  const pane = (
    <div
      key="primary"
      id={primaryId}
      data-sdk-part="split-primary"
      hidden={edge.collapsed}
      // A collapsed pane leaves the layout and the accessibility tree: `hidden` alone loses to a card's `flex`.
      className={edge.collapsed ? 'hidden' : join('min-h-0 min-w-0 shrink-0', cards && CARD, cards && (side === 'start' ? first : second), primaryClassName)}
      // The pane never reaches past the root, even before the root is measured.
      style={axis === 'x' ? { flexBasis: basis, flexGrow: 0, maxWidth: PANE_LIMIT } : { flexBasis: basis, flexGrow: 0, maxHeight: PANE_LIMIT }}
    >
      {primary}
    </div>
  );
  const rest = (
    <div key="secondary" data-sdk-part="split-secondary" className={join(SECONDARY, cards && CARD, cards && (edge.collapsed ? LONE : side === 'start' ? second : first), secondaryClassName)}>
      {secondary}
    </div>
  );
  const handle = (
    <div
      key="edge"
      {...edge.separatorProps({
        'aria-controls': primaryId,
        'data-sdk-part': 'split-edge',
        style: axis === 'x' ? { width: ACC_GROUP_GAP_PX } : { height: ACC_GROUP_GAP_PX },
      })}
      className={join(EDGE[axis], collapsible && EDGE_COLLAPSED[`${axis}-${side}`])}
    >
      <span aria-hidden data-sdk-part="split-mark" className={MARK[axis]} />
    </div>
  );
  return (
    <div
      id={rootId}
      ref={root}
      data-sdk-pattern={SPLIT_PATTERN}
      data-dragging={edge.dragging ? '' : undefined}
      className={join(ROOT[axis], className)}
    >
      {side === 'start' ? [pane, handle, rest] : [rest, handle, pane]}
    </div>
  );
};
