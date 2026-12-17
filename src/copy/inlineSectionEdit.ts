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

// Copy for inline section editing, card resizing, ghost card, card configuration modal,
// and two-state inline add-section confirmation.

/** Inline section edit header controls. */
export const ACC_INLINE_EDIT_SAVE = 'Save';
export const ACC_INLINE_EDIT_CANCEL = 'Cancel';
export const accInlineEditSectionSave = (section: string): string => `Save ${section}`;
export const accInlineEditSectionCancel = (section: string): string => `Cancel editing ${section}`;

/** Card inline edit controls and toasts. */
export const accCardEditLabel = (title: string): string => `Edit ${title}`;
export const accCardDeleteLabel = (title: string): string => `Delete ${title}`;
export const accCardRemovedToast = (title: string): string => `${title} removed`;
export const accCardAddedToast = (title: string): string => `${title} added`;
export const accCardUpdatedToast = (title: string): string => `${title} updated`;
export const accCardResizeLabel = (title: string): string => `Resize ${title}`;
export const accCardResizeCornerLabel = (title: string): string => `Resize width and height of ${title}`;

/** Card width and resize badge labels. */
export const ACC_CARD_WIDTH_QUARTER = '1/4';
export const ACC_CARD_WIDTH_THIRD = '1/3';
export const ACC_CARD_WIDTH_HALF = '1/2';
export const ACC_CARD_WIDTH_TWO_THIRDS = '2/3';
export const ACC_CARD_WIDTH_THREE_QUARTERS = '3/4';
export const ACC_CARD_WIDTH_FULL = 'Full';
export const accCardSizeBadge = (widthLabel: string, tall: boolean): string =>
  tall ? `${widthLabel}, Tall` : `${widthLabel} width`;

/** Ghost card at the tail of an edited section. */
export const ACC_GHOST_CARD_TITLE = 'Add card';
export const ACC_GHOST_CARD_SUBTITLE = 'Choose data source and format';
export const accGhostCardAria = (section: string): string => `Add card to ${section}`;

/** Card configuration modal (`CardConfigModal`). */
export const ACC_CARD_MODAL_ADD_TITLE = 'Add card';
export const ACC_CARD_MODAL_EDIT_TITLE = 'Edit card';
export const ACC_CARD_MODAL_SOURCE_LABEL = 'Data source';
export const ACC_CARD_MODAL_FORMAT_LABEL = 'Format';
export const ACC_CARD_MODAL_ADD_SUBMIT = 'Add card';
export const ACC_CARD_MODAL_SAVE_SUBMIT = 'Save card';
export const ACC_CARD_MODAL_PREVIEW_LABEL = 'Live preview';

/** Two-state inline add-section confirmation (`InlineConfirmAddButton`). */
export const ACC_INLINE_ADD_TRIGGER = 'Confirm adding section';
export const ACC_INLINE_ADD_CANCEL_ARM = 'Keep editing';
export const ACC_INLINE_ADD_BACK_OUT = 'Back out';
export const ACC_INLINE_ADD_DISCARD = 'Discard';
export const accInlineAddLabel = (subject: string): string => `Add ${subject}`;
export const accInlineAddConfirmLabel = (subject: string): string => `Confirm add ${subject}`;
export const accInlineAddPrompt = (subject: string): string => `Confirm adding ${subject}`;
export const accInlineAddDiscardLabel = (subject: string): string => `Discard ${subject}`;
