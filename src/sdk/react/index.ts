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

export { usePrimitive, type PartInit, type PartRender, type UsePrimitiveResult } from './usePrimitive.ts';
export { mergeProps } from './mergeProps.ts';
export { composeRefs, managedRef, setRef } from './composeRefs.ts';
export { useStableId } from './useStableId.ts';
export { useDestroyOnUnmount } from './useDestroyOnUnmount.ts';
export { attrsToProps, handlersToProps, styleObject, syncSynthetic, REACT_EVENT_PROPS } from './reactProps.ts';
export { useRovingFocus, type RovingItemMeta, type UseRovingFocusOptions, type UseRovingFocusResult } from './useRovingFocus.ts';
export { useLayer, type UseLayerOptions } from './useLayer.ts';
export { usePresence, type UsePresenceResult } from './usePresence.ts';
export { useFocusReturn, type UseFocusReturnOptions } from './useFocusReturn.ts';
export { useGridFocus, type UseGridFocusOptions, type UseGridFocusResult } from './useGridFocus.ts';
export { useInputHistory, type UseInputHistoryOptions, type UseInputHistoryResult } from './useInputHistory.ts';
export {
  useSelection,
  type SelectionCheckboxProps,
  type SelectionHeaderProps,
  type UseSelectionOptions,
  type UseSelectionResult,
} from './useSelection.ts';
export { useReorder, type ReorderChangeDetails, type UseReorderOptions, type UseReorderResult } from './useReorder.ts';
export { useDrag, type UseDragOptions, type UseDragResult } from './useDrag.ts';
export { useListbox, type ListboxValue, type UseListboxOptions, type UseListboxResult } from './useListbox.ts';
export {
  useSelect,
  SELECT_ALIGN_END,
  SELECT_ALIGN_START,
  type SelectController,
  type SelectOption,
  type SelectPlacement,
  type UseSelectOptions,
} from './useSelect.ts';
export { useVirtualizer, type UseVirtualizerOptions, type UseVirtualizerResult } from './useVirtualizer.ts';
export { useStickToBottom, type UseStickToBottomResult } from './useStickToBottom.ts';
export { usePanel, type PanelReason, type UsePanelOptions, type UsePanelResult } from './usePanel.ts';
export { usePosition, type PositionSummary, type UsePositionOptions, type UsePositionResult } from './usePosition.ts';
export { usePreference, type PreferenceSource } from './usePreference.ts';
export { useGestureFeedback, type UseGestureFeedbackOptions, type UseGestureFeedbackResult } from './useGestureFeedback.ts';
export { useTileGroup, type UseTileGroupOptions, type UseTileGroupResult } from './useTileGroup.ts';
export { useResize, type UseResizeOptions, type UseResizeResult } from './useResize.ts';
export { useViewport, type UseViewportOptions, type UseViewportResult } from './useViewport.ts';
export { usePopup, type UsePopupResult } from './usePopup.ts';
export { useHistory, type UseHistoryResult } from './useHistory.ts';
export { useAgent, type UseAgentResult } from './useAgent.ts';
export { useSkim, type UseSkimOptions, type UseSkimResult } from './useSkim.ts';
export { InlineExpandMotion, type InlineExpandMotionProps } from './InlineExpandMotion.tsx';
