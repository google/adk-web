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

import { isRTL } from '../kernel/env.ts';
import { reducedMotionOf, type Feedback } from '../kernel/feedback.ts';
import { isInTopLayer } from './topLayer.ts';

// ---------------------------------------------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------------------------------------------

/** A side of the anchor. `start` and `end` are logical: left and right, swapped in right-to-left text. */
export type Side = 'top' | 'bottom' | 'left' | 'right' | 'start' | 'end';
/** A side on screen, once logical sides are resolved. */
export type PhysicalSide = 'top' | 'bottom' | 'left' | 'right';
/**
 * How the popup lines up along the side it opens on. `start` and `end` follow the reading direction on a top or
 * bottom side; `left` and `right` never mirror (the kit Menu's `horizontal` origins). On a left or right side,
 * `start` (and `left`) is the top.
 */
export type Align = 'start' | 'center' | 'end' | 'left' | 'right';
/** The alignment a placement ended with, in reading terms. */
export type ResolvedAlign = 'start' | 'center' | 'end';

/** A rectangle in viewport pixels. */
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Something to place against that isn't an element: a point (`{ x, y }`, the pointer for a context menu or a
 * cursor-following tooltip) or anything with a bounding rectangle (a text range). Read on every check, so it can move.
 */
export type VirtualAnchor = { getBoundingClientRect(): Box } | { x: number; y: number };
/** An element, a point or a rectangle a popup is placed against. */
export type Anchor = Element | VirtualAnchor;

/**
 * The placement rules: pure values, so `computePosition` runs anywhere (node tests, a worker) and a preset is a plain
 * object. Defaults follow UI SDK's `position`; the ACC presets below set every rule the kit owners use.
 */
export interface PlacementOptions {
  /** Which side it opens on. Defaults to `bottom`. */
  side?: Side;
  /** Which point of the popup lines up with the anchor along that side. Defaults to `start`. */
  align?: Align;
  /** Which point of the anchor it lines up with, when that differs from `align` (a menu hung from a trigger's right edge by its left edge). Defaults to `align`. */
  anchorAlign?: Align;
  /** Gap between the anchor and the popup, in px. Defaults to 4. */
  sideOffset?: number;
  /** Shift along the side, in px, inward from the anchor edge it lines up with. Negative goes outward. Defaults to 0. */
  alignOffset?: number;
  /**
   * Opens over the anchor from its far edge instead of beside it (the kit Menu's `anchorOrigin` equal to its
   * `transformOrigin` vertically): a bottom side starts `sideOffset` above the anchor's top. A flip always lands beside
   * the anchor. Defaults to false.
   */
  overlap?: boolean;
  /** Space kept from the viewport (or `boundary`) edges, in px. Defaults to 8. */
  collisionPadding?: number;
  /**
   * When it moves to the other side: `roomier` when it doesn't fit and the other side has more room (UI SDK and the
   * kit Menu), `overflow` whenever it doesn't fit (the kit tooltip and hover card), `false` never. Defaults to `roomier`.
   */
  flip?: 'roomier' | 'overflow' | false;
  /**
   * What happens along the side when it still doesn't fit: `none` leaves it (UI SDK, the kit tooltip), `clamp` keeps
   * its far edge inside the padding, over the anchor if need be (the hover card above its anchor), `size` keeps it
   * whole on screen by capping its length (`maxHeight`, the kit Menu). Defaults to `none`.
   */
  fit?: 'none' | 'clamp' | 'size';
  /** With `fit: 'none'`: a popup no larger than its anchor that fits on neither side goes inside the anchor. Defaults to true. */
  inside?: boolean;
  /**
   * Which viewport edges it shifts off along the side: `both`, only the `start` edge (the kit tooltip with
   * `align="start"`), only `end`, or `false` for no shift. Defaults to `both`.
   */
  shift?: 'both' | 'start' | 'end' | false;
  /** Which edge wins when it is wider than the room: `start` (the kit Menu and hover card) or `end` (the kit tooltip). Defaults to `start`. */
  shiftPrefer?: 'start' | 'end';
  /** `anchor` (UI SDK): a shift never takes it past the anchor's far edge, so it leaves with an anchor scrolled away. `none` (the kit). Defaults to `anchor`. */
  shiftLimit?: 'anchor' | 'none';
  /** Swaps a `start` alignment to `end` (and back) when it would cross the far window edge: the kit tooltip's `align="start"`, the hover card's `fit`. Defaults to false. */
  alignFlip?: boolean;
  /** The padding the align flip tests against. Defaults to `collisionPadding` (the fleet hover card tests 12px). */
  alignFlipPadding?: number;
  /** The size the align flip tests with, when it differs from the measured one (the lifecycle card tests a fixed 320px). */
  alignFlipSize?: number;
  /** Matches the anchor's size along the side (its width on top or bottom); a number is an inset taken off each end (the kit Menu's `rowInset` shift). */
  matchAnchorWidth?: boolean | number;
  /** The largest length along the main axis (the kit Menu's `maxVisibleItems` cap, in px). Flip and fit use it. */
  maxSize?: number;
  /** Space kept between an arrow and the popup's corners, in px. Defaults to 6. */
  arrowPadding?: number;
}

/** What `computePosition` needs: everything measured, nothing read from the page. */
export interface PlacementInput {
  anchor: Box;
  /** The popup's own size (its natural size: `fit: 'size'` caps it, it never shrinks the input). */
  size: { width: number; height: number };
  /** The room to place in: the visible viewport, or a collision boundary inside it. */
  viewport: Box;
  /** Whether logical sides and alignments mirror. */
  rtl?: boolean;
  /** A main-axis start held since the person first used the popup (`hold`): it stays put while it fits. */
  held?: number | null;
  /** An arrow element's size, to place it along the edge facing the anchor. */
  arrow?: { width: number; height: number };
}

export interface PositionResult {
  /** The popup's top-left, in viewport pixels. */
  x: number;
  y: number;
  /** Set when `matchAnchorWidth`: the size along the side. */
  width?: number;
  /** Set with `fit: 'size'`: the cap on the length (height on top or bottom, width on left or right). */
  maxHeight?: number;
  maxWidth?: number;
  side: PhysicalSide;
  align: ResolvedAlign;
  /** It moved to the other side. */
  flipped: boolean;
  /** Its alignment swapped (`alignFlip`). */
  alignFlipped: boolean;
  /** It shifted off a viewport edge along the side. */
  shifted: boolean;
  /** It sits inside its anchor (`inside`). */
  inside: boolean;
  /** Room left on its side and across, for `--sdk-available-*`. */
  available: { width: number; height: number };
  /** The popup corner that meets the anchor: a transform origin by keyword (the kit Menu's effective origin, the hover card's kept edges). */
  origin: { x: 'left' | 'center' | 'right'; y: 'top' | 'center' | 'bottom' };
  /** The anchor's point in popup pixels: a transform origin to grow from. */
  transformOrigin: { x: number; y: number };
  /** Where an arrow (or the anchor's centre) falls along the edge facing the anchor, kept `arrowPadding` from the corners. */
  arrowOffset: number;
  /** The arrow had to stop short of the anchor's centre. */
  arrowClamped: boolean;
  /** The main-axis start before `held` applied: what `hold` keeps once the popup is used. */
  opened: number;
}

// ---------------------------------------------------------------------------------------------------------------
// The pure placement
// ---------------------------------------------------------------------------------------------------------------

const OPPOSITE: Record<PhysicalSide, PhysicalSide> = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' };

/** `start` and `end` on screen. */
export function physicalSide(side: Side, rtl = false): PhysicalSide {
  if (side === 'start') return rtl ? 'right' : 'left';
  if (side === 'end') return rtl ? 'left' : 'right';
  return side;
}

const isVertical = (side: PhysicalSide) => side === 'top' || side === 'bottom';
const isForward = (side: PhysicalSide) => side === 'bottom' || side === 'right';
const clampStart = (value: number, min: number, max: number) => Math.max(min, Math.min(value, max));

type Point = 0 | 0.5 | 1;

// Where an alignment falls along the cross axis: 0 at the left (or top), 1 at the right (or bottom).
function pointOf(align: Align, horizontalCross: boolean, rtl: boolean): Point {
  if (align === 'center') return 0.5;
  if (align === 'left') return 0;
  if (align === 'right') return 1;
  const startAt: Point = horizontalCross && rtl ? 1 : 0;
  if (align === 'start') return startAt;
  return startAt === 0 ? 1 : 0;
}

/**
 * Places a popup of `size` against an anchor inside a viewport, with no DOM access: the rules every SDK and ACC
 * popup shares (side, flip, fit, shift, alignment flip, held start, cap, arrow). `position` measures and calls it;
 * presets are plain options, so a node test proves each kit owner's numbers.
 */
export function computePosition(input: PlacementInput, options: PlacementOptions = {}): PositionResult {
  const rtl = input.rtl ?? false;
  const { anchor, viewport: view } = input;
  const m = options.collisionPadding ?? 8;
  const gap = options.sideOffset ?? 4;
  const offset = options.alignOffset ?? 0;
  const flip = options.flip ?? 'roomier';
  const fit = options.fit ?? 'none';
  const shift = options.shift ?? 'both';

  let side = physicalSide(options.side ?? 'bottom', rtl);
  const vertical = isVertical(side);
  // Main axis: across the side (y for top and bottom). Cross axis: along it.
  const aStart = vertical ? anchor.y : anchor.x;
  const aSize = vertical ? anchor.height : anchor.width;
  const aEnd = aStart + aSize;
  const vStart = vertical ? view.y : view.x;
  const vEnd = vStart + (vertical ? view.height : view.width);
  const bStart = vertical ? anchor.x : anchor.y;
  const bSize = vertical ? anchor.width : anchor.height;
  const wStart = vertical ? view.x : view.y;
  const wEnd = wStart + (vertical ? view.width : view.height);

  const natural = vertical ? input.size.height : input.size.width;
  const length = options.maxSize != null ? Math.min(natural, options.maxSize) : natural;

  // The popup edge nearest the anchor, for a side: beside the anchor, or over it from its far edge.
  const nearEdge = (on: PhysicalSide, overlap: boolean) =>
    isForward(on) ? (overlap ? aStart - gap : aEnd + gap) : overlap ? aEnd + gap : aStart - gap;
  const room = (on: PhysicalSide, edge: number) => (isForward(on) ? vEnd - m - edge : edge - (vStart + m));

  let edge = nearEdge(side, options.overlap ?? false);
  let flipped = false;
  if (flip && length > room(side, edge)) {
    const other = OPPOSITE[side];
    const otherEdge = nearEdge(other, false);
    if (flip === 'overflow' || room(other, otherEdge) > room(side, edge)) {
      side = other;
      edge = otherEdge;
      flipped = true;
    }
  }
  const forward = isForward(side);

  let main: number;
  let cap: number | undefined;
  let inside = false;
  let opened: number;
  if (fit === 'size') {
    if (forward) {
      main = edge;
      cap = vEnd - m - main;
      if (cap < 0) cap = m;
    } else {
      const bottom = Math.min(edge, vEnd - m);
      cap = bottom - (vStart + m);
      if (cap < 0) cap = m;
      main = bottom - Math.min(length, cap);
    }
    if (main < vStart + m) main = vStart + m;
    const maxEnd = vEnd - m;
    if (main + cap > maxEnd) cap = maxEnd - main;
    if (cap < 0) cap = m;
    opened = main;
    if (input.held != null) {
      main = Math.max(vStart + m, Math.min(input.held, maxEnd - length));
      cap = maxEnd - main;
    }
    if (options.maxSize != null) cap = Math.min(cap, options.maxSize);
  } else if (fit === 'clamp') {
    main = forward ? Math.min(edge, vEnd - m - length) : Math.max(vStart + m, edge - length);
    opened = main;
  } else {
    main = forward ? edge : edge - length;
    if ((options.inside ?? true) && length > 0 && length > room(side, edge) && aSize >= length) {
      inside = true;
      main = clampStart(clampStart(main, vStart + m, vEnd - m - length), aStart, aEnd - length);
    }
    opened = main;
  }

  // Cross axis.
  const matched = options.matchAnchorWidth;
  const matchInset = matched === true ? 0 : typeof matched === 'number' ? matched : null;
  const breadth = matchInset != null ? bSize - 2 * matchInset : vertical ? input.size.width : input.size.height;
  let popupPoint = pointOf(options.align ?? 'start', vertical, rtl);
  let anchorPoint = pointOf(options.anchorAlign ?? options.align ?? 'start', vertical, rtl);
  const crossAt = (popup: Point, at: Point) => bStart + at * bSize + (at === 1 ? -offset : offset) - popup * breadth;
  let cross = crossAt(popupPoint, anchorPoint);

  let alignFlipped = false;
  if (options.alignFlip && popupPoint !== 0.5) {
    const testSize = options.alignFlipSize ?? breadth;
    const testPad = options.alignFlipPadding ?? m;
    const crosses = popupPoint === 0 ? cross + testSize > wEnd - testPad : cross + breadth - testSize < wStart + testPad;
    if (crosses) {
      popupPoint = popupPoint === 0 ? 1 : 0;
      if (anchorPoint !== 0.5) anchorPoint = anchorPoint === 0 ? 1 : 0;
      cross = crossAt(popupPoint, anchorPoint);
      alignFlipped = true;
    }
  }

  const low = wStart + m;
  const high = wEnd - m - breadth;
  const before = cross;
  if (shift === 'both') {
    cross = options.shiftPrefer === 'end' ? Math.min(high, Math.max(cross, low)) : Math.max(low, Math.min(cross, high));
  } else if (shift === 'start') {
    cross = Math.max(low, cross);
  } else if (shift === 'end') {
    cross = Math.min(high, cross);
  }
  const shifted = cross !== before;
  if (shifted && (options.shiftLimit ?? 'anchor') === 'anchor') {
    cross = clampStart(cross, bStart - breadth, bStart + bSize);
  }

  // Room, origins and the arrow.
  const mainRoom = inside ? Math.max(0, vEnd - vStart - 2 * m) : Math.max(0, cap ?? room(side, edge));
  const crossRoom = Math.max(0, wEnd - wStart - 2 * m);
  const shownLength = cap != null ? Math.min(length, cap) : length;
  const resolvedAlign: ResolvedAlign =
    popupPoint === 0.5 ? 'center' : (popupPoint === 0) !== (vertical && rtl) ? 'start' : 'end';
  const crossKeyword = popupPoint === 0.5 ? 'center' : popupPoint === 0 ? 'start' : 'end';
  const mainKeyword = forward ? 'start' : 'end';
  const toX = (k: 'start' | 'center' | 'end') => (k === 'start' ? 'left' : k === 'end' ? 'right' : 'center');
  const toY = (k: 'start' | 'center' | 'end') => (k === 'start' ? 'top' : k === 'end' ? 'bottom' : 'center');
  const anchorAt = bStart + anchorPoint * bSize - cross;
  const arrowPad = options.arrowPadding ?? 6;
  const arrowLength = input.arrow ? (vertical ? input.arrow.width : input.arrow.height) : 0;
  const ideal = bStart + bSize / 2 - cross - arrowLength / 2;
  const arrowOffset = Math.max(arrowPad, Math.min(ideal, Math.max(arrowPad, breadth - arrowLength - arrowPad)));

  const result: PositionResult = {
    x: vertical ? cross : main,
    y: vertical ? main : cross,
    side,
    align: resolvedAlign,
    flipped,
    alignFlipped,
    shifted,
    inside,
    available: vertical ? { width: crossRoom, height: mainRoom } : { width: mainRoom, height: crossRoom },
    origin: vertical
      ? { x: toX(crossKeyword), y: toY(mainKeyword) }
      : { x: toX(mainKeyword), y: toY(crossKeyword) },
    transformOrigin: vertical
      ? { x: anchorAt, y: forward ? 0 : shownLength }
      : { x: forward ? 0 : shownLength, y: anchorAt },
    arrowOffset: Math.round(arrowOffset),
    arrowClamped: Math.abs(arrowOffset - ideal) > 0.5,
    opened,
  };
  if (matchInset != null) result.width = breadth;
  if (cap != null) {
    if (vertical) result.maxHeight = cap;
    else result.maxWidth = cap;
  }
  return result;
}

// ---------------------------------------------------------------------------------------------------------------
// ACC presets: the kit owners' rules, number for number
// ---------------------------------------------------------------------------------------------------------------

/** The pixel values the kit's popups place by (`ui/menu/Menu.tsx`, `ui/shared/calm/hoverCard.tsx`, `ui/tooltip/Tooltip.tsx`, `NavRailPopoutRow.tsx`, `FleetHoverCard.tsx`). */
export const ACC_PLACEMENT = {
  /** Every kit popup keeps 8px from the window edges. */
  windowMargin: 8,
  /** Menu: 6px between trigger and menu. */
  menuGap: 6,
  /** Hover card: 8px under its anchor. */
  hoverGap: 8,
  /** Tooltip: 6px from its anchor. */
  tooltipGap: 6,
  /** Cursor-following tooltip: 12px from the pointer. */
  cursorGap: 12,
  /** Popout submenu: 4px beside its parent menu, its first row 9px above the row it opened from. */
  submenuGap: 4,
  submenuRowInset: 9,
  /** Fleet hover card: the 16px content inset, and the 12px edge its start alignment tests against. */
  fleetInset: 16,
  fleetFitMargin: 12,
  /** Lifecycle mini card: the fixed 320px its alignment tests with. */
  lifecycleCardWidth: 320,
  /** Menu rows the item cap measures. */
  menuItemSelector: '[data-ge-menu-item="true"]',
} as const;

/** The kit Menu's origins (MUI style): physical, never mirrored. */
export interface MenuOrigin {
  vertical: 'top' | 'bottom';
  horizontal: 'left' | 'right' | 'center';
}

export interface MenuPlacementOptions {
  /** The trigger point the menu hangs from. Defaults to bottom left (the kit default). */
  anchorOrigin?: MenuOrigin;
  /** The menu point that meets it. Defaults to top left. */
  transformOrigin?: MenuOrigin;
  /** The menu's own shift: the trigger's text inset less the menu's side padding (`rowInset - paddingLeft`). */
  rowShift?: number;
  matchAnchorWidth?: boolean;
  /** The outer height cap from `maxVisibleItems` (rows plus chrome), in px. */
  cap?: number | null;
}

/** The kit Menu's rules as pure options: 6px gap, 8px margin, roomier flip, capped length, left-wins clamp. */
export function menuPlacementRules(options: MenuPlacementOptions = {}): PlacementOptions {
  const anchorOrigin = options.anchorOrigin ?? { vertical: 'bottom', horizontal: 'left' };
  const transformOrigin = options.transformOrigin ?? { vertical: 'top', horizontal: 'left' };
  const rowShift = options.rowShift ?? 0;
  return {
    side: transformOrigin.vertical === 'top' ? 'bottom' : 'top',
    overlap: anchorOrigin.vertical === transformOrigin.vertical,
    align: transformOrigin.horizontal,
    anchorAlign: anchorOrigin.horizontal,
    alignOffset: anchorOrigin.horizontal === 'center' ? 0 : rowShift,
    sideOffset: ACC_PLACEMENT.menuGap,
    collisionPadding: ACC_PLACEMENT.windowMargin,
    flip: 'roomier',
    fit: 'size',
    inside: false,
    shift: 'both',
    shiftPrefer: 'start',
    shiftLimit: 'none',
    matchAnchorWidth: options.matchAnchorWidth ? rowShift : false,
    maxSize: options.cap ?? undefined,
  };
}

export interface HoverCardPlacementOptions {
  /** `start`: the card's left edge `inset` px left of the anchor's; `end`: its right edge `inset` px past the anchor's; `fit`: start unless that crosses the window edge. Defaults to start. */
  align?: 'start' | 'end' | 'fit';
  inset?: number;
  /** With `fit`: the padding the start test keeps (the fleet card tests 12px). Defaults to 8. */
  fitMargin?: number;
  /** With `fit`: the width the start test uses, when fixed (the lifecycle card's 320px). */
  fitWidth?: number;
}

/** The calm hover card's rules (`hoverUnder`): 8px under its anchor, above it when there's no room under it, 8px from the window edges. */
export function hoverCardPlacementRules(options: HoverCardPlacementOptions = {}): PlacementOptions {
  const align = options.align ?? 'start';
  return {
    side: 'bottom',
    align: align === 'end' ? 'end' : 'start',
    alignOffset: -(options.inset ?? 0),
    sideOffset: ACC_PLACEMENT.hoverGap,
    collisionPadding: ACC_PLACEMENT.windowMargin,
    flip: 'overflow',
    fit: 'clamp',
    inside: false,
    shift: 'both',
    shiftPrefer: 'start',
    shiftLimit: 'none',
    alignFlip: align === 'fit',
    alignFlipPadding: options.fitMargin,
    alignFlipSize: options.fitWidth,
  };
}

export interface TooltipPlacementOptions {
  /** The kit tooltip's `placement`. Defaults to bottom. */
  placement?: 'top' | 'bottom' | 'left' | 'right';
  /** Along a top or bottom side: centred (default) or on the anchor's start edge, swapping to its end edge near the window's. */
  align?: 'center' | 'start';
  /** Placing against the pointer (`followCursor`): pass a point anchor; 12px above it, below it near the window top. */
  cursor?: boolean;
}

/** The kit tooltip's rules: 6px from the anchor, flips whenever it doesn't fit, 8px window margin, end-wins clamp. */
export function tooltipPlacementRules(options: TooltipPlacementOptions = {}): PlacementOptions {
  const base: PlacementOptions = {
    collisionPadding: ACC_PLACEMENT.windowMargin,
    flip: 'overflow',
    fit: 'none',
    inside: false,
    shiftPrefer: 'end',
    shiftLimit: 'none',
  };
  const start = options.align === 'start';
  if (options.cursor) {
    return { ...base, side: 'top', sideOffset: ACC_PLACEMENT.cursorGap, align: start ? 'start' : 'center', alignFlip: start, shift: 'both' };
  }
  const placement = options.placement ?? 'bottom';
  if (placement === 'left') return { ...base, side: 'left', sideOffset: ACC_PLACEMENT.tooltipGap, align: 'start', shift: 'both' };
  if (placement === 'right') return { ...base, side: 'right', sideOffset: ACC_PLACEMENT.tooltipGap, align: 'center', shift: 'both' };
  return {
    ...base,
    side: placement,
    sideOffset: ACC_PLACEMENT.tooltipGap,
    align: start ? 'start' : 'center',
    alignFlip: start,
    shift: start ? 'start' : 'both',
  };
}

/** The nav rail popout's rules: 4px beside its parent menu (right first), its first row level with the row, clamped 8px. */
export function submenuPlacementRules(options: { prefer?: 'left' | 'right' } = {}): PlacementOptions {
  return {
    side: options.prefer ?? 'right',
    align: 'start',
    alignOffset: -ACC_PLACEMENT.submenuRowInset,
    sideOffset: ACC_PLACEMENT.submenuGap,
    collisionPadding: ACC_PLACEMENT.windowMargin,
    flip: 'overflow',
    fit: 'clamp',
    inside: false,
    shift: 'both',
    shiftPrefer: 'start',
    shiftLimit: 'none',
  };
}

/** The anchor a popout submenu places against: its parent menu's left and right, the row's top and bottom. */
export function submenuAnchor(row: Element, menu: Element | null): VirtualAnchor {
  return {
    getBoundingClientRect() {
      const r = row.getBoundingClientRect();
      const p = menu?.getBoundingClientRect() ?? r;
      return { x: p.left, y: r.top, width: p.width, height: r.height };
    },
  };
}

/**
 * The height `maxVisibleItems` allows a scroller: `N.f` shows N whole rows plus fraction f of the next, rounded up.
 * Null when there are no more than N rows (nothing to cap).
 */
export function measureItemCap(scroller: Element | null, maxVisibleItems: number, itemSelector: string = ACC_PLACEMENT.menuItemSelector): number | null {
  if (!scroller || !(maxVisibleItems > 0)) return null;
  const whole = Math.floor(maxVisibleItems);
  const cut = scroller.querySelectorAll(itemSelector)[whole];
  if (!cut) return null;
  const top = cut.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop;
  return Math.max(0, Math.ceil(top + cut.getBoundingClientRect().height * (maxVisibleItems - whole)));
}

// ---------------------------------------------------------------------------------------------------------------
// The element binding
// ---------------------------------------------------------------------------------------------------------------

/** What a custom `measure` reports: the popup's size, and option changes only the page can tell (a padding, a cap). */
export interface Measured {
  width: number;
  height: number;
  patch?: Partial<PlacementOptions>;
}

/** Why the anchor can't be seen: it left the page (or renders no box), or a scroller or the window clipped it away. */
export type AnchorHiddenReason = 'detached' | 'clipped';

export interface PositionOptions extends PlacementOptions {
  /** The room to place in: the visual viewport (pinch zoom, the on-screen keyboard; default), the layout `window` (`innerWidth`, what the kit reads), or a box. */
  viewport?: 'visual' | 'window' | Box | (() => Box);
  /** A collision boundary inside the viewport: an element (a panel, a canvas) or a box. */
  boundary?: Element | Box | null | (() => Element | Box | null);
  /** Rounds the written position to device pixels (default), whole pixels (the hover card), or not at all (the kit Menu and tooltip). */
  round?: 'device' | 'pixel' | false;
  /** Measures the popup. Defaults to its offset size. */
  measure?: (el: HTMLElement) => Measured;
  /** Keeps the main-axis start where it opened once the person presses or types in the popup (the kit Menu's `holdTopWhileOpen`). */
  hold?: boolean;
  /** Writes the placement on the element (default). False: only `onPlace` hears it. */
  write?: boolean;
  /** Keeps it `visibility: hidden` until the first placement, so it never shows at the corner. */
  hideUntilPlaced?: boolean;
  /** An arrow inside, placed along the edge facing the anchor. A function is read on every check. */
  arrow?: HTMLElement | null | (() => HTMLElement | null | undefined);
  /** Hears every placement that changed something. */
  onPlace?: (result: PositionResult) => void;
  /** Hears the anchor leave sight (`hidden` true, with why) and come back. The popup stays where it was meanwhile; close it here to close on scroll. */
  onAnchorHidden?: (hidden: boolean, reason: AnchorHiddenReason | null) => void;
  /** Reduced motion: every move lands without a transition, not only the first. */
  feedback?: Feedback;
  /**
   * What wakes it. `anchorMove`: `observe` finds an anchor moved by layout with an IntersectionObserver fitted to the
   * anchor (no polling); `poll` checks every `poll` ms; `false` neither. Defaults to `observe`, falling back to `poll`
   * (500 ms) where IntersectionObserver is missing.
   */
  watch?: { anchorMove?: 'observe' | 'poll' | false; poll?: number };
}

/** The cleanup `position` returns, with a few verbs. */
export interface Positioner {
  (): void;
  stop(): void;
  /** Places it now if anything changed; returns the placement (null without an anchor). */
  update(): PositionResult | null;
  /** Places it now as a first placement: no transition, nothing cached. */
  place(): PositionResult | null;
  /** The last placement. */
  result(): PositionResult | null;
  /** Forgets the held start (`hold`), as when the popup closes. */
  release(): void;
  /** Placements done so far: the count gate tests read it. */
  readonly placements: number;
}

const PLACEMENT_KEYS = [
  'side',
  'align',
  'anchorAlign',
  'sideOffset',
  'alignOffset',
  'overlap',
  'collisionPadding',
  'flip',
  'fit',
  'inside',
  'shift',
  'shiftPrefer',
  'shiftLimit',
  'alignFlip',
  'alignFlipPadding',
  'alignFlipSize',
  'matchAnchorWidth',
  'maxSize',
  'arrowPadding',
] as const satisfies readonly (keyof PlacementOptions)[];

const placementKey = (options: PlacementOptions) => PLACEMENT_KEYS.map((key) => String(options[key])).join('|');

const toBox = (rect: { x?: number; y?: number; left?: number; top?: number; width: number; height: number }): Box => ({
  x: rect.x ?? rect.left ?? 0,
  y: rect.y ?? rect.top ?? 0,
  width: rect.width,
  height: rect.height,
});

const isNode = (value: unknown): value is Node =>
  typeof value === 'object' && value !== null && typeof (value as Node).nodeType === 'number';
const isElement = (value: unknown): value is Element => isNode(value) && value.nodeType === 1;

// The box an element renders, or null when it renders none. `display: contents` has no box: the range around its
// content stands in.
function renderedBox(el: Element): Box | null {
  if (!el.isConnected) return null;
  if (!el.getClientRects().length) {
    const view = el.ownerDocument.defaultView;
    if (view?.getComputedStyle(el).display !== 'contents') return null;
    const range = el.ownerDocument.createRange();
    range.selectNodeContents(el);
    if (!range.getClientRects().length) return null;
    return toBox(range.getBoundingClientRect());
  }
  return toBox(el.getBoundingClientRect());
}

// An anchor in another document (inside an iframe) measured in the popup's document: each frame's box and border
// adds up on the way out.
function intoDocument(box: Box, from: Document, to: Document): Box {
  let x = box.x;
  let y = box.y;
  let win = from.defaultView;
  while (win && win.document !== to) {
    const frame = win.frameElement;
    if (!frame) break;
    const rect = frame.getBoundingClientRect();
    x += rect.left + frame.clientLeft;
    y += rect.top + frame.clientTop;
    win = frame.ownerDocument.defaultView;
  }
  return { x, y, width: box.width, height: box.height };
}

function visibleViewport(win: Window): Box {
  const visual = win.visualViewport;
  if (visual) return { x: visual.offsetLeft, y: visual.offsetTop, width: visual.width, height: visual.height };
  const root = win.document.documentElement;
  return { x: 0, y: 0, width: root.clientWidth || win.innerWidth, height: root.clientHeight || win.innerHeight };
}

function intersect(a: Box, b: Box): Box {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const right = Math.min(a.x + a.width, b.x + b.width);
  const bottom = Math.min(a.y + a.height, b.y + b.height);
  return { x, y, width: Math.max(0, right - x), height: Math.max(0, bottom - y) };
}

const CLIPS = /(auto|scroll|hidden|clip|overlay)/;

// The ancestors whose overflow clips the anchor: their boxes cut what of it can be seen.
function clippingAncestors(el: Element): Element[] {
  const found: Element[] = [];
  const view = el.ownerDocument.defaultView;
  if (!view) return found;
  for (let node = el.parentElement; node && node !== el.ownerDocument.documentElement; node = node.parentElement) {
    if (node === el.ownerDocument.body) break;
    const style = view.getComputedStyle(node);
    if (CLIPS.test(`${style.overflowX} ${style.overflowY}`)) found.push(node);
  }
  return found;
}

// ---- Shared wake listeners: installed with the first positioner of a window, removed with the last. ----

type Waker = { el: HTMLElement; wake(event?: Event): void; animating(on: boolean): void };
type Hub = { wakers: Set<Waker>; running: Set<EventTarget>; prune(): void; remove(): void };
const hubs = new Map<Window, Hub>();

const WAKE_EVENTS = ['scroll', 'input', 'focusin', 'load'] as const;
const ANIMATION_START = ['transitionstart', 'animationstart'] as const;
const ANIMATION_END = ['transitionend', 'transitioncancel', 'animationend', 'animationcancel'] as const;

/**
 * Whether an `animationstart` belongs to an animation that never ends (a spinner): following it would read layout
 * every frame for as long as it spins. Read from the element's animations, else its computed iteration counts.
 */
function isEndless(event: Event): boolean {
  if (event.type !== 'animationstart') return false;
  const target = event.target as Element | null;
  const name = (event as AnimationEvent).animationName;
  if (!target || typeof (target as Element).getAnimations !== 'function') {
    const style = target && 'ownerDocument' in target ? target.ownerDocument?.defaultView?.getComputedStyle(target) : null;
    if (!style) return false;
    const names = (style.animationName || '').split(',').map((part) => part.trim());
    const counts = (style.animationIterationCount || '').split(',').map((part) => part.trim());
    const at = names.indexOf(name);
    return (counts[at >= 0 ? at % Math.max(1, counts.length) : 0] ?? '') === 'infinite';
  }
  const animation = target.getAnimations().find((one) => (one as Animation & { animationName?: string }).animationName === name);
  const end = animation?.effect?.getComputedTiming?.().endTime;
  return end === Infinity;
}

function joinHub(win: Window, waker: Waker): (() => void) & { prune(): void } {
  let hub = hubs.get(win);
  if (!hub) {
    const doc = win.document;
    const running = new Set<EventTarget>();
    const wakers = new Set<Waker>();
    const outside = (event: Event) => {
      const target = event.target;
      wakers.forEach((w) => {
        // Nothing inside a popup moves it: its own scroll or focus never wakes it.
        if (isNode(target) && w.el.contains(target)) return;
        w.wake(event);
      });
    };
    // An element removed while it animates fires no end event: drop it, so it neither leaks nor keeps every
    // positioner reading layout each frame.
    const prune = () => {
      if (!running.size) return;
      let dropped = false;
      running.forEach((target) => {
        if (isNode(target) && !target.isConnected) {
          running.delete(target);
          dropped = true;
        }
      });
      if (dropped && !running.size) wakers.forEach((w) => w.animating(false));
    };
    const started = (event: Event) => {
      const target = event.target;
      if (!target) return;
      prune();
      if (wakers.size && [...wakers].every((w) => isNode(target) && w.el.contains(target))) return;
      if (isEndless(event)) return;
      running.add(target);
      wakers.forEach((w) => w.animating(true));
    };
    const ended = (event: Event) => {
      if (!event.target || !running.delete(event.target)) {
        prune();
        return;
      }
      prune();
      if (!running.size) wakers.forEach((w) => w.animating(false));
    };
    const opts: AddEventListenerOptions = { capture: true, passive: true };
    WAKE_EVENTS.forEach((type) => doc.addEventListener(type, outside, opts));
    ANIMATION_START.forEach((type) => doc.addEventListener(type, started, opts));
    ANIMATION_END.forEach((type) => doc.addEventListener(type, ended, opts));
    win.addEventListener('resize', outside, opts);
    win.visualViewport?.addEventListener('resize', outside, opts);
    win.visualViewport?.addEventListener('scroll', outside, opts);
    const created: Hub = {
      wakers,
      running,
      prune,
      remove() {
        WAKE_EVENTS.forEach((type) => doc.removeEventListener(type, outside, opts));
        ANIMATION_START.forEach((type) => doc.removeEventListener(type, started, opts));
        ANIMATION_END.forEach((type) => doc.removeEventListener(type, ended, opts));
        win.removeEventListener('resize', outside, opts);
        win.visualViewport?.removeEventListener('resize', outside, opts);
        win.visualViewport?.removeEventListener('scroll', outside, opts);
      },
    };
    hub = created;
    hubs.set(win, hub);
  }
  const joined = hub;
  joined.prune();
  joined.wakers.add(waker);
  if (joined.running.size) waker.animating(true);
  return Object.assign(
    () => {
      joined.wakers.delete(waker);
      if (!joined.wakers.size) {
        joined.remove();
        hubs.delete(win);
      }
    },
    { prune: () => joined.prune() },
  );
}

/** How many windows have wake listeners now: zero once every positioner stopped (the cleanup test reads it). */
export const positionListenerCount = (): number => hubs.size;

// An IntersectionObserver whose root is shrunk to the anchor's own box: any move changes how much of the anchor is
// inside it, which reports at once, with no polling and no work while nothing moves.
function createMoveWatch(anchor: Element, win: Window, onMove: () => void) {
  const Observer = (win as Window & { IntersectionObserver?: typeof IntersectionObserver }).IntersectionObserver;
  let observer: IntersectionObserver | null = null;
  const stop = () => {
    observer?.disconnect();
    observer = null;
  };
  return {
    supported: typeof Observer === 'function',
    arm(box: Box) {
      stop();
      if (typeof Observer !== 'function' || box.width <= 0 || box.height <= 0) return;
      const root = win.document.documentElement;
      const width = root.clientWidth || win.innerWidth;
      const height = root.clientHeight || win.innerHeight;
      const top = Math.floor(box.y);
      const left = Math.floor(box.x);
      const right = Math.floor(width - (box.x + box.width));
      const bottom = Math.floor(height - (box.y + box.height));
      const rootMargin = `${-top}px ${-right}px ${-bottom}px ${-left}px`;
      const build = (threshold: number) => {
        let first = true;
        const next = new Observer(
          (entries) => {
            const ratio = entries[entries.length - 1]?.intersectionRatio ?? 1;
            if (first) {
              first = false;
              // Partly off screen: watch from the ratio it starts at.
              if (Math.abs(ratio - threshold) > 1e-3 && ratio > 0) {
                next.disconnect();
                observer = build(Math.min(1, ratio));
              }
              return;
            }
            onMove();
          },
          { rootMargin, threshold },
        );
        next.observe(anchor);
        return next;
      };
      observer = build(1);
    },
    stop,
  };
}

/**
 * Places `el` beside an anchor and keeps it there: the window scrolls or resizes, the visual viewport moves (pinch,
 * on-screen keyboard), the anchor or popup resizes, the anchor moves with layout, an animation runs. Idle pages cost
 * nothing: each wake is one frame of work, coalesced. Writes `left` and `top` (fixed), `max-height` or `max-width`
 * with `fit: 'size'`, `width` with `matchAnchorWidth`, `data-side`, `data-align`, `data-anchor-hidden` and the
 * `--sdk-available-width`, `--sdk-available-height`, `--sdk-anchor-width`, `--sdk-anchor-height`,
 * `--sdk-transform-origin` and `--sdk-arrow-offset` variables. Anchor and options may be functions, read on every
 * check. Returns the cleanup, with `update`, `place`, `result` and `release`.
 *
 * ```ts
 * const stop = position(trigger, menuEl, menuPlacement({ maxVisibleItems: 7.5, scroller: () => rowsEl }));
 * ```
 */
export function position(
  anchorOrGetter: Anchor | (() => Anchor | null | undefined),
  el: HTMLElement,
  optionsOrGetter: PositionOptions | (() => PositionOptions) = {},
): Positioner {
  const read = () => (typeof optionsOrGetter === 'function' ? optionsOrGetter() : optionsOrGetter);
  const anchorOf = (): Anchor | null | undefined =>
    typeof anchorOrGetter === 'function' && !isElement(anchorOrGetter) ? (anchorOrGetter as () => Anchor | null | undefined)() : (anchorOrGetter as Anchor);
  const doc = el.ownerDocument;
  const win = doc.defaultView as Window;

  let stopped = false;
  let placed = false;
  let last: PositionResult | null = null;
  let lastKey = '';
  let lastAnchorBox: Box | null = null;
  let hiddenReason: AnchorHiddenReason | null = null;
  let used = false;
  let held: number | null = null;
  let frame = 0;
  let animating = false;
  let stillFrames = 0;
  let placements = 0;
  let watchedAnchor: Element | null = null;
  let clipCache: { anchor: Element; list: Element[] } | null = null;
  let armedFor = '';
  const initialVisibility = el.style.visibility;

  const resize = typeof ResizeObserver === 'function' ? new ResizeObserver(() => wake()) : null;
  resize?.observe(el);
  let moveWatch: ReturnType<typeof createMoveWatch> | null = null;
  let poll: ReturnType<typeof setInterval> | undefined;

  const markUsed = () => {
    used = true;
  };
  el.addEventListener('pointerdown', markUsed, true);
  el.addEventListener('keydown', markUsed, true);

  if (read().hideUntilPlaced) el.style.visibility = 'hidden';

  function watchAnchor(anchor: Element | null, options: PositionOptions) {
    if (anchor === watchedAnchor) return;
    if (watchedAnchor) resize?.unobserve(watchedAnchor);
    moveWatch?.stop();
    moveWatch = null;
    armedFor = '';
    clearInterval(poll);
    poll = undefined;
    watchedAnchor = anchor;
    if (!anchor) return;
    resize?.observe(anchor);
    const mode = options.watch?.anchorMove ?? 'observe';
    if (mode === 'observe') moveWatch = createMoveWatch(anchor, win, () => wake());
    if (mode === 'poll' || (mode === 'observe' && !moveWatch?.supported)) {
      moveWatch = null;
      poll = setInterval(() => {
        if (!frame) update();
      }, options.watch?.poll ?? 500);
    }
  }

  function anchorHidden(anchor: Anchor, box: Box | null, view: Box): AnchorHiddenReason | null {
    if (!box) return 'detached';
    if (!isElement(anchor)) return null;
    if (!clipCache || clipCache.anchor !== anchor) clipCache = { anchor, list: clippingAncestors(anchor) };
    let seen = intersect(box, view);
    for (const clip of clipCache.list) seen = intersect(seen, toBox(clip.getBoundingClientRect()));
    // A zero-size anchor (a caret) counts as seen while its point is inside.
    const zero = box.width === 0 || box.height === 0;
    const inside = zero
      ? seen.x <= box.x && box.x <= seen.x + seen.width && seen.y <= box.y && box.y <= seen.y + seen.height && seen.width + seen.height > 0
      : seen.width > 0 && seen.height > 0;
    return inside ? null : 'clipped';
  }

  function update(force = false): PositionResult | null {
    if (stopped) return null;
    const options = read();
    const anchor = anchorOf();
    if (!anchor) return last;
    const anchorEl = isElement(anchor) ? anchor : null;
    watchAnchor(anchorEl, options);

    // The anchor's box in this document. One that left the page keeps the popup where it was (the kit Menu's rule).
    let box: Box | null;
    if (anchorEl) {
      const rendered = renderedBox(anchorEl);
      box = rendered && anchorEl.ownerDocument !== doc ? intoDocument(rendered, anchorEl.ownerDocument, doc) : rendered;
    } else if ('getBoundingClientRect' in anchor) {
      box = toBox(anchor.getBoundingClientRect());
    } else {
      box = { x: anchor.x, y: anchor.y, width: 0, height: 0 };
    }

    const viewOption = options.viewport ?? 'visual';
    let view =
      viewOption === 'visual'
        ? visibleViewport(win)
        : viewOption === 'window'
          ? { x: 0, y: 0, width: win.innerWidth, height: win.innerHeight }
          : typeof viewOption === 'function'
            ? viewOption()
            : viewOption;
    const boundaryOption = typeof options.boundary === 'function' ? options.boundary() : options.boundary;
    if (boundaryOption) view = intersect(view, isElement(boundaryOption) ? toBox(boundaryOption.getBoundingClientRect()) : boundaryOption);

    if (options.onAnchorHidden) {
      const reason = anchorHidden(anchor, box, view);
      if (reason !== hiddenReason) {
        hiddenReason = reason;
        if (options.write !== false) {
          if (reason) el.setAttribute('data-anchor-hidden', reason);
          else el.removeAttribute('data-anchor-hidden');
        }
        options.onAnchorHidden(reason !== null, reason);
      }
    } else {
      hiddenReason = box ? null : 'detached';
    }
    if (!box) {
      if (!lastAnchorBox) return last;
      box = lastAnchorBox;
    }
    lastAnchorBox = box;
    if (moveWatch && anchorEl && hiddenReason !== 'detached') {
      const armKey = `${box.x},${box.y},${box.width},${box.height}`;
      if (armKey !== armedFor) {
        armedFor = armKey;
        moveWatch.arm(box);
      }
    }

    const measured = options.measure ? options.measure(el) : { width: el.offsetWidth, height: el.offsetHeight };
    const rules: PlacementOptions = measured.patch ? { ...options, ...measured.patch } : options;
    const arrowOption = typeof options.arrow === 'function' ? options.arrow() : options.arrow;
    const arrow = arrowOption ? { width: arrowOption.offsetWidth, height: arrowOption.offsetHeight } : undefined;
    const rtl = isRTL(anchorEl ?? el);
    const heldNow = options.hold && used ? held : null;

    const key = [box.x, box.y, box.width, box.height, measured.width, measured.height, view.x, view.y, view.width, view.height, rtl, heldNow, arrow?.width, arrow?.height, placementKey(rules)].join();
    if (!force && key === lastKey && last) return last;
    lastKey = key;

    const result = computePosition({ anchor: box, size: { width: measured.width, height: measured.height }, viewport: view, rtl, held: heldNow, arrow }, rules);
    if (!(options.hold && used)) held = result.opened;
    placements += 1;

    if (options.write !== false) write(result, options, box, arrowOption ?? null, !placed || reducedMotionOf(options.feedback));
    const first = !placed;
    placed = true;
    if (first && options.hideUntilPlaced) el.style.visibility = initialVisibility;
    last = result;
    options.onPlace?.(result);
    return result;
  }

  function write(result: PositionResult, options: PositionOptions, anchor: Box, arrowEl: HTMLElement | null, still: boolean) {
    const ratio = win.devicePixelRatio || 1;
    const round = options.round ?? 'device';
    const snap = (value: number) => (round === 'device' ? Math.round(value * ratio) / ratio : round === 'pixel' ? Math.round(value) : value);
    el.style.position = 'fixed';
    // A transformed ancestor is the containing block of a fixed element: place from its corner instead of the viewport's.
    let originX = 0;
    let originY = 0;
    const parent = el.offsetParent;
    if (parent && !isInTopLayer(el) && win.getComputedStyle(el).position === 'fixed') {
      const rect = parent.getBoundingClientRect();
      originX = rect.left + parent.clientLeft;
      originY = rect.top + parent.clientTop;
    }
    const transition = el.style.transition;
    // The first placement never animates (nothing to move from); with reduced motion no move does.
    if (still) el.style.transition = 'none';
    el.style.left = `${snap(result.x - originX)}px`;
    el.style.top = `${snap(result.y - originY)}px`;
    if (result.maxHeight != null) el.style.maxHeight = `${result.maxHeight}px`;
    if (result.maxWidth != null) el.style.maxWidth = `${result.maxWidth}px`;
    if (result.width != null) el.style.width = `${result.width}px`;
    el.setAttribute('data-side', result.side);
    el.setAttribute('data-align', result.align);
    el.style.setProperty('--sdk-available-width', `${result.available.width}px`);
    el.style.setProperty('--sdk-available-height', `${result.available.height}px`);
    el.style.setProperty('--sdk-anchor-width', `${anchor.width}px`);
    el.style.setProperty('--sdk-anchor-height', `${anchor.height}px`);
    el.style.setProperty('--sdk-transform-origin', `${Math.round(result.transformOrigin.x)}px ${Math.round(result.transformOrigin.y)}px`);
    el.style.setProperty('--sdk-arrow-offset', `${result.arrowOffset}px`);
    if (arrowEl) {
      const vertical = isVertical(result.side);
      arrowEl.style.position = 'absolute';
      arrowEl.style.left = vertical ? `${result.arrowOffset}px` : '';
      arrowEl.style.top = vertical ? '' : `${result.arrowOffset}px`;
      arrowEl.setAttribute('data-side', result.side);
      if (result.arrowClamped) arrowEl.setAttribute('data-arrow-clamped', '');
      else arrowEl.removeAttribute('data-arrow-clamped');
    }
    if (still) {
      // Reading a computed style applies the placement before the transition comes back.
      void win.getComputedStyle(el).left;
      el.style.transition = transition;
    }
  }

  function tick() {
    frame = 0;
    const before = lastKey;
    update();
    // An animating element that left the page ends the following now (it sends no end event).
    if (animating) leave.prune();
    if (!animating) return;
    // While something animates on the page, follow every frame; give up after a second of stillness.
    stillFrames = lastKey === before ? stillFrames + 1 : 0;
    if (stillFrames < 60) frame = win.requestAnimationFrame(tick);
  }

  function wake() {
    if (stopped || frame) return;
    frame = win.requestAnimationFrame(tick);
  }

  const leave = joinHub(win, {
    el,
    wake: () => wake(),
    animating(on) {
      animating = on;
      stillFrames = 0;
      if (on) wake();
    },
  });

  update();
  wake();

  const stop = () => {
    if (stopped) return;
    stopped = true;
    if (frame) win.cancelAnimationFrame(frame);
    frame = 0;
    clearInterval(poll);
    moveWatch?.stop();
    resize?.disconnect();
    leave();
    el.removeEventListener('pointerdown', markUsed, true);
    el.removeEventListener('keydown', markUsed, true);
  };

  const positioner = Object.assign(stop, {
    stop,
    update: () => update(),
    place: () => {
      placed = false;
      lastKey = '';
      return update(true);
    },
    result: () => last,
    release: () => {
      used = false;
      held = null;
    },
  });
  Object.defineProperty(positioner, 'placements', { get: () => placements });
  return positioner as Positioner;
}

// ---------------------------------------------------------------------------------------------------------------
// Element presets: the pure rules plus what only the page can tell
// ---------------------------------------------------------------------------------------------------------------

export interface MenuPositionOptions extends Omit<MenuPlacementOptions, 'rowShift' | 'cap'> {
  /** The trigger's text inset, so row edges land on the trigger's text (`rowInset`). */
  rowInset?: number | null;
  /** Caps the rows to N whole rows plus a fraction (`maxVisibleItems = 7.5`). */
  maxVisibleItems?: number | null;
  /** Keeps the top where it opened once the menu is used (`holdTopWhileOpen`). */
  holdTopWhileOpen?: boolean;
  /** The rows' scroll box: its overflow counts in the height, and the cap measures its rows. */
  scroller?: () => HTMLElement | null;
  itemSelector?: string;
}

/**
 * The kit Menu's placement as `position` options: reads the menu's padding for `rowInset`, its content height (a
 * capped box never shrinks the next pass), and the `maxVisibleItems` cap, then applies `menuPlacementRules`.
 */
export function menuPlacement(options: MenuPositionOptions = {}): PositionOptions {
  return {
    viewport: 'window',
    round: false,
    hold: options.holdTopWhileOpen ?? false,
    ...menuPlacementRules(options),
    measure(el) {
      const view = el.ownerDocument.defaultView;
      const rowShift = options.rowInset != null ? options.rowInset - (parseFloat(view?.getComputedStyle(el).paddingLeft ?? '') || 0) : 0;
      const scroller = options.scroller?.() ?? null;
      const overflow = scroller ? Math.max(0, scroller.scrollHeight - scroller.clientHeight) : 0;
      let cap: number | null = null;
      if (options.maxVisibleItems != null) {
        const rows = measureItemCap(scroller, options.maxVisibleItems, options.itemSelector);
        if (rows != null) cap = rows + Math.max(0, el.offsetHeight - (scroller?.clientHeight ?? el.offsetHeight));
      }
      return {
        width: el.offsetWidth,
        height: el.offsetHeight + overflow,
        patch: menuPlacementRules({ ...options, rowShift, cap }),
      };
    },
  };
}

/** The calm hover card's placement as `position` options: `hoverCardPlacementRules`, rounded to whole pixels against the window. */
export function hoverCardPlacement(options: HoverCardPlacementOptions = {}): PositionOptions {
  return { viewport: 'window', round: 'pixel', ...hoverCardPlacementRules(options) };
}

/** The kit tooltip's placement as `position` options. With `cursor`, pass `{ x, y }` (the pointer) as the anchor. */
export function tooltipPlacement(options: TooltipPlacementOptions = {}): PositionOptions {
  return { viewport: 'window', round: false, ...tooltipPlacementRules(options) };
}

/** The nav rail popout's placement as `position` options; anchor it with `submenuAnchor(row, menu)`. */
export function submenuPlacement(options: { prefer?: 'left' | 'right' } = {}): PositionOptions {
  return { viewport: 'window', round: false, ...submenuPlacementRules(options) };
}
