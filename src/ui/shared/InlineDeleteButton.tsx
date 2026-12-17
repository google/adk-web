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

/**
 * The inline delete confirmation (the trash icon's micro-interaction confirms an inline
 * delete), the
 * animated icon library's "Inline delete confirmation" (section "State changes") made icon-only with the product's parts.
 *
 * Idle: one more 36px icon action of its run (`HeaderIconButton`: the same ink, state layer, focus ring and tooltip),
 * its glyph the library's trash (`InlineDeleteGlyph`), drawn at the run's optical size (its ink as high as `edit`).
 * A press arms it: the lid lifts on a spring about its hinge, the trash turns to the error role, and a drawer opens right
 * after it with Confirm (a 28px error disc with a check) then Back out (a 28px close in the error ink). The drawer grows
 * from the control's end, so what stood before it moves toward the row's start and Back out lands on the spot the trash
 * was pressed: a second press there backs out, never deletes. Confirm runs `onConfirm`. Back out, a press on the armed
 * trash, Escape, a press outside and focus leaving the control all disarm; no timer does. Reduced motion drops every
 * movement (the lid, the drawer); the ink still changes.
 */
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import {
  ACC_INLINE_DELETE_BACK_OUT,
  ACC_INLINE_DELETE_CANCEL,
  accInlineDeleteConfirmLabel,
  accInlineDeleteLabel,
  accInlineDeletePrompt,
} from '../../copy.ts';
import { announce } from '../../sdk/core/kernel/announce.ts';
import { isComposing } from '../../sdk/core/kernel/events.ts';
import { useLayer } from '../../sdk/react/useLayer.ts';
import { Icon } from '../../styles/Icons.tsx';
import { Tooltip } from '../tooltip/Tooltip.tsx';
import { ACC_ACTION_GLYPH, HeaderIconButton } from './HeaderIconButton.tsx';
import { ACC_FOCUS_RING } from './hoverInk.ts';

const cn = (...classes: (string | undefined | null | false)[]) => classes.filter(Boolean).join(' ');

/** The library's shell curve and time: the drawer grows and closes on it. */
export const INLINE_DELETE_SHELL_EASE = 'cubic-bezier(0.22, 1, 0.36, 1)';
export const INLINE_DELETE_SHELL_MS = 160;
/** The lid opening: the library's spring, 25ms after the press. */
export const INLINE_DELETE_LID_OPEN = { type: 'spring', stiffness: 420, damping: 19, mass: 0.6, delay: 0.025 } as const;
/** The lid closing: a stiffer spring with no overshoot to speak of. */
export const INLINE_DELETE_LID_CLOSE = { type: 'spring', stiffness: 560, damping: 34, mass: 0.6 } as const;
/** How far the lid turns about its hinge when armed, and how far it rises (in the glyph's 20px grid). */
export const INLINE_DELETE_LID_TURN = -32;
const LID_RISE = -0.4;
/** The run's 36px action target, and the 2px gap between the run's actions (`gap-0.5`). */
const TARGET = 36;
const RUN_GAP = 2;
/** The drawer: the run's gap, then Confirm and Back out, each a 36px target around a 28px disc. */
export const INLINE_DELETE_DRAWER_WIDTH = RUN_GAP + TARGET * 2;
/** The drawer's glyphs: the icon ramp's small step. */
const DRAWER_GLYPH = 16;

/**
 * The library's trash, redrawn on the 20px grid at the run's optical size. Two corrections
 * set it: balancing its visual weight against the other icons (14 x 16.5px then), and making it stronger while
 * keeping it the same size as other icons (9.25 x 12px with a 1.1px stroke then, matched to the pencil's ink area: the
 * pencil's two close outlines read as one bold stroke, so the hollow can read lighter than every neighbour).
 * Now: ink box 10.5 x 13px against the pencil's 12.13 x 12.13, a 1.3px stroke, the two ribs at 1.05px with about 0.9px
 * of clear room to each wall; measured at 8x and judged beside its neighbours at 2x and 4x.
 * The lid and its handle are one group that turns about the hinge at the lid's start; `armed` opens the lid (springs,
 * none with reduced motion). Draws in `currentColor`. The geometry lives here only: no call site sizes it.
 */
const TRASH_STROKE = 1.3;
const TRASH_RIB_STROKE = 1.05;
/** The lid's hinge: its start, on the lid line. */
const TRASH_HINGE = { x: 5.45, y: 5.6 } as const;
export const InlineDeleteGlyph: React.FC<{
  /** The icon button's glyph size, given by `HeaderIconButton` (its custom glyph contract), never by a call site. */
  size?: number;
  armed?: boolean;
}> = ({ size = ACC_ACTION_GLYPH, armed = false }) => {
  const reduce = !!useReducedMotion();
  const lid = reduce ? { duration: 0 } : armed ? INLINE_DELETE_LID_OPEN : INLINE_DELETE_LID_CLOSE;
  return (
    <svg
      aria-hidden
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth={TRASH_STROKE}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="shrink-0 overflow-visible"
      data-inline-delete-glyph=""
    >
      <motion.g
        initial={false}
        animate={{ rotate: armed ? INLINE_DELETE_LID_TURN : 0, y: armed ? LID_RISE : 0 }}
        transition={lid}
        style={{ originX: `${TRASH_HINGE.x}px`, originY: `${TRASH_HINGE.y}px`, transformBox: 'view-box' }}
        data-inline-delete-lid=""
      >
        <path d="M5.45 5.6H14.55" />
        <path d="M8.55 5.6V4.95A0.95 0.95 0 0 1 9.5 4H10.5A0.95 0.95 0 0 1 11.45 4.95V5.6" />
      </motion.g>
      <path d="M6.3 5.6L6.85 14.6A1.2 1.2 0 0 0 8.05 15.75H11.95A1.2 1.2 0 0 0 13.15 14.6L13.7 5.6" />
      <path d="M8.75 8.9V12.6M11.25 8.9V12.6" strokeWidth={TRASH_RIB_STROKE} data-inline-delete-ribs="" />
    </svg>
  );
};

export interface InlineDeleteButtonProps {
  /** The trigger's DOM id; Confirm and Back out take `<id>-confirm` and `<id>-back-out`, the drawer `<id>-drawer`. */
  id: string;
  /** What it deletes, as the person reads it ("Cost & usage"): it names the trigger, Confirm and the announcement. */
  subject: string;
  /** The idle trigger's name and tooltip when a host already holds it (`accSectionDeleteLabel`). Default "Delete <subject>". */
  label?: string;
  /** Runs on Confirm. The control does not disarm itself after it: the host removes it or closes around it. */
  onConfirm: () => void;
  /** Why it cannot delete now: the trigger is `aria-disabled` with this as its tooltip, and it never arms. */
  disabledReason?: string;
  /** Told on every arm and disarm, so a host can keep the control shown while armed (a section's hover run). */
  onArmedChange?: (armed: boolean) => void;
  /** Data attributes for the trigger (a host's census hook, `data-home-group-delete`). */
  triggerData?: Record<`data-${string}`, string>;
}

export const InlineDeleteButton: React.FC<InlineDeleteButtonProps> = ({
  id,
  subject,
  label,
  onConfirm,
  disabledReason,
  onArmedChange,
  triggerData,
}) => {
  const [armedState, setArmedState] = useState(false);
  // A reason not to delete that appears while armed (the section became the view's only one) disarms it: the trigger
  // turns `aria-disabled`, so its drawer must not keep a live Confirm the store would refuse (code review L3).
  if (armedState && disabledReason) setArmedState(false);
  const armed = armedState;
  // The drawer's motion in flight: while it grows it clips (Confirm never paints over the trash), then lets the focus
  // rings out; while it closes, Confirm and Back out stay drawn until it has closed. At rest they are not drawn at all.
  const [moving, setMoving] = useState(false);
  const settle = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(settle.current), []);
  const reduce = !!useReducedMotion();
  const rootRef = useRef<HTMLSpanElement | null>(null);
  const drawerRef = useRef<HTMLSpanElement>(null);
  const onArmedChangeRef = useRef(onArmedChange);
  useEffect(() => {
    onArmedChangeRef.current = onArmedChange;
  });
  const drawerId = `${id}-drawer`;

  const setArmed = (next: boolean) => {
    setArmedState(next);
    clearTimeout(settle.current);
    setMoving(!reduce);
    if (!reduce) settle.current = setTimeout(() => setMoving(false), INLINE_DELETE_SHELL_MS);
  };
  // The host hears every arm and disarm, whatever caused it (a press, a dismiss, a reason that appeared), and a disarm
  // on unmount while armed (code review L2), so a host that pins its run while armed never keeps it pinned. Focus that
  // was in the drawer when it disarms goes back to the trigger, so it never falls to the page.
  const told = useRef(false);
  useLayoutEffect(() => {
    if (told.current === armed) return;
    told.current = armed;
    if (!armed && drawerRef.current?.contains(document.activeElement)) {
      rootRef.current?.querySelector<HTMLElement>('[data-inline-delete-trigger]')?.focus({ preventScroll: true });
    }
    onArmedChangeRef.current?.(armed);
  }, [armed]);
  useEffect(
    () => () => {
      if (told.current) onArmedChangeRef.current?.(false);
    },
    [],
  );
  const arm = () => {
    if (disabledReason) return;
    setArmed(true);
    announce(accInlineDeletePrompt(subject));
  };
  const disarm = () => setArmed(false);

  // While armed the control is the top layer of the stack every popup shares (`useLayer`): a press outside it, focus
  // leaving it and an Escape from outside it disarm, and a dialog around it keeps its own Escape and presses. It joins
  // the stack when it arms (so it sits above a dialog that opened before) and leaves it when it disarms.
  const layerRef = useLayer({ closeOnFocusOut: true, onDismiss: () => disarm() });
  useLayoutEffect(() => {
    layerRef(armed ? rootRef.current : null);
  }, [armed, layerRef]);
  useLayoutEffect(
    () => () => {
      layerRef(null);
    },
    [layerRef],
  );
  // An Escape inside the control is its own (`data-sdk-own-escape` while armed): one Escape disarms, even with a
  // tooltip of Confirm or Back out showing, which would otherwise take the first one.
  const onKeyDown = (e: React.KeyboardEvent<HTMLSpanElement>) => {
    if (!armed || e.key !== 'Escape' || isComposing(e)) return;
    e.preventDefault();
    e.stopPropagation();
    disarm();
  };

  const confirmLabel = accInlineDeleteConfirmLabel(subject);
  const drawn = armed || moving;
  return (
    <span
      ref={rootRef}
      className="flex items-center"
      data-inline-delete=""
      data-armed={armed ? '' : undefined}
      data-sdk-own-escape={armed ? '' : undefined}
      onKeyDown={onKeyDown}
    >
      <HeaderIconButton
        {...triggerData}
        id={id}
        icon={<InlineDeleteGlyph armed={armed} />}
        label={armed ? ACC_INLINE_DELETE_CANCEL : (label ?? accInlineDeleteLabel(subject))}
        disabledReason={disabledReason}
        aria-expanded={disabledReason ? undefined : armed}
        aria-controls={disabledReason ? undefined : drawerId}
        data-inline-delete-trigger=""
        className={armed ? '!text-ui-error' : undefined}
        onClick={() => (armed ? disarm() : arm())}
      />
      <span
        ref={drawerRef}
        id={drawerId}
        role="group"
        aria-label={accInlineDeletePrompt(subject)}
        aria-hidden={!armed}
        inert={!armed}
        data-inline-delete-drawer=""
        className={cn('flex shrink-0 justify-end', armed && !moving ? 'overflow-visible' : 'overflow-hidden')}
        style={{
          width: armed ? INLINE_DELETE_DRAWER_WIDTH : 0,
          visibility: armed ? 'visible' : 'hidden',
          transition: reduce
            ? 'none'
            : `width ${INLINE_DELETE_SHELL_MS}ms ${INLINE_DELETE_SHELL_EASE}, visibility 0s linear ${armed ? 0 : INLINE_DELETE_SHELL_MS}ms`,
        }}
      >
        <span
          className="flex shrink-0 items-center justify-end"
          style={{
            width: INLINE_DELETE_DRAWER_WIDTH,
            opacity: armed ? 1 : 0,
            transform: armed || reduce ? 'none' : 'scale(0.92)',
            transition: reduce
              ? 'none'
              : armed
                ? `opacity 125ms ${INLINE_DELETE_SHELL_EASE} 20ms, transform ${INLINE_DELETE_SHELL_MS}ms ${INLINE_DELETE_SHELL_EASE}`
                : `opacity 90ms ${INLINE_DELETE_SHELL_EASE}, transform 120ms ${INLINE_DELETE_SHELL_EASE}`,
          }}
        >
          {drawn && (
            <>
              <Tooltip content={confirmLabel}>
                <button
                  id={`${id}-confirm`}
                  type="button"
                  aria-label={confirmLabel}
                  data-inline-delete-confirm=""
                  tabIndex={armed ? 0 : -1}
                  onClick={onConfirm}
                  className={cn(
                    'relative m-1 flex size-7 shrink-0 items-center justify-center rounded-full bg-ui-error text-ui-surface-bright ui-state-layer',
                    "before:absolute before:-inset-1 before:rounded-full before:content-['']",
                    ACC_FOCUS_RING,
                  )}
                >
                  <Icon aria-hidden size={DRAWER_GLYPH}>
                    check
                  </Icon>
                </button>
              </Tooltip>
              <Tooltip content={ACC_INLINE_DELETE_BACK_OUT}>
                <button
                  id={`${id}-back-out`}
                  type="button"
                  aria-label={ACC_INLINE_DELETE_BACK_OUT}
                  data-inline-delete-back-out=""
                  tabIndex={armed ? 0 : -1}
                  onClick={disarm}
                  className={cn(
                    'relative m-1 flex size-7 shrink-0 items-center justify-center rounded-full text-ui-error',
                    'transition-colors duration-short3 ease-standard motion-reduce:transition-none hover:bg-ui-error-container',
                    "before:absolute before:-inset-1 before:rounded-full before:content-['']",
                    ACC_FOCUS_RING,
                  )}
                >
                  <Icon aria-hidden size={DRAWER_GLYPH}>
                    close
                  </Icon>
                </button>
              </Tooltip>
            </>
          )}
        </span>
      </span>
    </span>
  );
};
