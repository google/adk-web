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

// Deleting a section from a view, from its header on the page or from its Edit dialog
// (`platform/views/sectionDelete.tsx`).

import { ACC_HOME_ATTENTION_UNDO } from './home.ts';

/**
 * The action's accessible name and tooltip, named by the section it deletes ("Delete Cost & usage"): on the section's
 * header, on its Edit dialog's title line and on its row in the view's Edit dialog, one name in all three.
 */
export const accSectionDeleteLabel = (section: string): string => accInlineDeleteLabel(section);
/** The action's tooltip when the section is the view's only shown section (it is `aria-disabled` then). */
export const ACC_SECTION_DELETE_LAST_TOOLTIP = 'A view keeps at least one section';
/** The toast after a delete, named by the section's title. */
export const accSectionDeletedToast = (label: string): string => `${label} deleted`;
/** The toast after the view's Edit dialog deleted several sections on Save, named by their titles ("A and B deleted"). */
export const accSectionsDeletedToast = (labels: readonly string[]): string =>
  accSectionDeletedToast(new Intl.ListFormat('en', { type: 'conjunction' }).format(labels));
/** The toast's action: Home's one Undo word, reused for every Undo toast of a view's sections. */
export const ACC_VIEW_SECTION_UNDO = ACC_HOME_ATTENTION_UNDO;

// The inline delete confirmation (`ui/shared/InlineDeleteButton.tsx`).

/** The idle trash's name and tooltip, named by what it deletes ("Delete Cost & usage"). */
export const accInlineDeleteLabel = (subject: string): string => `Delete ${subject}`;
/** The armed trash's name: a press on it backs out. */
export const ACC_INLINE_DELETE_CANCEL = 'Cancel delete';
/** The drawer's Confirm, named by what it deletes ("Confirm delete Cost & usage"). */
export const accInlineDeleteConfirmLabel = (subject: string): string => `Confirm delete ${subject}`;
/** What the live region says when the control arms ("Confirm delete Cost & usage?"). */
export const accInlineDeletePrompt = (subject: string): string => `${accInlineDeleteConfirmLabel(subject)}?`;
/** The drawer's second action: it disarms, nothing is deleted. */
export const ACC_INLINE_DELETE_BACK_OUT = 'Back out';
