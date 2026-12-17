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

export { createArea, type Area, type AreaAxis, type AreaOptions, type AreaReason, type AreaSetDetails, type AreaValue } from './area.ts';
export { ACC_HOLD_DELAY, bindHold, type BindHoldOptions, type HoldDetails, type HoldEndDetails, type HoldInput } from './hold.ts';
export { createMove, moveMessage, type Move, type MoveDraft, type MoveMessages, type MoveOptions, type MovePoint, type MoveReason, type MoveSetDetails } from './move.ts';
export { createPreview, type Preview, type PreviewMessages, type PreviewOptions, type PreviewReason, type PreviewSetDetails } from './preview.ts';
export { bindRepeat, type BindRepeatOptions, type RepeatDetails, type RepeatEndDetails } from './repeat.ts';
export {
  ACC_RESIZE_SNAP,
  ACC_RESIZE_STEP,
  RESIZE_EDGE_CURSOR,
  createResize,
  resizeMessage,
  type Resize,
  type ResizeAxis,
  type ResizeDragPreview,
  type ResizeEdge,
  type ResizeMessageType,
  type ResizeMessages,
  type ResizeOptions,
  type ResizeReason,
  type ResizeSetDetails,
} from './resize.ts';
export { resizeBox, resizeCursors, type ResizeBox, type ResizeHandle, type ResizeLimits } from './resizeBox.ts';
export {
  createSpans,
  isSpanFree,
  spansMessage,
  stackSpans,
  type Span,
  type SpanAction,
  type Spans,
  type SpansDraft,
  type SpansMessages,
  type SpansOptions,
  type SpansReason,
  type SpansSetDetails,
} from './spans.ts';
export {
  SWIPE_FLICK,
  SWIPE_SLOP,
  createSwipeActions,
  type SwipeActions,
  type SwipeActionsOptions,
  type SwipeDraft,
  type SwipeOpen,
  type SwipeSide,
} from './swipeActions.ts';
