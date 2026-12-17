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

// The llm-agent module lens on the LlmAgent, inventory, hybrid and workflow runs: agent turns, tools,
// transfers, agent path, model calls, the compaction-only KPI, and strict gating.
import { describe, expect, it } from 'vitest';
import { VIZ_CATEGORICAL_ORDER } from '../../../ui/shared/dataviz/viz.ts';
import type { AtifModel } from '../../../platform/traces/atifModel.ts';
import type { StepRange } from '../../../platform/traces/contract.ts';
import { analyze } from '../../../features/traces/atif/analyze.ts';
import { lensScopes, resolveTraceContributions } from '../../../features/traces/registry.ts';
import { llmAgentLens, agentAt } from '../traces/index.ts';
import { loadModel as load } from '../../../features/traces/__tests__/lensTestUtil.ts';

const rail = (id: string) => llmAgentLens.railSections?.find((r) => r.id === id);
const renderer = (id: string) => llmAgentLens.stepRenderers?.find((r) => r.id === id);
const peak = llmAgentLens.kpis?.find((k) => k.id === 'peak-context');
const segs = (model: AtifModel, scope?: StepRange[]) =>
  (llmAgentLens.segments?.(model, scope) ?? []).map(({ key, start, end, token }) => ({ key, start, end, token }));
const matching = (id: string, model: AtifModel) => model.steps.filter((s) => renderer(id)?.matches?.(s, model)).map((s) => s.i);
const [blue, teal] = VIZ_CATEGORICAL_ORDER;

describe('llmAgentLens on the LlmAgent run', () => {
  it('draws agent turns colored by agent, split at prompts and at the transfer', async () => {
    const model = await load('llm_run.atif.json');
    expect(segs(model)).toEqual([
      { key: 'llm_assistant', start: 0, end: 2, token: blue },
      { key: 'llm_assistant', start: 3, end: 5, token: blue },
      { key: 'refund_agent', start: 6, end: 7, token: teal },
    ]);
  });

  it('lists tool calls and the agent path in the rail', async () => {
    const model = await load('llm_run.atif.json');
    expect(rail('tool-calls')?.rows(model)).toEqual([
      { label: 'list_recent_charges', value: '1 call', step: 1 },
      { label: 'lookup_invoice', value: '1 call', step: 4 },
      { label: 'cancel_pending_invoice', value: '1 call', step: 6 },
    ]);
    expect(rail('agent-path')?.rows(model)).toEqual([
      { label: 'llm_assistant', value: '6 steps', step: 0 },
      { label: 'refund_agent', value: '2 steps', step: 6 },
    ]);
  });

  it("shows each model call's request and response, and the transfer", async () => {
    const model = await load('llm_run.atif.json');
    expect(matching('model-call', model)).toEqual([1, 2, 4, 5, 6, 7]);
    expect(renderer('model-call')?.blocks(model.steps[6], model)).toEqual([
      {
        kind: 'facts',
        title: 'Model call',
        rows: [
          { label: 'Agent', value: 'refund_agent' },
          { label: 'Model', value: 'gemini-3.8-flash' },
          { label: 'Request', value: '1,920 tokens (0 cached)' },
          { label: 'Response', value: 'cancel_pending_invoice' },
        ],
      },
    ]);
    expect(renderer('model-call')?.blocks(model.steps[7], model)[0]).toMatchObject({ rows: expect.arrayContaining([{ label: 'Response', value: 'Reply (58 tokens)' }]) });
    expect(matching('transfer', model)).toEqual([5]);
    expect(renderer('transfer')?.blocks(model.steps[5], model)[0]).toMatchObject({
      rows: [
        { label: 'From', value: 'llm_assistant' },
        { label: 'To', value: 'refund_agent' },
      ],
    });
  });

  it('reports peak input context on every run and adds compaction support when compacted', async () => {
    const model = await load('llm_run.atif.json');
    expect(model.compactions).toEqual([]);
    expect(peak?.value(model)).toEqual({ figure: '2.8k' });
    const compacted: AtifModel = { ...model, compactions: [{ i: 4, before: 2480, after: 900, measured: true }] };
    expect(peak?.value(compacted)).toEqual({ figure: '2.8k', support: '1 compaction' });
  });
});

describe('llmAgentLens on the inventory run', () => {
  it('draws one agent turn, peak context, and no agent path or transfers', async () => {
    const model = await load('inventory_run.atif.json');
    expect(segs(model)).toEqual([{ key: 'inventory_agent', start: 0, end: 2, token: blue }]);
    expect(rail('agent-path')?.rows(model)).toEqual([]);
    expect(peak?.value(model)).toEqual({ figure: '1.6k' });
  });

  it('does not split Agent path or segments when ATIF agent.name is hyphenated and ADK spans use underscored root_agent_name', async () => {
    const base = await load('inventory_run.atif.json');
    // Simulate a hyphenated project name (`pirate-r7b-86cf`) with a user step lacking span.agent
    // and agent steps carrying ADK's underscored `pirate_r7b_86cf` (matching local/BigQuery ATIF).
    const model: AtifModel = {
      ...base,
      agentExtra: { span: { archetype: 'llm-agent' } },
      summary: { ...base.summary, agentName: 'pirate-r7b-86cf' },
      steps: base.steps.map((s) =>
        s.kind === 'user'
          ? { ...s, extra: {} }
          : { ...s, extra: { ...(s.extra ?? {}), span: { agent: 'pirate_r7b_86cf', archetype: 'llm-agent' } } },
      ),
    };
    expect(model.steps.map((s) => agentAt(model, s.i))).toEqual([
      'pirate_r7b_86cf',
      'pirate_r7b_86cf',
      'pirate_r7b_86cf',
    ]);
    expect(segs(model)).toEqual([{ key: 'pirate_r7b_86cf', start: 0, end: 2, token: blue }]);
    expect(rail('agent-path')?.rows(model)).toEqual([]);
  });

  it('groups user prompts with their handling agent in multi-agent runs whose agent.name differs from span agents', async () => {
    const base = await load('llm_run.atif.json');
    const model: AtifModel = {
      ...base,
      summary: { ...base.summary, agentName: 'my-support-bot' },
      steps: base.steps.map((s) => (s.kind === 'user' ? { ...s, extra: {} } : s)),
    };
    expect(rail('agent-path')?.rows(model)).toEqual([
      { label: 'llm_assistant', value: '6 steps', step: 0 },
      { label: 'refund_agent', value: '2 steps', step: 6 },
    ]);
  });

  it('attributes native ATIF 2.0 multi-agent steps via step.agent_name (extra.author) when span.agent is absent', () => {
    const parsed = analyze({
      schema_version: 'ATIF-v2.0',
      schema_kind: 'trajectory',
      session_id: 's-eval-multi',
      trajectory_id: 't-eval-multi',
      agent: { name: 'coordinator' },
      steps: [
        { step_id: 1, source: 'user', content: [{ type: 'text', text: 'Help me' }] },
        { step_id: 2, source: 'agent', agent_name: 'weather_agent', content: [{ type: 'text', text: '18C' }] },
        { step_id: 3, source: 'agent', agent_name: 'booking_agent', content: [{ type: 'text', text: 'Booked' }] },
      ],
    });
    if (parsed.ok === false) throw new Error(parsed.error);
    expect(parsed.model.steps.map((s) => agentAt(parsed.model, s.i))).toEqual([
      'weather_agent',
      'weather_agent',
      'booking_agent',
    ]);
    expect(rail('agent-path')?.rows(parsed.model)).toEqual([
      { label: 'weather_agent', value: '2 steps', step: 0 },
      { label: 'booking_agent', value: '1 step', step: 2 },
    ]);
  });
});

describe('llmAgentLens on the hybrid run', () => {
  it('claims only the triage step and none of the harness tools', async () => {
    const model = await load('hybrid_run.atif.json');
    const { lenses } = resolveTraceContributions('incident_hybrid');
    const scope = lensScopes(model, lenses, 'incident_hybrid').get('llm-agent');
    expect(scope).toEqual([{ start: 2, end: 2 }]);
    expect(segs(model, scope)).toEqual([{ key: 'triage_analyst', start: 2, end: 2, token: blue }]);
    expect(rail('tool-calls')?.rows(model)).toEqual([]);
    expect(rail('agent-path')?.rows(model)).toEqual([]);
    expect(matching('model-call', model)).toEqual([2]);
    expect(matching('transfer', model)).toEqual([]);
  });
});

describe('llmAgentLens on the workflow run', () => {
  it('claims nothing in a pure workflow run', async () => {
    const model = await load('workflow_run.atif.json');
    expect(rail('tool-calls')?.rows(model)).toEqual([]);
    expect(matching('model-call', model)).toEqual([]);
  });
});

describe('llm-agent gating', () => {
  it('resolves the llm-agent lens with every slot it implements on LlmAgents and the hybrid only', () => {
    for (const app of ['llm_assistant', 'inventory_agent']) {
      const lenses = resolveTraceContributions(app).lenses;
      expect(lenses.map((l) => l.id), app).toEqual(['llm-agent']);
      const [lens] = lenses;
      expect(lens.moduleId).toBe('llm-agent');
      expect(lens.segments).toBeTypeOf('function');
      expect(lens.railSections?.map((r) => r.id)).toEqual(['tool-calls', 'agent-path']);
      expect(lens.kpis?.map((k) => k.id)).toEqual(['peak-context']);
      expect(lens.stepRenderers?.map((r) => r.id)).toEqual(['model-call', 'transfer']);
      expect('overlays' in lens).toBe(false);
      expect('listColumns' in lens).toBe(false);
    }
    expect(resolveTraceContributions('incident_hybrid').lenses.map((l) => l.id)).toContain('llm-agent');
    for (const app of ['order_workflow', 'pr_reviewer']) {
      expect(resolveTraceContributions(app).lenses.map((l) => l.id), app).not.toContain('llm-agent');
    }
  });
});
