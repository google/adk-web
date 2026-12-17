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
  ALL_INNER,
  ALL_OUTER,
  GROUP_CORNERS,
  GROUP_CORNER_MORPH,
  GROUP_GAP_PX,
  GROUP_GLIDE_HOLD_MS,
  GROUP_INNER_PX,
  GROUP_INNER_RADIUS,
  GROUP_OUTER_PX,
  GROUP_OUTER_RADIUS,
  GROUP_PHONE_VARIANT,
  changedCorners,
  cornerMorphOf,
  groupCornerPlan,
  groupCornerStyle,
  groupLeadOuterCorners,
  groupLeadStackOuterCorners,
  groupOuterCorners,
  groupShape,
  groupTailOuterCorners,
  physicalCorner,
  type CornerPlan,
  type GroupCorner,
  type GroupCorners,
  type GroupLayout,
  type GroupShape,
  type GroupShapeOptions,
} from './groupCorners.ts';
export {
  groupFillCorners,
  groupFillIsFull,
  groupFillOf,
  groupFillRowOf,
  groupFillWord,
  parseGroupFill,
  type GroupFill,
  type GroupFillCorners,
} from './groupFill.ts';
export {
  TILE_MIN_PRESETS,
  TILE_MIN_WIDTH,
  createTileGrid,
  emptySlots,
  splitLayout,
  statusColumnsOf,
  tileColumnsAt,
  tileColumnsOf,
  tileGridTemplate,
  tilesFitting,
  type TileGrid,
  type TileGridOptions,
  type TileGridState,
} from './tileGrid.ts';
export {
  COLUMN_ORDER_PREFIX,
  ORDER_COLUMNS,
  ORDER_SECTIONS,
  createColumnOrder,
  mergeOrder,
  parseOrder,
  saveOrder,
  type ColumnOrder,
  type ColumnOrderOptions,
  type HiddenIdPlacement,
  type NewIdPlacement,
  type OrderPolicy,
  type OrderStorage,
} from './columnOrder.ts';
