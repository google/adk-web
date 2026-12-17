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

import React, { useState, useEffect, useRef, useCallback, useImperativeHandle } from 'react';
import { TOOLTIP_JUMP_TO_BOTTOM } from '../../copy.ts';
import { Icon } from '../../styles/Icons.tsx';
import { Tooltip } from '../tooltip/Tooltip.tsx';
import { duration, easing } from '../../styles/motion-gm3';

const cn = (...classes: (string | undefined | null | false)[]) => classes.filter(Boolean).join(' ');

export interface ScrollbarRef {
  scrollTo: (options: ScrollToOptions) => void;
  scrollToBottom: () => void;
  readonly element: HTMLDivElement | null;
}

interface ScrollbarProps extends React.HTMLAttributes<HTMLDivElement> {
  children: React.ReactNode;
  orientation?: 'vertical' | 'horizontal';
  onScroll?: (event: React.UIEvent<HTMLDivElement>) => void;
  hideScrollbar?: boolean;
  /**
   * Auto-hide behavior of the thumb. Defaults to `true` — the thumb is an
   * overlay that only appears while the user actively scrolls and fades out
   * ~1.5s after scrolling stops (good for chat/content surfaces).
   *
   * Set to `false` for a persistent scrollbar: the thumb is shown whenever the
   * content overflows and hidden whenever it fits — i.e. scrollable ⟺ visible
   * thumb. Use this where resizing alone (no scroll event) must reveal the
   * scrollbar, such as the nav rail. */
  autoHide?: boolean;
  /**
   * When `true`, the thumb also appears while the pointer is anywhere over the
   * scroll container (not just while scrolling), and fades out ~1.5s after the
   * pointer leaves and scrolling stops. Combine with the default
   * `autoHide` to get "visible while the user is interacting (hover or scroll),
   * faded away otherwise" — e.g. the nav rail. */
  revealOnHover?: boolean;
  /** Show a floating "Jump to bottom" button when the user scrolls away from the bottom. */
  showJumpToBottom?: boolean;
  /**
   * Overflow (px) that must be EXCEEDED before the content counts as scrollable.
   * Defaults to 0 (any overflow shows the thumb). Set a small value to suppress a
   * near-miss / phantom scrollbar when content overflows by only a few pixels
   * (e.g. into a container's bottom padding) — the thumb then appears only once
   * the overflow is genuinely meaningful. Keep it ≤ the container's trailing
   * padding so real content is never hidden. */
  overflowTolerance?: number;
  /**
   * Inset (px) of the scrollbar track from the start/end edges along its axis.
   * Defaults to 0 — an edge-to-edge track that starts at the leftmost/topmost
   * edge of the scrollable area and ends at the rightmost/bottommost edge. Pass
   * a positive value to inset the track from both ends. */
  trackInset?: number;
}

/** Threshold in px — button appears when scrolled this far from the bottom. */
const JUMP_TO_BOTTOM_THRESHOLD = 80;

export const Scrollbar = React.forwardRef<ScrollbarRef, ScrollbarProps>(
  ({ children, className, orientation = 'vertical', onScroll, hideScrollbar, autoHide = true, revealOnHover = false, showJumpToBottom, trackInset = 0, overflowTolerance = 0, onMouseEnter, onMouseLeave, ...props }, ref) => {
    const contentRef = useRef<HTMLDivElement>(null);
    const hitAreaRef = useRef<HTMLDivElement>(null);
    const scrollTimeoutRef = useRef<number | undefined>(undefined);
    const isInitialMount = useRef(true);
    const ignoreScrollEvents = useRef(false);
    const ignoreScrollTimeout = useRef<number | undefined>(undefined);

    const [isDragging, setIsDragging] = useState(false);
    const [isVisible, setIsVisible] = useState(false);
    /** True when the scroll position is near the bottom (within threshold). */
    const [isNearBottom, setIsNearBottom] = useState(true);
    /** True when the content overflows and is scrollable. */
    const [hasScrollableContent, setHasScrollableContent] = useState(false);
    
    const isVertical = orientation === 'vertical';

    useImperativeHandle(ref, () => ({
      get element() {
        return contentRef.current;
      },
      scrollTo: (options: ScrollToOptions) => {
        if (contentRef.current) {
          ignoreScrollEvents.current = true;
          contentRef.current.scrollTo(options);
          clearTimeout(ignoreScrollTimeout.current);
          ignoreScrollTimeout.current = window.setTimeout(() => {
            ignoreScrollEvents.current = false;
          }, 150);
        }
      },
      scrollToBottom: () => {
        if (contentRef.current) {
          ignoreScrollEvents.current = true;
          contentRef.current.scrollTop = contentRef.current.scrollHeight;
          setIsNearBottom(true);
          clearTimeout(ignoreScrollTimeout.current);
          ignoreScrollTimeout.current = window.setTimeout(() => {
            ignoreScrollEvents.current = false;
          }, 150);
        }
      }
    }), []);

    const updateScrollbar = useCallback(() => {
        if (!contentRef.current || !hitAreaRef.current) return false;

        const {
            scrollTop, scrollHeight, clientHeight,
            scrollLeft, scrollWidth, clientWidth
        } = contentRef.current;
        
        const hitAreaEl = hitAreaRef.current;
        let hasScroll: boolean;
        
        // Inset of the track from the ends along its axis. Defaults to 0
        // (edge-to-edge: thumb reaches both extremes of the scrollable area).
        const PADDING = trackInset;

        if (isVertical) {
            hasScroll = scrollHeight > clientHeight + overflowTolerance;
            if (hasScroll) {
              const thumbHeight = Math.max((clientHeight / scrollHeight) * clientHeight, 20);
              const hitAreaHeight = thumbHeight + PADDING * 2;
              const scrollableDist = clientHeight - hitAreaHeight;
              const scrollRatio = scrollHeight > clientHeight ? scrollTop / (scrollHeight - clientHeight) : 0;
              const hitAreaY = scrollRatio * scrollableDist;

              hitAreaEl.style.height = `${hitAreaHeight}px`;
              hitAreaEl.style.transform = `translateY(${hitAreaY}px)`;
            }
            // Update jump-to-bottom state
            const distFromBottom = scrollHeight - clientHeight - scrollTop;
            setIsNearBottom(distFromBottom <= JUMP_TO_BOTTOM_THRESHOLD);
            setHasScrollableContent(hasScroll);
        } else {
            hasScroll = scrollWidth > clientWidth + overflowTolerance;
            if (hasScroll) {
              const thumbWidth = Math.max((clientWidth / scrollWidth) * clientWidth, 20);
              const hitAreaWidth = thumbWidth + PADDING * 2;
              const scrollableDist = clientWidth - hitAreaWidth;
              const scrollRatio = scrollWidth > clientWidth ? scrollLeft / (scrollWidth - clientWidth) : 0;
              const hitAreaX = scrollRatio * scrollableDist;

              hitAreaEl.style.width = `${hitAreaWidth}px`;
              hitAreaEl.style.transform = `translateX(${hitAreaX}px)`;
            }
            setHasScrollableContent(hasScroll);
        }
        
        hitAreaEl.style.display = hasScroll ? 'flex' : 'none';
        return hasScroll;
    }, [isVertical, trackInset, overflowTolerance]);

    const showAndSetHideTimer = useCallback(() => {
        if (!updateScrollbar()) return;

        if (isInitialMount.current) return;

        setIsVisible(true);
        clearTimeout(scrollTimeoutRef.current);

        scrollTimeoutRef.current = window.setTimeout(() => {
            if (!isDragging) {
              setIsVisible(false);
            }
        }, 1500);
    }, [isDragging, updateScrollbar]);

    const handleResize = useCallback(() => {
        updateScrollbar();
    }, [updateScrollbar]);

    const handleScroll = useCallback((e: React.UIEvent<HTMLDivElement>) => {
        if (ignoreScrollEvents.current) {
            return;
        }
        showAndSetHideTimer();
      onScroll?.(e);
    }, [showAndSetHideTimer, onScroll]);

    useEffect(() => {
        const handleMouseMove = (e: MouseEvent) => {
            if (!isDragging || !contentRef.current) return;
            e.preventDefault();
            const contentEl = contentRef.current;
            if (isVertical) {
                const scrollRatio = contentEl.scrollHeight / contentEl.clientHeight;
                contentEl.scrollTop += e.movementY * scrollRatio;
            } else {
                const scrollRatio = contentEl.scrollWidth / contentEl.clientWidth;
                contentEl.scrollLeft += e.movementX * scrollRatio;
            }
        };
        const handleMouseUp = () => {
            if (isDragging) {
              setIsDragging(false);
              // When dragging stops, restart the hide timer.
              showAndSetHideTimer();
            }
        };

        document.addEventListener('mousemove', handleMouseMove);
        document.addEventListener('mouseup', handleMouseUp);
        return () => {
            document.removeEventListener('mousemove', handleMouseMove);
            document.removeEventListener('mouseup', handleMouseUp);
        };
    }, [isDragging, isVertical, showAndSetHideTimer]);

    useEffect(() => {
        const contentEl = contentRef.current;
        if (contentEl) {
            const resizeObserver = new ResizeObserver(handleResize);
            resizeObserver.observe(contentEl);
            Array.from(contentEl.children).forEach((child) => resizeObserver.observe(child as Element));

            // A ResizeObserver on the viewport + its direct child only catches size
            // changes of those elements. When overflow changes because a DEEP
            // descendant is added/removed (e.g. expanding/collapsing a nav section,
            // or lazy-loaded rows) the direct-child resize notification can be
            // coalesced/missed, leaving the thumb's visibility stale — the thumb
            // wouldn't appear even though the content now overflows. A
            // MutationObserver over the subtree guarantees we re-measure on any
            // content change, regardless of nesting depth. We defer to rAF so the
            // measurement runs after layout has settled.
            let rafId = 0;
            const scheduleMeasure = () => {
                cancelAnimationFrame(rafId);
                rafId = requestAnimationFrame(() => updateScrollbar());
            };
            const mutationObserver = new MutationObserver(scheduleMeasure);
            mutationObserver.observe(contentEl, { childList: true, subtree: true });

          contentEl.addEventListener('scroll', handleScroll as any, { passive: true });
            updateScrollbar();

            const timer = setTimeout(() => { isInitialMount.current = false; }, 500);

            return () => {
                resizeObserver.disconnect();
                mutationObserver.disconnect();
                cancelAnimationFrame(rafId);
                if (contentEl) {
                  contentEl.removeEventListener('scroll', handleScroll as any);
                }
                clearTimeout(scrollTimeoutRef.current);
                clearTimeout(timer);
            };
        }
    }, [handleScroll, updateScrollbar, handleResize]);
    
    const handleThumbMouseDown = (e: React.MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDragging(true);
        clearTimeout(scrollTimeoutRef.current);
        setIsVisible(true);
    };
    
    const handleThumbMouseEnter = () => {
        // Keep scrollbar visible while hovered over the thumb
        clearTimeout(scrollTimeoutRef.current);
    };

    const handleThumbMouseLeave = () => {
        // When mouse leaves thumb, restart hide timer (if not dragging)
        if (!isDragging) {
            showAndSetHideTimer();
        }
    };

    // Reveal-on-hover: when enabled, hovering anywhere over the scroll container
    // shows the thumb (in addition to scrolling) and keeps it visible until the
    // pointer leaves, then it fades on the shared 1.5s hide timer.
    const handleContainerMouseEnter = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
        if (revealOnHover && updateScrollbar() && !isInitialMount.current) {
            setIsVisible(true);
            clearTimeout(scrollTimeoutRef.current);
        }
        onMouseEnter?.(e);
    }, [revealOnHover, updateScrollbar, onMouseEnter]);

    const handleContainerMouseLeave = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
        if (revealOnHover && !isDragging) {
            showAndSetHideTimer();
        }
        onMouseLeave?.(e);
    }, [revealOnHover, isDragging, showAndSetHideTimer, onMouseLeave]);

    const handleJumpToBottom = useCallback(() => {
        if (contentRef.current) {
            contentRef.current.scrollTo({
                top: contentRef.current.scrollHeight,
                behavior: 'smooth',
            });
            setIsNearBottom(true);
        }
    }, []);

    const showButton = showJumpToBottom && isVertical && !isNearBottom && hasScrollableContent;

    return (
        <div
        className={cn("relative overflow-hidden flex", isVertical ? 'flex-col' : 'flex-row', className)}
            onMouseEnter={handleContainerMouseEnter}
            onMouseLeave={handleContainerMouseLeave}
            {...props}
        >
            <div
                ref={contentRef}
          tabIndex={-1}
                className={cn(
                  'custom-scrollbar-content relative z-0 flex-1 outline-none',
                    isVertical ? 'overflow-y-auto min-h-0 flex flex-col' : 'overflow-x-auto min-w-0 h-full flex flex-col'
                )}
            >
                {children}
            </div>
            
            {!hideScrollbar && (
              <div
                ref={hitAreaRef}
                onMouseDown={handleThumbMouseDown}
                onMouseEnter={handleThumbMouseEnter}
                onMouseLeave={handleThumbMouseLeave}
                className={cn(
                    'group absolute z-10 cursor-pointer flex',
                    'transition-opacity duration-150',
                  // Persistent mode (autoHide=false): show the thumb whenever the
                  // content overflows, so resizing alone reveals it. Otherwise it
                  // only shows transiently while scrolling (isVisible).
                  (isVisible || (!autoHide && hasScrollableContent)) ? 'opacity-100' : 'opacity-0 pointer-events-none',
                    isVertical
                      ? 'right-[2px] top-0 w-[8px] flex-col items-center z-20'
                      : 'bottom-[2px] left-0 h-[8px] flex-row items-center z-20'
                )}
                style={isVertical
                    ? { paddingTop: trackInset, paddingBottom: trackInset }
                    : { paddingLeft: trackInset, paddingRight: trackInset }}
              >
                  <div
                      className={cn(
                          'rounded-full transition-colors duration-150',
                           'bg-ui-on-surface-low group-hover:bg-on-surface/[0.3]',
                          isDragging && '!bg-on-surface/[0.3]',
                          isVertical
                              ? 'w-[8px] h-full'
                              : 'h-[8px] w-full'
                      )}
                  />
              </div>
            )}

            {/* Jump to Bottom FAB: icon-only, so it names itself in the kit tooltip, never a native `title`. */}
            {showJumpToBottom && isVertical && (
                <Tooltip content={TOOLTIP_JUMP_TO_BOTTOM} disabled={!showButton}>
                <button
                    type="button"
                    onClick={handleJumpToBottom}
                    aria-label={TOOLTIP_JUMP_TO_BOTTOM}
                    className={cn(
                        'absolute z-20 left-1/2 bottom-4',
                        'flex items-center justify-center',
                        'w-10 h-10 rounded-full',
                        'bg-surface-container-high hover:bg-surface-container-highest',
                        'shadow-ui-1',
                        'text-on-surface-variant',
                        'cursor-pointer border-0 outline-none',
                        'focus-visible:ring-2 focus-visible:ring-primary',
                    )}
                    style={{
                        transform: showButton
                            ? 'translateX(-50%) translateY(0)'
                            : 'translateX(-50%) translateY(8px)',
                        opacity: showButton ? 1 : 0,
                        pointerEvents: showButton ? 'auto' : 'none',
                        transition: `opacity ${duration.short4}ms ${easing.standard}, transform ${duration.short4}ms ${easing.standard}, box-shadow ${duration.short4}ms ${easing.standard}`,
                    }}
                >
                    <Icon size="medium">arrow_downward</Icon>
                </button>
                </Tooltip>
            )}
        </div>
    );
  }
);
Scrollbar.displayName = 'Scrollbar';
