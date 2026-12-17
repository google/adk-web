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
 * A dataset's own page on Datasets: a row opens `?dataset=<id>` in the same frame, with
 * its cases (first message, expected tools, reference), a case on a page of its own (`&case=`), the runs on it (each
 * opening its results on Eval runs) and the metrics they scored. Read only; an id the list doesn't hold lands on the list.
 */
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { HubError } from '../../../../hub/index.ts';
import type { EvalDatasetDoc, EvalDatasetListDoc, EvalRunListDoc, HubClient } from '../../../../hub/index.ts';
import { createFakeHubClient } from '../../../../hub/testing/index.ts';
import { agentUrl } from '../../../../platform/core/__tests__/agentUrl.ts';
import { DatasetsView } from '../DatasetsView.tsx';
import { datasetDetailOf, datasetRunsOf, toolChain } from '../datasetDetailModel.ts';
import { datasetDisplayLabel, datasetRowKey, datasetRunKeys } from '../../../../platform/evals/datasetIdentity.ts';
import { decodeEvalRun } from '../../../../platform/evals/evalRunModel.ts';
import { buildModel } from '../../../../platform/evals/experimentStats.ts';
import { ADK_PAGE_RETRY } from '../../../../copy.ts';
import { ACC_DS_CASES_EMPTY_TITLE } from '../../../../copy/eval.ts';

import { PlatformQueryProvider } from '../../../../platform/query/index.ts';

let testHubClient: HubClient | undefined;
vi.mock('../../../../platform/core/runtimeScope.ts', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  listApps: () => Promise.resolve(['billing_assistant']),
}));

const AGENT = 'billing_assistant';
const listed = (id: string, extra: Record<string, unknown> = {}) => ({ id, name: id, format: 'agents-cli', path: `evals/${id}.json`, version: 'a'.repeat(12), case_count: 2, tags: [], ...extra });
const datasetList = (datasets: unknown[]) => ({ schema: 'eval-dataset-list/v1', agent: AGENT, datasets, notes: [] }) as EvalDatasetListDoc;

const refunds = {
  schema: 'eval-dataset-show/v1',
  agent: AGENT,
  dataset: {
    id: 'refunds',
    name: 'refunds',
    format: 'adk-evalset',
    path: 'refunds.evalset.json',
    version: 'c'.repeat(12),
    case_count: 2,
    metadata: { description: 'Refund asks' },
    cases: [
      {
        eval_case_id: 'refund_simple',
        case_version: 'd'.repeat(12),
        prompt: 'Refund order 1042',
        reference: { response: 'Refund for order 1042 is on its way.', tool_calls: [{ name: 'lookup_order', args: { id: 1042 } }, { name: 'issue_refund', args: { id: 1042 } }] },
        rubric_groups: { tone: [{ rubric_id: 'r1', rubric_content: { text_property: 'Apologizes once' } }] },
        session: { app_name: AGENT, user_id: 'eval_user', state: { tier: 'gold' } },
        metadata: { tags: ['refund'], source: 'adk-evalset' },
      },
      {
        eval_case_id: 'refund_multi',
        case_version: 'e'.repeat(12),
        reference: {
          turns: [
            { user: 'I want a refund', response: 'Which order?', tool_calls: [] },
            { user: 'Order 7', response: 'Done.', tool_calls: [{ name: 'issue_refund', args: { id: 7 } }], rubrics: [{ text: 'Confirms the order' }] },
          ],
        },
        metadata: {},
      },
    ],
  },
  notes: [],
} as EvalDatasetDoc;

const run = (id: string, dataset: string, created: string, mean: number) => ({
  run_id: id,
  kind: 'inference_and_grade',
  state: 'COMPLETED',
  engine: 'agents-cli',
  display_name: `run ${id}`,
  created_at: created,
  agent: { name: AGENT, model: 'gemini-x' },
  dataset: { id: dataset, name: dataset },
  metrics: [{ name: 'response_match_score', mean }],
  counts: { total: 2, passed: 1, failed: 1, errored: 0, infra_excluded: 0 },
  usage: {},
  labels: { fingerprint: id },
});
const runList = (runs: unknown[]) => ({ schema: 'eval-runs-list/v1', agent: AGENT, runs, notes: [] }) as EvalRunListDoc;

const Where: React.FC = () => {
  const loc = useLocation();
  return <output data-testid="where">{`${loc.pathname}${loc.search}`}</output>;
};
const where = () => screen.getByTestId('where').textContent ?? '';

const renderAt = (search: string, over: Partial<HubClient>) => {
  testHubClient = createFakeHubClient({ transport: 'http', ...over } as Partial<HubClient>);
  return render(
    <PlatformQueryProvider client={testHubClient} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[agentUrl('/datasets', search)]}>
        <DatasetsView />
        <Where />
      </MemoryRouter>
    </PlatformQueryProvider>,
  );
};

const h1 = () => screen.getByRole('heading', { level: 1 }).textContent;
const base = {
  listEvalDatasets: async () => datasetList([listed('smoke'), listed('refunds', { format: 'adk-evalset', description: 'Refund asks', updated_at: '2026-09-03T07:11:45Z' })]),
  getEvalDataset: async (_agent: string, id: string) => {
    if (id === 'refunds') return refunds;
    throw new HubError(`no dataset ${id}`, 404, 'not_found');
  },
  listEvalRuns: async () => runList([run('r1', 'refunds', '2026-09-01T07:00:00Z', 0.5), run('r2', 'refunds', '2026-09-03T07:00:00Z', 0.75), run('r3', 'smoke', '2026-09-02T07:00:00Z', 0.9)]),
};

afterEach(() => cleanup());

describe('datasetDetailOf', () => {
  it('reads an ADK eval set as agents-cli normalizes it, with no conversion: prompt cases, multi-turn cases and rubrics', () => {
    const d = datasetDetailOf(refunds);
    expect(d).toMatchObject({ id: 'refunds', format: 'adk-evalset', path: 'refunds.evalset.json', description: 'Refund asks' });
    const [simple, multi] = d.cases;
    expect(simple.turns).toEqual([{ user: 'Refund order 1042', response: 'Refund for order 1042 is on its way.', toolCalls: [{ name: 'lookup_order', args: { id: 1042 } }, { name: 'issue_refund', args: { id: 1042 } }], rubrics: [] }]);
    expect(simple.rubricGroups).toEqual([{ name: 'tone', rubrics: ['Apologizes once'] }]);
    expect(simple.initialState).toEqual({ tier: 'gold' });
    expect(toolChain(simple)).toBe('lookup_order \u2192 issue_refund');
    expect(multi.turns.map((t) => t.user)).toEqual(['I want a refund', 'Order 7']);
    expect(multi.turns[1].rubrics).toEqual(['Confirms the order']);
  });
});

describe('Dataset page', () => {
  it('filters the Datasets directory, opens a dataset with stripped sha256 version, non-duplicative labels, and link to Evaluations', async () => {
    const shaDoc: EvalDatasetDoc = {
      ...refunds,
      dataset: {
        ...refunds.dataset!,
        version: 'sha256:9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08',
      },
    };
    renderAt('app=billing_assistant', {
      ...base,
      getEvalDataset: async () => shaDoc,
    });
    expect(h1()).toBe('Datasets');
    const refundsRow = await screen.findByRole('row', { name: 'Open refunds' });
    expect(refundsRow.querySelectorAll('[data-sdk-pattern="truncated-text"]').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByRole('row', { name: 'Open smoke' })).toBeTruthy();

    // Directory search filters across datasets on Screen 1.
    const dirSearchBtn = document.getElementById('adk-datasets-list-search-toggle') ?? document.getElementById('adk-datasets-list-search');
    expect(dirSearchBtn).toBeTruthy();
    fireEvent.click(dirSearchBtn!);
    const dirInput = await screen.findByRole('searchbox', { name: 'Search datasets' });
    fireEvent.change(dirInput, { target: { value: 'refunds' } });
    expect(screen.queryByRole('row', { name: 'Open smoke' })).toBeNull();
    expect(screen.getByRole('row', { name: 'Open refunds' })).toBeTruthy();
    fireEvent.change(dirInput, { target: { value: '' } });

    fireEvent.click(screen.getByRole('row', { name: 'Open refunds' }));
    await waitFor(() => expect(h1()).toBe('refunds'));
    expect(where()).toContain('dataset=refunds');

    // `DatasetVersionText` strips `sha256:` prefix so Version displays 7 hex chars instead of `sha256:`.
    expect(screen.queryByText(/^sha256:/)).toBeNull();
    expect(await screen.findByText('9f86d08')).toBeTruthy();

    // No redundant tabs or duplicate Cases/Runs facts; first column header reads `ID`.
    expect(screen.queryByRole('tablist')).toBeNull();
    expect(screen.getByRole('columnheader', { name: 'ID' })).toBeTruthy();
    expect(screen.queryByRole('columnheader', { name: 'Case ID' })).toBeNull();

    const caseText = await screen.findByText('Refund order 1042');
    const toolsText = screen.getByText('lookup_order \u2192 issue_refund');
    const refText = screen.getByText('Refund for order 1042 is on its way.');
    expect(caseText.getAttribute('data-sdk-pattern')).toBe('truncated-text');
    expect(toolsText.getAttribute('data-sdk-pattern')).toBe('truncated-text');
    expect(refText.getAttribute('data-sdk-pattern')).toBe('truncated-text');
    expect(toolsText.hasAttribute('tabindex')).toBe(false);
    expect(refText.hasAttribute('tabindex')).toBe(false);
    expect(screen.getByText('I want a refund')).toBeTruthy();
    expect(screen.getByText('2 turns')).toBeTruthy();
    expect(screen.queryByText(/No tools|No tags|No tool calls expected|#refund/)).toBeNull();

    // Header strip provides direct navigation to runs in Evaluations.
    fireEvent.click(document.getElementById('adk-datasets-detail-view-runs')!);
    await waitFor(() => expect(where()).toContain('/eval-runs?'));
    expect(where()).toContain('datasetName=refunds');
  });

  it('expands a case inline with Formatted | JSON toggle, metadata without hashtags, View in Evaluations, and keyboard navigation', async () => {
    const extDoc: EvalDatasetDoc = {
      ...refunds,
      dataset: {
        ...refunds.dataset!,
        cases: [
          {
            ...refunds.dataset!.cases[0]!,
            case_version: 'sha256:1234567abcdef0',
            reference: {
              ...refunds.dataset!.cases[0]!.reference,
              final_state: { refund_issued: true },
            },
            metadata: { tags: ['refund'], source: 'adk-evalset', category: 'billing', difficulty: 'easy' },
          },
          refunds.dataset!.cases[1]!,
        ],
      },
    };
    renderAt('app=billing_assistant&dataset=refunds', {
      ...base,
      getEvalDataset: async () => extDoc,
    });
    const row = await screen.findByRole('button', { name: 'Show case refund_simple' });
    expect(row.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(row);
    await waitFor(() => expect(where()).toContain('case=refund_simple'));
    expect(h1()).toBe('refunds');
    expect(row.getAttribute('aria-expanded')).toBe('true');

    expect(await screen.findByText('lookup_order(id=1042)')).toBeTruthy();
    expect(screen.getAllByText('Refund for order 1042 is on its way.').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('Apologizes once')).toBeTruthy();
    // Tags omit `#` and source === dataset.format is omitted inside the inspector.
    const detail = document.getElementById('adk-datasets-detail-case-refund_simple-detail')!;
    expect(detail.textContent).toContain('"tier": "gold"');
    expect(detail.textContent).toContain('"refund_issued": true');
    expect(detail.textContent).not.toContain('#refund');

    // Toggle to raw JSON and back to Formatted.
    fireEvent.click(screen.getByRole('radio', { name: 'JSON' }));
    expect(detail.textContent).toContain('refund_simple.json');
    fireEvent.click(screen.getByRole('radio', { name: 'Formatted' }));
    expect(await screen.findByText('lookup_order(id=1042)')).toBeTruthy();

    // J / K steps to the next case and Escape collapses.
    fireEvent.keyDown(window, { key: 'j' });
    await waitFor(() => expect(where()).toContain('case=refund_multi'));
    fireEvent.keyDown(window, { key: 'k' });
    await waitFor(() => expect(where()).toContain('case=refund_simple'));

    // View in Evaluations routes to Evaluations with dataset and task parameters.
    fireEvent.click(document.getElementById('adk-datasets-detail-case-refund_simple-view-evals')!);
    await waitFor(() => expect(where()).toContain('/eval-runs?'));
    expect(where()).toContain('datasetName=refunds');
    expect(where()).toContain('task=refund_simple');
  });

  it('collapses expanded case on Escape and renders extension metadata columns via Edit columns', async () => {
    const extDoc: EvalDatasetDoc = {
      ...refunds,
      dataset: {
        ...refunds.dataset!,
        cases: [
          {
            ...refunds.dataset!.cases[0]!,
            metadata: { tags: ['refund'], difficulty: 'hard' },
          },
          refunds.dataset!.cases[1]!,
        ],
      },
    };
    renderAt('app=billing_assistant&dataset=refunds&case=refund_simple', {
      ...base,
      getEvalDataset: async () => extDoc,
    });
    expect(await screen.findByText('lookup_order(id=1042)')).toBeTruthy();
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => expect(where()).not.toContain('case='));

    fireEvent.click(document.getElementById('adk-datasets-detail-edit-cols')!);
    const diffBox = (await screen.findByRole('checkbox', { name: /difficulty/i })) as HTMLInputElement;
    const save = document.getElementById('adk-datasets-detail-cols-dialog-save') as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.click(diffBox);
    expect(save.disabled).toBe(false);
    fireEvent.click(save);
    await waitFor(() => expect(document.getElementById('adk-datasets-detail-cols-dialog-save')).toBeNull());
    expect(screen.getByText('hard')).toBeTruthy();
    expect(window.localStorage.getItem('acc.datasetCases.cols:refunds')).toBeTruthy();

    fireEvent.click(document.getElementById('adk-datasets-detail-edit-cols')!);
    await waitFor(() => expect(document.getElementById('adk-datasets-detail-cols-dialog-reset')).toBeTruthy());
    fireEvent.click(document.getElementById('adk-datasets-detail-cols-dialog-reset')!);
    fireEvent.click(document.getElementById('adk-datasets-detail-cols-dialog-save')!);
    await waitFor(() => expect(document.getElementById('adk-datasets-detail-cols-dialog-save')).toBeNull());
    expect(window.localStorage.getItem('acc.datasetCases.cols:refunds')).toBeNull();
  });

  it('paginates Cases at 25 rows with Show more / Show less controls', async () => {
    const manyCases = Array.from({ length: 30 }, (_, i) => ({
      eval_case_id: `case_${String(i + 1).padStart(2, '0')}`,
      case_version: 'a'.repeat(12),
      prompt: `Prompt ${i + 1}`,
      reference: { response: `Answer ${i + 1}` },
      metadata: {},
    }));
    renderAt('app=billing_assistant&dataset=refunds', {
      ...base,
      getEvalDataset: async () => ({
        ...refunds,
        dataset: { ...refunds.dataset!, case_count: 30, cases: manyCases },
      }),
    });
    expect(await screen.findByText('Prompt 25')).toBeTruthy();
    expect(screen.queryByText('Prompt 26')).toBeNull();
    fireEvent.click(document.getElementById('adk-datasets-detail-cases-more')!);
    expect(await screen.findByText('Prompt 30')).toBeTruthy();
    fireEvent.click(document.getElementById('adk-datasets-detail-cases-less')!);
    await waitFor(() => expect(screen.queryByText('Prompt 26')).toBeNull());
  });

  it('shows each turn of a multi-turn case when expanded', async () => {
    renderAt('app=billing_assistant&dataset=refunds&case=refund_multi', base);
    await waitFor(() => expect(h1()).toBe('refunds'));
    expect(await screen.findByText('Turn 1')).toBeTruthy();
    expect(screen.getByText('Turn 2')).toBeTruthy();
    expect(screen.getByText('issue_refund(id=7)')).toBeTruthy();
    expect(screen.getByText('Confirms the order')).toBeTruthy();
  });

  it('redirects legacy ?tab=runs and ?tab=metrics URLs directly to Evaluations', async () => {
    renderAt('app=billing_assistant&dataset=refunds&tab=runs', base);
    await waitFor(() => expect(where()).toContain('/eval-runs?'));
    expect(where()).toContain('datasetName=refunds');

    cleanup();

    renderAt('app=billing_assistant&dataset=refunds&tab=metrics&headline=response_match_score', base);
    await waitFor(() => expect(where()).toContain('/eval-runs?'));
    expect(where()).toContain('datasetName=refunds');
    expect(where()).toContain('headline=response_match_score');
  });

  it('lands a dataset id the list does not hold on the directory, and drops it from the URL', async () => {
    renderAt('app=billing_assistant&dataset=folder:billing_assistant/smoke&case=c1', base);
    expect(await screen.findByText('smoke')).toBeTruthy();
    expect(h1()).toBe('Datasets');
    await waitFor(() => expect(where()).not.toContain('dataset='));
    expect(where()).not.toContain('case=');
  });

  it('says it is reading while the dataset loads, and says so with a retry when the hub cannot read it', async () => {
    let fail: (err: Error) => void = () => {};
    const getEvalDataset = vi.fn(() => new Promise<EvalDatasetDoc>((_, reject) => (fail = reject)));
    renderAt('app=billing_assistant&dataset=refunds', { ...base, getEvalDataset });
    await waitFor(() => expect(document.getElementById('adk-datasets-detail-loading')).toBeTruthy());
    expect(document.querySelector('[data-async-surface="adk-datasets-detail"][data-async-state="loading"]')).toBeTruthy();
    expect(document.querySelector('[data-acc-empty]')).toBeNull();
    expect(screen.queryByText(ACC_DS_CASES_EMPTY_TITLE)).toBeNull();
    fail(new HubError('command failed', 502, 'command_failed'));
    expect(await screen.findByText(/Couldn’t read this dataset/)).toBeTruthy();
    expect(screen.getByRole('button', { name: ADK_PAGE_RETRY })).toBeTruthy();
  });

  it('shows loading while an empty dataset loads, then renders its empty cases surface once settled', async () => {
    let release: (doc: EvalDatasetDoc) => void = () => {};
    const emptyRefunds: EvalDatasetDoc = {
      ...refunds,
      dataset: { ...refunds.dataset!, cases: [] },
    };
    const getEvalDataset = vi.fn(() => new Promise<EvalDatasetDoc>((r) => (release = r)));
    renderAt('app=billing_assistant&dataset=refunds', { ...base, getEvalDataset });

    await waitFor(() =>
      expect(document.querySelector('[data-async-surface="adk-datasets-detail"][data-async-state="loading"]')).toBeTruthy(),
    );
    expect(document.getElementById('adk-datasets-detail-loading')).toBeTruthy();
    expect(document.querySelector('[data-acc-empty]')).toBeNull();
    expect(screen.queryByText(ACC_DS_CASES_EMPTY_TITLE)).toBeNull();

    release(emptyRefunds);
    expect(await screen.findByText(ACC_DS_CASES_EMPTY_TITLE)).toBeTruthy();
    expect(document.getElementById('adk-datasets-detail-cases-empty')).toBeTruthy();
  });

  it('renders the first user turn (not No message) for Shape B multi-turn cases in agent_data.turns', async () => {
    const multiTurnDoc: EvalDatasetDoc = {
      schema: 'eval-dataset-show/v1',
      agent: 'billing_assistant',
      dataset: {
        id: 'translation-train',
        name: 'translation-train',
        format: 'agents-cli',
        path: 'tests/eval/datasets/translation-train.json',
        version: 'sha256:abcd',
        case_count: 1,
        metadata: {},
        cases: [
          {
            eval_case_id: 'tr_multiturn_quoted_refinement',
            case_version: 'sha256:1111',
            prompt: null,
            agent_data: {
              turns: [
                {
                  turn_index: 0,
                  events: [
                    {
                      author: 'user',
                      content: { role: 'user', parts: [{ text: 'I need a pirate version of this release note line.' }] },
                    },
                    {
                      author: 'pirate_agent',
                      content: { role: 'model', parts: [{ text: 'Ahoy, shall I translate it now?' }] },
                    },
                  ],
                },
                {
                  turn_index: 1,
                  events: [
                    {
                      author: 'user',
                      content: { role: 'user', parts: [{ text: 'Aye, translate that line now!' }] },
                    },
                  ],
                },
              ],
            },
            reference: {},
            rubric_groups: {},
            metadata: {},
          },
        ],
      },
      notes: [],
    };
    renderAt('app=billing_assistant&dataset=translation-train', {
      ...base,
      listEvalDatasets: async () => ({
        schema: 'eval-dataset-list/v1',
        agent: 'billing_assistant',
        datasets: [
          { id: 'translation-train', name: 'translation-train', format: 'agents-cli', path: 'tests/eval/datasets/translation-train.json', version: 'sha256:abcd', case_count: 1, tags: [] },
        ],
        notes: [],
      }),
      getEvalDataset: async () => multiTurnDoc,
    });

    expect(await screen.findByText('I need a pirate version of this release note line.')).toBeTruthy();
    expect(screen.queryByText('No message')).toBeNull();
    expect(screen.getByText('2 turns')).toBeTruthy();
  });

  it('joins runs recorded under a dataset declared id and its pre-fix filename stem, and opens via stem URL', async () => {
    const pirateDoc: EvalDatasetDoc = {
      schema: 'eval-dataset-show/v1',
      agent: AGENT,
      dataset: {
        id: 'pirate-agent-eval',
        name: 'pirate-agent-eval',
        format: 'agents-cli',
        path: 'tests/eval/datasets/basic-dataset.json',
        version: 'a'.repeat(12),
        case_count: 1,
        metadata: { description: 'Pirate eval suite' },
        cases: [
          {
            eval_case_id: 'voice_1',
            case_version: 'b'.repeat(12),
            prompt: 'Ahoy!',
            reference: {},
            rubric_groups: {},
            metadata: {},
          },
        ],
      } as EvalDatasetDoc['dataset'],
      notes: [],
    };
    const pirateHub: Partial<HubClient> = {
      listEvalDatasets: async () =>
        datasetList([
          listed('pirate-agent-eval', { path: 'tests/eval/datasets/basic-dataset.json', case_count: 1 }),
          listed('pirate-agent-holdout', { path: 'tests/eval/datasets/holdout-dataset.json', case_count: 1 }),
        ]),
      getEvalDataset: async (_agent: string, id: string) => {
        if (id === 'pirate-agent-eval') return pirateDoc;
        throw new HubError(`no dataset ${id}`, 404, 'not_found');
      },
      listEvalRuns: async () =>
        runList([
          run('r-old-stem', 'basic-dataset', '2026-09-01T07:00:00Z', 0.6),
          run('r-new-id-1', 'pirate-agent-eval', '2026-09-02T07:00:00Z', 0.8),
          run('r-new-id-2', 'pirate-agent-eval', '2026-09-03T07:00:00Z', 0.95),
          run('r-holdout', 'pirate-agent-holdout', '2026-09-03T08:00:00Z', 0.9),
        ]),
    };

    // Opening via the old filename stem `?dataset=basic-dataset` resolves the dataset and joins its 3 runs.
    renderAt('app=billing_assistant&dataset=basic-dataset', pirateHub);
    await waitFor(() => expect(h1()).toBe('pirate-agent-eval'));
    expect(await screen.findByText('View 3 runs in Evaluations')).toBeTruthy();
  });

  it('derives filename stems and never aliases a stem claimed as another dataset canonical id', () => {
    expect(datasetRunKeys({ id: 'eval-a', path: 'tests/eval/datasets/basic-dataset.json' })).toEqual(['eval-a', 'basic-dataset']);
    expect(datasetRunKeys({ id: 'eval-b', path: 'app/weather_golden.evalset.json' })).toEqual(['eval-b', 'weather_golden']);
    expect(datasetRunKeys({ id: 'eval-c', path: 'eval/smoke.test.json' })).toEqual(['eval-c', 'smoke']);

    expect(
      datasetRunKeys(
        { id: 'pirate-agent-eval', path: 'tests/eval/datasets/basic-dataset.json' },
        [{ id: 'pirate-agent-eval' }, { id: 'pirate-agent-holdout' }],
      ),
    ).toEqual(['pirate-agent-eval', 'basic-dataset']);

    // If another dataset's canonical id is `basic-dataset`, do not alias it onto `pirate-agent-eval`.
    expect(
      datasetRunKeys(
        { id: 'pirate-agent-eval', path: 'tests/eval/datasets/basic-dataset.json' },
        [{ id: 'pirate-agent-eval' }, { id: 'basic-dataset' }],
      ),
    ).toEqual(['pirate-agent-eval']);

    // Spaced declared name (recorded on main) and explicit CLI aliases are included.
    expect(
      datasetRunKeys(
        {
          id: 'basic-dataset',
          name: 'Pirate agent eval',
          path: 'tests/eval/datasets/basic-dataset.json',
          aliases: ['Pirate agent eval', 'legacy-alias'],
        },
        [{ id: 'basic-dataset', name: 'Pirate agent eval', path: 'tests/eval/datasets/basic-dataset.json', aliases: ['Pirate agent eval', 'legacy-alias'] }],
      ),
    ).toEqual(['basic-dataset', 'Pirate agent eval', 'legacy-alias']);

    // Two files sharing the same display name never silently alias that shared name onto either row.
    const dupList = [
      { id: 'alpha', name: 'shared', path: 'tests/eval/datasets/alpha.json' },
      { id: 'beta', name: 'shared', path: 'tests/eval/datasets/beta.json' },
    ];
    expect(datasetRunKeys(dupList[0], dupList)).toEqual(['alpha']);
    expect(datasetRunKeys(dupList[1], dupList)).toEqual(['beta']);
  });

  it('maps each metric to its owning dataset group via datasetRunsOf, preferring canonical over alias (#2080)', () => {
    expect(datasetRunsOf(null, 'refunds').metricDataset.size).toBe(0);
    const model = buildModel(
      [
        {
          ...run('r-canon', 'pirate-agent-eval', '2026-09-02T07:00:00Z', 0.9),
          metrics: [{ name: 'shared_metric', mean: 0.9 }],
        },
        {
          ...run('r-alias', 'basic-dataset', '2026-09-01T07:00:00Z', 0.6),
          metrics: [
            { name: 'shared_metric', mean: 0.6 },
            { name: 'alias_only_metric', mean: 0.7 },
          ],
        },
      ].map((r) => decodeEvalRun(r)!),
    );
    const res = datasetRunsOf(model, 'pirate-agent-eval', ['pirate-agent-eval', 'basic-dataset']);
    expect(res.metrics).toEqual(['shared_metric', 'alias_only_metric']);
    expect(res.metricDataset.get('shared_metric')).toBe('pirate-agent-eval');
    expect(res.metricDataset.get('alias_only_metric')).toBe('basic-dataset');
  });

  it('disambiguates colliding dataset display names in datasetDisplayLabel and DatasetsTable (#2001)', async () => {
    const dupEntries = [
      listed('eval', { name: 'Weather Suite', path: 'eval.evalset.json', format: 'adk-evalset', case_count: 1 }),
      listed('app-eval', { name: 'Weather Suite', path: 'app/eval.evalset.json', format: 'adk-evalset', case_count: 2 }),
      listed('smoke', { name: 'Smoke Suite', path: 'evals/smoke.json', case_count: 1 }),
    ];
    expect(datasetDisplayLabel(dupEntries[0], dupEntries)).toBe('Weather Suite (eval.evalset.json)');
    expect(datasetDisplayLabel(dupEntries[1], dupEntries)).toBe('Weather Suite (app/eval.evalset.json)');
    expect(datasetDisplayLabel(dupEntries[2], dupEntries)).toBe('Smoke Suite');

    // Falls back to id when colliding entries have no distinct path.
    const noPathDup = [
      { id: 'eval', name: 'Weather Suite', path: '' },
      { id: 'app-eval', name: 'Weather Suite', path: '' },
    ];
    expect(datasetDisplayLabel(noPathDup[0], noPathDup)).toBe('Weather Suite (eval)');
    expect(datasetDisplayLabel(noPathDup[1], noPathDup)).toBe('Weather Suite (app-eval)');

    // Row key stays id when unique and includes path when ids collide.
    const sameIdDup = [
      { id: 'shared', name: 'Shared', path: 'a.json' },
      { id: 'shared', name: 'Shared', path: 'b.json' },
    ];
    expect(datasetRowKey(dupEntries[0], dupEntries)).toBe('eval');
    expect(datasetRowKey(sameIdDup[0], sameIdDup)).toBe('shared::a.json');
    expect(datasetRowKey(sameIdDup[1], sameIdDup)).toBe('shared::b.json');

    const appEvalDoc: EvalDatasetDoc = {
      schema: 'eval-dataset-show/v1',
      agent: AGENT,
      dataset: {
        id: 'app-eval',
        name: 'Weather Suite',
        format: 'adk-evalset',
        path: 'app/eval.evalset.json',
        version: 'b'.repeat(12),
        case_count: 2,
        metadata: {},
        cases: [],
      } as EvalDatasetDoc['dataset'],
      notes: [],
    };
    renderAt('app=billing_assistant', {
      listEvalDatasets: async () => datasetList(dupEntries),
      getEvalDataset: async (_agent: string, id: string) => {
        if (id === 'app-eval') return appEvalDoc;
        throw new HubError(`no dataset ${id}`, 404, 'not_found');
      },
      listEvalRuns: async () => runList([]),
    });

    expect(await screen.findByRole('row', { name: 'Open Weather Suite (eval.evalset.json)' })).toBeTruthy();
    const secondRow = screen.getByRole('row', { name: 'Open Weather Suite (app/eval.evalset.json)' });
    expect(secondRow).toBeTruthy();
    expect(screen.getByRole('row', { name: 'Open Smoke Suite' })).toBeTruthy();

    fireEvent.click(secondRow);
    await waitFor(() => expect(where()).toContain('dataset=app-eval'));
  });
});
