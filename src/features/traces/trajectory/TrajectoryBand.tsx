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
 * The run band, for every run of two or more steps. Header: the title, then Play with its speed, the stepper (by ATIF
 * step) and an Options menu (the step-kind filters and the cumulative tokens or cost line). Chart: the context line
 * with a "Peak" label at its dot (a workflow or AgentTool run has no one context, so "Tokens per call" bars instead),
 * a two-line hover readout, turn boundaries, the lenses' marks with labels and washes, and a scrubber strip of step
 * kinds, error dots and search matches. Axis: ATIF step ids. Under it: a strip per lens that declares segments (the
 * harness's phases, a workflow's node runs, an agent's hand-offs) and the pins, with a legend of the pin kinds the run
 * has. The chart takes Home, End, PageUp, PageDown and the arrows (by step); the strips' buttons stay out of the tab
 * order (the rows and the slider are the keyboard path). Pins closer than 24 px are one pin.
 */
import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { cn } from '../../../lib/utils.ts';
import { HeaderIconButton } from '../../../ui/shared/HeaderIconButton.tsx';
import { Tooltip } from '../../../ui/tooltip/Tooltip.tsx';
import { MoreMenu, type MoreMenuItem } from '../../../ui/shared/MoreMenu.tsx';
import { ACC_ROW_FOCUS } from '../../../ui/shared/hoverInk.ts';
import { ACC_ELEVATION } from '../../../ui/shared/elevation.ts';
import { ACC_CARD_SURFACE } from '../../../ui/shared/card.ts';
import { ACC_GROUP_OUTER } from '../../../ui/shared/calm/statusGroup.ts';
import { VIZ_CATEGORICAL, VIZ_DASH, VIZ_INK } from '../../../ui/shared/dataviz/viz.ts';
import { createKeyCounter } from '../../../ui/shared/listKey.ts';
import type { Segment } from '../../../platform/traces/contract.ts';
import { TRACES_KPI_ESTIMATED } from '../../../copy.ts';
import { fmtCost, type PlacedMark, type SegmentRow } from '../run/traceRunModel.ts';
import { fmtTokens } from './format.ts';
import { stepNo, type Row, type Trajectory } from './model.ts';
import { hasRunContext } from './stepViewsModel.ts';
import { OVERVIEW, hiddenByKind, kindFilterOf, type KindFilters } from './selection.ts';
import { PLAYBACK_SPEEDS, type UseTrajectory } from './useTrajectory.ts';
import {
  TRACES_CHART_CUM_COST,
  TRACES_CHART_CUM_TOKENS,
  TRACES_FILTER_AGENT,
  TRACES_FILTER_TOOLS,
  TRACES_FILTER_USER,
  TRAJ_BAND_COLLAPSE,
  TRAJ_BAND_EXPAND,
  TRAJ_BAND_SLIDER,
  TRAJ_BAND_SLIDER_CALLS,
  TRAJ_TOKENS_PER_CALL,
  TRAJ_OPTIONS,
  trajCumTokens,
  trajReadoutStep,
  trajBandValueCall,
  trajTokensInCall,
  TRAJ_BAND_TITLE,
  TRAJ_CUM_TOGGLE,
  TRAJ_FILTERS_ARIA,
  TRAJ_LEGEND_APPROVAL,
  TRAJ_LEGEND_COMPACTION,
  TRAJ_LEGEND_FAILED,
  TRAJ_NEXT_STEP,
  TRAJ_PAUSE,
  TRAJ_PLAY,
  TRAJ_PREV_STEP,
  trajBandNone,
  trajBandOf,
  trajBandShort,
  trajBandSteps,
  trajBandTurnTick,
  trajBandValue,
  trajInContext,
  trajPeakLabel,
  trajPinGroup,
  trajPlaySpeed,
  trajSegAria,
} from '../../../copy.ts';

export interface BandPin {
  /** The leaf number it sits on. */
  n: number;
  kind: 'err' | 'compaction' | 'gate';
  label: string;
}

const PIN_PATH: Record<BandPin['kind'], React.ReactNode> = {
  err: <rect x="1" y="1" width="8" height="8" rx="2" fill="currentColor" />,
  compaction: <path d="M1 2h8L5 9z" fill="currentColor" />,
  gate: <circle cx="5" cy="5" r="3.6" fill="var(--sys-color-surface-bright)" stroke="currentColor" strokeWidth="1.6" />,
};
const PIN_INK: Record<BandPin['kind'], string> = { err: 'text-ui-error', compaction: 'text-ui-on-surface-variant', gate: 'text-ui-on-surface' };

/** The next round number above `peak` for the chart's top gridline. */
export function niceMax(peak: number): number {
  if (peak <= 0) return 1;
  const m = 10 ** Math.floor(Math.log10(peak));
  const r = peak / m;
  return ([1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((f) => r <= f) ?? 10) * m;
}

/** The pin x positions in percent, and the pins closer than `minPx` on a plot of `width` px merged into one. */
function groupPins(pins: readonly BandPin[], n: number, width: number, minPx = 24): { at: number; pins: BandPin[] }[] {
  // Before the plot has a measured width every pin stands alone.
  const gap = width > 0 ? minPx : 0;
  const out: { at: number; pins: BandPin[] }[] = [];
  for (const p of [...pins].sort((a, b) => a.n - b.n)) {
    const at = ((p.n - 0.5) / n) * 100;
    const last = out.at(-1);
    if (last && ((at - last.at) / 100) * width < gap) last.pins.push(p);
    else out.push({ at, pins: [p] });
  }
  return out;
}

/** Step ticks for the x axis: the leaf numbers at a round interval that keeps labels at least `minPx` apart. */
export function stepTicks(n: number, width: number, minPx = 44): number[] {
  if (n <= 1) return [1];
  const fit = Math.max(2, Math.floor((width || 400) / minPx));
  const raw = Math.max(1, Math.ceil(n / fit));
  const m = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 2, 5, 10].find((f) => f * m >= raw) ?? 10) * m;
  const out = [1];
  for (let k = step; k <= n; k += step) if (k - out[out.length - 1] >= step / 2) out.push(k);
  return out;
}

/** A label's width in px, near enough to keep two names from touching (6.6 px a character and a little air). */
const labelWidth = (text: string) => text.length * 6.6 + 8;

/**
 * Where each mark's name goes: on one of two label rows at the top of the plot, left to right, never over another name
 * or past the plot. A name that fits nowhere is left off; the hover readout names the mark. `x` and `plotEnd` are px.
 * The rule of the run page's timeline (`TraceTimeline`), kept.
 */
/** A mark's name cut to about 24 characters; the tooltip and the readout keep all of it. */
const shortMark = (label: string, max = 24): string => (label.length > max ? `${label.slice(0, max - 1).trimEnd()}\u2026` : label);

export function layoutMarkLabels(marks: readonly { id: string; label: string; x: number }[], plotEnd: number, rows = 2): Map<string, number> {
  const out = new Map<string, number>();
  const ends = Array.from({ length: rows }, () => -Infinity);
  for (const m of [...marks].sort((a, b) => a.x - b.x)) {
    const x0 = m.x + 4;
    const x1 = x0 + labelWidth(m.label);
    if (x1 > plotEnd) continue;
    const row = ends.findIndex((end) => x0 >= end + 6);
    if (row < 0) continue;
    ends[row] = x1;
    out.set(m.id, row);
  }
  return out;
}

const xp = (i: number, n: number) => ((i - 0.5) / n) * 100;

/** The context line and its wash, and the cumulative line when it is on. Memoized: rebuilt only when the run or a scale changes, not on every selection. */
/** A call's own tokens (prompt and completion), on the first leaf of its step: what a run with no shared context plots. */
export const callTokens = (t: Trajectory, l: Row): number => {
  const i = l.step?.i;
  if (i === undefined || t.leafOfStep.get(i) !== l) return 0;
  return (t.model.series.prompt[i] ?? 0) + (t.model.series.completion[i] ?? 0);
};

const Chart = React.memo(function Chart({ t, ymax, cum, perCall }: { t: Trajectory; ymax: number; cum: 'tokens' | 'cost' | null; perCall: boolean }) {
  const { line, area, cumLine, bars } = useMemo(() => {
    const n = t.leaves.length;
    const pts = t.leaves.map((l, k) => `${(((k + 0.5) / n) * 1000).toFixed(1)} ${(100 - ((perCall ? 0 : l.ctx) / ymax) * 92).toFixed(1)}`);
    const bars = perCall ? t.leaves.map((l, k) => `M${(((k + 0.5) / n) * 1000).toFixed(1)} 100V${(100 - (callTokens(t, l) / ymax) * 92).toFixed(1)}`).join('') : '';
    const first = pts[0]?.split(' ')[0];
    const last = pts.at(-1)?.split(' ')[0];
    const line = `M${pts.join('L')}`;
    let cumLine = '';
    if (cum) {
      const series = t.model.series;
      const vals = t.leaves.map((l) => (cum === 'tokens' ? series.cumTokens[l.step?.i ?? 0] : series.cumCost[l.step?.i ?? 0]) ?? 0);
      let max = 0;
      for (const v of vals) if (v > max) max = v;
      cumLine = `M${vals.map((v, k) => `${(((k + 0.5) / n) * 1000).toFixed(1)} ${(100 - (v / (max || 1)) * 92).toFixed(1)}`).join('L')}`;
    }
    return { line, area: `${line}L${last} 100L${first} 100Z`, cumLine, bars };
  }, [t, ymax, cum, perCall]);
  return (
    <svg viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden className="absolute inset-0 block size-full">
      {perCall ? (
        <path d={bars} fill="none" stroke={VIZ_INK.accent} strokeWidth={Math.max(1.5, (0.6 * 1000) / Math.max(1, t.leaves.length))} data-bars />
      ) : (
        <>
          {/* One tracked amount: the accent line over the chart wash. */}
          <path d={area} fill={VIZ_INK.accentWash} />
          <path d={line} fill="none" stroke={VIZ_INK.accent} strokeWidth={2} vectorEffect="non-scaling-stroke" />
        </>
      )}
      {cumLine && <path d={cumLine} fill="none" stroke={VIZ_INK.secondary} strokeWidth={2} strokeDasharray={VIZ_DASH.plan} vectorEffect="non-scaling-stroke" />}
    </svg>
  );
});

/**
 * The scrubber strip: one tick per step in its kind's ink (user and agent and tool), the failed steps and the search
 * matches over them. One SVG with a path per kind: a run of two thousand steps is four elements, not two thousand.
 */
const Scrub = React.memo(function Scrub({ t, matchIds }: { t: Trajectory; matchIds: readonly string[] }) {
  const paths = useMemo(() => {
    const n = t.leaves.length;
    const by: Record<'user' | 'agent' | 'tools' | 'err' | 'hit', string[]> = { user: [], agent: [], tools: [], err: [], hit: [] };
    const hits = new Set(matchIds);
    t.leaves.forEach((l, k) => {
      const x = (((k + 0.5) / n) * 1000).toFixed(1);
      by[kindFilterOf(l)].push(`M${x} 0V12`);
      if (l.error) by.err.push(`M${x} 0V12`);
      if (hits.has(l.id)) by.hit.push(`M${x} 0V12`);
    });
    return { user: by.user.join(''), agent: by.agent.join(''), tools: by.tools.join(''), err: by.err.join(''), hit: by.hit.join('') };
  }, [t, matchIds]);
  const stroke = (d: string, color: string, k: string) => (d ? <path key={k} d={d} stroke={color} strokeWidth={1.5} vectorEffect="non-scaling-stroke" /> : null);
  return (
    <svg viewBox="0 0 1000 12" preserveAspectRatio="none" aria-hidden data-scrubber className="pointer-events-none absolute inset-x-0 bottom-0 block h-2 w-full">
      {stroke(paths.user, 'var(--sys-color-on-surface)', 'u')}
      {stroke(paths.agent, 'var(--sys-color-on-surface-variant)', 'a')}
      {stroke(paths.tools, 'var(--sys-color-on-surface-low)', 't')}
      {stroke(paths.err, 'var(--sys-color-error)', 'e')}
      {stroke(paths.hit, 'var(--sys-color-accent-fixed)', 'h')}
    </svg>
  );
});

type PinGroup = ReturnType<typeof groupPins>[number];

/** The pins over the chart, one button per group of marks closer than 24 px. */
const Pins = React.memo(function Pins({ groups, onPick }: { groups: PinGroup[]; onPick: (n: number, focus?: string) => void }) {
  return (
    <div className="pointer-events-none absolute inset-x-0 -top-3 h-6">
      {groups.map((g) => {
        const first = g.pins[0];
        const label = g.pins.length > 1 ? trajPinGroup(g.pins.length) : first.label;
        return (
          // A pin is a glyph with no words: it names its marks in the kit tooltip, one per line,
          // never in a native `title`.
          <Tooltip
            key={first.n}
            content={g.pins.length > 1 ? g.pins.map((p, i) => <span key={`${p.n}-${i}`} className="block">{p.label}</span>) : label}
          >
            <button
              type="button"
              data-pin
              aria-label={g.pins.length > 1 ? `${label}: ${g.pins.map((p) => p.label).join('; ')}` : label}
              onClick={() => onPick(first.n, 'band')}
              className={cn('pointer-events-auto absolute -ml-3 flex size-6 items-center justify-center rounded-full hover:bg-ui-state-hover', PIN_INK[first.kind], ACC_ROW_FOCUS)}
              style={{ left: `${g.at}%` }}
            >
              <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden>{PIN_PATH[first.kind]}</svg>
              {g.pins.length > 1 && <span className="body-small ml-0.5 text-ui-on-surface">{g.pins.length}</span>}
            </button>
          </Tooltip>
        );
      })}
    </div>
  );
});

/** How a lens draws its segments: its own hue and name for a key. The harness's phases take the chart series; every other lens, the hue core allocated. */
interface SegmentStyle {
  hue: (s: Segment) => string;
  label: (key: string) => string;
}

/** A lens's strip: one button per segment, out of the tab order (the episode rows and the slider are the keyboard path). The inner track of a delegating band is the thin one. */
const Strip = React.memo(function Strip({ t, row, style, selId, onSelect }: { t: Trajectory; row: SegmentRow; style: SegmentStyle; selId: string | null; onSelect: (id: string) => void }) {
  const n = t.leaves.length;
  // The episode row of each segment, looked up once per run: a segment with a row selects it, else its first step.
  const epOf = useMemo(() => new Map(t.rows.filter((r) => r.seg).map((r) => [r.seg, r.id])), [t]);
  const thin = row.depth === 1;
  return (
    <div data-strip={row.lensId} className={cn('relative', thin ? 'mt-0.5 h-3' : 'mt-1.5 h-6')}>
      {row.segments.map((s) => {
        const a = t.leafOfStep.get(s.start)?.n ?? 1;
        const b = (t.leafOfStep.get(s.end + 1)?.n ?? n + 1) - 1;
        const stepA = t.model.steps[s.start]?.id ?? a;
        const stepB = t.model.steps[Math.min(s.end, t.model.steps.length - 1)]?.id ?? b;
        // A segment named for its own key says it once.
        const said = s.label.trim().toLowerCase() === style.label(s.key).trim().toLowerCase();
        const target = epOf.get(s) ?? t.leafOfStep.get(s.start)?.id;
        const hue = style.hue(s);
        const picked = !!target && selId === target;
        return (
          <button
            key={`${s.start}-${s.key}`}
            type="button"
            tabIndex={-1}
            aria-pressed={picked}
            title={said ? style.label(s.key) : `${style.label(s.key)}: ${s.label}`}
            aria-label={trajSegAria(style.label(s.key), stepA, stepB, s.label, s.status === 'failed')}
            onClick={() => target && onSelect(target)}
            className={cn('body-small absolute top-0 min-w-0 cursor-pointer overflow-hidden text-ellipsis whitespace-nowrap rounded-extra-small text-left', thin ? 'h-3 px-0' : cn('h-6 px-1.5', picked ? 'leading-5' : 'leading-[22px]'))}
            style={{ left: `${((a - 1) / n) * 100}%`, width: `${((b - a + 1) / n) * 100}%`, outline: `${picked ? 2 : 1}px solid ${hue}`, outlineOffset: -(picked ? 2 : 1), background: `color-mix(in srgb, ${hue} ${picked ? 40 : 18}%, transparent)` }}
          >
            {!thin && s.status === 'failed' && <i aria-hidden className="mr-1.5 inline-block size-2 [border-radius:2px] bg-ui-error" />}
            {!thin && (
              <>
                <b className={cn('font-[540]', !said && 'mr-1')}>{style.label(s.key)}</b>
                {!said && <span className="text-ui-on-surface-variant">{s.label}</span>}
              </>
            )}
          </button>
        );
      })}
    </div>
  );
});

export interface TrajectoryBandProps {
  id: string;
  t: Trajectory;
  ui: UseTrajectory;
  /** Every lens's strips (`slots.segments`), outer tracks first. */
  rows: readonly SegmentRow[];
  /** The hue and name of the lens that declares episodes (the harness), which also draws them as tree rows. */
  episodeLensId?: string;
  episodeStyle: SegmentStyle;
  pins: readonly BandPin[];
  /** Lens overlay marks and platform marks, placed on steps: dashed lines with labels, a wash where one covers a span. */
  marks: readonly PlacedMark[];
  /** Its corners as the run figures' last card (`TrajectoryKpis`' `band`); alone, the card corner all round. */
  corners?: string;
}

/** The band's card: the in-page card surface and edge, 16px sides; the corners come from its group. */
const BAND_CARD = cn('shrink-0 px-4 pb-1.5', ACC_CARD_SURFACE);

/** The strip's colors for a lens that is not the episode lens: the hue core allocated for the key, else ink. */
const tokenStyle = (row: SegmentRow): SegmentStyle => ({
  hue: (s) => (s.token ? VIZ_CATEGORICAL[s.token].fill : 'var(--sys-color-on-surface-variant)'),
  label: (key) => row.legend.find((l) => l.key === key)?.label ?? key,
});

export const TrajectoryBand: React.FC<TrajectoryBandProps> = ({ id, t, ui, rows, episodeLensId, episodeStyle, pins, marks, corners = ACC_GROUP_OUTER }) => {
  const n = t.leaves.length;
  // Steps are counted by their ATIF ids and the run's step count everywhere; `n` is only the slider's leaf range.
  const total = t.model.steps.length;
  const plot = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [hover, setHover] = useState<number | null>(null);
  useLayoutEffect(() => {
    const el = plot.current;
    if (!el) return;
    setWidth(el.getBoundingClientRect().width);
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setWidth(el.getBoundingClientRect().width));
    ro.observe(el);
    return () => ro.disconnect();
  }, [ui.state.band]);
  const groups = useMemo(() => groupPins(pins, n, width), [pins, n, width]);
  // The legend names only the pins the run has.
  const kinds = useMemo(() => new Set(pins.map((p) => p.kind)), [pins]);
  // The one peak the run has (`t.peak`, also the Context mode's): its step, its row in the list and its tokens.
  // A workflow has no one context: its band plots each call's tokens, with no peak (`hasRunContext`).
  const runCtx = hasRunContext(t);
  const peak = runCtx ? t.peak.peak : t.leaves.reduce((m, l) => Math.max(m, callTokens(t, l)), 0);
  const peakN = t.leafOfStep.get(t.peak.peakI)?.n ?? 1;
  // Marks on leaf numbers; the labels on two rows so neighbours do not collide.
  const placed = useMemo(
    () =>
      marks.flatMap((m) => {
        const n1 = t.leafOfStep.get(m.i)?.n;
        const n2 = m.untilI !== undefined ? t.leafOfStep.get(m.untilI)?.n : undefined;
        return n1 ? [{ n: n1, until: n2 && n2 > n1 ? n2 : undefined, label: m.label, kind: m.kind, source: m.source }] : [];
      }),
    [marks, t],
  );
  // Before the plot is measured, lay out on a typical width (as the ticks do).
  const laidWidth = width || 440;
  const labelRows = useMemo(() => layoutMarkLabels(placed.map((m, k) => ({ id: String(k), x: (xp(m.n, n) / 100) * laidWidth, label: shortMark(m.label) })), laidWidth), [placed, n, laidWidth]);
  // The axis counts ATIF steps (as the stepper and the readout do): tick k sits on the row of step k, labelled with its id.
  const ticks = useMemo(() => stepTicks(total, width).map((k) => ({ k, at: t.leafOfStep.get(k - 1)?.n ?? 1, label: t.model.steps[k - 1]?.id ?? k })), [total, width, t]);
  const turnStarts = useMemo(() => {
    const out: { n: number; turn: number }[] = [];
    let last = -1;
    t.leaves.forEach((l, k) => {
      const turn = l.step ? (t.model.turnOf[l.step.i] ?? 0) : 0;
      if (turn !== last) out.push({ n: k + 1, turn: turn + 1 });
      last = turn;
    });
    return out.length > 1 ? out : [];
  }, [t]);
  // Many short turns on a narrow plot: a turn shows its label and boundary only where the label fits on one row (the
  // mark labels' rule), so every line has a name. The hover readout still names every turn.
  const turnShown = useMemo(() => {
    const labelled = layoutMarkLabels(turnStarts.map((ts) => ({ id: String(ts.n), x: ((ts.n - 1) / n) * laidWidth, label: trajBandTurnTick(ts.turn) })), laidWidth, 1);
    return turnStarts.map((ts) => ({ ...ts, label: labelled.has(String(ts.n)), line: ts.n > 1 && labelled.has(String(ts.n)) }));
  }, [turnStarts, n, laidWidth]);
  const matchIds = ui.rows.ids;
  if (n === 0) return null;
  const ymax = niceMax(peak);
  const selRow = ui.sel && ui.sel !== OVERVIEW ? t.byId.get(ui.sel) : undefined;
  const cur = selRow && selRow.n ? selRow.n : 0;
  const agg = selRow && !selRow.n ? t.agg.get(selRow.id) : undefined;
  const range = agg && agg.leaves > 0 && agg.leaves < n ? agg : null;
  const leaf = cur ? t.leaves[cur - 1] : null;
  const segHit = leaf?.step ? rows.flatMap((r) => r.segments.map((sg) => ({ r, sg }))).find(({ sg }) => leaf.step && leaf.step.i >= sg.start && leaf.step.i <= sg.end) : undefined;
  const segLabel = segHit ? (segHit.r.lensId === episodeLensId ? episodeStyle : tokenStyle(segHit.r)).label(segHit.sg.key) : '';
  const curStep = leaf ? stepNo(leaf) : 0;
  const aria = leaf ? (runCtx ? trajBandValue(curStep, total, fmtTokens(leaf.ctx), segLabel) : trajBandValueCall(curStep, total, fmtTokens(callTokens(t, leaf)), segLabel)) : trajBandNone(total);
  const series = t.model.series;
  const hasCost = t.model.summary.hasCost;
  const cumMode = ui.state.cum === 'cost' && !hasCost ? 'tokens' : ui.state.cum;
  // Two short lines: the step, then its size in plain words; the cumulative figures only when that line is on.
  const readout = (k: number): string[] => {
    const l = t.leaves[k - 1];
    const si = l?.step?.i ?? 0;
    const turn = l?.step ? (t.model.turnOf[l.step.i] ?? 0) + 1 : 1;
    const here = placed.filter((m) => m.n === k).map((m) => (m.source ? `${m.label} (${m.source})` : m.label));
    const approx = t.model.summary.measured ? '' : '~';
    const size = approx + (runCtx ? trajInContext(fmtTokens(l?.ctx ?? 0)) : trajTokensInCall(fmtTokens(l ? callTokens(t, l) : 0)));
    const cum = cumMode === 'cost' ? fmtCost(series.cumCost[si] ?? 0) : cumMode === 'tokens' ? trajCumTokens(fmtTokens(series.cumTokens[si] ?? 0)) : '';
    return [trajReadoutStep(l ? stepNo(l) : k, turnStarts.length ? turn : null), [size, cum, ...here].filter(Boolean).join(', ')];
  };
  // Moves by ATIF step, to the step's first row, skipping steps the kind filters hide.
  const curI = leaf?.step?.i ?? -1;
  const stepTarget = (from: number, delta: number): Row | null => {
    for (let i = from + delta; i >= 0 && i < total; i += delta) {
      const r = t.leafOfStep.get(i);
      if (r && !hiddenByKind(r, ui.state.kinds)) return r;
    }
    return null;
  };
  const stepFrom = curI >= 0 ? curI : -1;
  const goStep = (delta: number, hops = 1) => {
    let i = delta > 0 ? stepFrom : stepFrom < 0 ? total : stepFrom;
    let to: Row | null = null;
    for (let h = 0; h < hops; h++) {
      const r = stepTarget(i, delta);
      if (!r) break;
      to = r;
      i = r.step?.i ?? i;
    }
    if (to) ui.selectN(to.n, 'band');
  };
  const canGo = (delta: number) => stepTarget(delta > 0 ? stepFrom : stepFrom < 0 ? total : stepFrom, delta) !== null;
  const slider = {
    role: 'slider',
    tabIndex: 0,
    'data-fk': 'band',
    'aria-label': runCtx ? TRAJ_BAND_SLIDER : TRAJ_BAND_SLIDER_CALLS,
    'aria-orientation': 'horizontal' as const,
    'aria-valuemin': 1,
    'aria-valuemax': total,
    'aria-valuenow': curI >= 0 ? curI + 1 : 1,
    'aria-valuetext': aria,
    onKeyDown: (e: React.KeyboardEvent) => {
      const hops = e.key === 'PageUp' || e.key === 'PageDown' ? 10 : 1;
      const delta = e.key === 'ArrowRight' || e.key === 'ArrowUp' || e.key === 'PageUp' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowDown' || e.key === 'PageDown' ? -1 : 0;
      if (e.key === 'Home' || e.key === 'End') {
        e.preventDefault();
        const r = e.key === 'Home' ? stepTarget(-1, 1) : stepTarget(total, -1);
        if (r) ui.selectN(r.n, 'band');
        return;
      }
      if (!delta) return;
      e.preventDefault();
      goStep(delta, hops);
    },
    onClick: (e: React.MouseEvent<HTMLElement>) => {
      if ((e.target as HTMLElement).closest('[data-pin]')) return;
      const r = e.currentTarget.getBoundingClientRect();
      ui.selectN(Math.floor(Math.max(0, Math.min(0.9999, (e.clientX - r.left) / r.width)) * n) + 1, 'band');
    },
    onMouseMove: (e: React.MouseEvent<HTMLElement>) => {
      const r = e.currentTarget.getBoundingClientRect();
      if (r.width <= 0) return;
      const k = Math.floor(Math.max(0, Math.min(0.9999, (e.clientX - r.left) / r.width)) * n) + 1;
      setHover((h) => (h === k ? h : k));
    },
    onMouseLeave: () => setHover(null),
  };
  const cursor = leaf ? <div aria-hidden className="pointer-events-none absolute inset-y-0 -ml-px w-0.5 bg-ui-on-surface" style={{ left: `${xp(cur, n)}%` }} /> : range ? <div aria-hidden className="pointer-events-none absolute inset-y-0 border-x border-ui-on-surface bg-ui-state-hover" style={{ left: `${((range.a - 1) / n) * 100}%`, width: `${(range.leaves / n) * 100}%` }} /> : null;

  if (!ui.state.band)
    return (
      <div id={id} className={cn(BAND_CARD, corners)}>
        <div className="flex min-h-8 items-center gap-2 pt-0.5">
          <span className="-ml-2 flex items-center gap-0.5">
            <HeaderIconButton id={`${id}-expand`} icon="chevron_right" label={TRAJ_BAND_EXPAND} aria-expanded={false} onClick={() => ui.patch({ band: true })} className="size-7 max-sm:size-11" />
            <span className="body-small">{TRAJ_BAND_TITLE}</span>
          </span>
          <div {...slider} className="relative mx-1 h-8 min-w-[60px] flex-1 cursor-crosshair focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-on-surface">
            <Chart t={t} ymax={ymax} cum={null} perCall={!runCtx} />
            {cursor}
          </div>
          <span className="body-small whitespace-nowrap text-ui-on-surface-variant">{cur ? trajBandShort(curStep, total) : trajBandSteps(total)}</span>
        </div>
      </div>
    );

  const shown = hover ?? (cur || null);
  const frac = shown ? xp(shown, n) : 0;
  const peakFrac = xp(peakN, n);
  // The peak's name goes beside its dot unless a turn label is there: the dot and the takeaway still say it.
  const peakPx = (peakFrac / 100) * laidWidth;
  const peakText = labelWidth(trajPeakLabel(fmtTokens(peak)));
  const peakSpan: [number, number] = peakFrac > 55 ? [peakPx - peakText - 6, peakPx - 2] : [peakPx + 6, peakPx + peakText + 6];
  // A turn label in the way sends the peak label one line down instead of dropping it.
  const peakLabelHigh = turnShown.some((ts) => {
    if (!ts.label) return false;
    const x = ((ts.n - 1) / n) * laidWidth + 4;
    return x < peakSpan[1] + 4 && x + 26 > peakSpan[0] - 4;
  });
  const kindItem = (label: string, kind: keyof KindFilters): MoreMenuItem => ({ type: 'toggle', id: `${id}-kind-${kind}`, label, checked: ui.state.kinds[kind], onCheckedChange: () => ui.toggleKind(kind) });
  const optionItems: MoreMenuItem[] = [
    { type: 'header', id: `${id}-o-shown`, label: TRAJ_FILTERS_ARIA },
    kindItem(TRACES_FILTER_USER, 'user'),
    kindItem(TRACES_FILTER_AGENT, 'agent'),
    kindItem(TRACES_FILTER_TOOLS, 'tools'),
    { type: 'divider', id: `${id}-o-div` },
    { type: 'toggle', id: `${id}-o-cum`, label: TRAJ_CUM_TOGGLE, checked: ui.state.cum !== null, onCheckedChange: (on) => ui.patch({ cum: on ? 'tokens' : null }) },
    ...(ui.state.cum
      ? ([
          { type: 'radio', id: `${id}-o-cum-tokens`, label: TRACES_CHART_CUM_TOKENS, checked: cumMode === 'tokens', onSelect: () => ui.patch({ cum: 'tokens' }) },
          ...(hasCost ? [{ type: 'radio' as const, id: `${id}-o-cum-cost`, label: TRACES_CHART_CUM_COST, checked: cumMode === 'cost', onSelect: () => ui.patch({ cum: 'cost' }) }] : []),
        ] as MoreMenuItem[])
      : []),
  ];
  return (
    <div id={id} className={cn(BAND_CARD, corners)}>
      <div className="flex min-h-8 flex-wrap items-center gap-x-4 gap-y-1 pt-0.5">
        <span className="-ml-2 flex items-center gap-0.5">
          <HeaderIconButton id={`${id}-collapse`} icon="expand_more" label={TRAJ_BAND_COLLAPSE} aria-expanded onClick={() => ui.patch({ band: false })} className="size-7 max-sm:size-11" />
          <span className="body-medium-emphasized">{runCtx ? TRAJ_BAND_TITLE : TRAJ_TOKENS_PER_CALL}</span>
        </span>
        <span className="flex-1" />
        <div className="flex items-center text-ui-on-surface-variant">
          {ui.layout !== 'drill' && (
            <>
              <HeaderIconButton id={`${id}-play`} icon={ui.state.playing ? 'pause' : 'play_arrow'} label={ui.state.playing ? TRAJ_PAUSE : TRAJ_PLAY} aria-pressed={ui.state.playing} onClick={ui.togglePlay} className="size-7 max-sm:size-11" />
              <button id={`${id}-speed`} type="button" aria-label={trajPlaySpeed(ui.state.speed)} onClick={() => ui.setSpeed(PLAYBACK_SPEEDS[(PLAYBACK_SPEEDS.indexOf(ui.state.speed) + 1) % PLAYBACK_SPEEDS.length])} className={cn('body-small mr-1 h-7 rounded-full px-2 tabular-nums hover:bg-ui-state-hover', ACC_ROW_FOCUS)}>{ui.state.speed}{'\u00d7'}</button>
            </>
          )}
          <HeaderIconButton id={`${id}-prev`} icon="chevron_left" label={TRAJ_PREV_STEP} disabled={!canGo(-1)} onClick={() => goStep(-1)} className="size-7 max-sm:size-11" />
          <span aria-live="polite" className="body-small px-1 tabular-nums text-ui-on-surface">{cur ? trajBandOf(curStep, total) : trajBandSteps(total)}</span>
          <HeaderIconButton id={`${id}-next`} icon="chevron_right" label={TRAJ_NEXT_STEP} disabled={!canGo(1)} onClick={() => goStep(1)} className="size-7 max-sm:size-11" />
          <MoreMenu idPrefix={`${id}-options`} icon="tune" label={TRAJ_OPTIONS} items={optionItems} />
        </div>
      </div>
      {labelRows.size > 0 && (
        <div aria-hidden data-mark-labels className="relative ml-11 mt-2 h-10">
          {(() => {
            const keyOf = createKeyCounter();
            return placed.map((m, k) =>
              labelRows.has(String(k)) ? (
                <span key={keyOf(`${m.n}:${m.kind ?? ''}:${m.label}`)} data-mark={m.kind ?? ''} title={m.source ? `${m.label} (${m.source})` : m.label} className="body-small absolute whitespace-nowrap text-ui-on-surface-variant" style={{ left: `calc(${xp(m.n, n)}% + 4px)`, top: (labelRows.get(String(k)) ?? 0) * 18 }}>
                  {shortMark(m.label)}
                </span>
              ) : null,
            );
          })()}
        </div>
      )}
      <div ref={plot} className={cn('relative ml-11', labelRows.size > 0 ? 'mt-1' : 'mt-3')}>
        <div {...slider} className="relative h-16 cursor-crosshair [border-radius:2px] border-b border-ui-on-surface-low focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ui-on-surface">
          {[0, 1].map((f) => (
            <React.Fragment key={f}>
              <div aria-hidden className="pointer-events-none absolute inset-x-0 h-0 border-t border-dashed border-ui-on-surface-low" style={{ top: `${100 - f * 92}%` }} />
              <span aria-hidden className="body-small absolute -left-11 w-[38px] -translate-y-1/2 text-right text-ui-on-surface-variant" style={{ top: `${f ? 8 : 100}%` }}>{f ? fmtTokens(ymax) : '0'}</span>
            </React.Fragment>
          ))}
          {(() => {
            const keyOf = createKeyCounter();
            return placed.map((m) => (
              <React.Fragment key={keyOf(`w${m.n}:${m.kind ?? ''}:${m.label}`)}>
                {m.until && <div aria-hidden data-wash className="pointer-events-none absolute inset-y-0 bg-ui-on-surface-low opacity-60" style={{ left: `${xp(m.n, n)}%`, width: `${((m.until - m.n) / n) * 100}%` }} />}
                {m.kind !== 'compaction' && <div aria-hidden className="pointer-events-none absolute inset-y-0 border-l border-dashed border-ui-on-surface-variant" style={{ left: `${xp(m.n, n)}%` }} />}
              </React.Fragment>
            ));
          })()}
          {turnShown.map((ts) => (
            <React.Fragment key={`t${ts.n}`}>
              {ts.line && <div aria-hidden data-turn-boundary className="pointer-events-none absolute inset-y-0 border-l border-dotted border-ui-on-surface-variant" style={{ left: `${((ts.n - 1) / n) * 100}%` }} />}
              {ts.label && <span aria-hidden data-turn-label className="body-small pointer-events-none absolute top-0 ml-1 text-ui-on-surface-variant" style={{ left: `${((ts.n - 1) / n) * 100}%` }}>{trajBandTurnTick(ts.turn)}</span>}
            </React.Fragment>
          ))}
          <Chart t={t} ymax={ymax} cum={cumMode} perCall={!runCtx} />
          {pins.filter((p) => p.kind === 'compaction').map((p) => (
            <div key={`r${p.n}`} aria-hidden className="pointer-events-none absolute inset-y-0 border-l border-dashed border-ui-on-surface-variant" style={{ left: `${xp(p.n, n)}%` }} />
          ))}
          {runCtx && <span aria-hidden data-peak className="pointer-events-none absolute -ml-1 -mt-1 size-2 rounded-full" style={{ background: VIZ_INK.accent, left: `${peakFrac}%`, top: `${100 - (peak / ymax) * 92}%` }} />}
          {runCtx && (() => {
            const peakEl = (
              <span
                aria-hidden
                data-peak-label
                className={cn(
                  'body-small absolute -mt-2.5 whitespace-nowrap bg-ui-surface-bright px-0.5 text-ui-on-surface-variant',
                  t.model.summary.measured && 'pointer-events-none',
                )}
                style={{
                  top: `${100 - (peak / ymax) * 92}%`,
                  ...(peakLabelHigh ? { marginTop: 4 } : {}),
                  ...(peakFrac > 55 ? { right: `${100 - peakFrac + 1.5}%` } : { left: `${peakFrac + 1.5}%` }),
                }}
              >
                {t.model.summary.measured ? '' : '~'}
                {trajPeakLabel(fmtTokens(peak))}
              </span>
            );
            return t.model.summary.measured ? peakEl : <Tooltip content={TRACES_KPI_ESTIMATED}>{peakEl}</Tooltip>;
          })()}
          <Scrub t={t} matchIds={matchIds} />
          {cursor}
          {shown && (
            <div data-readout={hover !== null ? 'hover' : 'selected'} className={cn('ui-inverse bg-ui-tooltip-surface', ACC_ELEVATION.overlay, 'body-small pointer-events-none absolute top-1 z-10 whitespace-nowrap rounded-medium px-2 py-1 leading-4 tabular-nums')} style={frac > 60 ? { right: `${100 - frac + 1}%` } : { left: `${frac + 1}%` }}>
              {(() => {
                const keyOf = createKeyCounter();
                return readout(hover ?? shown).map((line) => (
                  <div key={keyOf(line)}>{line}</div>
                ));
              })()}
            </div>
          )}
        </div>
        <div aria-hidden data-ticks className="relative h-4">
          {ticks.map(({ k, at, label }) => (
            <span key={k} className="body-small absolute -translate-x-1/2 tabular-nums text-ui-on-surface-variant" style={{ left: `${xp(at, n)}%` }}>{label}</span>
          ))}
        </div>
        <Pins groups={groups} onPick={ui.selectN} />
        {rows.map((r) => (
          <Strip key={`${r.lensId}:${r.depth}`} t={t} row={r} style={r.lensId === episodeLensId ? episodeStyle : tokenStyle(r)} selId={ui.sel} onSelect={ui.select} />
        ))}
        {kinds.size > 0 && <div data-legend className="body-small mt-1 flex flex-wrap gap-x-4 gap-y-1 pb-1 text-ui-on-surface-variant">
          {kinds.has('err') && <span className="inline-flex items-center gap-1.5"><svg width="10" height="10" viewBox="0 0 10 10" className="text-ui-error" aria-hidden>{PIN_PATH.err}</svg>{TRAJ_LEGEND_FAILED}</span>}
          {kinds.has('compaction') && <span className="inline-flex items-center gap-1.5"><svg width="10" height="10" viewBox="0 0 10 10" aria-hidden>{PIN_PATH.compaction}</svg>{TRAJ_LEGEND_COMPACTION}</span>}
          {kinds.has('gate') && <span className="inline-flex items-center gap-1.5"><svg width="10" height="10" viewBox="0 0 10 10" aria-hidden>{PIN_PATH.gate}</svg>{TRAJ_LEGEND_APPROVAL}</span>}
        </div>}
      </div>
    </div>
  );
};
