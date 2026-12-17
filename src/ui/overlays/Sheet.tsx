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

// The kit Sheet on the SDK popup (`dialogPreset`): the SDK owns the modal behavior (the focus trap, the inert page,
// the scroll lock, Escape through the one layer stack, a press on the scrim, focus return at the start of the exit)
// and the resize edge (`useResize`); this file owns the look and the motion. Its props did not change.

import React, { useEffect, useId, useRef } from 'react';
import ReactDOM from 'react-dom';
import { AnimatePresence, motion, useIsPresent, useReducedMotion, type Transition, type Variants } from 'framer-motion';

import { Icon } from '../../styles/Icons.tsx';
import { IconButton } from '../actions/IconButton.tsx';
import { Tooltip } from '../tooltip/Tooltip.tsx';
import { ACC_ACTION_GLYPH } from '../shared/HeaderIconButton.tsx';
import { BUTTON_BACK, LUM_DIALOG_CLOSE, LUM_SHEET_RESIZE } from '../../copy.ts';
import { hasModifier, isComposing } from '../../sdk/core/kernel/events.ts';
import { dialogPreset } from '../../sdk/core/popups/presets.ts';
import { usePopup, type UsePopupResult } from '../../sdk/react/usePopup.ts';
import { useResize } from '../../sdk/react/useResize.ts';
import { DIALOG_EXIT_FEEDBACK } from './Dialog.tsx';

const cn = (...classes: (string | undefined | null | false)[]) => classes.filter(Boolean).join(' ');

/** Shared modal layer (`Dialog.tsx`), under the menu layer (40000) so dropdowns inside a sheet render above it. */
const SHEET_LAYER = 30000;
/** Default width of left / right UI kit desktop sheets (`ui-components-sheet.md`). */
export const LUM_SHEET_DEFAULT_WIDTH = 384;
const KEY_STEP = 16;

type SheetSide = 'right' | 'left' | 'top' | 'bottom';

interface SheetResizeProps {
  width: number;
  min: number;
  max: number;
  defaultWidth?: number;
  label?: string;
  onChange: (width: number) => void;
  onDragChange?: (dragging: boolean) => void;
  onReset?: () => void;
}

export interface SheetProps {
  id?: string;
  open: boolean;
  onClose: () => void;
  /** Edge the sheet enters from (`ui-components-sheet.md`). Defaults to `right`. */
  side?: SheetSide;
  title?: React.ReactNode;
  description?: React.ReactNode;
  /** Optional leading identity mark (e.g. a 40px extension tile) beside `title` and `description`. */
  media?: React.ReactNode;
  /** Optional in-drawer Back action for sub-page navigation inside the sheet. */
  onBack?: () => void;
  backLabel?: string;
  /** Key of the active view inside a multi-view sheet; changing it runs a directional push inside the stationary frame. */
  viewKey?: string;
  /** `1` when drilling deeper into a detail view, `-1` when returning with Back. */
  viewDirection?: 1 | -1;
  ariaLabel?: string;
  ariaLabelledBy?: string;
  hideHeader?: boolean;
  hideCloseButton?: boolean;
  closeLabel?: string;
  /** Width in px for `left` and `right` sheets when `resize` is omitted. Defaults to 384. */
  width?: number;
  /** Resizable inner edge on `left` or `right` sheets (cursor-only cue, 2px focus mark). */
  resize?: SheetResizeProps;
  footer?: React.ReactNode;
  showFooterDivider?: boolean;
  children: React.ReactNode;
  zIndex?: number;
  className?: string;
  contentClassName?: string;
  footerClassName?: string;
}

/**
 * Critically damped sheet spring (`accCanvasMotion.ts`): stiffness 320, damping 34 settles a
 * desktop edge sheet within ~300ms with no overshoot and retargets smoothly if interrupted mid-flight.
 */
const SHEET_SPRING: Transition = { type: 'spring', stiffness: 320, damping: 34 };
const REDUCED_ENTER: Transition = { duration: 0.15, ease: 'linear' };
const REDUCED_EXIT: Transition = { duration: 0.12, ease: 'linear' };

const SCRIM_MOTION = {
  initial: { opacity: 0 },
  animate: { opacity: 1, transition: { duration: 0.18, ease: 'linear' } },
  exit: { opacity: 0, transition: { duration: 0.15, ease: 'linear' } },
} as const;

const EASE_OUT_STRONG = [0.23, 1, 0.32, 1] as const;
const PUSH_X = 40;
const PUSH_TRANSITION: Transition = { duration: 0.2, ease: EASE_OUT_STRONG };

const sheetViewPush = (reduce: boolean): Variants =>
  reduce
    ? {
        enter: { opacity: 0 },
        center: { opacity: 1, transition: { duration: 0.15 } },
        exit: { opacity: 0, transition: { duration: 0.15 } },
      }
    : {
        enter: (dir: number) => ({ opacity: 0, transform: `translateX(${dir * PUSH_X}px)` }),
        center: { opacity: 1, transform: 'translateX(0px)', transition: PUSH_TRANSITION, transitionEnd: { transform: 'none' } },
        exit: (dir: number) => ({
          opacity: 0,
          transform: `translateX(${-dir * PUSH_X}px)`,
          transition: { ...PUSH_TRANSITION, opacity: { duration: 0.12, ease: EASE_OUT_STRONG } },
        }),
      };

const HIDDEN_TRANSFORM: Record<SheetSide, string> = {
  right: 'translateX(100%)',
  left: 'translateX(-100%)',
  top: 'translateY(-100%)',
  bottom: 'translateY(100%)',
};

const SHOWN_TRANSFORM: Record<SheetSide, string> = {
  right: 'translateX(0%)',
  left: 'translateX(0%)',
  top: 'translateY(0%)',
  bottom: 'translateY(0%)',
};

/**
 * Invisible drag and keyboard splitter on a `left` or `right` sheet's inner edge:
 * draws nothing at rest, on hover or while dragging (`col-resize` cursor is the cue), and shows a 2px `on-surface`
 * line on `:focus-visible`. Straddles the border (`6px` outside + `6px` inside) so the visible edge is easy to grab.
 */
const SheetResizeEdge: React.FC<{ id?: string; side: 'left' | 'right'; resize: SheetResizeProps }> = ({ id, side, resize }) => {
  const { width, min, max, defaultWidth = LUM_SHEET_DEFAULT_WIDTH, label = LUM_SHEET_RESIZE, onChange, onDragChange, onReset } = resize;
  const edge = useResize({
    value: Math.round(width),
    onValueChange: (size) => onChange(Math.round(size)),
    label,
    min,
    max,
    // The inner edge: a right sheet's left side (its start in left-to-right text), a left sheet's right side.
    edge: side === 'right' ? 'start' : 'end',
    step: KEY_STEP,
    defaultSize: defaultWidth,
    id,
  });
  // Enter and double-click put the default width back through the caller's `onReset` (the SDK's Enter would toggle).
  const reset = () => {
    if (onReset) onReset();
    else onChange(Math.round(Math.min(max, Math.max(min, defaultWidth))));
  };
  const dragging = edge.dragging;
  const reported = useRef(false);
  useEffect(() => {
    if (reported.current === dragging) return;
    reported.current = dragging;
    onDragChange?.(dragging);
  }, [dragging, onDragChange]);

  return (
    <div
      {...edge.separatorProps({
        'data-sheet-resize': '',
        onKeyDown: (e: React.KeyboardEvent<HTMLDivElement>) => {
          // Enter with a command key, or while an input method composes, is not a reset (as the core's own Enter).
          if (e.key !== 'Enter' || isComposing(e) || hasModifier(e.nativeEvent)) return;
          e.preventDefault();
          e.stopPropagation();
          reset();
        },
        onDoubleClick: (e: React.MouseEvent<HTMLDivElement>) => {
          e.preventDefault();
          reset();
        },
        className: cn(
          'group/sheet-resize absolute inset-y-0 z-20 flex w-3 cursor-col-resize touch-none select-none justify-center focus-visible:outline-none',
          side === 'right' ? '-left-1.5' : '-right-1.5',
        ),
      })}
    >
      <span
        aria-hidden
        data-sheet-resize-mark=""
        className="pointer-events-none h-full w-0.5 bg-ui-on-surface opacity-0 transition-opacity duration-short4 ease-standard group-focus-visible/sheet-resize:opacity-100 motion-reduce:transition-none"
      />
    </div>
  );
};

const SheetViewPane = React.forwardRef<HTMLDivElement, React.ComponentProps<typeof motion.div>>(({ className, ...props }, ref) => {
  const isPresent = useIsPresent();
  return (
    <motion.div
      ref={ref}
      initial="enter"
      animate="center"
      exit="exit"
      {...props}
      aria-hidden={isPresent ? undefined : true}
      inert={!isPresent || undefined}
      className={cn('flex min-h-0 flex-1 flex-col overflow-hidden', !isPresent && 'pointer-events-none', className)}
    />
  );
});
SheetViewPane.displayName = 'SheetViewPane';

interface SheetLayerProps extends Omit<SheetProps, 'open'> {
  popup: UsePopupResult;
  /** The panel's id: the caller's `id`, else a generated one. */
  panelId: string;
}

const SheetLayer: React.FC<SheetLayerProps> = ({
  popup,
  panelId,
  id,
  onClose,
  side = 'right',
  title,
  description,
  media,
  onBack,
  backLabel = BUTTON_BACK,
  viewKey,
  viewDirection = 1,
  ariaLabel,
  ariaLabelledBy,
  hideHeader = false,
  hideCloseButton = false,
  closeLabel = LUM_DIALOG_CLOSE,
  width = LUM_SHEET_DEFAULT_WIDTH,
  resize,
  footer,
  showFooterDivider = false,
  children,
  zIndex,
  className,
  contentClassName,
  footerClassName,
}) => {
  const closing = popup.phase === 'closing';
  const closingRef = useRef(closing);
  useEffect(() => {
    closingRef.current = closing;
  });
  const presence = popup.api.presence;
  const generatedId = useId().replace(/:/g, '');
  const baseId = id ?? `ui-sheet-${generatedId}`;
  const titleId = ariaLabelledBy ?? (title && !hideHeader ? `${baseId}-title` : undefined);
  const reduceMotion = !!useReducedMotion();
  const horizontal = side === 'right' || side === 'left';
  const resolvedWidth = resize ? resize.width : width;
  const panelStyle: React.CSSProperties | undefined = horizontal
    ? { width: resolvedWidth, maxWidth: resize ? 'calc(100vw - 48px)' : '75vw' }
    : undefined;

  // The exit plays while the SDK presence reads `closing`, then ends it (`onAnimationComplete`).
  const panelSet = reduceMotion
    ? {
        initial: { opacity: 0 },
        animate: { opacity: 1, transition: REDUCED_ENTER },
        exit: { opacity: 0, transition: REDUCED_EXIT },
      }
    : {
        initial: { opacity: 0, transform: HIDDEN_TRANSFORM[side] },
        animate: { opacity: 1, transform: SHOWN_TRANSFORM[side], transition: SHEET_SPRING },
        exit: { opacity: 0, transform: HIDDEN_TRANSFORM[side], transition: SHEET_SPRING },
      };
  const panelMotion = {
    initial: panelSet.initial,
    animate: closing ? panelSet.exit : panelSet.animate,
    onAnimationComplete: () => {
      if (closingRef.current) presence.done();
    },
  };

  // Icon-only, so each names itself in the kit tooltip.
  const closeBtn =
    side !== 'bottom' && !hideCloseButton ? (
      <div className="-mr-2 flex shrink-0 items-center">
        <Tooltip content={closeLabel}>
          <IconButton id={`${baseId}-close`} size="ui-small" variant="on-surface" onClick={onClose} aria-label={closeLabel}>
            <Icon size={ACC_ACTION_GLYPH} className="text-ui-on-surface">close</Icon>
          </IconButton>
        </Tooltip>
      </div>
    ) : null;

  const backBtn = onBack ? (
    <div className="-ml-2 flex shrink-0 items-center">
      <Tooltip content={backLabel}>
        <IconButton id={`${baseId}-back`} size="ui-small" variant="on-surface" onClick={onBack} aria-label={backLabel}>
          <Icon size={ACC_ACTION_GLYPH} className="text-ui-on-surface">arrow_back</Icon>
        </IconButton>
      </Tooltip>
    </div>
  ) : null;

  const headerNode = !hideHeader && title ? (
    onBack || media ? (
      <header className="flex shrink-0 flex-col gap-3 px-6 pb-2 pt-4">
        {(backBtn || closeBtn) && (
          <div className="flex items-center justify-between gap-2">
            {backBtn ?? <span />}
            {closeBtn}
          </div>
        )}
        <div data-dialog-media-header={media ? '' : undefined} className="flex items-center gap-3">
          {media}
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <h2 id={titleId} className="headline-small truncate text-ui-on-surface">
              {title}
            </h2>
            {description && (
              <div data-dialog-lead="" className="flex flex-col gap-1 body-medium text-ui-on-surface-variant">
                {description}
              </div>
            )}
          </div>
        </div>
      </header>
    ) : (
      <header className="flex shrink-0 items-center justify-between gap-3 px-6 pb-3 pt-5">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h2 id={titleId} className="headline-small truncate text-ui-on-surface">
            {title}
          </h2>
          {description && (
            <div data-dialog-lead="" className="body-medium text-ui-on-surface-variant">
              {description}
            </div>
          )}
        </div>
        {closeBtn}
      </header>
    )
  ) : null;

  const viewBody = (
    <>
      {headerNode}
      <div className={cn('flex min-h-0 flex-1 flex-col overflow-hidden', contentClassName)}>{children}</div>
      {footer && (
        <footer
          className={cn(
            'flex shrink-0 items-center justify-end gap-2 px-6 py-4',
            showFooterDivider && 'border-t border-ui-on-surface-low',
            footerClassName,
          )}
        >
          {footer}
        </footer>
      )}
    </>
  );

  const pushVariants = sheetViewPush(reduceMotion);

  return (
    <div
      data-ui-sheet-layer=""
      className="fixed inset-0"
      style={{ zIndex: zIndex ?? SHEET_LAYER, pointerEvents: closing ? 'none' : undefined }}
    >
      {/* A press on the scrim is a press outside the sheet: the SDK layer closes it at the press. The click stands in
          for a press that came with no pointer. */}
      <motion.div
        data-sheet-scrim=""
        aria-hidden="true"
        onClick={() => popup.api.close('outside-press')}
        initial={SCRIM_MOTION.initial}
        animate={closing ? SCRIM_MOTION.exit : SCRIM_MOTION.animate}
        className="absolute inset-0 bg-ui-black/20 dark:bg-ui-black/[0.32]"
      />
      <motion.div
        {...popup.props('content', undefined, {
          id: panelId,
          'data-ui-sheet': side,
          'aria-label': titleId ? undefined : ariaLabel,
          'aria-labelledby': titleId,
          style: panelStyle,
        })}
        {...panelMotion}
        className={cn(
          'fixed flex flex-col bg-ui-surface-bright text-ui-on-surface shadow-ui-1 outline-none',
          side === 'right' && 'inset-y-0 right-0 h-full border-l border-ui-on-surface-low',
          side === 'left' && 'inset-y-0 left-0 h-full border-r border-ui-on-surface-low',
          side === 'top' && 'inset-x-0 top-0 max-h-[85vh] w-full border-b border-ui-on-surface-low',
          side === 'bottom' && 'inset-x-0 bottom-0 max-h-[85vh] w-full rounded-t-extra-extra-large-increased',
          className,
        )}
      >
        {horizontal && resize && <SheetResizeEdge id={id ? `${id}-resize` : undefined} side={side} resize={resize} />}

        {side === 'bottom' ? (
          <div aria-hidden="true" className="flex h-8 shrink-0 items-center justify-center">
            <span className="h-1 w-8 rounded-full bg-ui-on-surface-low" />
          </div>
        ) : (
          !hideHeader &&
          !hideCloseButton &&
          !title && (
            <div className="absolute right-3 top-3 z-10">
              <Tooltip content={closeLabel}>
                <IconButton id={`${baseId}-close`} size="ui-small" variant="on-surface" onClick={onClose} aria-label={closeLabel}>
                  <Icon size={ACC_ACTION_GLYPH} className="text-ui-on-surface">close</Icon>
                </IconButton>
              </Tooltip>
            </div>
          )
        )}

        {viewKey === undefined ? (
          viewBody
        ) : (
          <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
            <AnimatePresence initial={false} mode="popLayout" custom={viewDirection}>
              <SheetViewPane key={viewKey} custom={viewDirection} variants={pushVariants}>
                {viewBody}
              </SheetViewPane>
            </AnimatePresence>
          </div>
        )}
      </motion.div>
    </div>
  );
};

/**
 * UI kit Sheet (`ui-components-sheet.md`): a modal surface anchored to an edge of the viewport over the
 * Dialog scrim (black 20% light / 32% dark). Left and right fill the viewport height with a corner close; bottom
 * uses 56px top corners and a grabber. Supports an optional resize edge on `left` / `right` sheets
 * and directional sub-page push transitions (`viewKey`).
 */
export const Sheet: React.FC<SheetProps> = ({ open, ...props }) => {
  const generated = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const panelId = props.id ?? `ui-sheet-panel-${generated}`;
  const { onClose } = props;
  const popup = usePopup(dialogPreset, {
    open,
    onOpenChange: (next) => {
      if (!next) onClose();
    },
    exit: 'external',
    // The panel takes focus unless a control inside already has it.
    initialFocus: 'content',
    feedback: DIALOG_EXIT_FEEDBACK,
  });
  if (typeof document === 'undefined' || !popup.mounted) return null;
  return ReactDOM.createPortal(<SheetLayer {...props} popup={popup} panelId={panelId} />, document.body);
};
Sheet.displayName = 'Sheet';
