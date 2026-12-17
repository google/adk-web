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

import React, { useCallback, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ACC_CARD, ACC_CARD_HEADER, ACC_CARD_TITLE } from '../../../ui/shared/card.ts';
import { SkeletonLine } from '../../../ui/feedback/Skeleton.tsx';
import { VizSkeleton } from '../../../ui/shared/dataviz/VizParts.tsx';
import { retry, retryDelay, useAppNavigate } from '../../../platform/core/state.ts';
import { ROUTES } from '../../../routes.ts';
import type { MetricsRange } from '../../../platform/core/adkTypes.ts';
import { AsyncSurface, type AsyncSource } from '../../../platform/asyncState/index.ts';
import { ErrorState } from '../../../platform/shared/PageFrame.tsx';
import { MetricChartCard } from '../MetricChartCard.tsx';
import type { BoardCard } from '../MonitoringBoard.tsx';
import type { ChartSelection } from '../monitoringWindow.ts';
import { incidentsChart, incidentsSpotStrip } from '../monitoringIncidents.ts';
import { readTurnSeries, totalTurns, turnCharts, turnSeriesKey, type TurnChart } from './turnSeries.ts';
import { useHubClient } from '../../../platform/query/index.ts';
import type { SecurityIncidentsDoc, TraceSeriesDoc } from '../../../hub/index.ts';
import { ACC_TEXT_ACTION } from '../../../ui/shared/hoverInk.ts';
import type { SpotStrip } from '../../../ui/shared/Spot.tsx';
import type { SpotId } from '../../../ui/shared/spot.ts';
import { cn } from '../../../lib/utils.ts';
import {
  ACC_EMPTY_REFRESH,
  ACC_TURNS_READ_DETAILS,
  ACC_TURNS_READ_FAILED,
  ADK_PAGE_GO_DEPLOY,
  ADK_PAGE_LOADING,
  ADK_TURNS_EMPTY_BODY,
  ADK_TURNS_NOT_READ_BODY,
  ADK_TURNS_NOT_READ_TITLE,
  ADK_TURNS_EMPTY_TITLE,
  ADK_TURNS_NOT_DEPLOYED_BODY,
  ADK_TURNS_NOT_DEPLOYED_TITLE,
} from '../../../copy.ts';

/** The spot a Fix the error rate or Fix the latency link lands on, when these charts hold the page's errors and latency. */
const SPOT_OF: Record<string, { id: SpotId; key: 'errors' | 'latency' }> = {
  errors: { id: 'monitoring:error-rate', key: 'errors' },
  latency: { id: 'monitoring:latency', key: 'latency' },
};

/** The turn charts as the spots' receivers (no production metrics to hold them), each with the hub's reason when it gave one. */
export type TurnSpots = Partial<Record<'errors' | 'latency', SpotStrip>>;

/** The agent's security incidents read (`monitoringIncidents.ts`): their chart joins the board once it has answered. */
export interface TurnIncidents {
  doc?: SecurityIncidentsDoc;
  failed: boolean;
}

/**
 * Monitoring's turn charts: the selected deployment's own turns over the page's range, bucketed by the hub
 * (`trace-series/v1`). Turns across the board, then errors beside p50 and p95 latency, then tokens when the source counts
 * them; every card joins the page's one connected group (`MonitoringBoard`). No notes under the
 * charts: a hub note or a failed read opens under Details. Not
 * deployed (`source: local`) or no turns in the range: an empty state, never sample bars.
 * `spots`: the errors and latency charts receive the error-rate and latency spots (Monitoring passes it while the hub
 * serves no production metrics, whose charts receive them otherwise). `incidents`: the Security incidents chart follows
 * Tokens on the same buckets and holds the `monitoring:incidents` spot; it stays when the
 * range has no turns, beside the empty state, since incidents don't come from turns.
 *
 * Returns the cards for the board and the status the page shows over it: the loading skeleton, the read error or the
 * empty state, and the Details of a read the hub annotated.
 */
export function useTurnCharts({
  id,
  app,
  deploymentId,
  range,
  spots,
  incidents,
  showUnconfiguredIncidents = false,
  selection = null,
  onSelectWindow,
}: {
  id: string;
  app: string;
  /** Empty while the page has no deployment: nothing is read. */
  deploymentId: string;
  range: MetricsRange;
  spots?: TurnSpots;
  incidents?: TurnIncidents;
  /** Keep Security incidents card visible even when unconfigured (e.g. `?spot=monitoring:incidents`). */
  showUnconfiguredIncidents?: boolean;
  selection?: ChartSelection | null;
  onSelectWindow?: (selection: ChartSelection | null) => void;
}): { cards: BoardCard[]; status: React.ReactNode; doc: TraceSeriesDoc | undefined } {
  const hub = useHubClient();
  const navigate = useAppNavigate();
  const series = useQuery({
    queryKey: turnSeriesKey(app, deploymentId || undefined, range),
    queryFn: ({ signal }) => readTurnSeries(hub, app, deploymentId, range, signal),
    enabled: !!deploymentId,
    retry: retry,
    retryDelay,
  });
  const doc = series.error ? undefined : series.data;
  const charted = !!doc && doc.source !== 'local' && totalTurns(doc) > 0;
  const charts = charted ? turnCharts(doc, range) : [];
  const includeIncidents =
    !!doc &&
    doc.source !== 'local' &&
    !!incidents &&
    (Boolean(incidents.doc?.reported) || incidents.failed || showUnconfiguredIncidents);
  const incidentsTurn = includeIncidents ? incidentsChart(incidents!, doc!) : null;
  const cardOf = (c: TurnChart): BoardCard => {
    const turnSpot = spots ? SPOT_OF[c.chart.id] : undefined;
    const pickable = !!onSelectWindow && c.chart.id !== 'incidents';
    return {
      key: `turns:${c.chart.id}`,
      label: c.chart.title,
      // Turns runs across the board; every other turn chart takes half a row.
      width: c.chart.id === 'turns' ? 'full' : 'half',
      spot:
        c.chart.id === 'incidents' && incidents
          ? { id: 'monitoring:incidents', strip: incidentsSpotStrip(incidents) }
          : turnSpot
            ? { id: turnSpot.id, strip: spots?.[turnSpot.key] }
            : undefined,
      render: ({ className, handle }) => (
        <MetricChartCard
          className={className}
          id={`${id}-chart-${c.chart.id}`}
          chart={c.chart}
          range={range}
          takeaway={c.takeaway}
          emphasis={c.emphasis}
          inks={c.inks}
          formatReadout={c.formatReadout}
          selection={pickable ? selection : undefined}
          onSelectWindow={pickable ? onSelectWindow : undefined}
          handle={handle}
        />
      ),
    };
  };
  const cards = [...charts, ...(incidentsTurn ? [incidentsTurn] : [])].map(cardOf);

  // The reason a read failed is for the details below the card, never the page body.
  const failure = series.error ? [(series.error as Error).message] : null;
  const retrySeries = useCallback(() => {
    void series.refetch();
  }, [series]);
  const turnSource = useMemo<AsyncSource<TraceSeriesDoc, Error>>(
    () => ({
      data: series.error ? undefined : series.data,
      isPending: series.isPending,
      isFetching: series.isFetching,
      error: (series.error as Error | null) ?? null,
      retry: retrySeries,
      isEmpty: (d) => d.source === 'local' || totalTurns(d) === 0,
    }),
    [series.error, series.isPending, series.isFetching, series.data, retrySeries],
  );

  const raw = failure ?? doc?.notes ?? [];
  const status = (
    <>
      <AsyncSurface
        id={id}
        source={turnSource}
        resetKey={`${app}:${deploymentId}:${range}`}
        loading={{
          id: `${id}-loading`,
          label: ADK_PAGE_LOADING,
          nested: true,
          // The chart card it will be: its title a bone, then the bars' ghost, whose glint runs in the bars.
          wrap: () => (
            <div className={ACC_CARD} role="status" aria-label={ADK_PAGE_LOADING}>
              <div className={ACC_CARD_HEADER}>
                <SkeletonLine className={ACC_CARD_TITLE} width={120} />
              </div>
              <VizSkeleton kind="bars" height={180} label={ADK_PAGE_LOADING} className="mt-4" />
            </div>
          ),
        }}
        error={(_err, retryFn) => <ErrorState id={`${id}-error`} message={ACC_TURNS_READ_FAILED} onRetry={retryFn} scope="section" />}
        empty={() =>
          doc?.source === 'local'
            ? {
                id: `${id}-not-deployed`,
                scene: 'monitoring',
                scope: 'section',
                title: ADK_TURNS_NOT_DEPLOYED_TITLE,
                body: ADK_TURNS_NOT_DEPLOYED_BODY,
                action: { label: ADK_PAGE_GO_DEPLOY, onClick: () => navigate(ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS, { app }) },
              }
            : doc && !doc.complete
              ? {
                  id: `${id}-not-read`,
                  scene: 'monitoring',
                  scope: 'section',
                  title: ADK_TURNS_NOT_READ_TITLE,
                  body: ADK_TURNS_NOT_READ_BODY,
                  action: { label: ACC_EMPTY_REFRESH, onClick: retrySeries },
                }
              : {
                  id: `${id}-empty`,
                  scene: 'monitoring',
                  scope: 'section',
                  title: ADK_TURNS_EMPTY_TITLE,
                  body: ADK_TURNS_EMPTY_BODY,
                  action: { label: ACC_EMPTY_REFRESH, onClick: retrySeries },
                }
        }
      >
        {/* Ready: the charts are cards on the page's board. */}
        {() => null}
      </AsyncSurface>
      {raw.length > 0 && (
        <details id={`${id}-details`} className="ps-4 body-small text-ui-on-surface-variant">
          <summary className={cn(ACC_TEXT_ACTION, 'list-none [&::-webkit-details-marker]:hidden')}>{ACC_TURNS_READ_DETAILS}</summary>
          <ul className="flex flex-col gap-1">
            {raw.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
  return { cards, status, doc };
}
