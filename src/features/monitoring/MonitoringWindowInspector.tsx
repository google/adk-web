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
 * Monitoring's inspector for a picked chart window: the window's figures, the
 * deployment's top errors in it (`hubMappers.listLogs` / `HubClient.listLogs` at `severity: 'ERROR'`, grouped by message),
 * this agent's slowest traces that started in it (`HubClient.listTraces`), then deep links to Deployment Logs and Traces
 * filtered to the window.
 */
import React, { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { cn } from '../../lib/utils.ts';
import { ROUTES } from '../../routes.ts';
import { PANEL_ROW_INSET, PANEL_ROW_PAD, PANEL_STACK, PANEL_STACK_CLASS, PanelDivider, PanelSection } from '../../ui/shared/panel/PanelSection.tsx';
import { PanelEntryRow, PanelEntryRowSkeleton } from '../../ui/shared/panel/PanelEntryRow.tsx';
import { PanelFactRow } from '../../ui/shared/panel/PanelFactRow.tsx';
import { ADK_TRACES_GLYPH } from '../../platform/core/glyphs.ts';
import { listLogs } from '../../platform/core/hubMappers.ts';
import { resolveDeploymentScope } from '../../platform/core/runtimeScope.ts';
import { useHubClient } from '../../platform/query/index.ts';
import { clockTime, compactNumber, duration } from '../../platform/core/format.ts';
import { useAppNavigate } from '../../platform/core/state.ts';
import type { TraceSeriesDoc } from '../../hub/index.ts';
import type { MetricsResponse } from '../../platform/core/adkTypes.ts';
import { formatMetricValue } from './MetricChartCard.tsx';
import {
  slowestTracesOf,
  topErrorsOf,
  turnWindowFiguresOf,
  windowFiguresOf,
  type ErrorGroup,
  type WindowTraceRow,
} from './monitoringInspector.ts';
import { windowLogsLinkOf, windowTracesLinkOf, type ChartSelection, type ChartWindow } from './monitoringWindow.ts';
import {
  ACC_MON_INSPECT_P95,
  ACC_MON_INSPECT_REQUESTS,
  ACC_MON_INSPECT_SERVER_ERRORS,
  ACC_MON_INSPECT_TURNS,
  ACC_MON_INSPECT_TURN_ERRORS,
  ACC_MON_INSPECT_TURN_P95,
  ACC_MON_SLOWEST_EMPTY,
  ACC_MON_SLOWEST_FAILED,
  ACC_MON_SLOWEST_TRACES,
  ACC_MON_TOP_ERRORS,
  ACC_MON_TOP_ERRORS_EMPTY,
  ACC_MON_TOP_ERRORS_FAILED,
  ACC_MON_TRACE_UNTITLED,
  ACC_MON_VIEW_LOGS,
  ACC_MON_VIEW_TRACES,
  ADK_NAV_LOGS,
  ADK_NAV_TRACES,
  ADK_PAGE_LOADING,
  accMonErrorFact,
  accMonInspectServerErrors,
  accMonTraceFact,
} from '../../copy.ts';

interface FactRow {
  key: string;
  id: string;
  label: string;
  value: string;
}

/**
 * One list in the inspector, a card-panel section as the Playground Session panel draws one:
 * its entry rows, or a loading or empty line, then the row that opens all of them for the window.
 */
const InspectorList: React.FC<{
  id: string;
  title: string;
  loading?: boolean;
  empty: string;
  children: React.ReactNode[];
  all: React.ReactNode;
}> = ({ id, title, loading, empty, children, all }) => (
  <div id={id}>
    <PanelSection id={`${id}-section`} title={title}>
      <div className="flex flex-col">
        {children.length > 0 ? (
          children
        ) : loading ? (
          // The rows it will list, in bones, never words: the status names what loads.
          <div id={`${id}-loading`} role="status" aria-label={ADK_PAGE_LOADING}>
            <span className="sr-only">{ADK_PAGE_LOADING}</span>
            <PanelEntryRowSkeleton />
          </div>
        ) : (
          <p id={`${id}-empty`} className={cn(PANEL_ROW_INSET, PANEL_ROW_PAD, 'body-small text-ui-on-surface-variant')}>
            {empty}
          </p>
        )}
        {all}
      </div>
    </PanelSection>
  </div>
);

export const MonitoringWindowInspector: React.FC<{
  id: string;
  app: string;
  deploymentId: string;
  metrics?: MetricsResponse | null;
  turnSeries?: TraceSeriesDoc;
  layer?: 'agent' | 'runtime';
  selection: ChartSelection;
  window: ChartWindow;
}> = ({ id, app, deploymentId, metrics, turnSeries, layer = 'runtime', selection, window: w }) => {
  const hub = useHubClient();
  const navigate = useAppNavigate();
  const turnFigures = layer === 'agent' && turnSeries ? turnWindowFiguresOf(turnSeries, selection) : null;
  const figures = metrics ? windowFiguresOf(metrics, selection) : null;
  const startIso = new Date(w.from).toISOString();
  const endIso = new Date(w.to).toISOString();
  const agent = app.split('__variant_')[0];
  const scope = resolveDeploymentScope(hub, app, deploymentId);
  const env = scope.env;

  // The deployment's logs (`HubClient.listLogs` via `hubMappers.listLogs`), at ERROR and worse; `topErrorsOf` also bounds to `[w.from, w.to]`.
  const logs = useQuery({
    queryKey: ['adk', 'monitoring-window-errors', app, deploymentId, startIso, endIso],
    queryFn: () => listLogs(hub, app, deploymentId, { start: startIso, end: endIso, severity: 'ERROR' }),
    retry: false,
    refetchOnWindowFocus: false,
  });
  const errors = useMemo(() => topErrorsOf(logs.data?.entries ?? [], w), [logs.data, w]);

  // The agent's traces in this environment (`HubClient.listTraces`), filtered and sorted slowest first in `slowestTracesOf`.
  const traces = useQuery({
    queryKey: ['adk', 'monitoring-window-traces', agent, env, startIso, endIso],
    queryFn: ({ signal }) =>
      hub.listTraces(
        agent,
        { env, ...(scope.resource ? { resource: scope.resource } : {}), since: startIso, until: endIso, limit: 100 },
        signal,
      ),
    retry: false,
    refetchOnWindowFocus: false,
  });
  const slowest = useMemo(() => (traces.data ? slowestTracesOf(traces.data.traces, w) : []), [traces.data, w]);

  const facts: FactRow[] = turnFigures
    ? [
        { key: 'turns', id: `${id}-turns`, label: ACC_MON_INSPECT_TURNS, value: compactNumber(turnFigures.turns) },
        {
          key: 'errors',
          id: `${id}-turn-errors`,
          label: ACC_MON_INSPECT_TURN_ERRORS,
          value:
            turnFigures.errorRate === null
              ? '\u2013'
              : accMonInspectServerErrors(formatMetricValue(turnFigures.errorRate, 'ratio'), compactNumber(turnFigures.turnErrors)),
        },
        {
          key: 'p95',
          id: `${id}-turn-p95`,
          label: ACC_MON_INSPECT_TURN_P95,
          value: turnFigures.p95Ms === null ? '\u2013' : formatMetricValue(turnFigures.p95Ms, 'ms'),
        },
      ]
    : [
        { key: 'requests', id: `${id}-requests`, label: ACC_MON_INSPECT_REQUESTS, value: compactNumber(figures?.requests ?? 0) },
        {
          key: 'errors',
          id: `${id}-errors`,
          label: ACC_MON_INSPECT_SERVER_ERRORS,
          value:
            figures?.errorRate === null || figures === null
              ? '\u2013'
              : accMonInspectServerErrors(formatMetricValue(figures.errorRate, 'ratio'), compactNumber(figures.serverErrors)),
        },
        {
          key: 'p95',
          id: `${id}-p95`,
          label: ACC_MON_INSPECT_P95,
          value: figures?.p95Ms === null || figures === null ? '\u2013' : formatMetricValue(figures.p95Ms, 'ms'),
        },
      ];

  const openError = (g: ErrorGroup) => navigate(ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS, windowLogsLinkOf(app, deploymentId, w, g.message));
  const openTrace = (r: WindowTraceRow) => navigate(ROUTES.DEV_TOOLS_ADK_TRACES, { app, trace: r.id, ...(env ? { env } : {}) });

  // The Playground Session panel's treatment: fact rows, then a section per list, sections
  // parted by the panel's hairline, every row one line.
  return (
    <div id={id} className={cn(PANEL_STACK_CLASS, PANEL_STACK)}>
      <div id={`${id}-facts`} data-fact-rows="" className="flex flex-col">
        {facts.map((f) => (
          <PanelFactRow key={f.key} label={f.label} value={<span id={f.id}>{f.value}</span>} />
        ))}
      </div>
      <PanelDivider />
      <InspectorList
        id={`${id}-top-errors`}
        title={ACC_MON_TOP_ERRORS}
        loading={logs.isLoading}
        empty={logs.error ? ACC_MON_TOP_ERRORS_FAILED : ACC_MON_TOP_ERRORS_EMPTY}
        all={
          <PanelEntryRow
            id={`${id}-logs`}
            icon="description"
            title={ACC_MON_VIEW_LOGS}
            target={ADK_NAV_LOGS}
            onOpen={() => navigate(ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS, windowLogsLinkOf(app, deploymentId, w))}
          />
        }
      >
        {errors.map((g, i) => (
          <PanelEntryRow
            key={g.message}
            id={`${id}-error-${i}`}
            icon="description"
            title={g.message}
            status={accMonErrorFact(g.count, clockTime(new Date(g.lastAt).toISOString()))}
            target={ADK_NAV_LOGS}
            onOpen={() => openError(g)}
          />
        ))}
      </InspectorList>
      <PanelDivider />
      <InspectorList
        id={`${id}-slowest`}
        title={ACC_MON_SLOWEST_TRACES}
        loading={traces.isLoading}
        empty={traces.error ? ACC_MON_SLOWEST_FAILED : ACC_MON_SLOWEST_EMPTY}
        all={
          <PanelEntryRow
            id={`${id}-traces`}
            icon={ADK_TRACES_GLYPH}
            title={ACC_MON_VIEW_TRACES}
            target={ADK_NAV_TRACES}
            onOpen={() => navigate(ROUTES.DEV_TOOLS_ADK_TRACES, windowTracesLinkOf(app, w))}
          />
        }
      >
        {slowest.map((r, i) => (
          <PanelEntryRow
            key={r.id}
            id={`${id}-trace-${i}`}
            icon={ADK_TRACES_GLYPH}
            title={r.title || ACC_MON_TRACE_UNTITLED}
            status={accMonTraceFact(
              r.status === 'error',
              r.durationMs !== undefined ? duration(r.durationMs) : '',
              clockTime(new Date(r.startMs).toISOString()),
            )}
            target={ADK_NAV_TRACES}
            onOpen={() => openTrace(r)}
          />
        ))}
      </InspectorList>
    </div>
  );
};
