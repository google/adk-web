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

import type { PanelBlock, PanelConnectionNode, PanelLink, PanelRowAction, PanelRowLink, PanelScorecard, PanelTone } from '../../hub/index.ts';
import type { ViewCardKind, ViewCardSort, ViewCardWidth, ViewGroupBy } from '../views/viewTypes.ts';

export const ACC_A2UI_CATALOG_ID = 'https://acc.dev/catalog/v1' as const;
export const SUPPORTED_A2UI_CATALOG_IDS: readonly [typeof ACC_A2UI_CATALOG_ID] = [ACC_A2UI_CATALOG_ID];

export type BuiltinDataSourceId =
  | 'core.telemetry'
  | 'core.signals'
  | 'core.inventory'
  | 'core.agents'
  | 'core.evals'
  | 'fleet_metrics'
  | 'extension_metrics'
  | 'signals'
  | 'agents'
  | 'evals'
  | 'extension_panels';

export type DataSourceId = BuiltinDataSourceId | `ext.${string}` | `gcp.${string}` | (string & {});

export type DataSourceKind = 'core' | 'extension' | 'external';

export type DataSourceReadiness = 'ready' | 'needs_setup' | 'no_access' | 'unavailable' | 'off';

const DATA_SOURCE_ID_RE = /^[a-z][a-z0-9._-]{0,63}$/;

export function isValidDataSourceId(value: string): boolean {
  return DATA_SOURCE_ID_RE.test(value);
}

export function isValidDimensionId(value: string): boolean {
  return DATA_SOURCE_ID_RE.test(value);
}

export interface A2uiPathBinding {
  readonly '@path': string;
}

export interface A2uiCallDirective {
  readonly '@call': string;
  readonly args?: Readonly<Record<string, unknown>>;
}

export type A2uiDynamicValue<T> = T | A2uiPathBinding | A2uiCallDirective;

type A2uiAction =
  | {
      readonly event: {
        readonly name: string;
        readonly context?: Readonly<Record<string, unknown>>;
      };
    }
  | {
      readonly functionCall: {
        readonly call: string;
        readonly args?: Readonly<Record<string, unknown>>;
      };
    };

export interface A2uiQueryArgs {
  readonly source: DataSourceId;
  readonly measure: string;
  readonly groupBy?: ViewGroupBy | 'category' | 'stage' | 'extension' | string;
  readonly limit?: number;
  readonly sort?: ViewCardSort;
  readonly scope: A2uiPathBinding;
}

interface A2uiQueryBinding {
  readonly '@call': 'acc.query';
  readonly args: A2uiQueryArgs;
}

interface A2uiAccessibilityMeta {
  readonly label?: string;
  readonly description?: string;
}

export type AccA2uiComponentType =
  | 'Board'
  | 'Section'
  | 'Scorecard'
  | 'LineChart'
  | 'BarChart'
  | 'DonutChart'
  | 'DataTable'
  | 'Meter'
  | 'KeyValue'
  | 'Timeline'
  | 'Notice'
  | 'Connections'
  | 'OperationalModule';

export interface A2uiComponentNode {
  readonly id: string;
  readonly component: AccA2uiComponentType;
  readonly children?: readonly string[];
  readonly '@catalogId'?: string;
  readonly '@accessibility'?: A2uiAccessibilityMeta;
  readonly '@metadata'?: Readonly<Record<string, unknown>>;
  readonly '@checks'?: readonly unknown[];
  readonly title?: A2uiDynamicValue<string>;
  readonly width?: ViewCardWidth;
  readonly data?: A2uiDynamicValue<unknown>;
  readonly binding?: A2uiQueryBinding;
  readonly action?: A2uiAction;
  readonly moduleType?: string;
  readonly extensionId?: string;
}

export interface A2uiCreateSurfaceMessage {
  readonly createSurface: {
    readonly surfaceId: string;
    readonly catalogId: typeof ACC_A2UI_CATALOG_ID | string;
    readonly components?: readonly A2uiComponentNode[];
    readonly dataModel?: Readonly<Record<string, unknown>>;
  };
}

interface A2uiUpdateComponentsMessage {
  readonly updateComponents: {
    readonly surfaceId: string;
    readonly components: readonly A2uiComponentNode[];
  };
}

interface A2uiUpdateDataModelMessage {
  readonly updateDataModel: {
    readonly surfaceId: string;
    readonly path?: string;
    readonly value: unknown;
  };
}

interface A2uiDeleteSurfaceMessage {
  readonly deleteSurface: {
    readonly surfaceId: string;
  };
}

export type A2uiMessage =
  | A2uiCreateSurfaceMessage
  | A2uiUpdateComponentsMessage
  | A2uiUpdateDataModelMessage
  | A2uiDeleteSurfaceMessage;

export interface A2uiSurfaceState {
  readonly surfaceId: string;
  readonly catalogId: string;
  readonly components: Readonly<Record<string, A2uiComponentNode>>;
  readonly dataModel: Readonly<Record<string, unknown>>;
}

export interface DataSourceMeasure {
  readonly id: string;
  readonly label: string;
  readonly description: string;
  readonly category: 'cost' | 'reliability' | 'quality' | 'inventory' | 'extension';
  readonly supportedKinds: readonly ViewCardKind[];
  readonly defaultKind: ViewCardKind;
  readonly supportedGroupBy: readonly string[];
  readonly defaultGroupBy: string;
  readonly defaultWidth: ViewCardWidth;
  readonly provenance: 'live' | 'preview';
  readonly unit?: string;
  readonly hiddenInPicker?: boolean;
  readonly sourceId?: DataSourceId;
  readonly backingSourceIds?: readonly string[];
}

export interface DataSourceDimension {
  readonly id: string;
  readonly label: string;
}

export interface DataSourceDescriptor {
  readonly id: DataSourceId;
  readonly label: string;
  readonly description: string;
  readonly kind?: DataSourceKind;
  readonly extensionId?: string;
  readonly readiness?: DataSourceReadiness;
  readonly setupSourceLabel?: string;
  readonly dynamicCatalog?: boolean;
  readonly catalogLoading?: boolean;
  readonly measures: readonly DataSourceMeasure[];
  readonly dimensions: readonly DataSourceDimension[];
}

interface DataSourceReadingSeriesPoint {
  readonly label: string;
  readonly value: number;
  readonly displayValue?: string;
}

export interface DataSourceBreakdownItem {
  readonly label: string;
  readonly value: number;
  readonly displayValue: string;
  readonly share?: number;
  readonly agent?: string;
  readonly env?: string;
}

export interface DataSourceReading {
  readonly measureId: string;
  readonly source: DataSourceId;
  readonly provenance: 'live' | 'preview';
  readonly value: number;
  readonly displayValue: string;
  readonly hasValue?: boolean;
  readonly isAdditive?: boolean;
  readonly loading?: boolean;
  readonly unreadReason?: string;
  readonly unit?: string;
  readonly deltaText?: string;
  readonly deltaShort?: string;
  readonly deltaDirection?: 'up' | 'down' | 'flat';
  readonly upIsGood?: boolean | null;
  readonly series?: readonly DataSourceBreakdownSeriesOrPoint[];
  readonly breakdown?: readonly DataSourceBreakdownItem[];
  readonly totalItems?: number;
  readonly basisLabel: string;
}

type DataSourceBreakdownSeriesOrPoint = DataSourceReadingSeriesPoint;

export type A2uiOperationalBlockData =
  | { readonly kind: 'meter'; readonly label: string; readonly value: number; readonly max: number; readonly unit?: string; readonly tone?: PanelTone; readonly detail?: string }
  | {
      readonly kind: 'kv';
      readonly items: readonly {
        readonly label: string;
        readonly value: string | number;
        readonly link?: PanelLink;
        readonly actionId?: string;
      }[];
    }
  | {
      readonly kind: 'timeline';
      readonly items: readonly {
        readonly time: string;
        readonly title: string;
        readonly detail?: string;
        readonly tone?: PanelTone;
        readonly icon?: string;
        readonly link?: PanelLink;
      }[];
    }
  | {
      readonly kind: 'notice';
      readonly tone: PanelTone;
      readonly text: string;
      readonly link?: PanelLink;
      readonly actionId?: string;
    }
  | {
      readonly kind: 'connections';
      readonly sources: readonly PanelConnectionNode[];
      readonly via?: PanelConnectionNode;
      readonly targets: readonly PanelConnectionNode[];
    }
  | {
      readonly kind: 'table';
      readonly columns: readonly string[];
      readonly rows: readonly (readonly (string | number)[])[];
      readonly rowLinks?: readonly (PanelRowLink | null)[];
      readonly rowKeys?: readonly string[];
      readonly action?: PanelRowAction;
    }
  | {
      readonly kind: 'scorecards';
      readonly items: readonly PanelScorecard[];
    }
  | {
      readonly kind: 'raw_panel_block';
      readonly block: PanelBlock;
    };

export interface ExtractedSurfaceQuery {
  readonly componentId: string;
  readonly binding: A2uiQueryBinding;
}

export interface SurfaceDataBindingResult {
  readonly descriptors: readonly DataSourceDescriptor[];
  readonly loadingSources: ReadonlySet<DataSourceId>;
  readonly availableAgents: readonly string[];
  readonly availableEnvs: readonly string[];
  readonly hasDynamicCatalogSources?: boolean;
  readonly catalogLoadingSources?: ReadonlySet<DataSourceId>;
  readonly discoverDynamicCatalogs?: () => void;
  readonly refreshDynamicCatalogs?: () => void;
}

