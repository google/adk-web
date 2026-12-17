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
 * Metrics from extensions (`GET /api/v1/metrics`, `metrics/v1`): the hub asked every extension that measures something
 * (spend, tokens, runs) as the signed-in person, checked the answers and merged metrics with the same id, unit and
 * aggregate (schemas/metrics-v1.schema.json). Pure: what Home's and Fleet's Key metrics cards, the agent
 * tables and an agent's Overview draw from it. Nothing here names an extension.
 *
 * The UI checks again what it draws (`drawableMetrics`): known units and aggregates, plain one-line labels, finite values
 * of 0 or more, rows that name an extension and an agent.
 *
 * A metric row lands on an agents-list/v1 row by data alone (`rowMetrics`): one with a fleet only on that extension's
 * row in that fleet, one without a fleet only on core's own rows (no `extension`), so one extension never puts numbers on
 * another's agents.
 */
import type { AgentRow, MetricAggregate, MetricEntry, MetricRow, MetricSource, MetricUnit, MetricsDoc, MetricsWindow } from '../../hub/index.ts';
import type { MetricSummary } from '../core/adkTypes.ts';
import { compactNumber } from '../core/format.ts';
import { fill } from '../shared/evalFormat.ts';
import {
  ACC_METRIC_BREAKDOWN_JOIN,
  ACC_METRIC_BREAKDOWN_PART,
  ACC_METRIC_COL_SPEND,
  ACC_METRIC_COL_TOKENS,
  ACC_METRIC_SECONDS,
  ACC_METRIC_TITLE_WINDOW,
  ACC_METRIC_WINDOW_24H,
  ACC_METRIC_WINDOW_7D,
} from '../../copy.ts';
import { unreadOf } from '../extensions/extensionUnread.ts';

const METRIC_UNITS: readonly MetricUnit[] = ['usd', 'tokens', 'count', 'seconds'];
const AGGREGATES: readonly MetricAggregate[] = ['sum', 'latest', 'avg'];
// Core's checks (`hub/metrics.py`): a label is plain text on one line of at most 40 code points, a value from 0 to 1e15.
const MAX_LABEL = 40;
const MAX_VALUE = 1e15;
// Core's `action_text.CONTROL_CHARS`: C0, DEL, C1, line separators, lone surrogates (the `u` flag matches only those),
// zero-width and bidi characters and the byte order mark.
const CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\ud800-\udfff\u200b-\u200f\u2060\u061c\u202a-\u202e\u2066-\u2069\ufeff]/u;

const isValue = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= MAX_VALUE;
const isText = (v: unknown): v is string => typeof v === 'string' && v.length > 0;
const isLabel = (v: unknown): v is string => isText(v) && [...v].length <= MAX_LABEL && !CONTROL_CHARS.test(v);

/** The document as the UI draws it: only metrics, sources and rows that pass the checks above. */
export function drawableMetrics(doc: MetricsDoc | null | undefined): MetricsDoc | null {
  if (!doc || !Array.isArray(doc.metrics) || !Array.isArray(doc.rows)) return null;
  const metrics: MetricEntry[] = doc.metrics
    .filter((m) => m && isText(m.id) && isLabel(m.label) && METRIC_UNITS.includes(m.unit) && AGGREGATES.includes(m.aggregate) && Array.isArray(m.sources))
    .map((m) => ({
      ...m,
      total: isValue(m.total) ? m.total : null,
      sources: m.sources
        .filter((s) => s && isText(s.extension) && isText(s.label))
        .map((s) => ({ extension: s.extension, label: s.label, fleet: isText(s.fleet) ? s.fleet : null, total: isValue(s.total) ? s.total : null })),
    }))
    .filter((m) => m.sources.length > 0);
  const known = new Set(metrics.map((m) => m.id));
  const rows: MetricRow[] = doc.rows
    .filter((r) => r && isText(r.agent) && isText(r.extension) && r.values && typeof r.values === 'object')
    .map((r) => ({
      agent: r.agent,
      env: isText(r.env) ? r.env : null,
      extension: r.extension,
      fleet: isText(r.fleet) ? r.fleet : null,
      values: Object.fromEntries(Object.entries(r.values).filter(([id, v]) => known.has(id) && isValue(v))),
    }));
  const unread = unreadOf(doc);
  return { ...doc, metrics, rows, notes: Array.isArray(doc.notes) ? doc.notes.filter(isText) : [], ...(unread.length ? { unread } : {}) };
}

/** Keeps only what `keep` lets through (an extension the person turned off, one fleet's share), totals redone. */
export function narrowMetrics(doc: MetricsDoc, keep: (source: { extension: string; fleet: string | null }) => boolean): MetricsDoc {
  const metrics = doc.metrics
    .map((m) => {
      const sources = m.sources.filter(keep);
      return { ...m, sources, total: sources.length === m.sources.length ? m.total : totalOf(m.aggregate, sources) };
    })
    .filter((m) => m.sources.length > 0);
  return { ...doc, metrics, rows: doc.rows.filter(keep) };
}

function totalOf(aggregate: MetricAggregate, sources: readonly MetricSource[]): number | null {
  const totals = sources.map((s) => s.total);
  if (aggregate === 'sum') {
    const known = totals.filter((t): t is number => t !== null);
    return known.length ? known.reduce((a, b) => a + b, 0) : null;
  }
  return totals.length === 1 ? totals[0] : null;
}

/** A value in its unit: `$12.80`, `1.2M`, `14`, `3.5 s`. */
export function formatMetricValue(value: number, unit: MetricUnit): string {
  switch (unit) {
    case 'usd':
      return value >= 100 ? `$${Math.round(value).toLocaleString('en-US')}` : `$${value.toFixed(2)}`;
    case 'seconds':
      return fill(ACC_METRIC_SECONDS, { n: compactNumber(Math.round(value * 10) / 10) });
    default:
      return compactNumber(Math.round(value));
  }
}

const windowWord = (window: MetricsWindow): string => (window === '24h' ? ACC_METRIC_WINDOW_24H : ACC_METRIC_WINDOW_7D);

/** A metric's title: its label, with the window for a sum or avg ("Spend (7d)"); a latest reading names itself. */
export const metricTitle = (metric: Pick<MetricEntry, 'label' | 'aggregate'>, window: MetricsWindow): string =>
  metric.aggregate === 'latest' ? metric.label : fill(ACC_METRIC_TITLE_WINDOW, { label: metric.label, window: windowWord(window) });

/** "Substrate $12.80 · Billing $28.40": each extension's share, its fleets added up, in the sources' order. */
export function metricBreakdown(metric: MetricEntry): string {
  const byLabel = new Map<string, number | null>();
  for (const s of metric.sources) {
    const seen = byLabel.get(s.label);
    byLabel.set(s.label, seen === undefined ? s.total : seen === null || s.total === null ? null : seen + s.total);
  }
  return [...byLabel]
    .filter(([, total]) => total !== null)
    .map(([label, total]) => fill(ACC_METRIC_BREAKDOWN_PART, { label, value: formatMetricValue(total!, metric.unit) }))
    .join(ACC_METRIC_BREAKDOWN_JOIN);
}

/** The merged metric of `unit` over the window (`sum`) with id `id`, else the first: the fleet's spend. */
export function windowMetric(doc: MetricsDoc | null, unit: MetricUnit, id?: string): MetricEntry | undefined {
  const sums = doc?.metrics.filter((m) => m.aggregate === 'sum' && m.unit === unit) ?? [];
  return sums.find((m) => m.id === id) ?? sums[0];
}

/** Home's extra Key metrics cards: the window's spend and tokens, as the sources send them. */
export const keyMetricCards = (doc: MetricsDoc | null): MetricEntry[] =>
  doc ? doc.metrics.filter((m) => m.aggregate === 'sum' && (m.unit === 'usd' || m.unit === 'tokens') && m.total !== null).slice(0, 2) : [];

/** Where a metric row may land: the row's own extension and fleet, or for a row without a fleet, a core row. */
function lands(metric: MetricRow, row: Pick<AgentRow, 'agent'> & Partial<Pick<AgentRow, 'env' | 'extension' | 'fleet'>>): boolean {
  if (metric.agent !== row.agent) return false;
  if (metric.env !== null && row.env && metric.env !== row.env) return false;
  return metric.fleet === null ? !row.extension : row.extension === metric.extension && row.fleet === metric.fleet;
}

/** One metric of an agent row: the merged metric and the row's value. */
export interface RowMetric {
  metric: MetricEntry;
  value: number;
}

/**
 * The agent's values, in the merged metrics' order. `row` is its agents-list/v1 row (an extension agent's), or, for a
 * core agent known only by name, `{ agent }`: its rows without a fleet, a sum added up across envs.
 */
export function rowMetrics(doc: MetricsDoc | null, row: Pick<AgentRow, 'agent'> & Partial<Pick<AgentRow, 'env' | 'extension' | 'fleet'>>): RowMetric[] {
  if (!doc) return [];
  const matched = doc.rows.filter((r) => lands(r, row));
  const out: RowMetric[] = [];
  for (const metric of doc.metrics) {
    const values = matched.map((r) => r.values[metric.id]).filter(isValue);
    if (!values.length) continue;
    out.push({ metric, value: metric.aggregate === 'sum' ? values.reduce((a, b) => a + b, 0) : values[0] });
  }
  return out;
}

/** An agent table's optional columns: Spend and Tokens, each when some row has a value in that unit. */
export interface MetricColumn {
  unit: 'usd' | 'tokens';
  title: string;
}

export function metricColumns(doc: MetricsDoc | null): MetricColumn[] {
  if (!doc || !doc.rows.length) return [];
  const units = (['usd', 'tokens'] as const).filter((unit) => doc.metrics.some((m) => m.unit === unit && doc.rows.some((r) => isValue(r.values[m.id]))));
  return metricColumnsOf(units, doc.window);
}

export const metricColumnsOf = (units: readonly MetricColumn['unit'][], window: MetricsWindow): MetricColumn[] =>
  units.map((unit) => ({ unit, title: fill(ACC_METRIC_TITLE_WINDOW, { label: unit === 'usd' ? ACC_METRIC_COL_SPEND : ACC_METRIC_COL_TOKENS, window: windowWord(window) }) }));

/** A table cell: the row's value over the window, else its running total marked as such (`toDate`). */
export interface MetricCell {
  text: string;
  /** Raw numeric value in the metric's unit, for sorting and threshold checks without re-parsing `text`. */
  value: number;
  toDate: boolean;
  /** The metric's own title, for the cell's tooltip. */
  title: string;
}

export function metricCell(metrics: readonly RowMetric[], unit: MetricUnit, window: MetricsWindow): MetricCell | null {
  const found = metrics.find((m) => m.metric.unit === unit && m.metric.aggregate === 'sum') ?? metrics.find((m) => m.metric.unit === unit && m.metric.aggregate === 'latest');
  if (!found) return null;
  return { text: formatMetricValue(found.value, unit), value: found.value, toDate: found.metric.aggregate === 'latest', title: metricTitle(found.metric, window) };
}

/** A summary's value in its unit: "3.3k", "3.1 s", "$4.12", "4"; "–" when the source has none. */
export function summaryValue(s: MetricSummary): { value: string; unit: string } {
  if (s.value === undefined) return { value: '\u2013', unit: '' };
  if (s.unit === 'ratio') return { value: `${(s.value * 100).toFixed(1)}%`, unit: '' };
  if (s.unit === 'usd') return { value: s.value >= 100 ? `$${Math.round(s.value)}` : `$${s.value.toFixed(2)}`, unit: '' };
  if (s.unit === 'ms') return s.value >= 1000 ? { value: (s.value / 1000).toFixed(1), unit: 's' } : { value: String(Math.round(s.value)), unit: 'ms' };
  return { value: compactNumber(s.value), unit: '' };
}
