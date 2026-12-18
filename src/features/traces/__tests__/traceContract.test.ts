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

// The Traces contract: strict gating, per-span lens resolution, fixtures and palette. Lenses come
// from the archetype modules an agent's nodes resolve to; platform contributions come from `acc.traces` in each
// installed extension's manifest.
import { describe, expect, it } from 'vitest';
import { VIZ_CATEGORICAL, VIZ_CATEGORICAL_ORDER, vizAllocateCategorical, vizCategoricalFor } from '../../../ui/shared/dataviz/viz.ts';
import type { Traces } from '../../../platform/extensions/manifest.ts';
import type { ExtensionSpec } from '../../../platform/extensions/spec.ts';
import { defaultExtensionSpecs } from '../../../platform/extensions/index.ts';
import { archetypeById, registerArchetype } from '../../../archetypes/registry.ts';
import type { AtifExtra } from '../../../platform/traces/atifModel.ts';
import { spanMetaAt, stepExtra, type SpanSource, type TraceLens } from '../../../platform/traces/contract.ts';
import { fixtureRunRef, fixturesFor, loadFixtureText, traceFixtures } from '../fixtures/index.ts';
import { ingestFor, lensScopes, rootLens, resolveTraceContributions } from '../registry.ts';
import { HAS_OPTIONAL_MODULES } from '../../../hub/testing/index.ts';

const hasHarness = Boolean(archetypeById('harness'));
const FLEET = hasHarness
  ? ['llm_assistant', 'order_workflow', 'incident_hybrid', 'pr_reviewer', 'inventory_agent']
  : ['llm_assistant', 'order_workflow', 'incident_hybrid', 'inventory_agent'];

/**
 * The extensions with every `acc.traces` stanza emptied, then `id`'s set to `traces`, so these tests don't depend on
 * what the sample manifests declare.
 */
function declaring(id: string, traces?: Traces): ExtensionSpec[] {
  return defaultExtensionSpecs().map((e) => {
    const { traces: _prev, ...restAcc } = e.manifest.acc ?? {};
    void _prev;
    const acc = e.id === id && traces ? { ...restAcc, traces } : restAcc;
    return { ...e, manifest: { ...e.manifest, acc } };
  });
}
const EMPTY = declaring('');

/** A lens that claims spans of its own archetype, independent of the lanes' lenses. */
const archetypeLens = (id: string): TraceLens => ({ id, matches: (span) => span.archetype === id, palette: {} });

async function spanSource(file: string): Promise<SpanSource> {
  const raw = JSON.parse((await loadFixtureText(file)) ?? '{}') as {
    agent: { extra?: AtifExtra; extensions?: Record<string, AtifExtra> };
    steps: { extra?: AtifExtra; extensions?: Record<string, AtifExtra> }[];
  };
  const metaOf = (obj: { extra?: AtifExtra; extensions?: Record<string, AtifExtra> } | undefined): AtifExtra | null =>
    obj?.extensions?.['com.google.adk'] ?? obj?.extra ?? null;
  return { agentExtra: metaOf(raw.agent), steps: raw.steps.map((s) => ({ extra: metaOf(s) })) };
}

describe('strict gating', () => {
  it('draws no platform item for any fleet agent while every traces stanza is empty; lenses follow the modules', () => {
    for (const app of FLEET) expect(resolveTraceContributions(app, EMPTY).platform, app).toEqual([]);
    const unregister = hasHarness
      ? null
      : registerArchetype({
          id: 'harness',
          label: 'Harness',
          claims: (n) => (n.kind === 'harness' ? 2 : false),
          operate: { traces: archetypeLens('harness') },
        });
    try {
      expect(resolveTraceContributions('incident_hybrid', EMPTY).lenses.map((l) => `${l.moduleId}:${l.id}`).sort()).toEqual([
        'harness:harness',
        'llm-agent:llm-agent',
        'workflow:workflow',
      ]);
    } finally {
      unregister?.();
    }
  });

  it("draws a module's lens as the module implements it, only for agents whose nodes resolve to it", () => {
    const fakeLens = archetypeLens('harness');
    const unregister = hasHarness
      ? null
      : registerArchetype({
          id: 'harness',
          label: 'Harness',
          claims: (n) => (n.kind === 'harness' ? 2 : false),
          operate: { traces: fakeLens },
        });
    try {
      const mod = archetypeById('harness')!;
      const expectedLens = mod.operate!.traces!;
      const [got, ...rest] = resolveTraceContributions('pr_reviewer').lenses;
      expect(rest).toEqual([]);
      expect(got.moduleId).toBe('harness');
      expect(got.railSections).toBe(expectedLens.railSections);
      expect(got.ingest).toBe(expectedLens.ingest);
      // The legend still names segments by key, as under manifest gating.
      expect('segmentLabel' in got).toBe(false);
      expect(resolveTraceContributions('llm_assistant').lenses.map((l) => l.id)).toEqual(['llm-agent']);
      // A kind no module claims (`live`) resolves to generic, whose lens only names what it lacks; an agent with no
      // facts resolves as ADK reports it, an `agent`, so it gets the LlmAgent lens.
      expect(resolveTraceContributions('voice_concierge').lenses.map((l) => l.id)).toEqual(['generic']);
      expect(resolveTraceContributions('no_such_agent').lenses.map((l) => l.id)).toEqual(['llm-agent']);
    } finally {
      unregister?.();
    }
  });

  it("finds an ingest driver in the agent's modules", () => {
    const fakeAdapter = () => ({ schema_version: 'ATIF-v1.8', session_id: 's', agent: { name: 'a', version: '' }, steps: [] });
    const unregister = hasHarness
      ? null
      : registerArchetype({
          id: 'harness',
          label: 'Harness',
          claims: (n) => (n.kind === 'harness' ? 2 : false),
          ingest: { 'adk-session': fakeAdapter, 'claude-jsonl': fakeAdapter },
        });
    try {
      const mod = archetypeById('harness')!;
      expect(ingestFor('pr_reviewer', 'adk-session')).toBe(mod.ingest!['adk-session']);
      expect(ingestFor('pr_reviewer', 'claude-jsonl')).toBe(mod.ingest!['claude-jsonl']);
      expect(ingestFor('pr_reviewer', 'atif')).toBeNull();
      expect(ingestFor('llm_assistant', 'adk-session')).toBeNull();
      expect(ingestFor('voice_concierge', 'adk-session')).toBeNull();
    } finally {
      unregister?.();
    }
  });

  it.skipIf(!HAS_OPTIONAL_MODULES)('keeps only the platform slots the manifest declares', () => {
    const specs = declaring('ax-substrate', { timeline_marks: 'substrate-marks' });

    const [got] = resolveTraceContributions('pr_reviewer', specs).platform;
    expect(Object.keys(got).sort()).toEqual(['extensionId', 'timelineMarks']);
    expect(resolveTraceContributions('order_workflow', specs).platform).toEqual([]);
  });
});

describe('per-span lens resolution', () => {
  const lenses = ['workflow', 'harness', 'llm-agent'].map(archetypeLens);

  it("resolves a hybrid run's nodes to the workflow, llm-agent and harness lenses", async () => {
    const run = await spanSource('hybrid_run.atif.json');
    expect(Object.fromEntries(lensScopes(run, lenses, 'incident_hybrid'))).toEqual({
      workflow: [{ start: 0, end: 1 }],
      'llm-agent': [{ start: 2, end: 2 }],
      harness: [{ start: 3, end: 10 }],
    });
    expect(spanMetaAt(run, 5)).toEqual({ archetype: 'harness', driver: 'claude-code', agent: 'coding_assistant' });
    expect(stepExtra(run.steps[10]).gate?.status).toBe('waiting');
  });

  it('keeps the run archetype across a transfer and names the sub-agent', async () => {
    const run = await spanSource('llm_run.atif.json');
    expect(Object.fromEntries(lensScopes(run, lenses, 'llm_assistant'))).toEqual({ 'llm-agent': [{ start: 0, end: 7 }] });
    expect(stepExtra(run.steps[5]).transfer).toEqual({ from: 'llm_assistant', to: 'refund_agent' });
    expect(spanMetaAt(run, 6).agent).toBe('refund_agent');
  });

  it("finds the run's root lens from its own span, else the agent's archetype", async () => {
    expect(rootLens(await spanSource('hybrid_run.atif.json'), lenses, 'incident_hybrid')?.id).toBe('workflow');
    expect(rootLens({ agentExtra: null }, lenses, 'pr_reviewer')?.id).toBe('harness');
  });

  it('falls back to the agent archetype when the run has no span meta', () => {
    const run: SpanSource = { agentExtra: null, steps: [{ extra: null }, { extra: { span: 'bad' } }] };
    expect(Object.fromEntries(lensScopes(run, lenses, 'pr_reviewer'))).toEqual({ harness: [{ start: 0, end: 1 }] });
  });
});

describe('fixtures', () => {
  it('lists sample runs for every fleet agent', () => {
    for (const app of FLEET) expect(fixturesFor(app).length, app).toBeGreaterThan(0);
    if (hasHarness) {
      expect(fixturesFor('pr_reviewer').map((f) => f.file)).toEqual(['claude_session.jsonl', 'agy_session.json', 'agy_acp_steps.json']);
      expect(fixtureRunRef('pr_reviewer', fixturesFor('pr_reviewer')[0]).format).toBe('claude-jsonl');
    }
    expect('format' in fixtureRunRef('llm_assistant', fixturesFor('llm_assistant')[0])).toBe(false);
  });

  it('writes every ATIF fixture as ATIF-v2.0 with sourced, timestamped steps', async () => {
    const atif = Object.values(traceFixtures()).flat().filter((f) => f.format === 'atif');
    // The modules' and core's five (four without internal harness), plus the tier-2 sample's (dataAdapterSamples.ts).
    expect(atif.length).toBe(hasHarness ? 6 : 5);
    for (const { file } of atif) {
      const raw = JSON.parse((await loadFixtureText(file)) ?? 'null');
      expect(raw.schema_version, file).toBe('ATIF-v2.0');
      expect(raw.schema_kind, file).toBe('trajectory');
      for (const step of raw.steps) {
        expect(['user', 'agent', 'system'], file).toContain(step.source);
        expect(Number.isNaN(Date.parse(step.end_time ?? step.start_time ?? step.timestamp)), file).toBe(false);
      }
    }
  });

  it('gives the workflow run node runs, a route decision and an approved gate', async () => {
    const run = await spanSource('workflow_run.atif.json');
    const extras = run.steps.map(stepExtra);
    expect(extras.filter((x) => x.node).length).toBe(run.steps.length - 1);
    expect(extras.find((x) => x.route)?.route?.to).toBe('issue_refund');
    expect(extras.find((x) => x.gate)?.gate).toMatchObject({ status: 'approved', via: 'slack' });
  });
});

describe('VIZ_CATEGORICAL', () => {
  it('has eight hues, none of them red or grey, as UI kit categorical vars', () => {
    expect(VIZ_CATEGORICAL_ORDER).toHaveLength(8);
    expect(VIZ_CATEGORICAL_ORDER).not.toContain('red');
    for (const { fill, ink } of Object.values(VIZ_CATEGORICAL)) {
      expect(fill).toMatch(/^var\(--color-ge-agents-[a-z]+\)$/);
      expect(ink).toMatch(/^var\(--color-ge-agents-on-[a-z]+\)$/);
    }
  });

  it('allocates hues across lenses: fixed vocabulary keeps its hue, then the rest, never reusing one', () => {
    const [root, harness] = vizAllocateCategorical([
      { keys: ['check_slo_metrics', 'triage_analyst', 'coding_assistant'], preferred: { check_slo_metrics: 'blue', triage_analyst: 'teal', coding_assistant: 'orange' } },
      { keys: ['explore', 'edit', 'verify', 'explore'], fixed: { explore: 'blue', edit: 'orange', verify: 'teal', respond: 'violet' } },
    ]);
    expect(harness).toEqual({ explore: 'blue', edit: 'orange', verify: 'teal' });
    expect(root).toEqual({ check_slo_metrics: 'violet', triage_analyst: 'cyan', coding_assistant: 'pink' });
    const many = vizAllocateCategorical([{ keys: Array.from({ length: 10 }, (_, i) => `k${i}`) }])[0];
    expect(new Set(Object.values(many).slice(0, 8)).size).toBe(8);
    expect([many.k8, many.k9]).toEqual([null, null]);
  });

  it('assigns hues in order of first appearance and cycles', () => {
    const keys = ['a', 'b', 'a', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'toString'];
    const got = vizCategoricalFor(keys);
    expect([got.a, got.b, got.c]).toEqual(VIZ_CATEGORICAL_ORDER.slice(0, 3));
    expect(got.i).toBe(VIZ_CATEGORICAL_ORDER[0]);
    expect(got.toString).toBe(VIZ_CATEGORICAL_ORDER[1]);
  });
});
