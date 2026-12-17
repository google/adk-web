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

import React, { useState } from 'react';
import type { MetricSummary, MetricsRange, MetricsResponse } from '../../platform/core/adkTypes.ts';
import type { VizDirection, VizTone } from '../../ui/shared/dataviz/viz.ts';
import { VizDelta, VizSparkline } from '../../ui/shared/dataviz/VizParts.tsx';
import { fill } from '../../platform/shared/evalFormat.ts';
import { ACC_CARD_FIGURE, ACC_CARD_MUTED } from '../../ui/shared/card.ts';
import { cn } from '../../lib/utils.ts';
import { TileGroupTile, type TileHover } from '../../sdk/patterns/tile-group/TileGroup.tsx';
import type { StatusHover } from '../../platform/shared/calm/StatusCard.tsx';
import { formatMetricTime, formatMetricValue } from './MetricChartCard.tsx';
import { errorRateDelta, summaryHoverOf, summaryRestText, summarySpark, summarySparkTimes, summaryValue } from './monitoringModel.ts';
import { ADK_METRICS_SPARK_ARIA, ADK_METRICS_VS_BEFORE } from '../../copy.ts';

/** VizDelta draws Body S with a medium amount; in a tile it takes the tile's Body M in one weight (two type styles per card). */
const DELTA_BODY_M = '!text-[length:var(--Font-size-Body-M,15px)] !leading-5 [&_span]:!font-normal';

export interface MonitoringKpi {
  id: string;
  title: string;
  value: string;
  unit?: string;
  delta?: { direction: VizDirection; tone: VizTone; amount: string } | null;
  spark?: (number | undefined)[] | null;
  sparkTimes?: readonly string[];
  sparkUnit: string;
  alert?: number;
  overIsBad?: boolean;
  rest?: string;
  hover?: StatusHover;
}

/**
 * One Monitoring headline scorecard inside a `TileGroup`: the title (Emphasized Body M), the hero figure
 * (Headline S) with optional unit and delta, an interactive sparkline with sparse-point dots, and one muted rest line.
 * Provenance lives strictly in `HoverCard` triggers on the title and figure.
 */
export const MonitoringKpiTile: React.FC<{
  id: string;
  kpi: MonitoringKpi;
  range: MetricsRange;
}> = ({ id, kpi, range }) => {
  const [skim, setSkim] = useState<number | null>(null);
  const spark = kpi.spark ?? null;
  const times = kpi.sparkTimes ?? [];
  const latest = spark ? [...spark].reverse().find((v) => v !== undefined) : undefined;
  const skimmed = skim !== null ? spark?.[skim] : undefined;
  const readout =
    skim !== null && skimmed !== undefined && times[skim]
      ? `${formatMetricTime(times[skim], range)}: ${formatMetricValue(skimmed, kpi.sparkUnit)}`
      : null;

  const figure = (
    <>
      <span className={ACC_CARD_FIGURE}>{kpi.value}</span>
      {kpi.unit && <span className={ACC_CARD_MUTED}>{kpi.unit}</span>}
    </>
  );

  const tileHover: TileHover | undefined = kpi.hover
    ? {
        title: kpi.hover.title ?? kpi.title,
        subtitle: kpi.hover.meta,
        bullets: kpi.hover.bullets,
        marker: kpi.hover.marker,
      }
    : undefined;

  return (
    <TileGroupTile
      id={id}
      title={kpi.title}
      figure={figure}
      figureProps={{ 'data-acc-summary-figure': '' }}
      figureTrailing={kpi.delta ? <VizDelta id={`${id}-delta`} {...kpi.delta} context={ADK_METRICS_VS_BEFORE} className={DELTA_BODY_M} /> : undefined}
      hover={tileHover}
    >
      {spark && spark.some((v) => v !== undefined) ? (
        <VizSparkline
          className="mt-auto"
          values={spark}
          min={0}
          reference={kpi.alert}
          overIsBad={kpi.overIsBad}
          onSkim={setSkim}
          label={fill(ADK_METRICS_SPARK_ARIA, { label: kpi.title, value: latest === undefined ? '\u2013' : formatMetricValue(latest, kpi.sparkUnit) })}
        />
      ) : (
        <span aria-hidden className="mt-auto h-8" />
      )}
      <span data-viz-readout-slot="" className={cn('block h-5 truncate tabular-nums', ACC_CARD_MUTED)} aria-live={skim !== null ? 'polite' : 'off'}>
        {readout ?? (kpi.rest || '\u00a0')}
      </span>
    </TileGroupTile>
  );
};

/**
 * Maps a Cloud Monitoring `MetricSummary` onto `MonitoringKpiTile`.
 */
export const SummaryTile: React.FC<{
  id: string;
  summary: MetricSummary;
  metrics: MetricsResponse;
  app?: string;
  range: MetricsRange;
  alert?: number;
}> = ({ id, summary, metrics, range, alert }) => {
  const { value, unit } = summaryValue(summary);
  const spark = summarySpark(metrics, summary);
  const sparkTimes = summarySparkTimes(metrics, summary);
  const delta = summary.id === 'errors' ? errorRateDelta(summary) : null;
  const sparkUnit = summary.id === 'errors' ? 'ratio' : summary.unit;
  const rest = summaryRestText(summary, metrics);
  const hover = summaryHoverOf(summary);
  return (
    <MonitoringKpiTile
      id={id}
      range={range}
      kpi={{
        id: summary.id,
        title: summary.label,
        value,
        unit: unit || undefined,
        delta,
        spark,
        sparkTimes,
        sparkUnit,
        alert: summary.id === 'errors' ? alert : undefined,
        overIsBad: summary.id === 'errors',
        rest,
        hover,
      }}
    />
  );
};
