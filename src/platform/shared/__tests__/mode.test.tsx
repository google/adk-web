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

// The mode and the read-only permission (Builder / Manager):
//   - Mode is Builder or Manager, stored in `acc.mode`; the old `admin` value reads as Manager.
//   - Read-only is a permission: Manager is always read-only, and a remote hub (`HubClient.getSession()` -> `host:
//     'remote'`) forces read-only in either mode while the mode stays switchable.
//   - Read-only hides / disables actions that change cloud or workspace resources (extension mutations, extension
//     write commands, and Home's first-eval / deploy / run-eval CTAs).
//   - A deep link to the other mode's page opens in that mode for the visit.
import React from 'react';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { UiStateProvider } from '../../../contexts/UiStateContext.tsx';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { ROUTES } from '../../../routes.ts';
import { fixtureSession, type HubClient } from '../../../hub/index.ts';
import { createFakeHubClient } from '../../../hub/testing/createFakeHubClient.ts';
import { PlatformQueryProvider } from '../../query/index.ts';
import { FLEET_CLOUD_ONLY, buildFleet } from '../../fleet/fleetModel.ts';
import { LOCAL_APPS, family, fleetMetrics } from '../../../features/fleet/__tests__/fleetFixture.tsx';
import { ExtensionHostProvider } from '../../extensions/index.ts';
import {
  ACC_MODE_STORAGE_KEY,
  modeLanding,
  modeOfPath,
  readOnlyParam,
  getAccMode,
  getAccModeSnapshot,
  getCapabilities,
  parseAccMode,
  refreshAccModeSession,
  resetAccModeForTests,
  setAccMode,
  setAccModeVisit,
  useCapabilities,
  useModeVisit,
} from '../mode.ts';
import { setSessionReadOnly } from '../readOnlyStore.ts';

/** What the Eval runs controls used to read: writes are on unless the mode or the page's `?mode=` says read only. */
function useCanRunEval(): boolean {
  const { search } = useLocation();
  return useCapabilities({ params: new URLSearchParams(search) }).canWrite;
}

const fleet = vi.hoisted(() => ({ agents: [] as ReturnType<typeof buildFleet>, isLoading: false }));
vi.mock('../../fleet/fleetModel.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../fleet/fleetModel.ts')>();
  return { ...real, useFleet: () => ({ agents: fleet.agents, isLoading: fleet.isLoading }) };
});
vi.mock('../../../features/traces/useSessionLists.ts', () => ({
  useSessionLists: () => ({}),
}));

const PathEcho: React.FC = () => <output data-testid="path">{useLocation().pathname}</output>;
const CapsProbe: React.FC = () => {
  useCapabilities();
  return null;
};

function renderWithQuery(ui: React.ReactElement, initialEntry: string, hub: HubClient = createFakeHubClient()) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <PlatformQueryProvider client={hub} queryClient={client}>
      <ExtensionHostProvider>
        <ThemeProvider>
          <UiStateProvider>
            <MemoryRouter initialEntries={[initialEntry]}>
              {ui}
              <PathEcho />
            </MemoryRouter>
          </UiStateProvider>
        </ThemeProvider>
      </ExtensionHostProvider>
    </PlatformQueryProvider>,
  );
}

beforeEach(() => {
  fleet.agents = buildFleet(LOCAL_APPS, [...LOCAL_APPS, ...FLEET_CLOUD_ONLY].flatMap(family), fleetMetrics());
  fleet.isLoading = false;
  resetAccModeForTests();
  vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response('', { status: 404 }))));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  resetAccModeForTests();
});

describe('Builder / Manager mode and read-only (D4)', () => {
  it('persists local mode changes and respects session read-only', () => {
    renderWithQuery(<CapsProbe />, '/');
    expect(getAccMode()).toBe('builder');
    expect(getCapabilities().canWrite).toBe(true);

    act(() => setAccMode('manager'));
    expect(getAccMode()).toBe('manager');
    // Decoupled permissions: switching to Manager on a local hub keeps writes enabled unless Read-only is turned on.
    expect(getCapabilities().canWrite).toBe(true);
    expect(getCapabilities().canWriteCloud).toBe(true);
    expect(window.localStorage.getItem(ACC_MODE_STORAGE_KEY)).toBe('manager');

    act(() => setSessionReadOnly(true));
    expect(getCapabilities().canWrite).toBe(false);
    expect(getCapabilities().canWriteCloud).toBe(false);
    act(() => setSessionReadOnly(false));

    act(() => setAccMode('builder'));
    expect(getAccMode()).toBe('builder');
    expect(window.localStorage.getItem(ACC_MODE_STORAGE_KEY)).toBeNull();
  });

  it('reads the old admin value and ?mode=admin as Manager', () => {
    expect(parseAccMode('admin')).toBe('manager');
    expect(parseAccMode('manager')).toBe('manager');
    expect(parseAccMode('builder')).toBe('builder');
    expect(parseAccMode('overview')).toBeNull();
    expect(readOnlyParam(new URLSearchParams('mode=admin'))).toBe(true);
    expect(readOnlyParam(new URLSearchParams('mode=manager'))).toBe(true);
    expect(readOnlyParam(new URLSearchParams('mode=builder'))).toBe(false);
  });

  it('locks read-only on a remote hub and keeps the mode switchable', async () => {
    const base = await fixtureSession();
    const fake = createFakeHubClient({
      transport: 'http',
      getSession: async () => ({
        ...base,
        host: 'remote',
        credential_source: 'iap_user',
        capabilities: { cloud_writes: false },
      }),
    });
    renderWithQuery(<CapsProbe />, '/', fake);
    await waitFor(() => expect(getAccModeSnapshot().host).toBe('remote'));
    expect(getAccMode()).toBe('builder');
    expect(getCapabilities().isRemote).toBe(true);
    expect(getCapabilities().canWrite).toBe(false);
    expect(getCapabilities().canWriteCloud).toBe(false);

    // The mode still switches on the team instance; read-only holds in both.
    act(() => setAccMode('manager'));
    expect(getAccMode()).toBe('manager');
    expect(getCapabilities().canWrite).toBe(false);
    act(() => setAccMode('builder'));
    expect(getAccMode()).toBe('builder');
    expect(getCapabilities().canWrite).toBe(false);
  });

  it('lands each mode on its own Home and places pages in a mode (M4, M40)', () => {
    expect(modeLanding('builder')).toBe(ROUTES.DEV_TOOLS_ADK_HOME);
    expect(modeLanding('manager')).toBe(ROUTES.DEV_TOOLS_ADK_FLEET);
    expect(modeOfPath(ROUTES.DEV_TOOLS_ADK_FLEET)).toBe('manager');
    expect(modeOfPath(ROUTES.DEV_TOOLS_ADK_EVAL_RUNS)).toBe('builder');
    expect(modeOfPath(`${ROUTES.DEV_TOOLS_ADK_TRACES}/run`)).toBe('builder');
    // An agent's own pages belong to both modes.
    expect(modeOfPath(`/agents/billing_assistant${ROUTES.DEV_TOOLS_ADK_EVAL_RUNS}`)).toBeNull();
    expect(modeOfPath(`/agents/billing_assistant${ROUTES.DEV_TOOLS_ADK_TRACES}/run`)).toBeNull();
    // An extension's entry belongs to the mode it names: its Manager entry never opens in Builder.
    expect(modeOfPath(`${ROUTES.DEV_TOOLS_ADK_ENTRY}/substrate/manager`)).toBe('manager');
    expect(modeOfPath(`${ROUTES.DEV_TOOLS_ADK_ENTRY}/substrate/builder`)).toBe('builder');
    expect(modeOfPath(`${ROUTES.DEV_TOOLS_ADK_ENTRY}/substrate/manager/audit`)).toBe('manager');
    // Pages both modes open, and Home (the default landing, which Manager redirects to Fleet health).
    for (const shared of [ROUTES.DEV_TOOLS_ADK_HOME, ROUTES.DEV_TOOLS_ADK_EXTENSIONS, ROUTES.DEV_TOOLS_ADK_AGENT_OVERVIEW, `${ROUTES.DEV_TOOLS_ADK_EXT}/partner-ext/insights`]) {
      expect(modeOfPath(shared)).toBeNull();
    }
  });

  it('opens another mode for a visit without storing it, until a mode is picked (M40)', () => {
    act(() => setAccModeVisit('manager'));
    expect(getAccModeSnapshot().mode).toBe('manager');
    expect(getAccModeSnapshot().storedMode).toBe('builder');
    expect(getCapabilities().canWrite).toBe(true);
    expect(window.localStorage.getItem(ACC_MODE_STORAGE_KEY)).toBeNull();
    // A page of the stored mode ends the visit.
    act(() => setAccModeVisit('builder'));
    expect(getAccModeSnapshot().mode).toBe('builder');
    act(() => setAccModeVisit('manager'));
    act(() => setAccMode('builder'));
    expect(getAccModeSnapshot().mode).toBe('builder');
    expect(getCapabilities().canWrite).toBe(true);
  });

  it('keeps a page read-only for ?mode=admin or ?mode=manager and starts no Builder visit (review #1)', () => {
    const CanRun: React.FC = () => {
      useModeVisit(ROUTES.DEV_TOOLS_ADK_EVAL_RUNS, useLocation().search);
      return <output data-testid="can-run">{String(useCanRunEval())}</output>;
    };
    for (const q of ['mode=admin', 'mode=manager', 'readonly=1']) {
      const view = renderWithQuery(<CanRun />, `/agents/billing_assistant${ROUTES.DEV_TOOLS_ADK_EVAL_RUNS}?${q}`);
      expect(screen.getByTestId('can-run').textContent).toBe('false');
      expect(getCapabilities().canWrite).toBe(false);
      expect(getAccModeSnapshot().mode).toBe('builder');
      view.unmount();
    }
    const plain = renderWithQuery(<CanRun />, `/agents/billing_assistant${ROUTES.DEV_TOOLS_ADK_EVAL_RUNS}`);
    expect(screen.getByTestId('can-run').textContent).toBe('true');
    expect(getCapabilities().canWrite).toBe(true);
    plain.unmount();
  });

  it('keeps sessionReadOnly lock across a Builder page visit until Read-only is turned off', () => {
    act(() => {
      setAccMode('manager');
      setSessionReadOnly(true);
    });
    const Visit: React.FC = () => {
      useModeVisit(ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS);
      return <output data-testid="can-run">{String(useCanRunEval())}</output>;
    };
    renderWithQuery(<Visit />, `/agents/billing_assistant${ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS}`);
    // The Builder layout for the visit, read-only pinned to sessionReadOnly.
    expect(getAccModeSnapshot().mode).toBe('builder');
    expect(getAccModeSnapshot().storedMode).toBe('manager');
    expect(getCapabilities().canWrite).toBe(false);
    expect(getCapabilities().canWriteCloud).toBe(false);
    expect(getCapabilities().canRunExtensionAction('partner-ext')).toBe(false);
    expect(getCapabilities().canRunExtensionAction('partner-ext', 'builder')).toBe(false);
    expect(getCapabilities().canRunExtensionAction('partner-ext', { entry: 'manager' })).toBe(true);
    expect(getCapabilities().canRunExtensionAction('partner-ext', 'manager')).toBe(true);
    expect(screen.getByTestId('can-run').textContent).toBe('false');
    act(() => {
      setSessionReadOnly(false);
      setAccMode('builder');
    });
    expect(getCapabilities().canRunExtensionAction('partner-ext', 'builder')).toBe(true);
    expect(getCapabilities().canWrite).toBe(true);
    expect(screen.getByTestId('can-run').textContent).toBe('true');
  });

  it("keeps the mode on an agent's own page, so the agent panel's rows never switch it (`[agent panel every mode]`)", () => {
    act(() => {
      setAccMode('manager');
      setSessionReadOnly(true);
    });
    const Visit: React.FC = () => {
      const { pathname, search } = useLocation();
      useModeVisit(pathname, search);
      return <output data-testid="can-run">{String(useCanRunEval())}</output>;
    };
    for (const path of [ROUTES.DEV_TOOLS_ADK_TRACES, ROUTES.DEV_TOOLS_ADK_PLAYGROUND, ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS]) {
      const view = renderWithQuery(<Visit />, `/agents/billing_assistant${path}`);
      expect(getAccModeSnapshot().mode, path).toBe('manager');
      expect(getCapabilities().canWrite).toBe(false);
      expect(screen.getByTestId('can-run').textContent).toBe('false');
      view.unmount();
    }
    // The same path with no agent is Builder's All agents view: a visit, read-only kept.
    renderWithQuery(<Visit />, ROUTES.DEV_TOOLS_ADK_TRACES);
    expect(getAccModeSnapshot().mode).toBe('builder');
    expect(getAccModeSnapshot().storedMode).toBe('manager');
    expect(getCapabilities().canWrite).toBe(false);
  });

  it('keeps every write gate off on a remote hub in Builder, on a Builder page visit too (review #5)', async () => {
    const base = await fixtureSession();
    const remoteHub = createFakeHubClient({ transport: 'http', getSession: async () => ({ ...base, host: 'remote', capabilities: { cloud_writes: false, extension_actions: ['substrate'] } }) });
    await refreshAccModeSession(remoteHub);
    const { PlaygroundHeader } = await import('../../../features/playground/PlaygroundHeader.tsx');
    const Gates: React.FC = () => {
      useModeVisit(ROUTES.DEV_TOOLS_ADK_PLAYGROUND);
      return <output data-testid="can-run">{String(useCanRunEval())}</output>;
    };
    renderWithQuery(
      <>
        <Gates />
        <PlaygroundHeader source={{ kind: 'local' }} sessionLabel="s" sessions={[]} sessionId="s1" onSessionChange={vi.fn()} onNewSession={vi.fn()} onDeploy={vi.fn()} />
      </>,
      `/agents/billing_assistant${ROUTES.DEV_TOOLS_ADK_PLAYGROUND}`,
      remoteHub,
    );
    const snap = getAccModeSnapshot();
    const caps = getCapabilities();
    expect(snap.mode).toBe('builder');
    expect(snap.host).toBe('remote');
    expect(caps.isRemote).toBe(true);
    expect(caps.canWrite).toBe(false);
    expect(caps.canWriteCloud).toBe(false);
    expect(screen.getByTestId('can-run').textContent).toBe('false');
    expect(document.getElementById('adk-playground-deploy')).toBeNull();
    // Remote extension actions in Builder stay as they were: only the extensions the session names.
    expect(caps.canRunExtensionAction('substrate')).toBe(true);
    expect(caps.canRunExtensionAction('partner-ext')).toBe(false);
    expect(caps.canRunExtensionAction('partner-ext', 'manager')).toBe(false);
  });

  it('hides Deploy button on Deployments and Playground when Read-only is enabled (#186)', async () => {
    const { DeploymentsView } = await import('../../../features/deployments/DeploymentsView.tsx');
    const { PlaygroundHeader } = await import('../../../features/playground/PlaygroundHeader.tsx');

    const builderPlayground = renderWithQuery(
      <PlaygroundHeader
        source={{ kind: 'local' }}
        sessionLabel="Test session"
        sessions={[]}
        sessionId="s1"
        onSessionChange={vi.fn()}
        onNewSession={vi.fn()}
        onDeploy={vi.fn()}
      />,
      '/playground',
    );
    expect(document.getElementById('adk-playground-deploy')).toBeTruthy();
    builderPlayground.unmount();

    setSessionReadOnly(true);
    const managerPlayground = renderWithQuery(
      <PlaygroundHeader
        source={{ kind: 'local' }}
        sessionLabel="Test session"
        sessions={[]}
        sessionId="s1"
        onSessionChange={vi.fn()}
        onNewSession={vi.fn()}
        onDeploy={vi.fn()}
      />,
      '/playground',
    );
    expect(document.getElementById('adk-playground-deploy')).toBeNull();
    managerPlayground.unmount();

    renderWithQuery(<DeploymentsView />, '/agents/billing_assistant/deployments');
    expect(document.getElementById('adk-deployments-new')).toBeNull();
  });
});
