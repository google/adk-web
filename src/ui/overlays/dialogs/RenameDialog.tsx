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

import React, { useState, useEffect, useRef } from 'react';
import { Dialog } from '../Dialog.tsx';
import { Button } from '../../foundation/Button.tsx';
import { TextField } from '../../text-fields/TextField.tsx';
import { handleEnterKey } from '../../../sdk/core/text/enterKey.ts';
import {
  BUTTON_CANCEL,
  BUTTON_RENAME,
  DIALOG_RENAME_CHAT_TITLE,
  DIALOG_RENAME_CHAT_FIELD_LABEL,
} from '../../../copy.ts';

interface RenameDialogProps {
  open: boolean;
  onClose: () => void;
  /** The current name, used to seed the field and disable "no-op" renames. */
  currentName: string;
  /** Fired with the trimmed new name after the user confirms. */
  onRename: (newName: string) => void;
  /** @default DIALOG_RENAME_CHAT_TITLE */
  title?: React.ReactNode;
  /** Accessible label for the text field. @default DIALOG_RENAME_CHAT_FIELD_LABEL */
  fieldLabel?: string;
  /** Forwarded to Dialog. Raise above the menu layer when opened from a menu. */
  zIndex?: number;
  /** Forwarded to Dialog. The ACC passes `fade` (views/command-center/AGENTS.md "Dialogs open like the Material 2 dialog"). */
  animation?: 'scale' | 'fade';
}

/**
 * The shared "Rename" dialog used by both the navigation rail chat items and
 * the chat App bar's overflow menu. A single outlined text field pre-filled
 * with the current name; confirming is disabled while the name is empty or
 * unchanged. Enter submits.
 */
export const RenameDialog: React.FC<RenameDialogProps> = ({
  open,
  onClose,
  currentName,
  onRename,
  title = DIALOG_RENAME_CHAT_TITLE,
  fieldLabel = DIALOG_RENAME_CHAT_FIELD_LABEL,
  zIndex,
  animation,
}) => {
  const [value, setValue] = useState(currentName);
  const inputRef = useRef<HTMLInputElement | HTMLTextAreaElement>(null);
  const trimmed = value.trim();
  const isDisabled = trimmed === '' || trimmed === currentName.trim();

  // Reset the field to the current name whenever the dialog opens. Keyed on `open` only: a `currentName` that
  // changes while the dialog is open must not clobber an in-progress edit.
  const [wasOpen, setWasOpen] = useState(open);
  if (wasOpen !== open) {
    setWasOpen(open);
    if (open) setValue(currentName);
  }

  // Focus and select the field once it has opened (after the Dialog's own container focus runs on the next tick).
  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 60);
    return () => clearTimeout(timer);
  }, [open]);

  const submit = () => {
    if (isDisabled) return;
    onRename(trimmed);
    onClose();
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      variant="left-aligned"
      size="medium"
      hideCloseButton
      zIndex={zIndex}
      animation={animation}
      title={title}
      actions={
        <>
          {/* A text Cancel in ink, then the tonal confirm on the dialog's surface, both 36px. */}
          <Button variant="on-surface" size="ui-small" onClick={onClose}>
            {BUTTON_CANCEL}
          </Button>
          <Button
            variant="tonal-dialog"
            size="ui-small"
            disabled={isDisabled}
            onClick={submit}
          >
            {BUTTON_RENAME}
          </Button>
        </>
      }
    >
      <div className="py-2">
        <TextField
          ref={inputRef}
          variant="outlined"
          noLabel
          label={fieldLabel}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            // This field can be a React descendant of a list-item root whose
            // keydown handler preventDefaults Space/Enter. React events bubble
            // through the component tree even though the Dialog is portaled, so
            // stop propagation to keep typing (incl. spaces) working.
            e.stopPropagation();
            // Enter renames, never while an input method composes (confirming a candidate is not a rename).
            handleEnterKey(e, { submit });
          }}
        />
      </div>
    </Dialog>
  );
};

