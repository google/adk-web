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

import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { bindLayer } from '../../sdk/core/popups/bindLayer.ts';
import { isComposing } from '../../sdk/core/kernel/events.ts';
import { cancelPendingOpen, isHoverQuiet, onScrollAway, openWhenPointerMoves } from './hoverQuiet.ts';
import {
  TOOLTIP_EASING,
  TOOLTIP_EXIT_MS,
  TOOLTIP_RICH_GRACE_MS,
  TOOLTIP_TRAVEL_MS,
  claimTooltip,
  coolTooltip,
  forgetTooltip,
  isTooltipWarm,
  prefersReducedMotion,
  releaseTooltip,
  travelOffset,
  type TipRect,
} from './tooltipWarmth.ts';

const DRAG_LOCK_SELECTOR = '[data-home-dragging], [data-acc-dragging], [inert]';

/**
 * Optional warm hand-off travel (FLIP) for a tooltip popup when `TOOLTIP_TRAVEL_MS > 0`.
 * With `TOOLTIP_TRAVEL_MS = 0`, plain tooltips open crisply in place.
 */
export function useTooltipTravel(
  ref: React.RefObject<HTMLElement | null>,
  placed: boolean,
  travelFrom: TipRect | null,
) {
  const travelled = useRef(false);
  useLayoutEffect(() => {
    const node = ref.current;
    if (!placed || travelled.current || !node) return;
    travelled.current = true;
    if (TOOLTIP_TRAVEL_MS <= 0 || prefersReducedMotion()) return;
    const offset = travelOffset(travelFrom, node.getBoundingClientRect());
    if (!offset) return;
    node.style.setProperty('--tt-travel', '0ms');
    node.style.transform = `translate(${offset.dx}px, ${offset.dy}px)`;
    void node.offsetWidth;
    node.style.setProperty('--tt-travel', `${TOOLTIP_TRAVEL_MS}ms`);
    node.style.transform = '';
  }, [ref, placed, travelFrom]);
}

/** Popup motion style; with `TOOLTIP_EXIT_MS = 0`, tooltips vanish in the same frame without fading. */
export function tooltipMotionStyle(closing: boolean): React.CSSProperties {
  if (TOOLTIP_TRAVEL_MS <= 0 && (!closing || TOOLTIP_EXIT_MS <= 0)) {
    return closing ? { opacity: 0, visibility: 'hidden' } : {};
  }
  const fade = `${closing ? TOOLTIP_EXIT_MS : 0}ms ${TOOLTIP_EASING}`;
  return {
    ...(closing && { opacity: 0, scale: '0.99' }),
    transition: `transform var(--tt-travel, 0ms) ${TOOLTIP_EASING}, opacity ${fade}, scale ${fade}`,
  };
}

export interface PointerArrival {
  x: number;
  y: number;
  buttons?: number;
}

interface Options {
  /** DOM id of the popup, used to measure or hide it in the causal frame. */
  tooltipId: string;
  disabled: boolean;
  /** False for a controlled tooltip: hover/focus don't drive it. */
  enabled: boolean;
  enterDelay: number;
  /** Whether this tip travels in from its predecessor. */
  travels: boolean;
  /** True only for interactive rich tooltips where the pointer may cross onto the popup. */
  interactive?: boolean;
  /** Current anchor element, used to verify pointer containment and layout liveness while open. */
  anchorEl?: HTMLElement | null;
}

/**
 * Hover/focus open-close state for one uncontrolled `Tooltip`, joined to `tooltipWarmth.ts`:
 * - Opening claims the global slot (`claimTooltip`), sweeping any other open tooltip in the same event.
 * - Plain hover tooltips (`!interactive`) dismiss in the exact frame the pointer leaves, presses down,
 *   starts dragging (`buttons !== 0`), scrolls, resizes, or when the anchor moves/disables/loses pointer-events,
 *   with zero grace delay and zero exit fade.
 * - Tracks open state synchronously via `openSourceRef` so rapid same-tick `mouseenter` + `mouseleave` bursts
 *   can never strand a zombie tooltip.
 */
export function useTooltipHandoff({
  tooltipId,
  disabled,
  enabled,
  enterDelay,
  travels,
  interactive = false,
  anchorEl = null,
}: Options) {
  const [isOpen, setIsOpen] = useState(false);
  const [closing, setClosing] = useState(false);
  const [travelFrom, setTravelFrom] = useState<TipRect | null>(null);
  const timerRef = useRef<number | null>(null);
  const tokenRef = useRef(Symbol('tooltip'));
  const openSourceRef = useRef<'closed' | 'pointer' | 'focus'>('closed');
  const lastPointerRef = useRef<{ x: number; y: number } | null>(null);

  if ((disabled || !enabled) && (isOpen || closing)) {
    setIsOpen(false);
    setClosing(false);
  }

  const shownOpen = isOpen && !disabled && enabled;

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const hidePopupDom = useCallback(() => {
    const popup = document.getElementById(tooltipId);
    if (popup) popup.style.visibility = 'hidden';
  }, [tooltipId]);

  // Dismiss immediately in the causal frame: hide DOM node synchronously, drop registry slot, and unmount.
  const dismissNow = useCallback(() => {
    clearTimer();
    openSourceRef.current = 'closed';
    lastPointerRef.current = null;
    hidePopupDom();
    forgetTooltip(tokenRef.current);
    setIsOpen(false);
    setClosing(false);
  }, [clearTimer, hidePopupDom]);

  const measurePopup = useCallback((): TipRect | null => {
    const node = document.getElementById(tooltipId);
    if (!node) return null;
    const r = node.getBoundingClientRect();
    return { left: r.left, top: r.top, width: r.width, height: r.height };
  }, [tooltipId]);

  const show = useCallback(
    (source: 'pointer' | 'focus') => {
      const from = claimTooltip(tokenRef.current, dismissNow, measurePopup, anchorEl);
      openSourceRef.current = source;
      setTravelFrom(travels && TOOLTIP_TRAVEL_MS > 0 ? from : null);
      setClosing(false);
      setIsOpen(true);
    },
    [dismissNow, measurePopup, travels, anchorEl],
  );

  useEffect(() => {
    if (!disabled && enabled) return;
    clearTimer();
    openSourceRef.current = 'closed';
    lastPointerRef.current = null;
    hidePopupDom();
    releaseTooltip(tokenRef.current);
    forgetTooltip(tokenRef.current);
  }, [disabled, enabled, clearTimer, hidePopupDom]);

  useEffect(() => {
    const token = tokenRef.current;
    return () => {
      clearTimer();
      openSourceRef.current = 'closed';
      releaseTooltip(token);
      forgetTooltip(token);
    };
  }, [clearTimer]);

  const scheduleShow = useCallback(
    (source: 'pointer' | 'focus', el?: Element) => {
      if (disabled || !enabled) return;
      if (el && el.closest(DRAG_LOCK_SELECTOR)) return;
      clearTimer();
      if (enterDelay <= 0 || isTooltipWarm()) show(source);
      else timerRef.current = window.setTimeout(() => show(source), enterDelay);
    },
    [disabled, enabled, enterDelay, clearTimer, show],
  );

  /** `el`: the pointer arrived on this anchor (keyboard focus passes none and never waits on a scroll). */
  const handleOpen = useCallback(
    (el?: Element, arrival?: PointerArrival) => {
      if (disabled || !enabled) return;
      // Never open a hover tooltip while a pointer button is held down (dragging) or inside a drag-locked subtree.
      if (arrival?.buttons) return;
      if (el && el.closest(DRAG_LOCK_SELECTOR)) return;
      clearTimer();
      const source: 'pointer' | 'focus' = el ? 'pointer' : 'focus';
      if (arrival && Number.isFinite(arrival.x) && Number.isFinite(arrival.y)) {
        lastPointerRef.current = { x: arrival.x, y: arrival.y };
      } else if (!el) {
        lastPointerRef.current = null;
      }
      if (el && isHoverQuiet()) {
        openWhenPointerMoves(el, () => scheduleShow('pointer', el));
        return;
      }
      scheduleShow(source, el);
    },
    [disabled, enabled, clearTimer, scheduleShow],
  );

  /** `el`: the pointer left this anchor (or focus blurred / pointer pressed). Plain tooltips close in 0ms. */
  const handleClose = useCallback(
    (el?: Element, immediate = false) => {
      if (!enabled) return;
      clearTimer();
      if (el) cancelPendingOpen(el);
      if (openSourceRef.current === 'closed') return;
      if (!interactive || immediate) {
        releaseTooltip(tokenRef.current);
        dismissNow();
        return;
      }
      timerRef.current = window.setTimeout(() => {
        releaseTooltip(tokenRef.current);
        if (TOOLTIP_EXIT_MS <= 0 || prefersReducedMotion()) {
          dismissNow();
          return;
        }
        setClosing(true);
        timerRef.current = window.setTimeout(dismissNow, TOOLTIP_EXIT_MS);
      }, TOOLTIP_RICH_GRACE_MS);
    },
    [enabled, interactive, clearTimer, dismissNow],
  );

  // Live dismissal watchdog while open: catches outside pointermove, drag/press (`buttons !== 0` or `pointerdown`),
  // pointer capture, `pointer-events: none`, anchor displacement (accordion fold/reorder), scroll, wheel, resize, and Escape.
  useEffect(() => {
    if (!shownOpen) return undefined;

    const closeImmediate = (cool = false) => {
      hidePopupDom();
      releaseTooltip(tokenRef.current);
      if (cool) coolTooltip();
      dismissNow();
    };

    const unsubScroll = onScrollAway((target) => {
      const popup = document.getElementById(tooltipId);
      if (target instanceof Node && popup?.contains(target)) return;
      closeImmediate(true);
    });

    const onPointerDown = (e: PointerEvent) => {
      const popup = document.getElementById(tooltipId);
      if (interactive && e.target instanceof Node && popup?.contains(e.target)) return;
      closeImmediate(false);
    };

    const onFocusIn = (e: FocusEvent) => {
      if (openSourceRef.current !== 'pointer') return;
      const target = e.target;
      if (!(target instanceof Node)) return;
      if (anchorEl?.contains(target)) return;
      const popup = document.getElementById(tooltipId);
      if (popup?.contains(target)) return;
      closeImmediate(false);
    };

    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      if (e.buttons !== 0) {
        closeImmediate(false);
        return;
      }
      if (openSourceRef.current !== 'pointer') return;
      lastPointerRef.current = { x: e.clientX, y: e.clientY };
      if (!anchorEl || !anchorEl.isConnected || anchorEl.closest(DRAG_LOCK_SELECTOR)) {
        closeImmediate(false);
        return;
      }
      const cs = window.getComputedStyle(anchorEl);
      if (cs.pointerEvents === 'none' || cs.visibility === 'hidden' || cs.display === 'none') {
        closeImmediate(false);
        return;
      }
      const popup = document.getElementById(tooltipId);
      if (interactive && e.target instanceof Node && popup?.contains(e.target)) return;

      const r = anchorEl.getBoundingClientRect();
      const hasBox = r.width > 0 && r.height > 0;
      const inBox =
        hasBox &&
        e.clientX >= r.left - 1 &&
        e.clientX <= r.right + 1 &&
        e.clientY >= r.top - 1 &&
        e.clientY <= r.bottom + 1;
      const inTarget = e.target instanceof Node && anchorEl.contains(e.target);
      const captured = Boolean(anchorEl.hasPointerCapture?.(e.pointerId));
      const stillInside = captured ? inBox : inTarget;

      if (!stillInside) {
        if (interactive) handleClose(anchorEl, false);
        else closeImmediate(false);
      }
    };

    // Escape closes the tip first, and only the tip: it is a non-modal layer on the SDK's one layer stack, on top of a
    // dialog, sheet or menu it shows in, so the next Escape closes that. The layer holds the tip alone, never its trigger, so a press on the
    // trigger still reaches the layers beneath (a popover it closes); presses are the tip's own (`onPointerDown`).
    const popupEl = document.getElementById(tooltipId);
    const unbindLayer = popupEl
      ? bindLayer(popupEl, {
          closeOnOutsidePress: false,
          // Nested under the layer its anchor sits in: inside a dialog or sheet the tip is the modal's own, so focus on
          // an action in a rich tip stays (review wave4-xfamily XJ-02). Presses on the anchor stay outside the layer.
          anchor: () => anchorEl,
          onDismiss: (reason) => {
            if (reason === 'escape-key') closeImmediate(false);
          },
        })
      : null;
    // No popup element to bind (not rendered yet): Escape on the window, never one an input method composes or one a
    // layer already took.
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented && !isComposing(e)) closeImmediate(false);
    };

    const onWindowGone = () => closeImmediate(true);

    let rafId: number | null = null;
    const startRect = anchorEl ? anchorEl.getBoundingClientRect() : null;
    const hadBox = !!startRect && startRect.width > 0 && startRect.height > 0;
    if (hadBox && startRect && openSourceRef.current === 'pointer') {
      const checkAnchor = () => {
        if (!anchorEl || !anchorEl.isConnected || anchorEl.closest(DRAG_LOCK_SELECTOR)) {
          closeImmediate(false);
          return;
        }
        const cs = window.getComputedStyle(anchorEl);
        if (cs.pointerEvents === 'none' || cs.visibility === 'hidden' || cs.display === 'none') {
          closeImmediate(false);
          return;
        }
        const r = anchorEl.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) {
          closeImmediate(false);
          return;
        }
        const moved = Math.abs(r.left - startRect.left) > 2 || Math.abs(r.top - startRect.top) > 2;
        const pt = lastPointerRef.current;
        if (
          moved &&
          pt &&
          (pt.x < r.left - 2 || pt.x > r.right + 2 || pt.y < r.top - 2 || pt.y > r.bottom + 2)
        ) {
          closeImmediate(false);
          return;
        }
        rafId = window.requestAnimationFrame(checkAnchor);
      };
      rafId = window.requestAnimationFrame(checkAnchor);
    }

    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('focusin', onFocusIn, true);
    window.addEventListener('pointermove', onPointerMove, { capture: true, passive: true });
    window.addEventListener('dragstart', onWindowGone, true);
    window.addEventListener('wheel', onWindowGone, { capture: true, passive: true });
    window.addEventListener('resize', onWindowGone);
    window.addEventListener('blur', onWindowGone);
    if (!unbindLayer) window.addEventListener('keydown', onKeyDown);
    return () => {
      unbindLayer?.();
      unsubScroll();
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('focusin', onFocusIn, true);
      window.removeEventListener('pointermove', onPointerMove, true);
      window.removeEventListener('dragstart', onWindowGone, true);
      window.removeEventListener('wheel', onWindowGone, true);
      window.removeEventListener('resize', onWindowGone);
      window.removeEventListener('blur', onWindowGone);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [shownOpen, anchorEl, interactive, tooltipId, hidePopupDom, dismissNow, handleClose]);

  // The pointer reached the (rich, hoverable) popup: stay open.
  const cancelClose = useCallback(() => {
    clearTimer();
    if (closing) show('pointer');
  }, [clearTimer, closing, show]);

  return { isOpen: shownOpen, closing, travelFrom, handleOpen, handleClose, cancelClose };
}
