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
 * Active issues section chart:
 * 7-day stacked bar breakdown of active issues by root cause (`Critical & errors`, `Latency & runtime`,
 * `Security & policy`) overlaid with a dashed alert threshold reference line and keyboard/pointer inspection.
 * The three causes step through the blue family (`VIZ_SERIES`), Critical & errors strongest at the base; every
 * lighter step takes the thin rule (`VIZ_SERIES_RULE`), drawn inside its box. Status ink
 * never colors the chart by its topic.
 *
 * The section cluster's tail (`StatusTailCard`): the cards' title line with the legend at its end, the plot,
 * and the readout as its caption. Under `CHART_NARROW_W` the threshold's label moves from the line's end into the legend.
 */
import React from 'react';
import {
  ACC_ISSUES_CHART_ARIA,
  ACC_ISSUES_CHART_TITLE,
  ACC_ISSUES_LEGEND_CRITICAL,
  ACC_ISSUES_LEGEND_SECURITY,
  ACC_ISSUES_LEGEND_WARNING,
  ACC_ISSUES_THRESHOLD_LABEL,
  accIssuesChartBucket,
  accIssuesChartTakeaway,
} from '../../../../copy.ts';
import { StatusTailCard } from '../../../../platform/shared/calm/StatusTailCard.tsx';
import {
  VIZ_BAR_RADIUS,
  VIZ_CALLOUT,
  VIZ_DASH,
  VIZ_INK,
  VIZ_SERIES,
  VIZ_SERIES_RULE,
  VIZ_STROKE,
  VIZ_TICK,
  vizNiceMax,
  vizTicks,
  vizTopRoundedBarPath,
} from '../../../../ui/shared/dataviz/viz.ts';
import { useVizWidth } from '../../../../ui/shared/dataviz/VizParts.tsx';
import { useSkim } from '../../../../sdk/react/useSkim.ts';
import { CHART_NARROW_W } from './InventoryDeploymentsChart.tsx';
import { useSectionDomId } from '../../../../platform/views/sectionScope.ts';
import type { IssuesDailyBucket } from './issuesModel.ts';

const CHART_H = 184;
const PAD_TOP = 16;
const PLOT_H = 136;
const AXIS_LEFT = 36;
const PAD_X = 16;
const END_CALLOUT_W = 104;

/** Half the thin rule: a ruled segment is inset by this on every side, so the stroke's outer edge lands on its box. */
const RULE_INSET = VIZ_SERIES_RULE.width / 2;
/** The lighter legend swatches carry the same rule as an inset ring. */
const SWATCH_RULE = `${VIZ_SERIES_RULE.width}px solid ${VIZ_SERIES_RULE.stroke}`;

export const IssuesSeverityChart: React.FC<{
  buckets: readonly IssuesDailyBucket[];
  alertThreshold: number;
  criticalNow: number;
  warningNow: number;
  securityNow: number;
}> = ({ buckets, alertThreshold, criticalNow, warningNow, securityNow }) => {
  const [ref, width] = useVizWidth<HTMLDivElement>();
  // The chart's ids follow the section's scope (code review #4): Manager's own on the Manager tab.
  const chartId = useSectionDomId('acc-g3-issues-chart');

  const lastIdx = buckets.length - 1;
  // The skim (`useSkim`): a bucket under the pointer, or ←/→ (↑/↓ too), Home, End and Escape on the plot.
  const skim = useSkim({ count: buckets.length, orientation: 'both', focusStart: 'none' });
  const active = skim.active;
  const shown = active !== null && active >= 0 && active <= lastIdx ? active : null;
  const maxVal = vizNiceMax(Math.max(alertThreshold, 1, ...buckets.map((b) => b.total)));
  const ticks = vizTicks(maxVal);

  // In a narrow slot the threshold label leaves the line's end for the legend, and the plot takes its room.
  const narrow = width > 0 && width < CHART_NARROW_W;
  const plotW = Math.max(0, width - AXIS_LEFT - PAD_X * 2 - (narrow ? 0 : END_CALLOUT_W));
  const slotW = buckets.length > 0 ? plotW / buckets.length : 0;
  // Date labels are ~44px wide: on a narrow plot show every nth, counting back from the latest.
  const labelStep = Math.max(1, Math.ceil(44 / (slotW || 1)));
  const barW = Math.max(10, Math.min(38, slotW * 0.5));

  const cxOf = (i: number) => AXIS_LEFT + PAD_X + slotW * (i + 0.5);
  const yOf = (v: number) => PAD_TOP + (1 - Math.max(0, v) / maxVal) * PLOT_H;
  const baseY = PAD_TOP + PLOT_H;

  const openNow = criticalNow + warningNow + securityNow;
  const readout =
    shown !== null
      ? accIssuesChartBucket(
          buckets[shown].label,
          buckets[shown].total,
          buckets[shown].critical,
          buckets[shown].warning,
          buckets[shown].security,
        )
      : accIssuesChartTakeaway(openNow, criticalNow, warningNow + securityNow);

  const legend = (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 body-small text-ui-on-surface-variant" aria-hidden>
      <span className="inline-flex items-center gap-1.5">
        <span className="size-2.5 rounded-extra-small" data-issues-swatch="critical" style={{ background: VIZ_SERIES[0] }} />
        {ACC_ISSUES_LEGEND_CRITICAL}
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span className="size-2.5 rounded-extra-small" data-issues-swatch="warning" style={{ background: VIZ_SERIES[1], border: SWATCH_RULE }} />
        {ACC_ISSUES_LEGEND_WARNING}
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span className="size-2.5 rounded-extra-small" data-issues-swatch="security" style={{ background: VIZ_SERIES[2], border: SWATCH_RULE }} />
        {ACC_ISSUES_LEGEND_SECURITY}
      </span>
      {narrow && (
        // In a narrow slot the threshold's direct label at the line's end gives way to a legend entry.
        <span className="inline-flex items-center gap-1.5" data-issues-swatch="threshold">
          <svg width={14} height={2} className="shrink-0 overflow-visible">
            <line x1={0} x2={14} y1={1} y2={1} style={{ stroke: VIZ_INK.baseline }} strokeWidth={VIZ_STROKE.reference} strokeDasharray={VIZ_DASH.plan} />
          </svg>
          {ACC_ISSUES_THRESHOLD_LABEL}
        </span>
      )}
    </div>
  );

  return (
    <StatusTailCard
      id={`${chartId}-card`}
      title={ACC_ISSUES_CHART_TITLE}
      titleId={`${chartId}-title`}
      end={legend}
      data-manager-section-chart="issues"
      caption={
        <p
          id={`${chartId}-readout`}
          aria-live="polite"
          className="h-[1lh] truncate body-small tabular-nums text-ui-on-surface-variant"
        >
          {readout}
        </p>
      }
    >
      <div
        ref={ref}
        className="relative w-full"
        style={{ height: CHART_H }}
        onMouseLeave={skim.leave}
      >
        {width > 0 && (
          <svg
            id={chartId}
            width={width}
            height={CHART_H}
            role="group"
            tabIndex={0}
            aria-label={ACC_ISSUES_CHART_ARIA}
            onKeyDown={skim.onKeyDown}
            onBlur={skim.onBlur}
            className="absolute inset-0 overflow-visible rounded-extra-small outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-on-surface"
          >
            <g>
              {ticks.map((t) => (
                <g key={t}>
                  <line
                    x1={AXIS_LEFT}
                    x2={AXIS_LEFT + PAD_X * 2 + plotW}
                    y1={yOf(t)}
                    y2={yOf(t)}
                    style={{ stroke: t === 0 ? VIZ_INK.baseline : VIZ_INK.grid }}
                    strokeWidth={1}
                    strokeDasharray={t === 0 ? undefined : VIZ_DASH.grid}
                  />
                  <text
                    x={AXIS_LEFT - 8}
                    y={yOf(t)}
                    dy="0.35em"
                    textAnchor="end"
                    className={VIZ_TICK}
                    style={{ fill: VIZ_INK.label }}
                  >
                    {Math.round(t) === t ? t.toLocaleString('en-US') : ''}
                  </text>
                </g>
              ))}
            </g>

            {buckets.map((b, i) => {
              const cx = cxOf(i);
              const x = cx - barW / 2;
              const critH = (b.critical / maxVal) * PLOT_H;
              const warnH = (b.warning / maxVal) * PLOT_H;
              const secH = (b.security / maxVal) * PLOT_H;

              const segments: Array<{ h: number; fill: string; series: 'critical' | 'warning' | 'security' }> = [
                { h: critH, fill: VIZ_SERIES[0], series: 'critical' as const },
                { h: warnH, fill: VIZ_SERIES[1], series: 'warning' as const },
                { h: secH, fill: VIZ_SERIES[2], series: 'security' as const },
              ].filter((s) => s.h > 0);

              let cursorY = baseY;
              return (
                <g key={b.label} className="cursor-pointer" onMouseEnter={(e) => skim.point(i, e)}>
                  <rect
                    x={AXIS_LEFT + PAD_X + slotW * i}
                    y={PAD_TOP}
                    width={slotW}
                    height={PLOT_H + 24}
                    fill="transparent"
                  />
                  {shown === i && (
                    <line
                      x1={cx}
                      x2={cx}
                      y1={PAD_TOP}
                      y2={baseY}
                      style={{ stroke: VIZ_INK.grid }}
                      strokeWidth={1}
                    />
                  )}
                  {segments.map((seg, sIdx) => {
                    const isTop = sIdx === segments.length - 1;
                    const seam = sIdx > 0 ? 1.5 : 0;
                    const drawH = Math.max(1, seg.h - seam);
                    const y = cursorY - seam - drawH;
                    cursorY = y;
                    // The lighter steps take the thin rule inside their box; a segment too thin to inset stays fill only.
                    const ruled = seg.series !== 'critical' && drawH > 2 * RULE_INSET;
                    const k = ruled ? RULE_INSET : 0;
                    const style = ruled ? { fill: seg.fill, stroke: VIZ_SERIES_RULE.stroke } : { fill: seg.fill };
                    const ruleProps = ruled ? { strokeWidth: VIZ_SERIES_RULE.width, 'data-viz-rule': '' } : {};
                    return isTop ? (
                      <path
                        key={seg.series}
                        data-issues-series={seg.series}
                        d={vizTopRoundedBarPath(x + k, y + k, barW - 2 * k, drawH - 2 * k, VIZ_BAR_RADIUS - k)}
                        style={style}
                        {...ruleProps}
                      />
                    ) : (
                      <rect
                        key={seg.series}
                        data-issues-series={seg.series}
                        x={x + k}
                        y={y + k}
                        width={barW - 2 * k}
                        height={drawH - 2 * k}
                        style={style}
                        {...ruleProps}
                      />
                    );
                  })}
                  {((lastIdx - i) % labelStep === 0 || shown === i) && (
                    <text
                      x={cx}
                      y={CHART_H - 6}
                      textAnchor="middle"
                      className={VIZ_TICK}
                      style={{ fill: shown === i ? VIZ_INK.data : VIZ_INK.label }}
                    >
                      {b.label}
                    </text>
                  )}
                </g>
              );
            })}

            <g data-issues-threshold="">
              <line
                x1={AXIS_LEFT}
                x2={AXIS_LEFT + PAD_X * 2 + plotW}
                y1={yOf(alertThreshold)}
                y2={yOf(alertThreshold)}
                style={{ stroke: VIZ_INK.baseline }}
                strokeWidth={VIZ_STROKE.reference}
                strokeDasharray={VIZ_DASH.plan}
              />
              {!narrow && (
                <text
                  x={AXIS_LEFT + PAD_X * 2 + plotW + 8}
                  y={yOf(alertThreshold)}
                  dy="0.35em"
                  className={VIZ_CALLOUT}
                  style={{ fill: VIZ_INK.label }}
                >
                  {ACC_ISSUES_THRESHOLD_LABEL}
                </text>
              )}
            </g>
          </svg>
        )}
      </div>
    </StatusTailCard>
  );
};
