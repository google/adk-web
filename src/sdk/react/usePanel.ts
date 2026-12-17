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

import { useCallback, useLayoutEffect, useState, useSyncExternalStore, type Ref, type RefCallback } from 'react';
import type { PresencePhase } from '../core/kernel/attrs.ts';
import { createChange, type ChangeDetails } from '../core/kernel/change.ts';
import { reducedMotionOf, type Feedback } from '../core/kernel/feedback.ts';
import { createStore } from '../core/kernel/store.ts';
import { bindPanel } from '../core/motion/panel.ts';
import { setRef } from './composeRefs.ts';
import { mergeProps } from './mergeProps.ts';
import { useDestroyOnUnmount } from './useDestroyOnUnmount.ts';
import { useStableId } from './useStableId.ts';

/** Why a panel opened or closed: the trigger, find in page, or code. */
export type PanelReason = 'trigger-press' | 'find-in-page' | 'imperative';

export interface UsePanelOptions {
  /** Controlled open state. */
  open?: boolean;
  defaultOpen?: boolean;
  /** Hears every request to open or close. Cancel it (`details.cancel()`) to refuse an uncontrolled one. */
  onOpenChange?: (open: boolean, details: ChangeDetails<PanelReason>) => void;
  /** The trigger can't toggle (it stays focusable, with `aria-disabled`). */
  disabled?: boolean;
  /** A closed panel stays findable with `hidden="until-found"`; a match opens it at once. */
  findable?: boolean;
  /** Whether closing plays the exit before the panel hides. Defaults to true. */
  exit?: boolean;
  /** The panel is a `region` labelled by its trigger (an accordion with few sections). Defaults to false. */
  region?: boolean;
  /** Reduced motion: opens and closes at once. */
  feedback?: Feedback;
  /** The opening or closing finished. */
  onSettled?: (open: boolean) => void;
  /** The id the part ids derive from. Defaults to a stable generated id. */
  id?: string;
}

type UserProps = Record<string, unknown> & { ref?: Ref<HTMLElement> };

export interface UsePanelResult {
  open: boolean;
  /** `open`, `closing` while the exit plays, `closed` once hidden. */
  phase: PresencePhase;
  /** Props for the trigger button: `aria-expanded`, `aria-controls`, the click. */
  triggerProps(user?: UserProps): Record<string, unknown>;
  /** Props for the panel: its id, `hidden` once closed, `data-state`, `inert` while closing, and the ref that binds it. */
  panelProps(user?: UserProps): Record<string, unknown> & { ref: RefCallback<HTMLElement> };
  setOpen(open: boolean, event?: Event): void;
  toggle(event?: Event): void;
  ids: { trigger: string; panel: string };
}

type PanelState = { open: boolean; phase: PresencePhase };

function createKit(initial: UsePanelOptions) {
  let options = initial;
  let bound: HTMLElement | null = null;
  // The binding of the element bound now; run on unmount, and also when a ref forwarder calls the ref with null or a
  // new element instead of running the cleanup it was given (the kit Tooltip clones its child with its own ref).
  let teardown: (() => void) | undefined;
  let userRef: Ref<HTMLElement> | undefined;
  let attached: { ref: Ref<HTMLElement> | undefined; cleanup: (() => void) | undefined } | null = null;
  // The panel binding's listeners: told after each render too, so an option no store change reports (`findable`)
  // applies at once.
  const nudges = new Set<() => void>();
  const destroyers: (() => void)[] = [];
  const open0 = initial.open ?? initial.defaultOpen ?? false;
  const store = createStore<PanelState>({ open: open0, phase: open0 ? 'open' : 'closed' });
  const change = createChange<UsePanelOptions, PanelState>({
    store,
    options: () => options,
    isControlled: (key) => key === 'open' && options.open !== undefined,
  });
  const plays = () => (options.exit ?? true) && !reducedMotionOf(options.feedback) && bound !== null;
  // The binding reads the latest options' reduced motion, not the one it was bound with.
  const feedback: Feedback = { reducedMotion: () => reducedMotionOf(options.feedback) };

  // First listener, so the phase is right before the panel binding hears the change.
  destroyers.push(
    store.subscribe((state, previous) => {
      if (state.open === previous.open) return;
      store.set({ phase: state.open ? 'open' : plays() ? 'closing' : 'closed' });
    }),
  );

  const request = (open: boolean, reason: PanelReason, event?: Event) => change('open', open, { reason, event });

  const attachUser = (el: HTMLElement) => {
    attached = { ref: userRef, cleanup: setRef(userRef, el) };
  };
  const detachUser = () => {
    if (!attached) return;
    const { ref, cleanup } = attached;
    attached = null;
    if (cleanup) cleanup();
    else setRef(ref, null);
  };

  const ref: RefCallback<HTMLElement> = (el) => {
    teardown?.();
    if (!el) return;
    bound = el;
    const leave = bindPanel(el, {
      open: () => store.get().open,
      subscribe: (listener) => {
        const off = store.subscribe(listener);
        nudges.add(listener);
        return () => {
          off();
          nudges.delete(listener);
        };
      },
      exit: () => options.exit ?? true,
      findable: () => options.findable ?? false,
      reveal: (event) => request(true, 'find-in-page', event),
      settled: (open) => options.onSettled?.(open),
      exited: () => {
        if (!store.get().open) store.set({ phase: 'closed' });
      },
      feedback,
    });
    attachUser(el);
    let done = false;
    const own = () => {
      if (done) return;
      done = true;
      if (teardown === own) teardown = undefined;
      leave();
      if (bound === el) bound = null;
      detachUser();
    };
    teardown = own;
    return own;
  };

  return {
    store,
    ref,
    request,
    /** Notes the user's ref in render; `setOptions` (after commit) hands it the panel when it changed. */
    setUserRef(next: Ref<HTMLElement> | undefined) {
      userRef = next;
    },
    setOptions(next: UsePanelOptions) {
      options = next;
      if (bound && attached && attached.ref !== userRef) {
        detachUser();
        attachUser(bound);
      }
      if (next.open !== undefined && store.get().open !== next.open) store.set({ open: next.open });
      nudges.forEach((listener) => listener());
    },
    options: () => options,
    plays,
    destroy: () => {
      teardown?.();
      destroyers.splice(0).forEach((cleanup) => cleanup());
    },
  };
}

/**
 * A panel that shows and hides with a trigger, without a primitive: the disclosure pattern, and each section of an
 * accordion. Controlled or uncontrolled `open`, an exit that plays before `hidden` (the panel stays mounted, so a
 * reopen during the exit just turns around), find in page through `hidden="until-found"`, focus back to the trigger
 * when the panel closes around it, reduced motion. Style the fold with `data-starting-style`, `data-ending-style` and
 * the `--sdk-panel-height` variable (docs/motion.md).
 */
export function usePanel(options: UsePanelOptions = {}): UsePanelResult {
  const [kit] = useState(() => createKit(options));
  const id = useStableId(options.id, 'sdk-panel');
  useLayoutEffect(() => {
    kit.setOptions(options);
  });
  const state = useSyncExternalStore(kit.store.subscribe, kit.store.get, kit.store.get);
  useDestroyOnUnmount(kit.destroy);

  const open = options.open ?? state.open;
  // A controlled close shows in this render, before the store hears it: as `closing` when the exit will play, so the
  // panel is never hidden before its exit measures it.
  const phase: PresencePhase = open ? 'open' : state.phase === 'open' ? (kit.plays() ? 'closing' : 'closed') : state.phase;
  const ids = { trigger: `${id}-trigger`, panel: `${id}-panel` };
  const setOpen = useCallback((next: boolean, event?: Event) => void kit.request(next, 'imperative', event), [kit]);

  return {
    open,
    phase,
    ids,
    setOpen,
    toggle: (event) => void kit.request(!kit.store.get().open, 'imperative', event),
    triggerProps(user) {
      const ours = {
        id: ids.trigger,
        'aria-expanded': open,
        'aria-controls': ids.panel,
        'aria-disabled': options.disabled ? true : undefined,
        onClick: (event: { nativeEvent: Event }) => {
          if (kit.options().disabled) return;
          kit.request(!kit.store.get().open, 'trigger-press', event.nativeEvent);
        },
      };
      return mergeProps(ours, user);
    },
    panelProps(user) {
      const { ref: ownRef, ...rest } = user ?? {};
      kit.setUserRef(ownRef);
      const ours = {
        id: ids.panel,
        role: options.region ? 'region' : undefined,
        'aria-labelledby': options.region ? ids.trigger : undefined,
        'data-state': phase,
        hidden: phase === 'closed' ? true : undefined,
        inert: phase === 'closing' ? true : undefined,
        'aria-hidden': phase === 'closing' ? true : undefined,
      };
      return { ...mergeProps(ours, rest), ref: kit.ref };
    },
  };
}
