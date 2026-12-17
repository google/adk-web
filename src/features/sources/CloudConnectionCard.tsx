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
import { Icon } from '../../styles/Icons.tsx';
import { Button } from '../../ui/foundation/Button.tsx';
import { SectionCard } from '../../ui/shared/calm/SectionCard.tsx';
import { openProjectPicker } from '../../platform/cloud/projectPickerStore.ts';
import { isLocalAuthFailure, localAuthExplanation } from '../../platform/cloud/useCloudAccount.tsx';
import { useRecheckCloudAuth } from '../../platform/cloud/useCloudConnection.ts';
import { useCloudStatus, useHubCapabilitiesVersion } from '../../platform/core/state.ts';
import { CommandRow } from '../../platform/shared/PageFrame.tsx';
import {
  ACC_CLOUD_UNREACHABLE,
  ACC_MANAGE_PROJECTS,
  ACC_PROJECTS_NONE_SELECTED,
  ACC_SOURCES_CONNECTION_TITLE,
  ADK_CLOUD_ADC_LOGIN_COMMAND,
  ADK_CLOUD_CHECK_AGAIN,
  ADK_CLOUD_CHECKING,
  ADK_CLOUD_PROJECT,
  BUTTON_TRY_AGAIN,
} from '../../copy.ts';

const ID = 'acc-sources-cloud';

export const CloudConnectionCard: React.FC = () => {
  const status = useCloudStatus();
  const recheckAuth = useRecheckCloudAuth();
  useHubCapabilitiesVersion();

  const failed = status.isError || (status.errorUpdateCount > 0 && status.isFetching && !status.data);
  const checking = status.isPending || (failed && status.isFetching);
  const unreachable = failed && !status.isFetching;
  const needsLocalAuth = !checking && !failed && isLocalAuthFailure(status.data);

  const recheckLocalAuth = () => {
    if (status.isFetching || recheckAuth.isPending) return;
    recheckAuth.mutate();
  };

  const connected = Boolean(!failed && status.data?.connected);
  const account = !failed ? (status.data?.account ?? null) : null;
  const project = !failed ? (status.data?.project ?? null) : null;

  return (
    <SectionCard id="acc-sources-connection" innerClassName="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
          <h2 className="body-medium-emphasized text-ui-on-surface">{ACC_SOURCES_CONNECTION_TITLE}</h2>
          {account && <span className="truncate body-small text-ui-on-surface-variant">{account}</span>}
        </div>
      </div>

      {checking ? (
        <p className="body-small text-ui-on-surface-variant">{ADK_CLOUD_CHECKING}</p>
      ) : unreachable ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p id={`${ID}-error`} role="alert" className="flex items-start gap-2 body-medium text-ui-on-surface">
            <span aria-hidden className="-ms-0.5 flex h-5 shrink-0 items-center overflow-clip">
              <Icon size={20} className="text-ui-error">
                error
              </Icon>
            </span>
            <span>{ACC_CLOUD_UNREACHABLE}</span>
          </p>
          <Button
            id={`${ID}-retry`}
            type="button"
            variant="tonal-kit"
            size="ui-small"
            disabled={status.isFetching}
            onClick={() => void status.refetch()}
          >
            {BUTTON_TRY_AGAIN}
          </Button>
        </div>
      ) : needsLocalAuth && status.data ? (
        <div className="flex flex-col gap-3">
          <p id={`${ID}-auth-error`} role="alert" className="flex items-start gap-2 body-medium text-ui-on-surface">
            <span aria-hidden className="-ms-0.5 flex h-5 shrink-0 items-center overflow-clip">
              <Icon size={20} className="text-ui-error">
                error
              </Icon>
            </span>
            <span>{localAuthExplanation(status.data)}</span>
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <CommandRow id={`${ID}-login`} command={ADK_CLOUD_ADC_LOGIN_COMMAND} tone="tonal" />
            <Button
              id={`${ID}-recheck`}
              type="button"
              variant="tonal-kit"
              size="ui-small"
              disabled={status.isFetching || recheckAuth.isPending}
              onClick={recheckLocalAuth}
            >
              {ADK_CLOUD_CHECK_AGAIN}
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 flex-col gap-0.5">
            <span className="body-small text-ui-on-surface-variant">{ADK_CLOUD_PROJECT}</span>
            <span
              id={`${ID}-project-value`}
              className={
                project
                  ? 'truncate font-mono body-medium text-ui-on-surface'
                  : 'body-medium text-ui-on-surface-variant'
              }
            >
              {project ?? ACC_PROJECTS_NONE_SELECTED}
            </span>
          </div>
          <Button
            id={`${ID}-manage`}
            type="button"
            variant={connected ? 'tonal-kit' : 'accent'}
            size="ui-small"
            onClick={() => openProjectPicker()}
          >
            {ACC_MANAGE_PROJECTS}
          </Button>
        </div>
      )}
    </SectionCard>
  );
};
