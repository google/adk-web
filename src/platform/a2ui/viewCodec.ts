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

import type { FleetMetricsRange } from '../../hub/index.ts';
import { DEFAULT_VIEW_SCOPE, VIEW_METRIC_META_BY_ID } from '../views/builtinViews.ts';
import type {
  A2uiOperationalSectionComponent,
  OperationalSectionType,
  ViewCardSort,
  ViewCardSpec,
  ViewCardWidth,
  ViewCategory,
  ViewMetricId,
  ViewScope,
  ViewSectionSpec,
  ViewSpec,
} from '../views/viewTypes.ts';
import { a2uiComponentToCardKind, cardKindToA2uiComponent } from './catalog.ts';
import {
  ACC_A2UI_CATALOG_ID,
  SUPPORTED_A2UI_CATALOG_IDS,
  isValidDataSourceId,
  type AccA2uiComponentType,
  type A2uiComponentNode,
  type A2uiCreateSurfaceMessage,
  type DataSourceId,
} from './types.ts';

const VALID_RANGES = new Set<FleetMetricsRange>(['1h', '6h', '1d', '7d', '30d']);
const VALID_WIDTHS = new Set<ViewCardWidth>(['third', 'half', 'full']);
const VALID_OP_SECTIONS = new Set<OperationalSectionType>([
  'key_metrics',
  'agents_table',
  'fleet_map',
  'inventory',
  'cost',
  'issues',
  'governance',
]);
const VALID_COMPONENT_TYPES = new Set<AccA2uiComponentType>([
  'Board',
  'Section',
  'Scorecard',
  'LineChart',
  'BarChart',
  'DonutChart',
  'DataTable',
  'Meter',
  'KeyValue',
  'Timeline',
  'Notice',
  'Connections',
  'OperationalModule',
]);

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const VALID_A2UI_OP_BLOCKS = new Set<A2uiOperationalSectionComponent>([
  'Meter',
  'KeyValue',
  'Timeline',
  'Notice',
  'Connections',
]);

/** Converts an ACC `ViewSpec` into an A2UI v1.0 `createSurface` message. */
export function viewSpecToA2uiSurface(view: ViewSpec): A2uiCreateSurfaceMessage {
  const sectionIds: string[] = [];
  const components: A2uiComponentNode[] = [];
  const initialData: Record<string, unknown> = {};

  for (const section of view.sections) {
    sectionIds.push(section.id);

    if (section.type === 'a2ui_block') {
      if (section.data) {
        initialData[section.id] = section.data;
      }
      const hasBinding = Boolean(section.source && section.measure);
      components.push({
        id: section.id,
        component: section.component,
        ...(section.title ? { title: section.title } : {}),
        data: { '@path': `/data/${section.id}` },
        ...(hasBinding
          ? {
              binding: {
                '@call': 'acc.query',
                args: {
                  source: section.source!,
                  measure: section.measure!,
                  ...(section.groupBy !== undefined ? { groupBy: section.groupBy } : {}),
                  ...(section.limit !== undefined ? { limit: section.limit } : {}),
                  scope: { '@path': '/scope' },
                },
              },
            }
          : {}),
        ...(typeof section.max === 'number' && Number.isFinite(section.max) && section.max > 0
          ? { '@metadata': { max: section.max } }
          : {}),
      });
      continue;
    }

    if (section.type === 'board') {
      const cardIds = section.cards.map((card) => card.id);
      components.push({
        id: section.id,
        component: 'Board',
        title: section.title,
        children: cardIds,
      });

      for (const card of section.cards) {
        const component = cardKindToA2uiComponent(card.kind);
        if (card.kind === 'notice') {
          initialData[card.id] = {
            kind: 'notice',
            tone: card.noticeTone ?? 'neutral',
            text: card.noticeText ?? '',
          };
          components.push({
            id: card.id,
            component,
            ...(card.title ? { title: card.title } : {}),
            width: card.width,
            data: { '@path': `/data/${card.id}` },
          });
          continue;
        }
        const source: DataSourceId = card.source ?? 'fleet_metrics';
        const measure = card.measure ?? card.metric;
        const meta: Record<string, unknown> = {};
        if (card.metric !== measure) {
          meta.metric = card.metric;
        }
        if (typeof card.max === 'number' && Number.isFinite(card.max) && card.max > 0) {
          meta.max = card.max;
        }
        components.push({
          id: card.id,
          component,
          ...(card.title ? { title: card.title } : {}),
          width: card.width,
          data: { '@path': `/data/${card.id}` },
          binding: {
            '@call': 'acc.query',
            args: {
              source,
              measure,
              ...(card.groupBy !== undefined ? { groupBy: card.groupBy } : {}),
              ...(card.limit !== undefined ? { limit: card.limit } : {}),
              ...(card.sort !== undefined ? { sort: card.sort } : {}),
              scope: { '@path': '/scope' },
            },
          },
          ...(Object.keys(meta).length > 0 ? { '@metadata': meta } : {}),
        });
      }
      continue;
    }

    if (section.type === 'extension_module') {
      components.push({
        id: section.id,
        component: 'OperationalModule',
        moduleType: 'extension_module',
        extensionId: section.extensionId,
        ...(section.title ? { title: section.title } : {}),
      });
      continue;
    }

    components.push({
      id: section.id,
      component: 'OperationalModule',
      moduleType: section.type,
      ...(section.title ? { title: section.title } : {}),
    });
  }

  const rootMeta: Record<string, unknown> = {
    viewId: view.id,
    description: view.description,
    category: view.category,
  };
  if (view.builtin !== undefined) {
    rootMeta.builtin = view.builtin;
  }

  const rootNode: A2uiComponentNode = {
    id: 'root',
    component: 'Section',
    title: view.name,
    children: sectionIds,
    '@metadata': rootMeta,
  };

  return {
    createSurface: {
      surfaceId: `view:${view.id}`,
      catalogId: ACC_A2UI_CATALOG_ID,
      components: [rootNode, ...components],
      dataModel: {
        scope: {
          agents: [...view.scope.agents],
          env: view.scope.env,
          range: view.scope.range,
        },
        data: initialData,
      },
    },
  };
}

function readScope(dataModel: Readonly<Record<string, unknown>> | undefined, fallback?: ViewScope): ViewScope {
  const base = fallback ?? DEFAULT_VIEW_SCOPE;
  const raw = dataModel?.scope;
  if (!isPlainRecord(raw)) {
    return base;
  }
  const agents = Array.isArray(raw.agents)
    ? raw.agents.map((a) => String(a).trim()).filter(Boolean)
    : [...base.agents];
  const env = typeof raw.env === 'string' && raw.env.trim() ? raw.env.trim() : base.env;
  const rangeCandidate = typeof raw.range === 'string' ? raw.range.trim() : base.range;
  const range: FleetMetricsRange = VALID_RANGES.has(rangeCandidate as FleetMetricsRange)
    ? (rangeCandidate as FleetMetricsRange)
    : base.range;
  return { agents, env, range };
}

function resolveMetricId(candidate: unknown): ViewMetricId {
  if (typeof candidate === 'string' && candidate in VIEW_METRIC_META_BY_ID) {
    return candidate as ViewMetricId;
  }
  return 'spend';
}

function nodeToCardSpec(
  node: A2uiComponentNode,
  dataModel?: Readonly<Record<string, unknown>>,
): ViewCardSpec | null {
  const kind = a2uiComponentToCardKind(node.component);
  if (!kind) {
    return null;
  }

  const args = node.binding?.args;
  const meta = isPlainRecord(node['@metadata']) ? node['@metadata'] : undefined;
  const measure = typeof args?.measure === 'string' && args.measure.trim() ? args.measure.trim() : undefined;
  const metric = resolveMetricId(meta?.metric ?? measure);
  const source =
    typeof args?.source === 'string' && isValidDataSourceId(args.source.trim())
      ? (args.source.trim() as DataSourceId)
      : undefined;
  const width: ViewCardWidth =
    node.width && VALID_WIDTHS.has(node.width) ? node.width : 'third';
  const groupBy =
    typeof args?.groupBy === 'string' && args.groupBy.trim() ? args.groupBy.trim() : undefined;
  const limit =
    typeof args?.limit === 'number' && Number.isFinite(args.limit) && args.limit >= 1
      ? Math.floor(args.limit)
      : undefined;
  const sort: ViewCardSort | undefined =
    args?.sort === 'asc' || args?.sort === 'desc' ? args.sort : undefined;
  const max =
    typeof meta?.max === 'number' && Number.isFinite(meta.max) && meta.max > 0
      ? meta.max
      : undefined;
  const title = typeof node.title === 'string' && node.title.trim() ? node.title.trim() : undefined;

  const dataMap = isPlainRecord(dataModel?.data) ? dataModel.data : undefined;
  const rawCardData = dataMap?.[node.id];
  const cardData = isPlainRecord(rawCardData) ? rawCardData : undefined;
  const toneRaw = cardData?.tone;
  const noticeTone =
    toneRaw === 'neutral' || toneRaw === 'positive' || toneRaw === 'warning' || toneRaw === 'error'
      ? toneRaw
      : undefined;
  const noticeText = typeof cardData?.text === 'string' ? cardData.text : undefined;

  return {
    id: node.id,
    kind,
    ...(source ? { source } : {}),
    ...(measure ? { measure } : {}),
    metric,
    ...(groupBy ? { groupBy: groupBy as ViewCardSpec['groupBy'] } : {}),
    ...(limit !== undefined ? { limit } : {}),
    ...(sort ? { sort } : {}),
    ...(max !== undefined ? { max } : {}),
    ...(noticeTone ? { noticeTone } : {}),
    ...(noticeText !== undefined ? { noticeText } : {}),
    ...(title ? { title } : {}),
    width,
  };
}

/** Reconstructs an ACC `ViewSpec` from an A2UI v1.0 `createSurface` message. */
export function a2uiSurfaceToViewSpec(
  surface: A2uiCreateSurfaceMessage,
  fallback: Partial<ViewSpec> & { id: string },
): ViewSpec {
  const { surfaceId, components = [], dataModel } = surface.createSurface;
  const byId = new Map<string, A2uiComponentNode>();
  for (const node of components) {
    byId.set(node.id, node);
  }

  const root = byId.get('root');
  const rootMeta = root && isPlainRecord(root['@metadata']) ? root['@metadata'] : undefined;

  const idFromSurface = surfaceId.startsWith('view:') ? surfaceId.slice(5) : '';
  const id =
    (typeof rootMeta?.viewId === 'string' && rootMeta.viewId.trim()) ||
    idFromSurface ||
    fallback.id;

  const name =
    (root && typeof root.title === 'string' && root.title.trim()) ||
    fallback.name ||
    id;

  const description =
    (typeof rootMeta?.description === 'string' ? rootMeta.description : undefined) ??
    fallback.description ??
    '';

  const categoryRaw = rootMeta?.category;
  const category: ViewCategory =
    categoryRaw === 'default' || categoryRaw === 'analytical' || categoryRaw === 'custom'
      ? categoryRaw
      : (fallback.category ?? 'custom');

  const builtin =
    typeof rootMeta?.builtin === 'boolean' ? rootMeta.builtin : fallback.builtin;

  const scope = readScope(dataModel, fallback.scope);

  const sectionNodes: A2uiComponentNode[] = root?.children
    ? root.children.map((childId) => byId.get(childId)).filter((n): n is A2uiComponentNode => Boolean(n))
    : components.filter((n) => n.id !== 'root' && (n.component === 'Board' || n.component === 'OperationalModule'));

  const sections: ViewSectionSpec[] = [];
  for (const node of sectionNodes) {
    if (node.component === 'Board') {
      const cards: ViewCardSpec[] = [];
      for (const cardId of node.children ?? []) {
        const cardNode = byId.get(cardId);
        if (!cardNode) continue;
        const cardSpec = nodeToCardSpec(cardNode, dataModel);
        if (cardSpec) {
          cards.push(cardSpec);
        }
      }
      sections.push({
        id: node.id,
        type: 'board',
        title: typeof node.title === 'string' && node.title.trim() ? node.title.trim() : 'Board',
        cards,
      });
      continue;
    }

    if (node.component === 'OperationalModule') {
      const title = typeof node.title === 'string' && node.title.trim() ? node.title.trim() : undefined;
      if (node.moduleType === 'extension_module' && node.extensionId) {
        sections.push({
          id: node.id,
          type: 'extension_module',
          extensionId: node.extensionId,
          ...(title ? { title } : {}),
        });
        continue;
      }
      if (node.moduleType && VALID_OP_SECTIONS.has(node.moduleType as OperationalSectionType)) {
        sections.push({
          id: node.id,
          type: node.moduleType as OperationalSectionType,
          ...(title ? { title } : {}),
        });
      }
      continue;
    }

    if (VALID_A2UI_OP_BLOCKS.has(node.component as A2uiOperationalSectionComponent)) {
      const dataMap = isPlainRecord(dataModel?.data) ? dataModel.data : undefined;
      const inlineBlockData =
        dataMap && isPlainRecord(dataMap[node.id])
          ? (dataMap[node.id] as Readonly<Record<string, unknown>>)
          : isPlainRecord(node.data) && !('@path' in node.data)
            ? (node.data as Readonly<Record<string, unknown>>)
            : undefined;
      const title = typeof node.title === 'string' && node.title.trim() ? node.title.trim() : undefined;
      const args = node.binding?.args;
      const source =
        typeof args?.source === 'string' && isValidDataSourceId(args.source.trim())
          ? (args.source.trim() as DataSourceId)
          : undefined;
      const measure = typeof args?.measure === 'string' && args.measure.trim() ? args.measure.trim() : undefined;
      const groupBy =
        typeof args?.groupBy === 'string' && args.groupBy.trim() && args.groupBy.trim() !== 'none'
          ? (args.groupBy.trim() as ViewCardSpec['groupBy'])
          : undefined;
      const limit =
        typeof args?.limit === 'number' && Number.isFinite(args.limit) && args.limit >= 1
          ? Math.floor(args.limit)
          : undefined;
      const nodeMeta = isPlainRecord(node['@metadata']) ? node['@metadata'] : undefined;
      const max =
        typeof nodeMeta?.max === 'number' && Number.isFinite(nodeMeta.max) && nodeMeta.max > 0
          ? nodeMeta.max
          : undefined;
      sections.push({
        id: node.id,
        type: 'a2ui_block',
        component: node.component as A2uiOperationalSectionComponent,
        ...(title ? { title } : {}),
        ...(source ? { source } : {}),
        ...(measure ? { measure } : {}),
        ...(groupBy ? { groupBy } : {}),
        ...(limit !== undefined ? { limit } : {}),
        ...(max !== undefined ? { max } : {}),
        ...(inlineBlockData ? { data: inlineBlockData } : {}),
      });
    }
  }

  return {
    id,
    name,
    description,
    category,
    ...(builtin !== undefined ? { builtin } : {}),
    scope,
    sections,
  };
}

/** Formats an A2UI `createSurface` message as 2-space indented JSON. */
export function serializeSurfaceA2uiJson(surface: A2uiCreateSurfaceMessage): string {
  return JSON.stringify(surface, null, 2);
}

/** Parses and validates raw A2UI v1.0 JSON into a `createSurface` message. */
export function parseSurfaceA2uiJson(
  raw: string,
): { ok: true; surface: A2uiCreateSurfaceMessage } | { ok: false; error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Invalid JSON.',
    };
  }

  if (!isPlainRecord(parsed) || !isPlainRecord(parsed.createSurface)) {
    return { ok: false, error: 'Root object must contain a "createSurface" object.' };
  }

  const cs = parsed.createSurface;
  if (typeof cs.surfaceId !== 'string' || !cs.surfaceId.trim()) {
    return { ok: false, error: 'Missing or invalid "createSurface.surfaceId".' };
  }
  if (typeof cs.catalogId !== 'string' || !cs.catalogId.trim()) {
    return { ok: false, error: 'Missing or invalid "createSurface.catalogId".' };
  }
  if (!(SUPPORTED_A2UI_CATALOG_IDS as readonly string[]).includes(cs.catalogId)) {
    return { ok: false, error: `Unsupported "createSurface.catalogId": "${cs.catalogId}".` };
  }
  if (!Array.isArray(cs.components)) {
    return { ok: false, error: 'Missing or invalid "createSurface.components" array.' };
  }

  for (let i = 0; i < cs.components.length; i++) {
    const node = cs.components[i];
    if (!isPlainRecord(node)) {
      return { ok: false, error: `Component at index ${i} must be an object.` };
    }
    if (typeof node.id !== 'string' || !node.id.trim()) {
      return { ok: false, error: `Component at index ${i} must have a non-empty string "id".` };
    }
    if (typeof node.component !== 'string' || !VALID_COMPONENT_TYPES.has(node.component as AccA2uiComponentType)) {
      return { ok: false, error: `Component "${node.id}" has unknown component type "${String(node.component)}".` };
    }
    if (node.children !== undefined && (!Array.isArray(node.children) || node.children.some((c) => typeof c !== 'string'))) {
      return { ok: false, error: `Component "${node.id}" has invalid "children" array.` };
    }
  }

  if (cs.dataModel !== undefined && !isPlainRecord(cs.dataModel)) {
    return { ok: false, error: '"createSurface.dataModel" must be an object when provided.' };
  }

  return {
    ok: true,
    surface: parsed as unknown as A2uiCreateSurfaceMessage,
  };
}
