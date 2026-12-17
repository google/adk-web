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

/**
 * Shared inline section editing action bar: icon-only Cancel (`close`, quiet) and Save
 * (`InlineConfirmAddGlyph`, tonal circle) with clear kit hover/focus tooltips (`"Cancel"` and `"Save"`).
 *
 * Rendered by every section inline edit host (`HomeGroup`, standalone `KeyMetricsSection`, and standalone
 * `AnalyticsBoardSection`) so all sections share identical iconography, tooltips, spacing, and alignment.
 */
import React from 'react';
import {
  ACC_INLINE_EDIT_CANCEL,
  ACC_INLINE_EDIT_SAVE,
  accInlineEditSectionCancel,
  accInlineEditSectionSave,
} from '../../copy.ts';
import { cn } from '../../lib/utils.ts';
import { HeaderIconButton } from './HeaderIconButton.tsx';
import { InlineConfirmAddGlyph } from './InlineConfirmAddButton.tsx';

export interface SectionInlineEditBarProps {
  /** Base DOM id: Cancel takes `<id>-cancel`, Save takes `<id>-save`. */
  readonly id: string;
  /** Section title for accessible button names (`"Cancel editing <section>"`, `"Save <section>"`). */
  readonly sectionLabel?: string;
  /** Discards edits made in this session and exits inline editing. */
  readonly onCancel: () => void;
  /** Commits edits made in this session and exits inline editing. */
  readonly onSave: () => void;
  /** Cancels `SectionTitleRow`'s `-me-2` on non-fold headers so the tonal Save circle aligns on the 4px text axis. */
  readonly alignEnd?: boolean;
  /** Optional extra `data-*` attributes forwarded onto the bar wrapper. */
  readonly barData?: Record<`data-${string}`, string>;
  /** Optional extra `data-*` attributes forwarded onto the Cancel button. */
  readonly cancelData?: Record<`data-${string}`, string>;
  /** Optional extra `data-*` attributes forwarded onto the Save button. */
  readonly saveData?: Record<`data-${string}`, string>;
}

export const SectionInlineEditBar: React.FC<SectionInlineEditBarProps> = ({
  id,
  sectionLabel,
  onCancel,
  onSave,
  alignEnd = false,
  barData,
  cancelData,
  saveData,
}) => {
  const cancelLabel = sectionLabel ? accInlineEditSectionCancel(sectionLabel) : ACC_INLINE_EDIT_CANCEL;
  const saveLabel = sectionLabel ? accInlineEditSectionSave(sectionLabel) : ACC_INLINE_EDIT_SAVE;

  return (
    <div
      {...barData}
      data-section-inline-edit-bar=""
      className={cn('flex items-center gap-1', alignEnd && 'me-2')}
    >
      <HeaderIconButton
        {...cancelData}
        id={`${id}-cancel`}
        icon="close"
        label={cancelLabel}
        tooltip={ACC_INLINE_EDIT_CANCEL}
        data-section-inline-cancel=""
        onClick={onCancel}
      />
      <HeaderIconButton
        {...saveData}
        id={`${id}-save`}
        icon={<InlineConfirmAddGlyph />}
        tone="tonal"
        label={saveLabel}
        tooltip={ACC_INLINE_EDIT_SAVE}
        data-section-inline-save=""
        onClick={onSave}
      />
    </div>
  );
};
