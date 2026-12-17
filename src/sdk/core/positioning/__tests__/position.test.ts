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

// computePosition and the ACC presets, pure (unit project, node). The kit sweeps prove each preset gives the kit
// owner's numbers in every layout; the named tests cover UI SDK's edge cases and the improvements.
import { describe, expect, it } from 'vitest';
import {
  ACC_PLACEMENT,
  computePosition,
  hoverCardPlacementRules,
  menuPlacementRules,
  physicalSide,
  submenuPlacementRules,
  tooltipPlacementRules,
  type Box,
  type MenuOrigin,
} from '../position.ts';
import { supportsTopLayer, isInTopLayer } from '../topLayer.ts';
import { kitFleetCard, kitHoverFit, kitHoverUnder, kitLifecycleCard, kitMenu, kitPopout, kitTooltip, rect, type Rect } from './kitOracles.ts';

// A small deterministic generator, so a failure names a layout that reproduces.
function random(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

const box = (r: Rect): Box => ({ x: r.left, y: r.top, width: r.width, height: r.height });
const view = (width: number, height: number): Box => ({ x: 0, y: 0, width, height });

// Layouts across the window and past its edges: tiny and huge popups, anchors half off screen, short windows.
function layouts(seed: number, count: number) {
  const next = random(seed);
  const int = (min: number, max: number) => Math.round(min + next() * (max - min));
  return Array.from({ length: count }, () => {
    const vw = int(240, 1600);
    const vh = int(200, 1000);
    const aw = int(0, 400);
    const ah = int(0, 300);
    const anchor = rect(int(-60, vw + 20), int(-60, vh + 20), aw, ah);
    const width = int(0, Math.max(40, vw + 100));
    const height = int(0, Math.max(40, vh + 200));
    return { vw, vh, anchor, width, height, extra: next() };
  });
}

const near = (a: number, b: number) => Math.abs(a - b) < 1e-9;

describe('kit parity: each preset gives the kit owner\'s numbers', () => {
  const origins: MenuOrigin[] = [
    { vertical: 'top', horizontal: 'left' },
    { vertical: 'top', horizontal: 'right' },
    { vertical: 'top', horizontal: 'center' },
    { vertical: 'bottom', horizontal: 'left' },
    { vertical: 'bottom', horizontal: 'right' },
    { vertical: 'bottom', horizontal: 'center' },
  ];

  it('menu preset matches Menu.tsx updatePosition for every origin pair, row shift, width match, cap and held top (4,000 layouts)', () => {
    let checked = 0;
    for (const [index, layout] of layouts(7, 4000).entries()) {
      const anchorOrigin = origins[index % origins.length];
      const transformOrigin = origins[Math.floor(index / origins.length) % origins.length];
      const rowShift = index % 3 === 0 ? Math.round(layout.extra * 20) - 4 : 0;
      const matchAnchorWidth = index % 5 === 0;
      const capMaxHeight = index % 4 === 0 ? Math.round(layout.extra * 400) : undefined;
      const openedTop = index % 7 === 0 ? Math.round(layout.extra * layout.vh) : undefined;
      const kit = kitMenu({
        anchor: layout.anchor,
        viewport: { width: layout.vw, height: layout.vh },
        anchorOrigin,
        transformOrigin,
        naturalWidth: layout.width,
        menuHeight: layout.height,
        capMaxHeight,
        rowShift,
        matchAnchorWidth,
        openedTop,
      });
      const ours = computePosition(
        { anchor: box(layout.anchor), size: { width: layout.width, height: layout.height }, viewport: view(layout.vw, layout.vh), held: openedTop },
        menuPlacementRules({ anchorOrigin, transformOrigin, rowShift, matchAnchorWidth, cap: capMaxHeight }),
      );
      const where = JSON.stringify({ layout, anchorOrigin, transformOrigin, rowShift, matchAnchorWidth, capMaxHeight, openedTop });
      expect(near(ours.x, kit.left), `left ${where}`).toBe(true);
      expect(near(ours.y, kit.top), `top ${where}`).toBe(true);
      expect(near(ours.maxHeight ?? NaN, kit.maxHeight), `maxHeight ${where}`).toBe(true);
      expect(ours.width, `width ${where}`).toBe(kit.width);
      expect(ours.origin.y, `origin ${where}`).toBe(kit.transformOrigin.vertical);
      expect(ours.origin.x, `origin ${where}`).toBe(kit.transformOrigin.horizontal);
      if (openedTop == null) expect(near(ours.opened, kit.opened)).toBe(true);
      checked += 1;
    }
    expect(checked).toBe(4000);
  });

  it('hover card preset matches hoverUnder: 8px under its anchor, flips above, 8px from the window edges (start, end, insets)', () => {
    for (const [index, layout] of layouts(11, 3000).entries()) {
      const x = index % 2 === 0 ? 'start' : 'end';
      const inset = index % 3 === 0 ? 16 : index % 3 === 1 ? 0 : Math.round(layout.extra * 24);
      const own = rect(0, 0, layout.width, layout.height);
      const kit = kitHoverUnder(own, layout.anchor, { width: layout.vw, height: layout.vh }, x, inset);
      const ours = computePosition(
        { anchor: box(layout.anchor), size: { width: layout.width, height: layout.height }, viewport: view(layout.vw, layout.vh) },
        hoverCardPlacementRules({ align: x, inset }),
      );
      const where = JSON.stringify({ layout, x, inset });
      expect(near(ours.x, kit.left), where).toBe(true);
      expect(near(ours.y, kit.top), where).toBe(true);
      expect(ours.origin.y, where).toBe(kit.edge.y);
      expect(ours.align, where).toBe(kit.edge.x);
    }
  });

  it('hover card fit matches HoverCard align="fit", the fleet card (16px inset, 12px test) and the lifecycle card (320px test)', () => {
    for (const layout of layouts(13, 2000)) {
      const own = rect(0, 0, layout.width, layout.height);
      const vp = { width: layout.vw, height: layout.vh };
      const input = { anchor: box(layout.anchor), size: { width: layout.width, height: layout.height }, viewport: view(layout.vw, layout.vh) };
      const where = JSON.stringify(layout);
      const fit = computePosition(input, hoverCardPlacementRules({ align: 'fit', inset: 4 }));
      const kitFit = kitHoverFit(own, layout.anchor, vp, 4);
      expect([fit.x, fit.y, fit.align], where).toEqual([kitFit.left, kitFit.top, kitFit.edge.x]);
      const fleet = computePosition(input, hoverCardPlacementRules({ align: 'fit', inset: ACC_PLACEMENT.fleetInset, fitMargin: ACC_PLACEMENT.fleetFitMargin }));
      const kitFleet = kitFleetCard(own, layout.anchor, vp);
      expect([fleet.x, fleet.y, fleet.align], where).toEqual([kitFleet.left, kitFleet.top, kitFleet.edge.x]);
      const life = computePosition(input, hoverCardPlacementRules({ align: 'fit', fitWidth: ACC_PLACEMENT.lifecycleCardWidth }));
      const kitLife = kitLifecycleCard(own, layout.anchor, vp);
      expect([life.x, life.y, life.align], where).toEqual([kitLife.left, kitLife.top, kitLife.edge.x]);
    }
  });

  it('tooltip preset matches Tooltip.tsx for every placement and alignment (6px gap, flip, 8px margin, end-wins clamp)', () => {
    const placements = [undefined, 'top', 'bottom', 'left', 'right'] as const;
    for (const [index, layout] of layouts(17, 4000).entries()) {
      const placement = placements[index % placements.length];
      const align = index % 2 === 0 ? 'center' : 'start';
      const kit = kitTooltip(layout.anchor, layout, { width: layout.vw, height: layout.vh }, placement, align);
      const ours = computePosition(
        { anchor: box(layout.anchor), size: { width: layout.width, height: layout.height }, viewport: view(layout.vw, layout.vh) },
        tooltipPlacementRules({ placement, align }),
      );
      const where = JSON.stringify({ layout, placement, align });
      expect(near(ours.x, kit.left), `left ${where}`).toBe(true);
      expect(near(ours.y, kit.top), `top ${where}`).toBe(true);
      if (kit.resolvedAlign && placement !== 'left' && placement !== 'right') expect(ours.align, where).toBe(kit.resolvedAlign);
    }
  });

  it('cursor tooltip preset matches followCursor: 12px above the pointer, below it near the top, start edge swaps near the right', () => {
    for (const [index, layout] of layouts(19, 2000).entries()) {
      const align = index % 2 === 0 ? 'center' : 'start';
      const point = { x: layout.anchor.left, y: layout.anchor.top };
      const kit = kitTooltip(layout.anchor, layout, { width: layout.vw, height: layout.vh }, undefined, align, point);
      const ours = computePosition(
        { anchor: { ...point, width: 0, height: 0 }, size: { width: layout.width, height: layout.height }, viewport: view(layout.vw, layout.vh) },
        tooltipPlacementRules({ cursor: true, align }),
      );
      const where = JSON.stringify({ layout, align });
      expect(near(ours.x, kit.left), where).toBe(true);
      expect(near(ours.y, kit.top), where).toBe(true);
    }
  });

  it('submenu preset matches the nav rail popout: 4px beside the parent menu, first row 9px up, clamped 8px', () => {
    for (const [index, layout] of layouts(23, 2000).entries()) {
      const prefer = index % 2 === 0 ? 'right' : 'left';
      const parent = layout.anchor;
      const row = rect(parent.left, parent.top + Math.round(layout.extra * parent.height), parent.width, 36);
      const kit = kitPopout(row, parent, layout, { width: layout.vw, height: layout.vh }, prefer);
      const ours = computePosition(
        { anchor: { x: parent.left, y: row.top, width: parent.width, height: row.height }, size: { width: layout.width, height: layout.height }, viewport: view(layout.vw, layout.vh) },
        submenuPlacementRules({ prefer }),
      );
      const where = JSON.stringify({ layout, prefer });
      expect(near(ours.x, kit.left), where).toBe(true);
      expect(near(ours.y, kit.top), where).toBe(true);
    }
  });
});

describe('computePosition: placement rules', () => {
  const vp = view(1000, 800);
  const anchor = { x: 100, y: 100, width: 80, height: 32 };

  it('defaults to UI SDK: bottom, start, 4px gap, 8px padding', () => {
    const r = computePosition({ anchor, size: { width: 200, height: 100 }, viewport: vp });
    expect([r.x, r.y, r.side, r.align, r.flipped]).toEqual([100, 136, 'bottom', 'start', false]);
  });

  it('roomier flip: moves only when it does not fit and the other side has more room', () => {
    const low = { x: 100, y: 700, width: 80, height: 32 };
    expect(computePosition({ anchor: low, size: { width: 100, height: 200 }, viewport: vp }).side).toBe('top');
    // Neither side fits, and below has more room: stays.
    const tall = computePosition({ anchor: { x: 100, y: 300, width: 80, height: 32 }, size: { width: 100, height: 600 }, viewport: vp });
    expect([tall.side, tall.flipped]).toEqual(['bottom', false]);
  });

  it('overflow flip: moves whenever it does not fit, even to a side with less room', () => {
    const r = computePosition({ anchor: { x: 100, y: 300, width: 80, height: 32 }, size: { width: 100, height: 600 }, viewport: vp }, { flip: 'overflow' });
    expect([r.side, r.flipped]).toEqual(['top', true]);
  });

  it('flip: false keeps the side it was given (UI SDK #1081 asks for this switch)', () => {
    const r = computePosition({ anchor: { x: 100, y: 700, width: 80, height: 32 }, size: { width: 100, height: 200 }, viewport: vp }, { flip: false });
    expect([r.side, r.y]).toEqual(['bottom', 736]);
  });

  it('shift: false leaves it across the window edge (UI SDK #1081 asks for this switch)', () => {
    const r = computePosition({ anchor: { x: 950, y: 100, width: 40, height: 32 }, size: { width: 200, height: 50 }, viewport: vp }, { shift: false });
    expect([r.x, r.shifted]).toEqual([950, false]);
  });

  it('shift with shiftLimit anchor never passes the anchor far edge, so it leaves with an anchor scrolled away', () => {
    const away = { x: -300, y: 100, width: 40, height: 32 };
    const limited = computePosition({ anchor: away, size: { width: 200, height: 50 }, viewport: vp });
    expect(limited.x).toBe(-260);
    const free = computePosition({ anchor: away, size: { width: 200, height: 50 }, viewport: vp }, { shiftLimit: 'none' });
    expect(free.x).toBe(8);
  });

  it('shiftPrefer decides which edge wins when it is wider than the room', () => {
    const wide = { anchor, size: { width: 1200, height: 50 }, viewport: vp };
    expect(computePosition(wide, { shiftLimit: 'none' }).x).toBe(8);
    expect(computePosition(wide, { shiftLimit: 'none', shiftPrefer: 'end' }).x).toBe(1000 - 8 - 1200);
  });

  it('a collision boundary narrows the room (UI SDK #1082): flips inside a panel that the window would not', () => {
    const panel: Box = { x: 0, y: 0, width: 600, height: 300 };
    const r = computePosition({ anchor: { x: 100, y: 200, width: 80, height: 32 }, size: { width: 100, height: 120 }, viewport: panel });
    expect(r.side).toBe('top');
    expect(computePosition({ anchor: { x: 100, y: 200, width: 80, height: 32 }, size: { width: 100, height: 120 }, viewport: vp }).side).toBe('bottom');
  });

  it('inside: a popup no larger than its anchor that fits on neither side goes inside it, on screen', () => {
    const big = { x: 0, y: 0, width: 1000, height: 800 };
    const r = computePosition({ anchor: big, size: { width: 300, height: 200 }, viewport: vp });
    expect(r.inside).toBe(true);
    expect(r.y).toBe(800 - 8 - 200);
    expect(r.available.height).toBe(784);
    expect(computePosition({ anchor: big, size: { width: 300, height: 200 }, viewport: vp }, { inside: false }).inside).toBe(false);
  });

  it('fit clamp keeps the far edge on screen, over the anchor if need be (hover card above a low anchor)', () => {
    const r = computePosition({ anchor: { x: 100, y: 50, width: 80, height: 700 }, size: { width: 100, height: 300 }, viewport: vp }, { flip: 'overflow', fit: 'clamp', sideOffset: 8 });
    expect([r.side, r.y]).toEqual(['top', 8]);
  });

  it('fit size caps the length and seats it on the margin; held start stays while it fits; maxSize applies last', () => {
    const r = computePosition({ anchor: { x: 100, y: 600, width: 80, height: 32 }, size: { width: 100, height: 900 }, viewport: vp }, { fit: 'size', sideOffset: 6 });
    expect([r.side, r.y, r.maxHeight]).toEqual(['top', 8, 594 - 8]);
    const held = computePosition({ anchor: { x: 100, y: 100, width: 80, height: 32 }, size: { width: 100, height: 300 }, viewport: vp, held: 50 }, { fit: 'size' });
    expect([held.y, held.maxHeight, held.opened]).toEqual([50, 742, 136]);
    const capped = computePosition({ anchor, size: { width: 100, height: 900 }, viewport: vp }, { fit: 'size', maxSize: 240 });
    expect(capped.maxHeight).toBe(240);
  });

  it('matchAnchorWidth sizes it to the anchor, less an inset at each end', () => {
    expect(computePosition({ anchor, size: { width: 10, height: 10 }, viewport: vp }, { matchAnchorWidth: true }).width).toBe(80);
    expect(computePosition({ anchor, size: { width: 10, height: 10 }, viewport: vp }, { matchAnchorWidth: 8, alignOffset: 8 }).width).toBe(64);
  });

  it('alignFlip swaps start to end near the far edge, with its own padding and test size', () => {
    const edge = { x: 850, y: 100, width: 80, height: 32 };
    const swapped = computePosition({ anchor: edge, size: { width: 200, height: 50 }, viewport: vp }, { alignFlip: true });
    expect([swapped.align, swapped.alignFlipped, swapped.x]).toEqual(['end', true, 730]);
    const kept = computePosition({ anchor: { x: 700, y: 100, width: 80, height: 32 }, size: { width: 200, height: 50 }, viewport: vp }, { alignFlip: true, alignFlipPadding: 100 });
    expect(kept.align).toBe('start');
    const tested = computePosition({ anchor: { x: 700, y: 100, width: 80, height: 32 }, size: { width: 200, height: 50 }, viewport: vp }, { alignFlip: true, alignFlipSize: 320 });
    expect(tested.align).toBe('end');
  });

  it('origin keywords and transform origin follow the flip and the alignment', () => {
    const below = computePosition({ anchor: { x: 300, y: 100, width: 80, height: 32 }, size: { width: 200, height: 100 }, viewport: vp }, { align: 'end' });
    expect(below.origin).toEqual({ x: 'right', y: 'top' });
    expect(below.transformOrigin).toEqual({ x: 200, y: 0 });
    const above = computePosition({ anchor: { x: 100, y: 760, width: 80, height: 32 }, size: { width: 200, height: 100 }, viewport: vp });
    expect(above.origin).toEqual({ x: 'left', y: 'bottom' });
    expect(above.transformOrigin.y).toBe(100);
    const right = computePosition({ anchor, size: { width: 120, height: 60 }, viewport: vp }, { side: 'right', align: 'center' });
    expect(right.origin).toEqual({ x: 'left', y: 'center' });
  });

  it('places an arrow at the anchor centre, clamped off the corners', () => {
    const centred = computePosition({ anchor, size: { width: 200, height: 50 }, viewport: vp, arrow: { width: 12, height: 6 } }, { align: 'center' });
    expect([centred.arrowOffset, centred.arrowClamped]).toEqual([94, false]);
    const corner = computePosition({ anchor: { x: 0, y: 100, width: 4, height: 32 }, size: { width: 200, height: 50 }, viewport: vp, arrow: { width: 12, height: 6 } }, { shiftLimit: 'none' });
    expect([corner.arrowOffset, corner.arrowClamped]).toEqual([6, true]);
  });

  it('reports the room left on its side and across', () => {
    const r = computePosition({ anchor, size: { width: 200, height: 100 }, viewport: vp });
    expect(r.available).toEqual({ width: 984, height: 800 - 8 - 136 });
  });

  it('a point anchor (a context menu at the pointer) places from the point', () => {
    const r = computePosition({ anchor: { x: 400, y: 300, width: 0, height: 0 }, size: { width: 160, height: 120 }, viewport: vp }, { sideOffset: 2 });
    expect([r.x, r.y]).toEqual([400, 302]);
  });

  it('a moved visual viewport (pinch zoom, on-screen keyboard) moves the room with it', () => {
    const keyboard: Box = { x: 0, y: 0, width: 1000, height: 400 };
    const r = computePosition({ anchor: { x: 100, y: 300, width: 80, height: 32 }, size: { width: 100, height: 120 }, viewport: keyboard });
    expect(r.side).toBe('top');
    const zoomed = computePosition({ anchor: { x: 100, y: 100, width: 80, height: 32 }, size: { width: 100, height: 50 }, viewport: { x: 200, y: 0, width: 500, height: 800 } }, { shiftLimit: 'none' });
    expect(zoomed.x).toBe(208);
  });
});

describe('computePosition: direction', () => {
  const vp = view(1000, 800);
  const anchor = { x: 400, y: 100, width: 100, height: 32 };

  it('RTL: logical start and end sides mirror', () => {
    expect(physicalSide('start', true)).toBe('right');
    expect(physicalSide('end', true)).toBe('left');
    expect(physicalSide('start')).toBe('left');
    const r = computePosition({ anchor, size: { width: 120, height: 40 }, viewport: vp, rtl: true }, { side: 'start' });
    expect([r.side, r.x]).toEqual(['right', 504]);
  });

  it('RTL: start alignment lines up with the anchor right edge and reports start', () => {
    const r = computePosition({ anchor, size: { width: 120, height: 40 }, viewport: vp, rtl: true }, { align: 'start', alignOffset: 4 });
    expect([r.x, r.align, r.origin.x]).toEqual([500 - 4 - 120, 'start', 'right']);
  });

  it('RTL: the hover card start mirrors, the align flip tests the left window edge', () => {
    const r = computePosition({ anchor: { x: 20, y: 100, width: 60, height: 20 }, size: { width: 200, height: 40 }, viewport: vp, rtl: true }, hoverCardPlacementRules({ align: 'fit', inset: 16 }));
    expect([r.align, r.alignFlipped]).toEqual(['end', true]);
  });

  it('RTL: left and right alignments never mirror (the kit Menu origins stay physical)', () => {
    const ltr = computePosition({ anchor, size: { width: 120, height: 40 }, viewport: vp }, menuPlacementRules({ transformOrigin: { vertical: 'top', horizontal: 'right' }, anchorOrigin: { vertical: 'bottom', horizontal: 'right' } }));
    const rtl = computePosition({ anchor, size: { width: 120, height: 40 }, viewport: vp, rtl: true }, menuPlacementRules({ transformOrigin: { vertical: 'top', horizontal: 'right' }, anchorOrigin: { vertical: 'bottom', horizontal: 'right' } }));
    expect(rtl.x).toBe(ltr.x);
  });

  it('a left or right side lines up top to bottom whatever the direction', () => {
    const r = computePosition({ anchor, size: { width: 120, height: 40 }, viewport: vp, rtl: true }, { side: 'right', align: 'start' });
    expect(r.y).toBe(100);
  });
});

describe('top layer', () => {
  it('supportsTopLayer is false where there is no DOM', () => {
    expect(supportsTopLayer()).toBe(false);
  });

  it('isInTopLayer is false for nothing', () => {
    expect(isInTopLayer(null)).toBe(false);
  });
});
