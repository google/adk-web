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

import React, { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { cn } from '../../../lib/utils.ts';
import { SectionCardContext } from '../calm/SectionCard.tsx';
import { createTableGrid, type TableGrid } from './tableGrid.ts';

/**
 * A table's horizontal scroller. The table sits on the column: the rows, their hairlines and the cell text all start
 * and end on the column's edges; a row's hover and selected fill reaches 8px past them in the row highlight's shape
 * (`.acc-tr`). End cells pad 0, inner cells keep 16px. The scroller pads 8px and the frame takes them back, so the fill
 * and a checkbox's 40px target can overhang the row's edge without the scroller clipping them; the same 8px above and
 * below, so a header label on the table's top line keeps its focus ring. A table that fits
 * never scrolls; one that overflows scrolls sideways with the native scrollbar hidden and a thin overlay thumb that
 * shows only while it scrolls, then fades. Rows inside never animate on their own (the scroller would clip a rise); the
 * scroller enters as one block.
 *
 * Short of room the table takes its columns' width and scrolls here; no column ever steps aside (`[table
 * overflow]`, `fitAccColumns`).
 *
 * As a section card's own table body the card is the table (Card as table, the one
 * style): the frame and the scroller trade 24px instead of 8px (the card's 16px plus its room's 8px), so the
 * scroller spans the card edge to edge while the table, its columns and its text keep their place; `data-acc-table-card`
 * lets index.css size the header row, draw the rows' edge-to-edge highlight and pull the table to the card's top and
 * bottom. A table outside a section card, or inside this one, keeps the inset frame (8px).
 *
 * The scroller also adds row keys to its table (`createTableGrid`): the table keeps its Tab order, and
 * from a control in a body row ArrowDown and ArrowUp reach the same control in the next and the previous row, Home and
 * End the first and the last row, Page Down and Page Up a page of rows. Nothing changes at rest. `grid={false}` (or
 * `data-sdk-grid="off"` on the table) leaves a table that moves its own focus alone.
 */
/**
 * Finds the table and its column header element inside the horizontal scroller (direct child only, so a nested table
 * manages its own header). Supports both semantic `<table>` (`<thead>`) and CSS-grid `[role="table"]` tables.
 */
function tablePartsOf(scroller: HTMLElement): { table: HTMLElement; head: HTMLElement } | null {
  for (const child of scroller.children) {
    if (!(child instanceof HTMLElement)) continue;
    if (child.tagName === 'TABLE') {
      const head = (child as HTMLTableElement).tHead;
      return head ? { table: child, head } : null;
    }
    if (child.getAttribute('role') === 'table') {
      const first = child.firstElementChild;
      if (first instanceof HTMLElement && first.getAttribute('role') === 'row') {
        return { table: child, head: first };
      }
    }
  }
  return null;
}

/** Finds the nearest vertical scroll container enclosing the table frame (`PageScroller`, `Scrollbar`, or `window`). */
function findVerticalScroller(from: HTMLElement): HTMLElement | Window {
  let node = from.parentElement;
  while (node && node !== document.documentElement && node !== document.body) {
    const oy = getComputedStyle(node).overflowY;
    if (oy === 'auto' || oy === 'scroll' || oy === 'overlay') return node;
    node = node.parentElement;
  }
  return window;
}

export interface AdkScrollXFloat {
  node: React.ReactNode;
  room: string;
}

export const ScrollX: React.FC<{
  children: React.ReactNode;
  className?: string;
  float?: AdkScrollXFloat;
  grid?: boolean;
  /** Pins the table column header to the enclosing vertical scroller while scrolling through tall tables. Default true. */
  stickyHead?: boolean;
  /** Optional ref to the outer `[data-acc-scrollx]` frame (used by `InlineExpandMotion` for smooth table pagination). */
  frameRef?: React.RefObject<HTMLDivElement | null>;
  /** Optional `data-*` attributes placed on the outer frame (e.g. `data-sdk-part="table-scroller"`). */
  data?: Record<`data-${string}`, string | undefined>;
}> = ({
  children,
  className,
  float,
  grid = true,
  stickyHead = true,
  frameRef: externalFrameRef,
  data,
}) => {
  const card = useContext(SectionCardContext);
  const frameRef = useRef<HTMLDivElement>(null);
  const bindFrameRef = useCallback(
    (node: HTMLDivElement | null) => {
      frameRef.current = node;
      if (externalFrameRef) externalFrameRef.current = node;
    },
    [externalFrameRef],
  );
  const ref = useRef<HTMLDivElement>(null);
  const vScrollerRef = useRef<HTMLElement | Window | null>(null);
  const overflowsXRef = useRef(false);
  const gridRef = useRef<TableGrid | null>(null);
  const hideTimer = useRef<number | undefined>(undefined);
  const [overflowsX, setOverflowsX] = useState(false);
  const [thumb, setThumb] = useState<{ left: number; width: number } | null>(null);
  const [edges, setEdges] = useState<{ left: boolean; right: boolean }>({ left: false, right: false });
  const [scrolling, setScrolling] = useState(false);

  const syncSticky = useCallback(() => {
    const frame = frameRef.current;
    const scroller = ref.current;
    if (!frame || !scroller) return;
    if (!stickyHead) {
      if (frame.hasAttribute('data-acc-stuck')) frame.removeAttribute('data-acc-stuck');
      if (frame.style.getPropertyValue('--acc-sticky-y')) frame.style.removeProperty('--acc-sticky-y');
      return;
    }
    const parts = tablePartsOf(scroller);
    if (!parts) {
      if (frame.hasAttribute('data-acc-stuck')) frame.removeAttribute('data-acc-stuck');
      if (frame.style.getPropertyValue('--acc-sticky-y')) frame.style.removeProperty('--acc-sticky-y');
      return;
    }
    const { table, head } = parts;
    const host = vScrollerRef.current;
    const hostTop = host && host !== window ? (host as HTMLElement).getBoundingClientRect().top : 0;
    // Card tables already carry their 19px/20px `--acc-table-head-top` inset inside the header cells; loose tables hold
    // 8px below the scroller's top so header text and focus rings keep breathing room while `::after` fills above them.
    const stickTop = card ? 0 : 8;
    const tableRect = table.getBoundingClientRect();
    const headHeight = head.getBoundingClientRect().height;
    const maxOffset = Math.max(0, tableRect.height - headHeight);
    const pastTop = hostTop + stickTop - tableRect.top;
    // Stay opaque once scrolled past the table top until the table bottom clears the scroller top, so the last row
    // never bleeds through the header as the table exits the viewport.
    const stuck = maxOffset > 1 && pastTop > 0.5 && tableRect.bottom > hostTop + 0.5;
    if (stuck) {
      if (!frame.hasAttribute('data-acc-stuck')) frame.setAttribute('data-acc-stuck', '');
    } else if (frame.hasAttribute('data-acc-stuck')) {
      frame.removeAttribute('data-acc-stuck');
    }
    if (overflowsXRef.current) {
      const y = stuck ? Math.max(0, Math.min(pastTop, maxOffset)) : 0;
      frame.style.setProperty('--acc-sticky-y', `${y}px`);
    } else if (frame.style.getPropertyValue('--acc-sticky-y')) {
      frame.style.removeProperty('--acc-sticky-y');
    }
  }, [card, stickyHead]);

  const measure = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const { scrollWidth: sw, clientWidth: cw, scrollLeft: sl } = el;
    const nextOverflow = sw > cw + 1;
    if (overflowsXRef.current !== nextOverflow) {
      overflowsXRef.current = nextOverflow;
      setOverflowsX(nextOverflow);
    }
    if (!nextOverflow) {
      setThumb((prev) => (prev === null ? prev : null));
      setEdges((prev) => (prev.left || prev.right ? { left: false, right: false } : prev));
      syncSticky();
      return;
    }
    const width = Math.max(32, (cw / sw) * cw);
    const leftPx = (sl / (sw - cw)) * (cw - width);
    setThumb((prev) =>
      prev && Math.abs(prev.left - leftPx) < 0.25 && Math.abs(prev.width - width) < 0.25 ? prev : { width, left: leftPx },
    );
    const left = sl > 1;
    const right = sl + cw < sw - 1;
    setEdges((prev) => (prev.left === left && prev.right === right ? prev : { left, right }));
    syncSticky();
  }, [syncSticky]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    const observeChildren = () => {
      for (const child of el.children) observer.observe(child);
    };
    observeChildren();
    const mutation =
      typeof MutationObserver !== 'undefined'
        ? new MutationObserver(() => {
            observeChildren();
            measure();
          })
        : null;
    mutation?.observe(el, { childList: true });
    return () => {
      observer.disconnect();
      mutation?.disconnect();
      window.clearTimeout(hideTimer.current);
    };
  }, [measure]);

  useEffect(() => {
    const frame = frameRef.current;
    if (!frame || !stickyHead) {
      syncSticky();
      return;
    }
    const host = findVerticalScroller(frame);
    vScrollerRef.current = host;
    syncSticky();
    const onHostScroll = () => syncSticky();
    host.addEventListener('scroll', onHostScroll, { passive: true });
    let hostObserver: ResizeObserver | null = null;
    if (host !== window && typeof ResizeObserver !== 'undefined') {
      hostObserver = new ResizeObserver(onHostScroll);
      hostObserver.observe(host as HTMLElement);
    } else {
      window.addEventListener('resize', onHostScroll, { passive: true });
    }
    return () => {
      host.removeEventListener('scroll', onHostScroll);
      if (hostObserver) hostObserver.disconnect();
      else window.removeEventListener('resize', onHostScroll);
      vScrollerRef.current = null;
    };
  }, [stickyHead, syncSticky]);

  useEffect(() => {
    const el = ref.current;
    if (!el || !grid) return;
    const tableGrid = createTableGrid(el);
    gridRef.current = tableGrid;
    return () => {
      tableGrid.destroy();
      gridRef.current = null;
    };
  }, [grid]);
  const onScroll = () => {
    measure();
    setScrolling(true);
    window.clearTimeout(hideTimer.current);
    hideTimer.current = window.setTimeout(() => setScrolling(false), 800);
  };
  const fadeColor = card ? 'var(--sys-color-surface-bright)' : 'var(--sys-color-surface)';
  const fadeWidth = card ? 'w-5' : 'w-2';
  // When the table fits horizontally, `overflow-x: clip; overflow-y: visible` avoids establishing a scroll container so
  // native CSS `position: sticky` pins the column header straight to the enclosing vertical scroller. When the table
  // overflows horizontally, `overflow-x: auto` restores horizontal scrolling and `syncSticky` translates the same head.
  const allowStickyClip = stickyHead && !overflowsX;
  return (
    // `relative`: an absolute cell child (a header's sr-only label) clips here instead of widening the page.
    <div
      ref={bindFrameRef}
      data-acc-scrollx=""
      data-acc-table-card={card ? '' : undefined}
      data-acc-sticky-head={stickyHead ? 'on' : undefined}
      data-acc-overflow-x={overflowsX ? '' : undefined}
      {...data}
      className={cn('relative -my-2', card ? '-mx-6' : '-mx-2', className)}
    >
      {float?.node}
      <div
        ref={ref}
        onScroll={onScroll}
        data-scroll-edges={[edges.left && 'left', edges.right && 'right'].filter(Boolean).join(' ') || undefined}
        // After the cells' own handlers (a row's Enter, a menu button's ArrowDown), and only for keys from this table's
        // own DOM: a menu portaled from a cell bubbles here through React but is not the table's.
        onKeyDown={(e) => gridRef.current?.keydown(e.nativeEvent)}
        style={float ? { marginTop: `calc(-1 * ${float.room})` } : undefined}
        className={cn(
          'custom-scrollbar-content relative py-2 [&>table>*>tr>*:first-child]:!pl-0 [&>table>*>tr>*:last-child]:!pr-0',
          allowStickyClip ? 'overflow-x-clip overflow-y-visible' : 'overflow-x-auto overflow-y-hidden',
          card ? 'px-6' : 'px-2',
        )}
      >
        <SectionCardContext.Provider value={false}>{children}</SectionCardContext.Provider>
      </div>
      {/* Gradient overlays sized to the outer gutter indicate horizontal overflow without masking focus rings or covering content. */}
      {edges.left && (
        <div
          aria-hidden
          data-scroll-fade="left"
          className={cn('pointer-events-none absolute inset-y-2 left-0 z-[6]', fadeWidth)}
          style={{ background: `linear-gradient(to right, ${fadeColor}, transparent)` }}
        />
      )}
      {edges.right && (
        <div
          aria-hidden
          data-scroll-fade="right"
          className={cn('pointer-events-none absolute inset-y-2 right-0 z-[6]', fadeWidth)}
          style={{ background: `linear-gradient(to left, ${fadeColor}, transparent)` }}
        />
      )}
      {thumb && (
        <div
          aria-hidden
          data-scroll-thumb=""
          className={cn(
            'pointer-events-none absolute bottom-2.5 z-[6] h-1 rounded-full bg-ui-on-surface-variant transition-opacity ease-standard',
            scrolling ? 'opacity-100 duration-short3' : 'opacity-0 duration-medium2',
          )}
          style={{ left: thumb.left, width: thumb.width }}
        />
      )}
    </div>
  );
};
