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

// Core run page model: strict gating (no lens → no lens sections), gates and run ids.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { ExtensionSpec } from '../../../../platform/extensions/spec.ts';
import { defaultExtensionSpecs } from '../../../../platform/extensions/index.ts';
import { analyze } from '../../atif/analyze.ts';
import type { AtifModel } from '../../../../platform/traces/atifModel.ts';
import type { TraceLens } from '../../../../platform/traces/contract.ts';
import { lensScopes, resolveTraceContributions, type ResolvedTraceLens, type TraceContributions } from '../../registry.ts';
import { gateLine, kpiCards, segmentRows, traceSlots } from '../traceRunModel.ts';
import { parseRunId } from '../loadRun.ts';

// Rendering the whole page under jsdom is slow on a loaded machine.
vi.setConfig({ testTimeout: 30_000 });

// Core's fixtures, then each archetype module's (archetypes/<id>/fixtures/).
const FIXTURE_DIRS = [
  resolve(__dirname, '../../fixtures'),
  ...readdirSync(resolve(__dirname, '../../../../archetypes')).map((m) => resolve(__dirname, '../../../../archetypes', m, 'fixtures')),
];
const fixturePath = (file: string): string => {
  const dir = FIXTURE_DIRS.find((d) => existsSync(resolve(d, file)));
  if (!dir) throw new Error(`no fixture ${file}`);
  return resolve(dir, file);
};

const model = (file: string): AtifModel => {
  const r = analyze(readFileSync(fixturePath(file), 'utf8'));
  if (r.ok === false) throw new Error(r.error);
  return r.model;
};

/** The extensions with every `acc.traces` stanza emptied: no platform contribution. */
function emptied(): ExtensionSpec[] {
  return defaultExtensionSpecs().map((e) => {
    if (!e.manifest.acc?.traces) return e;
    const { traces: _traces, ...acc } = e.manifest.acc;
    void _traces;
    return { ...e, manifest: { ...e.manifest, acc } };
  });
}

const NONE: TraceContributions = { lenses: [], platform: [] };

/** A lens with one of every slot, as the registry hands it over once declared. */
const fakeLens: ResolvedTraceLens = {
  moduleId: 'test-lens',
  id: 'llm-agent',
  matches: () => true,
  palette: { ask: 'blue' },
  runLabel: () => 'Test kind',
  segments: (m) => [{ start: 0, end: m.steps.length - 1, key: 'ask', label: 'Whole run', token: null }],
  kpis: [{ id: 'peak', label: 'Peak context', value: () => ({ figure: '2.8k' }) }],
  railSections: [{ id: 'path', title: 'Agent path', rows: () => [{ label: 'root_agent' }] }],
  overlays: [{ id: 'marks', marks: () => [{ id: 'm1', label: 'Transfer', step: 5, kind: 'transfer' }] }],
  stepRenderers: [{ id: 'facts', kinds: ['tool'], blocks: () => [{ kind: 'facts', title: 'Lens facts', rows: [{ label: 'Node', value: 'n1' }] }] }],
};
describe('strict gating: with no lens and no platform, only core renders', () => {
  it('resolves no platform item for gear_advisor, llm_assistant and order_workflow with empty stanzas', () => {
    const specs = emptied();
    for (const app of ['gear_advisor', 'llm_assistant', 'order_workflow']) expect(resolveTraceContributions(app, specs).platform, app).toEqual([]);
  });

  it.each([
    ['llm_assistant', 'llm_run.atif.json'],
    ['order_workflow', 'workflow_run.atif.json'],
    ['incident_hybrid', 'hybrid_run.atif.json'],
  ])('%s: the slots are core only', (app, file) => {
    const m = model(file);
    const slots = traceSlots(m, NONE, lensScopes(m, [], app), 'llm-agent');
    expect(slots.kpis.map((k) => k.id)).toEqual(['steps', 'tokens', 'cost', 'duration', 'errors']);
    expect(slots.segments).toEqual([]);
    expect(slots.marks).toEqual([]);
    expect(slots.gate).toBeNull();
    expect(slots.runLabel).toBeNull();
    // Core's own Errors section shows only when the run has errors; nothing else is in the rail.
    expect(slots.rail.map((r) => r.id)).toEqual(m.errors.length ? ['errors'] : []);
  });

  it('shows the cache share only when the ATIF carries cached tokens', () => {
    const m = model('llm_run.atif.json');
    expect(traceSlots(m, NONE, new Map(), 'llm-agent').kpis[1].support).toBe('58% cached');
    const uncached = { ...m, summary: { ...m.summary, cached: 0 } };
    expect(traceSlots(uncached, NONE, new Map(), 'llm-agent').kpis[1].support).toBeUndefined();
  });
});

describe('strict gating on data and the nested track', () => {
  const m = model('hybrid_run.atif.json');

  it('draws the root lens over the whole run and a delegated lens inside its band, with one hue per key', () => {
    const root: ResolvedTraceLens = {
      moduleId: 'workflow',
      id: 'workflow',
      matches: (span) => span.archetype === 'workflow',
      palette: {},
      segments: (_model, scope) =>
        scope ? [{ start: 0, end: 1, key: 'check', label: 'check', token: 'blue' }] : [
          { start: 0, end: 1, key: 'check', label: 'check', token: 'blue' },
          { start: 2, end: 10, key: 'coding', label: 'coding', token: 'teal' },
        ],
    };
    const child: ResolvedTraceLens = {
      moduleId: 'harness',
      id: 'harness',
      matches: (span) => span.archetype === 'harness',
      palette: { explore: 'blue', edit: 'orange' },
      segments: () => [
        { start: 3, end: 4, key: 'explore', label: 'Reading', token: null },
        { start: 5, end: 10, key: 'edit', label: 'Editing', token: null, status: 'failed' },
      ],
    };
    const scopes = new Map([['workflow', [{ start: 0, end: 1 }]], ['harness', [{ start: 3, end: 10 }]]]);
    const rows = segmentRows(m, [root, child], scopes, 'workflow');
    expect(rows.map((r) => [r.lensId, r.depth])).toEqual([['workflow', 0], ['harness', 1]]);
    expect(rows[0].segments.map((s) => s.end)).toEqual([1, 10]);
    // Harness phases keep their palette hue in every run; the root's nodes take the hues still free.
    const [check, coding, explore, edit] = rows.flatMap((r) => r.segments.map((s) => s.token));
    expect([explore, edit]).toEqual(['blue', 'orange']);
    expect([check, coding]).not.toContain('blue');
    expect([check, coding]).not.toContain('orange');
    expect(new Set([check, coding, explore, edit]).size).toBe(4);
  });
});

describe('gates are facts in one wording', () => {
  it('names who decided, the channel and the wait, rounded', () => {
    expect(gateLine({ status: 'approved', tool: 'issue_refund', by: 'u-3efe46', via: 'slack', waitedMs: 243_000 })).toBe('Approved by u-3efe46 via Slack after 4 min');
    expect(gateLine({ status: 'waiting', tool: 'bash', command: 'git push origin hotfix/p99', waitedMs: 20_000 })).toBe('Waiting for approval: bash git push origin hotfix/p99 (waited under a minute)');
    expect(gateLine({ status: 'waiting', tool: 'git', command: 'git push', waitedMs: 3_900_000 })).toBe('Waiting for approval: git push (waited 1 h 5 min)');
  });
});

describe('run ids', () => {
  it('reads a fixture file or the list’s seeded <env>:<k>:<file>', () => {
    expect(parseRunId('llm_run.atif.json')).toEqual({ file: 'llm_run.atif.json' });
    expect(parseRunId('prod:3:llm_run.atif.json')).toEqual({ env: 'prod', file: 'llm_run.atif.json' });
  });
});

// Keep the fake lens's type honest against the contract.
const _lensShape: TraceLens = fakeLens;
void _lensShape;

describe('cost and token KPI provenance from ATIF metadata', () => {
  it('moves pricing provenance into hover cards instead of inline card-face support text', () => {
    const base = model('llm_run.atif.json');
    const plainCard = kpiCards({ ...base, summary: { ...base.summary, pricing: undefined } }, []).find((k) => k.id === 'cost')!;
    expect(plainCard.support).toBeUndefined();
    expect(plainCard.hover).toBeUndefined();

    const catalogCard = kpiCards(
      { ...base, summary: { ...base.summary, pricing: { source: 'cloudbilling_catalog', snapshotDate: '2026-11-16', fallback: false } } },
      [],
    ).find((k) => k.id === 'cost')!;
    expect(catalogCard.support).toBeUndefined();
    expect(catalogCard.hover?.bullets).toEqual(['Estimated (list price)']);

    const staleCard = kpiCards(
      { ...base, summary: { ...base.summary, pricing: { source: 'cloudbilling_catalog', snapshotDate: '2026-11-16', fallback: true } } },
      [],
    ).find((k) => k.id === 'cost')!;
    expect(staleCard.support).toBeUndefined();
    expect(staleCard.hover?.bullets).toEqual(['Estimated (list price, stale cache)']);

    const reportedCard = kpiCards(
      { ...base, summary: { ...base.summary, pricing: { source: 'reported' } } },
      [],
    ).find((k) => k.id === 'cost')!;
    expect(reportedCard.support).toBeUndefined();
    expect(reportedCard.hover?.bullets).toEqual(['Reported on trace']);

    const estimatedTokens = kpiCards(
      { ...base, summary: { ...base.summary, measured: false, cached: 0, cachedShare: null } },
      [],
    ).find((k) => k.id === 'tokens')!;
    expect(estimatedTokens.figure.startsWith('~')).toBe(true);
    expect(estimatedTokens.support).toBeUndefined();
    expect(estimatedTokens.hover?.bullets).toEqual(['Estimated from text length']);
  });
});

describe('lens KPI deduplication in kpiCards', () => {
  it('dedupes only identical peak-context cards and keeps distinct lens KPIs even when local ids match', () => {
    const base = model('llm_run.atif.json');
    const lensA: ResolvedTraceLens = {
      id: 'harness',
      moduleId: 'harness',
      matches: () => true,
      palette: {},
      kpis: [
        { id: 'peak-context', label: 'Peak context', value: () => ({ figure: '2.8k' }) },
        { id: 'score', label: 'Harness score', value: () => ({ figure: '95%' }) },
      ],
    };
    const lensB: ResolvedTraceLens = {
      id: 'llm-agent',
      moduleId: 'llm-agent',
      matches: () => true,
      palette: {},
      kpis: [
        { id: 'peak-context', label: 'Peak context', value: () => ({ figure: '2.8k' }) },
        { id: 'score', label: 'LLM score', value: () => ({ figure: '88%' }) },
      ],
    };
    const lensC: ResolvedTraceLens = {
      id: 'custom',
      moduleId: 'custom',
      matches: () => true,
      palette: {},
      kpis: [{ id: 'peak-context', label: 'Peak context', value: () => ({ figure: '4.1k', support: '1 compaction' }) }],
    };

    const cards = kpiCards(base, [lensA, lensB, lensC]).filter((c) => c.contributor);
    expect(cards.map((c) => ({ id: c.id, figure: c.figure }))).toEqual([
      { id: 'harness:peak-context', figure: '2.8k' },
      { id: 'harness:score', figure: '95%' },
      { id: 'llm-agent:score', figure: '88%' },
      { id: 'custom:peak-context', figure: '4.1k' },
    ]);
  });
});
