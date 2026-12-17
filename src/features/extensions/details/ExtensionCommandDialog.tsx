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
 * The CLI modal: when this hub cannot add,
 * remove or enable an extension itself, the action opens this dialog with the exact `agents-cli` command. The person
 * copies it and dismisses the dialog; nothing else happens here. The whole command shows, wrapped, in the code face
 * (never cut: it is the dialog's one job), and the footer holds Done, then the tonal Copy command.
 */
import React from 'react';
import { Button } from '../../../ui/foundation/Button.tsx';
import { Icon } from '../../../styles/Icons.tsx';
import { useCommandCopy } from '../../../ui/shared/calm/CommandButton.tsx';
import { CODE_FONT_FAMILY } from '../../../ui/code/codeFont.ts';
import { ADK_TONAL_ON_DIALOG, FormDialog } from '../../../platform/shared/fields.tsx';
import {
  ACC_EXT_CLI_COPIED,
  ACC_HV2_COPY_COMMAND,
  ACC_PAGE_ABOUT_DONE,
} from '../../../copy.ts';

export interface ExtensionCommand {
  title: string;
  lead: string;
  command: string;
}

export const ExtensionCommandDialog: React.FC<{
  id: string;
  open: boolean;
  command: ExtensionCommand | null;
  media?: React.ReactNode;
  onClose: () => void;
}> = ({ id, open, command, media, onClose }) => {
  const { copied, copy, live } = useCommandCopy(command?.command ?? '');
  return (
    <FormDialog
      id={id}
      open={open && command !== null}
      onClose={onClose}
      width={560}
      title={command?.title ?? ''}
      lead={command?.lead}
      media={media}
      actions={
        <>
          <Button id={`${id}-done`} type="button" variant="on-surface" size="ui-small" onClick={onClose}>
            {ACC_PAGE_ABOUT_DONE}
          </Button>
          <Button id={`${id}-copy`} type="button" variant="tonal-kit" size="ui-small" className={ADK_TONAL_ON_DIALOG} onClick={copy}>
            <span className="inline-grid items-center justify-items-center">
              <span aria-hidden={copied || undefined} className={copied ? 'invisible [grid-area:1/1]' : '[grid-area:1/1]'}>
                {ACC_HV2_COPY_COMMAND}
              </span>
              {copied && (
                <span className="inline-flex items-center gap-2 [grid-area:1/1]">
                  <Icon size={20}>check</Icon>
                  {ACC_EXT_CLI_COPIED}
                </span>
              )}
            </span>
          </Button>
        </>
      }
    >
      {command && (
        <pre
          id={`${id}-command`}
          data-ext-command=""
          className="whitespace-pre-wrap rounded-medium bg-ui-surface-dim px-4 py-3 body-medium text-ui-on-surface [overflow-wrap:anywhere]"
          style={{ fontFamily: CODE_FONT_FAMILY }}
        >
          {command.command}
        </pre>
      )}
      {live}
    </FormDialog>
  );
};
