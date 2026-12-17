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
 * A custom view tab's Rename and Delete dialogs (the retired custom view page's header
 * actions, now after Edit in the tab's menu). Both open in place over Home: Rename on the form
 * dialog owner `FormDialog` (420px), Delete on the confirm owner `DeleteConfirmDialog`. Rename holds the name field with
 * the view's icon picker beside it, as on the new-view page: the retired page header changed the icon too, and
 * Save stores both. The host keys each per opening, so a draft starts from the view's name and icon every time.
 */
import React, { useState } from 'react';
import { Button } from '../../ui/foundation/Button.tsx';
import { DeleteConfirmDialog } from '../../ui/overlays/dialogs/DeleteConfirmDialog.tsx';
import { ADK_TONAL_ON_DIALOG, FormDialog, FormTextField } from '../../platform/shared/fields.tsx';
import { resolveViewIcon, type ViewSpec } from '../../platform/views/index.ts';
import {
  ACC_VIEW_DELETE_TITLE,
  ACC_VIEW_RENAME_FIELD,
  ACC_VIEW_RENAME_TITLE,
  ACC_VIEW_TAB_DELETE,
  BUTTON_CANCEL,
  BUTTON_SAVE,
  accViewDeleteBody,
} from '../../copy.ts';
import { ViewIconPicker } from './ViewIconPicker.tsx';

export const RenameViewDialog: React.FC<{
  view: ViewSpec;
  open: boolean;
  onClose: () => void;
  onSave: (next: { name: string; icon: string }) => void;
}> = ({ view, open, onClose, onSave }) => {
  const [draft, setDraft] = useState(view.name);
  const savedIcon = resolveViewIcon(view.icon);
  const [icon, setIcon] = useState(savedIcon);
  const name = draft.trim();
  const ready = name.length > 0 && (name !== view.name || icon !== savedIcon);
  const id = `acc-view-${view.id}-rename`;
  const save = () => {
    if (!ready) return;
    onSave({ name, icon });
    onClose();
  };
  return (
    <FormDialog
      id={id}
      open={open}
      onClose={onClose}
      width={420}
      title={ACC_VIEW_RENAME_TITLE}
      onSubmit={save}
      actions={
        <>
          <Button id={`${id}-cancel`} type="button" variant="on-surface" size="ui-small" onClick={onClose}>
            {BUTTON_CANCEL}
          </Button>
          <Button id={`${id}-save`} type="submit" variant="tonal-kit" size="ui-small" className={ADK_TONAL_ON_DIALOG} disabled={!ready}>
            {BUTTON_SAVE}
          </Button>
        </>
      }
    >
      <div className="flex items-end gap-2">
        <div className="min-w-0 flex-1">
          <FormTextField id={`${id}-name`} label={ACC_VIEW_RENAME_FIELD} value={draft} onChange={(e) => setDraft(e.target.value)} autoFocus />
        </div>
        <ViewIconPicker id={`${id}-icon`} variant="field" value={icon} onChange={(next) => setIcon(resolveViewIcon(next))} />
      </div>
    </FormDialog>
  );
};

export const DeleteViewDialog: React.FC<{
  view: ViewSpec;
  open: boolean;
  onClose: () => void;
  onDelete: () => void;
}> = ({ view, open, onClose, onDelete }) => (
  <DeleteConfirmDialog
    open={open}
    onClose={onClose}
    animation="fade"
    title={ACC_VIEW_DELETE_TITLE}
    body={accViewDeleteBody(view.name)}
    confirmLabel={ACC_VIEW_TAB_DELETE}
    onConfirm={onDelete}
  />
);
