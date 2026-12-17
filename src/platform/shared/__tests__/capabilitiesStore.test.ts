// @vitest-environment jsdom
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
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { QueryClient } from '@tanstack/react-query';
import { createFakeHubClient } from '../../../hub/testing/createFakeHubClient.ts';
import { PlatformQueryProvider } from '../../query/index.ts';
import { setSessionReadOnly } from '../readOnlyStore.ts';
import {
  getCapabilities,
  getHubHost,
  refreshCapabilitiesSession,
  resetCapabilitiesForTests,
  setAccHostOverride,
  setPageReadOnly,
  useCapabilities,
  useHubHost,
} from '../capabilitiesStore.ts';

function wrapperFor(host: 'local' | 'remote' = 'local') {
  const client = createFakeHubClient({
    transport: 'http',
    getSession: async () => ({
      schema: 'hub-session/v1',
      host,
      signed_in: true,
      credential_source: 'adc_user',
      catalog_projects: [],
      capabilities: { cloud_writes: host === 'local', extension_actions: ['ext-a'] },
    }),
  });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const Wrapper: React.FC<{ children: React.ReactNode }> = ({ children }) =>
    React.createElement(PlatformQueryProvider, { client, queryClient: qc, children });
  return { client, Wrapper };
}

beforeEach(() => {
  window.localStorage.clear();
  resetCapabilitiesForTests();
});

afterEach(() => {
  cleanup();
  resetCapabilitiesForTests();
  window.localStorage.clear();
});

describe('capabilitiesStore', () => {
  it('defaults to local writable capabilities and responds to session read-only, page read-only, and host override', () => {
    expect(getHubHost()).toBe('local');
    expect(getCapabilities().canWrite).toBe(true);

    setSessionReadOnly(true);
    expect(getCapabilities().sessionReadOnly).toBe(true);
    expect(getCapabilities().canWrite).toBe(false);

    setSessionReadOnly(false);
    setPageReadOnly(true);
    expect(getCapabilities().pageReadOnly).toBe(true);
    expect(getCapabilities().canWrite).toBe(false);

    setPageReadOnly(false);
    setAccHostOverride('remote');
    expect(getHubHost()).toBe('remote');
    expect(getCapabilities().isRemote).toBe(true);
    expect(getCapabilities().canWrite).toBe(false);
  });

  it('refreshes session fields for useHubHost and useCapabilities', async () => {
    const { client, Wrapper } = wrapperFor('remote');
    await act(async () => {
      await refreshCapabilitiesSession(client);
    });
    const { result } = renderHook(
      () => ({ host: useHubHost(), caps: useCapabilities() }),
      { wrapper: Wrapper },
    );
    await waitFor(() => expect(result.current.host).toBe('remote'));
    expect(result.current.caps.isRemote).toBe(true);
    expect(result.current.caps.canWrite).toBe(false);
    expect(result.current.caps.canRunExtensionAction('ext-a')).toBe(true);
    expect(result.current.caps.canRunExtensionAction('other')).toBe(false);
  });
});
