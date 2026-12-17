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

// Small chart parts from the UI kit Data Viz guide (values in accViz.ts):
// the sparkline under a KPI, the change beside a number, the gauge laid flat,
// and the skeleton a chart shows before its numbers arrive.
import React, { useLayoutEffect, useRef, useState } from 'react';
import { Icon } from '../../../styles/Icons.tsx';
import { cn } from '../../../lib/utils.ts';
import { Tooltip } from '../../tooltip/Tooltip.tsx';
import { CODE_FONT_FAMILY } from '../../code/codeFont.ts';
import { createKeyCounter } from '../listKey.ts';
import { ACC_CARD_FILL } from '../card.ts';
import { VIZ_DASH, VIZ_DOT_R, VIZ_INK, VIZ_STATE_INK, VIZ_STROKE, VIZ_TICK, VIZ_TONE_INK, type VizDirection, type VizState, type VizTone } from './viz.ts';
import { nearestSkimStop } from '../../../sdk/core/focus/skim.ts';
import { useSkim } from '../../../sdk/react/useSkim.ts';

/** The element's width, kept current by a ResizeObserver (0 until measured). */
export function useVizWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setWidth(el.clientWidth);
    measure();
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
    ro?.observe(el);
    return () => ro?.disconnect();
  }, []);
  return [ref, width];
}

/**
 * A sparkline: the trend under a KPI, so a steady climb reads apart from a
 * one-off spike before anyone opens a chart. No axis or labels: an amount, so
 * the line is accent blue over a faint accent wash, with an accent dot on the
 * latest value, the one the figure above reports. An
 * optional dashed reference (a goal, an alert) shows where the line should
 * stay; the part over it turns bad when `overIsBad`.
 */
export const VizSparkline: React.FC<{
  values: (number | undefined)[];
  label: string;
  height?: number;
  reference?: number;
  overIsBad?: boolean;
  /** The axis floor; the line's own minimum when unset. */
  min?: number;
  /** Skip drawing when narrower than this (in px) so tight tiles never squeeze the trend into noise. */
  minWidth?: number;
  /** Per-bucket label shown as the pointer or keyboard skims across the line. */
  points?: readonly string[];
  /**
   * Called with the bucket the skim is on each time it moves, and with `null` when it ends. A host that shows the
   * readout in its own caption slot passes this and no `points`, so no float opens.
   */
  onSkim?: (index: number | null) => void;
  className?: string;
}> = ({ values, label, height = 32, reference, overIsBad, min, minWidth, points, onSkim, className }) => {
  const [ref, width] = useVizWidth<HTMLDivElement>();
  const washId = `viz-wash-${React.useId().replace(/:/g, '')}`;
  const definedIndices = React.useMemo(
    () => values.reduce<number[]>((acc, v, i) => (v !== undefined ? [...acc, i] : acc), []),
    [values],
  );
  const known = definedIndices.map((i) => values[i] as number);
  const pad = VIZ_DOT_R + 1;
  const isConstant = known.length > 0 && Math.min(...known) === Math.max(...known);
  const calmMidFlat = isConstant && known[0] > 0 && reference === undefined;
  const lo = min ?? Math.min(...known, reference ?? Infinity);
  const hi = Math.max(...known, reference ?? -Infinity);
  const span = hi - lo || 1;
  const x = (i: number) => pad + (values.length > 1 ? (i / (values.length - 1)) * (width - 2 * pad) : (width - 2 * pad) / 2);
  const y = (v: number) => (calmMidFlat ? height / 2 : pad + (1 - (v - lo) / span) * (height - 2 * pad));
  const path = (test: (v: number) => boolean) =>
    values
      .map((v, i) => (v === undefined || !test(v) ? null : `${x(i)},${y(v)}`))
      .reduce<string[]>((acc, pt, i, all) => {
        if (pt !== null) acc.push(`${i === 0 || all[i - 1] === null ? 'M' : 'L'}${pt}`);
        return acc;
      }, [])
      .join(' ');
  const washPath = () => {
    if (calmMidFlat) return '';
    const runs: string[] = [];
    let start: number | null = null;
    let end = 0;
    const pts: string[] = [];
    for (let i = 0; i <= values.length; i++) {
      const v = i < values.length ? values[i] : undefined;
      if (v !== undefined) {
        if (start === null) start = i;
        end = i;
        pts.push(`${pts.length === 0 ? 'M' : 'L'}${x(i)},${y(v)}`);
      } else if (start !== null) {
        runs.push(`${pts.join(' ')} L${x(end)},${height} L${x(start)},${height} Z`);
        start = null;
        pts.length = 0;
      }
    }
    return runs.join(' ');
  };
  const lastIndex = definedIndices.length > 0 ? definedIndices[definedIndices.length - 1] : -1;
  const last = lastIndex >= 0 ? values[lastIndex] : undefined;
  const draw = width > 0 && definedIndices.length >= 3 && (minWidth === undefined || width >= minWidth);
  const canSkim = draw && ((!!points && points.length > 0) || !!onSkim) && definedIndices.length > 0;
  const strokeInk = VIZ_INK.accent;
  const dotInk = VIZ_INK.accent;
  const washInk = VIZ_INK.accentWash;
  // The skim (`useSkim`): the pointer or Left, Right, Home, End and Escape, on buckets with a value.
  const skim = useSkim({
    count: values.length,
    defined: (i) => values[i] !== undefined,
    disabled: !canSkim,
    onActiveChange: (next) => onSkim?.(next),
  });
  const active = skim.active;
  const activeTip = canSkim && active !== null && values[active] !== undefined ? points?.[active] : undefined;

  const nearestDefined = (clientX: number, rect: DOMRect): number | null => {
    if (definedIndices.length === 0 || values.length === 0) return null;
    const spanPx = Math.max(1, (rect.width || width) - 2 * pad);
    const ratio = values.length > 1 ? Math.min(1, Math.max(0, (clientX - rect.left - pad) / spanPx)) : 0;
    return nearestSkimStop(definedIndices, ratio * (values.length - 1));
  };

  return (
    <div
      ref={ref}
      role="img"
      aria-label={label}
      tabIndex={canSkim ? 0 : undefined}
      onMouseMove={
        canSkim
          ? (e) => {
              const idx = nearestDefined(e.clientX, e.currentTarget.getBoundingClientRect());
              if (idx !== null) skim.point(idx, e);
            }
          : undefined
      }
      onMouseLeave={canSkim ? skim.leave : undefined}
      onFocus={canSkim ? skim.onFocus : undefined}
      onBlur={canSkim ? skim.onBlur : undefined}
      onKeyDown={canSkim ? skim.onKeyDown : undefined}
      className={cn(
        'relative w-full',
        canSkim && 'cursor-crosshair rounded-extra-small outline-none focus-visible:ring-2 focus-visible:ring-ui-on-surface',
        className,
      )}
      style={{ height }}
    >
      {draw && (
        <svg width={width} height={height} className="absolute inset-0 overflow-visible" aria-hidden>
          <defs>
            <linearGradient id={washId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={washInk} stopOpacity={1} />
              <stop offset="100%" stopColor={washInk} stopOpacity={0} />
            </linearGradient>
          </defs>
          {reference !== undefined && (
            <line x1={0} x2={width} y1={y(reference)} y2={y(reference)} style={{ stroke: VIZ_INK.baseline }} strokeWidth={1} strokeDasharray={VIZ_DASH.plan} />
          )}
          <path d={washPath()} fill={`url(#${washId})`} data-viz-wash="" />
          {active !== null && values[active] !== undefined && (
            <line x1={x(active)} x2={x(active)} y1={0} y2={height} style={{ stroke: VIZ_INK.baseline }} strokeWidth={1} data-viz-skim-guide="" />
          )}
          <path d={path(() => true)} fill="none" style={{ stroke: strokeInk }} strokeWidth={VIZ_STROKE.spark} strokeLinejoin="round" strokeLinecap="round" />
          {overIsBad && reference !== undefined && (
            // Over the reference: each run of buckets above it, drawn again in bad ink.
            <path
              d={values
                .map((v, i) => {
                  const prev = values[i - 1];
                  if (v === undefined || v <= reference) return '';
                  return `${prev !== undefined && prev > reference ? 'L' : 'M'}${x(i)},${y(v)}`;
                })
                .join(' ')}
              fill="none"
              style={{ stroke: VIZ_INK.bad }}
              strokeWidth={VIZ_STROKE.spark}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          )}
          {definedIndices.map((i) => {
            if (i === lastIndex || values[i - 1] !== undefined || values[i + 1] !== undefined) return null;
            const v = values[i]!;
            const fill = overIsBad && reference !== undefined && v > reference ? VIZ_INK.bad : strokeInk;
            return <circle key={`iso-${i}`} cx={x(i)} cy={y(v)} r={2} style={{ fill }} data-viz-isolated-dot="" />;
          })}
          {last !== undefined && (
            <circle
              cx={x(lastIndex)}
              cy={y(last)}
              r={VIZ_DOT_R - 1}
              style={{ fill: overIsBad && reference !== undefined && last > reference ? VIZ_INK.bad : dotInk }}
            />
          )}
          {active !== null && values[active] !== undefined && (
            <circle
              cx={x(active)}
              cy={y(values[active]!)}
              r={VIZ_DOT_R}
              strokeWidth={2}
              style={{ fill: dotInk, stroke: ACC_CARD_FILL }}
              data-viz-skim-dot=""
            />
          )}
        </svg>
      )}
      {activeTip !== undefined && active !== null && values[active] !== undefined && (
        <Tooltip
          key={active}
          content={activeTip}
          open
          onOpenChange={(next) => {
            if (!next) skim.set(null);
          }}
          placement="top"
          showArrow={false}
        >
          <span
            aria-hidden
            data-viz-skim-anchor=""
            className="pointer-events-none absolute h-2 w-2 -translate-x-1/2 -translate-y-1/2"
            style={{ left: x(active), top: y(values[active]!) }}
          />
        </Tooltip>
      )}
    </div>
  );
};

/**
 * A change beside a number: the arrow in the change's tone (good green, bad
 * red, neither muted), then the amount and what it compares with in muted ink:
 * "↑ 4.8 pts vs the day before". Only the glyph takes the status color: status
 * text on a tonal card misses 4.5:1 in light (Home's change pattern).
 */
export const VizDelta: React.FC<{ id?: string; direction: VizDirection; tone: VizTone; amount: string; context?: string; className?: string }> = ({
  id,
  direction,
  tone,
  amount,
  context,
  className,
}) => (
  <span id={id} data-tone={tone} className={cn('inline-flex flex-wrap items-center gap-x-1 body-small tabular-nums text-ui-on-surface-variant', className)}>
    <span className="inline-flex items-center font-[500]">
      {direction !== 'none' && (
        <Icon size={16} style={{ color: VIZ_TONE_INK[tone] }} aria-hidden>
          {direction === 'up' ? 'arrow_upward' : 'arrow_downward'}
        </Icon>
      )}
      {amount}
    </span>
    {context && <span>{context}</span>}
  </span>
);

/**
 * A skeleton for one figure in a cell or card: a bone (`SkeletonBone`'s look, sized by `className`), the glint inside it
 * only. Hidden from assistive tech unless given a `label`.
 */
export const VizSkeletonPill: React.FC<{ className?: string; label?: string; id?: string; 'data-pick-pending'?: string }> = ({ className = 'h-2.5 w-8', label, ...rest }) => (
  <span
    {...rest}
    {...(label ? { role: 'status', 'aria-label': label } : { 'aria-hidden': true })}
    data-skeleton-bone=""
    className={cn('acc-viz-skeleton inline-block rounded-full align-middle', className)}
    style={{ background: VIZ_INK.ghost }}
  />
);

/** The ghost bars' heights, as fractions of the chart's: a plausible series, never a reading. */
const SKELETON_BARS = [0.42, 0.55, 0.48, 0.62, 0.58, 0.7, 0.52, 0.66, 0.6, 0.74, 0.68, 0.8, 0.64, 0.72, 0.58, 0.76];
/** The ghost line's path, in a 100 x 40 box. */
const SKELETON_LINE = 'M0,30 C12,26 20,28 30,22 S48,24 58,18 S78,16 88,12 L100,10';

/**
 * A chart's skeleton: its own shape (bars or a line) in ghost ink, so the reader knows what is coming and where to look.
 * The glint sweeps inside the ghost marks only, never across the chart's box: each bar is a bone whose glint starts a little after the one before it, so one sweep crosses the bars, and
 * the line masks a band that crosses it. Reduced motion holds it still. `role="status"` names what is loading.
 */
export const VizSkeleton: React.FC<{
  kind: 'bars' | 'line';
  height: number;
  label: string;
  /** How many bars, as many as the loaded chart draws (a 30-day histogram: 30). Default 16. */
  bars?: number;
  className?: string;
}> = ({ kind, height, label, bars = SKELETON_BARS.length, className }) => {
  // An id the SVG's `url(#…)` references read as is: React's own ids carry colons.
  const id = `acc-viz-sk-${React.useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  return (
    <div role="status" aria-label={label} data-viz-skeleton={kind} className={cn('relative w-full', className)} style={{ height }}>
      {kind === 'bars' ? (
        <div className={cn('absolute inset-0 flex items-end px-[2%]', bars > 20 ? 'gap-1' : 'gap-[3%]')}>
          {Array.from({ length: bars }, (_, i) => (
            <span
              key={i}
              data-skeleton-bone=""
              className="acc-viz-skeleton flex-1 rounded-t-extra-small"
              style={{ height: `${SKELETON_BARS[i % SKELETON_BARS.length] * 100}%`, background: VIZ_INK.ghost, ['--acc-glint-delay' as string]: `${Math.round((i * 480) / bars)}ms` }}
            />
          ))}
        </div>
      ) : (
        <svg className="absolute inset-0 h-full w-full" viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden>
          <defs>
            <linearGradient id={`${id}-glint`} x1="0" x2="1" y1="0" y2="0">
              <stop offset="0" stopColor="var(--sys-color-on-surface)" stopOpacity="0" />
              <stop offset="0.5" stopColor="var(--sys-color-on-surface)" stopOpacity="0.07" />
              <stop offset="1" stopColor="var(--sys-color-on-surface)" stopOpacity="0" />
            </linearGradient>
            <mask id={`${id}-line`} maskUnits="userSpaceOnUse" x="0" y="0" width="100" height="40">
              <path d={SKELETON_LINE} fill="none" stroke="white" strokeWidth={3} vectorEffect="non-scaling-stroke" />
            </mask>
          </defs>
          <path d={SKELETON_LINE} fill="none" style={{ stroke: VIZ_INK.ghost }} strokeWidth={3} vectorEffect="non-scaling-stroke" />
          <g mask={`url(#${id}-line)`}>
            <rect data-skeleton-bone="" className="acc-viz-glint" x="0" y="0" width="100" height="40" fill={`url(#${id}-glint)`} />
          </g>
        </svg>
      )}
    </div>
  );
};

/** A lettered mark's diameter: the run badge's (`Mono`, 20px), so the chart's A is the A of the chips and columns. */
export const VIZ_RUN_MARK = 20;
/** The least distance between two lettered marks' centers: the disc and a 4px gap (UI kit xs), so both letters read. */
export const VIZ_RUN_MARK_PITCH = VIZ_RUN_MARK + 4;

/**
 * A run's mark in a chart: a disc that carries the run's letter in the run badge's size and
 * face, so which mark is which run reads on the mark itself, not from a legend. The reference run is hollow (an ink ring
 * around `hollowFill`, the card's fill by default, so a line under it never shows through); every other run is solid ink
 * with its letter knocked out. A legend draws the same disc.
 */
export const VizRunMark: React.FC<{ letter: string; reference?: boolean; hollowFill?: string; className?: string }> = ({
  letter,
  reference = false,
  hollowFill = 'var(--sys-color-surface-bright)',
  className,
}) => (
  <span
    data-viz-run-mark={reference ? 'reference' : 'run'}
    className={cn('inline-flex shrink-0 items-center justify-center rounded-full body-small', className)}
    style={{
      width: VIZ_RUN_MARK,
      height: VIZ_RUN_MARK,
      fontFamily: CODE_FONT_FAMILY,
      ...(reference
        ? { background: hollowFill, border: `1.5px solid ${VIZ_INK.data}`, color: VIZ_INK.data }
        : { background: VIZ_INK.data, color: 'var(--sys-color-surface-bright)' }),
    }}
  >
    {letter}
  </span>
);

/**
 * Where marks sit on a track `width` px wide: each at its own x, unless two would sit closer than `pitch`; then the
 * crowded marks spread evenly from their midpoint, a pitch apart, and stay on the track. Marks at one value keep their
 * order (the reference first, so A reads left of B). A null x stays null.
 */
export function vizSpread(xs: (number | null)[], width: number, pitch: number): (number | null)[] {
  type Cluster = { items: { i: number; x: number }[]; start: number };
  const span = (c: Cluster) => (c.items.length - 1) * pitch;
  const place = (c: Cluster) => {
    const mean = c.items.reduce((sum, it) => sum + it.x, 0) / c.items.length;
    c.start = Math.min(Math.max(mean - span(c) / 2, 0), Math.max(0, width - span(c)));
  };
  const items = xs.flatMap((x, i) => (x === null ? [] : [{ i, x }])).sort((a, b) => a.x - b.x || a.i - b.i);
  const clusters: Cluster[] = [];
  for (const item of items) {
    const cluster: Cluster = { items: [item], start: 0 };
    place(cluster);
    clusters.push(cluster);
    while (clusters.length > 1) {
      const prev = clusters[clusters.length - 2];
      const last = clusters[clusters.length - 1];
      if (prev.start + span(prev) + pitch <= last.start + 1e-6) break;
      prev.items.push(...last.items);
      clusters.pop();
      place(prev);
    }
  }
  const out: (number | null)[] = xs.map(() => null);
  for (const c of clusters) c.items.forEach((it, k) => (out[it.i] = c.start + k * pitch));
  return out;
}

/** One run's mark on a dumbbell row: the first mark of a row is the reference (hollow), the rest solid. */
export interface VizDumbbellMark {
  value: number | null;
  /** The mark's name in its tooltip ("B · 0.88"). */
  label: string;
  /** The run's letter ("A", "B"): the mark draws as its lettered disc (`VizRunMark`). Without one, a small ring or dot. */
  letter?: string;
  /** Who the mark is (a run id): when the order changes, each mark keeps its place and trades letter and fill there. */
  key?: string;
  /**
   * The change from the reference, as a fact: `good` or `bad` beyond noise colours the line from the ring to this
   * mark; anything else keeps it in ink.
   */
  state?: VizState | null;
}

export interface VizDumbbellRow {
  id: string;
  label: React.ReactNode;
  marks: VizDumbbellMark[];
  /** The metric's pass bar, drawn as a dashed tick. */
  threshold?: number | null;
  /** The row's axis domain `[min, max]`; defaults to `[0, 1]`. */
  domain?: readonly [number, number];
  /** Formats axis ticks (`min`, midpoint, `max`) for this row's domain. */
  formatTick?: (v: number) => string;
  /** The values at the row's end ("0.85 → 0.88 +0.03"). */
  readout: React.ReactNode;
  /** The row's whole sentence for a screen reader. */
  aria: string;
}

const DUMBBELL_ROW = 40;
const DEFAULT_DOMAIN: readonly [number, number] = [0, 1];
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const pctOf = (v: number) => `${clamp01(v) * 100}%`;
const normIn = (v: number, domain: readonly [number, number]) => clamp01((v - domain[0]) / (domain[1] - domain[0] || 1));
const defaultTick = (v: number, domain: readonly [number, number]) => {
  if (v === 0) return '0';
  if (domain[0] === 0 && domain[1] === 1) return v.toFixed(1);
  return Number.isInteger(v) ? String(v) : Number(v.toFixed(1)).toString();
};

/**
 * The Data Viz guide's comparison dumbbell ("Comparison & forecast"): one row per metric on
 * its own domain (default 0 to 1, or `[min, max]` for unbounded durations/counts), the reference run hollow, each other
 * run solid, a line from the reference to each run, and the metric's pass bar as a dashed tick. A mark with a `letter`
 * is its run's lettered disc (`VizRunMark`): discs that would overlap spread from their midpoint
 * just enough for both letters to read (`vizSpread`), and the pass bar's tick stands 4px past a disc on it. Ink carries
 * the data; the line takes the status colour only when the change it spans is beyond noise (a fact the caller passes as
 * `state`), so which metrics moved, how far and whether the move is real reads before any number. When all rows share one domain, a single axis sits below; when rows have different scales, each row draws its
 * own labeled axis ticks so no unbounded metric clamps onto `[0, 1]`.
 */
export const VizDumbbell: React.FC<{ id: string; label: string; rows: VizDumbbellRow[]; labelWidth?: number; className?: string }> = ({
  id,
  label,
  rows,
  labelWidth = 176,
  className,
}) => {
  // The plot's width (the axis row shares the tracks' column), so lettered discs can make room for each other.
  const [axisRef, plotW] = useVizWidth<HTMLSpanElement>();
  const lettered = rows.some((row) => row.marks.some((m) => m.letter));
  const rowDomain = (row: VizDumbbellRow): readonly [number, number] =>
    row.domain && row.domain[1] > row.domain[0] ? row.domain : DEFAULT_DOMAIN;
  const tickOf = (row: VizDumbbellRow, v: number) => (row.formatTick ? row.formatTick(v) : defaultTick(v, rowDomain(row)));
  const firstDomain = rows.length ? rowDomain(rows[0]!) : DEFAULT_DOMAIN;
  const firstTickKey = rows.length
    ? [firstDomain[0], (firstDomain[0] + firstDomain[1]) / 2, firstDomain[1]].map((t) => tickOf(rows[0]!, t)).join('|')
    : '0|0.5|1.0';
  const sharedAxis =
    rows.length === 0 ||
    rows.every((r) => {
      const d = rowDomain(r);
      if (d[0] !== firstDomain[0] || d[1] !== firstDomain[1]) return false;
      const key = [d[0], (d[0] + d[1]) / 2, d[1]].map((t) => tickOf(r, t)).join('|');
      return key === firstTickKey;
    });
  return (
    <div id={id} className={cn('grid min-w-0 items-center gap-x-6', className)} style={{ gridTemplateColumns: `minmax(0, ${labelWidth}px) minmax(96px, 1fr) auto` }}>
      <div role="list" aria-label={label} className="col-span-full grid grid-cols-[subgrid]">
        {rows.map((row) => {
          const domain = rowDomain(row);
          const ref = row.marks[0]?.value;
          const rowPct = (v: number) => pctOf(normIn(v, domain));
          // Each mark's center in px once the plot is measured (lettered discs spread), else its value's percent.
          const spread =
            lettered && plotW > 0
              ? vizSpread(row.marks.map((m) => (typeof m.value === 'number' ? normIn(m.value, domain) * plotW : null)), plotW, VIZ_RUN_MARK_PITCH)
              : null;
          const px = (i: number) => spread?.[i] ?? null;
          const lineOf = (i: number, r: number, v: number): React.CSSProperties => {
            const a = px(0);
            const b = px(i);
            const nr = normIn(r, domain);
            const nv = normIn(v, domain);
            return a !== null && b !== null
              ? { left: Math.min(a, b), width: Math.abs(b - a) }
              : { left: pctOf(Math.min(nr, nv)), width: `calc(${pctOf(Math.max(nr, nv))} - ${pctOf(Math.min(nr, nv))})` };
          };
          const rowTicks = [domain[0], (domain[0] + domain[1]) / 2, domain[1]];
          return (
            <React.Fragment key={row.id}>
              <div id={`${id}-${row.id}`} role="listitem" aria-label={row.aria} className="col-span-full grid grid-cols-[subgrid] items-center" style={{ height: DUMBBELL_ROW }}>
                <span aria-hidden className="min-w-0 truncate body-medium text-ui-on-surface">
                  {row.label}
                </span>
                <span aria-hidden className="relative h-full">
                  {[0, 0.5, 1].map((t) => (
                    <span key={t} className="absolute inset-y-0 w-0 border-l border-dotted" style={{ left: pctOf(t), borderColor: VIZ_INK.grid }} />
                  ))}
                  <span className="absolute inset-x-0 top-1/2 h-px -translate-y-1/2" style={{ background: VIZ_INK.track }} />
                  {typeof row.threshold === 'number' && (
                    <span
                      data-viz-dumbbell-threshold
                      className="absolute top-1/2 w-0 -translate-x-1/2 -translate-y-1/2 border-l-[1.5px] border-dashed"
                      style={{ left: rowPct(row.threshold), height: lettered ? VIZ_RUN_MARK + 8 : 18, borderColor: VIZ_INK.baseline }}
                    />
                  )}
                  {typeof ref === 'number' && (() => {
                    const lineKeyOf = createKeyCounter();
                    return row.marks.slice(1).map((m, k) =>
                      typeof m.value === 'number' && Math.abs(m.value - ref) > 1e-9 ? (
                        <span
                          key={lineKeyOf(m.key ?? `${m.letter ?? ''}:${m.label}`)}
                          data-viz-dumbbell-line={m.state ?? 'none'}
                          className="absolute top-1/2 -translate-y-1/2 rounded-full"
                          style={{ ...lineOf(k + 1, ref, m.value), height: VIZ_STROKE.line, background: m.state ? VIZ_STATE_INK[m.state] : VIZ_INK.secondary }}
                        />
                      ) : null,
                    );
                  })()}
                  {(() => {
                    const markKeyOf = createKeyCounter();
                    return row.marks.map((m, i) =>
                      typeof m.value !== 'number' ? null : m.letter ? (
                        <Tooltip key={markKeyOf(m.key ?? `${m.letter}:${m.label}`)} content={m.label}>
                          <span
                            data-viz-dumbbell-mark={m.letter}
                            className="absolute top-1/2 flex -translate-x-1/2 -translate-y-1/2"
                            style={{ left: px(i) ?? rowPct(m.value) }}
                          >
                            <VizRunMark letter={m.letter} reference={i === 0} />
                          </span>
                        </Tooltip>
                      ) : (
                        <Tooltip key={markKeyOf(m.key ?? m.label)} content={m.label}>
                          <span
                            className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full"
                            style={{
                              left: rowPct(m.value),
                              width: VIZ_DOT_R * 2 + (i === 0 ? 0 : 1),
                              height: VIZ_DOT_R * 2 + (i === 0 ? 0 : 1),
                              ...(i === 0
                                ? { background: 'var(--sys-color-surface-bright)', border: `1.5px solid ${VIZ_INK.data}` }
                                : { background: VIZ_INK.data }),
                            }}
                          />
                        </Tooltip>
                      ),
                    );
                  })()}
                </span>
                <span className="justify-self-end whitespace-nowrap body-small tabular-nums text-ui-on-surface-variant">{row.readout}</span>
              </div>
              {!sharedAxis && (
                <>
                  <span aria-hidden />
                  <span aria-hidden data-viz-dumbbell-row-axis={row.id} className={cn('relative mb-1 h-4', VIZ_TICK)} style={{ color: VIZ_INK.label }}>
                    {([
                      ['min', rowTicks[0], '0%', ''],
                      ['mid', rowTicks[1], '50%', '-translate-x-1/2'],
                      ['max', rowTicks[2], '100%', '-translate-x-full'],
                    ] as const).map(([slot, t, left, align]) => (
                      <span key={slot} className={cn('absolute top-0 whitespace-nowrap', align)} style={{ left }}>
                        {tickOf(row, t)}
                      </span>
                    ))}
                  </span>
                  <span aria-hidden />
                </>
              )}
            </React.Fragment>
          );
        })}
      </div>
      <span aria-hidden />
      <span
        ref={axisRef}
        aria-hidden
        data-viz-dumbbell-axis={sharedAxis ? 'shared' : 'per-row'}
        className={cn('relative', sharedAxis ? 'h-4' : 'h-0', VIZ_TICK)}
        style={{ color: VIZ_INK.label }}
      >
        {sharedAxis &&
          ([
            ['min', firstDomain[0], '0%', ''],
            ['mid', (firstDomain[0] + firstDomain[1]) / 2, '50%', '-translate-x-1/2'],
            ['max', firstDomain[1], '100%', '-translate-x-full'],
          ] as const).map(([slot, t, left, align]) => (
            <span key={slot} className={cn('absolute top-0 whitespace-nowrap', align)} style={{ left }}>
              {rows.length ? tickOf(rows[0]!, t) : defaultTick(t, firstDomain)}
            </span>
          ))}
      </span>
      <span aria-hidden />
    </div>
  );
};

