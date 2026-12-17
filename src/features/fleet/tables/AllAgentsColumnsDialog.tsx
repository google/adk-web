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
 * The column picker for `AllAgentsTable`: the
 * pick-and-order dialog (`PickOrderDialog`) over every available optional field (built-in fields plus
 * extension-contributed columns such as Channels). `Agent` always leads the table and is not listed. Save keeps the
 * checked fields in the list's order, which is the columns' order after `Agent`.
 *
 * Inside a view's Agents section it is the section's Edit dialog (`useSectionEdit()`): its title is
 * the section's name as a field, and its footer starts with the section's inline delete, then Reset to default. A table
 * outside a view section (a detail page) keeps the title "Columns" and shows no Delete. It claims the section's Edit
 * while it is mounted, so `AllAgentsTable` mounts it only while the table draws its own Edit or the dialog shows: a
 * table with no rows yet draws no Edit, and the section frame's Edit (the name alone) stands in.
 * Its empty-state lockup hides the section's title line instead.
 */
import React from 'react';
import { PickOrderDialog } from '../../../platform/shared/PickOrderDialog.tsx';
import { useSectionEdit } from '../../../platform/views/sectionDelete.tsx';
import type { AllAgentsFieldKey } from './allAgentsColumnsStore.ts';
import {
  ACC_AGENTS_COLS_DIALOG_LEAD,
  ACC_AGENTS_COLS_DIALOG_LIST,
  ACC_AGENTS_COLS_DIALOG_MIN,
  ACC_AGENTS_COLS_DIALOG_TITLE,
} from '../../../copy.ts';

export interface AllAgentsColumnOption {
  key: AllAgentsFieldKey;
  label: string;
}

export const AllAgentsColumnsDialog: React.FC<{
  id: string;
  open: boolean;
  onClose: () => void;
  catalog: readonly AllAgentsColumnOption[];
  shown: readonly AllAgentsFieldKey[];
  defaults: readonly AllAgentsFieldKey[];
  onSave: (keys: AllAgentsFieldKey[]) => void;
  onPreview?: (keys: AllAgentsFieldKey[]) => void;
}> = (props) => {
  const section = useSectionEdit();
  return (
    <PickOrderDialog<AllAgentsFieldKey>
      {...props}
      title={ACC_AGENTS_COLS_DIALOG_TITLE}
      lead={ACC_AGENTS_COLS_DIALOG_LEAD}
      listLabel={ACC_AGENTS_COLS_DIALOG_LIST}
      minError={ACC_AGENTS_COLS_DIALOG_MIN}
      section={section}
    />
  );
};
