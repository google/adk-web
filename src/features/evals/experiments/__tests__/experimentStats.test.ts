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
 * The experiment model against Substrate Quality's reference values: Python's Mersenne Twister, the stratified
 * permutation p on Substrate's golden strata (cli/extensions/substrate/scripts/ui/app/sim-stats.test.mjs), the
 * scoring rules, the per-case colour rule and the fixture behind route 6's adapter.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import compareRules from '../../../../hub/contracts/eval-compare-rules.json';
import { describe, expect, it, vi } from 'vitest';
import {
  ADK_EXP_VERDICT_WORD_BETTER,
  ADK_EXP_VERDICT_WORD_SAME,
  ADK_EXP_VERDICT_WORD_UNCLEAR,
  ADK_EXP_VERDICT_WORD_WORSE,
} from '../../../../copy/eval.ts';
import { fixtureAgentEvals } from '../../../../platform/evals/evalsFixture.ts';
import { HAS_OPTIONAL_MODULES } from '../../../../hub/testing/hasOptionalModules.ts';
import { getAgentEvals } from '../../../../platform/evals/evalsSource.ts';
import { createFixtureHubClient } from '../../../../hub/index.ts';
import {
  agentErrorRateFromCounts,
  agentErrorsFromCounts,
  decodeEvalRun,
  decodeEvalRunsDoc,
  groupTrialsByCase,
  type EvalRun,
  type TrialCandidate,
  type TrialRecord,
} from '../../../../platform/evals/evalRunModel.ts';
import {
  INFRA_EXCEPTIONS,
  NOISE_P,
  P_EARLY_STOP_CHECKPOINTS,
  P_EARLY_STOP_MIN_STRATA,
  P_ITERATIONS,
  P_SEED,
  PyRandom,
  agentErrorComparison,
  agentErrorRateOf,
  buildModel,
  caseStats,
  chipOf,
  compare,
  compareRuns,
  completedTrialsOf,
  classify,
  defaultBaseline,
  formatEvalMetricDelta,
  formatEvalMetricValue,
  isBestEligible,
  isEvalMetricDeltaSignificant,
  perTrialUsageOf,
  rankByHeadline,
  compareRunChipLabel,
  runDisplayName,
  runName,
  runStats,
  tokensPerTrial,
  filterCases,
  pairedInterval,
  rangeVerdict,
  significance,
  sortCases,
  stratifiedPermutationP,
  type CaseStats,
  type RunStats,
} from '../../../../platform/evals/experimentStats.ts';
import { duration } from '../ExperimentBits.tsx';
import { orderedCases, type ResultsContext } from '../ExperimentResults.tsx';

interface MakeRunOpts {
  runId?: string;
  source?: string;
  job?: string;
  dataset?: string;
  started?: string;
  finished?: boolean;
  verdict?: 'PASS' | 'FAIL' | 'INCONCLUSIVE';
  candidate?: Partial<TrialCandidate>;
  metrics?: { name: string; mean?: number | null; direction?: 'higher' | 'lower' }[];
  counts?: Record<string, number>;
  usage?: Record<string, number>;
  trials?: TrialRecord[];
}

function makeRun(opts: MakeRunOpts = {}): EvalRun {
  const runId = opts.runId ?? 'r';
  const cand = opts.candidate ?? opts.trials?.[0]?.candidate;
  const dataset = opts.dataset ?? opts.trials?.[0]?.dataset ?? 'd';
  const base = decodeEvalRun({
    run_id: runId,
    state: opts.finished === false ? 'RUNNING' : 'COMPLETED',
    ...(opts.verdict ? { verdict: opts.verdict } : {}),
    engine: opts.source ?? 'harbor',
    source: opts.source ?? 'harbor',
    created_at: opts.started ?? '2026-10-01T00:00:00Z',
    ...(opts.candidate?.name ? { display_name: opts.candidate.name } : {}),
    agent: {
      name: cand?.harness ?? 'h',
      harness: cand?.harness ?? 'h',
      model: cand?.model ?? 'm',
    },
    dataset: { id: dataset, name: dataset },
    metrics: opts.metrics ?? [],
    ...(opts.counts ? { counts: opts.counts } : {}),
    ...(opts.usage ? { usage: opts.usage } : {}),
    labels: {
      fingerprint: cand?.fingerprint ?? runId,
      ...(opts.job ? { job: opts.job } : {}),
      ...(cand?.baseline ? { baseline: 'true' } : {}),
    },
  })!;
  if (!opts.trials?.length) return base;
  return { ...base, trials: opts.trials, cases: groupTrialsByCase(opts.trials) };
}

interface GoldenVector {
  name: string;
  strata: [number[], number[]][];
  expected_p: number | null;
  expected_p_500_seed_7?: number;
}
const GOLDEN_VECTORS = compareRules.golden_vectors as GoldenVector[];

const trial = (over: Partial<TrialRecord>): TrialRecord => ({
  trial: 'c__AAAAAAA',
  case: 'c',
  dataset: 'd',
  candidate: { fingerprint: 'f', harness: 'h', model: 'm' },
  rewards: { reward: 1 },
  exception: null,
  excluded: null,
  started_at: '2026-10-01T00:00:00Z',
  trajectory_id: 'harbor:j:c__AAAAAAA',
  ...over,
});

const stats = (values: number[]): CaseStats => ({
  case: 'c',
  rows: [],
  values,
  counts: { ok: values.length, agent: 0, infra: 0, excluded: 0 },
  total: values.length,
  n: values.length,
  mean: values.reduce((a, b) => a + b, 0) / values.length,
  min: Math.min(...values),
  max: Math.max(...values),
  cost: null,
  seconds: null,
});

describe('permutation test parity with Substrate', () => {
  it("is Python's Mersenne Twister, so a seed gives Python's draws and shuffles", () => {
    const rng = new PyRandom(0);
    expect(rng.random()).toBe(0.8444218515250481);
    expect(rng.random()).toBe(0.7579544029403025);
    expect(rng.random()).toBe(0.420571580830845);
    const list = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
    new PyRandom(0).shuffle(list);
    expect(list).toEqual([7, 8, 1, 5, 3, 4, 2, 0, 9, 6]);
  });

  it('reads permutation constants, verdict words and infra exceptions from the shared eval-compare-rules contract', () => {
    expect(P_ITERATIONS).toBe(compareRules.permutation.iterations);
    expect(P_SEED).toBe(compareRules.permutation.seed);
    expect(NOISE_P).toBe(compareRules.permutation.alpha);
    expect(P_EARLY_STOP_MIN_STRATA).toBe(compareRules.permutation.early_stop_min_strata);
    expect([...P_EARLY_STOP_CHECKPOINTS]).toEqual(compareRules.permutation.early_stop_checkpoints);
    expect(INFRA_EXCEPTIONS).toEqual(new Set([...compareRules.infra_exceptions.rig, ...compareRules.infra_exceptions.verifier]));
    expect(ADK_EXP_VERDICT_WORD_BETTER).toBe(compareRules.verdicts.better);
    expect(ADK_EXP_VERDICT_WORD_WORSE).toBe(compareRules.verdicts.worse);
    expect(ADK_EXP_VERDICT_WORD_SAME).toBe(compareRules.verdicts.same);
    expect(ADK_EXP_VERDICT_WORD_UNCLEAR).toBe(compareRules.verdicts.unclear);
  });

  it('keeps vendored eval-compare-rules.json in sync with schemas/eval-compare-rules.json', () => {
    const here = path.dirname(fileURLToPath(import.meta.url));
    const upstream = path.resolve(here, '../../../../../schemas/eval-compare-rules.json');
    const vendored = path.resolve(here, '../../../../hub/contracts/eval-compare-rules.json');
    expect(fs.readFileSync(vendored, 'utf8')).toBe(fs.readFileSync(upstream, 'utf8'));
  });

  for (const vec of GOLDEN_VECTORS) {
    it(`matches shared contract vector "${vec.name}"`, () => {
      const got = stratifiedPermutationP(vec.strata);
      if (vec.expected_p === null) expect(got).toBeNull();
      else expect(got).toBeCloseTo(vec.expected_p, 12);
      if (vec.expected_p_500_seed_7 !== undefined) {
        expect(stratifiedPermutationP(vec.strata, 500, 7)).toBeCloseTo(vec.expected_p_500_seed_7, 12);
      }
    });
  }
});

describe('paired interval', () => {
  it('is the t-interval of the per-case changes', () => {
    // mean 0.2, sd 0.1, n 4: half-width 3.182 * 0.1 / 2
    const [lo, hi] = pairedInterval([0.1, 0.3, 0.1, 0.3])!;
    expect(lo).toBeCloseTo(0.2 - 3.182 * 0.11547 / 2, 3);
    expect(hi).toBeCloseTo(0.2 + 3.182 * 0.11547 / 2, 3);
    expect(pairedInterval([0.5])).toBeNull();
  });
});

describe('compare intervals', () => {
  it('gives the paired interval of the reward and cost changes over shared cases', () => {
    const arm = (means: number[], costs: number[]) =>
      ({ cases: new Map(means.map((m, i) => [`c${i}`, { ...stats([m]), cost: costs[i] }])) }) as unknown as RunStats;
    const cmp = compare(arm([0.5, 0.5, 0.5, 0.5], [1, 1, 1, 1]), arm([0.6, 0.8, 0.6, 0.8], [2, 4, 2, 4]), 50);
    expect(cmp.deltaCi![0]).toBeCloseTo(pairedInterval([0.1, 0.3, 0.1, 0.3])![0], 9);
    expect(cmp.costCi![0]).toBeLessThan(cmp.cost!);
    expect(cmp.costCi![1]).toBeGreaterThan(cmp.cost!);
    expect(compare(arm([0.5], [1]), arm([0.9], [2]), 50).deltaCi).toBeNull();
  });
});

describe('scoring', () => {
  it('blames the rig for infrastructure exceptions and the agent for the rest; an exclusion wins', () => {
    expect(classify(trial({}))).toBe('ok');
    expect(classify(trial({ exception: 'EnvironmentStartTimeoutError' }))).toBe('infra');
    expect(classify(trial({ exception: 'AgentTimeoutError' }))).toBe('agent');
    expect(classify(trial({ exception: 'AgentTimeoutError', excluded: 'flaky task' }))).toBe('excluded');
  });

  it('leaves unscored agent errors and infra errors out of scores (never imputing 0)', () => {
    const exp = makeRun({
      runId: 'r',
      source: 'harbor',
      job: 'j',
      trials: [
        trial({ trial: 'c__1', rewards: { reward: 1 } }),
        trial({ trial: 'c__2', rewards: null, exception: 'AgentTimeoutError' }),
        trial({ trial: 'c__3', rewards: null, exception: 'EnvironmentStartTimeoutError' }),
      ],
    });
    const s = caseStats(exp, 'c', 'reward');
    expect(s.values).toEqual([1]);
    expect(s.counts).toEqual({ ok: 1, agent: 1, infra: 1, excluded: 0 });
  });

  it('leaves a crashed trial out of both lower-is-better and quality metrics (one rule: unscored has no score)', () => {
    const trials = [
      trial({ trial: 'a__0', case: 'a', rewards: { rouge_1: 0.2, token_usage: 3000, invocation_duration: 30 } }),
      trial({ trial: 'b__0', case: 'b', rewards: { rouge_1: 0.1, token_usage: 4000, invocation_duration: 40 } }),
      trial({ trial: 'c__0', case: 'c', rewards: { rouge_1: 0.3, token_usage: 5000, invocation_duration: 50 } }),
      trial({ trial: 'd__0', case: 'd', rewards: null, exception: '/run_sse failed on turn 0: ConnectionError: Read timed out.' }),
    ];
    const run = makeRun({
      runId: 'r',
      source: 'local',
      metrics: [
        { name: 'token_usage', direction: 'lower' },
        { name: 'invocation_duration', direction: 'lower' },
        { name: 'rouge_1', direction: 'higher' },
      ],
      trials,
    });
    const model = buildModel([run]);
    const [exp] = model.runs;
    expect(model.stats(exp, 'token_usage').score).toBeCloseTo(4000, 10);
    expect(model.stats(exp, 'invocation_duration').score).toBeCloseTo(40, 10);
    expect(model.stats(exp, 'token_usage').counts.agent).toBe(1);
    expect(model.stats(exp, 'rouge_1').score).toBeCloseTo(0.6 / 3, 10);

    // Against a run where every case finished, the crashed case is missing from the candidate: no fake delta.
    const baseline = makeRun({
      runId: 'b',
      source: 'local',
      started: '2026-09-30T00:00:00Z',
      metrics: [
        { name: 'token_usage', direction: 'lower' },
        { name: 'invocation_duration', direction: 'lower' },
        { name: 'rouge_1', direction: 'higher' },
      ],
      trials: [...trials.slice(0, 3), trial({ trial: 'd__b', case: 'd', rewards: { rouge_1: 0.4, token_usage: 2000, invocation_duration: 20 } })],
    });
    const both = buildModel([baseline, run]);
    const base = both.byId.get('b')!;
    const cand = both.byId.get('r')!;
    const cmp = both.comparison(base, cand, 'token_usage');
    expect(cmp.missingInCandidate).toEqual(['d']);
    expect(cmp.delta).toBeCloseTo(0, 10);
    const cmpQuality = both.comparison(base, cand, 'rouge_1');
    expect(cmpQuality.missingInCandidate).toEqual(['d']);
    expect(cmpQuality.delta).toBeCloseTo(0, 10);
  });

  it('computes run score as the mean over scored trials and formats sub-10s durations (#213, #215)', () => {
    const exp = makeRun({
      runId: 'r',
      source: 'substrate',
      job: 'customer-support-eval',
      trials: [
        trial({ trial: 'c1__1', case: 'c1', rewards: { reward: 1 } }),
        trial({ trial: 'c1__2', case: 'c1', rewards: { reward: 1 } }),
        trial({ trial: 'c1__3', case: 'c1', rewards: null, exception: 'AgentTimeoutError' }),
        trial({ trial: 'c2__1', case: 'c2', rewards: { reward: 0.5 } }),
        trial({ trial: 'c2__2', case: 'c2', rewards: { reward: 0.5 } }),
        trial({ trial: 'c2__3', case: 'c2', rewards: null, excluded: 'reward-comments.json parse error' }),
      ],
    });
    const es = runStats(exp, 'reward');
    expect(es.values).toEqual([1, 1, 0.5, 0.5]);
    expect(es.values.length).toBe(4);
    expect(es.score).toBeCloseTo(3 / 4, 10);
    expect(duration(0.4)).toBe('0.4 s');
    expect(duration(5)).toBe('5 s');
  });

  it('disambiguates duplicate candidate names across jobs in a dataset and keeps only the newest baseline (#215)', () => {
    const smokePair = (job: string, started: string): EvalRun[] => [
      makeRun({
        runId: `${job}-nop`,
        source: 'harbor',
        job,
        dataset: 'tasks',
        started,
        candidate: { fingerprint: 'fp-nop', harness: 'nop', model: '', name: 'nop' },
        trials: [
          trial({
            trial: `${job}__nop`,
            dataset: 'tasks',
            started_at: started,
            candidate: { fingerprint: 'fp-nop', harness: 'nop', model: '', name: 'nop' },
            rewards: { reward: 0 },
          }),
        ],
      }),
      makeRun({
        runId: `${job}-oracle`,
        source: 'harbor',
        job,
        dataset: 'tasks',
        started,
        candidate: { fingerprint: 'fp-ora', harness: 'oracle', model: '', name: 'oracle', baseline: true },
        trials: [
          trial({
            trial: `${job}__oracle`,
            dataset: 'tasks',
            started_at: started,
            candidate: { fingerprint: 'fp-ora', harness: 'oracle', model: '', name: 'oracle', baseline: true },
            rewards: { reward: 1 },
          }),
        ],
      }),
    ];
    const model = buildModel([
      ...smokePair('harbor-smoke-1', '2026-10-01T01:00:00Z'),
      ...smokePair('harbor-smoke-5', '2026-10-01T02:00:00Z'),
      ...smokePair('harbor-smoke-12', '2026-10-01T03:00:00Z'),
    ]);
    const tasks = model.datasets.find((d) => d.dataset === 'tasks')!;
    const names = tasks.runs.map((e) => runName(e));
    expect(new Set(names).size).toBe(6);
    expect(names).toContain('nop (harbor-smoke-12)');
    expect(names).toContain('oracle (harbor-smoke-12)');
    const baselines = tasks.runs.filter((e) => e.candidate.baseline);
    expect(baselines).toHaveLength(1);
    expect(baselines[0].jobId).toBe('harbor-smoke-12');
  });

  it('uses runDisplayName to drop dataset echo while keeping distinct candidate disambiguators', () => {
    const echoModel = buildModel([
      makeRun({
        runId: 'run-20261215-100000-aa11',
        source: 'agents-cli',
        dataset: 'billing',
        candidate: { name: 'billing' },
      }),
      makeRun({
        runId: 'run-20261215-110000-bb22',
        source: 'agents-cli',
        dataset: 'billing',
        candidate: { name: 'billing' },
      }),
      makeRun({
        runId: 'run-20261215-115000-ee55',
        source: 'agents-cli',
        dataset: 'billing',
        candidate: { name: 'billing (run-20261215-115000-ee55)' },
      }),
      makeRun({
        runId: 'run-20261215-120000-cc33',
        source: 'agents-cli',
        dataset: 'billing',
        candidate: { name: 'fast-router' },
      }),
      makeRun({
        runId: 'run-20261215-130000-dd44',
        source: 'agents-cli',
        dataset: 'billing',
        candidate: { name: 'fast-router' },
      }),
    ]);
    const labels = echoModel.runs.map((r) => [r.runId, runDisplayName(r)]);
    expect(labels).toContainEqual(['run-20261215-100000-aa11', 'run-20261215-100000-aa11']);
    expect(labels).toContainEqual(['run-20261215-110000-bb22', 'run-20261215-110000-bb22']);
    expect(labels).toContainEqual(['run-20261215-115000-ee55', 'run-20261215-115000-ee55']);
    expect(labels).toContainEqual(['run-20261215-120000-cc33', 'fast-router (run-20261215-120000-cc33)']);
    expect(labels).toContainEqual(['run-20261215-130000-dd44', 'fast-router (run-20261215-130000-dd44)']);
  });

  it('uses compareRunChipLabel to distinguish colliding unnamed, timestamped, named, and dataset-echo runs while omitting non-colliding suffixes', () => {
    const m = buildModel([
      makeRun({
        runId: 'run-01',
        source: 'agents-cli',
        dataset: 'support',
        candidate: { harness: 'support_assistant', model: 'gemini-2.5-pro' },
      }),
      makeRun({
        runId: 'run-02',
        source: 'agents-cli',
        dataset: 'support',
        candidate: { harness: 'support_assistant', model: 'gemini-2.5-pro' },
      }),
      makeRun({
        runId: 'run-03',
        source: 'agents-cli',
        dataset: 'support',
        candidate: { harness: 'other_agent', model: 'gemini-2.5-flash' },
      }),
      makeRun({
        runId: 'job-20261126-alpha',
        source: 'agents-cli',
        dataset: 'support',
        candidate: { name: 'Prompt v2', harness: 'support_assistant', model: 'gemini-2.5-pro' },
      }),
      makeRun({
        runId: 'job-20261126-beta',
        source: 'agents-cli',
        dataset: 'support',
        candidate: { name: 'Prompt v2', harness: 'support_assistant', model: 'gemini-2.5-pro' },
      }),
      makeRun({
        runId: 'run-06',
        source: 'agents-cli',
        dataset: 'support',
        candidate: { name: 'Unique candidate', harness: 'support_assistant', model: 'gemini-2.5-pro' },
      }),
    ]);
    const r1 = m.byId.get('run-01')!;
    const r2 = m.byId.get('run-02')!;
    const r3 = m.byId.get('run-03')!;
    const r4 = m.byId.get('job-20261126-alpha')!;
    const r5 = m.byId.get('job-20261126-beta')!;
    const r6 = m.byId.get('run-06')!;

    // Unnamed runs colliding in peers show their disambiguating runId directly with full agent/model in `full`.
    expect(compareRunChipLabel(r1, [r1, r2])).toEqual({
      text: 'run-01',
      disambiguator: null,
      full: 'support_assistant / gemini-2.5-pro (run-01)',
    });
    expect(compareRunChipLabel(r2, [r1, r2])).toEqual({
      text: 'run-02',
      disambiguator: null,
      full: 'support_assistant / gemini-2.5-pro (run-02)',
    });

    // When no other compared peer shares r1's base title, omit the dataset-level disambiguator suffix completely.
    expect(compareRunChipLabel(r1, [r1, r3])).toEqual({
      text: 'support_assistant / gemini-2.5-pro',
      disambiguator: null,
      full: 'support_assistant / gemini-2.5-pro (run-01)',
    });

    // Colliding explicit candidate names keep their name plus a compact distinguishing suffix (full id stays in `full`).
    expect(compareRunChipLabel(r4, [r4, r5])).toEqual({
      text: 'Prompt v2',
      disambiguator: '…alpha',
      full: 'Prompt v2 (job-20261126-alpha)',
    });
    expect(compareRunChipLabel(r5, [r4, r5])).toEqual({
      text: 'Prompt v2',
      disambiguator: '…beta',
      full: 'Prompt v2 (job-20261126-beta)',
    });
    // Non-colliding explicit candidate name against a different peer omits the suffix completely.
    expect(compareRunChipLabel(r4, [r4, r6])).toEqual({
      text: 'Prompt v2',
      disambiguator: null,
      full: 'Prompt v2 (job-20261126-alpha)',
    });

    // Unique candidate names carry no noisy suffix.
    expect(compareRunChipLabel(r6, [r6, r3])).toEqual({
      text: 'Unique candidate',
      disambiguator: null,
      full: 'Unique candidate',
    });

    // Long timestamped colliding IDs preserve the distinguishing tail instead of clipping it off.
    const tsModel = buildModel([
      makeRun({
        runId: 'run-20261126-125729-5d75',
        source: 'agents-cli',
        dataset: 'support',
        candidate: { harness: 'support_assistant', model: 'gemini-2.5-pro' },
      }),
      makeRun({
        runId: 'run-20261126-125729-9a1b',
        source: 'agents-cli',
        dataset: 'support',
        candidate: { harness: 'support_assistant', model: 'gemini-2.5-pro' },
      }),
    ]);
    const tsA = tsModel.byId.get('run-20261126-125729-5d75')!;
    const tsB = tsModel.byId.get('run-20261126-125729-9a1b')!;
    expect(compareRunChipLabel(tsA, [tsA, tsB])).toEqual({
      text: '…5d75',
      disambiguator: null,
      full: 'support_assistant / gemini-2.5-pro (run-20261126-125729-5d75)',
    });
    expect(compareRunChipLabel(tsB, [tsA, tsB])).toEqual({
      text: '…9a1b',
      disambiguator: null,
      full: 'support_assistant / gemini-2.5-pro (run-20261126-125729-9a1b)',
    });

    // Dataset-echo runs with long timestamped IDs also preserve the distinguishing tail while keeping full id in `full`.
    const echoTsModel = buildModel([
      makeRun({
        runId: 'run-20261126-125729-5d75',
        source: 'agents-cli',
        dataset: 'billing',
        candidate: { name: 'billing' },
      }),
      makeRun({
        runId: 'run-20261126-125729-9a1b',
        source: 'agents-cli',
        dataset: 'billing',
        candidate: { name: 'billing' },
      }),
    ]);
    const eA = echoTsModel.byId.get('run-20261126-125729-5d75')!;
    const eB = echoTsModel.byId.get('run-20261126-125729-9a1b')!;
    expect(compareRunChipLabel(eA, [eA, eB])).toEqual({
      text: '…5d75',
      disambiguator: null,
      full: 'run-20261126-125729-5d75',
    });
    expect(compareRunChipLabel(eB, [eA, eB])).toEqual({
      text: '…9a1b',
      disambiguator: null,
      full: 'run-20261126-125729-9a1b',
    });
  });

  it('colours a case only when every trial beats, or trails, every baseline trial', () => {
    expect(rangeVerdict(stats([0, 0.2]), stats([0.5, 1]))).toBe('up');
    expect(rangeVerdict(stats([0.5, 1]), stats([0, 0.2]))).toBe('down');
    expect(rangeVerdict(stats([0, 1]), stats([0.5, 1]))).toBeNull();
  });

  it('writes a chip with a real minus, thousands separators, and ±0 for a change that rounds away', () => {
    expect(chipOf(-0.123, true)).toEqual({ state: 'down', text: '−0.12' });
    expect(chipOf(0.2, false)).toEqual({ state: 'noise', text: '+0.20' });
    expect(chipOf(0.001, true)).toEqual({ state: 'noise', text: '±0' });
    expect(chipOf(-2728.6, true, 0)).toEqual({ state: 'down', text: '−2,729' });
    expect(chipOf(1234.56, true, 2)).toEqual({ state: 'up', text: '+1,234.56' });
    expect(chipOf(null, true).state).toBe('none');
    expect(significance(0.01)).toBe('significant');
    expect(significance(0.2)).toBe('noise');
    expect(significance(null)).toBe('none');
  });
});

describe('route 11 adapter and the model', () => {
  it.skipIf(!HAS_OPTIONAL_MODULES)('answers with Harbor runs for a harness agent, nothing for another', async () => {
    const hub = createFixtureHubClient();
    const evals = await getAgentEvals(hub, 'reference_harness');
    expect(evals.runs.length).toBeGreaterThan(0);
    expect(evals.runs.every((r) => r.source === 'harbor')).toBe(true);
    const none = await getAgentEvals(hub, 'gear_advisor');
    expect(none.runs).toEqual([]);
  });

  it('rejects when aborted, as HubClient does', async () => {
    const ctrl = new AbortController();
    ctrl.abort();
    await expect(getAgentEvals(createFixtureHubClient(), 'reference_harness', { signal: ctrl.signal })).rejects.toBeTruthy();
  });

  it('is the same on every load', () => {
    expect(JSON.stringify(fixtureAgentEvals('reference_harness', null))).toBe(JSON.stringify(fixtureAgentEvals('reference_harness', null)));
  });

  it.skipIf(!HAS_OPTIONAL_MODULES)('groups runs by dataset, with the flagged baseline', () => {
    const model = buildModel(fixtureAgentEvals('reference_harness', null).runs);
    expect(model.datasets.map((g) => g.dataset).sort()).toEqual(['swe-bench-lite-8', 'terminal-bench-fast60']);
    const tb = model.datasets.find((g) => g.dataset === 'terminal-bench-fast60')!;
    expect(tb.runs).toHaveLength(4);
    expect(tb.criteria[0]).toBe('reward');
    expect(defaultBaseline(tb.runs).candidate.baseline).toBe(true);
  });

  it('orders datasets by most recently active run first, breaking ties by run count then name', () => {
    const b = (id: string, dataset: string, started: string): EvalRun =>
      makeRun({
        runId: id,
        source: 'agents-cli',
        dataset,
        started,
        trials: [trial({ trial: `${id}__A`, case: 'c1', dataset, candidate: { fingerprint: id, harness: 'h', model: 'm' }, started_at: started })],
      });
    const model = buildModel([
      b('old1', 'alpha', '2026-10-01T00:00:00Z'),
      b('old2', 'alpha', '2026-10-02T00:00:00Z'),
      b('new1', 'zeta', '2026-10-10T00:00:00Z'),
      b('tie1', 'beta', '2026-10-05T00:00:00Z'),
      b('tie2', 'gamma', '2026-10-05T00:00:00Z'),
    ]);
    expect(model.datasets.map((g) => g.dataset)).toEqual(['zeta', 'beta', 'gamma', 'alpha']);
  });

  it.skipIf(!HAS_OPTIONAL_MODULES)('filters and sorts cases against the first challenger', () => {
    const model = buildModel(fixtureAgentEvals('reference_harness', null).runs);
    const tb = model.datasets.find((g) => g.dataset === 'terminal-bench-fast60')!;
    const base = defaultBaseline(tb.runs);
    const cand = tb.runs.find((e) => e !== base && e.finished)!;
    const vs = { stats: model.stats(cand, 'reward'), cmp: model.comparison(base, cand, 'reward') };
    const baseStats = model.stats(base, 'reward');
    const worse = filterCases(tb.cases, 'regressions', baseStats, vs);
    const better = filterCases(tb.cases, 'improvements', baseStats, vs);
    expect(worse.length).toBe(vs.cmp.worse);
    expect(better.length).toBe(vs.cmp.better);
    const drops = sortCases(tb.cases, 'drop', baseStats, vs);
    expect(drops.slice(0, worse.length).sort()).toEqual([...worse].sort());
    expect(typeof vs.cmp.p).toBe('number');
  });

  it('orders single-run failed cases first using a precomputed failed-case lookup instead of per-comparison scans', () => {
    const trials: TrialRecord[] = Array.from({ length: 16 }, (_, i) => {
      const name = `c${String(i).padStart(2, '0')}`;
      const failedOther = i % 2 === 1;
      return trial({
        trial: `${name}__A`,
        case: name,
        dataset: 'ds',
        candidate: { fingerprint: 'fp', harness: 'h', model: 'm' },
        rewards: { headline: 1, gated: failedOther ? 0 : 1 },
        passes: { headline: { passed: true, threshold: 0.8 }, gated: { passed: !failedOther, threshold: 1 } },
      });
    });
    const model = buildModel([makeRun({ runId: 'r1', source: 'agents-cli', dataset: 'ds', started: '2026-10-10T00:00:00Z', trials })]);
    const group = model.datasets[0];
    const exp = group.runs[0];
    // Prime stats cache so the spy isolates `orderedCases`'s own failed-case scan.
    model.stats(exp, 'headline');
    const getSpy = vi.spyOn(exp.cases, 'get');
    const ctx: ResultsContext = {
      model,
      group,
      exps: [exp],
      headline: 'headline',
      current: null,
      onBase: () => {},
      onAdd: () => {},
      onRemove: () => {},
      onOpenCase: () => {},
    };
    const result = orderedCases(ctx, 'all');
    expect(result.slice(0, 8)).toEqual(['c01', 'c03', 'c05', 'c07', 'c09', 'c11', 'c13', 'c15']);
    expect(result.slice(8)).toEqual(['c00', 'c02', 'c04', 'c06', 'c08', 'c10', 'c12', 'c14']);
    // One lookup per case to build the failed-case Set, not O(N log N) inside the sort comparator.
    expect(getSpy).toHaveBeenCalledTimes(16);
  });
});

describe('perTrialUsageOf: consistent completed-trial denominator across list-only and trial-loaded views', () => {
  it('divides cost, tokens, and duration by completed non-errored trials (6) on a half-crash run (6 graded, 6 AGENT_ERROR) in both summary and trial modes', async () => {
    const { experimentFacts } = await import('../experimentFilters.ts');
    const candidate = { fingerprint: 'fp-half', harness: 'google-adk', model: 'gemini-2.5-flash-lite' };
    const gradedTrials = Array.from({ length: 6 }, (_, i) =>
      trial({
        trial: `t-ok-${i}`,
        case: `case_${i}`,
        dataset: 'pirate_suite',
        candidate,
        rewards: { quality: 1, token_usage: 10237 / 6 },
        cost_usd: 0.067 / 6,
        agent_seconds: (89 - 0.6) / 6,
        tokens: { input: 8400 / 6, output: 1837 / 6 },
      }),
    );
    const crashedTrials = Array.from({ length: 6 }, (_, i) =>
      trial({
        trial: `t-err-${i}`,
        case: `case_${i + 6}`,
        dataset: 'pirate_suite',
        candidate,
        rewards: null,
        exception: 'ValueError: agent crashed',
        cost_usd: undefined,
        agent_seconds: 0.1,
        tokens: undefined,
      }),
    );
    const listOnlyRun = makeRun({
      runId: 'run-half-crash',
      source: 'agents-cli',
      dataset: 'pirate_suite',
      started: '2026-11-28T04:49:57Z',
      candidate,
      counts: { total: 12, scheduled: 12, passed: 6, failed: 0, errored: 6, agent_errors: 6, graded: 6, infra_excluded: 0 },
      metrics: [{ name: 'quality', mean: 1 }, { name: 'token_usage', mean: 10237 / 6 }],
      usage: { cost_usd: 0.067, duration_seconds: 89, timed_trials: 12, input_tokens: 8400, output_tokens: 1837 },
    });
    const loadedRun: EvalRun = {
      ...listOnlyRun,
      trials: [...gradedTrials, ...crashedTrials],
      cases: groupTrialsByCase([...gradedTrials, ...crashedTrials]),
    };

    const listModel = buildModel([listOnlyRun]);
    const loadedModel = buildModel([loadedRun]);
    const listExp = listModel.runs[0];
    const loadedExp = loadedModel.runs[0];

    expect(completedTrialsOf(listExp)).toBe(6);
    expect(completedTrialsOf(loadedExp)).toBe(6);

    const listUsage = perTrialUsageOf(listExp);
    const loadedUsage = perTrialUsageOf(loadedExp);
    expect(listUsage.cost.avg).toBeCloseTo(0.067 / 6, 8);
    expect(loadedUsage.cost.avg).toBeCloseTo(0.067 / 6, 8);
    expect(listUsage.cost.sum).toBeCloseTo(0.067, 8);
    expect(loadedUsage.cost.sum).toBeCloseTo(0.067, 8);
    expect(listUsage.seconds.avg).toBeCloseTo(89 / 6, 8);
    expect(loadedUsage.seconds.avg).toBeCloseTo(89 / 6, 8);
    expect(listUsage.tokens!.input + listUsage.tokens!.output).toBeCloseTo(10237 / 6, 6);
    expect(loadedUsage.tokens!.input + loadedUsage.tokens!.output).toBeCloseTo(10237 / 6, 6);

    // Every downstream consumer agrees across list-only and trial-loaded views without diluting across crashed trials.
    const listStats = listModel.stats(listExp, 'quality');
    const loadedStats = loadedModel.stats(loadedExp, 'quality');
    expect(listStats.cost.avg).toBeCloseTo(loadedStats.cost.avg!, 8);
    expect(listStats.seconds.avg).toBeCloseTo(loadedStats.seconds.avg!, 8);
    expect(tokensPerTrial(listExp)!.input + tokensPerTrial(listExp)!.output).toBeCloseTo(10237 / 6, 6);
    expect(tokensPerTrial(loadedExp)!.input + tokensPerTrial(loadedExp)!.output).toBeCloseTo(10237 / 6, 6);
    expect(experimentFacts(listExp, listStats).tokens).toBeCloseTo(10237 / 6, 6);
    expect(experimentFacts(loadedExp, loadedStats).tokens).toBeCloseTo(10237 / 6, 6);

    const cmp = compareRuns(loadedModel, loadedExp, loadedExp, ['quality', 'token_usage']);
    expect(cmp.cost.cand).toBeCloseTo(0.067 / 6, 8);
    expect(cmp.tokens.cand).toBeCloseTo(10237 / 6, 6);
    expect(loadedModel.stats(loadedExp, 'token_usage').score).toBeCloseTo(10237 / 6, 4);
  });

  it('excludes both agent-errored and infra_excluded trials from the completed denominator (14 scheduled: 6 ok, 6 agent, 2 infra -> 6 completed)', () => {
    const candidate = { fingerprint: 'fp-inf', harness: 'harbor', model: 'gemini' };
    const trials = [
      ...Array.from({ length: 6 }, (_, i) =>
        trial({ trial: `ok-${i}`, case: `c${i}`, dataset: 'ds', candidate, rewards: { reward: 1 }, cost_usd: 0.01, agent_seconds: 10, tokens: { input: 1000, output: 200 } }),
      ),
      ...Array.from({ length: 6 }, (_, i) =>
        trial({ trial: `err-${i}`, case: `c${i + 6}`, dataset: 'ds', candidate, rewards: null, exception: 'AgentCrash', agent_seconds: 0.2 }),
      ),
      ...Array.from({ length: 2 }, (_, i) =>
        trial({ trial: `inf-${i}`, case: `c${i + 12}`, dataset: 'ds', candidate, rewards: null, exception: 'EnvironmentStartTimeoutError', agent_seconds: 5 }),
      ),
    ];
    const model = buildModel([makeRun({ runId: 'r-inf', source: 'harbor', job: 'j', dataset: 'ds', started: '2026-11-28T05:00:00Z', candidate, trials })]);
    const exp = model.runs[0];
    expect(completedTrialsOf(exp)).toBe(6);
    const usage = perTrialUsageOf(exp);
    expect(usage.cost.sum).toBeCloseTo(0.06, 8);
    expect(usage.cost.avg).toBeCloseTo(0.06 / 6, 8);
    expect(usage.seconds.sum).toBeCloseTo(61.2, 8);
    expect(usage.seconds.avg).toBeCloseTo(61.2 / 6, 8);
    expect(usage.tokens!.input + usage.tokens!.output).toBeCloseTo(7200 / 6, 6);
  });

  it('includes non-zero crash spend in totals and matches list-only and trial-loaded averages (and keeps totals when all trials crash)', () => {
    const candidate = { fingerprint: 'fp-spend', harness: 'google-adk', model: 'gemini-2.5-flash-lite' };
    // 4 completed trials ($0.02, 10 s, 1000+200 tok each) + 2 crashed trials that spent tokens/cost before failing ($0.01, 5 s, 400+100 tok each).
    // Totals across ok + agent: $0.10, 50 s, 4800 input + 1000 output tokens. Denominator: 4 completed trials.
    const okTrials = Array.from({ length: 4 }, (_, i) =>
      trial({
        trial: `ok-${i}`,
        case: `c${i}`,
        dataset: 'ds',
        candidate,
        rewards: { quality: 1 },
        cost_usd: 0.02,
        agent_seconds: 10,
        tokens: { input: 1000, output: 200 },
      }),
    );
    const costlyCrashes = Array.from({ length: 2 }, (_, i) =>
      trial({
        trial: `err-${i}`,
        case: `c${i + 4}`,
        dataset: 'ds',
        candidate,
        rewards: null,
        exception: 'RuntimeError: crashed after tool call',
        cost_usd: 0.01,
        agent_seconds: 5,
        tokens: { input: 400, output: 100 },
      }),
    );
    const listOnlyRun = makeRun({
      runId: 'r-costly-crash',
      source: 'agents-cli',
      dataset: 'ds',
      started: '2026-11-28T05:05:00Z',
      candidate,
      counts: { total: 6, scheduled: 6, passed: 4, failed: 0, errored: 2, agent_errors: 2, graded: 4, infra_excluded: 0 },
      metrics: [{ name: 'quality', mean: 1 }],
      usage: { cost_usd: 0.1, duration_seconds: 50, timed_trials: 6, input_tokens: 4800, output_tokens: 1000 },
    });
    const loadedRun: EvalRun = {
      ...listOnlyRun,
      trials: [...okTrials, ...costlyCrashes],
      cases: groupTrialsByCase([...okTrials, ...costlyCrashes]),
    };

    const listUsage = perTrialUsageOf(buildModel([listOnlyRun]).runs[0]);
    const loadedUsage = perTrialUsageOf(buildModel([loadedRun]).runs[0]);

    expect(listUsage.completed).toBe(4);
    expect(loadedUsage.completed).toBe(4);
    expect(loadedUsage.cost.sum).toBeCloseTo(0.1, 8);
    expect(listUsage.cost.sum).toBeCloseTo(loadedUsage.cost.sum, 8);
    expect(loadedUsage.cost.avg).toBeCloseTo(0.1 / 4, 8);
    expect(listUsage.cost.avg).toBeCloseTo(loadedUsage.cost.avg!, 8);
    expect(loadedUsage.seconds.sum).toBeCloseTo(50, 8);
    expect(listUsage.seconds.sum).toBeCloseTo(loadedUsage.seconds.sum, 8);
    expect(loadedUsage.seconds.avg).toBeCloseTo(50 / 4, 8);
    expect(listUsage.seconds.avg).toBeCloseTo(loadedUsage.seconds.avg!, 8);
    expect(loadedUsage.tokens!.input).toBeCloseTo(4800 / 4, 6);
    expect(loadedUsage.tokens!.output).toBeCloseTo(1000 / 4, 6);
    expect(listUsage.tokens!.input).toBeCloseTo(loadedUsage.tokens!.input, 6);
    expect(listUsage.tokens!.output).toBeCloseTo(loadedUsage.tokens!.output, 6);

    // All-crash run with non-zero spend: averages are null (0 completed), totals still reflect crash spend.
    const allCrashList = makeRun({
      runId: 'r-all-crash',
      source: 'agents-cli',
      dataset: 'ds',
      started: '2026-11-28T05:06:00Z',
      candidate,
      counts: { total: 2, scheduled: 2, passed: 0, failed: 0, errored: 2, agent_errors: 2, graded: 0, infra_excluded: 0 },
      usage: { cost_usd: 0.02, duration_seconds: 10, timed_trials: 2, input_tokens: 800, output_tokens: 200 },
    });
    const allCrashLoaded: EvalRun = {
      ...allCrashList,
      trials: costlyCrashes,
      cases: groupTrialsByCase(costlyCrashes),
    };
    const acList = perTrialUsageOf(buildModel([allCrashList]).runs[0]);
    const acLoaded = perTrialUsageOf(buildModel([allCrashLoaded]).runs[0]);

    expect(acList.completed).toBe(0);
    expect(acLoaded.completed).toBe(0);
    expect(acList.cost.avg).toBeNull();
    expect(acLoaded.cost.avg).toBeNull();
    expect(acList.seconds.avg).toBeNull();
    expect(acLoaded.seconds.avg).toBeNull();
    expect(acList.tokens).toBeNull();
    expect(acLoaded.tokens).toBeNull();
    expect(acList.cost.sum).toBeCloseTo(0.02, 8);
    expect(acLoaded.cost.sum).toBeCloseTo(0.02, 8);
    expect(acList.seconds.sum).toBeCloseTo(10, 8);
    expect(acLoaded.seconds.sum).toBeCloseTo(10, 8);
  });

  it('uses completed non-errored trials (timed_trials - agent when scored is unset, else ok) for a RUNNING Harbor run', () => {
    const candidate = { fingerprint: 'fp-run', harness: 'harbor', model: 'gemini' };
    const runningWithTimed = makeRun({
      runId: 'harbor-running-1',
      source: 'harbor',
      job: 'j-run-1',
      dataset: 'swebench',
      started: '2026-11-28T05:10:00Z',
      finished: false,
      candidate,
      counts: { total: 100, scheduled: 100, passed: 0, failed: 0, errored: 2, infra_excluded: 0 },
      usage: { cost_usd: 0.8, duration_seconds: 96, timed_trials: 10, input_tokens: 6400, output_tokens: 1600 },
    });
    const runningCountsOnly = makeRun({
      runId: 'harbor-running-2',
      source: 'harbor',
      job: 'j-run-2',
      dataset: 'swebench',
      started: '2026-11-28T05:10:00Z',
      finished: false,
      candidate,
      counts: { total: 100, scheduled: 100, passed: 3, failed: 1, errored: 1, infra_excluded: 0 },
      usage: { cost_usd: 0.4, duration_seconds: 40, input_tokens: 3200, output_tokens: 800 },
    });
    const runningZero = makeRun({
      runId: 'harbor-running-0',
      source: 'harbor',
      job: 'j-run-0',
      dataset: 'swebench',
      started: '2026-11-28T05:10:00Z',
      finished: false,
      candidate,
      counts: { total: 100, scheduled: 100, passed: 0, failed: 0, errored: 0, infra_excluded: 0 },
      usage: { cost_usd: 0 },
    });

    const m = buildModel([runningWithTimed, runningCountsOnly, runningZero]);
    const e1 = m.byId.get('harbor-running-1')!;
    const e2 = m.byId.get('harbor-running-2')!;
    const e0 = m.byId.get('harbor-running-0')!;

    expect(completedTrialsOf(e1)).toBe(8);
    const u1 = perTrialUsageOf(e1);
    expect(u1.cost.avg).toBeCloseTo(0.1, 8);
    expect(u1.seconds.avg).toBeCloseTo(12, 8);
    expect(u1.tokens!.input + u1.tokens!.output).toBeCloseTo(1000, 6);

    expect(completedTrialsOf(e2)).toBe(4);
    const u2 = perTrialUsageOf(e2);
    expect(u2.cost.avg).toBeCloseTo(0.1, 8);
    expect(u2.seconds.avg).toBeCloseTo(10, 8);
    expect(u2.tokens!.input + u2.tokens!.output).toBeCloseTo(1000, 6);

    expect(completedTrialsOf(e0)).toBe(0);
    const u0 = perTrialUsageOf(e0);
    expect(u0.cost.avg).toBeNull();
    expect(u0.seconds.avg).toBeNull();
    expect(u0.tokens).toBeNull();
  });

  it('uses per-completed-trial denominator in caseStats and agentErrorCasesOf so list-only, trial-loaded, and case rows agree', () => {
    const candidate = { fingerprint: 'fp-case-eq', harness: 'google-adk', model: 'gemini-2.5-flash-lite' };
    // Four cases with 1 ok ($1, 60 s) and 1 crashed ($1, 60 s) trial each -> $2 / 120 s per completed trial everywhere.
    const trials = ['c0', 'c1', 'c2', 'c3'].flatMap((cid) => [
      trial({ trial: `${cid}__ok`, case: cid, dataset: 'ds', candidate, rewards: { reward: 1 }, cost_usd: 1, agent_seconds: 60 }),
      trial({
        trial: `${cid}__err`,
        case: cid,
        dataset: 'ds',
        candidate,
        rewards: null,
        exception: 'AgentTimeoutError',
        cost_usd: 1,
        agent_seconds: 60,
      }),
    ]);
    const listOnlyRun = makeRun({
      runId: 'r-eq',
      source: 'agents-cli',
      dataset: 'ds',
      started: '2026-11-28T06:00:00Z',
      candidate,
      counts: { total: 8, scheduled: 8, passed: 4, failed: 0, errored: 4, agent_errors: 4, graded: 4, infra_excluded: 0 },
      metrics: [{ name: 'reward', mean: 1 }],
      usage: { cost_usd: 8, duration_seconds: 480, timed_trials: 8 },
    });
    const loadedRun: EvalRun = { ...listOnlyRun, trials, cases: groupTrialsByCase(trials) };
    const listExp = buildModel([listOnlyRun]).runs[0];
    const loadedModel = buildModel([loadedRun]);
    const loadedExp = loadedModel.runs[0];

    const listUsage = perTrialUsageOf(listExp);
    const loadedUsage = perTrialUsageOf(loadedExp);
    expect(listUsage.cost.avg).toBeCloseTo(2, 8);
    expect(loadedUsage.cost.avg).toBeCloseTo(2, 8);
    expect(listUsage.seconds.avg).toBeCloseTo(120, 8);
    expect(loadedUsage.seconds.avg).toBeCloseTo(120, 8);
    expect(loadedUsage.cost.sum).toBeCloseTo(8, 8);
    expect(loadedUsage.seconds.sum).toBeCloseTo(480, 8);

    const es = loadedModel.stats(loadedExp, 'reward');
    for (const cid of ['c0', 'c1', 'c2', 'c3']) {
      const cs = es.cases.get(cid)!;
      expect(cs.cost).toBeCloseTo(2, 8);
      expect(cs.seconds).toBeCloseTo(120, 8);
    }

    // All-crash case: 0 completed trials -> null per-completed-trial cost/time.
    const crashOnlyExp = buildModel([
      makeRun({
        runId: 'r-ac',
        source: 'agents-cli',
        dataset: 'ds',
        started: '2026-11-28T06:01:00Z',
        candidate,
        trials: [
          trial({ trial: 'x__err', case: 'x', dataset: 'ds', candidate, rewards: null, exception: 'AgentTimeoutError', cost_usd: 1, agent_seconds: 60 }),
        ],
      }),
    ]).runs[0];
    expect(caseStats(crashOnlyExp, 'x', 'reward').cost).toBeNull();
    expect(caseStats(crashOnlyExp, 'x', 'reward').seconds).toBeNull();
  });
});

describe('isBestEligible, agentErrorsFromCounts, and memoized agentErrorComparison', () => {
  it('allows an unthresholded 500-trial run with 1 timeout to beat a clean 0.100 run for Best; disqualifies FAIL, INCONCLUSIVE, or 0 ok trials', () => {
    const mkExp = (
      id: string,
      scoreVal: number,
      counts: { total: number; passed: number; failed: number; errored: number; agent_errors?: number; scored?: number; infra_excluded: number },
      verdict?: 'PASS' | 'FAIL' | 'INCONCLUSIVE',
    ): EvalRun =>
      makeRun({
        runId: id,
        source: 'harbor',
        dataset: 'ds',
        started: '2026-11-28T06:00:00Z',
        verdict,
        candidate: { fingerprint: id, harness: 'h', model: 'm' },
        counts,
        metrics: [{ name: 'reward', mean: scoreVal }],
      });

    const strongOneTimeout = mkExp('strong', 0.952, { total: 500, passed: 0, failed: 0, scored: 499, errored: 1, agent_errors: 1, infra_excluded: 0 });
    const weakClean = mkExp('weak', 0.1, { total: 500, passed: 0, failed: 0, scored: 500, errored: 0, agent_errors: 0, infra_excluded: 0 });
    const failVerdict = mkExp('fail-v', 0.99, { total: 10, passed: 9, failed: 1, errored: 0, infra_excluded: 0 }, 'FAIL');
    const incVerdict = mkExp('inc-v', 0.99, { total: 10, passed: 9, failed: 0, errored: 1, infra_excluded: 0 }, 'INCONCLUSIVE');
    const zeroOk = mkExp('zero-ok', 0.99, { total: 5, passed: 0, failed: 0, errored: 5, agent_errors: 5, infra_excluded: 0 });

    const model = buildModel([weakClean, strongOneTimeout, failVerdict, incVerdict, zeroOk]);
    const byRun = (id: string) => model.byId.get(id)!;

    expect(isBestEligible(byRun('strong'), model.stats(byRun('strong'), 'reward'))).toBe(true);
    expect(isBestEligible(byRun('weak'), model.stats(byRun('weak'), 'reward'))).toBe(true);
    expect(isBestEligible(byRun('fail-v'), model.stats(byRun('fail-v'), 'reward'))).toBe(false);
    expect(isBestEligible(byRun('inc-v'), model.stats(byRun('inc-v'), 'reward'))).toBe(false);
    expect(isBestEligible(byRun('zero-ok'), model.stats(byRun('zero-ok'), 'reward'))).toBe(false);

    const ranked = rankByHeadline(model.runs, model.stats, 'reward', 'higher');
    expect(ranked[0].runId).toBe('strong');
    expect(ranked[1].runId).toBe('weak');
  });

  it('derives agent error counts consistently via agentErrorsFromCounts (preferring agent_errors, else errored - judge_errors)', () => {
    expect(agentErrorsFromCounts(undefined)).toBe(0);
    expect(agentErrorsFromCounts({ errored: 5, agent_errors: 2, judge_errors: 3 })).toBe(2);
    expect(agentErrorsFromCounts({ errored: 5, judge_errors: 3 })).toBe(2);
    expect(agentErrorsFromCounts({ errored: 2, judge_errors: 5 })).toBe(0);
    expect(agentErrorsFromCounts({ errored: 4 })).toBe(4);

    // List-only run with 3 judge errors inside errored=4 -> only 1 agent error across stats, rate, and completedTrialsOf.
    const run = makeRun({
      runId: 'r-judge',
      source: 'agents-cli',
      dataset: 'ds',
      started: '2026-11-28T06:00:00Z',
      finished: false,
      candidate: { fingerprint: 'fp-j', harness: 'h', model: 'm' },
      counts: { total: 10, scheduled: 10, passed: 0, failed: 0, errored: 4, judge_errors: 3, infra_excluded: 0 },
      usage: { timed_trials: 6 },
    });
    const model = buildModel([run]);
    const exp = model.runs[0];
    expect(model.stats(exp, 'reward').counts.agent).toBe(1);
    expect(completedTrialsOf(exp)).toBe(5);
    expect(agentErrorRateOf(exp)).toBeCloseTo(1 / 7, 8);
  });

  it('excludes judge_errors from both numerator and denominator in agent error rate (parity with CLI _compare.py)', () => {
    // 4 total, 2 errored, 1 judge_errors -> 1 agent error / 3 counted trials = 1/3.
    const counts = { total: 4, scheduled: 4, passed: 2, failed: 0, errored: 2, judge_errors: 1, infra_excluded: 0 };
    expect(agentErrorRateFromCounts(counts)).toBeCloseTo(1 / 3, 8);

    const wireRun = {
      run_id: 'r-judge-parity',
      kind: 'inference_and_grade',
      state: 'COMPLETED',
      verdict: 'INCONCLUSIVE',
      engine: 'agents-cli',
      created_at: '2026-11-28T06:00:00Z',
      finished_at: '2026-11-28T06:01:00Z',
      agent: { name: 'a', harness: 'h', model: 'm' },
      dataset: { id: 'ds', name: 'ds' },
      metrics: [{ name: 'quality', producer: 'EVALUATOR_MODEL', mean: 1 }],
      counts,
      labels: { fingerprint: 'fp-jp' },
    };
    const [listRun] = decodeEvalRunsDoc({ schema: 'eval-runs-list/v1', agent: 'a', runs: [wireRun], notes: [] } as never).runs;
    expect(listRun.errorRate).toBeCloseTo(1 / 3, 8);
    expect(agentErrorRateOf(buildModel([listRun]).runs[0])).toBeCloseTo(1 / 3, 8);

    // Trial-loaded run (2 OK, 1 AGENT_ERROR, 1 JUDGE_ERROR) agrees identically at 1/3.
    const loadedRun = decodeEvalRun(wireRun, [
      { case_id: 'c1', status: 'OK', trajectory_id: 't1', annotations: [{ key: 'metric/quality', producer: 'EVALUATOR_MODEL', verdict: 'POSITIVE', score: 1 }] },
      { case_id: 'c2', status: 'OK', trajectory_id: 't2', annotations: [{ key: 'metric/quality', producer: 'EVALUATOR_MODEL', verdict: 'POSITIVE', score: 1 }] },
      { case_id: 'c3', status: 'AGENT_ERROR', error: 'Timeout', trajectory_id: 't3', annotations: [] },
      { case_id: 'c4', status: 'JUDGE_ERROR', error: 'Judge 500', trajectory_id: 't4', annotations: [] },
    ])!;
    expect(agentErrorRateOf(buildModel([loadedRun]).runs[0])).toBeCloseTo(1 / 3, 8);
  });

  it('memoizes agentErrorComparison per (base, cand) pair so repeated calls return the cached result', () => {
    const mk = (id: string, errIdx: number): EvalRun =>
      makeRun({
        runId: id,
        source: 'agents-cli',
        dataset: 'ds',
        started: '2026-11-28T06:00:00Z',
        candidate: { fingerprint: id, harness: 'h', model: 'm' },
        trials: ['c1', 'c2', 'c3'].map((cid, i) =>
          i === errIdx
            ? trial({ trial: `${id}_${cid}`, case: cid, dataset: 'ds', candidate: { fingerprint: id, harness: 'h', model: 'm' }, rewards: null, exception: 'Boom' })
            : trial({ trial: `${id}_${cid}`, case: cid, dataset: 'ds', candidate: { fingerprint: id, harness: 'h', model: 'm' }, rewards: { reward: 1 } }),
        ),
      });
    const m = buildModel([mk('base', -1), mk('cand', 0)]);
    const base = m.byId.get('base')!;
    const cand = m.byId.get('cand')!;
    const first = agentErrorComparison(base, cand);
    const second = agentErrorComparison(base, cand);
    expect(first).not.toBeNull();
    expect(second).toBe(first);
  });

  it('formats unit-aware eval metric deltas and compact non-0-1 scales cleanly', () => {
    expect(formatEvalMetricDelta(322.5, 'tokens')).toBe('323');
    expect(formatEvalMetricDelta(1250.4, 'tokens')).toBe('1,250');
    expect(formatEvalMetricDelta(323, 'tokens', 1385)).toBe('23%');
    expect(formatEvalMetricDelta(40, 'tokens', 2000)).toBe('2%');
    expect(formatEvalMetricDelta(55, 'tokens', 1000)).toBe('5.5%');
    expect(formatEvalMetricDelta(0.5, 'tokens', 2000)).toBe('<0.1%');
    expect(formatEvalMetricDelta(0, 'tokens', 2000)).toBe('0%');
    expect(formatEvalMetricDelta(323, 'tokens', 0)).toBe('323');
    expect(formatEvalMetricDelta(2.391, 's')).toBe('2.39 s');
    expect(formatEvalMetricDelta(0.12, 'percent')).toBe('12%');
    expect(formatEvalMetricDelta(0.042, 'percent')).toBe('4.2%');
    expect(formatEvalMetricDelta(2, 'calls')).toBe('2');
    expect(formatEvalMetricDelta(1.25, 'calls')).toBe('1.25');
    expect(formatEvalMetricDelta(0.025, null)).toBe('0.03');

    expect(formatEvalMetricValue(5, null, [1, 5])).toBe('5/5');
    expect(formatEvalMetricValue(1, null, [1, 5])).toBe('1/5');
    expect(formatEvalMetricValue(4.5, null, [1, 5])).toBe('4.5/5');
    expect(formatEvalMetricValue(4.75, null, [1, 5])).toBe('4.75/5');
  });

  it('evaluates delta significance using permutation p for >= 6 cases and relative/scale fallbacks for small N', () => {
    expect(isEvalMetricDeltaSignificant(-5633, 18126, { p: null, sharedCount: 2, unit: 'tokens' })).toBe(true);
    expect(isEvalMetricDeltaSignificant(40, 2000, { p: null, sharedCount: 2, unit: 'tokens' })).toBe(false);
    // With < 6 shared cases a permutation p can never reach < 0.05, so fall back to magnitude instead of forcing neutral.
    expect(isEvalMetricDeltaSignificant(-5633, 18126, { p: 0.5, sharedCount: 2, unit: 'tokens' })).toBe(true);
    // With >= 6 shared cases, honor permutation significance.
    expect(isEvalMetricDeltaSignificant(0.2, 0.7, { p: 0.02, sharedCount: 6 })).toBe(true);
    expect(isEvalMetricDeltaSignificant(0.2, 0.7, { p: 0.25, sharedCount: 6 })).toBe(false);
    // Bounded [1, 5] scale uses 5% of span (0.20).
    expect(isEvalMetricDeltaSignificant(0.25, 4.0, { scale: [1, 5] })).toBe(true);
    expect(isEvalMetricDeltaSignificant(0.1, 4.0, { scale: [1, 5] })).toBe(false);
  });
});
