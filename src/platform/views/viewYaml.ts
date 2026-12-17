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

import { parse, stringify, YAMLParseError } from 'yaml';
import type { FleetMetricsRange } from '../../hub/index.ts';
import { accAddSectionYamlPairError, accCustomModuleYamlUnreported, ACC_ADD_SECTION_YAML_NO_TYPE } from '../../copy.ts';
import { hasMaterialSymbol } from '../../styles/materialSymbolsSubset.ts';
import { DEFAULT_VIEW_SCOPE, VIEW_METRIC_CATALOG, VIEW_METRIC_META_BY_ID } from './builtinViews.ts';
import { CUSTOM_MODULE_MEASURES, customModuleKinds, customModuleMeasure, customModuleMeasureOf, customModuleReadFields } from './customModules.ts';
import type {
  A2uiOperationalSectionComponent,
  CustomSectionSource,
  OperationalSectionType,
  ViewCardKind,
  ViewCardSort,
  ViewCardSpec,
  ViewCardWidth,
  ViewMetricId,
  ViewSectionSpec,
  ViewSpec,
} from './viewTypes.ts';
import {
  isValidDataSourceId,
  isValidDimensionId,
  type DataSourceId,
} from '../a2ui/types.ts';

const VALID_RANGES = new Set<FleetMetricsRange>(['1h', '6h', '1d', '7d', '30d']);
const VALID_KINDS = new Set<ViewCardKind>([
  'kpi',
  'bar_breakdown',
  'donut_share',
  'time_series',
  'table',
  'meter',
  'key_value',
  'timeline',
  'notice',
  'connections',
]);
const VALID_GROUP_BY = new Set(['none', 'agent', 'model', 'env', 'category', 'stage', 'extension']);
const VALID_A2UI_COMPONENTS = new Set<A2uiOperationalSectionComponent>(['Meter', 'KeyValue', 'Timeline', 'Notice', 'Connections']);
const VALID_SORTS = new Set<ViewCardSort>(['desc', 'asc']);
const VALID_WIDTHS = new Set<ViewCardWidth>(['quarter', 'third', 'half', 'two-thirds', 'three-quarters', 'full']);
const VALID_CUSTOM_SOURCES = new Set<CustomSectionSource>([
  'fleet_metrics',
  'agents',
  'signals',
  'extension_metrics',
]);
const VALID_OP_SECTIONS = new Set<OperationalSectionType>([
  'key_metrics',
  'agents_table',
  'fleet_map',
  'inventory',
  'cost',
  'issues',
  'governance',
]);
const FLEET_HUB_EXTRA_MEASURES = new Set([
  'spend_mtd',
  'turns',
  'turn_error_rate',
  'turn_latency_p95',
  'active_deployments',
]);

/** Concise schema reference for coding agents generating ACC custom views. */
const VIEW_YAML_SCHEMA_DOC = [
  '# ACC View YAML Schema',
  '# Top-level keys:',
  '#   id: string (slug)',
  '#   name: string (required)',
  '#   description?: string',
  '#   icon?: string (Material Symbol name, default space_dashboard)',
  '#   scope?: { agents: string[], env: all | prod | staging | dev | local, range: 1h | 6h | 1d | 7d | 30d }',
  '#   sections: (required array)',
  '#     - { id, type: key_metrics | agents_table | fleet_map | inventory | cost | issues | governance, title? }',
  '#     - { id, type: extension_module, extensionId: string, title? }',
  '#     - { id, type: a2ui_block, component: Meter | KeyValue | Timeline | Notice | Connections, title?, source?, measure?, groupBy?, limit?, max? }',
  '#     - id: string',
  '#       type: board',
  '#       title: string',
  '#       cards: (may be [] for a blank section)',
  '#         - id: string',
  '#           kind: kpi | time_series | bar_breakdown | donut_share | table | meter | key_value | timeline | notice | connections',
  '#           source?: core.telemetry | core.signals | core.inventory | ext.<extension> | gcp.<service> | fleet_metrics | signals | agents',
  '#           measure?: string (required for non-fleet_metrics sources)',
  `#           metric?: ${VIEW_METRIC_CATALOG.map((m) => m.id).join(' | ')}`,
  '#           groupBy?: none | agent | model | env | category | stage | extension',
  '#           limit?: number (default 5 for breakdowns/tables)',
  '#           sort?: desc | asc',
  '#           width: quarter | third | half | two-thirds | three-quarters | full',
  '#           rowSpan?: 1 | 2',
  '#           title?: string',
].join('\n');

/** Builds a copy-paste prompt and starter YAML spec for coding agents (Gemini CLI, Claude Code). */
export function buildCodingAgentPrompt(starter: ViewSpec): string {
  return [
    'Generate an Agent Command Center (ACC) custom view YAML definition following this schema.',
    'Return valid YAML only so I can save it to ~/.config/agents-cli/views/<name>.yaml or paste/upload it into ACC.',
    '',
    VIEW_YAML_SCHEMA_DOC,
    '',
    '# Starting reference view:',
    serializeViewYaml(starter).trimEnd(),
  ].join('\n');
}

function toPlainSection(section: ViewSectionSpec): Record<string, unknown> {
  if (section.type === 'board') {
    return {
      id: section.id,
      type: section.type,
      title: section.title,
      ...(section.reported ? { reported: true } : {}),
      ...(section.sources && section.sources.length > 0 ? { sources: [...section.sources] } : {}),
      cards: section.cards.map((card) => ({
        id: card.id,
        kind: card.kind,
        ...(card.source && card.source !== 'fleet_metrics' ? { source: card.source } : {}),
        ...(card.measure &&
        (card.measure !== card.metric || (card.source && card.source !== 'fleet_metrics'))
          ? { measure: card.measure }
          : {}),
        ...(card.kind !== 'notice' ? { metric: card.metric } : {}),
        ...(card.groupBy && card.groupBy !== 'none' ? { groupBy: card.groupBy } : {}),
        ...(typeof card.limit === 'number' && Number.isFinite(card.limit) && card.limit >= 1
          ? { limit: Math.floor(card.limit) }
          : {}),
        ...(card.sort ? { sort: card.sort } : {}),
        ...(typeof card.max === 'number' && Number.isFinite(card.max) && card.max > 0 ? { max: card.max } : {}),
        ...(card.noticeTone ? { noticeTone: card.noticeTone } : {}),
        ...(card.noticeText ? { noticeText: card.noticeText } : {}),
        width: card.width,
        ...(card.rowSpan === 2 ? { rowSpan: 2 } : {}),
        ...(card.title ? { title: card.title } : {}),
      })),
    };
  }
  if (section.type === 'a2ui_block') {
    return {
      id: section.id,
      type: section.type,
      component: section.component,
      ...(section.title ? { title: section.title } : {}),
      ...(section.source ? { source: section.source } : {}),
      ...(section.measure ? { measure: section.measure } : {}),
      ...(section.groupBy && section.groupBy !== 'none' ? { groupBy: section.groupBy } : {}),
      ...(typeof section.limit === 'number' && Number.isFinite(section.limit) && section.limit >= 1
        ? { limit: Math.floor(section.limit) }
        : {}),
      ...(typeof section.max === 'number' && Number.isFinite(section.max) && section.max > 0
        ? { max: section.max }
        : {}),
      ...(section.data ? { data: section.data } : {}),
    };
  }
  if (section.type === 'extension_module') {
    return {
      id: section.id,
      type: section.type,
      extensionId: section.extensionId,
      ...(section.title ? { title: section.title } : {}),
    };
  }
  return {
    id: section.id,
    type: section.type,
    ...(section.title ? { title: section.title } : {}),
    ...(section.flavor ? { flavor: section.flavor } : {}),
  };
}

/** Serializes a ViewSpec into clean, standard YAML via the `yaml` package. */
export function serializeViewYaml(view: ViewSpec): string {
  const payload: Record<string, unknown> = {
    id: view.id,
    name: view.name,
  };
  if (view.description) {
    payload.description = view.description;
  }
  if (view.icon) {
    payload.icon = view.icon;
  }
  payload.scope = {
    agents: [...view.scope.agents],
    env: view.scope.env,
    range: view.scope.range,
  };
  payload.sections = view.sections.map(toPlainSection);

  return stringify(payload, {
    lineWidth: 100,
    defaultStringType: 'PLAIN',
    defaultKeyType: 'PLAIN',
  });
}

interface ParseSectionOptions {
  /** The id of a section that names none (`sec-<n>` in a view). */
  readonly fallbackId?: string;
  /**
   * A section document (the add slot's YAML dialog): each board card names a data point of the custom-module fit
   * table, in the leaf's own words (`metric: open_signals`), and its chart kind must fit the data point and breakdown
   * (`customModuleKinds`). Only pairs a hub doc reports pass, the leaf's vocabulary (UI review 13, code review #6).
   */
  readonly strictPairs?: boolean;
}

/** The data points a section document may name: the fit table's fixed rows, then any `extension_metrics.<id>`. */
const YAML_DATA_POINTS = [...CUSTOM_MODULE_MEASURES.map((m) => m.id), 'extension_metrics.<id>'];

/**
 * A section document's card read as a custom module: its data point (`metric`, or `source` and `measure`), the fields a
 * card reads it by, or why it cannot be one. The fit is the custom-module table, never a copy of it.
 */
function strictCardFields(
  kind: ViewCardKind,
  fields: { source?: DataSourceId; measure: string; metric: string; groupBy?: string },
  secId: string,
): { fields: Pick<ViewCardSpec, 'source' | 'measure' | 'metric'> } | { error: string } {
  const named = fields.source === 'signals' || fields.source === 'extension_metrics'
    ? customModuleMeasureOf({ source: fields.source, measure: fields.measure, metric: 'spend' })
    : fields.metric;
  if (!customModuleMeasure(named)) return { error: accCustomModuleYamlUnreported(named, secId, YAML_DATA_POINTS) };
  const by = fields.groupBy ?? 'none';
  const allowed = customModuleKinds(named, by);
  if (!allowed.includes(kind)) return { error: accAddSectionYamlPairError(kind, named, by, secId, allowed) };
  return { fields: customModuleReadFields(named) };
}

/**
 * One section entry of a view document, or of a section document (`parseSectionYaml`): an operational section, an
 * extension module, an A2UI block or a board with its cards. Errors go into `errors`; null when the entry is unusable.
 */
function parseSectionEntry(
  entry: unknown,
  sIdx: number,
  errors: string[],
  options: ParseSectionOptions = {},
): ViewSectionSpec | null {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
    errors.push(`Section #${sIdx + 1} must be an object.`);
    return null;
  }
  const sec = entry as Record<string, unknown>;
  const type = typeof sec.type === 'string' ? sec.type.trim() : '';
  const secId = typeof sec.id === 'string' && sec.id.trim() ? sec.id.trim() : (options.fallbackId ?? `sec-${sIdx + 1}`);
  const title = typeof sec.title === 'string' ? sec.title.trim() : undefined;
  if (type === 'board') {
    // A section document's board, or a view's board that says `reported: true`, takes only reported pairs (code review #6).
    const strictPairs = options.strictPairs === true || sec.reported === true;
    const cards: ViewCardSpec[] = [];
    if (!Array.isArray(sec.cards)) {
      errors.push(`Board "${secId}" must define a "cards" list.`);
    } else {
      sec.cards.forEach((cRaw, cIdx) => {
        if (!cRaw || typeof cRaw !== 'object' || Array.isArray(cRaw)) {
          errors.push(`Card #${cIdx + 1} in "${secId}" must be an object.`);
          return;
        }
        const c = cRaw as Record<string, unknown>;
        const kind = typeof c.kind === 'string' ? c.kind.trim() : '';
        const sourceRaw = typeof c.source === 'string' ? c.source.trim() : '';
        if (sourceRaw && !isValidDataSourceId(sourceRaw)) {
          errors.push(`Invalid card source "${sourceRaw}" in "${secId}".`);
          return;
        }
        const source = sourceRaw ? (sourceRaw as DataSourceId) : undefined;
        const measureRaw = typeof c.measure === 'string' ? c.measure.trim() : '';
        const metric = typeof c.metric === 'string' ? c.metric.trim() : '';
        const width = typeof c.width === 'string' ? c.width.trim() : 'third';
        const groupByRaw = c.groupBy ?? c.group_by;
        const groupBy =
          typeof groupByRaw === 'string' && groupByRaw.trim() ? groupByRaw.trim() : undefined;
        const sortRaw = typeof c.sort === 'string' ? c.sort.trim() : undefined;
        const limitRaw = c.limit;
        const limit =
          typeof limitRaw === 'number' && Number.isFinite(limitRaw) && limitRaw >= 1
            ? Math.floor(limitRaw)
            : undefined;

        if (!VALID_KINDS.has(kind as ViewCardKind)) {
          errors.push(`Unknown card kind "${kind}" in "${secId}".`);
          return;
        }
        const externalSource =
          kind === 'notice' ||
          Boolean(source && source !== 'fleet_metrics' && source !== 'core.telemetry');
        const fleetCandidate = metric || measureRaw;
        const isExtraFleetMeasure = FLEET_HUB_EXTRA_MEASURES.has(fleetCandidate);
        const normalizedFleetCandidate =
          fleetCandidate === 'active_deployments' ? 'active_agents' : fleetCandidate;
        const resolvedMetric =
          normalizedFleetCandidate in VIEW_METRIC_META_BY_ID
            ? (normalizedFleetCandidate as ViewMetricId)
            : 'spend';
        if (
          !strictPairs &&
          !externalSource &&
          !(normalizedFleetCandidate in VIEW_METRIC_META_BY_ID) &&
          !isExtraFleetMeasure
        ) {
          errors.push(`Unknown metric "${fleetCandidate}" in "${secId}".`);
          return;
        }
        if (!VALID_WIDTHS.has(width as ViewCardWidth)) {
          errors.push(`Unknown card width "${width}" in "${secId}".`);
          return;
        }
        const rowSpanRaw = c.rowSpan !== undefined ? c.rowSpan : c.row_span;
        let rowSpan: 2 | undefined;
        if (rowSpanRaw !== undefined) {
          if (rowSpanRaw === 1 || rowSpanRaw === 2) {
            rowSpan = rowSpanRaw === 2 ? 2 : undefined;
          } else {
            errors.push(`Invalid card rowSpan "${String(rowSpanRaw)}" in "${secId}". Use 1 or 2.`);
            return;
          }
        }
        const validGroupBy =
          groupBy === undefined ||
          VALID_GROUP_BY.has(groupBy) ||
          (externalSource && isValidDimensionId(groupBy));
        if (!validGroupBy) {
          errors.push(`Unknown card groupBy "${groupBy}" in "${secId}".`);
          return;
        }
        if (sortRaw !== undefined && !VALID_SORTS.has(sortRaw as ViewCardSort)) {
          errors.push(`Unknown card sort "${sortRaw}" in "${secId}".`);
          return;
        }
        if (limitRaw !== undefined && limit === undefined) {
          errors.push(`Invalid card limit "${String(limitRaw)}" in "${secId}".`);
          return;
        }
        let read: Pick<ViewCardSpec, 'source' | 'measure' | 'metric'> = {
          ...(source ? { source } : {}),
          ...(measureRaw ? { measure: measureRaw } : {}),
          metric: resolvedMetric,
        };
        if (strictPairs) {
          const strict = strictCardFields(kind as ViewCardKind, { source, measure: measureRaw, metric, groupBy }, secId);
          if ('error' in strict) {
            errors.push(strict.error);
            return;
          }
          read = strict.fields;
        }
        const max =
          typeof c.max === 'number' && Number.isFinite(c.max) && c.max > 0 ? c.max : undefined;
        const toneRaw = typeof c.noticeTone === 'string' ? c.noticeTone.trim() : '';
        const noticeTone =
          toneRaw === 'neutral' || toneRaw === 'positive' || toneRaw === 'warning' || toneRaw === 'error'
            ? toneRaw
            : undefined;
        const noticeText = typeof c.noticeText === 'string' ? c.noticeText : undefined;

        cards.push({
          id: typeof c.id === 'string' && c.id.trim() ? c.id.trim() : `${secId}-card-${cIdx + 1}`,
          kind: kind as ViewCardKind,
          ...read,
          ...(groupBy && groupBy !== 'none' ? { groupBy: groupBy as ViewCardSpec['groupBy'] } : {}),
          ...(limit !== undefined ? { limit } : {}),
          ...(sortRaw ? { sort: sortRaw as ViewCardSort } : {}),
          ...(max !== undefined ? { max } : {}),
          ...(noticeTone ? { noticeTone } : {}),
          ...(noticeText !== undefined ? { noticeText } : {}),
          width: width as ViewCardWidth,
          ...(rowSpan === 2 ? { rowSpan: 2 as const } : {}),
          ...(typeof c.title === 'string' && c.title.trim() ? { title: c.title.trim() } : {}),
        });
      });
    }
    const rawSources = Array.isArray(sec.sources)
      ? sec.sources
          .filter((s): s is string => typeof s === 'string')
          .map((s) => s.trim())
          .filter((s): s is CustomSectionSource => VALID_CUSTOM_SOURCES.has(s as CustomSectionSource))
      : [];
    const sources = rawSources.length > 0 ? [...new Set(rawSources)] : undefined;
    return {
      id: secId,
      type: 'board',
      title: title || 'Board',
      cards,
      ...(strictPairs ? { reported: true as const } : {}),
      ...(sources ? { sources } : {}),
    };
  } else if (type === 'a2ui_block') {
    const comp = typeof sec.component === 'string' ? sec.component.trim() : '';
    if (!VALID_A2UI_COMPONENTS.has(comp as A2uiOperationalSectionComponent)) {
      errors.push(`Section "${secId}" of type "a2ui_block" has unknown component "${comp}".`);
      return null;
    }
    const sourceRaw = typeof sec.source === 'string' ? sec.source.trim() : '';
    if (sourceRaw && !isValidDataSourceId(sourceRaw)) {
      errors.push(`Invalid section source "${sourceRaw}" in "${secId}".`);
      return null;
    }
    const source = sourceRaw ? (sourceRaw as DataSourceId) : undefined;
    const measure = typeof sec.measure === 'string' && sec.measure.trim() ? sec.measure.trim() : undefined;
    const groupByRaw = sec.groupBy ?? sec.group_by;
    const groupBy =
      typeof groupByRaw === 'string' && VALID_GROUP_BY.has(groupByRaw.trim()) && groupByRaw.trim() !== 'none'
        ? (groupByRaw.trim() as ViewCardSpec['groupBy'])
        : undefined;
    const limit =
      typeof sec.limit === 'number' && Number.isFinite(sec.limit) && sec.limit >= 1
        ? Math.floor(sec.limit)
        : undefined;
    const max =
      typeof sec.max === 'number' && Number.isFinite(sec.max) && sec.max > 0 ? sec.max : undefined;
    return {
      id: secId,
      type: 'a2ui_block',
      component: comp as A2uiOperationalSectionComponent,
      ...(title ? { title } : {}),
      ...(source ? { source } : {}),
      ...(measure ? { measure } : {}),
      ...(groupBy ? { groupBy } : {}),
      ...(limit !== undefined ? { limit } : {}),
      ...(max !== undefined ? { max } : {}),
      ...(sec.data && typeof sec.data === 'object' && !Array.isArray(sec.data)
        ? { data: sec.data as Readonly<Record<string, unknown>> }
        : {}),
    };
  } else if (type === 'extension_module') {
    const extRaw = sec.extensionId ?? sec.extension_id;
    const extensionId = typeof extRaw === 'string' ? extRaw.trim() : '';
    if (!extensionId) {
      errors.push(`Section "${secId}" of type "extension_module" requires "extensionId".`);
      return null;
    }
    return {
      id: secId,
      type: 'extension_module',
      extensionId,
      ...(title ? { title } : {}),
    };
  } else if (VALID_OP_SECTIONS.has(type as OperationalSectionType)) {
    // Key metrics names its body (`flavor`: the Builder or the Manager cards); any other value is dropped.
    const flavor = sec.flavor === 'builder' || sec.flavor === 'manager' ? sec.flavor : undefined;
    return {
      id: secId,
      type: type as OperationalSectionType,
      ...(title ? { title } : {}),
      ...(flavor ? { flavor } : {}),
    };
  }
  errors.push(`Unknown section type "${type}" in "${secId}".`);
  return null;
}

export type ParseViewYamlResult =
  | { readonly ok: true; readonly view: ViewSpec }
  | { readonly ok: false; readonly errors: readonly string[] };

/** Parses and validates full YAML (comments, multiline blocks, anchors, flow syntax) into a ViewSpec. */
export function parseViewYaml(source: string): ParseViewYamlResult {
  const trimmedSource = source.trim();
  if (!trimmedSource) {
    return { ok: false, errors: ['YAML document is empty.'] };
  }

  let raw: unknown;
  try {
    raw = parse(source);
  } catch (err) {
    if (err instanceof YAMLParseError) {
      return { ok: false, errors: [err.message] };
    }
    return { ok: false, errors: [err instanceof Error ? err.message : 'Invalid YAML syntax.'] };
  }

  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, errors: ['Root YAML value must be a mapping.'] };
  }

  const errors: string[] = [];
  const doc = raw as Record<string, unknown>;
  const name = typeof doc.name === 'string' ? doc.name.trim() : '';
  if (!name) errors.push('Missing required "name".');

  const idRaw = typeof doc.id === 'string' && doc.id.trim() ? doc.id.trim() : 'custom-view';
  const description = typeof doc.description === 'string' ? doc.description.trim() : '';
  let icon: string | undefined;
  if (doc.icon !== undefined) {
    const iconCandidate = typeof doc.icon === 'string' ? doc.icon.trim() : '';
    if (!iconCandidate || !hasMaterialSymbol(iconCandidate)) {
      errors.push(`Invalid "icon": "${String(doc.icon)}".`);
    } else {
      icon = iconCandidate;
    }
  }

  const scopeRaw =
    doc.scope && typeof doc.scope === 'object' && !Array.isArray(doc.scope)
      ? (doc.scope as Record<string, unknown>)
      : {};
  const agents = Array.isArray(scopeRaw.agents)
    ? scopeRaw.agents.map((a) => String(a).trim()).filter(Boolean)
    : [];
  const env = typeof scopeRaw.env === 'string' && scopeRaw.env.trim() ? scopeRaw.env.trim() : DEFAULT_VIEW_SCOPE.env;
  const rangeCandidate = typeof scopeRaw.range === 'string' ? scopeRaw.range.trim() : DEFAULT_VIEW_SCOPE.range;
  const range: FleetMetricsRange = VALID_RANGES.has(rangeCandidate as FleetMetricsRange)
    ? (rangeCandidate as FleetMetricsRange)
    : DEFAULT_VIEW_SCOPE.range;
  if (scopeRaw.range !== undefined && !VALID_RANGES.has(rangeCandidate as FleetMetricsRange)) {
    errors.push(`Invalid "scope.range": "${rangeCandidate}".`);
  }

  const sections: ViewSectionSpec[] = [];
  if (!Array.isArray(doc.sections)) {
    errors.push('Missing or invalid "sections" list.');
  } else {
    doc.sections.forEach((entry, sIdx) => {
      const section = parseSectionEntry(entry, sIdx, errors);
      if (section) sections.push(section);
    });
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    view: {
      id: idRaw,
      name,
      description,
      ...(icon ? { icon } : {}),
      category: 'custom',
      builtin: false,
      scope: { agents, env, range },
      sections,
    },
  };
}

export type ParseSectionYamlResult =
  | { readonly ok: true; readonly section: ViewSectionSpec }
  | { readonly ok: false; readonly errors: readonly string[] };

/**
 * Parses one section from YAML (the add slot's YAML dialog): a mapping in
 * the shape of one entry of a view's `sections`, so a YAML section can only be an existing type (operational,
 * extension module, A2UI block, board). A board card's chart kind must fit its data point and breakdown
 * (`customModuleKinds`). A section with no `id` takes its type as its id; the view makes it unique when it is added.
 */
export function parseSectionYaml(source: string): ParseSectionYamlResult {
  if (!source.trim()) return { ok: false, errors: ['YAML document is empty.'] };
  let raw: unknown;
  try {
    raw = parse(source);
  } catch (err) {
    if (err instanceof YAMLParseError) return { ok: false, errors: [err.message] };
    return { ok: false, errors: [err instanceof Error ? err.message : 'Invalid YAML syntax.'] };
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, errors: ['Root YAML value must be a mapping.'] };
  }
  const type = (raw as Record<string, unknown>).type;
  if (typeof type !== 'string' || !type.trim()) return { ok: false, errors: [ACC_ADD_SECTION_YAML_NO_TYPE] };
  const errors: string[] = [];
  const section = parseSectionEntry(raw, 0, errors, { fallbackId: type.trim(), strictPairs: true });
  if (errors.length > 0 || !section) return { ok: false, errors };
  return { ok: true, section };
}

/** Serializes one section as the YAML `parseSectionYaml` reads (the YAML dialog's starter). */
export function serializeSectionYaml(section: ViewSectionSpec): string {
  return stringify(toPlainSection(section), {
    lineWidth: 100,
    defaultStringType: 'PLAIN',
    defaultKeyType: 'PLAIN',
  });
}
