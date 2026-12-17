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

import { describe, expect, it } from 'vitest';
import type { CostSplit } from '../costSplit.ts';
import { splitCost, sumSplits } from '../costSplit.ts';
import { callsText, costSplitText, figuresOf } from '../ExperimentBits.tsx';
import { decodeEvalRun } from '../../../../platform/evals/evalRunModel.ts';

const trial = (
  tokens: { input: number; output: number; cache?: number; reasoning?: number },
  extra: { cost_split?: CostSplit; calls?: number; cost_usd?: number } = {},
) => ({
  candidate: { fingerprint: 'f', harness: 'h', model: 'gemini-4-hydrogen' },
  started_at: '2026-11-20T10:00:00Z',
  tokens,
  ...extra,
});

describe('splitCost', () => {
  const serverSplit = { uncached: 0.340458, cached: 0.151994, output: 0.64257 };
  const t = trial({ input: 2253556, cache: 2026584, output: 85676, reasoning: 66340 }, { cost_split: serverSplit });

  it('reads the server-computed split per trial', () => {
    const s = splitCost(t)!;
    expect(s.uncached).toBeCloseTo(0.340458, 6);
    expect(s.cached).toBeCloseTo(0.151994, 6);
    expect(s.output).toBeCloseTo(0.64257, 6);
  });

  it('has no split when the server did not provide one', () => {
    expect(splitCost(trial({ input: 10, cache: 1, output: 1 }))).toBeNull();
    expect(splitCost(trial({ input: 10, output: 1 }))).toBeNull();
  });

  it('sums only when every trial has a split', () => {
    expect(sumSplits([t, t])!.output).toBeCloseTo(2 * 0.64257, 6);
    expect(sumSplits([t, trial({ input: 1, cache: 0, output: 1 })])).toBeNull();
  });
});

describe('split and calls text', () => {
  const split = { uncached: 0.340458, cached: 0.151994, output: 0.64257 };

  it('shows the list-price estimate beside the recorded total only when they differ', () => {
    expect(costSplitText(split, 1.135)).toBe('Uncached input $0.340, cached input $0.152, output $0.643');
    expect(costSplitText(split, 0.9)).toContain('List-price estimate $1.14; recorded $0.900');
    expect(costSplitText(split, null)).toContain('List-price estimate, no recorded cost');
    expect(costSplitText(null, 1)).toBeNull();
  });

  it('gives prompt, output and thinking per call', () => {
    expect(callsText({ calls: 38, tokens: { input: 2253556, output: 85676, reasoning: 66340 } })).toBe(
      '38 calls: 59.3K prompt, 2,255 output per call (1,746 thinking)',
    );
    expect(callsText({ calls: 38, tokens: { input: 3800, output: 380 } })).toBe('38 calls: 100 prompt, 10 output per call');
    expect(callsText({ calls: 1, tokens: { input: 1000, output: 10 } })).toBe('1 call: 1,000 prompt, 10 output per call');
    expect(callsText({ calls: 1234, tokens: { input: 1234, output: 1234 } })).toMatch(/^1,234 calls/);
    expect(callsText({ tokens: { input: 1, output: 1 } })).toBeNull();
  });

  it('averages a run per trial and needs every trial to have calls', () => {
    const t = trial(
      { input: 1000, cache: 500, output: 100 },
      { calls: 2, cost_usd: 0.1, cost_split: { uncached: 0.001, cached: 0.0001, output: 0.001 } },
    );
    const f = figuresOf([t as never, t as never], true);
    expect(f.calls).toBe('2 calls: 500 prompt, 50 output per call');
    expect(f.split).toContain('List-price estimate');
    expect(figuresOf([t as never, { ...t, calls: undefined } as never], true).calls).toBeNull();
    expect(figuresOf([{ ...t, cost_usd: undefined } as never], true).split).toContain('no recorded cost');
  });
});

describe('the hub case usage', () => {
  it('carries calls, thinking, and server cost_split into the trial', () => {
    const run = { run_id: 'r', state: 'COMPLETED', engine: 'harbor', agent: { name: 'a', model: 'm' }, dataset: { id: 'd', name: 'd' } };
    const [t] = decodeEvalRun(run, [
      {
        case_id: 'c',
        status: 'OK',
        trajectory_id: 'x',
        usage: {
          input_tokens: 10,
          output_tokens: 4,
          cache_tokens: 2,
          calls: 3,
          reasoning_tokens: 1,
          cost_split: { uncached: 0.0001, cached: 0.00001, output: 0.0002 },
        },
      },
    ])!.trials;
    expect(t.calls).toBe(3);
    expect(t.tokens).toEqual({ input: 10, output: 4, cache: 2, reasoning: 1 });
    expect(t.cost_split).toEqual({ uncached: 0.0001, cached: 0.00001, output: 0.0002 });
  });
});
