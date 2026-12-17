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

// Custom modules: the fit table row by row (only pairs a hub doc reports), the sentence read into the fields and its
// note, the module card and its unique title, its reading from the section's own sources (one figure per measure,
// never a preview; a Donut's shares of
// the full total), its face in a status grid, and the per-section store. The store cases bring their own Storage, as `viewLayoutStore.test.ts`.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FleetMetricsDoc, MetricsDoc } from '../../../hub/index.ts';
import {
  CUSTOM_MODULE_MEASURES,
  customModuleCard,
  customModuleFits,
  customModuleFromText,
  readCustomModuleText,
  sectionBreakdownKey,
  uniqueCustomModuleTitle,
  customModuleKinds,
  customModuleReading,
  customModuleStatus,
  extensionMeasuresOf,
  isCustomModuleKey,
  customModuleKey,
  sectionFiguresOf,
  type CustomModuleDraft,
} from '../customModules.ts';
import type { ViewMetricReading, ViewTelemetryState } from '../viewTelemetry.ts';
import type { AgentRow } from '../../../hub/index.ts';
import type { ViewCardSpec, ViewMetricId } from '../viewTypes.ts';
import {
  ACC_CM_NOTE_UNKNOWN,
  ACC_CM_UNREPORTED,
  ACC_VIEW_DONUT_OTHER,
  accCustomModuleNoteBreakdown,
  accCustomModuleNoteChart,
  accCustomModuleNoteUnreported,
} from '../../../copy.ts';

const OVERALL_LINE = ['kpi', 'time_series'];
const OVERALL = ['kpi'];
const GROUPED_SUM = ['bar_breakdown', 'donut_share', 'table'];
const GROUPED = ['bar_breakdown', 'table'];

/**
 * The fit table: data point, breakdowns, overall kinds, broken-down kinds. Only pairs a hub doc reports: the fleet doc
 * (by agent, by environment, and by model for the priced spend and tokens), the agents list, signals.
 */
const FIT_TABLE: readonly [string, readonly string[], readonly string[], readonly string[]][] = [
  ['spend', ['model', 'agent', 'env'], OVERALL_LINE, GROUPED_SUM],
  ['tokens', ['model', 'agent', 'env'], OVERALL_LINE, GROUPED_SUM],
  ['requests', ['agent', 'env'], OVERALL_LINE, GROUPED_SUM],
  ['error_rate', ['agent', 'env'], OVERALL_LINE, GROUPED],
  ['latency_p95', ['agent', 'env'], OVERALL_LINE, GROUPED],
  // Stage is left out: the hub's rows carry no stage a module could count honestly (R5.3c).
  ['active_agents', ['env'], OVERALL, GROUPED],
  ['open_signals', ['agent', 'category'], OVERALL, GROUPED_SUM],
];
/** Data points outside the fit table (derived, or no longer reported): no module offers them. */
const PREVIEW_ONLY = ['failed_requests', 'tool_calls', 'avg_tool_latency_ms', 'cache_hit_rate', 'cache_savings', 'pass_rate', 'eval_coverage'];
const ALL_BREAKDOWNS = ['model', 'agent', 'env', 'tool', 'error_type', 'category', 'extension', 'stage'];
/**
 * A data point and a breakdown the card model no longer holds (the tool figures were removed): a card stored before
 * then can still name them, and it must read nothing.
 */
const RETIRED_METRIC = 'tool_calls' as ViewMetricId;
const RETIRED_GROUP_BY = 'tool' as ViewCardSpec['groupBy'];
const NEVER_FOR_A_MODULE = ['meter', 'key_value', 'timeline', 'notice', 'connections'];

const EXT_DOC: MetricsDoc = {
  schema: 'metrics/v1',
  window: '7d',
  metrics: [
    { id: 'llm_spend', label: 'Model spend', unit: 'usd', aggregate: 'sum', total: 42, sources: [{ extension: 'acme-billing', label: 'Acme billing', fleet: null, total: 42 }] },
    { id: 'queue_depth', label: 'Queue depth', unit: 'count', aggregate: 'avg', total: 7, sources: [{ extension: 'acme-queue', label: 'Acme queue', fleet: null, total: 7 }] },
  ],
  rows: [
    { agent: 'billing_agent', env: 'prod', extension: 'acme-billing', fleet: null, values: { llm_spend: 30, queue_depth: 5 } },
    { agent: 'triage_agent', env: 'prod', extension: 'acme-billing', fleet: null, values: { llm_spend: 12, queue_depth: 9 } },
  ],
  notes: [],
};

describe('the fit table (customModuleKinds)', () => {
  it('has the fixed rows of the table, in its order', () => {
    expect(CUSTOM_MODULE_MEASURES.map((m) => m.id)).toEqual(FIT_TABLE.map(([id]) => id));
  });

  it('offers no pair the fleet does not report: no preview-only data point, no tool or error type breakdown, no requests by model', () => {
    for (const measure of PREVIEW_ONLY) {
      expect(customModuleKinds(measure), measure).toEqual([]);
      for (const by of ALL_BREAKDOWNS) expect(customModuleKinds(measure, by), `${measure} by ${by}`).toEqual([]);
    }
    for (const [measure] of FIT_TABLE) {
      expect(customModuleKinds(measure, 'tool'), measure).toEqual([]);
      expect(customModuleKinds(measure, 'error_type'), measure).toEqual([]);
    }
    expect(customModuleKinds('requests', 'model')).toEqual([]);
  });

  for (const [measure, breakdowns, overall, grouped] of FIT_TABLE) {
    it(`fits ${measure}: overall ${overall.join(', ')}; by ${breakdowns.join(', ')}: ${grouped.join(', ')}`, () => {
      expect(customModuleKinds(measure)).toEqual(overall);
      expect(customModuleKinds(measure, 'none')).toEqual(overall);
      for (const by of ALL_BREAKDOWNS) {
        expect(customModuleKinds(measure, by), `${measure} by ${by}`).toEqual(breakdowns.includes(by) ? grouped : []);
      }
    });
  }

  it('fits the 15th row, an extension metric: Donut only for a sum', () => {
    const extras = extensionMeasuresOf(EXT_DOC);
    expect(extras.map((m) => m.id)).toEqual(['extension_metrics.llm_spend', 'extension_metrics.queue_depth']);
    expect(customModuleKinds('extension_metrics.llm_spend', 'none', extras)).toEqual(OVERALL);
    expect(customModuleKinds('extension_metrics.llm_spend', 'agent', extras)).toEqual(GROUPED_SUM);
    expect(customModuleKinds('extension_metrics.queue_depth', 'extension', extras)).toEqual(GROUPED);
    // A metric the hub has not listed: no Donut, its aggregate unknown.
    expect(customModuleKinds('extension_metrics.unlisted', 'agent')).toEqual(GROUPED);
    expect(customModuleKinds('extension_metrics.llm_spend', 'model', extras)).toEqual([]);
  });

  it('never offers Line on a synthetic series, Donut on a ratio or a mean, or a block kind for a module', () => {
    for (const [measure] of FIT_TABLE) {
      for (const by of ['none', ...ALL_BREAKDOWNS]) {
        const kinds = customModuleKinds(measure, by);
        for (const never of NEVER_FOR_A_MODULE) expect(kinds).not.toContain(never);
      }
    }
    expect(customModuleKinds('active_agents')).not.toContain('time_series');
    for (const ratio of ['error_rate', 'latency_p95']) {
      expect(customModuleKinds(ratio, 'agent')).not.toContain('donut_share');
    }
    expect(customModuleKinds('active_agents', 'env')).not.toContain('donut_share');
  });

  it('rejects a data point outside the table and a card whose pair does not fit', () => {
    expect(customModuleKinds('turns_with_tools')).toEqual([]);
    expect(customModuleKinds('nonsense', 'agent')).toEqual([]);
    expect(customModuleFits({ metric: 'error_rate', groupBy: 'agent', kind: 'donut_share' })).toBe(false);
    expect(customModuleFits({ metric: 'failed_requests', kind: 'kpi' })).toBe(false);
    expect(customModuleFits({ metric: RETIRED_METRIC, groupBy: RETIRED_GROUP_BY, kind: 'bar_breakdown' })).toBe(false);
    expect(customModuleFits({ metric: 'spend', groupBy: 'model', kind: 'bar_breakdown' })).toBe(true);
    expect(customModuleFits({ source: 'signals', measure: 'open_signals', metric: 'spend', groupBy: 'category', kind: 'donut_share' })).toBe(true);
  });
});

describe('a sentence read into the fields (customModuleFromText)', () => {
  const start: CustomModuleDraft = { measure: 'spend', groupBy: 'none', kind: 'kpi' };
  it.each([
    ['spend by model', { measure: 'spend', groupBy: 'model', kind: 'bar_breakdown' }],
    ['Spend by model', { measure: 'spend', groupBy: 'model', kind: 'bar_breakdown' }],
    ['token mix per model', { measure: 'tokens', groupBy: 'model', kind: 'donut_share' }],
    ['error rate by agent as a donut', { measure: 'error_rate', groupBy: 'agent', kind: 'bar_breakdown' }],
    ['p95 latency over time', { measure: 'latency_p95', groupBy: 'none', kind: 'time_series' }],
    ['latency per agent table', { measure: 'latency_p95', groupBy: 'agent', kind: 'table' }],
    ['open alerts by category', { measure: 'open_signals', groupBy: 'category', kind: 'bar_breakdown' }],
    ['active agents by environment', { measure: 'active_agents', groupBy: 'env', kind: 'bar_breakdown' }],
    // A data point the fleet does not report keeps the fields as they were (never "tool calls" read as Requests).
    ['tool calls by tool', { measure: 'spend', groupBy: 'none', kind: 'kpi' }],
  ] as const)('reads "%s"', (text, want) => {
    expect(customModuleFromText(text, start)).toEqual(want);
  });

  it('keeps the fields for words it does not know, and finds an extension metric by its name', () => {
    expect(customModuleFromText('something nice', { measure: 'tokens', groupBy: 'model', kind: 'table' })).toEqual({
      measure: 'tokens',
      groupBy: 'model',
      kind: 'table',
    });
    const extras = extensionMeasuresOf(EXT_DOC);
    expect(customModuleFromText('model spend by agent', start, extras)).toEqual({
      measure: 'extension_metrics.llm_spend',
      groupBy: 'agent',
      kind: 'bar_breakdown',
    });
  });
});

describe('the note under the description (readCustomModuleText, UI review 11)', () => {
  const start: CustomModuleDraft = { measure: 'spend', groupBy: 'none', kind: 'kpi' };
  it('says nothing for an empty field or a sentence it used whole', () => {
    expect(readCustomModuleText('', start).note).toBeNull();
    expect(readCustomModuleText('spend by model', start).note).toBeNull();
    expect(readCustomModuleText('token mix per model', start).note).toBeNull();
  });

  it('names a chart that does not fit, and the chart it shows instead', () => {
    const r = readCustomModuleText('error rate by agent as a donut chart', start);
    expect(r.draft).toEqual({ measure: 'error_rate', groupBy: 'agent', kind: 'bar_breakdown' });
    expect(r.note).toBe(accCustomModuleNoteChart('Donut', 'Error rate by agent', 'Bar'));
  });

  it('names a breakdown the data point lacks', () => {
    const r = readCustomModuleText('error rate by model', start);
    expect(r.draft).toEqual({ measure: 'error_rate', groupBy: 'none', kind: 'kpi' });
    expect(r.note).toBe(accCustomModuleNoteBreakdown('Error rate', 'model'));
  });

  it('says when it understood nothing, and when the fleet does not report what was asked', () => {
    const happy = readCustomModuleText('show me how happy my customers are', start);
    expect(happy.draft).toEqual(start);
    expect(happy.note).toBe(ACC_CM_NOTE_UNKNOWN);
    const tools = readCustomModuleText('tool calls by tool', start);
    expect(tools.draft).toEqual(start);
    expect(tools.note).toBe(accCustomModuleNoteUnreported(ACC_CM_UNREPORTED.tool_calls));
  });
});

describe('a unique module title (uniqueCustomModuleTitle, UI review 12)', () => {
  it('numbers a title the list already shows, from 2, without case', () => {
    expect(uniqueCustomModuleTitle('Spend by model', ['Spend', 'Tokens'])).toBe('Spend by model');
    expect(uniqueCustomModuleTitle('Spend', ['Spend', 'Tokens'])).toBe('Spend 2');
    expect(uniqueCustomModuleTitle('spend', ['Spend', 'Spend 2'])).toBe('spend 3');
  });
});

describe('a hub metrics doc that also carries the core Spend and Tokens (the sample fleet)', () => {
  // The hub merges the core sample's spend and tokens with an extension's own under one id each (`sampleMetrics`).
  const CORE_DOC: MetricsDoc = {
    ...EXT_DOC,
    metrics: [
      { id: 'spend', label: 'Spend', unit: 'usd', aggregate: 'sum', total: 11400, sources: [{ extension: 'core', label: 'Core', fleet: null, total: 11400 }] },
      { id: 'tokens', label: 'Tokens', unit: 'tokens', aggregate: 'sum', total: 6.5e9, sources: [{ extension: 'core', label: 'Core', fleet: null, total: 6.5e9 }] },
      ...EXT_DOC.metrics,
    ],
  };
  const start: CustomModuleDraft = { measure: 'spend', groupBy: 'none', kind: 'kpi' };

  it('lists Spend and Tokens once, as the fleet rows, and keeps the extension’s own metrics', () => {
    const extras = extensionMeasuresOf(CORE_DOC);
    expect(extras.map((m) => m.id)).toEqual(['extension_metrics.llm_spend', 'extension_metrics.queue_depth']);
    const labels = [...CUSTOM_MODULE_MEASURES, ...extras].map((m) => m.label);
    expect(new Set(labels).size).toBe(labels.length);
  });

  it('reads "spend by model" as the fleet’s Spend by Model, Bar (walk: it read the doc’s Spend, None, Figure)', () => {
    expect(customModuleFromText('spend by model', start, extensionMeasuresOf(CORE_DOC))).toEqual({
      measure: 'spend',
      groupBy: 'model',
      kind: 'bar_breakdown',
    });
    expect(customModuleFromText('tokens by model', start, extensionMeasuresOf(CORE_DOC))).toEqual({
      measure: 'tokens',
      groupBy: 'model',
      kind: 'bar_breakdown',
    });
  });
});

describe('the module card (customModuleCard)', () => {
  it('names the module by its data point and breakdown and keys it for the section list', () => {
    const card = customModuleCard({ measure: 'spend', groupBy: 'model', kind: 'bar_breakdown' }, '', [], 1_700_000_000_000);
    expect(card).toMatchObject({ kind: 'bar_breakdown', metric: 'spend', groupBy: 'model', limit: 5, title: 'Spend by model', width: 'half' });
    expect(card.id).toMatch(/^cm-spend-by-model-[a-z0-9]+$/);
    expect(customModuleKey(card)).toMatch(/^custom\.cm-spend-by-model-/);
    expect(isCustomModuleKey(customModuleKey(card))).toBe(true);
    expect(isCustomModuleKey('spend')).toBe(false);
    // A key the section's list accepts (`isMetricKey`).
    expect(customModuleKey(card)).toMatch(/^[a-z0-9][a-z0-9._-]{0,63}$/i);
  });

  it('keeps the person’s title, fits the pair, and says what a signals or extension module reads', () => {
    expect(customModuleCard({ measure: 'error_rate', groupBy: 'agent', kind: 'donut_share' }, 'Flaky agents').kind).toBe('bar_breakdown');
    expect(customModuleCard({ measure: 'error_rate', groupBy: 'none', kind: 'kpi' }, 'Flaky agents').title).toBe('Flaky agents');
    expect(customModuleCard({ measure: 'open_signals', groupBy: 'category', kind: 'donut_share' }, '')).toMatchObject({
      source: 'signals',
      measure: 'open_signals',
      title: 'Open signals by category',
    });
    expect(customModuleCard({ measure: 'extension_metrics.llm_spend', groupBy: 'agent', kind: 'bar_breakdown' }, '', extensionMeasuresOf(EXT_DOC))).toMatchObject({
      source: 'extension_metrics',
      measure: 'llm_spend',
      title: 'Model spend by agent',
    });
  });
});

const basis = { kind: 'measured' as const, source: 'cloud-monitoring', label: 'Measured · Cloud Monitoring' };
const FLEET: FleetMetricsDoc = {
  schema: 'fleet-metrics/v1',
  range: '7d',
  start: '2026-11-05T00:00:00Z',
  end: '2026-11-12T00:00:00Z',
  metrics: [
    {
      id: 'spend',
      label: 'Spend',
      unit: 'usd',
      kind: 'flow',
      value: 600,
      basis,
      coverage: { measured: 2, in_scope: 2 },
      series: [
        { start: '2026-11-10T00:00:00Z', value: 280 },
        { start: '2026-11-11T00:00:00Z', value: 320 },
      ],
    },
  ],
  agents: [
    { agent: 'billing_agent', env: 'prod', values: { spend: { value: 400, basis, by_model: [{ key: 'm1', label: 'gemini-pro', value: 300 }, { key: 'm2', label: 'gemini-flash', value: 100 }] } } },
    { agent: 'triage_agent', env: 'staging', values: { spend: { value: 200, basis, by_model: [{ key: 'm1', label: 'gemini-pro', value: 150 }, { key: 'm2', label: 'gemini-flash', value: 50 }] } } },
  ],
  notes: [],
};

const card = (over: Partial<ViewCardSpec>): ViewCardSpec => ({ id: 'cm-x', kind: 'kpi', metric: 'spend', width: 'third', ...over });

const preview = (id: ViewMetricId, value: number): ViewMetricReading => ({
  id,
  provenance: 'preview',
  value,
  displayValue: String(value),
  series: [
    { label: 'a', value: 1 },
    { label: 'b', value: 2 },
  ],
  basisLabel: 'made up',
});
const TELEMETRY = {
  loading: false,
  availableAgents: [],
  availableEnvs: [],
  filteredRows: [],
  liveAgentMetrics: new Map(),
  metrics: { [RETIRED_METRIC]: preview(RETIRED_METRIC, 1234), spend: preview('spend', 9999) },
} as unknown as ViewTelemetryState;

describe('a module reads its section’s sources (customModuleReading)', () => {
  it('reads Spend by model as the section does: each agent’s models added up, on the hub’s total', () => {
    const r = customModuleReading(card({ kind: 'bar_breakdown', groupBy: 'model' }), { fleet: FLEET })!;
    expect(r.value).toBe(600);
    expect(r.displayValue).toBe('$600');
    expect(r.breakdown?.map((b) => [b.label, b.value])).toEqual([
      ['gemini-pro', 450],
      ['gemini-flash', 150],
    ]);
    expect(r.basisLabel).toBe('Measured · Cloud Monitoring');
  });

  it('narrows to the section’s team, breaks down by agent and environment, and draws the hub’s own series', () => {
    const team = customModuleReading(card({}), { fleet: FLEET, agents: new Set(['triage_agent']) })!;
    expect(team.value).toBe(200);
    expect(team.series).toBeUndefined();
    const byEnv = customModuleReading(card({ kind: 'table', groupBy: 'env' }), { fleet: FLEET })!;
    expect(byEnv.breakdown?.map((b) => b.label)).toEqual(['Production', 'Staging']);
    const line = customModuleReading(card({ kind: 'time_series' }), { fleet: FLEET })!;
    expect(line.series?.map((p) => p.value)).toEqual([280, 320]);
  });

  it('never shows a second number for a measure the section shows, nor a stand-in while the hub doc loads', () => {
    const own = sectionFiguresOf([{ key: 'spend', status: { value: '$600' } }, { key: 'limits', status: { value: '–' } }]);
    expect(own).toEqual({ spend: '$600' });
    expect(customModuleReading(card({}), { fleet: FLEET, sectionFigures: { spend: '$612' } })!.displayValue).toBe('$612');
    // The telemetry holds a different, made-up spend: a doc measure never falls back to it.
    expect(customModuleReading(card({}), { fleet: null, telemetry: TELEMETRY })).toBeNull();
  });

  it('shows the section’s own split for the same pair, read the section’s way (Cost & usage’s Spend by model)', () => {
    // The sample hub reports no `by_model`; Cost & usage splits by each agent's model. A module of the same pair shows
    // those rows, never an empty chart beside the section's own.
    const noByModel: FleetMetricsDoc = {
      ...FLEET,
      metrics: FLEET.metrics.map((m) => ({ ...m, by_model: [] })),
      agents: FLEET.agents.map((a) => ({ ...a, values: Object.fromEntries(Object.entries(a.values).map(([k, v]) => [k, { ...v, by_model: [] }])) })),
    } as FleetMetricsDoc;
    const rows = [
      { label: 'model-a', value: 400, displayValue: '$400' },
      { label: 'model-b', value: 200, displayValue: '$200' },
    ];
    const r = customModuleReading(card({ kind: 'bar_breakdown', groupBy: 'model' }), {
      fleet: noByModel,
      sectionBreakdowns: { [sectionBreakdownKey('spend', 'model')]: rows },
    })!;
    expect(r.breakdown?.map((b) => [b.label, b.displayValue])).toEqual([
      ['model-a', '$400'],
      ['model-b', '$200'],
    ]);
    // Another pair keeps its own reading.
    const byAgent = customModuleReading(card({ kind: 'bar_breakdown', groupBy: 'agent' }), {
      fleet: noByModel,
      sectionBreakdowns: { [sectionBreakdownKey('spend', 'model')]: rows },
    })!;
    expect(byAgent.breakdown?.map((b) => b.label)).not.toContain('model-a');
  });

  it('never shows a preview figure: a pair outside the table reads nothing, though the telemetry holds a number for it', () => {
    expect(customModuleReading(card({ metric: RETIRED_METRIC, kind: 'kpi' }), { telemetry: TELEMETRY })).toBeNull();
    expect(customModuleReading(card({ metric: RETIRED_METRIC, kind: 'bar_breakdown', groupBy: RETIRED_GROUP_BY }), { fleet: FLEET, telemetry: TELEMETRY })).toBeNull();
    expect(customModuleReading(card({ kind: 'bar_breakdown', groupBy: RETIRED_GROUP_BY }), { fleet: FLEET, telemetry: TELEMETRY })).toBeNull();
  });

  it('counts active agents from the serving deployments the agents list holds, overall and by environment', () => {
    const row = (agent: string, env: string, kind: 'serving' | 'local'): AgentRow =>
      ({ agent, env, target: 'cloud_run', where: '', state: 'deployed', state_kind: kind, stage: 'Prod', registered: true, you_can: ['view'] }) as AgentRow;
    const telemetry = {
      ...TELEMETRY,
      filteredRows: [row('a', 'prod', 'serving'), row('b', 'prod', 'serving'), row('c', 'staging', 'serving'), row('d', 'dev', 'local')],
      metrics: { active_agents: { id: 'active_agents', provenance: 'preview', value: 3, displayValue: '3', basisLabel: 'Listed serving deployments' } },
    } as unknown as ViewTelemetryState;
    const all = customModuleReading(card({ metric: 'active_agents' }), { telemetry })!;
    expect(all).toMatchObject({ value: 3, provenance: 'live' });
    const byEnv = customModuleReading(card({ metric: 'active_agents', kind: 'bar_breakdown', groupBy: 'env' }), { telemetry })!;
    expect(byEnv.breakdown?.map((b) => [b.label, b.value])).toEqual([
      ['Production', 2],
      ['Staging', 1],
    ]);
  });

  it('gives a Donut its top 5 and one last Other row, so its shares are of the full total (UI review 2)', () => {
    const models = ['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7'];
    const values = [3776, 3146, 2269, 794, 583, 520, 433];
    const rows = models.map((label, i) => ({ label, value: values[i]!, displayValue: `$${values[i]}` }));
    const donut = customModuleReading(card({ kind: 'donut_share', groupBy: 'model', limit: 5 }), {
      fleet: FLEET,
      sectionBreakdowns: { [sectionBreakdownKey('spend', 'model')]: rows },
    })!;
    expect(donut.breakdown?.map((b) => b.label)).toEqual(['m1', 'm2', 'm3', 'm4', 'm5', ACC_VIEW_DONUT_OTHER]);
    const other = donut.breakdown!.at(-1)!;
    expect(other).toMatchObject({ value: 953, displayValue: '$953', rest: true });
    const total = donut.breakdown!.reduce((sum, b) => sum + b.value, 0);
    expect(total).toBe(values.reduce((a, b) => a + b, 0));
    // 3,776 of 11,521 is 33%, the share the section's own Spend by model shows (not 36% of the top 5).
    expect(Math.round((3776 / total) * 100)).toBe(33);
    // A Bar keeps its top 5 with no Other row.
    const bar = customModuleReading(card({ kind: 'bar_breakdown', groupBy: 'model', limit: 5 }), {
      fleet: FLEET,
      sectionBreakdowns: { [sectionBreakdownKey('spend', 'model')]: rows },
    })!;
    expect(bar.breakdown?.map((b) => b.label)).toEqual(['m1', 'm2', 'm3', 'm4', 'm5']);
  });

  it('counts open signals and reads an extension’s metric', () => {
    const signals = {
      schema: 'signals/v1' as const,
      sources: [],
      signals: [
        { id: 's1', agent: 'billing_agent', category: 'cost', kind: 'spend.spike', severity: 'high', title: 't', reason: 'r', links: {}, source: 'x', first_seen: '', last_seen: '', state: 'open', admitted_to_attention: true },
        { id: 's2', agent: 'billing_agent', category: 'reliability', kind: 'k', severity: 'low', title: 't', reason: 'r', links: {}, source: 'x', first_seen: '', last_seen: '', state: 'resolved', admitted_to_attention: false },
      ],
    } as unknown as NonNullable<Parameters<typeof customModuleReading>[1]['signals']>;
    const s = customModuleReading(card({ source: 'signals', measure: 'open_signals', groupBy: 'category', kind: 'donut_share' }), { signals })!;
    expect(s.value).toBe(1);
    expect(s.breakdown?.map((b) => [b.label, b.value])).toEqual([['Cost', 1]]);
    const e = customModuleReading(card({ source: 'extension_metrics', measure: 'llm_spend', groupBy: 'agent', kind: 'bar_breakdown' }), { extensionMetrics: EXT_DOC })!;
    expect(e.value).toBe(42);
    expect(e.breakdown?.map((b) => b.value)).toEqual([30, 12]);
  });
});

describe('a module as a status card (customModuleStatus)', () => {
  const reading = customModuleReading(card({ kind: 'bar_breakdown', groupBy: 'model' }), { fleet: FLEET })!;
  it('draws a Bar as the card’s column bars, a Table as its list, a Line as its footer chart, a Donut through the host', () => {
    const bar = customModuleStatus(card({ kind: 'bar_breakdown', groupBy: 'model' }), 'Spend by model', reading);
    expect(bar).toMatchObject({ id: 'custom-cm-x', title: 'Spend by model', value: '$600', footerChart: { kind: 'bars', lead: 'max' } });
    // A Bar never draws as footer rows: the shipped text footer style hides a row footer's bars, so it read as a Table.
    expect(bar.footer).toBeUndefined();
    expect(bar.footerChart?.points.map((p) => [p.label, p.value])).toEqual([
      ['gemini-pro', 450],
      ['gemini-flash', 150],
    ]);
    expect(bar.footerChart?.caption).toContain('gemini-pro');
    // Each bar reads its own model and amount on hover, and the caption at rest is the largest bar's.
    const tips = bar.footerChart?.points.map((p) => p.tip ?? '') ?? [];
    expect(tips[0]).toContain('gemini-pro');
    expect(tips[0]).toContain('$450');
    expect(tips[1]).toContain('gemini-flash');
    expect(tips[1]).toContain('$150');
    expect(bar.footerChart?.caption).toBe(tips[0]);
    const table = customModuleStatus(card({ kind: 'table', groupBy: 'model' }), 'T', reading);
    expect(table.footer?.kind).toBe('list');
    expect(table.footerChart).toBeUndefined();
    const line = customModuleReading(card({ kind: 'time_series' }), { fleet: FLEET })!;
    expect(customModuleStatus(card({ kind: 'time_series' }), 'Spend', line).footerChart?.kind).toBe('line');
    expect(customModuleStatus(card({ kind: 'donut_share', groupBy: 'model' }), 'D', reading, 'donut').body).toBe('donut');
    expect(customModuleStatus(card({}), 'Spend', null).value).toBe('–');
  });
});

describe('the per-section store', () => {
  class MemoryStorage implements Storage {
    private map = new Map<string, string>();
    get length() {
      return this.map.size;
    }
    clear() {
      this.map.clear();
    }
    getItem(key: string) {
      return this.map.has(key) ? this.map.get(key)! : null;
    }
    key(i: number) {
      return [...this.map.keys()][i] ?? null;
    }
    removeItem(key: string) {
      this.map.delete(key);
    }
    setItem(key: string, value: string) {
      this.map.set(key, String(value));
    }
  }
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('keeps a section’s modules at `<storeKey>.custom`, in order, one per id', async () => {
    const storage = new MemoryStorage();
    vi.stubGlobal('localStorage', storage);
    vi.stubGlobal('window', { localStorage: storage, location: { hash: '', search: '' }, addEventListener: () => {}, removeEventListener: () => {} });
    vi.resetModules();
    const mod = await import('../customModules.ts');
    const a = card({ id: 'cm-a' });
    const b = card({ id: 'cm-b', kind: 'bar_breakdown', groupBy: 'model' });
    mod.addCustomModule('acc.managerHome.g2', a);
    mod.addCustomModule('acc.managerHome.g2', b);
    mod.addCustomModule('acc.managerHome.g2', { ...a, title: 'Spend' });
    expect(mod.customModulesStore('acc.managerHome.g2').get().map((c) => c.id)).toEqual(['cm-b', 'cm-a']);
    expect(JSON.parse(storage.getItem('acc.managerHome.g2.custom')!)).toHaveLength(2);
    mod.removeCustomModule('acc.managerHome.g2', 'cm-b');
    mod.removeCustomModule('acc.managerHome.g2', 'cm-a');
    expect(storage.getItem('acc.managerHome.g2.custom')).toBeNull();
  });
});
