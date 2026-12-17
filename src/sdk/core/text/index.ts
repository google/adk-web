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
  atTextEdge,
  createInputHistory,
  type HistoryDirection,
  type HistoryRecall,
  type InputHistory,
  type InputHistoryDetails,
  type InputHistoryMessages,
  type InputHistoryOptions,
  type InputHistoryPersist,
} from './inputHistory.ts';
export { localeOf, pageLocale, toLocale, userLocale } from './locale.ts';
export {
  createFolder,
  folderFor,
  foldText,
  matchesText,
  matchRanges,
  matchSegments,
  type Folder,
  type FoldedText,
  type MatchMode,
  type MatchOptions,
  type MatchRange,
  type MatchSegment,
  type MatchTier,
} from './match.ts';
export {
  MATCH_PRESETS,
  createResultAnnouncer,
  filterItems,
  fuzzyFilter,
  fuzzyScore,
  type FilterItemsOptions,
  type FilterResult,
  type ResultAnnouncer,
  type ResultAnnouncerOptions,
  type ResultMessages,
} from './fuzzy.ts';
export {
  inputHintProps,
  inputHints,
  type EnterKeyHint,
  type InputHintKind,
  type InputHintOptions,
  type InputHintProps,
  type InputHints,
} from './inputHints.ts';
export {
  enterIntent,
  handleEnterKey,
  isSubmitKey,
  type EnterIntent,
  type EnterIntentOptions,
  type EnterPolicy,
  type HandleEnterOptions,
  type KeyEventLike,
} from './enterKey.ts';
export { bindCommittedInput, createCommittedInput, type CommittedInput, type CommittedInputOptions } from './committedInput.ts';
export {
  elementHasPositiveStatusDot,
  elementHasRedundantSubtext,
  elementKeyMetricTypographyFault,
  elementRepeatsFigure,
  elementRepeatsHeaderUnit,
  figureRepeatsHeaderUnit,
  redundantHoverBulletReason,
  redundantSubtextReason,
  repeatsFigure,
  restTextOf,
  sanitizeRedundantSubtext,
  sdkFigureRepeatWarning,
  sdkHeaderUnitRepeatWarning,
  sdkKeyMetricTypographyWarning,
  sdkPositiveStatusDotWarning,
  sdkRedundantSubtextWarning,
  stripLeadingFigure,
  stripRedundantFigureUnit,
  type FigureRepeatMatch,
  type HeaderUnitRepeatMatch,
  type RedundantSubtextKind,
  type RedundantSubtextMatch,
  type RestText,
} from './restText.ts';
// Already in other families: re-exported here so text code finds them, never duplicated.
export { isComposing } from '../kernel/events.ts';
export { isTypeaheadKey, labelOf } from '../focus/typeahead.ts';
