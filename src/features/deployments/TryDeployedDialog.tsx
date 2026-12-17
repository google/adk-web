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
import { Icon } from '../../styles/Icons.tsx';
import { Button } from '../../ui/foundation/Button.tsx';
import { useCloudStatus } from '../../platform/core/state.ts';
import { formatDeploymentOptions, isProdDeployment } from '../../platform/fleet/deploymentOptions.ts';
import type { Deployment } from '../../platform/core/adkTypes.ts';
import { FormDialog, Rows, FormSelectField, FormTextField, ADK_TONAL_ON_DIALOG } from '../../platform/shared/fields.tsx';
import {
  ADK_PAGE_DEPLOYMENT,
  ADK_TRY_NOTE_TITLE,
  ADK_TRY_NOTE_TITLE_NO_ENV,
  ADK_TRY_START,
  ADK_TRY_TITLE,
  ADK_TRY_USER,
  ADK_TRY_USER_HELP,
  ADK_TRY_USER_REMOTE_HELP,
  ADK_TRY_USER_SIGN_IN_HELP,
  ADK_TRY_WARNING_CODE,
  ADK_TRY_WARNING_QUOTA,
  ADK_TRY_WARNING_SESSIONS,
  ADK_TRY_WARNING_TITLE,
  ADK_TRY_WARNING_TOOLS,
  BUTTON_CANCEL,
} from '../../copy.ts';

const ID = 'adk-try';
export const ADK_TRY_DEFAULT_USER = 'local-user';

export interface TryDeployedDialogProps {
  open: boolean;
  onClose: () => void;
  app: string;
  project: string;
  deployments: Deployment[];
  /** Preselects the row's own deployment when opened from its Try it. */
  initialId?: string;
  /** Seeds the editable user ID field on local hosts when opened. */
  initialUserId?: string;
  /** Hides the deployment picker when the target deployment was already chosen in Playground. */
  lockedDeployment?: boolean;
  /** The agent runs only in Google Cloud: the line about local changes goes. */
  cloudOnly?: boolean;
  onStart: (deployment: Deployment, userId: string) => void;
}

/**
 * "Talk to a deployed agent": field-first `<AdkRows>`
 * with deployment & user ID (locked to `chatUserId` on remote Hub), followed by the uncontained
 * consequence section (Prod warning vs neutral env/no-env info note).
 */
export const TryDeployedDialog: React.FC<TryDeployedDialogProps> = ({
  open,
  onClose,
  app,
  project,
  deployments,
  initialId,
  initialUserId,
  lockedDeployment = false,
  cloudOnly = false,
  onStart,
}) => {
  const usable = deployments.filter((d) => d.state !== 'failed');
  const formattedOptions = formatDeploymentOptions(usable, { sort: false });
  const [chosen, setChosen] = useState<string | null>(initialId ?? null);
  const [typedUser, setTypedUser] = useState(initialUserId?.trim() || ADK_TRY_DEFAULT_USER);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setChosen(initialId ?? null);
      setTypedUser(initialUserId?.trim() || ADK_TRY_DEFAULT_USER);
    }
  }
  const picked = chosen && usable.some((d) => d.id === chosen) ? chosen : (usable[0]?.id ?? null);
  const cloud = useCloudStatus();
  // The team instance refuses chat as anyone but the session's chat_user_id (403 user_mismatch); none means not signed in.
  const remote = cloud.data?.host === 'remote';
  const userId = remote ? (cloud.data?.chatUserId ?? '') : typedUser;
  const deployment = deployments.find((d) => d.id === picked) ?? null;
  const canStart = !cloud.isPending && !!deployment && !!userId.trim();
  const billingProject = deployment?.project?.trim() || project;
  const fill = (s: string) => s.replace('{agent}', app).replace('{project}', billingProject);
  const env = deployment?.env;
  const prod = isProdDeployment(deployment ?? undefined);
  const noteTitle = !env ? ADK_TRY_NOTE_TITLE_NO_ENV : prod ? ADK_TRY_WARNING_TITLE : ADK_TRY_NOTE_TITLE.replace('{env}', env);

  return (
    <FormDialog
      id={ID}
      open={open}
      onClose={onClose}
      title={ADK_TRY_TITLE}
      onSubmit={() => canStart && deployment && onStart(deployment, userId.trim())}
      actions={
        <>
          <Button id={`${ID}-cancel`} type="button" variant="on-surface" size="ui-small" onClick={onClose}>
            {BUTTON_CANCEL}
          </Button>
          <Button
            id={`${ID}-start`}
            type="submit"
            variant="tonal-kit"
            size="ui-small"
            className={ADK_TONAL_ON_DIALOG}
            disabled={!canStart}
            autoFocus
          >
            {ADK_TRY_START}
          </Button>
        </>
      }
    >
      <Rows>
        {!lockedDeployment && (
          <FormSelectField
            id={`${ID}-deployment`}
            label={ADK_PAGE_DEPLOYMENT}
            value={picked ?? ''}
            options={formattedOptions.map((opt) => ({
              value: opt.id,
              label: opt.selectLabel,
              icon: opt.glyph,
            }))}
            onChange={setChosen}
          />
        )}
        <FormTextField
          id={`${ID}-user`}
          label={ADK_TRY_USER}
          value={userId}
          readOnly={remote}
          onChange={(e) => setTypedUser(e.target.value)}
          help={!remote ? ADK_TRY_USER_HELP : userId ? ADK_TRY_USER_REMOTE_HELP : ADK_TRY_USER_SIGN_IN_HELP}
        />
      </Rows>
      <section aria-labelledby={`${ID}-warning`} className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2 gap-y-1">
        <span aria-hidden className="-ms-0.5 flex h-5 items-center">
          <Icon size={20} className={prod ? 'text-ui-warning' : 'text-ui-on-surface-variant'}>
            {prod ? 'warning' : 'info'}
          </Icon>
        </span>
        <h3 id={`${ID}-warning`} className="body-medium-emphasized text-ui-on-surface">
          {noteTitle}
        </h3>
        <ul className="col-start-2 flex flex-col gap-1 body-medium text-ui-on-surface-variant [text-wrap:pretty]">
          {!cloudOnly && <li>{fill(ADK_TRY_WARNING_CODE)}</li>}
          <li>{fill(ADK_TRY_WARNING_QUOTA)}</li>
          <li>{fill(ADK_TRY_WARNING_TOOLS)}</li>
          <li>{fill(ADK_TRY_WARNING_SESSIONS)}</li>
        </ul>
      </section>
    </FormDialog>
  );
};
