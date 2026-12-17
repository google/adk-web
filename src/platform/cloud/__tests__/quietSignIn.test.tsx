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
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient } from '@tanstack/react-query';
import { MemoryRouter, useNavigate } from 'react-router-dom';
import { PlatformQueryProvider } from '../../query/index.ts';
import { useCloudStatus } from '../../core/state.ts';
import { createFakeHubClient } from '../../../hub/testing/index.ts';
import { fixtureSession } from '../../../hub/fixtureSeed.ts';
import { reportNotSignedIn } from '../../../hub/signInEvents.ts';
import type { HubSession } from '../../../hub/types.ts';
import { QUIET_RETRY_MS, QUIET_TRIED_KEY, signInNavigation, useQuietSignIn } from '../quietSignIn.ts';

const NOW = Date.UTC(2026, 9, 21, 12, 0, 0);
const PAGE = '/#/';
const QUIET_URL = `/auth/login?prompt=none&return=${encodeURIComponent(PAGE)}`;

const remote = (overrides: Partial<HubSession>) => async (): Promise<HubSession> => ({
  ...(await fixtureSession()),
  host: 'remote',
  credential_source: 'iap_user',
  email: 'person@example.com',
  signed_in: false,
  ...overrides,
});

const Probe: React.FC = () => {
  useQuietSignIn();
  const navigate = useNavigate();
  const status = useCloudStatus();
  return (
    <>
      <span data-testid="signed-in">{String(status.data?.credentialsFound)}</span>
      <button type="button" onClick={() => navigate('/deployments')}>
        go
      </button>
      <button type="button" onClick={() => navigate('/elsewhere', { replace: true })}>
        replace
      </button>
    </>
  );
};

const renderProbe = (getSession: () => Promise<HubSession>) => {
  const fetched = vi.fn(getSession);
  const hub = createFakeHubClient({ getSession: fetched });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <PlatformQueryProvider client={hub} queryClient={client}>
      <MemoryRouter initialEntries={['/']}>
        <Probe />
      </MemoryRouter>
    </PlatformQueryProvider>,
  );
  return fetched;
};

describe('useQuietSignIn', () => {
  let go: ReturnType<typeof vi.fn<(url: string) => void>>;

  beforeEach(() => {
    vi.spyOn(Date, 'now').mockReturnValue(NOW);
    go = vi.fn<(url: string) => void>();
    // `replace`, so Back doesn't return to the page that left for the sign-in.
    vi.spyOn(signInNavigation, 'replace').mockImplementation(go);
    vi.spyOn(signInNavigation, 'go').mockImplementation(() => {
      throw new Error('a quiet renewal must replace the page');
    });
    window.sessionStorage.clear();
    window.history.replaceState(null, '', PAGE);
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    window.history.replaceState(null, '', '/');
  });

  it('renews a lapsed sign-in quietly at page load, returning to the same page', async () => {
    renderProbe(remote({ signed_in: false }));
    await waitFor(() => expect(go).toHaveBeenCalledWith(QUIET_URL));
    expect(go).toHaveBeenCalledTimes(1);
    expect(window.sessionStorage.getItem(QUIET_TRIED_KEY)).toBe(String(NOW));
  });

  it('renews a sign-in that lapses within five minutes', async () => {
    renderProbe(remote({ signed_in: true, signed_in_until: NOW / 1000 + 120 }));
    await waitFor(() => expect(go).toHaveBeenCalledWith(QUIET_URL));
  });

  it('leaves a sign-in with time left, and a local hub, alone', async () => {
    renderProbe(remote({ signed_in: true, signed_in_until: NOW / 1000 + 1800 }));
    await waitFor(() => expect(screen.getByTestId('signed-in').textContent).toBe('true'));
    cleanup();
    renderProbe(async () => ({ ...(await fixtureSession()), host: 'local', signed_in: false, credential_source: 'adc_missing' }));
    await waitFor(() => expect(screen.getByTestId('signed-in').textContent).toBe('false'));
    await act(async () => {});
    expect(go).not.toHaveBeenCalled();
  });

  it('tries once per ten minutes in a tab, so a refusal cannot loop', async () => {
    window.sessionStorage.setItem(QUIET_TRIED_KEY, String(NOW - QUIET_RETRY_MS + 60_000));
    renderProbe(remote({ signed_in: false }));
    await waitFor(() => expect(screen.getByTestId('signed-in').textContent).toBe('false'));
    fireEvent.click(screen.getByText('go'));
    await act(async () => {});
    expect(go).not.toHaveBeenCalled();

    cleanup();
    window.sessionStorage.setItem(QUIET_TRIED_KEY, String(NOW - QUIET_RETRY_MS - 1));
    renderProbe(remote({ signed_in: false }));
    await waitFor(() => expect(go).toHaveBeenCalledTimes(1));
  });

  it('makes no attempt when this tab cannot record one', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('storage is off');
    });
    renderProbe(remote({ signed_in: false }));
    await waitFor(() => expect(screen.getByTestId('signed-in').textContent).toBe('false'));
    await act(async () => {});
    expect(go).not.toHaveBeenCalled();
  });

  it('after a read is refused as not signed in, renews at the next navigation, not before', async () => {
    let signedIn = true;
    const fetched = renderProbe(async () => remote({ signed_in: signedIn, signed_in_until: NOW / 1000 + 1800 })());
    await waitFor(() => expect(screen.getByTestId('signed-in').textContent).toBe('true'));

    signedIn = false;
    act(() => reportNotSignedIn());
    // The session is read again, so the footer says signed out at once.
    await waitFor(() => expect(screen.getByTestId('signed-in').textContent).toBe('false'));
    expect(fetched).toHaveBeenCalledTimes(2);
    expect(go).not.toHaveBeenCalled();

    // A redirect the app makes itself is not the person's navigation.
    fireEvent.click(screen.getByText('replace'));
    await act(async () => {});
    expect(go).not.toHaveBeenCalled();

    fireEvent.click(screen.getByText('go'));
    await waitFor(() => expect(go).toHaveBeenCalledWith(QUIET_URL));
    expect(go).toHaveBeenCalledTimes(1);
  });

  it('renews at the next navigation after a refused read even while the session still says signed in', async () => {
    renderProbe(remote({ signed_in: true, signed_in_until: NOW / 1000 + 1800 }));
    await waitFor(() => expect(screen.getByTestId('signed-in').textContent).toBe('true'));

    act(() => reportNotSignedIn());
    await act(async () => {});
    expect(go).not.toHaveBeenCalled();

    fireEvent.click(screen.getByText('go'));
    await waitFor(() => expect(go).toHaveBeenCalledWith(QUIET_URL));
  });
});
