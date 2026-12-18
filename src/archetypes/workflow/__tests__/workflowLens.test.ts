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

// The workflow module lens on the workflow, hybrid, LlmAgent and inventory runs: node runs, path,
// timings, failed node, route and gate facts, and strict gating.
import { describe, expect, it } from 'vitest';
import { VIZ_CATEGORICAL_ORDER } from '../../../ui/shared/dataviz/viz.ts';
import type { AtifModel } from '../../../platform/traces/atifModel.ts';
import type { StepRange } from '../../../platform/traces/contract.ts';
import { archetypeById, registerArchetype } from '../../../archetypes/registry.ts';
import { lensScopes, resolveTraceContributions } from '../../../features/traces/registry.ts';
import { loadModel as load, modelOf, rawOf } from '../../../features/traces/__tests__/lensTestUtil.ts';
import { gateLine, workflowLens } from '../traces/index.ts';

const rail = (id: string) => workflowLens.railSections?.find((r) => r.id === id);
const renderer = (id: string) => workflowLens.stepRenderers?.find((r) => r.id === id);
const gates = workflowLens.overlays?.find((o) => o.id === 'approval-gates');
const segs = (model: AtifModel, scope?: StepRange[]) =>
  (workflowLens.segments?.(model, scope) ?? []).map(({ key, start, end, status }) => ({ key, start, end, ...(status ? { status } : {}) }));

describe('workflowLens on the workflow run', () => {
  it('draws one segment per node run, each node its own hue in order', async () => {
    const model = await load('workflow_run.atif.json');
    expect(segs(model)).toEqual([
      { key: 'intake_classifier', start: 1, end: 1 },
      { key: 'order_lookup', start: 2, end: 2 },
      { key: 'fraud_check', start: 3, end: 3 },
      { key: 'join_verification', start: 4, end: 4 },
      { key: 'refund_policy_critic', start: 5, end: 5 },
      { key: 'issue_refund', start: 6, end: 7 },
    ]);
    expect(workflowLens.segments?.(model).map((s) => s.token)).toEqual(VIZ_CATEGORICAL_ORDER.slice(0, 6));
  });

  it('fills Node timings and the Path list column; no failed node', async () => {
    const model = await load('workflow_run.atif.json');
    const path = 'intake_classifier → order_lookup → fraud_check → join_verification → refund_policy_critic → issue_refund';
    expect(workflowLens.listColumns?.[0].cell({ app: 'order_workflow', runId: 'r', source: 'fixture' }, model)).toBe(path);
    expect(workflowLens.listColumns?.[0].cell({ app: 'order_workflow', runId: 'r', source: 'fixture' }, null)).toBeNull();
    expect(rail('node-timings')?.rows(model)).toEqual([
      { label: 'intake_classifier', value: '1 s', step: 1 },
      { label: 'order_lookup', value: '3 s', step: 2 },
      { label: 'fraud_check', step: 3 },
      { label: 'join_verification', value: '1 s', step: 4 },
      { label: 'refund_policy_critic', value: '3 s', step: 5 },
      { label: 'issue_refund', value: '4 min 4 s', step: 6 },
    ]);
    expect(rail('failed-node')?.rows(model)).toEqual([]);
  });

  it('shows the route decision and the approved gate as read-only facts', async () => {
    const model = await load('workflow_run.atif.json');
    const route = renderer('route');
    expect(model.steps.filter((s) => route?.matches?.(s, model)).map((s) => s.i)).toEqual([5]);
    expect(route?.blocks(model.steps[5], model)).toEqual([
      {
        kind: 'facts',
        title: 'Route decision',
        rows: [
          { label: 'From', value: 'refund_policy_critic' },
          { label: 'To', value: 'issue_refund' },
          { label: 'Reason', value: 'Inside the 30-day window; risk score 14' },
        ],
      },
    ]);
    const gate = renderer('gate');
    expect(model.steps.filter((s) => gate?.matches?.(s, model)).map((s) => s.i)).toEqual([6]);
    expect(gate?.blocks(model.steps[6], model)[0]).toMatchObject({
      rows: [
        { label: 'Status', value: 'Approved' },
        { label: 'Request', value: 'issue_refund A1007 $649.00' },
        { label: 'Decided by', value: 'u-3efe46 via Slack' },
        { label: 'Waited', value: '4 min' },
      ],
    });
    expect(gates?.gate?.(model)).toMatchObject({ status: 'approved', via: 'slack' });
    expect(gates?.marks?.(model)).toEqual([{ id: 'gate-6', label: 'Approved by u-3efe46 via Slack after 4 min', step: 6, kind: 'approval-gate' }]);
  });

  it('words gates like the harness lens, naming the tool once', () => {
    expect(gateLine({ status: 'waiting', tool: 'issue_refund', command: 'issue_refund A1007 $649.00', waitedMs: 90_000 })).toBe(
      'Waiting for approval, issue_refund A1007 $649.00, waited 2 min',
    );
    expect(gateLine({ status: 'waiting', tool: 'bash', command: 'git push', waitedMs: 10_000 })).toBe('Waiting for approval, bash git push, waited under a minute');
    expect(gateLine({ status: 'denied', tool: 'issue_refund', by: 'u-1', via: 'teams' })).toBe('Denied by u-1 via Teams');
    expect(gateLine({ status: 'approved', tool: 'issue_refund', via: 'pager' })).toBe('Approved via pager');
  });

  it("labels a node's input and output from its call", async () => {
    const model = await load('workflow_run.atif.json');
    const io = renderer('node-io');
    expect(model.steps.filter((s) => io?.matches?.(s, model)).map((s) => s.i)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    const [block] = io?.blocks(model.steps[3], model) ?? [];
    expect(block).toMatchObject({ kind: 'facts', title: 'Node' });
    expect(block.kind === 'facts' && block.rows.map((r) => r.label)).toEqual(['Node', 'Input', 'Output']);
    expect(block.kind === 'facts' && block.rows[0].value).toBe('fraud_check');
  });

  it('marks a node failed when its run ends on a failed step', async () => {
    const raw = await rawOf('workflow_run.atif.json');
    const actions = raw.steps[3].actions as Record<string, unknown>[];
    actions[0] = { ...actions[0], output: [{ type: 'text', text: 'Error: fraud service unavailable' }], errored: true };
    const model = modelOf(raw);
    expect(segs(model)[2]).toEqual({ key: 'fraud_check', start: 3, end: 3, status: 'failed' });
    expect(rail('failed-node')?.rows(model)).toEqual([{ label: 'fraud_check', value: 'Error: fraud service unavailable', step: 3, tone: 'bad' }]);
    expect(rail('node-timings')?.rows(model)[2]).toMatchObject({ label: 'fraud_check', tone: 'bad' });
  });
});

describe('workflowLens on the hybrid run', () => {
  it('draws segments only over its scope and hands the rest to the other lenses', async () => {
    const unregister = archetypeById('harness')
      ? null
      : registerArchetype({
          id: 'harness',
          label: 'Harness',
          claims: (n) => (n.kind === 'harness' ? 2 : false),
          operate: { traces: { id: 'harness', matches: (s) => s.archetype === 'harness', palette: {} } },
        });
    try {
      const model = await load('hybrid_run.atif.json');
      const { lenses } = resolveTraceContributions('incident_hybrid');
      const scopes = lensScopes(model, lenses, 'incident_hybrid');
      expect(Object.fromEntries(scopes)).toEqual({
        workflow: [{ start: 0, end: 1 }],
        'llm-agent': [{ start: 2, end: 2 }],
        harness: [{ start: 3, end: 10 }],
      });
      expect(segs(model, scopes.get('workflow'))).toEqual([{ key: 'check_slo_metrics', start: 1, end: 1 }]);
    } finally {
      unregister?.();
    }
  });

  it('draws every node run as the outer track when asked for the whole run (no scope)', async () => {
    const model = await load('hybrid_run.atif.json');
    expect(segs(model)).toEqual([
      { key: 'check_slo_metrics', start: 1, end: 1 },
      { key: 'triage_analyst', start: 2, end: 2 },
      { key: 'coding_assistant', start: 3, end: 10, status: 'waiting' },
    ]);
  });

  it('keeps the whole path the workflow routed, but not the harness gate or harness steps', async () => {
    const model = await load('hybrid_run.atif.json');
    expect(rail('node-timings')?.rows(model).map((r) => r.label)).toEqual(['check_slo_metrics', 'triage_analyst', 'coding_assistant']);
    expect(rail('failed-node')?.rows(model)).toEqual([]);
    expect(gates?.gate?.(model)).toBeNull();
    expect(gates?.marks?.(model)).toEqual([]);
    const io = renderer('node-io');
    expect(model.steps.filter((s) => io?.matches?.(s, model)).map((s) => s.i)).toEqual([1]);
    expect(model.steps.filter((s) => renderer('route')?.matches?.(s, model)).map((s) => s.i)).toEqual([2]);
  });
});

describe('workflowLens on agents without nodes', () => {
  it('finds nothing to draw on LlmAgent runs', async () => {
    for (const file of ['llm_run.atif.json', 'inventory_run.atif.json']) {
      const model = await load(file);
      expect(segs(model), file).toEqual([]);
      expect(rail('node-timings')?.rows(model), file).toEqual([]);
      expect(gates?.gate?.(model), file).toBeNull();
    }
  });
});

describe('workflow gating', () => {
  it('resolves the workflow lens with every slot it implements on order_workflow and incident_hybrid only', () => {
    const [lens] = resolveTraceContributions('order_workflow').lenses.filter((l) => l.id === 'workflow');
    expect(lens.moduleId).toBe('workflow');
    expect(lens.segments).toBeTypeOf('function');
    expect(lens.railSections?.map((r) => r.id)).toEqual(['node-timings', 'failed-node']);
    expect(lens.stepRenderers?.map((r) => r.id)).toEqual(['node-io', 'route', 'gate']);
    expect(lens.overlays?.map((o) => o.id)).toEqual(['approval-gates']);
    expect(lens.listColumns?.map((c) => c.id)).toEqual(['path']);
    expect('kpis' in lens).toBe(false);
    expect(resolveTraceContributions('order_workflow').lenses.map((l) => l.id)).toEqual(['workflow']);
    expect(resolveTraceContributions('incident_hybrid').lenses.map((l) => l.id)).toContain('workflow');
    for (const app of ['llm_assistant', 'inventory_agent', 'pr_reviewer']) {
      expect(resolveTraceContributions(app).lenses.map((l) => l.id), app).not.toContain('workflow');
    }
  });
});
