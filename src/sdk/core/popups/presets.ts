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

// The popups ACC uses, as values for `createPopup`, and `definePopup`, which turns a preset into a primitive.

import { definePrimitive } from '../kernel/primitive.ts';
import { hoverCardPlacement, tooltipPlacement } from '../positioning/position.ts';
import { createPopup, popupState, type PopupOptions, type PopupPreset } from './createPopup.ts';
import { ACC_HOVER_TIMING } from './hover.ts';
import { popupSlots } from './popupSlots.ts';

/**
 * A popover: a non-modal dialog a press opens beside its trigger. Focus moves in; Escape, a press outside, or focus
 * leaving close it; Tab moves through it and on to what follows the trigger.
 */
export const popoverPreset: PopupPreset = {
  name: 'popover',
  role: 'dialog',
  opens: 'press',
  modal: false,
  haspopup: 'dialog',
  link: 'controls',
  initialFocus: 'auto',
  returnFocus: true,
  closeOnOutsidePress: true,
  closeOnFocusOut: true,
  closeOnEscape: true,
  tabIntoContent: true,
  exit: 'css',
  placement: () => ({ ...hoverCardPlacement(), sideOffset: 6 }),
};

/**
 * A modal dialog (the kit Dialog and Sheet): Tab stays inside, the page behind is inert and does not scroll, a press
 * on the scrim or Escape closes it, focus moves in and goes back to the trigger.
 */
export const dialogPreset: PopupPreset = {
  name: 'dialog',
  role: 'dialog',
  opens: 'press',
  modal: true,
  haspopup: 'dialog',
  link: 'controls',
  initialFocus: 'auto',
  returnFocus: true,
  closeOnOutsidePress: true,
  closeOnFocusOut: false,
  closeOnEscape: true,
  exit: 'css',
  placement: null,
};

/**
 * An alert dialog: a modal dialog that interrupts with a message and waits for an answer. A press outside does not
 * close it; Escape does (the answer "cancel"). Render a title and a description: both are required.
 */
export const alertDialogPreset: PopupPreset = {
  ...dialogPreset,
  name: 'alertdialog',
  role: 'alertdialog',
  closeOnOutsidePress: false,
};

/**
 * A tooltip, as the product's canon has it: describes its trigger, opens at once when the pointer arrives or keyboard
 * focus lands, never takes focus, and is the page's one hover surface. A plain tip takes no pointer and leaves in the
 * same frame as the pointer leaves its trigger; Escape or a
 * press on the trigger close it. `hoverable: true` (an option) keeps it while the pointer crosses onto it, the WCAG
 * 1.4.13 behavior the product did not choose.
 */
export const tooltipPreset: PopupPreset = {
  name: 'tooltip',
  role: 'tooltip',
  opens: 'hover',
  modal: false,
  link: 'describedby',
  initialFocus: 'none',
  returnFocus: false,
  closeOnOutsidePress: true,
  closeOnFocusOut: false,
  closeOnEscape: true,
  closeOnTriggerPress: true,
  hover: { openDelay: 0, closeDelay: 0, bridge: false },
  exit: 'instant',
  placement: () => tooltipPlacement(),
};

/**
 * A hover card: what stands behind a figure, a name or a cell. Opens at once on a resting pointer or keyboard focus,
 * leaves 100ms after the pointer left (fading), glides from the last hover surface, and is a non-modal dialog named
 * by its title: Tab from the trigger goes into it, Escape closes it with focus back on the trigger.
 */
export const hoverCardPreset: PopupPreset = {
  name: 'hovercard',
  role: 'dialog',
  opens: 'hover',
  modal: false,
  link: 'details',
  initialFocus: 'none',
  returnFocus: true,
  closeOnOutsidePress: true,
  closeOnFocusOut: true,
  closeOnEscape: true,
  tabIntoContent: true,
  hover: { openDelay: 0, closeDelay: ACC_HOVER_TIMING.grace, bridge: true },
  exit: 'fade-on-leave',
  placement: () => hoverCardPlacement(),
};

/**
 * A side panel: a non-modal panel beside the content with no scrim. A press opens it and focus moves in; it stays
 * while the page is used (presses and focus elsewhere never close it, modals never make it inert); Escape closes it
 * only with focus inside.
 */
export const sidePanelPreset: PopupPreset = {
  name: 'sidepanel',
  role: 'dialog',
  opens: 'press',
  modal: false,
  link: 'controls',
  initialFocus: 'auto',
  returnFocus: true,
  closeOnOutsidePress: false,
  closeOnFocusOut: false,
  closeOnEscape: 'inside',
  exit: 'css',
  placement: null,
  persistent: true,
};

/** The presets by name. */
export const POPUP_PRESETS = {
  popover: popoverPreset,
  dialog: dialogPreset,
  alertdialog: alertDialogPreset,
  tooltip: tooltipPreset,
  hovercard: hoverCardPreset,
  sidepanel: sidePanelPreset,
} as const;

const build = (preset: PopupPreset) =>
  definePrimitive({
    name: `popup-${preset.name}`,
    state: (options: PopupOptions) => popupState(options),
    sync: (options: PopupOptions) => (options.open === undefined ? {} : { open: options.open }),
    api: (context) => createPopup(context, { preset }),
    parts: (part) => popupSlots(part),
  });

/** A popup primitive, as `definePopup` returns it. */
export type PopupPrimitive = ReturnType<typeof build>;

const primitives = new WeakMap<PopupPreset, PopupPrimitive>();

/** The primitive for a preset: state, api and every part. One per preset object, so `usePopup` can take a preset. */
export function definePopup(preset: PopupPreset): PopupPrimitive {
  let primitive = primitives.get(preset);
  if (!primitive) primitives.set(preset, (primitive = build(preset)));
  return primitive;
}
