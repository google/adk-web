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

import React, { useState } from 'react';
import { Button } from '../../ui/foundation/Button.tsx';
import { FormDialog, FormTextField, ADK_TONAL_ON_DIALOG } from '../../platform/shared/fields.tsx';
import {
  ADK_PLAYGROUND_DELETE_BODY,
  ADK_PLAYGROUND_DELETE_TITLE,
  ADK_PLAYGROUND_RENAME_FAILED,
  ADK_PLAYGROUND_RENAME_FIELD,
  ADK_PLAYGROUND_RENAME_TITLE,
  ADK_REPLAY_RERUN_BODY,
  ADK_REPLAY_RERUN_CONFIRM,
  ADK_REPLAY_RERUN_TITLE,
  ADK_TRY_USER,
  ADK_TRY_USER_DIALOG_TITLE,
  ADK_TRY_USER_HELP,
  ADK_TRY_USER_SAVE,
  BUTTON_CANCEL,
  BUTTON_RENAME,
  MENU_DELETE,
} from '../../copy.ts';

/** Delete session asks first: the 420px UI kit dialog, text Cancel beside the tonal confirm. */
export const DeleteSessionDialog: React.FC<{ open: boolean; onClose: () => void; onConfirm: () => void }> = ({ open, onClose, onConfirm }) => (
  <FormDialog
    id="adk-delete-session"
    open={open}
    onClose={onClose}
    width={420}
    title={ADK_PLAYGROUND_DELETE_TITLE}
    lead={<p>{ADK_PLAYGROUND_DELETE_BODY}</p>}
    onSubmit={onConfirm}
    actions={
      <>
        <Button id="adk-delete-session-cancel" type="button" variant="on-surface" size="ui-small" onClick={onClose}>
          {BUTTON_CANCEL}
        </Button>
        {/* A destructive confirm is filled with the error role. */}
        <Button id="adk-delete-session-confirm" type="submit" variant="destructive" size="ui-small" autoFocus>
          {MENU_DELETE}
        </Button>
      </>
    }
  />
);

/** An agent that keeps its own sessions cannot copy earlier turns: replay asks before re-running them. */
export const ReplayRerunDialog: React.FC<{ open: boolean; onClose: () => void; onConfirm: () => void }> = ({ open, onClose, onConfirm }) => (
  <FormDialog
    id="adk-replay-rerun"
    open={open}
    onClose={onClose}
    width={420}
    title={ADK_REPLAY_RERUN_TITLE}
    lead={<p>{ADK_REPLAY_RERUN_BODY}</p>}
    onSubmit={onConfirm}
    actions={
      <>
        <Button id="adk-replay-rerun-cancel" type="button" variant="on-surface" size="ui-small" onClick={onClose} autoFocus>
          {BUTTON_CANCEL}
        </Button>
        <Button id="adk-replay-rerun-confirm" type="submit" variant="tonal-kit" size="ui-small" className={ADK_TONAL_ON_DIALOG}>
          {ADK_REPLAY_RERUN_CONFIRM}
        </Button>
      </>
    }
  />
);

/**
 * Rename session (`adk web`'s rename): one field seeded with the current title, the same 420px dialog as Delete.
 * Rename stays off while the name is empty or unchanged, or while the rename is on its way; Enter submits. It
 * closes once the runtime took the name, and says why in the field when it didn't.
 */
export const RenameSessionDialog: React.FC<{
  open: boolean;
  currentName: string;
  onClose: () => void;
  onRename: (name: string) => Promise<void>;
}> = ({ open, currentName, onClose, onRename }) => {
  const [value, setValue] = useState(currentName);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // Each opening starts from the current name, never a half-typed one from before (set while rendering, as React
  // advises for state that follows a prop).
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setValue(currentName);
      setError('');
      setBusy(false);
    }
  }
  const name = value.trim();
  const disabled = busy || !name || name === currentName.trim();
  const submit = async () => {
    if (disabled) return;
    setBusy(true);
    setError('');
    try {
      await onRename(name);
      onClose();
    } catch (err) {
      setError(ADK_PLAYGROUND_RENAME_FAILED.replace('{message}', err instanceof Error ? err.message : String(err)));
    } finally {
      setBusy(false);
    }
  };
  return (
    <FormDialog
      id="adk-rename-session"
      open={open}
      onClose={onClose}
      width={420}
      title={ADK_PLAYGROUND_RENAME_TITLE}
      onSubmit={() => void submit()}
      actions={
        <>
          <Button id="adk-rename-session-cancel" type="button" variant="on-surface" size="ui-small" onClick={onClose}>
            {BUTTON_CANCEL}
          </Button>
          <Button
            id="adk-rename-session-confirm"
            type="submit"
            variant="tonal-kit"
            size="ui-small"
            className={ADK_TONAL_ON_DIALOG}
            disabled={disabled}
          >
            {BUTTON_RENAME}
          </Button>
        </>
      }
    >
      <FormTextField
        id="adk-rename-session-name"
        label={ADK_PLAYGROUND_RENAME_FIELD}
        value={value}
        onChange={(e) => {
          setValue(e.target.value);
          setError('');
        }}
        error={error}
        autoFocus
        onFocus={(e) => e.currentTarget.select()}
      />
    </FormDialog>
  );
};

/** Lets local Playground users update which user ID deployed turns run as without leaving the thread. */
export const ChangeUserIdDialog: React.FC<{
  open: boolean;
  currentUserId: string;
  onClose: () => void;
  onSave: (userId: string) => void;
}> = ({ open, currentUserId, onClose, onSave }) => {
  const [value, setValue] = useState(currentUserId);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setValue(currentUserId);
  }
  const next = value.trim();
  const disabled = !next || next === currentUserId.trim();
  return (
    <FormDialog
      id="adk-try-user-dialog"
      open={open}
      onClose={onClose}
      width={420}
      title={ADK_TRY_USER_DIALOG_TITLE}
      onSubmit={() => {
        if (disabled) return;
        onSave(next);
        onClose();
      }}
      actions={
        <>
          <Button id="adk-try-user-dialog-cancel" type="button" variant="on-surface" size="ui-small" onClick={onClose}>
            {BUTTON_CANCEL}
          </Button>
          <Button
            id="adk-try-user-dialog-save"
            type="submit"
            variant="tonal-kit"
            size="ui-small"
            className={ADK_TONAL_ON_DIALOG}
            disabled={disabled}
          >
            {ADK_TRY_USER_SAVE}
          </Button>
        </>
      }
    >
      <FormTextField
        id="adk-try-user-dialog-input"
        label={ADK_TRY_USER}
        value={value}
        help={ADK_TRY_USER_HELP}
        onChange={(e) => setValue(e.target.value)}
        autoFocus
        onFocus={(e) => e.currentTarget.select()}
      />
    </FormDialog>
  );
};
