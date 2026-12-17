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

export { createStore, type Store, type StoreListener } from './store.ts';
export {
  SDK_PRESS_EVENT,
  definePrimitive,
  propsOf,
  type AnyParts,
  type BoundPartContext,
  type PartContext,
  type PartDefinition,
  type PartEventMap,
  type PartEventName,
  type PartFactory,
  type PartSpec,
  type Primitive,
  type PrimitiveContext,
  type PrimitiveDefinition,
  type PrimitiveInstance,
  type ResolvedPart,
} from './primitive.ts';
export {
  SDK_PART_ATTR,
  SDK_PATTERN_ATTR,
  SDK_VARIANT_ATTR,
  checkedAttrs,
  css,
  flagAttr,
  idPart,
  openAttrs,
  presenceAttrs,
  type AttrValue,
  type Attrs,
  type CssDeclarations,
  type PresencePhase,
} from './attrs.ts';
export { createOrder, elements, type BoundPart, type HasElements, type Order } from './elements.ts';
export {
  createChange,
  createCommit,
  createDetails,
  dispatch,
  isDismissal,
  listenChanges,
  runWithCause,
  type ChangeContext,
  type ChangeListener,
  type ChangeNotice,
  type ChangeDetails,
  type ChangeInit,
  type CommitDetails,
  type ReasonVocabulary,
} from './change.ts';
export { createController, type Controller } from './controller.ts';
export { createUndoStack, type UndoStack, type UndoStackOptions } from './undoStack.ts';
export { isFocusFromKeyboard, resetInputTracking, sourceOf, trackInput, type InputSource } from './inputSource.ts';
export { hasModifier, isComposing, listen } from './events.ts';
export { isRTL, prefersReducedMotion } from './env.ts';
export { cueOf, reducedMotionOf, type Feedback, type GestureCue, type GesturePhase } from './feedback.ts';
export { messagesOf, type MessageSet } from './messages.ts';
export {
  ANNOUNCE_CLEAR_MS,
  ANNOUNCE_REPEAT_MS,
  SDK_ANNOUNCER_ATTR,
  announce,
  prepareAnnouncements,
  type AnnounceOptions,
  type Politeness,
} from './announce.ts';
export { canFocus, focusElement, isInertOrHidden, isInertOrUnrendered, isNativelyActivated, isNativelyFocusable, isTypingTarget, tabbables } from './dom.ts';
export { isSdkDev, sdkWarn, setSdkStrict } from './dev.ts';
export {
  FOCUS_ROLES,
  KEYED_ROLES,
  PRESS_ROLES,
  isFocusRole,
  isKeyedRole,
  isPressRole,
  isUnneeded,
  type FocusMode,
  type HandledKey,
  type Role,
  type Unneeded,
} from './roles.ts';
export type { AttrFact, ClassFact, CssFact, TreatmentContract, TreatmentExpectation, TreatmentFact } from './treatment.ts';
