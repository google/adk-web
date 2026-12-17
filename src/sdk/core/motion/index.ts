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
  ACC_EASE,
  ACC_ENTRANCE,
  ACC_PRESENCE,
  ACC_VIEW_PUSH_PX,
  ACC_VIEW_SWITCH,
  animateIn,
  animateOut,
  cubicBezier,
  finiteAnimations,
  longestTransitionMs,
  presenceTiming,
  type AnimateOptions,
  type PresenceTiming,
} from './animate.ts';
export {
  ACC_DRAG_EDGE,
  ACC_DRAG_PHYSICS,
  ACC_DRAG_SNAPPY,
  ACC_DRAG_SPRING,
  createDragPhysics,
  dragLimitsFor,
  driveDragPhysics,
  type DragPhysics,
  type DragPhysicsFrame,
  type DragPhysicsOptions,
} from './dragPhysics.ts';
export { bindFindable, hiddenAttrs, supportsHiddenUntilFound, type FindableBinding, type FindableOptions } from './findable.ts';
export { ACC_FOLD, PANEL_SIZE_VARS, bindPanel, type PanelOpening, type PanelOptions } from './panel.ts';
export { RUBBER_BAND_COEFFICIENT, rubberBand, rubberBandInverse, rubberBandSlope, rubberClamp } from './rubberBand.ts';
export { sectorOf, type SectorOptions } from './sector.ts';
export {
  ACC_COMPOSITOR_SPRING,
  ACC_FLIP,
  ACC_SPRINGS,
  compositorSpringAt,
  flipFrames,
  flipLayer,
  flipMoves,
  interruptSpring,
  settleTime,
  solveSpring,
  springFrames,
  springOfVisualDuration,
  springParamsOf,
  stepSpring,
  type PhysicalSpring,
  type Spring,
  type SpringFramesOptions,
  type SpringParams,
} from './spring.ts';
export { DECELERATION_RATE, createVelocityTracker, projectDistance, type VelocityTracker, type VelocityTrackerOptions } from './velocity.ts';
export {
  DROP_MAX_S,
  DROP_MAX_SPEED,
  DROP_MIN_S,
  DROP_OMEGA,
  DROP_SPEED_MIN_MS,
  DROP_SPEED_WINDOW_MS,
  DROP_STEP_S,
  dropOffset,
  dropSeconds,
  dropSpeed,
  pushTrail,
  releaseSpeed,
  type TrailPoint,
} from './dropSpring.ts';
export {
  ACC_INLINE_EXPAND,
  INLINE_EXPAND_ACTIVE_ATTR,
  INLINE_EXPAND_GHOST_ATTR,
  INLINE_EXPAND_HEIGHT_ID,
  INLINE_EXPAND_ITEM_ID,
  anchorCollapseScroll,
  captureInlineExpand,
  disposeInlineExpand,
  evaluateCubicBezier,
  findVerticalScrollContainer,
  inlineExpandMs,
  playInlineExpand,
  queryTableBodyRows,
  type CaptureInlineExpandOptions,
  type InlineExpandDirection,
  type InlineExpandItem,
  type InlineExpandSnapshot,
  type PlayInlineExpandOptions,
} from './inlineExpand.ts';
