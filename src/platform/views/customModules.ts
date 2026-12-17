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
 * Custom modules: a module a person adds to a section through the section's
 * Edit dialog ("Add custom module", its last row). A module is a `ViewCardSpec`, the board card model, so boards,
 * sections and YAML share one module type. A section keeps its modules at `<storeKey>.custom`, and lists each in its own
 * pick list as `custom.<card id>`, so a module shows, hides and moves like a predefined card.
 *
 * One fit table says which data points a module may read, how each breaks down, and which chart fits (R5.3b, R5.3c):
 * `customModuleKinds` is the only answer, for the leaf and for section YAML. It overrides the metric catalog's
 * `supportedKinds` (`builtinViews.ts`): no Line on a series the hub does not report, no Donut on a ratio or a mean, and
 * never a Meter, Key-value, Timeline, Notice or Connections card for a module.
 *
 * The table holds only the pairs a hub doc reports (a custom module
 * never shows an invented number): `fleet-metrics/v1` (spend, tokens, requests, error rate, p95 latency, overall,
 * by agent and by environment; spend and tokens by model), the agents list (active agents, by environment), `signals/v1`
 * (open signals by agent and category) and `metrics/v1` (an extension's metric by agent and extension). No hub doc
 * reports a tool, error type or cache split (the view telemetry stopped inventing them), and no module offers
 * them or an eval figure.
 *
 * A module reads the sources its section reads (R5.3a; a module never shows a second, different number for a measure its
 * section shows): the section's `fleet-metrics/v1` read, its team scope, signals and extension metrics. While a source
 * holds nothing for it, the module shows no figure; it never falls back to a preview. The section's own figure for the
 * same data point wins (`sectionFigures`).
 */
import type { ReactNode } from 'react';
import type { FleetMetricsDoc, FleetMetricUnit, MetricsDoc, SignalsDoc } from '../../hub/index.ts';
import { compactNumber } from '../core/format.ts';
import { formatReadoutValue } from '../metrics/readout/formatReadout.ts';
import { provenanceHoverOf } from '../metrics/readout/provenanceHover.ts';
import type { Status, StatusFooterRow } from '../shared/calm/StatusCard.tsx';
import { createStoredState, type StoredState } from '../storage/storedState.ts';
import { envKeyOf, envLabelOf } from '../../ui/shared/environment.ts';
import { ROUTES } from '../../routes.ts';
import { isServingRow } from '../fleet/fleetFacts.ts';
import { restTextOf } from '../../sdk/core/text/restText.ts';
import { fleetModelSplit, type TelemetryBreakdownItem, type ViewMetricReading, type ViewTelemetryState } from './viewTelemetry.ts';
import type { CustomSectionSource, ViewCardKind, ViewCardSpec, ViewMetricId } from './viewTypes.ts';
import {
  ACC_CM_BY_AGENT,
  ACC_CM_BY_CATEGORY,
  ACC_CM_BY_ENV,
  ACC_CM_BY_ERROR_TYPE,
  ACC_CM_BY_EXTENSION,
  ACC_CM_BY_MODEL,
  ACC_CM_BY_NONE,
  ACC_CM_BY_TOOL,
  ACC_CM_GROUP_COST,
  ACC_CM_GROUP_EXTENSIONS,
  ACC_CM_GROUP_FLEET,
  ACC_CM_GROUP_RELIABILITY,
  ACC_CM_KIND_BAR,
  ACC_CM_KIND_DONUT,
  ACC_CM_KIND_KPI,
  ACC_CM_KIND_LINE,
  ACC_CM_KIND_TABLE,
  ACC_CM_MEASURE_ACTIVE_AGENTS,
  ACC_CM_MEASURE_ERROR_RATE,
  ACC_CM_MEASURE_LATENCY_P95,
  ACC_CM_MEASURE_OPEN_SIGNALS,
  ACC_CM_MEASURE_REQUESTS,
  ACC_CM_MEASURE_SPEND,
  ACC_CM_MEASURE_TOKENS,
  ACC_CM_NOTE_UNKNOWN,
  ACC_CM_SIGNAL_CATEGORY,
  ACC_CM_UNREPORTED,
  ACC_VIEW_DONUT_OTHER,
  accCustomModuleDefaultTitle,
  accCustomModuleNoteBreakdown,
  accCustomModuleNoteChart,
  accCustomModuleNoteUnreported,
  accCustomModuleNumberedTitle,
} from '../../copy.ts';

// ── The store ───────────────────────────────────────────────────────────────────────────────────────────────────

/** The storage key of a section's custom modules. */
export const customModulesKey = (storeKey: string): string => `${storeKey}.custom`;

const isCard = (raw: unknown): raw is ViewCardSpec =>
  typeof raw === 'object' &&
  raw !== null &&
  typeof (raw as { id?: unknown }).id === 'string' &&
  typeof (raw as { kind?: unknown }).kind === 'string' &&
  typeof (raw as { metric?: unknown }).metric === 'string';

const stores = new Map<string, StoredState<readonly ViewCardSpec[]>>();

/** One section's custom modules, in the order the person added them. */
export function customModulesStore(storeKey: string): StoredState<readonly ViewCardSpec[]> {
  const key = customModulesKey(storeKey);
  let store = stores.get(key);
  if (!store) {
    store = createStoredState<readonly ViewCardSpec[]>({
      key,
      defaultValue: [],
      parse: (raw) => {
        try {
          const parsed: unknown = JSON.parse(raw);
          return Array.isArray(parsed) ? parsed.filter(isCard) : undefined;
        } catch {
          return undefined;
        }
      },
      serialize: (cards) => (cards.length > 0 ? JSON.stringify(cards) : null),
    });
    stores.set(key, store);
  }
  return store;
}

/** A store that holds nothing and writes nothing, for a section with no store key (its hook still runs). */
const NO_MODULES = createStoredState<readonly ViewCardSpec[]>({
  key: 'acc.customModules.none',
  defaultValue: [],
  storage: () => null,
  parse: () => [],
  serialize: () => null,
});

/** A section's custom modules, re-rendering on a change; none without a store key. */
export const useCustomModules = (storeKey?: string): readonly ViewCardSpec[] =>
  (storeKey ? customModulesStore(storeKey) : NO_MODULES).useValue();

/** Appends a module to a section (a module with the same id is replaced in place of a second copy). */
export function addCustomModule(storeKey: string, card: ViewCardSpec): void {
  const store = customModulesStore(storeKey);
  store.set([...store.get().filter((c) => c.id !== card.id), card]);
}

/** Removes a module from a section. */
export function removeCustomModule(storeKey: string, cardId: string): void {
  const store = customModulesStore(storeKey);
  store.set(store.get().filter((c) => c.id !== cardId));
}

/** A module's key in its section's pick list (beside the predefined keys, which never start with `custom.`). */
export const customModuleKey = (card: Pick<ViewCardSpec, 'id'>): string => `custom.${card.id}`;
export const isCustomModuleKey = (key: string): boolean => key.startsWith('custom.');

// ── The fit table (R5.3) ────────────────────────────────────────────────────────────────────────────────────────

/** A breakdown a module may take. */
export type CustomModuleGroupBy = 'none' | 'model' | 'agent' | 'env' | 'tool' | 'error_type' | 'category' | 'extension';

/** The chart types a module may take: the board widgets that draw a reading. */
export type CustomModuleKind = Extract<ViewCardKind, 'kpi' | 'time_series' | 'bar_breakdown' | 'donut_share' | 'table'>;

/** Where a data point is read. */
export type CustomModuleSource = CustomSectionSource;

export interface CustomModuleMeasure {
  /** The data point's id: a fleet metric id, `open_signals`, or `extension_metrics.<metric id>`. */
  id: string;
  label: string;
  /** The Data point menu's group. */
  group: string;
  source: CustomModuleSource;
  /** The breakdowns the data point has, past None. */
  breakdowns: readonly Exclude<CustomModuleGroupBy, 'none'>[];
  /** The hub reports a series for it, so Line may draw it (never a made-up trend, R5.3a). */
  series: boolean;
  /** An additive total (a sum or a count of things): only then a Donut shows its parts as shares. */
  additive: boolean;
  /** How its figure is written. */
  unit: FleetMetricUnit;
}

/** Data point id prefix of an extension's metric. */
export const EXTENSION_MEASURE_PREFIX = 'extension_metrics.';

/**
 * The fit table's fixed rows, each pair one a hub doc reports (see the file comment); one more row per metric an
 * extension reports comes from the hub (`extensionMeasuresOf`). Requests by model is left out: the fleet doc's
 * `by_model` rows are priced trace calls, so they carry spend and tokens only.
 */
export const CUSTOM_MODULE_MEASURES: readonly CustomModuleMeasure[] = [
  { id: 'spend', label: ACC_CM_MEASURE_SPEND, group: ACC_CM_GROUP_COST, source: 'fleet_metrics', breakdowns: ['model', 'agent', 'env'], series: true, additive: true, unit: 'usd' },
  { id: 'tokens', label: ACC_CM_MEASURE_TOKENS, group: ACC_CM_GROUP_COST, source: 'fleet_metrics', breakdowns: ['model', 'agent', 'env'], series: true, additive: true, unit: 'tokens' },
  { id: 'requests', label: ACC_CM_MEASURE_REQUESTS, group: ACC_CM_GROUP_COST, source: 'fleet_metrics', breakdowns: ['agent', 'env'], series: true, additive: true, unit: 'count' },
  { id: 'error_rate', label: ACC_CM_MEASURE_ERROR_RATE, group: ACC_CM_GROUP_RELIABILITY, source: 'fleet_metrics', breakdowns: ['agent', 'env'], series: true, additive: false, unit: 'ratio' },
  { id: 'latency_p95', label: ACC_CM_MEASURE_LATENCY_P95, group: ACC_CM_GROUP_RELIABILITY, source: 'fleet_metrics', breakdowns: ['agent', 'env'], series: true, additive: false, unit: 'ms' },
  { id: 'active_agents', label: ACC_CM_MEASURE_ACTIVE_AGENTS, group: ACC_CM_GROUP_FLEET, source: 'agents', breakdowns: ['env'], series: false, additive: false, unit: 'agents' },
  { id: 'open_signals', label: ACC_CM_MEASURE_OPEN_SIGNALS, group: ACC_CM_GROUP_FLEET, source: 'signals', breakdowns: ['agent', 'category'], series: false, additive: true, unit: 'count' },
];

/**
 * Data points people name that no hub doc reports: the sentence match says so (`readCustomModuleText`) instead of
 * reading the words as another data point ("tool calls" is not Requests). The narrower phrase first.
 */
const UNREPORTED_WORDS: readonly [RegExp, string][] = [
  [/\btool latenc/, ACC_CM_UNREPORTED.tool_latency],
  [/\btool calls?\b|\btool use/, ACC_CM_UNREPORTED.tool_calls],
  [/\bfail(ed|ures?|ing)\b/, ACC_CM_UNREPORTED.failed_requests],
  [/\bcache\b/, ACC_CM_UNREPORTED.cache],
  [/\bpass rate\b|\beval\w*\b|\bpassing\b|\bcoverage\b/, ACC_CM_UNREPORTED.evals],
];

/** The fixed rows' ids. */
const FIXED_IDS: ReadonlySet<string> = new Set(CUSTOM_MODULE_MEASURES.map((m) => m.id));

const EXTENSION_UNIT: Readonly<Record<string, FleetMetricUnit>> = { usd: 'usd', tokens: 'tokens', count: 'count', seconds: 'count' };

/**
 * The 15th row, one per metric an extension reports (`metrics/v1`): Donut only when its aggregate is a sum. A metric
 * with a fixed row's id (the doc's core `spend` and `tokens`, which the hub merges with an extension's own) is that
 * fleet measure, not an extension's: it keeps its fixed row, so the Data point menu lists it once and "spend by model"
 * reads the fleet's Spend, with its Model breakdown.
 */
export function extensionMeasuresOf(doc: MetricsDoc | null | undefined): CustomModuleMeasure[] {
  return (doc?.metrics ?? []).filter((m) => !FIXED_IDS.has(m.id)).map((m) => ({
    id: `${EXTENSION_MEASURE_PREFIX}${m.id}`,
    label: m.label,
    group: ACC_CM_GROUP_EXTENSIONS,
    source: 'extension_metrics' as const,
    breakdowns: ['agent', 'extension'] as const,
    series: false,
    additive: m.aggregate === 'sum',
    unit: EXTENSION_UNIT[m.unit] ?? 'count',
  }));
}

const FIXED_BY_ID = new Map(CUSTOM_MODULE_MEASURES.map((m) => [m.id, m]));

/** A data point's row: a fixed one, or an extension metric's when `extras` (from `extensionMeasuresOf`) holds it. */
export function customModuleMeasure(id: string, extras: readonly CustomModuleMeasure[] = []): CustomModuleMeasure | undefined {
  const fixed = FIXED_BY_ID.get(id);
  if (fixed) return fixed;
  const extra = extras.find((m) => m.id === id);
  if (extra) return extra;
  // An extension metric the hub has not listed yet keeps the row's shape, with no Donut (its aggregate is unknown).
  if (id.startsWith(EXTENSION_MEASURE_PREFIX) && id.length > EXTENSION_MEASURE_PREFIX.length) {
    return {
      id,
      label: id.slice(EXTENSION_MEASURE_PREFIX.length),
      group: ACC_CM_GROUP_EXTENSIONS,
      source: 'extension_metrics',
      breakdowns: ['agent', 'extension'],
      series: false,
      additive: false,
      unit: 'count',
    };
  }
  return undefined;
}

/** The breakdowns a data point offers, None first. */
export function customModuleBreakdowns(measure: string, extras: readonly CustomModuleMeasure[] = []): readonly CustomModuleGroupBy[] {
  const row = customModuleMeasure(measure, extras);
  return row ? ['none', ...row.breakdowns] : [];
}

/**
 * The chart kinds a module of `measure` broken down by `groupBy` may take (R5.3b, R5.3c), the first being the default.
 * Overall: a figure, plus Line where the hub reports the series. Broken down: Bar and Table, plus Donut for an additive
 * total. A pair outside the table gets none: the leaf never offers it and YAML rejects it.
 */
export function customModuleKinds(measure: string, groupBy: string = 'none', extras: readonly CustomModuleMeasure[] = []): readonly ViewCardKind[] {
  const row = customModuleMeasure(measure, extras);
  if (!row) return [];
  if (groupBy === 'none') return row.series ? ['kpi', 'time_series'] : ['kpi'];
  if (!(row.breakdowns as readonly string[]).includes(groupBy)) return [];
  return row.additive ? ['bar_breakdown', 'donut_share', 'table'] : ['bar_breakdown', 'table'];
}

/** A card's data point id: its fleet metric, its signals measure, or `extension_metrics.<id>`. */
export function customModuleMeasureOf(card: Pick<ViewCardSpec, 'source' | 'measure' | 'metric'>): string {
  if (card.source === 'extension_metrics' && card.measure) return `${EXTENSION_MEASURE_PREFIX}${card.measure}`;
  if (card.source === 'signals' && card.measure) return card.measure;
  return card.metric;
}

/** Whether a module card is a pair the fit table allows. */
export function customModuleFits(
  card: Pick<ViewCardSpec, 'source' | 'measure' | 'metric' | 'groupBy' | 'kind'>,
  extras: readonly CustomModuleMeasure[] = [],
): boolean {
  return customModuleKinds(customModuleMeasureOf(card), card.groupBy ?? 'none', extras).includes(card.kind);
}

export const CUSTOM_MODULE_GROUP_LABELS: Readonly<Record<CustomModuleGroupBy, string>> = {
  none: ACC_CM_BY_NONE,
  model: ACC_CM_BY_MODEL,
  agent: ACC_CM_BY_AGENT,
  env: ACC_CM_BY_ENV,
  tool: ACC_CM_BY_TOOL,
  error_type: ACC_CM_BY_ERROR_TYPE,
  category: ACC_CM_BY_CATEGORY,
  extension: ACC_CM_BY_EXTENSION,
};

export const CUSTOM_MODULE_KIND_LABELS: Readonly<Record<CustomModuleKind, string>> = {
  kpi: ACC_CM_KIND_KPI,
  time_series: ACC_CM_KIND_LINE,
  bar_breakdown: ACC_CM_KIND_BAR,
  donut_share: ACC_CM_KIND_DONUT,
  table: ACC_CM_KIND_TABLE,
};

/** A module's default title: "Spend", "Spend by model". */
export function customModuleDefaultTitle(measure: string, groupBy: string, extras: readonly CustomModuleMeasure[] = []): string {
  const row = customModuleMeasure(measure, extras);
  const label = row?.label ?? measure;
  const by = groupBy !== 'none' ? (CUSTOM_MODULE_GROUP_LABELS[groupBy as CustomModuleGroupBy] ?? groupBy) : null;
  return accCustomModuleDefaultTitle(label, by);
}

// ── The draft: fields and a sentence (R5.1b, R5.1c) ─────────────────────────────────────────────────────────────

export interface CustomModuleDraft {
  measure: string;
  groupBy: CustomModuleGroupBy;
  kind: ViewCardKind;
}

/** The draft made to fit: a breakdown the data point lacks drops to None, a chart the pair rules out to the first fit. */
export function fitCustomModuleDraft(draft: CustomModuleDraft, extras: readonly CustomModuleMeasure[] = []): CustomModuleDraft {
  const breakdowns = customModuleBreakdowns(draft.measure, extras);
  const groupBy = breakdowns.includes(draft.groupBy) ? draft.groupBy : 'none';
  const kinds = customModuleKinds(draft.measure, groupBy, extras);
  const kind = kinds.includes(draft.kind) ? draft.kind : (kinds[0] ?? 'kpi');
  return { measure: draft.measure, groupBy, kind };
}

/** Words that name a data point the table holds. */
const MEASURE_WORDS: readonly [RegExp, string][] = [
  [/\berror rate\b|\berrors?\b/, 'error_rate'],
  [/\bp95\b|\blatenc|\bslow/, 'latency_p95'],
  [/\bactive agents?\b|\bdeployments?\b|\bserving\b/, 'active_agents'],
  [/\bsignals?\b|\balerts?\b|\bincidents?\b/, 'open_signals'],
  [/\bspend|\bcosts?\b|\bdollars?\b|\bbudget/, 'spend'],
  [/\btokens?\b/, 'tokens'],
  [/\brequests?\b|\btraffic\b|\bturns?\b|\bcalls?\b/, 'requests'],
];

/** Words that name a breakdown. */
const GROUP_WORDS: readonly [RegExp, Exclude<CustomModuleGroupBy, 'none'>][] = [
  [/\bmodels?\b/, 'model'],
  [/\bagents?\b/, 'agent'],
  [/\benv(ironment)?s?\b/, 'env'],
  [/\berror types?\b|\btypes?\b|\bcodes?\b/, 'error_type'],
  [/\btools?\b/, 'tool'],
  [/\bcategor(y|ies)\b/, 'category'],
  [/\bextensions?\b/, 'extension'],
];

/** Words that name a chart. */
const KIND_WORDS: readonly [RegExp, ViewCardKind][] = [
  [/\btrend|\bover time\b|\bline\b|\bdaily\b|\bper day\b|\bhistory\b/, 'time_series'],
  [/\bdonut\b|\bpie\b|\bshares?\b|\bmix\b|\bsplit\b/, 'donut_share'],
  [/\btable\b|\blist\b/, 'table'],
  [/\bbars?\b|\btop\b|\brank|\bcompare\b/, 'bar_breakdown'],
  [/\btotal\b|\bfigure\b|\bnumber\b|\bkpi\b/, 'kpi'],
];

/** A sentence read into the fields, and the one line that says what it could not use (null when it used every ask). */
export interface CustomModuleTextReading {
  draft: CustomModuleDraft;
  note: string | null;
}

/**
 * A sentence read into the fields (R5.1c), by a local keyword match: no model call. It fills what it recognizes, keeps
 * the rest, and makes the result fit the table; the fields stay editable. "Spend by model" reads Spend, Model, Bar.
 * The note (UI review 11) names what it did not use: no word it knows, a data point no hub doc reports, a breakdown the
 * data point lacks, or a chart that does not fit the pair (and the chart it shows instead).
 */
export function readCustomModuleText(
  text: string,
  current: CustomModuleDraft,
  extras: readonly CustomModuleMeasure[] = [],
): CustomModuleTextReading {
  const words = text.toLowerCase();
  if (!words.trim()) return { draft: current, note: null };
  const unreported = UNREPORTED_WORDS.find(([re]) => re.test(words))?.[1];
  if (unreported) return { draft: current, note: accCustomModuleNoteUnreported(unreported) };
  const extension = extras.find((m) => m.source === 'extension_metrics' && words.includes(m.label.toLowerCase()));
  const namedMeasure = extension?.id ?? MEASURE_WORDS.find(([re]) => re.test(words))?.[1];
  const measure = namedMeasure ?? current.measure;
  const label = customModuleMeasure(measure, extras)?.label ?? measure;
  const allowed = customModuleMeasure(measure, extras)?.breakdowns ?? [];
  // A breakdown named after "by" or "per" wins; else any breakdown word the data point has, past its own name.
  const after = /\b(?:by|per|across|for each)\s+([a-z ]+)/.exec(words)?.[1] ?? '';
  const rest = words.replace(/\berror rate\b/g, '');
  const askedBy = GROUP_WORDS.find(([re]) => re.test(after))?.[1];
  const named =
    GROUP_WORDS.find(([re, g]) => allowed.includes(g) && re.test(after))?.[1] ??
    GROUP_WORDS.find(([re, g]) => allowed.includes(g) && re.test(rest))?.[1];
  const groupBy: CustomModuleGroupBy = named ?? (measure === current.measure ? current.groupBy : 'none');
  const asked = KIND_WORDS.find(([re]) => re.test(words))?.[1];
  const kinds = customModuleKinds(measure, groupBy, extras);
  const kind = asked && kinds.includes(asked) ? asked : kinds.includes(current.kind) ? current.kind : (kinds[0] ?? 'kpi');
  const draft = fitCustomModuleDraft({ measure, groupBy, kind }, extras);
  let note: string | null = null;
  if (!namedMeasure && !askedBy && !named && !asked) {
    note = ACC_CM_NOTE_UNKNOWN;
  } else if (askedBy && !allowed.includes(askedBy)) {
    note = accCustomModuleNoteBreakdown(label, CUSTOM_MODULE_GROUP_LABELS[askedBy].toLowerCase());
  } else if (asked && asked !== draft.kind) {
    const kindLabel = (k: ViewCardKind) => CUSTOM_MODULE_KIND_LABELS[k as CustomModuleKind] ?? k;
    note = accCustomModuleNoteChart(kindLabel(asked), customModuleDefaultTitle(draft.measure, draft.groupBy, extras), kindLabel(draft.kind));
  }
  return { draft, note };
}

/** The draft a sentence reads (`readCustomModuleText` without its note). */
export const customModuleFromText = (text: string, current: CustomModuleDraft, extras: readonly CustomModuleMeasure[] = []): CustomModuleDraft =>
  readCustomModuleText(text, current, extras).draft;

/**
 * A module's title made unique among the titles its section's dialog already lists (UI review 12: two rows both read
 * "Spend"): the first free "<title> 2", "<title> 3", compared without case.
 */
export function uniqueCustomModuleTitle(title: string, taken: readonly string[]): string {
  const used = new Set(taken.map((t) => t.trim().toLowerCase()));
  if (!used.has(title.trim().toLowerCase())) return title;
  for (let n = 2; ; n += 1) {
    const next = accCustomModuleNumberedTitle(title, n);
    if (!used.has(next.toLowerCase())) return next;
  }
}

/** A slug for a module id: lower case words joined by `-`, at most 24 characters. */
const slugOf = (title: string) =>
  title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24)
    .replace(/-+$/g, '') || 'module';

/** The last stamp a module id took, so two modules added in one millisecond (two Adds in one dialog) never share one. */
let lastStamp = 0;

/**
 * The fields a card reads a data point by: a fleet metric's id as `metric`; a signals or extension measure as `source`
 * and `measure`, with a fleet id in `metric` because the card model requires one.
 */
export function customModuleReadFields(measure: string): Pick<ViewCardSpec, 'source' | 'measure' | 'metric'> {
  const row = customModuleMeasure(measure);
  if (row?.source === 'extension_metrics') return { source: 'extension_metrics', measure: measure.slice(EXTENSION_MEASURE_PREFIX.length), metric: 'spend' };
  if (row?.source === 'signals') return { source: 'signals', measure, metric: 'spend' };
  return { metric: measure as ViewMetricId };
}

/**
 * A breakdown a card stores. Tool and error type stay words a sentence may name (so it says no hub reports them), but no
 * data point fits them, and a card never holds one (`ViewCardSpec`).
 */
const isCardGroupBy = (by: CustomModuleGroupBy): by is Exclude<CustomModuleGroupBy, 'none' | 'tool' | 'error_type'> =>
  by !== 'none' && by !== 'tool' && by !== 'error_type';

/** A draft's card under a given id: what `customModuleCard` stores and what the composer previews. */
function cardOf(id: string, draft: CustomModuleDraft, title: string, extras: readonly CustomModuleMeasure[]): ViewCardSpec {
  const fit = fitCustomModuleDraft(draft, extras);
  const name = title.trim() || customModuleDefaultTitle(fit.measure, fit.groupBy, extras);
  const groupBy = isCardGroupBy(fit.groupBy) ? fit.groupBy : null;
  const grouped = groupBy !== null;
  return {
    id,
    kind: fit.kind,
    title: name,
    width: (grouped || fit.kind === 'time_series' ? 'half' : 'third') as ViewCardSpec['width'],
    ...(groupBy ? { groupBy, limit: 5 } : {}),
    ...customModuleReadFields(fit.measure),
  };
}

/** The module a finished draft makes: a `ViewCardSpec` the section stores and every card renderer reads. */
export function customModuleCard(
  draft: CustomModuleDraft,
  title: string,
  extras: readonly CustomModuleMeasure[] = [],
  now: number = Date.now(),
): ViewCardSpec {
  const fit = fitCustomModuleDraft(draft, extras);
  const name = title.trim() || customModuleDefaultTitle(fit.measure, fit.groupBy, extras);
  const stamp = Math.max(now, lastStamp + 1);
  lastStamp = stamp;
  return cardOf(`cm-${slugOf(name)}-${stamp.toString(36)}`, fit, name, extras);
}

/** The id of the card the composer previews: never stored, never in a section's list. */
export const CUSTOM_MODULE_PREVIEW_ID = 'cm-preview';

/**
 * The card a draft would make, under the preview's fixed id (`CUSTOM_MODULE_PREVIEW_ID`), so the composer's preview
 * reads and draws exactly what Add will store without
 * taking a stamp on every keystroke.
 */
export const customModulePreviewCard = (draft: CustomModuleDraft, title: string, extras: readonly CustomModuleMeasure[] = []): ViewCardSpec =>
  cardOf(CUSTOM_MODULE_PREVIEW_ID, draft, title, extras);

// ── Readings ────────────────────────────────────────────────────────────────────────────────────────────────────

/** What a module reads: its section's sources. */
export interface CustomModuleSources {
  /** The section's `fleet-metrics/v1` read. */
  fleet?: FleetMetricsDoc | null;
  /** The agents the section counts (a Manager team), or null for every agent. */
  agents?: ReadonlySet<string> | null;
  signals?: SignalsDoc | null;
  extensionMetrics?: MetricsDoc | null;
  /**
   * The view telemetry, for its listed agent rows (active agents, and the models the rows name for Spend or Tokens by
   * model). Never its preview figures.
   */
  telemetry?: ViewTelemetryState | null;
  /** The section's own figure per data point: a module shows that figure, never a second one. */
  sectionFigures?: Readonly<Partial<Record<string, string>>>;
  /**
   * The section's own rows per data point and breakdown (`sectionBreakdownKey`), such as Cost & usage's Spend by model:
   * a module of the same pair shows those rows, never a second split read another way.
   */
  sectionBreakdowns?: Readonly<Partial<Record<string, readonly TelemetryBreakdownItem[]>>>;
}

/** The key of a section's own rows in `sectionBreakdowns`: `spend.model`. */
export const sectionBreakdownKey = (measure: string, groupBy: CustomModuleGroupBy): string => `${measure}.${groupBy}`;

/** The measures the `fleet-metrics/v1` doc reports, and how they combine across agents. */
const DOC_MEASURES: Readonly<Record<string, { mean: boolean; unit: FleetMetricUnit }>> = {
  spend: { mean: false, unit: 'usd' },
  tokens: { mean: false, unit: 'tokens' },
  requests: { mean: false, unit: 'count' },
  error_rate: { mean: true, unit: 'ratio' },
  latency_p95: { mean: true, unit: 'ms' },
};

const combine = (values: readonly number[], mean: boolean): number | null =>
  values.length === 0 ? null : mean ? values.reduce((a, b) => a + b, 0) / values.length : values.reduce((a, b) => a + b, 0);

const finite = (v: number | null | undefined): v is number => typeof v === 'number' && Number.isFinite(v);

/** Rows by label, combined (summed, or averaged for a rate), largest first. */
function rowsOf(pairs: readonly { label: string; value: number }[], mean: boolean, unit: FleetMetricUnit): TelemetryBreakdownItem[] {
  const by = new Map<string, number[]>();
  for (const p of pairs) {
    if (!p.label) continue;
    by.set(p.label, [...(by.get(p.label) ?? []), p.value]);
  }
  return [...by.entries()]
    .map(([label, vs]) => {
      const value = combine(vs, mean) ?? 0;
      return { label, value, displayValue: formatReadoutValue(value, unit) };
    })
    .sort((a, b) => b.value - a.value || a.label.localeCompare(b.label));
}

/**
 * A breakdown's rows a card shows: the first `limit` (5). A Donut also shows the rest as one last "Other" row (`rest`),
 * so its shares are of the full total and agree with the section's own chart of the same split (UI review 2).
 */
function bounded(card: ViewCardSpec, rows: readonly TelemetryBreakdownItem[], unit: FleetMetricUnit) {
  const limit = card.limit ?? 5;
  const shown = rows.slice(0, limit);
  if (card.kind !== 'donut_share' || rows.length <= limit) return { breakdown: shown, totalItems: rows.length };
  const value = rows.slice(limit).reduce((sum, r) => sum + Math.max(0, r.value), 0);
  const other: TelemetryBreakdownItem = { label: ACC_VIEW_DONUT_OTHER, value, displayValue: formatReadoutValue(value, unit), rest: true };
  return { breakdown: [...shown, other], totalItems: rows.length };
}

function fleetDocReading(card: ViewCardSpec, measure: string, doc: FleetMetricsDoc, agents: ReadonlySet<string> | null): ViewMetricReading | null {
  const spec = DOC_MEASURES[measure];
  if (!spec) return null;
  const fm = doc.metrics.find((m) => m.id === measure);
  const unit = fm?.unit ?? spec.unit;
  const rows = doc.agents.filter((a) => !agents || agents.has(a.agent));
  const valueOf = (a: (typeof rows)[number]) => a.values[measure]?.value;
  const total = !agents && fm && finite(fm.value) ? fm.value : combine(rows.map(valueOf).filter(finite), spec.mean);
  if (total === null) return null;
  const groupBy = card.groupBy ?? 'none';
  let breakdown: TelemetryBreakdownItem[] | undefined;
  if (groupBy === 'model') {
    // The section's own way (Cost & usage's Spend by model): each agent's models, added up.
    const pairs = rows.flatMap((a) => (a.values[measure]?.by_model ?? []).flatMap((r) => (finite(r.value) ? [{ label: (r.label || r.key).trim(), value: r.value }] : [])));
    const fleetRows = !agents ? (fm?.by_model ?? []).flatMap((r) => (finite(r.value) ? [{ label: (r.label || r.key).trim(), value: r.value }] : [])) : [];
    breakdown = rowsOf(pairs.length > 0 ? pairs : fleetRows, spec.mean, unit);
  } else if (groupBy === 'agent') {
    breakdown = rowsOf(rows.flatMap((a) => { const v = valueOf(a); return finite(v) ? [{ label: a.agent, value: v }] : []; }), spec.mean, unit);
  } else if (groupBy === 'env') {
    breakdown = rowsOf(
      rows.flatMap((a) => { const v = valueOf(a); return finite(v) ? [{ label: envLabelOf(envKeyOf(a.env || 'local')), value: v }] : []; }),
      spec.mean,
      unit,
    );
  } else if (groupBy !== 'none') {
    return null;
  }
  const series =
    !agents && fm?.series && fm.series.length > 1
      ? fm.series.map((p, i) => ({ label: p.start.slice(5, 10) || `T${i + 1}`, value: p.value ?? 0 }))
      : undefined;
  return {
    id: card.metric,
    provenance: 'live',
    value: total,
    displayValue: formatReadoutValue(total, unit),
    ...(series ? { series } : {}),
    ...(breakdown ? bounded(card, breakdown, unit) : {}),
    basisLabel: fm?.basis.label ?? fm?.basis.source ?? '',
  };
}

function signalsReading(card: ViewCardSpec, doc: SignalsDoc, agents: ReadonlySet<string> | null): ViewMetricReading {
  const open = doc.signals.filter((s) => s.state === 'open' && (!agents || agents.has(s.agent)));
  const groupBy = card.groupBy ?? 'none';
  const count = (labels: readonly string[]) => rowsOf(labels.map((label) => ({ label, value: 1 })), false, 'count');
  const breakdown =
    groupBy === 'agent'
      ? count(open.map((s) => s.agent))
      : groupBy === 'category'
        ? count(open.map((s) => ACC_CM_SIGNAL_CATEGORY[s.category] ?? s.category))
        : undefined;
  return {
    id: card.metric,
    provenance: 'live',
    value: open.length,
    displayValue: compactNumber(open.length),
    ...(breakdown ? bounded(card, breakdown, 'count') : {}),
    basisLabel: '',
  };
}

function extensionReading(card: ViewCardSpec, measure: string, doc: MetricsDoc, agents: ReadonlySet<string> | null): ViewMetricReading | null {
  const id = measure.slice(EXTENSION_MEASURE_PREFIX.length);
  const entry = doc.metrics.find((m) => m.id === id);
  if (!entry) return null;
  const unit = EXTENSION_UNIT[entry.unit] ?? 'count';
  const mean = entry.aggregate === 'avg';
  const rows = doc.rows.filter((r) => finite(r.values[id]) && (!agents || agents.has(r.agent)));
  const total = !agents && finite(entry.total) ? entry.total : combine(rows.map((r) => r.values[id]!), mean);
  if (total === null) return null;
  const groupBy = card.groupBy ?? 'none';
  const breakdown =
    groupBy === 'agent'
      ? rowsOf(rows.map((r) => ({ label: r.agent, value: r.values[id]! })), mean, unit)
      : groupBy === 'extension'
        ? rowsOf(entry.sources.flatMap((s) => (finite(s.total) ? [{ label: s.label, value: s.total }] : [])), mean, unit)
        : undefined;
  return {
    id: card.metric,
    provenance: 'live',
    value: total,
    displayValue: formatReadoutValue(total, unit),
    ...(breakdown ? bounded(card, breakdown, unit) : {}),
    basisLabel: entry.sources.map((s) => s.label).join(', '),
  };
}

/**
 * Active agents, overall or by environment, from the agents list the telemetry holds: the serving deployments it lists,
 * the same rows Fleet map counts. Never a made-up split.
 */
function activeAgentsReading(card: ViewCardSpec, telemetry: ViewTelemetryState): ViewMetricReading {
  const base = telemetry.metrics.active_agents;
  const serving = telemetry.filteredRows.filter(isServingRow);
  const live: ViewMetricReading = { ...base, provenance: 'live', series: undefined };
  if ((card.groupBy ?? 'none') !== 'env') return live;
  const perEnv = new Map<string, Set<string>>();
  for (const row of serving) {
    if (!row.env) continue;
    const label = envLabelOf(envKeyOf(row.env));
    perEnv.set(label, (perEnv.get(label) ?? new Set()).add(row.agent));
  }
  return { ...live, ...bounded(card, rowsOf([...perEnv.entries()].map(([label, set]) => ({ label, value: set.size })), false, 'agents'), 'agents') };
}

/** The unit a module's figures are written in. */
const unitOf = (measure: string): FleetMetricUnit => customModuleMeasure(measure)?.unit ?? 'count';

/**
 * A module's reading from its section's sources, or null while they hold nothing for it (a pair outside the fit table,
 * a doc still loading, a hub that reports nothing for it): the module then shows no figure, never a preview.
 */
export function customModuleReading(card: ViewCardSpec, sources: CustomModuleSources): ViewMetricReading | null {
  const measure = customModuleMeasureOf(card);
  if (!customModuleFits(card, extensionMeasuresOf(sources.extensionMetrics))) return null;
  const agents = sources.agents ?? null;
  let reading: ViewMetricReading | null = null;
  if (measure.startsWith(EXTENSION_MEASURE_PREFIX)) {
    reading = sources.extensionMetrics ? extensionReading(card, measure, sources.extensionMetrics, agents) : null;
  } else if (measure === 'open_signals') {
    reading = sources.signals ? signalsReading(card, sources.signals, agents) : null;
  } else if (measure === 'active_agents') {
    reading = sources.telemetry && !sources.telemetry.loading ? activeAgentsReading(card, sources.telemetry) : null;
  } else if (DOC_MEASURES[measure]) {
    reading = sources.fleet ? fleetDocReading(card, measure, sources.fleet, agents) : null;
  }
  if (!reading) return null;
  const own = sources.sectionFigures?.[measure];
  const groupBy = (card.groupBy ?? 'none') as CustomModuleGroupBy;
  // A hub that reports no `by_model` still names each agent's model on its rows: Spend or Tokens by model then reads that
  // split (the fleet's, so only for a module that counts every agent), never an empty chart.
  const fleetSplit =
    groupBy === 'model' && !agents && sources.telemetry && (measure === 'spend' || measure === 'tokens') && (reading.breakdown?.length ?? 0) === 0
      ? fleetModelSplit(sources.telemetry, measure)
      : null;
  const ownRows = (groupBy !== 'none' ? sources.sectionBreakdowns?.[sectionBreakdownKey(measure, groupBy)] : undefined) ?? fleetSplit ?? undefined;
  return {
    ...reading,
    ...(own ? { displayValue: own } : {}),
    ...(ownRows && ownRows.length > 0 ? bounded(card, ownRows, unitOf(measure)) : {}),
  };
}

/** A section's catalog keys and the data point each names, so a module reuses the section's figure. */
const SECTION_KEY_MEASURES: Readonly<Record<string, string>> = {
  spend: 'spend',
  tokens: 'tokens',
  requests: 'requests',
  errors: 'error_rate',
  turn_error_rate: 'error_rate',
  latency: 'latency_p95',
  request_latency: 'latency_p95',
  'pass-rate': 'pass_rate',
  eval_coverage: 'eval_coverage',
  active: 'active_agents',
};

/** A section's own figures per data point, from its cards (a figure the section could not read is left out). */
export function sectionFiguresOf(entries: readonly { key: string; status: Pick<Status, 'value' | 'unit'> }[]): Partial<Record<string, string>> {
  const out: Partial<Record<string, string>> = {};
  for (const e of entries) {
    const measure = SECTION_KEY_MEASURES[e.key];
    if (!measure || out[measure] || !/\d/.test(e.status.value)) continue;
    out[measure] = e.status.unit ? `${e.status.value} ${e.status.unit}` : e.status.value;
  }
  return out;
}

// ── The face in a status grid ───────────────────────────────────────────────────────────────────────────────────

/** A module's rows in a Key metrics card's footer: the card's own anatomy, up to three. */
const FOOTER_ROWS = 3;
/** A Bar module's column bars: as many as the section's own bar cards draw (Cost & usage's Spend, top 8). */
const FOOTER_BARS = 8;

/**
 * A module as a card of a status grid (Key metrics, a Manager section's stats): its title, its figure, and its chart in
 * the card's own parts (a Line as the footer line, a Bar as the footer's column bars, a Table as the footer list), or in `body`
 * for a Donut (the host draws it from the board widget). The hover card states the reading's basis.
 */
export function customModuleStatus(card: ViewCardSpec, title: string, reading: ViewMetricReading | null, body?: ReactNode): Status {
  const id = `custom-${card.id}`;
  if (!reading) return { id, title, value: formatReadoutValue(null, 'count') };
  const hover = reading.basisLabel ? provenanceHoverOf({ basis: reading.basisLabel }) : undefined;
  const base: Status = { id, title, value: reading.displayValue, ...(hover ? { hover } : {}) };
  const items = reading.breakdown ?? [];
  if (card.kind === 'time_series' && reading.series && reading.series.length > 1) {
    return {
      ...base,
      footerChart: {
        label: title,
        kind: 'line',
        points: reading.series.map((p) => ({ label: p.label, value: p.value })),
        caption: reading.basisLabel,
        lead: 'last',
      },
    };
  }
  // A Bar is the card's column bars (`footerChart`, the chart Cost & usage's own Spend card draws), never the footer rows:
  // the shipped text footer style draws rows with no bars, so a Bar read as a Table.
  if (card.kind === 'bar_breakdown' && items.length > 0) {
    const bars = items.slice(0, FOOTER_BARS);
    const pointOf = (i: TelemetryBreakdownItem) => restTextOf({ counts: [i.label, i.displayValue] });
    return {
      ...base,
      footerChart: {
        label: title,
        kind: 'bars',
        points: bars.map((i) => ({
          label: i.label,
          value: Math.max(0, i.value),
          tip: pointOf(i),
          ...(card.groupBy === 'agent' ? { to: { route: ROUTES.DEV_TOOLS_ADK_AGENT_OVERVIEW, query: { app: i.label } } } : {}),
        })),
        caption: pointOf(bars[0]),
        lead: 'max',
      },
    };
  }
  if (card.kind === 'table' && items.length > 0) {
    const rows: StatusFooterRow[] = items.slice(0, FOOTER_ROWS).map((i) => ({
      label: i.label,
      value: i.displayValue,
      ...(card.groupBy === 'agent' ? { agent: i.label } : {}),
    }));
    return { ...base, footer: { label: title, rows, kind: 'list' } };
  }
  if (card.kind === 'donut_share' && body) return { ...base, body };
  return base;
}
