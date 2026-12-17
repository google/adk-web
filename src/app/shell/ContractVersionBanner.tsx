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
import { useQuery } from '@tanstack/react-query';
import {
  UI_CONTRACT_VERSION,
  checkHubContractCompatibility,
  hubInfoQuery,
  requiresCliUpdate,
} from '../../hub/index.ts';
import { useHubClient } from '../../platform/query/index.ts';
import { Icon } from '../../styles/Icons.tsx';
import { IconButton } from '../../ui/actions/IconButton.tsx';
import { Tooltip } from '../../ui/tooltip/Tooltip.tsx';
import {
  ACC_CONTRACT_BANNER_ARIA,
  ARIA_CLOSE,
  accContractUpdateCli,
  accContractUpdateUi,
} from '../../copy.ts';

export interface ContractVersionBannerProps {
  /** Override the UI contract version for tests; defaults to `UI_CONTRACT_VERSION`. */
  uiVersion?: string;
}

/**
 * Top-of-shell compatibility notice when `GET /api/v1/info` reports a hub contract version incompatible with this UI.
 * Renders nothing while loading, on fetch errors, when compatible, or after the user dismisses the current mismatch.
 */
export const ContractVersionBanner: React.FC<ContractVersionBannerProps> = ({
  uiVersion = UI_CONTRACT_VERSION,
}) => {
  const hub = useHubClient();
  const info = useQuery(hubInfoQuery(hub));

  const [dismissedKey, setDismissedKey] = useState<string | null>(null);

  if (!info.data) return null;

  const result = checkHubContractCompatibility(info.data, uiVersion);
  if (result.compatible) return null;

  const bannerKey = `${result.reason}:${result.hubVersion}:${result.minHubVersion}:${result.uiVersion}`;
  if (dismissedKey === bannerKey) return null;

  const message = requiresCliUpdate(result)
    ? accContractUpdateCli(result.hubVersion, result.uiVersion)
    : accContractUpdateUi(result.hubVersion, result.minHubVersion, result.uiVersion);

  return (
    <div
      role="alert"
      aria-label={ACC_CONTRACT_BANNER_ARIA}
      data-acc-contract-banner={result.reason}
      className="flex w-full shrink-0 items-center justify-between gap-3 border-b border-ui-on-surface-low bg-ui-warning-container px-4 py-2 text-ui-on-surface"
    >
      <div className="flex min-w-0 items-center gap-2 body-small">
        <Icon size={16} aria-hidden="true" className="shrink-0 text-ui-warning">
          warning
        </Icon>
        <span>{message}</span>
      </div>
      <Tooltip content={ARIA_CLOSE}>
        <IconButton
          variant="standard"
          size="xxsmall"
          aria-label={ARIA_CLOSE}
          onClick={() => setDismissedKey(bannerKey)}
        >
          <Icon size={16} aria-hidden="true">
            close
          </Icon>
        </IconButton>
      </Tooltip>
    </div>
  );
};
