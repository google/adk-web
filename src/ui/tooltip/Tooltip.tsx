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

import React, { useState, useEffect, useRef, useLayoutEffect, useId, useCallback, useContext } from 'react';
import ReactDOM from 'react-dom';

import { ThemeContext } from '../../contexts/ThemeContext.tsx';
import { isFocusFromKeyboard, isFocusRestoring, trackInput } from '../../sdk/core/kernel/inputSource.ts';
import { onScrollAway } from './hoverQuiet.ts';
import { claimTooltip, forgetTooltip, type TipRect } from './tooltipWarmth.ts';
import { tooltipMotionStyle, useTooltipHandoff, useTooltipTravel } from './useTooltipHandoff.ts';

const cn = (...classes: (string | undefined | null | false)[]) => classes.filter(Boolean).join(' ');

// --- Constants from Material Spec ---
const ENTER_DELAY = 0; // ms
const VIEWPORT_MARGIN = 8; // px
const TOOLTIP_GAP = 6; // px, space between anchor and tooltip

type TooltipPlacement = 'top' | 'bottom' | 'left' | 'right';
// Horizontal alignment for 'top'/'bottom' placements:
// - 'center' (default): tooltip is centered on the anchor (legacy behavior).
// - 'start': tooltip's leading (left) edge lines up with the anchor's leading
//   edge — e.g. a chip's rich detail popup should hang directly below/above
//   the chip it points at, not float centered over a much wider card. Flips
//   to trailing (right) edge alignment automatically when there isn't enough
//   room on the right, and the arrow + squared corner follow the flip.
type TooltipAlign = 'center' | 'start';

const clampToViewport = (pos: number, size: number, viewport: number): number =>
  Math.max(VIEWPORT_MARGIN, Math.min(pos, viewport - size - VIEWPORT_MARGIN));

// --- TooltipPopup (Internal Component) ---
interface TooltipPopupProps {
  anchorEl: HTMLElement;
  onClose: () => void;
  onMouseEnter: () => void;
  onMouseLeave: () => void;
  content: React.ReactNode;
  title?: React.ReactNode;
  actions?: React.ReactNode;
  isRich: boolean;
  className?: string;
  id: string;
  placement?: TooltipPlacement;
  align?: TooltipAlign;
  theme?: 'light' | 'dark';
  showArrow?: boolean;
  followCursor?: boolean;
  cursorPos?: { x: number; y: number } | null;
  /** Where the previous tip was displayed; the popup travels from there (warm hand-off). */
  travelFrom?: TipRect | null;
  /** Fading out; unmounted by the parent once the exit finishes. */
  closing?: boolean;
}

const TooltipPopup: React.FC<TooltipPopupProps> = ({
  anchorEl,
  content,
  title,
  actions,
  isRich,
  className,
  id,
  onMouseEnter,
  onMouseLeave,
  placement,
  align = 'center',
  theme,
  showArrow = true,
  followCursor = false,
  cursorPos,
  travelFrom = null,
  closing = false,
}) => {
  // Plain tooltips read CSS tokens directly; `ThemeContext` is only needed for rich/themed overrides, so a kit
  // overlay or control with a tooltip works even when rendered outside `ThemeProvider`.
  const themeCtx = useContext(ThemeContext);
  const themeKey = themeCtx?.themeKey ?? 'ge';
  const mode = themeCtx?.mode ?? 'light';
  const themes = themeCtx?.themes;
  const tooltipRef = useRef<HTMLDivElement>(null);
  const [dynamicStyles, setDynamicStyles] = useState<React.CSSProperties>({
      visibility: 'hidden',
      opacity: 0,
  });
  // Which edge the tooltip actually ended up aligned to, for 'top'/'bottom'
  // placements with align='start' — drives which corner gets squared off and
  // which side the pointer arrow sits on. Irrelevant (stays 'center') for the
  // default centered alignment and for 'left'/'right' placements.
  const [resolvedAlign, setResolvedAlign] = useState<'start' | 'end' | 'center'>('center');

  const hexToRgb = (hex: string): string | null => {
    if (!hex || !hex.startsWith('#') || hex.length !== 7) return null;
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    return isNaN(r) || isNaN(g) || isNaN(b) ? null : `${r}, ${g}, ${b}`;
  };

  const computeAndSetPosition = useCallback(() => {
        if (!anchorEl || !tooltipRef.current) return;

        const tooltipNode = tooltipRef.current;
        const tooltipRect = tooltipNode.getBoundingClientRect();
        const docEl = document.documentElement;
        const vpWidth = docEl.clientWidth > 0 ? Math.min(window.innerWidth, docEl.clientWidth) : window.innerWidth;
        const vpHeight = docEl.clientHeight > 0 ? Math.min(window.innerHeight, docEl.clientHeight) : window.innerHeight;

        // Follow-cursor mode: 12px over the pointer, centered on it, or with `align="start"` its start edge on the
        // pointer, ending on the pointer instead where the window's right margin would cut it.
        if (followCursor && cursorPos) {
          const GAP = 12;
          let top = cursorPos.y - tooltipRect.height - GAP;
          let left = align === 'start' ? cursorPos.x : cursorPos.x - tooltipRect.width / 2;
          if (align === 'start' && left + tooltipRect.width > vpWidth - VIEWPORT_MARGIN) left = cursorPos.x - tooltipRect.width;
          if (top < VIEWPORT_MARGIN) top = cursorPos.y + GAP;
          top = clampToViewport(top, tooltipRect.height, vpHeight);
          left = clampToViewport(left, tooltipRect.width, vpWidth);
          setDynamicStyles({ top, left, visibility: 'visible', opacity: 1 });
          return;
        }

        const anchorRect = anchorEl.getBoundingClientRect();

        let top: number;
        let left: number;
        if (placement === 'right') {
            left = anchorRect.right + TOOLTIP_GAP;
            if (left + tooltipRect.width > vpWidth - VIEWPORT_MARGIN) {
                left = anchorRect.left - tooltipRect.width - TOOLTIP_GAP;
            }
            left = clampToViewport(left, tooltipRect.width, vpWidth);
            top = clampToViewport(anchorRect.top + anchorRect.height / 2 - tooltipRect.height / 2, tooltipRect.height, vpHeight);
        } else if (placement === 'left') {
            left = anchorRect.left - tooltipRect.width - TOOLTIP_GAP;
            if (left < VIEWPORT_MARGIN) {
                left = anchorRect.right + TOOLTIP_GAP;
            }
            left = clampToViewport(left, tooltipRect.width, vpWidth);
            // Top-align the tooltip with the anchor so the top pointer lines up
            // with the clicked row.
            top = clampToViewport(anchorRect.top, tooltipRect.height, vpHeight);
        } else if (placement === 'top') {
            top = anchorRect.top - tooltipRect.height - TOOLTIP_GAP;
            if (top < VIEWPORT_MARGIN) {
                top = anchorRect.bottom + TOOLTIP_GAP;
            }
            top = clampToViewport(top, tooltipRect.height, vpHeight);
            if (align === 'start') {
                left = anchorRect.left;
                let edge: 'start' | 'end' = 'start';
                if (left + tooltipRect.width > vpWidth - VIEWPORT_MARGIN) {
                    left = anchorRect.right - tooltipRect.width;
                    edge = 'end';
                }
                left = clampToViewport(left, tooltipRect.width, vpWidth);
                setResolvedAlign(edge);
            } else {
                left = clampToViewport(anchorRect.left + anchorRect.width / 2 - tooltipRect.width / 2, tooltipRect.width, vpWidth);
                setResolvedAlign('center');
            }
        } else {
            top = anchorRect.bottom + TOOLTIP_GAP;
            if (top + tooltipRect.height > vpHeight - VIEWPORT_MARGIN) {
                top = anchorRect.top - tooltipRect.height - TOOLTIP_GAP;
            }
            top = clampToViewport(top, tooltipRect.height, vpHeight);
            if (align === 'start') {
                left = anchorRect.left;
                let edge: 'start' | 'end' = 'start';
                if (left + tooltipRect.width > vpWidth - VIEWPORT_MARGIN) {
                    left = anchorRect.right - tooltipRect.width;
                    edge = 'end';
                }
                left = clampToViewport(left, tooltipRect.width, vpWidth);
                setResolvedAlign(edge);
            } else {
                left = clampToViewport(anchorRect.left + anchorRect.width / 2 - tooltipRect.width / 2, tooltipRect.width, vpWidth);
                setResolvedAlign('center');
            }
        }
        
        const richThemeStyles: React.CSSProperties & Record<`--${string}`, string> = {};
        const currentTheme = themes?.[themeKey] || themes?.['ge'];
        if (theme && currentTheme && currentTheme[theme]) {
            Object.assign(richThemeStyles, currentTheme[theme]);
        } else if (isRich) {
            const oppositeMode = mode === 'light' ? 'dark' : 'light';
            if (currentTheme) {
                const oppositePalette = currentTheme[oppositeMode];
                const currentPalette = currentTheme[mode];
                if (oppositePalette) Object.assign(richThemeStyles, oppositePalette);
                if (currentPalette) {
                    if (currentPalette['--color-inverse-surface']) richThemeStyles['--color-inverse-surface'] = currentPalette['--color-inverse-surface'];
                    if (currentPalette['--color-inverse-on-surface']) richThemeStyles['--color-inverse-on-surface'] = currentPalette['--color-inverse-on-surface'];
                }
                const primaryRgb = oppositePalette ? hexToRgb(oppositePalette['--color-primary']) : null;
                if (primaryRgb) richThemeStyles['--color-primary-rgb'] = primaryRgb;
                const secondaryRgb = oppositePalette ? hexToRgb(oppositePalette['--color-secondary']) : null;
                if (secondaryRgb) richThemeStyles['--color-secondary-rgb'] = secondaryRgb;
                const onSurfaceRgb = oppositePalette ? hexToRgb(oppositePalette['--color-on-surface']) : null;
                if (onSurfaceRgb) richThemeStyles['--color-on-surface-rgb'] = onSurfaceRgb;
            }
        }

        setDynamicStyles({
            ...richThemeStyles,
            top,
            left,
            visibility: 'visible',
            opacity: 1,
        });
  }, [anchorEl, isRich, mode, themeKey, themes, theme, followCursor, cursorPos, placement, align]);

  // Position synchronously, before paint: the portal is already in the DOM, so
  // measuring here is exact, and a tip handed off from a neighbour never shows
  // a blank frame between the old card leaving and the new one landing.
  useLayoutEffect(() => {
    computeAndSetPosition();
  }, [computeAndSetPosition]);

  // Warm hand-off: travel in from the previous tip's displayed spot.
  useTooltipTravel(tooltipRef, dynamicStyles.visibility === 'visible', followCursor ? null : travelFrom);

  // Re-position whenever the tooltip's own size changes while it's open — e.g.
  // the anchor's content swaps ("Generate" → "Stop") and the popup box gets
  // narrower. Without this the popup keeps the left/top computed for the
  // previous (wider) content and visibly drifts off-center (too far left).
  // ResizeObserver fires before paint, so there's no flash to the stale spot.
  useLayoutEffect(() => {
    const node = tooltipRef.current;
    if (!node || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => computeAndSetPosition());
    ro.observe(node);
    return () => ro.disconnect();
  }, [computeAndSetPosition]);
  
  const richTooltipContent = (
      <>
        {title && <h3 className="body-large-emphasized text-ui-on-surface mb-1.5">{title}</h3>}
        <div className="body-medium text-ui-on-surface">{content}</div>
        {actions && <div className="flex justify-end gap-2 mt-4">{actions}</div>}
      </>
  );

  const plainTooltipContent = (
    <div className="body-small text-ui-tooltip-on-surface">
      {content}
    </div>
  );

  return ReactDOM.createPortal(
    <div
      ref={tooltipRef}
      id={id}
      role="tooltip"
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      style={{
          ...dynamicStyles,
          ...tooltipMotionStyle(closing),
          padding: isRich ? '16px 16px 16px 20px' : undefined,
      }}
      className={cn(
        'fixed z-[99999] shadow-ui-1',
          // Text never runs out of the tip: an unbroken run (an image digest, a path, a URL)
          // breaks inside the 240px pill or the rich card instead of spilling past its edge. Call sites add no wrap class.
          '[overflow-wrap:anywhere]',
          // NOTE: must NOT add `relative` here — it would override the `fixed`
          // above (same specificity, later in the cascade) and break the
          // viewport-based positioning computed in the layout effect, dropping
          // the popup to the bottom of <body>. `fixed` already establishes the
          // containing block the rich arrow's `absolute` positioning needs.
          isRich
            // The arrow lives on the side facing the anchor: a `left`-placed
            // tooltip (sitting to the LEFT of its anchor) points RIGHT, so its
            // pointer + squared corner go top-right. A top/bottom tooltip that
            // flipped to trailing-edge alignment (resolvedAlign === 'end')
            // also squares its top-right corner so the pointer stays under
            // the anchor; otherwise top-left.
            ? cn('bg-ui-surface-bright text-ui-on-surface rounded-large-increased w-[320px] max-w-[calc(100vw-16px)]', showArrow && (placement === 'left' || resolvedAlign === 'end' ? 'rounded-tr-none' : 'rounded-tl-none'))
            : 'bg-ui-tooltip-surface rounded-small py-1.5 px-3 w-max max-w-[min(240px,calc(100vw-16px))] pointer-events-none',
          className
      )}
      data-inspector-ui="true"
    >
        {isRich && showArrow && (
            placement === 'left' ? (
                // Tail on the RIGHT edge near the top, pointing right toward the
                // anchor (the same corner-tail shape rotated 90°).
                <svg
                    className="absolute top-0 left-full -translate-x-px fill-ui-surface-bright"
                    style={{ width: '12px', height: '21px' }}
                    viewBox="0 0 12 21"
                >
                    <path d="M9.19854 0L0 0L0 21L0.000299 20.4391C0.000299 17.5718 1.6772 14.8137 3.64714 12.733L11.2274 4.72653C12.9167 2.94228 11.6537 0 9.19854 0Z" />
                </svg>
            ) : resolvedAlign === 'end' ? (
                // Trailing-edge alignment: mirror the tail onto the top-right
                // corner so it still points toward the anchor's edge.
                <svg
                    className="absolute -top-[11px] right-0 fill-ui-surface-bright"
                    style={{ width: '21px', height: '12px' }}
                    viewBox="0 0 21 12"
                >
                    <path transform="scale(-1, 1) translate(-21, 0)" d="M3.6518e-07 2.80146L0 11.9997L21 12L20.4391 11.9997C17.5718 11.9997 14.8137 10.3228 12.733 8.35286L4.72653 0.772565C2.94228 -0.91671 4.6265e-07 0.346291 3.6518e-07 2.80146Z" />
                </svg>
            ) : (
                <svg
                    className="absolute -top-[11px] left-0 fill-ui-surface-bright"
                    style={{ width: '21px', height: '12px' }}
                    viewBox="0 0 21 12"
                >
                    <path d="M3.6518e-07 2.80146L0 11.9997L21 12L20.4391 11.9997C17.5718 11.9997 14.8137 10.3228 12.733 8.35286L4.72653 0.772565C2.94228 -0.91671 4.6265e-07 0.346291 3.6518e-07 2.80146Z" />
                </svg>
            )
        )}
        {isRich ? richTooltipContent : plainTooltipContent}
    </div>,
    document.body
  );
};

// --- Tooltip (Public API) ---
export interface TooltipProps {
  children: React.ReactElement;
  content: React.ReactNode;
  title?: React.ReactNode;
  actions?: React.ReactNode;
  rich?: boolean;
  className?: string;
  id?: string;
  disabled?: boolean;
  placement?: TooltipPlacement;
  /**
   * Horizontal alignment for 'top'/'bottom' placements. 'center' (default)
   * centers the tooltip on the anchor — the legacy behavior. 'start' lines
   * the tooltip's leading edge up with the anchor's leading edge instead (so
   * e.g. a chip's detail popup hangs directly under the chip rather than
   * floating centered over a much wider card), automatically flipping to
   * trailing-edge alignment — and moving the pointer/squared corner with it —
   * when there isn't room on the trailing side. No effect on 'left'/'right'.
   * With `followCursor`, 'start' puts the tooltip's start edge on the pointer.
   */
  align?: TooltipAlign;
  theme?: 'light' | 'dark';
  /**
   * Controlled visibility. When provided (not `undefined`), the tooltip's own
   * hover/focus auto-open is suppressed and the parent fully owns when it shows.
   * Use this for click-triggered, "you can't do that" style messages where the
   * tooltip must appear on an explicit action rather than on hover.
   */
  open?: boolean;
  /**
   * Fires when the tooltip wants to change its own visibility while controlled —
   * i.e. the `autoHideDuration` timer elapsed or the user clicked outside the
   * anchor/popup. The parent should reflect this into whatever state drives `open`.
   */
  onOpenChange?: (open: boolean) => void;
  /**
   * When controlled (`open` provided) and open, auto-dismiss after this many ms
   * by calling `onOpenChange(false)`. Omit/0 to keep it open until dismissed.
   */
  autoHideDuration?: number;
  /**
   * Whether the rich tooltip renders its top-left pointer arrow. Defaults to
   * true. Set false for a plain rounded-rect rich card (no pointer).
   */
  showArrow?: boolean;
  /**
   * When true, the tooltip follows the mouse cursor instead of anchoring to
   * the element's bounding rect: 12px over the pointer, centered on it (or
   * from its start edge with `align="start"`). Keyboard focus has no pointer,
   * so it opens on the anchor, as `placement` says.
   */
  followCursor?: boolean;
  /**
   * When true, the tooltip does NOT open on focus — only on hover. Focus-
   * triggering is the right default almost everywhere (it's how keyboard
   * users discover a tooltip's content), but it backfires for an anchor that
   * gets PROGRAMMATICALLY focused as a side effect of something else — e.g.
   * a `Menu` auto-focuses its first item the instant it opens, which would
   * otherwise pop this tooltip immediately on menu-open instead of only on
   * genuine mouse hover. Defaults to false (focus still opens the tooltip).
   */
   disableFocusListener?: boolean;
  /**
   * Hover-in delay before the tooltip appears (ms). Defaults to the standard
   * ~0ms; raise it for tooltips that should only appear on a deliberate rest.
   */
  enterDelay?: number;
 }

/** Whether `el` holds focus the keyboard gave it (`:focus-visible`), not a press. */
const isKeyboardFocus = (el: Element): boolean => {
  try {
    return el.matches(':focus-visible');
  } catch {
    return false;
  }
};

/** Points `ref`, a callback or an object, at `node`. */
function setRef<T>(ref: React.Ref<T> | undefined, node: T | null) {
  if (typeof ref === 'function') ref(node);
  else if (ref) ref.current = node;
}

export const Tooltip: React.FC<TooltipProps> = ({
  children,
  content,
  title,
  actions,
  rich = false,
  className,
  id,
  disabled = false,
  placement,
  align = 'center',
  theme,
  open,
  onOpenChange,
  autoHideDuration,
  showArrow = true,
  followCursor = false,
  disableFocusListener = false,
  enterDelay = ENTER_DELAY,
}) => {
  const [anchorEl, setAnchorEl] = useState<HTMLElement | null>(null);
  const [cursorPos, setCursorPos] = useState<{ x: number; y: number } | null>(null);
  const autoId = useId();
  const tooltipId = id || autoId;

  // When `open` is provided the tooltip is controlled: hover/focus no longer
  // toggle it, and the parent decides visibility (e.g. on a blocked click).
  const isControlled = open !== undefined;
  const pointerPressRef = useRef(false);
  // Single-slot coordinator (see tooltipWarmth.ts): one uncontrolled tip at a time,
  // opening in place and leaving in the causal frame.
  const { isOpen, closing, travelFrom, handleOpen, handleClose, cancelClose } = useTooltipHandoff({
    tooltipId,
    disabled,
    enabled: !isControlled,
    enterDelay,
    travels: false,
    interactive: rich,
    anchorEl,
  });
  const actualOpen = isControlled ? !!open : isOpen;

  // Ensure keyboard vs pointer input is tracked before the first focus event lands on this trigger.
  useEffect(() => {
    trackInput();
  }, []);

  // Keep the latest onOpenChange in a ref so the controlled effect below doesn't
  // re-run (and reset its auto-hide timer) every time the parent re-renders with
  // a fresh inline callback.
  const onOpenChangeRef = useRef(onOpenChange);
  useEffect(() => {
    onOpenChangeRef.current = onOpenChange;
  });

  // The anchor keeps its own ref as well: a `ref` given to `cloneElement` replaces the child's, so a child that measures
  // itself through its ref read nothing (`TruncatedLabel` never knew its text was cut, and its tip never opened).
  // A child callback ref that returns a cleanup (React 19, the SDK's part refs) gets that cleanup run, not a call with
  // null, so a binding behind the tooltip tears down on unmount and on a new element (review XG-05).
  const childRef = (children as React.ReactElement<{ ref?: React.Ref<HTMLElement> }>).props.ref;
  const childCleanup = useRef<(() => void) | null>(null);
  const setAnchorRef = useCallback(
    (node: HTMLElement | null) => {
      setAnchorEl(node);
      const cleanup = childCleanup.current;
      childCleanup.current = null;
      if (cleanup) cleanup();
      else if (!node) setRef(childRef, null);
      if (node) {
        const returned = typeof childRef === 'function' ? (childRef as (el: HTMLElement) => unknown)(node) : setRef(childRef, node);
        if (typeof returned === 'function') childCleanup.current = returned as () => void;
      }
    },
    [childRef],
  );

  // Controlled mode joins the page's single hover/tooltip slot: opening a controlled tip
  // (such as a sparkline skim readout or a row-focus truncation tip) takes down any open hover card or other tip in
  // the same frame, and another hover surface claiming the slot dismisses this controlled tip via `onOpenChange(false)`.
  const controlledTokenRef = useRef(Symbol('tooltip-controlled'));
  useLayoutEffect(() => {
    if (!isControlled || !actualOpen) return undefined;
    const token = controlledTokenRef.current;
    const dismiss = () => {
      const popup = document.getElementById(tooltipId);
      if (popup) popup.style.visibility = 'hidden';
      onOpenChangeRef.current?.(false);
    };
    const measure = (): TipRect | null => {
      const node = document.getElementById(tooltipId);
      if (!node) return null;
      const r = node.getBoundingClientRect();
      return { left: r.left, top: r.top, width: r.width, height: r.height };
    };
    claimTooltip(token, dismiss, measure, anchorEl);
    return () => {
      forgetTooltip(token);
    };
  }, [isControlled, actualOpen, tooltipId, anchorEl]);

  // Controlled mode: auto-dismiss after `autoHideDuration` and close on any
  // click outside the anchor or the popup. The outside-click listener is armed
  // on the next frame so the very click that opened the tooltip doesn't also
  // immediately close it.
  useEffect(() => {
    if (!isControlled || !actualOpen) return;

    let hideTimer: number | undefined;
    if (autoHideDuration && autoHideDuration > 0) {
      hideTimer = window.setTimeout(() => onOpenChangeRef.current?.(false), autoHideDuration);
    }

    const handleOutside = (e: Event) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (anchorEl?.contains(target)) return;
      const popupNode = document.getElementById(tooltipId);
      if (popupNode?.contains(target)) return;
      onOpenChangeRef.current?.(false);
    };

    const rafId = window.requestAnimationFrame(() => {
      document.addEventListener('pointerdown', handleOutside, true);
    });

    return () => {
      if (hideTimer) clearTimeout(hideTimer);
      window.cancelAnimationFrame(rafId);
      document.removeEventListener('pointerdown', handleOutside, true);
    };
  }, [isControlled, actualOpen, autoHideDuration, anchorEl, tooltipId]);

  // Controlled too: a scroll anywhere but inside the popup asks the parent to close it at once; a tip pinned to its spot would float over what scrolled past.
  useEffect(() => {
    if (!isControlled || !actualOpen) return;
    return onScrollAway((target) => {
      const popup = document.getElementById(tooltipId);
      if (target instanceof Node && popup?.contains(target)) return;
      if (popup) popup.style.visibility = 'hidden';
      onOpenChangeRef.current?.(false);
    });
  }, [isControlled, actualOpen, tooltipId]);

  const existingOnPointerDown = (children as React.ReactElement<any>).props.onPointerDown;
  const existingOnMouseDown = (children as React.ReactElement<any>).props.onMouseDown;
  const existingOnPointerLeave = (children as React.ReactElement<any>).props.onPointerLeave;
  const existingOnMouseEnter = (children as React.ReactElement<any>).props.onMouseEnter;
  const existingOnMouseLeave = (children as React.ReactElement<any>).props.onMouseLeave;
  const existingOnFocus = (children as React.ReactElement<any>).props.onFocus;
  const existingOnBlur = (children as React.ReactElement<any>).props.onBlur;

  const existingOnMouseMove = (children as React.ReactElement<any>).props.onMouseMove;
  // The anchor's own description stays; the open tip joins it (WAI-ARIA tooltip pattern). It used to replace it, so a
  // control's hint (the Key metrics grip's "press the arrow keys") never reached assistive tech.
  const existingDescribedBy = (children as React.ReactElement<any>).props['aria-describedby'] as string | undefined;

  const anchor = React.cloneElement(children as React.ReactElement<any>, {
    ref: setAnchorRef,
    onPointerDown: (e: any) => {
      pointerPressRef.current = true;
      handleClose(e.currentTarget, true);
      window.setTimeout(() => {
        pointerPressRef.current = false;
      }, 0);
      existingOnPointerDown?.(e);
    },
    onMouseDown: (e: any) => {
      pointerPressRef.current = true;
      handleClose(e.currentTarget, true);
      window.setTimeout(() => {
        pointerPressRef.current = false;
      }, 0);
      existingOnMouseDown?.(e);
    },
    onMouseEnter: (e: any) => {
      handleOpen(e.currentTarget, { x: e.clientX, y: e.clientY, buttons: e.buttons });
      if (followCursor) setCursorPos({ x: e.clientX, y: e.clientY });
      existingOnMouseEnter?.(e);
    },
    onMouseMove: followCursor ? (e: any) => {
      if (e.buttons) {
        handleClose(e.currentTarget, true);
      } else {
        setCursorPos({ x: e.clientX, y: e.clientY });
      }
      existingOnMouseMove?.(e);
    } : existingOnMouseMove,
    onPointerLeave: (e: any) => {
      if (e.pointerType !== 'touch') handleClose(e.currentTarget);
      existingOnPointerLeave?.(e);
    },
    onMouseLeave: (e: any) => {
      handleClose(e.currentTarget);
      existingOnMouseLeave?.(e);
    },
    onFocus: (e: any) => {
      const fromPointer = pointerPressRef.current;
      pointerPressRef.current = false;
      // Only genuine keyboard navigation opens a focus tooltip (and drops any stale followCursor position);
      // programmatic focus restores and pointer-initiated focus stay quiet.
      const fromKeyboard =
        isFocusFromKeyboard() ||
        isKeyboardFocus(e.currentTarget) ||
        (e.target instanceof Element && isKeyboardFocus(e.target));
      if (followCursor && fromKeyboard) {
        setCursorPos(null);
      }
      if (!disableFocusListener && !fromPointer && !isFocusRestoring() && fromKeyboard) handleOpen();
      existingOnFocus?.(e);
    },
    onBlur: (e: any) => {
      pointerPressRef.current = false;
      if (!disableFocusListener) handleClose(undefined, true);
      existingOnBlur?.(e);
    },
    'aria-describedby': [existingDescribedBy, actualOpen ? tooltipId : undefined].filter(Boolean).join(' ') || undefined,
  });

  return (
    <>
      {anchor}
      {actualOpen && anchorEl && (
        <TooltipPopup
          anchorEl={anchorEl}
          onClose={() => handleClose(undefined, true)}
          onMouseEnter={cancelClose}
          onMouseLeave={() => handleClose(undefined, true)}
          content={content}
          title={title}
          actions={actions}
          isRich={rich}
          className={className}
          id={tooltipId}
          placement={placement}
          align={align}
          theme={theme}
          showArrow={showArrow}
          followCursor={followCursor}
          cursorPos={cursorPos}
          travelFrom={isControlled ? null : travelFrom}
          closing={!isControlled && closing}
        />
      )}
    </>
  );
};
