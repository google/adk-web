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

// The New agent modal: it opens over the page that chose New agent (the Builder entry's
// header, a Templates row, the `/new-agent` address's hand-off) and the page behind never changes until a create lands.
// Agent fields, Google Cloud identity option cards (None default, You, Team agent), access levels as filled picks +
// gateway warning + bucket chips + live summary, Team agent copyable prompt, blocked states, local CLI fallback, and
// the action's own fields when the fleet serves no form.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { ACC_NEW_AGENT_LOAD_FAILED, ACC_NEW_AGENT_LOADING, ACC_OVERVIEW_NAV } from '../../../../copy.ts';
import { ROUTES } from '../../../../routes.ts';
import { HubError, clearAgentsListCache, fixtureSession, type AgentActionsDoc, type AgentPanelsDoc, type AgentRow, type HubClient, type NewAgentPanelData } from '../../../../hub/index.ts';
import { createFakeHubClient } from '../../../../hub/testing/createFakeHubClient.ts';
import { refreshAccModeSession, resetAccModeForTests } from '../../../../platform/shared/mode.ts';
import { ExtensionEntryPage } from '../../../extensions/entries/ExtensionEntryPage.tsx';
import { AgentPanelPage } from '../../../agent/panels/AgentPanelPage.tsx';
import { NewAgentPage } from '../NewAgentPage.tsx';

import { PlatformQueryProvider } from '../../../../platform/query/index.ts';

let testHubClient: HubClient | undefined;
const FLEET = 'p-fleet/us-central1-a/c/acli-substrate';

const FLEET_ROW: AgentRow = {
  agent: 'acli-substrate',
  kind: 'group',
  target: 'substrate',
  fleet: FLEET,
  extension: 'substrate',
  extension_label: 'AX Substrate',
  where: FLEET,
  state: 'ready',
  stage: 'Dev',
  you_can: [],
  capabilities: ['create_agent', 'fleet_view', 'google_access', 'acp_open'],
  cli_hints: {
    connect: 'agents-cli substrate open {agent} --acp',
    grant_access: 'agents-cli substrate google-access grant --agent {agent}',
    access_status: 'agents-cli substrate google-access status --agent {agent}',
    revoke_access: 'agents-cli substrate google-access revoke --agent {agent}',
    create_prompt: 'Use the agents-cli-substrate skill to create a team agent named {agent} (template {template}).',
  },
};

const BASE_DATA: NewAgentPanelData = {
  fleet: 'acli-substrate',
  email: 'dev@example.com',
  default_name: null,
  owned: 1,
  max_agents: 5,
  budget_usd: 5.0,
  templates: [
    { name: 'adk', label: 'ADK with claude-opus-5-5', sandboxes: ['microvm', 'gvisor'] },
    { name: 'claude-code', label: 'Claude Code', sandboxes: ['microvm'] },
  ],
  runtimes: [
    { id: 'microvm', label: 'microVM' },
    { id: 'gvisor', label: 'gVisor' },
  ],
  taken_names: ['existing-agent'],
  grant: {
    configured: true,
    granted: true,
    email: 'dev@example.com',
    granted_at: 1_793_000_000,
    presets: ['storage-read', 'bigquery-read'],
    scopes: [
      'https://www.googleapis.com/auth/devstorage.read_only',
      'https://www.googleapis.com/auth/cloud-platform.read-only',
    ],
    broken_reason: null,
    broken_at: null,
  },
  preset_map: {
    'storage-read': {
      scope: 'https://www.googleapis.com/auth/devstorage.read_only',
      hosts: ['storage.googleapis.com'],
      label: 'Cloud Storage: Read',
    },
    'storage-write': {
      scope: 'https://www.googleapis.com/auth/devstorage.read_write',
      hosts: ['storage.googleapis.com'],
      label: 'Cloud Storage: Read and write',
    },
    'bigquery-read': {
      scope: 'https://www.googleapis.com/auth/cloud-platform.read-only',
      hosts: ['bigquery.googleapis.com'],
      label: 'BigQuery: Read',
    },
    'bigquery-write': {
      scope: 'https://www.googleapis.com/auth/bigquery',
      hosts: ['bigquery.googleapis.com'],
      label: 'BigQuery: Read and write',
    },
    everything: {
      scope: 'https://www.googleapis.com/auth/cloud-platform',
      hosts: ['oauth2.googleapis.com', '*.googleapis.com'],
      label: 'All of Google Cloud',
    },
  },
};

afterEach(() => {
  cleanup();
  localStorage.clear();
  testHubClient = undefined;
  resetAccModeForTests();
  vi.unstubAllGlobals();
  document.head.querySelectorAll('meta[name="referrer"]').forEach((m) => m.remove());
});

const Where: React.FC = () => {
  const loc = useLocation();
  return <output data-testid="where">{loc.pathname + loc.search}</output>;
};

async function setupClient({
  host = 'remote' as 'local' | 'remote',
  data = BASE_DATA as NewAgentPanelData | null,
  listAgents,
  runAgentAction = vi.fn(async () => ({
    schema: 'agent-action-result/v1' as const,
    agent: 'acli-substrate',
    extension: 'substrate',
    action: 'new-agent',
    outcome: 'ok' as const,
    message: 'created data-check',
  })),
  actions = [
    {
      extension: 'substrate',
      id: 'new-agent',
      title: 'New agent',
      destructive: false,
      result: 'url' as const,
      primary: true,
      entry: 'builder' as const,
      presentation: { kind: 'route' as const, route: 'new-agent', param_map: { template: 'template' } },
      params: [
        { name: 'name', required: true, text: true },
        { name: 'template', required: true, choices: ['adk', 'claude-code'], labels: { adk: 'ADK', 'claude-code': 'Claude Code' } },
      ],
    },
  ],
}: {
  host?: 'local' | 'remote';
  data?: NewAgentPanelData | null;
  listAgents?: () => Promise<{ schema: 'agents-list/v1'; rows: AgentRow[] }>;
  runAgentAction?: HubClient['runAgentAction'];
  actions?: AgentActionsDoc['actions'];
} = {}) {
  const baseSession = await fixtureSession();
  const client = createFakeHubClient({
    transport: 'http',
    getSession: async () => ({
      ...baseSession,
      host,
      credential_source: host === 'remote' ? 'iap_user' : 'adc_user',
      capabilities: { cloud_writes: host === 'local', extension_actions: ['substrate'] },
    }),
    listAgents: listAgents ?? (async () => ({ schema: 'agents-list/v1', rows: [FLEET_ROW] })),
    listAgentPanels: async () => ({
      schema: 'agent-panels/v1',
      agent: 'acli-substrate',
      extension: 'substrate',
      panels: [
        { extension: 'substrate', id: 'templates', title: 'Templates', placement: { mode: 'builder' } },
        { extension: 'substrate', id: 'identity', title: 'Identity', placement: { mode: 'agent', group: 'operate' } },
      ],
      panel: null,
      notes: [],
    }),
    getAgentPanel: async (_agent: string, id: string): Promise<AgentPanelsDoc> => {
      if (id === 'new-agent') {
        return {
          schema: 'agent-panels/v1',
          agent: 'acli-substrate',
          extension: 'substrate',
          panels: [],
          panel: data
            ? {
                extension: 'substrate',
                id: 'new-agent',
                title: 'New agent',
                blocks: [{ type: 'kv', items: [{ label: 'Fleet', value: 'acli-substrate' }] }],
                new_agent: data,
              }
            : null,
          notes: [],
        };
      }
      if (id === 'identity') {
        return {
          schema: 'agent-panels/v1',
          agent: 'pine',
          extension: 'substrate',
          panels: [],
          panel: {
            extension: 'substrate',
            id: 'identity',
            title: 'Identity',
            blocks: [{ type: 'kv', items: [{ label: 'Runs as', value: 'No Google identity' }] }],
            identity: {
              kind: 'personal',
              runs_as: { mode: 'none', email: null, label: 'No Google identity' },
              presets: [],
              buckets: [],
              scopes: [],
              hosts: [],
              who: 'Only you. Model calls through the gateway only.',
              is_owner: true,
              blocked: null,
              grant: BASE_DATA.grant,
              preset_map: BASE_DATA.preset_map,
              token_events: [],
            },
          },
          notes: [],
        };
      }
      return {
        schema: 'agent-panels/v1',
        agent: 'acli-substrate',
        extension: 'substrate',
        panels: [],
        panel: {
          extension: 'substrate',
          id: 'templates',
          title: 'Templates',
          blocks: [
            {
              type: 'table',
              columns: ['Template', 'What it is', 'Runtime'],
              rows: [['adk', 'ADK', 'microVM']],
              action: { id: 'new-agent', param: 'template' },
            },
          ],
        },
        notes: [],
      };
    },
    listAgentActions: async (): Promise<AgentActionsDoc> => ({
      schema: 'agent-actions/v1',
      agent: 'acli-substrate',
      actions,
      notes: [],
    }),
    runAgentAction,
  });
  testHubClient = client;
  await refreshAccModeSession(testHubClient);
  testHubClient = client;
  return { client, runAgentAction };
}

function renderNewAgent(
  initialPath = `${ROUTES.DEV_TOOLS_ADK_NEW_AGENT}?fleet=${encodeURIComponent(FLEET)}&target=substrate`,
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } }),
) {
  return render(
    <PlatformQueryProvider client={testHubClient} queryClient={queryClient}>
      <MemoryRouter initialEntries={[initialPath]}>
        <Routes>
          <Route path={ROUTES.DEV_TOOLS_ADK_NEW_AGENT} element={<NewAgentPage />} />
          <Route path={`${ROUTES.DEV_TOOLS_ADK_ENTRY}/:extension/:mode/:page?`} element={<ExtensionEntryPage />} />
          <Route path="/agents/:app" element={<div data-testid="agent-overview">{ACC_OVERVIEW_NAV}</div>} />
          <Route path="/agents/:app/ext/:extension/:page" element={<AgentPanelPage />} />
        </Routes>
        <Where />
      </MemoryRouter>
    </PlatformQueryProvider>,
  );
}

/** Picks `option` in one of You's access levels, a filled pick in the modal. */
async function pickAccess(level: 'storage' | 'bigquery' | 'other', option: string) {
  fireEvent.click(document.getElementById(`adk-new-agent-ga-${level}`)!);
  const item = await waitFor(() => {
    const el = document.getElementById(`adk-new-agent-ga-${level}-option-${option}`);
    if (!el) throw new Error(`no ${level} option ${option}`);
    return el;
  });
  fireEvent.click(item);
}

const ENTRY = `${ROUTES.DEV_TOOLS_ADK_ENTRY}/substrate/builder?fleet=${encodeURIComponent(FLEET)}&target=substrate`;

describe('New agent modal (#845)', () => {
  it('renders agent card, None selected by default, You access rows, bucket chips only when Storage is the only one on, gateway warning, and summary', async () => {
    const { runAgentAction } = await setupClient();
    renderNewAgent();

    expect(await screen.findByText('Budget $5.00 a day')).toBeTruthy();

    const noneCard = screen.getByRole('radio', { name: /None/ });
    const youCard = screen.getByRole('radio', { name: /^You/ });
    const teamCard = screen.getByRole('radio', { name: /Team agent/ });
    expect(noneCard.getAttribute('aria-checked')).toBe('true');
    expect(youCard.getAttribute('aria-checked')).toBe('false');
    expect(within(teamCard).getByText('In code')).toBeTruthy();

    // Name input and template/runtime dropdowns.
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'data-check' } });

    // Pick You -> opens access controls, buckets hidden while Storage is Off.
    fireEvent.click(youCard);
    expect(screen.queryByLabelText('Only these buckets (optional, max 10)')).toBeNull();
    expect(document.getElementById('adk-new-agent-ga-sum-cant')?.textContent).toContain('call Vertex AI directly');

    // Access levels are filled picks in the modal, never segmented rows.
    expect(screen.queryByRole('radiogroup', { name: 'Cloud Storage' })).toBeNull();
    expect(document.getElementById('adk-new-agent-ga-storage')?.getAttribute('aria-haspopup')).toBeTruthy();

    // Turn Cloud Storage to Read -> bucket chips appear.
    await pickAccess('storage', 'read');
    const bucketInput = await screen.findByLabelText('Only these buckets (optional, max 10)');
    fireEvent.change(bucketInput, { target: { value: 'acli-probe-a' } });
    fireEvent.keyDown(bucketInput, { key: 'Enter' });
    expect(document.querySelector('[data-bucket-chip="acli-probe-a"]')).toBeTruthy();
    expect(document.getElementById('adk-new-agent-ga-sum-runs-as')?.textContent).toBe('dev@example.com');
    expect(document.getElementById('adk-new-agent-ga-sum-reaches')?.textContent).toContain('storage.googleapis.com');
    expect(document.getElementById('adk-new-agent-ga-grant-note')).toBeNull();

    // Turning BigQuery to Read hides bucket chips.
    await pickAccess('bigquery', 'read');
    expect(screen.queryByLabelText('Only these buckets (optional, max 10)')).toBeNull();

    // Turning All of Google Cloud On shows the gateway warning.
    await pickAccess('other', 'on');
    expect(document.getElementById('adk-new-agent-ga-gateway-warning')?.textContent).toMatch(
      /All of Google Cloud acts with your full Google Cloud permissions and opens egress to \*\.googleapis\.com\.$/,
    );
    // All of Google Cloud covers Storage and BigQuery, so both show Read and write and can't change.
    for (const level of ['storage', 'bigquery']) {
      const field = document.getElementById(`adk-new-agent-ga-${level}`) as HTMLButtonElement;
      expect(field.textContent).toContain('Read and write');
      expect(field.disabled).toBe(true);
    }

    // Turn All of Google Cloud back Off, BigQuery Off, and submit covered -> creates and lands on agent Identity page.
    await pickAccess('other', 'off');
    await pickAccess('bigquery', 'off');
    fireEvent.click(screen.getByRole('button', { name: 'Create agent' }));

    await waitFor(() =>
      expect(runAgentAction).toHaveBeenCalledWith(
        'acli-substrate',
        'new-agent',
        {
          name: 'data-check',
          template: 'adk',
          runtime: 'microvm',
          google_storage: 'read',
          google_bigquery: 'off',
          google_other: 'off',
          google_buckets: 'acli-probe-a',
        },
        { target: 'substrate', fleet: FLEET },
        undefined,
        { confirmed: false },
      ),
    );
    await waitFor(() => expect(screen.getByTestId('where').textContent).toContain('/agents/data-check'));
    expect(screen.getByTestId('agent-overview')).toBeTruthy();
  });

  it('redirects same-tab to Google when grant does not cover the selected access', async () => {
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, assign });
    const runAgentAction = vi.fn(async () => ({
      schema: 'agent-action-result/v1' as const,
      agent: 'acli-substrate',
      extension: 'substrate',
      action: 'new-agent',
      outcome: 'ok' as const,
      message: 'continue Google access grant',
      url: 'https://accounts.google.com/o/oauth2/v2/auth?state=s1',
      same_tab: true,
    }));
    await setupClient({ runAgentAction });
    renderNewAgent();

    fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'pine' } });
    fireEvent.click(screen.getByRole('radio', { name: /^You/ }));
    await pickAccess('other', 'on');
    expect(document.getElementById('adk-new-agent-ga-grant-note')?.textContent).toContain('sign in with Google');
    fireEvent.click(screen.getByRole('button', { name: 'Create agent' }));

    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://accounts.google.com/o/oauth2/v2/auth?state=s1'));
  });

  describe('the action tab', () => {
    const fakeTab = () => ({ opener: 'set' as unknown, closed: false, close: vi.fn() });
    const reportTo = (tab: { key: string }, report: object) => {
      const name = `acc-action-tab-report:${tab.key}`;
      const value = JSON.stringify(report);
      localStorage.setItem(name, value);
      act(() => window.dispatchEvent(new StorageEvent('storage', { key: name, newValue: value })));
    };
    const clickCreate = async (open: ReturnType<typeof vi.fn>, name = 'data-check') => {
      vi.stubGlobal('open', open);
      const { runAgentAction } = await setupClient();
      renderNewAgent();
      fireEvent.change(await screen.findByLabelText('Name'), { target: { value: name } });
      fireEvent.click(screen.getByRole('button', { name: 'Create agent' }));
      return runAgentAction;
    };
    const keyOf = (open: ReturnType<typeof vi.fn>) => new URL(open.mock.calls[0][0] as string).hash.match(/key=(\w+)/)![1];

    it('opens in the click with the form’s request, runs nothing here and goes to Overview on the report', async () => {
      const open = vi.fn(() => fakeTab());
      const runAgentAction = await clickCreate(open);

      expect(open).toHaveBeenCalledTimes(1);
      const key = keyOf(open);
      expect(JSON.parse(localStorage.getItem(`acc-action-tab:${key}`)!)).toMatchObject({
        agent: 'acli-substrate',
        action: 'new-agent',
        group: true,
        creates: 'data-check',
        target: 'substrate',
        fleet: FLEET,
        confirmed: false,
        params: { name: 'data-check', template: 'adk', runtime: 'microvm' },
      });
      expect(runAgentAction).not.toHaveBeenCalled();
      expect(await screen.findByRole('button', { name: 'Creating agent…' })).toBeTruthy();
      expect(screen.getByTestId('where').textContent).not.toContain('/agents/data-check');

      reportTo({ key }, { opened: true, text: 'created data-check', stale: false, created: true });
      await waitFor(() => expect(screen.getByTestId('where').textContent).toContain('/agents/data-check'));
      expect(screen.getByTestId('agent-overview')).toBeTruthy();
    });

    it('goes to Overview when the tab reports the agent created but still starting', async () => {
      const open = vi.fn(() => fakeTab());
      await clickCreate(open);
      reportTo({ key: keyOf(open) }, { opened: false, text: 'data-check is still starting.', stale: true, created: true });
      await waitFor(() => expect(screen.getByTestId('agent-overview')).toBeTruthy());
    });

    it('follows a Google consent link from the report in this tab', async () => {
      const assign = vi.fn();
      vi.stubGlobal('location', { ...window.location, assign });
      const open = vi.fn(() => fakeTab());
      await clickCreate(open, 'pine');
      reportTo({ key: keyOf(open) }, { opened: false, text: 'continue', stale: false, created: true, google: 'https://accounts.google.com/o/oauth2/v2/auth?state=s1' });
      await waitFor(() => expect(assign).toHaveBeenCalledWith('https://accounts.google.com/o/oauth2/v2/auth?state=s1'));
      expect(screen.queryByTestId('agent-overview')).toBeNull();
    });

    it('shows a failed create here and stays on the form', async () => {
      const open = vi.fn(() => fakeTab());
      await clickCreate(open);
      reportTo({ key: keyOf(open) }, { opened: false, text: 'New agent needs a valid value.', stale: false });
      expect(await screen.findByText('New agent needs a valid value.')).toBeTruthy();
      expect(screen.queryByTestId('agent-overview')).toBeNull();
    });

    it('says it is opening the agent and locks the fields while the tab runs, so the name it creates stays the one clicked', async () => {
      const open = vi.fn(() => fakeTab());
      await clickCreate(open);

      await waitFor(() => expect(document.getElementById('adk-new-agent-opening')?.textContent).toContain('Opening data-check in a new tab'));
      expect((screen.getByLabelText('Name') as HTMLInputElement).disabled).toBe(true);
      reportTo({ key: keyOf(open) }, { opened: true, text: 'created data-check', stale: false, created: true });
      await waitFor(() => expect(screen.getByTestId('where').textContent).toContain('/agents/data-check'));
    });

    it('sends a partly made agent to its Identity page with the notice', async () => {
      const open = vi.fn(() => fakeTab());
      await clickCreate(open);
      reportTo({ key: keyOf(open) }, { opened: false, text: 'created data-check; Google access was not set', stale: true, created: true });
      await waitFor(() => expect(screen.getByTestId('where').textContent).toContain('/ext/substrate/identity'));
      expect(screen.getByTestId('where').textContent).toContain('/agents/data-check');
    });

    it('treats a tab that closes before it reports as a create that may have run: no failure, rows read again', async () => {
      const tab = fakeTab();
      const open = vi.fn(() => tab);
      vi.stubGlobal('open', open);
      await setupClient();
      const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
      renderNewAgent(undefined, queryClient);
      fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'data-check' } });
      fireEvent.click(screen.getByRole('button', { name: 'Create agent' }));
      await waitFor(() => expect(document.getElementById('adk-new-agent-opening')).toBeTruthy());
      tab.closed = true;

      expect((await screen.findByRole('alert', {}, { timeout: 3000 })).textContent).toContain(
        'The new tab closed before data-check finished. Check the agent list: it may have been created.',
      );
      expect(screen.queryByText(/Couldn.t create/)).toBeNull();
      expect(screen.queryByTestId('agent-overview')).toBeNull();
      expect(invalidate).toHaveBeenCalledWith({ queryKey: ['hub', 'agents', 'data-check', 'panels'] });
      expect((screen.getByLabelText('Name') as HTMLInputElement).disabled).toBe(false);
    });

    it('does nothing for a report that comes after the page went away, and drops a Google link it carried', async () => {
      const assign = vi.fn();
      vi.stubGlobal('location', { ...window.location, assign });
      const open = vi.fn(() => fakeTab());
      await clickCreate(open, 'pine');
      await waitFor(() => expect(document.getElementById('adk-new-agent-opening')).toBeTruthy());
      const key = keyOf(open);
      cleanup();

      reportTo({ key }, { opened: false, text: 'continue', stale: false, created: true, google: 'https://accounts.google.com/o/oauth2/v2/auth?state=s1' });
      expect(assign).not.toHaveBeenCalled();
      expect(localStorage.getItem(`acc-action-tab-report:${key}`)).toBeNull();
    });

    it('runs the create here as before when the browser blocks the tab, with no error', async () => {
      const open = vi.fn(() => null);
      const runAgentAction = await clickCreate(open);

      await waitFor(() => expect(runAgentAction).toHaveBeenCalledTimes(1));
      await waitFor(() => expect(screen.getByTestId('where').textContent).toContain('/agents/data-check'));
      expect(screen.queryByRole('alert')).toBeNull();
      expect(Object.keys(localStorage).filter((k) => k.startsWith('acc-action-tab'))).toEqual([]);
    });
  });

  it('Team agent creates nothing, shows the exact prompt with Copy, and turns main button into Copy prompt', async () => {
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const { runAgentAction } = await setupClient();
    renderNewAgent();

    fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'data-check' } });
    fireEvent.click(screen.getByRole('radio', { name: /Team agent/ }));

    const expectedPrompt = 'Use the agents-cli-substrate skill to create a team agent named data-check (template adk).';
    expect(screen.getByText(expectedPrompt)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Create agent' })).toBeNull();

    const copyBtn = screen.getByRole('button', { name: 'Copy prompt' });
    fireEvent.click(copyBtn);
    expect(writeText).toHaveBeenCalledWith(expectedPrompt);
    expect(runAgentAction).not.toHaveBeenCalled();
  });

  it('shows blocked state before Google when Google access is not configured, and still allows None', async () => {
    await setupClient({
      data: {
        ...BASE_DATA,
        grant: {
          configured: false,
          granted: false,
          email: 'dev@example.com',
          granted_at: null,
          presets: [],
          scopes: [],
          broken_reason: null,
          broken_at: null,
          not_configured_reason: 'Google access is not configured on this fleet.',
        },
      },
    });
    renderNewAgent();

    fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'pine' } });
    fireEvent.click(screen.getByRole('radio', { name: /^You/ }));

    expect(screen.getByText(/Google access is not configured on this fleet/)).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Create agent' }) as HTMLButtonElement).disabled).toBe(true);

    // Switching back to None allows creation.
    fireEvent.click(screen.getByRole('radio', { name: /None/ }));
    expect((screen.getByRole('button', { name: 'Create agent' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('shows the CLI command for You on local ACC', async () => {
    await setupClient({ host: 'local' });
    renderNewAgent();

    fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'pine' } });
    fireEvent.click(screen.getByRole('radio', { name: /^You/ }));

    expect(document.querySelector('#adk-new-agent-you-card code')?.textContent).toBe('agents-cli substrate google-access grant --agent pine');
    expect(document.getElementById('adk-new-agent-ga-storage')).toBeNull();
  });

  it('opens over Templates from a row, on the row’s template, and the page stays', async () => {
    await setupClient({ data: { ...BASE_DATA, templates: [...BASE_DATA.templates].reverse() } });
    renderNewAgent(`${ROUTES.DEV_TOOLS_ADK_ENTRY}/substrate/builder?page=templates`);
    const row = await screen.findByRole('button', { name: 'New agent: adk' });
    const before = screen.getByTestId('where').textContent;
    fireEvent.click(row);
    await screen.findByText('Budget $5.00 a day');
    expect(document.getElementById('adk-new-agent-template')?.textContent).toContain('adk');
    expect(screen.getByTestId('where').textContent).toBe(before);
    expect(screen.getByTestId('where').textContent).not.toContain(ROUTES.DEV_TOOLS_ADK_NEW_AGENT);
  });

  it('opens over the Builder entry from its header, never another page, and Escape leaves the entry as it was', async () => {
    await setupClient();
    renderNewAgent(ENTRY);
    const primary = await screen.findByRole('button', { name: 'New agent' });
    const before = screen.getByTestId('where').textContent;
    fireEvent.click(primary);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('New agent in acli-substrate')).toBeTruthy();
    expect(await within(dialog).findByText('Budget $5.00 a day')).toBeTruthy();
    expect(screen.getByTestId('where').textContent).toBe(before);
    // The page behind is the entry, still mounted under the modal.
    expect(document.getElementById('adk-extension-entry')).toBeTruthy();

    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    await waitFor(() => expect(document.getElementById('adk-new-agent-dialog')).toBeNull());
    expect(screen.getByTestId('where').textContent).toBe(before);
    expect(document.getElementById('adk-extension-entry')).toBeTruthy();
  });

  it('the /new-agent address goes to the fleet’s Builder entry with the modal open, its template picked', async () => {
    await setupClient();
    renderNewAgent(`${ROUTES.DEV_TOOLS_ADK_NEW_AGENT}?fleet=${encodeURIComponent(FLEET)}&target=substrate&template=claude-code`);
    await screen.findByText('Budget $5.00 a day');
    const where = screen.getByTestId('where').textContent!;
    expect(where).toContain(`${ROUTES.DEV_TOOLS_ADK_ENTRY}/substrate/builder`);
    expect(where).not.toContain(ROUTES.DEV_TOOLS_ADK_NEW_AGENT);
    expect(where).not.toContain('template=');
    expect(document.getElementById('adk-new-agent-template')?.textContent).toContain('claude-code');
    expect(document.getElementById('adk-extension-entry')).toBeTruthy();
  });

  it('omits runtime when the fleet has only one runtime', async () => {
    const { runAgentAction } = await setupClient({
      data: { ...BASE_DATA, runtimes: [{ id: 'microvm', label: 'microVM' }] },
    });
    renderNewAgent();

    fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'data-check' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create agent' }));

    await waitFor(() =>
      expect(runAgentAction).toHaveBeenCalledWith(
        'acli-substrate',
        'new-agent',
        { name: 'data-check', template: 'adk' },
        { target: 'substrate', fleet: FLEET },
        undefined,
        { confirmed: false },
      ),
    );
    await waitFor(() => expect(screen.getByTestId('where').textContent).toContain('/agents/data-check'));
    expect(screen.getByTestId('where').textContent).toContain('/agents/data-check');
  });

  it('navigates to agent Identity page with the error notice when creation succeeded but Google access failed', async () => {
    const postCreateErr = new HubError(
      'created pine; Google access was not set: invalid_grant; use Google access on its Identity page',
      409,
      'conflict',
      {
        result: {
          schema: 'agent-action-result/v1',
          agent: 'acli-substrate',
          extension: 'substrate',
          action: 'new-agent',
          outcome: 'conflict',
          message: 'created pine; Google access was not set: invalid_grant; use Google access on its Identity page',
        },
      },
    );
    let pineCreated = false;
    const runAgentAction = vi.fn(async () => {
      pineCreated = true;
      throw postCreateErr;
    });
    await setupClient({
      listAgents: async () => ({
        schema: 'agents-list/v1',
        rows: pineCreated
          ? [FLEET_ROW, { ...FLEET_ROW, agent: 'pine', kind: 'actor', state: 'awake' }]
          : [FLEET_ROW],
      }),
      runAgentAction,
    });
    renderNewAgent();

    fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'pine' } });
    fireEvent.click(screen.getByRole('radio', { name: /^You/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Create agent' }));

    await waitFor(() => expect(screen.getByTestId('where').textContent).toContain('/agents/pine'));
    expect(screen.getByTestId('where').textContent).toContain('/ext/substrate/identity');
    expect(await screen.findByText(/created pine; Google access was not set: invalid_grant/)).toBeTruthy();
  });

  it('disables Copy prompt when name has a problem and handles transient Google access read error', async () => {
    await setupClient({
      data: {
        ...BASE_DATA,
        grant: {
          ...BASE_DATA.grant,
          configured: false,
          granted: false,
          unreadable_reason: "Couldn't read Google access; try again.",
        },
      },
    });
    renderNewAgent();

    fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'task-bad' } });
    fireEvent.click(screen.getByRole('radio', { name: /Team agent/ }));
    expect((screen.getByRole('button', { name: 'Copy prompt' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("Enter a valid agent name")).toBeTruthy();

    fireEvent.click(screen.getByRole('radio', { name: /^You/ }));
    expect(screen.getByText("Couldn't read Google access; try again.")).toBeTruthy();
    expect(screen.queryByText(/not configured/)).toBeNull();
    expect((screen.getByRole('button', { name: 'Create agent' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('draws the action’s own fields in the same modal when the fleet serves no form, picks as filled boxes', async () => {
    await setupClient({ data: null });
    renderNewAgent();

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('New agent in acli-substrate')).toBeTruthy();
    const name = await waitFor(() => {
      const el = document.getElementById('adk-new-agent-param-name') as HTMLInputElement | null;
      if (!el) throw new Error('no name field yet');
      return el;
    });
    const template = document.getElementById('adk-new-agent-param-template')!;
    // A pick is the filled box with its label inside, never a native select or a label outside it.
    expect(dialog.querySelector('select')).toBeNull();
    expect(template.getAttribute('aria-haspopup')).toBeTruthy();
    expect(template.textContent).toContain('Choose one');
    const create = screen.getByRole('button', { name: 'Create agent' }) as HTMLButtonElement;
    expect(create.disabled).toBe(true);

    fireEvent.change(name, { target: { value: 'pine' } });
    fireEvent.click(template);
    fireEvent.click(
      await waitFor(() => {
        const el = document.getElementById('adk-new-agent-param-template-option-adk');
        if (!el) throw new Error('no adk option yet');
        return el;
      }),
    );
    expect(create.disabled).toBe(false);
  });

  it('shows loading and never shows the empty state while agents, panel, or fallback actions are pending', async () => {
    clearAgentsListCache();
    await setupClient({ listAgents: () => new Promise(() => {}) });
    renderNewAgent();
    await waitFor(() => expect(document.getElementById('adk-new-agent-loading')).toBeTruthy());
    expect(screen.getByRole('status', { name: ACC_NEW_AGENT_LOADING })).toBeTruthy();
    expect(document.getElementById('adk-new-agent-empty')).toBeNull();
    expect(screen.queryByText(ACC_NEW_AGENT_LOAD_FAILED)).toBeNull();

    cleanup();
    clearAgentsListCache();
    const { client: panelPendingClient } = await setupClient();
    panelPendingClient.getAgentPanel = () => new Promise(() => {});
    renderNewAgent();
    // The modal opens at once over the entry and says it is reading the fleet's form.
    await waitFor(() => expect(document.querySelector('#adk-new-agent-dialog #adk-new-agent-loading')).toBeTruthy());
    expect(document.getElementById('adk-new-agent-empty')).toBeNull();
    expect((screen.getByRole('button', { name: 'Create agent' }) as HTMLButtonElement).disabled).toBe(true);

    cleanup();
    clearAgentsListCache();
    const { client: actionsPendingClient } = await setupClient({ data: null });
    actionsPendingClient.listAgentActions = () => new Promise(() => {});
    renderNewAgent();
    // The address hands over to the entry, which opens the modal once the fleet's actions are in.
    await waitFor(() => expect(screen.getByTestId('where').textContent).toContain(`${ROUTES.DEV_TOOLS_ADK_ENTRY}/substrate/builder`));
    expect(document.getElementById('adk-new-agent-dialog')).toBeNull();
    expect(document.getElementById('adk-new-agent-empty')).toBeNull();
  });

  it('shows Workspace storage only for optional volume templates, locks Runtime to gVisor on volume, and resets when switching templates', async () => {
    const runAgentAction = vi.fn(async () => ({
      schema: 'agent-action-result/v1' as const,
      agent: 'acli-substrate',
      extension: 'substrate',
      action: 'new-agent',
      outcome: 'ok' as const,
      message: 'created vol-agent',
    }));
    vi.stubGlobal('open', vi.fn(() => null));
    await setupClient({
      runAgentAction,
      data: {
        ...BASE_DATA,
        templates: [
          { name: 'adk', label: 'ADK', sandboxes: ['microvm', 'gvisor'], workspace: 'optional', volume_size: '10Gi' },
          { name: 'claude-code', label: 'Claude Code', sandboxes: ['microvm', 'gvisor'] },
        ],
      },
    });
    renderNewAgent();

    await screen.findByLabelText('Name');
    const wsSelect = document.getElementById('adk-new-agent-workspace') as HTMLButtonElement | null;
    expect(wsSelect).toBeTruthy();
    expect(wsSelect!.textContent).toContain('Snapshot');
    const runtimeSelect = document.getElementById('adk-new-agent-runtime') as HTMLButtonElement;
    expect(runtimeSelect.disabled).toBe(false);
    expect(runtimeSelect.textContent).toContain('microVM');
    expect(document.getElementById('adk-new-agent-workspace-help')).toBeNull();

    // Pick Persistent volume -> locks Runtime to gVisor and shows help note.
    fireEvent.click(wsSelect!);
    fireEvent.click(
      await waitFor(() => {
        const el = document.getElementById('adk-new-agent-workspace-option-volume_3a_10Gi');
        if (!el) throw new Error('no volume option yet');
        return el;
      }),
    );
    expect(runtimeSelect.disabled).toBe(true);
    expect(runtimeSelect.textContent).toContain('gVisor');
    expect(document.getElementById('adk-new-agent-workspace-help')?.textContent).toContain('gVisor');

    // Submit with single-size volume selected -> sends workspace: 'volume' without volume_size, and runtime: 'gvisor'.
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'vol-agent' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create agent' }));
    await waitFor(() =>
      expect(runAgentAction).toHaveBeenCalledWith(
        'acli-substrate',
        'new-agent',
        { name: 'vol-agent', template: 'adk', runtime: 'gvisor', workspace: 'volume' },
        { target: 'substrate', fleet: FLEET },
        undefined,
        { confirmed: false },
      ),
    );
  });

  it('lists all volume_sizes presets in the single Workspace storage dropdown, sends chosen volume_size, and resets when switching templates', async () => {
    const runAgentAction = vi.fn(async () => ({
      schema: 'agent-action-result/v1' as const,
      agent: 'acli-substrate',
      extension: 'substrate',
      action: 'new-agent',
      outcome: 'ok' as const,
      message: 'created vol-50',
    }));
    vi.stubGlobal('open', vi.fn(() => null));
    await setupClient({
      runAgentAction,
      data: {
        ...BASE_DATA,
        templates: [
          {
            name: 'adk',
            label: 'ADK',
            sandboxes: ['microvm', 'gvisor'],
            workspace: 'optional',
            volume_size: '10Gi',
            volume_sizes: ['10Gi', '50Gi', '100Gi'],
          },
          {
            name: 'claude-code',
            label: 'Claude Code',
            sandboxes: ['microvm', 'gvisor'],
            workspace: 'optional',
            volume_size: '10Gi',
            volume_sizes: ['10Gi'],
          },
        ],
      },
    });
    renderNewAgent();

    await screen.findByLabelText('Name');
    const wsSelect = document.getElementById('adk-new-agent-workspace') as HTMLButtonElement;
    fireEvent.click(wsSelect);
    const opt10 = await waitFor(() => {
      const el = document.getElementById('adk-new-agent-workspace-option-volume_3a_10Gi');
      if (!el) throw new Error('no 10Gi option yet');
      return el;
    });
    const opt50 = document.getElementById('adk-new-agent-workspace-option-volume_3a_50Gi');
    const opt100 = document.getElementById('adk-new-agent-workspace-option-volume_3a_100Gi');
    expect(opt10.textContent).toContain('Persistent volume (10Gi)');
    expect(opt50?.textContent).toContain('Persistent volume (50Gi)');
    expect(opt100?.textContent).toContain('Persistent volume (100Gi)');

    fireEvent.click(opt50!);
    const runtimeSelect = document.getElementById('adk-new-agent-runtime') as HTMLButtonElement;
    expect(runtimeSelect.disabled).toBe(true);
    expect(runtimeSelect.textContent).toContain('gVisor');

    // Switching to claude-code (which only offers 10Gi) resets workspace to Snapshot and unlocks Runtime.
    fireEvent.click(document.getElementById('adk-new-agent-template')!);
    fireEvent.click(
      await waitFor(() => {
        const el = document.getElementById('adk-new-agent-template-option-claude-code');
        if (!el) throw new Error('no claude-code option yet');
        return el;
      }),
    );
    expect((document.getElementById('adk-new-agent-workspace') as HTMLButtonElement).textContent).toContain('Snapshot');
    expect(runtimeSelect.disabled).toBe(false);

    // Switch back to adk, pick 50Gi, and submit.
    fireEvent.click(document.getElementById('adk-new-agent-template')!);
    fireEvent.click(
      await waitFor(() => {
        const el = document.getElementById('adk-new-agent-template-option-adk');
        if (!el) throw new Error('no adk option yet');
        return el;
      }),
    );
    fireEvent.click(document.getElementById('adk-new-agent-workspace')!);
    fireEvent.click(
      await waitFor(() => {
        const el = document.getElementById('adk-new-agent-workspace-option-volume_3a_50Gi');
        if (!el) throw new Error('no 50Gi option yet');
        return el;
      }),
    );
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'vol-50' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create agent' }));
    await waitFor(() =>
      expect(runAgentAction).toHaveBeenCalledWith(
        'acli-substrate',
        'new-agent',
        { name: 'vol-50', template: 'adk', runtime: 'gvisor', workspace: 'volume', volume_size: '50Gi' },
        { target: 'substrate', fleet: FLEET },
        undefined,
        { confirmed: false },
      ),
    );
  });

  it('hides Workspace storage and resets to snapshot when switching away from an optional volume template', async () => {
    const runAgentAction = vi.fn(async () => ({
      schema: 'agent-action-result/v1' as const,
      agent: 'acli-substrate',
      extension: 'substrate',
      action: 'new-agent',
      outcome: 'ok' as const,
      message: 'created snap-agent',
    }));
    vi.stubGlobal('open', vi.fn(() => null));
    await setupClient({
      runAgentAction,
      data: {
        ...BASE_DATA,
        templates: [
          { name: 'adk', label: 'ADK', sandboxes: ['microvm', 'gvisor'], workspace: 'optional', volume_size: '10Gi' },
          { name: 'claude-code', label: 'Claude Code', sandboxes: ['microvm', 'gvisor'] },
        ],
      },
    });
    renderNewAgent();

    await screen.findByLabelText('Name');
    const wsSelect = document.getElementById('adk-new-agent-workspace') as HTMLButtonElement;
    fireEvent.click(wsSelect);
    fireEvent.click(
      await waitFor(() => {
        const el = document.getElementById('adk-new-agent-workspace-option-volume_3a_10Gi');
        if (!el) throw new Error('no volume option yet');
        return el;
      }),
    );
    expect((document.getElementById('adk-new-agent-runtime') as HTMLButtonElement).disabled).toBe(true);

    // Switch template to claude-code (no optional workspace) -> hides Workspace storage and unlocks Runtime.
    fireEvent.click(document.getElementById('adk-new-agent-template')!);
    fireEvent.click(
      await waitFor(() => {
        const el = document.getElementById('adk-new-agent-template-option-claude-code');
        if (!el) throw new Error('no claude-code option yet');
        return el;
      }),
    );
    expect(document.getElementById('adk-new-agent-workspace')).toBeNull();
    const runtimeSelect = document.getElementById('adk-new-agent-runtime') as HTMLButtonElement;
    expect(runtimeSelect.disabled).toBe(false);
    expect(runtimeSelect.textContent).toContain('microVM');

    // Submit omits workspace param.
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'snap-agent' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create agent' }));
    await waitFor(() =>
      expect(runAgentAction).toHaveBeenCalledWith(
        'acli-substrate',
        'new-agent',
        { name: 'snap-agent', template: 'claude-code', runtime: 'microvm' },
        { target: 'substrate', fleet: FLEET },
        undefined,
        { confirmed: false },
      ),
    );
  });
});
