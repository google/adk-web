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
import { useQuery } from '@tanstack/react-query';
import { ROUTES } from '../routes.ts';
import { staleFor } from '../hub/index.ts';
import { toast } from '../sdk/patterns/toast/toastStore.ts';
import { useAppNavigate, useCloudStatus } from '../platform/core/state.ts';
import { usePinnedProjects } from '../platform/cloud/pinnedProjects.ts';
import { openProjectPicker } from '../platform/cloud/projectPickerStore.ts';
import { signOutOfTeamInstance } from '../platform/cloud/signOut.ts';
import { useCloudAccount } from '../platform/cloud/useCloudAccount.tsx';
import { useSelectCloudProjects } from '../platform/cloud/useCloudConnection.ts';
import { getSourcesTransport } from '../features/sources/index.ts';
import { Icon } from '../styles/Icons.tsx';
import { Avatar } from '../ui/foundation/Avatar.tsx';
import { Menu } from '../ui/menu/Menu.tsx';
import { MenuDivider } from '../ui/menu/MenuDivider.tsx';
import { MenuItem } from '../ui/menu/MenuItem.tsx';
import {
  ACC_ACCOUNT_MENU_ARIA,
  ACC_MANAGE_PROJECTS,
  ACC_SOURCES_ACCOUNT_MENU_ALL_READY,
  ACC_SOURCES_ACCOUNT_MENU_NOT_CONNECTED,
  ACC_SOURCES_PAGE_TITLE,
  BUTTON_SIGN_OUT,
  accProjectSwitched,
  accSourcesAccountMenuNeedsSetup,
} from '../copy.ts';

const QUICK_SWITCH_LIMIT = 3;

export const AccountMenu: React.FC<{
  anchorEl: HTMLElement | null;
  onClose: () => void;
}> = ({ anchorEl, onClose }) => {
  const open = Boolean(anchorEl);
  const navigate = useAppNavigate();
  const status = useCloudStatus();
  const account = useCloudAccount();
  const { pinnedProjects } = usePinnedProjects();

  const project = status.data?.project ?? undefined;
  const sourcesQuery = useQuery({
    queryKey: ['acc', 'sources', project ?? ''],
    enabled: open && account.connected,
    staleTime: staleFor('detail'),
    queryFn: ({ signal }) => getSourcesTransport().getSources({ project, signal }),
  });

  const switchProject = useSelectCloudProjects({
    onSuccess: (_nextStatus, projects) => {
      if (projects[0]) toast.show(accProjectSwitched(projects[0]));
    },
  });

  const sourcesStatusText = (() => {
    if (!account.connected) return ACC_SOURCES_ACCOUNT_MENU_NOT_CONNECTED;
    const sources = sourcesQuery.data?.sources;
    if (!sources) return undefined;
    const needsSetupCount = sources.filter((s) => s.status === 'needs_setup' || s.status === 'no_access').length;
    return needsSetupCount > 0 ? accSourcesAccountMenuNeedsSetup(needsSetupCount) : ACC_SOURCES_ACCOUNT_MENU_ALL_READY;
  })();

  const quickSwitchProjects = pinnedProjects.slice(0, QUICK_SWITCH_LIMIT);
  const headerSupportingText = account.connected && project ? project : account.supportingText;

  return (
    <Menu
      id="acc-account-menu"
      aria-label={ACC_ACCOUNT_MENU_ARIA}
      anchorEl={anchorEl}
      open={open}
      onClose={onClose}
      holdTopWhileOpen
      anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
      transformOrigin={{ vertical: 'top', horizontal: 'right' }}
      className="!p-2 select-none !overflow-visible !w-[280px]"
    >
      <div id="acc-account-menu-header" className="flex items-center gap-2 px-2 py-1.5 select-none">
        {account.account && <Avatar alt={account.account} size={32} decorative />}
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="truncate body-medium text-ui-on-surface">{account.headline}</span>
          <span className="truncate body-small text-ui-on-surface-variant">{headerSupportingText}</span>
        </div>
      </div>
      <MenuDivider />
      {quickSwitchProjects.length > 0 && (
        <>
          {quickSwitchProjects.map((pinnedId) => {
            const active = project === pinnedId;
            return (
              <MenuItem
                key={pinnedId}
                id={`acc-account-menu-pin-${pinnedId}`}
                leadingSymbol="keep"
                headline={pinnedId}
                trailingIcon={active ? <Icon size={20}>check</Icon> : undefined}
                disabled={switchProject.isPending}
                onClick={() => {
                  onClose();
                  if (!active) switchProject.mutate([pinnedId]);
                }}
              />
            );
          })}
          <MenuDivider />
        </>
      )}
      <MenuItem
        id="acc-account-menu-projects"
        leadingSymbol="folder"
        headline={ACC_MANAGE_PROJECTS}
        trailingText={project ? undefined : ACC_SOURCES_ACCOUNT_MENU_NOT_CONNECTED}
        onClick={() => {
          onClose();
          openProjectPicker();
        }}
      />
      <MenuItem
        id="acc-account-menu-sources"
        leadingSymbol="database"
        headline={ACC_SOURCES_PAGE_TITLE}
        trailingText={sourcesStatusText}
        onClick={() => {
          onClose();
          navigate(ROUTES.DEV_TOOLS_ADK_SOURCES);
        }}
      />
      {status.data?.host === 'remote' && (
        <MenuItem
          id="acc-account-menu-sign-out"
          leadingSymbol="logout"
          headline={BUTTON_SIGN_OUT}
          onClick={() => {
            onClose();
            signOutOfTeamInstance();
          }}
        />
      )}
    </Menu>
  );
};
