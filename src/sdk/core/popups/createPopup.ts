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

// A popup an agent puts together: `createPopup` in a primitive's `api`, its state from `popupState`, its parts from
// `popupSlots` (or one builder per part), and a preset (`presets.ts`) that carries what its WAI-ARIA pattern needs.
// It composes the popups family's exemplars: `bindLayer` (Escape, outside press, nesting), `createPresence` (the exit),
// `createFocusReturn`, plus `createModal` (trap, inert, scroll lock), `createHoverIntent` and the page's one hover slot,
// and `position` from core/positioning.

import type { PresencePhase } from '../kernel/attrs.ts';
import { createChange, type ChangeDetails } from '../kernel/change.ts';
import type { Controller } from '../kernel/controller.ts';
import { canFocus, focusElement, tabbables } from '../kernel/dom.ts';
import { reducedMotionOf, type Feedback } from '../kernel/feedback.ts';
import { isFocusFromKeyboard, isFocusRestoring } from '../kernel/inputSource.ts';
import type { PrimitiveContext } from '../kernel/primitive.ts';
import { position, type PositionOptions, type PositionResult, type Positioner } from '../positioning/position.ts';
import { bindLayer, type LayerDismissReason } from './bindLayer.ts';
import { createFocusReturn } from './focusReturn.ts';
import { claimHover, createHoverIntent, forgetHover, glideFrom, releaseHover, type HoverEdge, type HoverIntent, type HoverRect } from './hover.ts';
import { insideLayerTree, topModalLayer } from './layers.ts';
import { createModal } from './modal.ts';
import { bindPersistentLayer } from './persistentLayer.ts';
import { createPresence, type Presence } from './presence.ts';
import { atTabEdge, entryStop, hasInnerParts, letFieldTakeTab } from './tabEdges.ts';

/** Why a popup opened or closed. The dismissals match `LayerDismissReason`. */
export type PopupReason =
  | 'trigger-press'
  | 'trigger-hover'
  | 'trigger-focus'
  | 'close-press'
  | 'escape-key'
  | 'outside-press'
  | 'focus-out'
  | 'window-blur'
  | 'tab-key'
  | 'pointer-leave'
  | 'handoff'
  | 'scroll'
  | 'imperative';

/** The roles a popup's content takes. */
export type PopupRole = 'dialog' | 'alertdialog' | 'tooltip';

/** Where focus goes as the popup opens: the first control (or the content), the content itself, nowhere, or a pick. */
export type PopupInitialFocus = 'auto' | 'content' | 'none' | (() => HTMLElement | null | undefined);

/**
 * What a popup is, as a value: its role, how it opens, whether it is modal, how its trigger points at it, its focus
 * and dismissal rules, its hover timing and its placement. The presets in `presets.ts` are the ones ACC uses.
 */
export interface PopupPreset {
  /** Kebab case: names the primitive (`definePopup`) and the `data-sdk-preset` attribute. */
  name: string;
  role: PopupRole;
  /** `press`: the trigger toggles it. `hover`: a resting pointer and keyboard focus open it. */
  opens: 'press' | 'hover';
  /** Traps Tab, makes the page inert, locks scrolling, swallows the outside press. */
  modal: boolean;
  /** The trigger's `aria-haspopup`, for a press preset. */
  haspopup?: 'dialog' | 'true';
  /**
   * How the trigger points at the content: `controls` (`aria-controls` and `aria-expanded`), `describedby` (a
   * tooltip: the trigger's description), `details` (a hover card: `aria-details`, plus `aria-describedby` at its
   * description part).
   */
  link: 'controls' | 'describedby' | 'details';
  initialFocus: PopupInitialFocus;
  /** Whether focus inside the content goes back to the trigger as it closes. */
  returnFocus: boolean;
  closeOnOutsidePress: boolean;
  /**
   * A press outside closes it and goes no further: the page under the pointer never gets it (a column header does not
   * sort), as a kit menu's backdrop did. The popup stays non-modal otherwise (no trap, no inert page). Defaults to false.
   */
  consumeOutsidePress?: boolean;
  closeOnFocusOut: boolean;
  closeOnEscape: boolean | 'inside';
  /** A press on the trigger closes it (a tooltip). */
  closeOnTriggerPress?: boolean;
  /**
   * Tab from the trigger goes into the content (portaled elsewhere), Shift+Tab from its first control comes back,
   * and Tab past its last control goes on to what follows the trigger (a hover card, a non-modal popover).
   */
  tabIntoContent?: boolean;
  /** Hover timing, for a hover preset: ACC opens at once (0) and leaves after its grace. */
  hover?: { openDelay: number; closeDelay: number; bridge: boolean };
  /**
   * The exit: `css` waits for the element's exit animation; `instant` is gone in the same frame (the tooltip's
   * instant leave); `fade-on-leave` fades only when the pointer left and is gone at once otherwise (ACC
   * hover cards: Escape, a press, a hand-off or a scroll take it down at once).
   */
  exit: 'css' | 'instant' | 'fade-on-leave';
  /** Placement beside the trigger, or null for a popup the page places (a dialog, a side panel). */
  placement: (() => PositionOptions) | null;
  /** Stays live over modals and never dismisses on presses elsewhere (`bindPersistentLayer`): a side panel. */
  persistent?: boolean;
}

/** The methods a controller reaches: open or close a popup from a shortcut, an agent or a test. */
export interface PopupControllerMethods {
  [method: string]: (...args: never[]) => unknown;
  isOpen(): boolean;
  open(reason?: PopupReason): boolean;
  close(reason?: PopupReason): boolean;
  toggle(): boolean;
}

/** A handle for code outside the component: `createController<PopupControllerMethods>()`, passed as `controller`. */
export type PopupController = Controller<PopupControllerMethods>;

/** The options a popup primitive reads. */
export interface PopupOptions {
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean, details: ChangeDetails<PopupReason>) => void;
  /** Once the exit finished (`closed`) or the popup opened. */
  onOpenChangeComplete?: (open: boolean) => void;
  /** Nothing opens it. */
  disabled?: boolean;
  /** When false, Escape and outside presses go to `onDismissAttempt` instead of closing it. */
  dismissible?: boolean;
  onDismissAttempt?: (reason: LayerDismissReason, event: Event) => void;
  /** Overrides the preset's `modal`. */
  modal?: boolean;
  /** Merged over the preset's placement. */
  placement?: PositionOptions;
  /** Overrides the preset's initial focus. Opening on hover never moves focus. */
  initialFocus?: PopupInitialFocus;
  /**
   * Where focus goes as it closes with focus inside: back to what opened it (`'trigger'`, the default) or nowhere
   * (`'none'`). A function does not replace the trigger: it names the target for the case that what opened the popup
   * can no longer take focus (it left the page), ahead of the neighbor row and the modal below.
   */
  finalFocus?: 'trigger' | 'none' | (() => HTMLElement | null | undefined);
  /** Override the preset's hover timing, in ms. */
  openDelay?: number;
  closeDelay?: number;
  /**
   * Overrides the preset's bridge (`hover.bridge`): whether the popup stays while the pointer crosses from the trigger
   * onto it. For a tooltip it also lets the tip take the pointer: WCAG 1.4.13 hoverable. Off for ACC's tooltips, which
   * follow the product canon (a plain tip takes no pointer and leaves with the pointer, tooltips.01 and .07).
   */
  hoverable?: boolean;
  /** Who ends the exit: `css` (default) or `external` (framer-motion's `onExitComplete` calls `api.presence.done()`). */
  exit?: 'css' | 'external';
  feedback?: Feedback;
  controller?: PopupController;
}

/** The state a popup keeps. `popupState` makes it. */
export interface PopupState {
  /** Whether it is open. False as soon as it starts closing; `phase` says when it may unmount. */
  open: boolean;
  phase: PresencePhase;
  /** Whether a title part renders (it names the content). */
  titled: boolean;
  /** Whether a description part renders (it describes the content, or a hover card's trigger). */
  described: boolean;
  /** How the current exit runs: `fade` or `instant`. Style `data-exit="instant"` with no transition. */
  exit: 'fade' | 'instant';
}

/** The starting state from the primitive's options. */
export function popupState(options: Pick<PopupOptions, 'open' | 'defaultOpen'>): PopupState {
  const open = options.open ?? options.defaultOpen ?? false;
  return { open, phase: open ? 'open' : 'closed', titled: false, described: false, exit: 'fade' };
}

/** What `createPopup` returns: the api a popup primitive exposes, and what its parts call. */
export interface Popup {
  readonly preset: PopupPreset;
  readonly presence: Presence;
  isOpen(): boolean;
  /** Asks to open or close. Returns whether the request went through. */
  setOpen(open: boolean, reason?: PopupReason, event?: Event): boolean;
  open(reason?: PopupReason, event?: Event): boolean;
  close(reason?: PopupReason, event?: Event): boolean;
  toggle(event?: Event): boolean;
  /** Whether the popup is modal now (the option, else the preset). */
  modal(): boolean;
  /** Whether a pointer crossing from the trigger keeps it, and a tooltip takes the pointer (the option, else the preset). */
  hoverable(): boolean;
  /** Part plumbing. */
  readonly parts: PopupPartHooks;
}

/** What the part builders in `popupSlots.ts` call. Not for app code. */
export interface PopupPartHooks {
  bindTrigger(el: HTMLElement): () => void;
  bindContent(el: HTMLElement): () => void;
  bindArrow(el: HTMLElement): () => void;
  bindTitle(): () => void;
  bindDescription(): () => void;
  triggerPress(event: Event): void;
  triggerPointerDown(event: PointerEvent): void;
  triggerKeydown(event: KeyboardEvent, el: HTMLElement): void;
  contentKeydown(event: KeyboardEvent, el: HTMLElement): void;
  focusIn(event: FocusEvent, on: 'trigger' | 'content'): void;
  focusOut(event: FocusEvent, on: 'trigger' | 'content'): void;
  /** What had focus when a controlled `open` turned true, read before the content mounted (`usePopup` calls it in render). */
  noteOpener(el: Element | null): void;
}

const edgeOf = (result: PositionResult): HoverEdge => ({
  x: result.origin.x === 'left' ? 'start' : result.origin.x === 'right' ? 'end' : 'center',
  y: result.origin.y,
});

const focusVisible = (el: Element) => {
  try {
    return el.matches(':focus-visible');
  } catch {
    return false;
  }
};

/** Where focus goes in a focus change: the `focusout` event's `relatedTarget`, the `focusin` event's target. */
const destinationOf = (event: FocusEvent): Element | null => {
  const to = event.type === 'focusout' || event.type === 'blur' ? event.relatedTarget : event.target;
  return to instanceof Element && to !== to.ownerDocument.body ? to : null;
};

/**
 * The popup behavior for a primitive's `api`. Reads `open`, `defaultOpen`, `onOpenChange` and the rest of
 * `PopupOptions` from the primitive's options, and writes `open`, `phase`, `titled`, `described` and `exit` in its
 * store (`popupState`).
 *
 * ```ts
 * const popover = definePrimitive({
 *   name: 'popover',
 *   state: popupState,
 *   sync: (o) => (o.open === undefined ? {} : { open: o.open }),
 *   api: (context) => createPopup(context, { preset: popoverPreset }),
 *   parts: popupSlots,
 * });
 * ```
 */
export function createPopup<O extends PopupOptions, S extends PopupState>(
  context: PrimitiveContext<O, S>,
  init: { preset: PopupPreset },
): Popup {
  const { preset } = init;
  const store = context.store as unknown as PrimitiveContext<PopupOptions, PopupState>['store'];
  const options = () => context.options() as PopupOptions;
  const change = createChange(context as unknown as PrimitiveContext<PopupOptions, PopupState>);
  const presence = createPresence({
    open: store.get().open,
    get exit() {
      return options().exit;
    },
    get feedback() {
      return options().feedback;
    },
  });
  const focusReturn = createFocusReturn();
  const modalEffects = createModal();
  const token = Symbol(preset.name);

  let trigger: HTMLElement | null = null;
  let content: HTMLElement | null = null;
  let arrow: HTMLElement | null = null;
  let positioner: Positioner | null = null;
  let releaseModal: (() => void) | null = null;
  let openedFor = false;
  let glideOrigin: HoverRect | null = null;
  let hovering = false;
  let pressFocus = false;
  let returning = false;
  let reportedOpen = false;
  let titles = 0;
  // Why the open close happened, for the exit; a controlled close the app made reads as `imperative`.
  let closeReason: PopupReason = 'imperative';
  /** Why the current exit started, kept past `closeReason`'s reset for the focus return at its end. */
  let exitReason: PopupReason = 'imperative';
  // Where focus went when a focus-out closed it (read in `closed`): focus that moved on is never pulled back.
  let focusLeftTo: Element | null = null;
  let descriptions = 0;

  const isModal = () => options().modal ?? preset.modal;
  const isHoverable = () => options().hoverable ?? preset.hover?.bridge ?? false;
  const isOpen = () => store.get().open;

  const hover: HoverIntent | null = preset.hover
    ? createHoverIntent({
        openDelay: () => options().openDelay ?? preset.hover?.openDelay ?? 0,
        closeDelay: () => options().closeDelay ?? preset.hover?.closeDelay ?? 0,
        bridge: isHoverable,
        trigger: () => trigger,
        content: () => content,
        isOpen,
        onOpen: (event) => {
          setOpen(true, 'trigger-hover', event);
        },
        onClose: (event) => {
          setOpen(false, 'pointer-leave', event);
        },
      })
    : null;

  // Where focus goes back to, for the open under way: the trigger for a press or a hover, where the person was for a
  // controller (a shortcut), or what had focus when a controlled `open` turned true (`noteOpener`).
  let captureFrom: Element | null = null;
  let opener: Element | null = null;
  // Inside the content or a layer it opened; the trigger counts as the layer's for presses, not here.
  const inContent = (node: Node) => !!content && insideLayerTree(content, node) && !trigger?.contains(node);
  const activeOutside = (): Element | null => {
    if (typeof document === 'undefined') return null;
    const active = document.activeElement;
    if (!active || active === document.body) return null;
    return inContent(active) ? null : active;
  };

  // The side effects of a change run when the store's `open` actually changes, never on the request: a change the
  // owner refused (a controlled `open` it kept, a `details.cancel()`) touches neither the hover slot nor focus return,
  // and a controlled open from the app captures focus too (review XG-02).
  function setOpen(open: boolean, reason: PopupReason = 'imperative', event?: Event): boolean {
    if (open && options().disabled) return false;
    if (open === isOpen()) return false;
    const before = closeReason;
    if (open) captureFrom = reason === 'imperative' ? (activeOutside() ?? trigger) : trigger;
    else {
      closeReason = reason;
      focusLeftTo = reason === 'focus-out' && event instanceof FocusEvent ? destinationOf(event) : null;
    }
    const went = change('open', open, { reason, event });
    if (!went) {
      captureFrom = null;
      closeReason = before;
    }
    return went;
  }

  const onOpenChanged = (open: boolean) => {
    if (open) {
      const from = captureFrom ?? opener ?? activeOutside();
      captureFrom = opener = null;
      focusReturn.capture(from ?? undefined, { exclude: inContent });
      if (preset.opens === 'hover') {
        glideOrigin = claimHover(token, {
          dismiss: (why) => setOpen(false, why),
          el: () => content,
          // A scroll that takes the card down keeps the arrival so the next real move inside the trigger reopens it (S3-04).
          anchor: () => trigger,
          reopen: () => setOpen(true, 'trigger-hover'),
        });
      }
      return;
    }
    hover?.cancel();
    if (preset.opens === 'hover') {
      if (closeReason === 'handoff' || closeReason === 'scroll') forgetHover(token);
      else {
        releaseHover(token, () => {
          if (store.get().phase === 'closing') {
            store.set({ exit: 'instant' } as Partial<PopupState>);
            presence.done();
          }
        });
      }
    }
  };

  // ── Open-time work: done when the phase turns open with the content bound, undone when it leaves open ──
  const initialFocusTarget = (): HTMLElement | null => {
    const pick = options().initialFocus ?? preset.initialFocus;
    if (!content || pick === 'none') return null;
    if (typeof pick === 'function') return pick() ?? null;
    if (pick === 'content') return content;
    const preferred = content.querySelector<HTMLElement>('[data-sdk-autofocus], [autofocus]');
    if (canFocus(preferred)) return preferred;
    return tabbables(content)[0] ?? content;
  };

  const opened = () => {
    if (openedFor || !content || store.get().phase !== 'open') return;
    openedFor = true;
    exitReason = 'imperative';
    // Reopened during its exit: the element still carries the closing phase's `inert` until the next render, which
    // would leave initial focus nothing to land on. Drop it now; the render writes the same.
    if (content.getAttribute('data-state') === 'closing') {
      content.removeAttribute('inert');
      content.removeAttribute('aria-hidden');
      content.setAttribute('data-state', 'open');
    }
    if (isModal()) releaseModal = modalEffects.hold(content);
    // Opening on hover never moves focus; a press or a controller does, after the render that drops `inert`.
    const viaHover = preset.opens === 'hover';
    if (!viaHover) {
      queueMicrotask(() => {
        const el = content;
        if (!el || store.get().phase !== 'open') return;
        if (el.contains(el.ownerDocument.activeElement)) return;
        const target = initialFocusTarget();
        if (target) focusElement(target);
      });
    }
    if (!reportedOpen) {
      reportedOpen = true;
      options().onOpenChangeComplete?.(true);
    }
  };

  // When the recorded opener left the page and its layer had no trigger to stand in: the author's pick, else the same
  // control in the next row (a removal took the opener's row), else the modal now on top (a dialog opened from a
  // dialog whose button went away). Review wave5-fixes V5F-05.
  const finalFallback = (el: HTMLElement | null) => {
    const final = options().finalFocus;
    return { fallback: typeof final === 'function' ? final : undefined, defaultTarget: () => topModalLayer(el) };
  };

  // The content element left while open (StrictMode's second ref pass, or the owner unmounting it): let go of the page
  // effects so a re-bind takes them again, but leave focus return to the phase change.
  const unbound = () => {
    openedFor = false;
    releaseModal?.();
    releaseModal = null;
  };

  const closed = (reason: PopupReason = 'imperative') => {
    openedFor = false;
    releaseModal?.();
    releaseModal = null;
    const final = options().finalFocus ?? 'trigger';
    const leftTo = focusLeftTo;
    focusLeftTo = null;
    // Closed because the pointer left a card it opened: focus never moved, so it stays where it is. Focus on the page
    // body would read as focus that fell and land on the trigger, drawing its focus ring after a plain hover (as on
    // the Monitoring summary tiles). Focus inside the card (a keyboard user who tabbed in) still goes back.
    if (reason === 'pointer-leave' && !(content && content.contains(content.ownerDocument.activeElement))) {
      focusReturn.clear();
      return;
    }
    // Closed because focus moved to another control (Tab past a hover card's last action inside a modal, review
    // wave4-xfamily XJ-02): the `focusout` runs while the page body has focus, which would read as focus that fell.
    if (!preset.returnFocus || final === 'none' || (leftTo && leftTo.isConnected && !insideLayerTree(content, leftTo))) {
      focusReturn.clear();
      return;
    }
    const el = content;
    // Focus coming back to a hover trigger must not open it again (Escape would never dismiss it).
    returning = true;
    try {
      focusReturn.restore({
        within: (node) => (el ? insideLayerTree(el, node) : false),
        ...finalFallback(el),
      });
    } finally {
      returning = false;
    }
  };

  // Opened at creation (`defaultOpen`, a controlled `open: true` on mount): what has focus now is where it goes back.
  if (store.get().open) focusReturn.capture(activeOutside() ?? undefined);
  context.onDestroy(
    store.subscribe((state, previous) => {
      if (state.open === previous.open) return;
      onOpenChanged(state.open);
      presence.set(state.open);
    }),
  );
  context.onDestroy(
    presence.subscribe((phase) => {
      if (phase === 'closing') {
        // ACC hover surfaces fade only when the pointer left; a tooltip is gone at once.
        const instant = preset.exit === 'instant' || (preset.exit === 'fade-on-leave' && closeReason !== 'pointer-leave');
        exitReason = closeReason;
        closeReason = 'imperative';
        store.set({ exit: instant ? 'instant' : 'fade' } as Partial<PopupState>);
        if (instant) {
          store.set({ phase } as Partial<PopupState>);
          if (openedFor) closed(exitReason);
          presence.done();
          return;
        }
      }
      store.set({ phase } as Partial<PopupState>);
      if (phase === 'open') opened();
      else if (openedFor) closed(exitReason);
      if (phase === 'closed') {
        reportedOpen = false;
        options().onOpenChangeComplete?.(false);
      }
    }),
  );
  // Destroyed while open (a caller that renders `open ? <Dialog open /> : null`): no exit runs, so focus goes back here,
  // after a task, unless the person or the caller put it somewhere else by then (O3 request 4).
  let lastContent: HTMLElement | null = null;
  context.onDestroy(() => {
    if (store.get().phase === 'closed' || !preset.returnFocus || options().finalFocus === 'none' || typeof document === 'undefined') return;
    const from = lastContent;
    // A hover popup opened by pointer never moved focus into its content: unmounting it must not pull focus from the
    // page body onto its trigger (or a later element with the same id). Focus inside it still returns.
    if (preset.opens === 'hover' && !(from && from.contains(document.activeElement))) {
      focusReturn.clear();
      return;
    }
    setTimeout(() => {
      const active = document.activeElement;
      if (active && active !== document.body && active.isConnected && !from?.contains(active)) {
        focusReturn.clear();
        return;
      }
      focusReturn.restore(finalFallback(from));
    });
  });
  context.onDestroy(() => {
    releaseModal?.();
    hover?.destroy();
    forgetHover(token);
    presence.destroy();
  });

  // The controller: attached now, and again whenever the option names another one (review XF-13).
  const methods: PopupControllerMethods = {
    isOpen,
    open: (reason?: PopupReason) => setOpen(true, reason ?? 'imperative'),
    close: (reason?: PopupReason) => setOpen(false, reason ?? 'imperative'),
    toggle: () => setOpen(!isOpen(), 'imperative'),
  };
  let attachedTo: PopupController | undefined;
  let detach: (() => void) | null = null;
  const syncController = () => {
    const next = options().controller;
    if (next === attachedTo) return;
    detach?.();
    detach = null;
    attachedTo = next;
    if (next) detach = next.attach(methods);
  };
  syncController();
  context.onDestroy(context.onOptions(syncController));
  context.onDestroy(() => {
    detach?.();
    detach = null;
  });

  // Placed in the bind, before the first paint; an anchor with no box (jsdom, a hidden trigger) leaves it unplaced but
  // visible, so a checker still finds it.
  const placementOptions = (): PositionOptions => ({
    ...(preset.placement?.() ?? {}),
    ...(options().placement ?? {}),
    arrow: () => arrow,
    feedback: options().feedback,
    onPlace: (result) => {
      if (!glideOrigin || !content) return;
      const from = glideOrigin;
      glideOrigin = null;
      glideFrom(content, from, edgeOf(result), { reducedMotion: reducedMotionOf(options().feedback) });
    },
  });

  // Tab order around a portaled content: the element after the trigger, outside the content. Without a trigger, Tab
  // goes on from what had focus as it opened, where focus would return.
  const afterTrigger = (): HTMLElement | null => {
    const from = trigger ?? focusReturn.target();
    if (!from) return null;
    const order = tabbables(from.ownerDocument.body).filter((el) => !content?.contains(el));
    const index = order.indexOf(from);
    return index === -1 ? null : (order[index + 1] ?? null);
  };

  // Placement needs both the content and the trigger, whichever binds last (content first when it renders earlier in
  // the tree; review XF-13).
  const syncPositioner = () => {
    if (positioner || !preset.placement || !content || !trigger) return;
    positioner = position(() => trigger, content, placementOptions);
  };
  const stopPositioner = () => {
    positioner?.();
    positioner = null;
  };

  const parts: PopupPartHooks = {
    bindTrigger(el) {
      trigger = el;
      syncPositioner();
      const enter = (event: Event) => {
        hovering = true;
        hover?.enter(event, 'trigger');
      };
      const leave = (event: Event) => {
        hovering = false;
        hover?.leave(event, 'trigger');
      };
      if (hover) {
        el.addEventListener('pointerenter', enter);
        el.addEventListener('pointerleave', leave);
      }
      return () => {
        el.removeEventListener('pointerenter', enter);
        el.removeEventListener('pointerleave', leave);
        if (trigger === el) trigger = null;
      };
    },
    bindContent(el) {
      content = el;
      lastContent = el;
      const unPresence = presence.bind(el);
      const unLayer = bindLayer(el, {
        trigger: () => trigger,
        active: () => store.get().phase === 'open',
        // A layer marked modal swallows the press outside that closes it; the page effects follow `isModal` alone.
        modal: () => isModal() || !!preset.consumeOutsidePress,
        closeOnOutsidePress: preset.closeOnOutsidePress,
        // A hover card under a resting pointer stays when focus drops from inside it (review XG-09).
        closeOnFocusOut: () => preset.closeOnFocusOut && !(preset.opens === 'hover' && hovering),
        closeOnEscape: preset.closeOnEscape,
        dismissible: () => options().dismissible ?? true,
        onDismissAttempt: (reason, event) => options().onDismissAttempt?.(reason, event),
        onDismiss: (reason, event) => {
          setOpen(false, reason, event);
        },
      });
      const unPersistent = preset.persistent ? bindPersistentLayer(el) : null;
      syncPositioner();
      const enter = (event: Event) => {
        hovering = true;
        hover?.enter(event, 'content');
      };
      const leave = (event: Event) => {
        hovering = false;
        hover?.leave(event, 'content');
      };
      if (hover) {
        el.addEventListener('pointerenter', enter);
        el.addEventListener('pointerleave', leave);
      }
      opened();
      // Reopened during its exit: still mounted, so nothing binds again; the phase change runs `opened`.
      return () => {
        el.removeEventListener('pointerenter', enter);
        el.removeEventListener('pointerleave', leave);
        if (openedFor && content === el) unbound();
        stopPositioner();
        unPersistent?.();
        unLayer();
        unPresence();
        if (content === el) content = null;
        // Kept only for a destroy while open: a closed popup lets go of the content it unmounted.
        if (lastContent === el && store.get().phase === 'closed') lastContent = null;
      };
    },
    bindArrow(el) {
      arrow = el;
      positioner?.update();
      return () => {
        if (arrow === el) arrow = null;
      };
    },
    bindTitle() {
      titles++;
      store.set({ titled: true });
      return () => {
        titles--;
        if (titles === 0) store.set({ titled: false });
      };
    },
    bindDescription() {
      descriptions++;
      store.set({ described: true });
      return () => {
        descriptions--;
        if (descriptions === 0) store.set({ described: false });
      };
    },
    triggerPress(event) {
      if (preset.opens === 'press') {
        setOpen(!isOpen(), 'trigger-press', event);
        return;
      }
    },
    triggerPointerDown(event) {
      if (preset.opens !== 'hover') return;
      pressFocus = true;
      setTimeout(() => {
        pressFocus = false;
      });
      if (preset.closeOnTriggerPress) {
        setOpen(false, 'trigger-press', event);
        return;
      }
      // Touch has no hover: a press on a hover card's trigger opens and closes it.
      if (event.pointerType === 'touch') setOpen(!isOpen(), 'trigger-press', event);
    },
    triggerKeydown(event) {
      if (event.key !== 'Tab' || event.shiftKey || event.defaultPrevented || !preset.tabIntoContent || !isOpen() || !content) return;
      // A leading radio group is entered on its checked radio (review wave4-xfamily XJ-11).
      const first = entryStop(content, false);
      if (!first) return;
      event.preventDefault();
      focusElement(first);
    },
    // Tab acts only at the content's two edges, in the browser's own order: a radio group is one stop, and a date or time
    // field walks its inner parts before Tab leaves it (`tabEdges.ts`, review wave3-overlays M-03).
    contentKeydown(event, el) {
      if (event.key !== 'Tab' || !preset.tabIntoContent || isModal() || event.defaultPrevented) return;
      const active = el.ownerDocument.activeElement;
      if (!active || !el.contains(active)) return;
      const backward = event.shiftKey;
      const empty = !tabbables(el).length;
      if (backward && (active === el || atTabEdge(el, active, true)) && trigger && canFocus(trigger)) {
        const back = trigger;
        if (active !== el && hasInnerParts(active)) letFieldTakeTab(active as HTMLElement, true, () => focusElement(back));
        else {
          event.preventDefault();
          focusElement(back);
        }
      } else if (!backward && ((empty && active === el) || atTabEdge(el, active, false))) {
        const leave = () => {
          const next = afterTrigger();
          setOpen(false, 'tab-key', event);
          if (next) focusElement(next);
        };
        if (active !== el && hasInnerParts(active)) letFieldTakeTab(active as HTMLElement, false, leave);
        else {
          event.preventDefault();
          leave();
        }
      }
    },
    focusIn(event, on) {
      if (preset.opens !== 'hover' || on !== 'trigger' || isOpen()) return;
      // Keyboard focus opens it, as a resting pointer does; focus from a press does not.
      const el = event.currentTarget instanceof Element ? event.currentTarget : (event.target as Element | null);
      if (pressFocus || returning || isFocusRestoring()) return;
      if (isFocusFromKeyboard() || (el && focusVisible(el))) setOpen(true, 'trigger-focus', event);
    },
    focusOut(event) {
      if (preset.opens !== 'hover' || !isOpen()) return;
      const next = event.relatedTarget as Node | null;
      const stays = !!next && (!!trigger?.contains(next) || (!!content && insideLayerTree(content, next)));
      // Focus that drops to nothing under a resting pointer (a button inside the card that disabled itself or left)
      // is not the person leaving: the pointer decides (review XG-09).
      if (stays || (hovering && !next)) return;
      setOpen(false, 'focus-out', event);
    },
    noteOpener(el) {
      opener = el && el !== el.ownerDocument.body ? el : null;
    },
  };

  return {
    preset,
    presence,
    isOpen,
    setOpen,
    open: (reason = 'imperative', event) => setOpen(true, reason, event),
    close: (reason = 'imperative', event) => setOpen(false, reason, event),
    toggle: (event) => setOpen(!isOpen(), 'trigger-press', event),
    modal: isModal,
    hoverable: isHoverable,
    parts,
  };
}
