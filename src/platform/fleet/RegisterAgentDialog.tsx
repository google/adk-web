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
 * Registering happens in the coding agent through the publish skill.
 * Opens from the `AllAgentsTable` header (`playlist_add`), an optional table `addRow`, an unlisted `StatusCell` hover
 * action, or an unlisted agent's Overview header.
 */
import React from 'react';
import type { AgentRow } from '../../hub/index.ts';
import {
  ACC_MGR_HOME_REGISTER_COMMAND,
  ACC_MGR_HOME_REGISTER_DIRECT,
  ACC_MGR_HOME_REGISTER_DONE,
  ACC_MGR_HOME_REGISTER_LEAD,
  ACC_MGR_HOME_REGISTER_PROMPT_LABEL,
  ACC_MGR_HOME_REGISTER_SETUP,
  REGISTER_TITLE,
  accRegisterBulkPrompt,
  accRegisterSinglePrompt,
} from '../../copy.ts';
import { Button } from '../../ui/foundation/Button.tsx';
import { CommandRow } from '../shared/PageFrame.tsx';
import { ADK_TONAL_ON_DIALOG, FormDialog } from '../shared/fields.tsx';
import {
  catalogProjectOfRow,
  hubAddCommandOrNull,
  hubAddPreviewCommandOrNull,
  hubAddScanCommand,
} from './hubAddModel.ts';

export interface RegisterAgentDialogProps {
  open?: boolean;
  title?: string;
  row?: AgentRow | null;
  projects?: readonly string[];
  onClose: () => void;
}

export const RegisterAgentDialog: React.FC<RegisterAgentDialogProps> = ({
  open = true,
  title = REGISTER_TITLE,
  row,
  projects,
  onClose,
}) => {
  const singleProject = projects?.length === 1 ? projects[0]?.trim() || null : null;
  const promptText = row
    ? accRegisterSinglePrompt(
        row.display_name?.trim() || row.agent,
        row.url?.trim() || row.agent,
        catalogProjectOfRow(row),
      )
    : accRegisterBulkPrompt(singleProject);
  const directCommand = row ? hubAddCommandOrNull(row) : hubAddScanCommand(projects ?? []);
  const directPreview = row ? hubAddPreviewCommandOrNull(row) : directCommand;
  return (
    <FormDialog
      id="acc-fleet-register-dialog"
      open={open}
      onClose={onClose}
      title={title}
      lead={<p>{ACC_MGR_HOME_REGISTER_LEAD}</p>}
      width={720}
      actions={
        <Button
          id="acc-fleet-register-done"
          type="button"
          variant="tonal-kit"
          size="ui-small"
          className={ADK_TONAL_ON_DIALOG}
          onClick={onClose}
        >
          {ACC_MGR_HOME_REGISTER_DONE}
        </Button>
      }
    >
      <div className="flex flex-col gap-3">
        <p className="body-small text-ui-on-surface-variant">{ACC_MGR_HOME_REGISTER_PROMPT_LABEL}</p>
        <CommandRow
          id="acc-fleet-register-prompt"
          command={promptText}
          tone="tonal"
          kind="prompt"
          source="register-agent"
        />
        {directCommand && directPreview && (
          <>
            <p className="body-small text-ui-on-surface-variant">{ACC_MGR_HOME_REGISTER_DIRECT}</p>
            <CommandRow
              id="acc-fleet-register-hub-add"
              command={directPreview}
              copyText={directCommand}
              tone="tonal"
              agent={row?.agent}
              source="register-agent"
            />
          </>
        )}
        <p className="body-small text-ui-on-surface-variant">{ACC_MGR_HOME_REGISTER_SETUP}</p>
        <CommandRow
          id="acc-fleet-register-command"
          command={ACC_MGR_HOME_REGISTER_COMMAND}
          tone="tonal"
          source="register-agent"
        />
      </div>
    </FormDialog>
  );
};
