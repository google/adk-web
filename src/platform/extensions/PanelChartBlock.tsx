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
 * Extension `chart` panel block built on ACC's `ChartCard` (`sdk/patterns/chart-card`), `useSkim`, and `viz.ts`
 * tokens so extension time-series charts share the same hover guideline, keyboard skim, axis ticks, and color rules
 * as core Monitoring and View charts.
 */
import React, { useMemo } from 'react';
import { cn } from '../../lib/utils.ts';
import type { PanelChartBlock as PanelChartBlockType, PanelChartSeries, PanelScorecardSegmentTone } from '../../hub/index.ts';
import { ChartCard } from '../../sdk/patterns/chart-card/ChartCard.tsx';
import { skimBucketAt } from '../../sdk/core/focus/skim.ts';
import { useSkim } from '../../sdk/react/useSkim.ts';
import { HeaderIconButton } from '../../ui/shared/HeaderIconButton.tsx';
import { InlineDeleteGlyph } from '../../ui/shared/InlineDeleteButton.tsx';
import { useVizWidth } from '../../ui/shared/dataviz/VizParts.tsx';
import {
  VIZ_DASH,
  VIZ_DOT_R,
  VIZ_INK,
  VIZ_SERIES,
  VIZ_STROKE,
  VIZ_TICK,
  vizNiceMax,
  vizTicks,
} from '../../ui/shared/dataviz/viz.ts';
import { ACC_CARD_FILL } from '../../ui/shared/card.ts';
import { ACC_PANEL_CHART_EMPTY, accCardDeleteLabel } from '../../copy.ts';

const PLOT_H = 168;
const AXIS_H = 22;
const AXIS_W = 46;
const PAD_TOP = 10;
const PAD_RIGHT = 10;

const TONE_INK: Record<PanelScorecardSegmentTone, string> = {
  accent: VIZ_INK.accent,
  positive: VIZ_INK.good,
  warning: VIZ_INK.warning,
  error: VIZ_INK.bad,
  neutral: VIZ_INK.secondary,
};

function seriesInk(series: PanelChartSeries, index: number): string {
  if (series.tone && TONE_INK[series.tone]) return TONE_INK[series.tone];
  return VIZ_SERIES[index % VIZ_SERIES.length] ?? VIZ_INK.accent;
}

export function formatChartValue(v: number, unit?: string): string {
  if (!Number.isFinite(v)) return '0';
  if (unit === '%') return `${+v.toFixed(1)}%`;
  const abs = Math.abs(v);
  if (unit === 'tokens') {
    if (abs >= 1_000_000_000) return `${(v / 1_000_000_000).toFixed(1)}B`;
    if (abs >= 1_000_000) return `${(v / 1_000_000).toFixed(1)}M`;
    if (abs >= 1_000) return `${(v / 1_000).toFixed(1)}K`;
    return `${Math.round(v)}`;
  }
  if (abs >= 1_000_000) return `${(v / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${(v / 1_000).toFixed(1)}K`;
  return Number.isInteger(v) ? String(v) : String(+v.toFixed(1));
}

function tickIndices(count: number, plotW: number): number[] {
  if (count <= 0) return [];
  if (count === 1) return [0];
  const maxTicks = plotW < 220 ? 3 : plotW < 340 ? 4 : 5;
  const n = Math.min(count, maxTicks);
  const picked: number[] = [];
  for (let k = 0; k < n; k++) {
    const idx = Math.round((k / (n - 1)) * (count - 1));
    if (!picked.includes(idx)) picked.push(idx);
  }
  return picked;
}

export interface PanelChartBlockProps {
  id: string;
  block: PanelChartBlockType;
  /** Active range id from a panel-level range selector; matches `block.views[*].id` when present. */
  activeRange?: string;
  /** Render without outer card chrome when placed inside a unified multi-chart card. */
  frameless?: boolean;
  /** Drag handle supplied by `ConnectedColumns` when this chart can be reordered. */
  handle?: React.ReactNode;
  /** True while the parent chart section is in inline edit mode (keeps drag handle and dismiss action visible). */
  editing?: boolean;
  /** Hides this chart card from the section (offered during inline edit mode). */
  onDismiss?: () => void;
  /** Additional classes applied to the `ChartCard` frame (e.g. `rounded-card flex-1`). */
  cardClassName?: string;
  /** Additional classes on the outer wrapper. */
  className?: string;
}

export const PanelChartBlock: React.FC<PanelChartBlockProps> = ({
  id,
  block,
  activeRange,
  frameless = false,
  handle,
  editing = false,
  onDismiss,
  cardClassName,
  className,
}) => {
  const [plotRef, measuredW] = useVizWidth<HTMLDivElement>();
  const washId = `panel-chart-wash-${React.useId().replace(/:/g, '')}`;

  const activeView = useMemo(() => {
    const views = block.views;
    if (!views || views.length === 0) return null;
    if (activeRange) {
      const matched = views.find((v) => v.id === activeRange);
      if (matched) return matched;
    }
    if (block.default_view) {
      const matched = views.find((v) => v.id === block.default_view);
      if (matched) return matched;
    }
    return views[0] ?? null;
  }, [block.views, block.default_view, activeRange]);

  const series = useMemo(
    () => (activeView ? activeView.series : (block.series ?? [])),
    [activeView, block.series],
  );
  const summary = activeView?.summary ?? block.summary;
  const bucketCount = series[0]?.points.length ?? 0;

  const skim = useSkim({
    count: bucketCount,
    disabled: bucketCount === 0,
  });

  const svgW = Math.max(measuredW || 360, 200);
  const chartH = PLOT_H - AXIS_H;
  const innerH = Math.max(24, chartH - PAD_TOP - 4);
  const plotW = Math.max(40, svgW - AXIS_W - PAD_RIGHT);

  const maxVal = useMemo(() => {
    let hi = 0;
    for (const s of series) {
      for (const pt of s.points) {
        if (Number.isFinite(pt.v) && pt.v > hi) hi = pt.v;
      }
    }
    return vizNiceMax(hi);
  }, [series]);

  const yTicks = useMemo(() => vizTicks(maxVal), [maxVal]);
  const xTicks = useMemo(() => tickIndices(bucketCount, plotW), [bucketCount, plotW]);

  const xOf = (i: number) =>
    AXIS_W + (bucketCount > 1 ? (i / (bucketCount - 1)) * plotW : plotW / 2);
  const yOf = (v: number) => PAD_TOP + (1 - Math.max(0, v) / (maxVal || 1)) * innerH;
  const baseY = PAD_TOP + innerH;

  const hasData = series.some((s) => s.points.some((p) => Number.isFinite(p.v)));

  const readout = useMemo(() => {
    if (skim.active === null || !hasData) return null;
    const idx = skim.active;
    const bucketLabel = series[0]?.points[idx]?.label;
    if (!bucketLabel) return null;
    const parts = series.map((s) => {
      const pt = s.points[idx];
      const val = pt ? formatChartValue(pt.v, block.unit) : '0';
      return series.length > 1 ? `${s.name} ${val}` : val;
    });
    return `${bucketLabel}: ${parts.join(', ')}`;
  }, [skim.active, hasData, series, block.unit]);

  const legend =
    series.length > 1 ? (
      <div
        className={cn(
          'flex flex-wrap items-center justify-end gap-x-3 gap-y-1 body-small text-ui-on-surface-variant',
          editing && 'max-sm:hidden',
        )}
      >
        {series.map((s, idx) => (
          <span key={s.name} className="inline-flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className="inline-block h-[2.5px] w-3 rounded-full"
              style={{ backgroundColor: seriesInk(s, idx) }}
            />
            <span>{s.name}</span>
          </span>
        ))}
      </div>
    ) : undefined;

  const title = block.title ?? '';

  const showDismiss = Boolean(editing && onDismiss);
  const endControls =
    legend || showDismiss || handle ? (
      <div
        data-acc-col-head=""
        className={cn(
          'flex shrink-0 items-center gap-2',
          editing && '[&_[data-acc-col-grip-slot]>span]:!opacity-100',
        )}
      >
        {legend}
        {(showDismiss || handle) && (
          <div className="flex shrink-0 items-center gap-0.5">
            {showDismiss && onDismiss && (
              <HeaderIconButton
                id={`${id}-dismiss`}
                icon={<InlineDeleteGlyph />}
                label={accCardDeleteLabel(title || id)}
                data-panel-chart-dismiss=""
                onClick={onDismiss}
              />
            )}
            {handle}
          </div>
        )}
      </div>
    ) : undefined;

  return (
    <div
      data-panel-chart={id}
      data-panel-chart-view={activeView?.id ?? ''}
      data-panel-chart-bucket={activeView?.bucket ?? ''}
      data-panel-chart-points={String(bucketCount)}
      data-panel-chart-series={String(series.length)}
      data-card-editing={editing ? '' : undefined}
      className={cn('flex min-w-0 flex-1 flex-col', className)}
    >
      <ChartCard
        id={id}
        frameless={frameless}
        className={cn('flex-1', cardClassName)}
        title={title}
        caption={summary ?? block.unit ?? ''}
        readout={readout}
        end={endControls}
        label={summary ? `${title}. ${summary}` : title}
        skim={skim}
        focusable={bucketCount > 0 && hasData}
        height={PLOT_H}
        plotRef={plotRef}
        bucketAt={(offsetX) =>
          skimBucketAt(offsetX, {
            start: AXIS_W,
            step: plotW / Math.max(bucketCount, 1),
            count: bucketCount,
          })
        }
      >
        {bucketCount > 0 && hasData ? (
          <div className="relative h-full w-full">
            <svg
              width={svgW}
              height={PLOT_H}
              viewBox={`0 0 ${svgW} ${PLOT_H}`}
              className="block w-full overflow-visible"
              aria-hidden="true"
            >
              {series.length === 1 && (
                <defs>
                  <linearGradient id={washId} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={VIZ_INK.accentWash} stopOpacity={1} />
                    <stop offset="100%" stopColor={VIZ_INK.accentWash} stopOpacity={0} />
                  </linearGradient>
                </defs>
              )}
              {yTicks.map((tick) => {
                const yy = yOf(tick);
                const isZero = tick === 0;
                return (
                  <g key={tick}>
                    <line
                      x1={AXIS_W}
                      y1={yy}
                      x2={AXIS_W + plotW}
                      y2={yy}
                      style={{ stroke: isZero ? VIZ_INK.baseline : VIZ_INK.grid }}
                      strokeWidth={1}
                      strokeDasharray={isZero ? undefined : VIZ_DASH.grid}
                    />
                    <text
                      x={AXIS_W - 6}
                      y={yy}
                      textAnchor="end"
                      dominantBaseline="central"
                      className={VIZ_TICK}
                      style={{ fill: VIZ_INK.label }}
                    >
                      {formatChartValue(tick, block.unit)}
                    </text>
                  </g>
                );
              })}
              {xTicks.map((idx, ti) => {
                const label = series[0]?.points[idx]?.label ?? '';
                const anchor = ti === 0 ? 'start' : ti === xTicks.length - 1 ? 'end' : 'middle';
                return (
                  <text
                    key={idx}
                    x={xOf(idx)}
                    y={PLOT_H - 4}
                    textAnchor={anchor}
                    className={VIZ_TICK}
                    style={{ fill: VIZ_INK.label }}
                  >
                    {label}
                  </text>
                );
              })}
              {skim.active !== null && skim.active < bucketCount && (
                <line
                  x1={xOf(skim.active)}
                  y1={PAD_TOP}
                  x2={xOf(skim.active)}
                  y2={baseY}
                  style={{ stroke: VIZ_INK.baseline }}
                  strokeWidth={1}
                  data-viz-skim-guide=""
                />
              )}
              {series.map((s, si) => {
                const color = seriesInk(s, si);
                const pts = s.points.map((pt, i) => ({ x: xOf(i), y: yOf(pt.v) }));
                const pathD = pts
                  .map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`)
                  .join(' ');
                const areaD =
                  series.length === 1 && pts.length > 0
                    ? `${pathD} L${pts[pts.length - 1]!.x.toFixed(1)},${baseY.toFixed(1)} L${pts[0]!.x.toFixed(1)},${baseY.toFixed(1)} Z`
                    : '';
                const lastPt = pts[pts.length - 1];
                const activePt = skim.active !== null ? pts[skim.active] : undefined;
                return (
                  <g key={s.name} data-chart-series={s.name}>
                    {areaD && <path d={areaD} fill={`url(#${washId})`} />}
                    {pathD && (
                      <path
                        d={pathD}
                        fill="none"
                        style={{ stroke: color }}
                        strokeWidth={VIZ_STROKE.line}
                        strokeLinejoin="round"
                        strokeLinecap="round"
                      />
                    )}
                    {lastPt && skim.active === null && (
                      <circle cx={lastPt.x} cy={lastPt.y} r={VIZ_DOT_R - 1} style={{ fill: color }} />
                    )}
                    {activePt && (
                      <circle
                        cx={activePt.x}
                        cy={activePt.y}
                        r={VIZ_DOT_R}
                        strokeWidth={2}
                        style={{ fill: color, stroke: ACC_CARD_FILL }}
                        data-viz-skim-dot=""
                      />
                    )}
                  </g>
                );
              })}
            </svg>
          </div>
        ) : (
          <div className="flex h-full items-center justify-center px-4 text-center">
            <span className="body-medium text-ui-on-surface-variant">{ACC_PANEL_CHART_EMPTY}</span>
          </div>
        )}
      </ChartCard>
    </div>
  );
};
