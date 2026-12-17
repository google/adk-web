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
 * The Runs list's numeric and date filters: parsed from and written to the URL as `min..max`, and a
 * run kept only when it has a value inside every range set.
 */
import { describe, expect, it } from 'vitest';
import {
  activeRangeCount,
  experimentFacts,
  formatDates,
  formatRange,
  matchesRanges,
  parseDates,
  parseRange,
  rangeFiltersFromParams,
  type RangeFilters,
} from '../experimentFilters.ts';
import { decodeEvalRun, groupTrialsByCase, type EvalRun, type TrialRecord } from '../../../../platform/evals/evalRunModel.ts';
import { buildModel } from '../../../../platform/evals/experimentStats.ts';

const NONE: RangeFilters = {
  score: { min: null, max: null },
  cost: { min: null, max: null },
  tokens: { min: null, max: null },
  started: { from: null, to: null },
};

const trial = (name: string, over: Partial<TrialRecord> = {}): TrialRecord => ({
  trial: `${name}__1`,
  case: name,
  dataset: 'tb',
  candidate: { fingerprint: 'aaa', harness: 'coding-agent', model: 'gemini-x' },
  rewards: { reward: 1 },
  exception: null,
  excluded: null,
  started_at: '2026-10-05T10:00:00Z',
  trajectory_id: `harbor:j:${name}__1`,
  cost_usd: 0.2,
  tokens: { input: 900, output: 100 },
  ...over,
});

const runWithTrials = (trials: TrialRecord[]): EvalRun => {
  const base = decodeEvalRun({
    run_id: 'harbor-j-aaa',
    state: 'COMPLETED',
    engine: 'harbor',
    created_at: '2026-10-05T10:00:00Z',
    agent: { name: 'coding-agent', harness: 'coding-agent', model: 'gemini-x' },
    dataset: { id: 'tb', name: 'tb' },
    labels: { fingerprint: 'aaa', job: 'j' },
  })!;
  return { ...base, trials, cases: groupTrialsByCase(trials) };
};

describe('range filters', () => {
  it.each([
    ['..0.5', { min: null, max: 0.5 }],
    ['0.1..', { min: 0.1, max: null }],
    ['0.1..0.9', { min: 0.1, max: 0.9 }],
    ['abc..1', { min: null, max: 1 }],
    [null, { min: null, max: null }],
  ])('reads %s from the URL', (raw, range) => {
    expect(parseRange(raw)).toEqual(range);
  });

  it('writes a range back as the URL holds it, or nothing when it is open', () => {
    expect(formatRange({ min: null, max: 0.5 })).toBe('..0.5');
    expect(formatRange({ min: null, max: null })).toBeNull();
    expect(formatDates({ from: '2026-10-01', to: null })).toBe('2026-10-01..');
    expect(parseDates('2026-10-01..not-a-day')).toEqual({ from: '2026-10-01', to: null });
  });

  it('reads every filter from the URL and counts the ones set', () => {
    const f = rangeFiltersFromParams(new URLSearchParams('score=..0.5&tokens=1000..&started=2026-10-01..2026-10-31'));
    expect(f.score.max).toBe(0.5);
    expect(f.tokens.min).toBe(1000);
    expect(f.started).toEqual({ from: '2026-10-01', to: '2026-10-31' });
    expect(activeRangeCount(f)).toBe(3);
    expect(activeRangeCount(NONE)).toBe(0);
  });

  it('takes a run’s score, cost and tokens per billed trial and its start', () => {
    const model = buildModel([
      runWithTrials([trial('a'), trial('b', { rewards: { reward: 0 }, cost_usd: 0.4, tokens: { input: 1800, output: 200 } })]),
    ]);
    const [exp] = model.runs;
    expect(experimentFacts(exp, model.stats(exp, 'reward'))).toEqual({
      score: 0.5,
      cost: expect.closeTo(0.3, 9),
      tokens: 1500,
      started: '2026-10-05T10:00:00Z',
    });
  });

  it('takes a run listed without trials from its totals', () => {
    const listed = decodeEvalRun({
      run_id: 'harbor-j-aaa',
      state: 'COMPLETED',
      engine: 'harbor',
      created_at: '2026-10-05T10:00:00Z',
      agent: { name: 'coding-agent', harness: 'coding-agent', model: 'gemini-x' },
      dataset: { id: 'tb', name: 'tb' },
      counts: { total: 4, passed: 2, failed: 1, errored: 1, infra_excluded: 0 },
      metrics: [{ name: 'reward', mean: 0.5 }],
      usage: { cost_usd: 2, input_tokens: 3000, output_tokens: 1000 },
      labels: { fingerprint: 'aaa', job: 'j' },
    })!;
    const model = buildModel([listed]);
    const [exp] = model.runs;
    // 3 completed non-errored trials (2 passed + 1 failed; 1 errored excluded from per-trial denominator).
    const facts = experimentFacts(exp, model.stats(exp, 'reward'));
    expect(facts.score).toBe(0.5);
    expect(facts.cost).toBeCloseTo(2 / 3, 8);
    expect(facts.tokens).toBeCloseTo(4000 / 3, 6);
    expect(facts.started).toBe('2026-10-05T10:00:00Z');
  });

  it.each<[string, Partial<RangeFilters>, boolean]>([
    ['no filter', {}, true],
    ['score below', { score: { min: null, max: 0.6 } }, true],
    ['score above', { score: { min: 0.6, max: null } }, false],
    ['cost range', { cost: { min: 0.1, max: 0.3 } }, true],
    ['tokens cap', { tokens: { min: null, max: 999 } }, false],
    ['started inside', { started: { from: '2026-10-05', to: '2026-10-05' } }, true],
    ['started before', { started: { from: null, to: '2026-10-04' } }, false],
  ])('%s', (_, change, kept) => {
    const facts = { score: 0.5, cost: 0.2, tokens: 1000, started: '2026-10-05T10:00:00Z' };
    expect(matchesRanges(facts, { ...NONE, ...change })).toBe(kept);
  });

  it('leaves out a run with no value for a range that is set', () => {
    const facts = { score: null, cost: null, tokens: null, started: null };
    expect(matchesRanges(facts, NONE)).toBe(true);
    expect(matchesRanges(facts, { ...NONE, score: { min: null, max: 1 } })).toBe(false);
    expect(matchesRanges(facts, { ...NONE, started: { from: '2026-01-01', to: null } })).toBe(false);
  });
});
