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
  ACC_VIEW_CARD_KIND_BAR,
  ACC_VIEW_CARD_KIND_CONNECTIONS,
  ACC_VIEW_CARD_KIND_DONUT,
  ACC_VIEW_CARD_KIND_KEY_VALUE,
  ACC_VIEW_CARD_KIND_KPI,
  ACC_VIEW_CARD_KIND_METER,
  ACC_VIEW_CARD_KIND_NOTICE,
  ACC_VIEW_CARD_KIND_SERIES,
  ACC_VIEW_CARD_KIND_TABLE,
  ACC_VIEW_CARD_KIND_TIMELINE,
} from '../../copy.ts';
import type { ViewCardKind, ViewCardWidth } from '../views/viewTypes.ts';
import type { AccA2uiComponentType, DataSourceId } from './types.ts';

export interface AccA2uiCatalogEntry {
  readonly type: AccA2uiComponentType;
  readonly group: 'charts' | 'operational';
  readonly label: string;
  readonly description: string;
  readonly icon: string;
  readonly defaultWidth: ViewCardWidth;
  readonly requiresDimension: boolean;
  readonly supportsRanking: boolean;
  readonly supportedDataSources: readonly DataSourceId[];
}

export const ACC_A2UI_CATALOG: readonly AccA2uiCatalogEntry[] = [
  {
    type: 'Scorecard',
    group: 'charts',
    label: ACC_VIEW_CARD_KIND_KPI,
    description: 'Single-value headline metric with delta and sparkline.',
    icon: 'numbers',
    defaultWidth: 'third',
    requiresDimension: false,
    supportsRanking: false,
    supportedDataSources: ['fleet_metrics', 'extension_metrics', 'signals', 'agents'],
  },
  {
    type: 'LineChart',
    group: 'charts',
    label: ACC_VIEW_CARD_KIND_SERIES,
    description: 'Time-series trend across the selected window.',
    icon: 'timeline',
    defaultWidth: 'half',
    requiresDimension: false,
    supportsRanking: false,
    supportedDataSources: ['fleet_metrics', 'extension_metrics'],
  },
  {
    type: 'BarChart',
    group: 'charts',
    label: ACC_VIEW_CARD_KIND_BAR,
    description: 'Ranked horizontal bars grouped by a dimension.',
    icon: 'bar_chart',
    defaultWidth: 'half',
    requiresDimension: true,
    supportsRanking: true,
    supportedDataSources: ['fleet_metrics', 'extension_metrics', 'signals', 'agents'],
  },
  {
    type: 'DonutChart',
    group: 'charts',
    label: ACC_VIEW_CARD_KIND_DONUT,
    description: 'Proportional share breakdown across categories.',
    icon: 'data_usage',
    defaultWidth: 'half',
    requiresDimension: true,
    supportsRanking: true,
    supportedDataSources: ['fleet_metrics', 'extension_metrics', 'signals', 'agents'],
  },
  {
    type: 'DataTable',
    group: 'charts',
    label: ACC_VIEW_CARD_KIND_TABLE,
    description: 'Structured rows with sortable columns and row links.',
    icon: 'table_chart',
    defaultWidth: 'full',
    requiresDimension: true,
    supportsRanking: true,
    supportedDataSources: ['fleet_metrics', 'extension_metrics', 'signals', 'agents', 'extension_panels'],
  },
  {
    type: 'Meter',
    group: 'operational',
    label: ACC_VIEW_CARD_KIND_METER,
    description: 'Bounded progress or quota gauge against a target.',
    icon: 'speed',
    defaultWidth: 'third',
    requiresDimension: false,
    supportsRanking: false,
    supportedDataSources: ['fleet_metrics', 'extension_metrics', 'signals', 'agents', 'extension_panels'],
  },
  {
    type: 'KeyValue',
    group: 'operational',
    label: ACC_VIEW_CARD_KIND_KEY_VALUE,
    description: 'Compact label-value pairs from a grouped data source.',
    icon: 'list_alt',
    defaultWidth: 'half',
    requiresDimension: false,
    supportsRanking: false,
    supportedDataSources: ['fleet_metrics', 'extension_metrics', 'signals', 'agents', 'extension_panels'],
  },
  {
    type: 'Timeline',
    group: 'operational',
    label: ACC_VIEW_CARD_KIND_TIMELINE,
    description: 'Chronological list of events, alerts, or grouped items.',
    icon: 'history',
    defaultWidth: 'half',
    requiresDimension: false,
    supportsRanking: false,
    supportedDataSources: ['fleet_metrics', 'extension_metrics', 'signals', 'agents', 'extension_panels'],
  },
  {
    type: 'Notice',
    group: 'operational',
    label: ACC_VIEW_CARD_KIND_NOTICE,
    description: 'Inline status callout with configurable tone and message.',
    icon: 'info',
    defaultWidth: 'full',
    requiresDimension: false,
    supportsRanking: false,
    supportedDataSources: ['extension_panels', 'signals'],
  },
  {
    type: 'Connections',
    group: 'operational',
    label: ACC_VIEW_CARD_KIND_CONNECTIONS,
    description: 'Topology view showing scoped routes and active targets.',
    icon: 'hub',
    defaultWidth: 'half',
    requiresDimension: false,
    supportsRanking: false,
    supportedDataSources: ['fleet_metrics', 'extension_metrics', 'signals', 'agents', 'extension_panels'],
  },
];

const ACC_A2UI_CATALOG_BY_TYPE: Readonly<Partial<Record<AccA2uiComponentType, AccA2uiCatalogEntry>>> =
  Object.fromEntries(ACC_A2UI_CATALOG.map((entry) => [entry.type, entry])) as Readonly<
    Partial<Record<AccA2uiComponentType, AccA2uiCatalogEntry>>
  >;

export function catalogEntryOf(type: AccA2uiComponentType): AccA2uiCatalogEntry | undefined {
  return ACC_A2UI_CATALOG_BY_TYPE[type];
}

const CARD_KIND_TO_COMPONENT: Readonly<Record<ViewCardKind, AccA2uiComponentType>> = {
  kpi: 'Scorecard',
  time_series: 'LineChart',
  bar_breakdown: 'BarChart',
  donut_share: 'DonutChart',
  table: 'DataTable',
  meter: 'Meter',
  key_value: 'KeyValue',
  timeline: 'Timeline',
  notice: 'Notice',
  connections: 'Connections',
};

const COMPONENT_TO_CARD_KIND: Readonly<Partial<Record<AccA2uiComponentType, ViewCardKind>>> = {
  Scorecard: 'kpi',
  LineChart: 'time_series',
  BarChart: 'bar_breakdown',
  DonutChart: 'donut_share',
  DataTable: 'table',
  Meter: 'meter',
  KeyValue: 'key_value',
  Timeline: 'timeline',
  Notice: 'notice',
  Connections: 'connections',
};

export function cardKindToA2uiComponent(kind: ViewCardKind): AccA2uiComponentType {
  return CARD_KIND_TO_COMPONENT[kind];
}

export function a2uiComponentToCardKind(component: AccA2uiComponentType): ViewCardKind | null {
  return COMPONENT_TO_CARD_KIND[component] ?? null;
}
