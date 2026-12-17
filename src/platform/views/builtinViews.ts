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

import {
  ACC_VIEW_BOARD_COST_DRIVERS_TITLE,
  ACC_VIEW_BOARD_ERRORS_TRENDS_TITLE,
  ACC_VIEW_BOARD_EVALS_COVERAGE_TITLE,
  ACC_VIEW_BOARD_KPIS_TITLE,
  ACC_VIEW_CARD_LOWEST_PASS_AGENTS,
  ACC_VIEW_CARD_TOP_FAILING_AGENTS,
  ACC_VIEW_CARD_TOP_SPEND_AGENTS,
  ACC_VIEW_BUILTIN_BUILDER_DESC,
  ACC_VIEW_BUILTIN_BUILDER_NAME,
  ACC_VIEW_BUILTIN_COST_DESC,
  ACC_VIEW_BUILTIN_COST_NAME,
  ACC_VIEW_BUILTIN_ERRORS_DESC,
  ACC_VIEW_BUILTIN_ERRORS_NAME,
  ACC_VIEW_BUILTIN_EVALS_DESC,
  ACC_VIEW_BUILTIN_EVALS_NAME,
  ACC_VIEW_BUILTIN_MANAGER_DESC,
  ACC_VIEW_BUILTIN_MANAGER_NAME,
  ACC_VIEW_METRIC_ACTIVE_AGENTS,
  ACC_VIEW_METRIC_ACTIVE_AGENTS_DESC,
  ACC_VIEW_METRIC_ERROR_RATE,
  ACC_VIEW_METRIC_ERROR_RATE_DESC,
  ACC_VIEW_METRIC_EVAL_COVERAGE,
  ACC_VIEW_METRIC_EVAL_COVERAGE_DESC,
  ACC_VIEW_METRIC_FAILED_REQUESTS,
  ACC_VIEW_METRIC_FAILED_REQUESTS_DESC,
  ACC_VIEW_METRIC_LATENCY_P95,
  ACC_VIEW_METRIC_LATENCY_P95_DESC,
  ACC_VIEW_METRIC_PASS_RATE,
  ACC_VIEW_METRIC_PASS_RATE_DESC,
  ACC_VIEW_METRIC_REQUESTS,
  ACC_VIEW_METRIC_REQUESTS_DESC,
  ACC_VIEW_METRIC_SPEND,
  ACC_VIEW_METRIC_SPEND_DESC,
  ACC_VIEW_METRIC_TOKENS,
  ACC_VIEW_METRIC_TOKENS_DESC,
  ACC_VIEW_SECTION_AGENTS_TABLE,
  ACC_VIEW_SECTION_AGENTS_TABLE_DESC,
  ACC_VIEW_SECTION_COST,
  ACC_VIEW_SECTION_COST_DESC,
  ACC_VIEW_SECTION_FLEET_MAP,
  ACC_VIEW_SECTION_FLEET_MAP_DESC,
  ACC_VIEW_SECTION_GOVERNANCE,
  ACC_VIEW_SECTION_GOVERNANCE_DESC,
  ACC_VIEW_SECTION_INVENTORY,
  ACC_VIEW_SECTION_INVENTORY_DESC,
  ACC_VIEW_SECTION_ISSUES,
  ACC_VIEW_SECTION_ISSUES_DESC,
  ACC_VIEW_SECTION_KEY_METRICS,
  ACC_VIEW_SECTION_KEY_METRICS_DESC,
} from '../../copy.ts';
import type {
  OperationalSectionType,
  SectionFlavor,
  ViewCardKind,
  ViewCardWidth,
  ViewGroupBy,
  ViewMetricId,
  ViewScope,
  ViewSectionSpec,
  ViewSpec,
} from './viewTypes.ts';

export const DEFAULT_VIEW_SCOPE: ViewScope = {
  agents: [],
  env: 'all',
  range: '7d',
};

type ViewMetricCategory = 'cost' | 'reliability' | 'quality';

export interface ViewMetricMeta {
  readonly id: ViewMetricId;
  readonly category: ViewMetricCategory;
  readonly label: string;
  readonly description: string;
  readonly supportedKinds: readonly ViewCardKind[];
  readonly defaultKind: ViewCardKind;
  readonly supportedGroupBy: readonly ViewGroupBy[];
  readonly defaultGroupBy: ViewGroupBy;
  readonly defaultWidth: ViewCardWidth;
  readonly provenance: 'live' | 'preview';
  readonly pickerHidden?: boolean;
}

export const VIEW_METRIC_CATALOG: readonly ViewMetricMeta[] = [
  {
    id: 'spend',
    category: 'cost',
    label: ACC_VIEW_METRIC_SPEND,
    description: ACC_VIEW_METRIC_SPEND_DESC,
    supportedKinds: ['kpi', 'time_series', 'bar_breakdown', 'donut_share', 'table'],
    defaultKind: 'kpi',
    supportedGroupBy: ['none', 'agent', 'model', 'env'],
    defaultGroupBy: 'none',
    defaultWidth: 'third',
    provenance: 'live',
  },
  {
    id: 'tokens',
    category: 'cost',
    label: ACC_VIEW_METRIC_TOKENS,
    description: ACC_VIEW_METRIC_TOKENS_DESC,
    supportedKinds: ['kpi', 'time_series', 'bar_breakdown', 'donut_share', 'table'],
    defaultKind: 'kpi',
    supportedGroupBy: ['none', 'agent', 'env'],
    defaultGroupBy: 'none',
    defaultWidth: 'third',
    provenance: 'live',
  },
  {
    id: 'requests',
    category: 'reliability',
    label: ACC_VIEW_METRIC_REQUESTS,
    description: ACC_VIEW_METRIC_REQUESTS_DESC,
    supportedKinds: ['kpi', 'time_series', 'bar_breakdown', 'donut_share', 'table'],
    defaultKind: 'kpi',
    supportedGroupBy: ['none', 'agent', 'env'],
    defaultGroupBy: 'none',
    defaultWidth: 'third',
    provenance: 'live',
  },
  {
    id: 'error_rate',
    category: 'reliability',
    label: ACC_VIEW_METRIC_ERROR_RATE,
    description: ACC_VIEW_METRIC_ERROR_RATE_DESC,
    supportedKinds: ['kpi', 'time_series', 'bar_breakdown', 'table'],
    defaultKind: 'kpi',
    supportedGroupBy: ['none', 'agent', 'env'],
    defaultGroupBy: 'none',
    defaultWidth: 'third',
    provenance: 'live',
  },
  {
    id: 'failed_requests',
    category: 'reliability',
    label: ACC_VIEW_METRIC_FAILED_REQUESTS,
    description: ACC_VIEW_METRIC_FAILED_REQUESTS_DESC,
    supportedKinds: ['kpi', 'time_series', 'bar_breakdown', 'donut_share', 'table'],
    defaultKind: 'kpi',
    supportedGroupBy: ['none', 'agent', 'env'],
    defaultGroupBy: 'none',
    defaultWidth: 'third',
    provenance: 'live',
  },
  {
    id: 'latency_p95',
    category: 'reliability',
    label: ACC_VIEW_METRIC_LATENCY_P95,
    description: ACC_VIEW_METRIC_LATENCY_P95_DESC,
    supportedKinds: ['kpi', 'time_series', 'bar_breakdown', 'table'],
    defaultKind: 'kpi',
    supportedGroupBy: ['none', 'agent', 'env'],
    defaultGroupBy: 'none',
    defaultWidth: 'third',
    provenance: 'live',
  },
  {
    id: 'active_agents',
    category: 'reliability',
    label: ACC_VIEW_METRIC_ACTIVE_AGENTS,
    description: ACC_VIEW_METRIC_ACTIVE_AGENTS_DESC,
    supportedKinds: ['kpi', 'bar_breakdown', 'table'],
    defaultKind: 'kpi',
    supportedGroupBy: ['none', 'agent', 'env'],
    defaultGroupBy: 'none',
    defaultWidth: 'third',
    provenance: 'live',
    pickerHidden: true,
  },
  {
    id: 'pass_rate',
    category: 'quality',
    label: ACC_VIEW_METRIC_PASS_RATE,
    description: ACC_VIEW_METRIC_PASS_RATE_DESC,
    supportedKinds: ['kpi', 'bar_breakdown', 'table'],
    defaultKind: 'kpi',
    supportedGroupBy: ['none', 'agent'],
    defaultGroupBy: 'none',
    defaultWidth: 'third',
    provenance: 'live',
  },
  {
    id: 'eval_coverage',
    category: 'quality',
    label: ACC_VIEW_METRIC_EVAL_COVERAGE,
    description: ACC_VIEW_METRIC_EVAL_COVERAGE_DESC,
    supportedKinds: ['kpi', 'bar_breakdown', 'table'],
    defaultKind: 'kpi',
    supportedGroupBy: ['none', 'agent', 'env'],
    defaultGroupBy: 'none',
    defaultWidth: 'third',
    provenance: 'live',
  },
];

export const PICKER_METRIC_CATALOG: readonly ViewMetricMeta[] = VIEW_METRIC_CATALOG.filter(
  (m) => !m.pickerHidden,
);

export function defaultCardTitle(metric: ViewMetricId, groupBy: string | undefined, groupByLabel?: string): string {
  const base = VIEW_METRIC_META_BY_ID[metric].label;
  if (!groupBy || groupBy === 'none') return base;
  return groupByLabel ? `${base} (${groupByLabel})` : base;
}

export const VIEW_METRIC_META_BY_ID: Readonly<Record<ViewMetricId, ViewMetricMeta>> = Object.fromEntries(
  VIEW_METRIC_CATALOG.map((m) => [m.id, m]),
) as Readonly<Record<ViewMetricId, ViewMetricMeta>>;

export const OPERATIONAL_SECTION_CATALOG: readonly { type: OperationalSectionType; label: string; description: string }[] = [
  { type: 'key_metrics', label: ACC_VIEW_SECTION_KEY_METRICS, description: ACC_VIEW_SECTION_KEY_METRICS_DESC },
  { type: 'agents_table', label: ACC_VIEW_SECTION_AGENTS_TABLE, description: ACC_VIEW_SECTION_AGENTS_TABLE_DESC },
  { type: 'fleet_map', label: ACC_VIEW_SECTION_FLEET_MAP, description: ACC_VIEW_SECTION_FLEET_MAP_DESC },
  { type: 'inventory', label: ACC_VIEW_SECTION_INVENTORY, description: ACC_VIEW_SECTION_INVENTORY_DESC },
  { type: 'cost', label: ACC_VIEW_SECTION_COST, description: ACC_VIEW_SECTION_COST_DESC },
  { type: 'issues', label: ACC_VIEW_SECTION_ISSUES, description: ACC_VIEW_SECTION_ISSUES_DESC },
  { type: 'governance', label: ACC_VIEW_SECTION_GOVERNANCE, description: ACC_VIEW_SECTION_GOVERNANCE_DESC },
];

/** The glyph of each section type, where a list names the types (the add slot's list, the view's Edit). */
export const SECTION_ICONS: Readonly<Record<OperationalSectionType, string>> = {
  key_metrics: 'analytics',
  agents_table: 'robot_2',
  fleet_map: 'hub',
  inventory: 'inventory_2',
  cost: 'monitoring',
  issues: 'error',
  governance: 'verified_user',
};

/** The body a Key metrics section draws (`SectionFlavor`): its own flavor, else Manager's. Other types have none. */
export const keyMetricsFlavorOf = (section: ViewSectionSpec): SectionFlavor =>
  section.type === 'key_metrics' && 'flavor' in section && section.flavor === 'builder' ? 'builder' : 'manager';

/**
 * The building blocks the Add new section dropdown offers as one flat list (Needs attention is sidelined under
 * `src/_internal/attention/` and omitted here). `value` is the option's key; `spec` the section it adds
 * (`addViewSection` makes its id unique in the view).
 */
export interface SectionBlock {
  readonly value: OperationalSectionType;
  readonly type: OperationalSectionType;
  readonly spec: ViewSectionSpec;
}

const block = (id: string, type: OperationalSectionType): SectionBlock => ({
  value: type,
  type,
  spec: { id, type },
});

export const SECTION_BLOCKS: readonly SectionBlock[] = [
  block('agents', 'agents_table'),
  { value: 'key_metrics', type: 'key_metrics', spec: { id: 'kpis', type: 'key_metrics', flavor: 'builder' } },
  block('fleet', 'fleet_map'),
  block('inventory', 'inventory'),
  block('cost', 'cost'),
  block('issues', 'issues'),
  block('governance', 'governance'),
];

/**
 * A pinned extension's view id (`ext-<canonical id>`): derived from the pins (`acc.extensions.layout`), never stored,
 * so no custom view may take the prefix (`slugifyViewId`).
 */
export const PINNED_VIEW_PREFIX = 'ext-';
export const pinnedViewId = (extensionId: string): string => `${PINNED_VIEW_PREFIX}${extensionId}`;
export const isPinnedViewId = (id: string | null | undefined): boolean => !!id && id.startsWith(PINNED_VIEW_PREFIX);
/** Canonical extension id of a pinned extension tab (`category === 'extension'`), or null for any other view. */
export const pinnedExtensionIdOf = (view: Pick<ViewSpec, 'id' | 'category' | 'extensionId'>): string | null =>
  view.category === 'extension'
    ? (view.extensionId ?? (isPinnedViewId(view.id) ? view.id.slice(PINNED_VIEW_PREFIX.length) : null))
    : null;

export const FLEET_VIEW_ID = 'fleet';
export const AGENTS_VIEW_ID = 'agents';

/**
 * The two default tabs. Fleet overview (`id: 'fleet'`) is first (bare `/`) and holds `kpis, fleet, inventory,
 * cost, issues, governance` (`HOME_GROUPS`); All agents (`id: 'agents'`) is second (`/?view=agents`) and holds
 * `agents`. Needs attention is sidelined under `src/_internal/attention/`. Analytical views below are `/views/new`
 * templates.
 */
export const BUILTIN_VIEWS: readonly ViewSpec[] = [
  {
    id: FLEET_VIEW_ID,
    name: ACC_VIEW_BUILTIN_MANAGER_NAME,
    description: ACC_VIEW_BUILTIN_MANAGER_DESC,
    icon: 'hub',
    category: 'default',
    builtin: true,
    scope: DEFAULT_VIEW_SCOPE,
    sections: [
      { id: 'kpis', type: 'key_metrics', flavor: 'builder' },
      { id: 'fleet', type: 'fleet_map' },
      { id: 'inventory', type: 'inventory' },
      { id: 'cost', type: 'cost' },
      { id: 'issues', type: 'issues' },
      { id: 'governance', type: 'governance' },
    ],
  },
  {
    id: AGENTS_VIEW_ID,
    name: ACC_VIEW_BUILTIN_BUILDER_NAME,
    description: ACC_VIEW_BUILTIN_BUILDER_DESC,
    icon: 'space_dashboard',
    category: 'default',
    builtin: true,
    scope: DEFAULT_VIEW_SCOPE,
    sections: [
      { id: 'agents', type: 'agents_table' },
    ],
  },
  {
    id: 'evaluations',
    name: ACC_VIEW_BUILTIN_EVALS_NAME,
    description: ACC_VIEW_BUILTIN_EVALS_DESC,
    icon: 'fact_check',
    category: 'analytical',
    builtin: true,
    scope: { agents: [], env: 'all', range: '7d' },
    sections: [
      {
        id: 'board-evals-kpis',
        type: 'board',
        title: ACC_VIEW_BOARD_KPIS_TITLE,
        cards: [
          { id: 'card-eval-coverage', kind: 'kpi', source: 'core.evals', measure: 'eval_coverage', metric: 'eval_coverage', width: 'half' },
          { id: 'card-eval-pass-rate', kind: 'kpi', source: 'core.evals', measure: 'pass_rate', metric: 'pass_rate', width: 'half' },
        ],
      },
      {
        id: 'board-evals-coverage',
        type: 'board',
        title: ACC_VIEW_BOARD_EVALS_COVERAGE_TITLE,
        cards: [
          {
            id: 'card-evals-lowest-pass',
            kind: 'bar_breakdown',
            source: 'core.evals',
            measure: 'pass_rate',
            metric: 'pass_rate',
            groupBy: 'agent',
            limit: 5,
            sort: 'asc',
            title: ACC_VIEW_CARD_LOWEST_PASS_AGENTS,
            width: 'half',
          },
          {
            id: 'card-evals-coverage-env',
            kind: 'bar_breakdown',
            source: 'core.evals',
            measure: 'eval_coverage',
            metric: 'eval_coverage',
            groupBy: 'env',
            width: 'half',
          },
        ],
      },
    ],
  },
  {
    id: 'cost-cache',
    name: ACC_VIEW_BUILTIN_COST_NAME,
    description: ACC_VIEW_BUILTIN_COST_DESC,
    icon: 'monitoring',
    category: 'analytical',
    builtin: true,
    scope: { agents: [], env: 'all', range: '7d' },
    sections: [
      {
        id: 'board-cost-kpis',
        type: 'board',
        title: ACC_VIEW_BOARD_KPIS_TITLE,
        cards: [
          { id: 'card-spend', kind: 'kpi', metric: 'spend', width: 'half' },
          { id: 'card-tokens', kind: 'kpi', metric: 'tokens', width: 'half' },
        ],
      },
      {
        id: 'board-cost-drivers',
        type: 'board',
        title: ACC_VIEW_BOARD_COST_DRIVERS_TITLE,
        cards: [
          { id: 'card-spend-series', kind: 'time_series', metric: 'spend', width: 'half' },
          { id: 'card-cost-model', kind: 'bar_breakdown', metric: 'spend', groupBy: 'model', width: 'half' },
          {
            id: 'card-top-spend-agents',
            kind: 'bar_breakdown',
            metric: 'spend',
            groupBy: 'agent',
            limit: 5,
            sort: 'desc',
            title: ACC_VIEW_CARD_TOP_SPEND_AGENTS,
            width: 'half',
          },
          { id: 'card-tokens-agent', kind: 'bar_breakdown', metric: 'tokens', groupBy: 'agent', width: 'half' },
        ],
      },
    ],
  },
  {
    id: 'errors',
    name: ACC_VIEW_BUILTIN_ERRORS_NAME,
    description: ACC_VIEW_BUILTIN_ERRORS_DESC,
    icon: 'crisis_alert',
    category: 'analytical',
    builtin: true,
    scope: { agents: [], env: 'all', range: '1d' },
    sections: [
      {
        id: 'board-errors-kpis',
        type: 'board',
        title: ACC_VIEW_BOARD_KPIS_TITLE,
        cards: [
          { id: 'card-error-rate', kind: 'kpi', metric: 'error_rate', width: 'third' },
          { id: 'card-failed-requests', kind: 'kpi', metric: 'failed_requests', width: 'third' },
          { id: 'card-latency', kind: 'kpi', metric: 'latency_p95', width: 'third' },
        ],
      },
      {
        id: 'board-errors-trends',
        type: 'board',
        title: ACC_VIEW_BOARD_ERRORS_TRENDS_TITLE,
        cards: [
          { id: 'card-error-series', kind: 'time_series', metric: 'error_rate', width: 'half' },
          { id: 'card-error-env', kind: 'bar_breakdown', metric: 'error_rate', groupBy: 'env', width: 'half' },
          {
            id: 'card-top-failing-agents',
            kind: 'bar_breakdown',
            metric: 'failed_requests',
            groupBy: 'agent',
            limit: 5,
            sort: 'desc',
            title: ACC_VIEW_CARD_TOP_FAILING_AGENTS,
            width: 'full',
          },
        ],
      },
    ],
  },
];

const BUILTIN_VIEW_IDS: ReadonlySet<string> = new Set(BUILTIN_VIEWS.map((v) => v.id));

/**
 * Whether a section is one of the default tabs' own (Fleet overview's six, All agents' `agents`), in its own tab
 * (code review #4): those keep the store keys and DOM ids they always had. Any other section, a second one of a
 * type included, keeps its picks and modules under keys of its own (`sectionScope.ts`).
 */
export function isOwnSection(viewId: string, section: ViewSectionSpec): boolean {
  const spec = BUILTIN_VIEWS.find((v) => v.id === viewId && v.category === 'default');
  return Boolean(
    spec?.sections.some(
      (s) => s.id === section.id && s.type === section.type && keyMetricsFlavorOf(s) === keyMetricsFlavorOf(section),
    ),
  );
}

export function isBuiltinViewId(id: string): boolean {
  return BUILTIN_VIEW_IDS.has(id);
}

/** The default tabs, in their order: Fleet overview (`fleet`), then All agents (`agents`). */
export const DEFAULT_TAB_VIEW_IDS: readonly string[] = BUILTIN_VIEWS.filter((v) => v.category === 'default').map((v) => v.id);
