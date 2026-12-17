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
 * Compact UI kit Data Viz chart for Manager domain section card footers:
 * replaces the top-3 text list used by the top Key metrics section with an inline bar or area-line graph
 * and a single-line takeaway/hover readout, keeping uniform card height even when Hub telemetry is unreported.
 */
import React, { useState } from 'react';
import { useInRouterContext } from 'react-router-dom';
import { cn } from '../../../lib/utils.ts';
import { Icon } from '../../../styles/Icons.tsx';
import { useAppNavigate } from '../../core/state.ts';
import { ACC_CARD_DIVIDER_ABOVE } from '../../../ui/shared/card.ts';
import { ACC_FOCUS_RING } from '../../../ui/shared/hoverInk.ts';
import type { StatusFooterTarget } from './statusFooterRows.tsx';
import {
  VIZ_BAR_RADIUS,
  VIZ_DASH,
  VIZ_DOT_R,
  VIZ_INK,
  VIZ_SERIES_RULE,
  VIZ_STATE_INK,
  VIZ_STROKE,
  vizLeadIndex,
  vizTopRoundedBarPath,
  type VizLead,
  type VizState,
} from '../../../ui/shared/dataviz/viz.ts';
import { useVizWidth } from '../../../ui/shared/dataviz/VizParts.tsx';

/** The state of one mark; the component owns its ink (`VIZ_STATE_INK`). */
export type StatusFooterChartState = VizState;

export interface StatusFooterChartPoint {
  label: string;
  value: number;
  /** The state of this one mark (an unapproved model, a failing run). Unset: the series' blue. Never set it on every point because of the card's topic. */
  state?: StatusFooterChartState;
  tip?: string;
  /** Optional per-bar / per-point drill destination. */
  to?: StatusFooterTarget;
}

export interface StatusFooterChart {
  /** Accessible name for the chart (`role="img"`). */
  label: string;
  /** `'bars'` (column bars with 3px top radius) or `'line'` (area + stroke + latest dot). */
  kind: 'bars' | 'line';
  /** Data points across the footer plot. */
  points: readonly StatusFooterChartPoint[];
  /** Resting one-line caption under the plot; replaced on hover by the active point's `tip`. */
  caption: string;
  /** Optional dashed reference mark (a threshold, a limit, a baseline), in ink. */
  reference?: number;
  /** With `reference`: the part of a bar or of the line over it draws in bad ink (a limit shows as a dashed line, and the part over it turns bad). */
  overIsBad?: boolean;
  /** Bars only: the mark that takes the accent. Default 'max' (the one largest bar of a ranking), or 'none' when `overIsBad` is set. 'last' for a time series, an index for a named mark. 'none' when the largest mark is not what the card's figure or caption names (the story is a state). */
  lead?: VizLead;
  /** True when the Hub does not report this telemetry family yet: draws a calm dotted baseline frame. */
  unreported?: boolean;
}

const CHART_HEIGHT = 44;
const PAD_TOP = 5;
const PAD_BOTTOM = 3;

/** Half the thin rule: a ruled shape is inset by this on every side, so the stroke's outer edge lands on today's box. */
const RULE_INSET = VIZ_SERIES_RULE.width / 2;
const RULE_PROPS = { strokeWidth: VIZ_SERIES_RULE.width, 'data-viz-rule': '' } as const;

const FooterChartNavigator: React.FC<{
  children: (go: ((target: StatusFooterTarget) => void) | null) => React.ReactNode;
}> = ({ children }) => {
  const navigate = useAppNavigate();
  return <>{children((target) => navigate(target.route, target.query ?? {}))}</>;
};

export const StatusFooterChartView: React.FC<{
  chart: StatusFooterChart;
  still?: boolean;
}> = ({ chart, still = false }) => {
  const inRouter = useInRouterContext();
  if (inRouter && !still) {
    return <FooterChartNavigator>{(go) => <AccStatusFooterChartInner chart={chart} still={still} go={go} />}</FooterChartNavigator>;
  }
  return <AccStatusFooterChartInner chart={chart} still={still} go={null} />;
};

const AccStatusFooterChartInner: React.FC<{
  chart: StatusFooterChart;
  still: boolean;
  go: ((target: StatusFooterTarget) => void) | null;
}> = ({ chart, still, go }) => {
  const [ref, width] = useVizWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);
  const gradId = `viz-foot-${React.useId().replace(/:/g, '')}`;

  const { points, kind, unreported = false, reference } = chart;
  const overIsBad = chart.overIsBad === true && reference !== undefined;
  const hasPlot = !unreported && (kind === 'line' ? points.length >= 3 : points.length >= 2);
  if (!hasPlot) {
    return (
      <div className="mt-auto pt-4" data-acc-status-footer="" data-acc-status-footer-chart={unreported ? 'unreported' : kind}>
        <div className={cn(ACC_CARD_DIVIDER_ABOVE, 'pt-3')}>
          <p
            className="body-small text-ui-on-surface-variant"
            style={{ minHeight: `calc(${CHART_HEIGHT}px + 6px + 1lh)` }}
          >
            {chart.caption}
          </p>
        </div>
      </div>
    );
  }
  const plotH = CHART_HEIGHT - PAD_TOP - PAD_BOTTOM;
  // No floor of 1: a fraction series (an error rate against a 0.05 limit) keeps its own scale.
  const top = Math.max(0, ...points.map((p) => p.value), reference ?? 0);
  const maxVal = top > 0 ? top : 1;

  const yOf = (v: number) => PAD_TOP + (1 - Math.max(0, v) / maxVal) * plotH;
  const baseY = PAD_TOP + plotH;

  const activePoint = !still && active !== null && active >= 0 && active < points.length ? points[active] : null;
  const activeTarget = go && activePoint?.to ? activePoint.to : null;
  const readout = activePoint?.tip ?? (activePoint ? `${activePoint.label}: ${activePoint.value.toLocaleString('en-US')}` : chart.caption);

  const handleMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (still || width <= 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const rel = Math.max(0, Math.min(0.9999, (e.clientX - rect.left) / Math.max(1, rect.width)));
    setActive(Math.floor(rel * points.length));
  };

  const handleChartClick = () => {
    if (activeTarget && go) go(activeTarget);
  };

  let svgBody: React.ReactNode = null;
  if (width > 0) {
    if (kind === 'bars') {
      const count = points.length;
      const slotW = width / count;
      const barW = Math.max(4, Math.min(28, slotW * 0.68));
      const leadIdx = vizLeadIndex(
        points.map((p) => p.value),
        chart.lead ?? (overIsBad ? 'none' : 'max'),
      );
      svgBody = (
        <>
          <line x1={0} x2={width} y1={baseY} y2={baseY} style={{ stroke: VIZ_INK.grid }} strokeWidth={1} />
          {points.map((pt, i) => {
            const x = i * slotW + (slotW - barW) / 2;
            const rawH = (Math.max(0, pt.value) / maxVal) * plotH;
            const h = pt.value > 0 ? Math.max(3, rawH) : 0;
            const y = baseY - h;
            const isHovered = active === i;
            const isRestLead = active === null && i === leadIdx;
            const fill = pt.state
              ? VIZ_STATE_INK[pt.state]
              : isHovered || isRestLead
                ? VIZ_INK.accent
                : VIZ_INK.accentStep;
            const marks = {
              'data-viz-footer-bar': '',
              ...(isRestLead ? { 'data-viz-lead': '' } : {}),
              ...(pt.state ? { 'data-viz-state': pt.state } : {}),
            };
            const ruled = fill === VIZ_INK.accentStep;
            const ruleStyle = ruled ? { fill, stroke: VIZ_SERIES_RULE.stroke } : { fill };
            const ruleProps = ruled ? RULE_PROPS : {};
            const k = ruled ? RULE_INSET : 0;
            const barNode =
              h > 0 && overIsBad && !pt.state && reference !== undefined && pt.value > reference ? (
                // Over the limit: the part under the reference in the series' blue, the part over it in bad ink.
                (() => {
                  const refY = yOf(reference);
                  return (
                    <g key={`${pt.label}-${i}`}>
                      <path
                        d={`M${x + k},${refY + k}h${barW - 2 * k}V${baseY - k}h-${barW - 2 * k}Z`}
                        style={ruleStyle}
                        {...ruleProps}
                        {...marks}
                      />
                      <path
                        d={vizTopRoundedBarPath(x, y, barW, refY - y, VIZ_BAR_RADIUS)}
                        style={{ fill: VIZ_INK.bad }}
                        {...marks}
                        data-viz-over=""
                      />
                    </g>
                  );
                })()
              ) : h > 0 ? (
                <path
                  key={`${pt.label}-${i}`}
                  d={vizTopRoundedBarPath(x + k, y + k, barW - 2 * k, h - 2 * k, VIZ_BAR_RADIUS - k)}
                  style={ruleStyle}
                  {...ruleProps}
                  {...marks}
                />
              ) : (
                <rect
                  key={`${pt.label}-${i}`}
                  x={x}
                  y={baseY - 1.5}
                  width={barW}
                  height={1.5}
                  rx={0.75}
                  style={{ fill: VIZ_INK.track }}
                />
              );

            if (go && pt.to) {
              return (
                <g
                  key={`${pt.label}-${i}`}
                  role="link"
                  tabIndex={0}
                  aria-label={pt.tip ?? `${pt.label}: ${pt.value.toLocaleString('en-US')}`}
                  data-viz-footer-bar-link={pt.label}
                  className="cursor-pointer outline-none"
                  onFocus={() => setActive(i)}
                  onBlur={() => setActive(null)}
                  onClick={(e) => {
                    e.stopPropagation();
                    go(pt.to!);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      e.stopPropagation();
                      go(pt.to!);
                    }
                  }}
                >
                  <rect x={i * slotW} y={0} width={slotW} height={CHART_HEIGHT} fill="transparent" />
                  {barNode}
                </g>
              );
            }
            return barNode;
          })}
          {reference !== undefined && (
            <line
              x1={0}
              x2={width}
              y1={yOf(reference)}
              y2={yOf(reference)}
              style={{ stroke: VIZ_INK.baseline }}
              strokeWidth={1}
              strokeDasharray={VIZ_DASH.plan}
            />
          )}
        </>
      );
    } else {
      const padX = VIZ_DOT_R + 1;
      const innerW = Math.max(1, width - padX * 2);
      const xOf = (i: number) =>
        padX + (points.length > 1 ? (i / (points.length - 1)) * innerW : innerW / 2);
      const stroke = VIZ_INK.accent;
      const wash = VIZ_INK.accentWash;
      const vals = points.map((p) => p.value);
      const isConstant = vals.length > 0 && Math.min(...vals) === Math.max(...vals);
      const calmMidFlat = isConstant && vals[0] > 0 && reference === undefined;
      const yOfLine = (v: number) => (calmMidFlat ? PAD_TOP + plotH / 2 : yOf(v));
      const lineD = points
        .map((pt, i) => `${i === 0 ? 'M' : 'L'}${xOf(i)},${yOfLine(pt.value)}`)
        .join(' ');
      const areaD =
        !calmMidFlat && points.length > 1
          ? `${lineD} L${xOf(points.length - 1)},${baseY} L${xOf(0)},${baseY} Z`
          : '';
      const lastIdx = points.length - 1;
      const shownIdx = active !== null && active <= lastIdx ? active : lastIdx;
      const anyOver = overIsBad && reference !== undefined && points.some((pt) => pt.value > reference);
      const overClipId = `${gradId}-over`;
      const dotOver = overIsBad && reference !== undefined && shownIdx >= 0 && points[shownIdx].value > reference;
      svgBody = (
        <>
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={wash} stopOpacity={1} />
              <stop offset="100%" stopColor={wash} stopOpacity={0} />
            </linearGradient>
            {anyOver && reference !== undefined && (
              <clipPath id={overClipId}>
                <rect x={0} y={0} width={width} height={yOf(reference)} />
              </clipPath>
            )}
          </defs>
          <line x1={0} x2={width} y1={baseY} y2={baseY} style={{ stroke: VIZ_INK.grid }} strokeWidth={1} />
          {reference !== undefined && (
            <line
              x1={0}
              x2={width}
              y1={yOf(reference)}
              y2={yOf(reference)}
              style={{ stroke: VIZ_INK.baseline }}
              strokeWidth={1}
              strokeDasharray={VIZ_DASH.plan}
            />
          )}
          {areaD && <path d={areaD} fill={`url(#${gradId})`} />}
          <path
            d={lineD}
            fill="none"
            style={{ stroke }}
            strokeWidth={VIZ_STROKE.spark}
            strokeLinejoin="round"
            strokeLinecap="round"
            data-viz-footer-line=""
          />
          {anyOver && (
            <path
              d={lineD}
              fill="none"
              clipPath={`url(#${overClipId})`}
              style={{ stroke: VIZ_INK.bad }}
              strokeWidth={VIZ_STROKE.spark}
              strokeLinejoin="round"
              strokeLinecap="round"
              data-viz-over=""
            />
          )}
          {shownIdx >= 0 && (
            <circle
              cx={xOf(shownIdx)}
              cy={yOfLine(points[shownIdx].value)}
              r={active !== null ? VIZ_DOT_R : VIZ_DOT_R - 1}
              style={{ fill: dotOver ? VIZ_INK.bad : stroke }}
            />
          )}
        </>
      );
    }
  }

  return (
    <div className="mt-auto pt-4" data-acc-status-footer="" data-acc-status-footer-chart={unreported ? 'unreported' : kind}>
      <div className={cn(ACC_CARD_DIVIDER_ABOVE, 'pt-3')}>
        <div data-viz-footer-interactive="" onMouseLeave={still ? undefined : () => setActive(null)}>
          <div
            ref={ref}
            role={go && points.some((p) => p.to) ? 'group' : 'img'}
            aria-label={chart.label}
            className={cn('relative w-full', activeTarget && 'cursor-pointer')}
            style={{ height: CHART_HEIGHT }}
            onMouseMove={still ? undefined : handleMove}
            onClick={activeTarget ? handleChartClick : undefined}
          >
            {width > 0 && (
              <svg width={width} height={CHART_HEIGHT} className="absolute inset-0 overflow-visible" aria-hidden={kind === 'line' || !go}>
                {svgBody}
              </svg>
            )}
          </div>
          <div className="mt-1.5 flex h-[1lh] min-w-0 items-center body-small" data-viz-footer-readout-slot="">
            {activeTarget && go ? (
              <button
                type="button"
                tabIndex={-1}
                onClick={() => go(activeTarget)}
                data-viz-footer-readout-link=""
                className={cn(
                  '-mx-1.5 -my-0.5 inline-flex h-[calc(1lh+4px)] min-w-0 max-w-[calc(100%+12px)] items-center gap-0.5 rounded-extra-small px-1.5 text-left body-small tabular-nums text-ui-on-surface transition-colors duration-short3 ease-standard hover:bg-ui-state-hover',
                  ACC_FOCUS_RING,
                )}
              >
                <span className="min-w-0 truncate">{readout}</span>
                <Icon size={16} aria-hidden className="shrink-0 text-ui-on-surface-variant">
                  chevron_right
                </Icon>
              </button>
            ) : (
              <p className="min-w-0 truncate body-small tabular-nums text-ui-on-surface-variant">
                {readout}
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
