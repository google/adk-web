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
import { decodeEvalRun, type EvalRun, type EvalRunMetric } from '../evalRunModel.ts';
import { evalMetricDisplay } from '../experimentStats.ts';

function makeExp(metricInfo?: Record<string, Partial<EvalRunMetric>>): EvalRun {
  return decodeEvalRun({
    run_id: 'run-1',
    state: 'COMPLETED',
    engine: 'agents-cli',
    created_at: '2026-11-27T12:00:00Z',
    agent: { name: 'c1', harness: 'adk', model: 'gemini' },
    dataset: { id: 'basic', name: 'basic' },
    metrics: Object.entries(metricInfo ?? {}).map(([name, info]) => ({
      name,
      mean: 0.5,
      ...(info.direction ? { direction: info.direction } : {}),
      ...(info.unit ? { unit: info.unit } : {}),
      ...(info.scale ? { scale: [...info.scale] } : {}),
    })),
    counts: { total: 1, passed: 1, failed: 0, errored: 0, infra_excluded: 0 },
    usage: {},
    labels: { fingerprint: 'fp' },
  })!;
}

describe('evalMetricDisplay', () => {
  it('returns scale=[0, 1] and two-decimal formatting for bounded 0..1 metrics', () => {
    const exp = makeExp({ accuracy: { direction: 'higher' } });
    expect(evalMetricDisplay([exp], 'accuracy', 0.85)).toEqual({
      formatted: '0.85',
      scaleMin: 0,
      scaleMax: 1,
      scale: [0, 1],
      unit: null,
    });
  });

  it('uses declared bounds and compact "/ max" formatting for non-[0,1] bounded scales (e.g. 1..5)', () => {
    const exp = makeExp({ rubric: { direction: 'higher', scale: [1, 5] } });
    expect(evalMetricDisplay([exp], 'rubric', 1)).toEqual({
      formatted: '1/5',
      scaleMin: 1,
      scaleMax: 5,
      scale: [1, 5],
      unit: null,
    });
    const unscaled = makeExp({ custom_rubric: { direction: 'higher' } });
    expect(
      evalMetricDisplay([unscaled], 'custom_rubric', 4.2, [{ name: 'custom_rubric', scale: [1, 5] }]),
    ).toEqual({
      formatted: '4.2/5',
      scaleMin: 1,
      scaleMax: 5,
      scale: [1, 5],
      unit: null,
    });
  });

  it('omits bar (scale=null) and keeps units for unbounded latency, token, and call metrics', () => {
    const exp = makeExp({
      latency_s: { direction: 'lower', unit: 's' },
      token_usage: { direction: 'lower', unit: 'tokens' },
      tool_calls: { direction: 'lower', unit: 'calls' },
    });
    expect(evalMetricDisplay([exp], 'latency_s', 8.57)).toEqual({
      formatted: '8.57 s',
      scaleMin: 0,
      scaleMax: null,
      scale: null,
      unit: 's',
    });
    expect(evalMetricDisplay([exp], 'token_usage', 3659.4)).toEqual({
      formatted: '3,659',
      scaleMin: 0,
      scaleMax: null,
      scale: null,
      unit: 'tokens',
    });
    expect(evalMetricDisplay([exp], 'tool_calls', 3)).toEqual({
      formatted: '3',
      scaleMin: 0,
      scaleMax: null,
      scale: null,
      unit: 'calls',
    });
  });

  it('omits bar when a value falls outside [0, 1] without a declared scale', () => {
    const exp = makeExp({});
    expect(evalMetricDisplay([exp], 'raw_count', 42)).toEqual({
      formatted: '42.00',
      scaleMin: 0,
      scaleMax: null,
      scale: null,
      unit: null,
    });
  });

  it('formats null/undefined values as a dash', () => {
    const exp = makeExp({ latency_s: { direction: 'lower', unit: 's' } });
    expect(evalMetricDisplay([exp], 'latency_s', null)).toEqual({
      formatted: '–',
      scaleMin: 0,
      scaleMax: null,
      scale: null,
      unit: 's',
    });
  });
});
