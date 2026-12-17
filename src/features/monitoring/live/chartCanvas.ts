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

// Canvas helpers for Monitoring's live charts (one canvas and one frame loop per chart, every value gliding toward
// its new state each frame). A canvas cannot read `var(--sys-color-*)` directly, so the chart renders hidden probes
// and reads computed colors here in whichever theme and scope the chart sits.
import { VIZ_INK } from '../../../ui/shared/dataviz/viz.ts';
import { ACC_CARD_FILL } from '../../../ui/shared/card.ts';

/**
 * Only the inks a chart still paints, each from `VIZ_INK`. Series inks that
 * `metricSeriesInks` returns: the accent steps for amounts (`accent`, `accentStep`, `accentSoft`) and the status codes
 * (`context` for the 2xx volume, `warning`, `bad`). Frame inks the canvas reads directly: `grid`, `baseline`, `bad`,
 * `accent`, `accentWash` and the card's `surface`, for the hover dots' ring. Add a key only with a reader.
 */
export const CHART_INKS = {
  context: VIZ_INK.context,
  grid: VIZ_INK.grid,
  baseline: VIZ_INK.baseline,
  bad: VIZ_INK.bad,
  warning: VIZ_INK.warning,
  accent: VIZ_INK.accent,
  accentStep: VIZ_INK.accentStep,
  accentSoft: VIZ_INK.accentSoft,
  accentWash: VIZ_INK.accentWash,
  surface: ACC_CARD_FILL,
} as const;

export type ChartInk = keyof typeof CHART_INKS;
export type ChartInks = Record<ChartInk, string>;

const LIVE_LERP = 0.08;

/** Share of the way to cover this frame (~8% per 60Hz frame, immediate under reduced motion). */
export const lerpShare = (dtMs: number, reduce: boolean) =>
  reduce ? 1 : 1 - Math.pow(1 - LIVE_LERP, Math.max(0, dtMs) / (1000 / 60));

function canvasColor(computed: string): string {
  const m = computed.match(/^color\(srgb\s+([\d.e+-]+)\s+([\d.e+-]+)\s+([\d.e+-]+)(?:\s*\/\s*([\d.e+-]+%?))?\)$/);
  if (!m) return computed;
  const channel = (v: string) => Math.round(Math.min(1, Math.max(0, Number(v))) * 255);
  const alpha = m[4] === undefined ? 1 : m[4].endsWith('%') ? Number(m[4].slice(0, -1)) / 100 : Number(m[4]);
  return `rgba(${channel(m[1])}, ${channel(m[2])}, ${channel(m[3])}, ${alpha})`;
}

export function withAlpha(color: string, alpha: number): string {
  const m = color.match(/^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+%?))?\s*\)$/);
  if (!m) return color;
  const base = m[4] === undefined ? 1 : m[4].endsWith('%') ? Number(m[4].slice(0, -1)) / 100 : Number(m[4]);
  return `rgba(${m[1]}, ${m[2]}, ${m[3]}, ${base * alpha})`;
}

export function readInks(root: HTMLElement | null): ChartInks | null {
  if (!root || typeof getComputedStyle !== 'function') return null;
  const out = {} as ChartInks;
  for (const key of Object.keys(CHART_INKS) as ChartInk[]) {
    const el = root.querySelector<HTMLElement>(`[data-ink="${key}"]`);
    if (!el) return null;
    out[key] = canvasColor(getComputedStyle(el).color);
  }
  return out;
}

export function readCustomInks(root: HTMLElement | null, custom?: Record<string, string>): Record<string, string> {
  if (!root || !custom || typeof getComputedStyle !== 'function') return {};
  const out: Record<string, string> = {};
  root.querySelectorAll<HTMLElement>('[data-custom-ink]').forEach((el) => {
    const key = el.dataset.customInk;
    if (key) out[key] = canvasColor(getComputedStyle(el).color);
  });
  return out;
}

