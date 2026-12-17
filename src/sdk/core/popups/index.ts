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

export { bindLayer, type BindLayerOptions, type LayerDismissReason } from './bindLayer.ts';
export { createPresence, type Presence, type PresenceOptions } from './presence.ts';
export { SDK_RETURN_ATTR, createFocusReturn, type FocusReturn, type FocusReturnOptions, type FocusWithin } from './focusReturn.ts';
export { floatsOf, inPersistentLayer, insideLayerTree, openLayers, ownsOpenLayer, persistentLayers, type ModalFloat } from './layers.ts';
export { bindPersistentLayer } from './persistentLayer.ts';
export { createModal, inertOutside, lockScroll, trapFocus, type Modal, type ModalOptions } from './modal.ts';
export { atTabEdge, entryStop, hasInnerParts, stopAfter } from './tabEdges.ts';
export {
  ACC_HOVER_EASE,
  ACC_HOVER_TIMING,
  HOVER_SURFACE_SELECTOR,
  activeHoverSurfaces,
  cancelPointerWait,
  claimHover,
  createHoverIntent,
  forgetHover,
  holdsHoverTarget,
  hoverExclusivityFaults,
  glideFrom,
  glideOffset,
  insideBridge,
  installHover,
  isHoverQuiet,
  isHoverWarm,
  releaseHover,
  resetHoverForTests,
  whenPointerMoves,
  type HoverEdge,
  type HoverIntent,
  type HoverIntentOptions,
  type HoverRect,
  type HoverSlotReason,
} from './hover.ts';
export {
  createPopup,
  popupState,
  type Popup,
  type PopupController,
  type PopupControllerMethods,
  type PopupInitialFocus,
  type PopupOptions,
  type PopupPartHooks,
  type PopupPreset,
  type PopupReason,
  type PopupRole,
  type PopupState,
} from './createPopup.ts';
export {
  popupArrow,
  popupBackdrop,
  popupClose,
  popupContent,
  popupDescription,
  popupSlots,
  popupTitle,
  popupTrigger,
  popupViewport,
} from './popupSlots.ts';
export {
  POPUP_PRESETS,
  alertDialogPreset,
  definePopup,
  dialogPreset,
  hoverCardPreset,
  popoverPreset,
  sidePanelPreset,
  tooltipPreset,
  type PopupPrimitive,
} from './presets.ts';
