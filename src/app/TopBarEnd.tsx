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
 * The top bar's end cluster:
 *   1. Extensions (`#acc-nav-extensions`): `widgets` glyph, visible in BOTH Builder and Manager; its
 *      badge counts every installed extension's notices. Pinned extensions are Home tabs, not bar icons.
 *   2. Settings (`#acc-nav-settings`): opens `AccSettingsMenu` anchored below
 *   3. Account (`#acc-nav-account`): real Cloud/IAP status + identity via `useCloudAccount()`
 * Search (`#acc-nav-search`) sits beside the breadcrumb (`shell/TopBarSearch.tsx`), off Home only: every Home tab holds
 * the inline agent search. There is no Builder/Manager switch: Builder and Manager are Home's view tabs.
 */
import React, { useState } from 'react';
import { useLocation } from 'react-router-dom';
import { ROUTES } from '../routes.ts';
import { LiveIcon } from '../styles/iconEffects/LiveIcon.tsx';
import { iconFxHostProps } from '../styles/iconEffects/iconEffectPlayer.ts';
import { HeaderIconButton } from '../ui/shared/HeaderIconButton.tsx';
import { useModeNav } from '../features/navigation/useNav.ts';
import { useShownPage } from '../platform/navigation/shownPage.ts';
import {
  ACC_EXTENSIONS_DRAWER_ID,
  closeAccExtensions,
  openAccExtensions,
  useExtensionsOpen,
} from '../platform/extensions/drawerStore.ts';
import { useExtensionCatalog } from '../features/extensions/catalog/useExtensionCatalog.ts';
import { noticeTotal } from '../features/extensions/catalog/extensionNotices.ts';
import { AlertBadge } from '../ui/shared/AlertBadge.tsx';
import { useCloudAccount } from '../platform/cloud/useCloudAccount.tsx';
import { AccountMenu } from './AccountMenu.tsx';
import { SettingsMenu } from './SettingsMenu.tsx';
import {
  ACC_NAV_EXTENSIONS_TOOLTIP,
  TOOLTIP_SETTINGS,
  accNavExtensionsAttentionTooltip,
  accNavExtensionsLabel,
} from '../copy.ts';

const BAR_ICON = { 'data-acc-bar-icon': '', ...iconFxHostProps } as const;

const barGlyph = (glyph: string, filled = false) => (
  <LiveIcon filled={filled} className="text-ui-on-surface">
    {glyph}
  </LiveIcon>
);

export const ACC_NAV_EXTENSIONS_ID = 'acc-nav-extensions';
export const ACC_NAV_SETTINGS_ID = 'acc-nav-settings';
export const ACC_NAV_ACCOUNT_ID = 'acc-nav-account';

export const TopBarEnd: React.FC = () => {
  const location = useLocation();
  const shown = useShownPage();
  const { nav } = useModeNav();
  const extensionsOpen = useExtensionsOpen();
  // One owner for order and notices (`useExtensionCatalog`): with pins on Home, Extensions is the bar's one way to the
  // extensions, so its badge counts every installed extension that needs the person.
  const { installed, installedIds, notices } = useExtensionCatalog();
  const notice = noticeTotal(notices, installedIds);
  const noticeSources = installed.filter((e) => notices.has(e.id)).map((e) => e.name);
  const extensionsTooltip = notice
    ? accNavExtensionsAttentionTooltip(notice.waiting, noticeSources, notice.reason)
    : ACC_NAV_EXTENSIONS_TOOLTIP;
  const account = useCloudAccount();
  const [settings, setSettings] = useState<HTMLElement | null>(null);
  const [accountMenu, setAccountMenu] = useState<HTMLElement | null>(null);

  const shownPath = shown ? shown.pathname : location.pathname;
  const extensionsCurrent = shownPath === ROUTES.DEV_TOOLS_ADK_EXTENSIONS || shownPath.startsWith(`${ROUTES.DEV_TOOLS_ADK_EXTENSIONS}/`);

  return (
    <div data-acc-top-bar-end="" className="flex items-center gap-2 max-sm:gap-1">
      <div data-acc-top-bar-icons="" className="flex items-center gap-1 max-sm:gap-0">
        <span className="relative inline-flex">
          <HeaderIconButton
            {...BAR_ICON}
            id={ACC_NAV_EXTENSIONS_ID}
            icon={barGlyph(nav.extensions.icon, extensionsOpen || extensionsCurrent)}
            label={accNavExtensionsLabel(nav.extensions.label, notice?.count ?? 0)}
            tooltip={extensionsTooltip}
            pressed={extensionsOpen}
            aria-haspopup="dialog"
            aria-expanded={extensionsOpen}
            aria-controls={extensionsOpen ? ACC_EXTENSIONS_DRAWER_ID : undefined}
            onClick={() => {
              setSettings(null);
              setAccountMenu(null);
              if (extensionsOpen) closeAccExtensions();
              else openAccExtensions();
            }}
          />
          {notice && <AlertBadge count={notice.count} level={notice.level} />}
        </span>
        <HeaderIconButton
          {...BAR_ICON}
          id={ACC_NAV_SETTINGS_ID}
          icon={barGlyph('settings')}
          label={TOOLTIP_SETTINGS}
          pressed={settings !== null}
          aria-haspopup="menu"
          aria-expanded={settings !== null}
          onClick={(e: React.MouseEvent<HTMLButtonElement>) => {
            e.stopPropagation();
            const target = e.currentTarget;
            setAccountMenu(null);
            setSettings((prev) => (prev ? null : target));
          }}
        />
        <HeaderIconButton
          {...BAR_ICON}
          id={ACC_NAV_ACCOUNT_ID}
          icon={account.renderIcon(24)}
          label={account.ariaLabel}
          tooltip={account.tooltip}
          pressed={accountMenu !== null}
          aria-haspopup={account.signedOut ? undefined : 'menu'}
          aria-expanded={account.signedOut ? undefined : accountMenu !== null}
          onClick={(e: React.MouseEvent<HTMLButtonElement>) => {
            if (account.signedOut) {
              account.onClick();
              return;
            }
            e.stopPropagation();
            const target = e.currentTarget;
            setSettings(null);
            setAccountMenu((prev) => (prev ? null : target));
          }}
        />
      </div>
      <SettingsMenu
        anchorEl={settings}
        placement="below"
        onClose={() => {
          settings?.focus({ preventScroll: true });
          setSettings(null);
        }}
      />
      <AccountMenu
        anchorEl={accountMenu}
        onClose={() => {
          accountMenu?.focus({ preventScroll: true });
          setAccountMenu(null);
        }}
      />
    </div>
  );
};
