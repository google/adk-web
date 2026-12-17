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

import { useCallback, useLayoutEffect, useRef, type RefCallback, type RefObject } from 'react';
import { bindLayer, type BindLayerOptions } from '../core/popups/bindLayer.ts';
import { onModalLayerClose } from '../core/popups/layers.ts';

type Flag = boolean | (() => boolean);

export interface UseLayerOptions
  extends Omit<BindLayerOptions, 'trigger' | 'active' | 'dismissible' | 'modal' | 'closeOnFocusOut' | 'closeOnBlur' | 'closeOnOutsidePress' | 'closeOnEscape'> {
  /** Whether the layer is open now. Pass `presence.phase === 'open'`, so a closing layer hears nothing. Defaults to true. */
  active?: boolean;
  /** Whether a dismissal may close it. Defaults to true. */
  dismissible?: boolean;
  modal?: Flag;
  closeOnFocusOut?: Flag;
  closeOnBlur?: Flag;
  closeOnOutsidePress?: Flag;
  closeOnEscape?: boolean | 'inside';
  /**
   * The element that opened it. An element re-binds the layer when it changes (it decides the parent layer); a ref is
   * read on every press.
   */
  trigger?: HTMLElement | null | RefObject<HTMLElement | null>;
}

const flag = (value: Flag | undefined, fallback: boolean) => (typeof value === 'function' ? value() : (value ?? fallback));

/**
 * `bindLayer` as a ref: the element joins the layer stack while mounted. Callbacks and flags are read fresh on every
 * event; a trigger element that changes binds the layer again, under its new parent.
 */
export function useLayer(options: UseLayerOptions): RefCallback<HTMLElement> {
  const latest = useRef(options);
  const triggerEl = options.trigger && !('current' in options.trigger) ? options.trigger : null;
  // A ref forwarder that calls the ref with `null` and drops the cleanup it got (the kit Tooltip, HeaderIconButton) must
  // not leave a layer in the stack: the binding is torn down on `null`, on a new element, and by React's cleanup,
  // whichever comes first (review XG-05). `trigger` is the element a ref trigger held when the layer bound.
  const bound = useRef<{ el: HTMLElement; release: () => void; trigger: HTMLElement | null; rebind: () => void } | null>(null);
  const wasActive = useRef(false);
  useLayoutEffect(() => {
    const activeNow = options.active ?? true;
    if (wasActive.current && !activeNow && flag(options.modal, false)) onModalLayerClose();
    wasActive.current = activeNow;
    latest.current = options;
    // A ref trigger whose element changed while the layer stays (the trigger moved into a panel): bind again, so the
    // layer nests under the layer its trigger sits in now (review wave3-xfamily XF-09). Refs are set before this runs.
    const entry = bound.current;
    const ref = options.trigger && 'current' in options.trigger ? options.trigger : null;
    if (entry && ref && ref.current && ref.current !== entry.trigger) entry.rebind();
  });
  return useCallback<RefCallback<HTMLElement>>(
    (el) => {
      if (bound.current && bound.current.el !== el) {
        const previous = bound.current;
        bound.current = null;
        previous.release();
      }
      if (!el || bound.current) return;
      const triggerNow = () => {
        const trigger = latest.current.trigger;
        return trigger && 'current' in trigger ? trigger.current : (trigger ?? null);
      };
      const bind = () => bindLayer(el, {
        trigger: triggerEl ?? triggerNow,
        anchor: () => {
          const anchor = latest.current.anchor;
          return typeof anchor === 'function' ? anchor() : (anchor ?? null);
        },
        modal: () => flag(latest.current.modal, false),
        closeOnFocusOut: () => flag(latest.current.closeOnFocusOut, false),
        closeOnBlur: () => flag(latest.current.closeOnBlur, false),
        closeOnOutsidePress: () => flag(latest.current.closeOnOutsidePress, true),
        closeOnEscape: () => latest.current.closeOnEscape ?? true,
        contains: (target) => latest.current.contains?.(target) ?? false,
        active: () => latest.current.active ?? true,
        dismissible: () => latest.current.dismissible ?? true,
        onDismissAttempt: (reason, event) => latest.current.onDismissAttempt?.(reason, event),
        onDismiss: (reason, event) => latest.current.onDismiss(reason, event),
      });
      let unbind = bind();
      const entry = {
        el,
        trigger: triggerNow(),
        release: () => unbind(),
        rebind: () => {
          unbind();
          unbind = bind();
          entry.trigger = triggerNow();
        },
      };
      bound.current = entry;
      return () => {
        if (bound.current === entry) bound.current = null;
        entry.release();
      };
    },
    [triggerEl],
  );
}
