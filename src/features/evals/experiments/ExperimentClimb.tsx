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

// The Experiments list's Score over time chart (`SectionHeader` + `ChartCard` + `useSkim`): plots up to 4 bounded
// higher-is-better metric series across finished runs (normalizing to `% of metric scale` automatically when mixed
// bounded scales appear together), with clickable legend chips and an overflow `Select` to customize series or
// isolate any single metric in its native scale with gate bar and best-so-far step line.
import React, { useCallback, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { cn } from '../../../lib/utils.ts';
import { ACC_CARD_FILL } from '../../../ui/shared/card.ts';
import { SectionCard } from '../../../ui/shared/calm/SectionCard.tsx';
import { ACC_HOVER_CARD, HoverBody, HoverBullets, HoverFloat, HoverHeader } from '../../../ui/shared/calm/hoverCard.tsx';
import { HeaderIconButton } from '../../../ui/shared/HeaderIconButton.tsx';
import { cardClass } from '../../../ui/shared/motion.ts';
import { SectionHeader } from '../../../sdk/patterns/section-header/SectionHeader.tsx';
import { ChartCard } from '../../../sdk/patterns/chart-card/ChartCard.tsx';
import { Select, SELECT_ALIGN_END, type SelectOption } from '../../../sdk/patterns/select/Select.tsx';
import { EmptyLine } from '../../../sdk/patterns/empty-state/EmptyState.tsx';
import { useSkim } from '../../../sdk/react/useSkim.ts';
import { VIZ_CALLOUT, VIZ_CATEGORICAL, VIZ_CATEGORICAL_ORDER, VIZ_DASH, VIZ_DOT_R, VIZ_INK, VIZ_STROKE, VIZ_TICK, vizTicks } from '../../../ui/shared/dataviz/viz.ts';
import { useVizWidth } from '../../../ui/shared/dataviz/VizParts.tsx';
import { ADK_CONTENT_DELAY, PillSelect } from '../../../platform/shared/PageFrame.tsx';
import { fill } from '../../../platform/shared/evalFormat.ts';
import { compareRunHeader, formatEvalMetricValue, metricDomain, varyingRunLabelsOf } from '../../../platform/evals/experimentStats.ts';
import { metricTick, score } from './ExperimentBits.tsx';
import { isClimbPointBelowGate, MAX_MULTI_SERIES, normalizeClimbScore, type ClimbPoint, type ClimbSeries, type MultiClimb } from './experimentClimb.ts';
import {
  ADK_EXP_CLIMB_ALL,
  ADK_EXP_CLIMB_ARIA,
  ADK_EXP_CLIMB_BEST,
  ADK_EXP_CLIMB_CANDIDATE,
  ADK_EXP_CLIMB_TITLE,
  ADK_EXP_FILTER_CLEAR,
  adkExpClimbCount,
} from '../../../copy.ts';
import {
  ADK_EXP_CLIMB_ALL_METRICS,
  ADK_EXP_CLIMB_MAX_SELECTED,
  ADK_EXP_CLIMB_METRICS_GROUP_SCORED,
  ADK_EXP_CLIMB_METRICS_GROUP_SINGLE,
  ADK_EXP_CLIMB_METRICS_PICKER,
  ADK_EXP_CLIMB_NORMALIZED_CAPTION,
  adkExpClimbBelowGate,
  adkExpClimbGate,
  adkExpClimbHoverLine,
  adkExpClimbMoreMetrics,
  adkExpClimbScaleRange,
} from '../../../copy/eval.ts';

export const CLIMB_HEIGHT = 180;
const CLIMB_PAD_TOP = 16;
const CLIMB_PLOT_H = 132;
const AXIS_W_MIN = 28;
const PAD_X = 12;
/** Room after the last run for the best line's name in single-metric mode. */
const END_W = 84;
const ALL = 'all';

const DAY_MS = 24 * 60 * 60 * 1000;
const WHEN = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const DAY = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' });
const HOUR = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' });

const formatSeriesValue = (s: ClimbSeries, val: number) =>
  !s.unit && (!s.scale || (s.scale[0] === 0 && s.scale[1] === 1)) ? score(val) : formatEvalMetricValue(val, s.unit, s.scale);

const formatBoundNumber = (val: number) => (Number.isInteger(val) ? String(val) : val.toFixed(1));

const formatScaleMeta = (s: ClimbSeries) => {
  if (!s.effectiveScale) return null;
  return adkExpClimbScaleRange(formatBoundNumber(s.effectiveScale[0]), formatBoundNumber(s.effectiveScale[1]));
};

const seriesColorAt = (index: number) => VIZ_CATEGORICAL[VIZ_CATEGORICAL_ORDER[index % VIZ_CATEGORICAL_ORDER.length]].fill;

const sameScale = (a: readonly [number, number] | null, b: readonly [number, number] | null) =>
  Boolean(a && b && Math.abs(a[0] - b[0]) <= 1e-6 && Math.abs(a[1] - b[1]) <= 1e-6);

/** The multi-series Score over time chart; `id` prefixes every element. */
export const ExperimentClimb: React.FC<{
  id: string;
  climb: MultiClimb;
  /** Picks a candidate; null shows them all. */
  onCandidate: (candidate: string | null) => void;
  onOpen: (id: string) => void;
}> = ({ id, climb, onCandidate, onOpen }) => {
  const [ref, width] = useVizWidth<HTMLDivElement>();
  const plotRef = useRef<HTMLDivElement | null>(null);
  const [plotEl, setPlotEl] = useState<HTMLDivElement | null>(null);
  const bindPlotRef = useCallback((el: HTMLDivElement | null) => {
    plotRef.current = el;
    setPlotEl(el);
  }, []);
  const allSeries = climb.allSeries.length ? climb.allSeries : climb.series;
  const defaultsKey = `${climb.dataset}|${climb.candidate ?? ''}|${climb.defaultMetrics.join(',')}|${climb.initialFocusedMetric ?? ''}`;
  const [lastDefaultsKey, setLastDefaultsKey] = useState(defaultsKey);
  const [selectedMetrics, setSelectedMetrics] = useState<string[]>(() =>
    climb.defaultMetrics.length ? climb.defaultMetrics : climb.series.map((s) => s.metric),
  );
  const [focusedMetric, setFocusedMetric] = useState<string | null>(() => climb.initialFocusedMetric);
  if (lastDefaultsKey !== defaultsKey) {
    setLastDefaultsKey(defaultsKey);
    setSelectedMetrics(climb.defaultMetrics.length ? climb.defaultMetrics : climb.series.map((s) => s.metric));
    setFocusedMetric(climb.initialFocusedMetric);
  }

  const seriesByMetric = useMemo(() => new Map(allSeries.map((s) => [s.metric, s])), [allSeries]);
  const validSelected = useMemo(
    () => selectedMetrics.filter((m) => seriesByMetric.has(m)),
    [selectedMetrics, seriesByMetric],
  );
  const activeMultiSeries = useMemo(
    () => (validSelected.length ? validSelected.map((m) => seriesByMetric.get(m)!) : climb.series),
    [validSelected, seriesByMetric, climb.series],
  );
  const activeMetric = focusedMetric && seriesByMetric.has(focusedMetric) ? focusedMetric : null;
  const visibleSeries = useMemo(
    () => (activeMetric ? [seriesByMetric.get(activeMetric)!] : activeMultiSeries),
    [activeMetric, seriesByMetric, activeMultiSeries],
  );
  const isSingleView = visibleSeries.length === 1;
  const singleSeries = isSingleView ? visibleSeries[0] : null;
  const isNormalizedMixed = useMemo(() => {
    if (isSingleView) return false;
    const first = visibleSeries[0]?.effectiveScale ?? null;
    return visibleSeries.some(
      (s) => s.boundedHigher && (!sameScale(s.effectiveScale, [0, 1]) || !sameScale(s.effectiveScale, first)),
    );
  }, [isSingleView, visibleSeries]);

  const runs = climb.runs;
  const runTimes = useMemo(() => runs.map((r) => Date.parse(r.started ?? r.at) || 0), [runs]);
  const runIndexById = useMemo(() => new Map(runs.map((r, i) => [r.runId, i])), [runs]);
  const varyingLabels = useMemo(() => varyingRunLabelsOf(runs), [runs]);
  const last = runs.length - 1;

  // The skim (`useSkim`): ChartCard handles arrows, Home, End, focus, blur and pointer leave. Enter opens the run.
  const skim = useSkim({ count: runs.length, orientation: 'both', focusStart: 'none', escape: false });
  const active = skim.active;
  const shown = active !== null && active <= last ? active : null;

  const pointByRun = useMemo(() => {
    const bySeries = new Map<string, Map<string, ClimbPoint>>();
    for (const s of allSeries) {
      bySeries.set(s.metric, new Map(s.points.map((p) => [p.exp.runId, p])));
    }
    return bySeries;
  }, [allSeries]);

  const readoutText = useMemo(() => {
    if (shown === null) return undefined;
    const run = runs[shown];
    const at = runTimes[shown];
    const vals = visibleSeries
      .map((s) => {
        const pt = pointByRun.get(s.metric)?.get(run.runId);
        if (!pt) return null;
        const valText = formatSeriesValue(s, pt.score);
        if (isSingleView && typeof s.threshold === 'number') {
          const gate = isClimbPointBelowGate(s, pt.score)
            ? adkExpClimbBelowGate(formatSeriesValue(s, s.threshold))
            : adkExpClimbGate(formatSeriesValue(s, s.threshold));
          return `${s.metric} ${valText} (${gate})`;
        }
        return `${s.metric} ${valText}`;
      })
      .filter((v): v is string => Boolean(v));
    const runTitle = varyingLabels.get(run.runId) ?? compareRunHeader(run).title;
    const head = `${runTitle}, ${WHEN.format(at)}`;
    return vals.length ? `${head}: ${vals.join(', ')}` : head;
  }, [shown, runs, runTimes, visibleSeries, pointByRun, isSingleView, varyingLabels]);

  const activeDomain = useMemo<readonly [number, number]>(() => {
    if (singleSeries) {
      const vals = singleSeries.points.map((p) => p.score);
      return metricDomain(runs, singleSeries.metric, vals, singleSeries.threshold, singleSeries.unit);
    }
    if (visibleSeries.every((s) => s.boundedHigher)) return [0, 1];
    return climb.domain;
  }, [singleSeries, visibleSeries, runs, climb.domain]);

  const [minD, maxD] = activeDomain;
  const spanD = maxD - minD > 0 ? maxD - minD : 1;
  const ticks = useMemo(() => {
    if (minD === 0 && maxD === 1) return [0, 0.5, 1];
    if (minD >= 0) return vizTicks(maxD - minD).map((t) => minD + t);
    const stepCount = 4;
    return Array.from({ length: stepCount + 1 }, (_, i) => minD + ((maxD - minD) * i) / stepCount);
  }, [minD, maxD]);

  const tickLabels = useMemo(
    () =>
      isNormalizedMixed
        ? ticks.map((t) => `${Math.round(t * 100)}%`)
        : ticks.map((t) => metricTick(t, activeDomain, singleSeries ? singleSeries.unit : climb.unit)),
    [ticks, isNormalizedMixed, activeDomain, singleSeries, climb.unit],
  );
  const maxTickChars = Math.max(2, ...tickLabels.map((s) => s.length));
  const axisW = Math.max(AXIS_W_MIN, Math.ceil(maxTickChars * 7.5) + 12);

  const t0 = runTimes[0] ?? 0;
  const t1 = runTimes[last] ?? 0;
  const endReserve = isSingleView ? END_W : PAD_X;
  const plotW = Math.max(0, width - axisW - PAD_X * 2 - endReserve);
  const xFor = (at: number, runId?: string) => {
    if (t1 > t0) return axisW + PAD_X + ((at - t0) / (t1 - t0)) * plotW;
    if (runs.length > 1 && runId !== undefined) {
      const idx = runIndexById.get(runId);
      if (idx !== undefined) return axisW + PAD_X + (idx / (runs.length - 1)) * plotW;
    }
    return axisW + PAD_X + plotW / 2;
  };
  const plotScore = (s: ClimbSeries, raw: number) => (isNormalizedMixed && s.boundedHigher ? normalizeClimbScore(s, raw) : raw);
  const y = (v: number) => CLIMB_PAD_TOP + (1 - Math.min(1, Math.max(0, (v - minD) / spanD))) * CLIMB_PLOT_H;
  const endX = runs.length ? xFor(runTimes[last], runs[last]?.runId) : axisW + PAD_X;
  const timeTicks =
    runs.length === 2 && t1 > t0
      ? [t0, t1]
      : runs.length > 2 && t1 > t0
        ? plotW > 360
          ? [t0, (t0 + t1) / 2, t1]
          : [t0, t1]
        : runs.length
          ? [t0]
          : [];
  const tickFormat = t1 - t0 < DAY_MS ? HOUR : DAY;

  const onPlotKeyDown = (e: React.KeyboardEvent) => {
    if (e.target !== plotRef.current) return;
    if ((e.key === 'Enter' || e.key === ' ') && shown !== null) {
      e.preventDefault();
      onOpen(runs[shown].runId);
    }
  };

  const totalRuns = climb.candidates.reduce((n, c) => n + c.count, 0);
  const candidatePicker =
    climb.candidates.length > 1 ? (
      <PillSelect
        id={`${id}-candidate`}
        label={ADK_EXP_CLIMB_CANDIDATE}
        icon="smart_toy"
        compact
        value={climb.candidate ?? ALL}
        onChange={(v) => onCandidate(v === ALL ? null : v)}
        options={[
          { value: ALL, label: ADK_EXP_CLIMB_ALL, supporting: adkExpClimbCount(totalRuns) },
          ...climb.candidates.map((c) => ({ value: c.value, label: c.label, supporting: adkExpClimbCount(c.count) })),
        ]}
      />
    ) : undefined;

  const legendSeries = useMemo(() => {
    if (!singleSeries || activeMultiSeries.some((s) => s.metric === singleSeries.metric)) return activeMultiSeries;
    return [...activeMultiSeries, singleSeries];
  }, [activeMultiSeries, singleSeries]);

  const boundedSeriesList = useMemo(() => allSeries.filter((s) => s.boundedHigher), [allSeries]);
  const singleOnlySeriesList = useMemo(() => allSeries.filter((s) => !s.boundedHigher), [allSeries]);
  const hiddenCount = Math.max(0, allSeries.length - activeMultiSeries.length);

  const pickerOptions = useMemo<SelectOption<string>[]>(() => {
    const latestSupporting = (s: ClimbSeries) => {
      const latestPt = s.points[s.points.length - 1];
      if (!latestPt) return undefined;
      const valStr = formatSeriesValue(s, latestPt.score);
      if (typeof s.threshold === 'number' && isClimbPointBelowGate(s, latestPt.score)) {
        return `${valStr}, ${adkExpClimbBelowGate(formatSeriesValue(s, s.threshold))}`;
      }
      return valStr;
    };
    const boundedOpts: SelectOption<string>[] = boundedSeriesList.map((s) => ({
      value: s.metric,
      label: s.metric,
      supporting: latestSupporting(s),
      group: boundedSeriesList.length && singleOnlySeriesList.length ? ADK_EXP_CLIMB_METRICS_GROUP_SCORED : undefined,
      disabled: !validSelected.includes(s.metric) && validSelected.length >= MAX_MULTI_SERIES,
      reason: ADK_EXP_CLIMB_MAX_SELECTED,
    }));
    const singleOpts: SelectOption<string>[] = singleOnlySeriesList.map((s, idx) => ({
      value: s.metric,
      label: s.metric,
      supporting: latestSupporting(s),
      group: ADK_EXP_CLIMB_METRICS_GROUP_SINGLE,
      divider: idx === 0 && boundedOpts.length > 0,
    }));
    return [...boundedOpts, ...singleOpts];
  }, [boundedSeriesList, singleOnlySeriesList, validSelected]);

  const pickerValue = useMemo(() => {
    if (activeMetric && singleOnlySeriesList.some((s) => s.metric === activeMetric)) {
      return [activeMetric];
    }
    return validSelected;
  }, [activeMetric, singleOnlySeriesList, validSelected]);

  const handlePickerChange = (nextValues: readonly string[]) => {
    const singleOnlyNames = new Set(singleOnlySeriesList.map((s) => s.metric));
    const pickedSingle = nextValues.find((v) => singleOnlyNames.has(v));
    if (pickedSingle) {
      setFocusedMetric((prev) => (prev === pickedSingle ? null : pickedSingle));
      return;
    }
    if (activeMetric && singleOnlyNames.has(activeMetric) && nextValues.length === 0) {
      setFocusedMetric(null);
      return;
    }
    const nextBounded = nextValues.filter((v) => !singleOnlyNames.has(v) && seriesByMetric.has(v));
    if (nextBounded.length === 0) return;
    setSelectedMetrics(nextBounded.slice(0, MAX_MULTI_SERIES));
    if (activeMetric && !nextBounded.includes(activeMetric)) setFocusedMetric(null);
  };

  const legend =
    allSeries.length > 1 ? (
      <div className="flex flex-wrap items-center justify-end gap-1" role="group" aria-label={ADK_EXP_CLIMB_TITLE}>
        {activeMetric !== null && (
          <button
            type="button"
            onClick={() => setFocusedMetric(null)}
            className="inline-flex h-6 items-center rounded-small px-1.5 body-small text-ui-on-surface-variant transition-colors hover:bg-ui-state-hover hover:text-ui-on-surface"
          >
            {ADK_EXP_CLIMB_ALL_METRICS}
          </button>
        )}
        {legendSeries.map((s) => {
          const selected = activeMetric === s.metric;
          const dimmed = activeMetric !== null && !selected;
          const colorIdx = allSeries.findIndex((allS) => allS.metric === s.metric);
          return (
            <button
              key={s.metric}
              type="button"
              aria-pressed={selected}
              onClick={() => setFocusedMetric((prev) => (prev === s.metric ? null : s.metric))}
              className={cn(
                'inline-flex h-6 items-center gap-1.5 rounded-small px-1.5 body-small transition-colors',
                selected
                  ? 'bg-ui-state-hover text-ui-on-surface'
                  : 'text-ui-on-surface-variant hover:bg-ui-state-hover hover:text-ui-on-surface',
                dimmed && 'opacity-45 hover:opacity-100',
              )}
            >
              <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: seriesColorAt(Math.max(0, colorIdx)) }} />
              <span className="max-w-[140px] truncate">{s.metric}</span>
            </button>
          );
        })}
        {hiddenCount > 0 && (
          <Select
            id={`${id}-more-metrics`}
            label={ADK_EXP_CLIMB_METRICS_PICKER}
            multiple
            width="wide"
            hideSelectedBackground
            placement={SELECT_ALIGN_END}
            options={pickerOptions}
            value={pickerValue}
            onValueChange={handlePickerChange}
            renderTrigger={(trigger) => (
              <button
                {...trigger.props({
                  className: cn(
                    'inline-flex h-6 items-center rounded-small px-1.5 body-small text-ui-on-surface-variant transition-colors hover:bg-ui-state-hover hover:text-ui-on-surface',
                    trigger.open && 'bg-ui-state-hover text-ui-on-surface',
                  ),
                })}
              >
                {adkExpClimbMoreMetrics(hiddenCount)}
              </button>
            )}
          />
        )}
      </div>
    ) : undefined;

  const bestRecord = singleSeries?.best ?? null;
  const bestPoints = singleSeries ? singleSeries.points.filter((p): p is ClimbPoint & { best: number } => p.best !== null) : [];
  const bestPath = bestPoints.map((p, i) => (i === 0 ? `M${xFor(p.at, p.exp.runId)},${y(p.best)}` : `H${xFor(p.at, p.exp.runId)} V${y(p.best)}`)).join(' ');
  const endBest = singleSeries?.points[singleSeries.points.length - 1]?.best ?? null;
  const activeRunId = shown !== null ? runs[shown].runId : null;
  const activeRunX = shown !== null ? xFor(runTimes[shown], runs[shown].runId) : null;

  const hoverBullets = useMemo(() => {
    if (isSingleView || shown === null) return [];
    const run = runs[shown];
    return visibleSeries.flatMap((s) => {
      const pt = pointByRun.get(s.metric)?.get(run.runId);
      if (!pt) return [];
      const valText = formatSeriesValue(s, pt.score);
      const parts: string[] = [];
      const scaleText = formatScaleMeta(s);
      if (isNormalizedMixed && scaleText) {
        parts.push(`${Math.round(normalizeClimbScore(s, pt.score) * 100)}%`);
        parts.push(scaleText);
      } else if (scaleText && s.effectiveScale && (Math.abs(s.effectiveScale[0]) > 1e-9 || Math.abs(s.effectiveScale[1] - 1) > 1e-9)) {
        parts.push(scaleText);
      }
      if (typeof s.threshold === 'number') {
        const thrText = formatSeriesValue(s, s.threshold);
        parts.push(isClimbPointBelowGate(s, pt.score) ? adkExpClimbBelowGate(thrText) : adkExpClimbGate(thrText));
      }
      return [{ key: s.metric, text: adkExpClimbHoverLine(s.metric, valText, parts.join(', ')) }];
    });
  }, [isSingleView, shown, runs, visibleSeries, pointByRun, isNormalizedMixed]);

  return (
    <motion.div id={id} variants={cardClass} custom={ADK_CONTENT_DELAY}>
      <SectionHeader id={`${id}-section`} title={ADK_EXP_CLIMB_TITLE} count={runs.length} countLabel={adkExpClimbCount(runs.length)} actions={candidatePicker}>
        <div onKeyDown={onPlotKeyDown}>
          <ChartCard
            id={`${id}-card`}
            title={singleSeries ? singleSeries.metric : <span className="sr-only">{ADK_EXP_CLIMB_TITLE}</span>}
            caption={isNormalizedMixed ? ADK_EXP_CLIMB_NORMALIZED_CAPTION : ''}
            readout={readoutText}
            end={legend}
            label={fill(ADK_EXP_CLIMB_ARIA, { headline: singleSeries ? singleSeries.metric : visibleSeries.map((s) => s.metric).join(', ') })}
            skim={skim}
            height={CLIMB_HEIGHT}
            plotRef={bindPlotRef}
          >
            <div ref={ref} className="relative h-full w-full">
              {width > 0 && (
                <svg
                  id={`${id}-chart`}
                  width={width}
                  height={CLIMB_HEIGHT}
                  className="absolute inset-0 overflow-visible"
                  aria-hidden="true"
                >
                  <g id={`${id}-y-ticks`}>
                    {ticks.map((t, i) => (
                      <g key={t}>
                        <line
                          x1={axisW}
                          x2={endX + PAD_X}
                          y1={y(t)}
                          y2={y(t)}
                          style={{ stroke: t === minD ? VIZ_INK.baseline : VIZ_INK.grid }}
                          strokeWidth={1}
                          strokeDasharray={t === minD ? undefined : VIZ_DASH.grid}
                          strokeLinecap="round"
                        />
                        <text x={axisW - 8} y={y(t)} dy="0.35em" textAnchor="end" className={VIZ_TICK} style={{ fill: VIZ_INK.label }}>
                          {tickLabels[i]}
                        </text>
                      </g>
                    ))}
                  </g>
                  <g id={`${id}-x-ticks`}>
                    {timeTicks.map((t, i) => (
                      <text
                        key={t}
                        x={xFor(t)}
                        y={CLIMB_HEIGHT - 6}
                        textAnchor={timeTicks.length === 1 ? 'middle' : i === 0 ? 'start' : i === timeTicks.length - 1 ? 'end' : 'middle'}
                        className={VIZ_TICK}
                        style={{ fill: VIZ_INK.label }}
                      >
                        {tickFormat.format(t)}
                      </text>
                    ))}
                  </g>
                  {activeRunX !== null && (
                    <line
                      x1={activeRunX}
                      x2={activeRunX}
                      y1={CLIMB_PAD_TOP}
                      y2={CLIMB_PAD_TOP + CLIMB_PLOT_H}
                      style={{ stroke: VIZ_INK.baseline }}
                      strokeWidth={1}
                    />
                  )}
                  {singleSeries && typeof singleSeries.threshold === 'number' && (
                    <line
                      x1={axisW}
                      x2={endX + PAD_X}
                      y1={y(singleSeries.threshold)}
                      y2={y(singleSeries.threshold)}
                      style={{ stroke: VIZ_INK.secondary }}
                      strokeWidth={1}
                      strokeDasharray={VIZ_DASH.grid}
                      strokeLinecap="round"
                    />
                  )}
                  {visibleSeries.map((s) => {
                    const colorIdx = allSeries.findIndex((allS) => allS.metric === s.metric);
                    const strokeColor = isSingleView ? VIZ_INK.secondary : seriesColorAt(Math.max(0, colorIdx));
                    const trendPath =
                      s.points.length > 1
                        ? s.points.map((p, i) => `${i === 0 ? 'M' : 'L'}${xFor(p.at, p.exp.runId)},${y(plotScore(s, p.score))}`).join(' ')
                        : '';
                    return (
                      <g key={s.metric}>
                        {trendPath && (
                          <path
                            id={isSingleView ? `${id}-trend` : `${id}-trend-${colorIdx}`}
                            d={trendPath}
                            fill="none"
                            style={{ stroke: strokeColor }}
                            strokeWidth={isSingleView ? 1.5 : VIZ_STROKE.line}
                            strokeLinejoin="round"
                            strokeLinecap="round"
                          />
                        )}
                        {s.points.map((p) => {
                          const isHover = activeRunId === p.exp.runId;
                          const isRecord = isSingleView && p.record;
                          const belowGate = isClimbPointBelowGate(s, p.score);
                          const cy = y(plotScore(s, p.score));
                          const cx = xFor(p.at, p.exp.runId);
                          const fillColor = belowGate
                            ? ACC_CARD_FILL
                            : isSingleView && p === bestRecord
                              ? VIZ_INK.accent
                              : isSingleView
                                ? isRecord || isHover
                                  ? VIZ_INK.data
                                  : VIZ_INK.secondary
                                : strokeColor;
                          const dotStroke = belowGate
                            ? isSingleView
                              ? isRecord || isHover
                                ? VIZ_INK.data
                                : VIZ_INK.secondary
                              : strokeColor
                            : ACC_CARD_FILL;
                          return (
                            <g key={`${s.metric}-${p.exp.runId}`} data-record={isSingleView && p.record ? true : undefined} data-below-gate={belowGate ? true : undefined}>
                              {isHover && (
                                <circle cx={cx} cy={cy} r={7} fill="none" stroke="var(--sys-color-on-surface)" strokeWidth={2} />
                              )}
                              <circle
                                cx={cx}
                                cy={cy}
                                r={isRecord || isHover || belowGate ? VIZ_DOT_R : VIZ_DOT_R - 1.5}
                                style={{
                                  fill: fillColor,
                                  stroke: dotStroke,
                                }}
                                strokeWidth={belowGate ? 2 : 1}
                              />
                            </g>
                          );
                        })}
                      </g>
                    );
                  })}
                  {isSingleView && bestPoints.length > 0 && endBest !== null && singleSeries && (
                    <g id={`${id}-best`}>
                      {bestPoints.length > 1 && (
                        <path d={bestPath} fill="none" style={{ stroke: VIZ_INK.accent }} strokeWidth={VIZ_STROKE.line} strokeLinejoin="round" strokeLinecap="round" />
                      )}
                      <text x={endX + 10} y={y(endBest)} dy="0.35em" className={VIZ_CALLOUT} style={{ fill: VIZ_INK.accent }}>
                        {fill(ADK_EXP_CLIMB_BEST, { score: formatSeriesValue(singleSeries, endBest) })}
                      </text>
                    </g>
                  )}
                  {runs.map((run, runIdx) => {
                    const cx = xFor(runTimes[runIdx], run.runId);
                    const leftBound = runIdx === 0 ? axisW : (cx + xFor(runTimes[runIdx - 1], runs[runIdx - 1].runId)) / 2;
                    const rightBound = runIdx === last ? endX + PAD_X : (cx + xFor(runTimes[runIdx + 1], runs[runIdx + 1].runId)) / 2;
                    return (
                      <rect
                        key={run.runId}
                        id={`${id}-point-${run.runId}`}
                        x={Math.min(leftBound, cx - 8)}
                        y={CLIMB_PAD_TOP - 8}
                        width={Math.max(16, rightBound - leftBound)}
                        height={CLIMB_PLOT_H + 16}
                        fill="transparent"
                        className="cursor-pointer"
                        onMouseEnter={(e) => skim.point(runIdx, e)}
                        onClick={() => onOpen(run.runId)}
                      />
                    );
                  })}
                </svg>
              )}
              <AnimatePresence>
                {!isSingleView && shown !== null && activeRunX !== null && hoverBullets.length > 0 && plotEl && (
                  <HoverFloat
                    key="climb-hover"
                    id={`${id}-hover-card`}
                    anchor={plotEl}
                    placeKey={runs[shown].runId}
                    interactive={false}
                    describes={false}
                    place={(own, anchorRect) => {
                      const gap = 8;
                      const runViewportX = anchorRect.left + activeRunX;
                      const placeLeft = activeRunX > axisW + plotW * 0.55;
                      const wantLeft = placeLeft ? runViewportX - 12 - own.width : runViewportX + 12;
                      const left = Math.max(gap, Math.min(wantLeft, window.innerWidth - gap - own.width));
                      const top = Math.max(gap, Math.min(anchorRect.top + gap, window.innerHeight - gap - own.height));
                      return { top, left, edge: { x: placeLeft ? 'end' : 'start', y: 'top' } };
                    }}
                  >
                    <div className={cn(ACC_HOVER_CARD, 'w-max max-w-[293px] body-small')}>
                      <HoverHeader
                        title={varyingLabels.get(runs[shown].runId) ?? compareRunHeader(runs[shown]).title}
                        meta={WHEN.format(runTimes[shown])}
                      />
                      <HoverBody>
                        <HoverBullets items={hoverBullets} />
                      </HoverBody>
                    </div>
                  </HoverFloat>
                )}
              </AnimatePresence>
            </div>
          </ChartCard>
        </div>
      </SectionHeader>
    </motion.div>
  );
};

/** Compact preliminary state for Score over time while fewer than two scored runs are in view. */
export const ExperimentClimbPreliminary: React.FC<{
  id: string;
  count: number;
  message: string;
  onClearFilters?: () => void;
}> = ({ id, count, message, onClearFilters }) => (
  <motion.div id={id} variants={cardClass} custom={ADK_CONTENT_DELAY}>
    <SectionHeader id={`${id}-section`} title={ADK_EXP_CLIMB_TITLE} count={count} countLabel={adkExpClimbCount(count)}>
      <SectionCard id={`${id}-card`}>
        <EmptyLine
          id={`${id}-empty`}
          text={message}
          actions={
            onClearFilters ? (
              <HeaderIconButton id={`${id}-clear`} icon="close" label={ADK_EXP_FILTER_CLEAR} onClick={onClearFilters} />
            ) : undefined
          }
        />
      </SectionCard>
    </SectionHeader>
  </motion.div>
);
