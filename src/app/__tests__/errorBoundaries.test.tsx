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
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { UiStateProvider } from '../../contexts/UiStateContext.tsx';
import { ThemeProvider } from '../../contexts/ThemeContext.tsx';
import { Shell } from '../Shell.tsx';
import { ACC_BAR_LOCKUP_ID } from '../shell/BarStart.tsx';
import { SurfaceErrorBoundary } from '../../platform/asyncState/SurfaceErrorBoundary.tsx';
import { ROUTES } from '../../routes.ts';
import type { AgentRow } from '../../hub/index.ts';
import { createFakeHubClient } from '../../hub/testing/index.ts';
import { keys } from '../../platform/core/state.ts';
import { PlatformQueryProvider, type HubClient } from '../../platform/query/index.ts';
import { setAgentsListForTests } from '../../platform/fleet/useHubAgents.ts';
import { resetAccModeForTests, setAccMode } from '../../platform/shared/mode.ts';
import { completeOnboarding } from '../../platform/onboarding/onboardingSession.ts';
import { reloadAccNavLists } from '../../platform/navigation/pins.ts';
import { resetAccCameFrom } from '../../platform/navigation/cameFrom.ts';
import {
  ACC_ERROR_TITLE,
  ACC_SCALE_DETAIL_OWNER,
  ACC_SCALE_OWNER_YOU,
  ADK_PAGE_RETRY,
  accSurfaceRenderError,
} from '../../copy.ts';

const APPS = ['billing_assistant'];
const BOOM_TEXT = 'route exploded';
const SHELL_BOOM_TEXT = 'shell exploded';
const RECOVERED_TEXT = 'recovered-route';
const HEALTHY_TEXT = 'healthy-route';
const GO_HEALTHY_LABEL = 'go-healthy';

const makeRow = (agent: string): AgentRow => ({
  agent,
  env: 'dev',
  target: 'cloud_run',
  where: 'p / r',
  state: 'serving',
  you_can: ['view', 'chat'],
  stage: 'Dev',
  details: [{ label: ACC_SCALE_DETAIL_OWNER, value: ACC_SCALE_OWNER_YOU }],
});

const NavHelper: React.FC<{ to: string }> = ({ to }) => {
  const navigate = useNavigate();
  return (
    <button type="button" data-testid="nav-helper" onClick={() => navigate(to)}>
      {GO_HEALTHY_LABEL}
    </button>
  );
};

let testHubClient: HubClient = createFakeHubClient();

const renderInShell = (initialEntry: string, outlet: React.ReactNode, navTarget?: string) => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, enabled: false, staleTime: Infinity } },
  });
  client.setQueryData(keys.apps, APPS);
  setAgentsListForTests({ schema: 'agents-list/v1', rows: APPS.map(makeRow) }, { client: testHubClient, queryClient: client });
  client.setQueryData(keys.deployments('billing_assistant'), { deployments: [] });

  return render(
    <PlatformQueryProvider client={testHubClient} queryClient={client}>
      <ThemeProvider>
        <UiStateProvider>
          <MemoryRouter initialEntries={[initialEntry]}>
            <Shell>{outlet}</Shell>
            {navTarget && <NavHelper to={navTarget} />}
          </MemoryRouter>
        </UiStateProvider>
      </ThemeProvider>
    </PlatformQueryProvider>,
  );
};

let consoleErrorSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  completeOnboarding('builder', { allModes: true, client: createFakeHubClient() });
  resetAccModeForTests();
  resetAccCameFrom();
  reloadAccNavLists();
  testHubClient = createFakeHubClient();
  setAccMode('builder');
  consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  consoleErrorSpy.mockRestore();
  cleanup();
});

describe('Shell and top-level SurfaceErrorBoundary', () => {
  it('renders ErrorState inside the shell when a route throws while keeping chrome alive', () => {
    const BrokenRoute: React.FC = () => {
      throw new Error(BOOM_TEXT);
    };

    const { container } = renderInShell(
      ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS,
      <Routes>
        <Route path={ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS} element={<BrokenRoute />} />
      </Routes>,
    );

    const alert = screen.getByRole('alert');
    expect(alert.id).toBe('acc-route-boundary-error');
    expect(alert.textContent).toContain(accSurfaceRenderError(BOOM_TEXT));
    expect(screen.getByRole('button', { name: ADK_PAGE_RETRY })).toBeTruthy();
    // The error lockup: the error scene, one title, the crash's message as the line, Refresh.
    expect(alert.querySelector('svg[data-acc-scene="unreachable"]')).toBeTruthy();
    expect(alert.querySelector('[data-acc-empty="page"] > p')?.textContent).toBe(ACC_ERROR_TITLE);
    expect(alert.querySelector('[data-acc-empty="page"] > p:nth-of-type(2)')?.textContent).toBe(BOOM_TEXT);

    // Shell chrome remains mounted and interactive around the error state.
    expect(container.querySelector('[data-acc-frame]')).toBeTruthy();
    expect(document.getElementById(ACC_BAR_LOCKUP_ID)).toBeTruthy();
  });

  it('re-mounts and recovers when Retry is clicked after the error clears', () => {
    let shouldThrow = true;
    const FlakyRoute: React.FC = () => {
      if (shouldThrow) throw new Error(BOOM_TEXT);
      return <div data-testid="recovered">{RECOVERED_TEXT}</div>;
    };

    renderInShell(
      ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS,
      <Routes>
        <Route path={ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS} element={<FlakyRoute />} />
      </Routes>,
    );

    expect(screen.getByRole('alert').id).toBe('acc-route-boundary-error');

    shouldThrow = false;
    fireEvent.click(screen.getByRole('button', { name: ADK_PAGE_RETRY }));

    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByTestId('recovered').textContent).toBe(RECOVERED_TEXT);
  });

  it('resets the route boundary automatically when navigating to a different route', () => {
    const BrokenRoute: React.FC = () => {
      throw new Error(BOOM_TEXT);
    };
    const HealthyRoute: React.FC = () => <div data-testid="healthy">{HEALTHY_TEXT}</div>;

    renderInShell(
      ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS,
      <Routes>
        <Route path={ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS} element={<BrokenRoute />} />
        <Route path={ROUTES.DEV_TOOLS_ADK_TRACES} element={<HealthyRoute />} />
      </Routes>,
      ROUTES.DEV_TOOLS_ADK_TRACES,
    );

    expect(screen.getByRole('alert').id).toBe('acc-route-boundary-error');

    fireEvent.click(screen.getByTestId('nav-helper'));

    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByTestId('healthy').textContent).toBe(HEALTHY_TEXT);
  });

  it('catches top-level shell errors in the outer acc-shell SurfaceErrorBoundary and recovers on Retry', () => {
    let shouldThrow = true;
    const BrokenShell: React.FC = () => {
      if (shouldThrow) throw new Error(SHELL_BOOM_TEXT);
      return <div data-testid="shell-recovered">{RECOVERED_TEXT}</div>;
    };

    render(
      <SurfaceErrorBoundary id="acc-shell" nested>
        <BrokenShell />
      </SurfaceErrorBoundary>,
    );

    const alert = screen.getByRole('alert');
    expect(alert.id).toBe('acc-shell-boundary-error');
    expect(alert.textContent).toContain(accSurfaceRenderError(SHELL_BOOM_TEXT));

    shouldThrow = false;
    fireEvent.click(screen.getByRole('button', { name: ADK_PAGE_RETRY }));

    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByTestId('shell-recovered').textContent).toBe(RECOVERED_TEXT);
  });
});
