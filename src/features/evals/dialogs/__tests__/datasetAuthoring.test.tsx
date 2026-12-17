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
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import { PlatformQueryProvider } from '../../../../platform/query/index.ts';
import { createFakeHubClient } from '../../../../hub/testing/index.ts';
import { DatasetsView } from '../../datasets/DatasetsView.tsx';
import { SaveToDatasetDialog } from '../../../../platform/evals/SaveToDatasetDialog.tsx';
import { ACC_DATASET_CREATE_SUBMIT, ACC_DATASET_NEW_ACTION, ACC_DATASET_SAVE_SUBMIT } from '../../../../copy.ts';

afterEach(() => {
  cleanup();
});

const localAgentRow = (agent: string) => ({
  agent,
  target: 'local' as const,
  where: `/tmp/${agent}`,
  state: 'ready',
  stage: 'Build' as const,
  you_can: ['chat' as const, 'eval' as const],
});

describe('Dataset creation and save-to-dataset dialogs', () => {
  it('creates a dataset from DatasetsView in local Builder mode via hub.createEvalDataset', async () => {
    const createEvalDataset = vi.fn(async (agent: string, input) => ({
      schema: 'eval-dataset-create/v1' as const,
      agent,
      dataset: {
        id: input.dataset_id,
        name: input.name ?? input.dataset_id,
        format: input.format ?? 'agents-cli',
        path: `tests/eval/datasets/${input.dataset_id}.json`,
        version: 'sha256:abc',
        case_count: 0,
      },
      notes: [],
    }));

    const client = createFakeHubClient({
      transport: 'http',
      listAgents: async () => ({ schema: 'agents-list/v1', rows: [localAgentRow('file-creator-agent')], notes: [] }),
      listEvalDatasets: async () => ({ schema: 'eval-dataset-list/v1', agent: 'file-creator-agent', datasets: [], notes: [] }),
      createEvalDataset,
    });

    render(
      <PlatformQueryProvider client={client} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ThemeProvider>
          <MemoryRouter initialEntries={['/agents/file-creator-agent/datasets']}>
            <Routes>
              <Route path="/agents/:app/datasets" element={<DatasetsView />} />
            </Routes>
          </MemoryRouter>
        </ThemeProvider>
      </PlatformQueryProvider>,
    );

    const newBtn = await screen.findByRole('button', { name: ACC_DATASET_NEW_ACTION });
    fireEvent.click(newBtn);

    const idInput = await screen.findByLabelText('Dataset ID');
    fireEvent.change(idInput, { target: { value: 'smoke' } });
    fireEvent.click(screen.getByRole('button', { name: ACC_DATASET_CREATE_SUBMIT }));

    await waitFor(() =>
      expect(createEvalDataset).toHaveBeenCalledWith('file-creator-agent', {
        dataset_id: 'smoke',
      }),
    );
  });

  it('saves a session into a new or existing dataset via hub.addEvalDatasetCase', async () => {
    const addEvalDatasetCase = vi.fn(async (agent: string, datasetId: string, input) => ({
      schema: 'eval-dataset-add-case/v1' as const,
      agent,
      dataset: {
        id: datasetId,
        name: datasetId,
        format: 'agents-cli',
        path: `tests/eval/datasets/${datasetId}.json`,
        version: 'sha256:def',
        case_count: 1,
      },
      case: {
        eval_case_id: input.case_id ?? 'sess-1',
        case_version: 'sha256:111',
        turn_count: 1,
        tool_call_count: 0,
        replaced: false,
      },
      source: { kind: 'session_file', session_id: 'sess-1', ref: null },
      created_dataset: Boolean(input.create),
      notes: [],
    }));

    const client = createFakeHubClient({
      transport: 'http',
      listEvalDatasets: async () => ({
        schema: 'eval-dataset-list/v1',
        agent: 'file-creator-agent',
        datasets: [
          {
            id: 'basic-dataset',
            name: 'basic-dataset',
            format: 'agents-cli',
            path: 'tests/eval/datasets/basic-dataset.json',
            version: 'a'.repeat(12),
            case_count: 2,
            tags: [],
          },
        ],
        notes: [],
      }),
      addEvalDatasetCase,
    });

    const onClose = vi.fn();
    render(
      <PlatformQueryProvider client={client} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ThemeProvider>
          <MemoryRouter initialEntries={['/agents/file-creator-agent/playground']}>
            <SaveToDatasetDialog
              id="test-save"
              app="file-creator-agent"
              open
              onClose={onClose}
              sessionData={{ id: 'sess-1', events: [] }}
              defaultCaseId="hello_case"
              tags={['playground']}
            />
          </MemoryRouter>
        </ThemeProvider>
      </PlatformQueryProvider>,
    );

    await waitFor(() => expect(screen.getByRole('button', { name: ACC_DATASET_SAVE_SUBMIT })).not.toBeDisabled());
    fireEvent.click(screen.getByRole('button', { name: ACC_DATASET_SAVE_SUBMIT }));

    await waitFor(() =>
      expect(addEvalDatasetCase).toHaveBeenCalledWith('file-creator-agent', 'basic-dataset', {
        session_data: { id: 'sess-1', events: [] },
        case_id: 'hello_case',
        tags: ['playground'],
        create: false,
        overwrite: false,
      }),
    );
    expect(onClose).toHaveBeenCalled();
  });

  it('shows Case ID column, supports manual Add case on Dataset detail, and Remove case from Case detail More menu (#2245)', async () => {
    const addEvalDatasetCase = vi.fn(async (agent: string, datasetId: string, input) => ({
      schema: 'eval-dataset-add-case/v1' as const,
      agent,
      dataset: {
        id: datasetId,
        name: 'Smoke',
        format: 'agents-cli',
        path: `tests/eval/datasets/${datasetId}.json`,
        version: 'sha256:def',
        case_count: 2,
      },
      case: {
        eval_case_id: input.case_id ?? 'manual_case',
        case_version: 'sha256:222',
        turn_count: 1,
        tool_call_count: 0,
        replaced: false,
      },
      source: { kind: 'manual', session_id: '', ref: 'manual' },
      created_dataset: false,
      notes: [],
    }));
    const removeEvalDatasetCase = vi.fn(async (agent: string, datasetId: string, caseId: string) => ({
      schema: 'eval-dataset-remove-case/v1' as const,
      agent,
      dataset: {
        id: datasetId,
        name: 'Smoke',
        format: 'agents-cli',
        path: `tests/eval/datasets/${datasetId}.json`,
        version: 'sha256:ghi',
        case_count: 0,
      },
      removed_case_id: caseId,
      notes: [],
    }));

    const client = createFakeHubClient({
      transport: 'http',
      listAgents: async () => ({ schema: 'agents-list/v1', rows: [localAgentRow('file-creator-agent')], notes: [] }),
      listEvalDatasets: async () => ({
        schema: 'eval-dataset-list/v1',
        agent: 'file-creator-agent',
        datasets: [
          {
            id: 'smoke',
            name: 'Smoke',
            format: 'agents-cli',
            path: 'tests/eval/datasets/smoke.json',
            version: 'a'.repeat(12),
            case_count: 1,
            tags: [],
          },
        ],
        notes: [],
      }),
      getEvalDataset: async () => ({
        schema: 'eval-dataset-show/v1',
        agent: 'file-creator-agent',
        dataset: {
          id: 'smoke',
          name: 'Smoke',
          format: 'agents-cli',
          path: 'tests/eval/datasets/smoke.json',
          version: 'b'.repeat(12),
          case_count: 1,
          metadata: {},
          cases: [
            {
              eval_case_id: 'demo_3',
              case_version: 'c'.repeat(12),
              prompt: 'test',
              reference: { response: 'Ready to help.', tool_calls: [] },
              rubric_groups: {},
              metadata: {},
            },
          ],
        },
        notes: [],
      }),
      addEvalDatasetCase,
      removeEvalDatasetCase,
    });

    render(
      <PlatformQueryProvider client={client} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ThemeProvider>
          <MemoryRouter initialEntries={['/agents/file-creator-agent/datasets?dataset=smoke']}>
            <Routes>
              <Route path="/agents/:app/datasets" element={<DatasetsView />} />
            </Routes>
          </MemoryRouter>
        </ThemeProvider>
      </PlatformQueryProvider>,
    );

    // Case ID column displays 'demo_3' alongside the first prompt 'test'.
    await waitFor(() => {
      expect(screen.getByText('demo_3')).toBeTruthy();
      expect(screen.getByText('test')).toBeTruthy();
    });

    // Add case opens AddCaseDialog and submits manual prompt + expected response.
    const addBtn = await waitFor(() => {
      const el = document.getElementById('adk-datasets-detail-add-case');
      expect(el).not.toBeNull();
      return el!;
    });
    fireEvent.click(addBtn);

    const promptInput = await waitFor(() => {
      const el = document.getElementById('adk-add-dataset-case-prompt');
      expect(el).not.toBeNull();
      return el!;
    });
    fireEvent.change(promptInput, { target: { value: 'Summarize README' } });
    fireEvent.change(document.getElementById('adk-add-dataset-case-expected')!, { target: { value: 'A short summary.' } });
    fireEvent.change(document.getElementById('adk-add-dataset-case-case-id')!, { target: { value: 'manual_case' } });
    fireEvent.click(document.getElementById('adk-add-dataset-case-submit')!);

    await waitFor(() =>
      expect(addEvalDatasetCase).toHaveBeenCalledWith('file-creator-agent', 'smoke', {
        prompt: 'Summarize README',
        expected_response: 'A short summary.',
        case_id: 'manual_case',
        app_name: 'file-creator-agent',
      }),
    );

    // Expand case inline -> click Remove case -> confirm removal.
    fireEvent.click(document.getElementById('adk-datasets-detail-case-row-demo_3')!);
    const removeBtn = await waitFor(() => {
      const el = document.getElementById('adk-datasets-detail-case-demo_3-remove');
      expect(el).not.toBeNull();
      return el!;
    });
    fireEvent.click(removeBtn);

    const confirmBtn = await waitFor(() => {
      const el = document.getElementById('adk-remove-dataset-case-confirm');
      expect(el).not.toBeNull();
      return el!;
    });
    fireEvent.click(confirmBtn);

    await waitFor(() => expect(removeEvalDatasetCase).toHaveBeenCalledWith('file-creator-agent', 'smoke', 'demo_3'));
  }, 15_000);

  it('shares a single listEvalDatasets request across DatasetsView and SaveToDatasetDialog', async () => {
    const listEvalDatasets = vi.fn(async (agent: string) => ({
      schema: 'eval-dataset-list/v1' as const,
      agent,
      datasets: [
        {
          id: 'smoke',
          name: 'smoke',
          format: 'agents-cli' as const,
          path: 'tests/eval/datasets/smoke.json',
          version: 'sha256:abc',
          case_count: 1,
          tags: [],
        },
      ],
      notes: [],
    }));
    const client = createFakeHubClient({
      transport: 'http',
      listAgents: async () => ({ schema: 'agents-list/v1', rows: [localAgentRow('file-creator-agent')], notes: [] }),
      listEvalDatasets,
    });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <PlatformQueryProvider client={client} queryClient={qc}>
        <ThemeProvider>
          <MemoryRouter initialEntries={['/agents/file-creator-agent/datasets']}>
            <Routes>
              <Route
                path="/agents/:app/datasets"
                element={
                  <>
                    <DatasetsView />
                    <SaveToDatasetDialog
                      id="test-save-dedupe"
                      app="file-creator-agent"
                      sessionId="s1"
                      open
                      onClose={() => {}}
                    />
                  </>
                }
              />
            </Routes>
          </MemoryRouter>
        </ThemeProvider>
      </PlatformQueryProvider>,
    );

    await waitFor(() => expect(screen.getAllByText('smoke').length).toBeGreaterThanOrEqual(2));
    expect(listEvalDatasets).toHaveBeenCalledTimes(1);
  });

  it('shows readable caseIdPlaceholder without prefilling explicit case_id so auto-generation runs on save', async () => {
    const addEvalDatasetCase = vi.fn(async (agent: string, datasetId: string) => ({
      schema: 'eval-dataset-add-case/v1' as const,
      agent,
      dataset: {
        id: datasetId,
        name: 'basic-dataset',
        format: 'agents-cli',
        path: `tests/eval/datasets/${datasetId}.json`,
        version: 'sha256:abc',
        case_count: 3,
      },
      case: {
        eval_case_id: 'check-order-status',
        case_version: 'sha256:111',
        turn_count: 1,
        tool_call_count: 0,
        replaced: false,
      },
      source: { kind: 'session', session_id: 'b2b4a5d6-dead-beef-cafe-1234567890ab', ref: 'b2b4a5d6' },
      created_dataset: false,
      notes: [],
    }));
    const client = createFakeHubClient({
      transport: 'http',
      listAgents: async () => ({ schema: 'agents-list/v1', rows: [localAgentRow('file-creator-agent')], notes: [] }),
      listEvalDatasets: async (agent: string) => ({
        schema: 'eval-dataset-list/v1',
        agent,
        datasets: [
          {
            id: 'basic-dataset',
            name: 'basic-dataset',
            format: 'agents-cli',
            path: 'tests/eval/datasets/basic-dataset.json',
            version: 'a'.repeat(12),
            case_count: 2,
            tags: [],
          },
        ],
        notes: [],
      }),
      addEvalDatasetCase,
    });
    render(
      <PlatformQueryProvider client={client} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ThemeProvider>
          <MemoryRouter initialEntries={['/agents/file-creator-agent/playground']}>
            <SaveToDatasetDialog
              id="test-save-placeholder"
              app="file-creator-agent"
              open
              onClose={() => {}}
              sessionData={{ id: 'b2b4a5d6-dead-beef-cafe-1234567890ab', events: [] }}
              caseIdPlaceholder="check-order-status"
            />
          </MemoryRouter>
        </ThemeProvider>
      </PlatformQueryProvider>,
    );

    const input = (await waitFor(() => document.getElementById('test-save-placeholder-case-id'))) as HTMLInputElement;
    expect(input.value).toBe('');
    expect(input.placeholder).toBe('check-order-status');
    await waitFor(() => expect(screen.getByRole('button', { name: ACC_DATASET_SAVE_SUBMIT })).not.toBeDisabled());
    fireEvent.click(screen.getByRole('button', { name: ACC_DATASET_SAVE_SUBMIT }));
    await waitFor(() => expect(addEvalDatasetCase).toHaveBeenCalledTimes(1));
    expect(addEvalDatasetCase).toHaveBeenCalledWith(
      'file-creator-agent',
      'basic-dataset',
      expect.not.objectContaining({ case_id: expect.anything() }),
    );
  });

  it('normalizes variant app names with agentId when invalidating datasets on save', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const invalidateSpy = vi.spyOn(qc, 'invalidateQueries');
    const addEvalDatasetCase = vi.fn(async (agent: string, datasetId: string) => ({
      schema: 'eval-dataset-add-case/v1' as const,
      agent,
      dataset: {
        id: datasetId,
        name: 'basic-dataset',
        format: 'agents-cli',
        path: `tests/eval/datasets/${datasetId}.json`,
        version: 'sha256:abc',
        case_count: 3,
      },
      case: {
        eval_case_id: 'variant-case',
        case_version: 'sha256:111',
        turn_count: 1,
        tool_call_count: 0,
        replaced: false,
      },
      source: { kind: 'session', session_id: 's-var', ref: 's-var' },
      created_dataset: false,
      notes: [],
    }));
    const client = createFakeHubClient({
      transport: 'http',
      listAgents: async () => ({ schema: 'agents-list/v1', rows: [localAgentRow('file-creator-agent')], notes: [] }),
      listEvalDatasets: async (agent: string) => ({
        schema: 'eval-dataset-list/v1',
        agent,
        datasets: [
          {
            id: 'basic-dataset',
            name: 'basic-dataset',
            format: 'agents-cli',
            path: 'tests/eval/datasets/basic-dataset.json',
            version: 'a'.repeat(12),
            case_count: 2,
            tags: [],
          },
        ],
        notes: [],
      }),
      addEvalDatasetCase,
    });
    render(
      <PlatformQueryProvider client={client} queryClient={qc}>
        <ThemeProvider>
          <MemoryRouter initialEntries={['/agents/file-creator-agent__variant_1/playground']}>
            <SaveToDatasetDialog
              id="test-save-variant"
              app="file-creator-agent__variant_1"
              open
              onClose={() => {}}
              sessionData={{ id: 's-var', events: [] }}
            />
          </MemoryRouter>
        </ThemeProvider>
      </PlatformQueryProvider>,
    );

    await waitFor(() => expect(screen.getByRole('button', { name: ACC_DATASET_SAVE_SUBMIT })).not.toBeDisabled());
    invalidateSpy.mockClear();
    fireEvent.click(screen.getByRole('button', { name: ACC_DATASET_SAVE_SUBMIT }));
    await waitFor(() =>
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['hub', 'eval-datasets', 'file-creator-agent'] }),
    );
    expect(invalidateSpy).not.toHaveBeenCalledWith({
      queryKey: ['hub', 'eval-datasets', 'file-creator-agent__variant_1'],
    });
    invalidateSpy.mockRestore();
  });
});
