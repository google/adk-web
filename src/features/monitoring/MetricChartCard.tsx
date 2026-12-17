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

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useReducedMotion } from 'framer-motion';
import { cn } from '../../lib/utils.ts';
import type { MetricChart, MetricsRange } from '../../platform/core/adkTypes.ts';
import { ADK_METRICS_NO_DATA } from '../../copy.ts';
import { ACC_CARD_MUTED } from '../../ui/shared/card.ts';
import { VIZ_BAR_RADIUS, VIZ_CALLOUT, VIZ_DASH, VIZ_DOT_R, VIZ_INK, VIZ_STROKE, VIZ_TICK, vizIntegerScale, vizNiceMax, vizTicks } from '../../ui/shared/dataviz/viz.ts';
import { useVizWidth } from '../../ui/shared/dataviz/VizParts.tsx';
import { skimBucketAt } from '../../sdk/core/focus/skim.ts';
import { useSkim } from '../../sdk/react/useSkim.ts';
import type { StatusHover } from '../../platform/shared/calm/StatusCard.tsx';
import { ChartCard } from '../../sdk/patterns/chart-card/ChartCard.tsx';
import { type ChartSelection, selectionIndices, selectionOf } from './monitoringWindow.ts';
import { CHART_INKS, type ChartInk, type ChartInks, lerpShare, readCustomInks, readInks, withAlpha } from './live/chartCanvas.ts';

const STATUS_INK: Record<string, ChartInk> = { '2xx': 'context', '4xx': 'warning', '5xx': 'bad' };
const AMOUNT_STEPS: readonly ChartInk[] = ['accent', 'accentStep', 'accentSoft'];

/**
 * Each series' ink, in the order given. Stacked bars: the status codes keep their inks (2xx
 * volume in context ink under 4xx warning and 5xx bad, a status overlay); any other series without a custom ink is an
 * amount and steps through the accent family in order, a lone one in `accentStep`. Lines: the tracked series in
 * `accent`, every other in `accentStep`. A series with a custom ink returns `context`; its custom ink paints over it.
 */
export function metricSeriesInks(names: readonly string[], stacked: boolean, tracked: string | null, custom?: Record<string, string>): ChartInk[] {
  if (!stacked) return names.map((name) => (name === tracked ? 'accent' : 'accentStep'));
  const amounts = names.filter((name) => !STATUS_INK[name] && !custom?.[name]);
  return names.map((name) => {
    if (STATUS_INK[name]) return STATUS_INK[name];
    if (custom?.[name]) return 'context';
    if (amounts.length === 1) return 'accentStep';
    return AMOUNT_STEPS[Math.min(amounts.indexOf(name), AMOUNT_STEPS.length - 1)];
  });
}

const HEIGHT = 180;
const AXIS_W = 44;
const AXIS_H = 24;
/** Room after the plot for the names at the lines' ends ("p95 4.6 s"). */
const END_W = 76;

const INTEGER_UNITS = new Set(['requests', 'instances', 'turns', 'errors', 'security incidents']);
const isIntegerUnit = (unit: string) => INTEGER_UNITS.has(unit.trim().toLowerCase());

export const formatMetricValue = (v: number, unit: string) => {
  if (unit === 'ratio') return v === 0 ? '0%' : `${+(v * 100).toFixed(v < 0.1 ? 1 : 0)}%`;
  if (unit === '%') return v === 0 ? '0%' : `${+v.toFixed(v < 10 ? 2 : 0)}%`;
  if (unit === 'ms') return v >= 1000 ? `${+(v / 1000).toFixed(1)} s` : `${Math.round(v)} ms`;
  if (unit === 'usd') {
    if (v === 0) return '$0';
    if (v >= 1000) return `$${+(v / 1000).toFixed(1)}k`;
    if (v >= 100) return `$${Math.round(v)}`;
    return v >= 0.01 ? `$${+v.toFixed(2)}` : `$${+v.toFixed(4)}`;
  }
  if (unit === 'GiB') return `${+v.toFixed(2)}`;
  if (unit === 'vCPU') return `${+v.toFixed(2)}`;
  if (v >= 1_000_000_000) return `${+(v / 1_000_000_000).toFixed(1)}B`;
  if (v >= 1_000_000) return `${+(v / 1_000_000).toFixed(1)}M`;
  if (v >= 1000) return `${+(v / 1000).toFixed(1)}K`;
  return `${+v.toFixed(v < 10 ? 2 : 0)}`;
};

/** Formats one y-axis tick so small USD steps (for example $0.005 on $0..$0.02) never round two ticks to the same label. */
export function formatMetricTick(v: number, unit: string, max: number, ticks: readonly number[]): string {
  if (unit === 'ms' && max >= 1000) return `${+(v / 1000).toFixed(1)} s`;
  if (unit === 'usd' && v > 0 && v < 100 && ticks.length >= 2) {
    const step = ticks[1] - ticks[0];
    if (step > 0) {
      let decimals = 6;
      for (const d of [2, 3, 4, 5, 6]) {
        const scaled = step * 10 ** d;
        if (Math.abs(scaled - Math.round(scaled)) < 1e-6) {
          decimals = d;
          break;
        }
      }
      return `$${+v.toFixed(decimals)}`;
    }
  }
  return formatMetricValue(v, unit);
}

export const formatMetricTime = (iso: string, range: MetricsRange) => {
  const d = new Date(iso);
  return range === '7d' || range === '30d'
    ? d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
    : d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
};

/** A time tick's anchor: the first and last hug the plot's edges, the rest center on their bucket. */
const tickAnchor = (i: number, buckets: number): 'start' | 'middle' | 'end' => (i === 0 ? 'start' : i === buckets - 1 ? 'end' : 'middle');

/** Clear space kept between two time labels on the axis. */
const TICK_GAP = 24;

let measureCtx: CanvasRenderingContext2D | null | undefined;
function tickLabelWidth(text: string): number {
  if (measureCtx === undefined) {
    try {
      measureCtx = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d');
    } catch {
      measureCtx = null;
    }
  }
  if (!measureCtx) return text.length * 7.5;
  measureCtx.font = '12px "Google Sans Flex", sans-serif';
  return Math.ceil(measureCtx.measureText(text).width) + 2;
}

/** The tightest space between two time labels, used only when the peak's rule leaves room for three no other way. */
const TICK_GAP_TIGHT = 12;

/** Clear space kept between a regular tick label and a marked bucket's dashed rule. */
const RULE_GAP = 40;
/** The fewest time ticks an axis keeps. */
const MIN_TICKS = 3;

/**
 * The buckets whose time the axis labels: up to five ticks spread across the range, fewer when the plot is too narrow
 * for five labels with 24px between them, and never overlapping a marked bucket's dashed rule.
 */
function timeTickIndices(buckets: number, plotW = Infinity, labelWidth = 0, marked: number | null = null): number[] {
  if (buckets <= 0) return [];
  const slack = plotW / buckets;
  const fits = (count: number) => (count === 2 ? plotW - 2 * labelWidth : plotW / (count - 1) - 1.5 * labelWidth) >= TICK_GAP + slack;
  const n = labelWidth > 0 ? ([5, 4, 3, 2].find(fits) ?? 2) : 5;
  const spread = (count: number) =>
    Array.from({ length: count }, (_, k) => Math.min(buckets - 1, Math.round((k / (count - 1)) * (buckets - 1)))).filter(
      (i, k, all) => all.indexOf(i) === k,
    );
  const even = spread(n);
  if (marked === null || !Number.isFinite(plotW) || labelWidth <= 0) return even;
  const step = plotW / buckets;
  const x = (i: number) => i * step + step / 2;
  const box = (i: number): [number, number] => {
    const a = tickAnchor(i, buckets);
    return a === 'start' ? [x(i), x(i) + labelWidth] : a === 'end' ? [x(i) - labelWidth, x(i)] : [x(i) - labelWidth / 2, x(i) + labelWidth / 2];
  };
  const rule = x(marked);
  const clear = (i: number) => {
    const [l, r] = box(i);
    return rule < l - RULE_GAP || rule > r + RULE_GAP;
  };
  const kept = even.filter(clear);
  if (kept.length >= Math.min(MIN_TICKS, even.length)) return kept;
  const pack = (gap: number) => {
    const picks: number[] = [];
    for (const i of Array.from({ length: buckets }, (_, k) => k).filter(clear)) {
      const last = picks[picks.length - 1];
      if (last === undefined || box(i)[0] >= box(last)[1] + gap) picks.push(i);
    }
    return picks;
  };
  let picks = pack(TICK_GAP);
  if (picks.length < MIN_TICKS) picks = pack(TICK_GAP_TIGHT);
  return picks.length >= kept.length ? picks : kept;
}

function topRounded(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.max(0, Math.min(r, w / 2, h));
  ctx.beginPath();
  ctx.moveTo(x, y + h);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h);
  ctx.closePath();
  ctx.fill();
}

function spreadLabels(ys: number[], gap = 14): number[] {
  const order = ys.map((y, i) => ({ y, i })).sort((a, b) => a.y - b.y);
  for (let k = 1; k < order.length; k++) order[k].y = Math.max(order[k].y, order[k - 1].y + gap);
  const out = [...ys];
  for (const o of order) out[o.i] = o.y;
  return out;
}

const dash = (pattern: string) => pattern.split(' ').map(Number);

interface AdkMetricReference {
  value: number;
  label: string;
  overIsBad?: boolean;
}

interface Model {
  n: number;
  stacked: boolean;
  keys: string[];
  names: string[];
  inks: ChartInk[];
  customKeys: (string | undefined)[];
  tracked: number;
  values: (number | undefined)[][];
  targetMax: number;
  ticks: number[];
  reference?: AdkMetricReference;
  marked: number | null;
  width: number;
  plotW: number;
  hover: number | null;
  hasData: boolean;
}

interface Anim {
  model: Model | null;
  max: number;
  shown: Map<string, number[]>;
  slide: number;
  last: number;
  inks: ChartInks | null;
  customInks: Record<string, string>;
}

/**
 * One metric card: `<canvas>` marks gliding toward each update via one animation loop, DOM UI kit text for axes and
 * end labels, collision-free time ticks, optional peak guide, and interactive bucket brush (`onSelectWindow`).
 */
export const MetricChartCard: React.FC<{
  id: string;
  chart: MetricChart;
  range: MetricsRange;
  emphasis?: string;
  reference?: AdkMetricReference;
  takeaway?: string;
  /** How the takeaway's figure was measured, in a hover card on it: Token volume's "Sample data". */
  takeawayHover?: StatusHover;
  /** Bucket index marked with a dashed guide to the axis and a dot on the tracked series. */
  mark?: number;
  /** Bar ink by series name, for series other than the status codes (a turn chart's errors in bad ink). */
  inks?: Record<string, string>;
  /** Custom hover/keyboard readout formatter per bucket index. */
  formatReadout?: (bucketIndex: number) => string | null;
  /** Click/drag bucket range picker. */
  onSelectWindow?: (selection: ChartSelection | null) => void;
  /** Picked window drawn over the plot while its buckets are present. */
  selection?: ChartSelection | null;
  className?: string;
  /** A control at the end of the header line, after the legend: a connected column's grip. */
  handle?: React.ReactNode;
}> = ({ id, chart, range, emphasis, reference, takeaway, takeawayHover, mark, inks, formatReadout, onSelectWindow, selection = null, className, handle }) => {
  const [plotRef, width] = useVizWidth<HTMLDivElement>();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const probeRef = useRef<HTMLSpanElement>(null);
  const yLabelsRef = useRef<HTMLDivElement>(null);
  const endLabelsRef = useRef<HTMLDivElement>(null);
  const refLabelRef = useRef<HTMLSpanElement>(null);
  const kickRef = useRef<() => void>(() => {});
  const reduceRef = useRef(false);
  const anim = useRef<Anim>({ model: null, max: 1, shown: new Map(), slide: 0, last: 0, inks: null, customInks: {} });
  const [draft, setDraft] = useState<ChartSelection | null>(null);
  const draftRef = useRef<ChartSelection | null>(null);
  const dragFrom = useRef<number | null>(null);
  const reduce = !!useReducedMotion();

  const buckets = chart.series[0]?.points.length ?? 0;
  const stacked = chart.kind === 'bars';
  const tracked = stacked ? null : (emphasis ?? (chart.series.length === 1 ? chart.series[0]?.name : null));
  const drawn = useMemo(
    () => (stacked ? chart.series : [...chart.series].sort((a, b) => Number(a.name === tracked) - Number(b.name === tracked))),
    [chart, stacked, tracked],
  );
  const scale = useMemo(() => {
    let m = reference?.value ?? 0;
    for (let i = 0; i < buckets; i++) {
      if (stacked) m = Math.max(m, chart.series.reduce((sum, s) => sum + (s.points[i]?.value ?? 0), 0));
      else for (const s of chart.series) m = Math.max(m, s.points[i]?.value ?? 0);
    }
    if (!stacked && chart.unit === 'ratio' && m === 0) {
      return { max: 0.1, ticks: vizTicks(0.1) };
    }
    if (isIntegerUnit(chart.unit)) {
      return vizIntegerScale(m);
    }
    const max = vizNiceMax(m);
    return { max, ticks: vizTicks(max) };
  }, [chart, buckets, stacked, reference]);
  const { max, ticks } = scale;

  const endW = stacked ? 0 : END_W;
  const plotW = Math.max(0, width - AXIS_W - endW);
  const step = buckets > 0 ? plotW / buckets : 0;
  const cx = (i: number) => AXIS_W + i * step + step / 2;
  // A ratio line chart (Error rate) uses undefined for buckets with no traffic and 0 for a measured 0% rate;
  // bars and other charts treat > 0 as plotted data so zero-only empty states stay quiet.
  const hasData =
    !stacked && chart.unit === 'ratio'
      ? !chart.error && chart.series.some((s) => s.points.some((p) => p.value !== undefined && Number.isFinite(p.value)))
      : chart.series.some((s) => s.points.some((p) => p.value !== undefined && p.value > 0));
  // The skim: the pointer or Left, Right, Home, End and Escape put the guideline on a bucket. Keys and
  // focus reach the plot only while it has data (its `tabIndex`); the pointer skims at any time.
  const skim = useSkim({ count: buckets });
  const hover = skim.active;
  const selectable = !!onSelectWindow && buckets > 0 && hasData;
  const picked = selectable ? selectionIndices(chart, draft ?? selection) : null;
  const [selLo, selHi] = picked ?? [-1, -1];
  const unitNote =
    chart.unit === 'ms' || chart.unit === 'ratio' || chart.unit === '%' || chart.unit === 'usd' || chart.unit.toLowerCase() === chart.title.toLowerCase()
      ? ''
      : chart.unit;
  const marked = mark !== undefined && mark >= 0 && mark < buckets ? mark : null;
  const widestTime = useMemo(
    () => (chart.series[0]?.points ?? []).reduce((w, p) => Math.max(w, tickLabelWidth(formatMetricTime(p.time, range))), 0),
    [chart, range],
  );
  const timeTicks = timeTickIndices(buckets, plotW, widestTime, marked);
  // A ms axis whose ticks reach a second reads every tick in seconds, including zero ("0 s" under "2.5 s").
  const tickLabel = (v: number) => formatMetricTick(v, chart.unit, max, ticks);

  const model = useMemo<Model>(
    () => ({
      n: buckets,
      stacked,
      keys: (chart.series[0]?.points ?? []).map((p) => p.time),
      names: drawn.map((s) => s.name),
      inks: metricSeriesInks(
        drawn.map((s) => s.name),
        stacked,
        tracked,
        inks,
      ),
      customKeys: drawn.map((s) => (stacked && inks?.[s.name] ? s.name : undefined)),
      tracked: drawn.findIndex((s) => s.name === tracked),
      values: Array.from({ length: buckets }, (_, i) => drawn.map((s) => s.points[i]?.value)),
      targetMax: max,
      ticks,
      reference,
      marked,
      width,
      plotW,
      hover,
      hasData,
    }),
    [buckets, stacked, chart, drawn, tracked, inks, max, ticks, reference, marked, width, plotW, hover, hasData],
  );

  const drawFrame = useCallback((time: number): boolean => {
    const a = anim.current;
    const m = a.model;
    const canvas = canvasRef.current;
    if (!m || !canvas || m.width <= 0) return false;
    const ctx = canvas.getContext('2d');
    if (!ctx) return false;
    const still = reduceRef.current;
    const dt = a.last ? Math.min(100, time - a.last) : 1000 / 60;
    a.last = time;
    const k = lerpShare(dt, still);
    let moving = false;

    if (Math.abs(a.slide) > 0.25 && !still) {
      a.slide -= a.slide * k;
      moving = true;
    } else a.slide = 0;

    let shownMax = 0;
    for (let s = 0; s < m.n; s++) {
      const key = m.keys[s];
      const target = m.values[s];
      let shown = a.shown.get(key);
      if (!shown) {
        shown = target.map((t) => t ?? NaN);
        a.shown.set(key, shown);
      }
      let stack = 0;
      for (let j = 0; j < target.length; j++) {
        const t = target[j];
        if (t === undefined) shown[j] = NaN;
        else if (!Number.isFinite(shown[j])) shown[j] = t;
        else {
          const d = t - shown[j];
          if (Math.abs(d) > Math.max(1e-6, Math.abs(t) * 1e-3)) {
            shown[j] += d * k;
            moving = true;
          } else shown[j] = t;
        }
        if (Number.isFinite(shown[j])) {
          if (m.stacked) stack += Math.max(0, shown[j]);
          else shownMax = Math.max(shownMax, shown[j]);
        }
      }
      if (m.stacked) shownMax = Math.max(shownMax, stack);
    }
    if (a.shown.size > m.n + 2) for (const key of [...a.shown.keys()]) if (!m.keys.includes(key)) a.shown.delete(key);
    const goal = Math.max(m.targetMax, shownMax);
    if (Math.abs(goal - a.max) > goal * 1e-3) {
      a.max = Math.max(shownMax, a.max + (goal - a.max) * k);
      moving = true;
    } else a.max = goal;

    const dpr = window.devicePixelRatio || 1;
    const H = HEIGHT + AXIS_H;
    if (canvas.width !== Math.round(m.width * dpr) || canvas.height !== Math.round(H * dpr)) {
      canvas.width = Math.round(m.width * dpr);
      canvas.height = Math.round(H * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, m.width, H);
    const resolvedInks = a.inks;
    if (!resolvedInks || a.max <= 0) return moving;
    const colorOf = (j: number) => (m.customKeys[j] && a.customInks[m.customKeys[j]!]) || resolvedInks[m.inks[j]];
    const yOf = (v: number) => HEIGHT - (Math.max(0, v) / a.max) * HEIGHT;
    const slotW = m.n > 0 ? m.plotW / m.n : 0;
    const xOf = (s: number) => AXIS_W + (s + 0.5) * slotW + a.slide;
    const shownAt = (s: number) => a.shown.get(m.keys[s]) ?? [];

    ctx.lineWidth = 1;
    ctx.lineCap = 'round';
    for (const v of m.ticks) {
      if (v > a.max * 1.001) continue;
      const yy = Math.round(yOf(v)) + (v === 0 ? -0.5 : 0.5);
      ctx.setLineDash(v === 0 ? [] : dash(VIZ_DASH.grid));
      ctx.strokeStyle = v === 0 ? resolvedInks.baseline : resolvedInks.grid;
      ctx.beginPath();
      ctx.moveTo(AXIS_W, yy);
      ctx.lineTo(AXIS_W + m.plotW, yy);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    ctx.save();
    ctx.beginPath();
    ctx.rect(AXIS_W, -VIZ_STROKE.line, m.plotW, HEIGHT + 2 * VIZ_STROKE.line);
    ctx.clip();
    if (m.stacked) {
      const barW = Math.max(1, slotW * 0.7);
      for (let s = 0; s < m.n; s++) {
        const shown = shownAt(s);
        const x0 = xOf(s) - barW / 2;
        ctx.globalAlpha = m.hover === null || m.hover === s ? 1 : 0.55;
        const segs = shown.map((_, j) => j).filter((j) => Number.isFinite(shown[j]) && shown[j] > 0);
        let base = 0;
        segs.forEach((j, idx) => {
          const top = yOf(base + shown[j]);
          const h = Math.max(0, yOf(base) - top);
          base += shown[j];
          ctx.fillStyle = colorOf(j);
          if (idx === segs.length - 1) topRounded(ctx, x0, top, barW, h, VIZ_BAR_RADIUS);
          else ctx.fillRect(x0, top, barW, h);
        });
      }
      ctx.globalAlpha = 1;
    } else {
      const trace = (j: number, keep: (s: number) => boolean = () => true) => {
        ctx.beginPath();
        let open = false;
        for (let s = 0; s < m.n; s++) {
          const v = shownAt(s)[j];
          if (!Number.isFinite(v) || !keep(s)) {
            open = false;
            continue;
          }
          if (open) ctx.lineTo(xOf(s), yOf(v));
          else ctx.moveTo(xOf(s), yOf(v));
          open = true;
        }
      };
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      if (m.tracked >= 0 && m.names.length === 1 && m.hasData) {
        const pts = Array.from({ length: m.n }, (_, s) => shownAt(s)[0]);
        const first = pts.findIndex((v) => Number.isFinite(v));
        const lastI = pts.map((v) => Number.isFinite(v)).lastIndexOf(true);
        if (first >= 0) {
          trace(0);
          ctx.lineTo(xOf(lastI), HEIGHT);
          ctx.lineTo(xOf(first), HEIGHT);
          ctx.closePath();
          const wash = ctx.createLinearGradient(0, 0, 0, HEIGHT);
          wash.addColorStop(0, resolvedInks.accentWash);
          wash.addColorStop(1, withAlpha(resolvedInks.accentWash, 0));
          ctx.fillStyle = wash;
          ctx.fill();
        }
      }
      if (m.reference) {
        const ry = yOf(m.reference.value);
        ctx.setLineDash(dash(VIZ_DASH.plan));
        ctx.lineCap = 'butt';
        ctx.strokeStyle = resolvedInks.baseline;
        ctx.lineWidth = VIZ_STROKE.reference;
        ctx.beginPath();
        ctx.moveTo(AXIS_W, ry);
        ctx.lineTo(AXIS_W + m.plotW, ry);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.lineCap = 'round';
      }
      m.names.forEach((_, j) => {
        trace(j);
        ctx.strokeStyle = colorOf(j);
        ctx.lineWidth = j === m.tracked ? VIZ_STROKE.line : VIZ_STROKE.reference;
        ctx.stroke();
      });
      // Render dots for isolated points flanked by undefined buckets so sparse traffic stays visible.
      m.names.forEach((_, j) => {
        for (let s = 0; s < m.n; s++) {
          const v = shownAt(s)[j];
          if (!Number.isFinite(v)) continue;
          const prevFinite = s > 0 && Number.isFinite(shownAt(s - 1)[j]);
          const nextFinite = s + 1 < m.n && Number.isFinite(shownAt(s + 1)[j]);
          if (prevFinite || nextFinite) continue;
          const overAlert = m.reference?.overIsBad && j === m.tracked && v > m.reference.value;
          ctx.fillStyle = overAlert ? resolvedInks.bad : colorOf(j);
          ctx.beginPath();
          ctx.arc(xOf(s), yOf(v), VIZ_DOT_R - 1, 0, 2 * Math.PI);
          ctx.fill();
        }
      });
      const ref = m.reference;
      if (ref?.overIsBad && m.tracked >= 0) {
        const v = (s: number) => shownAt(s)[m.tracked];
        trace(m.tracked, (s) => v(s) > ref.value || (v(s + 1) ?? 0) > ref.value || (v(s - 1) ?? 0) > ref.value);
        ctx.strokeStyle = resolvedInks.bad;
        ctx.lineWidth = VIZ_STROKE.line;
        ctx.stroke();
      }
    }
    ctx.restore();

    if (!m.stacked && m.marked !== null && m.tracked >= 0 && m.hasData) {
      const v = shownAt(m.marked)[m.tracked];
      if (Number.isFinite(v)) {
        const mx = xOf(m.marked);
        ctx.setLineDash(dash(VIZ_DASH.grid));
        ctx.strokeStyle = resolvedInks.baseline;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(mx, yOf(v));
        ctx.lineTo(mx, HEIGHT);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = resolvedInks.accent;
        ctx.beginPath();
        ctx.arc(mx, yOf(v), VIZ_DOT_R, 0, 2 * Math.PI);
        ctx.fill();
      }
    }

    if (m.hover !== null && m.hover < m.n) {
      const hx = xOf(m.hover);
      ctx.strokeStyle = resolvedInks.baseline;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(hx, 0);
      ctx.lineTo(hx, HEIGHT);
      ctx.stroke();
      if (!m.stacked) {
        m.names.forEach((_, j) => {
          const v = shownAt(m.hover!)[j];
          if (!Number.isFinite(v)) return;
          ctx.beginPath();
          ctx.arc(hx, yOf(v), VIZ_DOT_R, 0, 2 * Math.PI);
          ctx.fillStyle = colorOf(j);
          ctx.fill();
          ctx.strokeStyle = resolvedInks.surface;
          ctx.lineWidth = 2;
          ctx.stroke();
        });
      }
    }

    if (!m.stacked && m.tracked >= 0) {
      let last = -1;
      for (let s = m.n - 1; s >= 0; s--) {
        if (Number.isFinite(shownAt(s)[m.tracked])) {
          last = s;
          break;
        }
      }
      if (last >= 0) {
        const v = shownAt(last)[m.tracked];
        const ink = m.reference?.overIsBad && v > m.reference.value ? resolvedInks.bad : resolvedInks.accent;
        ctx.beginPath();
        ctx.arc(xOf(last), yOf(v), VIZ_DOT_R, 0, 2 * Math.PI);
        ctx.fillStyle = ink;
        ctx.fill();
      }
    }

    const place = (el: HTMLElement, y: number, visible = true) => {
      const t = `translate3d(0, ${(y - 8).toFixed(1)}px, 0)`;
      if (el.style.transform !== t) el.style.transform = t;
      const o = visible ? '1' : '0';
      if (el.style.opacity !== o) el.style.opacity = o;
    };
    for (const el of Array.from(yLabelsRef.current?.children ?? []) as HTMLElement[]) {
      const v = Number(el.dataset.v);
      place(el, yOf(v), v <= a.max * 1.001);
    }
    const refY = m.reference ? yOf(m.reference.value) : null;
    if (refLabelRef.current && refY !== null) place(refLabelRef.current, refY);
    const ends = endLabelsRef.current;
    if (ends && !m.stacked) {
      const ys = m.names.map((_, j) => {
        for (let s = m.n - 1; s >= 0; s--) {
          const v = shownAt(s)[j];
          if (Number.isFinite(v)) return yOf(v);
        }
        return yOf(0);
      });
      const spread = spreadLabels(ys);
      (Array.from(ends.children) as HTMLElement[]).forEach((el, j) => {
        const y = spread[j] ?? 0;
        place(el, refY !== null && Math.abs(y - refY) < 14 ? y + (y < refY ? -7 : 7) : y);
      });
    }
    return moving;
  }, []);

  useEffect(() => {
    const el = plotRef.current;
    let raf = 0;
    let visible = true;
    const loop = (t: number) => {
      raf = 0;
      if (drawFrame(t) && visible) raf = requestAnimationFrame(loop);
    };
    const kick = () => {
      if (raf || !visible) return;
      anim.current.last = 0;
      raf = requestAnimationFrame(loop);
    };
    kickRef.current = kick;
    const io =
      el && typeof IntersectionObserver === 'function'
        ? new IntersectionObserver((entries) => {
            visible = entries.some((e) => e.isIntersecting);
            if (visible) kick();
          })
        : null;
    if (el) io?.observe(el);
    const mo =
      typeof MutationObserver === 'function'
        ? new MutationObserver(() => {
            anim.current.inks = readInks(probeRef.current) ?? anim.current.inks;
            anim.current.customInks = readCustomInks(probeRef.current, inks);
            kick();
          })
        : null;
    mo?.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    kick();
    return () => {
      cancelAnimationFrame(raf);
      io?.disconnect();
      mo?.disconnect();
      kickRef.current = () => {};
    };
  }, [drawFrame, plotRef, inks]);

  useLayoutEffect(() => {
    const a = anim.current;
    const prev = a.model;
    reduceRef.current = reduce;
    const timeOf = (key: string | undefined) => (key ? Date.parse(key) : NaN);
    if (!prev || prev.n !== model.n || prev.stacked !== model.stacked || prev.names.join() !== model.names.join()) {
      a.shown.clear();
      a.slide = 0;
      a.max = model.targetMax;
    } else if (prev.keys[0] !== model.keys[0]) {
      const bucket = timeOf(model.keys[1]) - timeOf(model.keys[0]);
      const shift = (timeOf(model.keys[0]) - timeOf(prev.keys[0])) / bucket;
      const slots = Math.round(shift);
      if (bucket > 0 && slots >= 1 && slots <= 3 && Math.abs(shift - slots) < 1e-6) {
        if (!reduce) a.slide += slots * (model.plotW / Math.max(1, model.n));
      } else {
        a.shown.clear();
        a.slide = 0;
        a.max = model.targetMax;
      }
    }
    a.model = model;
    a.inks = readInks(probeRef.current) ?? a.inks;
    a.customInks = readCustomInks(probeRef.current, inks);
    kickRef.current();
  }, [model, reduce, inks]);

  const readout =
    hover !== null && chart.series[0]?.points[hover]
      ? (formatReadout?.(hover) ??
        `${formatMetricTime(chart.series[0].points[hover].time, range)}: ${chart.series
          .map((s) => `${s.name} ${s.points[hover]?.value !== undefined ? formatMetricValue(s.points[hover].value!, chart.unit) : '–'}`)
          .join(', ')}`)
      : null;
  const lastOf = (s: MetricChart['series'][number]) => [...s.points].reverse().find((p) => p.value !== undefined)?.value;
  const indexAt = (e: React.PointerEvent<HTMLDivElement>) =>
    step > 0 ? Math.floor((e.clientX - e.currentTarget.getBoundingClientRect().left - AXIS_W) / step) : -1;
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const i = indexAt(e);
    if (dragFrom.current !== null && step > 0) {
      const next = selectionOf(chart, dragFrom.current, Math.max(0, Math.min(buckets - 1, i)));
      draftRef.current = next;
      setDraft(next);
    }
  };
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!selectable || (e.button && e.button !== 0)) return;
    const i = indexAt(e);
    if (i < 0 || i >= buckets) return;
    dragFrom.current = i;
    const next = selectionOf(chart, i, i);
    draftRef.current = next;
    setDraft(next);
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const endDrag = () => {
    if (dragFrom.current === null) return;
    dragFrom.current = null;
    const next = draftRef.current;
    draftRef.current = null;
    setDraft(null);
    if (next) onSelectWindow?.(next);
  };
  const cancelDrag = () => {
    dragFrom.current = null;
    draftRef.current = null;
    setDraft(null);
  };

  return (
    <ChartCard
      id={id}
      className={className}
      title={chart.title}
      caption={takeaway ?? unitNote}
      captionHover={takeaway && takeawayHover?.bullets ? { title: chart.title, bullets: takeawayHover.bullets, marker: takeawayHover.marker } : undefined}
      readout={readout}
      end={
        <>
          {stacked && chart.series.length > 1 && (
            <ul className="flex shrink-0 flex-wrap items-center justify-end gap-x-3 gap-y-1">
              {chart.series.map((s, j) => (
                <li key={s.name} className={cn('flex items-center gap-1.5', ACC_CARD_MUTED)}>
                  <span aria-hidden className="size-2 rounded-none" style={{ background: inks?.[s.name] ?? CHART_INKS[model.inks[j]] }} />
                  {s.name}
                </li>
              ))}
            </ul>
          )}
          {handle}
        </>
      }
      label={takeaway ? `${chart.title}. ${takeaway}` : chart.title}
      skim={skim}
      focusable={hasData}
      height={HEIGHT + AXIS_H}
      bucketAt={(offset) => skimBucketAt(offset, { start: AXIS_W, step, count: buckets })}
      crosshair={selectable}
      plotRef={plotRef}
      onPointerMove={onPointerMove}
      onPointerDown={onPointerDown}
      onPointerUp={endDrag}
      onPointerCancel={cancelDrag}
    >
      <canvas
        ref={canvasRef}
        aria-hidden
        className="absolute inset-0"
        style={{ width: width || undefined, height: HEIGHT + AXIS_H }}
      />
      {selLo >= 0 && (
        <div
          data-window-selection=""
          aria-hidden
          className="pointer-events-none absolute top-0"
          style={{ left: AXIS_W + selLo * step, width: (selHi - selLo + 1) * step, height: HEIGHT, background: VIZ_INK.wash }}
        />
      )}
      <span ref={probeRef} aria-hidden className="pointer-events-none absolute size-0 overflow-hidden">
        {(Object.keys(CHART_INKS) as ChartInk[]).map((key) => (
          <span key={key} data-ink={key} style={{ color: CHART_INKS[key] }} />
        ))}
        {Object.entries(inks ?? {}).map(([name, color]) => (
          <span key={`custom:${name}`} data-custom-ink={name} style={{ color }} />
        ))}
      </span>
      {width > 0 && (
        <div aria-hidden className="pointer-events-none absolute inset-0">
          {hasData && (
            <div ref={yLabelsRef}>
              {ticks.map((v) => (
                <span key={v} data-v={v} className={cn(VIZ_TICK, 'absolute left-0 top-0 text-right')} style={{ width: AXIS_W - 8, color: VIZ_INK.label }}>
                  {tickLabel(v)}
                </span>
              ))}
            </div>
          )}
          {!stacked && reference && (
            <span ref={refLabelRef} className={cn(VIZ_TICK, 'absolute top-0 whitespace-nowrap')} style={{ left: AXIS_W + plotW + 8, color: VIZ_INK.label }}>
              {reference.label}
            </span>
          )}
          {!stacked && (
            <div ref={endLabelsRef}>
              {drawn.map((s) => {
                const end = lastOf(s);
                const isTracked = s.name === tracked;
                return (
                  <span
                    key={s.name}
                    className={cn(isTracked ? VIZ_CALLOUT : VIZ_TICK, 'absolute top-0 whitespace-nowrap')}
                    style={{ left: AXIS_W + plotW + 8, color: isTracked ? VIZ_INK.data : VIZ_INK.label, opacity: end === undefined ? 0 : undefined }}
                  >
                    {end === undefined ? '' : drawn.length === 1 ? formatMetricValue(end, chart.unit) : `${s.name} ${formatMetricValue(end, chart.unit)}`}
                  </span>
                );
              })}
            </div>
          )}
          {buckets > 0 &&
            timeTicks.map((i) => {
              const anchor = tickAnchor(i, buckets);
              return (
                <span
                  key={i}
                  className={cn(VIZ_TICK, 'absolute whitespace-nowrap')}
                  style={{
                    left: cx(i),
                    top: HEIGHT + 5,
                    color: VIZ_INK.label,
                    transform: anchor === 'middle' ? 'translateX(-50%)' : anchor === 'end' ? 'translateX(-100%)' : undefined,
                  }}
                >
                  {formatMetricTime(chart.series[0].points[i].time, range)}
                </span>
              );
            })}
        </div>
      )}
      {width > 0 && !hasData && (
        <p className="absolute inset-0 flex items-center justify-center body-medium text-ui-on-surface-variant">{chart.error || ADK_METRICS_NO_DATA}</p>
      )}
    </ChartCard>
  );
};
