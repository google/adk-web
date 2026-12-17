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
 * The Eval runs page while its runs are read, and when the read finds none: loading shows the page's skeleton only, with
 * no words on screen (no "loading your agents" or similar text); the first-eval card
 * (the `agents-cli eval` commands) is for a finished, empty read of an agent that can run evals; an agent known only
 * from eval results says nothing was found in its results location. The list is read once per load.
 */
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { EvalRunsView } from '../EvalRunsView.tsx';
import type { AgentRow, EvalRunListDoc, HubClient } from '../../../../hub/index.ts';
import { createFakeHubClient } from '../../../../hub/testing/createFakeHubClient.ts';
import { agentUrl } from '../../../../platform/core/__tests__/agentUrl.ts';

import { PlatformQueryProvider } from '../../../../platform/query/index.ts';

let testHubClient: HubClient | undefined;
vi.mock('../../../../platform/core/runtimeScope.ts', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  listApps: () => Promise.resolve(['local_agent']),
}));

const EMPTY = { schema: 'eval-runs-list/v1', agent: 'x', runs: [], notes: [] } as EvalRunListDoc;
const NONE_EVALS: AgentRow = { agent: 'coder_agent', env: 'dev', target: 'none', where: 'acme-dev', state: 'Eval results only', you_can: ['view'], stage: 'Build', has_evals: true, has_traces: false };

function hub(list: () => Promise<EvalRunListDoc>, rows: AgentRow[] = [], agents: Promise<unknown> = Promise.resolve()) {
  const listEvalRuns = vi.fn(list);
  testHubClient = createFakeHubClient({ transport: 'http', listEvalRuns, listAgents: async () => (await agents, { schema: 'agents-list/v1', rows, notes: [] }) } as Partial<HubClient>);
  return listEvalRuns;
}

const renderAt = (search: string) =>
  render(
    <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[agentUrl('/eval-runs', search)]}>
        <EvalRunsView />
      </MemoryRouter>
    </PlatformQueryProvider>,
  );

afterEach(() => {
  cleanup();
  testHubClient = undefined;
});

describe('Eval runs while the runs are read', () => {
  it('shows the skeleton with no words, never the first-eval card', async () => {
    hub(() => new Promise(() => {}), [NONE_EVALS]);
    for (const app of ['local_agent', 'coder_agent']) {
      renderAt(`app=${app}`);
      await waitFor(() => expect(document.querySelector('[data-page-loading]')).toBeTruthy());
      expect(document.querySelector('[data-table-skeleton]')).toBeTruthy();
      expect(screen.queryByText(/Reading eval runs/)).toBeNull();
      expect(document.querySelector('[data-async-state="loading"]')).toBeTruthy();
      expect(document.querySelector('[data-acc-empty]')).toBeNull();
      expect(screen.queryByText('Run your first evaluation')).toBeNull();
      expect(document.getElementById('adk-eval-exp-empty')).toBeNull();
      cleanup();
    }
  });
});

describe('Eval runs after an empty read', () => {
  it('shows the streamlined agents-cli eval run command to an agent that can run evals, with nothing to start a run here', async () => {
    hub(() => Promise.resolve(EMPTY));
    renderAt('app=local_agent');
    expect(await screen.findByText('Run your first evaluation')).toBeTruthy();
    const card = document.getElementById('adk-eval-exp-empty')!;
    expect(card.textContent).toContain('agents-cli eval run');
    expect(card.querySelector('ol')).toBeNull();
    expect(screen.queryByText(/Start from a session|New eval run/)).toBeNull();
    expect(screen.queryByText(/No eval runs found/)).toBeNull();
    expect(screen.queryByText(/Reading eval runs/)).toBeNull();
    // A phone wraps a long command inside its card instead of clipping it.
    expect(document.querySelector('[data-adk-command] code')?.className).toContain('max-sm:[overflow-wrap:anywhere]');
  });
});

describe('Eval runs before the agents rows arrive', () => {
  it('waits for the rows before showing the empty state', async () => {
    let release = () => {};
    hub(() => Promise.resolve(EMPTY), [NONE_EVALS], new Promise<void>((r) => (release = r)));
    renderAt('app=coder_agent');
    await waitFor(() => expect(document.querySelector('[data-page-loading]')).toBeTruthy());
    expect(document.querySelector('[data-async-state="loading"]')).toBeTruthy();
    await new Promise((r) => setTimeout(r, 50));
    expect(document.querySelector('[data-acc-empty]')).toBeNull();
    expect(screen.queryByText('Run your first evaluation')).toBeNull();
    release();
    await waitFor(() => expect(document.querySelector('[data-page-loading]')).toBeNull());
  });
});

describe('Eval runs requests', () => {
  it('reads the runs list once per page load', async () => {
    const listEvalRuns = hub(() => Promise.resolve(EMPTY));
    renderAt('app=local_agent');
    await screen.findByText('Run your first evaluation');
    await waitFor(() => expect(document.querySelector('[data-page-loading]')).toBeNull());
    expect(listEvalRuns).toHaveBeenCalledTimes(1);
  });

  it('suppresses "Run your first evaluation" and refreshes runs on progress when an eval run starts on a zero-run agent', async () => {
    let finishStream = () => {};
    const listEvalRuns = vi.fn(async () => EMPTY);
    testHubClient = createFakeHubClient({
      transport: 'http',
      listEvalRuns,
      listAgents: async () => ({
        schema: 'agents-list/v1',
        rows: [{ agent: 'local_agent', env: 'dev', target: 'local', where: '/tmp/local', state: 'Stopped', you_can: ['view', 'eval'], stage: 'Build', has_evals: false, has_traces: false }],
        notes: [],
      }),
      listEvalDatasets: async (agent: string) => ({
        schema: 'eval-dataset-list/v1',
        agent,
        datasets: [
          {
            id: 'smoke',
            name: 'smoke',
            format: 'agents-cli',
            path: 'tests/eval/datasets/smoke.json',
            version: 'sha256:abc',
            case_count: 1,
            tags: [],
          },
        ],
        notes: [],
      }),
      listEvalMetrics: async () => ({
        schema: 'eval-metric-list/v1',
        metrics: [{ name: 'rouge_1', kind: 'code', execution: 'local', direction: 'higher', scale: [0, 1] }],
      }),
      startEvalRun: async () => ({ job_id: 'eval-zero-run' }),
      streamJobEvents: async function* () {
        yield {
          type: 'stdout',
          text: JSON.stringify({ event: 'progress', phase: 'generate', status: 'started' }),
        };
        await new Promise<void>((resolve) => {
          finishStream = resolve;
        });
        yield { type: 'job_end', state: 'succeeded', exit_code: 0 };
      },
    } as Partial<HubClient>);

    renderAt('app=local_agent');
    await screen.findByText('Run your first evaluation');
    const callsBefore = listEvalRuns.mock.calls.length;

    fireEvent.click(screen.getByRole('button', { name: 'Run eval' }));
    await waitFor(() => expect(document.getElementById('adk-eval-run-metric-rouge_1')).toBeTruthy());
    fireEvent.click(document.getElementById('adk-eval-run-start')!);

    await waitFor(() => expect(document.getElementById('adk-eval-run-progress')).toBeTruthy());
    expect(screen.queryByText('Run your first evaluation')).toBeNull();
    expect(document.getElementById('adk-eval-exp-empty')).toBeNull();
    expect(document.getElementById('adk-eval-exp-loading')).toBeTruthy();
    await waitFor(() => expect(listEvalRuns.mock.calls.length).toBeGreaterThan(callsBefore));

    finishStream();
  });
});
