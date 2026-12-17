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

// Onboarding:
// - `/` opens Home with `ModeOnboardingHost` mounting full-page 2-step onboarding on first visit.
// - Once completed, onboarding never reopens until `resetOnboarding()`.
import React, { useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient } from '@tanstack/react-query';
import { MemoryRouter, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { ROUTES } from '../../../routes.ts';
import { createFakeHubClient } from '../../../hub/testing/createFakeHubClient.ts';
import { ACC_ONB_CONTINUE, ACC_ONB_METRICS_TITLE, ACC_ONB_START } from '../../../copy.ts';
import { PlatformQueryProvider, type HubClient } from '../../../platform/query/index.ts';

let testHubClient: HubClient | undefined;
vi.mock('framer-motion', async (importOriginal) => {
  const actual = await importOriginal<typeof import('framer-motion')>();
  return { ...actual, useReducedMotion: () => true };
});
vi.mock('../../home/HomeView.tsx', () => ({ HomeView: () => <div data-testid="page">home</div> }));
vi.mock('../../fleet/FleetPage.tsx', () => ({ FleetPage: () => <div data-testid="page">fleet</div> }));
vi.mock('../../agent/AgentGate.tsx', () => ({ AgentGate: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock('../../agent/overview/AgentOverviewPage.tsx', () => ({
  AgentOverviewPage: () => <div data-testid="page">agent-overview</div>,
}));
vi.mock('../../fleet/StageAll.tsx', () => ({ StageAll: ({ children }: { children?: React.ReactNode }) => <>{children ?? <div data-testid="page">all</div>}</> }));
vi.mock('../../playground/PlaygroundView.tsx', () => ({ PlaygroundView: () => null }));
vi.mock('../../inspector/InspectorView.tsx', () => ({ InspectorView: () => null }));
vi.mock('../../deployments/DeploymentsView.tsx', () => ({ DeploymentsView: () => null }));
vi.mock('../../evals/runs/EvalRunsView.tsx', () => ({ EvalRunsView: () => <div data-testid="page">eval-runs</div> }));
vi.mock('../../evals/datasets/DatasetsView.tsx', () => ({ DatasetsView: () => <div data-testid="page">datasets</div> }));
vi.mock('../../traces/run/TracesRoute.tsx', () => ({ TracesRoute: () => <div data-testid="page">traces</div> }));
vi.mock('../../monitoring/MonitoringView.tsx', () => ({ MonitoringView: () => null }));
vi.mock('../../agent/panels/AgentPanelPage.tsx', () => ({ AgentPanelPage: () => null }));
vi.mock('../../extensions/ExtensionsHubView.tsx', () => ({ ExtensionsPage: () => null }));
vi.mock('../../extensions/entries/ExtensionEntryPage.tsx', () => ({ ExtensionEntryPage: () => null }));

const { AppRoutes } = await import('../../../app/Routes.tsx');
const { ModeOnboardingHost } = await import('../ModeOnboardingHost.tsx');
const {
  CLI_ONBOARD_DEFER_KEY,
  activeOnboardTargetForPath,
  completeOnboarding,
  getOnboardMode,
  resetOnboarding,
} = await import('../../../platform/onboarding/onboardingSession.ts');

const navRef: { current: ((to: string) => void) | null } = { current: null };
const Where: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  useEffect(() => {
    navRef.current = navigate;
    return () => {
      navRef.current = null;
    };
  }, [navigate]);
  return <output data-testid="where" data-key={location.key}>{`${location.pathname}${location.search}`}</output>;
};
const renderAt = (entry: string, host = false) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <PlatformQueryProvider client={testHubClient} queryClient={client}>
      <MemoryRouter initialEntries={[entry]}>
        <Routes>
          <Route path="/*" element={<AppRoutes />} />
          <Route path="*" element={<Navigate to={`${ROUTES.DEV_TOOLS_ADK_HOME}`} replace />} />
        </Routes>
        {host ? <ModeOnboardingHost /> : null}
        <Where />
      </MemoryRouter>
    </PlatformQueryProvider>,
  );
};
const where = () => screen.getByTestId('where').textContent;
const onboardingStage = () => document.getElementById('acc-mode-onboarding');

beforeEach(() => {
  resetOnboarding(createFakeHubClient());
});
afterEach(() => {
  cleanup();
  resetOnboarding(createFakeHubClient());
});

describe('the index and the welcome host', () => {
  it('opens Home with no onboarding in the index route when host is not mounted', async () => {
    renderAt(ROUTES.DEV_TOOLS_ADK_HOME);
    expect((await screen.findByTestId('page')).textContent).toBe('home');
    expect(where()).toBe(ROUTES.DEV_TOOLS_ADK_HOME);
    expect(onboardingStage()).toBeNull();
  });

  it('shows the welcome over Home on a first visit; Escape keeps Home and onboarding leaves', async () => {
    renderAt(ROUTES.DEV_TOOLS_ADK_HOME, true);
    await waitFor(() => expect(onboardingStage()).not.toBeNull());
    expect(where()).toBe(ROUTES.DEV_TOOLS_ADK_HOME);
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(onboardingStage()).toBeNull());
    expect(where()).toBe(ROUTES.DEV_TOOLS_ADK_HOME);
  });

  it('finishes 2-step onboarding on Home without a navigation (no duplicate history entry)', async () => {
    renderAt(ROUTES.DEV_TOOLS_ADK_HOME, true);
    await waitFor(() => expect(onboardingStage()).not.toBeNull());
    const key = screen.getByTestId('where').dataset.key;
    fireEvent.click(screen.getByRole('button', { name: ACC_ONB_CONTINUE }));
    await screen.findByRole('heading', { level: 1, name: ACC_ONB_METRICS_TITLE });
    fireEvent.click(screen.getByRole('button', { name: ACC_ONB_START }));
    await waitFor(() => expect(onboardingStage()).toBeNull());
    // The reduced-motion done runs on a 400ms backstop.
    await act(() => new Promise((r) => setTimeout(r, 500)));
    expect(screen.getByTestId('where').dataset.key).toBe(key);
  });

  it('clears scoped ?app= params back to Home when Show onboarding again resets onboarding from an agent Overview', async () => {
    completeOnboarding({ client: createFakeHubClient() });
    renderAt(`/agents/billing_assistant`, true);
    expect(onboardingStage()).toBeNull();
    act(() => resetOnboarding(createFakeHubClient()));
    await waitFor(() => expect(onboardingStage()).not.toBeNull());
    await waitFor(() => expect(where()).toBe(ROUTES.DEV_TOOLS_ADK_HOME));
  });

  it('does not double-mount onboarding on the standalone /welcome route', async () => {
    renderAt(ROUTES.DEV_TOOLS_ADK_WELCOME, true);
    await waitFor(() => expect(document.querySelectorAll('#acc-mode-onboarding')).toHaveLength(1));
    expect(where()).toBe(ROUTES.DEV_TOOLS_ADK_WELCOME);
  });

  it('opens deep links directly without initial onboarding, without writing the marker, and shows onboarding on the next visit to Home', async () => {
    const hubMeta = document.createElement('meta');
    hubMeta.name = 'agents-cli-hub';
    hubMeta.content = '/api/v1';
    document.head.appendChild(hubMeta);
    const setOnboarding = vi.fn().mockResolvedValue(undefined);
    testHubClient = createFakeHubClient({ setOnboarding });
    try {
      const deepLinks: readonly [string, string][] = [
        ['/agents/pirate-eval-dogfood/eval-runs?repo=%2Ftmp%2Fpirate&run=results_20261126_121500', 'eval-runs'],
        ['/agents/pirate-eval-dogfood/eval-runs?repo=%2Ftmp%2Fpirate&exp=run-1%40abc%40basic', 'eval-runs'],
        ['/agents/pirate-eval-dogfood/traces?trace=trace-1', 'traces'],
        ['/agents/pirate-eval-dogfood/datasets?dataset=basic', 'datasets'],
        ['/agents/pirate-eval-dogfood', 'agent-overview'],
      ];
      for (const [deepLink, expectedPage] of deepLinks) {
        cleanup();
        resetOnboarding(createFakeHubClient());
        renderAt(deepLink, true);
        expect((await screen.findByTestId('page')).textContent).toBe(expectedPage);
        expect(where()).toBe(deepLink);
        expect(onboardingStage()).toBeNull();
        expect(document.documentElement.dataset.accOnboarding).toBeUndefined();
        expect(getOnboardMode()).toBe('');
        expect(setOnboarding).not.toHaveBeenCalled();
      }

      // Navigating from a deep link to Home opens initial onboarding and persists only when completed.
      act(() => navRef.current?.(ROUTES.DEV_TOOLS_ADK_HOME));
      await waitFor(() => expect(onboardingStage()).not.toBeNull());
      expect(where()).toBe(ROUTES.DEV_TOOLS_ADK_HOME);
      expect(getOnboardMode()).toBe('');
      expect(setOnboarding).not.toHaveBeenCalled();

      fireEvent.click(screen.getByRole('button', { name: ACC_ONB_CONTINUE }));
      await screen.findByRole('heading', { level: 1, name: ACC_ONB_METRICS_TITLE });
      fireEvent.click(screen.getByRole('button', { name: ACC_ONB_START }));
      await waitFor(() => expect(onboardingStage()).toBeNull());
      expect(getOnboardMode()).toBe('done');
      expect(setOnboarding).toHaveBeenCalledWith();
      expect(setOnboarding).toHaveBeenCalledTimes(1);

      // After completion, neither deep links nor Home show onboarding again.
      act(() => navRef.current?.('/agents/pirate-eval-dogfood/eval-runs?run=results_20261126_121500'));
      await waitFor(() => expect(where()).toBe('/agents/pirate-eval-dogfood/eval-runs?run=results_20261126_121500'));
      expect(onboardingStage()).toBeNull();
      act(() => navRef.current?.(ROUTES.DEV_TOOLS_ADK_HOME));
      await waitFor(() => expect(where()).toBe(ROUTES.DEV_TOOLS_ADK_HOME));
      expect(onboardingStage()).toBeNull();
    } finally {
      hubMeta.remove();
      testHubClient = undefined;
    }
  });

  it('reopens onboarding over Home when Show onboarding again runs while onboarding was deferred on a deep link', async () => {
    const deepLink = '/agents/pirate-eval-dogfood/eval-runs?run=results_20261126_121500';
    renderAt(deepLink, true);
    expect((await screen.findByTestId('page')).textContent).toBe('eval-runs');
    expect(onboardingStage()).toBeNull();

    act(() => resetOnboarding(createFakeHubClient()));
    await waitFor(() => expect(where()).toBe(ROUTES.DEV_TOOLS_ADK_HOME));
    await waitFor(() => expect(onboardingStage()).not.toBeNull());
  });

  it('routes initial onboarding to Home only', () => {
    const initial = { kind: 'initial' } as const;
    expect(activeOnboardTargetForPath(initial, '/')).toEqual(initial);
    expect(activeOnboardTargetForPath(initial, '')).toEqual(initial);
    expect(activeOnboardTargetForPath(initial, '/', '?cmd=scaffold.create')).toBeNull();
    expect(activeOnboardTargetForPath(initial, '/', '', true)).toBeNull();
    expect(activeOnboardTargetForPath(initial, '/welcome')).toBeNull();
    expect(activeOnboardTargetForPath(initial, '/fleet')).toBeNull();
    expect(activeOnboardTargetForPath(initial, '/agents/pirate/eval-runs')).toBeNull();
    expect(activeOnboardTargetForPath(initial, '/agents/pirate')).toBeNull();
    expect(activeOnboardTargetForPath(initial, '/traces')).toBeNull();
    expect(activeOnboardTargetForPath(initial, '/datasets')).toBeNull();
    expect(activeOnboardTargetForPath(null, '/')).toBeNull();
  });

  it('defers initial onboarding on Home with a CLI ?cmd= intent, keeps it closed across query updates, and reopens on Show onboarding again (#1918)', async () => {
    renderAt('/?cmd=scaffold.create', true);
    expect((await screen.findByTestId('page')).textContent).toBe('home');
    expect(onboardingStage()).toBeNull();
    expect(document.documentElement.dataset.accOnboarding).toBeUndefined();
    await waitFor(() => expect(sessionStorage.getItem(CLI_ONBOARD_DEFER_KEY)).toBe('1'));

    act(() => resetOnboarding(createFakeHubClient()));
    expect(sessionStorage.getItem(CLI_ONBOARD_DEFER_KEY)).toBeNull();
    await waitFor(() => expect(where()).toBe(ROUTES.DEV_TOOLS_ADK_HOME));
    await waitFor(() => expect(onboardingStage()).not.toBeNull());
  });
});
