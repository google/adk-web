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

// The one owner of chart values on the ADK pages: the UI kit Data Viz guide.
// Every chart, sparkline, gauge and inline bar reads its ink, strokes, dashes and
// type from here, so the charts read as one language.

/** A step of on-surface ink: the guide's onSurface60 / 48 / 20 / 15 / 12 / 06. */
const ink = (pct: number) => `color-mix(in srgb, var(--sys-color-on-surface) ${pct}%, transparent)`;

/**
 * Ink carries the data: the number you track in full ink, context in lighter
 * steps of the same ink. Color only where it means something: good and bad (the
 * UI kit status roles, which equal the guide's #008052 / #0EBC5F and
 * #DE2D29 / #FF4C45), warning for 4xx, and the accent for the one takeaway.
 * An amount
 * (a plain measured series) takes the blue family (`VIZ_SERIES`) on every page; ink frames a
 * chart and carries its base data only where the chart points with color (a status
 * overlay, one accent takeaway, categorical segments, a goal tick); status ink is only
 * for one mark's state or the part of a mark over a limit.
 */
export const VIZ_INK = {
  /** The tracked series, the latest dot, a value label. */
  data: 'var(--sys-color-on-surface)',
  /** A second series that still matters (p99 beside p95). */
  secondary: ink(48),
  /** Context: last period, a plan, the bars that are just volume. */
  context: ink(20),
  /** Axis and tick labels, legends, callouts in muted ink. */
  label: ink(60),
  /** Gridlines (dotted). */
  grid: ink(15),
  /** The zero line, the pointer, reference lines (a goal, an alert). */
  baseline: ink(48),
  /** Tracks of gauges and inline bars. */
  track: ink(12),
  /** The wash under a single tracked line. */
  wash: ink(10),
  /** Skeleton shapes while a chart loads, and their glint. */
  ghost: ink(8),
  glint: ink(14),
  good: 'var(--sys-color-positive)',
  bad: 'var(--sys-color-error)',
  warning: 'var(--sys-color-warning)',
  /** The one thing to look at: Gemini blue. */
  accent: 'var(--sys-color-accent-fixed)',
  /** A lighter step of the accent for blue series bars. */
  accentStep: 'color-mix(in srgb, var(--sys-color-accent-fixed) 60%, transparent)',
  /** The palest step of the accent: the third series of a stacked chart. */
  accentSoft: 'color-mix(in srgb, var(--sys-color-accent-fixed) 32%, transparent)',
  /** Faint accent wash under Key metrics sparklines. */
  accentWash: 'color-mix(in srgb, var(--sys-color-accent-fixed) 12%, transparent)',
} as const;

/**
 * Hues tell things apart: amounts step through one family of UI kit blues, strongest
 * first. One series of bars: its lead mark (the latest period, the one largest item, a named series such as
 * Production) takes `VIZ_SERIES[0]` and every other mark `VIZ_SERIES[1]`. Several series stacked or grouped: one step
 * each, the strongest at the base or for the tracked series, and a series keeps its step from chart to chart.
 */
export const VIZ_SERIES = [VIZ_INK.accent, VIZ_INK.accentStep, VIZ_INK.accentSoft] as const;

/**
 * The thin rule: a bar or band in a lighter step (`VIZ_SERIES[1]`, `VIZ_SERIES[2]`) takes a 1px outline in the
 * full step, so its edge clears the card at the accent's contrast (the guide's thin rule on pale bars, in the
 * family's own blue). The full step and thin bars on a track (4 to 8px rows) take none.
 */
export const VIZ_SERIES_RULE = { stroke: VIZ_INK.accent, width: 1 } as const;

/**
 * A bar's SVG path with its top corners rounded by `min(r, w / 2, h)`: '' when the bar has no width or height,
 * a plain rect when that radius is 0.5 or less.
 */
export function vizTopRoundedBarPath(x: number, y: number, w: number, h: number, r: number): string {
  if (h <= 0 || w <= 0) return '';
  const radius = Math.min(r, w / 2, h);
  if (radius <= 0.5) return `M${x},${y}h${w}v${h}h-${w}Z`;
  return [
    `M${x},${y + h}`,
    `V${y + radius}`,
    `Q${x},${y} ${x + radius},${y}`,
    `H${x + w - radius}`,
    `Q${x + w},${y} ${x + w},${y + radius}`,
    `V${y + h}`,
    'Z',
  ].join(' ');
}

/**
 * Color shows up when it has meaning: the state of one mark (a failing run, an unapproved model), or of the part of
 * a mark over its limit. Never the color of a whole chart because of its topic (alerts, issues, vulnerabilities).
 */
export type VizState = 'bad' | 'warn' | 'good';
export const VIZ_STATE_INK: Record<VizState, string> = { bad: VIZ_INK.bad, warn: VIZ_INK.warning, good: VIZ_INK.good };

/** Which mark of one series leads: the single largest (`max`), the latest (`last`), none, or the mark at an index. */
export type VizLead = 'max' | 'last' | 'none' | number;

/**
 * The lead mark's index, or -1. `max` names a lead only when one mark stands alone at the top: a tie has no lead,
 * so the accent never picks one of several equal bars. A lead whose value is 0 is no lead.
 */
export function vizLeadIndex(values: readonly number[], lead: VizLead): number {
  if (lead === 'none' || values.length === 0) return -1;
  if (lead === 'last') return values[values.length - 1] > 0 ? values.length - 1 : -1;
  if (typeof lead === 'number') return Number.isInteger(lead) && lead >= 0 && lead < values.length && values[lead] > 0 ? lead : -1;
  const top = Math.max(...values);
  if (!(top > 0)) return -1;
  const first = values.indexOf(top);
  return values.lastIndexOf(top) === first ? first : -1;
}

/** --data-viz-stroke-*: a line 2.5px, a sparkline 2px, a reference 1.5px, a hairline 1px. */
export const VIZ_STROKE = { line: 2.5, spark: 2, reference: 1.5, hairline: 1 } as const;

/** --data-viz-dash-*: grid dotted, forecast dotted wide, a plan or goal dashed. */
export const VIZ_DASH = { grid: '1 3', forecast: '1 5', plan: '4 4' } as const;

/** --data-viz-dot-r: the latest value's dot. */
export const VIZ_DOT_R = 4;

/** Bars: 3px top corners (the guide's dark value), 70% of their slot. */
export const VIZ_BAR_RADIUS = 3;

/**
 * Caption & Tick (--data-viz-type-caption, 12/16 in onSurface60): axis ticks,
 * callouts at a line's end, value badges. A recorded exception to the UI kit's
 * 13px floor, from the data viz guide; chrome around a chart stays Body S.
 */
export const VIZ_TICK = 'text-[12px] leading-4 tabular-nums';
/** A callout at a line's end or on a bracket: the tick size at 500. */
export const VIZ_CALLOUT = 'text-[12px] leading-4 font-[500] tabular-nums';

export type VizTone = 'good' | 'bad' | 'neutral';
export type VizDirection = 'up' | 'down' | 'none';

/**
 * Green is good news and red is bad, whichever way the number moved; a change
 * that is neither stays in ink, so color never cries wolf.
 */
export const vizTone = (direction: VizDirection, upIsGood: boolean | null): VizTone =>
  direction === 'none' || upIsGood === null ? 'neutral' : (direction === 'up') === upIsGood ? 'good' : 'bad';

export const VIZ_TONE_INK: Record<VizTone, string> = { good: VIZ_INK.good, bad: VIZ_INK.bad, neutral: VIZ_INK.label };

/** Text classes for a movement's arrow and amount. */
export const VIZ_TONE_TEXT: Record<VizTone, string> = { good: 'text-ui-positive', bad: 'text-ui-error', neutral: 'text-ui-on-surface-variant' };

/**
 * Semantic pops of color: muted ink for decorative pops, UI kit status roles for status. :3051 reads the `--acc-pop*`
 * tokens `index.css` defines, bare (guard: `inlineBar.test.tsx`).
 */
export const VIZ_POP = {
  accent: 'var(--acc-pop)',
  good: 'var(--acc-pop-good)',
  warn: 'var(--acc-pop-warn)',
  bad: 'var(--acc-pop-bad)',
} as const;

/** Subtle bar behind a name or number (`InlineBar`): its fill and its track, the `--acc-bar*` tokens in `index.css`. */
export const VIZ_BAR = { fill: 'var(--acc-bar)', track: 'var(--acc-bar-track)' } as const;

/**
 * Categorical hues for trace segments: harness phases, workflow nodes, agents. The UI kit categorical
 * set (`--color-ge-agents-*`, light and dark), read only from here: `fill` is the mark, `ink` a
 * label or line on the surface. Red and grey are left out: red stays for failures
 * (`VIZ_INK.bad`), and a segment with no meaning stays in ink.
 */
export const VIZ_CATEGORICAL = {
  blue: { fill: 'var(--color-ge-agents-blue)', ink: 'var(--color-ge-agents-on-blue)' },
  teal: { fill: 'var(--color-ge-agents-teal)', ink: 'var(--color-ge-agents-on-teal)' },
  orange: { fill: 'var(--color-ge-agents-orange)', ink: 'var(--color-ge-agents-on-orange)' },
  violet: { fill: 'var(--color-ge-agents-violet)', ink: 'var(--color-ge-agents-on-violet)' },
  cyan: { fill: 'var(--color-ge-agents-cyan)', ink: 'var(--color-ge-agents-on-cyan)' },
  pink: { fill: 'var(--color-ge-agents-pink)', ink: 'var(--color-ge-agents-on-pink)' },
  yellow: { fill: 'var(--color-ge-agents-yellow)', ink: 'var(--color-ge-agents-on-yellow)' },
  purple: { fill: 'var(--color-ge-agents-purple)', ink: 'var(--color-ge-agents-on-purple)' },
} as const;

export type CategoricalToken = keyof typeof VIZ_CATEGORICAL;

/** Assignment order: neighbours in the order differ most. */
export const VIZ_CATEGORICAL_ORDER = Object.keys(VIZ_CATEGORICAL) as CategoricalToken[];

/** A hue per key in order of first appearance (node names, agent names), cycling past eight. */
export function vizCategoricalFor(keys: readonly string[]): Record<string, CategoricalToken> {
  const out: Record<string, CategoricalToken> = {};
  let n = 0;
  for (const k of keys) if (!Object.hasOwn(out, k)) out[k] = VIZ_CATEGORICAL_ORDER[n++ % VIZ_CATEGORICAL_ORDER.length];
  return out;
}

/** One lens's segment keys in a run, in order, with its fixed vocabulary hues and its preferences. */
export interface VizCategoricalGroup {
  keys: readonly string[];
  fixed?: Readonly<Record<string, CategoricalToken>>;
  preferred?: Readonly<Record<string, CategoricalToken>>;
}

/**
 * Hues across groups, so one hue never means two things in one run (a hybrid's nodes and its
 * harness phases).
 */
export function vizAllocateCategorical(groups: readonly VizCategoricalGroup[]): Record<string, CategoricalToken | null>[] {
  const used = new Set<CategoricalToken>();
  const out = groups.map(() => ({}) as Record<string, CategoricalToken | null>);
  const own = (r: Readonly<Record<string, CategoricalToken>> | undefined, k: string) => (r && Object.hasOwn(r, k) ? r[k] : undefined);
  groups.forEach(({ keys, fixed }, g) => {
    for (const k of keys) {
      const want = own(fixed, k);
      if (want && !used.has(want) && !Object.hasOwn(out[g], k)) {
        out[g][k] = want;
        used.add(want);
      }
    }
  });
  groups.forEach(({ keys, preferred }, g) => {
    for (const k of keys) {
      if (Object.hasOwn(out[g], k)) continue;
      const want = own(preferred, k);
      const hue = want && !used.has(want) ? want : (VIZ_CATEGORICAL_ORDER.find((t) => !used.has(t)) ?? null);
      out[g][k] = hue;
      if (hue) used.add(hue);
    }
  });
  return out;
}

/** A rounded axis maximum: 1, 2, 2.5, 5 or 10 times a power of ten. */
export function vizNiceMax(value: number): number {
  if (value <= 0) return 1;
  const exp = Math.pow(10, Math.floor(Math.log10(value)));
  const f = value / exp;
  const nice = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10;
  return nice * exp;
}

/** Axis ticks from 0 to a nice maximum: four steps when each is a nice number (50 of 200), else five (0.1 of 0.5). */
export function vizTicks(max: number): number[] {
  const nice = (n: number) => {
    const f = n / Math.pow(10, Math.floor(Math.log10(n)));
    return [1, 2, 2.5, 5, 10].some((x) => Math.abs(f - x) < 1e-9);
  };
  const steps = nice(max / 4) ? 4 : nice(max / 5) ? 5 : 2;
  return Array.from({ length: steps + 1 }, (_, i) => (max * i) / steps);
}

/**
 * Whole-number axis ceiling and ticks for discrete count series (Turns, Requests, Instances),
 * keeping integer-only tick labels instead of fractional steps like `0.5` or `2.5`.
 */
export function vizIntegerScale(value: number): { max: number; ticks: number[] } {
  const top = Math.max(1, Math.ceil(value));
  if (top <= 5) {
    return { max: top, ticks: Array.from({ length: top + 1 }, (_, i) => i) };
  }
  const nice = vizNiceMax(top);
  const candidate = vizTicks(nice);
  if (candidate.every((t) => Number.isInteger(t))) {
    return { max: nice, ticks: candidate };
  }
  let best: { max: number; ticks: number[] } | null = null;
  for (const steps of [4, 5, 3, 2]) {
    const step = Math.ceil(top / steps);
    const max = step * steps;
    if (!best || max < best.max) {
      best = { max, ticks: Array.from({ length: steps + 1 }, (_, i) => i * step) };
    }
  }
  return best ?? { max: top, ticks: [0, top] };
}

/** The index where the trailing run of values over `limit` starts, or null when the last value is under it. */
export function vizOverSince(values: (number | undefined)[], limit: number): number | null {
  let since: number | null = null;
  for (let i = values.length - 1; i >= 0; i--) {
    const v = values[i];
    if (v === undefined || v <= limit) break;
    since = i;
  }
  return since;
}
