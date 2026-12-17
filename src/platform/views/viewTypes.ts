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
import type { DataSourceId } from '../a2ui/types.ts';

export type ViewCardWidth = 'quarter' | 'third' | 'half' | 'two-thirds' | 'three-quarters' | 'full';

export type ViewCardKind =
  | 'kpi'
  | 'bar_breakdown'
  | 'donut_share'
  | 'time_series'
  | 'table'
  | 'meter'
  | 'key_value'
  | 'timeline'
  | 'notice'
  | 'connections';

export type ViewCardSort = 'desc' | 'asc';

export type ViewGroupBy = 'none' | 'agent' | 'model' | 'env';

export type ViewMetricId =
  | 'spend'
  | 'tokens'
  | 'requests'
  | 'error_rate'
  | 'failed_requests'
  | 'latency_p95'
  | 'active_agents'
  | 'pass_rate'
  | 'eval_coverage';

export interface ViewScope {
  /** Empty array means all agents in scope. */
  readonly agents: readonly string[];
  /** `'all'` or a canonical environment key (`'prod'`, `'staging'`, `'dev'`, `'local'`, etc.). */
  readonly env: string;
  readonly range: FleetMetricsRange;
}

export interface ViewCardSpec {
  readonly id: string;
  readonly kind: ViewCardKind;
  readonly source?: DataSourceId;
  readonly measure?: string;
  readonly metric: ViewMetricId;
  readonly groupBy?: ViewGroupBy | 'category' | 'stage' | 'extension' | (string & {});
  readonly limit?: number;
  readonly sort?: ViewCardSort;
  readonly title?: string;
  readonly max?: number;
  readonly noticeTone?: 'neutral' | 'positive' | 'warning' | 'error';
  readonly noticeText?: string;
  readonly width: ViewCardWidth;
  readonly rowSpan?: 1 | 2;
}

export type OperationalSectionType =
  | 'key_metrics'
  | 'agents_table'
  | 'fleet_map'
  | 'inventory'
  | 'cost'
  | 'issues'
  | 'governance';

export type A2uiOperationalSectionComponent = 'Meter' | 'KeyValue' | 'Timeline' | 'Notice' | 'Connections';

export interface A2uiBlockSectionSpec {
  readonly id: string;
  readonly type: 'a2ui_block';
  readonly component: A2uiOperationalSectionComponent;
  readonly title?: string;
  readonly source?: DataSourceId;
  readonly measure?: string;
  readonly groupBy?: ViewCardSpec['groupBy'];
  readonly limit?: number;
  readonly max?: number;
  readonly data?: Readonly<Record<string, unknown>>;
}

/**
 * Which default view a building block comes from: Key metrics has a
 * Builder body (the fleet-metrics cards) and a Manager body (the Manager Home cards). The flavor is a property of the
 * section, never of the view it sits in, so either body can be added to any view.
 */
/** Data source families a custom section (and its custom modules) reads from real hub documents. */
export type CustomSectionSource = 'fleet_metrics' | 'agents' | 'signals' | 'extension_metrics';

export type SectionFlavor = 'builder' | 'manager';

export type ViewSectionSpec =
  | {
      readonly id: string;
      readonly type: OperationalSectionType;
      readonly title?: string;
      /** Key metrics only: the body it draws. Unset is Manager's, as every view but Builder drew before. */
      readonly flavor?: SectionFlavor;
    }
  | {
      readonly id: string;
      readonly type: 'extension_module';
      readonly extensionId: string;
      readonly title?: string;
    }
  | A2uiBlockSectionSpec
  | {
      readonly id: string;
      readonly type: 'board';
      readonly title: string;
      readonly cards: readonly ViewCardSpec[];
      /**
       * A board a person built as a custom section or wrote as section YAML (code review #6): every card names a pair
       * the fleet reports and reads through the custom-module path (`customModuleReading`), never the template boards'
       * telemetry path, so it shows no invented figure. Unset on template boards.
       */
      readonly reported?: true;
      /**
       * The data sources enabled for this custom section (`CustomSectionDialog`). Unset on template boards or legacy
       * YAML boards (whose sources are inferred from their cards when edited).
       */
      readonly sources?: readonly CustomSectionSource[];
    };

/**
 * Where a view comes from: a built-in default tab (`builder`, `manager`), an analytical template (a `/views/new`
 * starter, never a tab), a person's custom view (`acc.views.v1`), or a pinned extension (`extension`, derived from the
 * pins, never stored).
 */
export type ViewCategory = 'default' | 'analytical' | 'custom' | 'extension';

export interface ViewSpec {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly icon?: string;
  readonly category: ViewCategory;
  readonly builtin?: boolean;
  /** Canonical extension id when `category === 'extension'`. */
  readonly extensionId?: string;
  readonly scope: ViewScope;
  readonly sections: readonly ViewSectionSpec[];
}
