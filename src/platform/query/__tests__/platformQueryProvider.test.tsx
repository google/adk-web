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
import { cleanup, render, renderHook, screen, waitFor } from '@testing-library/react';
import { useQuery } from '@tanstack/react-query';
import { fixtureInfo, fixtureSession } from '../../../hub/index.ts';
import { createFakeHubClient } from '../../../hub/testing/createFakeHubClient.ts';
import { resetAccModeForTests, useCapabilities } from '../../shared/mode.ts';
import {
  PlatformQueryProvider,
  createTestQueryWrapper,
  getDefaultHubClient,
  useHubClient,
  useHubQueryClient,
} from '../index.ts';

afterEach(() => {
  cleanup();
  resetAccModeForTests();
});

const CliVersionProbe: React.FC<{ testId: string }> = ({ testId }) => {
  const client = useHubClient();
  const query = useQuery({
    queryKey: ['platform-query-isolation-probe'],
    queryFn: async () => (await client.getInfo()).cli.cli_version,
    retry: false,
  });
  const text = query.data ?? '';
  return <output data-testid={testId}>{text}</output>;
};

describe('PlatformQueryProvider', () => {
  it('isolates two concurrently mounted providers in both HubClient identity and TanStack Query cache', async () => {
    const baseInfo = await fixtureInfo();
    const hubA = createFakeHubClient({
      transport: 'http',
      getInfo: async () => ({
        ...baseInfo,
        cli: { ...baseInfo.cli, cli_version: '1.0.0-alpha' },
      }),
    });
    const hubB = createFakeHubClient({
      transport: 'http',
      getInfo: async () => ({
        ...baseInfo,
        cli: { ...baseInfo.cli, cli_version: '2.0.0-beta' },
      }),
    });

    const hookA = renderHook(
      () => ({ client: useHubClient(), queryClient: useHubQueryClient() }),
      {
        wrapper: ({ children }) => (
          <PlatformQueryProvider client={hubA}>{children}</PlatformQueryProvider>
        ),
      },
    );
    const hookB = renderHook(
      () => ({ client: useHubClient(), queryClient: useHubQueryClient() }),
      {
        wrapper: ({ children }) => (
          <PlatformQueryProvider client={hubB}>{children}</PlatformQueryProvider>
        ),
      },
    );

    expect(hookA.result.current.client).toBe(hubA);
    expect(hookB.result.current.client).toBe(hubB);
    expect(hookA.result.current.client).not.toBe(hookB.result.current.client);
    expect(hookA.result.current.queryClient).not.toBe(hookB.result.current.queryClient);

    // Concurrent component trees sharing the exact same queryKey stay isolated.
    render(
      <div>
        <PlatformQueryProvider client={hubA}>
          <CliVersionProbe testId="probe-a" />
        </PlatformQueryProvider>
        <PlatformQueryProvider client={hubB}>
          <CliVersionProbe testId="probe-b" />
        </PlatformQueryProvider>
      </div>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('probe-a').textContent).toBe('1.0.0-alpha');
      expect(screen.getByTestId('probe-b').textContent).toBe('2.0.0-beta');
    });
  });

  it('returns the provider HubClient via useHubClient without mutating the default client', () => {
    const fakeHub = createFakeHubClient({ transport: 'http' });

    const { result } = renderHook(() => useHubClient(), {
      wrapper: ({ children }) => (
        <PlatformQueryProvider client={fakeHub}>{children}</PlatformQueryProvider>
      ),
    });

    expect(result.current).toBe(fakeHub);
    expect(getDefaultHubClient()).not.toBe(fakeHub);
  });

  it('provides createTestQueryWrapper with retry: false and zero global state mutation', async () => {
    const getInfo = vi.fn(async () => {
      throw new Error('boom');
    });
    const fakeHub = createFakeHubClient({ transport: 'http', getInfo });

    const { result } = renderHook(
      () => {
        const client = useHubClient();
        return useQuery({
          queryKey: ['wrapper-error-probe'],
          queryFn: () => client.getInfo(),
        });
      },
      { wrapper: createTestQueryWrapper(fakeHub) },
    );

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(getInfo).toHaveBeenCalledTimes(1);
  });

  it('falls back to the canonical default client outside a provider and isolates mode capabilities per provider', async () => {
    expect(renderHook(() => useHubClient()).result.current).toBe(getDefaultHubClient());

    const baseSession = await fixtureSession();
    const remoteHub = createFakeHubClient({
      transport: 'http',
      getSession: async () => ({
        ...baseSession,
        host: 'remote',
        capabilities: { cloud_writes: false },
      }),
    });
    const localHub = createFakeHubClient({
      transport: 'http',
      getSession: async () => ({
        ...baseSession,
        host: 'local',
        capabilities: { cloud_writes: true },
      }),
    });

    const remoteHook = renderHook(() => useCapabilities(), {
      wrapper: createTestQueryWrapper(remoteHub),
    });
    const localHook = renderHook(() => useCapabilities(), {
      wrapper: createTestQueryWrapper(localHub),
    });

    await waitFor(() => expect(remoteHook.result.current.isRemote).toBe(true));
    expect(remoteHook.result.current.canWrite).toBe(false);
    expect(localHook.result.current.isRemote).toBe(false);
    expect(localHook.result.current.canWrite).toBe(true);
  });
});
