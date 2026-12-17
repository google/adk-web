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

// The kit Dialog on the SDK popup (`dialogPreset`, `alertDialogPreset`): the SDK owns the modal behavior (the focus
// trap, the inert page, the scroll lock, Escape through the one layer stack, a press on the scrim, focus return at the
// start of the exit), and this file owns the look and the motion. Its props did not change.

import React, { useEffect, useId, useRef, useState } from 'react';
import ReactDOM from 'react-dom';
import { motion, useReducedMotion, type TargetAndTransition, type Transition } from 'framer-motion';

import { Icon } from '../../styles/Icons.tsx';
import { Scrollbar } from '../foundation/Scrollbar.tsx';
import { IconButton } from '../actions/IconButton.tsx';
import { Tooltip } from '../tooltip/Tooltip.tsx';
import { ACC_ELEVATION } from '../shared/elevation.ts';
import { LUM_DIALOG_CLOSE } from '../../copy.ts';
import { canFocus, focusElement } from '../../sdk/core/kernel/dom.ts';
import type { Feedback } from '../../sdk/core/kernel/feedback.ts';
import { alertDialogPreset, dialogPreset } from '../../sdk/core/popups/presets.ts';
import { usePopup } from '../../sdk/react/usePopup.ts';

const cn = (...classes: (string | undefined | null | false)[]) => classes.filter(Boolean).join(' ');

type DialogSize = 'small' | 'medium' | 'large';

export interface DialogProps {
  open: boolean;
  onClose: () => void;
  title?: React.ReactNode;
  children: React.ReactNode;
  actions?: React.ReactNode;
  /** If true, the content area will not have padding and will stretch to fill available space. Useful for scrollable content. */
  fullWidthContent?: boolean;
  /** The visual style of the dialog. */
  variant?: 'basic' | 'full-screen' | 'left-aligned';
  /**
   * The dialog's width. `small` is the UI kit desktop dialog (420px): a confirmation or a
   * one-field dialog. `medium` (560px) is for a form, `large` (800px) for content (ui-design
   * Dialog page: "Keep the desktop surface at 420px"; App builder's three sizes).
   */
  size?: DialogSize;
  /** If true, hides the header area completely (useful for custom headers) */
  hideHeader?: boolean;
  className?: string;
  bgClass?: string;
  headerAction?: React.ReactNode;
  showFooterDivider?: boolean;
  /**
   * Kept for callers; a basic or left-aligned dialog never draws a close X: Cancel,
   * Close or Done in the footer closes it, and so do Escape and a press on the scrim.
   */
  hideCloseButton?: boolean;
  contentClassName?: string;
  footerClassName?: string;
  /**
   * Stacking order for the dialog's portal wrapper. Defaults to 30000, which
   * deliberately sits BELOW the menu layer (40000) so a dropdown opened inside
   * a dialog renders on top of it. Pass a higher value for the rare case of a
   * dialog opened FROM a still-open menu (e.g. a project's overflow menu),
   * where the menu's full-screen backdrop would otherwise cover the dialog and
   * swallow its clicks.
   */
  zIndex?: number;
  /**
   * How a basic dialog opens and closes. `scale` (default): a 300ms fade from 95% scale.
   * `fade`: the Material 2 dialog (m2.material.io/components/dialogs, the fade pattern; values
   * from MDC's mdc-dialog), used by every ACC dialog (replacing a
   * 3D flip). Opening: the scrim fades in over 150ms linear; the panel fades in over 75ms linear
   * while it scales 93% → 100% over 150ms on the deceleration curve. Closing: scrim and panel
   * fade out over 75ms linear, the panel staying full size. Reduced motion: fades only.
   */
  animation?: 'scale' | 'fade';
  /**
   * `alertdialog` for a question that waits for an answer (a destructive confirm): the WAI-ARIA alert dialog, described
   * by its body, and a press on the scrim does not answer it (Escape and Cancel do). Defaults to `dialog`. Fixed for
   * the dialog's life.
   */
  role?: 'dialog' | 'alertdialog';
  /**
   * The id of the heading that names the dialog, for a caller that draws its own title (with `hideHeader`). Omitted:
   * the dialog's own id plus `-title`, unique per dialog, so a dialog over a dialog never takes the other's name.
   */
  titleId?: string;
  /**
   * Keep the dialog's top edge from the moment it is open (optional, off by default: the dialog centers in the window,
   * and re-centers when its content changes height). On: the dialog opens centered, then its top edge stays where it
   * opened. Content that grows (a composer opening in place) grows the dialog downward, up to the window's 32px margin,
   * and then its body scrolls; content that shrinks (the composer closing) shrinks it from the bottom, top unchanged. A
   * window resize centers it again and keeps the new top. For a dialog whose content changes height under the pointer
   * (`PickOrderDialog`: nothing moves under the pointer).
   */
  keepTop?: boolean;
}

/** The dialog's default stacking order, under the menu layer (`menu/Menu.tsx`), so a dropdown opened inside shows on top. */
const DIALOG_LAYER = 30000;
/** The window margin a dialog keeps at its tallest: `max-h-[calc(100vh-64px)]` centered leaves 32px above and below. */
const DIALOG_WINDOW_MARGIN = 32;

const sizeClasses = {
  small: 'max-w-[420px]',
  medium: 'max-w-[560px]',
  large: 'max-w-[800px]',
};

// The Material 2 dialog (MDC mdc-dialog): enter 150ms, exit 75ms, panel from 93% on the
// deceleration curve (MDC starts at 80%; every animation is faster, and an entrance
// never scales from under 90%). A transform string, so the scale stays on the compositor.
const M2_DECELERATE = [0, 0, 0.2, 1] as const;
const M2_ENTER_S = 0.15;
const M2_EXIT_S = 0.075;
const fadeTo = (opacity: number, duration: number): { opacity: number; transition: Transition } => ({
  opacity,
  transition: { duration, ease: 'linear' },
});
const FADE_SCRIM: MotionSet = { initial: { opacity: 0 }, animate: fadeTo(1, M2_ENTER_S), exit: fadeTo(0, M2_EXIT_S) };
type MotionSet = { initial: TargetAndTransition; animate: TargetAndTransition; exit: TargetAndTransition };
const FADE_PANEL: MotionSet = {
  initial: { opacity: 0, transform: 'scale(0.93)' },
  animate: {
    opacity: 1,
    transform: 'scale(1)',
    transition: { opacity: { duration: M2_EXIT_S, ease: 'linear' }, transform: { duration: M2_ENTER_S, ease: M2_DECELERATE } },
    // Clear the identity transform once open so Chrome drops the compositor layer and keeps crisp subpixel text.
    transitionEnd: { transform: 'none' },
  },
  // Closing only fades; the panel stays full size.
  exit: fadeTo(0, M2_EXIT_S),
};
const FADE_PANEL_REDUCED: MotionSet = { initial: { opacity: 0 }, animate: fadeTo(1, M2_ENTER_S), exit: fadeTo(0, M2_EXIT_S) };
/** The CSS exit of the `scale` and `full-screen` variants (`duration-300`). */
const CSS_EXIT_MS = 300;

/**
 * The exit always plays, as before the move: the motion picks its own reduced variant (a plain fade), so the SDK's
 * presence must not skip the closing phase under reduced motion.
 */
export const DIALOG_EXIT_FEEDBACK: Feedback = { reducedMotion: () => false };

/** A destructive confirm (`Button variant="destructive"`). */
const DESTRUCTIVE = '[data-variant="destructive"]';

/**
 * In a dialog whose footer holds a destructive confirm, the control that takes the initial focus: the first footer
 * button that is not destructive (Cancel), so Enter on open never destroys. Null when the footer has no destructive
 * button.
 */
function destructiveDismiss(panel: HTMLElement): HTMLElement | null {
  const footer = [...panel.querySelectorAll('footer')].at(-1);
  if (!footer) return null;
  const buttons = [...footer.querySelectorAll<HTMLElement>('button')];
  if (!buttons.some((b) => b.matches(DESTRUCTIVE))) return null;
  return buttons.find((b) => !b.matches(DESTRUCTIVE) && canFocus(b)) ?? null;
}

/**
 * The header's scroll hairline: a 1px line in the hairline role across the dialog at the header's bottom edge, shown
 * while the body under it is scrolled away from its top (it fades in 150ms on the standard curve). Its header is
 * `relative`; the line takes no room, so nothing moves when it shows. `FormDialog` draws the same.
 */
export const DialogHeaderHairline: React.FC<{ shown: boolean }> = ({ shown }) => (
  <span
    aria-hidden
    data-dialog-header-hairline={shown ? 'shown' : 'hidden'}
    className={cn(
      'pointer-events-none absolute inset-x-0 bottom-0 h-px bg-ui-on-surface-low transition-opacity duration-short3 ease-standard motion-reduce:transition-none',
      shown ? 'opacity-100' : 'opacity-0',
    )}
  />
);

export const Dialog: React.FC<DialogProps> = ({
  open,
  onClose,
  title,
  children,
  actions,
  fullWidthContent = false,
  variant = 'basic',
  size = 'small',
  hideHeader = false,
  className,
  headerAction,
  showFooterDivider = false,
  bgClass,
  contentClassName,
  footerClassName,
  zIndex,
  animation = 'scale',
  role = 'dialog',
  titleId: authorTitleId,
  keepTop = false,
}) => {
  // The fade is driven by framer; the other variants by their CSS transitions and the `show` flag.
  const fade = animation === 'fade' && variant !== 'full-screen';
  const alert = role === 'alertdialog';
  const reduceMotion = useReducedMotion();
  // The panel is found by its id (callbacks and effects read it; nothing reads it during render).
  const panelId = `acc-dialog-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const panelEl = () => document.getElementById(panelId);
  // Focus return is the SDK's (`createFocusReturn`): when the opener is gone, its layer's trigger (a menu row stands for
  // its menu's trigger), else the modal now on top; also when a caller unmounts the dialog while it is open.
  const popup = usePopup(alert ? alertDialogPreset : dialogPreset, {
    open,
    onOpenChange: (next) => {
      if (!next) onClose();
    },
    exit: 'external',
    // The panel takes focus unless a control inside already has it (an `autoFocus` field); in a destructive confirm,
    // Cancel does.
    initialFocus: () => {
      const panel = panelEl();
      return panel ? (destructiveDismiss(panel) ?? panel) : null;
    },
    feedback: DIALOG_EXIT_FEEDBACK,
  });
  const presence = popup.api.presence;
  const closing = popup.phase === 'closing';

  const closingRef = useRef(closing);
  useEffect(() => {
    closingRef.current = closing;
  });

  // `show` drives the CSS enter of the `scale` and `full-screen` variants: they mount hidden and show two frames later,
  // so the browser paints the start of the transition; they hide the moment `open` turns false.
  const [shown, setShown] = useState(false);
  if (!open && shown) setShown(false);
  const show = open && shown;
  useEffect(() => {
    if (!open || fade) return;
    let raf2 = 0;
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => setShown(true));
    });
    return () => {
      cancelAnimationFrame(raf1);
      if (raf2) cancelAnimationFrame(raf2);
    };
  }, [open, fade]);

  // The CSS exit ends after its 300ms; framer's fade ends in `onAnimationComplete` below.
  useEffect(() => {
    if (!closing || fade) return;
    const timer = setTimeout(() => presence.done(), CSS_EXIT_MS);
    return () => clearTimeout(timer);
  }, [closing, fade, presence]);

  // A destructive confirm whose call site put `autoFocus` on the destructive button: Cancel takes the focus instead.
  useEffect(() => {
    if (!open) return;
    const panel = document.getElementById(panelId);
    const active = document.activeElement;
    if (!panel || !(active instanceof HTMLElement) || !panel.contains(active) || !active.matches(DESTRUCTIVE)) return;
    const dismiss = destructiveDismiss(panel);
    if (dismiss) focusElement(dismiss);
  }, [open, panelId]);

  // `keepTop`: one frame after the panel opens (centered), its layout top is read and kept: the panel is then placed
  // from the top at that y, so a later change of its content's height moves only its bottom edge. `offsetTop` is the
  // layout box, not the entrance's scaled one. Cleared on close and on a window resize (it centers again, then keeps).
  const [pinnedTop, setPinnedTop] = useState<number | null>(null);
  if ((!open || !keepTop) && pinnedTop !== null) setPinnedTop(null);
  const mounted = popup.mounted;
  useEffect(() => {
    if (!keepTop || !open || !mounted || pinnedTop !== null) return;
    const raf = requestAnimationFrame(() => {
      const panel = document.getElementById(panelId);
      if (panel) setPinnedTop(panel.offsetTop);
    });
    return () => cancelAnimationFrame(raf);
  }, [keepTop, open, mounted, pinnedTop, panelId]);
  useEffect(() => {
    if (!keepTop || !open) return;
    const recenter = () => setPinnedTop(null);
    window.addEventListener('resize', recenter);
    return () => window.removeEventListener('resize', recenter);
  }, [keepTop, open]);

  // The kit header's hairline shows while the body is scrolled away from its top, so rows never scroll flush under
  // the title.
  const [bodyScrolled, setBodyScrolled] = useState(false);
  if (!open && bodyScrolled) setBodyScrolled(false);

  if (!popup.mounted) return null;

  // Unique per dialog; an author's own heading id wins. The dialog always has a name: a caller's `titleId` names it, with or without `title`; a `title` under `hideHeader` names it
  // through a heading only assistive technology reads (`hiddenTitle` below).
  const titleId = authorTitleId ?? `${panelId}-title`;
  const labelledBy = authorTitleId ?? (title ? titleId : undefined);
  const hiddenTitle = !!title && hideHeader && !authorTitleId;

  if (variant === 'full-screen') {
    return ReactDOM.createPortal(
      <div
        {...popup.props('content', undefined, {
          id: panelId,
          'aria-labelledby': labelledBy,
          // Leaving, it takes no pointer: the page is live again at once.
          style: { ...(zIndex != null ? { zIndex } : {}), ...(closing ? { pointerEvents: 'none' as const } : {}) },
          className: cn(
            'fixed inset-0 z-50 bg-ui-surface-bright flex flex-col outline-none',
            'transition-transform duration-300 ease-out',
            show ? 'translate-y-0' : 'translate-y-full',
            className,
          ),
        })}
      >
        <header className="h-[64px] flex-shrink-0 flex items-center px-2 border-b border-ui-on-surface-low">
          {/* Icon-only, so it names itself in the kit tooltip. */}
          <Tooltip content={LUM_DIALOG_CLOSE}>
            <IconButton onClick={() => popup.api.close('close-press')} aria-label={LUM_DIALOG_CLOSE}>
              <Icon className="text-ui-on-surface">close</Icon>
            </IconButton>
          </Tooltip>
          <h2 id={title ? titleId : undefined} className="headline-small text-ui-on-surface ml-2 flex-1 truncate">
            {title}
          </h2>
          <div className="mr-2">{actions}</div>
        </header>
        <main className="flex-1 min-h-0">
          <Scrollbar>
            <div className={cn(!fullWidthContent && 'p-6')}>{children}</div>
          </Scrollbar>
        </main>
      </div>,
      document.body,
    );
  }

  const scrimMotion = fade ? { initial: FADE_SCRIM.initial, animate: closing ? FADE_SCRIM.exit : FADE_SCRIM.animate } : {};
  const panelSet = reduceMotion ? FADE_PANEL_REDUCED : FADE_PANEL;
  const panelMotion = fade
    ? {
        initial: panelSet.initial,
        animate: closing ? panelSet.exit : panelSet.animate,
        onAnimationComplete: () => {
          if (closingRef.current) presence.done();
        },
      }
    : {};
  // An alert dialog is described by its body (WAI-ARIA alert dialog).
  const body = alert ? popup.props('description') : {};
  // Kept top (`keepTop`): placed from the top at the y it opened at (the frame's 16px padding included), as tall as the
  // window allows under it.
  const pinned = pinnedTop !== null;
  const pinStyle = pinned
    ? { marginTop: Math.max(0, pinnedTop - 16), maxHeight: `calc(100vh - ${pinnedTop + DIALOG_WINDOW_MARGIN}px)` }
    : undefined;
  const headed = Boolean(title) && !hideHeader;
  // The kit body under a header: the header keeps 12px under the title and the body 4px of room above its first row
  // (the 16px gap as before, now split), so the scroll edge stands 12px under the title with the hairline on it.
  const ownBody = !fullWidthContent && headed;

  return ReactDOM.createPortal(
    <div
      className="fixed inset-0"
      data-dialog-frame=""
      // Leaving, it takes no pointer: the page is live again at once, as a Sheet's frame.
      style={{ zIndex: zIndex ?? DIALOG_LAYER, pointerEvents: closing ? 'none' : undefined }}
    >
      {/* Scrim. A press on it is a press outside the dialog: the SDK layer closes a dialog at the press (an alert
          dialog stays). The click stands in for a press that came with no pointer. */}
      <motion.div
        onClick={() => {
          if (!alert) popup.api.close('outside-press');
        }}
        {...scrimMotion}
        className={cn(
          // Scrim color carries its own alpha so it can differ per theme:
          // #000000 @ 20% in light, @ 32% in dark. Element `opacity` below is
          // reserved for the enter/exit fade only.
          'absolute inset-0 bg-ui-black/20 dark:bg-ui-black/[0.32]',
          !fade && cn('transition-opacity duration-300', show ? 'opacity-100' : 'opacity-0'),
        )}
        aria-hidden="true"
      />

      {/* Dialog */}
      <div className={cn('w-full h-full flex justify-center p-4', pinned ? 'items-start' : 'items-center')}>
        <motion.div
          {...popup.props('content', undefined, { id: panelId, 'aria-labelledby': labelledBy, style: pinStyle })}
          {...panelMotion}
          data-dialog-keep-top={keepTop ? (pinned ? 'kept' : 'opening') : undefined}
          className={cn(
            // `outline-none`: the panel takes focus when it opens (tabIndex -1), and on a page load that focus matches
            // :focus-visible, so Chrome drew its blue `outline: auto` around the whole dialog.
            // The panel is no control; focus rings belong to the controls inside it. Every dialog floats with the
            // dialog shadow.
            'relative flex flex-col w-full max-h-[calc(100vh-64px)] rounded-extra-large-max text-ui-on-surface overflow-hidden outline-none',
            ACC_ELEVATION.float,
            // A kept top must not ease its placement: the CSS entrance animates only opacity and scale then.
            !fade &&
              cn(
                keepTop ? 'transition-[opacity,transform] duration-300 ease-out' : 'transition-all duration-300 ease-out',
                show ? 'opacity-100 scale-100' : 'opacity-0 scale-95',
              ),
            sizeClasses[size],
            bgClass || 'bg-ui-surface-bright',
            className,
          )}
        >
          {hiddenTitle && (
            <h2 id={titleId} className="sr-only">
              {title}
            </h2>
          )}
          {/* Header */}
          {headed && (
            <header className={cn('relative shrink-0 px-6 pt-6 flex items-start justify-between gap-2', ownBody ? 'pb-3' : 'pb-0')}>
              <h2 id={titleId} className="headline-small text-ui-on-surface text-left flex-1">
                {title}
              </h2>
              {headerAction && <div className="flex items-start gap-2">{headerAction}</div>}
              {ownBody && <DialogHeaderHairline shown={bodyScrolled} />}
            </header>
          )}

          {/* Content */}
          <div
            data-dialog-body={ownBody ? '' : undefined}
            onScroll={
              ownBody
                ? (e) => {
                    const scrolled = e.currentTarget.scrollTop > 1;
                    if (scrolled !== bodyScrolled) setBodyScrolled(scrolled);
                  }
                : undefined
            }
            className={cn(
              'flex-1 min-h-0 flex flex-col relative',
              fullWidthContent
                ? cn('overflow-hidden', headed && 'mt-4')
                : cn('px-6 overflow-y-auto scroll-thin', ownBody ? 'pt-1' : 'mt-4', !actions && 'pb-6'),
              contentClassName,
            )}
          >
            {fullWidthContent ? (
              <div {...body} className="flex-1 min-h-0 flex flex-col">
                {children}
              </div>
            ) : (
              <div {...body} className="body-small text-ui-on-surface-variant flex-1 min-h-0">
                {children}
              </div>
            )}
          </div>

          {/* Actions */}
          {actions && (
            <footer className={cn('shrink-0 flex justify-end gap-2 p-4 bg-inherit z-10', showFooterDivider && 'border-t border-ui-on-surface-low', footerClassName)}>
              {actions}
            </footer>
          )}
        </motion.div>
      </div>
    </div>,
    document.body,
  );
};
Dialog.displayName = 'Dialog';
