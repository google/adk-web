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
  createRovingFocus,
  type RovingFocus,
  type RovingFocusOptions,
  type RovingItem,
  type RovingMove,
  type RovingMoveContext,
} from './rovingFocus.ts';
export {
  TYPEAHEAD_LONG_TIMEOUT,
  TYPEAHEAD_TIMEOUT,
  createTypeahead,
  foldLabel,
  isTypeaheadKey,
  labelOf,
  type Typeahead,
  type TypeaheadOptions,
} from './typeahead.ts';
export type { Orientation } from './collection.ts';
export {
  ACC_FLEET_MAP_GRID,
  byCell,
  cellOfIndex,
  createGridFocus,
  flatGrid,
  indexOfCell,
  type GridCell,
  type GridFocus,
  type GridFocusOptions,
  type GridFocusReason,
  type GridMove,
  type GridMoveDetails,
  type GridWrap,
} from './gridFocus.ts';
export {
  ARROW_DIRECTIONS,
  nearestInDirection,
  spatialMove,
  type SpatialCandidate,
  type SpatialDirection,
  type SpatialMoveOptions,
  type SpatialRect,
} from './spatial.ts';
export {
  createFocusRecovery,
  focusTemporarily,
  lostReason,
  type FocusRecovery,
  type FocusRecoveryOptions,
  type LostFocus,
  type LostReason,
  type RecoveryItem,
} from './focusRecovery.ts';
export {
  ACC_KEEP_FOCUS_ARRIVAL,
  ACC_KEEP_FOCUS_SETTLE,
  elementById,
  keepFocus,
  type KeepFocusOptions,
  type KeepFocusResult,
} from './keepFocus.ts';
export {
  createSkim,
  isSkimFocusVisible,
  nearestSkimStop,
  skimBucketAt,
  type Skim,
  type SkimChangeDetails,
  type SkimMove,
  type SkimOptions,
  type SkimReason,
} from './skim.ts';
