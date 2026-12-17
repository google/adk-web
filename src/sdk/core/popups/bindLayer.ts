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

import { insideTree, layerAt, pushLayer, type Layer } from './layers.ts';

/** Why a layer is asked to close. */
export type LayerDismissReason = 'escape-key' | 'outside-press' | 'focus-out' | 'window-blur';

type Flag = boolean | (() => boolean);
const read = (flag: Flag | undefined, fallback: boolean) => (typeof flag === 'function' ? flag() : (flag ?? fallback));

export interface BindLayerOptions {
  /** Runs when Escape, a press outside, focus leaving or the window blurring asks the layer to close. */
  onDismiss(reason: LayerDismissReason, event: Event): void;
  /**
   * The element that opened it. Presses on it count as inside, and it nests the layer under the layer it sits in (read
   * once, at bind). A function is read on every press, for a trigger that re-renders.
   */
  trigger?: HTMLElement | null | (() => HTMLElement | null | undefined);
  /**
   * The element the layer belongs to, for a float that has no trigger in the press sense (a hover card, a rich tooltip):
   * it nests the layer under the layer the anchor sits in, so a modal around the anchor counts the float as its own
   * (focus, Tab, scroll and inert), while presses on the anchor stay outside the layer. Wins over `trigger` for nesting.
   * A function is read at bind and when the layer reopens (review wave4-xfamily XJ-02).
   */
  anchor?: Element | null | (() => Element | null | undefined);
  /** Other nodes that count as inside. */
  contains?: (target: Node) => boolean;
  /** Whether a press outside only closes the layer, without reaching the page, and shields the layers beneath. Defaults to false. A function is read on every event. */
  modal?: Flag;
  /**
   * Whether the layer is open now. Pass the presence phase (`() => presence.phase() === 'open'`): a layer that is
   * animating out hears no Escape or press, and a checker reads it as closed. Defaults to true while bound.
   */
  active?: () => boolean;
  /** Whether a dismissal may close it. When false, the attempt goes to `onDismissAttempt` instead. Defaults to true. */
  dismissible?: () => boolean;
  onDismissAttempt?: (reason: LayerDismissReason, event: Event) => void;
  /** Whether focus moving outside its tree closes it (a non-modal popover). Defaults to false. Read on every event. */
  closeOnFocusOut?: Flag;
  /** Whether the window losing focus closes it (a click into an iframe). Defaults to false. Read on every event. */
  closeOnBlur?: Flag;
  /** Whether a press outside closes it. False for a side panel that stays while the page is used. Defaults to true. */
  closeOnOutsidePress?: Flag;
  /**
   * Which Escapes it takes: `true` (default) any that reaches it as the top layer; `'inside'` only with focus inside its
   * tree (a side panel; an Escape from the page goes on to the layer beneath); `false` none.
   */
  closeOnEscape?: boolean | 'inside' | (() => boolean | 'inside');
}

/**
 * Makes an element a layer in the stack every SDK popup shares, until the returned cleanup runs. Escape goes to the
 * topmost open layer only (a submenu closes before its menu); a press outside a layer's tree closes it, from the top
 * down to the first modal one; a layer whose trigger sits in another layer nests under it, so presses inside the
 * child never close the parent. Escape is taken in the window's capture phase and marked handled when focus is inside
 * a layer (or on the page body, or under a modal layer), so a kit Dialog under the layer (which skips a handled
 * Escape) stays open. With focus in content outside every layer, under a non-modal layer, that content hears Escape
 * first and the layer takes it only if nobody handled it. Content that uses Escape itself sets `data-sdk-own-escape`.
 * A kit modal shown above the layer keeps Escape and presses. Every key path skips input method composition.
 */
export function bindLayer(el: HTMLElement, options: BindLayerOptions): () => void {
  let bound = true;
  const active = () => bound && (options.active?.() ?? true);
  const triggerEl = () => (typeof options.trigger === 'function' ? (options.trigger() ?? null) : (options.trigger ?? null));
  const ask = (reason: LayerDismissReason, event: Event) => {
    if (options.dismissible && !options.dismissible()) {
      options.onDismissAttempt?.(reason, event);
      return;
    }
    options.onDismiss(reason, event);
  };
  const anchorEl = () => (typeof options.anchor === 'function' ? (options.anchor() ?? null) : (options.anchor ?? null));
  const escapeMode = () => (typeof options.closeOnEscape === 'function' ? options.closeOnEscape() : (options.closeOnEscape ?? true));
  const layer: Layer = {
    el,
    parent: layerAt(anchorEl() ?? triggerEl() ?? el),
    get modal() {
      return read(options.modal, false);
    },
    active,
    contains: (target) => el.contains(target) || !!triggerEl()?.contains(target) || !!options.contains?.(target),
    anchor: () => anchorEl() ?? triggerEl() ?? el,
    hearsEscape(target) {
      const mode = escapeMode();
      if (mode === false) return false;
      return mode === 'inside' ? insideTree(layer, target) : true;
    },
    onEscape(event) {
      event.preventDefault();
      ask('escape-key', event);
    },
    onOutsidePress(event) {
      if (read(options.closeOnOutsidePress, true)) ask('outside-press', event);
    },
    onFocusOutside(event) {
      if (read(options.closeOnFocusOut, false)) ask('focus-out', event);
    },
    onWindowBlur(event) {
      if (read(options.closeOnBlur, false)) ask('window-blur', event);
    },
  };
  const pop = pushLayer(layer);
  return () => {
    bound = false;
    pop();
  };
}
