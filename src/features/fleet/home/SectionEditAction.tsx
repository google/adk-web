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
 * Edit for a view section whose body does not claim Edit (`Fleet map`, `Needs attention`, `a2ui_block`,
 * `extension_module`). The section frame (`HomeGroup`) draws it in its run where the others' Edit stands, before
 * Delete: the same pencil (`HeaderIconButton`, glyph `edit`), named and tipped "Edit <section>". A press enters
 * inline edit mode directly in the section header (`useSectionInlineEdit().setEditing(true)`) and focuses the inline
 * section name field (`<id>-inline-name`) on the next animation frame — no rename modal.
 *
 * While inline edit mode is active (`inlineEdit?.editing`), this returns `null` because `HomeGroup` renders the
 * inline edit controls (`SectionInlineEditBar`: icon-only Cancel and Save) in the header run.
 *
 * A body whose controls own Edit (Key metrics, Manager section stats, a board, the Agents table) claims the slot
 * through `useSectionEdit`, so there is always one Edit button right before Delete. Outside a view canvas (a preview,
 * another page) there is no section to edit and it draws nothing.
 */
import React from 'react';
import { accEditSection } from '../../../copy.ts';
import { HeaderIconButton } from '../../../ui/shared/HeaderIconButton.tsx';
import { useSectionEdit, useSectionEditClaimed, type SectionEditClaims } from '../../../platform/views/sectionDelete.tsx';
import { useSectionInlineEdit } from '../../../platform/views/sectionInlineEdit.tsx';

export const SectionEditAction: React.FC<{
  /** The section's DOM base: the button is `<id>-edit`, and the inline name input is `<id>-inline-name`. */
  id: string;
  claims: SectionEditClaims;
  /** Steps aside (with the controls before Delete) while an armed Delete needs the line's room. */
  aside?: boolean;
}> = ({ id, claims, aside = false }) => {
  const claimed = useSectionEditClaimed(claims);
  const section = useSectionEdit({ claim: false });
  const inlineEdit = useSectionInlineEdit();
  if (!section || claimed || inlineEdit?.editing) return null;
  return (
    <HeaderIconButton
      id={`${id}-edit`}
      icon="edit"
      label={accEditSection(section.name)}
      data-home-group-edit=""
      className={aside ? 'hidden' : undefined}
      onClick={() => {
        inlineEdit?.setEditing(true);
        requestAnimationFrame(() => {
          const input = document.getElementById(`${id}-inline-name`);
          input?.focus({ preventScroll: true });
          if (input instanceof HTMLInputElement) input.select();
        });
      }}
    />
  );
};
