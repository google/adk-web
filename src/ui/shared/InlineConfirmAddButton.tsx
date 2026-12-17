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
 * Inline add confirmation for staged sections: structural, visual, and motion twin of `InlineDeleteButton`.
 *
 * Idle: a 36px `HeaderIconButton` with `InlineConfirmAddGlyph` (clean-room geometric checkmark) in primary ink (`on-surface`).
 * Armed: the checkmark lifts subtly on the shared spring and shifts to `accent-fixed`, while a 74px drawer slides open
 * right after it holding Confirm (a 28px `ui-accent` disc with `on-surface` check) and Back out (a 28px close in
 * `on-surface-variant` with neutral hover).
 * Pressing the armed trigger, Back out, Escape (`data-sdk-own-escape`), a press outside (`useLayer`), or focus
 * leaving disarms cleanly and returns focus to the trigger when focus was inside the drawer. Reduced motion drops
 * every movement while keeping the ink changes.
 */
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { cn } from '../../lib/utils.ts';
import { announce } from '../../sdk/core/kernel/announce.ts';
import { isComposing } from '../../sdk/core/kernel/events.ts';
import { useLayer } from '../../sdk/react/useLayer.ts';
import { Icon } from '../../styles/Icons.tsx';
import { Tooltip } from '../tooltip/Tooltip.tsx';
import { ACC_ACTION_GLYPH, HeaderIconButton } from './HeaderIconButton.tsx';
import { ACC_FOCUS_RING } from './hoverInk.ts';
import {
  INLINE_DELETE_LID_CLOSE,
  INLINE_DELETE_LID_OPEN,
  INLINE_DELETE_SHELL_EASE,
  INLINE_DELETE_SHELL_MS,
} from './InlineDeleteButton.tsx';

/** The run's 36px action target and 2px gap (`gap-0.5`), matching `InlineDeleteButton`. */
const TARGET = 36;
const RUN_GAP = 2;
/** The drawer width: 2px gap plus two 36px targets around 28px discs. */
export const INLINE_ADD_DRAWER_WIDTH = RUN_GAP + TARGET * 2;
/** The drawer glyphs: the icon ramp's small step (16px). */
const DRAWER_GLYPH = 16;

const GLYPH_STROKE = 1.3;
const GLYPH_CENTER = { originX: '10px', originY: '10px', transformBox: 'view-box' } as const;
/**
 * Clean-room 20x20 checkmark path balanced to match `close`, `edit`, and `InlineDeleteGlyph` (12.55x9.3px ink box
 * centered on (10.0, 10.0), 1.3px stroke, round caps and joins, 2:1 leg ratio with a crisp ~92° vertex).
 */
const CHECK_PATH = 'M4.4 10.2L8.15 13.95L15.65 5.95';

/**
 * Custom 20x20 geometric checkmark glyph balanced to match `close`, `edit`, and `InlineDeleteGlyph`. When `armed`,
 * the checkmark lifts subtly on `INLINE_DELETE_LID_OPEN` (instant under reduced motion) while the trigger shifts to
 * `accent-fixed`.
 */
export const InlineConfirmAddGlyph: React.FC<{
  /** Glyph size supplied by `HeaderIconButton`, never overridden at call sites. */
  size?: number;
  armed?: boolean;
}> = ({ size = ACC_ACTION_GLYPH, armed = false }) => {
  const reduce = !!useReducedMotion();
  const spring = reduce ? { duration: 0 } : armed ? INLINE_DELETE_LID_OPEN : INLINE_DELETE_LID_CLOSE;

  return (
    <svg
      aria-hidden
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth={GLYPH_STROKE}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="shrink-0 overflow-visible"
      data-inline-add-glyph=""
    >
      <motion.g
        initial={false}
        animate={{ y: armed ? -0.4 : 0, scale: armed ? 1.06 : 1 }}
        transition={spring}
        style={GLYPH_CENTER}
        data-inline-add-body=""
      >
        <path d={CHECK_PATH} data-inline-add-check="" />
      </motion.g>
    </svg>
  );
};

export interface InlineConfirmAddButtonProps {
  /** Trigger DOM id; Confirm takes `<id>-confirm`, Back out `<id>-back-out`, and the drawer `<id>-drawer`. */
  id: string;
  /** Idle trigger accessible name (`aria-label`); also its tooltip unless `tooltip` is given. */
  label: string;
  /** Optional idle trigger hover/focus tooltip when shorter or more general than `label`. */
  tooltip?: React.ReactNode;
  /** Armed trigger tooltip and aria-label. */
  cancelArmLabel: string;
  /** Confirm disc tooltip and aria-label. */
  confirmLabel: string;
  /** Back-out disc tooltip and aria-label. */
  backOutLabel: string;
  /** Drawer aria-label and screen-reader announcement on arm. */
  promptLabel: string;
  /** Runs when the person activates the Confirm disc. */
  onConfirm: () => void;
  /** Disables the trigger with this reason as its tooltip and prevents arming. */
  disabledReason?: string;
  /** Called on every arm and disarm transition (including unmount while armed). */
  onArmedChange?: (armed: boolean) => void;
  /** Extra `data-*` attributes forwarded onto the trigger button. */
  triggerData?: Record<`data-${string}`, string>;
}

export const InlineConfirmAddButton: React.FC<InlineConfirmAddButtonProps> = ({
  id,
  label,
  tooltip,
  cancelArmLabel,
  confirmLabel,
  backOutLabel,
  promptLabel,
  onConfirm,
  disabledReason,
  onArmedChange,
  triggerData,
}) => {
  const [armedState, setArmedState] = useState(false);
  if (armedState && disabledReason) setArmedState(false);
  const armed = armedState;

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

  const told = useRef(false);
  useLayoutEffect(() => {
    if (told.current === armed) return;
    told.current = armed;
    if (!armed && drawerRef.current?.contains(document.activeElement)) {
      rootRef.current?.querySelector<HTMLElement>('[data-inline-add-trigger]')?.focus({ preventScroll: true });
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
    announce(promptLabel);
  };
  const disarm = () => setArmed(false);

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

  const onKeyDown = (e: React.KeyboardEvent<HTMLSpanElement>) => {
    if (!armed || e.key !== 'Escape' || isComposing(e)) return;
    e.preventDefault();
    e.stopPropagation();
    disarm();
  };

  const drawn = armed || moving;
  return (
    <span
      ref={rootRef}
      className="flex items-center"
      data-inline-add-confirm=""
      data-armed={armed ? '' : undefined}
      data-sdk-own-escape={armed ? '' : undefined}
      onKeyDown={onKeyDown}
    >
      <HeaderIconButton
        {...triggerData}
        id={id}
        icon={<InlineConfirmAddGlyph armed={armed} />}
        label={armed ? cancelArmLabel : label}
        tooltip={armed ? undefined : tooltip}
        disabledReason={disabledReason}
        aria-expanded={disabledReason ? undefined : armed}
        aria-controls={disabledReason ? undefined : drawerId}
        data-inline-add-trigger=""
        className={armed ? '!text-[color:var(--sys-color-accent-fixed)]' : undefined}
        onClick={() => (armed ? disarm() : arm())}
      />
      <span
        ref={drawerRef}
        id={drawerId}
        role="group"
        aria-label={promptLabel}
        aria-hidden={!armed}
        inert={!armed}
        data-inline-add-drawer=""
        className={cn('flex shrink-0 justify-end', armed && !moving ? 'overflow-visible' : 'overflow-hidden')}
        style={{
          width: armed ? INLINE_ADD_DRAWER_WIDTH : 0,
          visibility: armed ? 'visible' : 'hidden',
          transition: reduce
            ? 'none'
            : `width ${INLINE_DELETE_SHELL_MS}ms ${INLINE_DELETE_SHELL_EASE}, visibility 0s linear ${armed ? 0 : INLINE_DELETE_SHELL_MS}ms`,
        }}
      >
        <span
          className="flex shrink-0 items-center justify-end"
          style={{
            width: INLINE_ADD_DRAWER_WIDTH,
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
                  data-inline-add-accept=""
                  tabIndex={armed ? 0 : -1}
                  onClick={onConfirm}
                  className={cn(
                    'relative m-1 flex size-7 shrink-0 items-center justify-center rounded-full bg-ui-accent text-ui-on-surface ui-state-layer',
                    "before:absolute before:-inset-1 before:rounded-full before:content-['']",
                    ACC_FOCUS_RING,
                  )}
                >
                  <Icon aria-hidden size={DRAWER_GLYPH}>
                    check
                  </Icon>
                </button>
              </Tooltip>
              <Tooltip content={backOutLabel}>
                <button
                  id={`${id}-back-out`}
                  type="button"
                  aria-label={backOutLabel}
                  data-inline-add-back-out=""
                  tabIndex={armed ? 0 : -1}
                  onClick={disarm}
                  className={cn(
                    'relative m-1 flex size-7 shrink-0 items-center justify-center rounded-full text-ui-on-surface-variant',
                    'transition-colors duration-short3 ease-standard motion-reduce:transition-none hover:bg-ui-state-hover active:bg-ui-state-pressed',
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
