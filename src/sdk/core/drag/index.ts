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

export {
  ACC_DRAG_SLOP,
  TOUCH_HOLD_MS,
  TOUCH_HOLD_SLOP,
  bindDrag,
  createDragSession,
  dragThreshold,
  isDrag,
  isDragPress,
  isDragging,
  holdGesture,
  swallowNextClick,
  type BindDragOptions,
  type DragEnd,
  type DragEndReason,
  type DragMetric,
  type DragSample,
  type DragSession,
} from './bindDrag.ts';
export {
  ACC_GLIDE,
  ACC_LAND,
  ACC_LIFT,
  ACC_LIFT_SCALE,
  CORNER_MORPH_ID,
  bindDragPreview,
  flipFrom,
  radiiOf,
  settledRadiiOf,
  type FlipOptions,
  glideBack,
  liftFor,
  measureRects,
  glideFrames,
  glideProgress,
  stopGlide,
  layoutRectOf,
  type DragPreview,
  type DragPreviewOptions,
  type EasedGlide,
  type SpringGlide,
} from './dragPreview.ts';
export { SIZE_GLIDE_ID, releaseSize, sizeFrames } from './dragPreview.ts';
export {
  ACC_AUTO_SCROLL_LIST,
  ACC_AUTO_SCROLL_SECTIONS,
  createAutoScroll,
  edgeVelocity,
  type AutoScroll,
  type AutoScrollOptions,
} from './autoScroll.ts';
export { MOVE_ANNOUNCE_MS, SETTLE_TIMEOUT_MS, settleDraft, type DraftBase, type DraftPhase, type DropReason } from './settleDraft.ts';
export {
  ACC_REORDER,
  REORDER_HANDLE_ATTR,
  REORDER_ITEM_ATTR,
  REORDER_PRESETS,
  columnsOf,
  createReorder,
  dropIndex,
  gathered,
  gridDropIndex,
  movedTo,
  nearestIndex,
  nearestOnAxis,
  scrollerOf,
  reorderMessage,
  type Reorder,
  type ReorderDraft,
  type ReorderDragEvent,
  type ReorderHit,
  type ReorderHitContext,
  type ReorderItem,
  type ReorderKeyResult,
  type ReorderKeyboard,
  type ReorderMessage,
  type ReorderSnapshot,
  type ReorderMessageType,
  type ReorderMessages,
  type ReorderOptions,
  type ReorderOrientation,
  type ReorderSetDetails,
} from './reorder.ts';
export type { ReorderRelease } from './reorder.ts';
export {
  bindExternalDrop,
  createTransfer,
  listWith,
  sameLists,
  transferMessage,
  transferred,
  type ExternalDrop,
  type ExternalDropOptions,
  type Transfer,
  type TransferDraft,
  type TransferLists,
  type TransferMessage,
  type TransferMessages,
  type TransferOptions,
  type TransferSetDetails,
} from './transfer.ts';
export {
  createTreeReorder,
  depthRange,
  movedRows,
  placeOf,
  subtreeEnd,
  treeReorderMessage,
  type TreePlace,
  type TreeReorder,
  type TreeReorderDraft,
  type TreeReorderMessage,
  type TreeReorderMessages,
  type TreeReorderOptions,
  type TreeReorderRow,
  type TreeReorderSetDetails,
} from './treeReorder.ts';
