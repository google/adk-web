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
 * Single Batch fallback on `EvalRun` (`evalRunModel.ts`):
 * `batch_id ?? chosenExperimentName ?? jobId ?? null`. A remote run whose `experiment` string is its own job name
 * leaves `experimentName` null and falls through to `jobId`; `runId` stays canonical (no retired
 * `<job>@<fingerprint>@<dataset>` id). An old `?experiment=` folder link becomes All runs' dataset or batch filter.
 */
import { describe, expect, it } from 'vitest';
import { decodeEvalRun } from '../../../../platform/evals/evalRunModel.ts';
import { legacyFolderFilters } from '../experimentFilters.ts';
import { buildModel } from '../../../../platform/evals/experimentStats.ts';

const doc = (id: string, over: Record<string, unknown> = {}) => ({
  run_id: id,
  state: 'COMPLETED',
  engine: 'agents-cli',
  experiment: null,
  created_at: '2026-09-03T07:00:00Z',
  agent: { name: 'billing', model: 'gemini-x' },
  dataset: { id: 'billing', name: 'billing' },
  metrics: [{ name: 'reward', mean: 0.5 }],
  counts: { total: 4, passed: 2, failed: 2, errored: 0, infra_excluded: 0 },
  usage: {},
  labels: { fingerprint: id.slice(-4).padEnd(4, '0') },
  ...over,
});

const runsFor = (...docs: Record<string, unknown>[]) => buildModel(docs.map((d) => decodeEvalRun(d)!)).runs;

describe('EvalRun batchId and experimentName (one Batch fallback)', () => {
  const harbor = (job: string, fp: string, over: Record<string, unknown> = {}) =>
    doc(`harbor-${job}-${fp}`, {
      engine: 'harbor',
      experiment: job,
      labels: { fingerprint: fp },
      dataset: { id: 'tb', name: 'tb' },
      ...over,
    });

  it('is null for a run with no batch, experiment, or Harbor job', () => {
    for (const exp of [null, '', '  ']) {
      const r = decodeEvalRun(doc('r1', { experiment: exp }))!;
      expect(r.experimentName).toBeNull();
      expect(r.batchId).toBeNull();
    }
  });

  it('keeps an explicit trimmed experiment string on an agents-cli run as both experimentName and batchId', () => {
    const r = decodeEvalRun(doc('r1', { experiment: ' retrieval-fix ' }))!;
    expect(r.experimentName).toBe('retrieval-fix');
    expect(r.batchId).toBe('retrieval-fix');
  });

  it('treats a Harbor run whose experiment equals its job name as experimentName=null and batchId=job', () => {
    const r = decodeEvalRun(harbor('nightly', '0123456789ab'))!;
    expect(r.jobId).toBe('nightly');
    expect(r.experimentName).toBeNull();
    expect(r.batchId).toBe('nightly');
    // Canonical runId replaces the retired `<job>@<fingerprint>@<dataset>` id.
    expect(r.runId).toBe('harbor-nightly-0123456789ab');
  });

  it('reads jobId from a job label before the run id, and from the id for a dataset suffix', () => {
    expect(decodeEvalRun(doc('x', { engine: 'harbor', labels: { job: 'weekly', fingerprint: 'abc' } }))!.jobId).toBe('weekly');
    expect(decodeEvalRun(doc('harbor-my-job-0123456789ab-tb-fast', { engine: 'harbor', labels: { fingerprint: '0123456789ab' } }))!.jobId).toBe('my-job');
    expect(decodeEvalRun(doc('harbor-my-job-0123456789ab', { engine: 'harbor', labels: {} }))!.jobId).toBe('my-job');
    expect(decodeEvalRun(doc('harbor-nightly-0123456789ab', { engine: 'agents-cli' }))!.jobId).toBeNull();
  });

  it('keeps a Harbor experiment string that differs from its job name over the job name', () => {
    const r = decodeEvalRun(harbor('weekly', 'ba9876543210', { experiment: 'sweep' }))!;
    expect(r.experimentName).toBe('sweep');
    expect(r.batchId).toBe('sweep');
  });

  it('puts a Harbor run whose job it cannot read into default experimentName=null', () => {
    const r = decodeEvalRun(doc('r1', { engine: 'harbor', experiment: 'job-r1' }))!;
    expect(r.experimentName).toBeNull();
    expect(r.batchId).toBeNull();
  });

  it('reads batch_id first over experiment and jobId (eval-runs spec)', () => {
    const [a, b] = runsFor(
      doc('r1', { batch_id: 'trip-ab', experiment: 'old' }),
      harbor('nightly', '0123456789ab', { batch_id: 'nightly-sweep' }),
    );
    expect(a.batchId).toBe('trip-ab');
    expect(b.batchId).toBe('nightly-sweep');
  });
});

describe('legacyFolderFilters', () => {
  const runs = runsFor(
    doc('r1'),
    doc('r2', { experiment: 'sweep' }),
    doc('r3', { experiment: 'sweep', dataset: { id: 'smoke', name: 'smoke' } }),
    doc('r4', { dataset: { id: 'smoke', name: 'smoke' } }),
  );
  const at = (search: string) => legacyFolderFilters(runs, new URLSearchParams(search));

  it('is null when the URL names no folder', () => {
    expect(at('')).toBeNull();
  });

  it('turns a default folder (named after its dataset) into the dataset filter', () => {
    expect(at('experiment=billing')).toEqual({ experiment: null, experimentDataset: null, datasetName: 'billing' });
  });

  it('turns a named folder into the batch filter, with its dataset when the link gave one', () => {
    expect(at('experiment=sweep')).toEqual({ experiment: null, experimentDataset: null, batch: 'sweep' });
    expect(at('experiment=sweep&experimentDataset=smoke')).toEqual({ experiment: null, experimentDataset: null, batch: 'sweep', datasetName: 'smoke' });
  });

  it('opens All runs for a name that matches nothing', () => {
    expect(at('experiment=nope')).toEqual({ experiment: null, experimentDataset: null });
  });
});
