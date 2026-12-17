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

// Home's Builder tab (the overview that `GenerativeHome` drew, now the Builder view of the one Home
// shell): header, loading/extension states, Needs attention merge, All agents navigation, unlisted rows, and
// removal of Home compose/chat/?q=.
import React, { useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { UnifiedHome } from '../UnifiedHome.tsx';
import { createFakeHubClient } from '../../../hub/testing/createFakeHubClient.ts';
import { fixtureSession } from '../../../hub/fixtureSeed.ts';
import { clearAgentsListCache, type AgentRow, type AgentsList } from '../../../hub/index.ts';
import {
  ACC_HV2_STATUS_UNLISTED,
  ACC_ONB_PRODUCT,
  ADK_HOME_LOADING_MORE,
  ADK_HOME_LOADING_MORE_FAILED,
} from '../../../copy.ts';

import { PlatformQueryProvider, type HubClient } from '../../../platform/query/index.ts';

let testHubClient: HubClient | undefined;
const HOME = '/';
const at = { path: '', search: '' };
const Where = () => {
  const l = useLocation();
  useEffect(() => {
    Object.assign(at, { path: l.pathname, search: l.search });
  }, [l]);
  return null;
};
const tree = (search = '?view=agents') => (
  <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={[`${HOME}${search}`]}>
      <Routes>
        <Route path={HOME} element={<UnifiedHome />} />
        <Route path="*" element={<p>elsewhere</p>} />
      </Routes>
      <Where />
    </MemoryRouter>
  </PlatformQueryProvider>
);
const renderHome = (search = '?view=agents') => render(tree(search));
const homeReady = () => waitFor(() => expect(document.getElementById('adk-home-sections')).toBeTruthy());
/** The Agents table mounts once its section is near the viewport (at once in jsdom, which has no IntersectionObserver). */
const tableReady = () => waitFor(() => expect(document.getElementById('acc-home-all-table')).toBeTruthy());

beforeEach(() => {
  window.sessionStorage.clear();
  clearAgentsListCache();
  testHubClient = createFakeHubClient({
      transport: 'http',
      listAgents: async () => ({
        schema: 'agents-list/v1',
        rows: [{ agent: 'billing_assistant', target: 'local', where: 'agents/billing_assistant', state: 'linked', state_kind: 'local', you_can: ['view'], stage: 'Dev' }],
        notes: [],
      }),
    });
});

afterEach(() => {
  window.sessionStorage.clear();
  clearAgentsListCache();
  testHubClient = undefined;
  cleanup();
});

describe('Home: the canvas', () => {
  it('opens on the All agents view header and overview sections; no Reset, no floating chat, no global modules or Needs attention (C1)', async () => {
    renderHome();
    expect(screen.getByRole('heading', { level: 1, name: ACC_ONB_PRODUCT })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'All agents' }).getAttribute('aria-selected')).toBe('true');
    await homeReady();
    await tableReady();
    // Global modules and Needs attention are gone from Home; Key metrics lives inside Fleet overview.
    expect(document.getElementById('adk-home-global-modules')).toBeNull();
    expect(document.getElementById('acc-home-attention')).toBeNull();
    expect(document.getElementById('acc-attention-table')).toBeNull();
    expect(document.getElementById('acc-home-all-table')).toBeTruthy();
    // Every view's sections sit directly on Home's main canvas below the tabs; no wave band or nested ground on Agents.
    expect(document.getElementById('acc-home-view-band')).toBeNull();
    expect(document.querySelector('[data-acc-wave-band], [data-acc-wave-ground]')).toBeNull();
    expect(document.getElementById('adk-home')?.contains(document.getElementById('acc-home-group-agents'))).toBe(true);
    expect(document.getElementById('acc-home-group-agents')?.contains(document.getElementById('acc-home-all-table'))).toBe(true);
    expect(document.getElementById('adk-home-view')).toBeNull();
    expect(document.getElementById('adk-home-chat')).toBeNull();
    expect(document.getElementById('adk-home-reset')).toBeNull();
    expect(document.getElementById('adk-home-prompt')).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Needs attention' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Fleet matrix' })).toBeNull();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
  });

  it('ignores ?q= and renders the overview without compose controls (C1)', async () => {
    renderHome('?view=agents&q=Why+is+inventory_agent+failing');
    await homeReady();
    expect(document.getElementById('adk-home-view')).toBeNull();
    expect(document.getElementById('adk-home-chat')).toBeNull();
    expect(document.getElementById('adk-home-reset')).toBeNull();
    expect(document.getElementById('adk-home-prompt')).toBeNull();
  });

  it("shows the agents it has, with a small hint while the extensions' agents are on their way", async () => {
    // Every full read the page starts waits here (the unregistered read can start a second one), and all of them answer.
    const pending: ((list: AgentsList) => void)[] = [];
    const resolveFull = (list: AgentsList) => pending.splice(0).forEach((r) => r(list));
    const coreRows: AgentRow[] = [{ agent: 'billing_assistant', target: 'local', where: 'agents/billing_assistant', state: 'linked', state_kind: 'local', you_can: ['view'], stage: 'Dev' }];
    testHubClient = createFakeHubClient({
        transport: 'http',
        listAgents: (query) => {
          // Unregistered and lifecycle reads answer at once: this case holds only the extensions' agents.
          if (query && !(query instanceof AbortSignal) && (query.unlisted || query.lifecycle)) return Promise.resolve({ schema: 'agents-list/v1', rows: [], notes: [] });
          if (query && !(query instanceof AbortSignal)) query.onRows?.(coreRows, { source: 'local', status: 'ok', notes: [] });
          return new Promise<AgentsList>((r) => {
            pending.push(r);
          });
        },
      });
    renderHome();
    await homeReady();
    expect(screen.getByRole('status', { name: ADK_HOME_LOADING_MORE })).toBeTruthy();
    resolveFull({ schema: 'agents-list/v1', rows: coreRows, notes: [] });
    await waitFor(() => expect(screen.queryByRole('status', { name: ADK_HOME_LOADING_MORE })).toBeNull());
  });

  it('says when some agents did not load, and keeps the ones it has', async () => {
    testHubClient = createFakeHubClient({
        transport: 'http',
        listAgents: async (query) => {
          if (query && !(query instanceof AbortSignal)) {
            query.onRows?.([{ agent: 'billing_assistant', target: 'local', where: 'agents/billing_assistant', state: 'linked', state_kind: 'local', you_can: ['view'], stage: 'Dev' }], { source: 'local', status: 'ok', notes: [] });
          }
          await Promise.resolve();
          throw new Error('extensions timeout');
        },
      });
    renderHome();
    await homeReady();
    await waitFor(() => expect(screen.getByRole('status', { name: ADK_HOME_LOADING_MORE_FAILED })).toBeTruthy());
  });

  it('an agent row opens the agent', async () => {
    renderHome();
    await homeReady();
    await tableReady();
    fireEvent.click(document.getElementById('acc-home-all-table-row-billing_assistant')!);
    await waitFor(() => expect(at.path).toBe('/agents/billing_assistant'));
  });

  it('with no agents, shows the BuildHomeEmpty agents scene and CLI slot with no Add agent button (B6)', async () => {
    testHubClient = createFakeHubClient({
        transport: 'http',
        listAgents: async () => ({ schema: 'agents-list/v1', rows: [], notes: [] }),
      });
    renderHome();
    await homeReady();
    await waitFor(() => expect(document.getElementById('acc-build-home-empty')).toBeTruthy());
    const empty = document.getElementById('acc-build-home-empty');
    expect(empty).toBeTruthy();
    expect(empty?.querySelector('[data-acc-scene="agents"]')).toBeTruthy();
    expect(empty?.textContent).toContain('agents-cli create my_agent');
    expect(document.getElementById('acc-home-agents-band')).toBeNull();
    expect(screen.queryByRole('button', { name: /add agent/i })).toBeNull();
  });
});

describe('Home: unlisted services (#116, #1966)', () => {
  it('renders unlisted services directly in the Agents table with Unregistered status, no toggle, and no separate unlisted block', async () => {
    const unlistedRows = ['svc-a', 'svc-b', 'svc-c'].map((agent): AgentRow => ({
      agent,
      target: 'cloud_run',
      where: 'acme / us-central1',
      state: 'unlisted',
      state_kind: 'unlisted',
      you_can: ['view'],
      stage: 'Dev',
      url: `projects/acme/locations/us-central1/services/${agent}`,
    }));
    testHubClient = createFakeHubClient({
        transport: 'http',
        listAgents: async () => ({ schema: 'agents-list/v1', rows: unlistedRows, notes: [] }),
      });
    renderHome();
    await homeReady();
    await tableReady();
    expect(document.getElementById('adk-home-unlisted')).toBeNull();
    expect(document.querySelectorAll('[data-unregistered-toggle]')).toHaveLength(0);
    const rows = Array.from(document.querySelectorAll<HTMLElement>('#acc-home-all-table tbody tr'));
    expect(rows.map((r) => r.getAttribute('data-agent'))).toEqual(['svc-a', 'svc-b', 'svc-c']);
    for (const row of rows) {
      const statusCell = row.querySelector<HTMLElement>('[data-col="status"]')!;
      expect(statusCell.getAttribute('data-status')).toBe('unlisted');
      expect(statusCell.querySelector('[data-health-words]')?.textContent).toBe(ACC_HV2_STATUS_UNLISTED);
    }
  });

  // No Show unlisted/unregistered toggle; every agent shows by default, the
  // unregistered ones once their slower read (`?unlisted=1`) is in, with "Loading more agents" while it is out.
  it('lists the unregistered agents with no press, saying Loading more agents while their read is out', async () => {
    let release: () => void = () => {};
    const held = new Promise<void>((r) => {
      release = r;
    });
    const listed: AgentRow = { agent: 'billing_assistant', target: 'local', where: 'agents/billing_assistant', state: 'linked', state_kind: 'local', you_can: ['view'], stage: 'Dev' };
    const stray: AgentRow = { agent: 'svc-a', target: 'cloud_run', where: 'acme / us-central1', state: 'unlisted', state_kind: 'unlisted', you_can: ['view'], stage: 'Dev' };
    testHubClient = createFakeHubClient({
        transport: 'http',
        listAgents: async (query) => {
          if (query && !(query instanceof AbortSignal) && query.unlisted) {
            await held;
            return { schema: 'agents-list/v1', rows: [listed, stray], notes: [] };
          }
          return { schema: 'agents-list/v1', rows: [listed], notes: [] };
        },
      });
    renderHome();
    await homeReady();
    await waitFor(() => expect(screen.getByRole('status', { name: ADK_HOME_LOADING_MORE })).toBeTruthy());
    expect(screen.queryByRole('button', { name: /show unlisted/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /show unregistered/i })).toBeNull();
    expect(document.querySelector('#acc-home-all-table [data-status="unlisted"]')).toBeNull();

    release();
    await waitFor(() => expect(document.getElementById('acc-home-all-table-row-svc-a')).toBeTruthy());
    const words = document.querySelector('#acc-home-all-table-row-svc-a [data-col="status"] [data-health-words]');
    expect(words?.textContent).toBe(ACC_HV2_STATUS_UNLISTED);
    await waitFor(() => expect(screen.queryByRole('status', { name: ADK_HOME_LOADING_MORE })).toBeNull());
  });
});

describe('Home: GCP 403 permission and local ADC failure notes (#473)', () => {
  it('renders 403 permission notes from main agents list and ?unlisted=1 (even with empty unlisted rows)', async () => {
    const gcsNote = 'Cannot read gs://acme-agents-cli in project acme (grant roles/storage.objectViewer).';
    const registryNote = 'Cannot read Agent Registry in acme/us-central1 (grant roles/agentregistry.viewer).';
    testHubClient = createFakeHubClient({
        transport: 'http',
        listAgents: async (query) => {
          if (query && !(query instanceof AbortSignal) && query.unlisted) {
            return { schema: 'agents-list/v1', rows: [], notes: [registryNote] };
          }
          return {
            schema: 'agents-list/v1',
            rows: [{ agent: 'billing_assistant', target: 'local', where: 'agents/billing_assistant', state: 'linked', state_kind: 'local', you_can: ['view'], stage: 'Dev' }],
            notes: [gcsNote],
          };
        },
      });

    renderHome();
    await homeReady();
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('roles/storage.objectViewer');
    await waitFor(() => expect(alert.textContent).toContain('roles/agentregistry.viewer'));
    // Local agents remain visible alongside the inline access notice.
    await waitFor(() => expect(document.getElementById('acc-home-all-table-row-billing_assistant')).toBeTruthy());
  });

  it('surfaces 403 permission notes even when no local agents exist', async () => {
    const registryNote = 'Cannot read Agent Registry in acme/us-central1 (grant roles/agentregistry.viewer).';
    testHubClient = createFakeHubClient({
        transport: 'http',
        listAgents: async (query) => {
          if (query && !(query instanceof AbortSignal) && query.unlisted) {
            return { schema: 'agents-list/v1', rows: [], notes: [registryNote] };
          }
          return { schema: 'agents-list/v1', rows: [], notes: [] };
        },
      });

    renderHome();
    await homeReady();
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('roles/agentregistry.viewer');
  });

  it('collapses repeated per-region 403 notes into one summary per project and role', async () => {
    const regions = ['us-central1', 'us-east1', 'global', 'europe-west1', 'asia-east1'];
    const notes = [
      ...regions.map((r) => `Cannot read Agent Registry in test-project/${r} (grant roles/agentregistry.viewer).`),
      'Cannot list Cloud Run services in project test-project (grant roles/run.viewer).',
    ];
    testHubClient = createFakeHubClient({
      transport: 'http',
      listAgents: async () => ({
        schema: 'agents-list/v1',
        rows: [{ agent: 'billing_assistant', target: 'local', where: 'agents/billing_assistant', state: 'linked', state_kind: 'local', you_can: ['view'], stage: 'Dev' }],
        notes,
      }),
    });

    renderHome();
    await homeReady();
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Cannot read Agent Registry in test-project across 5 regions (grant roles/agentregistry.viewer).');
    expect(alert.textContent).not.toContain('test-project/us-central1');
    expect(alert.textContent).toContain('roles/run.viewer');
  });

  it('collapses repeated 403 permission notes across multiple projects into one concise sentence per role set', async () => {
    const projects = ['test-project', 'my-proj', 'acme-dev', 'demo-proj', 'my-project', 'other-proj'];
    const notes = [
      ...projects.map((p) => `Cannot read Agent Registry in ${p} (grant roles/agentregistry.viewer).`),
      ...projects.map((p) => `Cannot list Cloud Run services in project ${p} (grant roles/run.viewer).`),
    ];
    testHubClient = createFakeHubClient({
      transport: 'http',
      listAgents: async () => ({
        schema: 'agents-list/v1',
        rows: [{ agent: 'billing_assistant', target: 'local', where: 'agents/billing_assistant', state: 'linked', state_kind: 'local', you_can: ['view'], stage: 'Dev' }],
        notes,
      }),
    });

    renderHome();
    await homeReady();
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain(
      'Cannot access 6 projects (test-project, my-proj, and 4 others): grant roles/agentregistry.viewer and roles/run.viewer, or remove inaccessible projects in Manage projects.',
    );
    expect(alert.textContent).not.toContain('demo-proj');
    expect(alert.textContent?.match(/roles\/agentregistry\.viewer/g)).toHaveLength(1);
  });

  it('surfaces expired local ADC credentials and re-auth command on Builder Home', async () => {
    const note = 'Could not refresh your Google Cloud sign-in (RefreshError). If it expired, run `gcloud auth application-default login`.';
    const client = createFakeHubClient({
      transport: 'http',
      getSession: async () => ({
        ...(await fixtureSession()),
        host: 'local',
        signed_in: false,
        credential_source: 'adc_invalid',
        email: undefined,
        catalog_projects: ['acme'],
        notes: [note],
      }),
      listAgents: async () => ({
        schema: 'agents-list/v1',
        rows: [{ agent: 'billing_assistant', target: 'local', where: 'agents/billing_assistant', state: 'linked', state_kind: 'local', you_can: ['view'], stage: 'Dev' }],
        notes: [],
      }),
    });
    testHubClient = client;

    renderHome();
    await homeReady();
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain(note);
    expect(alert.textContent).toContain('gcloud auth application-default login');
  });

  it('passes refresh: true to both /session and /agents when clicking Builder Home Refresh (#2171)', async () => {
    const note = 'Could not refresh your Google Cloud sign-in (RefreshError).';
    const sessionCalls: Array<{ refresh?: boolean } | undefined> = [];
    const agentsCalls: Array<{ refresh?: boolean; unlisted?: boolean }> = [];
    const getSession = vi.fn(async (_signal?: AbortSignal, options?: { refresh?: boolean }) => {
      sessionCalls.push(options);
      const base = await fixtureSession();
      if (options?.refresh) {
        return { ...base, host: 'local' as const, signed_in: true, credential_source: 'adc_user' as const, notes: [] };
      }
      return {
        ...base,
        host: 'local' as const,
        signed_in: false,
        credential_source: 'adc_invalid' as const,
        email: undefined,
        catalog_projects: ['acme'],
        notes: [note],
      };
    });
    const listAgents = vi.fn(async (opts?: { refresh?: boolean; unlisted?: boolean }) => {
      agentsCalls.push({ refresh: opts?.refresh, unlisted: opts?.unlisted });
      return {
        schema: 'agents-list/v1' as const,
        rows: [{ agent: 'billing_assistant', target: 'local' as const, where: 'agents/billing_assistant', state: 'linked', state_kind: 'local' as const, you_can: ['view' as const], stage: 'Dev' as const }],
        notes: opts?.refresh ? [] : [note],
      };
    });
    testHubClient = createFakeHubClient({ transport: 'http', getSession, listAgents });

    renderHome();
    await homeReady();
    await screen.findByRole('alert');
    expect(sessionCalls.some((o) => o?.refresh)).toBe(false);
    expect(agentsCalls.some((o) => o.refresh)).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    expect(sessionCalls.some((o) => o?.refresh === true)).toBe(true);
    expect(agentsCalls.some((o) => !o.unlisted && o.refresh === true)).toBe(true);
  });
});

describe('Home: eval summary read errors', () => {
  afterEach(() => {
    testHubClient = undefined;
  });

  it('shows an inline ErrorState with Refresh above All agents when summarizeEvalRuns fails', async () => {
    let fail = true;
    const summarizeEvalRuns = vi.fn(async () => {
      if (fail) throw new Error('eval summary 503');
      return { schema: 'eval-runs-summary/v1' as const, agents: [], errors: [] };
    });
    const client = createFakeHubClient({
      transport: 'http',
      listAgents: async () => ({
        schema: 'agents-list/v1',
        rows: [{ agent: 'billing_assistant', target: 'local', where: 'agents/billing_assistant', state: 'linked', state_kind: 'local', you_can: ['view'], stage: 'Dev' }],
        notes: [],
      }),
      summarizeEvalRuns,
    });
    testHubClient = client;

    renderHome();
    await homeReady();
    await tableReady();
    const alert = await waitFor(() => {
      const el = document.getElementById('acc-home-all-evals-error');
      expect(el).toBeTruthy();
      return el!;
    });
    expect(alert.getAttribute('role')).toBe('alert');
    expect(alert.getAttribute('data-sdk-variant')).toBe('inline');
    expect(alert.textContent).toContain('eval summary 503');
    expect(document.getElementById('acc-home-all-table-row-billing_assistant')).toBeTruthy();

    fail = false;
    const callsBefore = summarizeEvalRuns.mock.calls.length;
    fireEvent.click(document.getElementById('acc-home-all-evals-error-retry')!);
    await waitFor(() => expect(document.getElementById('acc-home-all-evals-error')).toBeNull());
    expect(summarizeEvalRuns.mock.calls.length).toBeGreaterThan(callsBefore);
  });
});
