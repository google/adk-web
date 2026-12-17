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

// Ports Substrate's atif.test.mjs (the trajectory viewer model) for the universal analyzer.
// The harness half (phases, episodes, hot files, tests per turn) is in episodes.test.ts.
import { describe, expect, it } from 'vitest';
import {
  analyze,
  compactions,
  downsample,
  fmtTokens,
  normalizeSteps,
  oneLine,
  parseAtif,
  search,
  tokenSeries,
  toolStats,
  turns,
} from '../analyze.ts';
import type { AtifModel } from '../../../../platform/traces/atifModel.ts';
import { atif, agent, call, model, user } from './atifBuilders.ts';

describe('parseAtif', () => {
  it('explains what is wrong with non-ATIF input and never throws', () => {
    const cases: [unknown, string][] = [
      ['', 'empty'],
      ['{not json', "isn't JSON"],
      ['[]', 'JSON object'],
      ['{}', 'no schema_version or steps'],
      ['{"schema_version": "ATIF-v1.8"}', 'no steps list'],
      ['{"schema_version": "OTEL", "steps": []}', 'schema_version is "OTEL"'],
      ['{"steps": [{"x": 1}]}', 'no step has a source'],
      [null, 'JSON object'],
      [42, 'JSON object'],
    ];
    for (const [input, words] of cases) {
      const r = parseAtif(input);
      expect(r.ok, String(input)).toBe(false);
      if (r.ok === false) expect(r.error).toContain(words);
    }
    expect(parseAtif(atif([user('hi')])).ok).toBe(true);
    expect(analyze(JSON.stringify(atif([]))).ok).toBe(false);
  });
});

describe('normalizeSteps', () => {
  it('normalizes odd step shapes without throwing', () => {
    const steps = normalizeSteps([
      null,
      3,
      'x',
      { source: 'robot', message: { a: 1 } },
      {
        source: 'agent',
        tool_calls: [null, { function_name: 7 }],
        observation: { results: 'no' },
        metrics: { prompt_tokens: '9', completion_tokens: -1 },
      },
    ]);
    expect(steps).toHaveLength(5);
    expect(steps[3].source).toBe('agent');
    expect(steps[3].message).toMatch(/"a": 1/);
    expect(steps[4].calls.map((c) => c.name)).toEqual(['tool']);
    expect(steps[4].metrics && [steps[4].metrics.prompt, steps[4].metrics.completion]).toEqual([
      0, 0,
    ]);
    expect(analyze(atif([null, { source: 'agent' }, 5])).ok).toBe(true);
  });

  it('gives steps kinds, errors and files', () => {
    const steps = normalizeSteps(
      atif([
        user('Fix it'),
        agent('', call('Read', { file_path: '/w/repo/src/a.py' }, 'Error: this line is file content')),
        agent('', { reasoning_content: 'hmm' }),
        agent(
          '',
          call(
            'Edit',
            { file_path: '/w/repo/src/a.py', old_string: 'x', new_string: 'y' },
            '<tool_use_error>String to replace not found</tool_use_error>',
            { is_error: true },
          ),
        ),
        agent('', call('Bash', { command: 'uv run pytest -q' }, '....F\n1 failed, 4 passed in 2s')),
        agent('', call('Bash', { command: 'git status' }, 'clean')),
        agent('Done.', call('Grep', { pattern: 'x', path: '/w/repo' }, 'src/a.py:1:x')),
        user(
          'This session is being continued from a previous conversation that ran out of context. Summary...',
        ),
      ]).steps,
    );
    expect(steps.map((s) => s.kind)).toEqual([
      'user',
      'tool',
      'thinking',
      'tool',
      'tool',
      'tool',
      'agent',
      'system',
    ]);
    // File contents never count as an error; an error flag or a failed test run does.
    expect(steps.map((s) => s.error)).toEqual([false, false, false, true, true, false, false, false]);
    expect(steps[1].files).toEqual(['/w/repo/src/a.py']);
    // A search root is a directory, not a file.
    expect(steps[6].files).toEqual([]);
    expect(steps[7].compaction).toBe(true);
  });

  it('keeps the raw step extra and agent extra when they are objects', () => {
    const m = model(
      atif([user('hi', { extra: { span: { archetype: 'harness' } } }), agent('ok', { extra: 'x' })], {
        agent: { name: 'a', extra: { driver: 'claude' } },
      }),
    );
    expect(m.steps[0].extra).toEqual({ span: { archetype: 'harness' } });
    expect(m.steps[1].extra).toBeNull();
    expect(m.agentExtra).toEqual({ driver: 'claude' });
  });
});

describe('tokenSeries', () => {
  it('reads per-call metrics as measured context; turn metrics calibrate and spread', () => {
    const perCall = model(
      atif([
        user('hi'),
        agent('', {
          ...call('get_weather', { city: 'Paris' }, '{}'),
          metrics: { prompt_tokens: 2000, completion_tokens: 20, cost_usd: 0.001 },
        }),
        agent('It rains.', { metrics: { prompt_tokens: 2100, completion_tokens: 30, cost_usd: 0.002 } }),
      ]),
    );
    expect(perCall.series.ctxLevel[1]).toBe(2);
    expect(perCall.series.prompt[2]).toBe(2100);
    expect(perCall.series.cumTokens[2]).toBe(2000 + 20 + 2100 + 30);

    const text = 'x'.repeat(4000); // 1000 tokens
    const turn = model(
      atif([
        user(text),
        agent('', call('Read', { file_path: 'a.py' }, text)),
        agent('', call('Read', { file_path: 'b.py' }, text)),
        agent('Done', {
          metrics: {
            prompt_tokens: 60000,
            completion_tokens: 300,
            cached_tokens: 55000,
            cost_usd: 0.3,
            extra: { usage_scope: 'turn' },
          },
        }),
        user('more'),
        agent('', call('Read', { file_path: 'c.py' }, text)),
      ]),
    );
    const s = turn.series;
    const sum = s.prompt[1] + s.prompt[2] + s.prompt[3];
    expect(Math.abs(sum - 60000)).toBeLessThan(1e-6);
    expect(Math.abs(s.cumTokens[3] - 60300)).toBeLessThan(1e-6);
    expect(Math.abs(s.cumCost[3] - 0.3)).toBeLessThan(1e-9);
    expect(s.tokLevel[1]).toBe(1);
    // The hidden prefix the turn implies carries into the unmetered running turn, marked estimated.
    expect(s.tokLevel[5]).toBe(0);
    expect(s.context[5]).toBeGreaterThan(s.context[4]);
    expect(turn.summary.tokens).toBe(60300);
    expect(turn.summary.cachedShare).toBe(55000 / 60000);
    expect(turn.summary.estimatedTokens).toBeGreaterThan(0);
  });
});

describe('compactions', () => {
  it('come from the summary marker and from measured drops', () => {
    const big = 'y'.repeat(400000);
    const marked = model(
      atif([
        user('go'),
        agent('', call('Read', { file_path: 'a.py' }, big)),
        user('This session is being continued from a previous conversation that ran out of context.'),
        agent('ok'),
      ]),
    );
    expect(marked.compactions).toHaveLength(1);
    expect(marked.compactions[0].i).toBe(2);
    expect(marked.compactions[0].before).toBeGreaterThan(100000);
    expect(marked.compactions[0].after).toBeLessThan(1000);

    const steps = normalizeSteps(
      atif([
        agent('a', { metrics: { prompt_tokens: 150000, completion_tokens: 10 } }),
        agent('b', { metrics: { prompt_tokens: 20000, completion_tokens: 10 } }),
      ]).steps,
    );
    const found = compactions(steps, tokenSeries(steps));
    expect(found).toHaveLength(1);
    expect(found[0].measured).toBe(true);
  });
});

describe('tool stats, search and downsampling', () => {
  it('counts tools, finds text and keeps peaks', () => {
    const steps = normalizeSteps(
      atif([
        agent('', call('Read', { file_path: '/w/repo/src/a.py' }, 'x')),
        agent(
          '',
          call('Edit', { file_path: '/w/repo/src/a.py', old_string: 'a', new_string: 'b' }, 'Error: no', {
            is_error: true,
          }),
        ),
        agent('Hello Month Boundary', call('Read', { file_path: '/w/repo/tests/t.py' }, 'y')),
      ]).steps,
    );
    expect(toolStats(steps).map((t) => [t.name, t.calls, t.errors])).toEqual([
      ['Read', 2, 0],
      ['Edit', 1, 1],
    ]);
    expect(search(steps, 'month boundary')).toEqual([2]);
    expect(search(steps, '  ')).toEqual([]);
    const values = Float64Array.from({ length: 3000 }, (_, i) => (i === 1234 ? 999 : i % 7));
    const b = downsample(values, 0, 2999, 500);
    expect(b.length).toBeLessThanOrEqual(500);
    expect(Math.max(...b.map((x) => x.max))).toBe(999);
    expect(b[0].i0).toBe(0);
    expect(b[b.length - 1].i1).toBe(2999);
    expect(downsample(values, 10, 12, 100).map((x) => x.i0)).toEqual([10, 11, 12]);
  });
});

describe('formatting', () => {
  it('formats token counts', () => {
    expect([
      fmtTokens(229e6),
      fmtTokens(12.04e6),
      fmtTokens(179000),
      fmtTokens(13900),
      fmtTokens(950),
    ]).toEqual(['229M', '12.0M', '179k', '13.9k', '950']);
  });
});

describe('summarize', () => {
  it("sums the steps' metrics, like the stored list; final_metrics only without them", () => {
    // final_metrics that disagree with the steps lose: the control service stores the step sums.
    const m = model(
      atif(
        [
          user('hi'),
          agent('ok', {
            metrics: { prompt_tokens: 100, completion_tokens: 5, cached_tokens: 90, cost_usd: 0.01 },
          }),
        ],
        {
          final_metrics: {
            total_prompt_tokens: 999,
            total_completion_tokens: 9,
            total_cached_tokens: 90,
            total_cost_usd: 0.5,
            total_steps: 2,
          },
          agent: 'nope',
        },
      ),
    );
    expect(m.summary.tokens).toBe(105);
    expect(m.summary.cost).toBe(0.01);
    expect(m.summary.cachedShare).toBe(0.9);
    expect(m.summary.calls).toBe(1);
    expect(m.summary.agentName).toBe('');
    const bare = model(
      atif([user('hi'), agent('ok')], {
        final_metrics: { total_prompt_tokens: 300, total_completion_tokens: 7, total_cost_usd: 0.02 },
      }),
    );
    expect(bare.summary.tokens).toBe(307);
    expect(bare.summary.estimatedTokens).toBe(0);
    expect(bare.summary.cost).toBe(0.02);
    expect(bare.summary.estimatedCost).toBe(0);
    expect(bare.summary.hasCost).toBe(true);
  });

  it('ignores non-model agent steps for calls, estimated tokens and estimated cost (#1916)', () => {
    // Reproduces the ATIF 2.0 trace shape from a dogfood run where 2 phantom user AGENT_RESPONSE steps
    // (no model, no metrics, no tool calls) sit beside 3 measured gemini-2.5-flash-lite LLM steps.
    const doc = {
      schema_version: 'ATIF-v2.0',
      schema_kind: 'trajectory',
      session_id: '54e64857-d064-4c18-ac57-9d916ac98f1c',
      trajectory_id: '54e64857-d064-4c18-ac57-9d916ac98f1c',
      agent: { name: 'pirate-agent', version: 'unknown', model: { name: 'gemini-2.5-flash-lite' } },
      steps: [
        { step_id: 1, source: 'user', start_time: '2026-11-27T11:53:46Z', content: [{ type: 'text', text: 'hi' }] },
        {
          step_id: 2,
          source: 'agent',
          start_time: '2026-11-27T11:53:46Z',
          content: [{ type: 'text', text: 'hi' }],
          stop_reason: 'completed',
          extensions: { 'com.google.adk': { span: { agent: 'user' } } },
        },
        {
          step_id: 3,
          source: 'agent',
          start_time: '2026-11-27T11:53:47Z',
          end_time: '2026-11-27T11:53:55Z',
          model: { name: 'gemini-2.5-flash-lite' },
          content: [{ type: 'text', text: 'Ahoy there, matey!' }],
          stop_reason: 'completed',
          metrics: { input_tokens: 493, output_tokens: 90, cost_usd: 0.002829, reasoning_tokens: 51 },
          extensions: { 'com.google.adk': { span: { agent: 'pirate_agent' } } },
        },
        { step_id: 4, source: 'user', start_time: '2026-11-27T11:53:57Z', content: [{ type: 'text', text: 'Translate this sentence to pirate slang: Hello my friend, where is the treasure?' }] },
        {
          step_id: 5,
          source: 'agent',
          start_time: '2026-11-27T11:53:57Z',
          content: [{ type: 'text', text: 'Translate this sentence to pirate slang: Hello my friend, where is the treasure?' }],
          stop_reason: 'completed',
          extensions: { 'com.google.adk': { span: { agent: 'user' } } },
        },
        {
          step_id: 6,
          source: 'agent',
          start_time: '2026-11-27T11:53:58Z',
          end_time: '2026-11-27T11:54:00Z',
          model: { name: 'gemini-2.5-flash-lite' },
          content: [{ type: 'action', action_id: 'a1' }],
          actions: [{ action_id: 'a1', type: 'tool', name: 'translate_to_pirate', arguments: { text: 'Hello' }, output: [{ type: 'text', text: 'Ahoy' }] }],
          stop_reason: 'tools',
          metrics: { input_tokens: 612, output_tokens: 127, cost_usd: 0.003741, reasoning_tokens: 97 },
          extensions: { 'com.google.adk': { span: { agent: 'pirate_agent' } } },
        },
        {
          step_id: 7,
          source: 'agent',
          start_time: '2026-11-27T11:54:01Z',
          end_time: '2026-11-27T11:54:02Z',
          model: { name: 'gemini-2.5-flash-lite' },
          content: [{ type: 'text', text: 'Aye, matey!' }],
          stop_reason: 'completed',
          metrics: { input_tokens: 800, output_tokens: 111, cost_usd: 0.004065, reasoning_tokens: 56 },
          extensions: { 'com.google.adk': { span: { agent: 'pirate_agent' } } },
        },
      ],
      final_metrics: {
        total_input_tokens: 1905,
        total_output_tokens: 328,
        total_cost_usd: 0.010635,
        total_steps: 7,
        total_llm_calls: 3,
      },
    };
    const m = model(doc);
    expect(m.summary.calls).toBe(3);
    expect(m.summary.tokens).toBe(2233);
    expect(m.summary.estimatedTokens).toBe(0);
    expect(m.summary.cost).toBeCloseTo(0.010635, 9);
    expect(m.summary.estimatedCost).toBe(0);
    // Non-model steps 2 and 5 carry zero estimated prompt/completion/cost in the series.
    expect([m.series.prompt[1], m.series.completion[1], m.series.cost[1]]).toEqual([0, 0, 0]);
    expect([m.series.prompt[4], m.series.completion[4], m.series.cost[4]]).toEqual([0, 0, 0]);
  });

  it('distinguishes unrecorded cost from an explicit $0 cost', () => {
    const noCost = model(
      atif([
        user('hi'),
        agent('ok', { metrics: { prompt_tokens: 100, completion_tokens: 5 } }),
      ]),
    );
    expect(noCost.steps[1].metrics?.costRecorded).toBe(false);
    expect(noCost.summary.hasCost).toBe(false);
    expect(noCost.summary.cost).toBe(0);
    expect(noCost.summary.estimatedCost).toBe(0);

    const zeroCost = model(
      atif([
        user('hi'),
        agent('ok', { metrics: { prompt_tokens: 100, completion_tokens: 5, cost_usd: 0 } }),
      ]),
    );
    expect(zeroCost.steps[1].metrics?.costRecorded).toBe(true);
    expect(zeroCost.summary.hasCost).toBe(true);
    expect(zeroCost.summary.cost).toBe(0);

    const fmOnlyCost = model(
      atif(
        [user('hi'), agent('ok', { metrics: { prompt_tokens: 100, completion_tokens: 5 } })],
        { final_metrics: { total_prompt_tokens: 100, total_completion_tokens: 5, total_cost_usd: 0.03 } },
      ),
    );
    expect(fmOnlyCost.steps[1].metrics?.costRecorded).toBe(false);
    expect(fmOnlyCost.summary.hasCost).toBe(true);
    expect(fmOnlyCost.summary.cost).toBe(0.03);
  });

  it('extracts ATIF 1.8 and ATIF 2.0 final_metrics pricing provenance and step costSource', () => {
    const pricing = {
      source: 'cloudbilling_catalog',
      snapshot_date: '2026-11-16',
      assumptions: 'GCP Cloud Billing list price, standard on-demand tier, USD/1M tokens',
      skus: ['SKU-INPUT', 'SKU-OUTPUT'],
      fallback: true,
    };
    const v1 = model(
      atif(
        [
          user('hi'),
          agent('ok', {
            metrics: { prompt_tokens: 100, completion_tokens: 20, cost_usd: 0.005, extra: { cost_source: 'cloudbilling_catalog' } },
          }),
        ],
        { final_metrics: { total_cost_usd: 0.005, extra: { pricing } } },
      ),
    );
    expect(v1.steps[1].metrics?.costSource).toBe('cloudbilling_catalog');
    expect(v1.summary.pricing).toEqual({
      source: 'cloudbilling_catalog',
      snapshotDate: '2026-11-16',
      assumptions: 'GCP Cloud Billing list price, standard on-demand tier, USD/1M tokens',
      skus: ['SKU-INPUT', 'SKU-OUTPUT'],
      fallback: true,
    });

    const v2 = model({
      schema_version: 'ATIF-v2.0',
      schema_kind: 'trajectory',
      session_id: 's-v2',
      trajectory_id: 't-v2',
      agent: { name: 'bot', model: { name: 'gemini-2.5-flash' } },
      steps: [
        { step_id: 1, source: 'user', content: [{ type: 'text', text: 'hi' }] },
        {
          step_id: 2,
          source: 'agent',
          content: [{ type: 'text', text: 'ok' }],
          metrics: { input_tokens: 100, output_tokens: 20, cost_usd: 0.005, cost_source: 'cloudbilling_catalog' },
        },
      ],
      final_metrics: {
        total_input_tokens: 100,
        total_output_tokens: 20,
        total_cost_usd: 0.005,
        extensions: { 'com.google.adk': { pricing } },
      },
    });
    expect(v2.steps[1].metrics?.costSource).toBe('cloudbilling_catalog');
    expect(v2.summary.pricing).toEqual(v1.summary.pricing);
    expect(model(atif([user('hi'), agent('ok')])).summary.pricing).toBeUndefined();
  });
});

describe('turns', () => {
  it('carry the prompt, what the agent ended with, totals and whether it still runs', () => {
    const m: AtifModel = model(
      atif([
        user('Plan looks good. Fix the **month** boundary bug.'),
        agent('', call('Edit', { file_path: '/w/src/a.py', old_string: 'a', new_string: 'b' }, 'updated')),
        agent('', call('Edit', { file_path: '/w/src/a.py', old_string: 'b', new_string: 'c' }, 'updated')),
        agent(
          '',
          call('Edit', { file_path: '/w/src/b.py', old_string: 'x', new_string: 'y' }, '<tool_use_error>no</tool_use_error>', {
            is_error: true,
          }),
        ),
        agent('', call('Bash', { command: 'uv run pytest -q' }, 'Exit code 1\n1 failed')),
        agent('', call('Bash', { command: 'uv run pytest -q' }, '12 passed')),
        agent("## Summary\n\nFixed the *month* boundary: rows bucket in the account's zone.\n\n- a.py"),
        user('Now run the linter'),
        agent('', call('Bash', { command: 'uv run ruff check' }, 'Exit code 1\nE501')),
      ]),
    );
    const [t1, t2] = m.turns;
    expect(m.turns).toHaveLength(2);
    expect([t1.start, t1.end, t2.start, t2.end]).toEqual([0, 6, 7, 8]);
    expect(t1.ask).toBe('Fix the month boundary bug');
    expect(t1.ended).toBe("Fixed the month boundary: rows bucket in the account's zone.");
    expect(t1.errors).toBe(2);
    expect(t1.running).toBe(false);
    // The last turn has no reply yet.
    expect(t2.running).toBe(true);
    expect(t2.ended).toBe('');
    expect([...m.turnOf]).toEqual([0, 0, 0, 0, 0, 0, 0, 1, 1]);
    expect(Math.abs(t1.tokens + t2.tokens - m.series.cumTokens[8])).toBeLessThan(1e-6);
    expect(turns([], m.series)).toEqual([]);
  });
});

describe('oneLine', () => {
  it('skips headings, fences and list marks', () => {
    expect(oneLine('## Summary\n\n```\nx\n```\n- **Moved** the `exporter`.\nmore')).toBe(
      'Moved the exporter.',
    );
    expect(oneLine('a'.repeat(50), 20)).toBe(`${'a'.repeat(19)}...`);
    expect(oneLine('')).toBe('');
  });
});
