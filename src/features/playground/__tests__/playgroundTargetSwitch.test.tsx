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
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { ROUTES } from '../../../routes.ts';
import { clearHubClientCaches, type AgentRow, type HubClient } from '../../../hub/index.ts';
import { createFakeHubClient } from '../../../hub/testing/index.ts';
import { PlatformQueryProvider } from '../../../platform/query/index.ts';
import { clearRuntimeAppNameCache } from '../../../platform/core/runtimeScope.ts';
import { resetArchetypeProbes } from '../../../archetypes/registry.ts';
import {
  ACC_ENV_DEV,
  ACC_ENV_LOCAL,
  ACC_ENV_PROD,
  ADK_PLAYGROUND_CLOUD_PICK,
  ADK_PLAYGROUND_COMPOSER,
  ADK_PLAYGROUND_COMPOSER_PROD,
  ADK_PLAYGROUND_DEPLOY,
  ADK_TRY_BANNER_PROD_LIVE,
  ADK_TRY_WARNING_TITLE,
} from '../../../copy.ts';
import { PlaygroundComposer } from '../PlaygroundComposer.tsx';
import { PlaygroundView } from '../PlaygroundView.tsx';

let activeQc: QueryClient | null = null;

function renderView(client: HubClient, entry: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  activeQc = qc;
  return render(
    <ThemeProvider>
      <PlatformQueryProvider client={client} queryClient={qc}>
        <MemoryRouter initialEntries={[entry]}>
          <Routes>
            <Route path={`/agents/:app${ROUTES.DEV_TOOLS_ADK_PLAYGROUND}`} element={<PlaygroundView />} />
          </Routes>
        </MemoryRouter>
      </PlatformQueryProvider>
    </ThemeProvider>,
  );
}

const LOCAL_ROW: AgentRow = {
  agent: 'triage_bot',
  target: 'local',
  where: '/tmp/triage_bot',
  state: 'linked',
  you_can: ['build', 'eval', 'deploy'],
  stage: 'Build',
};

const DEV_ROW: AgentRow = {
  agent: 'triage_bot',
  env: 'dev',
  target: 'cloud_run',
  where: 'projects/acme-dev/locations/us-central1/services/triage-bot-dev',
  state: 'serving',
  you_can: ['view', 'chat'],
  stage: 'Dev',
};

const PROD_ROW: AgentRow = {
  agent: 'triage_bot',
  env: 'prod',
  target: 'cloud_run',
  where: 'projects/acme-prod/locations/us-central1/services/triage-bot-prod',
  state: 'serving',
  you_can: ['view', 'chat'],
  stage: 'Prod',
};

function makeClient(rows: AgentRow[], opts: { localApps?: string[]; remote?: boolean } = {}) {
  const localApps = opts.localApps ?? ['triage_bot'];
  return createFakeHubClient({
    getSession: async () => ({
      schema: 'hub-session/v1',
      host: opts.remote ? 'remote' : 'local',
      signed_in: true,
      credential_source: 'adc_user',
      email: 'dev@example.com',
      ...(opts.remote ? { chat_user_id: 'remote-alice' } : {}),
      project: 'acme-dev',
      catalog_projects: ['acme-dev', 'acme-prod'],
      capabilities: { cloud_writes: true },
      notes: [],
    }),
    listAgents: async () => ({ schema: 'agents-list/v1', rows, notes: [] }),
    listApps: async () => localApps,
    listRuntimeApps: async () => localApps,
  });
}

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
});

afterEach(async () => {
  cleanup();
  if (activeQc) {
    await activeQc.cancelQueries();
    activeQc.clear();
    activeQc = null;
  }
  clearRuntimeAppNameCache();
  clearHubClientCaches();
  resetArchetypeProbes();
});

describe('Playground Option A target switcher and guardrails', () => {
  it('shows Local tray from frame 1 and offers Deploy in the menu when zero deployments exist', async () => {
    const client = makeClient([LOCAL_ROW]);
    renderView(client, `/agents/triage_bot${ROUTES.DEV_TOOLS_ADK_PLAYGROUND}`);

    const switcher = await waitFor(() => {
      const el = document.getElementById('adk-try-switcher');
      expect(el).toBeTruthy();
      return el!;
    });
    expect(switcher.textContent).toContain(ACC_ENV_LOCAL);
    const glyph = switcher.querySelector('span[data-env-where="local"]');
    expect(glyph?.className).toContain('text-ui-on-surface');
    expect(glyph?.className).not.toContain('text-ui-on-surface-variant');
    expect(document.querySelector('[data-composer-banner-text]')).toBeNull();

    fireEvent.click(switcher);
    await waitFor(() => expect(document.getElementById('adk-try-option-deploy')).toBeTruthy());
    expect(document.getElementById('adk-try-option-deploy')?.textContent).toContain(ADK_PLAYGROUND_DEPLOY);
  });

  it('switches Local to Development in one click without a dialog while preserving composer draft', async () => {
    const client = makeClient([LOCAL_ROW, DEV_ROW, PROD_ROW]);
    renderView(client, `/agents/triage_bot${ROUTES.DEV_TOOLS_ADK_PLAYGROUND}`);

    await waitFor(() => expect(document.getElementById('adk-try-switcher')).toBeTruthy());
    const textarea = screen.getByPlaceholderText(
      ADK_PLAYGROUND_COMPOSER.replace('{agent}', 'triage_bot'),
    ) as HTMLTextAreaElement;
    fireEvent.input(textarea, { target: { value: 'Check dev latency' } });

    fireEvent.click(document.getElementById('adk-try-switcher')!);
    const devOption = await waitFor(() =>
      document.querySelector<HTMLButtonElement>('#adk-try-switcher-menu [data-env-option="dev"]')!,
    );
    fireEvent.click(devOption);

    expect(document.getElementById('adk-try')).toBeNull();
    await waitFor(() => expect(document.getElementById('adk-try-switcher')?.textContent).toContain(ACC_ENV_DEV));
    expect(document.querySelector('[data-composer-banner-text]')).toBeNull();
    expect(document.getElementById('adk-try-edit-user')?.textContent).toBe('dev@example.com');
    expect(
      (screen.getByPlaceholderText(ADK_PLAYGROUND_COMPOSER.replace('{agent}', 'triage_bot')) as HTMLTextAreaElement)
        .value,
    ).toBe('Check dev latency');
  });

  it('gates Production once per browser session, shows persistent caution cue, and skips modal on repeat switches', async () => {
    const client = makeClient([LOCAL_ROW, DEV_ROW, PROD_ROW]);
    renderView(client, `/agents/triage_bot${ROUTES.DEV_TOOLS_ADK_PLAYGROUND}`);

    await waitFor(() => expect(document.getElementById('adk-try-switcher')).toBeTruthy());
    const textarea = screen.getByPlaceholderText(
      ADK_PLAYGROUND_COMPOSER.replace('{agent}', 'triage_bot'),
    ) as HTMLTextAreaElement;
    fireEvent.input(textarea, { target: { value: 'Inspect prod run' } });

    // First entry into Production opens locked confirmation dialog.
    fireEvent.click(document.getElementById('adk-try-switcher')!);
    const prodOption = await waitFor(() =>
      document.querySelector<HTMLButtonElement>('#adk-try-switcher-menu [data-env-option="prod"]')!,
    );
    fireEvent.click(prodOption);

    await screen.findByRole('dialog');
    expect(document.getElementById('adk-try-deployment')).toBeNull();
    expect(document.getElementById('adk-try-warning')?.textContent).toContain(ADK_TRY_WARNING_TITLE);
    fireEvent.click(document.getElementById('adk-try-start')!);

    await waitFor(() => expect(document.getElementById('adk-try-switcher')?.textContent).toContain(ACC_ENV_PROD));
    expect(document.getElementById('adk-try-switcher')?.querySelector('.text-ui-warning')?.textContent).toBe('warning');
    expect(document.querySelector('[data-composer-banner-text]')?.textContent).toBe(ADK_TRY_BANNER_PROD_LIVE);
    expect(document.getElementById('adk-try-edit-user')?.textContent).toBe('dev@example.com');
    expect(document.getElementById('adk-cloud-why')).toBeNull();
    const prodTextarea = screen.getByPlaceholderText(
      ADK_PLAYGROUND_COMPOSER_PROD.replace('{agent}', 'triage_bot'),
    ) as HTMLTextAreaElement;
    expect(prodTextarea.value).toBe('Inspect prod run');

    // Switch back to Local, then back to Production: remembered for this session with no second dialog.
    fireEvent.click(document.getElementById('adk-try-switcher')!);
    fireEvent.click(await waitFor(() => document.querySelector<HTMLButtonElement>('[data-env-option="local"]')!));
    await waitFor(() => expect(document.getElementById('adk-try-switcher')?.textContent).toContain(ACC_ENV_LOCAL));

    fireEvent.click(document.getElementById('adk-try-switcher')!);
    fireEvent.click(await waitFor(() => document.querySelector<HTMLButtonElement>('[data-env-option="prod"]')!));
    await waitFor(() => expect(document.getElementById('adk-try-switcher')?.textContent).toContain(ACC_ENV_PROD));
    expect(document.getElementById('adk-try')).toBeNull();
  });

  it('disables environment switching while a response is running', () => {
    render(
      <MemoryRouter>
        <ThemeProvider>
          <PlaygroundComposer
            app="triage_bot"
            source={{ kind: 'local' }}
            draft=""
            onDraftChange={vi.fn()}
            onSend={vi.fn()}
            running
            onStop={vi.fn()}
            starters={[]}
            showStarters={false}
            composerRef={{ current: null }}
            switchDisabled
            onSwitchDeployment={vi.fn()}
          />
        </ThemeProvider>
      </MemoryRouter>,
    );
    const switcher = document.getElementById('adk-try-switcher')!;
    expect(switcher.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(switcher);
    expect(document.getElementById('adk-try-switcher-menu')).toBeNull();
  });

  it('auto-selects the safest live non-prod deployment for cloud-only agents', async () => {
    const client = makeClient([DEV_ROW, PROD_ROW], { localApps: [] });
    renderView(client, `/agents/triage_bot${ROUTES.DEV_TOOLS_ADK_PLAYGROUND}`);

    await waitFor(() => expect(document.getElementById('adk-try-switcher')?.textContent).toContain(ACC_ENV_DEV));
    expect(document.getElementById('adk-cloud-choose')).toBeNull();
  });

  it('lets a cloud-only agent with multiple Production deployments pick among them from the Choose a deployment banner', async () => {
    const prodUsRow: AgentRow = {
      agent: 'triage_bot',
      env: 'prod-us',
      target: 'cloud_run',
      where: 'projects/acme-prod/locations/us-central1/services/triage-bot-prod-us',
      state: 'serving',
      you_can: ['view', 'chat'],
      stage: 'Prod',
    };
    const prodEuRow: AgentRow = {
      agent: 'triage_bot',
      env: 'prod-eu',
      target: 'cloud_run',
      where: 'projects/acme-prod/locations/europe-west1/services/triage-bot-prod-eu',
      state: 'serving',
      you_can: ['view', 'chat'],
      stage: 'Prod',
    };
    const client = makeClient([prodUsRow, prodEuRow], { localApps: [] });
    renderView(client, `/agents/triage_bot${ROUTES.DEV_TOOLS_ADK_PLAYGROUND}`);

    const chooseBtn = await screen.findByRole('button', { name: ADK_PLAYGROUND_CLOUD_PICK });
    fireEvent.click(chooseBtn);

    await screen.findByRole('dialog');
    const deploymentSelect = document.getElementById('adk-try-deployment');
    expect(deploymentSelect).toBeTruthy();

    fireEvent.click(deploymentSelect!);
    fireEvent.click(await screen.findByText(/triage-bot-prod-eu/));
    fireEvent.click(document.getElementById('adk-try-start')!);

    await waitFor(() => expect(document.getElementById('adk-try-switcher')?.textContent).toContain('prod-eu'));
    expect(document.querySelector('[data-composer-banner-text]')?.textContent).toBe(ADK_TRY_BANNER_PROD_LIVE);
    expect(document.getElementById('adk-try-edit-user')?.textContent).toBe('dev@example.com');
  });

  it('lets local hosts edit the deployed user ID inline while keeping remote hosts read-only', async () => {
    const localClient = makeClient([LOCAL_ROW, DEV_ROW]);
    renderView(localClient, `/agents/triage_bot${ROUTES.DEV_TOOLS_ADK_PLAYGROUND}?env=dev`);

    const editBtn = await waitFor(() => {
      const el = document.getElementById('adk-try-edit-user');
      expect(el).toBeTruthy();
      return el!;
    });
    expect(editBtn.textContent).toBe('dev@example.com');
    fireEvent.click(editBtn);

    const input = (await waitFor(() => {
      const el = document.getElementById('adk-try-user-dialog-input');
      expect(el).toBeTruthy();
      return el!;
    })) as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'qa-alice' } });
    fireEvent.click(document.getElementById('adk-try-user-dialog-save')!);

    await waitFor(() => expect(document.getElementById('adk-try-edit-user')?.textContent).toBe('qa-alice'));
    cleanup();
    clearRuntimeAppNameCache();
    clearHubClientCaches();

    const remoteClient = makeClient([LOCAL_ROW, DEV_ROW], { remote: true });
    renderView(remoteClient, `/agents/triage_bot${ROUTES.DEV_TOOLS_ADK_PLAYGROUND}?env=dev`);
    await waitFor(() => expect(document.getElementById('adk-try-switcher')?.textContent).toContain(ACC_ENV_DEV));
    expect(document.getElementById('adk-try-edit-user')).toBeNull();
    expect(document.querySelector('[data-composer-banner-user]')?.textContent).toBe('dev@example.com');
  });
});
