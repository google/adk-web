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
 * Real Cloud/IAP account state for the top bar's account button (`AccTopBarEnd`) and `<AccountMenu />`:
 * reads `useCloudStatus()`, distinguishes authenticated user identity (24px G-ring `Avatar`) from local ADC / unauthenticated
 * `cloud` glyph + status dot, and triggers silent IAP re-auth (`signInNavigation.go`) when signed out on remote hubs.
 */
import React from 'react';
import { Icon } from '../../styles/Icons.tsx';
import { Avatar } from '../../ui/foundation/Avatar.tsx';
import type { CloudStatus } from '../core/adkTypes.ts';
import { useCloudStatus } from '../core/state.ts';
import { currentPage, signInNavigation, signInUrl } from './quietSignIn.ts';
import {
  ADK_AUTH_IAP_USER,
  ADK_CLOUD_ADC_EXPIRED,
  ADK_CLOUD_ADC_LABEL,
  ADK_CLOUD_ADC_LOGIN_COMMAND,
  ADK_CLOUD_ADC_MISSING,
  ADK_CLOUD_ADC_NOT_USER,
  ADK_CLOUD_CHECKING,
  ADK_CLOUD_CONNECT,
  ADK_CLOUD_NOT_CONNECTED,
  ADK_CLOUD_PROVIDER,
  ADK_CLOUD_SIGNED_IN_AS,
  ADK_CLOUD_SIGNED_OUT,
  ADK_CLOUD_SIGN_IN_AGAIN,
  ADK_CLOUD_SIGN_IN_EXPIRED,
  ADK_CLOUD_SIGN_IN_REQUIRED,
  accAccountName,
} from '../../copy.ts';

/** True when a local hub reports missing, expired, or non-user ADC credentials. */
export function isLocalAuthFailure(status: CloudStatus | undefined): boolean {
  return Boolean(status && status.host === 'local' && !status.credentialsFound);
}

/** Hub explanation for a local ADC sign-in failure, with a clear fallback by `credentialSource`. */
export function localAuthExplanation(status: Pick<CloudStatus, 'message' | 'credentialSource'>): string {
  const note = status.message?.trim();
  if (note) return note;
  if (status.credentialSource === 'adc_invalid') return ADK_CLOUD_ADC_EXPIRED;
  if (status.credentialSource === 'adc_not_user') return ADK_CLOUD_ADC_NOT_USER;
  return ADK_CLOUD_ADC_MISSING;
}

export function useCloudAccount() {
  const status = useCloudStatus();
  const checking = status.isPending;
  const connected = !!status.data?.connected;
  const account = status.data?.account;
  const project = status.data?.project;
  const region = status.data?.region;
  const host = status.data?.host;
  const signedOut = !checking && host === 'remote' && !status.data?.credentialsFound;
  const localAuthIssue = !checking && isLocalAuthFailure(status.data);
  const credentialSource = status.data?.credentialSource;
  const localAuthExpired = localAuthIssue && credentialSource === 'adc_invalid';
  const localAuthNotUser = localAuthIssue && credentialSource === 'adc_not_user';
  const localAuthMessage = localAuthIssue ? (status.data?.message?.trim() || null) : null;
  const warnMark = localAuthIssue && (localAuthExpired || localAuthNotUser || Boolean(localAuthMessage) || Boolean(project));

  const headline = checking
    ? ADK_CLOUD_PROVIDER
    : signedOut
      ? ADK_CLOUD_SIGNED_OUT
      : localAuthExpired
        ? ADK_CLOUD_SIGN_IN_EXPIRED
        : localAuthNotUser
          ? ADK_CLOUD_SIGN_IN_REQUIRED
          : account
            ? account
            : connected
              ? (project ?? ADK_CLOUD_PROVIDER)
              : ADK_CLOUD_CONNECT;

  const projectLocation = [project, region].filter(Boolean).join(', ');
  const supportingText = checking
    ? ADK_CLOUD_CHECKING
    : signedOut
      ? ADK_CLOUD_SIGN_IN_AGAIN
      : localAuthIssue
        ? (localAuthMessage ?? (localAuthExpired || localAuthNotUser ? ADK_CLOUD_ADC_LOGIN_COMMAND : ADK_CLOUD_NOT_CONNECTED))
        : account
          ? connected && projectLocation
            ? projectLocation
            : host === 'local'
              ? ADK_CLOUD_ADC_LABEL
              : host === 'remote'
                ? ADK_AUTH_IAP_USER
                : ADK_CLOUD_NOT_CONNECTED
          : connected
            ? (region ?? ADK_CLOUD_PROVIDER)
            : ADK_CLOUD_NOT_CONNECTED;

  const tooltip = checking
    ? ADK_CLOUD_CHECKING
    : signedOut
      ? ADK_CLOUD_SIGN_IN_AGAIN
      : localAuthIssue
        ? (localAuthMessage ?? (localAuthExpired ? ADK_CLOUD_SIGN_IN_EXPIRED : localAuthNotUser ? ADK_CLOUD_SIGN_IN_REQUIRED : headline))
        : account
          ? ADK_CLOUD_SIGNED_IN_AS.replace('{account}', account)
          : headline;

  const ariaLabel = account ? accAccountName(account) : tooltip;

  const renderIcon = (avatarSize = 24): React.ReactElement<{ size?: number }> =>
    account ? (
      <span data-acc-account-avatar="" className="flex shrink-0 items-center justify-center">
        <Avatar alt={account} size={avatarSize} decorative />
      </span>
    ) : (
      <span className="pointer-events-none relative flex size-5 shrink-0 items-center justify-center text-ui-on-surface">
        <Icon size={20}>cloud</Icon>
        <span
          aria-hidden
          data-cloud-mark={checking ? 'checking' : connected ? 'connected' : warnMark ? 'auth-issue' : 'not-connected'}
          className={`absolute bottom-0 right-0 size-2 rounded-full ring-2 ring-[var(--sys-color-surface)] ${
            checking ? 'opacity-0' : connected ? 'bg-ui-positive' : warnMark ? 'bg-ui-warning' : 'bg-ui-on-surface-variant'
          }`}
        />
      </span>
    );

  return {
    checking,
    connected,
    signedOut,
    account,
    showGRing: Boolean(account),
    headline,
    supportingText,
    tooltip,
    ariaLabel,
    renderIcon,
    onClick: signedOut ? () => signInNavigation.go(signInUrl(currentPage())) : () => {},
  };
}
