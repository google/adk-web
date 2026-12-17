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

import React from 'react';
import { cn } from '../../../lib/utils.ts';
import { ChartCard } from '../../../sdk/patterns/chart-card/ChartCard.tsx';
import { skimBucketAt } from '../../../sdk/core/focus/skim.ts';
import { useSkim } from '../../../sdk/react/useSkim.ts';
import { useVizWidth, VizSkeleton } from '../../../ui/shared/dataviz/VizParts.tsx';
import { VIZ_DASH, VIZ_DOT_R, VIZ_INK, VIZ_STROKE, VIZ_TICK } from '../../../ui/shared/dataviz/viz.ts';
import { InlineEditableTitle } from '../../../platform/shared/InlineEditableTitle.tsx';
import {
  ACC_VIEW_RENAME_WIDGET,
  ACC_VIEW_SERIES_EMPTY,
  ACC_VIEW_WIDGET_LOADING,
} from '../../../copy.ts';
import { ViewWidgetHeaderControls, type ViewWidgetFrameProps } from './KpiStatWidget.tsx';

const PLOT_H = 128;
const AXIS_H = 20;
const PAD_X = 8;
const PAD_Y = 8;

export const TimeSeriesWidget: React.FC<ViewWidgetFrameProps> = ({
  id,
  title,
  reading,
  className,
  handle,
  customizing,
  onEdit,
  onRemove,
  onRenameTitle,
}) => {
  const series = reading.series ?? [];
  const [plotRef, measuredW] = useVizWidth<HTMLDivElement>();
  const svgW = Math.max(measuredW || 360, 120);
  const svgH = PLOT_H - AXIS_H;
  const innerW = svgW - PAD_X * 2;
  const innerH = svgH - PAD_Y * 2;

  const skim = useSkim({
    count: series.length,
    disabled: series.length === 0,
  });

  const values = series.map((p) => p.value);
  const minVal = values.length > 0 ? Math.min(...values) : 0;
  const maxVal = values.length > 0 ? Math.max(...values) : 1;
  const span = maxVal - minVal || 1;

  const coords = series.map((pt, i) => {
    const x = PAD_X + (series.length > 1 ? (i / (series.length - 1)) * innerW : innerW / 2);
    const y = PAD_Y + (1 - (pt.value - minVal) / span) * innerH;
    return { x, y, label: pt.label, value: pt.value, displayValue: pt.displayValue };
  });

  const linePath = coords
    .map((pt, i) => `${i === 0 ? 'M' : 'L'}${pt.x.toFixed(1)},${pt.y.toFixed(1)}`)
    .join(' ');
  const areaPath =
    coords.length > 0
      ? `${linePath} L${coords[coords.length - 1]!.x.toFixed(1)},${(svgH - PAD_Y).toFixed(1)} L${coords[0]!.x.toFixed(1)},${(svgH - PAD_Y).toFixed(1)} Z`
      : '';

  const activePoint = skim.active !== null ? coords[skim.active] : undefined;
  const latestPoint = coords[coords.length - 1];
  const focusPoint = activePoint ?? latestPoint;
  const readout =
    activePoint !== undefined
      ? `${activePoint.label}: ${activePoint.displayValue ?? (Number.isInteger(activePoint.value) ? activePoint.value : activePoint.value.toFixed(2))}`
      : null;
  const emptyPlotMessage = reading.unreadReason || ACC_VIEW_SERIES_EMPTY;

  return (
    <ChartCard
      id={id}
      title={
        onRenameTitle ? (
          <InlineEditableTitle
            id={`${id}-inline-title`}
            value={title}
            ariaLabel={ACC_VIEW_RENAME_WIDGET}
            allowEmpty
            onCommit={onRenameTitle}
          />
        ) : (
          title
        )
      }
      caption={reading.displayValue}
      captionHover={{ title, bullets: [reading.basisLabel] }}
      readout={readout}
      label={title}
      skim={skim}
      focusable={series.length > 0}
      height={PLOT_H}
      plotRef={plotRef}
      bucketAt={(offsetX) =>
        skimBucketAt(offsetX, {
          start: PAD_X,
          step: innerW / Math.max(series.length, 1),
          count: series.length,
        })
      }
      className={cn('group/view-card', className)}
      end={
        <ViewWidgetHeaderControls
          id={id}
          customizing={customizing}
          onEdit={onEdit}
          onRemove={onRemove}
          handle={handle}
        />
      }
    >
      {coords.length > 0 ? (
        <div className="flex flex-col">
          <svg width={svgW} height={svgH} viewBox={`0 0 ${svgW} ${svgH}`} className="block w-full overflow-visible">
            <line
              x1={PAD_X}
              y1={svgH - PAD_Y}
              x2={svgW - PAD_X}
              y2={svgH - PAD_Y}
              stroke={VIZ_INK.grid}
              strokeDasharray={VIZ_DASH.grid}
            />
            <line
              x1={PAD_X}
              y1={svgH / 2}
              x2={svgW - PAD_X}
              y2={svgH / 2}
              stroke={VIZ_INK.grid}
              strokeDasharray={VIZ_DASH.grid}
            />
            {activePoint && (
              <line
                x1={activePoint.x}
                y1={PAD_Y}
                x2={activePoint.x}
                y2={svgH - PAD_Y}
                stroke={VIZ_INK.baseline}
                strokeDasharray={VIZ_DASH.grid}
              />
            )}
            {areaPath && <path d={areaPath} fill={VIZ_INK.accentWash} />}
            {linePath && <path d={linePath} fill="none" stroke={VIZ_INK.accent} strokeWidth={VIZ_STROKE.line} />}
            {focusPoint && <circle cx={focusPoint.x} cy={focusPoint.y} r={VIZ_DOT_R} fill={VIZ_INK.accent} />}
          </svg>
          <div className={cn('flex h-5 items-center justify-between px-2', VIZ_TICK, 'text-ui-on-surface-variant')}>
            <span>{series[0]?.label ?? ''}</span>
            <span>{series[series.length - 1]?.label ?? ''}</span>
          </div>
        </div>
      ) : reading.loading ? (
        <VizSkeleton kind="line" height={PLOT_H} label={ACC_VIEW_WIDGET_LOADING} />
      ) : (
        <div className="flex h-full items-center justify-center px-4 text-center">
          <span className="body-medium text-ui-on-surface-variant">{emptyPlotMessage}</span>
        </div>
      )}
    </ChartCard>
  );
};
