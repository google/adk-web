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

// The eval run routes: `startEvalRun` (`POST /agents/{a}/evals/run`) and `listEvalMetrics` (`GET /eval/metrics`)
// on the HTTP client, and the sample fleet's simulated job: it streams `eval-run-event/v1` lines as the hub stores them,
// answers 409 `job_running` while one runs and 404 with no local repo, and adds the run to the agent's list at the end.
import { describe, expect, it, vi } from 'vitest';
import { HttpHubClient } from '../HttpHubClient.ts';

const json = (status: number, body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));
const callOf = (fetchImpl: { mock: { calls: unknown[][] } }, index = 0) => fetchImpl.mock.calls[index] as [string, RequestInit];

describe('HttpHubClient eval run routes', () => {
  it('POSTs the dataset, metrics, trials, config, and case filters and checks the job_id reply', async () => {
    const fetchImpl = vi.fn(() => json(202, { job_id: 'eval-run-1-abc' }));
    const client = new HttpHubClient('/api/v1', fetchImpl);
    await expect(
      client.startEvalRun('bot', {
        dataset: 'evals/smoke.json',
        metrics: ['tool_trajectory', 'FINAL_RESPONSE_MATCH'],
        trials: 3,
        config: 'evals/test_config.json',
        case: ['paris*', 'greeting'],
        experiment: 'prompt-ab',
      }),
    ).resolves.toEqual({ job_id: 'eval-run-1-abc' });
    const [url, init] = callOf(fetchImpl);
    expect(url).toBe('/api/v1/agents/bot/evals/run');
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({
      dataset: 'evals/smoke.json',
      metrics: ['tool_trajectory', 'FINAL_RESPONSE_MATCH'],
      trials: 3,
      config: 'evals/test_config.json',
      case: ['paris*', 'greeting'],
      experiment: 'prompt-ab',
    });
  });

  it('leaves out what was not picked, so the command uses its own defaults', async () => {
    const fetchImpl = vi.fn(() => json(202, { job_id: 'j' }));
    await new HttpHubClient('/api/v1', fetchImpl).startEvalRun('bot', { dataset: undefined });
    expect(JSON.parse(String(callOf(fetchImpl)[1].body))).toEqual({});
  });

  it('exposes the running job_id on 409 job_running, the refusal on the team instance, and rejects a 202 without a job', async () => {
    const busy = new HttpHubClient('/api/v1', vi.fn(() => json(409, { error: { code: 'job_running', message: 'busy', job_id: 'eval-run-0' } })));
    await expect(busy.startEvalRun('bot')).rejects.toMatchObject({ status: 409, code: 'job_running', details: { job_id: 'eval-run-0' } });
    const team = new HttpHubClient('/api/v1', vi.fn(() => json(403, { error: { code: 'writes_refused', message: 'The team instance offers no cloud writes.' } })));
    await expect(team.startEvalRun('bot')).rejects.toMatchObject({ status: 403, code: 'writes_refused' });
    const bad = new HttpHubClient('/api/v1', vi.fn(() => json(202, {})));
    await expect(bad.startEvalRun('bot')).rejects.toMatchObject({ code: 'bad_response' });
  });

  it('reads eval-metric-list/v1 with full metadata and rejects any other document', async () => {
    const rich = {
      schema: 'eval-metric-list/v1' as const,
      metrics: [
        {
          name: 'rouge_1',
          kind: 'code' as const,
          execution: 'local' as const,
          direction: 'higher' as const,
          default_threshold: 0.8,
          aliases: ['response_match_score'],
          description: 'ROUGE-1 F-measure.',
        },
        {
          name: 'custom_code_check',
          kind: 'code' as const,
          custom: true,
          execution: 'local' as const,
          direction: 'higher' as const,
          default_threshold: 1,
          custom_function_file: 'evals/checks.py',
        },
        {
          name: 'custom_rubric_judge',
          kind: 'llm_judge' as const,
          custom: true,
          execution: 'local' as const,
          direction: 'higher' as const,
          default_threshold: 0.85,
          judge_model: 'gemini-2.5-pro',
        },
        { name: 'SAFETY', kind: 'hosted' as const, execution: 'vertex' as const, direction: 'higher' as const, default_threshold: null },
      ],
    };
    const fetchImpl = vi.fn(() => json(200, rich));
    await expect(new HttpHubClient('/api/v1', fetchImpl).listEvalMetrics()).resolves.toEqual(rich);
    expect(callOf(fetchImpl)[0]).toBe('/api/v1/eval/metrics');
    const agentFetch = vi.fn(() => json(200, rich));
    await expect(new HttpHubClient('/api/v1', agentFetch).listEvalMetrics(undefined, 'pirate-agent')).resolves.toEqual(rich);
    expect(callOf(agentFetch)[0]).toBe('/api/v1/eval/metrics?agent=pirate-agent');
    const wrong = new HttpHubClient('/api/v1', vi.fn(() => json(200, { schema: 'other/v1' })));
    await expect(wrong.listEvalMetrics()).rejects.toMatchObject({ code: 'bad_response' });
  });

  it('lists and saves eval experiments via GET/POST /agents/{agent}/evals/experiments', async () => {
    const record = {
      schema: 'eval-experiment/v1',
      experiment_id: 'trip-prompt-ab',
      display_name: 'Trip prompt A/B',
      dataset_id: 'trip_basics',
      dataset_version: 'sha256:8444',
      baseline_run_id: 'run-1',
      run_ids: ['run-1', 'run-2'],
      created_at: '2026-11-23T00:00:00Z',
      updated_at: '2026-11-23T00:00:00Z',
    };
    const listFetch = vi.fn(() => json(200, { schema: 'eval-experiments-list/v1', agent: 'bot', experiments: [record], notes: [] }));
    await expect(new HttpHubClient('/api/v1', listFetch).listEvalExperiments('bot')).resolves.toMatchObject({
      schema: 'eval-experiments-list/v1',
      agent: 'bot',
      experiments: [record],
    });
    expect(callOf(listFetch)[0]).toBe('/api/v1/agents/bot/evals/experiments');

    const saveFetch = vi.fn(() => json(201, record));
    const saveClient = new HttpHubClient('/api/v1', saveFetch);
    expect(saveClient.canSaveEvalExperiment()).toBe(true);
    await expect(
      saveClient.saveEvalExperiment('bot', {
        display_name: 'Trip prompt A/B',
        dataset_id: 'trip_basics',
        dataset_version: 'sha256:8444',
        run_ids: ['run-1', 'run-2'],
        baseline_run_id: 'run-1',
      }),
    ).resolves.toEqual(record);
    const [url, init] = callOf(saveFetch);
    expect(url).toBe('/api/v1/agents/bot/evals/experiments');
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({
      display_name: 'Trip prompt A/B',
      run_ids: ['run-1', 'run-2'],
      baseline_run_id: 'run-1',
    });

    const conflict = new HttpHubClient('/api/v1', vi.fn(() => json(409, { error: { code: 'already_exists', message: 'exists' } })));
    await expect(conflict.saveEvalExperiment('bot', { display_name: 'Trip prompt A/B', run_ids: ['run-1'] })).rejects.toMatchObject({
      status: 409,
      code: 'already_exists',
    });

    const refused = new HttpHubClient('/api/v1', vi.fn(() => json(403, { error: { code: 'writes_refused', message: 'remote' } })));
    await expect(refused.saveEvalExperiment('bot', { display_name: 'Trip prompt A/B', run_ids: ['run-1'] })).rejects.toMatchObject({
      status: 403,
      code: 'writes_refused',
    });

    const bad = new HttpHubClient('/api/v1', vi.fn(() => json(201, { schema: 'other/v1' })));
    await expect(bad.saveEvalExperiment('bot', { display_name: 'Trip prompt A/B', run_ids: ['run-1'] })).rejects.toMatchObject({
      status: 201,
      code: 'bad_response',
    });
  });

  it('shows and updates eval experiments via GET/PATCH /agents/{agent}/evals/experiments/{id}', async () => {
    const record = {
      schema: 'eval-experiment/v1',
      experiment_id: 'trip-prompt-ab',
      display_name: 'Trip prompt A/B',
      dataset_id: 'trip_basics',
      dataset_version: 'sha256:8444',
      baseline_run_id: 'run-2',
      run_ids: ['run-1', 'run-2'],
      created_at: '2026-11-23T00:00:00Z',
      updated_at: '2026-11-24T00:00:00Z',
    };
    const showFetch = vi.fn(() => json(200, record));
    await expect(new HttpHubClient('/api/v1', showFetch).getEvalExperiment('bot', 'trip-prompt-ab')).resolves.toEqual(record);
    expect(callOf(showFetch)[0]).toBe('/api/v1/agents/bot/evals/experiments/trip-prompt-ab');

    const missing = new HttpHubClient('/api/v1', vi.fn(() => json(404, { error: { code: 'not_found', message: 'missing' } })));
    await expect(missing.getEvalExperiment('bot', 'nope')).rejects.toMatchObject({ status: 404, code: 'not_found' });

    const patchFetch = vi.fn(() => json(200, { ...record, baseline_run_id: null }));
    await expect(
      new HttpHubClient('/api/v1', patchFetch).updateEvalExperiment('bot', 'trip-prompt-ab', {
        run_ids: ['run-1', 'run-2'],
        baseline_run_id: null,
      }),
    ).resolves.toMatchObject({ experiment_id: 'trip-prompt-ab', baseline_run_id: null });
    const [patchUrl, patchInit] = callOf(patchFetch);
    expect(patchUrl).toBe('/api/v1/agents/bot/evals/experiments/trip-prompt-ab');
    expect(patchInit.method).toBe('PATCH');
    expect(JSON.parse(String(patchInit.body))).toEqual({
      run_ids: ['run-1', 'run-2'],
      baseline_run_id: null,
    });

    const refused = new HttpHubClient('/api/v1', vi.fn(() => json(403, { error: { code: 'writes_refused', message: 'remote' } })));
    await expect(refused.updateEvalExperiment('bot', 'trip-prompt-ab', { baseline_run_id: null })).rejects.toMatchObject({
      status: 403,
      code: 'writes_refused',
    });

    const badPatch = new HttpHubClient('/api/v1', vi.fn(() => json(200, { schema: 'other/v1' })));
    await expect(badPatch.updateEvalExperiment('bot', 'trip-prompt-ab', { baseline_run_id: null })).rejects.toMatchObject({
      status: 200,
      code: 'bad_response',
    });
  });

  it('deletes a saved experiment via DELETE /agents/{agent}/evals/experiments/{id} (#1884)', async () => {
    const deleteFetch = vi.fn(() => json(200, { schema: 'eval-experiment-delete/v1', experiment_id: 'trip-prompt-ab', deleted: true }));
    await expect(new HttpHubClient('/api/v1', deleteFetch).deleteEvalExperiment('bot', 'trip-prompt-ab')).resolves.toEqual({
      schema: 'eval-experiment-delete/v1',
      experiment_id: 'trip-prompt-ab',
      deleted: true,
    });
    const [url, init] = callOf(deleteFetch);
    expect(url).toBe('/api/v1/agents/bot/evals/experiments/trip-prompt-ab');
    expect(init.method).toBe('DELETE');

    const refused = new HttpHubClient('/api/v1', vi.fn(() => json(403, { error: { code: 'writes_refused', message: 'remote' } })));
    await expect(refused.deleteEvalExperiment('bot', 'trip-prompt-ab')).rejects.toMatchObject({ status: 403, code: 'writes_refused' });

    const missing = new HttpHubClient('/api/v1', vi.fn(() => json(404, { error: { code: 'not_found', message: 'missing' } })));
    await expect(missing.deleteEvalExperiment('bot', 'nope')).rejects.toMatchObject({ status: 404, code: 'not_found' });

    const bad = new HttpHubClient('/api/v1', vi.fn(() => json(200, { schema: 'other/v1' })));
    await expect(bad.deleteEvalExperiment('bot', 'trip-prompt-ab')).rejects.toMatchObject({ status: 200, code: 'bad_response' });
  });

  it('adds manual prompt cases and removes eval cases via POST/DELETE /agents/{agent}/evals/datasets/{id}/cases', async () => {
    const addedDoc = {
      schema: 'eval-dataset-add-case/v1',
      agent: 'bot',
      dataset: {
        id: 'smoke',
        name: 'Smoke',
        format: 'agents-cli',
        path: 'tests/eval/datasets/smoke.json',
        version: 'b'.repeat(12),
        case_count: 1,
      },
      case: {
        eval_case_id: 'manual_case',
        case_version: 'c'.repeat(12),
        turn_count: 1,
        tool_call_count: 0,
        replaced: false,
      },
      source: { kind: 'manual', session_id: '', ref: 'manual' },
      created_dataset: false,
    };
    const manualFetch = vi.fn(() => json(201, addedDoc));
    await expect(
      new HttpHubClient('/api/v1', manualFetch).addEvalDatasetCase('bot', 'smoke', {
        prompt: 'Check status',
        expected_response: 'All green',
        case_id: 'manual_case',
        overwrite: true,
      }),
    ).resolves.toEqual(addedDoc);
    const [manualUrl, manualInit] = callOf(manualFetch);
    expect(manualUrl).toBe('/api/v1/agents/bot/evals/datasets/smoke/cases');
    expect(JSON.parse(String(manualInit.body))).toEqual({
      prompt: 'Check status',
      expected_response: 'All green',
      case_id: 'manual_case',
      overwrite: true,
    });

    const removedDoc = {
      schema: 'eval-dataset-remove-case/v1',
      agent: 'bot',
      dataset: {
        id: 'smoke',
        name: 'Smoke',
        format: 'agents-cli',
        path: 'tests/eval/datasets/smoke.json',
        version: 'd'.repeat(12),
        case_count: 0,
      },
      removed_case_id: 'manual_case',
    };
    const delFetch = vi.fn(() => json(200, removedDoc));
    await expect(new HttpHubClient('/api/v1', delFetch).removeEvalDatasetCase('bot', 'smoke', 'manual_case')).resolves.toEqual(removedDoc);
    const [delUrl, delInit] = callOf(delFetch);
    expect(delUrl).toBe('/api/v1/agents/bot/evals/datasets/smoke/cases/manual_case');
    expect(delInit.method).toBe('DELETE');

    const missingDel = new HttpHubClient('/api/v1', vi.fn(() => json(404, { error: { code: 'not_found', message: 'missing' } })));
    await expect(missingDel.removeEvalDatasetCase('bot', 'smoke', 'nope')).rejects.toMatchObject({
      status: 404,
      code: 'not_found',
    });

    const badDel = new HttpHubClient('/api/v1', vi.fn(() => json(200, { schema: 'other/v1' })));
    await expect(badDel.removeEvalDatasetCase('bot', 'smoke', 'manual_case')).rejects.toMatchObject({
      status: 200,
      code: 'bad_response',
    });
  });

  it('lists and appends trajectory labels via GET/POST /agents/{agent}/evals/runs/{run_id}/labels', async () => {
    const label = {
      annotation_id: '01J00000000000000000000001',
      trajectory_id: 'eval:run-1:case_1:0',
      key: 'label/review',
      producer: { type: 'HUMAN' as const, identifier: 'user:alice@example.com' },
      verdict: 'POSITIVE' as const,
      score: 1,
      comment: 'Helpful and accurate',
      data: { role: 'ANNOTATOR' as const, judge_visible: false },
      references: { run_id: 'run-1', case_id: 'case_1' },
      tags: ['clear'],
      create_time: '2026-11-30T12:00:00Z',
    };
    const listDoc = {
      schema: 'eval-labels-list/v1' as const,
      run_id: 'run-1',
      labels: [label],
      label_sources: { [label.annotation_id]: ['local:artifacts/labels/human/alice@example.com.jsonl'] },
      superseded_ids: [],
      total_count: 1,
      active_count: 1,
      sources: ['local:artifacts/labels/human/alice@example.com.jsonl'],
      notes: [],
    };
    const listFetch = vi.fn(() => json(200, listDoc));
    const client = new HttpHubClient('/api/v1', listFetch);
    await expect(
      client.listEvalLabels('bot', 'run-1', { case: 'case_1', trial: 0, include_superseded: true, refresh: true }),
    ).resolves.toEqual(listDoc);
    expect(callOf(listFetch)[0]).toBe('/api/v1/agents/bot/evals/runs/run-1/labels?case=case_1&trial=0&include_superseded=1&refresh=1');

    const createDoc = {
      schema: 'eval-annotate/v1' as const,
      run_id: 'run-1',
      labels_file: 'artifacts/labels/human/alice@example.com.jsonl',
      label,
    };
    const createFetch = vi.fn(() => json(201, createDoc));
    const createClient = new HttpHubClient('/api/v1', createFetch);
    expect(createClient.canCreateEvalLabel()).toBe(true);
    await expect(
      createClient.createEvalLabel('bot', 'run-1', {
        case_id: 'case_1',
        trial_index: 0,
        verdict: 'POSITIVE',
        score: 1,
        reason: 'Helpful and accurate',
        tags: ['clear'],
        step_number: 2,
        action_id: 'call_1',
        blind: true,
      }),
    ).resolves.toEqual(createDoc);
    const [url, init] = callOf(createFetch);
    expect(url).toBe('/api/v1/agents/bot/evals/runs/run-1/labels');
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({
      case_id: 'case_1',
      trial_index: 0,
      verdict: 'POSITIVE',
      score: 1,
      reason: 'Helpful and accurate',
      tags: ['clear'],
      step_number: 2,
      action_id: 'call_1',
      blind: true,
    });

    const refused = new HttpHubClient('/api/v1', vi.fn(() => json(403, { error: { code: 'writes_refused', message: 'remote' } })));
    await expect(refused.createEvalLabel('bot', 'run-1', { case_id: 'case_1', verdict: 'POSITIVE' })).rejects.toMatchObject({
      status: 403,
      code: 'writes_refused',
    });

    const bad = new HttpHubClient('/api/v1', vi.fn(() => json(201, { schema: 'other/v1' })));
    await expect(bad.createEvalLabel('bot', 'run-1', { case_id: 'case_1', verdict: 'POSITIVE' })).rejects.toMatchObject({
      status: 201,
      code: 'bad_response',
    });
  });
});
