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
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { UiStateProvider } from '../../contexts/UiStateContext.tsx';
import { ThemeProvider } from '../../contexts/ThemeContext.tsx';
import { Shell } from '../Shell.tsx';
import { ContractVersionBanner } from '../shell/ContractVersionBanner.tsx';
import { ROUTES } from '../../routes.ts';
import type { HubInfo } from '../../hub/index.ts';
import { UI_CONTRACT_VERSION, fixtureInfo } from '../../hub/index.ts';
import { createFakeHubClient } from '../../hub/testing/index.ts';
import { PlatformQueryProvider } from '../../platform/query/index.ts';
import { setAgentsListForTests } from '../../platform/fleet/useHubAgents.ts';
import { resetAccModeForTests } from '../../platform/shared/mode.ts';
import { completeOnboarding } from '../../platform/onboarding/onboardingSession.ts';
import {
  ACC_CONTRACT_BANNER_ARIA,
  ARIA_CLOSE,
  accContractUpdateCli,
  accContractUpdateUi,
} from '../../copy.ts';

async function infoWithVersions(contract_version: string, min_contract_version: string): Promise<HubInfo> {
  const base = await fixtureInfo();
  return { ...base, contract_version, min_contract_version };
}

function renderShell(hubOverrides: Parameters<typeof createFakeHubClient>[0]) {
  const hub = createFakeHubClient(hubOverrides);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  setAgentsListForTests({ schema: 'agents-list/v1', rows: [] }, { client: hub, queryClient });
  return render(
    <PlatformQueryProvider client={hub} queryClient={queryClient}>
      <ThemeProvider>
        <UiStateProvider>
          <MemoryRouter initialEntries={[ROUTES.DEV_TOOLS_ADK_HOME]}>
            <Shell>
              <div data-testid="shell-child" />
            </Shell>
          </MemoryRouter>
        </UiStateProvider>
      </ThemeProvider>
    </PlatformQueryProvider>,
  );
}

beforeEach(() => {
  localStorage.clear();
  resetAccModeForTests();
  completeOnboarding('builder', { allModes: true, client: createFakeHubClient() });
});

afterEach(() => {
  cleanup();
  resetAccModeForTests();
});

describe('ContractVersionBanner in Shell', () => {
  it('renders no banner when hub contract version is compatible', async () => {
    renderShell({
      getInfo: () => infoWithVersions('1.2', '1.0'),
    });
    await waitFor(() => {
      expect(screen.getByTestId('shell-child')).toBeTruthy();
    });
    expect(screen.queryByRole('alert', { name: ACC_CONTRACT_BANNER_ARIA })).toBeNull();
  });

  it('renders update-UI banner in Shell when min_contract_version exceeds UI_CONTRACT_VERSION', async () => {
    renderShell({
      getInfo: () => infoWithVersions('1.3', '1.2'),
    });
    const banner = await screen.findByRole('alert', { name: ACC_CONTRACT_BANNER_ARIA });
    expect(banner.getAttribute('data-acc-contract-banner')).toBe('ui-too-old');
    expect(banner.textContent).toContain(accContractUpdateUi('1.3', '1.2', UI_CONTRACT_VERSION));

    fireEvent.click(screen.getByRole('button', { name: ARIA_CLOSE }));
    expect(screen.queryByRole('alert', { name: ACC_CONTRACT_BANNER_ARIA })).toBeNull();
  });

  it('renders update-UI banner in Shell on major mismatch when hub is newer than UI', async () => {
    renderShell({
      getInfo: () => infoWithVersions('2.0', '2.0'),
    });
    const banner = await screen.findByRole('alert', { name: ACC_CONTRACT_BANNER_ARIA });
    expect(banner.getAttribute('data-acc-contract-banner')).toBe('major-mismatch');
    expect(banner.textContent).toContain(accContractUpdateUi('2.0', '2.0', UI_CONTRACT_VERSION));
  });

  it('renders update-agents-cli banner when hub is older than UI', async () => {
    const hub = createFakeHubClient({
      getInfo: () => infoWithVersions('1.0', '1.0'),
    });
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <PlatformQueryProvider client={hub} queryClient={queryClient}>
        <ContractVersionBanner uiVersion="1.2" />
      </PlatformQueryProvider>,
    );
    const banner = await screen.findByRole('alert', { name: ACC_CONTRACT_BANNER_ARIA });
    expect(banner.getAttribute('data-acc-contract-banner')).toBe('hub-too-old');
    expect(banner.textContent).toContain(accContractUpdateCli('1.0', '1.2'));
  });

  it('does not crash or show a banner when getInfo fails', async () => {
    renderShell({
      getInfo: () => Promise.reject(new Error('hub unreachable')),
    });
    await waitFor(() => {
      expect(screen.getByTestId('shell-child')).toBeTruthy();
    });
    expect(screen.queryByRole('alert', { name: ACC_CONTRACT_BANNER_ARIA })).toBeNull();
  });
});
