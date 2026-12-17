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

// Styled ACC patterns (cards, tables, headers, pickers, hover cards, splits, toasts). Each pattern lives in
// `patterns/<name>/` with its component, its treatment contract (`treatment.ts`) and its demo; the integrator adds
// one export block here per pattern when it lands. `EmptyState` and `PageHeader` share their names with the
// platform and kit adapters; those adapters are not exported from the SDK, so the names do not clash here.

// Key metrics and connected columns.
export {
  MetricGrid,
  metricGridFillAt,
  metricGridFillOf,
  withTail,
  METRIC_GRID_ITEM,
  METRIC_GRID_PATTERN,
  type MetricGridProps,
  type MetricGridItem,
  type MetricGridCell,
  type MetricGridTail,
} from './metric-grid/MetricGrid.tsx';
export { metricGridTreatment } from './metric-grid/treatment.ts';
export {
  ConnectedCards,
  useConnectedCardsOrder,
  CONNECTED_CARDS_GRIP,
  CONNECTED_CARDS_PATTERN,
  type ConnectedCardsProps,
  type ConnectedCardItem,
  type ConnectedCardCtx,
} from './connected-cards/ConnectedCards.tsx';
export { connectedCardsTreatment } from './connected-cards/treatment.ts';
export { connectedCardsBoardTreatment, connectedCardsLiftTreatment } from './connected-cards/treatment.ts';
export { connectedCardsHostTreatment } from './connected-cards/treatment.ts';
export {
  BOARD_ITEM,
  BOARD_NARROW,
  BOARD_SLOT,
  BOARD_WIDE,
  boardCornerClasses,
  boardOuterCorners,
  boardRowsOf,
  type BoardTracks,
  type BoardWidth,
} from './connected-cards/board.ts';
export {
  GripIcon,
  REORDER_GHOST,
  REORDER_GRABBING,
  REORDER_GRIP,
  usePaintedSet,
  useCardFeedback,
} from './connected-cards/reorderParts.tsx';

// Stat tiles and card stacks.
export * from './tile-group/TileGroup.tsx';
export * from './tile-group/treatment.ts';
export * from './card-stack/CardStack.tsx';
export * from './card-stack/treatment.ts';

// Section and page headers, empty states, panels.
export * from './section-header/SectionHeader.tsx';
export * from './section-header/treatment.ts';
export * from './page-header/PageHeader.tsx';
export * from './page-header/treatment.ts';
export * from './empty-state/EmptyState.tsx';
export * from './empty-state/treatment.ts';
export * from './panel/Panel.tsx';
export * from './panel/treatment.ts';

// The page scroller: the stable scrollbar gutter of every page.
export * from './page-scroller/PageScroller.tsx';
export * from './page-scroller/treatment.ts';

// Tables.
export * from './table/Table.tsx';
export { tableTreatment } from './table/treatment.ts';

// Group corner audit: which corner of a joined group takes which token.
export { groupCornerIssues, patternCornerIssues, patternCornerReport, GROUP_FRAME_SELECTOR, type PatternCornerReport } from './tile-group/groupCornerAudit.ts';

// Value pickers: a select-only combobox on useListbox and the popup layers.
export {
  Select,
  SelectPopup,
  SELECT_ALIGN_END,
  SELECT_ALIGN_START,
  SELECT_LIST,
  SELECT_SURFACE,
  useSelect,
  type MultipleSelectProps,
  type SelectController,
  type SelectOption,
  type SelectPlacement,
  type SelectPopupProps,
  type SelectProps,
  type SelectTrigger,
  type SingleSelectProps,
  type UseSelectOptions,
} from './select/Select.tsx';
export { selectPopupTreatment, selectTriggerTreatment } from './select/treatment.ts';

// Hover cards on usePopup(hoverCardPreset) with the kit anatomy.
export {
  HoverCard,
  HOVER_CARD_PATTERN,
  HOVER_CARD_FRAME,
  type HoverCardProps,
  type HoverCardAction,
  type HoverCardTriggerMerge,
  // The forms: facts as lines, and one card shared by items that hold actions.
  HoverBullets,
  HoverDialogFloat,
  factLinesOf,
  useHover,
  type HoverBullet,
  type HoverFact,
} from './hover-card/HoverCard.tsx';
export { hoverCardTreatment } from './hover-card/treatment.ts';

// Object cards and their gallery.
export {
  ObjectCard,
  ObjectCardGallery,
  OBJECT_CARD_PATTERN,
  type ObjectCardAction,
  type ObjectCardGalleryProps,
  type ObjectCardItem,
  type ObjectCardProps,
  type ObjectCardSlot,
  type ObjectCardStatus,
  type ObjectStatusTone,
} from './object-card/ObjectCard.tsx';
export { objectCardTreatment } from './object-card/treatment.ts';

// Two panes and a resize edge.
export * from './split/Split.tsx';
export * from './split/treatment.ts';

// Toast: one owner for the message after an act, with Undo.
export { ToastHost, useToast, TOAST_PATTERN, TOAST_SHORTCUT, TOAST_EXIT_MS, type ToastHostProps } from './toast/Toast.tsx';
export {
  toast,
  createToaster,
  TOAST_DURATION_MS,
  type Toaster,
  type ToastOptions,
  type ToastAction,
  type ToastVariant,
  type ToastPosition,
  type ToastCloseReason,
  type ToastPauseReason,
  type ShownToast,
} from './toast/toastStore.ts';
export { focusAfterRemoval, removeForUndo, type Removal } from './toast/removeForUndo.ts';
export { toastSurfaceTreatment, toastInverseTreatment } from './toast/treatment.ts';

// A chart in a card: frame, title line, caption slot, plot with the skim, readout.
export * from './chart-card/ChartCard.tsx';
export * from './chart-card/treatment.ts';

// Error states: the empty-state lockup with one centered Refresh, or one inline card.
export { ErrorState, ERROR_STATE_PATTERN, type ErrorScope, type ErrorStatePatternProps } from './error-state/ErrorState.tsx';
export { errorStateTreatment, errorInlineTreatment } from './error-state/treatment.ts';
export { ERROR_STATE_INLINE_VARIANT } from './error-state/ErrorState.tsx';

// Cut text: one line with an ellipsis, its whole value in the kit tooltip while cut.
export { TruncatedText, TRUNCATED_TEXT_PATTERN, TOOLTIP_TEXT_WRAP, type TruncatedTextProps } from './truncated-text/TruncatedText.tsx';
export { truncatedTextTreatment, truncatedTextTipFacts, truncatedTextFaults } from './truncated-text/treatment.ts';

// The row link: a row opens its item page or nothing, never a card.
export { tableRowOpensTreatment, rowOpensFaults, SIDE_CARD_SELECTOR } from './table/rowOpens.ts';
