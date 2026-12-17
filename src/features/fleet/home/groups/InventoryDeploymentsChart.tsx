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
 * Inventory & quality section chart:
 * stacked Passing evals (30d) + Not covered bars across the fleet's current environments
 * (Production, Staging, Development, Local), overlaid with the Eval coverage % line and interactive
 * pointer/keyboard inspection. The bars step through the blue family (`VIZ_SERIES`, covered strongest;
 * uncovered takes the thin rule, `VIZ_SERIES_RULE`, inside its box); the percentage line is ink so it reads apart.
 *
 * The section cluster's tail (`StatusTailCard`): the cards' title line with the legend at its end, the plot,
 * and the readout as its caption. Its slot runs from a third of the section to all of it, so the plot follows its width;
 * under `CHART_NARROW_W` it drops the end callout's room (the readout already says the coverage).
 */
import React, { useMemo } from 'react';
import {
  ACC_INV_CHART_ARIA,
  ACC_INV_CHART_TITLE,
  ACC_INV_LEGEND_COVERED,
  ACC_INV_LEGEND_EVAL,
  ACC_INV_LEGEND_UNCOVERED,
  accInvChartBucket,
  accInvChartCallout,
  accInvChartTakeaway,
} from '../../../../copy.ts';
import { ACC_CARD_FILL } from '../../../../ui/shared/card.ts';
import { StatusTailCard } from '../../../../platform/shared/calm/StatusTailCard.tsx';
import {
  VIZ_BAR_RADIUS,
  VIZ_CALLOUT,
  VIZ_DASH,
  VIZ_DOT_R,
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
import { useManagerHomeData } from '../managerHomeContext.tsx';
import { useSectionDomId } from '../../../../platform/views/sectionScope.ts';
import { buildInventoryEnvironmentCoverage } from './inventoryModel.ts';

const CHART_H = 188;
const PAD_TOP = 16;
const PLOT_H = 140;
const AXIS_LEFT = 36;
const PAD_X = 16;
const END_CALLOUT_W = 92;
/** Under this plot width the chart drops the end callout and its room: the plot keeps the width. */
export const CHART_NARROW_W = 560;

/** Half the thin rule: a ruled segment is inset by this on every side, so the stroke's outer edge lands on its box. */
const RULE_INSET = VIZ_SERIES_RULE.width / 2;

export const InventoryDeploymentsChart: React.FC = () => {
  const data = useManagerHomeData();
  const [ref, width] = useVizWidth<HTMLDivElement>();
  // The chart's ids follow the section's scope (code review #4): Manager's own on the Manager tab.
  const chartId = useSectionDomId('acc-g1-deployed-chart');

  const summary = useMemo(() => buildInventoryEnvironmentCoverage(data), [data]);
  const { buckets, hasEvalRuns, latestDeployed, latestProd, latestNonProd, latestCovLabel } = summary;
  const lastIdx = buckets.length - 1;
  // The skim (`useSkim`): a bucket under the pointer, or ←/→ (↑/↓ too), Home, End and Escape on the plot.
  const skim = useSkim({ count: buckets.length, orientation: 'both', focusStart: 'none' });
  const active = skim.active;
  const shown = active !== null && active >= 0 && active <= lastIdx ? active : null;

  const maxCount = vizNiceMax(Math.max(1, ...buckets.map((b) => b.total)));
  const ticks = vizTicks(maxCount);

  const narrow = width > 0 && width < CHART_NARROW_W;
  const plotW = Math.max(0, width - AXIS_LEFT - PAD_X * 2 - (narrow ? 0 : END_CALLOUT_W));
  const slotW = buckets.length > 0 ? plotW / buckets.length : 0;
  const barW = Math.max(14, Math.min(48, slotW * 0.45));

  const cxOf = (i: number) => AXIS_LEFT + PAD_X + slotW * (i + 0.5);
  const yCount = (v: number) => PAD_TOP + (1 - Math.max(0, v) / maxCount) * PLOT_H;
  const yPct = (pct: number) => PAD_TOP + (1 - Math.max(0, Math.min(100, pct)) / 100) * PLOT_H;
  const baseY = PAD_TOP + PLOT_H;

  const populatedIndices = buckets
    .map((b, i) => (b.evalPct !== null ? i : -1))
    .filter((i) => i >= 0);
  const evalPath =
    populatedIndices.length === 1
      ? `M${cxOf(populatedIndices[0])},${yPct(buckets[populatedIndices[0]].evalPct!)} L${cxOf(populatedIndices[0])},${yPct(buckets[populatedIndices[0]].evalPct!)}`
      : populatedIndices
          .map((idx, pos) => `${pos === 0 ? 'M' : 'L'}${cxOf(idx)},${yPct(buckets[idx].evalPct!)}`)
          .join(' ');
  const lastPopulatedIdx = populatedIndices[populatedIndices.length - 1];

  const readout =
    shown !== null
      ? accInvChartBucket(
          buckets[shown].label,
          buckets[shown].total,
          buckets[shown].covered,
          buckets[shown].uncovered,
          buckets[shown].evalPct !== null ? Math.round(buckets[shown].evalPct) : null,
        )
      : accInvChartTakeaway(latestDeployed, latestProd, latestNonProd, latestCovLabel);

  const legend = (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 body-small text-ui-on-surface-variant" aria-hidden>
      <span className="inline-flex items-center gap-1.5">
        <span className="size-2.5 rounded-extra-small" data-inv-swatch="covered" style={{ background: VIZ_SERIES[0] }} />
        {ACC_INV_LEGEND_COVERED}
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span
          className="size-2.5 rounded-extra-small"
          data-inv-swatch="uncovered"
          style={{ background: VIZ_SERIES[1], border: `${VIZ_SERIES_RULE.width}px solid ${VIZ_SERIES_RULE.stroke}` }}
        />
        {ACC_INV_LEGEND_UNCOVERED}
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span className="h-0.5 w-3.5 rounded-full" data-inv-swatch="eval" style={{ background: VIZ_INK.data }} />
        {ACC_INV_LEGEND_EVAL}
      </span>
    </div>
  );

  return (
    <StatusTailCard
      id={`${chartId}-card`}
      title={ACC_INV_CHART_TITLE}
      titleId={`${chartId}-title`}
      end={legend}
      data-manager-section-chart="inventory"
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
            aria-label={ACC_INV_CHART_ARIA}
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
                    y1={yCount(t)}
                    y2={yCount(t)}
                    style={{ stroke: t === 0 ? VIZ_INK.baseline : VIZ_INK.grid }}
                    strokeWidth={1}
                    strokeDasharray={t === 0 ? undefined : VIZ_DASH.grid}
                  />
                  <text
                    x={AXIS_LEFT - 8}
                    y={yCount(t)}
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
              const coveredH = (b.covered / maxCount) * PLOT_H;
              const uncoveredH = (b.uncovered / maxCount) * PLOT_H;
              const coveredY = baseY - coveredH;
              const gap = b.covered > 0 && b.uncovered > 0 ? 1.5 : 0;
              const uncoveredDrawH = Math.max(0, uncoveredH - gap);
              const uncoveredY = coveredY - gap - uncoveredDrawH;

              return (
                <g
                  key={b.key}
                  className="cursor-pointer"
                  onMouseEnter={(e) => skim.point(i, e)}
                >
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
                  {coveredH > 0 &&
                    (uncoveredDrawH > 0 ? (
                      <rect
                        data-inv-series="covered"
                        x={x}
                        y={coveredY}
                        width={barW}
                        height={coveredH}
                        style={{ fill: VIZ_SERIES[0] }}
                      />
                    ) : (
                      <path
                        data-inv-series="covered"
                        d={vizTopRoundedBarPath(x, coveredY, barW, coveredH, VIZ_BAR_RADIUS)}
                        style={{ fill: VIZ_SERIES[0] }}
                      />
                    ))}
                  {uncoveredDrawH > 0 &&
                    (uncoveredDrawH > 2 * RULE_INSET ? (
                      // The lighter step takes the thin rule inside its box: inset by half the rule on every side.
                      <path
                        data-inv-series="uncovered"
                        data-viz-rule=""
                        d={vizTopRoundedBarPath(
                          x + RULE_INSET,
                          uncoveredY + RULE_INSET,
                          barW - 2 * RULE_INSET,
                          uncoveredDrawH - 2 * RULE_INSET,
                          VIZ_BAR_RADIUS - RULE_INSET,
                        )}
                        style={{ fill: VIZ_SERIES[1], stroke: VIZ_SERIES_RULE.stroke }}
                        strokeWidth={VIZ_SERIES_RULE.width}
                      />
                    ) : (
                      <path
                        data-inv-series="uncovered"
                        d={vizTopRoundedBarPath(x, uncoveredY, barW, uncoveredDrawH, VIZ_BAR_RADIUS)}
                        style={{ fill: VIZ_SERIES[1] }}
                      />
                    ))}
                  <text
                    x={cx}
                    y={CHART_H - 6}
                    textAnchor="middle"
                    className={VIZ_TICK}
                    style={{ fill: shown === i ? VIZ_INK.data : VIZ_INK.label }}
                  >
                    {b.label}
                  </text>
                </g>
              );
            })}

            {populatedIndices.length > 0 && (
              <g data-inv-eval-overlay="">
                <path
                  d={evalPath}
                  fill="none"
                  style={{ stroke: VIZ_INK.data }}
                  strokeWidth={VIZ_STROKE.line}
                  strokeDasharray={hasEvalRuns ? undefined : VIZ_DASH.plan}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
                {populatedIndices.map((idx) => {
                  const b = buckets[idx];
                  const emphasize = shown === idx || idx === lastPopulatedIdx;
                  return (
                    <circle
                      key={`dot-${b.key}`}
                      cx={cxOf(idx)}
                      cy={yPct(b.evalPct!)}
                      r={emphasize ? VIZ_DOT_R : VIZ_DOT_R - 1}
                      style={{ fill: VIZ_INK.data, stroke: ACC_CARD_FILL }}
                      strokeWidth={1.5}
                      className="pointer-events-none"
                    />
                  );
                })}
                {!narrow && latestCovLabel !== null && lastPopulatedIdx !== undefined && (
                  <text
                    x={cxOf(lastIdx) + barW / 2 + 8}
                    y={yPct(buckets[lastPopulatedIdx].evalPct!)}
                    dy="0.35em"
                    className={VIZ_CALLOUT}
                    style={{ fill: VIZ_INK.data }}
                  >
                    {accInvChartCallout(latestCovLabel)}
                  </text>
                )}
              </g>
            )}
          </svg>
        )}
      </div>
    </StatusTailCard>
  );
};
