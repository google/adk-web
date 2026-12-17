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
  VIEW_METRIC_META_BY_ID,
  type A2uiOperationalSectionComponent,
  type OperationalSectionType,
  type ViewCardKind,
  type ViewMetricId,
} from '../../platform/views/index.ts';
import type { DataSourceId } from '../../platform/a2ui/index.ts';

export const VIEW_DRAG_MIME = 'application/x-acc-view-block';

export type ViewDragPayload =
  | { readonly type: 'chart'; readonly kind: ViewCardKind }
  | { readonly type: 'operational_block'; readonly component: A2uiOperationalSectionComponent }
  | { readonly type: 'metric'; readonly metric: ViewMetricId; readonly source?: DataSourceId }
  | { readonly type: 'blank_section'; readonly title?: string }
  | { readonly type: 'operational'; readonly sectionType: OperationalSectionType }
  | { readonly type: 'extension'; readonly extensionId: string; readonly title?: string };

const VALID_KINDS = new Set<ViewCardKind>([
  'kpi',
  'time_series',
  'bar_breakdown',
  'donut_share',
  'table',
  'meter',
  'key_value',
  'timeline',
  'notice',
  'connections',
]);
const VALID_OP_BLOCKS = new Set<A2uiOperationalSectionComponent>([
  'Meter',
  'KeyValue',
  'Timeline',
  'Notice',
  'Connections',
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

export function parseViewDragPayload(dt: DataTransfer | null | undefined): ViewDragPayload | null {
  if (!dt) return null;
  const raw = dt.getData(VIEW_DRAG_MIME);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<ViewDragPayload>;
    if (parsed.type === 'chart' && parsed.kind && VALID_KINDS.has(parsed.kind)) {
      return { type: 'chart', kind: parsed.kind };
    }
    if (
      parsed.type === 'operational_block' &&
      parsed.component &&
      VALID_OP_BLOCKS.has(parsed.component)
    ) {
      return { type: 'operational_block', component: parsed.component };
    }
    if (parsed.type === 'metric' && parsed.metric && parsed.metric in VIEW_METRIC_META_BY_ID) {
      return { type: 'metric', metric: parsed.metric, ...(parsed.source ? { source: parsed.source } : {}) };
    }
    if (parsed.type === 'blank_section') {
      return {
        type: 'blank_section',
        ...(typeof parsed.title === 'string' && parsed.title.trim() ? { title: parsed.title.trim() } : {}),
      };
    }
    if (parsed.type === 'operational' && parsed.sectionType && VALID_OP_SECTIONS.has(parsed.sectionType)) {
      return { type: 'operational', sectionType: parsed.sectionType };
    }
    if (parsed.type === 'extension' && typeof parsed.extensionId === 'string' && parsed.extensionId) {
      return { type: 'extension', extensionId: parsed.extensionId, title: parsed.title };
    }
  } catch {
    return null;
  }
  return null;
}

