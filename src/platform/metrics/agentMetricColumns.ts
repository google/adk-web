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
 * The agent tables' optional Spend and Tokens columns (`metricColumns`), for a table that only knows each agent's name:
 * the All agents table and the A2UI surface's agents glance. Home provides them from the merged metrics and the hub's rows; a
 * surface with no provider draws no metric column.
 */
import { useMemo } from 'react';
import type { AgentRow, MetricUnit } from '../../hub/index.ts';
import { extensionRowByAgent } from '../core/extensionRowsModel.ts';
import { metricCell, rowMetrics, type MetricCell, type MetricColumn } from './metricsModel.ts';
import { useHubMetrics, useHubMetricsPending, useMetricColumns } from './useHubMetrics.ts';

export interface AgentMetricColumns {
  columns: MetricColumn[];
  /** The first metrics read is out: `columns` are the last read's, and a table shows skeleton cells in them. */
  pending?: boolean;
  /** The agent's cell in the column of `unit`, or null when it has no value there. */
  cell: (app: string, unit: MetricUnit) => MetricCell | null;
  /** The cell's number, for sorting. */
  value: (app: string, unit: MetricUnit) => number | null;
}

export const NO_METRIC_COLUMNS: AgentMetricColumns = { columns: [], cell: () => null, value: () => null };

/** The columns and cells for the agents in `rows` (agents-list/v1): an extension agent by its own row, a core one by name. */
export function useAgentMetricColumns(rows: readonly AgentRow[]): AgentMetricColumns {
  const metrics = useHubMetrics();
  const pending = useHubMetricsPending();
  const columns = useMetricColumns(metrics, pending);
  return useMemo(() => {
    if (pending) return { ...NO_METRIC_COLUMNS, columns, pending };
    if (!metrics || !columns.length) return NO_METRIC_COLUMNS;
    const extRows = extensionRowByAgent(rows);
    const of = (app: string) => rowMetrics(metrics, extRows[app] ?? { agent: app });
    return {
      columns,
      pending: false,
      cell: (app, unit) => metricCell(of(app), unit, metrics.window),
      value: (app, unit) => (of(app).find((m) => m.metric.unit === unit && m.metric.aggregate === 'sum') ?? of(app).find((m) => m.metric.unit === unit))?.value ?? null,
    };
  }, [metrics, rows, pending, columns]);
}
