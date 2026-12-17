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

/**
 * Eval runs and Datasets read the hub and author nothing: the list is the agent in `?app=` (never another's), Eval runs
 * offers Run eval (which starts `agents-cli eval run` on the hub) but no control makes a dataset, adds a case or
 * deletes a run, an agent with no runs gets Run eval and one with no datasets the synthesize command, and an old
 * `?dataset=`, `?tab=runs`, `?run=` or `?compare=` link lands on the list.
 *
 * ACC can now start eval runs: this guard
 * used to assert that no control starts a run; it now asserts that Run eval exists and authoring controls still don't.
 */
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { HubError } from '../../../hub/index.ts';
import type { AgentRow, EvalDatasetListDoc, EvalRunListDoc, HubClient } from '../../../hub/index.ts';
import { createFakeHubClient } from '../../../hub/testing/index.ts';
import { EvalRunsView } from '../runs/EvalRunsView.tsx';
import { DatasetsView } from '../datasets/DatasetsView.tsx';
import { agentUrl } from '../../../platform/core/__tests__/agentUrl.ts';
import { ADK_DATASETS_EMPTY_TITLE, ADK_PAGE_LOADING, ADK_PAGE_RETRY } from '../../../copy.ts';

import { PlatformQueryProvider } from '../../../platform/query/index.ts';

let testHubClient: HubClient | undefined;
vi.mock('../../../platform/core/runtimeScope.ts', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  listApps: () => Promise.resolve(['billing_assistant', 'support_agent']),
}));

const run = (id: string, agent: string) => ({
  run_id: id,
  kind: 'inference_and_grade',
  state: 'COMPLETED',
  engine: 'agents-cli',
  experiment: `exp-${id}`,
  display_name: `run ${id}`,
  created_at: '2026-09-03T07:11:45Z',
  agent: { name: agent, model: 'gemini-x' },
  dataset: { id: 'smoke', name: 'smoke' },
  metrics: [],
  counts: { total: 2, passed: 1, failed: 1, errored: 0, infra_excluded: 0 },
  usage: {},
  labels: { fingerprint: id },
});

const runList = (agent: string, runs: unknown[]) => ({ schema: 'eval-runs-list/v1', agent, runs, notes: [] }) as EvalRunListDoc;
const datasetList = (agent: string, datasets: unknown[]) => ({ schema: 'eval-dataset-list/v1', agent, datasets, notes: [] }) as EvalDatasetListDoc;

const hub = (over: Partial<HubClient>) => {
  const client = createFakeHubClient({ transport: 'http', ...over } as Partial<HubClient>);
  testHubClient = client;
  return client;
};

const renderAt = (page: 'eval-runs' | 'datasets', search: string) =>
  render(
    <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[agentUrl(`/${page}`, search)]}>{page === 'eval-runs' ? <EvalRunsView /> : <DatasetsView />}</MemoryRouter>
    </PlatformQueryProvider>,
  );

const h1 = () => screen.getByRole('heading', { level: 1 }).textContent;
/** Inline case editing and run deletion stay out of ACC; dataset creation and case capture go through `agents-cli eval dataset`. */
const AUTHORING = /Start from a session|Edit case|Delete run/;

afterEach(() => {
  cleanup();
  testHubClient = undefined;
});

describe('Eval runs', () => {
  it('lists only the agent in ?app=, from the hub, and offers Run eval but no authoring', async () => {
    const listEvalRuns = vi.fn(async (agent: string) => runList(agent, [run(`r-${agent}`, agent)]));
    hub({ listEvalRuns });
    renderAt('eval-runs', 'app=support_agent');
    // All runs: the run is listed at once, its own experiment name as its batch, one click from its in-place batch filter.
    expect(await screen.findByText('run r-support_agent')).toBeTruthy();
    fireEvent.click(document.getElementById('adk-eval-exp-batch-r-support_agent')!);
    expect(await screen.findByRole('heading', { level: 1, name: 'Evaluations' })).toBeTruthy();
    expect(document.getElementById('adk-eval-exp-table-smoke-filter-batch')?.getAttribute('aria-label')).toContain('exp-r-support_agent');
    expect(screen.queryByText('exp-r-billing_assistant')).toBeNull();
    expect(listEvalRuns.mock.calls.every((c) => c[0] === 'support_agent')).toBe(true);
    expect(screen.queryByText(AUTHORING)).toBeNull();
    expect(document.querySelector('[id$="-new"], [id$="-bulk-delete"], [id$="-import-harbor"]')).toBeNull();
  });

  it('offers Run eval in the list header', async () => {
    hub({ listEvalRuns: async (agent: string) => runList(agent, [run(`r-${agent}`, agent)]) });
    renderAt('eval-runs', 'app=support_agent');
    const action = await screen.findByRole('button', { name: 'Run eval' });
    expect(action.id).toBe('adk-eval-run-action');
    await waitFor(() => expect((action as HTMLButtonElement).disabled).toBe(false));
    expect(screen.queryByText(AUTHORING)).toBeNull();
  });

  it('gives an agent with no runs Run eval in the header over the streamlined eval run command, and nothing to author', async () => {
    hub({ listEvalRuns: async (agent: string) => runList(agent, []) });
    renderAt('eval-runs', 'app=billing_assistant');
    const card = await waitFor(() => {
      const el = document.getElementById('adk-eval-exp-empty');
      expect(el).toBeTruthy();
      return el!;
    });
    expect(card.textContent).toContain('agents-cli eval run');
    expect(card.querySelector('ol')).toBeNull();
    const action = (await screen.findByRole('button', { name: 'Run eval' })) as HTMLButtonElement;
    await waitFor(() => expect(action.disabled).toBe(false));
    expect(screen.queryByText(AUTHORING)).toBeNull();
  });

  it('keeps Run eval off, with its reason, for an agent with no repo here', async () => {
    hub({ listEvalRuns: async (agent: string) => runList(agent, []), listAgents: async () => ({ schema: 'agents-list/v1', rows: [], notes: [] }) });
    renderAt('eval-runs', 'app=billing_assistant');
    await waitFor(() => expect(document.getElementById('adk-eval-run-action-why')?.textContent).toContain('repo'));
    expect((screen.getByRole('button', { name: 'Run eval' }) as HTMLButtonElement).disabled).toBe(true);
    expect(document.getElementById('adk-eval-exp-empty')?.textContent).toContain('agents-cli eval run');
  });

  it('names the extension that runs an agent served only by one, such as an AX fleet agent', async () => {
    const fleetRow = { agent: 'billing_assistant', target: 'other', extension: 'ax', extension_label: 'AX', where: 'acli-ax-dev', state: 'Awake', you_can: ['view'], stage: 'Prod' } as AgentRow;
    hub({ listEvalRuns: async (agent: string) => runList(agent, []), listAgents: async () => ({ schema: 'agents-list/v1', rows: [fleetRow], notes: [] }) });
    renderAt('eval-runs', 'app=billing_assistant');
    await waitFor(() => expect(document.getElementById('adk-eval-run-action-why')?.textContent).toContain('AX runs this agent'));
    expect((screen.getByRole('button', { name: 'Run eval' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('keeps the no-repo reason beside a deployed row, and Run eval on beside a local row', async () => {
    const fleetRow = { agent: 'billing_assistant', target: 'other', extension: 'ax', extension_label: 'AX', where: 'acli-ax-dev', state: 'Awake', you_can: ['view'], stage: 'Prod' } as AgentRow;
    const deployed = { ...fleetRow, target: 'cloud_run', extension: undefined, extension_label: undefined } as AgentRow;
    hub({ listEvalRuns: async (agent: string) => runList(agent, []), listAgents: async () => ({ schema: 'agents-list/v1', rows: [fleetRow, deployed], notes: [] }) });
    renderAt('eval-runs', 'app=billing_assistant');
    await waitFor(() => expect(document.getElementById('adk-eval-run-action-why')?.textContent).toContain('repo on this machine. Run agents-cli eval run'));
    cleanup();

    hub({ listEvalRuns: async (agent: string) => runList(agent, []), listAgents: async () => ({ schema: 'agents-list/v1', rows: [fleetRow, { ...fleetRow, target: 'local', extension: undefined, extension_label: undefined } as AgentRow], notes: [] }) });
    renderAt('eval-runs', 'app=billing_assistant');
    const action = (await screen.findByRole('button', { name: 'Run eval' })) as HTMLButtonElement;
    await waitFor(() => expect(action.disabled).toBe(false));
  });

  it.each(['tab=runs', 'run=adkweb:billing_assistant/r1', 'compare=adkweb:billing_assistant/r1,adkweb:billing_assistant/r2', 'tab=experiments'])('opens an old ?%s link on All runs', async (extra) => {
    hub({ listEvalRuns: async (agent: string) => runList(agent, [run('r1', agent)]) });
    renderAt('eval-runs', `app=billing_assistant&${extra}`);
    expect(await screen.findByText('run r1')).toBeTruthy();
    expect(h1()).toBe('Evaluations');
  });
});

describe('Datasets', () => {
  it('lists the hub datasets of the agent read only', async () => {
    const listEvalDatasets = vi.fn(async (agent: string) =>
      datasetList(agent, [
        { id: 'smoke', name: 'smoke', format: 'agents-cli', path: 'tests/eval/datasets/smoke.json', version: 'a'.repeat(12), case_count: 10, description: 'Starter cases', tags: [], updated_at: '2026-09-03T07:11:45Z' },
        { id: 'refunds', name: 'refunds', format: 'adk-evalset', path: 'refunds.evalset.json', version: 'b'.repeat(12), case_count: 3, tags: ['billing'] },
      ]),
    );
    hub({ listEvalDatasets });
    renderAt('datasets', 'app=billing_assistant');
    expect(await screen.findByText('smoke')).toBeTruthy();
    expect(screen.getByText('refunds')).toBeTruthy();
    expect(screen.getByText('Starter cases')).toBeTruthy();
    expect(screen.getByText('adk-evalset')).toBeTruthy();
    expect(listEvalDatasets).toHaveBeenCalledWith('billing_assistant', expect.any(AbortSignal));
    expect(document.getElementById('adk-datasets-list-card')?.className).toContain('bg-ui-surface-bright');
    expect(screen.queryByText(AUTHORING)).toBeNull();
    expect(screen.queryByRole('button', { name: /open smoke/i })).toBeNull();
  });

  it('lands an old ?dataset= link on the list', async () => {
    hub({ listEvalDatasets: async (agent: string) => datasetList(agent, [{ id: 'smoke', name: 'smoke', format: 'agents-cli', path: 'p', version: 'a'.repeat(12), case_count: 1, tags: [] }]) });
    renderAt('datasets', 'app=billing_assistant&dataset=folder:billing_assistant/smoke&case=c1');
    expect(await screen.findByText('smoke')).toBeTruthy();
    expect(h1()).toBe('Datasets');
  });

  it('shows the streamlined dataset list command inside the empty state, with no separate cards and nothing to add a dataset, when the agent has none', async () => {
    hub({ listEvalDatasets: async (agent: string) => datasetList(agent, []) });
    renderAt('datasets', 'app=billing_assistant');
    const card = await waitFor(() => {
      const el = document.getElementById('adk-datasets-list-empty');
      expect(el).toBeTruthy();
      return el!;
    });
    expect(card.textContent).toContain('agents-cli eval dataset list');
    expect(card.querySelector('ol')).toBeNull();
    expect(screen.queryByText(AUTHORING)).toBeNull();
  });

  it('shows loading and never the empty state while listEvalDatasets is pending', async () => {
    let release: (doc: EvalDatasetListDoc) => void = () => {};
    hub({ listEvalDatasets: () => new Promise<EvalDatasetListDoc>((r) => (release = r)) });
    renderAt('datasets', 'app=billing_assistant');

    await waitFor(() =>
      expect(document.querySelector('[data-async-surface="adk-datasets-list"][data-async-state="loading"]')).toBeTruthy(),
    );
    expect(document.getElementById('adk-datasets-loading')).toBeTruthy();
    expect(screen.getByText(ADK_PAGE_LOADING)).toBeTruthy();
    expect(document.querySelector('[data-acc-empty]')).toBeNull();
    expect(document.getElementById('adk-datasets-list-empty')).toBeNull();
    expect(screen.queryByText(ADK_DATASETS_EMPTY_TITLE)).toBeNull();

    release(datasetList('billing_assistant', []));
    expect(await screen.findByText(ADK_DATASETS_EMPTY_TITLE)).toBeTruthy();
    expect(document.getElementById('adk-datasets-list-empty')).toBeTruthy();
  });

  it('says so, with a retry, when the hub cannot list them', async () => {
    hub({ listEvalDatasets: async () => Promise.reject(new HubError('command failed', 502, 'command_failed')) });
    renderAt('datasets', 'app=billing_assistant');
    expect(await screen.findByText(/Couldn’t read this agent’s datasets/)).toBeTruthy();
    expect(screen.getByRole('button', { name: ADK_PAGE_RETRY })).toBeTruthy();
  });
});
