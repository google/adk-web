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
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { useCloudAccount } from '../../../platform/cloud/useCloudAccount.tsx';
import { ACC_NAV_ACCOUNT_ID, TopBarEnd } from '../../../app/TopBarEnd.tsx';
import { AccountMenu } from '../../../app/AccountMenu.tsx';
import { SettingsMenu } from '../../../app/SettingsMenu.tsx';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { QUIET_TRIED_KEY, signInNavigation } from '../../../platform/cloud/quietSignIn.ts';
import { createFakeHubClient } from '../../../hub/testing/index.ts';
import { fixtureSession } from '../../../hub/fixtureSeed.ts';
import { UiStateProvider } from '../../../contexts/UiStateContext.tsx';
import {
  ADK_CLOUD_ADC_LABEL,
  ADK_CLOUD_CONNECT,
  ADK_CLOUD_NOT_CONNECTED,
  ADK_CLOUD_SIGNED_IN_AS,
  ADK_CLOUD_SIGNED_OUT,
  ADK_CLOUD_SIGN_IN_AGAIN,
  ACC_MODULE_RAIL_THEME,
  BUTTON_SIGN_OUT,
} from '../../../copy.ts';

import { PlatformQueryProvider, type HubClient } from '../../../platform/query/index.ts';

let testHubClient: HubClient | undefined;
const NOW = Date.UTC(2026, 9, 21, 12, 0, 0);

const renderWithProviders = (ui: React.ReactElement) => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <PlatformQueryProvider client={testHubClient} queryClient={client}>
      <ThemeProvider>
        <UiStateProvider>
          <MemoryRouter>{ui}</MemoryRouter>
        </UiStateProvider>
      </ThemeProvider>
    </PlatformQueryProvider>,
  );
};

const FooterProbe: React.FC = () => {
  const props = useCloudAccount();
  return (
    <div data-testid="footer-probe">
      <span data-testid="probe-headline">{props.headline}</span>
      <span data-testid="probe-supporting">{props.supportingText}</span>
      <span data-testid="probe-tooltip">{props.tooltip}</span>
      <span data-testid="probe-gring">{String(props.showGRing)}</span>
    </div>
  );
};

describe('AdkRailFooter: signed-in username identity', () => {
  afterEach(() => {
    cleanup();
    testHubClient = undefined;
    vi.restoreAllMocks();
    document.querySelectorAll('form').forEach((f) => f.remove());
  });

  it('shows ADC signed-in email as headline and project · region as supporting text (local)', async () => {
    testHubClient = createFakeHubClient({
        getSession: async () => ({
          ...(await fixtureSession()),
          host: 'local',
          signed_in: true,
          credential_source: 'adc_user',
          email: 'dev@example.com',
          catalog_projects: ['my-acc-project'],
        }),
      });

    renderWithProviders(
      <>
        <FooterProbe />
        <TopBarEnd />
      </>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('probe-headline').textContent).toBe('dev@example.com');
    });

    expect(screen.getByTestId('probe-supporting').textContent).toBe('my-acc-project, us-east1');
    expect(screen.getByTestId('probe-tooltip').textContent).toBe(
      ADK_CLOUD_SIGNED_IN_AS.replace('{account}', 'dev@example.com'),
    );
    expect(screen.getByTestId('probe-gring').textContent).toBe('true');
    expect(document.getElementById('acc-nav-settings')?.getAttribute('aria-haspopup')).toBe('menu');
    expect(document.getElementById('acc-nav-account')?.querySelector('[data-acc-account-avatar]')).toBeTruthy();
  });

  it('shows ADC credential label when signed in locally without a selected project', async () => {
    testHubClient = createFakeHubClient({
        getSession: async () => ({
          ...(await fixtureSession()),
          host: 'local',
          signed_in: true,
          credential_source: 'adc_user',
          email: 'developer@example.com',
          catalog_projects: [],
        }),
      });

    renderWithProviders(<FooterProbe />);

    await waitFor(() => {
      expect(screen.getByTestId('probe-headline').textContent).toBe('developer@example.com');
    });

    expect(screen.getByTestId('probe-supporting').textContent).toBe(ADK_CLOUD_ADC_LABEL);
  });

  it('shows IAP username identity when running on a remote team instance', async () => {
    testHubClient = createFakeHubClient({
        getSession: async () => ({
          ...(await fixtureSession()),
          host: 'remote',
          signed_in: true,
          credential_source: 'iap_user',
          email: 'team-member@example.com',
          catalog_projects: ['team-project'],
        }),
      });

    renderWithProviders(<FooterProbe />);

    await waitFor(() => {
      expect(screen.getByTestId('probe-headline').textContent).toBe('team-member@example.com');
    });

    expect(screen.getByTestId('probe-supporting').textContent).toBe('team-project, us-east1');
    expect(screen.getByTestId('probe-tooltip').textContent).toBe(
      ADK_CLOUD_SIGNED_IN_AS.replace('{account}', 'team-member@example.com'),
    );
  });

  it('falls back to Connect to Google Cloud when not signed in', async () => {
    testHubClient = createFakeHubClient({
        getSession: async () => ({
          ...(await fixtureSession()),
          host: 'local',
          signed_in: false,
          credential_source: 'adc_missing',
          email: undefined,
          catalog_projects: [],
        }),
      });

    renderWithProviders(<FooterProbe />);

    await waitFor(() => {
      expect(screen.getByTestId('probe-headline').textContent).toBe(ADK_CLOUD_CONNECT);
    });

    expect(screen.getByTestId('probe-supporting').textContent).toBe(ADK_CLOUD_NOT_CONNECTED);
    expect(screen.getByTestId('probe-gring').textContent).toBe('false');
  });

  it('surfaces expired local ADC note in tooltip, supporting text, and warning cloud mark (#473)', async () => {
    const note = 'Could not refresh your Google Cloud sign-in (RefreshError). If it expired, run `gcloud auth application-default login`.';
    testHubClient = createFakeHubClient({
        getSession: async () => ({
          ...(await fixtureSession()),
          host: 'local',
          signed_in: false,
          credential_source: 'adc_invalid',
          email: undefined,
          catalog_projects: ['my-acc-project'],
          notes: [note],
        }),
      });

    renderWithProviders(
      <>
        <FooterProbe />
        <TopBarEnd />
      </>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('probe-tooltip').textContent).toContain('gcloud auth application-default login');
    });

    expect(screen.getByTestId('probe-headline').textContent).toMatch(/expired/i);
    expect(screen.getByTestId('probe-supporting').textContent).toContain(note);
    expect(document.getElementById(ACC_NAV_ACCOUNT_ID)?.querySelector('[data-cloud-mark]')?.getAttribute('data-cloud-mark')).toBe('auth-issue');
  });

  it('surfaces local adc_missing hub note in tooltip and supporting text (#473)', async () => {
    const note = 'No Google Cloud sign-in found. Run `gcloud auth application-default login`.';
    testHubClient = createFakeHubClient({
        getSession: async () => ({
          ...(await fixtureSession()),
          host: 'local',
          signed_in: false,
          credential_source: 'adc_missing',
          email: undefined,
          catalog_projects: [],
          notes: [note],
        }),
      });

    renderWithProviders(<FooterProbe />);

    await waitFor(() => {
      expect(screen.getByTestId('probe-tooltip').textContent).toContain(note);
    });
    expect(screen.getByTestId('probe-supporting').textContent).toContain(note);
  });

  it('says Signed out with Sign in again on the team instance, and signs in back to the same page', async () => {
    const go = vi.spyOn(signInNavigation, 'go').mockImplementation(() => {});
    window.history.replaceState(null, '', '/#/agents/bot/playground');
    testHubClient = createFakeHubClient({
        getSession: async () => ({
          ...(await fixtureSession()),
          host: 'remote',
          signed_in: false,
          credential_source: 'iap_user',
          email: 'team-member@example.com',
          catalog_projects: ['team-project'],
        }),
      });

    try {
      renderWithProviders(
        <>
          <FooterProbe />
          <TopBarEnd />
        </>,
      );

      await waitFor(() => expect(screen.getByTestId('probe-headline').textContent).toBe(ADK_CLOUD_SIGNED_OUT));
      expect(screen.getByTestId('probe-supporting').textContent).toBe(ADK_CLOUD_SIGN_IN_AGAIN);
      expect(screen.getByTestId('probe-tooltip').textContent).toBe(ADK_CLOUD_SIGN_IN_AGAIN);
      expect(screen.getByTestId('probe-gring').textContent).toBe('false');

      fireEvent.click(document.getElementById(ACC_NAV_ACCOUNT_ID)!);
      expect(go).toHaveBeenCalledWith(`/auth/login?return=${encodeURIComponent('/#/agents/bot/playground')}`);
      expect(document.getElementById('acc-account-menu')).toBeNull();
    } finally {
      window.history.replaceState(null, '', '/');
    }
  });

  it('AccountMenu presents the signed-in username and sign-out button on remote host', async () => {
    testHubClient = createFakeHubClient({
        getSession: async () => ({
          ...(await fixtureSession()),
          host: 'remote',
          signed_in: true,
          credential_source: 'iap_user',
          email: 'remote-user@example.com',
          catalog_projects: ['corp-project'],
        }),
      });

    const anchor = document.createElement('button');
    document.body.appendChild(anchor);

    renderWithProviders(<AccountMenu anchorEl={anchor} onClose={() => {}} />);

    expect(await screen.findByText('remote-user@example.com')).toBeTruthy();

    const signOutBtn = document.getElementById('acc-account-menu-sign-out');
    expect(signOutBtn).toBeTruthy();
    expect(signOutBtn?.textContent).toContain(BUTTON_SIGN_OUT);
  });

  it('AccSettingsMenu displays Sign out option on remote host', async () => {
    testHubClient = createFakeHubClient({
        getSession: async () => ({
          ...(await fixtureSession()),
          host: 'remote',
          signed_in: true,
          credential_source: 'iap_user',
          email: 'remote-user@example.com',
          catalog_projects: ['corp-project'],
        }),
      });

    const anchor = document.createElement('button');
    document.body.appendChild(anchor);

    renderWithProviders(<SettingsMenu anchorEl={anchor} onClose={() => {}} />);

    expect(await screen.findByText(BUTTON_SIGN_OUT)).toBeTruthy();
  });

  const sessionOn = (host: 'local' | 'remote') =>
    createFakeHubClient({
      getSession: async () => ({
        ...(await fixtureSession()),
        host,
        signed_in: true,
        credential_source: host === 'remote' ? 'iap_user' : 'adc_user',
        email: 'person@example.com',
        catalog_projects: ['corp-project'],
      }),
    });

  // jsdom does not navigate on submit, so record which form was posted, and the quiet sign-in's last try then.
  const triedAtSubmit: (string | null)[] = [];
  const spyOnSubmit = () =>
    vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(() => {
      triedAtSubmit.push(window.sessionStorage.getItem(QUIET_TRIED_KEY));
    });

  it('AccSettingsMenu hides Sign out on a local hub', async () => {
    testHubClient = sessionOn('local');
    const anchor = document.createElement('button');
    document.body.appendChild(anchor);

    renderWithProviders(
      <>
        <FooterProbe />
        <SettingsMenu anchorEl={anchor} onClose={() => {}} />
      </>,
    );

    // Once the session has loaded, the menu has decided whether to show Sign out.
    await waitFor(() => expect(screen.getByTestId('probe-headline').textContent).toBe('person@example.com'));
    expect(screen.getByText(ACC_MODULE_RAIL_THEME)).toBeTruthy();
    expect(screen.queryByText(BUTTON_SIGN_OUT)).toBeNull();
  });

  it('AccSettingsMenu Sign out posts a form to /auth/logout on remote host', async () => {
    window.sessionStorage.clear();
    vi.spyOn(Date, 'now').mockReturnValue(NOW);
    testHubClient = sessionOn('remote');
    const submit = spyOnSubmit();
    const onClose = vi.fn();
    const anchor = document.createElement('button');
    document.body.appendChild(anchor);

    renderWithProviders(<SettingsMenu anchorEl={anchor} onClose={onClose} />);
    fireEvent.click(await screen.findByText(BUTTON_SIGN_OUT));

    expect(onClose).toHaveBeenCalled();
    await waitFor(() => expect(submit).toHaveBeenCalledTimes(1));
    const form = submit.mock.contexts[0] as HTMLFormElement;
    expect(form.method).toBe('post');
    expect(new URL(form.action).pathname).toBe('/auth/logout');
    expect(form.isConnected).toBe(true);
    // The sign-out sticks: the quiet renewal counts it as this tab's try.
    expect(triedAtSubmit.at(-1)).toBe(String(NOW));
  });

  it('AccountMenu Sign out posts the same form to /auth/logout', async () => {
    testHubClient = sessionOn('remote');
    const submit = spyOnSubmit();
    const anchor = document.createElement('button');
    document.body.appendChild(anchor);

    renderWithProviders(<AccountMenu anchorEl={anchor} onClose={() => {}} />);
    fireEvent.click(await screen.findByText(BUTTON_SIGN_OUT));

    await waitFor(() => expect(submit).toHaveBeenCalledTimes(1));
    const form = submit.mock.contexts[0] as HTMLFormElement;
    expect(form.method).toBe('post');
    expect(new URL(form.action).pathname).toBe('/auth/logout');
  });
});
