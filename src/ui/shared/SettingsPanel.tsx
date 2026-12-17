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

import React, { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { smoothCorners } from '../../styles/cornerSmoothing.ts';
import { AnimatePresence, motion, useIsPresent, useReducedMotion } from 'framer-motion';
import { Scrollbar, type ScrollbarRef } from '../foundation/Scrollbar.tsx';
import { useScrollAffordance } from '../../hooks/useScrollAffordance.ts';
import { HeaderIconButton } from './HeaderIconButton.tsx';
import { PanelResizeHandle, type PanelWidth } from './PanelResize.tsx';
import { ACC_VIEW_PUSH_GLIDE, sheetVariants, viewPush } from './canvasMotion.ts';
import { ACC_PANEL_FLOAT_Y, ACC_PANEL_SHEET_MAX_WIDTH, ACC_SETTINGS_PANEL_WIDTH } from './panelGeometry.ts';
import { ACC_RAISED_EDGE } from './elevation.ts';
import { useCompact } from './viewport.ts';
import { usePanelFloat, usePanelRadius } from './railLayout.ts';
import type { Feedback } from '../../sdk/core/kernel/feedback.ts';
import { withFocusRestore } from '../../sdk/core/kernel/inputSource.ts';
import { dialogPreset } from '../../sdk/core/popups/presets.ts';
import { usePopup } from '../../sdk/react/usePopup.ts';
import { ACC_SETTINGS_PANEL_CLOSE, HEADING_SETTINGS } from '../../copy.ts';

const cn = (...classes: (string | undefined | null | false)[]) => classes.filter(Boolean).join(' ');

/**
 * The panel's title: UI kit Body M emphasized in the muted ink (one
 * step under the page header's Body L emphasized; the mocks
 * 1974:213071 "Settings", 1938:201510 "Templates" drew Body L).
 */
const ACC_SETTINGS_PANEL_TITLE_CLASS = 'min-w-0 flex-1 truncate body-medium-emphasized text-ui-on-surface-variant';
/** The body's inset: 16px sides (the header's), 4px under the header, 16px at the end. */
const ACC_SETTINGS_PANEL_BODY_CLASS = 'px-4 pb-4 pt-1';
/**
 * The 52px header row (`ACC_SETTINGS_PANEL_HEADER_HEIGHT`), 16px sides. Its title and ✕ center over its 4px bottom
 * padding, 24px under the panel's top (`ACC_FLOAT_HEADER_CENTER`): on the first-row line with the page header and the
 * agent panel's first row, since the panel floats 16px down.
 */
export const ACC_SETTINGS_PANEL_HEADER_CLASS = 'flex h-[52px] shrink-0 items-center px-4 pb-1';

interface AccSettingsPanelProps {
  /** Prefix for DOM ids (`${id}-title`, `${id}-close`). */
  id: string;
  /** Header title, e.g. "Settings" or "Templates". */
  title: string;
  /** Accessible name of the panel region. Defaults to `title`. */
  ariaLabel?: string;
  /**
   * Header icons left of ✕, e.g. the Playground's code and reset. Use
   * `AccHeaderIconButton` (36px, 20px muted glyph: the mock's Small
   * "On Surface" icon button, like the ✕); they sit side by side with no gap,
   * as in 1985:217760.
   */
  actions?: React.ReactNode;
  /**
   * Before the title, e.g. a back chevron for a sub-view (the Playground's
   * Model selection). Use `AccHeaderIconButton`.
   */
  leading?: React.ReactNode;
  /**
   * The ✕: hides the panel (the page header's panel toggle shows it again).
   * Omit it for a sub-view whose way out is `leading`'s back.
   */
  onClose?: () => void;
  /** Accessible name and tooltip of the ✕. Defaults to "Close settings". */
  closeLabel?: string;
  /**
   * Where the title starts. `content` (default): on the card panel's 12px content edge
   * (`shared/panel/PanelSection.tsx`), with the body's rows, section titles and dividers; a `leading` back puts its
   * glyph on that edge and the title on the rows' label line. `header`: on the header's own 16px inset, for a panel
   * whose body lays out its own form (the prototype tuners).
   */
  titleAxis?: 'content' | 'header';
  /** Extra classes for the title. */
  titleClassName?: string;
  children: React.ReactNode;
  /** Replaces the body's inset (`ACC_SETTINGS_PANEL_BODY_CLASS`). */
  bodyClassName?: string;
  /**
   * Which view a panel that switches views in place is showing (the
   * Playground's `settings` / `models`). A change pushes the header row and the
   * body (`accViewPush`); the frame stays put, and the panel's first view
   * doesn't play it. Omit for a single-view panel.
   */
  viewKey?: string;
  /**
   * How deep `viewKey` sits: 0 for the root view, 1 for a sub-view reached with
   * `›` and left with `‹`. Going deeper pushes from the right, coming back from
   * the left.
   */
  viewDepth?: number;
  className?: string;
}

/**
 * AccSettingsPanel — the floating settings panel (Figma "[26] Studio
 * Explorations" 1974:213071, 1985:217759 and 1938:201510).
 *
 * A card on the page's top-right, 16px from the top and 12px from the right: bright surface
 * and the canvas card's extra-large corners and edge (`ACC_RAISED_EDGE`).
 * A 52px header (title, then `actions`, then ✕; 16px sides; its row on the page title's line) over
 * a scrolling body. It hugs
 * its content (Oct 20 spec S6: never forced to full height): its height is
 * the header plus the body, up to what `AccSettingsPanelSlot` allows, and the
 * body scrolls past that. A section that folds (`useAccReveal`) runs its
 * height, so the panel's height follows it on the same timing. It is not the
 * canvas and does not morph into it: a page shows one or the other on the right.
 *
 * Build the body from `AccSettingsFields` (select fields, dividers, groups,
 * switches, sliders) and `AccSystemInstructionField`. Place it with
 * `AccSettingsPanelSlot`.
 */
export const SettingsPanel: React.FC<AccSettingsPanelProps> = ({
  id,
  title,
  ariaLabel,
  actions,
  leading,
  onClose,
  closeLabel = ACC_SETTINGS_PANEL_CLOSE,
  titleAxis = 'content',
  titleClassName,
  children,
  bodyClassName = ACC_SETTINGS_PANEL_BODY_CLASS,
  viewKey,
  viewDepth = 0,
  className,
}) => {
  const reduceMotion = !!useReducedMotion();
  const radius = usePanelRadius();
  // Push direction: deeper comes in from the right (1), back up from the left (-1).
  const [lastView, setLastView] = useState({ key: viewKey, depth: viewDepth });
  const [direction, setDirection] = useState(1);
  if (viewKey !== lastView.key) {
    setDirection(viewDepth >= lastView.depth ? 1 : -1);
    setLastView({ key: viewKey, depth: viewDepth });
  } else if (viewDepth !== lastView.depth) {
    // The host changed the view's depth in place, with no push (the Inspector's tab switch): the next push starts here.
    setLastView({ key: viewKey, depth: viewDepth });
  }
  const push = viewPush(reduceMotion);
  const bodyRef = useRef<HTMLDivElement>(null);
  const scrollerRef = useRef<HTMLElement | null>(null);
  const viewsRef = useRef<HTMLDivElement>(null);
  const recheckEdges = useRef<(() => void) | null>(null);
  usePanelDrill(viewKey, viewDepth, reduceMotion, bodyRef, scrollerRef, viewsRef);

  // The glyph, not the 36px button, lines up with the body: on the content edge (x 28) with the title on the rows' label
  // line (x 56), or, for `header`, pulled 8px into the header's inset.
  const onContent = titleAxis === 'content';
  const headerRow = (
    <>
      {leading && <div className={cn('flex shrink-0 items-center', onContent ? 'ml-1' : '-ml-2 mr-1')}>{leading}</div>}
      <h2 id={`${id}-title`} className={cn(ACC_SETTINGS_PANEL_TITLE_CLASS, onContent && !leading && 'pl-3', titleClassName)}>
        {title}
      </h2>
      <div className="flex shrink-0 items-center">
        {actions}
        {onClose && <HeaderIconButton id={`${id}-close`} icon="close" label={closeLabel} onClick={onClose} />}
      </div>
    </>
  );

  return (
    <aside
      id={id}
      tabIndex={-1}
      aria-label={ariaLabel ?? title}
      // No fixed height: the panel hugs its header and body, and shrinks (min-h-0) to the slot's cap.
      // The canvas card's level-1 edge: on the light canvas the surface step alone barely shows.
      className={cn('flex max-h-full min-h-0 w-full min-w-0 flex-col overflow-hidden focus:outline-none bg-ui-surface-bright rounded-large-max', ACC_RAISED_EDGE, className)}
      // Nested in the rail layout's container: 16px corners (24px − its 8px inset).
      style={smoothCorners(radius)}
    >
      {viewKey === undefined ? (
        <>
          <header className={ACC_SETTINGS_PANEL_HEADER_CLASS}>{headerRow}</header>
          <PanelScrollBody>
            <div className={bodyClassName}>{children}</div>
          </PanelScrollBody>
        </>
      ) : (
        // A panel with views: the header row and the body are keyed on the view, so a switch pushes
        // the old one out while the new one comes in (`popLayout` lifts the leaving one out of the flow).
        <>
          <header className={cn('relative', ACC_SETTINGS_PANEL_HEADER_CLASS)}>
            <AnimatePresence initial={false} mode="popLayout" custom={direction}>
              <PanelView key={viewKey} custom={direction} variants={push} className="flex min-w-0 flex-1 items-center">
                {headerRow}
              </PanelView>
            </AnimatePresence>
          </header>
          <PanelScrollBody contentKey={viewKey} bodyRef={bodyRef} scrollerRef={scrollerRef} recheckRef={recheckEdges}>
            <div ref={viewsRef} data-acc-panel-views="" className="relative">
              <AnimatePresence
                initial={false}
                mode="popLayout"
                custom={direction}
                onExitComplete={() => releasePanelPush(bodyRef.current, recheckEdges)}
              >
                <PanelView key={viewKey} custom={direction} variants={push} className={bodyClassName}>
                  {children}
                </PanelView>
              </AnimatePresence>
            </div>
          </PanelScrollBody>
        </>
      )}
    </aside>
  );
};

/** On the panel body while a drill's leaving view is still on screen (`usePanelDrill`); the edge fades stay hidden. */
const ACC_PANEL_PUSHING_ATTR = 'data-acc-panel-pushing';

/** A running height glide: the arriving view's height when it started, and when it ends. */
type PanelGlide = { content: number; ends: number };

/**
 * Glides the body from `from` to its natural height (the arriving view, capped by the panel) over `duration`, on the
 * push's easing. Any glide still running is replaced, from wherever it shows.
 */
function glidePanelBody(
  body: HTMLElement,
  views: HTMLElement,
  glide: React.RefObject<PanelGlide | null>,
  from: number,
  duration: number,
) {
  for (const running of body.getAnimations?.() ?? []) running.cancel();
  glide.current = null;
  const to = body.getBoundingClientRect().height;
  if (duration < 16 || Math.abs(to - from) <= 1 || typeof body.animate !== 'function') return;
  const animation = body.animate([{ height: `${from}px` }, { height: `${to}px` }], { ...ACC_VIEW_PUSH_GLIDE, duration });
  const run = { content: views.getBoundingClientRect().height, ends: performance.now() + duration };
  glide.current = run;
  animation.onfinish = () => {
    if (glide.current === run) glide.current = null;
  };
}

/**
 * A push to another depth (a drill one level deeper, or Back) in a panel that hugs its content. The body's height
 * glides to the arriving view's on the push's clock instead of snapping (`ACC_VIEW_PUSH_GLIDE`; reduced motion
 * snaps), and follows the arriving view if its height settles a frame late (the browser Tailwind styles a class it
 * has not seen yet one frame after it mounts). The deeper view opens at its top, and Back returns to where the view
 * above was scrolled. The leaving view, lifted out of the flow by `popLayout`, keeps its place on screen while the
 * scroll moves under it, and its overflow doesn't light the edge fades. A push between peers at one depth keeps the
 * scroll and the height as before.
 */
function usePanelDrill(
  viewKey: string | undefined,
  viewDepth: number,
  reduceMotion: boolean,
  bodyRef: React.RefObject<HTMLDivElement | null>,
  scrollerRef: React.RefObject<HTMLElement | null>,
  viewsRef: React.RefObject<HTMLDivElement | null>,
) {
  const last = useRef({ key: viewKey, depth: viewDepth });
  const bodyHeight = useRef<number | null>(null);
  const scrollTops = useRef(new Map<number, number>());
  const glide = useRef<PanelGlide | null>(null);

  // The body's laid-out height, every frame it changes (a running glide included), so a push starts from what shows;
  // and the arriving view's, so a glide retargets when that view settles late.
  const hasViews = viewKey !== undefined;
  useLayoutEffect(() => {
    const body = bodyRef.current;
    const views = viewsRef.current;
    if (!hasViews || !body || !views || typeof ResizeObserver === 'undefined') return;
    let frame = 0;
    const ro = new ResizeObserver(() => {
      bodyHeight.current = body.getBoundingClientRect().height;
      const running = glide.current;
      if (!running || frame || Math.abs(views.getBoundingClientRect().height - running.content) <= 1) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        if (glide.current !== running) return;
        glidePanelBody(body, views, glide, body.getBoundingClientRect().height, running.ends - performance.now());
      });
    });
    ro.observe(body);
    ro.observe(views);
    return () => {
      ro.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [bodyRef, viewsRef, hasViews]);

  useLayoutEffect(() => {
    const from = last.current;
    last.current = { key: viewKey, depth: viewDepth };
    if (viewKey === undefined || viewKey === from.key || viewDepth === from.depth) return;
    const body = bodyRef.current;
    const scroller = scrollerRef.current;
    const views = viewsRef.current;
    if (!body || !scroller || !views) return;

    const fromTop = scroller.scrollTop;
    scrollTops.current.set(from.depth, fromTop);
    const toTop = viewDepth > from.depth ? 0 : (scrollTops.current.get(viewDepth) ?? 0);
    if (toTop !== fromTop) {
      for (const leaving of views.querySelectorAll<HTMLElement>(':scope > [inert]')) {
        leaving.style.marginTop = `${(parseFloat(leaving.style.marginTop) || 0) + toTop - fromTop}px`;
      }
    }
    // The fades say "more to scroll" about the arriving view: hidden until the leaving one is gone (`releasePanelPush`).
    body.toggleAttribute(ACC_PANEL_PUSHING_ATTR, true);
    for (const fade of body.querySelectorAll<HTMLElement>(':scope > [data-acc-panel-fade]')) fade.style.opacity = '0';

    if (reduceMotion || bodyHeight.current === null) {
      for (const running of body.getAnimations?.() ?? []) running.cancel();
      glide.current = null;
    } else {
      glidePanelBody(body, views, glide, bodyHeight.current, ACC_VIEW_PUSH_GLIDE.duration);
    }
    scroller.scrollTop = toTop;
  }, [viewKey, viewDepth, reduceMotion, bodyRef, scrollerRef, viewsRef]);
}

/**
 * Ends a drill's hold once its leaving view is gone (`AnimatePresence` `onExitComplete`, which runs just before the
 * removal): on the first frame without it, the fades measure the arriving view alone (`recheck`; the views' box never
 * changed size, so nothing else tells them), and a frame later they show what they measured. Gives up waiting after
 * a second, so the fades never stay hidden.
 */
function releasePanelPush(body: HTMLElement | null, recheck: React.RefObject<(() => void) | null>) {
  if (!body?.hasAttribute(ACC_PANEL_PUSHING_ATTR)) return;
  let frames = 0;
  const release = () => {
    body.removeAttribute(ACC_PANEL_PUSHING_ATTR);
    for (const fade of body.querySelectorAll<HTMLElement>(':scope > [data-acc-panel-fade]')) fade.style.opacity = '';
  };
  const waitForLeaving = () => {
    if (!body.isConnected || !body.hasAttribute(ACC_PANEL_PUSHING_ATTR)) return;
    if (body.querySelector('[data-acc-panel-views] > [inert]') && ++frames < 60) {
      requestAnimationFrame(waitForLeaving);
      return;
    }
    recheck.current?.();
    requestAnimationFrame(release);
  };
  requestAnimationFrame(waitForLeaving);
}

const EDGE_FADE = 'pointer-events-none absolute inset-x-0 z-10 transition-opacity duration-short4 ease-standard';
const FADE_UP = 'linear-gradient(to top, var(--sys-color-surface-bright), transparent)';
const FADE_DOWN = 'linear-gradient(to bottom, var(--sys-color-surface-bright), transparent)';

/**
 * The panel's scrolling body, with a surface fade at its edges:
 * while there is more below, the content dissolves into
 * the panel's surface over the bottom 64px, a peek that says the list goes on;
 * once scrolled, the top 24px fades under the header. Each fade comes and goes
 * with a 200ms opacity change, and neither shows while everything fits. Edges
 * come from `useScrollAffordance`; the scrollbar thumb stays above the fades.
 */
const PanelScrollBody: React.FC<{
  children: React.ReactNode;
  contentKey?: string;
  /** The body (its height is the panel's, under the header) and the element that scrolls, for `usePanelDrill`. */
  bodyRef?: React.Ref<HTMLDivElement>;
  scrollerRef?: React.RefObject<HTMLElement | null>;
  /** Receives the fades' re-measure, for a change no observer sees (`releasePanelPush`). */
  recheckRef?: React.RefObject<(() => void) | null>;
}> = ({ children, contentKey, bodyRef, scrollerRef, recheckRef }) => {
  const { setScrollNode, edges, recheck } = useScrollAffordance({ deps: [contentKey] });
  useLayoutEffect(() => {
    if (recheckRef) recheckRef.current = recheck;
  }, [recheckRef, recheck]);
  const scrollRef = useCallback(
    (scrollbar: ScrollbarRef | null) => {
      const element = scrollbar?.element ?? null;
      setScrollNode(element);
      if (scrollerRef) scrollerRef.current = element;
    },
    [setScrollNode, scrollerRef],
  );
  return (
    // Content height, shrinking past the panel's cap; then the Scrollbar scrolls.
    <div ref={bodyRef} data-acc-panel-body="" className="relative flex min-h-0 flex-col">
      <Scrollbar ref={scrollRef} className="min-h-0">
        {children}
      </Scrollbar>
      <div
        aria-hidden
        data-acc-panel-fade="top"
        className={cn(EDGE_FADE, 'top-0 h-6', !edges.top && 'opacity-0')}
        style={{ backgroundImage: FADE_DOWN }}
      />
      <div
        aria-hidden
        data-acc-panel-fade="bottom"
        className={cn(EDGE_FADE, 'bottom-0 h-16', !edges.bottom && 'opacity-0')}
        style={{ backgroundImage: FADE_UP }}
      />
    </div>
  );
};

/**
 * One view of a panel with views, inside `AnimatePresence`. While it leaves it
 * is out of the accessibility tree and inert, so the outgoing view can't be
 * read, focused or clicked during the push.
 */
const PanelView = React.forwardRef<HTMLDivElement, React.ComponentProps<typeof motion.div>>((props, ref) => {
  const isPresent = useIsPresent();
  return (
    <motion.div
      ref={ref}
      initial="enter"
      animate="center"
      exit="exit"
      {...props}
      aria-hidden={isPresent ? undefined : true}
      inert={!isPresent}
    />
  );
});
PanelView.displayName = 'PanelView';

/** Framer Motion owns the slot's exit animation, so the SDK popup releases its modal hold immediately on close. */
const SLOT_MODAL_NO_EXIT: Feedback = { reducedMotion: () => true };

interface AccSettingsPanelSlotProps {
  /** Show the panel. */
  open: boolean;
  /**
   * Slide in from the right edge as it opens (default). Pass false when the
   * panel takes over from the canvas on the same spot: it fades in instead.
   */
  slide?: boolean;
  /**
   * The page's `useAccPanelWidth()`. Adds the drag edge on the panel's left
   * side; reserve `accPanelReserve(resize.width)` beside it. Without it the
   * panel is a fixed 340px.
   */
  resize?: PanelWidth;
  /** Called when the modal overlay sheet dismisses via scrim press or Escape. */
  onClose?: () => void;
  /** Accessible name for the modal overlay dialog when `ariaLabelledBy` is omitted. Defaults to "Settings". */
  ariaLabel?: string;
  /** Id of the heading that names the modal overlay dialog (e.g. `${panelId}-title`). */
  ariaLabelledBy?: string;
  /** Fallback focus target when the overlay sheet closes and its trigger unmounted while open (e.g. "Show panel"). */
  returnFocusTo?: () => HTMLElement | null;
  children: React.ReactNode;
  className?: string;
}

/**
 * Positions the floating settings panel: 16px from the top and 12px from the
 * right of the host (the canvas card's gutters), 340px wide unless resized. Its
 * height is the panel's own, capped at the host's height less the 16px top and
 * 12px bottom gutters (Oct 20 spec S6: the panel hugs its content). The host
 * must be `relative`, and while `open` it must reserve
 * `accPanelReserve(width)` on the right of its header, conversation and
 * chat box, so nothing sits under the panel.
 *
 * Opening slides it in from past its edge with a fade, like animate-ui's
 * Radix Sheet (`accSheetMotion`: an occasional, spatial action, it comes
 * from where it lives); closing leaves the same way. Reduced motion fades only.
 */
export const SettingsPanelSlot: React.FC<AccSettingsPanelSlotProps> = ({
  open,
  slide = true,
  resize,
  onClose,
  ariaLabel = HEADING_SETTINGS,
  ariaLabelledBy,
  returnFocusTo,
  children,
  className,
}) => {
  const compact = useCompact();
  const reduceMotion = !!useReducedMotion();
  const travel = slide && !reduceMotion;
  // 16px from the host's top (`ACC_PANEL_FLOAT_Y`), 12px from its right and bottom.
  const float = usePanelFloat();
  const probeRef = useRef<HTMLSpanElement>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const setHostWidth = resize?.setHostWidth;
  // Wait for the synchronous mount measurement before mounting the slot, so a narrow initial load never flashes a panel.
  const [probed, setProbed] = useState(!setHostWidth);
  const overlay = compact || resize?.fits === false;
  const overlayWidth = Math.min(resize?.defaultWidth ?? ACC_SETTINGS_PANEL_WIDTH, ACC_PANEL_SHEET_MAX_WIDTH);
  const shown = open && probed;
  const modalOpen = shown && overlay;

  // Hold narrow/compact overlays through the SDK modal dialog preset: role="dialog", aria-modal="true", focus trap,
  // inert background (blocks page shortcuts behind scrim), scroll lock, Escape/outside-press layer, and focus return.
  // `initialFocus: 'content'` focuses the dialog container itself so the header close button's tooltip does not
  // auto-open on entry and intercept the first Escape press.
  const modal = usePopup(dialogPreset, {
    open: modalOpen,
    onOpenChange: (next) => {
      if (!next) onClose?.();
    },
    initialFocus: 'content',
    finalFocus: open ? 'none' : returnFocusTo,
    feedback: SLOT_MODAL_NO_EXIT,
  });

  // Fallback focus return when the overlay was opened without a focused trigger (e.g. a pointer click on Safari).
  const wasModal = useRef(false);
  useLayoutEffect(() => {
    if (modalOpen) {
      wasModal.current = true;
      return;
    }
    if (!wasModal.current) return;
    wasModal.current = false;
    if (open || !returnFocusTo) return;
    const active = document.activeElement;
    if (active && active !== document.body && !contentRef.current?.contains(active)) return;
    withFocusRestore(() => returnFocusTo()?.focus({ preventScroll: true }));
  }, [modalOpen, open, returnFocusTo]);

  // Measure the host continuously (even while closed) so `resize.fits` tracks nav collapses and resizes.
  useLayoutEffect(() => {
    const host = probeRef.current?.parentElement;
    if (!host || !setHostWidth) {
      setProbed(true);
      return;
    }
    const measure = () => {
      const w = host.clientWidth;
      if (w > 0) setHostWidth(w);
    };
    measure();
    setProbed(true);
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(host);
    return () => ro.disconnect();
  }, [setHostWidth]);

  const modalContentProps = modalOpen
    ? modal.props('content', undefined, {
        'aria-labelledby': ariaLabelledBy,
        'aria-label': ariaLabelledBy ? undefined : ariaLabel,
      })
    : undefined;
  const modalRef = modalContentProps?.ref as ((el: HTMLElement | null) => void | (() => void)) | undefined;
  const modalDomProps = modalContentProps ? { ...modalContentProps, ref: undefined } : undefined;
  const modalBindingRef = useRef<{ el: HTMLElement; cleanup: () => void } | null>(null);

  // Bind the modal popup part explicitly in a layout effect rather than relying on framer-motion's
  // `useMotionRef`, which ignores callback ref changes on an already-mounted `motion.div`.
  // Running after `usePopup`'s layout effect also ensures focus return runs before the part unbinds.
  useLayoutEffect(() => {
    const el = contentRef.current;
    const current = modalBindingRef.current;
    if (modalOpen && el && modalRef) {
      if (current?.el === el) return;
      current?.cleanup();
      const teardown = modalRef(el);
      modalBindingRef.current = {
        el,
        cleanup: typeof teardown === 'function' ? teardown : () => modalRef(null),
      };
      return;
    }
    if (current) {
      current.cleanup();
      modalBindingRef.current = null;
    }
  }, [modalOpen, shown, modalRef]);

  useLayoutEffect(
    () => () => {
      modalBindingRef.current?.cleanup();
      modalBindingRef.current = null;
    },
    [],
  );

  return (
    <>
      {setHostWidth && <span ref={probeRef} aria-hidden className="pointer-events-none absolute h-0 w-0" />}
      {/* `custom`: a panel that leaves in the same render the canvas takes its spot fades, not slides. */}
      <AnimatePresence initial={false} custom={travel}>
        {modalOpen && (
          <motion.div
            key="acc-settings-panel-scrim"
            data-acc-settings-panel-scrim=""
            aria-hidden="true"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 z-[25] bg-ui-black/20 dark:bg-ui-black/[0.32]"
            onClick={() => modal.api.close('outside-press')}
          />
        )}
        {shown && (
          <motion.div
            {...modalDomProps}
            key="acc-settings-panel"
            ref={contentRef}
            data-acc-settings-panel-slot=""
            data-acc-settings-panel-overlay={overlay ? '' : undefined}
            custom={travel}
            variants={sheetVariants}
            initial="hidden"
            animate="shown"
            exit="hidden"
            className={cn('absolute flex flex-col outline-none', overlay ? 'z-30' : 'z-20', className)}
            style={{
              top: ACC_PANEL_FLOAT_Y,
              right: float,
              maxHeight: `calc(100% - ${ACC_PANEL_FLOAT_Y + float}px)`,
              width: compact ? '100%' : overlay ? overlayWidth : (resize?.width ?? ACC_SETTINGS_PANEL_WIDTH),
              maxWidth: compact
                ? `calc(100% - ${float * 2}px)`
                : overlay
                  ? `min(75%, ${ACC_PANEL_SHEET_MAX_WIDTH}px)`
                  : `calc(100% - ${float * 2}px)`,
            }}
          >
            {children}
            {resize && !overlay && <PanelResizeHandle id="acc-settings-panel-resize" panel={resize} />}
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
};
