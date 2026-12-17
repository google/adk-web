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

// The kit owners' placement math, restated line by line as pure functions of measured values (Menu.tsx
// updatePosition, hoverCard.tsx hoverUnder and its align callers, Tooltip.tsx computeAndSetPosition,
// NavRailPopoutRow.tsx's popout anchor). The tests sweep thousands of layouts through these and through the SDK
// presets and require the same numbers, so a later lane can move each owner onto `position` with no visual change.
// Kept as a test oracle only: if a kit owner changes its math, change it here too.

export interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
  right: number;
  bottom: number;
}

export const rect = (left: number, top: number, width: number, height: number): Rect => ({
  left,
  top,
  width,
  height,
  right: left + width,
  bottom: top + height,
});

type Origin = { vertical: 'top' | 'bottom'; horizontal: 'left' | 'right' | 'center' };

export interface KitMenuInput {
  anchor: Rect;
  viewport: { width: number; height: number };
  anchorOrigin: Origin;
  transformOrigin: Origin;
  naturalWidth: number;
  /** offsetHeight plus scroller overflow. */
  menuHeight: number;
  /** itemCap + chrome, when maxVisibleItems caps. */
  capMaxHeight?: number;
  rowShift: number;
  matchAnchorWidth: boolean;
  /** holdTopWhileOpen with the menu used: the top it opened at. */
  openedTop?: number;
}

/** Menu.tsx updatePosition, as pure math. */
export function kitMenu(input: KitMenuInput) {
  const { anchor: anchorRect, viewport, anchorOrigin, transformOrigin, rowShift } = input;
  const menuWidth = input.matchAnchorWidth ? anchorRect.width - 2 * rowShift : input.naturalWidth;
  const menuHeight = input.menuHeight;
  const capMaxHeight = input.capMaxHeight;
  const effectiveMenuHeight = capMaxHeight != null ? Math.min(menuHeight, capMaxHeight) : menuHeight;
  const PADDING = 6;
  const VIEWPORT_MARGIN = 8;
  let top: number;
  let left: number;
  let maxHeight: number | undefined;
  const currentTransformOrigin = { ...transformOrigin };
  if (anchorOrigin.horizontal === 'left') left = anchorRect.left + rowShift;
  else if (anchorOrigin.horizontal === 'right') left = anchorRect.right - rowShift;
  else left = anchorRect.left + anchorRect.width / 2;
  if (currentTransformOrigin.horizontal === 'right') left -= menuWidth;
  else if (currentTransformOrigin.horizontal === 'center') left -= menuWidth / 2;
  const baseTopPoint = anchorOrigin.vertical === 'bottom' ? anchorRect.bottom + PADDING : anchorRect.top - PADDING;
  const flippedTopPoint = anchorRect.top - PADDING;
  const flippedBottomPoint = anchorRect.bottom + PADDING;
  const spaceBelow = viewport.height - baseTopPoint - VIEWPORT_MARGIN;
  const spaceAbove = flippedTopPoint - VIEWPORT_MARGIN;
  let isGrowingDown = currentTransformOrigin.vertical === 'top';
  if (isGrowingDown) {
    if (effectiveMenuHeight > spaceBelow && spaceAbove > spaceBelow) {
      isGrowingDown = false;
      currentTransformOrigin.vertical = 'bottom';
    }
  } else {
    const alternativeSpaceBelow = viewport.height - flippedBottomPoint - VIEWPORT_MARGIN;
    const customSpaceAbove = baseTopPoint - VIEWPORT_MARGIN;
    if (effectiveMenuHeight > customSpaceAbove && alternativeSpaceBelow > customSpaceAbove) {
      isGrowingDown = true;
      currentTransformOrigin.vertical = 'top';
    }
  }
  if (isGrowingDown) {
    top = currentTransformOrigin.vertical !== transformOrigin.vertical ? flippedBottomPoint : baseTopPoint;
    maxHeight = viewport.height - top - VIEWPORT_MARGIN;
    if (maxHeight < 0) maxHeight = VIEWPORT_MARGIN;
  } else {
    let bottomAnchor = currentTransformOrigin.vertical !== transformOrigin.vertical ? flippedTopPoint : baseTopPoint;
    bottomAnchor = Math.min(bottomAnchor, viewport.height - VIEWPORT_MARGIN);
    maxHeight = bottomAnchor - VIEWPORT_MARGIN;
    if (maxHeight < 0) maxHeight = VIEWPORT_MARGIN;
    top = bottomAnchor - Math.min(effectiveMenuHeight, maxHeight);
  }
  if (left + menuWidth > viewport.width - VIEWPORT_MARGIN) left = viewport.width - menuWidth - VIEWPORT_MARGIN;
  if (left < VIEWPORT_MARGIN) left = VIEWPORT_MARGIN;
  if (top < VIEWPORT_MARGIN) top = VIEWPORT_MARGIN;
  const maxBottom = viewport.height - VIEWPORT_MARGIN;
  if (maxHeight === undefined || top + maxHeight > maxBottom) maxHeight = maxBottom - top;
  if (maxHeight < 0) maxHeight = VIEWPORT_MARGIN;
  const opened = top;
  if (input.openedTop != null) {
    top = Math.max(VIEWPORT_MARGIN, Math.min(input.openedTop, maxBottom - effectiveMenuHeight));
    maxHeight = maxBottom - top;
  }
  if (capMaxHeight != null) maxHeight = Math.min(maxHeight, capMaxHeight);
  const width = input.matchAnchorWidth ? menuWidth : undefined;
  return { top, left, maxHeight, width, transformOrigin: currentTransformOrigin, opened };
}

const GAP = 8;

/** hoverCard.tsx hoverUnder. */
export function kitHoverUnder(own: Rect, anchor: Rect, viewport: { width: number; height: number }, x: 'start' | 'end' = 'start', inset = 0) {
  const below = anchor.bottom + GAP;
  const fits = below + own.height <= viewport.height - GAP;
  const top = fits ? below : Math.max(GAP, anchor.top - GAP - own.height);
  const want = x === 'start' ? anchor.left - inset : anchor.right + inset - own.width;
  const left = Math.max(GAP, Math.min(want, viewport.width - GAP - own.width));
  return { top, left, edge: { x, y: fits ? 'top' : 'bottom' } };
}

/** HoverCard align="fit" (hoverCard.tsx), FleetHoverCard placeHoverCard and LifecycleMini's 320px test. */
export const kitHoverFit = (own: Rect, a: Rect, viewport: { width: number; height: number }, inset: number) =>
  kitHoverUnder(own, a, viewport, a.left - inset + own.width <= viewport.width - GAP ? 'start' : 'end', inset);
export const kitFleetCard = (own: Rect, anchor: Rect, viewport: { width: number; height: number }) =>
  kitHoverUnder(own, anchor, viewport, anchor.left - 16 + own.width <= viewport.width - 12 ? 'start' : 'end', 16);
export const kitLifecycleCard = (own: Rect, a: Rect, viewport: { width: number; height: number }) =>
  kitHoverUnder(own, a, viewport, a.left + 320 <= viewport.width - 8 ? 'start' : 'end', 0);

/** Tooltip.tsx computeAndSetPosition (placement and align), and its followCursor branch. */
export function kitTooltip(
  anchorRect: Rect,
  tooltipRect: { width: number; height: number },
  viewport: { width: number; height: number },
  placement: 'top' | 'bottom' | 'left' | 'right' | undefined,
  align: 'center' | 'start',
  cursorPos?: { x: number; y: number },
) {
  const VIEWPORT_MARGIN = 8;
  const TOOLTIP_GAP = 6;
  const vpWidth = viewport.width;
  const vpHeight = viewport.height;
  if (cursorPos) {
    const G = 12;
    let top = cursorPos.y - tooltipRect.height - G;
    let left = align === 'start' ? cursorPos.x : cursorPos.x - tooltipRect.width / 2;
    if (align === 'start' && left + tooltipRect.width > vpWidth - VIEWPORT_MARGIN) left = cursorPos.x - tooltipRect.width;
    if (top < VIEWPORT_MARGIN) top = cursorPos.y + G;
    if (left < VIEWPORT_MARGIN) left = VIEWPORT_MARGIN;
    if (left + tooltipRect.width > vpWidth - VIEWPORT_MARGIN) left = vpWidth - tooltipRect.width - VIEWPORT_MARGIN;
    return { top, left, resolvedAlign: undefined as undefined | 'start' | 'end' | 'center' };
  }
  let top: number;
  let left: number;
  let resolvedAlign: 'start' | 'end' | 'center' | undefined;
  if (placement === 'right') {
    left = anchorRect.right + TOOLTIP_GAP;
    if (left + tooltipRect.width > vpWidth - VIEWPORT_MARGIN) left = anchorRect.left - tooltipRect.width - TOOLTIP_GAP;
    top = anchorRect.top + anchorRect.height / 2 - tooltipRect.height / 2;
    if (top < VIEWPORT_MARGIN) top = VIEWPORT_MARGIN;
    if (top + tooltipRect.height > vpHeight - VIEWPORT_MARGIN) top = vpHeight - tooltipRect.height - VIEWPORT_MARGIN;
  } else if (placement === 'left') {
    left = anchorRect.left - tooltipRect.width - TOOLTIP_GAP;
    if (left < VIEWPORT_MARGIN) left = anchorRect.right + TOOLTIP_GAP;
    top = anchorRect.top;
    if (top < VIEWPORT_MARGIN) top = VIEWPORT_MARGIN;
    if (top + tooltipRect.height > vpHeight - VIEWPORT_MARGIN) top = vpHeight - tooltipRect.height - VIEWPORT_MARGIN;
  } else {
    if (placement === 'top') {
      top = anchorRect.top - tooltipRect.height - TOOLTIP_GAP;
      if (top < VIEWPORT_MARGIN) top = anchorRect.bottom + TOOLTIP_GAP;
    } else {
      top = anchorRect.bottom + TOOLTIP_GAP;
      if (top + tooltipRect.height > vpHeight - VIEWPORT_MARGIN) top = anchorRect.top - tooltipRect.height - TOOLTIP_GAP;
    }
    if (align === 'start') {
      left = anchorRect.left;
      let edge: 'start' | 'end' = 'start';
      if (left + tooltipRect.width > vpWidth - VIEWPORT_MARGIN) {
        left = anchorRect.right - tooltipRect.width;
        edge = 'end';
      }
      if (left < VIEWPORT_MARGIN) left = VIEWPORT_MARGIN;
      resolvedAlign = edge;
    } else {
      left = anchorRect.left + anchorRect.width / 2 - tooltipRect.width / 2;
      if (left < VIEWPORT_MARGIN) left = VIEWPORT_MARGIN;
      if (left + tooltipRect.width > vpWidth - VIEWPORT_MARGIN) left = vpWidth - tooltipRect.width - VIEWPORT_MARGIN;
      resolvedAlign = 'center';
    }
  }
  return { top, left, resolvedAlign };
}

/** NavRailPopoutRow.tsx's popout placement (before it becomes a point for Menu). */
export function kitPopout(row: Rect, parent: Rect, size: { width: number; height: number }, viewport: { width: number; height: number }, prefer: 'left' | 'right') {
  const SUBMENU_GAP = 4;
  const SUBMENU_FIRST_ROW_INSET = 9;
  const VIEWPORT_MARGIN = 8;
  const { width, height } = size;
  let left = prefer === 'left' ? parent.left - SUBMENU_GAP - width : parent.right + SUBMENU_GAP;
  if (prefer === 'right' && left + width > viewport.width - VIEWPORT_MARGIN) {
    left = Math.max(VIEWPORT_MARGIN, parent.left - SUBMENU_GAP - width);
  } else if (prefer === 'left' && left < VIEWPORT_MARGIN) {
    left = Math.min(viewport.width - VIEWPORT_MARGIN - width, parent.right + SUBMENU_GAP);
  }
  const side = left < parent.left ? 'left' : 'right';
  const top = Math.max(VIEWPORT_MARGIN, Math.min(row.top - SUBMENU_FIRST_ROW_INSET, viewport.height - VIEWPORT_MARGIN - height));
  return { left, top, side };
}
