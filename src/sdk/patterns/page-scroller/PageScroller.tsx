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

// A page's scroll container (a fold never moves the page sideways; Design spec: zero
// right-hand scrollbar gap so full-bleed bands such as `<WaveBand>` extend edge-to-edge, and the overlay scrollbar
// indicator fades away when not scrolling or hovering the scrollbar area). The viewport hides the classic native
// scrollbar (`ACC_PAGE_SCROLLER`: `custom-scrollbar-content` + `[scrollbar-gutter:stable]`), so `clientWidth` stays
// 100% whether or not the page overflows. `PageFrame` draws it for every page in the 1200px column; a page of your own
// (a full-bleed page, a dev page) puts its column inside one.

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { cn } from '../../../lib/utils.ts';
import { ACC_PAGE_SCROLLER } from '../../../ui/shared/calm/calm.ts';
import { createDragSession, type DragSession } from '../../core/drag/index.ts';

export const PAGE_SCROLLER_PATTERN = 'page-scroller';

/** Top, bottom, and inline-end inset (px) of the overlay thumb pill (spacing xs). */
const TRACK_INSET_PX = 4;
/** Minimum thumb pill height (px) so very tall pages remain easy to grab. */
const MIN_THUMB_PX = 28;
/** Subpixel overflow tolerance (px) before a page counts as scrollable. */
const OVERFLOW_TOLERANCE_PX = 1;
/** Idle delay (ms) after scrolling stops before the overlay scrollbar fades away. */
const SCROLL_HIDE_MS = 1000;

/** No `className`: the scroller's look is the contract (`pageScrollerTreatment`), so a host cannot drop the viewport rules. */
export type PageScrollerProps = Omit<React.HTMLAttributes<HTMLDivElement>, 'className'>;

interface ThumbGeometry {
  scrollable: boolean;
  maxScroll: number;
  thumbHeight: number;
  maxThumbTravel: number;
  thumbY: number;
}

function measureThumb(viewport: HTMLElement): ThumbGeometry {
  const { scrollTop, scrollHeight, clientHeight } = viewport;
  const maxScroll = scrollHeight - clientHeight;
  if (clientHeight <= 0 || maxScroll <= OVERFLOW_TOLERANCE_PX) {
    return { scrollable: false, maxScroll: 0, thumbHeight: 0, maxThumbTravel: 0, thumbY: TRACK_INSET_PX };
  }
  const trackHeight = Math.max(0, clientHeight - TRACK_INSET_PX * 2);
  const thumbHeight = Math.min(trackHeight, Math.max((clientHeight / scrollHeight) * trackHeight, MIN_THUMB_PX));
  const maxThumbTravel = Math.max(0, trackHeight - thumbHeight);
  const ratio = Math.max(0, Math.min(1, scrollTop / maxScroll));
  const thumbY = TRACK_INSET_PX + ratio * maxThumbTravel;
  return { scrollable: true, maxScroll, thumbHeight, maxThumbTravel, thumbY };
}

/**
 * The page's scroll container: fills the rest of a flex column (`flex-1 min-h-0`), scrolls on y with zero scrollbar
 * gutter gap, and renders an overlay scrollbar indicator that fades away when idle and reappears on scroll or hover
 * over the scrollbar area. Forwards its `ref` and HTML props (including `id`) directly to the scrolling viewport
 * (`data-acc-zoom-scroller`), the mark that scroll memory, the top bar, sticky headers and spotlights find the page by.
 */
export const PageScroller = React.forwardRef<HTMLDivElement, PageScrollerProps>((props, ref) => {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const thumbRef = useRef<HTMLDivElement | null>(null);
  const hideTimerRef = useRef<number | undefined>(undefined);
  const hoveringRef = useRef(false);
  const draggingRef = useRef(false);
  const dragSessionRef = useRef<DragSession | null>(null);
  const lastThumbHeightRef = useRef<string>('');
  const lastThumbTransformRef = useRef<string>('');

  const [scrollable, setScrollable] = useState(false);
  const [visible, setVisible] = useState(false);
  const [dragging, setDragging] = useState(false);

  const setViewportRef = useCallback(
    (node: HTMLDivElement | null) => {
      viewportRef.current = node;
      if (typeof ref === 'function') ref(node);
      else if (ref) ref.current = node;
    },
    [ref],
  );

  const clearHideTimer = useCallback(() => {
    if (hideTimerRef.current !== undefined) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = undefined;
    }
  }, []);

  const syncGeometry = useCallback((): ThumbGeometry => {
    const viewport = viewportRef.current;
    const thumb = thumbRef.current;
    if (!viewport) {
      return { scrollable: false, maxScroll: 0, thumbHeight: 0, maxThumbTravel: 0, thumbY: TRACK_INSET_PX };
    }
    const geo = measureThumb(viewport);
    if (thumb) {
      const nextHeight = geo.scrollable ? `${geo.thumbHeight}px` : '0px';
      const nextTransform = `translateY(${geo.scrollable ? geo.thumbY : TRACK_INSET_PX}px)`;
      if (lastThumbHeightRef.current !== nextHeight) {
        thumb.style.height = nextHeight;
        lastThumbHeightRef.current = nextHeight;
      }
      if (lastThumbTransformRef.current !== nextTransform) {
        thumb.style.transform = nextTransform;
        lastThumbTransformRef.current = nextTransform;
      }
    }
    setScrollable((prev) => (prev === geo.scrollable ? prev : geo.scrollable));
    if (!geo.scrollable) {
      clearHideTimer();
      dragSessionRef.current?.cancel();
      draggingRef.current = false;
      setDragging(false);
      setVisible(false);
    }
    return geo;
  }, [clearHideTimer]);

  const scheduleHideAfterScroll = useCallback(() => {
    clearHideTimer();
    hideTimerRef.current = window.setTimeout(() => {
      hideTimerRef.current = undefined;
      if (!hoveringRef.current && !draggingRef.current) setVisible(false);
    }, SCROLL_HIDE_MS);
  }, [clearHideTimer]);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return undefined;

    const dragSession = createDragSession();
    dragSessionRef.current = dragSession;

    let rafId = 0;
    const scheduleMeasure = () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        syncGeometry();
      });
    };

    const onScroll = () => {
      const geo = syncGeometry();
      if (!geo.scrollable) return;
      setVisible(true);
      if (!hoveringRef.current && !draggingRef.current) scheduleHideAfterScroll();
    };

    const observedChildren = new Set<Element>();
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(scheduleMeasure) : null;
    const syncObservedChildren = () => {
      if (!ro) return;
      const current = new Set(Array.from(viewport.children));
      for (const child of observedChildren) {
        if (!current.has(child)) {
          ro.unobserve(child);
          observedChildren.delete(child);
        }
      }
      for (const child of current) {
        if (!observedChildren.has(child)) {
          ro.observe(child);
          observedChildren.add(child);
        }
      }
    };
    ro?.observe(viewport);
    syncObservedChildren();

    const mo =
      typeof MutationObserver === 'function'
        ? new MutationObserver(() => {
            syncObservedChildren();
            scheduleMeasure();
          })
        : null;
    // Direct children only: ResizeObserver already watches every direct child's height changes,
    // avoiding whole-page mutation storms during chat streaming, table sorting, or hover tooltips.
    mo?.observe(viewport, { childList: true });

    viewport.addEventListener('scroll', onScroll, { passive: true });
    scheduleMeasure();

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      clearHideTimer();
      dragSession.cancel();
      dragSessionRef.current = null;
      ro?.disconnect();
      mo?.disconnect();
      viewport.removeEventListener('scroll', onScroll);
    };
  }, [syncGeometry, scheduleHideAfterScroll, clearHideTimer]);

  const handleTrackPointerEnter = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.pointerType === 'touch') return;
      hoveringRef.current = true;
      const geo = syncGeometry();
      if (!geo.scrollable) return;
      clearHideTimer();
      setVisible(true);
    },
    [syncGeometry, clearHideTimer],
  );

  const handleTrackPointerLeave = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.pointerType === 'touch') return;
      hoveringRef.current = false;
      if (draggingRef.current) return;
      clearHideTimer();
      setVisible(false);
    },
    [clearHideTimer],
  );

  const handleTrackPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.pointerType === 'touch') return;
      const viewport = viewportRef.current;
      const track = trackRef.current;
      const session = dragSessionRef.current;
      if (!viewport || !track || !session || !session.accepts(e.nativeEvent)) return;

      const geo = syncGeometry();
      if (!geo.scrollable || geo.maxThumbTravel <= 0) return;

      e.preventDefault();
      e.stopPropagation();

      const trackRect = track.getBoundingClientRect();
      // Clicking the empty track outside the thumb jumps so the thumb centers on the pointer, then drags smoothly.
      if (e.target !== thumbRef.current) {
        const clickY = e.clientY - trackRect.top - TRACK_INSET_PX;
        const ratio = Math.max(0, Math.min(1, (clickY - geo.thumbHeight / 2) / geo.maxThumbTravel));
        viewport.scrollTop = ratio * geo.maxScroll;
        syncGeometry();
      }

      const startScrollTop = viewport.scrollTop;
      const { maxScroll, maxThumbTravel } = geo;
      clearHideTimer();
      draggingRef.current = true;
      setDragging(true);
      setVisible(true);

      const applyDrag = (dy: number) => {
        viewport.scrollTop = startScrollTop + (dy / maxThumbTravel) * maxScroll;
        syncGeometry();
      };

      session.start(track, e.nativeEvent, {
        threshold: 0,
        hold: false,
        onPointer: (sample) => applyDrag(sample.dy),
        onMove: (sample) => applyDrag(sample.dy),
        onEnd: (endEvent, end) => {
          if (end.canceled && end.reason === 'escape-key') {
            viewport.scrollTop = startScrollTop;
            syncGeometry();
          }
          draggingRef.current = false;
          setDragging(false);
          const rect = track.getBoundingClientRect();
          const inside =
            rect.width > 0 &&
            rect.height > 0 &&
            endEvent.clientX >= rect.left &&
            endEvent.clientX <= rect.right &&
            endEvent.clientY >= rect.top &&
            endEvent.clientY <= rect.bottom;
          hoveringRef.current = inside;
          if (!inside) {
            clearHideTimer();
            setVisible(false);
          }
        },
      });
    },
    [syncGeometry, clearHideTimer],
  );

  return (
    <div data-sdk-pattern={PAGE_SCROLLER_PATTERN} className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
      <div ref={setViewportRef} {...props} data-sdk-part="page-scroller-viewport" data-acc-zoom-scroller="" className={ACC_PAGE_SCROLLER} />
      <div
        ref={trackRef}
        aria-hidden="true"
        data-sdk-part="page-scroller-scrollbar"
        data-acc-page-scrollbar=""
        data-scrollable={scrollable ? 'true' : 'false'}
        data-visible={visible ? 'true' : 'false'}
        data-dragging={dragging ? 'true' : undefined}
        onPointerEnter={handleTrackPointerEnter}
        onPointerLeave={handleTrackPointerLeave}
        onPointerDown={handleTrackPointerDown}
        className={cn(
          'group/page-scrollbar absolute inset-y-0 end-0 z-10 w-4 cursor-default select-none touch-none transition-opacity ease-standard motion-reduce:transition-none',
          scrollable ? 'pointer-events-auto' : 'pointer-events-none hidden',
          visible ? 'opacity-100 duration-short3' : 'opacity-0 duration-medium2',
        )}
      >
        <div
          ref={thumbRef}
          data-sdk-part="page-scroller-thumb"
          data-acc-page-scrollbar-thumb=""
          className={cn(
            'absolute end-1 top-0 w-1.5 rounded-full bg-ui-on-surface-variant transition-opacity duration-short3 ease-standard motion-reduce:transition-none',
            dragging ? 'opacity-90' : 'opacity-50 group-hover/page-scrollbar:opacity-80',
          )}
        />
      </div>
    </div>
  );
});
PageScroller.displayName = 'PageScroller';
