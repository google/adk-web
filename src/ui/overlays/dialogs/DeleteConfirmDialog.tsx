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

import React from 'react';
import { Dialog } from '../Dialog.tsx';
import { Button } from '../../foundation/Button.tsx';
import {
  BUTTON_CANCEL,
  BUTTON_DELETE,
  DIALOG_DELETE_CHAT_TITLE,
  DIALOG_DELETE_CHAT_BODY,
} from '../../../copy.ts';

interface DeleteConfirmDialogProps {
  open: boolean;
  onClose: () => void;
  /** Fired after the user confirms deletion. */
  onConfirm: (e: React.MouseEvent<HTMLElement>) => void;
  /** @default DIALOG_DELETE_CHAT_TITLE */
  title?: React.ReactNode;
  /** @default DIALOG_DELETE_CHAT_BODY */
  body?: React.ReactNode;
  /**
   * Label for the confirm button. Defaults to "Delete"; pass e.g. BUTTON_REMOVE
   * / BUTTON_LEAVE / BUTTON_DISCONNECT so the verb matches the action.
   * @default BUTTON_DELETE
   */
  confirmLabel?: React.ReactNode;
  /** Forwarded to Dialog. Raise above the menu layer when opened from a menu. */
  zIndex?: number;
  /** Forwarded to Dialog. The ACC passes `fade` (views/command-center/AGENTS.md "Dialogs open like the Material 2 dialog"). */
  animation?: 'scale' | 'fade';
}

/**
 * The shared "Delete" confirmation dialog used by both the navigation rail chat
 * items and the chat App bar's overflow menu. Cancel / Delete actions; the
 * dialog closes before invoking `onConfirm`.
 */
export const DeleteConfirmDialog: React.FC<DeleteConfirmDialogProps> = ({
  open,
  onClose,
  onConfirm,
  title = DIALOG_DELETE_CHAT_TITLE,
  body = DIALOG_DELETE_CHAT_BODY,
  confirmLabel = BUTTON_DELETE,
  zIndex,
  animation,
}) => (
  // An alert dialog: a question that waits for its answer. Cancel takes the first focus (the Dialog owner's rule).
  <Dialog
    role="alertdialog"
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
        {/* A text Cancel in ink, then the destructive confirm filled with the error role, both 36px. */}
        <Button variant="on-surface" size="ui-small" onClick={onClose}>
          {BUTTON_CANCEL}
        </Button>
        <Button
          variant="destructive"
          size="ui-small"
          onClick={(e) => {
            onClose();
            onConfirm(e);
          }}
        >
          {confirmLabel}
        </Button>
      </>
    }
  >
    {body}
  </Dialog>
);

