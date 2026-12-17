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

import React, { useCallback, useMemo, useState } from 'react';
import { ACC_SHORTCUTS, ACC_SHORTCUT_SKIP } from '../../sdk/core/platform/shortcuts.ts';
import { useAccShortcuts } from '../../contexts/accShortcuts.ts';
import { useQuery } from '@tanstack/react-query';
import { Icon } from '../../styles/Icons.tsx';
import { Button } from '../../ui/foundation/Button.tsx';
import { isFixtureTransport } from '../../hub/index.ts';
import { ROUTES } from '../../routes.ts';
import { getMetrics } from '../../platform/core/hubMappers.ts';
import { useHubClient } from '../../platform/query/index.ts';
import { ADK_MONITORING_DEFAULT, keys, retry, retryDelay, useAppNavigate, useParams, useCloudStatus, useSelectedDeployment, useApp } from '../../platform/core/state.ts';
import type { MetricChart, MetricsRange, MetricsResponse } from '../../platform/core/adkTypes.ts';
import { OperateGate, OperateHeaderControl, useHeld } from '../../platform/shared/OperateGate.tsx';
import { EnvPicker } from '../../platform/shared/EnvPicker.tsx';
import type { PanelHostPanel } from '../../platform/shared/PanelHost.tsx';
import { RangeMenu } from '../../platform/shared/RangeMenu.tsx';
import { AsyncSurface, useAsyncView, type AsyncSource } from '../../platform/asyncState/index.ts';
import { ErrorState, Freshness, PageFrame, sectionDelay } from '../../platform/shared/PageFrame.tsx';
import { Workbench } from '../../platform/shared/workbench/Workbench.tsx';
import { MetricChartCard, formatMetricTime, formatMetricValue } from './MetricChartCard.tsx';
import { BOARD_SLOT, MonitoringBoard, boardCornerClasses, type BoardCard, type BoardWidth } from './MonitoringBoard.tsx';
import { ACC_GROUP_GAP } from '../../ui/shared/calm/statusGroup.ts';
import { SummaryTile, MonitoringKpiTile } from './SummaryTile.tsx';
import { readSecurityIncidents, securityIncidentsKey } from './monitoringIncidents.ts';
import { MonitoringWindowInspector } from './MonitoringWindowInspector.tsx';
import { chartWindowOf, type ChartSelection } from './monitoringWindow.ts';
import { useTurnCharts, type TurnSpots } from './turns/TurnCharts.tsx';
import { readTurnSeries, totalTurns, turnSeriesKey } from './turns/turnSeries.ts';
import { classifyAttentionSignal, useSignals } from '../../platform/signals/index.ts';
import {
  alertReference,
  errorRateChart,
  errorTakeaway,
  errorTakeawayMark,
  latencyTakeaway,
  monitoringSummaries,
  requestTotals,
  sampleDataHoverOf,
  tokenVolumeTakeaway,
  traceKpiTiles,
} from './monitoringModel.ts';
import { TileGroup } from '../../sdk/patterns/tile-group/TileGroup.tsx';
import { SubTabs, subTabPanelProps, type SubTab } from '../../platform/shared/SubTabs.tsx';
import { archetypesFor } from '../../archetypes/registry.ts';
import { VizSkeleton } from '../../ui/shared/dataviz/VizParts.tsx';
import {
  ACC_EMPTY_REFRESH,
  ACC_MONITORING_OPEN_LOGS,
  ADK_METRICS_RANGE_1D,
  ADK_METRICS_RANGE_1H,
  ADK_METRICS_RANGE_30D,
  ADK_METRICS_RANGE_6H,
  ADK_METRICS_RANGE_7D,
  ADK_NAV_MONITORING,
  ADK_PAGE_LOAD_FAILED,
  ADK_PAGE_OPEN_CONSOLE,
  ADK_PAGE_LOADING,
  ADK_MONITORING_UNMEASURED_BODY,
  ADK_MONITORING_UNMEASURED_TITLE,
} from '../../copy.ts';
import { ACC_CARD, ACC_CARD_FIGURE, ACC_CARD_HEADER, ACC_CARD_TITLE } from '../../ui/shared/card.ts';
import { SkeletonLine } from '../../ui/feedback/Skeleton.tsx';
import { cn } from '../../lib/utils.ts';
import type { SpotStrip } from '../../ui/shared/Spot.tsx';
import { type SpotId } from '../../ui/shared/spot.ts';
import { envKeyOf } from '../../platform/fleet/agentDeploymentsModel.ts';
import { MonitoringAllAgents } from './MonitoringAllAgents.tsx';
import { medianOf } from '../../platform/fleet/monitoringRequired.ts';
import {
  ACC_MON_KPI_GROUP_LABEL,
  ACC_MON_TABS_LABEL,
  ACC_MON_TAB_AGENT,
  ACC_MON_TAB_ALERT,
  ACC_MON_TAB_RUNTIME,
  accMonInspectorTitle,
  accMonNoTrafficReadout,
  accMonRatioReadout,
  accMonTabServerErrors,
  accMonitoringErrorRateTitle,
  accMonitoringLatencyTitle,
  accMonitoringTypical,
} from '../../copy.ts';

const ID = 'adk-monitoring';

/**
 * The column's gap between blocks: a status (a skeleton, an error, an empty state) sits 12px
 * from the board; the cards themselves are one connected group with 4px seams (`MonitoringBoard`).
 */
const MONITORING_GAP = 'gap-3';

const RANGES: readonly { value: MetricsRange; label: string }[] = [
  { value: '1h', label: ADK_METRICS_RANGE_1H },
  { value: '6h', label: ADK_METRICS_RANGE_6H },
  { value: '1d', label: ADK_METRICS_RANGE_1D },
  { value: '7d', label: ADK_METRICS_RANGE_7D },
  { value: '30d', label: ADK_METRICS_RANGE_30D },
];

/**
 * The metrics before they arrive, in the board's shape: a row of scorecards over Requests, each card
 * its frame with its title and figure as bones over its chart's ghost shape, whose glint runs inside the marks only.
 */
const SKELETON: readonly BoardWidth[] = ['third', 'third', 'third', 'full'];
const SKELETON_TITLES = [88, 72, 104, 96];
const MonitoringSkeleton: React.FC = () => {
  const corners = boardCornerClasses(SKELETON);
  return (
    <div className={cn('flex flex-wrap', ACC_GROUP_GAP)} data-monitoring-skeleton="">
      {SKELETON.map((width, i) => (
        <div key={i} className={cn('flex min-w-0', BOARD_SLOT)}>
          <div data-board-width={width} className={cn(ACC_CARD, 'flex-1', width === 'third' && 'h-[180px]', corners[i])}>
            <div className={ACC_CARD_HEADER}>
              <SkeletonLine className={ACC_CARD_TITLE} width={SKELETON_TITLES[i]} delay={i * 80} />
            </div>
            {width === 'third' && <SkeletonLine className={ACC_CARD_FIGURE} width={64} delay={i * 80 + 40} />}
            <VizSkeleton kind={width === 'full' ? 'bars' : 'line'} height={width === 'full' ? 180 : 32} label={ADK_PAGE_LOADING} className={width === 'third' ? 'mt-auto' : undefined} />
          </div>
        </div>
      ))}
    </div>
  );
};

/** The last value a chart's series draws (the named one, else its first). */
const lastOf = (chart: MetricChart | null | undefined, name?: string): number | undefined => {
  const series = name ? chart?.series.find((x) => x.name === name) : chart?.series[0];
  const hit = [...(series?.points ?? [])].reverse().find((p) => typeof p.value === 'number');
  return typeof hit?.value === 'number' ? hit.value : undefined;
};
const valuesOf = (chart: MetricChart | null | undefined, name?: string) =>
  ((name ? chart?.series.find((x) => x.name === name) : chart?.series[0])?.points ?? []).map((p) => p.value);

/**
 * Monitoring: one agent's production metrics when the path names one, else every deployed agent
 * (`AdkMonitoringAllAgents`): every stage page opens on an All agents view, and picking an agent filters in place.
 */
export const MonitoringView: React.FC = () => {
  return useApp() ? <AgentMonitoringView /> : <MonitoringAllAgents />;
};

/**
 * One agent's production metrics, read only. An agent-scoped view that links to Cloud Console, not a
 * replacement for Cloud Monitoring (PRD). The header holds the range and the environment (only this agent's).
 * Every card is one connected group the person can reorder (`MonitoringBoard`): the turn
 * charts, the scorecards with sparklines, Requests across the board, the error rate against the agent's alert beside
 * latency, then CPU and memory; the cards of a row share its height. An error rate over the alert or slow turns
 * raise a standing strip with Mark done on their chart (`monitoringRequired`); with no charts to hold it (the hub
 * serves no metrics yet), the strip leads the page. The agent's open security incidents are one of the turn charts,
 * after Tokens (`monitoringIncidents.ts`).
 */
const AgentMonitoringView: React.FC = () => {
  const hub = useHubClient();
  const navigate = useAppNavigate();
  const status = useCloudStatus();
  const { params, update } = useParams();
  const { app, deployments, deployment: selected, isLoading: deploymentsLoading } = useSelectedDeployment(ADK_MONITORING_DEFAULT.prefer);
  const wantedEnv = params.get('env');
  const deployment =
    !params.get('deployment') && wantedEnv ? (deployments.find((d) => d.env && envKeyOf(d.env) === envKeyOf(wantedEnv)) ?? selected) : selected;
  const select = (id: string) => update({ deployment: id, env: null });
  const spotParam = params.get('spot');
  const [range, setRange] = useState<MetricsRange>(ADK_MONITORING_DEFAULT.range);
  const [layerSelection, setLayerSelection] = useState<{ layer: 'agent' | 'runtime'; range: ChartSelection } | null>(null);
  const [pickedTab, setPickedTab] = useState<'agent' | 'runtime' | null>(null);
  const scope = `${app}|${deployment?.id ?? ''}|${range}`;
  const [lastScope, setLastScope] = useState(scope);
  if (lastScope !== scope) {
    setLastScope(scope);
    setLayerSelection(null);
    setPickedTab(null);
  }
  const windowOpen = !!layerSelection;
  // Escape clears the chart's time window, unless a dialog or menu is open (the product's shortcut rule, `contexts/accShortcuts.ts`).
  useAccShortcuts([{ keys: ACC_SHORTCUTS.clearSelection, skipWhilePresent: ACC_SHORTCUT_SKIP.dialogOrMenu, preventDefault: false, run: () => setLayerSelection(null) }], {
    enabled: windowOpen,
  });
  const metrics = useQuery({
    queryKey: keys.metrics(app, deployment?.id, range),
    queryFn: ({ signal }) => getMetrics(hub, app, deployment!.id, range, signal),
    enabled: !!deployment,
    retry: retry,
    retryDelay,
  });
  const unmeasuredNow = !!metrics.data && metrics.data.summaries.length === 0 && (metrics.data.charts ?? []).length === 0;
  const open = !!status.data?.connected && !!deployment && !unmeasuredNow;
  const shown = useHeld(open && !metrics.isLoading && !metrics.error && metrics.data ? metrics.data : null, app);
  const shownRange = useHeld(open && !metrics.isLoading && !metrics.error && metrics.data ? range : null, app) ?? range;
  const consoleUrl = useHeld(metrics.data?.consoleUrl, app);
  const activeMetrics = metrics.data ?? shown;
  // Requests across the page, then the error rate (derived from it) beside latency, token volume, then CPU and memory.
  const charts = activeMetrics?.charts ?? [];
  const requests = charts.find((c) => c.id === 'requests');
  const errorRate = activeMetrics ? errorRateChart(activeMetrics) : null;
  const latency = charts.find((c) => c.id === 'latency');
  // The core scorecards, then the ones the agent's archetype modules add (`operate.kpis`).
  const summaries = activeMetrics ? monitoringSummaries(app, activeMetrics, isFixtureTransport(hub)) : [];
  const rest = [...(errorRate ? [errorRate] : []), ...charts.filter((c) => c.id !== 'requests')];
  // Over HTTP the hub serves no metrics yet (getMetrics answers no summaries and no charts): say so, rather than
  // derive tokens, spend or harness tiles from sample seeds.
  const unmeasured = unmeasuredNow;
  // The turn charts' own read (one cache entry with theirs). While they show turns, they are the page's metrics: no
  // empty state under them, and they receive the error-rate and latency spots with the hub's reason for the visit.
  const turnSeries = useQuery({
    queryKey: turnSeriesKey(app, deployment?.id, range),
    queryFn: ({ signal }) => readTurnSeries(hub, app, deployment!.id, range, signal),
    enabled: !!deployment,
    retry: retry,
    retryDelay,
  });
  const turnsShown = !!turnSeries.data && turnSeries.data.source !== 'local' && totalTurns(turnSeries.data) > 0;
  const attentionSignals = useSignals({ view: 'attention' }).data?.signals;
  const alertSignals = useSignals({ view: 'alerts', agent: app }, { enabled: Boolean(app) }).data?.signals;
  // Error-rate alert threshold comes from an open `cloud-monitoring.alert` signal's `evidence.threshold`.
  const alertSignal = [...(alertSignals ?? []), ...(attentionSignals ?? [])].find(
    (s) =>
      s.agent === app &&
      s.state === 'open' &&
      s.kind === 'cloud-monitoring.alert' &&
      classifyAttentionSignal(s) === 'error-rate' &&
      typeof s.evidence?.threshold === 'number' &&
      Number.isFinite(s.evidence.threshold),
  );
  const alert = typeof alertSignal?.evidence?.threshold === 'number' ? alertSignal.evidence.threshold : undefined;
  const reasonOf = (kind: 'error-rate' | 'latency'): SpotStrip | undefined => {
    const match = (attentionSignals ?? []).find(
      (s) => s.agent === app && s.state === 'open' && classifyAttentionSignal(s) === kind,
    );
    const reason = match ? match.reason.trim() || match.title.trim() : undefined;
    return reason ? { title: reason } : undefined;
  };
  // With no reason from the hub (a Key metrics footer row lands here too), the landing's
  // words (its screen-reader description) say what the turns measure, in the metric charts' words (`stripOf`).
  const measuredOf = (kind: 'error-rate' | 'latency'): SpotStrip | undefined => {
    const doc = turnSeries.data;
    const turns = doc ? totalTurns(doc) : 0;
    if (!doc || !turns) return undefined;
    if (kind === 'error-rate') {
      const rate = doc.buckets.reduce((n, b) => n + b.errors, 0) / turns;
      return { title: accMonitoringErrorRateTitle(formatMetricValue(rate, 'ratio'), alert !== undefined && rate > alert) };
    }
    const p95s = doc.buckets.flatMap((b) => (b.p95_ms === null ? [] : [b.p95_ms]));
    const typical = medianOf(p95s);
    return p95s.length
      ? { title: accMonitoringLatencyTitle(formatMetricValue(p95s[p95s.length - 1], 'ms')), fact: typical !== undefined ? accMonitoringTypical(formatMetricValue(typical, 'ms')) : undefined }
      : undefined;
  };
  const turnSpots: TurnSpots | undefined = unmeasured
    ? { errors: reasonOf('error-rate') ?? measuredOf('error-rate'), latency: reasonOf('latency') ?? measuredOf('latency') }
    : undefined;
  // The deployment's open security incidents: a chart among the turn charts, the Security incidents footer rows' landing.
  const incidentsRead = useQuery({
    queryKey: securityIncidentsKey(app, deployment?.id ?? ''),
    queryFn: ({ signal }) => readSecurityIncidents(hub, app, deployment!.id, signal),
    enabled: !!deployment,
    retry: retry,
    retryDelay,
  });
  const incidents = { doc: incidentsRead.data, failed: !!incidentsRead.error };

  // Action spots: a link targeting error-rate or latency highlights its card.
  const errorNow = lastOf(errorRate);
  const p95Now = lastOf(latency, 'p95') ?? lastOf(latency);
  const p95Typical = medianOf(valuesOf(latency, 'p95'));
  const spotOf = (chart: MetricChart): SpotId | undefined => (chart.id === 'error-rate' ? 'monitoring:error-rate' : chart.id === 'latency' ? 'monitoring:latency' : undefined);
  const stripOf = (chart: MetricChart): SpotStrip | undefined => {
    if (chart.id === 'error-rate' && errorNow !== undefined) {
      const typical = medianOf(valuesOf(chart));
      const over = alert !== undefined && errorNow > alert;
      return {
        title: accMonitoringErrorRateTitle(formatMetricValue(errorNow, 'ratio'), over),
        fact: typical !== undefined ? accMonitoringTypical(formatMetricValue(typical, 'ratio')) : undefined,
      };
    }
    if (chart.id === 'latency' && p95Now !== undefined) {
      return {
        title: accMonitoringLatencyTitle(formatMetricValue(p95Now, 'ms')),
        fact: p95Typical !== undefined ? accMonitoringTypical(formatMetricValue(p95Typical, 'ms')) : undefined,
      };
    }
    return undefined;
  };

  const [inspectTick, setInspectTick] = useState(0);
  const selectAgentWindow = useCallback((next: ChartSelection | null) => {
    setLayerSelection(next ? { layer: 'agent', range: next } : null);
    if (next) setInspectTick((n) => n + 1);
  }, []);
  const selectRuntimeWindow = useCallback((next: ChartSelection | null) => {
    setLayerSelection(next ? { layer: 'runtime', range: next } : null);
    if (next) setInspectTick((n) => n + 1);
  }, []);

  const retryMetrics = useCallback(() => {
    void metrics.refetch();
  }, [metrics]);

  type MonitoringPayload = { kind: 'turns-only' } | { kind: 'metrics'; metrics: MetricsResponse };
  const waitingForTurns = unmeasuredNow && turnSeries.isPending;
  const waitingForMetrics = metrics.isPending && !activeMetrics;
  const metricsSource = useMemo<AsyncSource<MonitoringPayload | null, Error>>(() => {
    if (metrics.error && !activeMetrics) {
      return {
        data: undefined,
        isPending: false,
        error: metrics.error as Error,
        retry: retryMetrics,
      };
    }
    if (waitingForMetrics || waitingForTurns || !activeMetrics) {
      return {
        data: undefined,
        isPending: true,
        isFetching: metrics.isFetching || turnSeries.isFetching,
        error: null,
        retry: retryMetrics,
      };
    }
    if (unmeasuredNow) {
      return {
        data: turnsShown ? { kind: 'turns-only' } : null,
        isPending: false,
        isFetching: metrics.isFetching,
        error: null,
        retry: retryMetrics,
        isEmpty: (value) => value === null,
      };
    }
    return {
      data: { kind: 'metrics', metrics: activeMetrics },
      isPending: false,
      isFetching: metrics.isFetching,
      error: null,
      retry: retryMetrics,
      isEmpty: (value) => value === null,
    };
  }, [metrics.error, metrics.isFetching, activeMetrics, waitingForMetrics, waitingForTurns, turnSeries.isFetching, unmeasuredNow, turnsShown, retryMetrics]);
  const metricsView = useAsyncView(metricsSource, `${app}:${deployment?.id ?? ''}`);
  const readyMetrics = metricsView.kind === 'ready' && metricsView.data?.kind === 'metrics' ? metricsView.data.metrics : null;

  const turns = useTurnCharts({
    id: `${ID}-turns`,
    app,
    deploymentId: deployment?.id ?? '',
    range,
    spots: turnSpots,
    incidents,
    showUnconfiguredIncidents: spotParam === 'monitoring:incidents',
    selection: layerSelection?.layer === 'agent' ? layerSelection.range : null,
    onSelectWindow: deployment ? selectAgentWindow : undefined,
  });

  // A window picked on any Agent or Runtime time-series chart opens the inspector on it: window figures, top errors,
  // slowest traces, and deep links to Deployment Logs or Traces for that window.
  const pickable = (chart: MetricChart) =>
    !!deployment && (chart.id === 'requests' || chart.id === 'error-rate' || chart.id === 'latency');
  const runtimeSelection = layerSelection?.layer === 'runtime' ? layerSelection.range : null;
  const pickOf = (chart: MetricChart) => (pickable(chart) ? { selection: runtimeSelection, onSelectWindow: selectRuntimeWindow } : {});
  const runtimeWindowChart = requests ?? latency ?? errorRate;
  const agentWindowChart: MetricChart | null = useMemo(() => {
    if (!turns.doc?.buckets.length) return null;
    return {
      id: 'turns',
      title: '',
      unit: 'turns',
      kind: 'bars',
      series: [{ name: 'turns', color: 'primary', points: turns.doc.buckets.map((b) => ({ time: b.start, value: b.turns })) }],
    };
  }, [turns.doc]);
  const picked =
    layerSelection?.layer === 'agent'
      ? agentWindowChart && turns.doc
        ? chartWindowOf(agentWindowChart, layerSelection.range, turns.doc.bucket_seconds, 'start')
        : null
      : runtimeWindowChart && activeMetrics && !unmeasured
        ? chartWindowOf(runtimeWindowChart, layerSelection?.range ?? { from: '', to: '' }, activeMetrics.bucketSeconds, 'end')
        : null;
  const timeOf = (ms: number) => formatMetricTime(new Date(ms).toISOString(), range);
  const inspector: PanelHostPanel | null =
    layerSelection && picked && deployment && (layerSelection.layer === 'agent' ? !!turns.doc : !!activeMetrics && !unmeasured)
      ? {
          id: `${ID}-inspector`,
          title: accMonInspectorTitle(timeOf(picked.from), timeOf(picked.to)),
          viewKey: `${layerSelection.layer}|${layerSelection.range.from}|${layerSelection.range.to}`,
          body: (
            <MonitoringWindowInspector
              id={`${ID}-window`}
              app={app}
              deploymentId={deployment.id}
              metrics={activeMetrics}
              turnSeries={turns.doc}
              layer={layerSelection.layer}
              selection={layerSelection.range}
              window={picked}
            />
          ),
        }
      : null;

  const chartCard = (chart: MetricChart, width: BoardWidth, ready: MetricsResponse): BoardCard => {
    const spotId = spotOf(chart);
    const totals = chart.id === 'error-rate' ? requestTotals(ready) : null;
    const fiveXx = chart.id === 'error-rate' ? (ready.charts.find((c) => c.id === 'requests')?.series.find((s) => s.name === '5xx')?.points ?? []) : null;
    const formatRatioReadout =
      chart.id === 'error-rate' && totals
        ? (index: number) => {
            const pt = chart.series[0]?.points[index];
            if (!pt) return null;
            const time = formatMetricTime(pt.time, shownRange);
            const total = totals[index];
            if (!total) return accMonNoTrafficReadout(time, 'requests');
            const errs = Math.round(fiveXx?.[index]?.value ?? 0);
            return accMonRatioReadout(time, formatMetricValue(pt.value ?? 0, 'ratio'), errs, Math.round(total), 'request', 'requests');
          }
        : undefined;
    return {
      key: `metric:${chart.id}`,
      label: chart.title,
      width,
      spot: spotId ? { id: spotId, strip: stripOf(chart) } : undefined,
      render: ({ className, handle }) => (
        <MetricChartCard
          className={className}
          handle={handle}
          id={`${ID}-chart-${chart.id}`}
          chart={chart}
          range={shownRange}
          emphasis={chart.id === 'latency' ? 'p95' : undefined}
          reference={chart.id === 'error-rate' ? alertReference(alert) : undefined}
          takeaway={
            chart.id === 'error-rate'
              ? errorTakeaway(chart, shownRange, alert)
              : chart.id === 'latency'
                ? latencyTakeaway(ready) || undefined
                : chart.id === 'token-volume'
                  ? tokenVolumeTakeaway(ready)
                  : undefined
          }
          takeawayHover={chart.id === 'token-volume' ? sampleDataHoverOf('data-acc-caption-hovercard') : undefined}
          mark={chart.id === 'error-rate' ? errorTakeawayMark(chart, alert) : undefined}
          formatReadout={formatRatioReadout}
          {...pickOf(chart)}
        />
      ),
    };
  };

  const hasAgent = turns.cards.length > 0;
  const hasInstancesChart = rest.some((c) => c.id === 'instances');
  const hasCpuMemCharts = rest.some((c) => c.id === 'cpu') && rest.some((c) => c.id === 'memory');
  const runtimeWidthFor = (chart: MetricChart): BoardWidth =>
    hasInstancesChart && hasCpuMemCharts && (chart.id === 'cpu' || chart.id === 'memory' || chart.id === 'instances')
      ? 'third'
      : 'half';
  const runtimeCards: BoardCard[] = readyMetrics
    ? [
        ...(requests ? [chartCard(requests, 'full', readyMetrics)] : []),
        ...rest.map((chart) => chartCard(chart, runtimeWidthFor(chart), readyMetrics)),
      ]
    : [];
  const hasRuntime = runtimeCards.length > 0;

  // Keep Peak instances on Runtime-only views; dual-layer views lead with Requests, Errors, Latency, Tokens, Cost.
  const topSummaries = readyMetrics
    ? hasAgent
      ? summaries.filter((s) => s.id !== 'instances')
      : summaries
    : [];
  const traceKpis = traceKpiTiles(turns.doc, {
    hasCloudMetrics: topSummaries.length > 0,
    existingSummaryIds: new Set(topSummaries.map((s) => s.id)),
    alert,
  });
  const hasKpis = topSummaries.length > 0 || traceKpis.length > 0;

  const runtimeErrors = readyMetrics?.summaries.find((s) => s.id === 'errors')?.value ?? 0;
  const runtimeTabDetail = alertSignal
    ? ACC_MON_TAB_ALERT
    : runtimeErrors > 0
      ? accMonTabServerErrors(runtimeErrors)
      : undefined;
  const layerTabs: SubTab[] = [
    ...(hasAgent ? [{ key: 'agent', title: ACC_MON_TAB_AGENT }] : []),
    ...(hasRuntime ? [{ key: 'runtime', title: ACC_MON_TAB_RUNTIME, ...(runtimeTabDetail ? { detail: runtimeTabDetail } : {}) }] : []),
  ];
  const spotDefaultTab: 'agent' | 'runtime' =
    (spotParam === 'monitoring:error-rate' || spotParam === 'monitoring:latency') && hasRuntime && !unmeasured
      ? 'runtime'
      : spotParam === 'monitoring:incidents' && hasAgent
        ? 'agent'
        : hasAgent
          ? 'agent'
          : 'runtime';
  const activeLayer: 'agent' | 'runtime' =
    pickedTab && layerTabs.some((t) => t.key === pickedTab) ? pickedTab : spotDefaultTab;
  const currentLayerTab = layerTabs.find((t) => t.key === activeLayer);
  const activeBoardCards = activeLayer === 'agent' ? turns.cards : runtimeCards;
  const activeBoardStore = activeLayer === 'agent' ? 'monitoring-board-agent' : 'monitoring-board-runtime';

  return (
    <Workbench inspector={inspector} onCloseInspector={() => setLayerSelection(null)} openSignal={inspectTick} storageKey="adk.monitoringInspectorWidth">
      <PageFrame
      id={ID}
      title={ADK_NAV_MONITORING}
      actions={deployment && <Freshness id={ID} updatedAt={metrics.dataUpdatedAt} refreshing={metrics.isFetching} onRefresh={retryMetrics} />}
      controls={deployment && <RangeMenu id={`${ID}-range`} value={range} options={RANGES} onChange={setRange} />}
      environment={deployment && <EnvPicker id={`${ID}-env`} app={app} deployments={deployments} value={deployment.id} onChange={select} />}
      primary={
        deployment && (
          <>
            <OperateHeaderControl>
              <Button
                id={`${ID}-open-logs`}
                variant="on-surface"
                size="ui-small"
                icon={<Icon>description</Icon>}
                onClick={() => navigate(ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS, { view: 'logs', deployment: deployment.id })}
              >
                {ACC_MONITORING_OPEN_LOGS}
              </Button>
            </OperateHeaderControl>
            {consoleUrl && (
              <OperateHeaderControl>
                <Button
                  id={`${ID}-console`}
                  variant="on-surface"
                  size="ui-small"
                  trailingIcon={<Icon>open_in_new</Icon>}
                  href={consoleUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {ADK_PAGE_OPEN_CONSOLE}
                </Button>
              </OperateHeaderControl>
            )}
          </>
        )
      }
    >
      <OperateGate id={ID} app={app} scene="monitoring" connected={!!status.data?.connected} loading={status.isLoading || deploymentsLoading} hasDeployments={deployments.length > 0}>
        {deployment && (
          <section className={cn('flex flex-col', MONITORING_GAP)}>
            {hasKpis && (
              <TileGroup id={`${ID}-kpis`} label={ACC_MON_KPI_GROUP_LABEL} minWidth="page">
                {topSummaries.map((s) => (
                  <SummaryTile
                    key={`summary:${s.id}`}
                    id={`${ID}-summary-${s.id}`}
                    summary={s}
                    metrics={readyMetrics!}
                    app={app}
                    range={shownRange}
                    alert={alert}
                  />
                ))}
                {traceKpis.map((k) => (
                  <MonitoringKpiTile key={`kpi:${k.id}`} id={`${ID}-kpi-${k.id}`} kpi={k} range={range} />
                ))}
              </TileGroup>
            )}
            {turns.status}
            <AsyncSurface
              id={ID}
              view={metricsView}
              resetKey={`${app}:${deployment.id}`}
              loading={{
                id: `${ID}-metrics-loading`,
                shape: 'cards',
                label: ADK_PAGE_LOADING,
                nested: true,
                skeleton: <MonitoringSkeleton />,
              }}
              error={(err, retryFn) => (
                <ErrorState id={`${ID}-error`} message={ADK_PAGE_LOAD_FAILED.replace('{message}', err.message)} onRetry={retryFn} />
              )}
              empty={{
                id: `${ID}-unmeasured`,
                scene: 'monitoring',
                scope: 'page',
                title: ADK_MONITORING_UNMEASURED_TITLE,
                body: ADK_MONITORING_UNMEASURED_BODY,
                action: { label: ACC_EMPTY_REFRESH, onClick: retryMetrics },
              }}
            >
              {/* Ready: the tiles and charts are cards on the board below. */}
              {() => null}
            </AsyncSurface>
            <SubTabs
              id={`${ID}-layers`}
              label={ACC_MON_TABS_LABEL}
              look="underline"
              tabs={layerTabs}
              current={currentLayerTab}
              onOpen={(tab) => {
                setPickedTab(tab.key as 'agent' | 'runtime');
                setLayerSelection(null);
              }}
            />
            <div {...subTabPanelProps(`${ID}-layers`, layerTabs, currentLayerTab)}>
              <MonitoringBoard id={ID} storageKey={activeBoardStore} cards={activeBoardCards} delay={sectionDelay(1)} />
            </div>
            {readyMetrics &&
              archetypesFor(app).modules.flatMap((m) =>
                (m.operate?.monitoringSections ?? [])
                  .filter((s) => !s.matches || s.matches(app))
                  .map((s) => <s.Component key={`${m.id}-${s.id}`} id={`${ID}-${m.id}`} app={app} />),
              )}
          </section>
        )}
      </OperateGate>
    </PageFrame>
    </Workbench>
  );
};

export default MonitoringView;
