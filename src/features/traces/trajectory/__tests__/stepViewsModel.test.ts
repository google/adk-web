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

// The Graph and Context modes' pure model (restored from the run page's tests): the path over the agent graph,
// the step descriptors and what filled each model call's context window.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { analyze, peakContextStep, stepContextTokens } from '../../atif/analyze.ts';
import type { AtifModel } from '../../../../platform/traces/atifModel.ts';
import { buildTrajectory } from '../model.ts';
import { chartTakeaway, graphStepDescriptor, runContextCalls, stepContextBreakdown } from '../stepViewsModel.ts';

const HYBRID_FIXTURE = path.resolve(__dirname, '../../fixtures/hybrid_run.atif.json');

function loadAtifFile(filePath: string): AtifModel {
  const res = analyze(fs.readFileSync(filePath, 'utf8'));
  if (!res.ok) throw new Error((res as { error: string }).error);
  return res.model;
}

describe('traceRunModel Context and step descriptor pure functions (#278)', () => {
  it('formats step scrubber descriptors with actor -> target transition and duration', () => {
    const hybrid = loadAtifFile(HYBRID_FIXTURE);
    const step4 = graphStepDescriptor(hybrid, 'incident_responder', 3);
    expect(step4.transition).toBe('coding_assistant → read_file');
    expect(step4.label).toBe('Step 4 of 11: coding_assistant → read_file (3.00 s)');
    expect(step4.inspectNode).toBe('coding_assistant');
    expect(step4.replayPrompt).toContain('SLO alert slo_breach_p99_spike');
  });

  it('extends Peak context computation with per-call context breakdown and archetype capability items', () => {
    const hybrid = loadAtifFile(HYBRID_FIXTURE);
    const takeaway = chartTakeaway(hybrid);
    const peakBreakdown = stepContextBreakdown(hybrid, takeaway.peakI, 'incident_responder');

    expect(peakBreakdown.isPeak).toBe(true);
    expect(peakBreakdown.total).toBe(Math.round(hybrid.series.prompt[takeaway.peakI]));
    expect(peakBreakdown.total).toBe(peakBreakdown.prompt);
    expect(
      peakBreakdown.system +
        peakBreakdown.toolSchemas +
        peakBreakdown.capabilities +
        peakBreakdown.history +
        peakBreakdown.toolOutput,
    ).toBe(peakBreakdown.total);
    expect(peakBreakdown.capabilities).toBeGreaterThan(0);
    expect(peakBreakdown.capabilityItems).toEqual(
      expect.arrayContaining(['workspace', 'bash', 'compaction', 'approvals', 'policy']),
    );
    expect(peakBreakdown.cachedPct).toBe(93);

    const calls = runContextCalls(hybrid, 'incident_responder');
    expect(calls.length).toBe(10);
    expect(calls.some((c) => c.isPeak)).toBe(true);
  });

  it('partitions input (prompt) tokens only and excludes output tokens from context buckets', () => {
    const res = analyze({
      schema_version: 'ATIF-v2.0',
      schema_kind: 'trajectory',
      session_id: 'pirate-local-1',
      agent: { name: 'pirate-r7b-86cf', model: { name: 'gemini-2.5-flash-lite' } },
      steps: [
        {
          step_id: 1,
          source: 'user',
          content: [{ type: 'text', text: 'Translate this sentence to pirate slang: Hello my friend, where is the restaurant?' }],
        },
        {
          step_id: 2,
          source: 'agent',
          model: { name: 'gemini-2.5-flash-lite' },
          content: [{ type: 'action', action_id: 'a1' }],
          actions: [
            {
              action_id: 'a1',
              type: 'tool',
              name: 'translate_to_pirate_slang',
              arguments: { sentence: 'Hello my friend, where is the restaurant?' },
              output: [{ type: 'text', text: '{"translated":"Ahoy me hearty, where be the galley?"}' }],
            },
          ],
          metrics: { input_tokens: 510, output_tokens: 159, cached_tokens: 0 },
        },
        {
          step_id: 3,
          source: 'agent',
          model: { name: 'gemini-2.5-flash-lite' },
          content: [{ type: 'text', text: 'Ahoy me hearty, where be the galley?' }],
          metrics: { input_tokens: 784, output_tokens: 140, cached_tokens: 0 },
        },
      ],
    });
    if (!res.ok) throw new Error(res.error);

    const step2 = stepContextBreakdown(res.model, 1, 'pirate-r7b-86cf');
    expect(step2.total).toBe(510);
    expect(step2.prompt).toBe(510);
    expect(step2.completion).toBe(159);
    // Step 2's own tool observation hasn't entered context yet when Step 2 calls the model.
    expect(step2.toolOutput).toBe(0);
    expect(step2.system + step2.toolSchemas + step2.capabilities + step2.history + step2.toolOutput).toBe(510);

    const step3 = stepContextBreakdown(res.model, 2, 'pirate-r7b-86cf');
    expect(step3.total).toBe(784);
    expect(step3.prompt).toBe(784);
    expect(step3.completion).toBe(140);
    expect(step3.system + step3.toolSchemas + step3.capabilities + step3.history + step3.toolOutput).toBe(784);
    expect(step3.toolOutput).toBeGreaterThan(0);
  });

  it('uses one consistent context rule across stepContextTokens, peakContextStep, stepContextBreakdown, and trajectory leaves when a step is missing metrics', () => {
    const bigOutput = 'word '.repeat(2_000);
    const res = analyze({
      schema_version: 'ATIF-v2.0',
      schema_kind: 'trajectory',
      session_id: 'mixed-metrics-1',
      agent: { name: 'mixed-agent', model: { name: 'gemini-2.5-flash-lite' } },
      steps: [
        {
          step_id: 1,
          source: 'user',
          content: [{ type: 'text', text: 'Summarize the logs.' }],
        },
        {
          step_id: 2,
          source: 'agent',
          model: { name: 'gemini-2.5-flash-lite' },
          content: [{ type: 'action', action_id: 'a1' }],
          actions: [
            {
              action_id: 'a1',
              type: 'tool',
              name: 'read_logs',
              arguments: { limit: 10 },
              output: [{ type: 'text', text: 'log line 1\nlog line 2' }],
            },
          ],
          metrics: { input_tokens: 500, output_tokens: 40, cached_tokens: 0 },
        },
        {
          step_id: 3,
          source: 'agent',
          model: { name: 'gemini-2.5-flash-lite' },
          content: [{ type: 'text', text: bigOutput }],
          // No `metrics`: tokLevel[2] === 0; series.context[2] > series.prompt[2].
        },
      ],
    });
    if (!res.ok) throw new Error(res.error);

    const { model } = res;
    expect(model.series.tokLevel[1]).toBe(2);
    expect(model.series.tokLevel[2]).toBe(0);

    const step3Ctx = stepContextTokens(model, 2);
    const peak = peakContextStep(model);
    const takeaway = chartTakeaway(model);
    const breakdown = stepContextBreakdown(model, 2, 'mixed-agent');
    const trajectory = buildTrajectory(model);

    expect(peak.peakI).toBe(2);
    expect(peak.peak).toBe(step3Ctx);
    expect(takeaway.peakI).toBe(peak.peakI);
    expect(takeaway.peak).toBe(peak.peak);
    expect(breakdown.total).toBe(Math.round(step3Ctx));
    expect(breakdown.isPeak).toBe(true);
    expect(Math.max(...trajectory.leaves.map((l) => l.ctx))).toBeLessThanOrEqual(trajectory.peak.peak);
  });
});
