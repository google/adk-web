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
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { ROUTES } from '../../../routes.ts';
import { createFakeHubClient } from '../../../hub/testing/index.ts';
import { createFakeFleetHubClient } from '../../../hub/testing/createFakeHubClient.ts';
import {
  fixtureReads,
  withHubOverrides,
  type EvalDatasetDoc,
  type EvalRunDoc,
} from '../../../hub/index.ts';
import { ADK_PLAYGROUND_SPLASH_TITLE } from '../../../copy.ts';
import { PlaygroundComposer } from '../PlaygroundComposer.tsx';
import { PlaygroundView } from '../PlaygroundView.tsx';
import { ADK_STARTER_MAX } from '../useStarterPrompts.ts';

import { PlatformQueryProvider, type HubClient } from '../../../platform/query/index.ts';

let testHubClient: HubClient | undefined;
const NOW = Date.parse('2026-11-18T16:00:00Z');

const renderView = (entry: string) =>
  render(
    <MemoryRouter initialEntries={[entry]}>
      <ThemeProvider>
        <PlatformQueryProvider
          client={testHubClient}
          queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
        >
          <Routes>
            <Route path={`/agents/:app${ROUTES.DEV_TOOLS_ADK_PLAYGROUND}`} element={<PlaygroundView />} />
            <Route path="*" element={<PlaygroundView />} />
          </Routes>
        </PlatformQueryProvider>
      </ThemeProvider>
    </MemoryRouter>,
  );

const starterTexts = () =>
  [...document.querySelectorAll<HTMLElement>('button[id^="adk-starter-"]')].map(
    (b) => b.querySelector<HTMLElement>(':scope > :not([aria-hidden="true"])')?.textContent ?? b.textContent,
  );

const makeDatasetDoc = (
  agent: string,
  id: string,
  name: string,
  cases: EvalDatasetDoc['dataset']['cases'],
): EvalDatasetDoc => {
  const base = fixtureReads(agent).dataset;
  return {
    ...base,
    dataset: {
      ...base.dataset,
      id,
      name,
      case_count: cases.length,
      cases,
    },
  };
};

const makeRunSummary = (
  agent: string,
  runId: string,
  finishedAt: string,
  failed: number,
  errored = 0,
): EvalRunDoc['run'] => ({
  ...fixtureReads(agent).run.run,
  run_id: runId,
  finished_at: finishedAt,
  created_at: finishedAt,
  counts: { total: 4, passed: Math.max(0, 4 - failed - errored), failed, errored, infra_excluded: 0 },
});

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
});

afterEach(() => {
  cleanup();
  testHubClient = undefined;
});

describe('Playground empty-session splash and dataset starter prompts', () => {
  it('shows dataset cases without an eyebrow label and fills the composer on click', async () => {
    const agent = 'checkout_assistant';
    const base = fixtureReads(agent);
    testHubClient = createFakeHubClient({
      listEvalDatasets: async () => ({
        ...base.datasets,
        datasets: [
          {
            id: 'checkout_faq',
            name: 'checkout_faq',
            format: 'agents-cli',
            path: 'evals/checkout_faq.json',
            version: '1',
            case_count: 2,
            tags: [],
          },
        ],
      }),
      getEvalDataset: async () =>
        makeDatasetDoc(agent, 'checkout_faq', 'checkout_faq', [
          {
            eval_case_id: 'c1',
            case_version: '1',
            prompt: 'Older question',
            metadata: { created_at: '2026-11-10T00:00:00Z' },
          },
          {
            eval_case_id: 'c2',
            case_version: '1',
            prompt: 'Newest question',
            metadata: { created_at: '2026-11-12T00:00:00Z' },
          },
        ]),
    });

    renderView(`/agents/${agent}/playground`);
    await waitFor(() => expect(starterTexts()).toEqual(['Newest question', 'Older question']));
    expect(document.getElementById('adk-starter-label')).toBeNull();
    const splash = document.getElementById('adk-playground-splash');
    expect(splash).toBeTruthy();
    expect(screen.getByText(ADK_PLAYGROUND_SPLASH_TITLE)).toBeTruthy();
    expect(splash!.querySelectorAll('p')).toHaveLength(0);

    fireEvent.click(document.getElementById('adk-starter-0')!);
    await waitFor(() =>
      expect(screen.getByPlaceholderText<HTMLTextAreaElement>(`Message ${agent}`).value).toBe('Newest question'),
    );
  });

  it('orders recently failed eval cases ahead of other cases', async () => {
    const agent = 'support_agent';
    const base = fixtureReads(agent);
    const failedRun = makeRunSummary(agent, 'run-fail-latest', '2026-11-18T12:00:00Z', 1, 1);
    const passingRun = makeRunSummary(agent, 'run-pass-newer', '2026-11-18T14:00:00Z', 0, 0);
    testHubClient = createFakeHubClient({
      listEvalDatasets: async () => ({
        ...base.datasets,
        datasets: [
          { id: 'ds', name: 'refund_cases', format: 'agents-cli', path: 'evals/ds.json', version: '1', case_count: 4, tags: [] },
        ],
      }),
      getEvalDataset: async () =>
        makeDatasetDoc(agent, 'ds', 'refund_cases', [
          { eval_case_id: 'c-pass', case_version: '1', prompt: 'Passing newest prompt', metadata: { created_at: '2026-11-18T00:00:00Z' } },
          { eval_case_id: 'c-fail', case_version: '1', prompt: 'Failed case prompt', metadata: { created_at: '2026-11-10T00:00:00Z' } },
          { eval_case_id: 'c-err', case_version: '1', prompt: 'Errored case prompt', metadata: { created_at: '2026-11-09T00:00:00Z' } },
          { eval_case_id: 'c-old', case_version: '1', prompt: 'Older prompt', metadata: { created_at: '2026-11-01T00:00:00Z' } },
        ]),
      listEvalRuns: async () => ({
        ...base.runs,
        runs: [passingRun, failedRun],
      }),
      getEvalRun: async (_a, runId) => ({
        ...base.run,
        run: runId === 'run-fail-latest' ? failedRun : passingRun,
        cases:
          runId === 'run-fail-latest'
            ? [
                { case_id: 'c-pass', sample_index: 0, outcome: 'pass', status: 'OK', trajectory_id: 't0', annotations: [] },
                { case_id: 'c-fail', sample_index: 0, outcome: 'fail', status: 'OK', trajectory_id: 't1', annotations: [] },
                { case_id: 'c-err', sample_index: 0, outcome: 'error', status: 'AGENT_ERROR', trajectory_id: 't2', annotations: [] },
              ]
            : [],
      }),
    });

    renderView(`/agents/${agent}/playground`);
    await waitFor(() => expect(starterTexts()).toHaveLength(ADK_STARTER_MAX));
    expect(starterTexts()).toEqual(['Failed case prompt', 'Errored case prompt', 'Passing newest prompt']);
  });

  it('combines picked cases across multiple datasets without an eyebrow label', async () => {
    const agent = 'support_agent';
    const base = fixtureReads(agent);
    testHubClient = createFakeHubClient({
      listEvalDatasets: async () => ({
        ...base.datasets,
        datasets: [
          { id: 'ds1', name: 'alpha', format: 'agents-cli', path: 'evals/a.json', version: '1', case_count: 1, tags: [] },
          { id: 'ds2', name: 'beta', format: 'agents-cli', path: 'evals/b.json', version: '1', case_count: 1, tags: [] },
        ],
      }),
      getEvalDataset: async (_a, id) =>
        id === 'ds1'
          ? makeDatasetDoc(agent, 'ds1', 'alpha', [{ eval_case_id: 'a1', case_version: '1', prompt: 'Alpha prompt', metadata: {} }])
          : makeDatasetDoc(agent, 'ds2', 'beta', [{ eval_case_id: 'b1', case_version: '1', prompt: 'Beta prompt', metadata: {} }]),
    });

    renderView(`/agents/${agent}/playground`);
    await waitFor(() => expect(starterTexts()).toEqual(['Beta prompt', 'Alpha prompt']));
    expect(document.getElementById('adk-starter-label')).toBeNull();
  });

  it('extracts the first user turn from multi-turn reference.turns and Shape B agent_data.turns when prompt is null', async () => {
    const agent = 'support_agent';
    const base = fixtureReads(agent);
    testHubClient = createFakeHubClient({
      listEvalDatasets: async () => ({
        ...base.datasets,
        datasets: [
          { id: 'multi', name: 'multi_turn', format: 'adk-evalset', path: 'evals/m.evalset.json', version: '1', case_count: 2, tags: [] },
        ],
      }),
      getEvalDataset: async () =>
        makeDatasetDoc(agent, 'multi', 'multi_turn', [
          {
            eval_case_id: 'ref-case',
            case_version: '1',
            prompt: null,
            reference: { turns: [{ user: 'Prompt from reference turn' }] },
            metadata: { adk: { creation_timestamp: 1700000100 } },
          },
          {
            eval_case_id: 'shape-b-case',
            case_version: '1',
            prompt: null,
            agent_data: {
              turns: [
                {
                  events: [
                    { author: 'system', content: { role: 'system', parts: [{ text: 'ignored' }] } },
                    { author: 'user', content: { role: 'user', parts: [{ text: 'Prompt from agent_data turn' }] } },
                  ],
                },
              ],
            },
            metadata: { adk: { creation_timestamp: 1700000200 } },
          },
        ]),
    });

    renderView(`/agents/${agent}/playground`);
    await waitFor(() =>
      expect(starterTexts()).toEqual(['Prompt from agent_data turn', 'Prompt from reference turn']),
    );
  });

  it('renders the bare splash and no starter rows when an agent has no datasets', async () => {
    const client = createFakeFleetHubClient({ scenario: 'enterprise', now: NOW });
    testHubClient = client;
    renderView('/agents/support_agent/playground');

    await waitFor(() => expect(document.getElementById('adk-playground-splash')).toBeTruthy());
    expect(screen.getByText(ADK_PLAYGROUND_SPLASH_TITLE)).toBeTruthy();
    expect(document.getElementById('adk-playground-splash')!.querySelectorAll('p')).toHaveLength(0);
    expect(document.getElementById('adk-starter-0')).toBeNull();
    expect(document.getElementById('adk-starter-label')).toBeNull();
  });

  it('hides the splash while loading a session and once events exist', async () => {
    const agent = 'support_agent';
    const sessionId = 'sess-loading-splash';
    let release!: () => void;
    const gate = new Promise<void>((r) => {
      release = r;
    });
    const base = createFakeHubClient();
    type RuntimeRequest = ReturnType<HubClient['runtime']>['request'];
    testHubClient = withHubOverrides(base, {
      runtime: (target) => {
        const inner = base.runtime(target);
        return {
          ...inner,
          request: (async <T,>(path: string, init?: Parameters<RuntimeRequest>[1]) => {
            if (path.endsWith(`/sessions/${sessionId}`)) {
              await gate;
              return {
                id: sessionId,
                appName: agent,
                userId: 'user',
                state: {},
                lastUpdateTime: 10,
                events: [
                  {
                    id: 'e1',
                    invocationId: 'inv-1',
                    author: 'user',
                    timestamp: 1,
                    content: { role: 'user', parts: [{ text: 'Hello' }] },
                  },
                ],
              } as T;
            }
            return inner.request<T>(path, init);
          }) as RuntimeRequest,
        };
      },
    });

    renderView(`/agents/${agent}/playground?session=${encodeURIComponent(sessionId)}`);
    await waitFor(() => expect(document.getElementById('adk-session-loading')).toBeTruthy());
    expect(document.getElementById('adk-playground-splash')).toBeNull();

    release();
    await waitFor(() => expect(document.getElementById('adk-session-loading')).toBeNull());
    expect(document.getElementById('adk-playground-splash')).toBeNull();
  });

  it('draws no starter over an unavailable chat box', () => {
    render(
      <MemoryRouter>
        <PlaygroundComposer
          app="payment_retry_agent"
          source={{ kind: 'local' }}
          draft=""
          onDraftChange={vi.fn()}
          onSend={vi.fn()}
          running={false}
          onStop={vi.fn()}
          starters={['Order 88213 was declined with code 05. Retry it.']}
          showStarters
          composerRef={{ current: null }}
          unavailable
        />
      </MemoryRouter>,
    );
    expect(document.getElementById('adk-chat-unavailable')).toBeTruthy();
    expect(document.getElementById('adk-starter-0')).toBeNull();
    expect(document.getElementById('adk-starter-label')).toBeNull();
  });
});
